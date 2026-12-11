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
const maxPages = Number(args.get('max-pages') || 40);
const runId = stamp();
const rawFile = `${ROOT}/raw/nintendo-transactions-${runId}.json`;
const dataFile = `${ROOT}/data/nintendo-transactions.json`;
const stateFile = `${ROOT}/state/nintendo-transactions-state.json`;
const eventsFile = `${ROOT}/reports/nintendo-transactions-events.jsonl`;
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
  const interesting = records.filter((record) => /nintendo\.com|nintendo\.net|accounts\.nintendo/i.test(record.url || ''));
  return {
    totalRequests: records.length,
    nintendoRequests: interesting.length,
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
    })).slice(0, 180),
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
  function cleanTicket(ticket) {
    if (!ticket || typeof ticket !== 'object') return null;
    return {
      typename: ticket.__typename || null,
      isOp2LimitedRight: ticket.isOp2LimitedRight ?? null,
      ticketItemGroupId: ticket.ticketItemGroupId || null,
      grantMinutes: ticket.grantMinutes ?? null,
    };
  }
  function cleanPrivilege(privilege) {
    if (!privilege || typeof privilege !== 'object') return privilege ?? null;
    return {
      typename: privilege.__typename || null,
      type: privilege.type || null,
      title: privilege.title || null,
      platform: privilege.platform || null,
    };
  }
  const rows = [];
  for (const el of document.querySelectorAll('div')) {
    const key = Object.keys(el).find((candidate) => candidate.startsWith('__reactFiber$') || candidate.startsWith('__reactInternalInstance'));
    if (!key) continue;
    let fiber = el[key];
    for (let depth = 0; fiber && depth < 9; depth++, fiber = fiber.return) {
      const transaction = fiber.memoizedProps?.transactionHistoryFragment;
      if (transaction?.transactionId) {
        rows.push({
          transactionId: transaction.transactionId,
          datetime: transaction.datetime || null,
          transactionType: transaction.transactionType || null,
          labelPlatform: transaction.labelPlatform || null,
          itemType: transaction.itemType || null,
          title: transaction.title || null,
          amount: transaction.amount?.formattedValue || null,
          ticketItem: cleanTicket(transaction.ticketItem),
          consumableItemName: transaction.consumableItemName || null,
          relatedFamilyMember: transaction.relatedFamilyMember || null,
          privileges: Array.isArray(transaction.privileges) ? transaction.privileges.map(cleanPrivilege) : [],
        });
        break;
      }
    }
  }
  const uniqueRows = [...new Map(rows.map((row) => [row.transactionId, row])).values()];
  const text = document.body?.innerText || document.body?.textContent || '';
  const transactionLabel = (text.match(/Transactions\\s+[0-9]+-[0-9]+\\/[0-9]+/) || [null])[0];
  const countMatch = transactionLabel?.match(/\\/([0-9]+)$/);
  const pagePart = location.pathname.split('/').filter(Boolean).at(-1);
  const activePage = /^\\d+$/.test(pagePart || '') ? Number(pagePart) : 1;
  const buttons = [...document.querySelectorAll('button')].map((button, index) => ({
    index,
    text: (button.textContent || '').trim(),
    disabled: button.disabled,
    className: String(button.className || '').slice(0, 120),
  }));
  return {
    href: location.href,
    title: document.title,
    readyState: document.readyState,
    activePage,
    transactionLabel,
    totalCount: countMatch ? Number(countMatch[1]) : null,
    transactions: uniqueRows,
    buttons,
    textPreview: text.slice(0, 1000),
    visibility: document.visibilityState,
  };
})()`;

function mergeTransactions(items, rows) {
  let added = 0;
  for (const row of rows || []) {
    if (!row.transactionId) continue;
    const key = String(row.transactionId);
    if (!items.has(key)) added++;
    items.set(key, { source: 'nintendo-transactions', key, ...row });
  }
  return { added };
}

function transactionKey(row) {
  return row?.transactionId ? `transaction:${row.transactionId}` : null;
}

function platformName(code) {
  return {
    HAC: 'Nintendo Switch',
    BEE: 'Nintendo Switch 2',
  }[code] || code || null;
}

function deriveTitles(items) {
  const titles = new Map();
  for (const transaction of items.values()) {
    if (!transaction.title) continue;
    const key = `${transaction.labelPlatform || 'no-platform'}|${transaction.itemType || 'unknown'}|${transaction.title}`;
    if (!titles.has(key)) {
      titles.set(key, {
        key,
        title: transaction.title,
        platformCode: transaction.labelPlatform || null,
        platform: platformName(transaction.labelPlatform),
        itemType: transaction.itemType || null,
        transactions: [],
      });
    }
    titles.get(key).transactions.push({
      transactionId: transaction.transactionId,
      datetime: transaction.datetime,
      transactionType: transaction.transactionType,
      amount: transaction.amount,
    });
  }
  return [...titles.values()].sort((a, b) => a.title.localeCompare(b.title));
}

async function evaluateWhenReady(session, expression, timeoutMs = 12000) {
  const started = Date.now();
  let lastError = null;
  while (Date.now() - started < timeoutMs) {
    try {
      const value = await session.evaluate(expression);
      const meaningful = value?.transactions?.length || value?.transactionLabel || botOrSessionWarning(value?.textPreview);
      if (value?.readyState === 'complete' && Array.isArray(value.transactions) && meaningful) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(400);
  }
  throw lastError || new Error('Timed out waiting for Nintendo transaction page');
}

async function clickAndWait(session, clickExpression, expectedPage) {
  await session.evaluate(clickExpression);
  const started = Date.now();
  let latest = null;
  while (Date.now() - started < 14000) {
    await sleep(450);
    try {
      latest = await session.evaluate(extractExpression);
      if (latest?.readyState === 'complete' && latest.activePage === expectedPage && latest.transactions.length) return latest;
    } catch {}
  }
  return latest;
}

const interrupted = abortSignalFromProcess('nintendo-transactions-collector');
const session = await PageSession.open(args.get('match') || 'ec.nintendo.com/my/transactions');
await session.enableNetwork({ maxEvents: 5000 });
logEvent({ event: 'started', target: { id: session.target.id, url: session.target.url }, maxPages, probePages });

const raw = {
  schemaVersion: 1,
  source: 'nintendo-transactions',
  runId,
  startedAt: new Date().toISOString(),
  target: { id: session.target.id, title: session.target.title, url: session.target.url },
  collectionMethod: 'brave-cdp-existing-tab-native-pagination-plus-react-transaction-fragments',
  coverageLimits: [
    'Nintendo states that this web account activity view covers at most two years.',
    'Transaction rows expose title, platform code, item type, transaction type, amount and ticket metadata, but not Nintendo storefront product IDs.',
    'HAC is Nintendo Switch; BEE is the Nintendo Switch 2 label observed in the current page.',
  ],
  probePages: [],
  pageSamples: [],
  warnings: [],
  network: null,
  finishedAt: null,
};

let previousTransactions = [];
if (incrementalPlan.mode === 'incremental') {
  const previousData = readJson(incrementalPlan.previous.state?.dataFile || dataFile, null);
  previousTransactions = Array.isArray(previousData?.transactions) ? previousData.transactions : [];
  if (!previousTransactions.length) {
    incrementalPlan.mode = 'full';
    incrementalPlan.fallbackReason = 'previous-data-missing';
  }
}
const transactions = new Map();
mergeTransactions(transactions, previousTransactions);
const scannedRows = [];
const seenPages = new Map();
let stoppedReason = 'completed';
let totalPages = null;
let expectedTotal = null;

const checkpoint = (status, extra = {}) => {
  raw.network = summarizeNetwork(session);
  writeJsonAtomic(rawFile, { ...raw, transactions: [...transactions.values()] });
  writeJsonAtomic(stateFile, {
    status,
    runId,
    updatedAt: new Date().toISOString(),
    rawFile,
    pages: seenPages.size,
    totalPages,
    expectedTotal,
    transactions: transactions.size,
    stoppedReason: extra.stoppedReason || null,
  });
};

const first = await evaluateWhenReady(session, extractExpression);
if (botOrSessionWarning(first.textPreview)) throw new Error(`Nintendo page shows a session/bot warning: ${first.textPreview.slice(0, 160)}`);
logEvent({ event: 'initial-inspection', href: first.href, activePage: first.activePage, transactionLabel: first.transactionLabel, rows: first.transactions.length, firstRows: first.transactions.slice(0, 3).map((row) => ({ title: row.title, type: row.transactionType, itemType: row.itemType, platform: row.labelPlatform })) });

if (first.activePage !== 1) {
  const firstPageUrl = new URL('/my/transactions/1', session.target.url).toString();
  logEvent({ event: 'navigate-first-page', fromPage: first.activePage || null, url: firstPageUrl });
  await session.navigate(firstPageUrl);
  const started = Date.now();
  let settled = null;
  while (Date.now() - started < 15000) {
    await sleep(600);
    try { settled = await evaluateWhenReady(session, extractExpression, 3000); } catch {}
    if ((settled?.activePage || 0) === 1) break;
  }
  if ((settled?.activePage || 0) !== 1) throw new Error(`Could not return Nintendo transaction tab to page 1; observed page ${settled?.activePage || 'unknown'}`);
  await sleep(jitter(900, 500));
}

for (let pageIndex = 0; pageIndex < maxPages; pageIndex++) {
  const beforeNetwork = session.networkCursor();
  const page = await evaluateWhenReady(session, extractExpression);
  if (botOrSessionWarning(page.textPreview)) {
    stoppedReason = 'bot-or-session-warning';
    raw.warnings.push({ type: stoppedReason, preview: page.textPreview.slice(0, 240) });
    logEvent({ event: 'abort-warning', type: stoppedReason });
    break;
  }
  const activePage = page.activePage || pageIndex + 1;
  expectedTotal ||= page.totalCount;
  totalPages ||= expectedTotal ? Math.ceil(expectedTotal / 10) : null;
  scannedRows.push(...(page.transactions || []));
  const merge = mergeTransactions(transactions, page.transactions);
  const network = session.networkSince(beforeNetwork);
  const sample = {
    activePage,
    href: page.href,
    transactionLabel: page.transactionLabel,
    rows: page.transactions.length,
    added: merge.added,
    collected: transactions.size,
    firstRows: page.transactions.slice(0, 3).map((row) => ({ title: row.title, transactionType: row.transactionType, itemType: row.itemType, platform: row.labelPlatform, amount: row.amount })),
    typeCounts: countBy(page.transactions, (row) => row.transactionType || 'unknown'),
    itemTypeCounts: countBy(page.transactions, (row) => row.itemType || 'unknown'),
    platformCounts: countBy(page.transactions, (row) => row.labelPlatform || 'none'),
    network: summarizeRecords(network),
  };
  seenPages.set(activePage, sample);
  raw.pageSamples.push(sample);
  if (activePage <= 3) raw.probePages.push(sample);
  logEvent({ event: 'page-sample', ...sample });
  checkpoint('running');

  if (incrementalPlan.mode === 'incremental'
    && incrementalPlan.checkpoint?.newestObservedAt
    && page.transactions.some((row) => row.datetime && row.datetime < incrementalPlan.checkpoint.newestObservedAt)) {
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
  if (totalPages && activePage >= totalPages) {
    stoppedReason = 'completed-last-page';
    break;
  }

  const nextPage = activePage + 1;
  const clickNetworkCursor = session.networkCursor();
  const clickExpression = `(() => {
    const numeric = [...document.querySelectorAll('button')].find((button) => (button.textContent || '').trim() === '${nextPage}' && !button.disabled);
    if (numeric) { numeric.click(); return 'numeric'; }
    const empty = [...document.querySelectorAll('button')].filter((button) => !(button.textContent || '').trim() && !button.disabled && String(button.className || '').includes('border-brand'));
    const next = empty[2];
    if (next) { next.click(); return 'arrow'; }
    return false;
  })()`;
  const settled = await clickAndWait(session, clickExpression, nextPage);
  raw.pageSamples.at(-1).navigationNetwork = summarizeRecords(session.networkSince(clickNetworkCursor));
  if ((settled?.activePage || activePage) !== nextPage) {
    stoppedReason = 'pagination-no-progress';
    raw.warnings.push({ type: stoppedReason, page: activePage, expectedPage: nextPage, observedPage: settled?.activePage || null });
    logEvent({ event: 'abort-warning', type: stoppedReason, page: activePage, observedPage: settled?.activePage || null });
    break;
  }
  await sleep(jitter(1400, 900));
}

raw.finishedAt = new Date().toISOString();
raw.stoppedReason = stoppedReason;
raw.network = summarizeNetwork(session);
raw.networkRecords = session.exportNetworkRecords();
const transactionList = [...transactions.values()].sort((a, b) => String(b.datetime || '').localeCompare(String(a.datetime || '')) || Number(b.transactionId) - Number(a.transactionId));
const merge = incrementalPlan.mode === 'incremental' ? mergeKeyedRows(scannedRows, previousTransactions, transactionKey) : null;
if (merge) merge.mergedRows = transactionList.length;
const fullScanComplete = expectedTotal != null && transactionList.length >= expectedTotal && /^completed/.test(stoppedReason);
const incrementalComplete = incrementalPlan.mode === 'incremental' && stoppedReason === 'reached-incremental-checkpoint' && transactionList.length > 0;
raw.validation = {
  expectedTotal,
  totalPages,
  scanMode: incrementalPlan.mode,
  pagesCollected: seenPages.size,
  scannedTransactions: scannedRows.length,
  previousTransactions: previousTransactions.length,
  transactionCount: transactionList.length,
  uniqueTitles: new Set(transactionList.map((row) => `${row.labelPlatform}|${row.itemType}|${row.title}`)).size,
  transactionTypeCounts: countBy(transactionList, (row) => row.transactionType || 'unknown'),
  itemTypeCounts: countBy(transactionList, (row) => row.itemType || 'unknown'),
  platformCounts: countBy(transactionList, (row) => row.labelPlatform || 'none'),
  complete: fullScanComplete || incrementalComplete,
};
const checkpointMetadata = buildCheckpoint({
  source: 'nintendo-transactions',
  scanMode: incrementalPlan.mode,
  rows: transactionList,
  keyOf: transactionKey,
  titleOf: (row) => row.title || null,
  timeOf: (row) => row.datetime || null,
  ordering: {
    field: 'datetime',
    direction: 'descending',
    parameter: '/my/transactions/<page>; no exposed sort control, observed transaction-date descending',
    reliability: 'observed-page-order-with-exact-iso-datetime',
    stopRule: 'scan newest-first until a row older than checkpoint.newestObservedAt is reached; equal-time rows are rescanned as overlap',
  },
  previousCheckpoint: incrementalPlan.checkpoint,
  mergedRowCount: transactionList.length,
  stopReason: stoppedReason,
  notes: ['The visible account surface only covers roughly two years. Incremental merging deliberately preserves older previously collected transaction evidence while scanning only the newly visible head of the ledger.'],
});
writeJsonAtomic(rawFile, { ...raw, transactions: transactionList });

const titles = deriveTitles(transactions);
writeJsonAtomic(dataFile, {
  schemaVersion: 1,
  source: 'nintendo-transactions',
  capturedAt: raw.finishedAt,
  sourceUrl: 'https://ec.nintendo.com/my/transactions/1',
  collectionMethod: raw.collectionMethod,
  coverage: {
    expectedTotal,
    totalPages,
    pagesCollected: seenPages.size,
    transactionCount: raw.validation.transactionCount,
    uniqueTitles: raw.validation.uniqueTitles,
    maximumHistory: 'two years according to the page text',
    transactionTypeCounts: raw.validation.transactionTypeCounts,
    itemTypeCounts: raw.validation.itemTypeCounts,
    platformCounts: raw.validation.platformCounts,
    incremental: {
      mode: incrementalPlan.mode,
      requested: incrementalPlan.requested,
      fallbackReason: incrementalPlan.fallbackReason,
      merge,
      checkpoint: checkpointMetadata,
    },
  },
  validation: raw.validation,
  transactions: transactionList,
  titles,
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
    implementation: '/my/transactions/<page>; stop on first datetime older than checkpoint.newestObservedAt',
  }),
});
logEvent({ event: 'finished', stoppedReason, validation: raw.validation, rawFile, dataFile });
session.close();
if (!raw.validation.complete && !probePages) process.exitCode = 2;
