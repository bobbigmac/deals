# Local-agent ownership collectors

Standalone Node.js/CDP reference implementations for collecting a user's own game-ownership evidence from storefront/account pages they have explicitly opened and authorized. They are not part of the Deals browser runtime and are never loaded by `src/assets`.

## Execution model

- Node.js 22.12+; no npm dependencies.
- An existing Chromium-family browser controlled by the user, with CDP bound to localhost only (commonly `127.0.0.1:9222`).
- The relevant signed-in page already open in that browser.
- Serial, low-volume operation using rendered page state, native controls or the same endpoints the page itself uses.
- No credential/cookie/token collection, no CAPTCHA/bot-control bypassing, no screenshots as the primary data source.
- Personal output written only to an operator-selected private directory.

The collectors write this layout under `--output`:

```text
raw/       timestamped evidence captures, with network/session material redacted where applicable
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
- `--max-pages`, `--max-steps`, `--scroll-windows` or `--delay-ms` — collector-specific safety/pacing bounds.

If the storefront page is not already rendered and signed in, stop and ask the user to complete login/consent manually. Do not automate around access controls.

## Collectors

| Script | Expected existing page | Evidence exposed |
| --- | --- | --- |
| `collect-gog-library.mjs` | `https://www.gog.com/en/account` | GOG account-library rows through the page's own `getFilteredProducts` endpoint; exact numeric product IDs, visible and hidden partitions |
| `collect-epic-transactions.mjs` | `https://accounts.epicgames.com/account/transactions/purchases?productName=egs` | Epic transaction-history purchase/free-claim rows through `ajaxGetOrderHistory`; exact `offerId`/`namespace` when exposed; payment transactions redacted in-page |
| `collect-itch-library.mjs` | `https://itch.io/my-purchases` | itch.io bought/claimed/gift rows through explicit HTML pagination; exact `data-game_id` values, creator/date evidence and token-stripped project URLs |
| `collect-luna-claims.mjs` | `https://luna.amazon.co.uk/claims/my-collection` | Amazon Luna/Prime Gaming claim rows through a lean paginated GraphQL projection; exact `amzn1.pg` IDs, delivery/routing metadata, no claim codes/account names/deep links |
| `collect-xbox-access-library.mjs` | `https://play.xbox.com/library?tab=fullLibrary` | Xbox web access-library catalog membership and rich React/product metadata; known partial vs console entitlement state |
| `collect-ms-orders.mjs` | `https://account.microsoft.com/billing/orders?period=SevenYears&type=All` | Microsoft account order-history React/order models within the visible seven-year window |
| `collect-playstation-library.mjs` | `https://library.playstation.com/recently-purchased/1` | PlayStation purchased-library rows with product/title IDs, platform variants and membership labels |
| `collect-nintendo-transactions.mjs` | `https://ec.nintendo.com/my/transactions/1` | Nintendo transaction rows in the visible account window; transaction IDs but no storefront product IDs |
| `collect-steam-library.mjs` | Steam community profile `games?tab=all` page | Steam account-library games array with exact app IDs, playtime and capability flags |
| `collect-trueachievements-collection.mjs` | TrueAchievements gamer `gamecollection` page | Peer/title-level ownership/access/achievement rows through native AJAX pagination; not first-party entitlement proof |

`cdp.mjs` and `ownership-utils.mjs` are shared modules required by the collectors. Copy all `.mjs` files together.

## Interpretation boundaries

- Library presence, transaction history, installation and achievement evidence are different evidence classes. Preserve `evidence.type` accurately in downstream canonical imports.
- Subscription access is not durable ownership.
- Gift-recipient rows do not prove ownership by the purchaser.
- Refund/revocation state is not uniformly exposed; document the surface actually scanned.
- Exact IDs are preferred, but labelled title-only rows are better than guessed IDs.
- Raw output may still contain personal game titles, order IDs, dates and account-linked metadata even after credential/token redaction. Keep it private.

These scripts are reference implementations. Storefronts change; inspect the current page before trusting selectors or endpoint fields, and improve the scripts generically without adding user-specific account names, counts, titles or paths.
