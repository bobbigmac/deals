# Local-agent ownership collectors

Standalone Node.js/CDP reference implementations for collecting a user's own game-ownership evidence from storefront/account pages they have explicitly opened and authorized. They are not part of the Deals browser runtime and are never loaded by `src/assets`.

## Execution model

- Node.js 22.12+; no npm dependencies.
- An existing Chromium-family browser controlled by the user, with CDP bound to localhost only (commonly `127.0.0.1:9222`).
- The relevant signed-in page already open in that browser.
- Serial, low-volume operation using rendered page state, native controls or the same endpoints the page itself uses.
- Where pagination/infinite scroll is involved, the collector may navigate the existing tab back to its first/newest page or reload that same tab to reset continuation state. It must not open extra authenticated tabs or crawl detail pages unless the guide says so.
- No credential/cookie/token collection, no CAPTCHA/bot-control bypassing, no screenshots as the primary data source.
- Personal output written only to an operator-selected private directory.

The collectors write this layout under `--output`:

```text
raw/       timestamped evidence captures, with network/session material redacted where applicable; incremental captures retain the current scan under result/pages and may also carry a merged evidence baseline so later scans can resume correctly
data/      current normalized dataset for each source
state/     completion/checkpoint state
reports/   JSONL event logs
```

Generic form:

```sh
node collect-gog-library.mjs --output=/private/owned-games
node collect-epic-transactions.mjs --output=/private/owned-games --probe-pages=2
```

Most collectors accept:

- `--output=<dir>` — private output root. Required in practice; do not use the public repo as the output root.
- `--match=<text>` — URL/title substring or target id used to select the existing CDP page when the default is ambiguous.
- `--probe-pages=<n>` or collector-specific probe window flags — deliberately incomplete validation run.
- `--scan-mode=full` or `--full` — explicitly rescan all reachable pages instead of stopping at the previous checkpoint.
- `--scan-mode=incremental` or default behaviour after a complete checkpointed scan — scan newest-first only until the previous checkpoint is reached, then merge the new/overlapping rows into the previous normalized baseline.
- `--max-pages`, `--max-steps`, `--scroll-windows` or `--delay-ms` — collector-specific safety/pacing bounds.

If the storefront page is not already rendered and signed in, stop and ask the user to complete login/consent manually. Do not automate around access controls.

## Incremental scanning contract

Successful collectors write `state/*-state.json` with an `incremental.checkpoint` object. That checkpoint is private machine state, not public data. It records the scan ordering contract, newest/first/last scan-row evidence, a small exact-key boundary set and merge counts. Typical fields are:

```json
{
  "mode": "incremental",
  "checkpoint": {
    "scanMode": "full",
    "stopReason": "completed",
    "ordering": { "field": "createdAtMillis", "direction": "descending", "parameter": "sortBy=DATE&sortDir=DESC" },
    "firstRecord": { "key": "stable-row-key", "title": "example title", "observedAt": "2026-01-01T00:00:00.000Z" },
    "lastRecord": { "key": "oldest-visible-row-key" },
    "newestObservedAt": "2026-01-01T00:00:00.000Z",
    "boundaryKeys": ["newest-row-key", "next-row-key"]
  }
}
```

On the next run, a supported collector scans one storefront at a time in newest-first order until it reaches the checkpoint boundary, then writes a merged `data/*.json` rather than replacing the baseline with only the newly scanned rows.

The strength of that checkpoint depends on the storefront:

- **Strong timestamp/ID checkpoints:** Epic, itch.io, Amazon Luna/Prime Gaming, Nintendo and Microsoft order history expose reverse-chronological surfaces with acquisition/order dates and stable order/item/transaction IDs. Stop conditions re-scan equal-date overlap before stopping on the first older row.
- **Weak overlap checkpoints:** GOG and PlayStation expose recency ordering but no row-level purchase date. Their collectors use exact product/entitlement-key overlap as an additive discovery heuristic. This cannot prove removal, revocation, subscription transition or hidden/visible partition movement; run `--scan-mode=full` periodically.
- **No acquisition checkpoint:** Steam, TrueAchievements and the Xbox web access library do not expose trustworthy acquisition-date ordering in the collected surface. Treat them as full-scan/state-reconciliation collectors. For Microsoft/Xbox additions, prefer incremental Microsoft order-history evidence and use the Xbox access library for current access state.

An incremental completion is not a fresh full-library snapshot. Validation and state keep `scanMode` distinct for that reason. Run a full scan after a long interruption, account migration, failed/incomplete merge, storefront change, or whenever removals/state transitions matter. Never use an incremental scan to retire rows.

## Collectors

| Script | Guide | Expected existing page | Evidence exposed |
| --- | --- | --- | --- |
| `collect-gog-library.mjs` | [guides/gog.md](guides/gog.md) | `https://www.gog.com/en/account` | GOG account-library rows through the page's own `getFilteredProducts` endpoint; exact numeric product IDs, visible and hidden partitions |
| `collect-epic-transactions.mjs` | [guides/epic.md](guides/epic.md) | `https://accounts.epicgames.com/account/transactions/purchases?productName=egs` | Epic transaction-history purchase/free-claim rows through `ajaxGetOrderHistory`; exact `offerId`/`namespace` when exposed; payment transactions redacted in-page |
| `collect-itch-library.mjs` | [guides/itch.md](guides/itch.md) | `https://itch.io/my-purchases` | itch.io bought/claimed/gift rows through explicit HTML pagination; exact `data-game_id` values, creator/date evidence and token-stripped project URLs |
| `collect-luna-claims.mjs` | [guides/amazon-luna.md](guides/amazon-luna.md) | `https://luna.amazon.co.uk/claims/my-collection` | Amazon Luna/Prime Gaming claim rows through a lean paginated GraphQL projection; exact `amzn1.pg` IDs, delivery/routing metadata, no claim codes/account names/deep links |
| `collect-xbox-access-library.mjs` | [guides/xbox-microsoft.md](guides/xbox-microsoft.md) | `https://play.xbox.com/library?tab=fullLibrary` | Xbox web access-library catalog membership and rich React/product metadata; known partial vs console entitlement state |
| `collect-ms-orders.mjs` | [guides/xbox-microsoft.md](guides/xbox-microsoft.md) | `https://account.microsoft.com/billing/orders?period=SevenYears&type=All` | Microsoft account order-history React/order models within the visible seven-year window |
| `collect-playstation-library.mjs` | [guides/playstation.md](guides/playstation.md) | `https://library.playstation.com/recently-purchased/1` | PlayStation purchased-library rows with product/title IDs, platform variants and membership labels |
| `collect-nintendo-transactions.mjs` | [guides/nintendo.md](guides/nintendo.md) | `https://ec.nintendo.com/my/transactions/1` | Nintendo transaction rows in the visible account window; transaction IDs but no storefront product IDs |
| `collect-steam-library.mjs` | [guides/steam.md](guides/steam.md) | Steam community profile `games?tab=all` page | Steam account-library games array with exact app IDs, playtime and capability flags |
| `collect-trueachievements-collection.mjs` | [guides/trueachievements.md](guides/trueachievements.md) | TrueAchievements gamer `gamecollection` page | Peer/title-level ownership/access/achievement rows through native AJAX pagination; not first-party entitlement proof |

Google Play is documented in [guides/google-play.md](guides/google-play.md), but its repeatable path is a user-initiated Google Takeout export rather than a standalone browser/CDP collector.

`cdp.mjs`, `ownership-utils.mjs` and `incremental.mjs` are shared modules required by the collectors. Copy all `.mjs` files together.

## Interpretation boundaries

- Library presence, transaction history, installation and achievement evidence are different evidence classes. Preserve `evidence.type` accurately in downstream canonical imports.
- Subscription access is not durable ownership.
- Gift-recipient rows do not prove ownership by the purchaser.
- Refund/revocation state is not uniformly exposed; document the surface actually scanned.
- Exact IDs are preferred, but labelled title-only rows are better than guessed IDs.
- Raw output may still contain personal game titles, order IDs, dates and account-linked metadata even after credential/token redaction. Keep it private.

These scripts are reference implementations. Storefronts change; inspect the current page before trusting selectors or endpoint fields, and improve the scripts generically without adding user-specific account names, counts, titles or paths.
