# Local-agent and plugin ecosystem plan

This document records the intended extension model for Deals. Most source ideas remain plans rather than implemented ingestion; the local ownership collectors explicitly identified below are implemented as reference implementations.

The core principle is distributive: the public repository provides a smart static client, transparent data contracts and working server-side ingestion for a small number of generic sources. Personal, niche, account-linked, controversial or high-volume exploration belongs to the reader's own local agent and optional local fork/plugins. The shared server should not know what individual users care about.

## 1. Why this is not a normal plugin server

A single shared server that imports every user's wishes, accounts, searches and browsing behaviour would become exactly the kind of personal-data system this project is trying to avoid. Deals therefore separates three jobs:

1. **Public generic collection** — GitHub Actions collects a small set of public storefront deal feeds and publishes static JSON/HTML.
2. **Client-side personal interpretation** — the browser applies ownership, rejection, watch state, search subscriptions and preferences locally.
3. **User-directed local acquisition** — a reader's own IDE/browser agent can inspect user-approved evidence, run custom searches, maintain richer local state and write optional scripts/cron jobs for that reader.

A user may want deals for games, hardware, adult products, regulated goods, niche hobbies or anything else. That is their business. The shared project does not need telemetry or visibility into those interests in order to provide a useful client.

## 2. Extension categories

Future “plugins” are not all the same kind of thing. Use these categories before deciding where work belongs.

| Category | Runs where | Examples | Notes |
| --- | --- | --- | --- |
| `backend-source` | GitHub Actions | Humble Bundle, Fanatical, existing storefront adapters | Public, generic, currently-on-sale data; suitable only when endpoint shape, legality, pacing and value are clear |
| `reference-feed` | GitHub Actions or local cache refresh | r/gamebundles, public deal aggregators | Useful as discovery signals; must be labelled by evidence quality and filtered for noise |
| `local-agent-recipe` | reader-controlled agent | Amazon searches, retail sites, niche stores | Instructions/provenance for a local agent acting as the user, not shared-server ingestion |
| `user-session-recipe` | reader-controlled browser/CDP | storefront wishlists, account libraries, pages behind consent/login | User explicitly drives/authorizes evidence use; no cookies/tokens copied |
| `watchlist-import` | local agent or manual file | Steam/Xbox/PlayStation/Nintendo wishlists | Personal input state, not public deal data |
| `price-history-enrichment` | local agent | SteamDB, IsThereAnyDeal, PSprices price history where accessible | Enriches local wishlist/watch decisions; not needed by the shared server |
| `search-monitor` | local agent/script/cron | user-registered broad searches such as hardware, accessories or niche interests | User-defined queries remain local; results may be imported as local deal candidates |
| `fork-only-source` | user's fork | retail/store support useful to that user but not appropriate for upstream | Public repo should document patterns where possible without absorbing every niche demand |

The word “plugin” should therefore mean a modular source recipe/output adapter, not necessarily code executed by the shared GitHub Action.

## 3. What belongs in the shared backend

The shared backend is appropriate only when all of these are broadly true:

- the data is public and generic rather than user-specific;
- the source is mostly current-offer data rather than permanent history;
- the output is useful to many readers;
- collection volume is bounded and respectful;
- normalization can be tested;
- failure does not endanger existing cache state;
- the source does not require user credentials or personal context.

Good candidates for later backend work:

### Humble Bundle

Potentially valuable because bundles are time-limited, high-savings and game-focused. Needs provenance before implementation:

- identify public bundle listing/detail endpoints or stable embedded page data;
- distinguish games, books, software and mixed bundles;
- model tiered pricing and charity/pay-what-you-want mechanics explicitly;
- avoid treating every item in a bundle as individually discounted;
- retain bundle expiry and URL evidence.

### Fanatical

Similar to Humble, with bundles plus individual keys. Needs provenance for:

- bundle listing/detail data;
- tiered bundle contents;
- ordinary game-key discounts;
- region/currency behaviour;
- whether keys/platforms can be inferred reliably.

### itch.io bundles

Do not implement ordinary itch.io sale ingestion in the shared backend yet. itch is heterogeneous and many users' libraries are primarily free or bundle-acquired items, so the currently valuable layer is local ownership collection for cross-store suppression. When bundle ingestion is designed, evaluate itch bundles alongside Humble and Fanatical: bundle contents, tiering, cut-off times, project types and the difference between individual ownership and bundle ownership all need explicit modelling. That is a future backend-source/reference-feed decision, not part of the ownership collector.

### r/gamebundles

Potentially useful as a lightweight discovery proxy for bundle events across multiple stores, but it is user-generated and noisy. If used:

- treat posts as signals, not authoritative offers;
- extract/store only post title, URL, linked store URL, published time and rough merchant/platform hints;
- filter obvious non-game/non-bundle noise lightly;
- do not trust prices without merchant confirmation;
- consider it a `reference-feed`, not a primary source of truth.

### PSprices and DekuDeals

These are useful comparison/deal-discovery products, but they are third-party services rather than canonical storefronts. PSprices in particular has aggressive bot controls. Support should begin as provenance and optional plugin recipes, not assumption of shared-server crawling.

If a backend plugin is ever added, it needs:

- explicit endpoint/format provenance;
- low request volume;
- no CAPTCHA or bot-control bypassing;
- attribution/link-back semantics;
- failure behaviour that never damages first-party storefront cache state;
- clear labelling as third-party reference data.

## 4. What belongs to the reader's local agent

Anything user-specific, account-linked, preference-driven, niche, high-volume or potentially sensitive belongs locally. The public client can help by giving the agent structured instructions and canonical import formats.

### Storefront wishlists

Wishlists are personal state, not public data. Local agents may help import them from storefront pages/exports when the user asks. Likely future support:

- Steam wishlist;
- Xbox/Microsoft wishlist;
- PlayStation wishlist/collection;
- Nintendo wishlist;
- Google Play wishlist where accessible.

Wishlist entries should use `state: "wishlist"` or `state: "watch"` depending on user intent. They must not be treated as ownership or rejection.

### Account-library/ownership collectors

Ownership acquisition is user-session evidence, not shared-server ingestion. The public repository now carries standalone reference implementations under `scripts/local-agent/` for Steam, Xbox/Microsoft orders, PlayStation, Nintendo, GOG, Epic transaction history, itch.io purchases, Amazon Luna/Prime Gaming claims and TrueAchievements. The build exposes byte-for-byte text copies through `agent/local-agent/` so a reader's IDE/agent can inspect/copy them without the Deals browser client executing multi-site code.

These collectors share a strict execution model:

- run locally with Node.js against the user's existing localhost-CDP browser target;
- use already-open signed-in storefront/account pages and the page's own rendered state, controls or same-origin endpoints;
- never copy cookies/tokens/payment details or replay session-credentialed URLs outside the page;
- pace serial pagination and stop on bot/login/challenge failures;
- write personal output only to the user's selected private directory as raw/data/state/report artifacts;
- record private checkpoint metadata where the storefront exposes trustworthy ordering/date/ID evidence, then scan newest-first only until that checkpoint on later runs and merge additions/overlap into the prior baseline;
- keep `scanMode` distinct in validation: an incremental checkpoint scan is not fresh full-library evidence and must never retire absent rows;
- use full scans for mutable access/state surfaces or when no acquisition ordering exists, rather than inventing watermarks from activity, playtime, install state or alphabetical order;
- remain generic in the public repo: no operator account names, owned titles, personal counts or private paths.

GOG, Epic, itch.io and Amazon Luna/Prime Gaming are currently ownership/evidence-only integrations. Their exact IDs and claim/acquisition rows are useful for cross-store suppression even though the public Deals backend does not scan those storefronts for sales. If GOG or Epic becomes a deal source later, that is a separate backend-source evaluation with endpoint provenance, planner TTL/backoff, cache validation and region/currency tests; do not reuse a user-session ownership collector as public deal ingestion. itch belongs in the future bundle-source evaluation rather than ordinary sale scanning. Luna claims are acquisition evidence with access-persistence caveats, not a live entitlement ledger.

### Lowest-ever / historical price enrichment

The shared server is not a price-history archive. It stores only the compact lowest-observed scalar needed by the current dashboard. Long-term historical context is a local concern.

A local agent can enrich watch/wishlist entries by consulting public pages such as SteamDB, IsThereAnyDeal, PSprices or other price-history services, subject to their access controls and terms. The public project should document:

- where price history can usually be found;
- how to preserve source URL/access date/evidence type;
- how to mark stale or region-mismatched history;
- how to keep the resulting data in the reader's own local store.

Do not centralize every user's wishlist or every game's price history in this repository's GitHub Action.

### Broad search subscriptions

Users may care about things less precise than one product ID: hardware, accessories, replacement parts, niche items or general offer types. A future client-side search-subscription model could let users register local watches such as:

```json
{
  "schema": "bobdavies.deals/search-watch/v1",
  "items": [
    {
      "id": "local-example",
      "query": "wireless controller",
      "stores": ["amazon", "argos", "currys"],
      "maxPriceMinor": 3500,
      "state": "watch",
      "notes": "User-defined example only; not a shipped default"
    }
  ]
}
```

This shape is a design sketch, not a finalized schema. The shared server must not receive these subscriptions. A local agent can turn them into recurring searches, cron jobs or user-approved browser sessions and import matching candidates into the client.

### Retail and general-market sources

Possible later sources include Argos, Currys, Amazon, CEX, Cash Generator, Cash Converters, Target, Walmart and other region-specific retailers. They should not automatically become backend ingestion sources.

The preferred first step is CDP-based provenance exploration in a user-controlled browser:

1. use an existing user-approved tab where possible;
2. inspect HTML/text/structured data rather than screenshots;
3. do not spam pages or bypass CAPTCHAs;
4. document search URL patterns, embedded JSON, product-card shape, price fields, stock/condition/fulfilment fields, pagination, bot controls and regional caveats;
5. record the result as provenance notes;
6. decide whether the source is a shared backend candidate, a local-agent recipe or fork-only material.

Used-market sources need extra model fields: condition, stock variability, store collection versus delivery, warranty/returns, location dependence and rapid expiry. Do not flatten them into ordinary digital-key sales.

## 5. Client-side persistence direction

Current v1 personal state is deliberately small and lives in `localStorage` as JSON. That is enough for manual Own/Reject/Watch plus basic imports, but it is not the long-term ceiling.

The client can support richer data locally:

- watch/wishlist history;
- user-defined searches;
- local price observations;
- plugin outputs;
- evidence snapshots and confidence notes;
- imported/exported save bundles;
- multiple revisioned local datasets.

The right direction is IndexedDB or a durable browser database layer, not a server. A useful reference implementation exists in the neighbouring GUDgle/Gud.tools project:

- `src/platform/db.ts` in that project — SQLite WASM in a web worker, OPFS persistence through `opfs-sahpool`, asynchronous transport contract, fallback behaviour and explicit “no synchronous SQLite on the JS thread” invariant;
- `public/gud-db-worker.mjs` — worker boot/protocol example;
- `src/lib/podcasts/repository/ops/opml.ts` — disciplined import/export transformation boundary;
- `src/platform/export-file.ts` — browser download/export helper pattern.

That project is a design reference, not necessarily a dependency. Deals should choose the smallest persistence layer that preserves these properties:

1. durable local storage;
2. explicit schema versions;
3. exportable/importable user-owned save files;
4. no silent server synchronization;
5. migration that does not destroy old state;
6. IndexedDB/OPFS/browser-storage failure surfaced clearly;
7. personal data never included in generated static artifacts.

## 6. Proposed plugin manifest direction

No plugin runtime is implemented yet. If one is added, it should start as data/testable metadata rather than arbitrary code execution. Sketch:

```json
{
  "schema": "bobdavies.deals/plugin/v1",
  "id": "local-amazon-search-example",
  "version": 1,
  "kind": "local-agent-recipe",
  "execution": "local-agent",
  "userData": "stays-local",
  "schedule": "user-controlled",
  "inputs": ["search-watch/v1"],
  "outputs": ["deal-candidate/v1"],
  "capabilities": {
    "browserSession": "optional-user-approved",
    "network": "user-controlled",
    "writesSharedServer": false
  }
}
```

Important fields:

- `execution`: `github-action`, `static-client`, `local-agent`, `manual-import` or `fork-only`;
- `kind`: one of the extension categories above;
- `evidence`: what the output actually proves;
- `rateLimit`: machine-readable pacing expectation;
- `privacy`: what data is touched and what must never leave the machine;
- `outputSchema`: canonical item/offer/candidate shape;
- `failureMode`: preserve previous data, mark stale, or discard suspect output.

A plugin should never get implicit permission to read cookies, copy tokens or upload user data.

## 7. Output data boundary

The server-side canonical deal item remains current-offer focused and compressed by design. It should keep only enough long-term state to operate the dashboard:

- identity/title/platform/source metadata;
- current offer fields;
- lifecycle state;
- source coverage;
- one lowest-observed scalar;
- timestamps needed for freshness/change sorting.

The client may support richer extension records, but they should be distinguishable from server-verified current offers. A future `deal-candidate` record may need:

- source plugin/recipe ID;
- actor (`github-action`, `local-agent`, `manual`, `fork`);
- query or wishlist that produced it;
- product/store URL;
- observed price and currency;
- confidence/evidence type;
- first/last local observation timestamps;
- optional historical-low evidence;
- expiry or uncertainty notes;
- user-only annotations.

Candidates are not the same as verified backend deals. UI copy must preserve that distinction.

## 8. Safety, privacy and source-access rules

- Do not bypass CAPTCHAs, bot blocks, consent walls or login walls.
- If a page requires user action, stop and ask the user.
- Prefer HTML/text/embedded JSON extraction over screenshots.
- Pace requests and cache aggressively.
- Record provenance before writing adapters.
- Do not copy cookies, tokens, credentials, payment data or unrelated personal information.
- User-registered searches and wishlists stay local.
- Third-party aggregated data must be labelled as such.
- User-generated feeds such as Reddit are signals, not authoritative price evidence.
- The project does not need telemetry about what users choose to track.

## 9. Suggested implementation order

1. Keep current first-party backend ingestion stable and finish Steam's rolling sweep.
2. Add the future client persistence layer design before adding large local datasets.
3. Write provenance for Humble Bundle and Fanatical; implement only if their public data is sufficiently stable.
4. Investigate r/gamebundles as a lightweight `reference-feed` signal, with explicit filtering and evidence labels.
5. Document wishlist-import recipes for the major storefronts before building special UI around them.
6. Document local price-history enrichment paths for SteamDB/IsThereAnyDeal/PSprices rather than centralizing history.
7. Explore retail sites through CDP one at a time and write provenance notes; promote almost none of them to shared backend ingestion unless they prove generic, stable and valuable.
8. Define a minimal local plugin manifest/output schema only after the persistence boundary is clear.

## 10. Non-goals

- A shared database of user wishlists.
- A universal price-history archive.
- A server-side plugin for every store or interest.
- Bypassing retailer bot controls.
- User accounts, tracking or advertising.
- Treating user-generated deal posts as confirmed offers.
- Absorbing every possible retail source into upstream instead of letting users fork/extend locally.
