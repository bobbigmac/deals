# AGENTS.md — Deals technical operating manual

This is the canonical technical handoff for the `deals` project. It is written for coding agents and maintainers. The human-facing summary belongs in `README.md`; deeper evidence and design rationale live under `docs/`.

Project repository: `https://github.com/bobbigmac/deals`  
Published output: `https://bobdavies.co.uk/deals/` once the current source is pushed and deployed  
License: CANP — see `LICENSE.md`

## 1. Operating rules for agents

- Do not commit to git unless instructed to do so. 
- if you run vite, shut it down after you finished. Validate with tests, static builds, generated-file inspection and syntax checks.
- Do not treat this as a prototype or look for a “simpler” architecture. The project is intentionally engineered as a cache-backed static data product.
- Prefer reading HTML/text/JSON over screenshot-driven exploration. LLM agents can read markup directly; screenshots are a poor primary evidence format.
- Do not collect or transmit credentials, cookies, tokens, payment information or unrelated personal data.
- Do not bypass bot controls, CAPTCHAs, consent walls or login walls. Stop and ask the user.
- Do not bulk-crawl storefronts from a client-side agent. Server-side ingestion is bounded and scheduled; one-off detail/review lookups are allowed only when the user asks.
- Do not invent ratings, reviews, languages, release years, stock, popularity or price history that the source data does not establish.
- Keep user personal state out of generated public artifacts, git, GitHub Actions logs and server-side data.

## 2. Product intent

Deals answers:

> What is on sale now that the reader does not already own and has not rejected, especially when the price is the lowest this dashboard has observed?

It is a client-side-only information hub, not a store. It does not sell products, process accounts, show ads or upload reader state. GitHub Actions collects public deal data from a small set of storefronts and publishes static files. Each reader's browser applies their own inventory/rejection/watch state locally. A local IDE/browser agent may manage that state in the client through the documented machine layer or produce import files for the human.

The first scope is games, but the data model leaves room for hardware, accessories, retail offers and other deal types.

Locale scope is deliberately narrow: the public implementation is written for UK/GB storefronts, `en-GB` endpoints/locale data and GBP prices. Do not present it as a generic international storefront layer. Consumers in other countries need to fork/adapt the source configuration and validate the market, locale, currency, tax, endpoint and storefront behaviour for their own region.

Future expansion is deliberately federated rather than server-centralised. Read `docs/architecture/local-agent-plugin-ecosystem.md` before adding sources, plugins, wishlist support, retail exploration, price-history enrichment or richer client persistence. The shared backend must remain small and generic; user-specific or niche acquisition belongs to the reader's own agent/fork.

## 3. Top-level architecture

```text
first-party storefront endpoints
        │
        ▼
scripts/sources/* adapters
        │ validate + normalize immediately
        ▼
cache/ normalized incremental machine state
        │ lifecycle, coverage, lowest-observed price, shards
        ▼
scripts/build/*
        │ static build only; no network collection
        ▼
dist/ static HTML + JSON artifacts + agent machine layer
        │
        ▼
browser IndexedDB/localStorage/file/CDP state owned by the reader
```

There is no application server. GitHub Pages serves static files. GitHub Actions is the only scheduled collector. Build scripts never fetch storefront data. Small discovery files such as `data/manifest.json` use browser `cache: 'no-cache'` fetches because their URLs are stable. Large market/catalogue/thumbnail JSON payloads are content-addressed (`data/<name>.<hash>.json`) and are fetched through manifest-listed filenames with ordinary browser caching: unchanged bytes keep the same URL, while changed bytes naturally appear under a new URL. Stable shell assets such as CSS and self-hosted fonts use normal browser caching.

## 4. Repository map

```text
config/
  sources.json                    enabled source-market definitions, TTLs, budgets
  catalogs.json                   reference-catalogue upstream/TTL configuration
scripts/
  build.js                        thin static-build orchestrator
  pipeline.js                     thin ingestion orchestrator
  import-catalogs.js              reference-catalogue refresh command
  build/
    files.js                      output copying/size helpers
    layout.js                     shared HTML shell and machine-discovery head
    render-index.js               Deals route shell/controls/loading state
    render-library-page.js        owned-library browser route and scoped guidance
    render-settings-page.js       CDP/state/data accounting, source/schema Settings route
    render-shared.js              shared server-rendered fragments
    render-data.js                publish content-addressed JSON artifacts from cache
    publish-file.js               content-addressed JSON filename/hash helper
    thumbnails.js                 compact cross-source thumbnail digest publisher
    render-agent-layer.js         publish concise machine docs/schema/resource graph and llms.txt
    render-crawler-files.js       robots.txt and sitemap.xml
    site-metadata.js              canonical/OpenGraph/Twitter/JSON-LD head metadata
    og-images.js                  static 1200x630 OpenGraph JPEG renderer
    validate.js                   static output validation
  cache/
    io.js                         atomic JSON/file helpers, money/title normalization
    shards.js                     stable per-market shard routing/read/write
    merge.js                      lifecycle-aware cache merge and price observation
    planner.js                    scheduling, TTL, backoff and cursor planning
    status.js                     cache index/source status/run-log maintenance
    validate.js                   cache validation
  catalog/
    ephellon.js                   compact reference-catalogue importer/shards
  local-agent/
    cdp.mjs                       shared localhost CDP/redaction/file helpers for reference collectors
    incremental.mjs               shared checkpoint/merge/scan-mode helpers for ownership collectors
    collect-*.mjs                 standalone user-session ownership collectors, not browser runtime code
    guides/*.md                   source-specific acquisition/evidence contracts paired with collectors
  sources/
    http.js                       fetch helpers, user agent, timeout/retry/metrics
    normalize.js                  canonical item/offer constructors
    registry.js                   adapter registry
    adapter-versions.js           semantic adapter versions used for cache invalidation
    nintendo.js
    playstation.js
    xbox.js
    google-play.js
    steam.js
src/assets/
  app.js                          browser boot and route-aware module loading
  agent-api.js                    formal window.dealsAgent API
  library.js                      import parsing, state matching, compatibility API
  library-view.js                 owned-game dedupe/filtering/paging
  thumbnails.js                   shared browser thumbnail-digest loading/resolution
  market-data.js                  manifest-aware shared market/catalogue data loader
  state.js                        IndexedDB/localStorage settings/library persistence
  data-stats.js                   aggregate client/backend data accounting panel and API stats
  view.js                         Deals-route loading/filtering/rendering
  deal-card.js                    shared deal/library card rendering
  source-labels.js                storefront label constants shared by client and build
  title-key.js                    exact/ownership title normalization helpers
  style.css                       visual layer
  fonts/                          self-hosted variable fonts plus OFL licence text
test/
  *.test.js                       node:test unit tests
docs/
  agents/                         concise task-specific machine docs published under /agent/
  architecture/data-cache.md      detailed cache/data design
  architecture/dashboard-library-workflow.md
  architecture/local-agent-plugin-ecosystem.md
  provenance/storefront-endpoints.md
  provenance/psprices-ux.md
schema/
  ownership.schema.json           canonical library import/export schema source
  ownership.example.json          minimal canonical state-file example
.github/workflows/deploy.yml      Actions ingestion/build/cache/Pages pipeline
```

`scripts/cache/` is source code and must be tracked. Root `/cache/` is machine state and must remain ignored. The `.gitignore` entries are deliberately root-anchored (`/cache/`, `/dist/`, `/.working/`) because an unanchored `cache/` also ignored `scripts/cache/` and caused the first remote Actions build to miss `scripts/cache/io.js`.

## 5. Runtime and verification

- Node `>=22.12.0`.
- No runtime or dev npm dependencies at present.
- Tests use `node:test`.
- Build output is static and cache-derived.

Commands:

```sh
npm test
npm run build
npm run check                         # tests plus build
npm run dev                           # manual local server using cache-data branch state
npm run ingest:local                  # restore cache-data, ingest due blocks, write .working transcript
npm run pipeline                      # ingest due source blocks against existing root cache
npm run pipeline -- --source=xbox:gb  # one source-market, if planner state makes it eligible
npm run catalogs                      # refresh stale reference catalogues
```

Routine validation contract:

```sh
npm run check
for f in src/assets/*.js scripts/build/*.js scripts/cache/*.js scripts/sources/*.js scripts/*.js; do
  node --check "$f" >/dev/null || exit 1
done
```

`npm run dev` is for explicit local/manual use only; shut it down after use. It fetches `origin/cache-data`, extracts that branch with `git archive` into ignored `.working/branch-cache/cache`, builds with `DEALS_CACHE_ROOT` pointing there, and serves the deployment-equivalent path `http://127.0.0.1:4173/deals/`. This keeps the root `cache/` untouched and never runs storefront ingestion. Useful overrides are `--local-cache` (use root `cache/` as-is), `--cache-root <dir>`, `--no-build`, `--no-watch`, `--host` and `--port`. The default watcher rebuilds from the same extracted cache when `src/`, `scripts/` or `config/` changes; it does not hot-reload the browser.

`npm run ingest:local` is the normal local ingestion entry point. It first restores root `cache/` from `origin/cache-data` so local and Actions ingestion share the same baseline, preserves the replaced root cache at `.working/cache-backup`, runs the ordinary pipeline with per-request HTTP logging enabled, and writes a transcript to `.working/ingest-logs/`. Use `--local-cache` only for deliberate cache experiments. Pipeline passthrough example: `npm run ingest:local -- --source=steam:gb`. There is no full/force bypass for freshness, resumable cursors or backoff; if cache state is wrong, repair that state explicitly rather than wasting endpoint calls.

## 6. Canonical deal data model

Money is stored as integer minor units. For GBP, minor units are pence. Display strings may be retained as provenance but are not used for sorting or calculation.

A canonical cache item has:

- `key`: `<source>:<region-lowercase>:<sourceId>`, e.g. `xbox:gb:BX3M8L83BBRW`;
- `source`, `region`, `sourceId`, `contentKind`;
- `title`, normalized `titleKey`, broad `baseTitleKey`;
- `publisher`, `developer`, `url`, `image`, `platforms`, `genres`;
- `sourceRank` — original storefront ordering as provenance, not endorsement;
- `offers[]` with `offerKey`, `label`, `offerKind`, `platforms`, `price`, `availability`, `conditions`;
- `primaryOfferKey`;
- `sourceFlags` such as `actualDiscount`, `subscriptionIncluded`, `partialCoverage`;
- `sourceMeta` for adapter-specific evidence;
- `checksum` over semantic deal content only: identity, title/subtitle, URL, platforms, content kind, offer kind/labels/platforms, price values/dates/evidence basis, availability and sale conditions. It excludes lifecycle, storefront ordering, request/verification timestamps, discovery-channel provenance, ratings/review counts, images and price-observation bookkeeping;
- `lifecycle` with `state`, `firstSeenAt`, `lastSeenAt`, `lastChangedAt`, `lastChangedBasis`, `absenceCount`, `seenRuns`.

Current `offerKind` values include `sale`, `free`, `subscription-included`, `subscription-discount`, `bundle`, `multibuy`, `clearance`, `used`, `unknown`. Xbox emits `subscription-discount` for Game Pass/EA Access style markdowns.

Lifecycle states:

- `active` — currently publishable;
- `missing` — absent from one reliable full snapshot;
- `expired` — known end time has passed;
- `retired` — no longer publishable.

Absence retirement is allowed only when `coverage.complete === true`. Partial coverage never retires absent items. Two consecutive full-snapshot absences retire an item. Known expiry can mark it expired directly.

## 7. Lowest-observed price signal

`merge.js` maintains `sourceMeta.priceObservation` per item:

- `lowestObservedMinor`;
- `lowestFirstSeenAt`;
- `lowestLastSeenAt`;
- `previousLowestObservedMinor` when applicable;
- `signal`: `first-observed`, `new-low`, `matches-low`, `above-low`.

This is one compact scalar, not a price-history timeseries. UI copy must say “lowest seen” or otherwise constrain the claim to this dashboard's observation window. Never call it a guaranteed all-time-low without independent evidence.

The checksum excludes `priceObservation`, so merely re-observing the same low price does not count as a content change. Actual price changes still alter the offer checksum. The checksum is an operational content-sync hash only; never use it to decide whether a deal is new or reader-facing-changed.

## 8. Cache layout and merge semantics

Machine cache lives in root `cache/` locally and on the dedicated `cache-data` branch remotely. It is not checked into `main`.

```text
cache/
  manifest.json                    top-level cache index
  run-state.json                   scheduler memory/cursors/backoff/last HTTP health
  run-log.json                     capped compact operational history, max 100 entries
  last-run.json                    detailed diagnostics for the latest pipeline run
  source-status.json               publishable source health summary
  validation.json                  latest cache validation result
  sweeps/
    steam-gb.json                  resumable Steam sweep rows/cursor
  markets/
    <market>/
      manifest.json
      items.00.json ... items.15.json
  catalogs/
    <catalog>/
      manifest.json
      items.00.json ... items.15.json
```

Shard count is currently 16 per market/catalogue. `shardIndexForKey` hashes the stable item key with SHA-256, parses the first eight hex digits, and mods by shard count. Never shard by current ordering.

JSON writes are atomic temporary-file-then-rename writes. Raw storefront payloads are not committed; only normalized state persists.

Merge behaviour:

1. reject rows missing key/title/offers;
2. apply price observation;
3. compute stable checksum;
4. insert new items;
5. preserve `firstSeenAt` and `lastChangedAt` for unchanged continuously active items;
6. update `lastSeenAt`/`seenRuns` for observed items;
7. advance `lastChangedAt` only when an item first becomes publishable, a missing/expired/retired item becomes publishable again, or the primary current price drops below the previously cached primary current price; checksum changes, price rises, sale-date edits, metadata refreshes and routine verification must not advance it;
8. increment absence only after complete coverage;
9. infer expiry from offer end times;
10. write shard files and market manifest atomically.

`lastChangedBasis` records whether the date came from `first-seen`, `reactivated`, `price-drop` or `legacy-inferred`. Rows written before this rule existed are repaired once from `priceObservation.lowestFirstSeenAt` (falling back to `firstSeenAt`) because checksum-driven legacy dates are not evidence of a price drop or new deal.

Suspect empty full snapshots do not wipe a previously non-empty market.

## 9. Planner, backoff and cursors

`config/sources.json` is the source registry. Current source configuration is approximately:

| Market | Adapter | TTL | Request budget | Notes |
| --- | --- | ---: | ---: | --- |
| `nintendo:gb` | `nintendo-solr` | 360 min | 10 | high-priority full snapshot |
| `playstation:gb` | `playstation-graphql` | 360 min | 4 | two large pages in practice |
| `xbox:gb` | `xbox-catalog` | 360 min | 70 | discovery plus detail/price refresh |
| `google-play:gb` | `google-play-sales` | 360 min | 115 | broad discovery plus paced GB detail verification |
| `steam:gb` | `steam-specials` | 1440 min | 24 | paced resumable games-only sweep |

Steam also has `maxItems: 13000`, `maxDurationMs: 240000`, `requestDelayMs: 2000`, `sortBy: Name_ASC`. Google Play has `maxDurationMs: 150000`, `priceTtlHours: 20`, `negativeTtlHours: 12`, `expiryRefreshWindowHours: 36` and `requestDelayMs: 300`.

Planner rules:

- `source=<market>` limits planning to that source, but does not make a fresh or backed-off source eligible;
- no successful run means due immediately;
- an unfinished cursor causes `resume-partial-sweep` before ordinary TTL expiry;
- the semantic adapter version in `scripts/sources/adapter-versions.js` differing from run-state or the existing market manifest causes `adapter-version-changed`; increment that version only when adapter extraction/normalization semantics change, and only successful/partial results advance the recorded version;
- TTL expiry schedules the source;
- failures back off 15 minutes, 1 hour, 4 hours, then 12 hours maximum;
- an explicit adapter cooldown can raise that backoff: HTTP 429 uses at least 60 minutes and 401/403/418 bot-filter-style failures use at least 240 minutes;
- success or partial success resets failure count;
- Steam rate-limit cooldown can be carried through `retryAfterMinutes`.

`run-state.json` stores `lastPlannedAt`, `lastAttemptAt`, `lastSuccessAt`, `consecutiveFailures`, `backoffUntil`, `lastCoverageMode`, `lastAdapterVersion`, `lastContentHash`, `runsSinceFull`, `cursor`, `lastError`, and compact `lastHttp` health (`requests`, `bytes`, `statusCounts`, rate-limit/bot-filter flags and transport error counts).

### Ingestion observability and responsible HTTP behaviour

`scripts/sources/http.js` is the shared measurement boundary for storefront/catalogue HTTP. It records per-attempt method, sanitised endpoint, status, bytes, duration, network/timeout error and conservative bot-challenge hints. Query payloads are not copied wholesale into logs; labels retain useful pagination fields such as `start`, `count`, `offset`, `rows` and ID counts. Client-error responses such as 401/403/418/429 are not retried inside the same run; transient network errors, 408 and 5xx may retry within the adapter's small retry budget. Steam remains serial and paced by `requestDelayMs` plus its request/duration budgets.

Every block writes a compact `kind: "block"` entry to `run-log.json`. At the end of each pipeline invocation the pipeline writes detailed `cache/last-run.json` and a compact `kind: "run"` summary. `last-run.json` contains the run ID, inputs, planner decisions/skips, per-source coverage/merge counts, warning text, aggregate/per-block HTTP status counts, anomalies, recent request events, validation outcome, fatal-error details when applicable, duration and environment. Do not treat the run log as a human audit replacement for endpoint provenance; it is operational evidence.

`node scripts/report-run.js` renders `last-run.json` as Markdown for terminals and GitHub step summaries. Actions uploads `last-run.json`, `run-log.json`, `run-state.json`, `source-status.json` and `validation.json` as a diagnostics artifact even when ingestion fails. A run where every planned block fails exits nonzero after writing diagnostics; partial data is still preserved. A run with mixed success writes warnings but does not pretend the failure is fatal to already-valid cache data.

`scripts/cache-publishable.js` is the cache-branch publication gate. It requires a material manifest, current `last-run.json`, matching validation run ID and successful cache validation before the workflow overwrites `cache-data`. Failure-state run logs and backoff state are still publishable when the underlying cache validates; corrupt/unvalidated cache is not.

## 10. Source adapters and endpoint facts

Full provenance is in `docs/provenance/storefront-endpoints.md`. Key operational facts:

### Nintendo

- Endpoint: `https://searching.nintendo-europe.com/en/select`.
- Solr-style JSON.
- Query uses `q=*`, `wt=json`, rows 500, `fq=type:GAME AND price_has_discount_b:true`, sorted by discount percentage/lowest price.
- `price_discounted_f`, `price_regular_f`, `price_discount_percentage_f`, `nsuid_txt`, platform fields, images and categories are available directly.
- The old legacy eShop API is dead; do not use it.
- Recent successful cache: about 3,004 accepted discounted rows from 3,022 reported rows. Counts are point-in-time, not constants.

### PlayStation

- Endpoint: `https://web.np.playstation.com/api/graphql/v1/op`.
- Operation: `categoryGridRetrieve`.
- Current All Deals category: `803cee19-e5a1-4d59-a463-0b6b2701bf7c` (`cat.gma.AllDeals` / `WM_EU_DEALS`).
- Persisted hash currently used: `4ce7d410a4db2c8b635a48c1dcec375906ff63b19dadd87e073f8fd0c0481d35`.
- Required headers include `x-apollo-operation-name: categoryGridRetrieve`, `apollo-require-preflight: true`, `x-psn-store-locale-override: en-GB`; missing anti-CSRF headers produce HTTP 400.
- Page size 1000 works; current full category read is two requests.
- The category is not clean sale data: many rows have equal base/discounted prices or subscription/upsell context. The adapter currently accepts only ordinary discounted purchase offers.
- Recent successful cache: 341 accepted discounts from 1,705 category rows. The rest were not ordinary markdowns.
- The category response does not reliably expose sale expiry.

### Xbox

- Primary discovery: `POST https://emerald.xboxservices.com/xboxcomfd/browse?locale=en-GB`.
- Payload targets channel `DYNAMICCHANNEL.GAMEDEALS` with key `BROWSE_CHANNELID=DYNAMICCHANNEL.GAMEDEALS_FILTERS=`.
- Discovery pages expose product IDs and `encodedCT` continuation tokens.
- Detail/pricing endpoint: `https://displaycatalog.mp.microsoft.com/v7.0/products` with `actionFilter=Browse`, comma-separated `bigIds`, `market=GB`, `languages=en-GB`, `fieldsTemplate=details`.
- Fallbacks: Microsoft Reco `reco-public.rec.mp.microsoft.com/.../Deal...` and the Xbox sales page `window.__PRELOADED_STATE__` extraction.
- Xbox detail responses can contain multiple SKUs/availabilities per product. The adapter deduplicates offers and prefers ordinary sales over subscription discounts.
- Existing cache rows are carried forward when discovery still shows them and price refresh is not due. Detail metadata refresh is bounded separately.
- Known mismatch: Emerald recently advertised `totalItems=902` but pagination exposed 783 unique visible product IDs. This is a warning, not silently corrected.
- Xbox package family names are not product IDs.

Useful one-off Xbox detail lookup:

```text
https://displaycatalog.mp.microsoft.com/v7.0/products?actionFilter=Browse&bigIds={PRODUCT_ID}&market=GB&languages=en-GB&fieldsTemplate=details
```

Useful one-off Xbox review lookup, only when the user asks:

```text
GET https://emerald.xboxservices.com/xboxcomfd/ratingsandreviews/summaryandreviews/{PRODUCT_ID}?locale=en-GB&orderBy=MostRecent&itemCount=25&starFilter=NoFilter
ms-cv: AAAAAAAAAAAAAAAAAAAAAA.1
x-ms-api-version: 1.0
```

Pagination uses response header `x-ms-ct`, sent back as `x-ms-ct`. Do not bulk crawl reviews.

### Google Play

- First-party collection URLs: `promotion_3002a18_gamesonsale` and `promotion_3002a18_onsaleclustertest`, both pinned to `hl=en_GB&gl=GB`. The latter embeds a dynamic `collection/cluster?gsr=...` URL; following it currently exposes a larger compact sale cluster. Treat the `test` collection as unstable and degrade explicitly if it disappears.
- Additional candidate/upstream price-drop discovery uses the public WooCommerce Store API behind PlayStoreSales Android Game Sales. That index exposes package IDs through each external product's `add_to_cart.url`; its prices are USD and must never be reinterpreted as GBP. Clearly labelled USD sale/reference amounts may be retained as upstream evidence, and product pages embed PlayStoreSales' own price-history/high-low data; neither is a hidden Google Play endpoint.
- Every candidate must verify against an anonymous Google Play detail page pinned to `hl=en_GB&gl=GB`. Formal markdown rows require visible/structured GB markdown evidence. PlayStoreSales-only price reductions may be published as `priceType: "price-drop"` when the exact GB detail page verifies the package/current price but exposes no UK original price.
- Detail verification prefers the exact package-bound structured purchase offer in the embedded page data (micro-unit current/original GBP prices, discount metadata and expiry), with the accessible purchase-button label (`Was £x, now reduced to £y Buy` or free-install markdowns) as fallback evidence. JSON-LD supplies application metadata. Offer end times are interpreted in `Europe/London`.
- Price-drop rows use exact GBP current price, null UK original/expiry, and approximate `discountPercent` evidence from the PlayStoreSales USD regular/sale pair with `discountBasis: "playstoresales-usd-price-pair"`. The UI marks those percentages `≈`; do not invent exact UK originals or expiry.
- Signed-in Play Pass browser rendering can mask the ordinary purchase offer. Do not use account-personalized browser rendering as the ingestion input.
- Not every PlayStoreSales row is a formal GB markdown. The first combined validation pass saw 94 candidates, 68 active formal markdown rows and 26 non-markdown/unavailable rows. The 2026-12-11 price-drop validation pass saw 102 candidates and produced 101 active rows: 69 formal markdowns and 32 observed price drops; one package was HTTP 404. Counts are point-in-time evidence, not fixed expectations.
- Detail pages are large, so collection is serial and budgeted. Positive detail data is normally refreshed after 20 hours or earlier within 36 hours of expiry; candidates recently found to have neither markdown nor price-drop evidence are negative-cached for 12 hours in `cache/sweeps/google-play-gb-negative-verification-v3.json`.
- Google Play ownership evidence uses Google Takeout only; see section 13.

### Steam

- Endpoint: `https://store.steampowered.com/search/results/`.
- Parameters include `start`, `count=100`, `sort_by=Name_ASC`, `category1=998`, `specials=1`, `filter=specials`, `infinite=1`, `cc=gb`, `l=en`.
- Response is JSON containing HTML in `results_html`; the adapter extracts app IDs, titles, prices, discount, images and platform markers from that HTML.
- The result set is huge (about 11,005 reported game specials in the first sweep).
- Steam rate-limits rapid paging with HTTP 429. The adapter is deliberately serial and budgeted.
- `cache/sweeps/steam-gb.json` checkpoints rows and cursor progress. Partial sweeps merge with `coverage.complete=false`; they never retire absent items.
- Request budget currently 24 pages/run, delay 2 seconds, duration cap 240 seconds, item cap 13,000. A 429 stops the sweep and preserves rows for a later cursor resume.
- Recent state: 2,993 rows preserved through `start=3000`; next cursor `nextStart=3000`. This is a point-in-time operational state.

## 11. Reference catalogues

Configured in `config/catalogs.json`. Current enabled catalogues: Xbox, PlayStation, Nintendo. Steam is deliberately disabled because the upstream complete snapshot is very large and local Steam ownership evidence normally already contains exact app IDs.

Upstream is `Ephellon/game-store-catalog` JSON. The importer reads ordinary raw files and follows GitHub LFS pointers to the corresponding media object when upstream stores a catalogue through LFS. The importer keeps only:

- ID;
- title/titleKey;
- store URL;
- image URL;
- platforms;
- broad type/rating where present.

It intentionally drops upstream prices. Catalogue prices are stale reference data, never current sale evidence. Catalogue images are presentation thumbnails only. The catalogues support exact-ID resolution, offline title lookup, thumbnail fallback and “exists but not currently in sale data” search results. They do not prove ownership.

Catalogues are stored in `cache/catalogs/<source>/` using the same 16-shard pattern and are lazily published as content-addressed `dist/data/catalog/<source>.<hash>.json` files listed in `data/manifest.json`. Published catalogue payloads omit image URLs because the thumbnail digest is the compact image distribution layer.

## 12. Static output contract

`npm run build` writes `dist/` without network collection. Important outputs:

```text
dist/
  index.html                         Deals route
  library/index.html                 local owned-library route
  settings/index.html                import/export/data-management route
  assets/app.js
  assets/agent-api.js
  assets/library.js
  assets/library-view.js
  assets/thumbnails.js
  assets/market-data.js
  assets/state.js
  assets/view.js
  assets/style.css
  assets/fonts/*.woff2
  data/manifest.json                 small fresh discovery file
  data/thumbnails.<hash>.json
  data/<source>.<hash>.json
  data/catalog/<source>.<hash>.json
  ownership.schema.json
  ownership.example.json
  agent-instructions.md             concise task router, not a monolithic prompt
  agent/index.json                  machine-readable agent-resource graph
  agent/*.md                        task-specific browser/import/matching/lookup documents
  agent/local-agent/index.json      collector/guide index
  agent/local-agent/*.mjs.txt       exact standalone collector reference copies
  agent/local-agent/guides/*.md     source-specific acquisition guides
  llms.txt
  robots.txt
  sitemap.xml
  og/index.jpg
  og/library.jpg
  og/settings.jpg
```

Root HTML contains the Deals explanatory shell, real filter controls and a single explicit loading state. It deliberately does not pre-render deal cards: those rows would trigger unnecessary thumbnail downloads and then be replaced after hydration anyway. The old derived featured payload is omitted too; clients and machine consumers can derive highlights from canonical market payloads without downloading duplicate data. `/library/` is a browser-local owned-library browser that deduplicates owned rows into game cards across storefronts and paginates them rather than mounting the whole library at once; `/settings/` owns CDP operating guidance, canonical state upload/download/clear, data accounting, source status, schema/provenance and privacy explanations. The upload control merges an already canonical export for manual device-to-device transfer; newly collected evidence and larger library operations remain agent/CDP-driven. JSON hydration renders the Deals route client-side after the manifest-addressed market payloads arrive.

`render-data.js` publishes compact item records with current price/offers, flags, `priceObservation`, first/last changed timestamps and manifest coverage/degradation data. For pre-migration rows without `lastChangedBasis`, the published change timestamp uses `priceObservation.lowestFirstSeenAt`/`firstSeenAt` rather than trusting checksum-polluted cache dates. Large payloads are byte-stable when substantive data is unchanged and are written to content-addressed filenames by `publish-file.js`; volatile build timestamps stay in the small manifest rather than in those payloads. The Deals route's `changed` sort groups rows by their Europe/London `lastChangedAt` day with visible date separators, then orders each day by greater discount percentage; exact ingestion time must not reshuffle rows within a day. `thumbnails.js` publishes a separate compact digest of observed market and reference-catalogue image URLs, with repeated endpoint prefixes interned. The digest indexes exact storefront IDs plus the existing conservative ownership title keys strictly for presentation; it is not ownership, deduplication, availability or sale evidence. Browser routes prefer the item's own storefront image, then exact-store evidence, and only then cross-store title fallback. `render-data.js` normalises `kind` for DLC/add-on filtering from storefront metadata where available plus conservative explicit DLC/pass/add-on title phrases; this is a noise filter, not a complete taxonomy. Cache internals and lifecycle shards are not copied into `dist`.

`validate.js` currently checks, at minimum:

- the Deals loading state in root HTML, without pre-rendered interactive deal cards;
- generic heading;
- machine-discovery meta/bootstrap;
- canonical/OpenGraph/Twitter/JSON-LD metadata and substantive generated JPEG cards for Deals/Library/Settings;
- scoped dashboard, library-view and import/data-stats instructions;
- required JSON/HTML/asset files, including self-hosted fonts and manifest-addressed data payloads;
- no render-blocking third-party font CSS;
- the agent entrypoint is a concise linked router, task-specific documents exist, collector entries link their source-specific guides, and endpoint details live in those guides rather than the entrypoint;
- ownership schema contains `dealKey`;
- all JSON parses;
- no `cache/` internals in output;
- size below the 250 MiB design budget.

## 13. Reader library schema and evidence

Canonical local schema name:

```text
bobdavies.deals/library/v1
```

Canonical document shape:

```json
{
  "schema": "bobdavies.deals/library/v1",
  "generatedAt": "2026-12-10T04:00:00.000Z",
  "agent": { "name": "example-export-agent", "version": "1" },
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

Every item requires `store`, `state`, and at least one of `id`, `title` or `dealKey`.

States:

- `owned` — durable user-owned licence/copy;
- `subscription` — access depends on a subscription;
- `wishlist` — positive interest;
- `watch` — stronger monitoring intent;
- `ignored` — explicit rejection/disinterest.

Confidence values: `exact-id`, `store-title`, `cross-title`, `manual`, `uncertain`. Optional `acquiredAt` records source-evidenced acquisition/claim/purchase time; `importedAt`/`updatedAt` are ingestion bookkeeping and must not be presented as acquisition evidence.

Matching precedence:

1. exact `dealKey` / manual action;
2. exact store + ID;
3. exact store + normalized title, including explicit operator-supplied `aliases`;
4. exact cross-store normalized title or explicit alias;
5. the same store-then-cross-store order using only the small packaging-normalised ownership key.

The packaging-normalised ownership key strips only explicit platform labels and common edition suffixes such as Standard/Deluxe/Premium/Definitive/Complete/Ultimate/Special/Anniversary/GOTY/Gold/Platinum/Enhanced/Console Edition. It does not strip subtitles, remaster/remake markers, sequel numbers, bundle names or DLC/pass wording. Those cases require explicit aliases.

Manual browser actions outrank generated lower-confidence matches. Cross-store exact-title ownership is intentional suppression evidence: if the user owns a game on one storefront, the dashboard does not need to tell them it is on sale elsewhere. This is title-level matching, not proof that two SKUs are identical.

Offline catalogue ID resolution is deliberately conservative: exact normalized titles and explicit name-to-name aliases only. Do not invent fuzzy scoring or prefix heuristics; leading titles are useful review evidence but editions, sequels, bundles and DLC frequently share them. When import rows remain unresolved, use the API's `catalogResolution.unresolvedRows` as a private dump file, read that dump as the operator/LLM, curate explicit name aliases, and import again. Unknown names may remain unresolved indefinitely. Never guess IDs and never infer a general solution from one storefront's ID shape.

The browser importer accepts canonical JSON, arrays of item objects, CSV with at least `store` and `state` columns, and forgiving newline text such as `steam:1091500:Cyberpunk 2077`.

### Evidence acquisition boundaries

The canonical operational recipes live in `scripts/local-agent/guides/*.md` beside the collectors and are published under `agent/local-agent/guides/`. The generated `agent-instructions.md` is only a concise router into those resources. The rules below are the non-negotiable boundaries the guides and collectors implement; update the paired guide and collector together when a storefront contract changes.

Incremental ownership collection is a first-class contract, not a convenience hack. Where a storefront exposes trustworthy acquisition ordering/dates/IDs, the collector records a small private checkpoint in `state/*-state.json`, scans one storefront at a time newest-first on later runs, stops after re-scanning checkpoint overlap, and merges new rows into the prior normalized baseline. `scanMode` must remain distinct: incremental scans discover/refresh rows but are not full-library reconciliation evidence and must never retire absent rows. Where no trustworthy acquisition ordering exists, say so and require a full scan; do not infer ownership order from activity, playtime, install state, achievement timestamps or alphabetical position. Weak exact-ID-overlap sources (GOG/PlayStation) require periodic `--scan-mode=full` reconciliation; mutable access surfaces such as the Xbox web library remain full-scan/current-state collectors rather than incremental purchase ledgers.

Steam:

- Strong local evidence: `steamapps/appmanifest_<appid>.acf` and `steamapps/libraryfolders.vdf`.
- Browser cross-check: `steamcommunity.com/id/<vanity>/games?tab=all` exposes the full in-page `games` array with exact app IDs despite the virtualized list. Do not replay its protobuf-shaped client endpoints outside the page.
- Numeric filename/manifest/browser app ID is the Steam app ID.
- Installation/library presence is not always proof of durable account ownership; family sharing/free weekends/free licences can be exceptions.
- No acquisition ordering/date field was identified; the browser collector is a full-scan surface and must not use playtime/last-played activity as an ownership watermark.

Xbox:

- Browser library/order evidence, installed package state, XboxGames folders or title-only rows resolved through the offline Xbox catalogue.
- `play.xbox.com/library?tab=fullLibrary` is an access/entitlement surface, not a complete console ownership export. Collect All/Owned/Game Pass/EA Play/Ubisoft+/Games with Gold/Hidden memberships and rich product metadata, but record the known web-vs-console coverage gap.
- GTA+ may not have a visible catalog filter even when active. Preserve subscription-product metadata; the public GTA+ product ID observed on this surface is `CFQ7TTC0HX8W`. Microsoft's public Game Pass detection documentation names the current Game Pass tier IDs; unknown subscription IDs must remain raw rather than guessed.
- Microsoft account order history is independent purchase/redemption evidence but only exposes the selected seven-year window. Interpret refund/cancel/subscription/bundle flags rather than counting every row as owned.
- Order history is reverse-chronological by date-only `localSubmittedDate` with exact order IDs; incremental scans re-scan the checkpoint date and stop after reaching older rows. The Xbox web library's **Recently added** UI sort lacks row-level added dates and is mutable access state, so that library remains a full-scan/current-state surface.
- Product IDs are alphanumeric IDs in store URLs.
- Package family names are not product IDs.
- Game Pass/EA Play/Ubisoft+/GTA+ access must use `subscription`, not `owned`. Games with Gold is a distinct acquisition/entitlement layer and must remain explicit in evidence rather than being collapsed silently.

Google Play:

- User opens `https://takeout.google.com/` themselves.
- Choose **Deselect all**, then select only **Google Play Store**. If narrower objects are offered, include only purchases/purchase history.
- Process only `Takeout/Google Play Store/Purchase History.json`.
- Do not process order history, devices, installs, settings, payment details, purchaser names or unrelated Takeout content.
- Rows usually have `purchaseHistory.doc.title`, `documentType`, `purchaseTime`, `invoicePrice`, language/country; they usually lack package IDs.
- In-app purchases/subscriptions are not proof of base-game ownership. Preserve uncertainty.
- Exact package IDs, when needed, are the `id=` values in Play Store details URLs.
- Existing saved library/order HTML can be parsed offline instead of refetching; Play library links carry exact package IDs.
- There is no repeatable incremental browser/CDP pagination contract here; treat each export/capture as a full snapshot.

GOG:

- Use the signed-in `https://www.gog.com/en/account` library tab. The page itself uses `/account/getFilteredProducts` with `hiddenFlag`, `mediaType=1`, pagination and `sortBy=date_purchased`.
- Fetch that endpoint only from inside the existing page/session. Collect both `hiddenFlag=0` and `hiddenFlag=1`; hidden games remain owned.
- Rows expose exact numeric product IDs, titles, slugs, URLs, platform compatibility and library metadata. Import canonical rows as `store: "gog"` + exact numeric `id` + `owned`/`exact-id`.
- The rows are library evidence, not purchase receipts: no purchase dates or reliable refund/revocation state are exposed.
- `sortBy=date_purchased` is useful ordering evidence, but because rows lack dates incremental scans use exact product-ID boundary overlap only and require periodic full scans.
- GOG is not a public deal-ingestion source at present; ownership exists for cross-store suppression. A future GOG deals adapter is a separate server-side source-registry/planner task.

Epic Games Store:

- Use the signed-in `https://accounts.epicgames.com/account/transactions/purchases?productName=egs` tab. There is no convenient equivalent public web library surface currently evidenced.
- Transaction rows are ownership evidence because free-game claims are zero-price purchases. The presence of a purchase row is enough; do not expand every order/detail page.
- The page uses `/account/v2/payment/ajaxGetOrderHistory` with `count=10`, `sortDir=DESC`, `sortBy=DATE` and an opaque `nextPageToken`. Follow it serially inside the existing session, redact tokens, and never copy payment transaction details. Incremental scans stop after re-scanning checkpoint-time overlap and reaching an older `createdAtMillis` row; no lower-bound filter is known.
- Normalize only Epic Games Store merchant/marketplace rows. The endpoint can also return Fab/Unreal marketplace orders; retain those only as raw private evidence.
- Rows can expose exact `offerId` and `namespace`. Import canonical rows as `store: "epic"` + exact offer `id` + `owned`/`exact-id`; fall back to labelled title-only rows if IDs disappear.
- Exclude gift-recipient rows. Treat item amounts as endpoint provenance because pre-promotion/free-claim amounts are not current prices. Refund/revocation state is not reliably exposed.
- Epic is not a public deal-ingestion source at present; ownership exists for cross-store suppression. A future Epic deals adapter is a separate server-side source-registry/planner task.

itch.io:

- Use the signed-in `https://itch.io/my-purchases` tab. The observed acquisition contract is explicit HTML pagination at `/my-purchases?page=<n>` with a next-page link; fetch serially inside the existing page until an empty/no-next page.
- Rows are `.game_cell[data-game_id]`; exact numeric IDs are preferred. Rows expose title, creator, image, project URL and grouped acquisition-date headers. Carry grouped dates forward across rows and page boundaries. The default page order is reverse-chronological acquisition order; incremental scans re-scan the checkpoint date because rows are date-only and may duplicate/repeat.
- Download links contain per-user `/download/<token>` material. Strip that suffix in-page and never export it; retain only canonical project URLs.
- itch rows are heterogeneous games/asset packs/tabletop/documents/tools and do not expose reliable content type. Preserve that uncertainty. Import rows as `store: "itch"` ownership evidence for cross-store suppression.
- itch is not a server-side sale-ingestion source. Evaluate itch bundles only when the future Humble/Fanatical-style bundle layer is designed.

Amazon Luna / Prime Gaming claims:

- Use the signed-in `https://luna.amazon.co.uk/claims/my-collection` tab. This is distinct from the Luna cloud-streaming library.
- The React page posts `ClaimsContextQuery` to same-origin `/graphql?nonce=<random>`. Use a lean projection inside the page; do not request/export destination account names, claim codes, deep links, CSRF tokens or continuation tokens.
- Year filters are reverse-chronological entry points. Start from a future January 1 `endDate` cutoff and follow `nextToken` serially until absent or a successful empty page is reached; the API can emit a continuation token even for an empty/exhausted page. `endDate` is accepted but `startDate` is not a valid lower-bound filter; incremental scans stop locally after re-scanning checkpoint-time overlap and reaching older `orderCreationDate` rows.
- Claims expose exact `amzn1.pg.order/item/offer/game` IDs, dates, order/delivery state, destination/redemption routing, platforms, publisher and images.
- Treat rows as claim/acquisition evidence, not a live entitlement ledger. External Epic/GOG/Blizzard-style deliveries should be cross-checked against those libraries; direct Amazon Games App entitlements have unverified access persistence. Do not treat in-game content as proof of base-game ownership.
- Luna/Prime Gaming is not a Deals ingestion source.

PlayStation:

- `library.playstation.com/recently-purchased/1` uses 24-row native pages. Card React props expose `productId`, `titleId`, platform, membership and entitlement flags. Key variants as `productId + titleId + platform`.
- `membership=NONE` is direct-purchase evidence; `membership=PS_PLUS` should normally be `subscription`.
- Network capture may show little or no API traffic because rows are embedded/cached/client-navigated. Do not guess or replay GraphQL.
- `recently-purchased` is observed newest-first but rows lack purchase dates. Incremental scans use exact row-key overlap only as a weak additive heuristic; periodic full scans are the reconciliation mechanism.

Nintendo:

- `ec.nintendo.com/my/transactions/1` exposes ten transactions per page but only two years of account activity.
- Extract rendered React `transactionHistoryFragment` data; do not copy/replay the initial GraphQL URL because it can contain an `idToken`.
- Transactions have exact transaction IDs but not storefront product IDs. Keep raw platform codes (`HAC`, `BEE`) and use title-only matching unless the user separately supplies IDs. Transactions are reverse-chronological with ISO datetimes; incremental scans stop after checkpoint-time overlap reaches an older transaction.
- Offline catalogues can resolve some title-only rows through exact normalized titles or explicit curated aliases. Leave the rest title-only/unresolved; do not infer IDs from numeric prefixes or approximate names.

TrueAchievements:

- `trueachievements.com/gamer/<gamertag>/gamecollection` is title-level ownership/access evidence, not receipt or first-party entitlement proof.
- Export may be pro-gated. Use the page's native AJAX pagination and rendered table rows only; do not copy/replay `executeformfunction` requests outside the browser.
- Owned/Games with Gold labels are durable-ownership evidence for suppression; Game Pass/EA Play-style labels are subscription/access evidence; earned achievements corroborate play. These rows must not override first-party exact-ID evidence or become product-ID claims.
- TA trailing parenthetical platform/region/year labels are achievement-list disambiguators. Strip them only for canonical title comparison, retain raw title/platform metadata, and import TA rows only where they add titles not already evidenced by first-party store data.
- TA sort controls such as date started/completed, last unlock and last scanned are activity ordering, not acquisition ordering. Use full scans only.

## 14. Machine layer for user-controlled local agents

There is no settled universal standard for page-level agent instructions. This project layers emerging conventions rather than inventing one hidden format:

1. `llms:description` and `llms:instructions` meta hints;
2. `<link rel="describedby" href="llms.txt">`;
3. inline `<script type="text/llms.txt">` bootstrap in the page head;
4. generated `llms.txt` and a concise `agent-instructions.md` task router;
5. `agent/index.json`, the machine-readable resource graph linking task-specific documents by concern;
6. `ownership.schema.json`;
7. task-specific deployed documents under `agent/` for library import, browser API, CDP operation, matching and narrow lookup tasks;
8. `agent/local-agent/index.json` plus exact `.mjs.txt` reference collector copies and source-specific `guides/*.md` acquisition contracts;
9. scoped `<script type="text/llms.txt" data-agent-scope="...">` blocks beside relevant route controls;
10. comments in `assets/library.js`, `assets/view.js`, `assets/library-view.js`, `assets/agent-api.js`;
11. formal browser API `window.dealsAgent`.

The human UI should not expose a wall of machine instructions. It only needs to tell humans that they can point a local IDE/browser agent at the site. Machine consumers can discover details from source HTML. `agent-instructions.md` is deliberately an index/router, not a combined prompt. Source-specific endpoint details belong in the paired `scripts/local-agent/guides/*.md` file and collector implementation; browser/API/matching details belong in their own `docs/agents/*.md` sources. Build validation rejects endpoint detail leaking back into the entrypoint.

`agent/local-agent/index.json` is the machine-readable index for standalone Node.js/CDP ownership collectors. The build copies `scripts/local-agent/*.mjs` byte-for-byte as `.mjs.txt` artifacts with hashes, copies `scripts/local-agent/guides/*.md` beside them, and links each collector entry to its guide. They are reference implementations for a user-controlled IDE/agent operating on external storefront/account pages. They are not loaded by the Deals client, must not be moved into `src/assets/`, and must never include one user's account names, owned titles, private output paths or collected rows.

`window.dealsAgent` is frozen and has `apiVersion: 'bobdavies.deals/agent-api/v1'`. Methods:

```js
await window.dealsAgent.instructions()
await window.dealsAgent.agentIndex()
await window.dealsAgent.schema()
await window.dealsAgent.manifest()
await window.dealsAgent.summary()
await window.dealsAgent.items()
await window.dealsAgent.matchLibrary()
await window.dealsAgent.importState(objectOrJsonText, { source: 'cdp', merge: true })
await window.dealsAgent.exportState()
await window.dealsAgent.exportBundle()
await window.dealsAgent.dataStats()
await window.dealsAgent.clearState()
await window.dealsAgent.lookupCatalog('cyberpunk', { source: 'xbox', limit: 5 })
await window.dealsAgent.setDealState('xbox:gb:BX3M8L83BBRW', 'owned')
await window.dealsAgent.setDealState('xbox:gb:BX3M8L83BBRW', null)
```

`exportState()` is the canonical library document. `exportBundle()` is the local backup object (`bobdavies.deals/client-export/v1`) containing library state, settings and aggregate data statistics; save it as JSON or zip it outside the public repo. `dataStats()` returns the same aggregate backend/browser/matching accounting shown in the Settings **Client data stats** panel: counts, bytes, provenance classes and match effects only, not raw game rows.

`importState()` returns `catalogResolution` when title-only rows were checked against offline catalogues. Treat `catalogResolution.unresolvedRows` as private review material: write it to the user's private workspace, read it as the operator/LLM, add explicit `aliases` to the rows or to a private alias-transform step, and re-import. The resolver does not use fuzzy scores or prefix guesses.

`window.dealsLibrary` remains a narrower compatibility API with import/export/clear/summary/match/set/toggle methods.

CDP contract:

- operate in the user's existing Deals tab;
- use `Runtime.evaluate`;
- do not scrape pixels or synthesise bulk human clicks;
- inspect returned import summaries, especially `rejected`, `rejectionReasons` and low-confidence matches;
- when passing JSON as text, stringify twice:

```js
const expression = `window.dealsAgent.importState(${JSON.stringify(JSON.stringify(libraryDocument))}, { source: 'cdp', merge: true })`;
```

For browser operation, ask the user which browser/profile/tab to use and keep the existing tab. Chromium-family browsers commonly expose CDP on localhost-only port `127.0.0.1:9222` when launched with `--remote-debugging-port=9222`; verify with `/json/version` or `/json/list`. Proper generic CDP operation is simple:

1. List page targets with `/json` and select the existing `type: "page"` target by URL, title or target id; do not open a replacement tab unless the user explicitly asks.
2. Connect to that target's `webSocketDebuggerUrl` on localhost and use `Runtime.evaluate` with `returnByValue: true` and `awaitPromise: true` for page-API calls.
3. Prefer reading DOM/React state and using the page's own controls over screenshots or synthetic bulk clicking. Screenshots are optional verification evidence, not the primary data source.
4. If the user has their own local helper scripts, they may wrap these same steps, but the public workflow must not depend on private helper paths or one person's folder layout.

Do not expose the debugging port beyond localhost, copy cookies/tokens, or replay session-credentialed requests. Settings' canonical state-file upload remains the manual fallback for users who do not enable CDP; there is still no raw paste import surface.

## 15. Dashboard behaviour and UX contract

Current controls:

- search;
- storefront order;
- largest discount percentage;
- largest absolute saving in pounds;
- lowest current price;
- ending soon;
- recently changed;
- title sort;
- minimum discount;
- minimum/maximum price;
- store checkboxes generated from the manifest;
- lowest-seen-only filter;
- hide DLC/add-ons, enabled by default;
- hide owned/subscription;
- show rejected;
- active-filter summary;
- clear filters;
- shareable URL query state.

Every card has immediate `Own`, `Reject` and `Watch` buttons. Cards keep the discount badge on the image, show only the current price in the body, colour-code platform chips by storefront, and show expiry only as a red-flag day count inside the final seven days. Exact same-title sales in multiple storefronts show colour-coded price chips only in that case, with the cheapest same-currency price marked. Cards do not repeat the discount percentage beside the price, show RRP, or show absolute savings as noise; absolute savings remains a sort mode.

Offline catalogue search results are separate from current deals and must be labelled “catalogue matches, not current deals”. They include IDs for agent follow-up. They never use stale upstream prices.

UX lessons captured from PSprices are documented in `docs/provenance/psprices-ux.md`: grouped task-oriented filters, shareable state, active-filter chips/summary, distinct owned/hide/watch actions, separate percentage/absolute-saving sorts, and best-price signals. Do not copy trophy/rating/community sorts without reliable source data.

## 16. GitHub Actions and Pages pipeline

Workflow: `.github/workflows/deploy.yml`.

Triggers:

- push to `main` for application/pipeline paths;
- four scheduled runs/day at odd UTC minutes: `05:19`, `11:43`, `17:27`, `22:51`;
- `workflow_dispatch` inputs:
  - `source`;
  - `skip_publish`.

Permissions:

```yaml
contents: write   # machine cache branch only
pages: write
id-token: write
```

Behaviour:

| Trigger | Ingest | Build/publish | Save cache |
| --- | --- | --- | --- |
| push with existing usable cache | no | yes | no |
| push with no usable cache manifest | yes, cold bootstrap once | yes | yes |
| schedule | yes, due blocks | yes | yes |
| manual source | selected yes, when planner state makes it eligible | yes unless skipped | yes |

Cache restore:

- fetch `origin/cache-data`;
- check out `cache/` from that branch when available;
- treat a missing branch, missing `cache/` tree or missing `cache/manifest.json` as cold bootstrap rather than a usable cache.

Ingestion diagnostics:

- collection runs set `DEALS_LOG_REQUESTS=1`, so Actions logs contain one compact line per HTTP attempt;
- `scripts/report-run.js` is appended to the GitHub step summary after collection, including when collection fails;
- `cache/last-run.json`, `run-log.json`, `run-state.json`, `source-status.json` and `validation.json` are uploaded as a 14-day diagnostics artifact;
- this diagnostics path is deliberately independent of Pages deployment so operational evidence survives build/deploy failures.

Cache save:

- runs before Pages deployment so artifact/deploy flakes do not discard ingestion state;
- skips writing when there is no material `cache/manifest.json`;
- requires `scripts/cache-publishable.js` to pass, meaning detailed diagnostics exist, belong to the current workflow ingestion attempt, match validation and validation is clean;
- therefore failure/backoff state can be published when cache data is still valid, but corrupt/unvalidated cache cannot silently overwrite the branch;
- uses a temporary git index rather than checking out an orphan branch over the workspace:

```sh
git read-tree --empty
git add -f cache/
tree=$(git write-tree)
commit=$(git commit-tree "$tree" -m "Update deals cache ...")
git push --force origin "$commit:refs/heads/cache-data"
```

`cache-data` is therefore a one-commit machine branch containing only cache state. It is never merged into `main` and `main` is never rewritten by automation.

Pages output currently uses the bobdavies custom-domain path `http://bobdavies.co.uk/deals/` according to the GitHub Pages API. The repository is public and default branch is `main`.

## 17. Current point-in-time validation/data state

These counts are operational observations, not permanent expectations:

- `npm run check` passes: 44/44 tests and static build.
- Build output recently measured 38 files, 25.16 MiB, 5 market shards.
- Nintendo: 3,004 published items, full coverage.
- PlayStation: 341 published ordinary discounted offers from 1,705 category rows, full category coverage but filtered content.
- Xbox: 780 published items from the latest cache-data baseline; advertised/exposed ID mismatch remains documented.
- Google Play: price-drop validation discovered 102 candidates across the two first-party collections and PlayStoreSales, producing 101 active rows: 69 formal GBP markdowns and 32 observed PlayStoreSales price drops with exact GBP current prices and approximate upstream percentages. Locale/unavailable filtering is intentional; one candidate was HTTP 404.
- Steam: 4,779 partial-sweep items preserved from 11,047 reported specials, degraded/partial until rolling sweep completes; latest logged local run resumed at 2,400 and stopped at the 24-request budget with cursor 4,800 after 24 clean HTTP 200 responses.

Do not hard-code these counts as validation expectations. Validate shape, coverage semantics and degradation reporting instead.

## 18. Planned extension ecosystem

The extension model is documented in `docs/architecture/local-agent-plugin-ecosystem.md`. Treat it as the controlling plan for future source expansion.

Important distinctions:

- “Plugin” does not automatically mean GitHub Actions ingestion. It may mean a backend source, public reference feed, local-agent recipe, user-session recipe, wishlist import, price-history enrichment, search monitor or fork-only source.
- Humble Bundle and Fanatical are plausible later backend sources for bundles, but they need endpoint/format provenance first. Tiered bundle pricing and contents must not be flattened incorrectly. itch bundles belong in that future evaluation too; ordinary itch sale scanning is not currently justified.
- r/gamebundles may be useful as a light discovery proxy/reference feed, but it is user-generated signal data rather than authoritative merchant evidence.
- PSprices and DekuDeals are useful comparison/deal-discovery references, but they are third-party services. PSprices has aggressive bot controls; do not assume shared-server crawling is acceptable or sustainable.
- SteamDB, IsThereAnyDeal and similar price-history sources are local-agent enrichment paths for wishlist/watch decisions. The shared server is not a price-history archive.
- Amazon, Argos, Currys, CEX, Cash Generator, Cash Converters, Target, Walmart and other retailers should first be explored through user-controlled CDP/HTML provenance. Most should remain local-agent recipes or fork-only support unless they prove generic, stable and valuable.
- User-registered broad searches must stay client/local-agent controlled. A user may wire a local cron job or scripts around those searches; the shared server must not receive the subscriptions or results by default.
- The public project deliberately avoids knowing whether users track mainstream, niche, adult, regulated or otherwise personal categories. No telemetry is needed for the client to be useful.

Persistence direction: the client now stores the canonical library in IndexedDB when available, migrates the old `deals-library/v1` localStorage key, and falls back to localStorage/memory only when IndexedDB is unavailable. Settings remain small localStorage state. Richer client-side datasets can move further toward OPFS/SQLite-style durable local storage with explicit schema versions and import/export bundles. The Gud.tools repo contains useful design references rather than mandatory dependencies:

- `src/platform/db.ts` in Gud.tools — SQLite WASM worker + OPFS persistence pattern;
- `public/gud-db-worker.mjs` in Gud.tools — worker protocol example;
- `src/lib/podcasts/repository/ops/opml.ts` in Gud.tools — import/export transformation boundary;
- `src/platform/export-file.ts` in Gud.tools — browser download/export helper pattern.

Do not implement a plugin runtime as arbitrary remote code execution. Start with declarative manifests, provenance notes, canonical output schemas and local/user-controlled execution.

## 19. Important invariants and pitfalls

- Never let partial source coverage retire missing items.
- Never provide a force/full bypass around freshness, resumable cursors or backoff; repair bad cache state explicitly instead of wasting endpoint responses.
- Never wipe a good shard because a normally non-empty source returns zero rows.
- Never treat subscription access as durable ownership.
- Never use offline catalogue prices as current prices.
- Never describe lowest-seen as universal all-time-low.
- Never embed reader library state in public HTML/JSON.
- Never run collection from the static build.
- Never use raw storefront responses as the cache format.
- Never ignore `scripts/cache/`; only root `/cache/` is machine state.
- Do not add dependencies casually. Node built-ins currently suffice.
- If a storefront shape changes, capture provenance in `docs/provenance/storefront-endpoints.md` before hacking around it.
- If a run changes adapter behaviour, update tests/fixtures and the relevant architecture/provenance note.

## 20. License

This project is licensed under the Corporations Are Not People Public License (CANP). The full text is in `LICENSE.md`. Natural persons may use, copy, modify, publish, distribute and commercially exploit the work under that license; non-human agents may operate on it only under the direction of a natural person exercising those permissions.
