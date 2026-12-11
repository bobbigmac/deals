# PlayStation purchased-library collection

Reference implementation: `../collect-playstation-library.mjs`

Use the purchased-library surface the user can see at `https://library.playstation.com/recently-purchased/1` in an existing authenticated browser session.

Observed browser behaviour:

- native pagination uses 24 rows per page and URLs like `/recently-purchased/<page>`;
- rows are React-rendered cards. Their props expose `name`, `platform` (`PS4`/`PS5`), `productId` such as `EP....-PPSA.....`, `titleId` such as `PPSA....._00`, membership (`PS_PLUS`/`NONE`), active/downloadable/pre-order flags, image URL and product URL;
- product IDs can repeat across PS4/PS5 variants. Key rows by `productId + titleId + platform`, not by title;
- network captures may show few or no API-like requests because data can be embedded, cached or client-navigated. Record that fact rather than guessing or replaying GraphQL.

Interpretation: `membership=NONE` is stronger direct-purchase evidence. `membership=PS_PLUS` marks subscription-linked entitlement rows where Sony exposes that distinction and should normally import as `subscription`, even if the row is in the purchased library UI. Preserve the raw membership value in evidence.

## Incremental collection

The `/recently-purchased/<page>` surface is observed newest-first and has no exposed sort parameter. Rows expose entitlement/product/title/platform identifiers but not acquisition dates. Incremental scans therefore use the checkpoint's exact row-key boundary (`entitlementId` or `productId`, plus `titleId` and `platform`) and stop once a boundary row appears. This is a cautious overlap heuristic only.

Because PlayStation Plus state, entitlement state and ordering can change outside the overlap, incremental scans are additive/update-oriented and must never retire rows. Use `--scan-mode=full` periodically and treat the full scan as the reconciliation mode.

The manifest-listed offline PlayStation catalogue artifact can resolve many title-only rows from other sources, but region and edition differences matter. If there are multiple plausible IDs/editions, use title-only + `uncertain` and report the ambiguity.
