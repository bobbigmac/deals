#!/usr/bin/env node
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { appendJsonl, PageSession, stamp, writeJsonAtomic, abortSignalFromProcess, outputRootFromArgv, parseArgs, readJson } from './cdp.mjs';
import { countBy, summarizeNetworkRecords } from './ownership-utils.mjs';
import { buildCheckpoint, incrementalStateBlock, mergeKeyedRows, resolveIncrementalPlan } from './incremental.mjs';

const SOURCE_URL = 'https://www.gog.com/en/account';
const ENDPOINT = '/account/getFilteredProducts';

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
      hasLibraryContainer: !!document.querySelector('.library-container'),
      hasProductsController: !!document.querySelector('[ng-controller="accountProductsCtrl as products"]'),
      hasCollectionHeader: /My Collection/.test(text),
      productLinks: document.querySelectorAll('.account__product-lists a[href*="/game/"], .account__product-lists [data-product-id]').length,
      textPreview: text.slice(0, 500),
    };
  })()`;
}

function scanExpression({ maxPages, probePages, delayMs, boundaryProductIds = [] }) {
  return `(async()=>{
    const sleep=(ms)=>new Promise((resolve)=>setTimeout(resolve,ms));
    const options=${JSON.stringify({ maxPages, probePages, delayMs, boundaryProductIds })};
    async function fetchKind(hiddenFlag){
      const pages=[];
      let expectedPages=null;
      const limit=options.probePages||options.maxPages;
      for(let page=1;page<=limit;page++){
        const params=new URLSearchParams({hiddenFlag:String(hiddenFlag),mediaType:'1',page:String(page),sortBy:'date_purchased'});
        const response=await fetch('${ENDPOINT}?'+params.toString(),{credentials:'same-origin',headers:{Accept:'application/json'}});
        const text=await response.text();
        let data=null;try{data=JSON.parse(text)}catch{}
        if(!response.ok||!data)return {error:'http-'+response.status,pages,parseFailure:!data};
        pages.push({
          status:response.status,
          sortBy:data.sortBy||null,
          page:data.page||page,
          totalProducts:data.totalProducts??null,
          totalPages:data.totalPages??null,
          productsPerPage:data.productsPerPage??null,
          updatedProductsCount:data.updatedProductsCount??null,
          hiddenUpdatedProductsCount:data.hiddenUpdatedProductsCount??null,
          hasHiddenProducts:data.hasHiddenProducts??null,
          products:data.products||[],
        });
        expectedPages=data.totalPages||0;
        if(options.boundaryProductIds.length&&(data.products||[]).some((product)=>options.boundaryProductIds.includes(String(product.id)))){
          return {pages,expectedPages,stopReason:'reached-incremental-checkpoint',truncated:false};
        }
        if(page>=expectedPages)break;
        await sleep(options.delayMs+Math.floor(Math.random()*180));
      }
      return {pages,expectedPages,stopReason:'completed-pages',truncated:!!options.probePages&&(options.probePages<(expectedPages||0))};
    }
    return {visible:await fetchKind(0),hidden:await fetchKind(1)};
  })()`;
}

function pagesFor(capture, kind) {
  return capture?.result?.[kind]?.pages || capture?.[kind]?.pages || [];
}

function productsFor(capture, kind) {
  const mergedKey = kind === 'visible' ? 'mergedVisibleProducts' : 'mergedHiddenProducts';
  if (Array.isArray(capture?.[mergedKey])) return capture[mergedKey];
  return pagesFor(capture, kind).flatMap((page) => page.products || []);
}

function productKey(product) {
  return product?.id != null ? `product:${product.id}` : null;
}

export function normalizeGogCapture(capture, {
  capturedAt = null,
  visibleProductsOverride = null,
  hiddenProductsOverride = null,
  scanMode = 'full',
} = {}) {
  const visiblePages = pagesFor(capture, 'visible');
  const hiddenPages = pagesFor(capture, 'hidden');
  const scannedVisibleProducts = visiblePages.flatMap((page) => page.products || []);
  const scannedHiddenProducts = hiddenPages.flatMap((page) => page.products || []);
  const visibleProducts = visibleProductsOverride || scannedVisibleProducts;
  const hiddenProducts = hiddenProductsOverride || scannedHiddenProducts;
  const warnings = [];
  for (const [kind, result] of [['visible', capture?.result?.visible || capture?.visible], ['hidden', capture?.result?.hidden || capture?.hidden]]) {
    if (result?.error) warnings.push({ type: 'gog-page-error', kind, error: result.error });
    if (result?.truncated) warnings.push({ type: 'probe-truncated', kind });
  }
  const byId = new Map();
  for (const product of [...visibleProducts, ...hiddenProducts]) {
    if (!product || product.id == null || !product.title) continue;
    const id = String(product.id);
    if (byId.has(id)) continue;
    const storeUrl = product.url ? new URL(product.url, 'https://www.gog.com').toString() : null;
    byId.set(id, {
      source: 'gog',
      sourceId: id,
      title: product.title,
      owned: true,
      ownershipEvidence: 'gog-account-library',
      storeUrl,
      platform: {
        slug: product.slug || null,
        image: product.image || null,
        worksOn: product.worksOn || null,
        category: product.category || null,
        rating: product.rating ?? null,
        isGame: product.isGame ?? null,
        isMovie: product.isMovie ?? null,
        isHidden: product.isHidden ?? null,
        isAvailable: product.availability?.isAvailable ?? null,
        isAvailableInAccount: product.availability?.isAvailableInAccount ?? null,
        updates: product.updates ?? null,
        dlcCount: product.dlcCount ?? null,
        releaseDate: product.releaseDate?.date || null,
        isGalaxyCompatible: product.isGalaxyCompatible ?? null,
        isBaseProductMissing: product.isBaseProductMissing ?? null,
        extraInfo: product.extraInfo || [],
        tags: product.tags || [],
      },
    });
  }
  const items = [...byId.values()];
  const visibleTotal = visiblePages[0]?.totalProducts ?? null;
  const hiddenTotal = hiddenPages[0]?.totalProducts ?? null;
  const visibleTotalPages = visiblePages[0]?.totalPages ?? null;
  const validation = {
    scanMode,
    visibleReportedTotal: visibleTotal,
    visibleProducts: visibleProducts.length,
    scannedVisibleProducts: scannedVisibleProducts.length,
    hiddenReportedTotal: hiddenTotal,
    hiddenProducts: hiddenProducts.length,
    scannedHiddenProducts: scannedHiddenProducts.length,
    visiblePages: visiblePages.length,
    visibleTotalPages,
    hiddenPages: hiddenPages.length,
    itemCount: items.length,
    uniqueIds: new Set(items.map((item) => item.sourceId)).size,
    uniqueSlugs: new Set(items.map((item) => item.platform.slug).filter(Boolean)).size,
    games: items.filter((item) => item.platform.isGame).length,
    movies: items.filter((item) => item.platform.isMovie).length,
    hiddenRows: items.filter((item) => item.platform.isHidden).length,
    unavailableRows: items.filter((item) => item.platform.isAvailable === false).length,
    categoryCounts: countBy(items, (item) => item.platform.category || 'none'),
    complete: !warnings.some((warning) => warning.type === 'gog-page-error')
      && visibleTotal != null
      && visibleProducts.length >= visibleTotal
      && (hiddenTotal == null || hiddenProducts.length >= hiddenTotal),
  };
  return {
    schemaVersion: 1,
    source: 'gog-library',
    capturedAt: capturedAt || capture?.finishedAt || capture?.capturedAt || new Date().toISOString(),
    sourceUrl: SOURCE_URL,
    collectionMethod: capture?.collectionMethod || 'brave-cdp-existing-tab-gog-account-getFilteredProducts',
    endpoint: ENDPOINT,
    coverage: {
      ...validation,
      notes: [
        'The account library endpoint is the same endpoint the GOG account page uses for its paginated collection. The UI explicitly exposes sort choices for title, purchase date, tags order and release date; the collector pins sortBy=date_purchased, which is newest-purchase-first in the observed endpoint. Rows do not expose the purchase date itself, so incremental scans use exact product-ID boundary overlap rather than a date cutoff.',
        'hiddenFlag=0 and hiddenFlag=1 are separate visible/hidden ownership partitions; both must be collected because hidden games are still owned.',
        'Rows expose exact numeric GOG product IDs and slugs; no per-game detail pages are needed for ownership import.',
        'The library row set is ownership evidence, but it does not expose purchase dates or current entitlement revocation detail.',
      ],
    },
    validation,
    items,
    warnings,
  };
}

async function collectLive({ args, outputRoot, runId, eventsFile, incrementalPlan }) {
  const maxPages = Number(args.get('max-pages') || 50);
  const probePages = Number(args.get('probe-pages') || 0);
  const delayMs = Number(args.get('delay-ms') || 220);
  const boundaryProductIds = incrementalPlan?.mode === 'incremental'
    ? (incrementalPlan.checkpoint?.boundaryKeys || []).map((key) => String(key).replace(/^product:/, '')).filter(Boolean)
    : [];
  const interrupted = abortSignalFromProcess('gog-library-collector');
  const session = await PageSession.open(args.get('match') || 'gog.com/en/account');
  await session.enableNetwork({ maxEvents: 2000 });
  logEvent(eventsFile, { event: 'started', target: { id: session.target.id, url: session.target.url }, maxPages, probePages });
  const readiness = await session.evaluate(readinessExpression());
  logEvent(eventsFile, { event: 'readiness', ...readiness, textPreview: undefined });
  if (!readiness.hasLibraryContainer || !readiness.hasCollectionHeader) {
    session.close();
    throw new Error('GOG account library is not rendered in the matched existing tab; open https://www.gog.com/en/account first');
  }
  const raw = {
    schemaVersion: 1,
    source: 'gog-library',
    runId,
    startedAt: new Date().toISOString(),
    target: { id: session.target.id, title: session.target.title, url: session.target.url },
    collectionMethod: 'brave-cdp-existing-tab-gog-account-getFilteredProducts',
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
  else raw.result = await session.evaluate(scanExpression({ maxPages, probePages, delayMs, boundaryProductIds }), Math.max(30000, (maxPages * 2 + 8) * 1000));
  raw.finishedAt = new Date().toISOString();
  const resultStopReasons = [raw.result?.visible?.stopReason, raw.result?.hidden?.stopReason].filter(Boolean);
  if (resultStopReasons.includes('reached-incremental-checkpoint')) raw.stoppedReason = 'reached-incremental-checkpoint';
  else if (resultStopReasons.length) raw.stoppedReason = resultStopReasons[0];
  const records = session.exportNetworkRecords();
  raw.network = summarizeNetworkRecords(records, /gog\.com|gog-statics\.com/i);
  raw.networkRecords = records;
  session.close();
  return raw;
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const outputRoot = outputRootFromArgv(argv);
  const runId = stamp();
  const rawFile = `${outputRoot}/raw/gog-library-${runId}.json`;
  const dataFile = `${outputRoot}/data/gog-library.json`;
  const stateFile = `${outputRoot}/state/gog-library-state.json`;
  const eventsFile = `${outputRoot}/reports/gog-library-events.jsonl`;
  const usingInput = !!args.get('input');
  const incrementalPlan = usingInput
    ? { requested: false, mode: 'full', checkpoint: null, previous: { state: null, checkpoint: null }, fallbackReason: 'normalizing-input-file' }
    : resolveIncrementalPlan({ args, stateFile });
  let previousVisible = [];
  let previousHidden = [];
  if (incrementalPlan.mode === 'incremental') {
    const previousRaw = readJson(incrementalPlan.previous.state?.rawFile, null);
    previousVisible = productsFor(previousRaw, 'visible');
    previousHidden = productsFor(previousRaw, 'hidden');
    if (!previousVisible.length) {
      incrementalPlan.mode = 'full';
      incrementalPlan.fallbackReason = 'previous-evidence-missing';
    }
  }
  let raw;
  if (usingInput) {
    raw = readJson(args.get('input'));
    if (!raw) throw new Error(`Could not read GOG capture input: ${args.get('input')}`);
    raw = { ...raw, runId: raw.runId || runId, stoppedReason: raw.stoppedReason || 'normalized-from-input' };
  } else {
    raw = await collectLive({ args, outputRoot, runId, eventsFile, incrementalPlan });
  }

  const scannedVisible = productsFor(raw, 'visible');
  const scannedHidden = productsFor(raw, 'hidden');
  let visibleMerge = null;
  let hiddenMerge = null;
  let visibleForNormalization = null;
  let hiddenForNormalization = null;
  let merge = null;
  if (incrementalPlan.mode === 'incremental') {
    visibleMerge = mergeKeyedRows(scannedVisible, previousVisible, productKey);
    hiddenMerge = mergeKeyedRows(scannedHidden, previousHidden, productKey);
    visibleForNormalization = visibleMerge.rows;
    hiddenForNormalization = hiddenMerge.rows;
    merge = {
      visible: visibleMerge,
      hidden: hiddenMerge,
      scanRows: visibleMerge.scanRows + hiddenMerge.scanRows,
      scanUniqueRows: visibleMerge.scanUniqueRows + hiddenMerge.scanUniqueRows,
      previousRows: visibleMerge.previousRows + hiddenMerge.previousRows,
      previousUniqueRows: visibleMerge.previousUniqueRows + hiddenMerge.previousUniqueRows,
      overlapRows: visibleMerge.overlapRows + hiddenMerge.overlapRows,
      mergedRows: visibleMerge.mergedRows + hiddenMerge.mergedRows,
      newRows: visibleMerge.newRows + hiddenMerge.newRows,
    };
  }

  const normalized = normalizeGogCapture(raw, {
    capturedAt: raw.finishedAt || raw.capturedAt,
    visibleProductsOverride: visibleForNormalization,
    hiddenProductsOverride: hiddenForNormalization,
    scanMode: incrementalPlan.mode,
  });
  const checkpointRows = visibleForNormalization || hiddenForNormalization
    ? [...(visibleForNormalization || []), ...(hiddenForNormalization || [])]
    : [...scannedVisible, ...scannedHidden];
  const checkpoint = buildCheckpoint({
    source: 'gog-library',
    scanMode: incrementalPlan.mode,
    rows: checkpointRows,
    keyOf: productKey,
    titleOf: (product) => product.title || null,
    ordering: {
      field: null,
      direction: 'descending purchase date',
      parameter: 'sortBy=date_purchased',
      reliability: 'explicit-endpoint-sort-without-row-date-field',
      stopRule: 'scan newest-purchase-first until any checkpoint boundary product ID appears; overlap rows are merged by exact numeric product ID',
    },
    previousCheckpoint: incrementalPlan.checkpoint,
    mergedRowCount: merge?.mergedRows ?? checkpointRows.length,
    stopReason: raw.stoppedReason || null,
    notes: ['GOG rows do not expose purchase dates despite the endpoint supporting purchase-date ordering. Incremental scans are addition/update-oriented; periodic full scans are required to reconcile removals, hidden/visible partition moves outside the overlap and other library-state drift.'],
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
      scannedVisibleProducts: scannedVisible.length,
      scannedHiddenProducts: scannedHidden.length,
      previousRows: merge.previousRows,
      overlapRows: merge.overlapRows,
      mergedRows: merge.mergedRows,
    };
    raw.mergedVisibleProducts = visibleForNormalization;
    raw.mergedHiddenProducts = hiddenForNormalization;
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
      implementation: 'sortBy=date_purchased; stop when a checkpoint boundary product ID appears in either visible or hidden partition',
    }),
  });
  logEvent(eventsFile, { event: 'finished', validation: normalized.validation, rawFile, dataFile });
  if (!normalized.validation.complete) process.exitCode = 2;
}

const isDirect = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isDirect) await main();
