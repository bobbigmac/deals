# GOG library collection

Reference implementation: `../collect-gog-library.mjs`

Use the signed-in account library at `https://www.gog.com/en/account` in the user's existing browser tab.

Observed browser/page contract:

- the account page is an Angular-rendered library. Useful structural markers include `.library-container`, `[ng-controller="accountProductsCtrl as products"]`, `[ng-controller="ownedProductsViewCtrl as view"]` and the visible **My Collection** header;
- the page itself uses `/account/getFilteredProducts` with query fields such as `hiddenFlag`, `mediaType=1`, `page`, `sortBy=date_purchased` and `totalPages`;
- fetch that same endpoint from inside the existing page with `credentials: 'same-origin'`. Do not copy cookies or replay the request outside the browser session;
- visible rows are `hiddenFlag=0`. Hidden rows are a separate `hiddenFlag=1` partition and must also be collected because hidden games are still owned;
- response rows expose exact numeric GOG product `id`, `title`, `slug`, store URL path, availability, Windows/Mac/Linux flags, category, update count, DLC count, release date, Galaxy compatibility, hidden state and related library metadata;
- exact numeric `id` is the canonical GOG library ID. Store rows as `store: "gog"`, `id: "<numeric-id>"`, `state: "owned"`, `confidence: "exact-id"`;
- library rows do not expose purchase dates or reliable refund/revocation state. Do not claim receipt-level evidence.

The endpoint is paginated; follow `totalPages` serially with short delays. Do not open a fresh login tab or interact with a challenge. If the library is not rendered, stop and ask the user to complete sign-in themselves.

## Incremental collection

The endpoint explicitly supports `sortBy=date_purchased`, observed newest-first, but rows do not expose the purchase date itself. The checkpoint therefore stores stable numeric product-ID boundary keys rather than a date watermark. Incremental scans fetch page 1, then continue only while none of the boundary product IDs has appeared; once overlap is reached they stop and merge by exact product ID.

This is a weak additive heuristic, not proof of a complete current library. It cannot reconcile removals, hidden/visible movement outside the overlap, account corrections or ordering drift. Use `--scan-mode=full` periodically and after any long interruption. Never retire absent rows from an incremental scan.

GOG is not currently a Deals ingestion source. Ownership collection is still useful because exact cross-store title matching can suppress irrelevant duplicate deals. A future public storefront-deals adapter is a possible enhancement, but it must go through the normal server-side source registry/planner rather than the local ownership collector.
