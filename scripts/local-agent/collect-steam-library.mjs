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
const scrollWindows = Number(args.get('scroll-windows') || 3);
const runId = stamp();
const rawFile = `${ROOT}/raw/steam-library-${runId}.json`;
const dataFile = `${ROOT}/data/steam-library.json`;
const stateFile = `${ROOT}/state/steam-library-state.json`;
const eventsFile = `${ROOT}/reports/steam-library-events.jsonl`;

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
  const interesting = records.filter((record) => /steampowered\.com|steamcommunity\.com|steamstatic\.com|akamai/i.test(record.url || ''));
  return {
    totalRequests: records.length,
    steamRequests: interesting.length,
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
    })).slice(0, 120),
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
  return /captcha|verify you are human|unusual activity|sign in again|rate limit|too many requests|temporarily blocked/i.test(text || '');
}

const extractExpression = `(() => {
  function gameFromFiber() {
    const firstLink = document.querySelector('a[href*="/app/"]');
    if (!firstLink) return null;
    const key = Object.keys(firstLink).find((candidate) => candidate.startsWith('__reactFiber$') || candidate.startsWith('__reactInternalInstance'));
    if (!key) return null;
    let fiber = firstLink[key];
    for (let depth = 0; fiber && depth < 28; depth++, fiber = fiber.return) {
      const games = fiber.memoizedProps?.games;
      if (Array.isArray(games) && games.length > 50) return games;
    }
    return null;
  }
  const games = gameFromFiber() || [];
  const text = document.body?.textContent || '';
  const allGamesLabel = (text.match(/All Games\\s*\\([0-9,]+\\)/) || [null])[0];
  const countMatch = allGamesLabel?.match(/\\(([0-9,]+)\\)/);
  const resources = performance.getEntriesByType('resource').map((entry) => ({
    type: entry.initiatorType,
    url: entry.name.replace(/(input_protobuf_encoded=)[^&]+/i, '$1[redacted]'),
    startTime: Math.round(entry.startTime),
    duration: Math.round(entry.duration),
  })).filter((entry) => ['fetch', 'xmlhttprequest'].includes(entry.type) || /games|GetOwned|ClientComm/i.test(entry.url));
  return {
    href: location.href,
    title: document.title,
    readyState: document.readyState,
    allGamesLabel,
    reportedCount: countMatch ? Number(countMatch[1].replace(/,/g, '')) : null,
    games,
    scrollHeight: document.documentElement.scrollHeight,
    innerHeight,
    scrollY,
    performanceResources: resources.slice(-100),
    textPreview: text.slice(0, 1000),
    visibility: document.visibilityState,
  };
})()`;

const visibleSampleExpression = `(() => {
  const rows = [];
  const seen = new Set();
  for (const link of document.querySelectorAll('a[href^="https://store.steampowered.com/app/"]')) {
    const match = link.href.match(/\\/app\\/(\\d+)/);
    if (!match) continue;
    const appid = Number(match[1]);
    const titleLink = [...(link.closest('div[role="button"]')?.querySelectorAll('a[href^="https://store.steampowered.com/app/"]') || [])].find((candidate) => (candidate.textContent || '').trim() && !/Store Page/i.test(candidate.textContent));
    const key = String(appid);
    if (seen.has(key)) continue;
    seen.add(key);
    const rect = link.getBoundingClientRect();
    rows.push({ appid, title: titleLink?.textContent?.trim() || link.querySelector('img')?.alt || null, top: Math.round(rect.top + scrollY), visible: rect.bottom > 0 && rect.top < innerHeight });
  }
  return { scrollY, innerHeight, scrollHeight: document.documentElement.scrollHeight, rows: rows.slice(0, 30) };
})()`;

const interrupted = abortSignalFromProcess('steam-library-collector');
const session = await PageSession.open(args.get('match') || '/games?tab=all');
await session.enableNetwork({ maxEvents: 3000 });
logEvent({ event: 'started', target: { id: session.target.id, url: session.target.url }, scrollWindows });

const raw = {
  schemaVersion: 1,
  source: 'steam-library',
  runId,
  startedAt: new Date().toISOString(),
  target: { id: session.target.id, title: session.target.title, url: session.target.url },
  collectionMethod: 'brave-cdp-existing-tab-react-games-array-plus-virtual-scroll-validation',
  coverageLimits: [
    'This is the public/profile All Games library surface for the signed-in user, not a purchase receipt ledger.',
    'Entries expose Steam appid, title, playtime, last-played time, DLC/workshop/market/stats capability flags, and family-sharing state where present.',
    'No per-game detail pages or store endpoints are queried.',
  ],
  scrollSamples: [],
  warnings: [],
  network: null,
  performanceResources: [],
  finishedAt: null,
};

const initial = await session.evaluate(extractExpression);
if (botOrSessionWarning(initial.textPreview)) throw new Error(`Steam page shows a session/bot warning: ${initial.textPreview.slice(0, 160)}`);
raw.performanceResources = initial.performanceResources || [];
logEvent({ event: 'initial-inspection', href: initial.href, allGamesLabel: initial.allGamesLabel, gamesInMemory: initial.games.length, scrollHeight: initial.scrollHeight, firstRows: initial.games.slice(0, 5).map((game) => ({ appid: game.appid, name: game.name, playtime: game.playtime_forever })) });

for (let index = 0; index < scrollWindows; index++) {
  const beforeNetwork = session.networkCursor();
  const targetY = index * Math.max(650, Math.floor((initial.innerHeight || 778) * 0.9));
  await session.evaluate(`window.scrollTo({ top: ${targetY}, left: 0, behavior: 'instant' })`);
  await sleep(jitter(1000, 500));
  const sample = await session.evaluate(visibleSampleExpression);
  sample.windowIndex = index;
  sample.targetY = targetY;
  sample.network = session.networkSince(beforeNetwork).map((record) => ({
    method: record.method,
    type: record.type,
    status: record.status,
    url: record.url,
    failed: record.failed,
    encodedDataLength: record.encodedDataLength,
  }));
  raw.scrollSamples.push(sample);
  logEvent({ event: 'scroll-window', windowIndex: index, scrollY: sample.scrollY, rows: sample.rows.length, firstRows: sample.rows.slice(0, 4), networkCount: sample.network.length });
  if (interrupted()) break;
}

const finalExtract = await session.evaluate(extractExpression);
raw.finishedAt = new Date().toISOString();
raw.network = summarizeNetwork(session);
raw.networkRecords = session.exportNetworkRecords();
const games = finalExtract.games || [];
const unique = new Map();
for (const game of games) {
  if (!game.appid) continue;
  unique.set(String(game.appid), {
    source: 'steam-library',
    key: String(game.appid),
    appid: game.appid,
    title: game.name || null,
    playtimeMinutes: game.playtime_forever ?? 0,
    playtimeDisconnectedMinutes: game.playtime_disconnected ?? 0,
    lastPlayedUnix: game.rtime_last_played || null,
    lastPlayedAt: game.rtime_last_played ? new Date(game.rtime_last_played * 1000).toISOString() : null,
    capsuleFilename: game.capsule_filename || null,
    iconHash: game.img_icon_url || null,
    flags: {
      hasDlc: !!game.has_dlc,
      hasWorkshop: !!game.has_workshop,
      hasMarket: !!game.has_market,
      hasCommunityVisibleStats: !!game.has_community_visible_stats,
      hasLeaderboards: !!game.has_leaderboards,
      familyShared: !!game.family_shared,
      changing: !!game.changing,
    },
    contentDescriptorIds: Array.isArray(game.content_descriptorids) ? game.content_descriptorids : [],
  });
}
const items = [...unique.values()].sort((a, b) => a.title.localeCompare(b.title));
raw.validation = {
  reportedCount: finalExtract.reportedCount,
  gamesInMemory: games.length,
  uniqueAppids: unique.size,
  missingTitles: items.filter((item) => !item.title).length,
  playtimeNonzero: items.filter((item) => item.playtimeMinutes > 0).length,
  familyShared: items.filter((item) => item.flags.familyShared).length,
  withDlc: items.filter((item) => item.flags.hasDlc).length,
  complete: finalExtract.reportedCount != null && unique.size >= finalExtract.reportedCount,
};
writeJsonAtomic(rawFile, { ...raw, games: items });
writeJsonAtomic(dataFile, {
  schemaVersion: 1,
  source: 'steam-library',
  capturedAt: raw.finishedAt,
  sourceUrl: finalExtract.href || session.target.url,
  collectionMethod: raw.collectionMethod,
  coverage: {
    reportedCount: finalExtract.reportedCount,
    gamesInMemory: games.length,
    uniqueAppids: unique.size,
    playtimeNonzero: raw.validation.playtimeNonzero,
    familyShared: raw.validation.familyShared,
    withDlc: raw.validation.withDlc,
  },
  validation: raw.validation,
  games: items,
  warnings: raw.warnings,
});
writeJsonAtomic(stateFile, {
  status: raw.validation.complete ? 'complete' : 'incomplete',
  runId,
  updatedAt: raw.finishedAt,
  rawFile,
  dataFile,
  validation: raw.validation,
  incremental: incrementalStateBlock({
    plan: { requested: false, mode: 'full', fallbackReason: 'no-acquisition-ordering-exposed' },
    checkpoint: null,
    implementation: 'full-scan-required: the all-games array exposes ownership/playtime/activity fields but no acquisition date or acquisition ordering',
  }),
});
logEvent({ event: 'finished', validation: raw.validation, rawFile, dataFile });
session.close();
if (!raw.validation.complete) process.exitCode = 2;
