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
