# Nintendo transaction evidence

Reference implementation: `../collect-nintendo-transactions.mjs`

Use the user's visible transaction history at `https://ec.nintendo.com/my/transactions/1` in an existing authenticated browser session.

Observed browser behaviour:

- the page reports transactions ten per page and warns that only the last two years of account activity are visible;
- it is a Next.js/Turbopack server-rendered page. Pagination is a small client navigation for `/my/transactions/<page>?_rsc=...` plus `/api/client-config`;
- an initial GraphQL request to Nintendo's service may carry an `idToken` in the URL. Never copy, persist or replay that URL/token. Use only the page's rendered state inside the browser;
- React props expose `transactionHistoryFragment` records with `transactionId`, ISO datetime, transaction type (`PURCHASE`/`REDEEM`), platform label, item type (`APPLICATION`/`BUNDLE`/`DLC`/`TICKET`), title, formatted amount, ticket metadata and family-member/privilege fields;
- `HAC` is Nintendo Switch and `BEE` is the Nintendo Switch 2 label observed in the current Nintendo UI. Keep raw platform codes as well as friendly labels;
- rows do not expose storefront product IDs. Emit exact transaction IDs in evidence but use title-only storefront matching unless the user separately supplies IDs.

## Incremental collection

Transaction pages are reverse-chronological and expose numeric `transactionId` plus ISO `datetime`. Observed ordering is consistent with descending transaction IDs. Incremental scans navigate `/my/transactions/<page>` newest-first until a transaction older than the checkpoint's `newestObservedAt` appears, then merge rows by exact transaction ID. Same-timestamp rows are overlap and must not cause an early stop merely because a title looks familiar.

The first run must exhaust the visible surface because Nintendo limits this web view to approximately the last two years. The checkpoint cannot recover transactions older than that first visible baseline. Use `--scan-mode=full` periodically because this is transaction evidence, not a complete live entitlement ledger.

Interpretation: application/bundle purchases and redeemed game codes are ownership evidence within the two-year visible window. DLC rows are evidence about that DLC, not automatic proof that the user owns the base game. Ticket purchases/redemptions are membership/service evidence and should use `subscription` or be kept out of owned-game imports. Do not treat physical ownership or wishlist entries as digital ownership unless the user says so.
