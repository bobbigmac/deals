// Agent note: this module renders the user-visible deal surface. Manual card
// actions are deterministic state transitions in library.js; agents should
// normally call window.dealsAgent rather than clicking these buttons. The
// default browsing intent is unowned + not-rejected deals, with lowest-seen
// price signals treated as cache-window evidence rather than universal price
// history truth.
import { matchLibrary, titleKey, toggleDealState } from './library.js';
import { loadSettings, saveSettings } from './state.js';
import { dealCardHtml, formatMoney } from './deal-card.js';
import { sourceLabel } from './source-labels.js';
import { fetchDataJson, loadDealData as loadMarketData } from './market-data.js';
import { getThumbnailIndex, loadThumbnailIndex, resolveThumbnail } from './thumbnails.js';

const PAGE_SIZE = 200;
let allItems = [];
let itemByKey = new Map();
let sourceOrder = new Map();
let visibleLimit = PAGE_SIZE;
let dataManifest = null;
let catalogEntries = new Map();
let catalogLoadPromise = null;
let catalogRequestKey = '';
let catalogRequestInFlight = false;
let crossStorePriceIndex = new Map();
let thumbnailRequestStarted = false;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function savingsMinor(item) {
  if (!Number.isFinite(item.price?.original) || !Number.isFinite(item.price?.current)) return 0;
  return Math.max(0, item.price.original - item.price.current);
}

function isLowestSeen(item) {
  return ['new-low', 'matches-low'].includes(item.priceObservation?.signal);
}

const changeDayKeyFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});
const changeDayLabelFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London',
  day: 'numeric',
  month: 'long'
});

function changeDayParts(value) {
  const time = new Date(value || 0).getTime();
  if (!Number.isFinite(time) || time <= 0) return null;
  const parts = changeDayKeyFormatter.formatToParts(time).reduce((acc, part) => {
    if (part.type !== 'literal') acc[part.type] = part.value;
    return acc;
  }, {});
  return parts.year && parts.month && parts.day ? parts : null;
}

export function changeDayKey(value) {
  const parts = changeDayParts(value);
  return parts ? `${parts.year}-${parts.month}-${parts.day}` : '0000-00-00';
}

export function changeDayLabel(value) {
  const time = new Date(value || 0).getTime();
  return Number.isFinite(time) && time > 0 ? changeDayLabelFormatter.format(time) : 'Unknown date';
}

function changedAt(item) {
  return item.lastChangedAt || item.firstSeenAt || null;
}

const itemChangeDayKeys = new WeakMap();

function itemChangeDayKey(item) {
  if (!item || typeof item !== 'object') return '0000-00-00';
  let key = itemChangeDayKeys.get(item);
  if (!key) {
    key = changeDayKey(changedAt(item));
    itemChangeDayKeys.set(item, key);
  }
  return key;
}

export function compareChangedDeals(a, b) {
  const dayDiff = itemChangeDayKey(b).localeCompare(itemChangeDayKey(a));
  if (dayDiff) return dayDiff;
  const discountDiff = (b.price?.discount || 0) - (a.price?.discount || 0);
  if (discountDiff) return discountDiff;
  const priceDiff = (Number.isFinite(a.price?.current) ? a.price.current : Number.MAX_SAFE_INTEGER)
    - (Number.isFinite(b.price?.current) ? b.price.current : Number.MAX_SAFE_INTEGER);
  if (priceDiff) return priceDiff;
  return String(a.title || '').localeCompare(String(b.title || '')) || String(a.key || '').localeCompare(String(b.key || ''));
}

export function dealCardsWithChangeDayHtml(items, renderItem) {
  const parts = [];
  let currentDay = null;
  for (const item of items) {
    const timestamp = changedAt(item);
    const day = changeDayKey(timestamp);
    if (day !== currentDay) {
      currentDay = day;
      const datetime = day === '0000-00-00' ? '' : ` datetime="${escapeHtml(day)}"`;
      parts.push(`<div class="deal-date-separator" data-change-day="${escapeHtml(day)}"><h3><time${datetime}>${escapeHtml(changeDayLabel(timestamp))}</time></h3></div>`);
    }
    parts.push(renderItem(item));
  }
  return parts.join('\n');
}

async function hydrateDealData() {
  const data = await loadMarketData();
  dataManifest = data.manifest;
  allItems = data.items;
  itemByKey = data.itemByKey;
  sourceOrder = data.sourceOrder;
  crossStorePriceIndex = data.crossStorePriceIndex;
  return data;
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
    const payloads = await Promise.all(wanted.map((catalog) => fetchDataJson(catalog.file.replace(/^data\//, ''))));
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
    hideDlc: document.querySelector('#filter-hide-dlc')?.checked === true,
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
    if (controls.hideDlc && item.kind === 'dlc') return false;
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

function crossStoreLowestPrice(item) {
  const rows = crossStorePriceIndex.get(item.key);
  return rows?.length ? rows[0].current : item.price.current;
}

function dealWithThumbnailFallback(item) {
  if (item.image) return item;
  const resolved = resolveThumbnail({
    store: item.source,
    id: item.id,
    title: item.title
  }, getThumbnailIndex());
  return resolved.image ? { ...item, image: resolved.image } : item;
}

function requestThumbnailData(items) {
  if (thumbnailRequestStarted || getThumbnailIndex()) return;
  if (!items.some((item) => !item.image)) return;
  thumbnailRequestStarted = true;
  loadThumbnailIndex()
    .catch(() => null)
    .finally(() => renderDashboard());
}

export function sortItems(items, sort) {
  const sorted = [...items];
  if (sort === 'discount') sorted.sort((a, b) => (b.price.discount || 0) - (a.price.discount || 0) || a.price.current - b.price.current);
  else if (sort === 'savings') sorted.sort((a, b) => savingsMinor(b) - savingsMinor(a) || (b.price.discount || 0) - (a.price.discount || 0));
  else if (sort === 'price') sorted.sort((a, b) => crossStoreLowestPrice(a) - crossStoreLowestPrice(b));
  else if (sort === 'title') sorted.sort((a, b) => a.title.localeCompare(b.title));
  else if (sort === 'ending') sorted.sort((a, b) => (a.price.endsAt || '9999').localeCompare(b.price.endsAt || '9999'));
  else if (sort === 'changed') sorted.sort(compareChangedDeals);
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
  if (params.has('dlc')) settings.hideDlc = params.get('dlc') !== 'show';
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
  if (!controls.hideDlc) params.set('dlc', 'show');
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
  if (controls.hideDlc) parts.push('DLC hidden');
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
  requestThumbnailData(visible);
  const renderCard = (item) => dealCardHtml(dealWithThumbnailFallback(item), {
    match: matches.get(item.key),
    crossPrices: crossStorePriceIndex.get(item.key) || []
  });
  const cards = controls.sort === 'changed'
    ? dealCardsWithChangeDayHtml(visible, renderCard)
    : visible.map(renderCard).join('\n');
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
  const hideDlc = document.querySelector('#filter-hide-dlc');
  const hideOwned = document.querySelector('#filter-hide-owned');
  const showIgnored = document.querySelector('#filter-show-ignored');
  if (search) search.value = settings.search || '';
  if (sort) sort.value = settings.sort || 'rank';
  if (discount) discount.value = settings.minDiscount || 0;
  if (priceMin) priceMin.value = Number.isFinite(settings.priceMin) ? moneyMajor(settings.priceMin) : '';
  if (priceMax) priceMax.value = Number.isFinite(settings.priceMax) ? moneyMajor(settings.priceMax) : '';
  if (lowestOnly) lowestOnly.checked = settings.lowestOnly === true;
  if (hideDlc) hideDlc.checked = settings.hideDlc !== false;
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
    const hideDlc = document.querySelector('#filter-hide-dlc');
    const hideOwned = document.querySelector('#filter-hide-owned');
    const showIgnored = document.querySelector('#filter-show-ignored');
    if (search) search.value = '';
    if (sort) sort.value = 'rank';
    if (discount) discount.value = 0;
    if (priceMin) priceMin.value = '';
    if (priceMax) priceMax.value = '';
    if (lowestOnly) lowestOnly.checked = false;
    if (hideDlc) hideDlc.checked = true;
    if (hideOwned) hideOwned.checked = true;
    if (showIgnored) showIgnored.checked = false;
    for (const input of document.querySelectorAll('#store-filters input[type="checkbox"]')) input.checked = true;
    visibleLimit = PAGE_SIZE;
    saveSettings({ ...defaults, search: '', sort: 'rank', minDiscount: 0, priceMin: null, priceMax: null, stores: null, lowestOnly: false, hideDlc: true, hideOwned: true, showIgnored: false });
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

  try {
    if (status) status.textContent = 'Loading market data…';
    await hydrateDealData();
    renderDashboard();
  } catch (error) {
    const message = `Unable to load live market JSON: ${error.message}.`;
    if (status) status.textContent = message;
    const container = document.querySelector('#deal-results');
    if (container) {
      container.innerHTML = `<section class="all-deals deal-loading-state" aria-labelledby="all-deals-heading">
  <div class="section-heading">
    <h2 id="all-deals-heading">All matching deals</h2>
    <p>Market data could not be loaded.</p>
  </div>
  <p class="loading-message">${escapeHtml(message)}</p>
</section>`;
    }
  }
}
