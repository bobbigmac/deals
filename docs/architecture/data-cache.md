# Data and cache architecture

This project is a small data product, not a scrape-and-render script. The design separates source collection, normalized state, publishable artifacts, and reader-owned library state. The immediate catalogue is games, but the schema leaves room for hardware, accessories, retail offers and other deal types without pretending they are all the same thing.

The deployed implementation and endpoint notes are UK/GB/`en-GB`/GBP-specific. Region is explicit in keys and source configuration, but supporting another country is not just a matter of changing a label: a fork/operator must validate the storefront market, locale, currency, tax presentation and endpoint behaviour for that region.

The neighbouring news project establishes the right broad pattern: scheduled GitHub Actions ingest into a cache branch, static Pages output built from that cache, and push-triggered builds that do not re-hit data sources. This document adapts that pattern to deals data, where records expire, coverage can be partial, and endpoint contracts drift.

## Principles

1. **Collection and rendering are separate.** Fetch scripts write normalized cache state. Build scripts read cache and never perform network collection.
2. **The cache is incremental state, not a pile of raw responses.** Raw storefront HTML/JSON is large, unstable and mostly useless after normalization. It is not committed.
3. **Every update is scoped to a source-market block.** A Nintendo failure must not discard Xbox state. A partial Xbox fallback must not retire 902 previously known products.
4. **Partial success is durable.** State is written after each completed block, and the cache is saved even if a later block fails.
5. **Coverage is explicit.** Every merge knows whether it saw a full market snapshot, a bounded sample, one page, or a degraded fallback. Absence retirement only happens after reliable full coverage.
6. **The public site is generic.** User libraries, hidden items and preferences never enter GitHub, Actions, Pages output or server-side data. They stay in the reader's browser unless the reader exports them.
7. **No endless growth.** This is a current-deals dashboard, not a price-history archive. Keep enough lifecycle data to detect flapping and avoid re-ingesting noise, not permanent observations.
8. **Source order is provenance, not editorial judgement.** Storefront ordering is retained as `sourceRank`; the site labels its ordering methods transparently.

## Data layers

```text
first-party endpoints
        │
        ▼
source adapters             scripts/sources/*
        │  validate + normalize immediately
        ▼
normalized cache            cache/  (lives on cache-data branch)
        │  merge/lifecycle/rules
        ├─ market state       cache/markets/*
        └─ reference catalogs cache/catalogs/*
        ▼
publish artifacts           dist/data/*
        │  static build, no network
        ▼
static route shells           dist/index.html + route/assets
        │  client hydration, no network collection
        ▼
reader-owned state            IndexedDB/localStorage/imported file/CDP injection
```

There is no server-side user state. GitHub Pages is just static file hosting.

## Canonical model

All monetary values are integer minor units. For GBP, minor units are pence. Display strings may be retained for provenance, but sorting, comparison and discount calculation use integers.

### Source-market

A source-market is the operational unit of collection.

```json
{
  "schemaVersion": 1,
  "id": "nintendo:gb",
  "source": "nintendo",
  "region": "GB",
  "adapter": "nintendo-solr",
  "kind": "digital-storefront",
  "enabled": true,
  "homepage": "https://www.nintendo.com/en-gb/Search/Search-299117.html?f=147394-5-82-6955"
}
```

Future examples: `xbox:gb`, `playstation:gb`, `google-play:gb`, `steam:gb`, `smyths:gb`, `cex:gb`.

### Deal item

One item is a sellable product/catalogue entry, not necessarily one price. Xbox in particular can expose several SKU availabilities for one product.

```json
{
  "schemaVersion": 1,
  "key": "playstation:gb:EP0001-CUSA00000_00-EXAMPLE",
  "source": "playstation",
  "region": "GB",
  "sourceId": "EP0001-CUSA00000_00-EXAMPLE",
  "contentKind": "game",
  "title": "Example Game",
  "subtitle": "Complete Edition",
  "titleKey": "example game",
  "baseTitleKey": "example game",
  "publisher": "Example Publisher",
  "developer": "Example Developer",
  "url": "https://store.playstation.com/en-gb/product/EP0001-CUSA00000_00-EXAMPLE",
  "image": "https://image.api.playstation.com/...",
  "platforms": ["PS5"],
  "genres": [],
  "sourceRank": 12,
  "offers": [
    {
      "offerKey": "primary",
      "label": "Standard offer",
      "offerKind": "sale",
      "platforms": ["PS5"],
      "price": {
        "currency": "GBP",
        "currentMinor": 799,
        "originalMinor": 7999,
        "discountPercent": 90,
        "startsAt": null,
        "endsAt": null,
        "rawCurrent": "£7.99",
        "rawOriginal": "£79.99",
        "discountBasis": null,
        "priceType": "sale"
      },
      "availability": {
        "status": "available",
        "stock": null,
        "fulfilment": ["download"]
      },
      "conditions": []
    }
  ],
  "primaryOfferKey": "primary",
  "lifecycle": {
    "state": "active",
    "firstSeenAt": "2026-12-10T04:00:00.000Z",
    "lastSeenAt": "2026-12-10T04:00:00.000Z",
    "lastChangedAt": "2026-12-10T04:00:00.000Z",
    "lastChangedBasis": "first-seen",
    "absenceCount": 0,
    "seenRuns": 1
  },
  "sourceFlags": {
    "categoryRow": true,
    "actualDiscount": true,
    "subscriptionIncluded": false,
    "partialCoverage": false
  },
  "checksum": "stable-content-hash"
}
```

Required fields are deliberately small. Adapter-specific data belongs in `sourceMeta` only when it is needed for matching, debugging or future features; otherwise it is dropped.

`originalMinor` may be null for an observed price drop when the storefront verifies the exact current price but does not expose an original/reference price. In that case `discountPercent` must not be presented as exact local-market truth. `discountBasis` identifies the evidence (for example `playstoresales-usd-price-pair`) and `priceType` distinguishes `price-drop` from a normal first-party `sale`. `price.upstream` may carry clearly labelled foreign-currency reference amounts such as PlayStoreSales USD sale/regular minor units; those are evidence fields, never local-currency display prices. Rows without enough reduction evidence are not deals merely because they have a current price.

### Offer kinds

Initial values:

| `offerKind` | Meaning |
| --- | --- |
| `sale` | ordinary temporary markdown with first-party original/reference price evidence |
| `price-drop` | observed current-price reduction where the storefront does not expose a local original/reference price |
| `free` | currently free or free-to-own |
| `subscription-included` | included through PS Plus/Game Pass/etc., not an ordinary purchase discount |
| `bundle` | multiple products sold as one SKU |
| `multibuy` | conditional offer such as two for £25 |
| `clearance` | stock-clearance retail offer |
| `used` | pre-owned item |
| `unknown` | source shape does not establish the kind |

Retail sources also need `condition`, `stock`, `fulfilment`, and `conditions`; those are present in the model from the start rather than retrofitted.

### Lifecycle states

| State | Meaning |
| --- | --- |
| `active` | seen in a reliable current snapshot and currently discounted |
| `missing` | absent from one or more reliable full snapshots, retained during a grace window |
| `expired` | known end time has passed or source explicitly marks it ended |
| `retired` | no longer publishable; retained in cache temporarily for matching/debugging if useful |

Retirement rule:

- after a `full` coverage snapshot, increment `absenceCount` for active items not present;
- after a partial snapshot, do not increment absence for items outside that coverage;
- publish `missing` items only when they are inside a short grace window and clearly labelled/styled as possibly ended, or omit them entirely depending on publish policy;
- retire after two consecutive full-snapshot absences or when expiry is known to have passed.

This prevents one bad response or one truncated page from wiping a market.

`lastChangedAt` is the deal-event timestamp used by the reader-facing Last update/Recently changed ordering. It is set only when an item is first ingested as publishable sale data, when a missing/expired/retired item becomes publishable again, or when the primary current price drops below the previously cached primary current price. It is not a freshness timestamp and it is not driven by the semantic-content checksum: routinely verifying that the same sale is still present updates `lastSeenAt` only. Price rises, sale-end edits, title/URL/platform/offer-label changes, request/verification bookkeeping such as `priceCheckedAt`, discovery-channel provenance, rating counts, image/CDN drift and storefront ordering must not advance `lastChangedAt`. `lastChangedBasis` records whether the date came from `first-seen`, `reactivated`, `price-drop` or `legacy-inferred`. Publish treats rows without a basis as legacy rows and projects their date from `priceObservation.lowestFirstSeenAt`/`firstSeenAt` instead of trusting checksum-polluted `lastChangedAt`.

### Lowest-observed price signal

The cache is not a price-history archive, but a single compact observation scalar per item is cheap and materially improves deal quality. Merge derives `sourceMeta.priceObservation` from the primary offer:

- `lowestObservedMinor` — lowest primary price seen by this cache;
- `lowestFirstSeenAt` / `lowestLastSeenAt` — observation-window timestamps;
- `previousLowestObservedMinor` — prior low when a new low appears;
- `signal` — `first-observed`, `new-low`, `matches-low` or `above-low`.

This is intentionally not a timeseries and intentionally not described as a universal all-time-low. It means "lowest observed since this dashboard's cache began tracking the item". The checksum excludes the observation block so routine re-observation does not count as content change; actual price changes still alter the item checksum through the offer.

## Cache layout

The live cache is machine state and is ignored on `main`. It is restored from and saved to the `cache-data` branch.

```text
cache/
  manifest.json
  run-state.json
  run-log.json
  last-run.json
  source-status.json
  validation.json
  markets/
    google-play-gb/
      manifest.json
      items.00.json
      items.01.json
      ...
    xbox-gb/
      manifest.json
      items.00.json
      ...
    playstation-gb/
      manifest.json
      items.00.json
      ...
    nintendo-gb/
      manifest.json
      items.00.json
      ...
  sweeps/
    steam-gb.json             resumable in-progress sweep rows/cursor
  catalogs/
    xbox/
      manifest.json
      items.00.json
      ...
    playstation/
      manifest.json
      items.00.json
      ...
    nintendo/
      manifest.json
      items.00.json
      ...
```

### Why sharded files

A monolithic `deals-cache.json` would become the same kind of multi-megabyte rolling blob the news project has to work around. Sharding by stable item key gives several operational benefits:

- individual files stay far below GitHub's file-size block;
- corruption or schema migration can be scoped to one shard;
- validation can report shard-level sizes and item counts;
- future markets can increase shard count without changing the canonical model;
- the collector can load/write only shards touched by a source-market merge.

Initial shard count can be small, for example 16 per market. The shard is derived from a stable hash of `item.key`, never from ordering. Shard filenames and counts live in the market manifest.

### Reference catalogues are not deal state

Store catalogues change slowly compared with prices. They are therefore a separate cache dimension rather than a reason to refetch full product-detail documents for every item on every run.

Current reference catalogues are derived from `Ephellon/game-store-catalog` for Xbox, PlayStation and Nintendo. The importer keeps only:

- storefront ID;
- title and normalized title key;
- store URL;
- image URL;
- platform labels;
- broad content type/rating when present.

It intentionally drops upstream prices. The upstream snapshot is US-centric and not updated often enough to be price evidence, but IDs/titles/platforms/images are useful reference facts. Images are presentation thumbnails only. The complete Steam snapshot is not mirrored at present: it is very large, and local Steam library evidence normally already contains exact app IDs. Steam lookups should be small as-needed queries rather than a bulk mirror.

These catalogues support four limited jobs:

1. resolving title-only library rows to candidate IDs;
2. showing a user that a searched game exists even when it is not in current sale data;
3. giving a user-controlled local agent an exact product ID for a small detail or review lookup;
4. providing compact thumbnail fallback URLs through the presentation digest; published catalogue payloads omit duplicate image URLs because the digest is the image distribution layer.

They do not fill in live sale expiry, do not prove ownership, and do not replace marketplace detail ingestion for a newly discovered sale item.

### `cache/manifest.json`

Top-level machine index:

```json
{
  "schemaVersion": 1,
  "generatedAt": "2026-12-10T04:00:00.000Z",
  "cacheFormat": "deals-cache/1",
  "markets": {
    "nintendo:gb": {
      "path": "markets/nintendo-gb",
      "itemCount": 3022,
      "activeCount": 3022,
      "shardCount": 16,
      "lastSuccessAt": "2026-12-10T04:00:00.000Z",
      "contentHash": "..."
    }
  }
}
```

### Market manifest

```json
{
  "schemaVersion": 1,
  "market": "nintendo:gb",
  "source": "nintendo",
  "region": "GB",
  "itemCount": 3022,
  "activeCount": 3022,
  "shards": [
    { "file": "items.00.json", "items": 189, "bytes": 81234, "sha256": "..." }
  ],
  "coverage": {
    "mode": "full",
    "complete": true,
    "expectedRows": 3022,
    "fetchedRows": 3022,
    "pagesFetched": 7,
    "lastFullSweepAt": "2026-12-10T04:00:00.000Z"
  },
  "adapter": {
    "name": "nintendo-solr",
    "version": 1,
    "queryHash": "..."
  }
}
```

### `run-state.json`

This is scheduler memory. It is small and human-readable.

```json
{
  "schemaVersion": 1,
  "date": "2026-12-10",
  "runCount": 12,
  "sources": {
    "playstation:gb": {
      "lastPlannedAt": "2026-12-10T04:00:00.000Z",
      "lastAttemptAt": "2026-12-10T04:00:00.000Z",
      "lastSuccessAt": "2026-12-10T04:00:00.000Z",
      "consecutiveFailures": 0,
      "backoffUntil": null,
      "lastCoverageMode": "full",
      "lastAdapterVersion": 1,
      "lastContentHash": "...",
      "runsSinceFull": 0
    }
  }
}
```

### `run-log.json` and `last-run.json`

A capped ring of recent operational entries, not an audit database. Entries record what a block did and why. Current entries are explicitly typed: compact `kind:"block"` entries for source blocks and compact `kind:"run"` summaries for whole pipeline invocations. HTTP evidence is summarized as status counts plus rate-limit/bot-filter/network-error flags rather than raw response bodies.

`last-run.json` is the detailed current-run diagnostic document. It contains planner decisions and skips, merge counts, warnings, validation outcome, per-block HTTP status counts, recent sanitized request events, duration, inputs and fatal-error detail when applicable. It is overwritten each run; `run-log.json` is the compact rolling history.

```json
[
  {
    "timestamp": "2026-12-10T04:00:00.000Z",
    "runId": "github:123456789",
    "block": "playstation:gb:snapshot",
    "status": "success",
    "coverage": "full",
    "rowsRead": 1705,
    "itemsAccepted": 1688,
    "itemsUnchanged": 1600,
    "itemsChanged": 88,
    "itemsRetired": 12,
    "bytesRead": 3500000,
    "durationMs": 8300,
    "warnings": ["42 category rows were not actual discounts"]
  }
]
```

Keep perhaps 100 entries. Operational debugging does not require unbounded logs inside git.

## Update blocks

The planner emits blocks. Each block has one responsibility, one source-market and one explicit budget.

```json
{
  "id": "xbox:gb:discover-detail",
  "market": "xbox:gb",
  "operation": "discover-detail",
  "reason": "ttl-expired",
  "budget": {
    "maxRequests": 30,
    "maxItems": 1000,
    "maxDurationMs": 120000
  },
  "cursor": null
}
```

### Block types

| Operation | Used for | Notes |
| --- | --- | --- |
| `snapshot` | Nintendo Solr, PlayStation All Deals | Fetch current pages and merge against existing shard state |
| `discover-detail` | Xbox | Discover IDs, then batch detail requests |
| `sample` | Steam, possible retail catalogues | Explicitly partial; never used for absence retirement |
| `detail-refresh` | Google expiry enrichment, future metadata refresh | Small bounded set chosen by expiry/staleness |
| `repair` | Validation-driven re-read of one shard or item set | Manual/diagnostic initially |

Some storefronts only expose a full current list rather than a delta feed. That is still a block-scoped update: PlayStation's two large pages update only `playstation:gb`; they do not trigger any re-fetch or invalidation of Nintendo, Xbox or Google Play. Normalized item identity and checksums preserve first-seen/change lifecycle even when the source representation is a full snapshot.

### Scheduler policy

Source definitions live in checked-in configuration, not hardcoded workflow YAML:

```json
{
  "id": "playstation:gb",
  "adapter": "playstation-graphql",
  "enabled": true,
  "ttlMinutes": 360,
  "priority": 80,
  "maxRequestsPerRun": 4,
  "fullSweepEveryRuns": 1
}
```

Planning rules:

1. `workflow_dispatch` with `source=xbox:gb` limits planning to that market only; it does not make a fresh or backed-off market eligible.
2. Missing/corrupt cache means the block is due immediately.
3. An unfinished resumable cursor is due before ordinary TTL expiry because abandoning those rows would waste successful earlier fetches.
4. The adapter semantic version in `scripts/sources/adapter-versions.js` is compared with the version recorded in run-state or the existing market manifest. A difference makes the block due as `adapter-version-changed`. This lets parser/normalization corrections invalidate logically stale output without creating a force bypass. Adapter versions are not data versions; increment them only when adapter extraction/normalization semantics change. Only successful or partial results advance the recorded version, so a failed first run cannot suppress the correction.
5. A block is due when `now - lastSuccessAt >= ttlMinutes`.
6. Failures back off exponentially: 15 minutes, 1 hour, 4 hours, capped at 12 hours. Successful completion resets the count. Explicit adapter cooldowns for rate-limit/bot-filter responses can extend this.
7. Partial coverage modes can refresh their own bounded slice, but a full sweep is required before absence retirement.
8. Expensive/low-value blocks can be round-robin rather than every run. Steam is the first example because its long tail is huge and the user values it less.
9. Push-triggered runs do not ingest at all; they restore existing cache and publish it. This mirrors the news site and prevents code pushes from causing endpoint traffic.
10. There is no force/full scheduler bypass. If cache state is wrong, repair the state explicitly; do not refetch blindly and discard the value of earlier successful responses.

A sensible initial schedule is three or four runs per day at odd minutes. Exact times should be chosen around maintenance convenience rather than pretending these storefronts publish on a fixed clock.

## Merge algorithm

For each completed block:

1. Validate response shape before normalization.
2. Normalize records into canonical items/offers.
3. Reject or quarantine rows that fail required-field validation.
4. Compute a stable checksum over meaningful normalized deal content, excluding lifecycle counters and volatile request metadata.
5. Load only the target market's touched shards.
6. For each incoming item:
   - if absent, insert with `firstSeenAt=lastSeenAt=now`;
   - replace the stored content while preserving `firstSeenAt`;
   - update `lastSeenAt` and `seenRuns` for every observed item;
   - advance `lastChangedAt` only for first insertion, reactivation from missing/expired/retired state, or a primary-current-price drop;
   - preserve `lastChangedAt` for checksum-only content edits, price rises and routine verification;
   - clear `absenceCount` because it was observed.
7. Apply absence retirement only when `coverage.complete === true`.
8. Write touched shard files atomically (`.tmp` then rename).
9. Update the market manifest and source status.
10. Update `run-state` immediately before moving to the next block.

Checksums are semantic deal hashes, not whole-row hashes. They include identity, title/subtitle, URL, platforms, offer kind/labels/platforms, price values/dates/evidence basis, availability, sale conditions and content kind. They exclude volatile request metadata (`priceCheckedAt`/`fetchedAt`-style bookkeeping), lifecycle, storefront ordering, discovery-channel provenance, ratings/review counts, images/CDN drift and the lowest-observed-price scalar. They are content-sync/operational hashes only; they must not be used as the reader-facing deal-event detector. When a checksum projection changes, compare the existing and incoming rows through the new projection rather than treating every stored legacy checksum as a same-day mass change.

## Failure semantics

Failure handling is part of the data model, not an afterthought.

| Outcome | Effect on cache |
| --- | --- |
| Block succeeds with full coverage | Merge and allow absence retirement |
| Block succeeds with partial coverage | Merge covered records only; no absence retirement outside coverage |
| Discovery succeeds but detail batch partially fails | Merge successful detail batches; mark market degraded; retain previous records for failed IDs |
| HTTP 403/429 | Stop or avoid retrying that endpoint in-run; merge only rows already explicitly marked partial-safe; cooldown/backoff; previous shard remains publishable |
| Shape drift | No merge for affected rows; validation records exact missing paths |
| Zero rows from a normally non-empty source | Treat as suspect unless source explicitly supports empty-sale state; do not wipe previous shard |
| Timeout mid-block | Market shards are not partially written by the adapter; resumable sweep progress under `cache/sweeps/` survives where applicable |

`source-status.json` is published in summarized form so the dashboard can show when a market is stale or degraded. This is preferable to silently presenting old data as current.

## Publish artifacts

Build output is static and cache-derived. Current layout:

```text
dist/
  index.html                         Deals route
  library/
    index.html                       browser-local owned-library route
  settings/
    index.html                       import/export/data-management route
  assets/
    app.js
    market-data.js
    library-view.js
    view.js
    style.css
    fonts/
      *.woff2
      *-OFL.txt
  data/
    manifest.json                    small fresh discovery file
    thumbnails.<hash>.json
    google-play.<hash>.json
    xbox.<hash>.json
    playstation.<hash>.json
    nintendo.<hash>.json
    steam.<hash>.json
    catalog/
      xbox.<hash>.json
      playstation.<hash>.json
      nintendo.<hash>.json
  ownership.schema.json
  agent-instructions.md              concise router
  agent/
    index.json                       machine-readable agent-resource graph
    library-import.md
    browser-api.md
    browser-cdp.md
    matching.md
    catalogue-lookups.md
    xbox-review-lookup.md
    local-agent/
      index.json
      *.mjs.txt
      guides/*.md
  sitemap.xml
  robots.txt
  og/
    index.jpg
    library.jpg
    settings.jpg
```

### Metadata and OpenGraph cards

HTML pages carry canonical URLs, author/description metadata, OpenGraph/Twitter card tags and small JSON-LD documents. `og/index.jpg`, `og/library.jpg` and `og/settings.jpg` are deterministic 1200×630 JPEG cards rendered at build time with `sharp`; they use stable site positioning rather than volatile deal counts/prices because social platforms cache cards aggressively. Validation requires both metadata tags and substantive JPEG outputs.

### `index.html`

The root Deals page is a lightweight application shell inside the HTML:

- generic explanatory content and real filter controls;
- one explicit loading state while the manifest-addressed market payloads download;
- a clear noscript explanation;
- no pre-rendered deal cards.

Pre-rendered deal rows are deliberately omitted. They trigger avoidable thumbnail downloads and are then replaced after hydration anyway, so they cost bandwidth and produce a misleading intermediate view rather than improving first use. The old derived featured payload is omitted for the same reason: clients and machine consumers can derive ordering or highlights from the canonical market payloads without downloading duplicate data. Source status, import/export, schema/provenance and data accounting live on `/settings/`; `/library/` is the browser-local owned-game browser.

### `data/manifest.json`

```json
{
  "schemaVersion": 1,
  "generatedAt": "2026-12-10T04:00:00.000Z",
  "markets": [
    {
      "market": "nintendo:gb",
      "source": "nintendo",
      "region": "GB",
      "file": "data/nintendo.34bc354dd8d32001.json",
      "count": 3022,
      "bytes": 4200000,
      "sha256": "...",
      "updatedAt": "2026-12-10T04:00:00.000Z",
      "coverage": { "mode": "full", "complete": true },
      "degraded": false
    }
  ],
  "catalogs": [
    {
      "catalog": "nintendo",
      "file": "data/catalog/nintendo.34bc354dd8d32001.json",
      "count": 13150,
      "bytes": 3310000,
      "sha256": "..."
    }
  ],
  "thumbnails": {
    "file": "data/thumbnails.37d20099ed5155eb.json",
    "count": 8972,
    "bytes": 1012840,
    "sha256": "..."
  }
}
```

The manifest is the small mutable discovery document. Clients must resolve market, catalogue and thumbnail payload filenames through it rather than hard-coding data filenames.

### Market data files

Market files are compact publish records, not the entire cache lifecycle. They include fields needed for display/filter/matching:

```json
{
  "schemaVersion": 1,
  "source": "nintendo",
  "region": "GB",
  "items": [
    {
      "key": "nintendo:gb:70070000032229",
      "id": "70070000032229",
      "title": "AAA Games Ultimate Collection",
      "titleKey": "aaa games ultimate collection",
      "url": "https://www.nintendo.com/en-gb/Games/...",
      "image": "https://www.nintendo.com/eu/media/images/...",
      "platforms": ["Nintendo Switch"],
      "kind": "game",
      "price": {
        "currency": "GBP",
        "current": 175,
        "original": 7199,
        "discount": 97.6,
        "endsAt": null
      },
      "rank": 0
    }
  ]
}
```

Large payload files deliberately omit volatile build timestamps. Their canonical JSON bytes are hashed into the filename, so an unchanged dataset keeps the same URL and a substantively changed dataset naturally cache-busts. Volatile generation metadata belongs in `manifest.json`, not in the content-addressed payload.

Cache-only lifecycle and adapter diagnostics do not belong in the boot payload. Published `kind` is a display/filter classification, not a complete product taxonomy: storefront metadata is used where reliable, with conservative explicit DLC/add-on/pass title phrases as a fallback because several feeds either omit kind data or use inconsistent product-type labels. The client hides `kind:"dlc"` rows by default as noise reduction; users can show them, and unknown/ambiguous rows remain `game` rather than being guessed away.

### Route-aware loading

The shell uses one stable external stylesheet and self-hosted variable fonts. Route modules are dynamically imported only when their controls exist:

- `/` keeps one lightweight loading state visible, then fetches the manifest and active market payloads needed for full filtering; it lazily fetches the thumbnail digest only when visible rows lack direct storefront images;
- `/library/` reads only browser-owned state plus the thumbnail digest; it does not download market or catalogue payloads;
- `/settings/` lazily initialises aggregate data accounting when the panel approaches view; market payloads are needed there only for matching-effect statistics;
- reference catalogues load only for substantive catalogue searches or explicit agent lookups, never during initial boot;
- future retail datasets can be added as manifest entries without changing route boot code.

The thumbnail digest is presentation data only. It interns repeated endpoint URL prefixes and indexes exact storefront IDs plus the existing conservative ownership title keys so a row can reuse an available image from another storefront variant. Rows are collected from observed market items and enabled reference catalogues; exact-store evidence is preferred before cross-store title fallback. Cross-store thumbnails are presentation data, not ownership, deduplication, availability or sale evidence.

This structure also lets one market update without changing unrelated market artifact files.

## Reader-owned library state

The served application is generic. Ownership/preference state is client-side only and has a versioned import format.

Canonical file shape:

```json
{
  "schema": "bobdavies.deals/library/v1",
  "generatedAt": "2026-12-10T04:00:00.000Z",
  "agent": {
    "name": "user-agent-generated-export",
    "version": "1"
  },
  "items": [
    {
      "store": "steam",
      "id": "1091500",
      "title": "Cyberpunk 2077",
      "state": "owned",
      "source": "steamapps"
    },
    {
      "store": "xbox",
      "id": "BX3M8L83BBRW",
      "title": "Cyberpunk 2077",
      "state": "owned",
      "source": "xbox-local"
    }
  ],
  "preferences": [
    {
      "store": "nintendo",
      "title": "Metroid Prime 4",
      "state": "watch"
    }
  ]
}
```

Supported item states should be explicit:

| State | Effect |
| --- | --- |
| `owned` | item is in the user's library |
| `subscription` | available through a subscription the user has |
| `wishlist` | user wants deal visibility, not ownership suppression |
| `ignored` | user does not want to see the item |
| `watch` | user wants highlighting even if not owned |

Import matching precedence:

1. exact `store` + `id`;
2. exact `store` + normalized title;
3. cross-store normalized title only as a lower-confidence match, and never silently suppressing unless the user chooses that behaviour;
4. alias/subtitle-aware matching for editions, with confidence exposed in the UI.

The importer should accept the canonical JSON plus forgiving agent-friendly inputs: CSV with `store,id,title,state`, newline text such as `steam:1091500:Cyberpunk 2077`, and simple arrays of title/store objects. Forgiving inputs are normalized into the canonical shape in the browser so the user can inspect/export the result.

### CDP interface

The page exposes a stable global API for agent-driven state operations:

```js
await window.dealsAgent.importState(objectOrText, { source: 'cdp', merge: true })
await window.dealsAgent.exportState()
await window.dealsAgent.exportBundle()
await window.dealsAgent.dataStats()
await window.dealsAgent.setDealState('steam:gb:1091500', 'owned')
```

`window.dealsLibrary` remains a narrower compatibility API. A CDP client can use `Runtime.evaluate` on the already open Deals tab. This avoids brittle DOM automation and does not require the user to click hundreds of ownership toggles. The exact CDP recipe belongs in the public agent instructions page; it must not include any credentials or account cookies.

## GitHub Pages/Actions/cache constraints

Relevant GitHub limits and design budgets:

| Constraint | GitHub limit/recommendation | Design budget |
| --- | ---: | ---: |
| Published Pages site | 1 GB maximum | under 50 MB initially, fail validation at 250 MB |
| Pages deployment time | 10 minutes | build under 2 minutes |
| Pages bandwidth | 100 GB/month soft | split/lazy data; compact JSON |
| Git file size | files over 100 MiB blocked; warning over 50 MiB | individual cache/publish JSON under 5 MiB normally, hard validation at 25 MiB |
| Repository size | ideally under 1 GB; 5 GB strongly recommended ceiling | live cache target under 100 MB |
| Directory width | 3,000 entries recommended | fixed shard fanout, no per-item files |
| Artifact retention | configurable | 1 day for Pages artifact |

The cache branch is force-reset to one commit by the workflow, following the news project's pattern. This prevents unlimited cache history accumulation. It is acceptable there because `cache-data` is machine state; `main` history is never rewritten. Raw payloads are excluded so the branch remains compact.

### Workflow shape

The deployment workflow should be one pipeline with cache save before final Pages deployment:

1. checkout `main`;
2. setup Node and install dependencies;
3. restore `cache/` from `origin/cache-data` if that branch exists, logging restore failure rather than hiding it;
4. for schedule/manual runs, plan and execute due ingest blocks;
5. validate cache and publish input;
6. build `dist/` from cache;
7. validate output size, links, schema, route shells and loading states;
8. upload Pages artifact;
9. save `cache/` back to the one-commit `cache-data` branch even when ingestion partially failed;
10. deploy Pages.

Push-triggered runs skip step 4. They exist to deploy code/template changes against existing data.

GitHub Pages currently serves unchanged URLs with `Cache-Control: max-age=600`. The cache contract therefore splits discovery from payloads: `data/manifest.json` is small and fetched with `cache: 'no-cache'`, forcing revalidation rather than rendering a prior deployment for up to ten minutes. Manifest-listed market/catalogue/thumbnail payloads are content-addressed and use ordinary browser caching. Unchanged bytes keep their filename and may be reused; changed bytes produce a new filename, so no manual query-string cache-busting or large-file revalidation is needed. Stable CSS/font shell assets also use ordinary browser caching.

## Validation

Validation is a pipeline stage with executable checks, not a vague intention.

### Source validation

- required top-level response keys exist;
- rows have expected ID/title/price paths;
- currencies match requested region;
- numeric conversion succeeds;
- duplicate IDs are detected;
- category rows are separated from actual discounts;
- zero-row and count-collapse anomalies are flagged;
- page counts do not exceed configured budgets.

### Cache validation

- schema versions are known;
- item keys are unique and route to the expected shard;
- lifecycle timestamps are valid;
- `activeCount` matches publishable records;
- shard size budget is respected;
- stale sources are labelled rather than silently hidden.

### Publish validation

- root HTML contains the Deals shell and loading state without pre-rendered interactive deal cards;
- no user-library data is present in HTML or data files;
- all manifest targets exist;
- JSON parses and matches schema;
- output size stays within budget;
- no raw storefront payload blobs or cache internals are copied into `dist`.

## Testing strategy

1. Small golden fixtures for each adapter, committed under `test/fixtures/` rather than multi-megabyte raw pages.
2. Normalizer tests verify exact canonical output for representative rows: ordinary sale, subscription-included, free, multi-SKU, missing expiry and malformed price.
3. Merge tests verify first-seen preservation, changed-price updates, partial coverage and full-sweep retirement.
4. Planner tests verify TTL, backoff, manual source selection and push-event no-ingest behaviour.
5. Build tests run entirely offline against fixture cache.
6. Live endpoint smoke tests are manual/diagnostic, not part of the normal test path; internal storefront contracts can fail for reasons outside the project's control.

## Implementation order

The engineering order matters:

1. cache primitives: atomic JSON IO, stable hashing, shard routing, schema validation;
2. source registry and block planner;
3. one strong adapter end-to-end (Nintendo is the cleanest current source);
4. merge/lifecycle and publish artifact generation;
5. PlayStation adapter;
6. Xbox adapter with Reco-primary/HTML-fallback semantics;
7. Google Play parser;
8. library import/matching/CDP API;
9. optional Steam bounded adapter;
10. retail source research only after the infrastructure is proven.

This sequence avoids building a fragile all-source scraper first and then trying to retrofit persistence, coverage and failure semantics.
