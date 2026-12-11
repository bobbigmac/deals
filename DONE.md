# Done

## Various jobs — route/library/loading overhaul

- Audit current navigation, card layout, loading sequence, and publish data shape
- Publish a compact server-generated thumbnail digest with shared URL prefix compression
- Implement Deals / Library / Settings mode navigation
- Move import, data report, source status, ownership notes, and schema guidance into Settings
- Implement owned-library view grouped by storefront using the shared card UI
- Resolve owned-item thumbnails from the digest where available
- Use square thumbnails and denser narrow-viewport grids
- Audit and improve initial loading, asset ordering, font behaviour, and view-state reveal
- Update tests, validation, and machine-facing docs
- Run `npm run check` plus syntax checks and inspect generated output
- Remove the obsolete derived featured payload now that pre-rendered deal sections are gone

## Google Play ingestion and ownership-filtering repair

- Compare PlayStoreSales game-sale rows with the deployed Google Play cache and verify adapter v3 coverage with a real ingestion run
- Add semantic adapter-version invalidation so parser/normalization corrections make logically stale cache data eligible without a force bypass
- Centralize run-state updates so adapter versions, explicit cooldowns, HTTP health, cursors and backoff cannot diverge between planner and pipeline copies
- Add regression coverage for exact ownership aliases so storefront packaging aliases do not suppress distinct sequels or series entries
- Validate Google Play PlayStoreSales coverage: 77 of 78 upstream rows represented locally; the remaining upstream row is unavailable on the GB Google Play detail endpoint with HTTP 404

## Local-agent ownership collectors and GOG/Epic acquisition

- Preserve existing Steam, Xbox/Microsoft, PlayStation, Nintendo and TrueAchievements ownership collectors as generic public standalone reference implementations under `scripts/local-agent/`
- Add shared localhost CDP, redaction, atomic-output, pacing and normalization helpers without putting acquisition code into the browser runtime
- Implement GOG account-library collection through the signed-in page's own `getFilteredProducts` pagination, including visible and hidden ownership partitions and exact numeric product IDs
- Implement Epic transaction-history collection through the signed-in page's own `ajaxGetOrderHistory` pagination, with in-page payment-detail redaction, EGS marketplace filtering, exact offer/namespace IDs, gift-recipient exclusion and refund-state caveats
- Publish byte-for-byte collector text copies plus a machine-readable hash/index under `agent/local-agent/` while keeping the Deals client from executing multi-site ingestion
- Document GOG/Epic acquisition contracts, evidence limits and future storefront-deals adapter boundaries in generated agent instructions and architecture docs
- Add GOG/Epic storefront labels/colors for local library presentation and include them in canonical schema examples
- Validate collector normalizers, artifact publication, syntax, tests and static build

## Incremental ownership collection

- Add shared private checkpoint/scan-mode/merge helpers so supported collectors resume newest-first instead of re-ingesting whole libraries by default
- Implement exact-ID/date checkpoint scanning for Epic, itch.io, Amazon Luna/Prime Gaming, Nintendo transactions and Microsoft order history, with equal-date rows treated as overlap rather than skipped
- Implement weak exact-key-overlap incremental scanning for GOG and PlayStation while documenting that these scans cannot reconcile removals, subscription transitions or hidden/state movement
- Keep Steam, TrueAchievements and the Xbox web access library explicitly full-scan/current-state because their collected surfaces do not expose trustworthy acquisition ordering
- Merge incremental rows into the prior normalized baseline, preserve older window-limited evidence, fall back to full scans when baseline/checkpoint evidence is missing, and prevent incremental absence from being treated as revocation
- Navigate Nintendo/PlayStation tabs back to their first acquisition page before scanning and reset Microsoft order history before using its internal continuation scroller
- Document scan-mode semantics, periodic full-scan requirements and per-source checkpoint strength in AGENTS.md, collector guides, local-agent README, machine reference metadata and library-import instructions
- Validate with 58/58 tests, clean syntax checks, static build and zero build-validation errors/warnings; live-validated PlayStation incremental overlap against a temporary private baseline and hardened Nintendo expired-session detection

## Owned-library UI and CDP-first state workflow

- Rework `/library/` from one-row-per-storefront-record rendering into deduplicated game cards across storefronts, using conservative ownership-title keys and curated aliases without treating distinct SKUs as identical
- Add Deals-style checkbox storefront filters, independent persisted/URL-reflected library controls, default acquisition-or-ingestion recency ordering, ingestion-only ordering, title/store ordering and a multi-storefront/platform-count ordering
- Paginate owned games at 100 cards with numbered previous/next controls and URL-reflected pages; cache grouped state until the library object changes, render thumbnails only for visible cards and use card-level `content-visibility` to avoid mounting/rendering the whole library at once
- Reuse the compact deal-card shell for library cards without prices or deal-state actions; show linked storefront chips, hardware/platform evidence where present, ownership count and acquired/ingested recency
- Pin Own/Reject/Watch actions to the bottom of deal cards and reuse cached currency/date formatters for card rendering
- Remove paste, file-upload and export-to-page import noise from Settings; keep only local-state summary, download and clear controls while stating plainly that CDP-controlled local-agent operation is the expected library-management path
- Publish `ownership.example.json`, link it through Settings, `llms.txt`, the agent resource index and agent instructions, and extend schema/docs with evidence-backed `acquiredAt` plus ingestion bookkeeping `importedAt`/`updatedAt`
- Preserve first ingestion time when canonical rows are reimported, share one ingestion timestamp across a batch, and recognise collector acquisition fields such as purchase/claim dates and acquisition-date arrays
- Validate with 64/64 tests, clean syntax checks, static build and generated-output inspection; a 14,500-row synthetic library grouped into 7,500 games in roughly 190-290 ms once, with cached filter/sort passes around 4 ms
