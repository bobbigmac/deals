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
const probeWindows = Number(args.get('probe-windows') || 0);
const maxSteps = Number(args.get('max-steps') || 150);
const consoleOwnedCount = Number(args.get('console-owned-count') || 0) || null;
const runId = stamp();
const rawFile = `${ROOT}/raw/xbox-access-library-${runId}.json`;
const dataFile = `${ROOT}/data/xbox-access-library.json`;
const stateFile = `${ROOT}/state/xbox-access-library-state.json`;
const eventsFile = `${ROOT}/reports/xbox-access-library-events.jsonl`;

const catalogSpecs = [
  { key: 'all', label: 'All' },
  { key: 'owned', label: 'Owned', access: 'owned' },
  { key: 'gamePass', label: 'Game Pass', access: 'game-pass' },
  { key: 'eaPlay', label: 'EA Play', access: 'ea-play' },
  { key: 'ubiPlus', label: 'Ubisoft+', access: 'ubisoft-plus' },
  { key: 'gamesWithGold', label: 'Games with Gold', access: 'games-with-gold' },
  { key: 'hidden', label: 'Hidden games', access: 'hidden' },
];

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
  const interesting = records.filter((record) => /xboxservices|play\.xbox\.com|xbox\.com|microsoft\.com/i.test(record.url || ''));
  return {
    totalRequests: records.length,
    xboxRequests: interesting.length,
    statusCounts: countBy(interesting, (record) => record.status == null ? 'pending' : String(record.status)),
    typeCounts: countBy(interesting, (record) => record.type || 'unknown'),
    hostCounts: countBy(interesting, (record) => hostOf(record.url)),
    apiLikeRequests: interesting.filter((record) => ['Fetch', 'XHR', 'Document'].includes(record.type)).map((record) => ({
      sequence: record.sequence,
      method: record.method,
      type: record.type,
      status: record.status,
      url: record.url,
      finished: record.finished,
      failed: record.failed,
      encodedDataLength: record.encodedDataLength,
      hasPostData: record.hasPostData,
      postDataPreview: record.postDataPreview,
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

const entriesExpression = `(() => {
  const containers = [...document.querySelectorAll('[data-virtual-container]')]
    .map((element) => ({ element, count: Number(element.getAttribute('data-item-count') || 0) }))
    .sort((a, b) => b.count - a.count);
  const container = containers.find((row) => row.count > 20) || containers[0] || null;
  let entries = null;
  let fiberPath = null;
  if (container) {
    const fiberKey = Object.keys(container.element).find((key) => key.startsWith('__reactFiber$'));
    let fiber = fiberKey && container.element[fiberKey];
    for (let depth = 0; fiber && depth < 32; depth++, fiber = fiber.return) {
      if (Array.isArray(fiber.memoizedProps?.libraryEntries)) {
        entries = fiber.memoizedProps.libraryEntries;
        fiberPath = depth;
        break;
      }
    }
  }
  const url = new URL(location.href);
  return {
    href: location.href,
    catalog: url.searchParams.get('catalog') || 'all',
    title: document.title,
    readyState: document.readyState,
    virtualCount: container?.count ?? null,
    virtualCounts: containers.map((row) => row.count),
    fiberPath,
    scrollY,
    innerHeight,
    scrollHeight: document.documentElement.scrollHeight,
    entries: entries ? entries.map((entry) => ({
      productId: entry.productId || null,
      isInstalled: entry.isInstalled ?? null,
      isEntitled: entry.isEntitled ?? null,
      nativeIdentifier: entry.nativeIdentifier ?? null,
      lastPlayedTimeMs: entry.lastPlayedTimeMs ?? null,
    })) : null,
    bodyPreview: (document.body?.innerText || '').slice(0, 900),
  };
})()`;

const visibleExpression = `(() => {
  function fiberOf(element) {
    const key = Object.keys(element).find((candidate) => candidate.startsWith('__reactFiber$'));
    return key ? element[key] : null;
  }
  function primitiveObject(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const out = {};
    for (const [key, entry] of Object.entries(value)) {
      if (['string', 'number', 'boolean'].includes(typeof entry) || entry == null) out[key] = entry;
    }
    return out;
  }
  function packageSummary(packages) {
    if (!packages || typeof packages !== 'object') return null;
    const out = {};
    for (const [platform, row] of Object.entries(packages)) {
      out[platform] = {
        skuId: row?.skuId || null,
        packageFormat: row?.package?.packageFormat || null,
        packageFamilyName: row?.package?.packageFamilyName || null,
        maxDownloadSizeInBytes: row?.package?.maxDownloadSizeInBytes ?? null,
        contentId: row?.package?.contentId || null,
        supportsInstallFeatures: row?.package?.supportsInstallFeatures ?? null,
        supportsIntelligentDelivery: row?.package?.supportsIntelligentDelivery ?? null,
      };
    }
    return out;
  }
  function priceSummary(prices) {
    if (!prices || typeof prices !== 'object') return null;
    return {
      msrp: prices.msrp ? { formattedValue: prices.msrp.formattedValue || null, value: prices.msrp.value ?? null } : null,
      discounts: Array.isArray(prices.discounts) ? prices.discounts.map((row) => ({
        formattedValue: row?.formattedValue || null,
        value: row?.value ?? null,
        discountPercentage: row?.discountPercentage ?? null,
        productId: row?.productId || null,
      })) : [],
    };
  }
  function subscriptionDates(value) {
    if (!value || typeof value !== 'object') return null;
    const out = {};
    for (const [productId, row] of Object.entries(value)) {
      out[productId] = {
        entryDateUtc: row?.entryDateUtc || null,
        exitDateUtc: row?.exitDateUtc || null,
      };
    }
    return out;
  }
  function cardStatus(anchor) {
    let fiber = fiberOf(anchor);
    for (let depth = 0; fiber && depth < 38; depth++, fiber = fiber.return) {
      const props = fiber.memoizedProps || {};
      if (props.status?.data?.productInfo || props.status?.data?.title) {
        return { depth, data: props.status.data, configuration: props.configuration || null, libraryEntry: null };
      }
      if (props.libraryEntry && props.productId) {
        return { depth, data: null, configuration: null, libraryEntry: props.libraryEntry };
      }
    }
    return { depth: null, data: null, configuration: null, libraryEntry: null };
  }
  const rows = [];
  for (const anchor of document.querySelectorAll('a[data-product-id]')) {
    const productId = anchor.getAttribute('data-product-id');
    const labels = (anchor.getAttribute('aria-labelledby') || '').split(/\\s+/).filter(Boolean);
    const bySuffix = (suffix) => {
      const id = labels.find((label) => label.endsWith(suffix));
      return id ? (document.getElementById(id)?.innerText || '').trim() : '';
    };
    const image = anchor.querySelector('img');
    const status = cardStatus(anchor);
    const data = status.data || null;
    const info = data?.productInfo || null;
    const keyArt = Array.isArray(info?.keyArts)
      ? (info.keyArts.find((art) => art.width === art.height) || info.keyArts[0])?.uri || null
      : null;
    rows.push({
      productId,
      href: anchor.getAttribute('href'),
      title: bySuffix('-title') || image?.alt?.trim() || data?.title || null,
      subtitle: bySuffix('-subtitle') || null,
      ownedVisible: /\\bOwned\\b/i.test(bySuffix('-subtitle') || anchor.innerText || ''),
      text: (anchor.innerText || '').trim().slice(0, 180),
      imageUrl: info ? keyArt : (image?.currentSrc || image?.src || null),
      cardStatusDepth: status.depth,
      libraryEntry: status.libraryEntry || null,
      nativeItem: primitiveObject(status.configuration?.nativeItem || null),
      productInfo: info ? {
        title: info.title || null,
        publisherName: info.publisherName || null,
        developerName: info.developerName || null,
        productKind: info.productKind ?? null,
        categories: info.categories ?? null,
        attributes: info.attributes ?? null,
        attributes2: info.attributes2 ?? null,
        actions: info.actions ?? null,
        installableOn: info.installableOn ?? null,
        includedInSubscriptions: info.includedInSubscriptions ?? null,
        subscriptionDates: subscriptionDates(info.subscriptionDates),
        originalReleaseDate: info.originalReleaseDate || null,
        ratingCount: info.ratingCount ?? null,
        ratingScore: info.ratingScore ?? null,
        addOnCount: info.addOnCount ?? null,
        storeId: info.ids?.storeId || null,
        xboxTitleId: info.ids?.xboxTitleId || null,
        packageFamilyName: info.ids?.packageFamilyName || null,
        legacyXboxProductId: info.ids?.legacyXboxProductId || null,
        preferredSkuId: info.ids?.preferredSkuId || null,
        skuPackages: packageSummary(info.skuPackages),
        prices: priceSummary(info.prices),
        xcloud: info.xcloud ? {
          cloudId: info.xcloud.cloudId || null,
          supportedInputs: info.xcloud.supportedInputs ?? null,
          programs: info.xcloud.programs ?? null,
          restrictedToDeviceTypes: info.xcloud.restrictedToDeviceTypes ?? null,
        } : null,
        capabilityIconKinds: data?.capabilityIconKinds || null,
        isNativeAvailable: data?.isNativeAvailable ?? null,
        requiresAuthentication: info.requiresAuthentication ?? null,
        keyArt,
      } : null,
    });
  }
  return {
    href: location.href,
    scrollY,
    innerHeight,
    scrollHeight: document.documentElement.scrollHeight,
    virtualCounts: [...document.querySelectorAll('[data-virtual-container]')].map((element) => Number(element.getAttribute('data-item-count') || 0)),
    rows,
    bodyPreview: (document.body?.innerText || '').slice(0, 900),
  };
})()`;

function emptyItem(productId) {
  return {
    source: 'xbox-play-web-library',
    sourceId: productId,
    productId,
    title: null,
    storeUrl: `https://play.xbox.com/products/${productId}`,
    slug: null,
    access: {
      inAll: false,
      owned: false,
      gamePass: false,
      eaPlay: false,
      ubisoftPlus: false,
      gamesWithGold: false,
      hidden: false,
      catalogEvidence: [],
    },
    platform: {},
  };
}

function applyCatalogMembership(items, catalogs) {
  for (const [catalogKey, catalog] of Object.entries(catalogs)) {
    for (const entry of catalog.entries || []) {
      if (!entry.productId) continue;
      if (!items.has(entry.productId)) items.set(entry.productId, emptyItem(entry.productId));
      const item = items.get(entry.productId);
      if (catalogKey === 'all') item.access.inAll = true;
      if (catalogKey === 'owned') item.access.owned = true;
      if (catalogKey === 'gamePass') item.access.gamePass = true;
      if (catalogKey === 'eaPlay') item.access.eaPlay = true;
      if (catalogKey === 'ubiPlus') item.access.ubisoftPlus = true;
      if (catalogKey === 'gamesWithGold') item.access.gamesWithGold = true;
      if (catalogKey === 'hidden') item.access.hidden = true;
      if (!item.access.catalogEvidence.includes(catalogKey)) item.access.catalogEvidence.push(catalogKey);
      item.platform.isInstalled = entry.isInstalled ?? item.platform.isInstalled ?? null;
      item.platform.isEntitled = entry.isEntitled ?? item.platform.isEntitled ?? null;
      item.platform.nativeIdentifier = entry.nativeIdentifier ?? item.platform.nativeIdentifier ?? null;
      item.platform.lastPlayedTimeMs = entry.lastPlayedTimeMs ?? item.platform.lastPlayedTimeMs ?? null;
    }
  }
}

function mergeVisibleRows(items, rows, orderMap) {
  let enriched = 0;
  for (const row of rows) {
    if (!row.productId) continue;
    if (!items.has(row.productId)) items.set(row.productId, emptyItem(row.productId));
    const item = items.get(row.productId);
    if (row.href) {
      item.storeUrl = new URL(row.href, 'https://play.xbox.com').toString();
      item.slug = row.href.split('/').filter(Boolean).at(-1) || item.slug;
    }
    if (row.title && !item.title) {
      item.title = row.title;
      enriched++;
    }
    if (orderMap.has(row.productId)) item.libraryIndex = orderMap.get(row.productId);
    if (row.imageUrl && !item.platform.imageUrl) item.platform.imageUrl = row.imageUrl;
    if (row.ownedVisible) item.platform.ownedLabelVisible = true;
    if (row.subtitle) item.platform.subtitle = row.subtitle;
    if (row.libraryEntry) {
      item.platform.isInstalled = row.libraryEntry.isInstalled ?? item.platform.isInstalled ?? null;
      item.platform.isEntitled = row.libraryEntry.isEntitled ?? item.platform.isEntitled ?? null;
      item.platform.nativeIdentifier = row.libraryEntry.nativeIdentifier ?? item.platform.nativeIdentifier ?? null;
      item.platform.lastPlayedTimeMs = row.libraryEntry.lastPlayedTimeMs ?? item.platform.lastPlayedTimeMs ?? null;
    }
    if (row.nativeItem) item.platform.nativeItem = { ...(item.platform.nativeItem || {}), ...row.nativeItem };
    if (row.productInfo) {
      for (const [key, value] of Object.entries(row.productInfo)) {
        if (value !== null && value !== undefined) item.platform[key] = value;
      }
      if (!item.title && row.productInfo.title) item.title = row.productInfo.title;
    }
  }
  return { enriched };
}

async function captureApiBodies(session, raw) {
  const candidates = session.matchingRequests(/xboxservices|emerald|entitlement|catalog|library/i)
    .filter((record) => ['Fetch', 'XHR'].includes(record.type))
    .filter((record) => record.finished && !record.failed && !record.bodyCaptureAttempted);
  for (const record of candidates) {
    record.bodyCaptureAttempted = true;
    const result = await session.responseBody(record.requestId);
    const row = {
      sequence: record.sequence,
      requestId: record.requestId,
      method: record.method,
      type: record.type,
      status: record.status,
      url: record.url,
      capturedAt: new Date().toISOString(),
    };
    if (result?.error) {
      row.error = result.error;
    } else if (result?.body) {
      row.bodyBytes = result.body.length;
      row.base64Encoded = result.base64Encoded;
      try {
        const parsed = JSON.parse(result.body);
        row.jsonTopLevelKeys = Object.keys(parsed);
        row.jsonSummary = Object.fromEntries(Object.entries(parsed).slice(0, 30).map(([key, value]) => [
          key,
          Array.isArray(value) ? { arrayLength: value.length } : value && typeof value === 'object' ? { objectKeys: Object.keys(value).slice(0, 20) } : value,
        ]));
      } catch {
        row.bodyPreview = result.body.slice(0, 400);
      }
    }
    raw.apiResponses.push(row);
    logEvent({ event: 'api-response-captured', ...row, requestId: undefined });
  }
}

const interrupted = abortSignalFromProcess('xbox-access-collector');
const session = await PageSession.open(args.get('match') || 'play.xbox.com/library');
const activated = await session.activate();
await sleep(900);
await session.enableNetwork({ maxEvents: 6000 });
logEvent({ event: 'started', target: { id: session.target.id, url: session.target.url }, activated, maxSteps, probeWindows });

const raw = {
  schemaVersion: 2,
  source: 'xbox-play-web-library',
  runId,
  startedAt: new Date().toISOString(),
  target: { id: session.target.id, title: session.target.title, url: session.target.url },
  collectionMethod: 'brave-cdp-existing-tab-catalog-membership-plus-single-all-catalog-scroll',
  knownCoverageLimits: [
    'play.xbox.com is a web/cloud/Play Anywhere-oriented library surface, not the complete Xbox console owned-library view.',
    'An independently observed console-owned count can be supplied with --console-owned-count as an external comparator; the collector does not infer it from the web page.',
    'Catalog membership is authoritative for the web UI filters, but generation/capability bitfields are preserved raw where Microsoft does not expose names in the card model.',
  ],
  catalogDiscovery: [],
  catalogCoverageValidation: null,
  probeWindows: [],
  scrollSamples: [],
  apiResponses: [],
  warnings: [],
  network: null,
  finishedAt: null,
};

const catalogs = {};
for (const spec of catalogSpecs) {
  const cursor = session.networkCursor();
  const clicked = await session.evaluate(`(() => {
    const button = [...document.querySelectorAll('button')].find((candidate) => candidate.innerText.trim() === ${JSON.stringify(spec.label)});
    if (!button) return false;
    button.click();
    return true;
  })()`);
  await sleep(jitter(2200, 800));
  if (spec.key === 'hidden') {
    await session.evaluate(`(() => {
      const button = [...document.querySelectorAll('button')].find((candidate) => /Show hidden games/i.test(candidate.innerText || ''));
      if (button) button.click();
      return !!button;
    })()`);
    await sleep(jitter(1300, 500));
  }
  const state = await session.evaluate(entriesExpression);
  const network = session.networkSince(cursor);
  if (botOrSessionWarning(state.bodyPreview)) {
    raw.warnings.push({ type: 'bot-or-session-warning', catalog: spec.key, preview: state.bodyPreview.slice(0, 240) });
    throw new Error(`Xbox page shows a session/bot warning while opening ${spec.label}`);
  }
  const entries = Array.isArray(state.entries) ? state.entries : [];
  catalogs[spec.key] = {
    key: spec.key,
    label: spec.label,
    access: spec.access || null,
    clicked,
    href: state.href,
    count: entries.length,
    virtualCount: state.virtualCount,
    fiberPath: state.fiberPath,
    entries,
    bodyPreview: state.bodyPreview.slice(0, 260),
    network: summarizeRecords(network),
  };
  raw.catalogDiscovery.push({
    key: spec.key,
    label: spec.label,
    clicked,
    count: entries.length,
    virtualCount: state.virtualCount,
    href: state.href,
    firstProductIds: entries.slice(0, 5).map((entry) => entry.productId),
    network: summarizeRecords(network),
  });
  logEvent({ event: 'catalog-state', key: spec.key, clicked, count: entries.length, virtualCount: state.virtualCount, href: state.href });
}

const allIds = new Set((catalogs.all?.entries || []).map((entry) => entry.productId));
const subcatalogIds = new Set();
for (const spec of catalogSpecs.filter((row) => row.key !== 'all')) {
  for (const entry of catalogs[spec.key]?.entries || []) if (entry.productId) subcatalogIds.add(entry.productId);
}
const missingFromAll = [...subcatalogIds].filter((id) => !allIds.has(id));
const allOnlyIds = [...allIds].filter((id) => !subcatalogIds.has(id));
raw.catalogCoverageValidation = {
  allCount: allIds.size,
  subcatalogUnionCount: subcatalogIds.size,
  missingFromAll,
  allOnlyCount: allOnlyIds.length,
  allOnlySample: allOnlyIds.slice(0, 30),
  unionMatchesAll: missingFromAll.length === 0,
};
logEvent({ event: 'catalog-coverage', ...raw.catalogCoverageValidation, missingFromAll: missingFromAll.length });

const items = new Map();
applyCatalogMembership(items, catalogs);
const allEntries = catalogs.all?.entries || [];
const orderMap = new Map(allEntries.map((entry, index) => [entry.productId, index]));

const clickAll = await session.evaluate(`(() => {
  const button = [...document.querySelectorAll('button')].find((candidate) => candidate.innerText.trim() === 'All');
  if (!button) return false;
  button.click();
  return true;
})()`);
logEvent({ event: 'scroll-catalog-click', catalog: 'all', clicked: clickAll });
await sleep(jitter(1800, 600));
await session.evaluate(`window.scrollTo({ top: 0, behavior: 'instant' }); true`);
await sleep(jitter(1000, 400));

const checkpoint = (status, extra = {}) => {
  raw.items = [...items.values()].sort((a, b) => (a.libraryIndex ?? 99999) - (b.libraryIndex ?? 99999));
  raw.network = summarizeNetwork(session);
  writeJsonAtomic(rawFile, raw);
  writeJsonAtomic(stateFile, {
    status,
    runId,
    updatedAt: new Date().toISOString(),
    rawFile,
    expectedAll: allEntries.length,
    collected: items.size,
    titled: raw.items.filter((item) => item.title).length,
    scrollY: extra.scrollY ?? null,
    stoppedReason: extra.stoppedReason || null,
  });
};
checkpoint('running');

let stoppedReason = 'completed';
let position = 0;
let noProgressSteps = 0;
let networkWindowStart = session.networkCursor();
for (let step = 0; step < maxSteps; step++) {
  const visible = await session.evaluate(visibleExpression, 60000);
  await captureApiBodies(session, raw);
  const stepNetwork = session.networkSince(networkWindowStart);
  if (botOrSessionWarning(visible.bodyPreview)) {
    stoppedReason = 'bot-or-session-warning';
    raw.warnings.push({ type: stoppedReason, preview: visible.bodyPreview.slice(0, 240), step });
    logEvent({ event: 'abort-warning', type: stoppedReason, step });
    break;
  }
  const beforeTitled = [...items.values()].filter((item) => item.title).length;
  const merge = mergeVisibleRows(items, visible.rows, orderMap);
  const afterTitled = [...items.values()].filter((item) => item.title).length;
  const sample = {
    step,
    scrollY: visible.scrollY,
    scrollHeight: visible.scrollHeight,
    rowsVisible: visible.rows.length,
    uniqueVisible: new Set(visible.rows.map((row) => row.productId)).size,
    collected: items.size,
    titled: afterTitled,
    enriched: merge.enriched,
    firstRows: visible.rows.slice(0, 3).map((row) => ({ productId: row.productId, title: row.title, ownedVisible: row.ownedVisible })),
    lastRows: visible.rows.slice(-3).map((row) => ({ productId: row.productId, title: row.title, ownedVisible: row.ownedVisible })),
    network: {
      ...summarizeRecords(stepNetwork),
      requests: stepNetwork.slice(0, 100),
    },
  };
  raw.scrollSamples.push(sample);
  if (step < 3) raw.probeWindows.push(sample);
  if (step % 5 === 0 || merge.enriched || afterTitled !== beforeTitled) logEvent({ event: 'scroll-sample', ...sample });
  checkpoint('running', { scrollY: visible.scrollY });

  const network = summarizeNetwork(session);
  const severe = network.failures.find((failure) => failure.status === 429 || failure.status === 403 || failure.status === 418);
  if (severe) {
    stoppedReason = `http-${severe.status}`;
    raw.warnings.push({ type: 'http-severe-status', failure: severe, step });
    logEvent({ event: 'abort-warning', type: stoppedReason, step, url: severe.url });
    break;
  }
  if (interrupted()) {
    stoppedReason = 'interrupted';
    break;
  }
  if (probeWindows && step + 1 >= probeWindows) {
    stoppedReason = `probe-${probeWindows}-windows`;
    break;
  }

  const maxScroll = Math.max(0, visible.scrollHeight - visible.innerHeight);
  if (visible.scrollY >= maxScroll - 4) {
    stoppedReason = 'completed-bottom';
    break;
  }
  const delta = 620 + jitter(0, 130);
  position = Math.min(maxScroll, visible.scrollY + delta);
  networkWindowStart = session.networkCursor();
  await session.evaluate(`window.scrollTo({ top: ${position}, behavior: 'instant' }); true`);
  await sleep(jitter(1350, 600));
  const afterScroll = await session.evaluate(entriesExpression);
  if (Math.abs((afterScroll.scrollY || 0) - position) < 2 && afterScroll.scrollY === visible.scrollY) noProgressSteps++;
  else noProgressSteps = 0;
  if (noProgressSteps >= 4) {
    stoppedReason = 'scroll-no-progress';
    raw.warnings.push({ type: stoppedReason, step, scrollY: visible.scrollY, maxScroll });
    break;
  }
}

await captureApiBodies(session, raw);
raw.finishedAt = new Date().toISOString();
raw.stoppedReason = stoppedReason;
raw.items = [...items.values()].sort((a, b) => (a.libraryIndex ?? 99999) - (b.libraryIndex ?? 99999));
raw.network = summarizeNetwork(session);
raw.networkRecords = session.exportNetworkRecords();
const allItemCount = raw.items.filter((item) => item.access.inAll).length;
const missingTitles = raw.items.filter((item) => item.access.inAll && !item.title).map((item) => item.productId);
raw.validation = {
  ...(consoleOwnedCount ? {
    consoleOwnedGroundTruth: consoleOwnedCount,
    consoleOwnedGroundTruthEvidence: 'user-supplied --console-owned-count comparator, not inferred by the collector',
  } : {}),
  webAllExpected: allEntries.length,
  webAllCollected: allItemCount,
  titledInAll: allItemCount - missingTitles.length,
  missingTitles,
  uniqueProductIds: new Set(raw.items.map((item) => item.productId)).size,
  catalogCounts: Object.fromEntries(Object.entries(catalogs).map(([key, catalog]) => [key, catalog.count])),
  catalogCoverage: raw.catalogCoverageValidation,
  apiResponsesCaptured: raw.apiResponses.length,
  complete: allItemCount === allEntries.length && missingTitles.length === 0 && /^completed/.test(stoppedReason),
};
writeJsonAtomic(rawFile, { ...raw, catalogs });

const canonical = {
  schemaVersion: 2,
  source: 'xbox-play-web-library',
  capturedAt: raw.finishedAt,
  sourceUrl: 'https://play.xbox.com/library?tab=fullLibrary',
  collectionMethod: raw.collectionMethod,
  coverage: {
    ...(consoleOwnedCount ? { consoleOwnedGroundTruth: consoleOwnedCount } : {}),
    webAllExpected: allEntries.length,
    webSurfaceIsPartial: true,
    catalogCounts: raw.validation.catalogCounts,
    catalogCoverage: raw.catalogCoverageValidation,
  },
  validation: raw.validation,
  items: raw.items,
  warnings: raw.warnings,
};
writeJsonAtomic(dataFile, canonical);
writeJsonAtomic(stateFile, {
  status: stoppedReason,
  runId,
  updatedAt: raw.finishedAt,
  rawFile,
  dataFile,
  validation: raw.validation,
  incremental: incrementalStateBlock({
    plan: { requested: false, mode: 'full', fallbackReason: 'mutable-access-surface-not-purchase-ledger' },
    checkpoint: null,
    implementation: 'full-scan-required for current access state; use collect-ms-orders.mjs incremental order history for additions where possible',
  }),
});
logEvent({ event: 'finished', stoppedReason, validation: { ...raw.validation, missingTitles: missingTitles.length }, rawFile, dataFile });
session.close();
if (!raw.validation.complete && !probeWindows) process.exitCode = 2;
