# Epic Games Store transaction evidence

Reference implementation: `../collect-epic-transactions.mjs`

Use the signed-in transactions/purchases surface at `https://accounts.epicgames.com/account/transactions/purchases?productName=egs` in the user's existing browser tab.

Epic does not appear to expose a convenient public web library page equivalent to the other storefront libraries. Transaction history is nevertheless strong ownership evidence because Epic free-game claims appear as zero-price purchases. A visible `Purchased <title>` row is sufficient; do not expand every order or crawl order detail pages.

Observed browser/page contract:

- the visible table is React/MUI markup. Rows carry `data-orderid`; desktop/mobile duplicate rows can share the same order ID, so deduplicate by that ID rather than counting both;
- pagination controls are `#next-btn` and `#prev-btn`. The document URL may not change while the table swaps rows;
- the page uses `/account/v2/payment/ajaxGetOrderHistory` with query fields such as `count=10`, `sortDir=DESC`, `sortBy=DATE`, `locale` and an opaque `nextPageToken`;
- fetch that same endpoint from inside the existing page with `credentials: 'same-origin'`. Redact opaque continuation tokens in logs and never copy cookies/payment/session material;
- responses expose order type, order ID, creation time, marketplace/merchant group and item rows. Relevant item rows can expose exact Epic `offerId` and `namespace` values in addition to title/description, quantity and amount/currency;
- a purchase row in the Epic Games Store merchant/marketplace partition is ownership evidence. Import as `store: "epic"`, `id: "<offerId>"` when present, `state: "owned"`, `confidence: "exact-id"`; use title-only only if the storefront stops exposing offer IDs;
- the endpoint can include non-game marketplace orders such as Fab/Unreal asset-marketplace rows even when the visible page is for EGS. Filter ownership normalization to the Epic Games Store merchant/marketplace rows and retain broader rows only as raw private evidence;
- item amount fields can be pre-promotion amounts for free claims. Use order total fields for charged amounts, and never treat either as current sale pricing;
- gift-recipient rows must not mark the purchaser as owning the gift;
- the purchases response does not reliably expose refund/revocation state. Label it transaction-history purchase evidence, not a live entitlement ledger.

hCaptcha/Talon or “one more step” markup may exist dormant in the page even when the table renders. Do not interact with or bypass challenges. If the table itself is blocked, stop and ask the user.

## Incremental collection

The endpoint already supports exact acquisition ordering through `sortBy=DATE&sortDir=DESC` and paginates with `nextPageToken`. There is no observed lower-bound/start-date filter, so do not invent one. After a complete baseline, the collector scans newest-first until it loads an order older than the checkpoint's `newestObservedAt`; orders at the same timestamp are re-scanned as overlap. New/overlapping rows are merged into the previous private baseline by exact `orderId`, then ownership rows are re-normalized by exact `offerId` where available.

Use `--scan-mode=full` periodically. This transaction surface does not reliably expose refunds/revocations, so an incremental scan can discover additions and refresh overlap but cannot prove that every older purchase remains redeemable.

Epic is not currently a Deals ingestion source. As with GOG, ownership rows are useful for cross-store suppression, while storefront-deal ingestion is a separate future server-side adapter/design task.
