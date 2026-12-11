#!/usr/bin/env node
import { appendJsonl, PageSession, sleep, jitter, stamp, writeJsonAtomic, abortSignalFromProcess, outputRootFromArgv, readJson } from './cdp.mjs';
import { buildCheckpoint, incrementalStateBlock, mergeKeyedRows, resolveIncrementalPlan } from './incremental.mjs';

const ROOT = outputRootFromArgv();
const args = new Map();
for (let i = 2; i < process.argv.length; i++) {
  const arg = process.argv[i];
  if (arg.startsWith('--')) {
    const [key, value] = arg.slice(2).split('=', 2);
    args.set(key, value === undefined && !process.argv[i + 1]?.startsWith('--') ? process.argv[++i] : (value ?? true));
  }
}
const maxSteps = Number(args.get('max-steps') || 260);
const probeWindows = Number(args.get('probe-windows') || 0);
const runId = stamp();
const rawFile = `${ROOT}/raw/microsoft-orders-${runId}.json`;
const dataFile = `${ROOT}/data/microsoft-orders.json`;
const productsFile = `${ROOT}/data/xbox-order-products.json`;
const stateFile = `${ROOT}/state/microsoft-orders-collector-state.json`;
const eventsFile = `${ROOT}/reports/microsoft-orders-events.jsonl`;
const incrementalPlan = resolveIncrementalPlan({ args, stateFile });

function logEvent(event) {
  const row = { at: new Date().toISOString(), ...event };
  appendJsonl(eventsFile, row);
  console.log(JSON.stringify(row));
}

function hostOf(url) {
  try { return new URL(url).host; } catch { return 'unknown'; }
}

function countBy(records, picker) {
  const counts = {};
  for (const record of records) {
    const key = picker(record);
    counts[key] = (counts[key] || 0) + 1;
  }
  return Object.fromEntries(Object.entries(counts).sort((a, b) => b[1] - a[1]));
}

function summarizeNetwork(session) {
  const records = session.exportNetworkRecords();
  const interesting = records.filter((record) => /account\.microsoft\.com|microsoftstore|onestore|xbox/i.test(record.url || ''));
  return {
    totalRequests: records.length,
    microsoftRequests: interesting.length,
    statusCounts: countBy(interesting, (record) => record.status == null ? 'pending' : String(record.status)),
    typeCounts: countBy(interesting, (record) => record.type || 'unknown'),
    hostCounts: countBy(interesting, (record) => hostOf(record.url)),
    orderListRequests: interesting.filter((record) => /\/billing\/orders\/list/i.test(record.url || '')).map((record) => ({
      sequence: record.sequence,
      method: record.method,
      type: record.type,
      status: record.status,
      url: record.url,
      finished: record.finished,
      failed: record.failed,
      encodedDataLength: record.encodedDataLength,
      firstEventAt: record.firstEventAt,
      finishedAt: record.finishedAt,
    })),
    failures: interesting.filter((record) => record.failed || (record.status != null && record.status >= 400)).map((record) => ({
      method: record.method,
      url: record.url,
      status: record.status,
      type: record.type,
      errorText: record.errorText || null,
    })).slice(0, 40),
  };
}

function botOrSessionWarning(text) {
  return /captcha|verify you are human|unusual activity|sign in again|something went wrong|try that again|temporarily blocked/i.test(text || '');
}

function parseStoreProductUrl(url) {
  if (!url) return { url: null, productId: null, slug: null, skuPath: null };
  try {
    const parsed = new URL(url, 'https://www.microsoft.com');
    const parts = parsed.pathname.split('/').filter(Boolean);
    const pIndex = parts.indexOf('p');
    return {
      url: parsed.toString(),
      productId: pIndex >= 0 && parts[pIndex + 2] ? parts[pIndex + 2].toUpperCase() : null,
      slug: pIndex >= 0 ? parts[pIndex + 1] || null : null,
      skuPath: pIndex >= 0 ? parts[pIndex + 3] || null : null,
    };
  } catch {
    return { url, productId: null, slug: null, skuPath: null };
  }
}

function findContinuationTokens(value, path = '', found = []) {
  if (!value || typeof value !== 'object') return found;
  if (Array.isArray(value)) {
    value.forEach((entry, index) => findContinuationTokens(entry, `${path}[${index}]`, found));
    return found;
  }
  for (const [key, entry] of Object.entries(value)) {
    if (/continuation/i.test(key) && typeof entry === 'string') found.push({ path: path ? `${path}.${key}` : key, value: entry });
    else if (/continuation/i.test(key) && entry == null) found.push({ path: path ? `${path}.${key}` : key, value: null });
    else if (entry && typeof entry === 'object') findContinuationTokens(entry, path ? `${path}.${key}` : key, found);
  }
  return found;
}

function findOrdersArray(value) {
  const candidates = [];
  const walk = (entry, path = '') => {
    if (!entry || typeof entry !== 'object') return;
    if (Array.isArray(entry)) {
      if (entry.some((row) => row && typeof row === 'object' && (row.orderId || row.vanityOrderId || row.items))) {
        candidates.push({ path, length: entry.length });
      }
      entry.forEach((row, index) => walk(row, `${path}[${index}]`));
      return;
    }
    for (const [key, row] of Object.entries(entry)) walk(row, path ? `${path}.${key}` : key);
  };
  walk(value);
  return candidates.sort((a, b) => b.length - a.length)[0] || null;
}

const extractExpression = `(() => {
  function productParts(url) {
    try {
      const parsed = new URL(url, 'https://www.microsoft.com');
      const parts = parsed.pathname.split('/').filter(Boolean);
      const pIndex = parts.indexOf('p');
      return {
        url: parsed.toString(),
        productId: pIndex >= 0 && parts[pIndex + 2] ? parts[pIndex + 2].toUpperCase() : null,
        slug: pIndex >= 0 ? parts[pIndex + 1] || null : null,
        skuPath: pIndex >= 0 ? parts[pIndex + 3] || null : null,
      };
    } catch { return { url: url || null, productId: null, slug: null, skuPath: null }; }
  }
  function relatedItems(related) {
    if (!related?.items) return [];
    return related.items.map((item) => ({
      title: item.title || null,
      ...productParts(item.productLink),
      logoUrl: item.logo?.link || null,
    }));
  }
  function cleanPaymentNames(value) {
    return String(value || '').replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}/gi, '[redacted-email]') || null;
  }
  function cleanItem(item) {
    const product = productParts(item.productOrParentLink);
    return {
      lineItemId: item.lineItemId || null,
      productId: item.productId || product.productId,
      title: item.localTitle || item.description || null,
      itemTypeName: item.itemTypeName || null,
      itemState: item.itemState || item.localStatus || null,
      localStatus: item.localStatus || null,
      quantity: item.quantity ?? null,
      totalListPrice: item.totalListPrice || null,
      totalAmountWithoutTax: item.totalAmountWithoutTax || null,
      isPurchased: item.isPurchased ?? null,
      isSubscription: item.isSubscription ?? null,
      isPreorder: item.isPreorder ?? null,
      isCanceled: item.isCanceled ?? null,
      isReturned: item.isReturned ?? null,
      isDeepDiscounted: item.isDeepDiscounted ?? null,
      isGift: item.isGift ?? null,
      bundleSlotType: item.bundleSlotType ?? null,
      productUrl: product.url,
      productSlug: product.slug,
      productSkuPath: product.skuPath,
      logoUrl: item.logoLink || null,
      relatedItems: relatedItems(item.relatedItems),
    };
  }
  function cleanOrder(order) {
    return {
      orderId: order.orderId || null,
      vanityOrderId: order.vanityOrderId || null,
      localSubmittedDate: order.localSubmittedDate || null,
      daysFromPurchase: order.daysFromPurchase ?? null,
      controlsOrderType: order.controlsOrderType ?? null,
      localTotal: order.localTotal || null,
      localTotalInDecimal: order.localTotalInDecimal ?? null,
      paymentInstrumentNames: cleanPaymentNames(order.localPaymentInstrumentNames),
      market: order.market || null,
      currencyCode: order.currencyInfo?.currencyCode || null,
      currencyCulture: order.currencyInfo?.currencyCulture || null,
      hasDigitalItem: order.hasDigitalItem ?? null,
      hasPhysicalItem: order.hasPhysicalItem ?? null,
      hasMultipleItems: order.hasMultipleItems ?? null,
      hasPreorder: order.hasPreorder ?? null,
      items: Array.isArray(order.items) ? order.items.map(cleanItem) : [],
      ledgerItems: Array.isArray(order.ledgerItems) ? order.ledgerItems.map((row) => ({ name: row.localName || null, amount: row.localAmount || null })) : [],
    };
  }
  const seen = new Map();
  let scanned = 0;
  let reactNodes = 0;
  for (const el of document.querySelectorAll('*')) {
    scanned++;
    const key = Object.keys(el).find((candidate) => candidate.startsWith('__reactInternalInstance') || candidate.startsWith('__reactFiber$'));
    if (!key) continue;
    reactNodes++;
    let fiber = el[key];
    for (let depth = 0; fiber && depth < 30; depth++, fiber = fiber.return) {
      const order = fiber.memoizedProps?.orderModel;
      if (order?.orderId && !seen.has(order.orderId)) {
        seen.set(order.orderId, cleanOrder(order));
        break;
      }
    }
  }
  const scroller = document.getElementById('main-content-landing') || document.scrollingElement || document.documentElement;
  return {
    href: location.href,
    title: document.title,
    readyState: document.readyState,
    scannedElements: scanned,
    reactNodes,
    orderCount: seen.size,
    orders: [...seen.values()],
    scroll: {
      top: scroller.scrollTop,
      clientHeight: scroller.clientHeight,
      scrollHeight: scroller.scrollHeight,
      atBottom: scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 20,
    },
    loadingIndicator: !!document.querySelector('[aria-busy=true],.ms-Spinner,[data-testid*=loading]'),
    bodyPreview: (document.body?.innerText || '').slice(0, 1200),
    tailText: (document.body?.innerText || '').slice(-700),
  };
})()`;

const scrollExpression = (delta) => `(() => {
  const scroller = document.getElementById('main-content-landing') || document.scrollingElement || document.documentElement;
  const before = scroller.scrollTop;
  scroller.scrollTop = Math.min(scroller.scrollHeight, scroller.scrollTop + ${Number(delta)});
  scroller.dispatchEvent(new Event('scroll', { bubbles: true }));
  return { before, after: scroller.scrollTop, clientHeight: scroller.clientHeight, scrollHeight: scroller.scrollHeight };
})()`;

function mergeOrders(target, orders) {
  let added = 0;
  let enriched = 0;
  for (const order of orders) {
    if (!order.orderId) continue;
    if (!target.has(order.orderId)) {
      target.set(order.orderId, order);
      added++;
    } else {
      const existing = target.get(order.orderId);
      if ((existing.items?.length || 0) <= (order.items?.length || 0)) {
        target.set(order.orderId, order);
        enriched += existing === order ? 0 : 1;
      }
    }
  }
  return { added, enriched };
}

function orderKey(order) {
  return order?.orderId ? `order:${order.orderId}` : null;
}

function orderDateIso(order) {
  if (!order?.localSubmittedDate) return null;
  const parsed = Date.parse(`${order.localSubmittedDate} UTC`);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString().slice(0, 10) : null;
}

function deriveProducts(orders) {
  const products = new Map();
  const touch = ({ productId, title, url, slug, skuPath }, evidence) => {
    if (!productId) return;
    let product = products.get(productId);
    if (!product) {
      product = {
        source: 'microsoft-account-order-history',
        productId,
        title: null,
        productUrl: url || null,
        slug: slug || null,
        skuPaths: [],
        evidence: [],
        orderCount: 0,
        bundleParentIds: [],
      };
      products.set(productId, product);
    }
    if (title && !product.title) product.title = title;
    if (url && !product.productUrl) product.productUrl = url;
    if (slug && !product.slug) product.slug = slug;
    if (skuPath && !product.skuPaths.includes(skuPath)) product.skuPaths.push(skuPath);
    const evidenceKey = JSON.stringify(evidence);
    if (!product.evidence.some((row) => JSON.stringify(row) === evidenceKey)) product.evidence.push(evidence);
  };

  for (const order of orders) {
    for (const item of order.items || []) {
      const parent = parseStoreProductUrl(item.productUrl);
      const productId = item.productId || parent.productId;
      touch({
        productId,
        title: item.title,
        url: item.productUrl,
        slug: item.productSlug || parent.slug,
        skuPath: item.productSkuPath || parent.skuPath,
      }, {
        kind: 'ordered-item',
        orderId: order.orderId,
        vanityOrderId: order.vanityOrderId,
        date: order.localSubmittedDate,
        itemTypeName: item.itemTypeName,
        itemState: item.itemState,
        isPurchased: item.isPurchased,
        isSubscription: item.isSubscription,
      });
      const product = products.get(productId);
      if (product) product.orderCount++;
      for (const child of item.relatedItems || []) {
        const childParts = parseStoreProductUrl(child.url);
        touch({
          productId: child.productId || childParts.productId,
          title: child.title,
          url: child.url,
          slug: child.slug || childParts.slug,
          skuPath: child.skuPath || childParts.skuPath,
        }, {
          kind: 'bundle-included-item',
          parentProductId: productId,
          orderId: order.orderId,
          vanityOrderId: order.vanityOrderId,
          date: order.localSubmittedDate,
        });
        const childProduct = products.get(child.productId || childParts.productId);
        if (childProduct && productId && !childProduct.bundleParentIds.includes(productId)) childProduct.bundleParentIds.push(productId);
      }
    }
  }
  return [...products.values()].sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')));
}

const interrupted = abortSignalFromProcess('ms-orders-collector');
const session = await PageSession.open(args.get('match') || 'account.microsoft.com/billing/orders');
await session.enableNetwork({ maxEvents: 4000 });
logEvent({ event: 'started', target: { id: session.target.id, url: session.target.url }, maxSteps, probeWindows });
await session.reload();
{
  const started = Date.now();
  let ready = null;
  while (Date.now() - started < 15000) {
    await sleep(700);
    try { ready = await session.evaluate(extractExpression, 5000); } catch {}
    if (ready?.readyState === 'complete' && (ready.orderCount > 0 || /no orders|order history/i.test(ready.bodyPreview || ''))) break;
  }
  logEvent({ event: 'reloaded-for-newest-first-scan', ready: ready ? { orderCount: ready.orderCount, scroll: ready.scroll } : null });
}

const raw = {
  schemaVersion: 1,
  source: 'microsoft-account-order-history',
  runId,
  startedAt: new Date().toISOString(),
  target: { id: session.target.id, title: session.target.title, url: session.target.url },
  collectionMethod: 'brave-cdp-existing-tab-react-order-models-plus-native-infinite-scroll',
  privacy: {
    addressFieldsOmitted: true,
    paymentInstrumentIdsOmitted: true,
    emailAddressesRedacted: true,
    authorizationAndCookiesRedacted: true,
  },
  probeWindows: [],
  scrollSamples: [],
  apiPages: [],
  warnings: [],
  network: null,
  finishedAt: null,
};
let previousOrders = [];
if (incrementalPlan.mode === 'incremental') {
  const previousData = readJson(incrementalPlan.previous.state?.dataFile || dataFile, null);
  previousOrders = Array.isArray(previousData?.orders) ? previousData.orders : [];
  if (!previousOrders.length) {
    incrementalPlan.mode = 'full';
    incrementalPlan.fallbackReason = 'previous-data-missing';
  }
}
const orderMap = new Map();
mergeOrders(orderMap, previousOrders);
const scannedRows = [];
let stoppedReason = 'completed';
let firstExtraction = null;

const checkpoint = (status, extra = {}) => {
  const orders = [...orderMap.values()];
  raw.network = summarizeNetwork(session);
  writeJsonAtomic(rawFile, { ...raw, orders });
  writeJsonAtomic(stateFile, {
    status,
    runId,
    updatedAt: new Date().toISOString(),
    rawFile,
    orders: orders.length,
    items: orders.reduce((sum, order) => sum + (order.items?.length || 0), 0),
    scroll: extra.scroll || null,
    stoppedReason: extra.stoppedReason || null,
  });
};

let noNewDataAtBottom = 0;
let scrollStep = 0;
for (; scrollStep < maxSteps; scrollStep++) {
  const extraction = await session.evaluate(extractExpression, 60000);
  if (!firstExtraction) {
    firstExtraction = extraction;
    logEvent({
      event: 'initial-inspection',
      orderCount: extraction.orderCount,
      scroll: extraction.scroll,
      loadingIndicator: extraction.loadingIndicator,
      bodyPreview: extraction.bodyPreview.slice(0, 320),
    });
  }
  if (botOrSessionWarning(extraction.bodyPreview) || botOrSessionWarning(extraction.tailText)) {
    stoppedReason = 'bot-or-session-warning';
    raw.warnings.push({ type: stoppedReason, step: scrollStep, preview: extraction.bodyPreview.slice(0, 240) });
    logEvent({ event: 'abort-warning', type: stoppedReason, step: scrollStep });
    break;
  }
  const beforeCount = orderMap.size;
  scannedRows.push(...(extraction.orders || []));
  const merge = mergeOrders(orderMap, extraction.orders);
  const orders = [...orderMap.values()];
  const firstDate = orders[0]?.localSubmittedDate || null;
  const lastDate = orders.at(-1)?.localSubmittedDate || null;
  const sample = {
    step: scrollStep,
    scannedElements: extraction.scannedElements,
    reactNodes: extraction.reactNodes,
    domOrderCount: extraction.orderCount,
    totalOrderCount: orderMap.size,
    addedOrders: merge.added,
    firstDate,
    lastDate,
    scroll: extraction.scroll,
    loadingIndicator: extraction.loadingIndicator,
    tailText: extraction.tailText.slice(0, 240),
  };
  raw.scrollSamples.push(sample);
  if (scrollStep < 3) raw.probeWindows.push(sample);
  if (scrollStep % 10 === 0 || merge.added || extraction.scroll.atBottom) logEvent({ event: 'scroll-sample', ...sample });
  checkpoint('running', { scroll: extraction.scroll });

  if (incrementalPlan.mode === 'incremental'
    && incrementalPlan.checkpoint?.newestObservedAt
    && extraction.orders.some((order) => {
      const date = orderDateIso(order);
      return date && date < incrementalPlan.checkpoint.newestObservedAt;
    })) {
    stoppedReason = 'reached-incremental-checkpoint';
    break;
  }

  const network = summarizeNetwork(session);
  const severe = network.failures.find((failure) => failure.status === 429 || failure.status === 403 || failure.status === 418);
  if (severe) {
    stoppedReason = `http-${severe.status}`;
    raw.warnings.push({ type: 'http-severe-status', failure: severe, step: scrollStep });
    logEvent({ event: 'abort-warning', type: stoppedReason, step: scrollStep, url: severe.url });
    break;
  }
  if (interrupted()) {
    stoppedReason = 'interrupted';
    break;
  }
  if (probeWindows && scrollStep + 1 >= probeWindows) {
    stoppedReason = `probe-${probeWindows}-windows`;
    break;
  }

  const beforeApiCount = network.orderListRequests.length;
  const hadOrders = orderMap.size;
  const atBottom = extraction.scroll.atBottom;
  if (!atBottom) {
    const delta = 900 + jitter(0, 500);
    await session.evaluate(scrollExpression(delta));
    await sleep(jitter(520, 330));
    noNewDataAtBottom = 0;
    continue;
  }

  const pendingBefore = session.matchingRequests(/\/billing\/orders\/list/i).filter((record) => !record.finished && !record.failed).length;
  await session.evaluate(scrollExpression(500));
  const waitStarted = Date.now();
  let sawNewRequest = pendingBefore > 0;
  let sawFinishedBody = null;
  while (Date.now() - waitStarted < 18000) {
    await sleep(750);
    const listRequests = session.matchingRequests(/\/billing\/orders\/list/i);
    const pending = listRequests.filter((record) => !record.finished && !record.failed);
    const finished = listRequests.filter((record) => record.finished && !record.responseBodyCaptured);
    if (listRequests.length > beforeApiCount) sawNewRequest = true;
    for (const record of finished) {
      record.responseBodyCaptured = true;
      const bodyResult = await session.responseBody(record.requestId);
      let parsed = null;
      if (bodyResult?.body) {
        try { parsed = JSON.parse(bodyResult.body); } catch {}
      }
      if (parsed) {
        const tokens = findContinuationTokens(parsed);
        const ordersArray = findOrdersArray(parsed);
        const page = {
          sequence: record.sequence,
          requestId: record.requestId,
          status: record.status,
          url: record.url,
          capturedAt: new Date().toISOString(),
          bodyBytes: bodyResult.body.length,
          topLevelKeys: Object.keys(parsed),
          ordersArray,
          continuationTokens: tokens,
        };
        raw.apiPages.push(page);
        sawFinishedBody = page;
        logEvent({ event: 'orders-list-response', ...page, requestId: undefined });
      }
    }
    const updated = await session.evaluate(extractExpression, 60000);
    scannedRows.push(...(updated.orders || []));
    mergeOrders(orderMap, updated.orders);
    if (!pending.length && (orderMap.size > hadOrders || sawFinishedBody)) break;
    if (!pending.length && !sawNewRequest && Date.now() - waitStarted > 5000) break;
  }

  if (orderMap.size === beforeCount && !sawFinishedBody) noNewDataAtBottom++;
  else noNewDataAtBottom = 0;
  logEvent({
    event: 'bottom-check',
    step: scrollStep,
    orderCount: orderMap.size,
    sawNewRequest,
    sawFinishedBody: !!sawFinishedBody,
    noNewDataAtBottom,
    loadingIndicator: extraction.loadingIndicator,
  });
  if (noNewDataAtBottom >= 3) {
    stoppedReason = 'completed-no-continuation';
    break;
  }
  await sleep(jitter(1800, 900));
}

let orders = [...orderMap.values()];
const merge = incrementalPlan.mode === 'incremental' ? mergeKeyedRows(scannedRows, previousOrders, orderKey) : null;
if (merge) {
  const orderRank = new Map(merge.rows.map((row, index) => [orderKey(row), index]));
  orders = orders.sort((a, b) => (orderRank.get(orderKey(a)) ?? Number.MAX_SAFE_INTEGER) - (orderRank.get(orderKey(b)) ?? Number.MAX_SAFE_INTEGER));
  merge.mergedRows = orders.length;
} else {
  orders = orders.sort((a, b) => String(orderDateIso(b) || '').localeCompare(String(orderDateIso(a) || '')) || Number(a.daysFromPurchase ?? 0) - Number(b.daysFromPurchase ?? 0));
}
raw.finishedAt = new Date().toISOString();
raw.stoppedReason = stoppedReason;
raw.network = summarizeNetwork(session);
raw.networkRecords = session.exportNetworkRecords();
const fullScanComplete = /^completed/.test(stoppedReason);
const incrementalComplete = incrementalPlan.mode === 'incremental' && stoppedReason === 'reached-incremental-checkpoint' && orders.length > 0;
raw.validation = {
  scanMode: incrementalPlan.mode,
  scannedOrders: new Set(scannedRows.map((order) => order.orderId).filter(Boolean)).size,
  previousOrders: previousOrders.length,
  orderCount: orders.length,
  itemCount: orders.reduce((sum, order) => sum + (order.items?.length || 0), 0),
  uniqueProductIds: new Set(orders.flatMap((order) => (order.items || []).map((item) => item.productId).filter(Boolean))).size,
  dateRange: {
    newest: orders[0]?.localSubmittedDate || null,
    oldest: orders.at(-1)?.localSubmittedDate || null,
  },
  apiPagesCaptured: raw.apiPages.length,
  complete: fullScanComplete || incrementalComplete,
};
const checkpointMetadata = buildCheckpoint({
  source: 'microsoft-account-order-history',
  scanMode: incrementalPlan.mode,
  rows: orders,
  keyOf: orderKey,
  titleOf: (order) => order.items?.[0]?.title || null,
  timeOf: orderDateIso,
  ordering: {
    field: 'localSubmittedDate',
    direction: 'descending',
    parameter: '/billing/orders/list?period=SevenYears&orderTypeFilter=All&continuationToken=<opaque>',
    reliability: 'observed-order-history-order-with-date-only-rows',
    stopRule: 'scroll newest-first until a row whose localSubmittedDate is older than checkpoint.newestObservedAt is loaded; same-date rows are rescanned as overlap',
  },
  previousCheckpoint: incrementalPlan.checkpoint,
  mergedRowCount: orders.length,
  stopReason: stoppedReason,
  notes: ['Microsoft exposes date-only localSubmittedDate values in this surface. Incremental scans re-scan the whole checkpoint date and use exact order IDs for overlap; periodic full scans are still needed for refunds/cancellations/state changes outside the overlap.'],
});
writeJsonAtomic(rawFile, { ...raw, orders });

const canonical = {
  schemaVersion: 1,
  source: 'microsoft-account-order-history',
  capturedAt: raw.finishedAt,
  sourceUrl: session.target.url,
  coverage: {
    requestedPeriod: 'SevenYears',
    dateRange: raw.validation.dateRange,
    orderCount: raw.validation.orderCount,
    itemCount: raw.validation.itemCount,
    uniqueProductIds: raw.validation.uniqueProductIds,
    incremental: {
      mode: incrementalPlan.mode,
      requested: incrementalPlan.requested,
      fallbackReason: incrementalPlan.fallbackReason,
      merge,
      checkpoint: checkpointMetadata,
    },
    knownLimitations: [
      'Microsoft account web order history exposes at most the selected seven-year window.',
      'This is purchase/redemption history, not the complete Xbox console owned-library entitlement view.',
      'Refunded or revoked items remain visible here and must be interpreted using itemState/isReturned fields.',
    ],
  },
  validation: raw.validation,
  stoppedReason,
  orders,
  warnings: raw.warnings,
};
writeJsonAtomic(dataFile, canonical);

const products = deriveProducts(orders);
writeJsonAtomic(productsFile, {
  schemaVersion: 1,
  source: 'microsoft-account-order-history-derived-products',
  capturedAt: raw.finishedAt,
  totals: {
    products: products.length,
    directOrderedProducts: products.filter((product) => product.evidence.some((row) => row.kind === 'ordered-item')).length,
    bundleIncludedProducts: products.filter((product) => product.evidence.some((row) => row.kind === 'bundle-included-item')).length,
  },
  products,
});
writeJsonAtomic(stateFile, {
  status: stoppedReason,
  runId,
  updatedAt: raw.finishedAt,
  rawFile,
  dataFile,
  productsFile,
  validation: raw.validation,
  incremental: incrementalStateBlock({
    plan: incrementalPlan,
    checkpoint: checkpointMetadata,
    merge,
    implementation: 'SevenYears order list continuation; stop after loading a localSubmittedDate older than checkpoint.newestObservedAt',
  }),
});
logEvent({ event: 'finished', stoppedReason, validation: raw.validation, rawFile, dataFile, productsFile });
session.close();
if (!raw.validation.complete && !probeWindows) process.exitCode = 2;
