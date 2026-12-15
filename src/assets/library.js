// Agent note: this module is part of the site's intentional machine layer.
// window.dealsLibrary is a narrow compatibility API; window.dealsAgent in
// agent-api.js is the primary interface. Keep import parsing forgiving, but
// keep exported state canonical and free of credentials, cookies, payment data
// or unrelated personally identifying export rows.
import { clearLibrary, emptyLibrary, loadLibrary, saveLibrary } from './state.js';
import { ownershipTitleKey, titleKey } from './title-key.js';

export { titleKey } from './title-key.js';

const VALID_STATES = new Set(['owned', 'subscription', 'wishlist', 'ignored', 'watch']);
const CONFIDENCE_RANK = {
  manual: 5,
  'exact-id': 4,
  'store-title': 3,
  'cross-title': 2,
  uncertain: 1
};

function normalizeEntry(raw, index, source = 'import', batchImportedAt = new Date().toISOString()) {
  if (!raw || typeof raw !== 'object') return { error: `row ${index + 1}: not an object` };
  const entry = { ...raw };
  entry.store = String(entry.store || entry.source || '').trim().toLowerCase();
  entry.state = String(entry.state || entry.status || 'owned').trim().toLowerCase();
  entry.id = entry.id === undefined || entry.id === null ? '' : String(entry.id).trim();
  entry.title = String(entry.title || entry.name || '').trim();
  if (!entry.store) return { error: `row ${index + 1}: missing store` };
  if (!VALID_STATES.has(entry.state)) return { error: `row ${index + 1}: unsupported state ${entry.state}` };
  if (!entry.id && !entry.title && !entry.dealKey) return { error: `row ${index + 1}: needs id, title or dealKey` };
  entry.confidence = entry.confidence || (entry.id ? 'exact-id' : entry.store ? 'store-title' : 'uncertain');
  entry.evidence = entry.evidence || { type: source };
  entry.importedAt = entry.importedAt || batchImportedAt;
  entry.updatedAt = entry.updatedAt || entry.importedAt;
  if (!entry.titleKey && entry.title) entry.titleKey = titleKey(entry.title);
  return { entry };
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === ',') {
      row.push(cell);
      cell = '';
    } else if (char === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (char !== '\r') cell += char;
  }
  row.push(cell);
  rows.push(row);
  const header = rows.shift()?.map((value) => value.trim().toLowerCase()) || [];
  if (!header.includes('store') || !header.includes('state')) throw new Error('CSV needs at least store and state columns');
  return rows.filter((values) => values.some((value) => value.trim())).map((values) => Object.fromEntries(header.map((key, index) => [key, values[index] || ''])));
}

function parseNewlineText(text) {
  return text.split(/\n+/).map((line) => line.trim()).filter(Boolean).map((line) => {
    const parts = line.split(':').map((part) => part.trim()).filter(Boolean);
    const store = parts.shift() || '';
    let state = 'owned';
    if (VALID_STATES.has((parts[parts.length - 1] || '').toLowerCase())) state = parts.pop().toLowerCase();
    if (parts.length === 1) return { store, title: parts[0], state };
    const [id, ...titleParts] = parts;
    return { store, id, title: titleParts.join(': '), state };
  });
}

export function parseLibraryInput(input) {
  if (typeof input === 'object' && input !== null) {
    if (Array.isArray(input)) return input;
    if (Array.isArray(input.items) || Array.isArray(input.preferences)) return [...(input.items || []), ...(input.preferences || [])];
    throw new Error('JSON object does not contain items or preferences');
  }
  const text = String(input || '').trim();
  if (!text) throw new Error('Empty library input');
  if (text.startsWith('{') || text.startsWith('[')) {
    const parsed = JSON.parse(text);
    return parseLibraryInput(parsed);
  }
  const firstLine = text.split(/\n/, 1)[0].toLowerCase();
  if (firstLine.includes(',') && firstLine.includes('store') && firstLine.includes('state')) return parseCsv(text);
  return parseNewlineText(text);
}

function identity(entry) {
  if (entry.dealKey) return `deal:${entry.dealKey}`;
  if (entry.id) return `id:${entry.store}:${entry.id.toLowerCase()}`;
  return `title:${entry.store}:${titleKey(entry.title)}`;
}

function chooseEntry(existing, incoming) {
  if (!existing) return incoming;
  const existingRank = CONFIDENCE_RANK[existing.confidence] || 0;
  const incomingRank = CONFIDENCE_RANK[incoming.confidence] || 0;
  const winner = existingRank !== incomingRank
    ? (existingRank > incomingRank ? existing : incoming)
    : (new Date(incoming.updatedAt || 0) >= new Date(existing.updatedAt || 0) ? incoming : existing);
  if (winner === incoming && existing.importedAt && (!incoming.importedAt || new Date(existing.importedAt) < new Date(incoming.importedAt))) {
    return { ...incoming, importedAt: existing.importedAt };
  }
  return winner;
}

function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
}

export function mergeEntries(existingEntries, importedEntries) {
  const merged = new Map();
  for (const entry of existingEntries) merged.set(identity(entry), entry);
  let changed = 0;
  for (const entry of importedEntries) {
    const key = identity(entry);
    const previous = merged.get(key);
    const chosen = chooseEntry(previous, entry);
    if (!previous || stableStringify(previous) !== stableStringify(chosen)) changed += 1;
    merged.set(key, chosen);
  }
  return { entries: [...merged.values()], changed };
}

export function importState(input, { source = 'import', merge = true } = {}) {
  const warnings = [];
  const rows = parseLibraryInput(input);
  const normalized = [];
  const rejected = [];
  const batchImportedAt = new Date().toISOString();
  rows.forEach((row, index) => {
    const result = normalizeEntry(row, index, source, batchImportedAt);
    if (result.entry) normalized.push(result.entry);
    else rejected.push(result.error);
  });
  const current = loadLibrary();
  const base = merge ? current.items : [];
  const merged = mergeEntries(base, normalized);
  const library = saveLibrary({
    ...current,
    agent: { name: source, version: '1' },
    items: merged.entries
  });
  window.dispatchEvent(new CustomEvent('deals-library-change', { detail: { source } }));
  return {
    ok: rejected.length === 0,
    imported: normalized.length,
    merged: merged.entries.length,
    changed: merged.changed,
    rejected: rejected.length,
    rejectionReasons: rejected.slice(0, 20),
    matched: 0,
    warnings,
    generatedAt: library.generatedAt
  };
}

const STATE_PRIORITY = {
  ignored: 5,
  owned: 4,
  subscription: 3,
  watch: 2,
  wishlist: 1
};

function chooseTitleEntry(existing, incoming) {
  if (!existing) return incoming;
  const stateDiff = (STATE_PRIORITY[incoming.state] || 0) - (STATE_PRIORITY[existing.state] || 0);
  if (stateDiff) return stateDiff > 0 ? incoming : existing;
  return chooseEntry(existing, incoming);
}

function entryTitleKeys(entry) {
  const keys = [entry.titleKey];
  if (Array.isArray(entry.aliases)) keys.push(...entry.aliases.map((title) => titleKey(title)));
  if (entry.catalogTitle) keys.push(titleKey(entry.catalogTitle));
  return [...new Set(keys.filter(Boolean))];
}

function entryOwnershipKeys(entry) {
  const keys = [entry.titleKey || titleKey(entry.title)];
  if (Array.isArray(entry.aliases)) keys.push(...entry.aliases.map((title) => titleKey(title)));
  if (entry.catalogTitle) keys.push(titleKey(entry.catalogTitle));
  return [...new Set(keys.map((key) => ownershipTitleKey(key)).filter(Boolean))];
}

export function matchLibrary(items, library = loadLibrary()) {
  const direct = new Map();
  const exactIds = new Map();
  const storeTitles = new Map();
  const allTitles = new Map();
  const storeOwnershipTitles = new Map();
  const allOwnershipTitles = new Map();

  for (const entry of library.items) {
    if (entry.dealKey) direct.set(entry.dealKey, entry);
    if (entry.store && entry.id) exactIds.set(`${entry.store}:${String(entry.id).toLowerCase()}`, entry);
    for (const key of entryTitleKeys(entry)) {
      if (entry.store) storeTitles.set(`${entry.store}:${key}`, entry);
      allTitles.set(key, chooseTitleEntry(allTitles.get(key), entry));
    }
    for (const key of entryOwnershipKeys(entry)) {
      if (entry.store) storeOwnershipTitles.set(`${entry.store}:${key}`, entry);
      allOwnershipTitles.set(key, chooseTitleEntry(allOwnershipTitles.get(key), entry));
    }
  }

  const matches = new Map();
  for (const item of items) {
    const exactTitleKey = item.titleKey || titleKey(item.title);
    const ownershipKey = ownershipTitleKey(item.title);
    let entry = direct.get(item.key) || exactIds.get(`${item.source}:${String(item.id).toLowerCase()}`);
    let confidence = entry ? (entry.dealKey ? 'manual' : 'exact-id') : null;
    if (!entry) {
      entry = storeTitles.get(`${item.source}:${exactTitleKey}`);
      confidence = entry ? 'store-title' : null;
    }
    if (!entry) {
      entry = allTitles.get(exactTitleKey);
      confidence = entry ? 'cross-title' : null;
    }
    if (!entry) {
      entry = storeOwnershipTitles.get(`${item.source}:${ownershipKey}`);
      confidence = entry ? 'store-title' : null;
    }
    if (!entry) {
      entry = allOwnershipTitles.get(ownershipKey);
      confidence = entry ? 'cross-title' : null;
    }
    if (entry) matches.set(item.key, { state: entry.state, confidence, entry, crossStore: entry.store !== item.source });
  }
  return matches;
}

export function libraryBreakdown(library = loadLibrary()) {
  const counts = {};
  const stores = {};
  const evidenceTypes = {};
  let exactIds = 0;
  let titleOnly = 0;
  let manual = 0;
  let catalogResolved = 0;
  for (const entry of library.items) {
    counts[entry.state] = (counts[entry.state] || 0) + 1;
    stores[entry.store] = (stores[entry.store] || 0) + 1;
    const evidenceType = entry.evidence?.type || 'unknown';
    evidenceTypes[evidenceType] = (evidenceTypes[evidenceType] || 0) + 1;
    if (entry.id) exactIds += 1;
    else titleOnly += 1;
    if (entry.confidence === 'manual' || entry.evidence?.type === 'manual') manual += 1;
    if (entry.resolution?.type === 'offline-catalog') catalogResolved += 1;
  }
  return {
    counts,
    stores,
    evidenceTypes,
    exactIds,
    titleOnly,
    manual,
    catalogResolved
  };
}

export function summary() {
  const library = loadLibrary();
  return {
    schema: library.schema,
    generatedAt: library.generatedAt,
    total: library.items.length,
    ...libraryBreakdown(library)
  };
}

export function exportState() {
  return loadLibrary();
}

export function clearState() {
  clearLibrary();
  window.dispatchEvent(new CustomEvent('deals-library-change', { detail: { source: 'clear' } }));
  return { ok: true };
}

function manualDealEntry(item, state) {
  const now = new Date().toISOString();
  return {
    store: item.source,
    id: item.id,
    title: item.title,
    titleKey: item.titleKey || titleKey(item.title),
    dealKey: item.key,
    state,
    confidence: 'manual',
    evidence: { type: 'manual' },
    importedAt: now,
    updatedAt: now
  };
}

export function setDealState(item, state) {
  if (state !== null && !VALID_STATES.has(state)) throw new Error(`Unsupported state ${state}`);
  const library = loadLibrary();
  const next = {
    ...library,
    items: library.items.filter((entry) => entry.dealKey !== item.key)
  };
  if (state) next.items.push(manualDealEntry(item, state));
  saveLibrary(next);
  window.dispatchEvent(new CustomEvent('deals-library-change', { detail: { source: 'manual' } }));
  return summary();
}

export function toggleDealState(item, state) {
  const library = loadLibrary();
  const active = library.items.some((entry) => entry.dealKey === item.key && entry.state === state);
  return setDealState(item, active ? null : state);
}

export function installLibraryApi() {
  window.dealsLibrary = {
    importState(input, options) {
      const result = importState(input, options);
      const items = window.dealsDataItems || [];
      if (items.length) {
        const keys = new Set(matchLibrary(items).keys());
        result.matched = keys.size;
      }
      return result;
    },
    exportState,
    clearState,
    summary,
    matchLibrary,
    setDealState,
    toggleDealState
  };
}
