import { shortSourceLabel, sourceLabel } from './source-labels.js';

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatMoney(minor, currency = 'GBP') {
  if (!Number.isFinite(minor)) return '';
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format(minor / 100);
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
  return `<span class="ending-badge">⚑ ${days}d left</span>`;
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

export function libraryCardHtml(entry) {
  const title = entry.title || entry.id || 'Untitled library item';
  const store = entry.store || entry.source || 'unknown';
  const url = safeHttpUrl(entry.url);
  const image = entry.image
    ? `<img src="${escapeHtml(entry.image)}" alt="" loading="lazy" decoding="async">`
    : '<span class="image-placeholder" aria-hidden="true">No image</span>';
  const imageHtml = url
    ? `<a class="deal-image" href="${escapeHtml(url)}" rel="noopener noreferrer">${image}</a>`
    : `<div class="deal-image is-static">${image}</div>`;
  const titleHtml = url
    ? `<a href="${escapeHtml(url)}" rel="noopener noreferrer">${escapeHtml(title)}</a>`
    : `<span>${escapeHtml(title)}</span>`;
  const details = [`<span class="library-badge state-owned">Owned</span>`];
  if (entry.confidence) details.push(`<span>${escapeHtml(entry.confidence)}</span>`);
  return `<article class="deal-card library-card state-owned" data-source="${escapeHtml(store)}">
  ${imageHtml}
  <div class="deal-body">
    <p class="deal-store"><span class="platform-chip ${sourceClass(store)}">${escapeHtml(sourceLabel(store))}</span></p>
    <h3>${titleHtml}</h3>
    <p class="deal-meta">${details.join('')}</p>
  </div>
</article>`;
}
