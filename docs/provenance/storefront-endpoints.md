# Storefront endpoint provenance

This document records what was actually probed while bootstrapping the project, what each endpoint returns, and which constraints affect a sustainable collector. It is provenance, not a promise that storefront internals will remain stable. These are first-party storefront backends rather than documented public APIs unless explicitly noted.

Observations are from 2026-12-10 unless otherwise stated. Requests were anonymous server-side requests from the local network, with no storefront account cookies.

## Queryability summary

| Market | Discovery source | Price detail source | Coverage observed | Main constraint | Status |
| --- | --- | --- | --- | --- | --- |
| Google Play games | First-party `gamesonsale` and dynamic `onsaleclustertest` HTML collections plus PlayStoreSales WooCommerce game-sale index as candidate/upstream price-drop discovery | Anonymous Google Play detail pages pinned to `hl=en_GB&gl=GB` | 102 combined candidates, 69 first-party markdowns and 32 observed PlayStoreSales price drops in the 2026-12-11 price-drop validation pass | PlayStoreSales prices are USD. Formal Google markdowns expose exact GBP original/current/expiry; price-drop rows expose only exact GBP current price, so their percentage is explicitly approximate upstream evidence. Detail pages are large, so verification must be cached and paced | Workable discover-detail source |
| Xbox | Emerald channel service behind `DYNAMICCHANNEL.GAMEDEALS`; Microsoft Reco endpoint also documented | `displaycatalog.mp.microsoft.com/v7.0/products` | 783 unique visible sale IDs against 902 reported `totalItems` | Reco hostname was DNS-blocked locally; discovery/count semantics are inconsistent; product details are batched and expensive | Workable with incremental detail refresh |
| PlayStation | `categoryGridRetrieve` persisted GraphQL category `803cee19-e5a1-4d59-a463-0b6b2701bf7c` | Same response | 1,705 rows in All Deals category | Requires anti-CSRF header; category includes non-discounted rows | Strong first-party source |
| Nintendo Switch/Switch 2 | Nintendo Europe Solr `searching.nintendo-europe.com/en/select` | Same response | 3,022 discounted game rows across systems | Legacy eShop API is dead; Solr fields are internal | Strong first-party source |
| Steam | Steam search results endpoint with `specials=1&category1=998` | Same HTML fragment; `featuredcategories` for a small featured set | about 11,005 game specials reported | Result is JSON wrapping HTML, not clean records; rapid paging hits HTTP 429 | Rolling resumable sweep |

## User-library evidence surfaces

The endpoints above are anonymous/public sale-discovery surfaces. User-owned-library acquisition is a separate problem and must not be converted into contextless server-side scraping. The operational recipes live beside the standalone collectors in `scripts/local-agent/guides/*.md` and are published through the machine layer under `agent/local-agent/guides/`; `AGENTS.md` records the non-negotiable evidence boundaries.

Validated browser-session surfaces:

- Xbox web access library: `https://play.xbox.com/library?tab=fullLibrary` — existing-session SPA/virtual grid. Collect All/Owned/Game Pass/EA Play/Ubisoft+/Games with Gold/Hidden catalog membership and rich React product metadata. It is a partial access surface, not the complete console entitlement view. GTA+ may appear only as subscription-product metadata, not as a visible filter.
- Microsoft account orders: `https://account.microsoft.com/billing/orders?period=SevenYears&type=All` — internal scroll container plus continuation XHRs; useful purchase/redemption evidence, limited to the seven-year web window.
- PlayStation purchased library: `https://library.playstation.com/recently-purchased/1` — 24-row native pages, React card props with `productId`, `titleId`, platform and membership.
- Nintendo transactions: `https://ec.nintendo.com/my/transactions/1` — ten rows per page, visible two-year window, React transaction fragments, no storefront product IDs. GraphQL URLs can carry `idToken` values and must not be copied or replayed.
- Steam account games: `https://steamcommunity.com/id/<vanity>/games?tab=all` — virtualized UI but full in-page games array with exact app IDs. Do not replay protobuf-shaped client endpoints outside the page.
- Google Play: Google Takeout limited to Google Play Store purchase history is the repeatable path; existing saved library/order HTML can be parsed offline when available.
- GOG library: `https://www.gog.com/en/account` — the Angular library's own `getFilteredProducts` endpoint exposes exact numeric product IDs in visible and hidden partitions.
- Epic transactions: `https://accounts.epicgames.com/account/transactions/purchases?productName=egs` — `ajaxGetOrderHistory` exposes Epic purchase/free-claim rows, often with exact `offerId`/`namespace`; transaction evidence is not a live entitlement ledger.
- itch.io purchases: `https://itch.io/my-purchases` — explicit HTML pagination exposes exact numeric `data-game_id` values for heterogeneous bought/claimed/gift projects. User-specific download tokens must be stripped in-page.
- Amazon Luna/Prime Gaming claims: `https://luna.amazon.co.uk/claims/my-collection` — a lean in-session `ClaimsContextQuery` exposes exact `amzn1.pg` claim/item/offer/game IDs and delivery-routing metadata. Claim evidence is not a live entitlement ledger and access persistence is not uniformly proven.
- TrueAchievements collection: `https://www.trueachievements.com/gamer/<gamertag>/gamecollection` — title-level ownership/access evidence through native AJAX pagination, not receipt proof and not a first-party entitlement source. Owned/Games with Gold labels can suppress as ownership; Game Pass/EA Play-style labels are access.

Common constraints: use the user's existing browser tab; serial pacing; capture network only as provenance; never persist cookies, authorization headers, bearer/id tokens or replayable session URLs; stop on 401/403/418/429, CAPTCHA/bot checks, unusual redirects or repeated network failure.

## Google Play

### Discovery endpoints

The collector combines a narrow first-party collection with a broader third-party candidate index.

```http
GET https://play.google.com/store/apps/collection/promotion_3002a18_gamesonsale?hl=en_GB&gl=GB
```

Observed collection response:

- HTTP 200, `text/html`, about 1.3 MB.
- Anonymous request; no Google cookies or account state.
- 8 `<div class="ULeU3b" role="listitem">` cards in the current pass; earlier probing saw 20.
- Unique `/store/apps/details?id={package}` links.
- No bot block observed.
- No pagination marker or working continuation was identified.

The response is not merely a shell. Cards are present in the HTML and can be extracted without executing JavaScript. It remains a small curated collection, not broad Play Store sale coverage.

A second first-party collection is currently available:

```http
GET https://play.google.com/store/apps/collection/promotion_3002a18_onsaleclustertest?hl=en_GB&gl=GB
```

The initial HTML exposes about 20 compact cards in a different markup shape. More importantly, its embedded data contains a dynamic `/store/apps/collection/cluster?gsr=...` URL. Following that URL with `hl=en_GB&gl=GB` exposed 50 compact rows in validation, of which 42 had explicit `Was £x, now reduced to £y` sale labels. No continuation token or next-page marker was found in the resolved cluster HTML. The `onsaleclustertest` name is experimental-looking and must be treated as unstable; failure degrades coverage but does not invalidate the other discovery surfaces.

Broader third-party candidate discovery uses the public WordPress/WooCommerce Store API behind `playstoresales.com/game-sales/`:

```http
GET https://playstoresales.com/wp-json/wc/store/v1/products/categories?per_page=100
GET https://playstoresales.com/wp-json/wc/store/v1/products?category=191&per_page=100&page=1&orderby=date&order=desc
```

Browser/CDP inspection showed the human page initially renders 15 cards and then loads subsequent cards with `mwsg_load_more_main_grid` AJAX posts. The WooCommerce Store API exposes the same catalogue more directly. In validation the `Android Game Sales` category was id `191` and reported 71, later 72, active game products. Each product is `type: "external"` and its `add_to_cart.url` is the real Google Play detail URL containing the package ID.

PlayStoreSales product prices are USD. They must never be reinterpreted as GBP prices, but clearly labelled USD sale/reference amounts may be retained or shown as upstream evidence. The regular/sale pair is direct upstream evidence that PlayStoreSales observed a price reduction for that exact package. Product pages also embed the site's own accumulated price history in inline `totej-price-history` Chart.js data (`labels` plus `totej_prices_array`) and a highest/lowest table; that is PlayStoreSales' own database, not a hidden Google Play endpoint. It can confirm recurring sale/price-drop behaviour, but it remains USD evidence.

Google Play distinguishes formal promotional markdowns from ordinary price changes. Some rows PlayStoreSales lists — including the Capcom rows inspected on 2026-12-11 — have an exact lower current GBP price and even developer description text such as “available at a discounted price until January 5!”, but Google Play exposes no original-price markdown array or `Was £x` purchase label. Those rows cannot supply an exact UK original price, discount percentage or expiry from first-party data. The adapter therefore publishes them as `priceType: "price-drop"` only when the exact package-bound GB detail page verifies availability/current price and the PlayStoreSales USD regular/sale pair verifies that the upstream row is a reduction. The percentage is labelled `discountBasis: "playstoresales-usd-price-pair"` and rendered with `≈`; it is filter/sort evidence, not a claim about a UK original price.

Example card data observed for `com.AlexeySuslin.RunicCurse`:

```html
<a class="Si6A0c Gy4nib" href="/store/apps/details?id=com.AlexeySuslin.RunicCurse">
...
<span class="sT93pb DdYX5 OnEJge ">Runic Curse</span>
...
<span class="W0agu">75% off</span>
<span class="sT93pb JUF8md ePXqnb">£4.79</span>
<span class="sT93pb w2kbF Q64Ric">£1.20</span>
```

Useful card fields:

| Field | Observed location |
| --- | --- |
| Package ID | `href="/store/apps/details?id=..."` |
| Title | `.sT93pb.DdYX5.OnEJge` text |
| Store category | nearby `.sT93pb.w2kbF` text before rating/price area |
| Rating | `aria-label="Rated 4.3 stars out of five stars"` and visible rating text |
| Discount percent | `.W0agu`, for example `75% off` |
| Original price | `.sT93pb.JUF8md`, for example `£4.79` |
| Sale price | `.sT93pb.w2kbF.Q64Ric`, for example `£1.20` |
| Image | `img.T75of` `src` / `srcset` |

### Details endpoint

```http
GET https://play.google.com/store/apps/details?id={PACKAGE_ID}&hl=en_GB&gl=GB
```

Observed anonymous responses include the verified purchase offer directly in HTML:

- HTTP 200, about 1.3 MB uncompressed per detail page.
- Purchase buttons include accessible labels such as `Was £2.29, now reduced to £0.34 Buy`.
- Free markdowns use labels such as `Was £1.39, now reduced to Install`, while the JSON-LD Offer price is `0` GBP.
- A nearby offer line contains text such as `85% off • Offer ends 22/12/2026, 23:59`.
- JSON-LD `SoftwareApplication` data exposes title, developer/author, application category, image, content rating, rating summary and current GBP offer price.
- `ds:5`/`AF_initDataCallback` blocks also contain the main purchase offer as micro-unit price arrays, for example current `340000` micros plus original `2290000` micros, discount metadata and expiry. These arrays are useful corroborating/fallback evidence, but the page also contains offers for related apps. Extraction must bind the price array to the exact package-specific offer URL (`id\u003d{PACKAGE_ID}`) and must not use the first sale/expiry found anywhere on the page.

Example validated GB markdown for `com.MarconiLoures.EarthlingsBeware`:

```text
Was £2.29, now reduced to £0.34 Buy
85% off • Offer ends 22/12/2026, 23:59
```

The `en-GB` date/time is interpreted in `Europe/London`, not naive UTC, so BST rows end at the correct instant.

A signed-in browser with Play Pass can display the Play Pass offer instead of the ordinary purchase markdown. For example, a detail page in the user's browser showed a struck price plus Install/free-with-Pass presentation even though the anonymous GB detail page exposed the actual ordinary sale (`£3.39 → £1.70`). Server-side anonymous detail fetches are therefore the safer verification surface for purchase-price deals; browser CDP is for inspection/provenance, not for replaying user account state.

The older extraction notes recorded these discount paths inside `ds:5[1][2]`:

```text
current price    57/0/0/0/0/1/0/0
original price   57/0/0/0/0/1/1/0
discount expiry  57/0/0/0/0/14/0/0
```

Prices in those arrays are micros. The implementation now extracts them with a bounded local pattern rather than evaluating JavaScript. The structured offer is preferred when it proves a markdown; the accessible purchase-button label remains fallback evidence when the structured array is absent or changed.

### Content boundaries

- `promotion_3002a18_gamesonsale` is a curated games collection, not broad coverage.
- PlayStoreSales is broader but is a third-party US-priced index. Its USD amounts are never final price truth for this UK dashboard; its exact package IDs and regular/sale reduction evidence are discovery/upstream price-drop evidence. Google Play's exact GB detail page remains the authority for the published UK current price.
- The Play Store Offers tab can be account-personalised; it is not part of this anonymous source.
- `hl` controls interface language; `gl` selects the storefront market. Earlier experiments without `gl` produced non-UK storefront prices, so both parameters must be pinned.
- Play Pass presentation in an authenticated browser can mask the ordinary purchase offer; do not use the user's account-personalized detail rendering as the price pipeline input.
- Not every PlayStoreSales row is a formal Google Play markdown in GB. Before the first-party cluster was added, 49 of 75 combined candidates verified as GBP markdowns, 25 did not show a GBP markdown, and one package returned HTTP 404. With the dynamic first-party cluster included, the first combined validation pass saw 94 candidates: 68 active formal markdown rows and 26 rows without a formal GB markdown/unavailable rows. Subsequent inspection showed why many of those supposed negatives appear on PlayStoreSales: they are observed price reductions rather than Google promotional markdowns, so Google exposes only the current price. The 2026-12-11 adapter validation saw 102 candidates and produced 101 active rows: 69 formal markdowns and 32 observed price drops; the remaining package was HTTP 404. These are point-in-time counts, not quotas or fixed expectations.
- Google detail pages are large. The collector therefore uses serial pacing, a request/duration budget, positive price TTL, earlier refresh near expiry, and a short-lived negative-verification cache for candidates with neither formal markdown nor usable upstream price-drop evidence.

### Provenance judgement

Use Google Play detail pages as the high-confidence GBP price source, with the first-party curated/resolved sale collections and PlayStoreSales product index acting as complementary discovery surfaces. Formal markdown rows are published only when the anonymous GB detail page verifies original/current GBP prices. Observed price-drop rows are published only when the GB detail page verifies the exact package's current price and PlayStoreSales supplies a positive regular-to-sale reduction for the same package; those rows have no invented UK original price or expiry and are visibly marked approximate. This is broader than the original eight-card collection without treating USD amounts as GBP or pretending Google exposes first-party markdown metadata that it does not expose.

## Xbox / Microsoft Store

### Documented first-party discovery endpoint

The extraction notes identified Microsoft's recommendation/list backend:

```http
GET https://reco-public.rec.mp.microsoft.com/channels/Reco/V8.0/Lists/Computed/Deal?market=GB&language=en-GB&itemTypes=Game&deviceFamily=Windows.Xbox&count=2000&skipItems=0
```

Local probe result:

```text
TypeError: fetch failed
cause: connect ECONNREFUSED 0.0.0.0:443
```

This is not evidence of a Microsoft bot block. The address resolved to `0.0.0.0` locally, which indicates local DNS/network filtering or a host-level block. `displaycatalog.mp.microsoft.com` did work from the same machine. The Reco endpoint remains the preferred discovery path, but the collector needs a fallback and must record this failure mode distinctly from an HTTP 403/429.

### HTML fallback discovery endpoint

```http
GET https://www.xbox.com/en-GB/promotions/sales/sales-and-specials
```

Observed response:

- HTTP 200, about 685 KB of HTML.
- No bot block observed with a plain Node fetch.
- Includes `window.__PRELOADED_STATE__` inside a script.
- The script continues after the state object with `window.env` and user-consent assignments, so extraction must use balanced-brace parsing from the assignment start rather than reading to `</script>` or stripping a semicolon.
- The JSON object was about 515 KB when extracted.

Relevant state path:

```text
content.channels.channelData[
  "BROWSE_CHANNELID=DYNAMICCHANNEL.GAMEDEALS_FILTERS="
].data
```

Observed contents:

```json
{
  "products": [
    { "productId": "9MX185VBDV0F" },
    { "productId": "9NNFX161JGRJ" },
    { "productId": "9NJ6F163VF8C" }
  ],
  "encodedCT": "eyJIYXNNb3JlIjp0cnVl...",
  "totalItems": 902
}
```

The initial state exposes the first 25 product IDs while reporting 902 total sale products. `encodedCT` decodes to continuation metadata with `HasMore`, `SkipCount`, `TotalCount`, and `PreviousPageProductIds`.

### Emerald channel continuation endpoint

Reverse-engineering the Xbox web client exposed the service that the preloaded sales-page state is hydrating from:

```http
POST https://emerald.xboxservices.com/xboxcomfd/browse?locale=en-GB
content-type: application/json
ms-cv: deals-static-collector.{run-specific-value}
x-ms-api-version: 1.1
origin: https://www.xbox.com
referer: https://www.xbox.com/
```

Request body:

```json
{
  "Filters": "",
  "ReturnFilters": true,
  "ChannelKeyToBeUsedInResponse": "BROWSE_CHANNELID=DYNAMICCHANNEL.GAMEDEALS_FILTERS=",
  "ChannelId": "DYNAMICCHANNEL.GAMEDEALS"
}
```

Continuation behaviour:

- the response contains `channels["BROWSE_CHANNELID=DYNAMICCHANNEL.GAMEDEALS_FILTERS="]`;
- each page currently contains 25 product objects;
- pass the returned `encodedCT` as `EncodedCT` in the next request body;
- continuation ends when no further `encodedCT` is returned;
- `ms-cv` is required but arbitrary non-secret correlation values were accepted in probes;
- no account authorization header or cookie was required.

Observed on 2026-12-10:

- 32 continuation pages;
- 783 unique product IDs before continuation ended;
- service `totalItems` remained 902.

The 902/783 discrepancy is unresolved. Possibilities include expired products remaining in the service count, region/device-included rows, duplicate product versions, or an upstream count that does not mean visible page rows. The adapter therefore records both numbers and warns instead of calling the 783-row result a perfect census. It does treat continuation exhaustion as complete coverage of the visible channel because there is no further cursor to fetch.

### Product details endpoint

```http
GET https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds={comma-separated-IDs}&market=GB&languages=en-GB
```

Observed with five IDs from the HTML fallback:

- HTTP 200, `application/json`.
- No bot block observed.
- Response key is `Products`.
- A batch with unknown or unrelated IDs can return an empty `Products` array; IDs must come from current sale discovery.

Example normalized source fields for `9MX185VBDV0F`:

```json
{
  "ProductId": "9MX185VBDV0F",
  "LocalizedProperties": [
    {
      "ProductTitle": "Goat Simulator 3 – Baadlands: Furry Road",
      "DeveloperName": "...",
      "PublisherName": "...",
      "Images": []
    }
  ],
  "DisplaySkuAvailabilities": [
    {
      "Availabilities": [
        {
          "OrderManagementData": {
            "Price": {
              "CurrencyCode": "GBP",
              "ListPrice": 8.74,
              "MSRP": 12.49
            }
          },
          "Conditions": {
            "StartDate": "2026-12-03T00:00:00.0000000Z",
            "EndDate": "2026-12-17T09:59:59.0000000Z"
          }
        }
      ]
    }
  ]
}
```

Useful fields:

| Field | Source path |
| --- | --- |
| Product ID | `Products[].ProductId` |
| Title | `LocalizedProperties[0].ProductTitle` |
| Developer/publisher | `LocalizedProperties[0].DeveloperName` / `PublisherName` |
| Images | `LocalizedProperties[0].Images[]` |
| Current price | `DisplaySkuAvailabilities[].Availabilities[].OrderManagementData.Price.ListPrice` |
| Original price | same object, `MSRP` |
| Currency | same object, `CurrencyCode` |
| Sale start/end | `Availabilities[].Conditions.StartDate` / `EndDate` |
| Platform constraint | `Availabilities[].Conditions.ClientConditions.AllowedPlatforms[].PlatformName` |

The working collector uses explicit query parameters:

```http
GET https://displaycatalog.mp.microsoft.com/v7.0/products
    ?actionFilter=Browse
    &bigIds={comma-separated-IDs}
    &market=GB
    &languages=en-GB
    &fieldsTemplate=details
```

Batches of 50 IDs worked. The adapter halves chunk size after a batch failure.

`fieldsTemplate` tradeoff observed:

|| `browse` | `details` |
| --- | --- | --- |
| Approximate size | about 48 KB for 5 products | about 233 KB for 5 products |
| Title/images/pricing | present | present |
| `AvailabilityId`, `SkuId`, `Markets` | absent | present |
| `Conditions.StartDate` / `EndDate` | absent | present |
| platform constraints | absent | present |
| categories/package metadata | mostly absent | present |

Because `browse` strips the fields needed for expiry/platform semantics, it is not a safe drop-in replacement for detail ingestion. The sustainable policy is instead:

1. ingest detail records for newly discovered products;
2. carry forward unchanged cached detail/offer records while the product remains present in discovery;
3. refresh detail only for new/changed products, records approaching expiry, stale price checks, or explicit metadata-refresh flags;
4. never use the offline catalogue as current price evidence.

A measured steady-state Emerald run after cache warm-up fetched detail rows for 38 expiring/stale products, carried 745 unchanged records, used 33 requests and about 7.1 MB of logical response data. A full detail refresh for all 783 products was about 32.8 MB. These are uncompressed/parse-side byte counts, not necessarily wire bytes after compression.

### Offline catalogue/reference data

Two user-suggested public catalogues were assessed:

- `Ephellon/game-store-catalog` exposes simple per-store JSON files with name, store URL, image URL, UUID/product ID, platform and age/content rating. Xbox has about 17,983 rows; PlayStation Network about 18,748; Nintendo about 13,152. The complete Steam snapshot is about 201,420 rows and too large to mirror casually.
- `jamesruddick/xbox-live-marketplace-archive` is an Xbox 360 marketplace preservation archive. It is valuable historically, but its legacy Xbox 360 identifiers do not solve modern `9...` product-ID metadata lookup for the current Xbox store.

This project mirrors the small Ephellon Xbox/PlayStation/Nintendo catalogues into `cache/catalogs/` as compact ID/title/platform/image lookup shards. Upstream prices are deliberately dropped because they are stale US storefront snapshots. Images are retained only as presentation thumbnail references. The catalogues are reference/search data, not deal evidence. They give reader agents enough information to resolve title-only ownership rows or investigate a product as needed without reindexing storefronts. Upstream files may be stored through Git LFS; the importer follows the media object rather than treating the pointer as JSON.

### Xbox reviews as-needed endpoint

A neighbouring Xbox-review investigation project verified the public Xbox review endpoint used by the web store:

```http
GET https://emerald.xboxservices.com/xboxcomfd/ratingsandreviews/summaryandreviews/{productId}?locale=en-GB&orderBy=MostRecent&itemCount=25&starFilter=NoFilter
ms-cv: AAAAAAAAAAAAAAAAAAAAAA.1
x-ms-api-version: 1.0
```

Pagination uses response header `x-ms-ct`, sent back as request header `x-ms-ct`. `itemCount` maximum is 25. `ratingsSummary.totalRatingsCount` can exceed `totalReviews` because it includes ratings without written text. This project does not bulk-ingest reviews; the recipe belongs in agent instructions so a user-controlled local agent can fetch context for one game when asked.

### Content boundaries and risks

- One product can have several SKU availabilities. The collector must choose the best current game availability rather than assuming index `0` is always the sale being surfaced.
- Some products are PC/Xbox cross-buy; platform names distinguish `Windows.Xbox` and `Windows.Desktop`.
- Bundles, add-ons and consumables may appear in game-deal discovery. Product type/classification needs to be retained rather than flattened away.
- Product detail batching is the expensive part. The sustainable design must batch IDs, persist partial success, and avoid putting raw catalog JSON into git.

## PlayStation

### Deals page probe

```http
GET https://store.playstation.com/en-gb/pages/deals
```

Observed response:

- HTTP 200 HTML with `__NEXT_DATA__`.
- No category links were present in static HTML.
- `pageProps.page` was `null` on this date; the page shell/navigation existed but no usable campaign content was server-rendered.
- No static category UUIDs were available for extraction.

Conclusion: scraping the deals page HTML is not a dependable discovery path.

### Persisted GraphQL endpoint

Endpoint shape:

```http
GET https://web.np.playstation.com/api/graphql/v1/op
    ?operationName=categoryGridRetrieve
    &variables={url-encoded JSON}
    &extensions={url-encoded JSON}
```

Required headers observed:

```http
accept: application/json
x-apollo-operation-name: categoryGridRetrieve
apollo-require-preflight: true
x-psn-store-locale-override: en-GB
```

Without one of the Apollo/CSRF headers, the endpoint returns HTTP 400 with this message:

```text
This operation has been blocked as a potential Cross-Site Request Forgery (CSRF).
Please either specify a 'content-type' header ... or provide a non-empty value for
one of the following headers: x-apollo-operation-name, apollo-require-preflight
```

This is an explicit anti-CSRF control, not a bot block. Supplying the header produced HTTP 200 anonymously.

### Useful category IDs

From public reverse-engineering references and live probes:

| UUID | Live localized/reporting name | Observed use |
| --- | --- | --- |
| `803cee19-e5a1-4d59-a463-0b6b2701bf7c` | `cat.gma.AllDeals` / `WM_EU_DEALS` | All deals; best discovery source |
| `16b8d09a-d0e3-44e3-96cb-a3b2a21b6d69` | `cat.am.Deals` / `PS5WM_EU_DEALS_-_GROUP_A` | Deals variant/merchandising group |
| `44d8bb20-653e-431e-8ad0-c0a365f68d2f` | `cat.gma.x_All_PS4_games` / `WM_EU_ALL_PS4_GAMES` | Full PS4 catalogue |
| `4cbf39e2-5749-4970-ba81-93a489e4570c` | `cat.gma.x_All_PS5_games` / `WM_EU_PS5_ALL_GAMES` | Full PS5 catalogue |
| `28c9c2b2-cecc-415c-9a08-482a605cb104` | concepts category | Concepts/metadata, not needed initially |

The hash from the extraction notes still worked in a live probe:

```json
{
  "persistedQuery": {
    "version": 1,
    "sha256Hash": "4ce7d410a4db2c8b635a48c1dcec375906ff63b19dadd87e073f8fd0c0481d35"
  }
}
```

A second hash seen in public code, `9845afc0dbaab4965f6563fffc703f588c8e76792000e8610843b8d3ee9c4c09`, also returned HTTP 200 for catalogue queries. The hash should be configuration, not a constant buried in adapter code.

### All Deals response

Request variables:

```json
{
  "id": "803cee19-e5a1-4d59-a463-0b6b2701bf7c",
  "pageArgs": { "size": 5, "offset": 0 },
  "sortBy": null,
  "filterBy": [],
  "facetOptions": []
}
```

Observed:

```json
{
  "data": {
    "categoryGridRetrieve": {
      "localizedName": "cat.gma.AllDeals",
      "reportingName": "WM_EU_DEALS",
      "pageInfo": {
        "isLast": false,
        "offset": 0,
        "size": 5,
        "totalCount": 1705
      },
      "products": []
    }
  }
}
```

Pagination behaviour:

| Requested size | Result |
| ---: | --- |
| 24 | HTTP 200, 24 products, about 73 KB |
| 100 | HTTP 200, 100 products, about 230 KB |
| 500 | HTTP 200, 500 products, about 1.2 MB |
| 1000 | HTTP 200, 1,000 products, about 2.4 MB |

A full current snapshot is therefore two requests at size 1,000. The raw response is large because each product carries a `media` array with screenshots, videos and artwork roles. Only a small normalized subset should enter cache.

Example rows from the first page:

```text
Gotham Knights: Deluxe — £79.99 → £7.99 — -90% — PS5
Red Dead Redemption 2: Ultimate Edition — £99.99 → £19.99 — -80% — PS4
UFC® 4 — £54.99 → £54.99 — null — PS4
Grand Theft Auto Online (PlayStation®5) — £19.99 → £9.99 — -50% — PS5
```

Important detail: rows in the All Deals category are not necessarily discounted. `UFC® 4` appeared with equal base/discounted price and null discount text. The normalizer must filter or flag these rows, and source counts must distinguish `categoryRows` from `actualDiscounts`.

Typical product shape:

```json
{
  "id": "EP0001-CUSA12345_00-...",
  "localizedStoreDisplayClassification": "Full Game",
  "name": "Gotham Knights: Deluxe",
  "npTitleId": "...",
  "platforms": ["PS5"],
  "media": [
    { "role": "GAMEHUB_COVER_ART", "type": "IMAGE", "url": "..." }
  ],
  "price": {
    "basePrice": "£79.99",
    "discountedPrice": "£7.99",
    "discountText": "-90%",
    "isExclusive": false,
    "isFree": false,
    "isTiedToSubscription": false,
    "serviceBranding": ["NONE"],
    "upsellText": null
  }
}
```

### Full catalogue facets

The full PS4 category exposes facets such as:

- `storeDisplayClassification`
- `webBasePrice`
- `productGenres`
- `targetPlatforms`
- `productCompatibilityNotices`
- `productReleaseDate`
- `productVrCompatibility`
- `ageRating`

There is no verified discount facet. `filterBy: ["discount"]` returns `Invalid filter query: discount`. Sorting full catalogue pages by `sales30` surfaces many discounted titles (41 of the first 100 in one probe), but that is a heuristic and not sale coverage. It should not be represented as complete deal discovery.

### Content boundaries

- Products and concepts are different shapes; the deals category returns products.
- `price.basePrice`/`discountedPrice` are display strings, not numeric minor units.
- Subscription-included prices such as `£0.00 Included` can appear in catalogue probes. These are not ordinary discounts and need a separate `offerKind`.
- Listing responses did not expose sale expiry in the fields inspected.
- The persisted query hash is a moving internal contract. The adapter must treat HTTP 4xx/hash failure as source degradation and retain the previous good normalized shard.

## Nintendo Switch / Switch 2

### Dead legacy endpoint

The extraction notes documented:

```http
GET https://ec.nintendo.com/api/GB/en/search/sales?count=30&offset=0
```

Live probe result:

- HTTP 404.
- `text/html`, a Next/Vercel-style Nintendo error page.
- No JSON payload.

The legacy endpoint should be retained in provenance only. It must not be used as a live adapter.

### Current sale page clues

Current Nintendo UK pages link to search URLs such as:

```text
/en-gb/Search/Search-299117.html?f=147394-86-6956-119600
/en-gb/Search/Search-299117.html?f=147394-5-82-6955
```

These labels are:

- all Nintendo Switch 2 games on sale
- all Nintendo Switch games on sale

The `f` values are delta-compressed item IDs, not direct IDs after the first value. The search bundle decompresses them cumulatively. For example:

```text
147394-5-82-6955
= 147394, 147399, 147481, 154436
```

Relevant decoded IDs:

| ID | Meaning |
| ---: | --- |
| 147394 | Games |
| 147399 | Nintendo Switch (`HAC`) |
| 274036 | Nintendo Switch 2 (`BEE`) |
| 147481 | Popularity sort |
| 154436 | On sale (`price_has_discount_b=true`) |

The search page embeds `searchState` with groups and items. Relevant group keys:

```text
Playable on                  playable_on_txt
Discounted (Nintendo Switch) price_has_discount_b
Pricing (Nintendo Switch)    price_lowest_f
System                       system_type
```

### Direct Solr endpoint

The frontend bundle `https://www.nintendo.com/eu/media/bootstrap_js/ms/search/vue_search.js` identifies:

```text
https://searching.nintendo-europe.com/en/select
```

A working anonymous query:

```http
GET https://searching.nintendo-europe.com/en/select
    ?fq=type:GAME AND playable_on_txt:HAC AND price_has_discount_b:true
    &q=*
    &rows=5
    &start=0
    &wt=json
    &sort=price_discount_percentage_f desc, price_lowest_f desc
```

URL encoding is required in real requests. Observed response:

- HTTP 200, `application/json`.
- `response.numFound: 2946` for `playable_on_txt:HAC` discounted games.
- `response.numFound: 3022` for all discounted games when the playable-platform clause was omitted.
- QTime was 0-1 ms in the probe.
- No bot block observed.

Platform values:

| Value | Meaning |
| --- | --- |
| `HAC` | Nintendo Switch |
| `BEE` | Nintendo Switch 2 |

Using no platform clause returns both, but may also include legacy/other rows if Nintendo reuses the index. Keep `system_names_txt`, `system_type` and `playable_on_txt` in normalized records rather than inferring platform from the query alone.

### Solr document shape

Relevant fields observed:

```json
{
  "fs_id": "3004220",
  "url": "/en-gb/Games/Nintendo-Switch-download-software/AAA-Games-Ultimate-Collection-3004220.html",
  "type": "GAME",
  "title": "AAA Games Ultimate Collection",
  "title_master_s": "AAA Games Ultimate Collection",
  "sorting_title": "AAA Games Ultimate Collection",
  "publisher": "...",
  "nsuid_txt": ["70070000032229"],
  "related_nsuids_txt": ["70070000032229"],
  "product_code_txt": ["HACYBTJKA"],
  "system_names_txt": ["Nintendo Switch"],
  "system_type": ["nintendoswitch_downloadsoftware"],
  "playable_on_txt": ["HAC"],
  "game_category": ["action,puzzle,arcade,shooter"],
  "pretty_game_categories_txt": [],
  "image_url_sq_s": "https://www.nintendo.com/eu/media/images/...",
  "image_url_h16x9_s": "https://www.nintendo.com/eu/media/images/...",
  "price_regular_f": 71.99,
  "price_discounted_f": 1.75,
  "price_lowest_f": 1.75,
  "price_discount_percentage_f": 97.6,
  "price_has_discount_b": true,
  "date_from": "2026-01-09T00:00:00Z",
  "dates_released_dts": ["2026-01-09T00:00:00Z"],
  "eshop_removed_b": false,
  "excerpt": "The best of the best — one premium collection, endless fun!"
}
```

### Content boundaries

- Prices are numeric decimal major units. Normalize to integer minor units internally.
- The documents do not expose sale end time in the inspected fields.
- Discount percentage is already present, but it should be recomputed/validated from regular and discounted price because storefront percentages can be rounded or odd.
- `type:GAME` excludes DLC rows by query. That is appropriate for the initial games dashboard, but the data model should keep `contentKind` because future non-game additions may differ.
- Nintendo's own sort by discount percentage puts shovelware and very high-percentage niche bundles first. Source rank should be preserved, but generic pre-rendering should use transparent sections rather than treating that ordering as editorial quality.

## Steam

Steam was explicitly lower priority for the user's dashboard, but it matters for ownership imports and is a useful comparison case.

### Featured categories endpoint

```http
GET https://store.steampowered.com/api/featuredcategories?cc=gb&l=en
```

Observed:

- HTTP 200, `application/json`.
- `specials.items` contained only 10 rows.
- Rows are clean JSON and include `id`, `name`, `discounted`, `discount_percent`, `original_price`, `final_price`, `currency`, capsule images and platform availability.
- `top_sellers` and `new_releases` also exist, but those are not sale discovery feeds.

This endpoint is useful as a featured slice only, not sale coverage.

### Search results endpoint

```http
GET https://store.steampowered.com/search/results/
    ?query&start=0&count=5&dynamic_data=
    &sort_by=_ASC&specials=1&snr=1_7_7_7000_7
    &filter=specials&infinite=1&cc=gb&l=en
```

Observed:

- HTTP 200, `application/json`.
- `total_count: 17623`.
- Payload keys: `success`, `results_html`, `total_count`, `start`.
- Results are HTML fragments embedded in JSON, not structured item objects.
- No bot block observed with a plain fetch.

Example fragment:

```html
<a href="https://store.steampowered.com/app/1091500/Cyberpunk_2077/?snr=..."
   data-ds-appid="1091500"
   class="search_result_row">
  <div class="search_capsule"><img src="...capsule_231x87..."></div>
  <span class="title">Cyberpunk 2077</span>
  ...
</a>
```

The fragment includes title, app ID, capsule image, release date, review summary, platforms and price/discount markup. A parser is straightforward but more brittle than the JSON sources.

Follow-up live probing changed the initial assumptions:

- `category1=998` restricts the sweep to games and reported about 11,004–11,006 specials rather than about 17,600 mixed content rows.
- `count` maximum is 100; asking for 250 still returns 100 rows.
- `sort_by=Name_ASC` gives stable alphabetic paging. Default/`_ASC` ordering appeared unstable for sweep purposes; `Released_DESC` is a different ordering, not a substitute.
- A 125 ms serial loop hit HTTP 429 at `start=3000` after roughly 30 pages. A later 1-second serial loop also hit HTTP 429 at `start=3000`, though local prior traffic may still have counted against the window. Treat ~30 rapid search-result requests as a practical upper boundary, not a contractual limit.
- Current policy is deliberately conservative: 24 pages maximum per scheduled run with about 2 seconds between requests. Progress checkpoints live under `cache/sweeps/`; a later run resumes at the same alphabetic `start` until the sweep completes. Partial sweeps merge rows but never retire absent items because they are not complete market evidence.
- A completed multi-run sweep is a rolling composite, not a same-minute snapshot. Steam rows also lack reliable sale-end timestamps. Items can therefore remain visible for part of the next sweep cycle after a sale ends; freshness degradation is preferable to false retirement or burst crawling.

This is slower than a burst crawl by design. Steam sale discovery is useful, but not worth endpoint abuse or a brittle account/automation path.

## Retailers and future sources

The extraction notes identify worthwhile retail leads, but these were not live-probed in this pass and must not be represented as integrated sources yet:

| Retailer | Lead | Provenance state |
| --- | --- | --- |
| Amazon UK | Goldbox Lightning Deals page; Creators API deal fields for authenticated affiliates | Lead only; no anonymous JSON verified |
| Smyths | `product-inventory?code=` structured price API plus games category for discovery | Strong technical lead, unprobed here |
| GAME | `/sale/gaming` catalogue pages | HTML lead only |
| Currys | console games/clearance pages | HTML lead only |
| Argos | gaming catalogue/promotions pages | HTML lead only; multibuys need offer modelling |
| HMV | gaming offers/clearance pages | HTML lead only |
| Very | all-offers catalogue | HTML lead only |
| The Game Collection | `/collections/sale`, likely Shopify patterns | HTML lead only |
| HIT | `/collections/sale`, likely Shopify patterns | HTML lead only |
| CeX | Algolia-backed first-party search with `previousPrice` and `priceLastChanged` | Interesting but used-game semantics; separate source type |
| ShopTo / SimplyGames / John Lewis | sale/catalogue pages | Lower-priority leads |

Retail offers introduce types absent from platform storefronts: multibuys, bundles, stock-limited clearance, used/new condition, click-and-collect versus delivery, accessory/hardware categories, and price-matched rather than explicit markdown. They should not be squeezed into the initial digital-game schema without explicit `offerKind`, `condition`, `stock`, and `fulfilment` fields.

## Failure and block taxonomy

The pipeline should record failures using these categories rather than collapsing everything to "fetch failed":

| Category | Meaning | Example observed |
| --- | --- | --- |
| `network-filtered` | DNS/network resolves nowhere or connection is refused before HTTP | Xbox Reco resolving to `0.0.0.0` locally |
| `http-block` | storefront returns 401/403/429 or an explicit block page | Steam search results HTTP 429 after roughly 30 rapid pages |
| `anti-csrf` | endpoint requires a preflight/custom header | PlayStation GraphQL 400 without Apollo header |
| `stale-contract` | old endpoint/hash/category no longer exists or shape changed | Nintendo legacy eShop API 404 |
| `partial-coverage` | source works but exposes only a slice | Google Play's curated collection without the broader discovery layer; Xbox HTML fallback's first 25 of 902 |
| `shape-drift` | response parses but expected fields are missing or renamed | not yet encountered; validation must detect it |
| `degraded-content` | rows returned but not all rows are true discounts | PlayStation All Deals includes equal-price rows |

## Normalization implications

1. Raw storefront payloads are too large and unstable to commit wholesale. Normalize immediately and retain only the fields needed by the dashboard.
2. Every source needs `sourceRank` because storefront order is provenance. Ranking is not the same thing as editorial endorsement.
3. Prices should be stored as integer minor units plus ISO currency. Display strings can be retained as provenance, but calculations must not use localized strings.
4. `offerKind` must distinguish at least `sale`, `subscription-included`, `free`, `bundle`, `multibuy`, `clearance`, `used`, and `unknown` before retail sources arrive.
5. Expiry coverage varies by market. Missing expiry is normal data, not a schema violation.
6. A source returning zero rows is suspicious, not automatically an empty sale day. Validation should compare against prior shard counts and mark the update degraded rather than wiping the last good dataset.
