import { escapeHtml, formatMoney } from '../cache/io.js';
import { pageLayout } from './layout.js';

export const SOURCE_LABELS = {
  nintendo: 'Nintendo',
  playstation: 'PlayStation',
  xbox: 'Xbox',
  'google-play': 'Google Play',
  steam: 'Steam'
};

export function sourceLabel(source) {
  return SOURCE_LABELS[source] || source.replace(/-/g, ' ');
}

function formatDateTime(value) {
  if (!value) return '';
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/London' }).format(new Date(value));
}

export function dealCardHtml(item) {
  const price = item.price || {};
  const discount = Number.isFinite(price.discount) ? `${Math.round(price.discount)}% off` : 'Sale';
  const ends = price.endsAt ? `<span class="deal-ending">ends ${escapeHtml(formatDateTime(price.endsAt))}</span>` : '';
  const image = item.image
    ? `<img src="${escapeHtml(item.image)}" alt="" loading="lazy" decoding="async">`
    : '<span class="image-placeholder" aria-hidden="true">No image</span>';
  const platforms = (item.platforms || []).slice(0, 4).map((platform) => `<span>${escapeHtml(platform)}</span>`).join('');
  return `<article class="deal-card" data-key="${escapeHtml(item.key)}" data-source="${escapeHtml(item.source)}">
  <a class="deal-image" href="${escapeHtml(item.url)}" rel="noopener noreferrer">${image}</a>
  <div class="deal-body">
    <p class="deal-store">${escapeHtml(sourceLabel(item.source))}</p>
    <h3><a href="${escapeHtml(item.url)}" rel="noopener noreferrer">${escapeHtml(item.title)}</a></h3>
    <p class="deal-price"><strong>${escapeHtml(formatMoney(price.current, price.currency))}</strong> <s>${escapeHtml(formatMoney(price.original, price.currency))}</s> <span>${escapeHtml(discount)}</span></p>
    <p class="deal-meta">${platforms}${ends}</p>
    <div class="library-actions" role="group" aria-label="Library state for ${escapeHtml(item.title)}">
      <button type="button" data-library-action="owned" data-key="${escapeHtml(item.key)}">Owned</button>
      <button type="button" data-library-action="wishlist" data-key="${escapeHtml(item.key)}">Wishlist</button>
      <button type="button" data-library-action="ignored" data-key="${escapeHtml(item.key)}">Ignore</button>
    </div>
  </div>
</article>`;
}

function sectionHtml(title, description, items, id) {
  if (!items.length) return '';
  return `<section class="deal-section" aria-labelledby="${id}">
  <div class="section-heading">
    <h2 id="${id}">${escapeHtml(title)}</h2>
    <p>${escapeHtml(description)}</p>
  </div>
  <div class="deal-grid">
${items.map((item) => `    ${dealCardHtml(item).replace(/\n/g, '\n    ')}`).join('\n')}
  </div>
</section>`;
}

function sourceStatusHtml(manifest) {
  const rows = manifest.markets.map((market) => {
    const state = market.degraded ? 'degraded/partial' : 'current';
    const updated = market.lastSuccessAt || market.updatedAt;
    return `<li><strong>${escapeHtml(sourceLabel(market.source))}</strong>: ${market.count.toLocaleString('en-GB')} deals, ${escapeHtml(state)}, updated ${escapeHtml(formatDateTime(updated))}</li>`;
  });
  return `<section class="source-status" aria-labelledby="source-status-heading">
  <h2 id="source-status-heading">Sources</h2>
  <ul>
${rows.map((row) => `    ${row}`).join('\n')}
  </ul>
</section>`;
}

export function renderIndex({ featured, manifest, generatedAt }) {
  const perStoreSections = Object.entries(featured.sections.perStore).map(([source, items]) => sectionHtml(
    `${sourceLabel(source)} store order`,
    'The first rows in the storefront/source ordering. Source order is provenance, not a recommendation.',
    items,
    `store-${source}`
  )).join('\n');

  const body = `  <section class="hero">
    <h1>What is on sale right now?</h1>
    <p>A static UK games-deals dashboard built from first-party storefront data. The page is useful without JavaScript; client-side data then adds filtering and your own library state.</p>
    <p class="generated-at">Data generated ${escapeHtml(formatDateTime(generatedAt))}.</p>
  </section>

  <section class="controls-panel" aria-labelledby="controls-heading">
    <h2 id="controls-heading">Filter deals</h2>
    <form id="deal-controls" action="./" method="get">
      <label>Search <input type="search" name="q" id="filter-search" autocomplete="off"></label>
      <label>Sort
        <select name="sort" id="filter-sort">
          <option value="rank">Storefront order</option>
          <option value="discount">Largest discount</option>
          <option value="price">Lowest price</option>
          <option value="ending">Ending soon</option>
          <option value="title">Title</option>
        </select>
      </label>
      <label>Minimum discount <input type="number" id="filter-discount" min="0" max="100" value="0" inputmode="numeric">%</label>
      <fieldset id="store-filters">
        <legend>Stores</legend>
        ${manifest.markets.map((market) => `<label><input type="checkbox" value="${escapeHtml(market.source)}" checked> ${escapeHtml(sourceLabel(market.source))}</label>`).join('\n        ')}
      </fieldset>
      <label><input type="checkbox" id="filter-hide-owned"> Hide owned/subscription</label>
      <label><input type="checkbox" id="filter-show-ignored"> Show ignored</label>
    </form>
    <p id="result-count" role="status">Showing the pre-rendered featured slice. JavaScript can load the full market data.</p>
  </section>

${sourceStatusHtml(manifest)}

  <div id="deal-results">
${sectionHtml('Largest discounts', 'Highest percentage markdown across all currently loaded markets.', featured.sections.largestDiscount, 'largest-discounts')}
${sectionHtml('Ending soon', 'Deals with a known expiry time, earliest first.', featured.sections.endingSoon, 'ending-soon')}
${perStoreSections}
  </div>

  <section class="library-callout" aria-labelledby="library-heading">
    <h2 id="library-heading">Your library stays yours</h2>
    <p>Import a state file or let your own agent inject one through the browser. Nothing is uploaded to this static site.</p>
    <p><a class="button-link" href="./library/">Import or export library state</a></p>
  </section>`;

  return pageLayout({
    title: 'Deals — what is on sale right now',
    description: 'A static UK games-deals dashboard with client-owned library matching.',
    body,
    pageClass: 'home-page'
  });
}
