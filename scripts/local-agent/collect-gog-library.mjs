#!/usr/bin/env node
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { appendJsonl, PageSession, stamp, writeJsonAtomic, abortSignalFromProcess, outputRootFromArgv, parseArgs, readJson } from './cdp.mjs';
import { countBy, summarizeNetworkRecords } from './ownership-utils.mjs';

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

function scanExpression({ maxPages, probePages, delayMs }) {
  return `(async()=>{
    const sleep=(ms)=>new Promise((resolve)=>setTimeout(resolve,ms));
    const options=${JSON.stringify({ maxPages, probePages, delayMs })};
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
        if(page>=expectedPages)break;
        await sleep(options.delayMs+Math.floor(Math.random()*180));
      }
      return {pages,expectedPages,truncated:!!options.probePages&&(options.probePages<(expectedPages||0))};
    }
    return {visible:await fetchKind(0),hidden:await fetchKind(1)};
  })()`;
}

function pagesFor(capture, kind) {
  return capture?.result?.[kind]?.pages || capture?.[kind]?.pages || [];
}

export function normalizeGogCapture(capture, { capturedAt = null } = {}) {
  const visiblePages = pagesFor(capture, 'visible');
  const hiddenPages = pagesFor(capture, 'hidden');
  const visibleProducts = visiblePages.flatMap((page) => page.products || []);
  const hiddenProducts = hiddenPages.flatMap((page) => page.products || []);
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
    visibleReportedTotal: visibleTotal,
    visibleProducts: visibleProducts.length,
    hiddenReportedTotal: hiddenTotal,
    hiddenProducts: hiddenProducts.length,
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
        'The account library endpoint is the same endpoint the GOG account page uses for its paginated collection.',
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

async function collectLive({ args, outputRoot, runId, eventsFile }) {
  const maxPages = Number(args.get('max-pages') || 50);
  const probePages = Number(args.get('probe-pages') || 0);
  const delayMs = Number(args.get('delay-ms') || 220);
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
  else raw.result = await session.evaluate(scanExpression({ maxPages, probePages, delayMs }), Math.max(30000, (maxPages * 2 + 8) * 1000));
  raw.finishedAt = new Date().toISOString();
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
  let raw;
  if (args.get('input')) {
    raw = readJson(args.get('input'));
    if (!raw) throw new Error(`Could not read GOG capture input: ${args.get('input')}`);
    raw = { ...raw, runId: raw.runId || runId, stoppedReason: raw.stoppedReason || 'normalized-from-input' };
  } else {
    raw = await collectLive({ args, outputRoot, runId, eventsFile });
  }
  const normalized = normalizeGogCapture(raw, { capturedAt: raw.finishedAt || raw.capturedAt });
  raw.validation = normalized.validation;
  writeJsonAtomic(rawFile, raw);
  writeJsonAtomic(dataFile, normalized);
  writeJsonAtomic(stateFile, {
    status: normalized.validation.complete ? 'complete' : 'incomplete',
    runId,
    updatedAt: normalized.capturedAt,
    rawFile,
    dataFile,
    validation: normalized.validation,
  });
  logEvent(eventsFile, { event: 'finished', validation: normalized.validation, rawFile, dataFile });
  if (!normalized.validation.complete) process.exitCode = 2;
}

const isDirect = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isDirect) await main();
