# Amazon Luna / Prime Gaming claim collection

Reference implementation: `../collect-luna-claims.mjs`

Use the signed-in `https://luna.amazon.co.uk/claims/my-collection` page in the user's existing browser tab.

This page is distinct from the main Luna cloud-streaming library. It is the Prime/Twitch/Luna claim collection for PC games, redeemable codes and in-game content, including rows delivered to external launcher/account ecosystems and rows direct-entitled in the Windows Amazon Games app.

Observed browser/page contract:

- the page is a React/GraphQL application. Its collection query is `ClaimsContextQuery` posted to same-origin `/graphql?nonce=<random>` with `Client-Id: CarboniteApp`, a page CSRF header and `credentials: 'same-origin'`;
- the year dropdown is a reverse-chronological entry point, not a bounded year report. A year selection sends an `endDate` cutoff and pagination then continues backward into earlier years. For a complete collection, start with a future January 1 cutoff and follow `nextToken` serially until it is absent or a successful empty page is reached. The API can return a continuation token even on an empty/exhausted page, so token presence alone is not proof that more rows exist;
- use a lean GraphQL projection inside the page. Do not request or export `destinationAccount`, `claimCode` or `deepLinkUrl`. Do not export the CSRF token or opaque continuation tokens;
- successful claims expose exact `amzn1.pg.order.*`, `amzn1.pg.item.*`, `amzn1.pg.offer.*` and often `amzn1.pg.game.*` IDs, order creation date/state, delivery status, `destinationAccountType`, `redemptionPlatforms`, PC/platform flags, publisher, instructions and images;
- the collection includes games, codes and in-game content. In-game content is evidence about that content only, never automatic proof that the user owns the base game.

Interpretation boundary: this is claim/acquisition evidence, not a live entitlement ledger. It proves successful claim and delivery/redemption routing at collection time, but does not verify post-subscription access persistence. External deliveries such as Epic/GOG/Blizzard-style destinations should be cross-checked against those storefront libraries where possible. Direct Amazon Games App entitlements must remain explicitly caveated as access/persistence uncertain unless stronger evidence is collected. Preserve exact evidence typing rather than flattening every row into permanent ownership.

## Incremental collection

`ClaimsContextQuery` is reverse-chronological by `orderCreationDate` and exposes exact order/item IDs plus `nextToken`. Live probing showed `endDate` is accepted as an upper cutoff, but `startDate` is not a valid `ClaimFilters` field. Therefore incremental collection cannot ask the server for only newer rows; it must scan newest-first and stop after re-scanning the checkpoint timestamp and reaching an older row. A successful empty page is terminal even when Amazon still returns a token.

Use `--scan-mode=full` periodically. Claim history is acquisition evidence, not a live entitlement ledger, so incremental overlap cannot verify whether Amazon Games App access persists after subscription changes.

Amazon Luna/Prime Gaming is not currently a Deals ingestion source. The collector exists for user-owned/subscription evidence and cross-store suppression only.
