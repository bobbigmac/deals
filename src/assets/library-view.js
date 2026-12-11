import { libraryCardHtml } from './deal-card.js';
import { loadLibrary, loadLibraryViewSettings, saveLibraryViewSettings } from './state.js';
import { sourceLabel } from './source-labels.js';
import { ownershipTitleKey, ownershipTitleKeyFromKey, titleKey } from './title-key.js';

const DATA_BASE = new URL('../data/', import.meta.url);
const PAGE_SIZE = 100;
let digestPromise = null;
let thumbnailIndex = null;
let thumbnailError = null;
let currentPage = 1;
let groupedLibrary = null;
let groupedGames = [];

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`Unable to load ${url}: HTTP ${response.status}`);
  return response.json();
}

export function buildThumbnailIndex(payload) {
  const urls = (payload.urls || []).map(([prefixIndex, suffix]) => `${prefixIndex >= 0 ? payload.prefixes[prefixIndex] : ''}${suffix}`);
  const byExactId = new Map();
  const byTitle = new Map();
  for (const [sourceIndex, id, key, urlIndex] of payload.entries || []) {
    const row = {
      source: payload.sources[sourceIndex],
      id: String(id),
      titleKey: key,
      image: urls[urlIndex]
    };
    byExactId.set(`${row.source}:${row.id.toLowerCase()}`, row);
    if (!row.titleKey) continue;
    if (!byTitle.has(row.titleKey)) byTitle.set(row.titleKey, []);
    byTitle.get(row.titleKey).push(row);
  }
  return { payload, byExactId, byTitle };
}

async function loadThumbnailIndex() {
  if (digestPromise) return digestPromise;
  digestPromise = (async () => {
    const manifest = await fetchJson(new URL('manifest.json', DATA_BASE), { cache: 'no-cache' });
    const file = manifest.thumbnails?.file;
    if (!file) throw new Error('Data manifest does not include a thumbnail digest');
    const payload = await fetchJson(new URL(file.replace(/^data\//, ''), DATA_BASE));
    thumbnailIndex = buildThumbnailIndex(payload);
    return thumbnailIndex;
  })();
  return digestPromise;
}

function entryTitleKeys(entry) {
  const titles = [entry.title, entry.catalogTitle, ...(Array.isArray(entry.aliases) ? entry.aliases : [])];
  return [...new Set(titles.flatMap((title) => {
    const exact = titleKey(title);
    return [exact, ownershipTitleKey(title)];
  }).filter(Boolean))];
}

export function resolveThumbnail(entry, index) {
  if (!index) return {};
  if (entry.store && entry.id) {
    const exact = index.byExactId.get(`${entry.store}:${String(entry.id).toLowerCase()}`);
    if (exact) return { image: exact.image, imageSource: exact.source };
  }
  for (const key of entryTitleKeys(entry)) {
    const candidates = index.byTitle.get(key) || [];
    if (!candidates.length) continue;
    const sameStore = candidates.find((candidate) => candidate.source === entry.store);
    const chosen = sameStore || candidates[0];
    return { image: chosen.image, imageSource: chosen.source };
  }
  return {};
}

const dateTimeCache = new Map();

function timeMs(value) {
  if (!value) return NaN;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  const raw = String(value);
  if (dateTimeCache.has(raw)) return dateTimeCache.get(raw);
  const time = new Date(raw).getTime();
  if (dateTimeCache.size > 50000) dateTimeCache.clear();
  dateTimeCache.set(raw, time);
  return time;
}

function laterTime(best, value) {
  if (!value) return best;
  const time = timeMs(value);
  return Number.isFinite(time) && time > best ? time : best;
}

function isoTime(time) {
  return Number.isFinite(time) && time > -Infinity ? new Date(time).toISOString() : null;
}

function scanDatedRows(best, rows, fields) {
  if (!Array.isArray(rows)) return best;
  for (const row of rows) {
    for (const field of fields) best = laterTime(best, row?.[field]);
  }
  return best;
}

function acquiredTime(entry) {
  const platform = entry.platform && typeof entry.platform === 'object' ? entry.platform : {};
  let best = -Infinity;
  best = laterTime(best, entry.acquiredAt);
  best = laterTime(best, entry.acquiredOn);
  best = laterTime(best, entry.acquisitionDate);
  best = laterTime(best, entry.purchasedAt);
  best = laterTime(best, entry.claimedAt);
  best = laterTime(best, entry.evidence?.acquiredAt);
  best = laterTime(best, entry.evidence?.acquiredOn);
  best = laterTime(best, entry.evidence?.purchasedAt);
  best = laterTime(best, entry.evidence?.claimedAt);
  best = laterTime(best, platform.lastAcquiredOn);
  best = laterTime(best, platform.firstAcquiredOn);
  best = laterTime(best, platform.lastPurchasedAt);
  best = laterTime(best, platform.firstPurchasedAt);
  best = laterTime(best, platform.lastClaimedAt);
  best = laterTime(best, platform.firstClaimedAt);
  if (Array.isArray(platform.acquisitionDates)) for (const value of platform.acquisitionDates) best = laterTime(best, value);
  best = scanDatedRows(best, entry.evidenceRows, ['acquiredAt', 'acquiredOn', 'purchasedAt', 'claimedAt']);
  best = scanDatedRows(best, entry.evidenceOrders, ['purchasedAt', 'acquiredAt', 'claimedAt']);
  best = scanDatedRows(best, entry.evidenceClaims, ['claimedAt', 'acquiredAt', 'purchasedAt']);
  best = scanDatedRows(best, entry.transactions, ['datetime', 'purchasedAt', 'acquiredAt', 'claimedAt']);
  best = scanDatedRows(best, platform.transactions, ['datetime', 'purchasedAt', 'acquiredAt', 'claimedAt']);
  return best;
}

function ingestedTime(entry) {
  let best = -Infinity;
  best = laterTime(best, entry.importedAt);
  best = laterTime(best, entry.updatedAt);
  best = laterTime(best, entry.evidence?.importedAt);
  best = laterTime(best, entry.evidence?.updatedAt);
  return best;
}

export function entryAcquiredAt(entry) {
  return isoTime(acquiredTime(entry));
}

export function entryIngestedAt(entry) {
  return isoTime(ingestedTime(entry));
}

function groupKeys(entry, ownershipKeyFor = ownershipTitleKey) {
  const titles = [entry.title, entry.catalogTitle, ...(Array.isArray(entry.aliases) ? entry.aliases : [])];
  const keys = [...new Set(titles.map((title) => ownershipKeyFor(title)).filter(Boolean))];
  if (keys.length) return keys;
  if (entry.store && entry.id) return [`id:${entry.store}:${String(entry.id).toLowerCase()}`];
  return [`row:${entry.store || 'unknown'}:${titleKey(entry.title || entry.id || 'untitled')}`];
}

function chooseDisplayTitle(entries, titleKeyFor = titleKey) {
  if (entries.length === 1) {
    const only = entries[0];
    return String(only.catalogTitle || only.title || only.id || 'Untitled library item').trim() || 'Untitled library item';
  }
  const counts = new Map();
  for (const entry of entries) {
    const title = String(entry.catalogTitle || entry.title || '').trim();
    if (!title) continue;
    const key = titleKeyFor(title);
    const row = counts.get(key) || { title, count: 0 };
    row.count += 1;
    if (title.length < row.title.length) row.title = title;
    counts.set(key, row);
  }
  const best = [...counts.values()].sort((a, b) => b.count - a.count || a.title.length - b.title.length || a.title.localeCompare(b.title))[0];
  return best?.title || entries[0]?.title || entries[0]?.id || 'Untitled library item';
}

function addDisplayValue(target, raw) {
  const value = String(raw || '').trim();
  if (value && !target.has(value.toLowerCase())) target.set(value.toLowerCase(), value);
}

function addPlatformValues(target, entry) {
  if (Array.isArray(entry.platforms)) for (const value of entry.platforms) addDisplayValue(target, value);
  if (typeof entry.platform === 'string') addDisplayValue(target, entry.platform);
  if (Array.isArray(entry.platform?.platforms)) for (const value of entry.platform.platforms) addDisplayValue(target, value);
}

function sortedDisplayValues(target, compare = (a, b) => a.localeCompare(b)) {
  return [...target.values()].sort(compare);
}

function uniqueSorted(values, compare = (a, b) => a.localeCompare(b)) {
  const byKey = new Map();
  for (const raw of values) {
    const value = String(raw || '').trim();
    if (value && !byKey.has(value.toLowerCase())) byKey.set(value.toLowerCase(), value);
  }
  return [...byKey.values()].sort(compare);
}

function thumbnailEntryRank(entry) {
  const confidence = { manual: 5, 'exact-id': 4, 'store-title': 3, 'cross-title': 2, uncertain: 1 }[entry.confidence] || 0;
  return (entry.id ? 10 : 0) + confidence;
}

export function resolveGameThumbnail(group, index) {
  if (!index) return {};
  const entries = [...(group.entries || [])].sort((a, b) => thumbnailEntryRank(b) - thumbnailEntryRank(a));
  for (const entry of entries) {
    const resolved = resolveThumbnail(entry, index);
    if (resolved.image) return resolved;
  }
  return {};
}

function searchTextFor(entries, stores, platforms) {
  const values = [];
  for (const entry of entries) {
    values.push(entry.title, entry.catalogTitle, entry.id, entry.dealKey);
    if (Array.isArray(entry.aliases)) values.push(...entry.aliases);
  }
  for (const store of stores) values.push(sourceLabel(store));
  values.push(...platforms);
  return values.filter(Boolean).join(' ').toLowerCase();
}

export function groupOwnedEntries(entries) {
  const titleKeyCache = new Map();
  const ownershipKeyCache = new Map();
  const cachedTitleKey = (title) => {
    const raw = String(title || '');
    if (!titleKeyCache.has(raw)) titleKeyCache.set(raw, titleKey(raw));
    return titleKeyCache.get(raw);
  };
  const cachedOwnershipKey = (title) => {
    const raw = String(title || '');
    if (!ownershipKeyCache.has(raw)) ownershipKeyCache.set(raw, ownershipTitleKeyFromKey(cachedTitleKey(raw)));
    return ownershipKeyCache.get(raw);
  };
  const parent = new Map();
  const find = (key) => {
    if (!parent.has(key)) parent.set(key, key);
    let root = key;
    while (parent.get(root) !== root) root = parent.get(root);
    let current = key;
    while (parent.get(current) !== current) {
      const next = parent.get(current);
      parent.set(current, root);
      current = next;
    }
    return root;
  };
  const union = (a, b) => {
    const ar = find(a);
    const br = find(b);
    if (ar !== br) parent.set(br, ar);
  };

  const owned = [];
  const firstKeys = [];
  for (const entry of entries || []) {
    if (entry.state !== 'owned') continue;
    const keys = groupKeys(entry, cachedOwnershipKey);
    for (let index = 1; index < keys.length; index += 1) union(keys[0], keys[index]);
    owned.push(entry);
    firstKeys.push(keys[0]);
  }

  const buckets = new Map();
  for (let index = 0; index < owned.length; index += 1) {
    const root = find(firstKeys[index]);
    if (!buckets.has(root)) buckets.set(root, []);
    buckets.get(root).push(owned[index]);
  }

  return [...buckets.entries()].map(([key, rows]) => {
    const title = chooseDisplayTitle(rows, cachedTitleKey);
    const storeValues = new Map();
    const platformValues = new Map();
    let acquiredTimeMs = -Infinity;
    let ingestedTimeMs = -Infinity;
    let preferredEntry = rows[0];
    let preferredRank = thumbnailEntryRank(preferredEntry);
    let url = '';
    let image = '';
    for (const entry of rows) {
      addDisplayValue(storeValues, entry.store || 'unknown');
      addPlatformValues(platformValues, entry);
      const acquired = acquiredTime(entry);
      const ingested = ingestedTime(entry);
      if (acquired > acquiredTimeMs) acquiredTimeMs = acquired;
      if (ingested > ingestedTimeMs) ingestedTimeMs = ingested;
      const rank = thumbnailEntryRank(entry);
      if (rank > preferredRank) {
        preferredRank = rank;
        preferredEntry = entry;
      }
      if (!url && entry.url) url = entry.url;
      if (!image && entry.image) image = entry.image;
    }
    const stores = sortedDisplayValues(storeValues, (a, b) => sourceLabel(a).localeCompare(sourceLabel(b)));
    const platforms = sortedDisplayValues(platformValues);
    const recencyTimeMs = acquiredTimeMs > -Infinity ? acquiredTimeMs : ingestedTimeMs;
    const acquiredAt = isoTime(acquiredTimeMs);
    const updatedAt = isoTime(ingestedTimeMs);
    const recencyAt = isoTime(recencyTimeMs) || '';
    return {
      key,
      title,
      sortTitle: cachedTitleKey(title),
      entries: rows,
      stores,
      storeCount: stores.length,
      platforms,
      platformCount: platforms.length,
      copyCount: rows.length,
      acquiredAt,
      updatedAt,
      recencyAt,
      recencyTime: recencyTimeMs,
      updatedTime: ingestedTimeMs,
      recencyKind: acquiredAt ? 'acquired' : 'ingested',
      url: url || preferredEntry?.url || '',
      image,
      confidence: preferredEntry?.confidence || ''
    };
  });
}

function ownedGames() {
  const library = loadLibrary();
  if (library !== groupedLibrary) {
    groupedLibrary = library;
    groupedGames = groupOwnedEntries(library.items || []);
  }
  return groupedGames;
}

function readLibraryControls() {
  const settings = loadLibraryViewSettings();
  const checkedStores = [...document.querySelectorAll('#library-store-filters input[type="checkbox"]:checked')].map((input) => input.value);
  return {
    search: document.querySelector('#library-filter-search')?.value.trim().toLowerCase() || '',
    sort: document.querySelector('#library-filter-sort')?.value || settings.sort || 'acquired',
    stores: checkedStores
  };
}

function urlLibrarySettings() {
  const params = new URLSearchParams(window.location.search);
  const settings = {};
  if (params.has('q')) settings.search = params.get('q') || '';
  if (params.has('stores')) settings.stores = (params.get('stores') || '').split(',').filter(Boolean);
  else if (params.has('store')) settings.stores = (params.get('store') || '').split(',').filter(Boolean);
  if (params.has('sort')) settings.sort = params.get('sort') || 'acquired';
  if (params.has('page')) {
    const page = Number(params.get('page'));
    if (Number.isInteger(page) && page > 1) settings.page = page;
  }
  return settings;
}

function updateUrlState(controls) {
  if (!window.history?.replaceState) return;
  const params = new URLSearchParams();
  if (controls.search) params.set('q', controls.search);
  if (controls.sort && controls.sort !== 'acquired') params.set('sort', controls.sort);
  const allStoreCount = document.querySelectorAll('#library-store-filters input[type="checkbox"]').length;
  if (allStoreCount && controls.stores.length !== allStoreCount) params.set('stores', controls.stores.join(','));
  if (currentPage > 1) params.set('page', String(currentPage));
  const query = params.toString();
  window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
}

function updateActiveFilterSummary(controls) {
  const target = document.querySelector('#library-active-filters');
  if (!target) return;
  const parts = [];
  const allStoreCount = document.querySelectorAll('#library-store-filters input[type="checkbox"]').length;
  if (controls.search) parts.push(`search “${controls.search}”`);
  if (controls.sort !== 'acquired') parts.push(`sort ${controls.sort}`);
  if (allStoreCount && controls.stores.length !== allStoreCount) parts.push(`${controls.stores.length}/${allStoreCount} stores`);
  target.textContent = parts.length ? `${parts.length} active filter${parts.length === 1 ? '' : 's'}: ${parts.join(' · ')}` : 'No library filters active.';
}

export function filterLibraryGames(groups, controls) {
  return groups.filter((group) => {
    if (!group.stores.some((store) => controls.stores.includes(store))) return false;
    if (controls.search) {
      if (!group.searchText) group.searchText = searchTextFor(group.entries, group.stores, group.platforms);
      if (!group.searchText.includes(controls.search)) return false;
    }
    return true;
  });
}

function compareRecency(a, b) {
  return (b.recencyTime ?? -Infinity) - (a.recencyTime ?? -Infinity) || a.sortTitle.localeCompare(b.sortTitle);
}

export function sortLibraryGames(groups, sort) {
  const sorted = [...groups];
  if (sort === 'platforms') {
    sorted.sort((a, b) => b.storeCount - a.storeCount || b.platformCount - a.platformCount || compareRecency(a, b));
  } else if (sort === 'ingested') {
    sorted.sort((a, b) => (b.updatedTime ?? -Infinity) - (a.updatedTime ?? -Infinity) || a.sortTitle.localeCompare(b.sortTitle));
  } else if (sort === 'store') {
    sorted.sort((a, b) => sourceLabel(a.stores[0]).localeCompare(sourceLabel(b.stores[0])) || a.sortTitle.localeCompare(b.sortTitle));
  } else if (sort === 'title') {
    sorted.sort((a, b) => a.sortTitle.localeCompare(b.sortTitle));
  } else {
    sorted.sort(compareRecency);
  }
  return sorted;
}

function emptyLibraryHtml(totalOwned) {
  const message = totalOwned
    ? 'No owned games match the current library filters.'
    : 'No owned games are stored in this browser yet.';
  return `<section class="all-deals library-empty-state" aria-labelledby="library-results-heading">
  <div class="section-heading">
    <h2 id="library-results-heading">Owned games</h2>
    <p>${escapeHtml(message)}</p>
  </div>
  <p><a class="button-link" href="../settings/">Inspect local state and CDP guidance in Settings</a></p>
</section>`;
}

export function libraryPaginationHtml(total, page) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (pages <= 1) return '';
  const numbered = [...new Set([1, 2, page - 1, page, page + 1, pages - 1, pages]
    .filter((value) => value >= 1 && value <= pages))].sort((a, b) => a - b);
  let previous = 0;
  const numbers = numbered.map((value) => {
    const gap = previous && value - previous > 1 ? '<span class="pagination-gap" aria-hidden="true">…</span>' : '';
    previous = value;
    return `${gap}<button type="button" data-library-page="${value}"${value === page ? ' aria-current="page"' : ''}>${value}</button>`;
  }).join('');
  return `<nav class="pagination-row" aria-label="Owned library pages">
  <button type="button" data-library-page="${page - 1}"${page <= 1 ? ' disabled' : ''}>Previous</button>
  <div class="pagination-pages">${numbers}</div>
  <span class="pagination-status">Page ${page} of ${pages}</span>
  <button type="button" data-library-page="${page + 1}"${page >= pages ? ' disabled' : ''}>Next</button>
</nav>`;
}

function libraryResultsHtml(groups, visible, page) {
  const cards = visible.map((group) => libraryCardHtml({ ...group, ...resolveGameThumbnail(group, thumbnailIndex) })).join('\n');
  return `<section class="all-deals" aria-labelledby="library-results-heading">
  <div class="section-heading">
    <h2 id="library-results-heading">Owned games</h2>
    <p>${groups.length.toLocaleString('en-GB')} deduplicated owned game${groups.length === 1 ? '' : 's'} match the current filters.</p>
  </div>
  <div class="deal-grid library-grid">${cards}</div>
  ${libraryPaginationHtml(groups.length, page)}
</section>`;
}

function storeFilterOptionsHtml(stores, checkedStores) {
  return stores.map((store) => {
    const checked = checkedStores instanceof Map ? checkedStores.get(store) !== false : true;
    return `<label><input type="checkbox" value="${escapeHtml(store)}"${checked ? ' checked' : ''}> ${escapeHtml(sourceLabel(store))}</label>`;
  }).join('\n        ');
}

function ensureStoreOptions(groups) {
  const fieldset = document.querySelector('#library-store-filters');
  if (!fieldset) return;
  const checkedStores = new Map([...fieldset.querySelectorAll('input[type="checkbox"]')].map((input) => [input.value, input.checked]));
  const stores = uniqueSorted(groups.flatMap((group) => group.stores), (a, b) => sourceLabel(a).localeCompare(sourceLabel(b)));
  const currentStores = [...checkedStores.keys()].sort((a, b) => sourceLabel(a).localeCompare(sourceLabel(b)));
  if (stores.join('\0') === currentStores.join('\0')) return;
  const legend = fieldset.querySelector('legend')?.outerHTML || '<legend>Stores</legend>';
  fieldset.innerHTML = `${legend}\n        ${storeFilterOptionsHtml(stores, checkedStores)}`;
}

export function renderLibraryView() {
  const container = document.querySelector('#library-results');
  if (!container) return;
  const allOwned = ownedGames();
  ensureStoreOptions(allOwned);
  const controls = readLibraryControls();
  saveLibraryViewSettings({ ...loadLibraryViewSettings(), ...controls });
  const filtered = sortLibraryGames(filterLibraryGames(allOwned, controls), controls.sort);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  currentPage = Math.min(Math.max(1, currentPage), totalPages);
  updateUrlState(controls);
  updateActiveFilterSummary(controls);
  const firstIndex = (currentPage - 1) * PAGE_SIZE;
  const visible = filtered.slice(firstIndex, firstIndex + PAGE_SIZE);
  container.innerHTML = filtered.length ? libraryResultsHtml(filtered, visible, currentPage) : emptyLibraryHtml(allOwned.length);
  const count = document.querySelector('#library-count');
  if (count) {
    const rows = allOwned.reduce((sum, group) => sum + group.copyCount, 0);
    const suffix = thumbnailError ? ` Thumbnail digest unavailable: ${thumbnailError}.` : '';
    const range = filtered.length ? `${(firstIndex + 1).toLocaleString('en-GB')}–${(firstIndex + visible.length).toLocaleString('en-GB')}` : '0';
    count.textContent = `Showing ${range} of ${filtered.length.toLocaleString('en-GB')} deduplicated owned games (${rows.toLocaleString('en-GB')} storefront records in local state).${suffix}`;
  }
}

function normalizedStoredSettings() {
  const settings = { ...loadLibraryViewSettings(), ...urlLibrarySettings() };
  if (!Array.isArray(settings.stores) && typeof settings.store === 'string') settings.stores = settings.store ? [settings.store] : null;
  if (settings.sort === 'updated') settings.sort = 'ingested';
  if (!['acquired', 'platforms', 'ingested', 'title', 'store'].includes(settings.sort)) settings.sort = 'acquired';
  return settings;
}

function applyStoredSettings() {
  const settings = normalizedStoredSettings();
  const search = document.querySelector('#library-filter-search');
  const sort = document.querySelector('#library-filter-sort');
  if (search) search.value = settings.search || '';
  if (sort) sort.value = settings.sort || 'acquired';
  if (Array.isArray(settings.stores)) {
    for (const input of document.querySelectorAll('#library-store-filters input[type="checkbox"]')) {
      input.checked = settings.stores.includes(input.value);
    }
  }
  return settings;
}

export async function initLibraryView() {
  const controls = document.querySelector('#library-controls');
  if (!controls) return;
  ensureStoreOptions(ownedGames());
  const settings = applyStoredSettings();
  currentPage = settings.page || 1;
  renderLibraryView();
  if (ownedGames().length) {
    loadThumbnailIndex()
      .catch((error) => {
        thumbnailError = error?.message || String(error);
      })
      .finally(() => renderLibraryView());
  }

  controls.addEventListener('input', () => {
    currentPage = 1;
    renderLibraryView();
  });
  controls.addEventListener('change', () => {
    currentPage = 1;
    renderLibraryView();
  });
  controls.addEventListener('submit', (event) => event.preventDefault());
  document.addEventListener('click', (event) => {
    const pageButton = event.target.closest('[data-library-page]');
    if (!pageButton || pageButton.disabled) return;
    const page = Number(pageButton.dataset.libraryPage);
    if (!Number.isInteger(page) || page < 1) return;
    currentPage = page;
    renderLibraryView();
    document.querySelector('#library-results-heading')?.scrollIntoView({ block: 'start' });
  });
  document.querySelector('#library-clear-filters')?.addEventListener('click', () => {
    const search = document.querySelector('#library-filter-search');
    const sort = document.querySelector('#library-filter-sort');
    if (search) search.value = '';
    if (sort) sort.value = 'acquired';
    for (const input of document.querySelectorAll('#library-store-filters input[type="checkbox"]')) input.checked = true;
    currentPage = 1;
    saveLibraryViewSettings({ search: '', stores: null, sort: 'acquired' });
    renderLibraryView();
  });
  window.addEventListener('deals-library-change', () => {
    currentPage = 1;
    renderLibraryView();
  });
}
