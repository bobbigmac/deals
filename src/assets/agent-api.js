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
//   await window.dealsAgent.instructions() -> agent-instructions.md text
//   await window.dealsAgent.schema() -> ownership JSON schema
//   await window.dealsAgent.importState(objectOrJsonText, { source, merge })
//   await window.dealsAgent.setDealState(dealKey, stateOrNull)
// States: owned, subscription, wishlist, ignored, watch. Null clears manual
// state for that deal key.

import { importState as importLibraryState, matchLibrary, setDealState as setLibraryDealState, summary as librarySummary, exportState, clearState, titleKey } from './library.js';
import { loadDealData } from './view.js';

const catalogCache = new Map();

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Unable to load ${url}: HTTP ${response.status}`);
  return response.json();
}

async function catalogPayload(source) {
  if (!catalogCache.has(source)) {
    catalogCache.set(source, fetchJson(new URL(`../data/catalog/${encodeURIComponent(source)}.json`, import.meta.url)).catch((error) => {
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

async function importState(input, options = {}) {
  await loadDealData().catch(() => null);
  return clone(window.dealsLibrary.importState(input, { source: 'agent-api', merge: true, ...options }));
}

async function setDealState(key, state) {
  const data = await loadDealData();
  const item = data.items.find((candidate) => candidate.key === key);
  if (!item) throw new Error(`Unknown deal key: ${key}`);
  return clone(setLibraryDealState(item, state));
}

async function instructions() {
  const response = await fetch(new URL('../agent-instructions.md', import.meta.url));
  if (!response.ok) throw new Error(`Unable to load agent instructions: HTTP ${response.status}`);
  return response.text();
}

async function schema() {
  return fetchJson(new URL('../ownership.schema.json', import.meta.url));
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
    schema,
    manifest,
    items,
    importState,
    exportState: () => clone(exportState()),
    clearState: () => clone(clearState()),
    summary: () => clone(librarySummary()),
    matchLibrary: matchCurrentLibrary,
    setDealState,
    lookupCatalog
  });
}
