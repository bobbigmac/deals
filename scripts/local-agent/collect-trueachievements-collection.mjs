#!/usr/bin/env node
import { appendJsonl, PageSession, sleep, jitter, stamp, writeJsonAtomic, abortSignalFromProcess, outputRootFromArgv } from './cdp.mjs';
import { incrementalStateBlock } from './incremental.mjs';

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
const maxPages = Number(args.get('max-pages') || 75);
const runId = stamp();
const rawFile = `${ROOT}/raw/trueachievements-collection-${runId}.json`;
const dataFile = `${ROOT}/data/trueachievements-collection.json`;
const stateFile = `${ROOT}/state/trueachievements-collection-state.json`;
const eventsFile = `${ROOT}/reports/trueachievements-collection-events.jsonl`;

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
      encodedDataLength: record.encodedDataLength,
      failed: record.failed,
      errorText: record.errorText || null,
    })),
  };
}

function summarizeNetwork(session) {
  const records = session.exportNetworkRecords();
  const interesting = records.filter((record) => /trueachievements\.com/i.test(record.url || ''));
  return {
    totalRequests: records.length,
    trueAchievementsRequests: interesting.length,
    statusCounts: countBy(interesting, (record) => record.status == null ? 'pending' : String(record.status)),
    typeCounts: countBy(interesting, (record) => record.type || 'unknown'),
    hostCounts: countBy(interesting, (record) => hostOf(record.url)),
    navigationLikeRequests: interesting.filter((record) => ['Fetch', 'XHR', 'Document'].includes(record.type)).map((record) => ({
      sequence: record.sequence,
      method: record.method,
      type: record.type,
      status: record.status,
      url: record.url,
      finished: record.finished,
      failed: record.failed,
      encodedDataLength: record.encodedDataLength,
    })).slice(0, 160),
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
  return /captcha|verify you are human|unusual activity|sign in again|rate limit|too many requests|temporarily blocked|cloudflare/i.test(text || '');
}

const extractExpression = `(() => {
  function numberPair(text) {
    const parts = (text || '').split('/').map((part) => Number(part.replace(/[^0-9.]/g, '')));
    return { earned: Number.isFinite(parts[0]) ? parts[0] : null, total: Number.isFinite(parts[1]) ? parts[1] : null, raw: (text || '').trim() || null };
  }
  function cellText(cell) {
    return (cell?.textContent || '').trim().replace(/\\s+/g, ' ') || null;
  }
  const rows = [...document.querySelectorAll('table tbody tr.odd, table tbody tr.even')].map((tr) => {
    const titleLink = tr.querySelector('td.smallgame a');
    const ownershipCell = tr.querySelector('td[id^="tdOwnershipStatus_"]');
    const playStatusCell = tr.querySelector('td[id^="tdPlayStatus_"]');
    const platformImage = tr.querySelector('td[id^="tdPlatform_"] img');
    const editLink = tr.querySelector('a[id^="btnEditGameDetails_"]');
    const idSource = ownershipCell?.id || editLink?.id || '';
    const idMatch = idSource.match(/(\\d+)$/);
    const ratingSelect = tr.querySelector('select[id^="ddlGamerGameRating_"]');
    const cells = [...tr.cells];
    const image = tr.querySelector('td.gamethumb img');
    const notesImage = cells[15]?.querySelector('img');
    const contestImage = cells[14]?.querySelector('img');
    return {
      gameId: idMatch ? Number(idMatch[1]) : null,
      title: titleLink?.textContent?.trim() || image?.alt || null,
      gameUrl: titleLink?.href || null,
      imageUrl: image?.src || null,
      platform: platformImage?.alt || platformImage?.title || null,
      taScore: numberPair(cells[3]?.textContent),
      gamerscore: numberPair(cells[4]?.textContent),
      achievements: numberPair(cells[5]?.textContent),
      completionPercent: Number((cells[6]?.textContent || '').replace(/[^0-9.]/g, '')) || null,
      myRating: ratingSelect?.value && ratingSelect.value !== '-' ? Number(ratingSelect.value) : null,
      timePlayed: cellText(cells[8]),
      startedText: cellText(cells[9]),
      completedText: cellText(cells[10]),
      lastWinText: cellText(cells[11]),
      ownership: cellText(ownershipCell),
      playStatus: cellText(playStatusCell),
      contests: contestImage ? (contestImage.alt || contestImage.title || true) : null,
      notes: notesImage ? (notesImage.alt || notesImage.title || true) : null,
    };
  }).filter((row) => row.title || row.gameId);
  const current = document.querySelector('.pagination .current a, .current a');
  const numericLinks = [...document.querySelectorAll('a')].map((a) => ({ text: (a.textContent || '').trim(), onclick: a.getAttribute('onclick') || '', parentClass: a.parentElement?.className || '' })).filter((a) => /^\\d+$/.test(a.text) && a.onclick.includes('oGameCollectionP'));
  const totalPages = Math.max(0, ...numericLinks.map((a) => Number(a.text)));
  const text = document.body?.innerText || document.body?.textContent || '';
  return {
    href: location.href,
    title: document.title,
    readyState: document.readyState,
    activePage: Number((current?.textContent || '').trim()) || null,
    totalPages: totalPages || null,
    rows,
    textPreview: text.slice(0, 1000),
    visibility: document.visibilityState,
  };
})()`;

function mergeGames(items, rows) {
  let added = 0;
  for (const row of rows || []) {
    const key = row.gameId ? `ta-${row.gameId}` : `title-platform-${row.title}|${row.platform}`;
    if (!items.has(key)) {
      items.set(key, { source: 'trueachievements-gamecollection', key, ...row });
      added++;
    }
  }
  return { added };
}

async function evaluateWhenReady(session, timeoutMs = 10000) {
  const started = Date.now();
  let lastError = null;
  while (Date.now() - started < timeoutMs) {
    try {
      const value = await session.evaluate(extractExpression);
      if (value?.readyState === 'complete') return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(350);
  }
  throw lastError || new Error('Timed out waiting for TrueAchievements collection page');
}

async function clickPageAndWait(session, pageNumber) {
  const before = session.networkCursor();
  const clicked = await session.evaluate(`(() => {
    const target = '${pageNumber}';
    const links = [...document.querySelectorAll('a')].filter((a) => (a.getAttribute('onclick') || '').includes("oGameCollectionP','" + target + "'"));
    const exact = links.find((a) => (a.textContent || '').trim() === target) || links.find((a) => (a.textContent || '').trim() === '>');
    if (!exact) return false;
    exact.click();
    return true;
  })()`);
  if (!clicked) return { clicked: false, page: null, networkCursor: before };
  const started = Date.now();
  let latest = null;
  while (Date.now() - started < 12000) {
    await sleep(450);
    try {
      latest = await session.evaluate(extractExpression);
      if (latest?.activePage === pageNumber && latest.rows.length) return { clicked, page: latest, networkCursor: before };
    } catch {}
  }
  return { clicked, page: latest, networkCursor: before };
}

const interrupted = abortSignalFromProcess('trueachievements-collection-collector');
const session = await PageSession.open(args.get('match') || '/gamecollection');
await session.enableNetwork({ maxEvents: 5000 });
logEvent({ event: 'started', target: { id: session.target.id, url: session.target.url }, maxPages, probePages });

const raw = {
  schemaVersion: 1,
  source: 'trueachievements-gamecollection',
  runId,
  startedAt: new Date().toISOString(),
  target: { id: session.target.id, title: session.target.title, url: session.target.url },
  collectionMethod: 'brave-cdp-existing-tab-native-ajax-pagination-dom-table',
  coverageLimits: [
    'TrueAchievements is a peer/validation dataset, not proof of ownership.',
    'Rows exist only for games/variants TrueAchievements has scanned for this gamertag or the user has explicitly added to the collection.',
    'Ownership labels combine user/site state such as Owned, Xbox Game Pass, PC Game Pass, EA Play and deprecated subscription states; they are not Microsoft entitlement records.',
    'Variants can repeat by platform and title; numeric row IDs are TrueAchievements game/collection identifiers where exposed.',
    'Export is visible but gated behind a TrueAchievements pro account, so this collector uses native page pagination instead.',
  ],
  probePages: [],
  pageSamples: [],
  warnings: [],
  network: null,
  finishedAt: null,
};

const items = new Map();
const seenPages = new Map();
let stoppedReason = 'completed';
let totalPages = null;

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
    items: items.size,
    stoppedReason: extra.stoppedReason || null,
  });
};

const initial = await evaluateWhenReady(session);
if (botOrSessionWarning(initial.textPreview)) throw new Error(`TrueAchievements page shows a session/bot warning: ${initial.textPreview.slice(0, 160)}`);
totalPages = initial.totalPages;
logEvent({ event: 'initial-inspection', href: initial.href, activePage: initial.activePage, totalPages, rows: initial.rows.length, firstRows: initial.rows.slice(0, 5).map((row) => ({ title: row.title, platform: row.platform, ownership: row.ownership })) });

if (initial.activePage && initial.activePage !== 1) {
  await clickPageAndWait(session, 1);
  await sleep(jitter(900, 500));
}

for (let pageIndex = 0; pageIndex < maxPages; pageIndex++) {
  const page = await evaluateWhenReady(session);
  if (botOrSessionWarning(page.textPreview)) {
    stoppedReason = 'bot-or-session-warning';
    raw.warnings.push({ type: stoppedReason, preview: page.textPreview.slice(0, 240) });
    logEvent({ event: 'abort-warning', type: stoppedReason });
    break;
  }
  const activePage = page.activePage || pageIndex + 1;
  totalPages ||= page.totalPages;
  const merge = mergeGames(items, page.rows);
  const sample = {
    activePage,
    href: page.href,
    rows: page.rows.length,
    added: merge.added,
    collected: items.size,
    firstRows: page.rows.slice(0, 4).map((row) => ({ gameId: row.gameId, title: row.title, platform: row.platform, ownership: row.ownership })),
    platformCounts: countBy(page.rows, (row) => row.platform || 'unknown'),
    ownershipCounts: countBy(page.rows, (row) => row.ownership || 'blank'),
  };
  seenPages.set(activePage, sample);
  raw.pageSamples.push(sample);
  if (activePage <= 3) raw.probePages.push(sample);
  logEvent({ event: 'page-sample', ...sample });
  checkpoint('running');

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
  if (totalPages && activePage >= totalPages) {
    stoppedReason = 'completed-last-page';
    break;
  }

  const nextPage = activePage + 1;
  const navigation = await clickPageAndWait(session, nextPage);
  raw.pageSamples.at(-1).navigationNetwork = summarizeRecords(session.networkSince(navigation.networkCursor));
  if (!navigation.clicked || (navigation.page?.activePage || activePage) !== nextPage) {
    stoppedReason = 'pagination-no-progress';
    raw.warnings.push({ type: stoppedReason, page: activePage, expectedPage: nextPage, observedPage: navigation.page?.activePage || null, clicked: navigation.clicked });
    logEvent({ event: 'abort-warning', type: stoppedReason, page: activePage, observedPage: navigation.page?.activePage || null });
    break;
  }
  await sleep(jitter(3100, 1300));
}

raw.finishedAt = new Date().toISOString();
raw.stoppedReason = stoppedReason;
raw.network = summarizeNetwork(session);
raw.networkRecords = session.exportNetworkRecords();
const itemList = [...items.values()].sort((a, b) => Number(a.gameId || 0) - Number(b.gameId || 0));
raw.validation = {
  totalPages,
  pagesCollected: seenPages.size,
  itemCount: itemList.length,
  uniqueGameIds: new Set(itemList.map((row) => row.gameId).filter(Boolean)).size,
  uniqueTitlePlatformPairs: new Set(itemList.map((row) => `${row.title}|${row.platform}`)).size,
  missingTitles: itemList.filter((row) => !row.title).length,
  missingGameIds: itemList.filter((row) => !row.gameId).length,
  platformCounts: countBy(itemList, (row) => row.platform || 'unknown'),
  ownershipCounts: countBy(itemList, (row) => row.ownership || 'blank'),
  complete: totalPages != null && seenPages.size >= totalPages && /^completed/.test(stoppedReason),
};
writeJsonAtomic(rawFile, { ...raw, items: itemList });
writeJsonAtomic(dataFile, {
  schemaVersion: 1,
  source: 'trueachievements-gamecollection',
  capturedAt: raw.finishedAt,
  sourceUrl: initial.href || session.target.url,
  collectionMethod: raw.collectionMethod,
  coverage: {
    totalPages,
    pagesCollected: seenPages.size,
    itemCount: raw.validation.itemCount,
    uniqueGameIds: raw.validation.uniqueGameIds,
    uniqueTitlePlatformPairs: raw.validation.uniqueTitlePlatformPairs,
    ownershipCounts: raw.validation.ownershipCounts,
    platformCounts: raw.validation.platformCounts,
    peerDatasetOnly: true,
  },
  validation: raw.validation,
  items: itemList,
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
    plan: { requested: false, mode: 'full', fallbackReason: 'activity-sorts-are-not-acquisition-ordering' },
    checkpoint: null,
    implementation: 'full-scan-required: collection rows are mutable and Lastunlock/Datestarted/Datecompleted sorts are activity metadata, not ownership-addition order',
  }),
});
logEvent({ event: 'finished', stoppedReason, validation: raw.validation, rawFile, dataFile });
session.close();
if (!raw.validation.complete && !probePages) process.exitCode = 2;
