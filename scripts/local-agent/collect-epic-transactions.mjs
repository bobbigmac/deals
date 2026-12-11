#!/usr/bin/env node
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { appendJsonl, PageSession, stamp, writeJsonAtomic, abortSignalFromProcess, outputRootFromArgv, parseArgs, readJson } from './cdp.mjs';
import { countBy, isoFromMillis, summarizeNetworkRecords, titleKey } from './ownership-utils.mjs';
import { buildCheckpoint, incrementalStateBlock, mergeKeyedRows, resolveIncrementalPlan } from './incremental.mjs';

const SOURCE_URL = 'https://accounts.epicgames.com/account/transactions/purchases?productName=egs';
const ENDPOINT = '/account/v2/payment/ajaxGetOrderHistory';

function logEvent(eventsFile, event) {
  const row = { at: new Date().toISOString(), ...event };
  appendJsonl(eventsFile, row);
  console.log(JSON.stringify(row));
}

function readinessExpression() {
  return `(() => {
    const text = document.body?.innerText || '';
    return {
      href: location.href,
      title: document.title,
      readyState: document.readyState,
      hasPurchasesHeading: /Purchases/.test(text),
      hasOrderRows: !!document.querySelector('tr[data-orderid]'),
      orderRowCount: new Set([...document.querySelectorAll('tr[data-orderid]')].map((row) => row.getAttribute('data-orderid'))).size,
      hasNextButton: !!document.querySelector('#next-btn'),
      textPreview: text.slice(0, 500),
    };
  })()`;
}

function scanExpression({ maxPages, probePages, delayMs, stopBeforeMillis = null }) {
  return `(async()=>{
    const sleep=(ms)=>new Promise((resolve)=>setTimeout(resolve,ms));
    const options=${JSON.stringify({ maxPages, probePages, delayMs, stopBeforeMillis })};
    function sanitizedOrder(order){
      return {
        orderType:order.orderType||null,
        canSendReceipt:order.canSendReceipt??null,
        orderId:order.orderId||null,
        createdAtMillis:order.createdAtMillis??null,
        items:(order.items||[]).map((item)=>({
          description:item.description||null,
          quantity:item.quantity??null,
          amount:item.amount??null,
          currency:item.currency||null,
          offerId:item.offerId||null,
          namespace:item.namespace||null,
          giftRecipientPresent:!!item.giftRecipient,
        })),
        merchantGroup:order.merchantGroup||null,
        transactionCount:Array.isArray(order.transactions)?order.transactions.length:0,
        paymentTransactionsRedacted:true,
        promotions:(order.promotions||[]).map((promotion)=>({
          type:promotion.type||null,
          amount:promotion.amount??null,
          index:promotion.index??null,
          currency:promotion.currency||null,
          title:promotion.title||null,
        })),
        marketplaceName:order.marketplaceName||null,
        subtotal:order.subtotal||null,
        tax:order.tax||null,
        convenienceFee:order.convenienceFee||null,
        total:order.total||null,
      };
    }
    const pages=[];
    let token=null;
    const seenTokens=new Set();
    let stopReason='completed';
    const limit=options.probePages||options.maxPages;
    for(let page=0;page<limit;page++){
      const params=new URLSearchParams({count:'10',sortDir:'DESC',sortBy:'DATE',locale:'en-US'});
      if(token)params.set('nextPageToken',token);
      const response=await fetch('${ENDPOINT}?'+params.toString(),{credentials:'same-origin',headers:{Accept:'application/json'}});
      const text=await response.text();
      let data=null;try{data=JSON.parse(text)}catch{}
      if(!response.ok||!data){
        stopReason='http-'+response.status;
        pages.push({page:page+1,status:response.status,length:text.length,parseFailure:!data,orders:[]});
        break;
      }
      const orders=(data.orders||[]).map(sanitizedOrder);
      pages.push({
        page:page+1,
        status:response.status,
        orderCount:orders.length,
        orders,
        nextPageTokenPresent:!!data.nextPageToken,
      });
      if(options.stopBeforeMillis&&orders.some((order)=>Number(order.createdAtMillis)>0&&Number(order.createdAtMillis)<Number(options.stopBeforeMillis))){
        stopReason='reached-incremental-checkpoint';
        break;
      }
      token=data.nextPageToken||null;
      if(!token){stopReason='no-next-token';break}
      if(seenTokens.has(token)){stopReason='repeated-next-token';break}
      seenTokens.add(token);
      if((data.orders||[]).length===0){stopReason='empty-page-with-token';break}
      await sleep(options.delayMs+Math.floor(Math.random()*260));
    }
    return {pages,stopReason,truncated:!!options.probePages&&stopReason!=='no-next-token'};
  })()`;
}

function pagesFor(capture) {
  return capture?.result?.pages || capture?.pages || [];
}

function ordersFor(capture) {
  if (Array.isArray(capture?.mergedOrders)) return capture.mergedOrders;
  return pagesFor(capture).flatMap((page) => page.orders || []);
}

function orderKey(order) {
  return order?.orderId ? `order:${order.orderId}` : null;
}

function orderPurchasedAt(order) {
  return isoFromMillis(order.createdAtMillis);
}

export function normalizeEpicCapture(capture, { capturedAt = null, ordersOverride = null, scanMode = 'full' } = {}) {
  const pages = pagesFor(capture);
  const scannedOrders = pages.flatMap((page) => page.orders || []);
  const orders = ordersOverride || scannedOrders;
  const warnings = [];
  const completeStopReasons = new Set(['no-next-token', 'reached-incremental-checkpoint']);
  if (capture?.result?.stopReason && !completeStopReasons.has(capture.result.stopReason)) {
    warnings.push({ type: 'epic-scan-incomplete', stopReason: capture.result.stopReason });
  }
  if (capture?.stopReason && !['no-next-token', 'reached-incremental-checkpoint', 'normalized-from-input'].includes(capture.stopReason)) {
    warnings.push({ type: 'epic-scan-incomplete', stopReason: capture.stopReason });
  }
  if (capture?.result?.truncated || capture?.truncated) warnings.push({ type: 'probe-truncated' });

  const marketplaceCounts = countBy(orders, (order) => order.marketplaceName || 'unknown');
  const merchantCounts = countBy(orders, (order) => order.merchantGroup || 'unknown');
  const egsOrders = orders.filter((order) => order.orderType === 'PURCHASE' && (order.merchantGroup === 'EGS_MKT' || order.marketplaceName === 'Epic Games Store'));
  const nonEgsOrders = orders.length - egsOrders.length;
  const byKey = new Map();
  let giftRecipientRows = 0;
  let itemRowCount = 0;
  for (const order of egsOrders) {
    for (const item of order.items || []) {
      itemRowCount += 1;
      if (item.giftRecipientPresent || item.giftRecipient) {
        giftRecipientRows += 1;
        continue;
      }
      if (!item.description) continue;
      const key = item.offerId || `title:${titleKey(item.description)}`;
      if (!byKey.has(key)) {
        byKey.set(key, {
          source: 'epic-games',
          sourceId: item.offerId || null,
          title: item.description,
          owned: true,
          ownershipEvidence: 'epic-games-transaction-history-purchase',
          storeUrl: null,
          platform: {
            namespace: item.namespace || null,
            orderIds: [],
            firstPurchasedAt: null,
            lastPurchasedAt: null,
            purchaseOrderCount: 0,
            quantityTotal: 0,
            currencies: new Set(),
            endpointItemAmounts: [],
            orderTotalAmounts: [],
            promotionTypes: new Set(),
            marketplaceName: order.marketplaceName || null,
            merchantGroup: order.merchantGroup || null,
          },
          evidenceOrders: [],
        });
      }
      const row = byKey.get(key);
      const platform = row.platform;
      if (order.orderId && !platform.orderIds.includes(order.orderId)) platform.orderIds.push(order.orderId);
      platform.purchaseOrderCount += 1;
      platform.quantityTotal += Number(item.quantity || 0);
      if (item.currency) platform.currencies.add(item.currency);
      if (item.amount != null) platform.endpointItemAmounts.push({ amount: item.amount, currency: item.currency || null });
      if (order.total?.amount != null) platform.orderTotalAmounts.push({ amount: order.total.amount, currency: order.total.currency || null });
      for (const promotion of order.promotions || []) if (promotion.type) platform.promotionTypes.add(promotion.type);
      const purchasedAt = orderPurchasedAt(order);
      if (purchasedAt) {
        if (!platform.firstPurchasedAt || purchasedAt < platform.firstPurchasedAt) platform.firstPurchasedAt = purchasedAt;
        if (!platform.lastPurchasedAt || purchasedAt > platform.lastPurchasedAt) platform.lastPurchasedAt = purchasedAt;
      }
      row.evidenceOrders.push({
        orderId: order.orderId || null,
        purchasedAt,
        quantity: item.quantity ?? null,
        endpointItemAmount: item.amount ?? null,
        currency: item.currency || order.total?.currency || null,
        orderTotalAmount: order.total?.amount ?? null,
        orderTotalCurrency: order.total?.currency || null,
        promotionTypes: [...new Set((order.promotions || []).map((promotion) => promotion.type).filter(Boolean))],
      });
    }
  }
  const items = [...byKey.values()].map((row) => ({
    ...row,
    platform: {
      ...row.platform,
      orderIds: row.platform.orderIds.sort(),
      currencies: [...row.platform.currencies].sort(),
      promotionTypes: [...row.platform.promotionTypes].sort(),
    },
  })).sort((a, b) => a.title.localeCompare(b.title));
  const dates = egsOrders.map(orderPurchasedAt).filter(Boolean).sort();
  const validation = {
    pages: pages.length,
    scanMode,
    scannedOrders: scannedOrders.length,
    orders: orders.length,
    uniqueOrderIds: new Set(orders.map((order) => order.orderId).filter(Boolean)).size,
    egsOrders: egsOrders.length,
    nonEgsOrders,
    itemRowCount,
    ownershipRows: items.length,
    uniqueOfferIds: new Set(items.map((item) => item.sourceId).filter(Boolean)).size,
    titleOnlyRows: items.filter((item) => !item.sourceId).length,
    giftRecipientRowsExcluded: giftRecipientRows,
    oldestOrderAt: dates[0] || null,
    newestOrderAt: dates.at(-1) || null,
    marketplaceCounts,
    merchantCounts,
    orderTypeCounts: countBy(orders, (order) => order.orderType || 'unknown'),
    promotionTypeCounts: countBy(egsOrders.flatMap((order) => order.promotions || []), (promotion) => promotion.type || 'none'),
    complete: pages.length > 0 && !warnings.some((warning) => warning.type === 'epic-scan-incomplete' || warning.type === 'probe-truncated'),
  };
  if (nonEgsOrders) {
    warnings.push({
      type: 'endpoint-broader-than-egs-filter',
      detail: 'ajaxGetOrderHistory returned non-Epic-Games-Store marketplaces even though the visible purchases page is productName=egs; non-EGS rows were retained only in raw evidence and excluded from ownership normalization.',
      nonEgsOrders,
      marketplaceCounts,
    });
  }
  warnings.push({
    type: 'refund-revocation-not-exposed',
    detail: 'This purchases response exposes PURCHASE rows but no reliable refund/revocation state. Do not represent the export as a live entitlement ledger if Epic later exposes those states elsewhere.',
  });
  return {
    schemaVersion: 1,
    source: 'epic-games-transactions',
    capturedAt: capturedAt || capture?.finishedAt || capture?.capturedAt || new Date().toISOString(),
    sourceUrl: SOURCE_URL,
    collectionMethod: capture?.collectionMethod || 'brave-cdp-existing-tab-epic-ajaxGetOrderHistory-sanitized',
    endpoint: ENDPOINT,
    coverage: {
      ...validation,
      notes: [
        'A PURCHASE row in Epic Games Store transaction history is ownership evidence because Epic free-game claims also appear as zero-price purchases.',
        'The endpoint explicitly sorts newest-first with sortBy=DATE&sortDir=DESC and paginates with nextPageToken. Incremental scans may stop after re-scanning the checkpoint timestamp and encountering the first older createdAtMillis row, then merge with the previous complete private baseline.',
        'Rows expose exact Epic offerId and namespace values; no order expansion/detail crawl is needed for ownership.',
        'Payment transaction details are deliberately redacted in the browser before data leaves the page; only transactionCount is retained.',
        'The endpoint can include Fab Marketplace and Unreal Tournament marketplace orders despite the egs purchases page; normalization filters merchantGroup=EGS_MKT or marketplaceName=Epic Games Store.',
        'Item amount fields are endpoint item amounts, often the pre-promotion price for free claims; use order total fields for charged amounts and do not treat either as current store pricing.',
      ],
    },
    validation,
    items,
    warnings,
  };
}

async function collectLive({ args, runId, eventsFile, incrementalPlan }) {
  const maxPages = Number(args.get('max-pages') || 200);
  const probePages = Number(args.get('probe-pages') || 0);
  const delayMs = Number(args.get('delay-ms') || 420);
  const stopBeforeMillis = incrementalPlan?.mode === 'incremental'
    ? Date.parse(incrementalPlan.checkpoint?.newestObservedAt || '') || null
    : null;
  const interrupted = abortSignalFromProcess('epic-transactions-collector');
  const session = await PageSession.open(args.get('match') || 'accounts.epicgames.com/account/transactions/purchases');
  await session.enableNetwork({ maxEvents: 3000 });
  logEvent(eventsFile, { event: 'started', target: { id: session.target.id, url: session.target.url }, maxPages, probePages });
  const readiness = await session.evaluate(readinessExpression());
  logEvent(eventsFile, { event: 'readiness', ...readiness, textPreview: undefined });
  if (!readiness.hasPurchasesHeading || (!readiness.hasOrderRows && !readiness.hasNextButton)) {
    session.close();
    throw new Error('Epic purchases table is not rendered in the matched existing tab; open the signed-in purchases page first');
  }
  const raw = {
    schemaVersion: 1,
    source: 'epic-games-transactions',
    runId,
    startedAt: new Date().toISOString(),
    target: { id: session.target.id, title: session.target.title, url: session.target.url },
    collectionMethod: 'brave-cdp-existing-tab-epic-ajaxGetOrderHistory-sanitized',
    endpoint: ENDPOINT,
    readiness: { ...readiness, textPreview: undefined },
    result: null,
    warnings: [],
    network: null,
    networkRecords: [],
    finishedAt: null,
    stoppedReason: 'completed',
  };
  if (interrupted()) raw.stoppedReason = 'interrupted-before-scan';
  else raw.result = await session.evaluate(scanExpression({ maxPages, probePages, delayMs, stopBeforeMillis }), Math.max(60000, (maxPages + 10) * 1200));
  raw.finishedAt = new Date().toISOString();
  raw.stoppedReason = raw.result?.stopReason || raw.stoppedReason;
  const records = session.exportNetworkRecords();
  raw.network = summarizeNetworkRecords(records, /epicgames\.com|epicgames\.dev/i);
  raw.networkRecords = records;
  session.close();
  return raw;
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const outputRoot = outputRootFromArgv(argv);
  const runId = stamp();
  const rawFile = `${outputRoot}/raw/epic-games-transactions-${runId}.json`;
  const dataFile = `${outputRoot}/data/epic-games-transactions.json`;
  const stateFile = `${outputRoot}/state/epic-games-transactions-state.json`;
  const eventsFile = `${outputRoot}/reports/epic-games-transactions-events.jsonl`;
  const usingInput = !!args.get('input');
  const incrementalPlan = usingInput
    ? { requested: false, mode: 'full', checkpoint: null, previous: { state: null, checkpoint: null }, fallbackReason: 'normalizing-input-file' }
    : resolveIncrementalPlan({ args, stateFile });
  let previousOrders = [];
  if (incrementalPlan.mode === 'incremental') {
    previousOrders = ordersFor(readJson(incrementalPlan.previous.state?.rawFile, null));
    if (!previousOrders.length) {
      incrementalPlan.mode = 'full';
      incrementalPlan.fallbackReason = 'previous-evidence-missing';
    }
  }
  let raw;
  if (usingInput) {
    raw = readJson(args.get('input'));
    if (!raw) throw new Error(`Could not read Epic capture input: ${args.get('input')}`);
    raw = { ...raw, runId: raw.runId || runId, stoppedReason: raw.stoppedReason || 'normalized-from-input' };
  } else {
    raw = await collectLive({ args, runId, eventsFile, incrementalPlan });
  }

  const scannedOrders = ordersFor(raw);
  let merge = null;
  let ordersForNormalization = null;
  if (incrementalPlan.mode === 'incremental') {
    merge = mergeKeyedRows(scannedOrders, previousOrders, orderKey);
    ordersForNormalization = merge.rows;
  }

  const normalized = normalizeEpicCapture(raw, {
    capturedAt: raw.finishedAt || raw.capturedAt,
    ordersOverride: ordersForNormalization,
    scanMode: incrementalPlan.mode,
  });
  const checkpoint = buildCheckpoint({
    source: 'epic-games-transactions',
    scanMode: incrementalPlan.mode,
    rows: ordersForNormalization || scannedOrders,
    keyOf: orderKey,
    titleOf: (order) => order.items?.[0]?.description || null,
    timeOf: orderPurchasedAt,
    ordering: {
      field: 'createdAtMillis',
      direction: 'descending',
      parameter: 'sortBy=DATE&sortDir=DESC',
      reliability: 'explicit-endpoint-sort',
      stopRule: 'scan newest-first until a row older than checkpoint.newestObservedAt is reached; equal-time rows are rescanned as overlap',
    },
    previousCheckpoint: incrementalPlan.checkpoint,
    mergedRowCount: merge?.mergedRows ?? scannedOrders.length,
    stopReason: raw.result?.stopReason || raw.stoppedReason || null,
    notes: ['Incremental scans detect additions and refresh overlapping rows; periodic full scans are still required for refunds/revocations because this endpoint is purchase-history evidence rather than a live entitlement ledger.'],
  });
  normalized.coverage.incremental = {
    mode: incrementalPlan.mode,
    requested: incrementalPlan.requested,
    fallbackReason: incrementalPlan.fallbackReason,
    merge,
    checkpoint,
  };
  raw.validation = normalized.validation;
  if (merge) {
    raw.scanEvidence = {
      scanMode: incrementalPlan.mode,
      scannedOrders: scannedOrders.length,
      previousOrders: merge.previousRows,
      overlapOrders: merge.overlapRows,
      mergedOrders: merge.mergedRows,
    };
    raw.mergedOrders = merge.rows;
  }
  writeJsonAtomic(rawFile, raw);
  writeJsonAtomic(dataFile, normalized);
  writeJsonAtomic(stateFile, {
    status: normalized.validation.complete ? 'complete' : 'incomplete',
    runId,
    updatedAt: normalized.capturedAt,
    rawFile,
    dataFile,
    validation: normalized.validation,
    incremental: incrementalStateBlock({
      plan: incrementalPlan,
      checkpoint,
      merge,
      implementation: 'sortBy=DATE&sortDir=DESC; stop on first row older than checkpoint.newestObservedAt',
    }),
  });
  logEvent(eventsFile, { event: 'finished', validation: normalized.validation, rawFile, dataFile });
  if (!normalized.validation.complete) process.exitCode = 2;
}

const isDirect = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isDirect) await main();
