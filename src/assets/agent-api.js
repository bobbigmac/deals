// Agent-facing API for this static page.
//
// This object is intentionally public to user-controlled local agents. It is
// not a server API and performs no network writes. The expected operator is a
// local IDE/browser agent using CDP in the user's existing tab. Keep actions
// deterministic and inspect returned summaries; do not scrape screenshots or
// synthesise bulk human clicks when these methods can do the operation.
//
// Discovery contract:
//   window.dealsAgent.apiVersion === 'bobdavies.deals/agent-api/v1'
//   await window.dealsAgent.instructions() -> concise agent-instructions.md router text
//   await window.dealsAgent.agentIndex() -> machine-readable resource graph
//   await window.dealsAgent.schema() -> ownership JSON schema
//   await window.dealsAgent.importState(objectOrJsonText, { source, merge })
//   await window.dealsAgent.setDealState(dealKey, stateOrNull)
// States: owned, subscription, wishlist, ignored, watch. Null clears manual
// state for that deal key.

import { importState as importLibraryState, matchLibrary, setDealState as setLibraryDealState, summary as librarySummary, exportState, clearState, titleKey, parseLibraryInput } from './library.js';
import { flushLibraryStore, loadSettings } from './state.js';

async function loadDealData() {
  return (await import('./market-data.js')).loadDealData();
}

async function collectStats() {
  return (await import('./data-stats.js')).collectDataStats();
}

const catalogCache = new Map();

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`Unable to load ${url}: HTTP ${response.status}`);
  return response.json();
}

async function catalogPayload(source) {
  if (!catalogCache.has(source)) {
    catalogCache.set(source, (async () => {
      const data = await loadDealData();
      const entry = (data.manifest.catalogs || []).find((catalog) => catalog.catalog === source);
      if (!entry) throw new Error(`Unknown catalogue: ${source}`);
      return fetchJson(new URL(`../data/${entry.file.replace(/^data\//, '')}`, import.meta.url));
    })().catch((error) => {
      catalogCache.delete(source);
      throw error;
    }));
  }
  return catalogCache.get(source);
}

function serialiseMatches(matches) {
  return [...matches.entries()].map(([key, match]) => ({
    key,
    state: match.state,
    confidence: match.confidence,
    entry: clone(match.entry)
  }));
}

async function items() {
  const data = await loadDealData();
  return clone(data.items);
}

async function manifest() {
  const data = await loadDealData();
  return clone(data.manifest);
}

async function matchCurrentLibrary() {
  const data = await loadDealData();
  return serialiseMatches(matchLibrary(data.items));
}

export function buildCatalogIndex(items) {
  const exact = new Map();
  for (const entry of items) {
    if (entry.type && entry.type !== 'game') continue;
    const key = entry.titleKey || titleKey(entry.title);
    if (!key) continue;
    if (!exact.has(key)) exact.set(key, []);
    exact.get(key).push(entry);
  }
  return { exact };
}

function chooseUnique(candidates) {
  const unique = [...new Map(candidates.map((entry) => [entry.id, entry])).values()];
  return unique.length === 1 ? unique[0] : null;
}

function rowTitleCandidates(row) {
  const titles = [row.title];
  if (Array.isArray(row.aliases)) titles.push(...row.aliases);
  if (row.catalogTitle) titles.push(row.catalogTitle);
  return [...new Set(titles.map((title) => titleKey(title)).filter(Boolean))];
}

// Deliberately small resolver surface: exact normalized titles and
// operator/user supplied aliases only. Prefix/token-overlap catalog entries are
// useful review candidates, not evidence: editions, sequels and bundles often
// share a leading title. Ambiguity stays unresolved for the LLM/operator to
// alias explicitly rather than being "scored" into a guess.
export function resolveCatalogTitle(row, index) {
  const keys = rowTitleCandidates(row);
  for (const key of keys) {
    const exact = chooseUnique(index.exact.get(key) || []);
    if (exact) return { entry: exact, method: key === titleKey(row.title) ? 'exact-title' : 'curated-alias' };
  }
  return null;
}

async function resolveRowsFromCatalogs(rows) {
  const report = {
    attempted: 0,
    exactTitle: 0,
    curatedAlias: 0,
    unresolved: 0,
    unresolvedRows: [],
    catalogs: {}
  };
  const byStore = new Map();
  for (const row of rows) {
    if (!row || typeof row !== 'object' || row.id || !row.title || !row.store) continue;
    if (!byStore.has(row.store)) byStore.set(row.store, []);
    byStore.get(row.store).push(row);
  }
  if (!byStore.size) return { rows, report };

  const resolvedRows = new Map(rows.map((row, index) => [index, row]));
  for (const [store, storeRows] of byStore) {
    let payload;
    try {
      payload = await catalogPayload(store);
    } catch (_) {
      report.unresolved += storeRows.length;
      report.unresolvedRows.push(...storeRows.map((row) => ({ store, title: row.title, titleKey: row.titleKey || titleKey(row.title), aliases: row.aliases || [] })));
      continue;
    }
    const items = payload.items || [];
    if (!items.length) {
      report.unresolved += storeRows.length;
      report.unresolvedRows.push(...storeRows.map((row) => ({ store, title: row.title, titleKey: row.titleKey || titleKey(row.title), aliases: row.aliases || [] })));
      continue;
    }
    const index = buildCatalogIndex(items);
    report.catalogs[store] = { rows: storeRows.length, catalogRows: items.length, resolved: 0 };
    for (const row of storeRows) {
      report.attempted += 1;
      const rowIndex = rows.indexOf(row);
      const resolution = resolveCatalogTitle(row, index);
      if (!resolution) {
        report.unresolved += 1;
        report.unresolvedRows.push({ store, title: row.title, titleKey: row.titleKey || titleKey(row.title), aliases: row.aliases || [] });
        continue;
      }
      const resolved = {
        ...row,
        id: resolution.entry.id,
        confidence: resolution.method === 'curated-alias' ? 'manual' : row.confidence,
        url: row.url || resolution.entry.url,
        platforms: row.platforms || resolution.entry.platforms,
        resolution: {
          type: 'offline-catalog',
          catalog: store,
          method: resolution.method,
          catalogTitleKey: resolution.entry.titleKey || titleKey(resolution.entry.title)
        }
      };
      resolvedRows.set(rowIndex, resolved);
      report.catalogs[store].resolved += 1;
      if (resolution.method === 'exact-title') report.exactTitle += 1;
      else report.curatedAlias += 1;
    }
  }
  return { rows: [...resolvedRows.values()], report };
}

async function importState(input, options = {}) {
  await loadDealData().catch(() => null);
  let preparedInput = input;
  let resolution = null;
  if (options.resolveCatalogIds !== false) {
    const parsedRows = parseLibraryInput(input).map((row) => ({ ...row }));
    const prepared = await resolveRowsFromCatalogs(parsedRows);
    preparedInput = prepared.rows;
    resolution = prepared.report;
  }
  const result = window.dealsLibrary.importState(preparedInput, { source: 'agent-api', merge: true, ...options });
  return clone({ ...result, catalogResolution: resolution });
}

async function setDealState(key, state) {
  const data = await loadDealData();
  const item = data.items.find((candidate) => candidate.key === key);
  if (!item) throw new Error(`Unknown deal key: ${key}`);
  return clone(setLibraryDealState(item, state));
}

async function instructions() {
  const response = await fetch(new URL('../agent-instructions.md', import.meta.url), { cache: 'no-cache' });
  if (!response.ok) throw new Error(`Unable to load agent instructions: HTTP ${response.status}`);
  return response.text();
}

async function agentIndex() {
  return fetchJson(new URL('../agent/index.json', import.meta.url), { cache: 'no-cache' });
}

async function schema() {
  return fetchJson(new URL('../ownership.schema.json', import.meta.url), { cache: 'no-cache' });
}

async function dataStats() {
  return clone(await collectStats());
}

async function exportBundle() {
  await flushLibraryStore().catch(() => null);
  return clone({
    schema: 'bobdavies.deals/client-export/v1',
    exportedAt: new Date().toISOString(),
    apiVersion: 'bobdavies.deals/agent-api/v1',
    library: exportState(),
    settings: loadSettings(),
    dataStats: await collectStats()
  });
}

async function lookupCatalog(query, { source = null, limit = 10 } = {}) {
  const data = await loadDealData();
  const catalogs = (data.manifest.catalogs || []).filter((catalog) => !source || catalog.catalog === source);
  const normalized = titleKey(query);
  if (!normalized) return [];
  const rows = [];
  for (const catalog of catalogs) {
    let payload;
    try {
      payload = await catalogPayload(catalog.catalog);
    } catch (_) {
      continue;
    }
    for (const entry of payload.items || []) {
      const key = entry.titleKey || titleKey(entry.title);
      if (String(entry.id).toLowerCase() === String(query).toLowerCase() || key.includes(normalized)) {
        rows.push({ catalog: catalog.catalog, ...clone(entry) });
        if (rows.length >= limit) return rows;
      }
    }
  }
  return rows;
}

export function installAgentApi() {
  window.dealsAgent = Object.freeze({
    apiVersion: 'bobdavies.deals/agent-api/v1',
    instructions,
    agentIndex,
    schema,
    manifest,
    items,
    importState,
    exportState: () => clone(exportState()),
    exportBundle,
    dataStats,
    clearState: () => clone(clearState()),
    summary: () => clone(librarySummary()),
    matchLibrary: matchCurrentLibrary,
    setDealState,
    lookupCatalog
  });
}
