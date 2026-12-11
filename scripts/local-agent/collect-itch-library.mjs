#!/usr/bin/env node
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { appendJsonl, PageSession, stamp, writeJsonAtomic, abortSignalFromProcess, outputRootFromArgv, parseArgs, readJson } from './cdp.mjs';
import { countBy, summarizeNetworkRecords, titleKey } from './ownership-utils.mjs';
import { buildCheckpoint, incrementalStateBlock, mergeKeyedRows, resolveIncrementalPlan } from './incremental.mjs';

const SOURCE_URL = 'https://itch.io/my-purchases';
const PAGE_PATH = '/my-purchases';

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
      hasPurchasesHeader: /Bought, claimed & gifts/.test(text),
      hasGameCells: !!document.querySelector('.game_cell[data-game_id]'),
      gameCellCount: document.querySelectorAll('.game_cell[data-game_id]').length,
      hasNextPage: !!document.querySelector('a[href*="page="]'),
      textPreview: text.slice(0, 500),
    };
  })()`;
}

function scanExpression({ maxPages, probePages, delayMs, stopBeforeDate = null }) {
  return `(async()=>{
    const sleep=(ms)=>new Promise((resolve)=>setTimeout(resolve,ms));
    const options=${JSON.stringify({ maxPages, probePages, delayMs, stopBeforeDate })};
    function projectUrlFromDownload(value){
      if(!value)return null;
      try{
        const url=new URL(value,location.origin);
        url.pathname=url.pathname.replace(/\\/download\\/[^/]+\\/?$/,'');
        url.search='';
        url.hash='';
        return url.toString();
      }catch{return null}
    }
    function parseItems(doc,page,carriedDate){
      let currentDate=carriedDate||null;
      const rows=[];
      for(const cell of [...doc.querySelectorAll('.game_cell')]){
        const dateText=cell.querySelector('.date_header span[title]')?.getAttribute('title')||null;
        if(dateText)currentDate=dateText;
        const titleAnchor=cell.querySelector('.game_title a.title[href], a.title.game_link[href]');
        const title=(titleAnchor?.textContent||'').trim();
        if(!title)continue;
        const downloadHref=titleAnchor.getAttribute('href')||null;
        const projectUrl=projectUrlFromDownload(downloadHref)||downloadHref;
        let projectPath=null;
        let creatorSlug=null;
        try{
          const parsed=new URL(projectUrl,location.origin);
          projectPath=parsed.pathname.replace(/^\\/+|\\/+$/g,'')||null;
          creatorSlug=parsed.hostname.endsWith('.itch.io')?parsed.hostname.slice(0,-'.itch.io'.length):null;
        }catch{}
        const authorAnchor=cell.querySelector('.game_author a[href]');
        const image=cell.querySelector('.game_thumb img, img');
        rows.push({
          page,
          gameId:cell.getAttribute('data-game_id')||cell.getAttribute('data-game-id')||null,
          title,
          creator:(authorAnchor?.textContent||'').trim()||null,
          creatorSlug,
          creatorUrl:authorAnchor?new URL(authorAnchor.getAttribute('href'),location.origin).toString():null,
          acquiredOn:dateText||currentDate||null,
          projectUrl,
          projectPath,
          imageUrl:image?.getAttribute('src')||image?.getAttribute('data-lazy_src')||null,
          downloadLinkPresent:!!downloadHref,
          downloadTokenExported:false,
        });
      }
      return {rows,carriedDate:currentDate};
    }
    const pages=[];
    let carriedDate=null;
    let stopReason='completed';
    const limit=options.probePages||options.maxPages;
    for(let page=1;page<=limit;page++){
      const response=await fetch('${PAGE_PATH}?page='+page,{credentials:'same-origin',headers:{Accept:'text/html'}});
      const text=await response.text();
      if(!response.ok){
        stopReason='http-'+response.status;
        pages.push({page,status:response.status,length:text.length,items:[],itemCount:0,error:true});
        break;
      }
      const doc=new DOMParser().parseFromString(text,'text/html');
      const parsed=parseItems(doc,page,carriedDate);
      carriedDate=parsed.carriedDate;
      const checkpointIndex=options.stopBeforeDate
        ? parsed.rows.findIndex((row)=>row.acquiredOn&&row.acquiredOn<options.stopBeforeDate)
        : -1;
      const reachedCheckpoint=checkpointIndex>=0;
      const pageRows=reachedCheckpoint?parsed.rows.slice(0,checkpointIndex):parsed.rows;
      const nextLink=doc.querySelector('a[href*="page="]')?.getAttribute('href')||null;
      pages.push({
        page,
        status:response.status,
        length:text.length,
        itemCount:pageRows.length,
        sourceRowCount:parsed.rows.length,
        items:pageRows,
        nextPagePresent:!!nextLink,
        reachedIncrementalCheckpoint:reachedCheckpoint,
        loginPage:!!doc.querySelector('form[action*="login"]'),
      });
      if(reachedCheckpoint){stopReason='reached-incremental-checkpoint';break}
      if(parsed.rows.length===0){stopReason='empty-page';break}
      if(!nextLink){stopReason='no-next-page-link';break}
      if(page<limit)await sleep(options.delayMs+Math.floor(Math.random()*180));
    }
    if(stopReason==='completed')stopReason='max-pages-reached';
    return {pages,stopReason,truncated:!!options.probePages&&stopReason!=='empty-page'&&stopReason!=='no-next-page-link'};
  })()`;
}

function pagesFor(capture) {
  return capture?.result?.pages || capture?.pages || [];
}

function rowsFor(capture) {
  if (Array.isArray(capture?.mergedRows)) return capture.mergedRows;
  return pagesFor(capture).flatMap((page) => page.items || []);
}

function itchRowKey(row) {
  if (row?.gameId && row?.acquiredOn) return `game:${row.gameId}:acquired:${row.acquiredOn}`;
  if (row?.gameId) return `game:${row.gameId}`;
  if (row?.title && row?.acquiredOn) return `title:${titleKey(row.title)}:acquired:${row.acquiredOn}`;
  return null;
}

export function normalizeItchCapture(capture, { capturedAt = null, rowsOverride = null, scanMode = 'full' } = {}) {
  const pages = pagesFor(capture);
  const scannedRows = pages.flatMap((page) => page.items || []);
  const rows = rowsOverride || scannedRows;
  const warnings = [];
  const stopReason = capture?.result?.stopReason || capture?.stopReason || null;
  if (!['empty-page', 'no-next-page-link', 'reached-incremental-checkpoint', 'normalized-from-input'].includes(stopReason)) {
    warnings.push({ type: 'itch-scan-incomplete', stopReason });
  }
  if (capture?.result?.truncated || capture?.truncated) warnings.push({ type: 'probe-truncated' });
  for (const page of pages) {
    if (page.error || page.loginPage) warnings.push({ type: 'itch-page-error', page: page.page, status: page.status || null, loginPage: !!page.loginPage });
  }

  const byKey = new Map();
  let exactIdRows = 0;
  let titleOnlyRows = 0;
  for (const row of rows) {
    if (!row?.title) continue;
    if (row.gameId) exactIdRows += 1;
    else titleOnlyRows += 1;
    const key = row.gameId ? `id:${row.gameId}` : `title:${titleKey(row.title)}`;
    if (!byKey.has(key)) {
      byKey.set(key, {
        source: 'itch',
        sourceId: row.gameId || null,
        title: row.title,
        owned: true,
        ownershipEvidence: 'itch-my-purchases',
        storeUrl: row.projectUrl || null,
        platform: {
          creator: row.creator || null,
          creatorSlug: row.creatorSlug || null,
          creatorUrl: row.creatorUrl || null,
          projectPath: row.projectPath || null,
          imageUrl: row.imageUrl || null,
          acquisitionDates: [],
          pages: [],
          contentKind: 'unknown-itch-item',
          heterogeneousItemWarning: true,
        },
        evidenceRows: [],
      });
    }
    const item = byKey.get(key);
    if (row.acquiredOn && !item.platform.acquisitionDates.includes(row.acquiredOn)) item.platform.acquisitionDates.push(row.acquiredOn);
    if (!item.platform.pages.includes(row.page)) item.platform.pages.push(row.page);
    item.evidenceRows.push({
      page: row.page,
      acquiredOn: row.acquiredOn || null,
      downloadLinkPresent: !!row.downloadLinkPresent,
    });
  }
  const items = [...byKey.values()].map((item) => ({
    ...item,
    platform: {
      ...item.platform,
      acquisitionDates: item.platform.acquisitionDates.sort(),
      firstAcquiredOn: item.platform.acquisitionDates.slice().sort()[0] || null,
      lastAcquiredOn: item.platform.acquisitionDates.slice().sort().at(-1) || null,
      pages: item.platform.pages.sort((a, b) => a - b),
    },
  })).sort((a, b) => a.title.localeCompare(b.title));
  const duplicateRows = rows.length - items.length;
  const validation = {
    pages: pages.length,
    scanMode,
    scannedItemRows: scannedRows.length,
    itemRows: rows.length,
    ownershipRows: items.length,
    uniqueGameIds: new Set(items.map((item) => item.sourceId).filter(Boolean)).size,
    exactIdRows,
    titleOnlyRows,
    duplicateRows,
    acquisitionDateRows: rows.filter((row) => row.acquiredOn).length,
    creatorCounts: countBy(items, (item) => item.platform.creator || 'unknown'),
    stopReason,
    complete: pages.length > 0
      && ['empty-page', 'no-next-page-link', 'reached-incremental-checkpoint'].includes(stopReason)
      && !warnings.some((warning) => warning.type === 'itch-page-error' || warning.type === 'probe-truncated'),
  };
  warnings.push({
    type: 'heterogeneous-library',
    detail: 'itch purchases/libraries routinely include games, asset packs, tabletop material, documents, tools and other project types. The my-purchases rows expose exact project/game IDs but not a reliable content-type classification; preserve them as ownership evidence without claiming every row is a video game.',
  });
  return {
    schemaVersion: 1,
    source: 'itch-library',
    capturedAt: capturedAt || capture?.finishedAt || capture?.capturedAt || new Date().toISOString(),
    sourceUrl: SOURCE_URL,
    collectionMethod: capture?.collectionMethod || 'brave-cdp-existing-tab-itch-my-purchases-html-pages',
    endpoint: `${PAGE_PATH}?page=<n>`,
    coverage: {
      ...validation,
      notes: [
        'The my-purchases page is explicit HTML pagination at /my-purchases?page=<n>, despite the visual infinite-library feel; fetch pages serially until an empty page or missing next-page link.',
        'Rows expose exact numeric itch project/game IDs through data-game_id. The download href contains a per-user download token; collectors must strip it and export only the canonical project URL.',
        'Date headers are grouped: only the first row in each date group carries the header, so parsing must carry the current date forward, including across page boundaries. The default order is observed newest acquisition first; there is no exposed sort parameter. Incremental scans re-scan the checkpoint date and stop at the first older date group/row before merging with the previous complete private baseline.',
        'Rows do not reliably classify games versus asset packs/tabletop/documents/tools. Keep the item heterogeneity explicit in downstream evidence.',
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
  const delayMs = Number(args.get('delay-ms') || 260);
  const stopBeforeDate = incrementalPlan?.mode === 'incremental' ? incrementalPlan.checkpoint?.newestObservedAt || null : null;
  const interrupted = abortSignalFromProcess('itch-library-collector');
  const session = await PageSession.open(args.get('match') || 'itch.io/my-purchases');
  await session.enableNetwork({ maxEvents: 3000 });
  logEvent(eventsFile, { event: 'started', target: { id: session.target.id, url: session.target.url }, maxPages, probePages });
  const readiness = await session.evaluate(readinessExpression());
  logEvent(eventsFile, { event: 'readiness', ...readiness, textPreview: undefined });
  if (!readiness.hasPurchasesHeader || !readiness.hasGameCells) {
    session.close();
    throw new Error('itch my-purchases library is not rendered in the matched existing tab; open https://itch.io/my-purchases first');
  }
  const raw = {
    schemaVersion: 1,
    source: 'itch-library',
    runId,
    startedAt: new Date().toISOString(),
    target: { id: session.target.id, title: session.target.title, url: session.target.url },
    collectionMethod: 'brave-cdp-existing-tab-itch-my-purchases-html-pages',
    endpoint: `${PAGE_PATH}?page=<n>`,
    readiness: { ...readiness, textPreview: undefined },
    result: null,
    warnings: [],
    network: null,
    networkRecords: [],
    finishedAt: null,
    stoppedReason: 'completed',
  };
  if (interrupted()) raw.stoppedReason = 'interrupted-before-scan';
  else raw.result = await session.evaluate(scanExpression({ maxPages, probePages, delayMs, stopBeforeDate }), Math.max(30000, (maxPages + 8) * 1000));
  raw.finishedAt = new Date().toISOString();
  raw.stoppedReason = raw.result?.stopReason || raw.stoppedReason;
  const records = session.exportNetworkRecords();
  raw.network = summarizeNetworkRecords(records, /itch\.io|itch\.zone/i);
  raw.networkRecords = records;
  session.close();
  return raw;
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const outputRoot = outputRootFromArgv(argv);
  const runId = stamp();
  const rawFile = `${outputRoot}/raw/itch-library-${runId}.json`;
  const dataFile = `${outputRoot}/data/itch-library.json`;
  const stateFile = `${outputRoot}/state/itch-library-state.json`;
  const eventsFile = `${outputRoot}/reports/itch-library-events.jsonl`;
  const usingInput = !!args.get('input');
  const incrementalPlan = usingInput
    ? { requested: false, mode: 'full', checkpoint: null, previous: { state: null, checkpoint: null }, fallbackReason: 'normalizing-input-file' }
    : resolveIncrementalPlan({ args, stateFile });
  let previousRows = [];
  if (incrementalPlan.mode === 'incremental') {
    previousRows = rowsFor(readJson(incrementalPlan.previous.state?.rawFile, null));
    if (!previousRows.length) {
      incrementalPlan.mode = 'full';
      incrementalPlan.fallbackReason = 'previous-evidence-missing';
    }
  }
  let raw;
  if (usingInput) {
    raw = readJson(args.get('input'));
    if (!raw) throw new Error(`Could not read itch capture input: ${args.get('input')}`);
    raw = { ...raw, runId: raw.runId || runId, stoppedReason: raw.stoppedReason || 'normalized-from-input' };
  } else {
    raw = await collectLive({ args, runId, eventsFile, incrementalPlan });
  }

  const scannedRows = rowsFor(raw);
  let merge = null;
  let rowsForNormalization = null;
  if (incrementalPlan.mode === 'incremental') {
    merge = mergeKeyedRows(scannedRows, previousRows, itchRowKey);
    rowsForNormalization = merge.rows;
  }

  const normalized = normalizeItchCapture(raw, {
    capturedAt: raw.finishedAt || raw.capturedAt,
    rowsOverride: rowsForNormalization,
    scanMode: incrementalPlan.mode,
  });
  const checkpoint = buildCheckpoint({
    source: 'itch-library',
    scanMode: incrementalPlan.mode,
    rows: rowsForNormalization || scannedRows,
    keyOf: itchRowKey,
    titleOf: (row) => row.title || null,
    timeOf: (row) => row.acquiredOn || null,
    ordering: {
      field: 'acquiredOn',
      direction: 'descending',
      parameter: '/my-purchases?page=<n>; no exposed sort parameter, default acquisition-date groups are newest-first',
      reliability: 'observed-grouped-page-order',
      stopRule: 'scan complete rows for checkpoint.newestObservedAt, then stop at the first row whose acquisition date is older; same-date rows are rescanned as overlap',
    },
    previousCheckpoint: incrementalPlan.checkpoint,
    mergedRowCount: merge?.mergedRows ?? scannedRows.length,
    stopReason: raw.result?.stopReason || raw.stoppedReason || null,
    notes: ['itch rows expose date-only acquisition evidence and no unique purchase-event ID. Incremental merging keys rows by game ID plus acquisition date, so multiple same-day acquisitions of the same project collapse into one ownership-evidence row; this does not change ownership meaning.'],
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
      scannedRows: scannedRows.length,
      previousRows: merge.previousRows,
      overlapRows: merge.overlapRows,
      mergedRows: merge.mergedRows,
    };
    raw.mergedRows = merge.rows;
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
      implementation: 'default newest-first /my-purchases?page=<n>; stop on first acquiredOn older than checkpoint.newestObservedAt',
    }),
  });
  logEvent(eventsFile, { event: 'finished', validation: normalized.validation, rawFile, dataFile });
  if (!normalized.validation.complete) process.exitCode = 2;
}

const isDirect = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isDirect) await main();
