import { libraryCardHtml } from './deal-card.js';
import { loadLibrary, loadLibraryViewSettings, saveLibraryViewSettings } from './state.js';
import { sourceLabel } from './source-labels.js';
import { ownershipTitleKey, titleKey } from './title-key.js';

const DATA_BASE = new URL('../data/', import.meta.url);
let digestPromise = null;
let thumbnailIndex = null;
let thumbnailError = null;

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

function ownedEntries() {
  return (loadLibrary().items || [])
    .filter((entry) => entry.state === 'owned')
    .map((entry) => ({
      ...entry,
      title: entry.title || entry.catalogTitle || '',
      sortTitle: titleKey(entry.title || entry.catalogTitle || entry.id || '')
    }));
}

function readLibraryControls() {
  return {
    search: document.querySelector('#library-filter-search')?.value.trim().toLowerCase() || '',
    store: document.querySelector('#library-filter-store')?.value || '',
    sort: document.querySelector('#library-filter-sort')?.value || 'title'
  };
}

function urlLibrarySettings() {
  const params = new URLSearchParams(window.location.search);
  const settings = {};
  if (params.has('q')) settings.search = params.get('q') || '';
  if (params.has('store')) settings.store = params.get('store') || '';
  if (params.has('sort')) settings.sort = params.get('sort') || 'title';
  return settings;
}

function updateUrlState(controls) {
  if (!window.history?.replaceState) return;
  const params = new URLSearchParams();
  if (controls.search) params.set('q', controls.search);
  if (controls.store) params.set('store', controls.store);
  if (controls.sort && controls.sort !== 'title') params.set('sort', controls.sort);
  const query = params.toString();
  window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
}

function updateActiveFilterSummary(controls) {
  const target = document.querySelector('#library-active-filters');
  if (!target) return;
  const parts = [];
  if (controls.search) parts.push(`search “${controls.search}”`);
  if (controls.store) parts.push(`storefront ${sourceLabel(controls.store)}`);
  if (controls.sort !== 'title') parts.push(`sort ${controls.sort}`);
  target.textContent = parts.length ? `${parts.length} active filter${parts.length === 1 ? '' : 's'}: ${parts.join(' · ')}` : 'No library filters active.';
}

function applyFilters(entries, controls) {
  return entries.filter((entry) => {
    if (controls.store && entry.store !== controls.store) return false;
    if (controls.search) {
      const haystack = `${entry.title} ${entry.id || ''} ${sourceLabel(entry.store)}`.toLowerCase();
      if (!haystack.includes(controls.search)) return false;
    }
    return true;
  });
}

function sortEntries(entries, sort) {
  const sorted = [...entries];
  if (sort === 'updated') sorted.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '') || a.sortTitle.localeCompare(b.sortTitle));
  else if (sort === 'store') sorted.sort((a, b) => sourceLabel(a.store).localeCompare(sourceLabel(b.store)) || a.sortTitle.localeCompare(b.sortTitle));
  else sorted.sort((a, b) => a.sortTitle.localeCompare(b.sortTitle));
  return sorted;
}

function groupByStore(entries) {
  const groups = new Map();
  for (const entry of entries) {
    const store = entry.store || 'unknown';
    if (!groups.has(store)) groups.set(store, []);
    groups.get(store).push(entry);
  }
  return [...groups.entries()].sort((a, b) => sourceLabel(a[0]).localeCompare(sourceLabel(b[0])));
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
  <p><a class="button-link" href="../settings/">Import or manage library state in Settings</a></p>
</section>`;
}

function librarySectionsHtml(entries) {
  return groupByStore(entries).map(([store, rows]) => {
    const cards = rows.map((entry) => libraryCardHtml({ ...entry, ...resolveThumbnail(entry, thumbnailIndex) }).replace(/\n/g, '\n    ')).join('\n');
    const id = `library-store-${store.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`;
    return `<section class="library-store-section" aria-labelledby="${escapeHtml(id)}">
  <div class="section-heading">
    <h2 id="${escapeHtml(id)}">${escapeHtml(sourceLabel(store))}</h2>
    <p>${rows.length.toLocaleString('en-GB')} owned game${rows.length === 1 ? '' : 's'}</p>
  </div>
  <div class="deal-grid library-grid">
    ${cards}
  </div>
</section>`;
  }).join('\n');
}

function ensureStoreOptions(entries) {
  const select = document.querySelector('#library-filter-store');
  if (!select) return;
  const existing = new Set([...select.options].map((option) => option.value));
  const stores = [...new Set(entries.map((entry) => entry.store).filter(Boolean))].sort((a, b) => sourceLabel(a).localeCompare(sourceLabel(b)));
  for (const store of stores) {
    if (existing.has(store)) continue;
    const option = document.createElement('option');
    option.value = store;
    option.textContent = sourceLabel(store);
    select.append(option);
  }
}

export function renderLibraryView() {
  const container = document.querySelector('#library-results');
  if (!container) return;
  const allOwned = ownedEntries();
  ensureStoreOptions(allOwned);
  const controls = readLibraryControls();
  saveLibraryViewSettings({ ...loadLibraryViewSettings(), ...controls });
  updateUrlState(controls);
  updateActiveFilterSummary(controls);
  const filtered = sortEntries(applyFilters(allOwned, controls), controls.sort);
  container.innerHTML = filtered.length ? librarySectionsHtml(filtered) : emptyLibraryHtml(allOwned.length);
  const count = document.querySelector('#library-count');
  if (count) {
    const storefronts = new Set(filtered.map((entry) => entry.store)).size;
    const suffix = thumbnailError ? ` Thumbnail digest unavailable: ${thumbnailError}.` : '';
    count.textContent = `Showing ${filtered.length.toLocaleString('en-GB')} of ${allOwned.length.toLocaleString('en-GB')} owned games across ${storefronts.toLocaleString('en-GB')} storefronts.${suffix}`;
  }
}

function applyStoredSettings() {
  const settings = { ...loadLibraryViewSettings(), ...urlLibrarySettings() };
  const search = document.querySelector('#library-filter-search');
  const store = document.querySelector('#library-filter-store');
  const sort = document.querySelector('#library-filter-sort');
  if (search) search.value = settings.search || '';
  if (store) store.value = settings.store || '';
  if (sort) sort.value = settings.sort || 'title';
}

export async function initLibraryView() {
  const controls = document.querySelector('#library-controls');
  if (!controls) return;
  ensureStoreOptions(ownedEntries());
  applyStoredSettings();
  renderLibraryView();
  if (ownedEntries().length) {
    loadThumbnailIndex()
      .catch((error) => {
        thumbnailError = error?.message || String(error);
      })
      .finally(() => renderLibraryView());
  }

  controls.addEventListener('input', () => renderLibraryView());
  controls.addEventListener('change', () => renderLibraryView());
  controls.addEventListener('submit', (event) => event.preventDefault());
  document.querySelector('#library-clear-filters')?.addEventListener('click', () => {
    const search = document.querySelector('#library-filter-search');
    const store = document.querySelector('#library-filter-store');
    const sort = document.querySelector('#library-filter-sort');
    if (search) search.value = '';
    if (store) store.value = '';
    if (sort) sort.value = 'title';
    saveLibraryViewSettings({ search: '', store: '', sort: 'title' });
    renderLibraryView();
  });
  window.addEventListener('deals-library-change', () => renderLibraryView());
}
