// Agent note: this module renders the user-visible deal surface. Manual card
// actions are deterministic state transitions in library.js; agents should
// normally call window.dealsAgent rather than clicking these buttons. The
// default browsing intent is unowned + not-rejected deals, with lowest-seen
// price signals treated as cache-window evidence rather than universal price
// history truth.
import { matchLibrary, titleKey, toggleDealState } from './library.js';
import { loadSettings, saveSettings } from './state.js';

const DATA_BASE = new URL('../data/', import.meta.url);
const PAGE_SIZE = 200;
let dataPromise = null;
let allItems = [];
let itemByKey = new Map();
let sourceOrder = new Map();
let visibleLimit = PAGE_SIZE;
let dataManifest = null;
let catalogEntries = new Map();
let catalogLoadPromise = null;
let catalogRequestKey = '';
let catalogRequestInFlight = false;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatMoney(minor, currency = 'GBP') {
  if (!Number.isFinite(minor)) return '';
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format(minor / 100);
}

function savingsMinor(item) {
  if (!Number.isFinite(item.price?.original) || !Number.isFinite(item.price?.current)) return 0;
  return Math.max(0, item.price.original - item.price.current);
}

function isLowestSeen(item) {
  return ['new-low', 'matches-low'].includes(item.priceObservation?.signal);
}

function priceSignalHtml(observation) {
  if (!observation) return '';
  if (observation.signal === 'new-low') return '<span class="best-price-badge is-new">new lowest seen</span>';
  if (observation.signal === 'matches-low') return '<span class="best-price-badge">lowest seen</span>';
  return '';
}

function formatDateTime(value) {
  if (!value) return '';
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/London' }).format(new Date(value));
}

function sourceLabel(source) {
  return {
    nintendo: 'Nintendo',
    playstation: 'PlayStation',
    xbox: 'Xbox',
    'google-play': 'Google Play',
    steam: 'Steam'
  }[source] || source.replace(/-/g, ' ');
}

async function fetchJson(file) {
  const response = await fetch(new URL(file, DATA_BASE));
  if (!response.ok) throw new Error(`Unable to load ${file}: HTTP ${response.status}`);
  return response.json();
}

export async function loadDealData() {
  if (dataPromise) return dataPromise;
  dataPromise = (async () => {
    const manifest = await fetchJson('manifest.json');
    dataManifest = manifest;
    const payloads = await Promise.all(manifest.markets.map((market) => fetchJson(market.file.replace(/^data\//, ''))));
    sourceOrder = new Map(manifest.markets.map((market, index) => [market.source, index]));
    allItems = payloads.flatMap((payload) => payload.items || []);
    itemByKey = new Map(allItems.map((item) => [item.key, item]));
    window.dealsDataItems = allItems;
    return { manifest, items: allItems };
  })();
  return dataPromise;
}

function wantedCatalogs(controls) {
  const stores = new Set(controls?.stores || []);
  return (dataManifest?.catalogs || []).filter((catalog) => !stores.size || stores.has(catalog.catalog));
}

function ensureCatalogData(controls) {
  const wanted = wantedCatalogs(controls);
  if (!wanted.length) return null;
  const missing = wanted.filter((catalog) => !catalogLoadPromise || !catalogEntriesLoadedFor(catalog.catalog));
  if (!missing.length) return catalogLoadPromise;
  catalogLoadPromise = (async () => {
    const payloads = await Promise.all(wanted.map((catalog) => fetchJson(catalog.file.replace(/^data\//, ''))));
    for (const payload of payloads) {
      for (const entry of payload.items || []) {
        catalogEntries.set(`${payload.catalog}:${entry.id}`, { ...entry, catalog: payload.catalog });
      }
    }
    return catalogEntries;
  })();
  return catalogLoadPromise;
}

function requestCatalogData(controls) {
  const normalized = titleKey(controls.search || '');
  if (!normalized || normalized.length < 3) return;
  const key = `${normalized}|${(controls.stores || []).sort().join(',')}`;
  if ((catalogEntries.size || catalogRequestInFlight) && key === catalogRequestKey) return;
  catalogRequestKey = key;
  const promise = ensureCatalogData(controls);
  if (!promise) return;
  catalogRequestInFlight = true;
  promise
    .catch(() => null)
    .finally(() => {
      catalogRequestInFlight = false;
      renderDashboard();
    });
}

function catalogEntriesLoadedFor(source) {
  for (const key of catalogEntries.keys()) if (key.startsWith(`${source}:`)) return true;
  return false;
}

function catalogMatches(query, controls) {
  const normalized = titleKey(query);
  if (!normalized || normalized.length < 3 || !catalogEntries.size) return [];
  const activeIds = new Set(allItems.map((item) => `${item.source}:${item.id}`));
  return [...catalogEntries.values()]
    .filter((entry) => !activeIds.has(`${entry.catalog}:${entry.id}`))
    .filter((entry) => !controls.stores.length || controls.stores.includes(entry.catalog))
    .filter((entry) => (entry.titleKey || titleKey(entry.title)).includes(normalized))
    .sort((a, b) => {
      const ak = a.titleKey || titleKey(a.title);
      const bk = b.titleKey || titleKey(b.title);
      return Number(!ak.startsWith(normalized)) - Number(!bk.startsWith(normalized)) || ak.localeCompare(bk);
    })
    .slice(0, 12);
}

function catalogHtml(query, controls) {
  const normalized = titleKey(query);
  if (!normalized || normalized.length < 3) return '';
  const matches = catalogMatches(query, controls);
  const state = catalogEntries.size
    ? (matches.length ? `${matches.length} catalogue match${matches.length === 1 ? '' : 'es'} outside the current sale data` : 'No offline catalogue matches')
    : 'Loading offline catalogues…';
  const rows = matches.map((entry) => `<li>
    <a href="${escapeHtml(entry.url || '#')}" rel="noopener noreferrer">${escapeHtml(entry.title)}</a>
    <span>${escapeHtml(sourceLabel(entry.catalog))}</span>
    <code>${escapeHtml(entry.id)}</code>
    ${(entry.platforms || []).length ? `<small>${escapeHtml(entry.platforms.join(', '))}</small>` : ''}
  </li>`).join('');
  return `<section class="catalog-results" aria-labelledby="catalog-results-heading">
  <div class="section-heading">
    <h2 id="catalog-results-heading">Catalogue matches, not current deals</h2>
    <p>${escapeHtml(state)}. IDs are included so a local agent can look up details or reviews as needed.</p>
  </div>
  ${rows ? `<ul>${rows}</ul>` : ''}
</section>`;
}

function stateBadge(match) {
  if (!match) return '';
  const labels = {
    owned: 'Owned',
    subscription: 'Subscription',
    wishlist: 'Wishlist',
    ignored: 'Rejected',
    watch: 'Watching'
  };
  const confidence = match.confidence === 'cross-title' || match.confidence === 'store-title' ? ` <small>${escapeHtml(match.confidence)}</small>` : '';
  return `<span class="library-badge state-${escapeHtml(match.state)}">${escapeHtml(labels[match.state] || match.state)}${confidence}</span>`;
}

function cardHtml(item, match) {
  const price = item.price || {};
  const discount = Number.isFinite(price.discount) ? `${Math.round(price.discount)}% off` : 'Sale';
  const ends = price.endsAt ? `<span class="deal-ending">ends ${escapeHtml(formatDateTime(price.endsAt))}</span>` : '';
  const image = item.image
    ? `<img src="${escapeHtml(item.image)}" alt="" loading="lazy" decoding="async">`
    : '<span class="image-placeholder" aria-hidden="true">No image</span>';
  const platforms = (item.platforms || []).slice(0, 4).map((platform) => `<span>${escapeHtml(platform)}</span>`).join('');
  const savings = savingsMinor(item)
    ? `<span class="deal-saving">save ${escapeHtml(formatMoney(savingsMinor(item), price.currency))}</span>`
    : '';
  const priceSignal = priceSignalHtml(item.priceObservation);
  const active = match?.state || '';
  return `<article class="deal-card${match ? ` has-state state-${escapeHtml(match.state)}` : ''}" data-key="${escapeHtml(item.key)}" data-source="${escapeHtml(item.source)}">
  <a class="deal-image" href="${escapeHtml(item.url)}" rel="noopener noreferrer">${image}<span class="discount-badge">${escapeHtml(discount)}</span></a>
  <div class="deal-body">
    <p class="deal-store">${escapeHtml(sourceLabel(item.source))} ${stateBadge(match)}</p>
    <h3><a href="${escapeHtml(item.url)}" rel="noopener noreferrer">${escapeHtml(item.title)}</a></h3>
    <p class="deal-price"><strong>${escapeHtml(formatMoney(price.current, price.currency))}</strong> <s>${escapeHtml(formatMoney(price.original, price.currency))}</s> <span>${escapeHtml(discount)}</span>${savings}</p>
    <p class="deal-meta">${priceSignal}${platforms}${ends}</p>
    <div class="library-actions" role="group" aria-label="Library state for ${escapeHtml(item.title)}">
      <button type="button" data-library-action="owned" data-key="${escapeHtml(item.key)}"${active === 'owned' ? ' aria-pressed="true"' : ''}>Own</button>
      <button type="button" data-library-action="ignored" data-key="${escapeHtml(item.key)}"${active === 'ignored' ? ' aria-pressed="true"' : ''}>Reject</button>
      <button type="button" data-library-action="watch" data-key="${escapeHtml(item.key)}"${active === 'watch' ? ' aria-pressed="true"' : ''}>Watch</button>
    </div>
  </div>
</article>`;
}

function priceInputMinor(selector) {
  const raw = document.querySelector(selector)?.value.trim() || '';
  if (!raw) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? Math.max(0, Math.round(value * 100)) : null;
}

function readControls() {
  const settings = loadSettings();
  const checkedStores = [...document.querySelectorAll('#store-filters input[type="checkbox"]:checked')].map((input) => input.value);
  return {
    search: document.querySelector('#filter-search')?.value.trim().toLowerCase() || '',
    sort: document.querySelector('#filter-sort')?.value || settings.sort || 'rank',
    minDiscount: Number(document.querySelector('#filter-discount')?.value || 0),
    priceMin: priceInputMinor('#filter-price-min'),
    priceMax: priceInputMinor('#filter-price-max'),
    stores: checkedStores,
    lowestOnly: document.querySelector('#filter-lowest-only')?.checked === true,
    hideOwned: document.querySelector('#filter-hide-owned')?.checked === true,
    showIgnored: document.querySelector('#filter-show-ignored')?.checked === true
  };
}

function applyFilters(items, controls, matches) {
  const query = controls.search;
  return items.filter((item) => {
    if (!controls.stores.includes(item.source)) return false;
    if ((item.price?.discount || 0) < controls.minDiscount) return false;
    if (Number.isFinite(controls.priceMin) && item.price.current < controls.priceMin) return false;
    if (Number.isFinite(controls.priceMax) && item.price.current > controls.priceMax) return false;
    if (controls.lowestOnly && !isLowestSeen(item)) return false;
    const match = matches.get(item.key);
    if (match?.state === 'ignored' && !controls.showIgnored) return false;
    if (controls.hideOwned && ['owned', 'subscription'].includes(match?.state)) return false;
    if (query) {
      const haystack = `${item.title} ${item.publisher || ''} ${(item.platforms || []).join(' ')} ${sourceLabel(item.source)}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });
}

function sortItems(items, sort) {
  const sorted = [...items];
  if (sort === 'discount') sorted.sort((a, b) => (b.price.discount || 0) - (a.price.discount || 0) || a.price.current - b.price.current);
  else if (sort === 'savings') sorted.sort((a, b) => savingsMinor(b) - savingsMinor(a) || (b.price.discount || 0) - (a.price.discount || 0));
  else if (sort === 'price') sorted.sort((a, b) => a.price.current - b.price.current);
  else if (sort === 'title') sorted.sort((a, b) => a.title.localeCompare(b.title));
  else if (sort === 'ending') sorted.sort((a, b) => (a.price.endsAt || '9999').localeCompare(b.price.endsAt || '9999'));
  else if (sort === 'changed') sorted.sort((a, b) => (b.lastChangedAt || '').localeCompare(a.lastChangedAt || ''));
  else sorted.sort((a, b) => ((sourceOrder.get(a.source) || 0) - (sourceOrder.get(b.source) || 0)) || a.rank - b.rank);
  return sorted;
}

function moneyMajor(minor) {
  return Number.isFinite(minor) ? String((minor / 100).toFixed(2)).replace(/\.00$/, '') : '';
}

function urlControlSettings() {
  const params = new URLSearchParams(window.location.search);
  const settings = {};
  if (params.has('q')) settings.search = params.get('q') || '';
  if (params.has('sort')) settings.sort = params.get('sort') || 'rank';
  if (params.has('discount_min')) settings.minDiscount = Number(params.get('discount_min') || 0);
  for (const [param, key] of [['price_min', 'priceMin'], ['price_max', 'priceMax']]) {
    if (params.has(param)) {
      const value = Number(params.get(param));
      settings[key] = Number.isFinite(value) ? Math.max(0, Math.round(value * 100)) : null;
    }
  }
  if (params.has('stores')) settings.stores = (params.get('stores') || '').split(',').filter(Boolean);
  if (params.has('lowest')) settings.lowestOnly = ['1', 'true', 'yes'].includes(params.get('lowest'));
  if (params.has('owned')) settings.hideOwned = params.get('owned') !== 'show';
  if (params.has('rejected')) settings.showIgnored = params.get('rejected') === 'show';
  return settings;
}

function updateUrlState(controls) {
  if (!window.history?.replaceState) return;
  const params = new URLSearchParams();
  if (controls.search) params.set('q', controls.search);
  if (controls.sort && controls.sort !== 'rank') params.set('sort', controls.sort);
  if (controls.minDiscount) params.set('discount_min', String(controls.minDiscount));
  if (Number.isFinite(controls.priceMin)) params.set('price_min', moneyMajor(controls.priceMin));
  if (Number.isFinite(controls.priceMax)) params.set('price_max', moneyMajor(controls.priceMax));
  const allStoreCount = document.querySelectorAll('#store-filters input[type="checkbox"]').length;
  if (controls.stores.length !== allStoreCount) params.set('stores', controls.stores.join(','));
  if (controls.lowestOnly) params.set('lowest', '1');
  if (!controls.hideOwned) params.set('owned', 'show');
  if (controls.showIgnored) params.set('rejected', 'show');
  const query = params.toString();
  const url = `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`;
  window.history.replaceState(null, '', url);
}

function updateActiveFilterSummary(controls) {
  const target = document.querySelector('#active-filters');
  if (!target) return;
  const parts = [];
  const allStoreCount = document.querySelectorAll('#store-filters input[type="checkbox"]').length;
  if (controls.search) parts.push(`search “${controls.search}”`);
  if (controls.sort !== 'rank') parts.push(`sort ${controls.sort}`);
  if (controls.minDiscount) parts.push(`discount ≥ ${controls.minDiscount}%`);
  if (Number.isFinite(controls.priceMin)) parts.push(`price ≥ ${formatMoney(controls.priceMin, 'GBP')}`);
  if (Number.isFinite(controls.priceMax)) parts.push(`price ≤ ${formatMoney(controls.priceMax, 'GBP')}`);
  if (controls.stores.length !== allStoreCount) parts.push(`${controls.stores.length}/${allStoreCount} stores`);
  if (controls.lowestOnly) parts.push('lowest-seen only');
  if (controls.hideOwned) parts.push('owned hidden');
  if (controls.showIgnored) parts.push('rejected shown');
  target.textContent = parts.length ? `${parts.length} active filter${parts.length === 1 ? '' : 's'}: ${parts.join(' · ')}` : 'No personal filters active.';
}

export function renderDashboard() {
  const container = document.querySelector('#deal-results');
  if (!container || !allItems.length) return;
  const controls = readControls();
  saveSettings({ ...loadSettings(), ...controls });
  updateUrlState(controls);
  updateActiveFilterSummary(controls);
  requestCatalogData(controls);
  const matches = matchLibrary(allItems);
  const filtered = sortItems(applyFilters(allItems, controls, matches), controls.sort);
  const visible = filtered.slice(0, visibleLimit);
  const cards = visible.map((item) => cardHtml(item, matches.get(item.key))).join('\n');
  const more = filtered.length > visible.length
    ? `<p class="show-more-row"><button type="button" id="show-more-deals">Show ${Math.min(PAGE_SIZE, filtered.length - visible.length)} more of ${filtered.length - visible.length} remaining</button></p>`
    : '';
  container.innerHTML = `<section class="all-deals" aria-labelledby="all-deals-heading">
  <div class="section-heading">
    <h2 id="all-deals-heading">All matching deals</h2>
    <p>${filtered.length.toLocaleString('en-GB')} deals match the current filters.</p>
  </div>
  <div class="deal-grid">${cards}</div>
  ${more}
</section>
${catalogHtml(controls.search, controls)}`;
  const count = document.querySelector('#result-count');
  if (count) count.textContent = `Showing ${visible.length.toLocaleString('en-GB')} of ${filtered.length.toLocaleString('en-GB')} matching deals (${allItems.length.toLocaleString('en-GB')} loaded).`;
}

function applyStoredSettings() {
  const settings = { ...loadSettings(), ...urlControlSettings() };
  const search = document.querySelector('#filter-search');
  const sort = document.querySelector('#filter-sort');
  const discount = document.querySelector('#filter-discount');
  const priceMin = document.querySelector('#filter-price-min');
  const priceMax = document.querySelector('#filter-price-max');
  const lowestOnly = document.querySelector('#filter-lowest-only');
  const hideOwned = document.querySelector('#filter-hide-owned');
  const showIgnored = document.querySelector('#filter-show-ignored');
  if (search) search.value = settings.search || '';
  if (sort) sort.value = settings.sort || 'rank';
  if (discount) discount.value = settings.minDiscount || 0;
  if (priceMin) priceMin.value = Number.isFinite(settings.priceMin) ? moneyMajor(settings.priceMin) : '';
  if (priceMax) priceMax.value = Number.isFinite(settings.priceMax) ? moneyMajor(settings.priceMax) : '';
  if (lowestOnly) lowestOnly.checked = settings.lowestOnly === true;
  if (hideOwned) hideOwned.checked = settings.hideOwned === true;
  if (showIgnored) showIgnored.checked = settings.showIgnored === true;
  if (Array.isArray(settings.stores)) {
    for (const input of document.querySelectorAll('#store-filters input[type="checkbox"]')) {
      input.checked = settings.stores.includes(input.value);
    }
  }
}

export async function initDashboard() {
  const controls = document.querySelector('#deal-controls');
  if (!controls) return;
  applyStoredSettings();
  const status = document.querySelector('#result-count');
  try {
    if (status) status.textContent = 'Loading market data…';
    await loadDealData();
    renderDashboard();
  } catch (error) {
    if (status) status.textContent = `Unable to load live market JSON: ${error.message}. The pre-rendered deal sections remain available.`;
  }

  controls.addEventListener('input', () => {
    visibleLimit = PAGE_SIZE;
    renderDashboard();
  });
  controls.addEventListener('change', () => {
    visibleLimit = PAGE_SIZE;
    renderDashboard();
  });
  controls.addEventListener('submit', (event) => event.preventDefault());

  document.querySelector('#clear-filters')?.addEventListener('click', () => {
    const defaults = loadSettings();
    const search = document.querySelector('#filter-search');
    const sort = document.querySelector('#filter-sort');
    const discount = document.querySelector('#filter-discount');
    const priceMin = document.querySelector('#filter-price-min');
    const priceMax = document.querySelector('#filter-price-max');
    const lowestOnly = document.querySelector('#filter-lowest-only');
    const hideOwned = document.querySelector('#filter-hide-owned');
    const showIgnored = document.querySelector('#filter-show-ignored');
    if (search) search.value = '';
    if (sort) sort.value = 'rank';
    if (discount) discount.value = 0;
    if (priceMin) priceMin.value = '';
    if (priceMax) priceMax.value = '';
    if (lowestOnly) lowestOnly.checked = false;
    if (hideOwned) hideOwned.checked = true;
    if (showIgnored) showIgnored.checked = false;
    for (const input of document.querySelectorAll('#store-filters input[type="checkbox"]')) input.checked = true;
    visibleLimit = PAGE_SIZE;
    saveSettings({ ...defaults, search: '', sort: 'rank', minDiscount: 0, priceMin: null, priceMax: null, stores: null, lowestOnly: false, hideOwned: true, showIgnored: false });
    renderDashboard();
  });

  document.addEventListener('click', (event) => {
    const more = event.target.closest('#show-more-deals');
    if (more) {
      visibleLimit += PAGE_SIZE;
      renderDashboard();
      return;
    }
    const button = event.target.closest('[data-library-action]');
    if (!button) return;
    const item = itemByKey.get(button.dataset.key);
    if (!item) return;
    toggleDealState(item, button.dataset.libraryAction);
    renderDashboard();
  });

  window.addEventListener('deals-library-change', () => renderDashboard());
}
