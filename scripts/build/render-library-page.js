import { pageLayout } from './layout.js';

export function renderLibraryPage() {
  const body = `  <section class="hero narrow">
    <h1>Your owned library</h1>
    <p>Games marked as owned in this browser, deduplicated across storefronts. This route reads only local browser state and the public thumbnail digest; nothing is uploaded.</p>
    <p><a class="button-link" href="../settings/">Inspect local state and CDP guidance in Settings</a></p>
  </section>

  <section class="controls-panel" aria-labelledby="library-controls-heading">
    <h2 id="library-controls-heading">Filter library</h2>
    <form id="library-controls" action="./" method="get">
      <label>Search <input type="search" name="q" id="library-filter-search" autocomplete="off"></label>
      <label>Sort
        <select name="sort" id="library-filter-sort">
          <option value="acquired">Recently acquired or ingested</option>
          <option value="platforms">Most owned platforms</option>
          <option value="ingested">Recently ingested</option>
          <option value="title">Title</option>
          <option value="store">Storefront, then title</option>
        </select>
      </label>
      <fieldset id="library-store-filters">
        <legend>Stores</legend>
      </fieldset>
    </form>
    <div class="active-filter-row">
      <p id="library-active-filters">No library filters active.</p>
      <button type="button" id="library-clear-filters">Clear filters</button>
    </div>
    <p id="library-count" role="status">Library rendering needs JavaScript because ownership state exists only in this browser.</p>
    <script type="text/llms.txt" data-agent-scope="library-view">
This route is a read-only, paginated view of local rows whose state is owned. Rows are deduplicated into games across storefronts using the same conservative ownership-title and curated-alias boundary used for deal matching; cross-store grouping is presentation of ownership evidence, not a claim that SKUs are identical. Hardware/platform chips are shown only when source/catalogue evidence provides them; storefront chips are the ownership locations. Thumbnail resolution may use exact storefront IDs first and then conservative ownership-title matching across storefront variants; a cross-storefront thumbnail is presentation only, never ownership or sale evidence. Rows with subscription, wishlist, watch or ignored states do not belong in this owned-library view. Use window.dealsAgent.importState for state changes.
    </script>
  </section>

  <div id="library-results">
    <section class="all-deals library-empty-state" aria-labelledby="library-results-heading">
      <div class="section-heading">
        <h2 id="library-results-heading">Owned games</h2>
        <p class="loading-message" role="status"><span class="loading-indicator" aria-hidden="true"></span> Reading this browser's local library state.</p>
      </div>
    </section>
  </div>`;

  return pageLayout({
    title: 'Owned library — Deals',
    description: 'A local browser view of owned games deduplicated across storefronts.',
    body,
    depth: 1,
    pageClass: 'library-page',
    route: 'library/',
    imageRoute: 'og/library.jpg',
    imageAlt: 'Deals owned-library opengraph card explaining that reader library state stays local.'
  });
}
