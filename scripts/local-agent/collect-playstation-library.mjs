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
const probePages = Number(args.get('probe-pages') || 0);
const maxPages = Number(args.get('max-pages') || 60);
const runId = stamp();
const rawFile = `${ROOT}/raw/playstation-library-${runId}.json`;
const dataFile = `${ROOT}/data/playstation-library.json`;
const stateFile = `${ROOT}/state/playstation-library-state.json`;
const eventsFile = `${ROOT}/reports/playstation-library-events.jsonl`;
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

function summarizeRecords(records) {
  return {
    count: records.length,
    statusCounts: countBy(records, (record) => record.status == null ? 'pending' : String(record.status)),
    typeCounts: countBy(records, (record) => record.type || 'unknown'),
    hostCounts: countBy(records, (record) => hostOf(record.url)),
    apiLike: records.filter((record) => ['Fetch', 'XHR', 'Document'].includes(record.type)).map((record) => ({
      sequence: record.sequence,
      method: record.method,
      type: record.type,
      status: record.status,
      url: record.url,
      hasPostData: record.hasPostData,
      postDataPreview: record.postDataPreview,
    })),
  };
}

function summarizeNetwork(session) {
  const records = session.exportNetworkRecords();
  const interesting = records.filter((record) => /playstation\.com|np\.playstation|sony/i.test(record.url || ''));
  return {
    totalRequests: records.length,
    playstationRequests: interesting.length,
    statusCounts: countBy(interesting, (record) => record.status == null ? 'pending' : String(record.status)),
    typeCounts: countBy(interesting, (record) => record.type || 'unknown'),
    hostCounts: countBy(interesting, (record) => hostOf(record.url)),
    purchasedGameListRequests: interesting.filter((record) => /getPurchasedGameList/i.test(record.url || '')).map((record) => ({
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

const extractExpression = `(() => {
  function cleanGame(game) {
    return {
      typename: game.__typename || null,
      conceptId: game.conceptId || null,
      entitlementId: game.entitlementId || null,
      productId: game.productId || null,
      titleId: game.titleId || null,
      name: game.name || null,
      platform: game.platform || null,
      membership: game.membership || null,
      isActive: game.isActive ?? null,
      isDownloadable: game.isDownloadable ?? null,
      isPreOrder: game.isPreOrder ?? null,
      imageUrl: game.image?.url || null,
    };
  }
  const firstAnchor = document.querySelector('a[data-qa="collection-game-list-product#store-link"]');
  let result = null;
  if (firstAnchor) {
    const key = Object.keys(firstAnchor).find((candidate) => candidate.startsWith('__reactInternalInstance') || candidate.startsWith('__reactFiber$'));
    let fiber = key && firstAnchor[key];
    let found = null;
    for (let depth = 0; fiber && depth < 38; depth++, fiber = fiber.return) {
      if (Array.isArray(fiber.memoizedProps?.games) && fiber.memoizedProps.games.length) {
        found = { fiber, depth };
        break;
      }
    }
    if (found) {
      let fiber = found.fiber;
      let subscriptionStatus = null;
      let backwardsCompatibility = null;
      for (let depth = found.depth; fiber && depth < 46; depth++, fiber = fiber.return) {
        subscriptionStatus ||= fiber.memoizedProps?.subscriptionStatus || null;
        backwardsCompatibility ||= fiber.memoizedProps?.backwardsCompatibility || null;
      }
      result = {
        depth: found.depth,
        games: found.fiber.memoizedProps.games.map(cleanGame),
        filter: found.fiber.memoizedProps.filter || null,
        subscriptionStatus,
        backwardsCompatibility,
      };
    }
  }
  const anchors = [...document.querySelectorAll('a[data-qa="collection-game-list-product#store-link"]')].map((anchor) => {
    let telemetry = null;
    try { telemetry = JSON.parse(anchor.getAttribute('data-telemetry-meta') || 'null'); } catch {}
    return {
      href: anchor.href,
      text: (anchor.innerText || '').trim(),
      telemetry,
    };
  });
  const activeButton = [...document.querySelectorAll('button.psw-page-button')].find((button) => button.className.includes('psw-is-active'));
  const pageButtons = [...document.querySelectorAll('button.psw-page-button')].map((button) => button.innerText.trim()).filter(Boolean);
  const heading = document.body.innerText.split('\\n').find((line) => line.startsWith('Purchased (')) || null;
  const countMatch = heading?.match(/of\\s+([0-9,]+)/);
  return {
    href: location.href,
    title: document.title,
    readyState: document.readyState,
    heading,
    totalCount: countMatch ? Number(countMatch[1].replace(/,/g, '')) : null,
    activePage: Number(activeButton?.innerText || 0) || null,
    pageButtons,
    react: result,
    anchors,
    scrollY,
    bodyPreview: (document.body?.innerText || '').slice(0, 900),
  };
})()`;

function keyFor(game) {
  return [game.entitlementId || game.productId || 'unknown', game.titleId || 'no-title', game.platform || 'no-platform'].join('|');
}

function mergeGames(items, games) {
  let added = 0;
  for (const game of games || []) {
    const key = keyFor(game);
    if (!items.has(key)) added++;
    items.set(key, {
      source: 'playstation-library',
      key,
      ...game,
      storeUrl: game.productId ? `https://store.playstation.com/en-gb/product/${game.productId}` : null,
    });
  }
  return { added };
}

function playstationKey(game) {
  return game?.key || keyFor(game || {});
}

function deriveProducts(items) {
  const products = new Map();
  for (const item of items.values()) {
    const key = item.productId || item.entitlementId || item.key;
    if (!products.has(key)) {
      products.set(key, {
        productId: item.productId || null,
        name: item.name,
        storeUrl: item.storeUrl,
        memberships: [],
        platformVariants: [],
      });
    }
    const product = products.get(key);
    if (item.membership && !product.memberships.includes(item.membership)) product.memberships.push(item.membership);
    product.platformVariants.push({
      platform: item.platform,
      titleId: item.titleId,
      entitlementId: item.entitlementId,
      conceptId: item.conceptId,
      isActive: item.isActive,
      isDownloadable: item.isDownloadable,
      isPreOrder: item.isPreOrder,
      imageUrl: item.imageUrl,
    });
  }
  return [...products.values()];
}

const interrupted = abortSignalFromProcess('playstation-library-collector');
const session = await PageSession.open(args.get('match') || 'library.playstation.com/recently-purchased');
await session.enableNetwork({ maxEvents: 5000 });
logEvent({ event: 'started', target: { id: session.target.id, url: session.target.url }, maxPages, probePages });

const raw = {
  schemaVersion: 1,
  source: 'playstation-library',
  runId,
  startedAt: new Date().toISOString(),
  target: { id: session.target.id, title: session.target.title, url: session.target.url },
  collectionMethod: 'brave-cdp-existing-tab-native-pagination-plus-react-game-list-state',
  probePages: [],
  pageSamples: [],
  warnings: [],
  network: null,
  finishedAt: null,
};

let previousItems = [];
if (incrementalPlan.mode === 'incremental') {
  const previousData = readJson(incrementalPlan.previous.state?.dataFile || dataFile, null);
  previousItems = Array.isArray(previousData?.items) ? previousData.items : [];
  if (!previousItems.length) {
    incrementalPlan.mode = 'full';
    incrementalPlan.fallbackReason = 'previous-data-missing';
  }
}
const items = new Map();
mergeGames(items, previousItems);
const scannedRows = [];
const seenPages = new Map();
let stoppedReason = 'completed';
let totalPages = null;
let expectedTotal = null;

const checkpoint = (status, extra = {}) => {
  raw.network = summarizeNetwork(session);
  writeJsonAtomic(rawFile, { ...raw, items: [...items.values()] });
  writeJsonAtomic(stateFile, {
    status,
    runId,
    updatedAt: new Date().toISOString(),
    rawFile,
    pages: seenPages.size,
    totalPages,
    expectedTotal,
    items: items.size,
    stoppedReason: extra.stoppedReason || null,
  });
};

const first = await session.evaluate(extractExpression);
if (botOrSessionWarning(first.bodyPreview)) throw new Error(`PlayStation page shows a session/bot warning: ${first.bodyPreview.slice(0, 160)}`);
logEvent({ event: 'initial-inspection', href: first.href, heading: first.heading, activePage: first.activePage, cards: first.anchors.length, reactGames: first.react?.games?.length || 0, firstGames: first.react?.games?.slice(0, 3).map((game) => ({ name: game.name, platform: game.platform, titleId: game.titleId })) });
if (!first.react?.games?.length) throw new Error('Could not read PlayStation purchased games from React page state');

if ((first.activePage || 1) !== 1) {
  const firstPageUrl = new URL('/recently-purchased/1', session.target.url).toString();
  logEvent({ event: 'navigate-first-page', fromPage: first.activePage || null, url: firstPageUrl });
  await session.navigate(firstPageUrl);
  const started = Date.now();
  let settled = null;
  while (Date.now() - started < 15000) {
    await sleep(600);
    try { settled = await session.evaluate(extractExpression, 5000); } catch {}
    if ((settled?.activePage || 0) === 1 && settled.react?.games?.length) break;
  }
  if ((settled?.activePage || 0) !== 1 || !settled.react?.games?.length) throw new Error(`Could not return PlayStation purchased-library tab to page 1; observed page ${settled?.activePage || 'unknown'}`);
  await sleep(jitter(900, 500));
}

for (let pageIndex = 0; pageIndex < maxPages; pageIndex++) {
  const beforeNetwork = session.networkCursor();
  const page = await session.evaluate(extractExpression);
  if (botOrSessionWarning(page.bodyPreview)) {
    stoppedReason = 'bot-or-session-warning';
    raw.warnings.push({ type: stoppedReason, preview: page.bodyPreview.slice(0, 240) });
    logEvent({ event: 'abort-warning', type: stoppedReason });
    break;
  }
  const activePage = page.activePage || pageIndex + 1;
  expectedTotal ||= page.totalCount;
  if (!totalPages) {
    const numericButtons = page.pageButtons.map((label) => Number(label)).filter(Number.isFinite);
    totalPages = Math.max(...numericButtons, activePage);
    if (expectedTotal) totalPages = Math.max(totalPages, Math.ceil(expectedTotal / 24));
  }
  scannedRows.push(...(page.react?.games || []));
  const merge = mergeGames(items, page.react?.games || []);
  const network = session.networkSince(beforeNetwork);
  const sample = {
    activePage,
    href: page.href,
    heading: page.heading,
    totalCount: page.totalCount,
    reactGames: page.react?.games?.length || 0,
    domCards: page.anchors.length,
    added: merge.added,
    collected: items.size,
    firstGames: (page.react?.games || []).slice(0, 3).map((game) => ({ name: game.name, platform: game.platform, productId: game.productId, titleId: game.titleId, membership: game.membership })),
    memberships: countBy(page.react?.games || [], (game) => game.membership || 'none'),
    network: summarizeRecords(network),
  };
  seenPages.set(activePage, sample);
  raw.pageSamples.push(sample);
  if (activePage <= 3) raw.probePages.push(sample);
  logEvent({ event: 'page-sample', ...sample });
  checkpoint('running');

  if (incrementalPlan.mode === 'incremental'
    && incrementalPlan.checkpoint?.boundaryKeys?.length
    && (page.react?.games || []).some((game) => incrementalPlan.checkpoint.boundaryKeys.includes(playstationKey(game)))) {
    stoppedReason = 'reached-incremental-checkpoint';
    break;
  }

  const networkSummary = summarizeNetwork(session);
  const severe = networkSummary.failures.find((failure) => failure.status === 429 || failure.status === 403 || failure.status === 418);
  if (severe) {
    stoppedReason = `http-${severe.status}`;
    raw.warnings.push({ type: 'http-severe-status', failure: severe, page: activePage });
    logEvent({ event: 'abort-warning', type: stoppedReason, page: activePage, url: severe.url });
    break;
  }
  if (interrupted()) {
    stoppedReason = 'interrupted';
    break;
  }
  if (probePages && activePage >= probePages) {
    stoppedReason = `probe-${probePages}-pages`;
    break;
  }
  if (activePage >= totalPages) {
    stoppedReason = 'completed-last-page';
    break;
  }

  const clickNetworkCursor = session.networkCursor();
  const clicked = await session.evaluate(`(() => {
    const next = [...document.querySelectorAll('button[aria-label="Go to next page"]')].find((button) => !button.disabled);
    if (!next) return false;
    next.click();
    return true;
  })()`);
  if (!clicked) {
    stoppedReason = 'next-button-missing';
    raw.warnings.push({ type: stoppedReason, page: activePage });
    break;
  }
  const waitStarted = Date.now();
  let settled = null;
  while (Date.now() - waitStarted < 10000) {
    await sleep(500);
    settled = await session.evaluate(extractExpression);
    if ((settled.activePage || activePage) === activePage + 1 && settled.react?.games?.length) break;
  }
  const clickNetwork = session.networkSince(clickNetworkCursor);
  raw.pageSamples.at(-1).navigationNetwork = summarizeRecords(clickNetwork);
  if ((settled?.activePage || activePage) !== activePage + 1) {
    stoppedReason = 'pagination-no-progress';
    raw.warnings.push({ type: stoppedReason, page: activePage, observedPage: settled?.activePage || null });
    logEvent({ event: 'abort-warning', type: stoppedReason, page: activePage, observedPage: settled?.activePage || null });
    break;
  }
  await sleep(jitter(1350, 900));
}

raw.finishedAt = new Date().toISOString();
raw.stoppedReason = stoppedReason;
raw.network = summarizeNetwork(session);
raw.networkRecords = session.exportNetworkRecords();
let itemList = [...items.values()];
const merge = incrementalPlan.mode === 'incremental' ? mergeKeyedRows(scannedRows, previousItems, playstationKey) : null;
if (merge) {
  const order = new Map(merge.rows.map((row, index) => [playstationKey(row), index]));
  itemList = itemList.sort((a, b) => (order.get(a.key) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.key) ?? Number.MAX_SAFE_INTEGER));
  merge.mergedRows = itemList.length;
}
const fullScanComplete = expectedTotal != null && itemList.length >= expectedTotal && /^completed/.test(stoppedReason);
const incrementalComplete = incrementalPlan.mode === 'incremental' && stoppedReason === 'reached-incremental-checkpoint' && itemList.length > 0;
raw.validation = {
  expectedTotal,
  totalPages,
  scanMode: incrementalPlan.mode,
  pagesCollected: seenPages.size,
  scannedItems: scannedRows.length,
  previousItems: previousItems.length,
  itemCount: itemList.length,
  uniqueProductIds: new Set(itemList.map((item) => item.productId).filter(Boolean)).size,
  uniqueTitleIds: new Set(itemList.map((item) => item.titleId).filter(Boolean)).size,
  membershipCounts: countBy(itemList, (item) => item.membership || 'none'),
  platformCounts: countBy(itemList, (item) => item.platform || 'unknown'),
  complete: fullScanComplete || incrementalComplete,
};
const checkpointMetadata = buildCheckpoint({
  source: 'playstation-library',
  scanMode: incrementalPlan.mode,
  rows: itemList,
  keyOf: playstationKey,
  titleOf: (row) => row.name || null,
  ordering: {
    field: null,
    direction: 'descending acquisition/purchase order',
    parameter: '/recently-purchased/<page>; no exposed sort control',
    reliability: 'observed-page-order-without-row-date-field',
    stopRule: 'scan newest-first until any checkpoint boundary row key appears; overlap rows are merged by entitlementId/productId + titleId + platform',
  },
  previousCheckpoint: incrementalPlan.checkpoint,
  mergedRowCount: itemList.length,
  stopReason: stoppedReason,
  notes: ['PlayStation rows do not expose acquisition dates. Incremental scans are addition/update-oriented; periodic full scans are required to reconcile removals, PS Plus/state transitions and ordering drift outside the overlap.'],
});
writeJsonAtomic(rawFile, { ...raw, items: itemList });

const products = deriveProducts(items);
writeJsonAtomic(dataFile, {
  schemaVersion: 1,
  source: 'playstation-library',
  capturedAt: raw.finishedAt,
  sourceUrl: 'https://library.playstation.com/recently-purchased',
  collectionMethod: raw.collectionMethod,
  coverage: {
    expectedTotal,
    totalPages,
    pagesCollected: seenPages.size,
    itemCount: raw.validation.itemCount,
    uniqueProductIds: raw.validation.uniqueProductIds,
    uniqueTitleIds: raw.validation.uniqueTitleIds,
    membershipCounts: raw.validation.membershipCounts,
    platformCounts: raw.validation.platformCounts,
    notes: [
      'Rows are entitlement/platform variants, so one game can appear once for PS4 and once for PS5.',
      'membership=PS_PLUS distinguishes subscription-linked entitlements from direct purchase rows where Sony exposes that distinction.',
      'The collector uses the existing authenticated browser session and native pagination; it does not call GraphQL out-of-context.',
      'The purchased surface is observed newest-first but rows do not expose acquisition dates or a sort parameter. Incremental scans use exact row-key boundary overlap and are not a substitute for periodic full reconciliation.',
    ],
    incremental: {
      mode: incrementalPlan.mode,
      requested: incrementalPlan.requested,
      fallbackReason: incrementalPlan.fallbackReason,
      merge,
      checkpoint: checkpointMetadata,
    },
  },
  validation: raw.validation,
  items: itemList,
  products,
  warnings: raw.warnings,
});
writeJsonAtomic(stateFile, {
  status: stoppedReason,
  runId,
  updatedAt: raw.finishedAt,
  rawFile,
  dataFile,
  validation: raw.validation,
  incremental: incrementalStateBlock({
    plan: incrementalPlan,
    checkpoint: checkpointMetadata,
    merge,
    implementation: '/recently-purchased/<page>; stop when a checkpoint boundary row key appears',
  }),
});
logEvent({ event: 'finished', stoppedReason, validation: raw.validation, rawFile, dataFile });
session.close();
if (!raw.validation.complete && !probePages) process.exitCode = 2;
