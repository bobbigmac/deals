# itch.io purchase/library collection

Reference implementation: `../collect-itch-library.mjs`

Use the signed-in `https://itch.io/my-purchases` page in the user's existing browser tab.

Observed browser/page contract:

- the page is the **Bought, claimed & gifts** library surface. Although the library can feel continuous/infinite to a user, the observed data contract is ordinary explicit HTML pagination: `/my-purchases?page=<n>` plus a **Next page** link;
- fetch those same HTML pages serially from inside the existing page with `credentials: 'same-origin'`, parsing with `DOMParser`. Continue until a page returns zero rows or no next-page link. Do not bulk-crawl project/detail pages;
- rows are `.game_cell[data-game_id]`. The exact numeric `data-game_id` is the preferred itch ID. Rows also expose title, creator/author, project URL host/path, cover image and grouped acquisition-date headers;
- acquisition dates are grouped visually: only the first row in a date group carries `.date_header span[title]`. Carry the current date forward through following rows, including across a page boundary;
- title/download links have the shape `https://<creator>.itch.io/<project>/download/<user-download-token>`. That final token is user-specific download material. Strip `/download/<token>` in-page and export only the canonical project URL. Never export download URLs or query tokens;
- rows do not reliably distinguish games, asset packs, tabletop material, documents, tools or other itch project types. Treat the export as heterogeneous ownership evidence, not as a games-only catalogue.

Import full rows as `store: "itch"`, `id: "<numeric-data-game_id>"` where present, `state: "owned"`, `confidence: "exact-id"`. Title-only fallback is acceptable if itch changes the markup, but do not guess IDs. Itch ownership is mainly useful for suppressing duplicate deals on other storefronts; overlap may be modest because many users only have free or bundle-acquired itch rows.

## Incremental collection

The default `/my-purchases?page=<n>` order is reverse-chronological acquisition order; no separate sort parameter was identified. Rows expose exact `data-game_id` values but only date-level acquisition timestamps, grouped by date headers. The checkpoint stores exact `game:<id>:acquired:<date>` row keys. Incremental scans continue newest-first until they load a row older than the checkpoint's newest acquisition date, deliberately re-scanning all rows on the checkpoint date because multiple purchases can share that date and duplicate/repeat rows exist.

Merge by exact game/date key and preserve multiple acquisition dates for a game. This detects additions and repeat acquisitions without re-reading the whole library, but it is still acquisition evidence rather than a live revocation ledger. Use `--scan-mode=full` after long gaps or if the markup/pagination contract changes.

itch.io is not currently a server-side Deals ingestion source. Do not add ordinary itch sale scanning as part of ownership collection. When a future bundle-source layer is designed, evaluate itch bundles alongside Humble Bundle/Fanatical as bundle ingestion candidates rather than as a conventional always-on storefront sale feed.
