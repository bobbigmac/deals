import { escapeHtml } from '../cache/io.js';
import { pageLayout } from './layout.js';
import { sourceLabel } from '../../src/assets/source-labels.js';
import { formatDateTime } from './render-shared.js';

function loadingStateHtml() {
  return `<section class="all-deals deal-loading-state" aria-labelledby="all-deals-heading">
  <div class="section-heading">
    <h2 id="all-deals-heading">All matching deals</h2>
    <p>Loading current market data…</p>
  </div>
  <p class="loading-message"><span class="loading-indicator" aria-hidden="true"></span> Fetching the current storefront data.</p>
  <noscript><p>JavaScript is required to load the current deal data. The static build does not embed rapidly stale deal rows.</p></noscript>
</section>`;
}

export function renderIndex({ manifest, generatedAt }) {
  const body = `  <section class="hero">
    <h1>What is on sale right now?</h1>
    <p>A static UK games-deals dashboard built from first-party storefront data, focused on things you do not already own or reject — with lowest-seen price signals as the cache matures. Client-side only.</p>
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
      <label class="percent-control">Min discount <span class="input-with-suffix"><input type="number" id="filter-discount" name="discount_min" min="0" max="100" value="0" inputmode="numeric"><span aria-hidden="true">%</span></span></label>
      <label>Min price <input type="number" id="filter-price-min" name="price_min" min="0" step="0.01" inputmode="decimal"></label>
      <label>Max price <input type="number" id="filter-price-max" name="price_max" min="0" step="0.01" inputmode="decimal"></label>
      <fieldset id="store-filters">
        <legend>Stores</legend>
        ${manifest.markets.map((market) => `<label><input type="checkbox" value="${escapeHtml(market.source)}" checked> ${escapeHtml(sourceLabel(market.source))}</label>`).join('\n        ')}
      </fieldset>
      <label><input type="checkbox" id="filter-lowest-only"> Lowest-seen only</label>
      <label><input type="checkbox" id="filter-hide-dlc" checked> Hide DLC/add-ons</label>
      <label><input type="checkbox" id="filter-hide-owned" checked> Hide owned/subscription</label>
      <label><input type="checkbox" id="filter-show-ignored"> Show rejected</label>
    </form>
    <div class="active-filter-row">
      <p id="active-filters">No personal filters active.</p>
      <button type="button" id="clear-filters">Clear filters</button>
    </div>
    <p id="result-count" role="status">Loading current market data…</p>
    <script type="text/llms.txt" data-agent-scope="dashboard-controls">
These controls are the user-facing expression of the site's main task: surface deals the user does not own and has not rejected, especially lowest-seen prices. State semantics are owned (durable licence), subscription (temporary access), wishlist/watch (interest), ignored (explicit rejection). Exact same-title ownership in any storefront is intentional suppression evidence across storefronts. DLC/add-on rows are hidden by default when source metadata or conservative title evidence identifies them; the toggle is user state, not a claim that classification is complete. Exact same-title cross-store sale prices may be shown together and compared for lowest current price. The default local-agent workflow should preserve ignored and owned state rather than overwriting it. Prefer window.dealsAgent.setDealState for individual user-confirmed decisions and importState for bulk generated evidence. Lowest-seen is derived only from this cache's observation window; do not describe it as guaranteed all-time-low unless independent evidence exists.
    </script>
  </section>

  <div id="deal-results">
${loadingStateHtml()}
  </div>`;

  return pageLayout({
    title: 'Deals — what is on sale right now',
    description: 'A static UK games-deals dashboard with client-owned library matching.',
    body,
    pageClass: 'home-page',
    route: '',
    imageRoute: 'og/index.jpg',
    imageAlt: 'Deals opengraph card for a UK games-deals dashboard with client-owned library state.'
  });
}
