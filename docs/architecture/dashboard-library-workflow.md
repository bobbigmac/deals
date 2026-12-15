# Dashboard, library, and workflow architecture

This document is the implementation contract for the first version. It combines the static-site behaviour borrowed from the blog/news projects with the data/cache design in `data-cache.md`.

## Project shape

The repository follows the blog pattern: thin orchestrators with real behaviour in focused modules.

```text
scripts/
  build.js                     thin build orchestrator
  pipeline.js                  thin ingest orchestrator
  build/
    config.js
    files.js
    layout.js
    render-index.js
    render-library-page.js
    render-settings-page.js
    render-shared.js
    render-data.js
    publish-file.js
    thumbnails.js
    render-agent-layer.js
    render-crawler-files.js
    validate.js
  cache/
    io.js                      atomic JSON read/write
    shards.js                  stable shard routing/loading
    merge.js                   lifecycle-aware item merge
    planner.js                 block scheduling/backoff
    status.js                  public source status derivation
    validate.js
  catalog/
    ephellon.js                compact reference-catalogue import/sharding
  sources/
    registry.js                checked-in source-market definitions
    http.js                    bounded fetch helpers, timeouts, retries
    nintendo.js
    playstation.js
    xbox.js
    google-play.js
    steam.js                   optional/bounded
src/
  assets/
    app.js                     browser boot/route-aware orchestration
    agent-api.js               formal user-controlled-agent browser API
    library.js                 import/export/matching/compatibility API
    library-view.js            owned-library grouping/filtering/paging
    thumbnails.js              shared thumbnail-digest loading/resolution
    market-data.js             manifest-aware market/catalogue loading
    view.js                    Deals rendering and filtering
    state.js                   IndexedDB/localStorage persistence
    data-stats.js              aggregate backend/browser data accounting
    deal-card.js               shared deal/library card rendering
    source-labels.js           storefront labels shared by client/build
    style.css
    fonts/                     self-hosted fonts and OFL licences
test/
  fixtures/
  *.test.js
docs/
  architecture/
  provenance/
config/
  sources.json
```

No runtime framework is needed. Node 22 built-ins cover fetch, crypto, tests and file operations. Keeping dependencies near zero is a feature for a project whose value is long-lived unattended operation.

## Static publishing contract

### Routes

The application has real routes rather than homepage tabs:

- `/` is the Deals browser. `dist/index.html` is a lightweight shell with generic explanatory text, real filter controls and one explicit loading state. It deliberately does not pre-render deal rows because those rows would download thumbnails and then be replaced after hydration.
- `/library/` is a read-only browser-local view of rows whose state is `owned`, deduplicated across storefronts and paginated. It has independent persisted and URL-reflected filter state because it filters different things from Deals.
- `/settings/` contains CDP operating guidance, canonical state upload/download/clear tools, aggregate data accounting, source freshness/coverage status, schema/provenance and the privacy explanation. Future user preferences belong there.

No route contains reader-owned state in server-generated HTML. `/library/` cannot be meaningfully pre-rendered with user rows because those rows exist only in the reader's browser; its loading and empty states must be stable and explicit.

### Client boot and asset loading

1. Serve one stable external stylesheet and self-hosted variable fonts; do not inline the whole stylesheet or depend on render-blocking third-party font CSS.
2. Install the local library/agent APIs, then dynamically import only the route module whose controls exist.
3. On Deals, keep the single loading state visible while `data/manifest.json` and the active market payloads load; render once they are ready rather than showing a stale temporary set of cards.
4. On Library, deduplicate local rows once per library object, render the first page as soon as browser storage is available, and enhance stable image placeholders when the thumbnail digest arrives.
5. Lazy-load reference catalogues only for substantive catalogue searches or explicit agent lookups, never during initial boot.

`data/manifest.json` is the small fresh discovery file. Market/catalogue/thumbnail payloads are content-addressed and must be resolved through the manifest rather than hard-coded. Large payloads omit volatile build timestamps so unchanged bytes keep unchanged filenames.

Default reader preferences are generic and never server-personalised. Initial settings:

| Setting | Default |
| --- | --- |
| Stores | all enabled |
| Sort | storefront order |
| Ignored/rejected items | hidden |
| Owned/subscription items | hidden |
| DLC/add-on items | hidden |
| Lowest-seen only | off |
| Price minimum/maximum | unset |
| Minimum discount | 0% |
| Search | empty |

Deals settings live in `localStorage` under `deals-settings/v1`; Library route filter settings live separately under `deals-library-view-settings/v1` so the two routes do not overwrite each other. Imported/manual library state is stored in IndexedDB when available and migrates the legacy `deals-library/v1` localStorage key; localStorage/memory are fallback paths only. Neither settings nor library state is read or written by the build.

## Dashboard behaviour

The first version needs these features, not a toy table:

- search across title, publisher/developer and platform;
- source/store checkboxes generated from the manifest;
- platform filtering where platforms are present;
- sort by storefront order, largest percentage discount, largest absolute saving, lowest price, ending soon, recently changed and title; the recently changed mode groups by Europe/London change day with date separators and orders greater discount percentages first inside each day;
- price minimum/maximum and minimum-discount filtering;
- lowest-seen-only filtering, with labels explicitly constrained to the cache observation window rather than claiming universal all-time-low history;
- owned/subscription/wishlist/ignored/watch badges;
- prominent per-item Own/Reject controls plus Watch, all usable without imported data;
- hide/show owned, hide/show DLC and hide/show rejected controls;
- compact deal cards that do not repeat the image discount badge in the price line, omit RRP/absolute-saving noise, and show expiry only as a red-flag day count inside the final week;
- exact same-title cross-store sale detection, with colour-coded per-store price chips only when multiple stores actually have the same title on sale and the cheapest same-currency price marked;
- active-filter summary, clear-filter control and shareable URL query state;
- square thumbnail presentation even when a source image is wider, with fixed aspect boxes to avoid image layout shift;
- dense narrow-viewport grids (normally three columns on small tablets/large phones and two on very narrow screens) rather than collapsing to one wide tile;
- match-confidence display for title-only matches;
- lazy catalogue-only search results for substantive queries, clearly separated from current deals and labelled as reference lookups rather than prices;
- accessible semantic rows/cards, keyboard-operable controls and visible focus states.

State upload, download, clear, CDP operating guidance, source degradation/freshness and aggregate data accounting controls are Settings-route responsibilities rather than bottom-of-homepage panels. The Settings upload control accepts a canonical exported state file and merges it into existing browser state for manual device-to-device transfer. Newly collected storefront evidence and larger library operations are still canonicalized locally and imported by a user-controlled agent through `window.dealsAgent` over CDP.

The UI can be compact, but controls must be real controls rather than click-handled decorative divs.

## Owned-library route behaviour

`/library/` shows only canonical rows whose state is `owned`; subscription, wishlist, watch and ignored rows remain state evidence but do not appear in this owned view. Rows are deduplicated into game-level cards across storefronts using the same conservative ownership-title and curated-alias boundary as deal matching. Storefront chips identify where copies are owned; hardware/build-platform chips are shown only when source or catalogue evidence provides them. The route reuses the compact deals card shell and filter-control pattern but omits prices and deal-state actions because it is a library browser, not a sale list. Grouped state mutations would be ambiguous across multiple storefront rows.

The default ordering is latest evidence-backed acquisition time for the game, falling back to ingestion/update time only when no owned row in that game establishes acquisition time. A platform-count ordering puts games owned in more storefront/platform ecosystems first. Rendering is paginated at 100 cards rather than hydrating the entire library into DOM at once; grouping is cached until the library object changes and thumbnails are resolved only for visible cards.

Library search/storefront/sort controls persist under their own key and reflect to the Library URL independently of Deals filters. Storefront filters use checkbox chips like the Deals route. Unknown storefront IDs from imported state must still appear as filter options and card chips rather than being discarded.

The thumbnail digest is optional presentation enhancement. Resolution uses exact storefront ID first, then the existing conservative ownership title key across observed market rows and enabled reference catalogues. Same-store evidence is preferred before cross-store fallback. Missing thumbnails are acceptable and must reserve stable square space; the digest must never become ownership, deduplication, availability or sale evidence.

## Ownership/library format

Canonical schema name:

```text
bobdavies.deals/library/v1
```

Canonical document:

```json
{
  "schema": "bobdavies.deals/library/v1",
  "generatedAt": "2026-12-10T04:00:00.000Z",
  "agent": {
    "name": "example-export-agent",
    "version": "1"
  },
  "items": [
    {
      "store": "steam",
      "id": "1091500",
      "title": "Cyberpunk 2077",
      "state": "owned",
      "confidence": "exact-id",
      "evidence": {
        "type": "local-steamapps",
        "detail": "steamapps/appmanifest_1091500.acf"
      }
    }
  ],
  "preferences": []
}
```

### Required and optional item fields

| Field | Requirement | Notes |
| --- | --- | --- |
| `store` | required | `xbox`, `steam`, `playstation`, `nintendo`, `google-play`, or future source ID |
| `state` | required | `owned`, `subscription`, `wishlist`, `ignored`, `watch` |
| `id` | optional but preferred | exact storefront ID where known |
| `dealKey` | optional | exact site-generated deal key for manual per-deal decisions |
| `title` | optional but strongly recommended | needed for human inspection and title matching |
| `confidence` | optional | `exact-id`, `store-title`, `cross-title`, `manual`, `uncertain` |
| `evidence` | optional | machine-generated provenance; no credentials or private paths beyond what the user chooses to keep |
| `aliases` | optional | alternate titles/edition names |
| `acquiredAt` | optional | evidence-backed acquisition/claim/purchase time; never guessed from import time |
| `importedAt`/`updatedAt` | optional | ingestion/update bookkeeping used as fallback ordering evidence |

At least one of `id`, `title` or `dealKey` is required.

### State semantics

| State | Dashboard effect |
| --- | --- |
| `owned` | badge; optionally hidden by reader setting |
| `subscription` | badge distinct from ownership; optionally hidden |
| `wishlist` | highlighted; never hidden as owned |
| `ignored` | hidden by default |
| `watch` | highlighted even when not owned |

### Conflict resolution

Exact manual actions on deal keys outrank imported title-level matches. When two imported entries conflict for the same deal:

1. exact store+id beats store+title;
2. store+title beats cross-store title;
3. `manual` beats generated entries at the same confidence level;
4. newer `updatedAt`/`importedAt` wins within the same class;
5. exact cross-store title/alias ownership is intentional suppression evidence, not a claim that storefront SKUs are identical;
6. after exact-title matching, the same store-then-cross-store order is repeated with a deliberately small packaging-normalised ownership key.

That packaging key strips only explicit platform labels and common edition suffixes such as Standard/Deluxe/Premium/Definitive/Complete/Ultimate/Special/Anniversary/GOTY/Gold/Platinum/Enhanced/Console Edition. It does not strip subtitles, remaster/remake markers, sequel numbers, bundle names or DLC/pass wording. Those cases require explicit operator/LLM-curated aliases.

This is necessary because user agents will not always be able to prove ownership cleanly. Installation is not the same thing as entitlement.

## Agent-friendly imports

The browser importer accepts:

1. canonical JSON;
2. JSON arrays of item-like objects;
3. CSV with header `store,id,title,state`;
4. newline text in forms such as:
   - `steam:1091500:Cyberpunk 2077`
   - `xbox:BX3M8L83BBRW:Cyberpunk 2077`
   - `playstation:"The Last of Us Part II":owned`

Forgiving formats are normalized into canonical JSON in the browser. The user can inspect and export the normalized state. The importer must not upload anything.

### Evidence expectations for local agents

Different platforms provide different evidence quality:

| Store | Practical local/box evidence | Caution |
| --- | --- | --- |
| Steam | `steamapps/appmanifest_*.acf`, `libraryfolders.vdf` | installed, not necessarily currently owned in the same account if libraries are shared |
| Xbox PC | installed package manifests/XboxGames folders, Microsoft Store package state, existing authenticated web-library/order pages through localhost CDP | installation or subscription access is not permanent ownership; the web library can be a cloud/Play Anywhere subset rather than the console-owned total |
| TrueAchievements | existing authenticated game-collection page through localhost CDP | title-level ownership/access evidence only: Owned/Games with Gold can suppress as ownership, Game Pass/EA Play-style labels are access, achievement rows corroborate play, and none of it is receipt/product-ID proof |
| Google Play | Google Takeout with only Google Play Store selected, processing only `Takeout/Google Play Store/Purchase History.json`; package inventories only as secondary evidence | purchase rows usually lack package IDs; in-app purchases/subscriptions are not proof of base-game ownership; never process payment/order/device/settings data |
| GOG | existing authenticated `gog.com/en/account` library page through localhost CDP; the page's own `getFilteredProducts` endpoint exposes exact numeric product IDs for visible and hidden partitions | library rows prove presence but do not expose purchase dates or refund/revocation detail |
| Epic | existing authenticated `accounts.epicgames.com/account/transactions/purchases?productName=egs` page through localhost CDP; the page's own `ajaxGetOrderHistory` pagination exposes order evidence and can expose exact `offerId`/`namespace` values | transaction rows are purchase/free-claim evidence, not a live entitlement ledger; filter non-EGS marketplace rows, exclude gift recipients and do not copy payment details |
| itch.io | existing authenticated `itch.io/my-purchases` page through localhost CDP; explicit `/my-purchases?page=<n>` HTML pagination exposes exact `data-game_id` values, creator/date evidence and canonical project URLs | rows are heterogeneous bought/claimed/gift projects, not a games-only catalogue; user-specific download tokens must never be exported |
| Amazon Luna / Prime Gaming | existing authenticated `luna.amazon.co.uk/claims/my-collection` page through localhost CDP; the page's lean `ClaimsContextQuery` pagination exposes exact `amzn1.pg` claim/item/offer/game IDs and delivery-routing metadata | rows are claim/acquisition evidence, not a live entitlement ledger; access persistence is uncertain especially for direct Amazon Games App entitlements, claim codes/account names/deep links must not be exported, and in-game content is not base-game ownership |
| PlayStation | account/export data where available, or the existing authenticated purchased-library page through localhost CDP | title match may be the only practical evidence for some rows |
| Nintendo | account/export data where available, or the existing authenticated transaction-history page through localhost CDP | visible transaction windows are incomplete; storefront product IDs usually are not exposed |

The format permits imperfect evidence because the alternative is pretending all matches are exact. Agents should set `confidence` and `evidence.type` accurately. Offline catalogue resolution uses exact normalized titles plus explicit operator/LLM-curated aliases only. Do not use fuzzy scoring or automatic prefix acceptance; write unresolved rows to a private dump, read that dump, curate aliases, and re-import. Unknown names may remain unresolved.

## Machine-readable agent discovery

There is no settled web standard for page-level agent instructions. The closest emerging conventions found during implementation are:

- `/llms.txt` plus `<link rel="describedby">` for a machine-readable index;
- Vercel's proposed inline `<script type="text/llms.txt">` blocks, which browsers ignore but agents can read directly from fetched HTML;
- proposed `llms:description` / `llms:instructions` meta tags, which are not a finished web standard but are harmless discovery hints.

This project deliberately layers all three rather than inventing a single undocumented mechanism. The page head contains only a small bootstrap. Task-specific machine instructions are distributed beside the user-visible feature they describe as scoped `script[type="text/llms.txt"][data-agent-scope]` blocks. The deployed `agent-instructions.md` is a concise router, not a combined prompt; `agent/index.json` is the machine-readable resource graph; exact input shape lives in `ownership.schema.json`; browser/import/matching concerns live in separate deployed `agent/*.md` documents sourced from `docs/agents/`; implementation-specific notes live as comments in `assets/library.js`, `assets/view.js`, `assets/library-view.js` and `assets/agent-api.js`. This avoids one giant hidden wall of text while letting an agent that downloads the HTML discover the next layer without executing JavaScript.

The build also publishes `agent/local-agent/index.json`, byte-for-byte `.mjs.txt` copies of the standalone `scripts/local-agent/*.mjs` ownership collectors, and the paired source-specific acquisition guides from `scripts/local-agent/guides/*.md`. Collector index entries link their guide explicitly and carry machine-readable `incrementalSupport` metadata: strong timestamp/ID checkpoints, weak exact-ID-overlap checkpoints, or explicit full-scan-required surfaces. These are reference implementations for a user-controlled local IDE/agent operating on external storefront/account pages. They are not browser runtime modules, are never imported by the Deals client, and must remain free of personal account names, owned titles, private output paths and collected rows.

For evidence collection, human users should only need to know that they are expected to point a local IDE/browser agent at the site. The machine layer tells that agent how to acquire evidence, optionally use a canonical file as a local handoff artifact, and import state through CDP. Separately, Settings lets a human upload an already canonical export into another browser as a merge for manual device-to-device synchronisation.

## CDP injection contract

The primary client API after boot is `window.dealsAgent`:

```js
await window.dealsAgent.instructions()
await window.dealsAgent.agentIndex()
await window.dealsAgent.schema()
await window.dealsAgent.summary()
await window.dealsAgent.importState(objectOrText, { source: 'cdp', merge: true })
await window.dealsAgent.exportState()
await window.dealsAgent.exportBundle()
await window.dealsAgent.dataStats()
await window.dealsAgent.matchLibrary()
await window.dealsAgent.items()
await window.dealsAgent.lookupCatalog('cyberpunk', { source: 'xbox', limit: 5 })
await window.dealsAgent.setDealState('xbox:gb:BX3M8L83BBRW', 'owned')
await window.dealsAgent.setDealState('xbox:gb:BX3M8L83BBRW', null)
```

`window.dealsLibrary` remains as the narrower compatibility API:

```js
window.dealsLibrary.importState(objectOrText, { source: 'cdp', merge: true })
window.dealsLibrary.exportState()
window.dealsLibrary.clearState()
window.dealsLibrary.summary()
```

`importState` returns a structured summary containing imported/merged/changed/rejected/matched counts plus rejection reasons and catalogue-resolution details. `exportBundle()` returns a `bobdavies.deals/client-export/v1` local backup object containing library state, settings and aggregate stats; `dataStats()` returns the aggregate-only accounting shown in the Settings data-stats panel. A CDP agent should call the API through `Runtime.evaluate` in the user's existing open Deals tab, inspect the resolved value, and report failures rather than assuming success. When passing JSON as text, stringify twice:

```js
const expression = `window.dealsAgent.importState(${JSON.stringify(JSON.stringify(libraryDocument))}, { source: 'cdp', merge: true })`;
```

The double stringification is intentional: the outer string is the JavaScript string literal evaluated by the page; the inner string is passed as text to the importer. Agents may also pass an object directly if their CDP bridge supports `returnByValue` object serialization.

Generic target selection is deliberately simple and does not depend on private helper tooling: query the browser's localhost-only debugging endpoint with `/json`, select the existing `type:"page"` target by URL/title/target id, connect to its `webSocketDebuggerUrl`, and use `Runtime.evaluate` with `returnByValue:true` and `awaitPromise:true`. Do not open a replacement tab unless the user explicitly asks, do not expose the debugging port beyond localhost, and do not copy cookies/tokens or replay session-credentialed requests.

This is a formal page API, not a scraping hack. It avoids simulating hundreds of clicks and keeps credentials out of the project entirely. Settings also exposes a user-initiated canonical state-file upload control for manual device-to-device transfer, but evidence acquisition and larger generated imports remain CDP-driven rather than raw paste/upload workflows.

## Pipeline workflow contract

Workflow file: `.github/workflows/deploy.yml`.

Triggers:

- pushes to `main` that change application/pipeline code;
- three or four scheduled runs per day at odd UTC minutes;
- `workflow_dispatch` with:
  - `source` optional source-market ID;
  - `skip_publish` boolean for diagnostics.

Permissions:

```yaml
permissions:
  contents: write
  pages: write
  id-token: write
```

`contents: write` is required only for the machine cache branch. The workflow never commits to `main`.

### Run behaviour

| Trigger | Ingest? | Publish? | Save cache? |
| --- | --- | --- | --- |
| push to main | no | yes | no |
| schedule | yes | yes | yes |
| manual source | selected yes, when planner state makes it eligible | yes unless `skip_publish` | yes |

Steps:

1. checkout;
2. setup Node 22;
3. `npm ci`;
4. restore `cache/` from `origin/cache-data` when present;
5. refresh stale reference catalogues according to `config/catalogs.json` (normally monthly, not every run);
6. run the block planner and due source adapters;
7. validate cache and write detailed `last-run.json` diagnostics;
8. append the rendered ingestion report to the GitHub step summary and upload diagnostics artifacts, including when collection fails;
9. build static output;
10. validate output;
11. upload the Pages artifact with one-day retention;
12. save cache to the one-commit `cache-data` branch when diagnostics prove the current validated state is publishable;
13. deploy Pages from a separate `deploy` job that depends on the build job, avoiding the same-job artifact-listing race in `actions/deploy-pages`.

Cache save must run even when one or more source blocks fail, provided the job was not cancelled mid-write and validation remains clean. Failure/backoff state is data and must persist. A run where every planned block fails exits nonzero after writing diagnostics; mixed success remains nonfatal so valid fetched data is retained and published.

### Cache branch policy

The workflow uses a dedicated orphan `cache-data` branch:

- contains only `cache/` machine state;
- rewritten as one commit per run;
- force-pushed by automation;
- never used as source code;
- never merged into `main`.

Force-pushing this branch is deliberate retention policy. It avoids unbounded git-history growth from rolling JSON state. The operational risk is limited because cache is reproducible state, while `main` is never rewritten.

## Source adapter contract

Every adapter implements the same interface:

```js
export async function collect(block, context) {
  return {
    blockId: block.id,
    market: block.market,
    status: 'success' | 'partial' | 'failed',
    coverage: {
      mode: 'full' | 'sample' | 'page' | 'fallback',
      complete: true | false,
      expectedRows: null,
      fetchedRows: 0
    },
    items: [],
    warnings: [],
    nextCursor: null,
    metrics: {
      requests: 0,
      bytes: 0,
      durationMs: 0,
      statusCounts: { "200": 0 }
    }
  };
}
```

Adapters do not write market-item cache directly. The merge layer owns item persistence. This separation is what makes validation, retries, tests and partial coverage consistent across markets. A long-running adapter may write resumable sweep progress under `cache/sweeps/`; Steam uses this to preserve alphabetically ordered page progress across budget-limited scheduled runs. Sweep progress is not authoritative deal data: partial rows merge with `coverage.complete=false`, retirement is disabled, and only the completed sweep may be returned as full coverage.

## Initial source order

Implementation order follows data quality and risk:

1. Nintendo: direct compact JSON, complete discount fields, no detail calls.
2. PlayStation: strong category feed, anti-CSRF header, large pages.
3. Xbox: strong detail API but uncertain discovery path locally.
4. Google Play: small HTML collection parser, partial coverage.
5. Steam: bounded resumable sweep of games-only specials. The long tail is huge and the endpoint rate-limits bursts, so each run fetches a serial budgeted slice, checkpointing progress and completing the full sweep over multiple scheduled runs.

This is not a claim that all five must be perfect in the first pass. It is the order that proves infrastructure with the least brittle sources first.

## Definition of done for the first implementation

The first implementation is complete only when all of these are true:

- the cache primitives, planner, merge logic and validation exist as tested modules;
- at least Nintendo, PlayStation, Xbox and Google Play adapters conform to the adapter contract;
- partial/degraded source states cannot wipe previous good data;
- `npm run build` works offline from cache/fixtures;
- root HTML contains the Deals shell and loading state without pre-rendered interactive deal cards;
- market JSON artifacts and `data/manifest.json` are emitted;
- ownership import accepts canonical JSON and at least CSV/newline forgiving formats;
- manual per-item state controls persist locally;
- `window.dealsAgent` exists as the formal page API and `window.dealsLibrary` remains documented as the compatibility API;
- the workflow restores/saves the cache branch exactly as documented;
- README explains the human-facing goals and scope in plain English, while AGENTS.md carries the technical operating manual, schema, agent usage and limitations without treating the project as a prototype.
