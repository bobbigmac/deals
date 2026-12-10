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

function priceSignalHtml(observation) {
  if (!observation) return '';
  if (observation.signal === 'new-low') return '<span class="best-price-badge is-new">new lowest seen</span>';
  if (observation.signal === 'matches-low') return '<span class="best-price-badge">lowest seen</span>';
  return '';
}

export function dealCardHtml(item) {
  const price = item.price || {};
  const discount = Number.isFinite(price.discount) ? `${Math.round(price.discount)}% off` : 'Sale';
  const savings = Number.isFinite(price.original) && Number.isFinite(price.current) && price.original > price.current
    ? `<span class="deal-saving">save ${escapeHtml(formatMoney(price.original - price.current, price.currency))}</span>`
    : '';
  const priceSignal = priceSignalHtml(item.priceObservation);
  const ends = price.endsAt ? `<span class="deal-ending">ends ${escapeHtml(formatDateTime(price.endsAt))}</span>` : '';
  const image = item.image
    ? `<img src="${escapeHtml(item.image)}" alt="" loading="lazy" decoding="async">`
    : '<span class="image-placeholder" aria-hidden="true">No image</span>';
  const platforms = (item.platforms || []).slice(0, 4).map((platform) => `<span>${escapeHtml(platform)}</span>`).join('');
  return `<article class="deal-card" data-key="${escapeHtml(item.key)}" data-source="${escapeHtml(item.source)}">
  <a class="deal-image" href="${escapeHtml(item.url)}" rel="noopener noreferrer">${image}<span class="discount-badge">${escapeHtml(discount)}</span></a>
  <div class="deal-body">
    <p class="deal-store">${escapeHtml(sourceLabel(item.source))}</p>
    <h3><a href="${escapeHtml(item.url)}" rel="noopener noreferrer">${escapeHtml(item.title)}</a></h3>
    <p class="deal-price"><strong>${escapeHtml(formatMoney(price.current, price.currency))}</strong> <s>${escapeHtml(formatMoney(price.original, price.currency))}</s> <span>${escapeHtml(discount)}</span>${savings}</p>
    <p class="deal-meta">${priceSignal}${platforms}${ends}</p>
    <div class="library-actions" role="group" aria-label="Library state for ${escapeHtml(item.title)}">
      <button type="button" data-library-action="owned" data-key="${escapeHtml(item.key)}">Own</button>
      <button type="button" data-library-action="ignored" data-key="${escapeHtml(item.key)}">Reject</button>
      <button type="button" data-library-action="watch" data-key="${escapeHtml(item.key)}">Watch</button>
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
    <p>A static UK games-deals dashboard built from first-party storefront data, focused on things you do not already own or reject — with lowest-seen price signals as the cache matures. The page is useful without JavaScript; client-side data then adds filtering and your own library state.</p>
    <p class="generated-at">Data generated ${escapeHtml(formatDateTime(generatedAt))}.</p>
  </section>

  <section class="controls-panel" aria-labelledby="controls-heading">
    <h2 id="controls-heading">Filter deals</h2>
    <form id="deal-controls" action="./" method="get">
      <label>Search <input type="search" name="q" id="filter-search" autocomplete="off"></label>
      <label>Sort
        <select name="sort" id="filter-sort">
          <option value="rank">Storefront order</option>
          <option value="discount">Largest discount %</option>
          <option value="savings">Largest saving £</option>
          <option value="price">Lowest price</option>
          <option value="ending">Ending soon</option>
          <option value="changed">Recently changed</option>
          <option value="title">Title</option>
        </select>
      </label>
      <label>Min discount <input type="number" id="filter-discount" name="discount_min" min="0" max="100" value="0" inputmode="numeric">%</label>
      <label>Min price <input type="number" id="filter-price-min" name="price_min" min="0" step="0.01" inputmode="decimal"></label>
      <label>Max price <input type="number" id="filter-price-max" name="price_max" min="0" step="0.01" inputmode="decimal"></label>
      <fieldset id="store-filters">
        <legend>Stores</legend>
        ${manifest.markets.map((market) => `<label><input type="checkbox" value="${escapeHtml(market.source)}" checked> ${escapeHtml(sourceLabel(market.source))}</label>`).join('\n        ')}
      </fieldset>
      <label><input type="checkbox" id="filter-lowest-only"> Lowest-seen only</label>
      <label><input type="checkbox" id="filter-hide-owned"> Hide owned/subscription</label>
      <label><input type="checkbox" id="filter-show-ignored"> Show rejected</label>
    </form>
    <div class="active-filter-row">
      <p id="active-filters">No personal filters active.</p>
      <button type="button" id="clear-filters">Clear filters</button>
    </div>
    <p id="result-count" role="status">Showing the pre-rendered featured slice. JavaScript can load the full market data.</p>
    <script type="text/llms.txt" data-agent-scope="dashboard-controls">
These controls are the user-facing expression of the site's main task: surface deals the user does not own and has not rejected, especially lowest-seen prices. State semantics are owned (durable licence), subscription (temporary access), wishlist/watch (interest), ignored (explicit rejection). Exact same-title ownership in any storefront is intentional suppression evidence across storefronts. The default local-agent workflow should preserve ignored and owned state rather than overwriting it. Prefer window.dealsAgent.setDealState for individual user-confirmed decisions and importState for bulk generated evidence. Lowest-seen is derived only from this cache's observation window; do not describe it as guaranteed all-time-low unless independent evidence exists.
    </script>
  </section>

  <div id="deal-results">
${sectionHtml('Largest discounts', 'Highest percentage markdown across all currently loaded markets.', featured.sections.largestDiscount, 'largest-discounts')}
${sectionHtml('Ending soon', 'Deals with a known expiry time, earliest first.', featured.sections.endingSoon, 'ending-soon')}
${perStoreSections}
  </div>

  <section class="data-stats-panel" aria-labelledby="data-stats-heading">
    <div class="section-heading">
      <h2 id="data-stats-heading">Client data stats</h2>
      <p>How much public backend data this page loaded, how much personal state this browser holds, and what that state is currently hiding or marking.</p>
    </div>
    <div id="data-stats">Data stats need JavaScript. No personal data is uploaded either way.</div>
    <script type="text/llms.txt" data-agent-scope="data-stats">
This panel is a counts/bytes/provenance surface only. Do not put game titles, account identifiers, credentials or raw library rows into it. The same aggregate data is available to a user-controlled agent through await window.dealsAgent.dataStats(); await window.dealsAgent.exportBundle() returns a client-export bundle containing library state, settings and aggregate stats for local backup.
    </script>
  </section>

${sourceStatusHtml(manifest)}

  <section class="library-callout" aria-labelledby="library-heading">
    <h2 id="library-heading">Your library stays yours</h2>
    <p class="agent-callout">Tell your local/IDE's Agent to CDP into this page for MUCH more functionality.</p>
    <p>Import a state file or point your own local IDE/browser agent at this site. It can discover the machine-readable instructions and inject only your library state into this browser. Nothing is uploaded to this static site.</p>
    <p><a class="button-link" href="./library/">Import or export library state</a></p>
  </section>`;

  return pageLayout({
    title: 'Deals — what is on sale right now',
    description: 'A static UK games-deals dashboard with client-owned library matching.',
    body,
    pageClass: 'home-page'
  });
}
