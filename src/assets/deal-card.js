import { shortSourceLabel } from './source-labels.js';

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const moneyFormatters = new Map();

export function formatMoney(minor, currency = 'GBP') {
  if (!Number.isFinite(minor)) return '';
  if (!moneyFormatters.has(currency)) moneyFormatters.set(currency, new Intl.NumberFormat('en-GB', { style: 'currency', currency }));
  return moneyFormatters.get(currency).format(minor / 100);
}

function sourceClass(source) {
  return `store-${String(source || 'unknown').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`;
}

function priceSignalHtml(observation) {
  if (!observation) return '';
  if (observation.signal === 'new-low') return '<span class="best-price-badge is-new">new lowest seen</span>';
  if (observation.signal === 'matches-low') return '<span class="best-price-badge">lowest seen</span>';
  return '';
}

function endingSoonHtml(endsAt, now = new Date()) {
  if (!endsAt) return '';
  const remainingMs = new Date(endsAt).getTime() - now.getTime();
  if (!Number.isFinite(remainingMs) || remainingMs <= 0 || remainingMs >= 7 * 24 * 3600 * 1000) return '';
  const days = Math.max(1, Math.floor(remainingMs / (24 * 3600 * 1000)));
  return `<span class="ending-badge">⚑ ${days}d</span>`;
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

function crossStorePricesHtml(rows) {
  if (!Array.isArray(rows) || rows.length < 2) return '';
  const chips = rows.map((row) => `<a class="price-chip ${sourceClass(row.source)}${row.isLowest ? ' is-lowest' : ''}" href="${escapeHtml(row.url)}" rel="noopener noreferrer"><span>${escapeHtml(shortSourceLabel(row.source))}</span><strong>${escapeHtml(formatMoney(row.current, row.currency))}</strong>${row.isLowest ? '<em>best</em>' : ''}</a>`).join('');
  return `<div class="cross-store-prices" aria-label="Same-title prices across stores">${chips}</div>`;
}

export function dealCardHtml(item, { match = null, crossPrices = [], now = new Date() } = {}) {
  const price = item.price || {};
  const approximateDiscount = Number.isFinite(price.discount) && price.discountBasis === 'playstoresales-usd-price-pair';
  const discount = Number.isFinite(price.discount)
    ? `${approximateDiscount ? '≈' : ''}${Math.round(price.discount)}% off`
    : (price.priceType === 'price-drop' ? 'Price drop' : 'Sale');
  const discountTitle = approximateDiscount
    ? ' title="Approximate discount reported by PlayStoreSales from its USD regular/sale pair; the UK original price is not exposed by Google Play"'
    : '';
  const image = item.image
    ? `<img src="${escapeHtml(item.image)}" alt="" loading="lazy" decoding="async">`
    : '<span class="image-placeholder" aria-hidden="true">No image</span>';
  const platforms = (item.platforms || []).slice(0, 4).map((platform) => `<span class="platform-chip ${sourceClass(item.source)}">${escapeHtml(platform)}</span>`).join('');
  const kind = item.kind === 'dlc' ? '<span class="kind-badge">DLC</span>' : '';
  const meta = [stateBadge(match), priceSignalHtml(item.priceObservation), kind, platforms, endingSoonHtml(price.endsAt, now)].filter(Boolean).join('');
  const active = match?.state || '';
  return `<article class="deal-card${match ? ` has-state state-${escapeHtml(match.state)}` : ''}" data-key="${escapeHtml(item.key)}" data-source="${escapeHtml(item.source)}">
  <a class="deal-image" href="${escapeHtml(item.url)}" rel="noopener noreferrer">${image}<span class="discount-badge"${discountTitle}>${escapeHtml(discount)}</span></a>
  <div class="deal-body">
    <h3><a href="${escapeHtml(item.url)}" rel="noopener noreferrer">${escapeHtml(item.title)}</a></h3>
    <p class="deal-price"><strong>${escapeHtml(formatMoney(price.current, price.currency))}</strong></p>
    ${crossStorePricesHtml(crossPrices)}
    ${meta ? `<p class="deal-meta">${meta}</p>` : ''}
    <div class="library-actions" role="group" aria-label="Library state for ${escapeHtml(item.title)}">
      <button type="button" data-library-action="owned" data-key="${escapeHtml(item.key)}"${active === 'owned' ? ' aria-pressed="true"' : ''}>Own</button>
      <button type="button" data-library-action="ignored" data-key="${escapeHtml(item.key)}"${active === 'ignored' ? ' aria-pressed="true"' : ''}>Reject</button>
      <button type="button" data-library-action="watch" data-key="${escapeHtml(item.key)}"${active === 'watch' ? ' aria-pressed="true"' : ''}>Watch</button>
    </div>
  </div>
</article>`;
}

function safeHttpUrl(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) ? url.href : null;
  } catch (_) {
    return null;
  }
}

function uniqueDisplayValues(values) {
  const byKey = new Map();
  for (const value of values.map((item) => String(item || '').trim()).filter(Boolean)) {
    if (!byKey.has(value.toLowerCase())) byKey.set(value.toLowerCase(), value);
  }
  return [...byKey.values()];
}

const libraryDateFormatter = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export function formatLibraryDate(value) {
  const time = new Date(value).getTime();
  if (!Number.isFinite(time)) return '';
  return libraryDateFormatter.format(time);
}

function entryUrl(entry) {
  return safeHttpUrl(entry?.url || entry?.storeUrl || entry?.projectUrl || entry?.gameUrl || '');
}

function entryImage(entry) {
  return entry?.image || entry?.imageUrl || entry?.platform?.image || entry?.platform?.imageUrl || '';
}

function chipOverflow(values, limit) {
  return values.length > limit ? `<span class="platform-chip">+${values.length - limit}</span>` : '';
}

export function libraryCardHtml(entry) {
  const entries = Array.isArray(entry.entries) && entry.entries.length ? entry.entries : [entry];
  const title = entry.title || entries[0]?.title || entries[0]?.id || 'Untitled library item';
  const stores = uniqueDisplayValues(Array.isArray(entry.stores) && entry.stores.length ? entry.stores : entries.map((row) => row.store || row.source || 'unknown'));
  const primaryStore = stores[0] || 'unknown';
  const platforms = uniqueDisplayValues(entry.platforms || []);
  const preferredEntry = entries.find((row) => entryUrl(row)) || entries[0] || {};
  const url = entryUrl(preferredEntry);
  const imageValue = entryImage(entry) || entries.map(entryImage).find(Boolean) || '';
  const image = imageValue
    ? `<img src="${escapeHtml(imageValue)}" alt="" loading="lazy" decoding="async">`
    : '<span class="image-placeholder" aria-hidden="true">No image</span>';
  const imageHtml = url
    ? `<a class="deal-image" href="${escapeHtml(url)}" rel="noopener noreferrer">${image}</a>`
    : `<div class="deal-image is-static">${image}</div>`;
  const titleHtml = url
    ? `<a href="${escapeHtml(url)}" rel="noopener noreferrer">${escapeHtml(title)}</a>`
    : `<span>${escapeHtml(title)}</span>`;
  const storeChips = stores.slice(0, 5).map((store) => {
    const linked = entries.find((row) => (row.store || row.source || 'unknown') === store && entryUrl(row));
    const label = shortSourceLabel(store);
    const className = `platform-chip ${sourceClass(store)}`;
    return linked
      ? `<a class="${className}" href="${escapeHtml(entryUrl(linked))}" rel="noopener noreferrer">${escapeHtml(label)}</a>`
      : `<span class="${className}">${escapeHtml(label)}</span>`;
  }).join('') + chipOverflow(stores, 5);
  const platformChips = platforms.slice(0, 4).map((platform) => `<span class="platform-chip">${escapeHtml(platform)}</span>`).join('') + chipOverflow(platforms, 4);
  const details = [`<span class="library-badge state-owned">Owned</span>`];
  if (stores.length > 1) details.push(`<span>${stores.length} owned platforms</span>`);
  else if (entry.confidence) details.push(`<span>${escapeHtml(entry.confidence)}</span>`);
  if (platformChips) details.push(platformChips);
  const recencyDate = Number.isFinite(entry.recencyTime) ? entry.recencyTime : entry.recencyAt || entry.acquiredAt || entry.updatedAt;
  const recency = recencyDate
    ? `${entry.recencyKind === 'acquired' || (!entry.recencyKind && entry.acquiredAt) ? 'Acquired' : 'Ingested'} ${formatLibraryDate(recencyDate)}`
    : '';
  if (recency) details.push(`<span>${escapeHtml(recency)}</span>`);
  return `<article class="deal-card library-card state-owned" data-key="${escapeHtml(entry.key || '')}" data-source="${escapeHtml(primaryStore)}">
  ${imageHtml}
  <div class="deal-body">
    <p class="deal-store">${storeChips}</p>
    <h3>${titleHtml}</h3>
    <p class="deal-meta">${details.join('')}</p>
  </div>
</article>`;
}
