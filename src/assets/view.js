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
    ignored: 'Ignored',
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
  const active = match?.state || '';
  return `<article class="deal-card${match ? ` has-state state-${escapeHtml(match.state)}` : ''}" data-key="${escapeHtml(item.key)}" data-source="${escapeHtml(item.source)}">
  <a class="deal-image" href="${escapeHtml(item.url)}" rel="noopener noreferrer">${image}</a>
  <div class="deal-body">
    <p class="deal-store">${escapeHtml(sourceLabel(item.source))} ${stateBadge(match)}</p>
    <h3><a href="${escapeHtml(item.url)}" rel="noopener noreferrer">${escapeHtml(item.title)}</a></h3>
    <p class="deal-price"><strong>${escapeHtml(formatMoney(price.current, price.currency))}</strong> <s>${escapeHtml(formatMoney(price.original, price.currency))}</s> <span>${escapeHtml(discount)}</span></p>
    <p class="deal-meta">${platforms}${ends}</p>
    <div class="library-actions" role="group" aria-label="Library state for ${escapeHtml(item.title)}">
      <button type="button" data-library-action="owned" data-key="${escapeHtml(item.key)}"${active === 'owned' ? ' aria-pressed="true"' : ''}>Owned</button>
      <button type="button" data-library-action="wishlist" data-key="${escapeHtml(item.key)}"${active === 'wishlist' ? ' aria-pressed="true"' : ''}>Wishlist</button>
      <button type="button" data-library-action="ignored" data-key="${escapeHtml(item.key)}"${active === 'ignored' ? ' aria-pressed="true"' : ''}>Ignore</button>
    </div>
  </div>
</article>`;
}

function readControls() {
  const settings = loadSettings();
  const checkedStores = [...document.querySelectorAll('#store-filters input[type="checkbox"]:checked')].map((input) => input.value);
  return {
    search: document.querySelector('#filter-search')?.value.trim().toLowerCase() || '',
    sort: document.querySelector('#filter-sort')?.value || settings.sort || 'rank',
    minDiscount: Number(document.querySelector('#filter-discount')?.value || 0),
    stores: checkedStores,
    hideOwned: document.querySelector('#filter-hide-owned')?.checked === true,
    showIgnored: document.querySelector('#filter-show-ignored')?.checked === true
  };
}

function applyFilters(items, controls, matches) {
  const query = controls.search;
  return items.filter((item) => {
    if (!controls.stores.includes(item.source)) return false;
    if ((item.price?.discount || 0) < controls.minDiscount) return false;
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
  else if (sort === 'price') sorted.sort((a, b) => a.price.current - b.price.current);
  else if (sort === 'title') sorted.sort((a, b) => a.title.localeCompare(b.title));
  else if (sort === 'ending') sorted.sort((a, b) => (a.price.endsAt || '9999').localeCompare(b.price.endsAt || '9999'));
  else sorted.sort((a, b) => ((sourceOrder.get(a.source) || 0) - (sourceOrder.get(b.source) || 0)) || a.rank - b.rank);
  return sorted;
}

export function renderDashboard() {
  const container = document.querySelector('#deal-results');
  if (!container || !allItems.length) return;
  const controls = readControls();
  saveSettings({ ...loadSettings(), ...controls });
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
  const settings = loadSettings();
  const search = document.querySelector('#filter-search');
  const sort = document.querySelector('#filter-sort');
  const discount = document.querySelector('#filter-discount');
  const hideOwned = document.querySelector('#filter-hide-owned');
  const showIgnored = document.querySelector('#filter-show-ignored');
  if (search) search.value = settings.search || '';
  if (sort) sort.value = settings.sort || 'rank';
  if (discount) discount.value = settings.minDiscount || 0;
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
