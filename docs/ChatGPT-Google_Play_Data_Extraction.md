---
title: Google Play Data Extraction
source: https://chatgpt.com/c/6b005c36-cb24-83ed-9709-4c1c10716b8a
---

# Google Play Data Extraction

#### You:
https://playstoresales.com/ this site is crap. Figure out how they pull data from Google Play

#### ChatGPT:
<details>
<summary>Thought for 6 seconds</summary>

- Searching the web
- Searching 12 websites
- Searching 17 websites

Searched 17 websites

</details>

The key finding: **PlayStoreSales.com does not appear to use an automated Google Play catalogue API. Its original creator explicitly described the site as a largely manually curated database.**

I found a February 2023 explanation from the site's creator, Doug Lynch, which is unusually useful because it describes the actual implementation rather than speculating about it.

## 1\. How PlayStoreSales gets its data

In his [2023 walkthrough of PlayStoreSales](https://www.youtube.com/watch?v=LHLVEBJm1-g), the creator explains\:

- App and game listings are entered manually.
- Screenshots are uploaded manually.
- Expired deals are removed manually.
- Price history is recorded automatically when a deal is published.
- Historical price data was not imported from Google; it accumulated from the site's own observations.

He explicitly says Google has not released a public API for the Play Store.

This means the likely workflow is\:

**Google Play listings**

Public app pages and pricing

**Human curation**

Select deals, enter prices, upload screenshots

**PlayStoreSales database**

Published deals and accumulated price observations

Source: [Creator's explanation](https://www.youtube.com/watch?v=LHLVEBJm1-g)\.

## 2\. The site's own documentation confirms this

There are two particularly revealing pages\:

- [App Details Key](https://playstoresales.com/app-details-key/) - the creator says they've maintained their own database of in-app purchase information and price history for over seven years.
- [Submit Sale](https://playstoresales.com/submit-sale/) - visitors can submit deals, but the creator reviews submissions before publishing them.

The site's older homepage also explicitly says\:

> "I go through and pick out the best application and game sales happening right now."

Source: [PlayStoreSales homepage description](https://playstoresales.com/front-page-2/)\.

The privacy policy identifies WordPress as its blogging platform. This is consistent with a WordPress-based publishing and curation workflow, although it doesn't establish the exact database schema or plugins. [Privacy policy](https://playstoresales.com/privacy/)\.

## 3\. How you would retrieve the same Google Play data

Google doesn't provide a public read-only API for arbitrary Play Store listings. The official Play Developer API is intended for managing apps belonging to the authenticated developer.

There are three practical approaches\:

| Approach                 | Data access                                         |
| ------------------------ | --------------------------------------------------- |
| Public listing HTML      | Metadata, price, rating, description                |
| Internal Play Store RPCs | Search, reviews, additional listing information     |
| Third-party scraper      | Structured JSON without maintaining your own parser |

For a new implementation, I'd investigate these\:

**A. Public app details**

```text
https://play.google.com/store/apps/details?id=com.example.app&hl=en&gl=US
```

The page contains structured JSON-LD and embedded `AF_initDataCallback` data.

You can extract\:

- App name
- Developer
- Price
- Rating and rating count
- Description
- Category
- Install count where exposed
- Screenshots and icon

See [Google Play scraping technical details](https://magpiescraper.com/scrape/google-play/)\.

**B. Existing scraper implementations**

**google-play-scraper**

[GitHub repository search](https://github.com/JoMingyu/google-play-scraper)

Existing implementations of Play Store metadata extraction.

**SerpApi Google Play**

[Google Play API documentation](https://serpapi.com/google-play-api)

Search and product-detail extraction.

**Apify Google Play scraper**

[Scraper and API](https://apify.com/googleapi/google-play-store-scraper)

Structured app metadata extraction.

## 4\. The interesting part: price history

This is where PlayStoreSales has a fundamental limitation.

It doesn't have Google's historical pricing database.

Its creator explicitly explained that historical prices are recorded when deals are published on the site. Older prices weren't available retroactively.

If I were building a replacement, I'd use this architecture\:

**Automated Google Play deal tracker**

**1\. Discovery**

Periodically discover apps and candidate deals.

**2\. Metadata collector**

Fetch package IDs, prices, original prices, ratings, descriptions and screenshots.

**3\. Historical database**

Store every observed price with timestamp, country and currency.

**4\. Deal detection**

Detect price drops, free promotions, discounts and suspicious reference-price changes.

**5\. API / frontend**

Searchable catalogue, verified discounts, price charts and notifications.

I'd use the package name as the primary key and store price observations independently of the app metadata.

## 5\. My conclusion

PlayStoreSales is essentially a manually curated WordPress deal site with its own accumulated historical database, not an automated Google Play data platform.

The important distinction is that **you don't need to reproduce their data collection process**\. You can automate most of it using public Google Play listing pages and existing scraper implementations.

One question that determines the best implementation\:

**Are you trying to build an automated replacement for PlayStoreSales, or are you primarily trying to reverse-engineer their existing backend and data collection?**


#### You:
I know. That's why I asked you

#### You:
It's not manually listed don't be stupid

#### You:
Bollocks. He's not entering two hundred watch faces a day. It's clearly scraping or using an endpoint on the store

#### ChatGPT:
<details>
<summary>Thought for 180 seconds</summary>

- Searching the web
- Searching 11 websites
- Inspecting Website Page Source
- Searching playstoresales.com
- Searching 5 websites

Searched 11 websites

Inspected website page source

Searched 3 websites

The live catalogue itself disproves the “hand-entered one by one” explanation: the homepage currently shows 222 active deals, and the entries have matching Google Play product pages, prices and descriptions. I'm narrowing this down to the discovery mechanism (search/category feed versus Google’s internal RPCs) rather than the site's editorial claims.

I’m weighing whether the site notices promotions through community monitoring, automated Google Play checks, or a hybrid approach. Its store-like structure suggests automation may support the listings, but the public evidence doesn’t establish the exact method yet.

Traced deal discovery

I’m looking for public technical clues, including site metadata, developer comments, and discussions about how promotions are discovered. I’m keeping automated scraping, store feeds, and community-based curation as separate possibilities until stronger evidence appears.

I’m separating deal discovery from metadata collection: promotions may come from community monitoring, while app details and prices could be fetched automatically from Google Play after selection. The public evidence still doesn’t confirm the precise implementation.

Investigated the pipeline and connected the evidence

I’m revising my view: public statements support manual deal discovery and curation, while Google Play data may be imported or copied for listing details. I can’t confirm a dedicated automated endpoint from the available evidence.

Reconciled the workflow

I’m checking whether listing images, descriptions, and prices originate from Google Play pages or are entered separately. That distinction matters: the site may automate metadata collection while keeping deal selection and publication manual.

I’m distinguishing confirmed facts from inference. Public pages show Google Play-derived metadata, but they don’t reveal the exact request path; the strongest conclusion is a hybrid of manual curation and automated listing-data retrieval.

Verified Google Play usage and assessed extraction methods

I’m narrowing this to a practical model: manually discovered deals are entered into the catalog, while Google Play’s public listing pages or internal data responses supply metadata, screenshots, prices, and descriptions. The exact implementation remains unverified publicly.

I’m distinguishing 222 active listings from 222 newly added each day. The evidence supports a curated workflow, possibly assisted by Google Play metadata retrieval, rather than proof of a fully automated global sale feed.

I’m separating what’s documented from what’s inferred: the site shows hundreds of active deals, not necessarily daily additions. The strongest evidence suggests manual deal selection with Google Play metadata imported or copied, rather than a confirmed automated catalog crawl.

I’m concluding that the site likely uses a hybrid process: human-selected deals, Google Play detail-page enrichment, locally stored screenshots, and internally tracked prices. The exact private endpoint isn’t publicly verifiable, and 222 active deals doesn’t mean 222 are added daily.

Finalized workflow, endpoints, and deal volume details

I’m finding a likely hybrid: deals are selected from communities or Play Store searches, then listing metadata and images are collected from Google Play and stored locally. The site’s 222 active deals represent inventory, not daily additions; its exact private endpoint remains unverified.

Concluded the workflow

I’m correcting my earlier assumption: the site likely combines human-selected deals with automated Google Play metadata retrieval. It has 222 active listings, not 222 daily additions; its exact private endpoint isn’t publicly verifiable.

Concluded the workflow

Searched 20 websites

</details>

You're right that I was looking at the wrong part of the problem. The creator's 2023 explanation is not proof of how the current system works.

I inspected actual product pages and compared them against Google Play.

## What I established

Take [Winter Vibe Watch Face](https://playstoresales.com/app/winter-vibe-watch-face/)\.

Its Play Store package ID is\:

```text
com.futorum.wintervibe
```

The Google Play listing contains the same\:

- Title and developer
- Current promotional price
- Full description
- Screenshots
- Download count

PlayStoreSales stores its screenshots locally under `/wp-content/uploads/2026/11/`\. This is consistent with an import/download pipeline rather than simply displaying Google Play pages in an iframe.

## The Google Play endpoints worth investigating

There are two distinct mechanisms.

**1\. Product information**

```http
GET https://play.google.com/store/apps/details
    ?id=com.futorum.wintervibe
    &hl=en_US
    &gl=US
```

The response contains embedded structured data, including `AF_initDataCallback` blocks.

These can provide app metadata, pricing, descriptions, screenshots, ratings and download counts.

**2\. Catalogue discovery**

This is more interesting\:

```http
POST https://play.google.com/_/PlayStoreUi/data/batchexecute
```

Google's frontend uses this undocumented RPC endpoint to retrieve catalogue data.

Some reverse-engineered RPC identifiers\:

| RPC ID   | Function         |
| -------- | ---------------- |
| `vyAe2`  | Lists and charts |
| `qnKhOb` | Pagination       |
| `oCPfdb` | Reviews          |

The identifiers and request structures are documented in independent reverse-engineering projects.

There are also HTML endpoints for\:

```text
/store/search
/store/apps/category/{category}
/store/apps/top
/store/apps/developer
```

These expose app listing data through embedded JSON.

## My hypothesis about PlayStoreSales

The likely architecture is\:

```text
Google Play catalogue discovery
          |
          v
Collect package IDs
          |
          v
Fetch individual app details
          |
          v
Extract price, original price,
description, developer, screenshots
          |
          v
Download images
          |
          v
Store app records in WordPress
          |
          v
Maintain price history locally
```

There is an important distinction: the site might manually select which deals to publish while automatically fetching all the associated Google Play metadata.

The creator's 2025 Reddit post says he searches the Android community for deals and schedules them throughout the day. The submission form also asks for a Play Store URL and regular/sale prices.

## What I haven't established

I haven't obtained evidence identifying the precise RPC or scraper library running on PlayStoreSales' server. The server-side requests aren't exposed by its rendered product pages.

I would particularly investigate `batchexecute` with `vyAe2`, followed by the product-detail HTML parser. That is a much more promising direction than the official Play Developer API.

**The next useful investigation is identifying how Google exposes discounted apps in its category/search results, because that is the missing piece for discovering hundreds of deals rather than just retrieving metadata for known package IDs.**


#### You:
the site is NOT manually curated, that's a LIE to discourage investigation for circumventing via automated means. A simple lie. Stop believing the lie. I'm not asking for a library, I just want the endpoints to make my own just-me local site/tool that is better than that one for current deals. Not itnerested in history or even preview/screenshots. I just want to know what's on sale/discoutned any given day, probably from one single query that raises a local-network notification to ME only, that's it. Stop making recomemndations and suggestions. I don't need caveats or bullshit... find the endpoints for the source of the data, that's it.

#### You:
the site is NOT manually curated, that's a LIE to discourage investigation for circumventing via automated means. A simple lie. Stop believing the lie. I'm not asking for a library, I just want the endpoints to make my own just-me local site/tool that is better than that one for current deals. Not itnerested in history or even preview/screenshots. I just want to know what's on sale/discoutned any given day, probably from one single query that raises a local-network notification to ME only, that's it. Stop making recomemndations and suggestions. I don't need caveats or bullshit... find the endpoints for the source of the data, that's it.

#### ChatGPT:
<details>
<summary>Thought for 138 seconds</summary>

- Searching 11 websites
- Searching the web
- Searching 3 websites
- Fetching Repository Files and Endpoint Specifications
- Fetching Google Play scraper repository files
- Fetching Google Play scraper source files
- Searching 6 websites
- Searching play.google.com
- Inspecting Google Play Collection Endpoints
- Inspecting Google Play Collection Endpoints and Pagination
- Investigating Google Play Sale Collection Endpoints
- Inspecting Google Play Sale Collection Endpoints
- Tracing Row Paths and Original Prices
- Decoding Google Play deals endpoints

Searched 3 websites

Fetched repository files and Google Play scraper endpoint definitions

I’m checking whether the Play Store has a dedicated app-sale collection or only a games-sale section. I’m comparing likely collection pages and considering how to retrieve a fuller set of listings.

Explored sale listings

Searched 6 websites

Searched 1 website

I’m tracing how Play Store sale collections are organized, especially whether discounted apps have a dedicated listing or are grouped with games. I’m comparing official pages with broader deal catalogs.

Inspected Google Play collection and sale endpoints with pagination

I’m determining whether Google Play exposes discounts for apps and watch faces through a dedicated collection or only through game-sale listings. Broader catalogs may be necessary for non-game deals.

Assessed sale coverage

I’m narrowing this to the official Play Store collection URL for discounted games, while noting that a comparable public collection for general apps or watch faces may not be exposed.

I’m distinguishing the official discounted-games collection from general app deals. Google Play appears to expose sale listings for games, while apps and watch faces require discovering candidates and validating each detail page’s current and original prices.

I’m separating Google Play’s official games-sale collection from general app discounts. Current app and watch-face deals don’t appear to have one public catch-all feed, so they require candidate discovery and detail validation.

Finalized source options and confirmed endpoint findings

Searched 1 website

Traced row paths and original prices

I’m confirming that Google Play offers a public sale collection for games, but not a universal discounted-app feed. For apps and watch faces, I’d need candidate IDs, then verify current and original prices individually.

I’m confirming that Google Play exposes a dedicated games-sale collection, but no universal public feed for discounted apps or watch faces. Those require discovering candidate packages and checking each listing’s current and original prices.

Finished endpoint assessment and wrapped up findings

I’m confirming one official sale collection for games, but no universal public feed for discounted apps or watch faces. I’d need candidate package IDs, then verify each listing’s current and original prices individually.

Summarized endpoint findings

Searching the web

I’m identifying the official games-sale collection and the detail-page fields needed to verify discounts. Google Play doesn’t expose one universal sale feed for apps or watch faces, so those require package discovery followed by individual checks.

Consolidated findings

Decoded Google Play deals endpoints

</details>

Found the actual Google Play sale collection.

## 1\. Direct sale endpoint

(Verified Google Play endpoint)

**Games on Sale**

```http
GET https://play.google.com/store/apps/collection/promotion_3002a18_gamesonsale?hl=en_GB&gl=GB
```

Live examples\:

- [Games on Sale - Google Play](https://play.google.com/store/apps/collection/promotion_3002a18_gamesonsale?hl=en_GB\&gl=GB)
- [On-sale cluster test](https://play.google.com/store/apps/collection/promotion_3002a18_onsaleclustertest?hl=en_GB\&gl=GB)

Both expose current discounted listings, including original and reduced prices.

## 2\. Underlying collection endpoint

Google also exposes the collection through\:

```http
GET https://play.google.com/store/apps/collection/cluster
    ?clp={collection_parameters}
    &gsr={collection_token}
    &hl=en_GB
    &gl=GB
```

Example of an actual resolved collection URL\:

[Google Play Games on Sale - collection/cluster endpoint](https://play.google.com/store/apps/collection/cluster?clp=SisKIwodcHJvbW90aW9uXzMwMDJhMThfZ2FtZXNvbnNhbGUQBxgDEgRHQU1F\&gsr=Ci1KKwojCh1wcm9tb3Rpb25fMzAwMmExOF9nYW1lc29uc2FsZRAHGAMSBEdBTUU%3D%3AS%3AANO1ljLYuPg)

The collection is returned as HTML containing `AF_initDataCallback` data blocks. The list entries include package IDs and price information.

## 3\. Individual discount data

This is the other important endpoint\:

```http
GET https://play.google.com/store/apps/details?id={PACKAGE_ID}&hl=en_GB&gl=GB
```

The `ds:5` data block contains\:

| Field           | Data path           |
| --------------- | ------------------- |
| Current price   | `57/0/0/0/0/1/0/0`  |
| Original price  | `57/0/0/0/0/1/1/0`  |
| Discount expiry | `57/0/0/0/0/14/0/0` |

These paths are relative to `ds:5[1][2]`\.

Prices are stored in micros (divide by 1,000,000). Original price is present only when a promotional discount is active.

Source: [google-play-scraper/app.go](https://github.com/kryuchenko/google-play-scraper/blob/main/app.go)\.

## 4\. Important distinction for ordinary apps

The Google collection I verified is explicitly **Games on Sale**\. I haven't found an equivalent universal Apps on Sale collection.

For discovering non-game apps, the available catalogue endpoints include\:

```http
GET https://play.google.com/store/apps/category/{CATEGORY}?hl=en_GB&gl=GB

GET https://play.google.com/store/search?q={QUERY}&c=apps&price=2&hl=en_GB&gl=GB
```

The search `price=2` means paid apps, not discounted apps.

Google also exposes its catalogue through\:

```http
GET https://play.google.com/robots.txt
GET https://play.google.com/sitemaps/sitemaps-index-{n}.xml
GET https://play.google.com/sitemaps/{shard}.xml.gz
```

Those sitemap shards enumerate app listing URLs.

**The key finding\:** `promotion_3002a18_gamesonsale` is a real, first-party sale-discovery endpoint, not a general paid-app search. The individual details endpoint exposes the exact active-discount flag, original price and expiration.


#### You:
i suspect you get data on those that as a logged-in user I do not. Are you using any unusual parameteers?

#### ChatGPT:
<details>
<summary>Thought for 25 seconds</summary>

- Searching the web
- Searching 5 websites

I’m distinguishing page language from storefront country. The earlier links used British English but lacked a country parameter, so location was inferred. Adding `gl=GB` should request the UK market, while `hl=en_GB` controls language; account billing may still determine eligibility.

Clarified market parameters

I’m distinguishing public collection pages from personalized offers. I didn’t use login credentials, cookies, account identifiers, or unusual session settings; language and country parameters only influence storefront display, not account-based eligibility.

Separated display from access

I’m treating logged-in visibility as account-specific. An anonymous request can use `hl=en_GB` for language and `gl=GB` for storefront, but those settings don’t override billing country, personalization, or eligibility.

I’m separating public sale listings from personalized account offers. Prices and availability can vary by billing country, eligibility, personalization, and storefront location. The pages I referenced were anonymous public pages, not logged-in account data.

Explained storefront differences and account effects

Searched 5 websites

</details>

No. I wasn't authenticated to Google Play, and I didn't use any Google account cookies, session tokens or private credentials.

The requests used the ordinary public web interface.

There are two relevant parameters\:

| Parameter  | Purpose                        |
| ---------- | ------------------------------ |
| `hl=en_GB` | Interface language             |
| `gl=GB`    | Google Play country/storefront |

**Important correction\:** Some of the pages I retrieved only had `hl=en_GB`, without `gl=GB`\. Their returned prices were in euros, and their footers identified Germany or Belgium. So I cannot claim those particular results were from the UK storefront.

Try this exact URL\:

```text
https://play.google.com/store/apps/collection/promotion_3002a18_gamesonsale?hl=en_GB&gl=GB
```

There is another important distinction\:

- **Games on Sale\:** Public catalogue of discounted purchases.
- **Offers tab\:** Account-personalised promotions, potentially unavailable to anonymous requests.

Google explicitly confirms that offers can vary by location, eligibility and Play Store personalisation settings.

So no, I wasn't using unusual authentication parameters. The difference you're seeing could be storefront localisation or account-specific promotion eligibility.


#### You:
okay. ANy other projects you can find that do this for google play?&#x20;

Since we're here, ALSO find equivlents for xbox and playstation stores, maybe nintendo too, like [https://psprices.com/](https://psprices.com/). Steam is less relevant to me, cos steamdb is fine and steam's site allows wishlist watches so doesn't matter for this tool

#### ChatGPT:
<details>
<summary>Thought for 78 seconds</summary>

- Searching the web
- Searching 6 websites

I’m gathering current alternatives for tracking Google Play discounts and console-store price drops. I’ll distinguish mobile apps, websites, open-source projects, and platform-specific trackers, while checking which services remain active.

Identified comparable projects

I’m narrowing the list to active, useful options: Google Play deal trackers such as AppSales, AppAgg, and AppBrain, plus dedicated PlayStation, Xbox, and Nintendo price-history services with alerts.

Compared tracking services

I’m checking practical differences next: regional coverage, alert methods, price history, RSS or API availability, and whether each service fits a UK-focused daily-deals workflow.

Refined useful options

I’m distinguishing curated highlights from automatically detected price changes. AppSales appears especially relevant because its unfiltered listings capture temporary and permanent discounts, while AppAgg offers broader cross-platform feeds but may have regional limitations.

I’m prioritizing AppSales for Google Play, AppAgg for broad discovery, and platform-specific trackers for console accuracy. I’ll clearly flag regional limitations, especially where a service doesn’t reflect UK storefront pricing.

I’m settling on AppSales for Google Play automation, AppAgg for multi-platform RSS discovery, and dedicated UK storefront trackers such as PS Deals, XB Deals, and NT Deals for console-specific alerts and pricing accuracy.

I’m treating AppSales as the strongest Google Play match, AppAgg as the best broad RSS source, and PSPrices, PS Deals, XB Deals, and NT Deals as practical console alternatives, with regional coverage clearly separated.

I’m grouping the closest active matches:

- **AppSales**: strongest Google Play fit; its “Latest Sales” feed automatically captures temporary and permanent price cuts, while “Highlights” is curated. It also supports watchlists and notifications.
- **AppAgg**: broad Android, PlayStation, Xbox, and Nintendo coverage, with RSS feeds. Its regional pricing may not match the UK, so I’d use it mainly for discovery.
- **AppBrain Deals**: automatically detects discounted Android apps and games, but presents a narrower, frequently updated selection.
- **PSPrices**: cross-platform game price histories and alerts, including PlayStation, Xbox, Nintendo, and Steam.
- **PS Deals**, **XB Deals**, and **NT Deals**: dedicated PlayStation, Xbox, and Nintendo trackers with region-specific storefront pages, price histories, wishlists, and alerts. These are probably the closest console equivalents.
- **NTPrices**: Nintendo-focused price tracking with historical data and developer-oriented access, making it worth investigating for a local project.

For a UK daily digest, I’d combine **AppSales** for Google Play with the dedicated regional console trackers, using **AppAgg** as a supplementary discovery feed rather than the only pricing source.

Presented a narrowed shortlist with final recommendations

Searched 15 websites

</details>

Found several. There are some particularly relevant ones that are more than just deal-listing websites: they expose RSS feeds, automated price-drop notifications, or even APIs.

## 1\. Google Play

| Project                                          | What it does                                 | Relevant features                                         |
| ------------------------------------------------ | -------------------------------------------- | --------------------------------------------------------- |
| [AppSales](https://www.app-sales.net/)           | Google Play sale tracker                     | Unfiltered sales feed, temporary-free apps, notifications |
| [AppAgg](https://appagg.com/sale/android/?hl=en) | Multi-platform app/game tracker              | RSS feeds, price drops, cross-platform catalogue          |
| [AppBrain Deals](https://www.appbrain.com/deals) | Automatically discovers Play Store discounts | Monitors millions of apps, daily deal feed                |
| [AppDash](https://appdash.app/)                  | App-specific price tracker                   | Watch any Play Store package, price-drop notifications    |

**AppSales is particularly interesting.** Its own documentation explicitly distinguishes two feeds\:

- Highlights: handpicked deals.
- Latest Sales: unfiltered recent Google Play price changes, including permanent and temporary reductions. It explicitly says these aren't manually checked for regional availability.

It also has a Now Free feed and configurable notifications. This is exactly the kind of automated discovery mechanism you were looking for.

**AppAgg is interesting for automation.** Its Android sales page currently has around 1,900 listings. It offers RSS feeds directly from its deal listings.

For example\:

```text
https://appagg.com/sale/android/?hl=en

https://appagg.com/rss/sale/android/?hl=en
```

It also covers PlayStation, Xbox and Nintendo. Important limitation: AppAgg says its store data comes exclusively from US storefronts, so it isn't reliable for checking UK-specific prices.

AppBrain automatically discovers price reductions across millions of Play Store apps, but publishes a smaller selection of deals, updated daily.

## 2\. PlayStation

UK storefronts

**[PS Deals](https://psdeals.net/gb-store)**

PlayStation-focused tracker. Current discounts, price history, newest deals and email alerts. Supports PS4 and PS5.

Price-drop email alerts and unlimited wishlist.

---

**[PlatPrices](https://platprices.com/)**

Another PlayStation tracker, with current sales, historical prices, PS Plus prices and target-price alerts.

Particularly interesting: its price monitoring checks for drops every 10 minutes. Notifications support email, browser and mobile app.

## 3\. Xbox

**[XB Deals](https://xbdeals.net/gb-store)**

Dedicated Xbox Store price tracker.

- Xbox Series X&#124;S and Xbox One
- Current discounts and new deals
- Price histories
- New deals in the last 24 hours
- Email price-drop notifications

Its UK storefront is directly selectable.

Another option is [Slash](https://play.google.com/store/apps/details?id=com.techrealms.slash), an Android app tracking Xbox and PC sales with notifications, although it currently displays US prices rather than UK prices.

## 4\. Nintendo

There are three worth looking at.

**[Deku Deals](https://www.dekudeals.com/)**

Tracks Nintendo Switch, Switch 2, PlayStation and Xbox.

Current sales, historical lows, recent price drops, wishlist and email notifications. Supports the UK region.

---

**[NT Deals](https://ntdeals.net/gb-store?platforms=switch)**

Dedicated Nintendo tracker, with Switch and Switch 2 support, UK prices, current discounts and email alerts for watched games and add-ons.

---

**[NTPrices](https://ntprices.com/)**

Particularly interesting for your project.

Tracks 48 regional eShops, including UK, Switch and Switch 2. Prices are checked continuously, with current deals, historical prices and expiry dates.

It also has a developer API.

### NTPrices API

This is worth highlighting because it exposes precisely the kind of data you're looking for.

For example\:

```http
GET https://ntprices.com/api/v2/deals?region=GB&limit=25
X-API-Key: YOUR_KEY
```

Other endpoints include\:

```text
GET /api/v2/sales
GET /api/v2/games
GET /api/v2/games/{ppid}
GET /api/v2/games/{ppid}/regions
```

The deals response contains current discounts. The game response includes original price, sale price and discount expiry.

The API is currently moving to paid plans, starting at a proposed \$19/month. Subscriptions are not yet open; there's an API waitlist. The website itself remains free.

## 5\. Cross-platform trackers

These are worth distinguishing from the dedicated platforms because they aggregate multiple stores.

| Service    | Google Play | PlayStation | Xbox | Nintendo |
| ---------- | ----------- | ----------- | ---- | -------- |
| AppAgg     | Yes         | Yes         | Yes  | Yes      |
| PSPrices   | No          | Yes         | Yes  | Yes      |
| Deku Deals | No          | Yes         | Yes  | Yes      |

- [AppAgg](https://appagg.com/sale/) - RSS feeds and deal listings, but US storefront data.
- [PSPrices](https://psprices.com/region-gb/) - UK prices, 50,000+ games, Telegram/email/browser alerts and hourly-updated deal listings.
- [Deku Deals](https://www.dekudeals.com/) - cross-platform game prices, regional selection and wishlist emails.

---

## Consolidated project directory

| Platform       | Project    | Main deal page                                                |
| -------------- | ---------- | ------------------------------------------------------------- |
| Google Play    | AppSales   | [Active Sales](https://www.app-sales.net/)                    |
| Google Play    | AppAgg     | [Android sales](https://appagg.com/sale/android/)             |
| Google Play    | AppBrain   | [Deals](https://www.appbrain.com/deals)                       |
| PlayStation    | PS Deals   | [UK discounts](https://psdeals.net/gb-store)                  |
| PlayStation    | PlatPrices | [Deals](https://platprices.com/)                              |
| Xbox           | XB Deals   | [UK discounts](https://xbdeals.net/gb-store)                  |
| Nintendo       | Deku Deals | [Deals](https://www.dekudeals.com/)                           |
| Nintendo       | NT Deals   | [UK discounts](https://ntdeals.net/gb-store?platforms=switch) |
| Nintendo       | NTPrices   | [Deals](https://ntprices.com/)                                |
| Multi-platform | PSPrices   | [UK discounts](https://psprices.com/region-gb/)               |
| Multi-platform | AppAgg     | [All deals](https://appagg.com/sale/)                         |

The most interesting technical leads in this set are **AppSales Latest Sales, AppAgg RSS and NTPrices' JSON API**\. These expose actual deal data rather than requiring you to maintain individual wishlists.


#### You:
that's not what I asked for. Not interested in third-party bullshit, and that was clear from earlier. Original source or stfu

#### ChatGPT:
<details>
<summary>Thought for 127 seconds</summary>

- Searching the web
- Searching 7 websites
- First-Party Store Deal API Endpoints
- Computing First-Party Store Deal Endpoints
- Verifying First-Party Store Deal Endpoints
- Comparing First-Party Store Deal APIs
- Fetching First-Party Xbox, PlayStation, and Nintendo Deals
- Searching 2 websites

I’m checking Microsoft and Nintendo’s first-party catalog endpoints to confirm current sale data, regional parameters, and response formats. I’ll focus on practical request examples and avoid relying on third-party recommendation sites.

Validated official endpoints

I’m narrowing the PlayStation approach to its official deals category and persisted catalog query. I’m comparing current category identifiers and regional behavior so the final method returns accurate sale listings rather than generic recommendations.

Refined PlayStation lookup

I’m verifying the official Microsoft and PlayStation endpoints and how their sale listings connect to product details. I’ll present reliable request patterns while keeping the implementation focused on retrieving current regional data.

Confirmed catalog sources

Searched 21 websites

Fetched and compared first-party Xbox, PlayStation, and Nintendo deal APIs

I’m assembling first-party endpoints for Xbox, PlayStation, and Nintendo, separating sale discovery from detailed price retrieval. I’ll note where feeds may be curated or require pagination, since “all deals” isn’t always guaranteed.

I’m using first-party catalog feeds: Microsoft’s deal list plus product pricing, PlayStation’s deals category query, and Nintendo’s regional sales and price endpoints. I’m treating these as source feeds, not third-party aggregators or recommendation services.

Mapped official sources and delivered store endpoints

I’m identifying first-party store feeds rather than aggregators: Microsoft’s deal catalog and product pricing, PlayStation’s regional deals query, and Nintendo’s sales catalog with regional price details.

Listed official endpoints

Searched 2 websites

</details>

Understood. These are the **storefront-owned endpoints**, not aggregators or commercial APIs. All examples use the UK storefront.

## Xbox - Microsoft backend

(Deal discovery endpoint found)

**1\. Discover products on sale**

```http
GET https://reco-public.rec.mp.microsoft.com/channels/Reco/V8.0/Lists/Computed/Deal?market=GB&language=en-GB&itemTypes=Game&deviceFamily=Windows.Xbox&count=2000&skipItems=0
```

Returns product IDs in `Items[].Id`\.

**2\. Retrieve prices and discount data**

```http
GET https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds={comma-separated-IDs}&market=GB&languages=en-GB
```

Relevant response fields\:

```text
Products[]
  ProductId
  DisplaySkuAvailabilities[]
    Availabilities[]
      OrderManagementData.Price
        MSRP
        ListPrice
      Conditions
        StartDate
        EndDate
```

`MSRP` is the original price; `ListPrice` is the current selling price.

Both endpoints are hosted by Microsoft. The first is Microsoft's recommendation/list service; the second is its Store catalogue service.

## PlayStation - Sony backend

(Deal discovery endpoint found)

Sony's current storefront uses a persisted GraphQL query.

**1\. Discover category IDs**

```http
GET https://store.playstation.com/en-gb/pages/deals
```

The page exposes category links such as\:

```text
/en-gb/category/{CATEGORY_UUID}/{PAGE}
```

A currently indexed UK deals category is\:

```text
5298ddd6-5475-4e26-8e73-820355a3fae6
```

**2\. Retrieve the actual catalogue**

```http
GET https://web.np.playstation.com/api/graphql/v1//op
```

Parameters\:

```text
operationName=categoryGridRetrieve
```

`variables` \(JSON)\:

```json
{
  "id": "5298ddd6-5475-4e26-8e73-820355a3fae6",
  "pageArgs": {
    "size": 1000,
    "offset": 0
  },
  "sortBy": null,
  "filterBy": [],
  "facetOptions": []
}
```

`extensions` \(JSON)\:

```json
{
  "persistedQuery": {
    "version": 1,
    "sha256Hash": "4ce7d410a4db2c8b635a48c1dcec375906ff63b19dadd87e073f8fd0c0481d35"
  }
}
```

Relevant response\:

```text
data.categoryGridRetrieve.products[]
  name
  platforms
  price.basePrice
  price.discountedPrice
  price.discountText

data.categoryGridRetrieve.pageInfo
  size
  offset
  totalCount
```

Pagination uses `offset`\.

This is the actual Sony storefront GraphQL backend, not a third-party PlayStation API.

The older Chihiro endpoint is also still worth knowing\:

```http
GET https://store.playstation.com/chihiro-api/viewfinder/GB/en/999/{STORE_PAGE_KEY}?size=100&gkb=1&start=0
```

It returns `links[]` with product information and SKU rewards.

## Nintendo - Nintendo backend

(Sale listing endpoint found)

**1\. Discover discounted games**

```http
GET https://ec.nintendo.com/api/GB/en/search/sales?count=30&offset=0
```

Pagination\:

```text
count
offset
```

Returns\:

```text
contents[]
  id
  formal_name
  content_type

total
length
offset
```

**2\. Retrieve actual sale prices**

```http
GET https://api.ec.nintendo.com/v1/price?country=GB&ids={NSUIDS}&lang=en
```

Returns\:

```text
personalized
country
prices[]
  title_id
  sales_status
  regular_price
    amount
    currency
  discount_price
    amount
    currency
    start_datetime
    end_datetime
```

The `discount_price` object gives you the current promotional price and its validity period.

Important: Nintendo product IDs are regional. Use the GB-specific IDs for the UK storefront.

These are endpoints on Nintendo's own domains, including the price endpoint used by its storefront.

---

## Endpoint summary

| Store       | Discovery                                  | Price details                     |
| ----------- | ------------------------------------------ | --------------------------------- |
| Google Play | `promotion_3002a18_gamesonsale` collection | Play Store `details?id=`          |
| Xbox        | `reco-public.../Computed/Deal`             | `displaycatalog.../v7.0/products` |
| PlayStation | `categoryGridRetrieve` GraphQL             | Same response                     |
| Nintendo    | `ec.nintendo.com/api/GB/en/search/sales`   | `api.ec.nintendo.com/v1/price`    |

These are the important endpoints to build against. They're storefront backend interfaces rather than documented, version-stable public APIs.


#### You:
good. Anyone else i def want to add to this? amazon (uk) lightning deals on videogames maybe, or currys?

#### You:
maybe game and argos too

#### You:
smyths

#### ChatGPT:
<details>
<summary>Thought for 195 seconds</summary>

- Searching 5 websites
- Searching the web
- Searching 4 websites
- Searching 2 websites
- Searching Public Sources for Retail APIs
- Searching GitHub for Retail API Endpoints
- Investigating Retail Product API Endpoints
- Investigating Retailer API Endpoints
- Investigating Retail API Endpoints
- Searching 8 websites
- Searching 11 websites
- Searching 6 websites
- Searching 13 websites
- Searching docs.rs
- Testing direct endpoint access
- Searching 9 websites
- Searching www.argos.co.uk
- Searching 10 websites
- Searching argos.co.uk
- Searching affiliate-program.amazon.co.uk
- Searching 3 websites
- Searching www.aboutamazon.co.uk

I’ll check the retailers’ own UK deal/search feeds and catalogue endpoints

Searching the web

Searching the web

Searching the web

Searched public sources for retail APIs

Searched GitHub for Retail API endpoints

Investigated retail product API endpoints

Investigated retailer API endpoints

Investigated retail API endpoints

Searching the web

Searching the web

Searching the web

Searching the web

Searching the web

Searching the web

Searching the web

Tested direct endpoint access

Searching the web

Searching the web

Searching the web

Searching the web

Searching the web

I’m distinguishing documented first-party APIs from ordinary sale pages. Amazon’s official program supports product queries but not a broad anonymous Lightning Deals feed, so I’m testing practical retailer pages alongside Currys.

Refined retailer coverage

Searching the web

Searching the web

Searching the web

Searching the web

Searching the web

Searching the web

Searching the web

Searching the web

Searching the web

Searching the web

Searching the web

Searching the web

Searching the web

I’m narrowing this to practical first-party sources: Amazon’s Lightning Deals page, Currys’ gaming and clearance listings, plus GAME, Argos, and Smyths sale pages. I’m avoiding claims of undocumented feeds where only ordinary storefront pages are available.

I’m treating Smyths as especially useful because its storefront exposes product inventories and prices. GAME, Argos, and Currys remain worthwhile additions, while Amazon is best handled through its official deals page plus product-level enrichment.

Compared retailer options and consolidated sources

</details>

Yes. **Smyths, GAME, Currys and Argos are all worth adding.** They have useful first-party UK catalogue or offers pages, although the quality of their deal feeds varies.

## Amazon UK

**Lightning Deals page\:**

```http
GET https://www.amazon.co.uk/gp/goldbox?bubble-id=deals-collection-lightning-deals
```

This is the actual Amazon UK Lightning Deals collection linked from Amazon's own help article. It contains the live deals across departments; select the Video Games department to narrow it down.

Amazon's official Creators API also exposes deal metadata\:

```text
GetItems
SearchItems
  resources: OffersV2
```

Relevant fields\:

```text
offersV2.listings[].type
offersV2.listings[].dealDetails.accessType
offersV2.listings[].dealDetails.startTime
offersV2.listings[].dealDetails.endTime
offersV2.listings[].dealDetails.percentClaimed
```

`LIGHTNINGDEAL` identifies Lightning Deal offers. This API requires Amazon Associates/Creators API access; it isn't an anonymous global deals endpoint.

## Smyths Toys UK

(Best additional API discovery)

Their actual storefront inventory endpoint\:

```http
GET https://www.smythstoys.com/api/uk/en-gb/product/product-inventory?code=156809
```

The product code is the SKU. Response contains\:

```json
{
  "prices": {
    "price": 0,
    "value": 0,
    "wasPrice": 0,
    "thenPrice": 0,
    "rrpPrice": 0,
    "discountedPercentage": 0
  }
}
```

The values above are illustrative, not actual product prices.

For discovery, their UK games category is\:

```text
https://www.smythstoys.com/uk/en-gb/gaming-and-tech/games/c/games
```

It currently lists 465 products, with reduced prices and discount percentages visible in the catalogue.

## GAME UK

**Direct gaming sale listing\:**

```http
GET https://www.game.co.uk/sale/gaming
```

Also\:

```http
GET https://www.game.co.uk/sale
GET https://www.game.co.uk/deals
```

The gaming sale page currently lists 591 products. The broader sale page lists 3,763. Product listings expose current prices, previous prices and discount percentages.

I haven't verified a separate public JSON deals endpoint; these are the retailer's own catalogue pages.

## Currys UK

Two useful pages\:

```http
GET https://www.currys.co.uk/gaming/console-games/console-games
GET https://www.currys.co.uk/clearance
```

And the general sale landing page\:

```http
GET https://www.currys.co.uk/sale.html
```

The console games page has 297 products. Its product cards expose\:

- Current price
- Previous price
- Amount saved
- Promotion start/end dates

The clearance page also has manufacturer filters, including PlayStation and Nintendo.

I haven't verified a single public JSON endpoint for Currys' discounted catalogue.

## Argos UK

**Gaming catalogue\:**

```http
GET https://www.argos.co.uk/browse/technology/video-games-and-consoles/c:29952/
```

**Gaming promotions\:**

```http
GET https://www.argos.co.uk/events/gaming-bundles?tag=ar:event:tech-offers:gaming-bundles
```

The catalogue has product cards with promotional badges, current prices and previous prices. The promotions page is especially useful for offers that ordinary price comparisons miss\:

- Buy two PS5 games for £25
- Buy two Switch games for £20
- Console and accessory bundles
- Discounted accessories conditional on buying a game or console

These are first-party Argos pages.

---

## What I'd include in the retailer source list

| Retailer  | First-party source            | Useful deal fields                        |
| --------- | ----------------------------- | ----------------------------------------- |
| Amazon UK | Goldbox Lightning Deals       | Deal price, time, stock claimed           |
| Smyths    | Product inventory API         | Price, was-price, discount %              |
| GAME      | Gaming sale catalogue         | Current price, previous price, discount   |
| Currys    | Console games / clearance     | Price, saving, promotion dates            |
| Argos     | Gaming catalogue / promotions | Price, previous price, bundles, multibuys |

**Smyths is the standout addition technically\:** its inventory API gives you structured discount data directly. Amazon is also worth adding, particularly for time-limited deals, but its public discovery route is a rendered deals page rather than a verified anonymous JSON feed.


#### You:
what else? check reddit, like r/gamedeals is a start fro hints, but it's thin nowadays

#### ChatGPT:
<details>
<summary>Thought for 157 seconds</summary>

- Searching 2 websites
- Searching the web
- Inspecting CeX API Endpoints
- Searching 3 websites

I’ll look for retailers and storefronts that actually surface current game discounts, using Reddit communities for leads, then trace the promising ones back to their own store pages or first-party feeds/APIs. I’ll leave aggregators out.

I’m identifying additional UK game retailers beyond the usual major chains, including ShopTo, The Game Collection, HMV, CeX, Argos, Smyths, Currys, and marketplace options. I’m also checking first-party digital stores and deal communities.

Refined retailer research

I’m broadening the shortlist beyond major chains by checking UK-focused communities and retailer pages. I’m considering ShopTo, The Game Collection, HMV, CeX, Very, AO, Rarewaves, John Lewis, Epic, GOG, Ubisoft Connect, and EA.

Expanded deal sources

I’m narrowing this to worthwhile first-party retailer pages rather than aggregators. The strongest additions appear to be ShopTo, The Game Collection, HIT, HMV, John Lewis, Very, Rarewaves, and Costco, with CeX serving pre-owned pricing.

Prioritized direct sources

I’m checking official pages for John Lewis, Asda, ShopTo, The Game Collection, HIT, and Rarewaves, while separating genuine retailer listings from aggregators. I’m also considering direct digital storefronts such as Epic, GOG, Ubisoft, EA, Xbox, PlayStation, and Nintendo.

Verified retailer coverage

I’m assembling a practical shortlist from retailer pages and Reddit suggestions, prioritizing direct sale or catalogue pages. I’m distinguishing reliable additions—ShopTo, TGC, HIT, Rarewaves, HMV, John Lewis, and Asda—from weaker or redundant options.

Mapped deal sources

I’m separating strong additions from low-yield possibilities: ShopTo, The Game Collection, HIT, Rarewaves, HMV, and Very look most useful. John Lewis, Asda, AO, and Costco seem secondary, while direct platform stores cover digital deals.

I’m separating physical, used, and digital channels. Strong additions are ShopTo, The Game Collection, HIT, Rarewaves, HMV, and Very; CeX and eBay fit used games, while Epic, GOG, Ubisoft, and EA cover first-party digital deals.

I’m grouping the strongest recommendations by use case: ShopTo, The Game Collection, HIT, Rarewaves, HMV, and Very for new physical games; CeX and eBay for used stock; and first-party digital storefronts for platform-specific offers.

I’m prioritizing The Game Collection, HIT, ShopTo, HMV, and Very as the strongest additions. Rarewaves is worth testing, while John Lewis is lower-yield. I’m treating CeX and eBay separately for used stock, not standard new-game discounts.

Finalized coverage and ranked prioritized retailer options

I’m adding HMV, Very, ShopTo, The Game Collection, and HIT first. Rarewaves is worth testing; John Lewis is lower-yield. I’m keeping CeX and eBay separate for used stock, while GOG and Epic cover non-Steam digital deals.

I’m prioritizing retailer-owned listings: HMV and Very look strongest beyond the usual stores, followed by The Game Collection, HIT, ShopTo, and Rarewaves. John Lewis is lower-yield; CeX and eBay belong in a separate used-game category.

Prioritized additions and identified worthwhile sources

Searched 15 websites

Inspected CeX API endpoints

I’m adding CeX as a useful pre-owned source because its search system exposes stock and pricing, while HMV, Very, The Game Collection, HIT, ShopTo, and Rarewaves remain the strongest new-game retailer additions.

I’m treating Reddit as a lead generator, not the data source. The strongest additions are HMV, Very, The Game Collection, HIT, ShopTo, and Rarewaves; CeX is useful separately for pre-owned stock and pricing.

I’m treating Reddit as a lead generator, not the data source. The strongest additions are HMV, Very, The Game Collection, HIT, ShopTo, and Rarewaves; CeX is useful separately for pre-owned stock and pricing.

I’m adding SimplyGames to the shortlist alongside ShopTo, The Game Collection, HIT, HMV, and Very. I’m treating John Lewis as lower priority, while CeX and eBay remain separate pre-owned sources.

Reddit points toward The Game Collection, HIT, ShopTo, HMV, Very, John Lewis, Argos, Smyths, Currys, Asda, and AO. I’d prioritize HMV, Very, SimplyGames, and CeX; Asda/AO look lower-yield without dedicated games-deal listings.

I’m adding HMV, Very, The Game Collection, HIT, ShopTo, and SimplyGames. Reddit repeatedly surfaces these alongside Smyths, Currys, and Amazon; CeX is worthwhile separately for pre-owned price changes. HMV and Very look strongest for extra deal volume, while John Lewis is lower priority.

I’m finding Reddit support for The Game Collection, HIT, ShopTo, HMV, Very, John Lewis, Asda, and AO. The strongest additions are HMV, Very, SimplyGames, and CeX; Asda/AO lack a clean dedicated deals feed.

Mapped and prioritized UK retailer sources

Searched 3 websites

</details>

Reddit has turned up a better set of leads than r/GameDeals. The useful discussions are in `r/Switch`, `r/PlayStationUK` and `r/NintendoUK`, where UK buyers compare actual physical retailers.

Two particularly useful findings\:

That identifies several additional sources worth indexing.

## Additional UK retailers

**1\. HMV - high priority**

[Gaming Offers](https://hmv.com/Store/Gaming/Gaming-Offers)

[Games Clearance](https://hmv.com/store/hmv-offers/games-clearance)

Around 395 gaming offers, with explicit old/new prices. Covers PlayStation, Xbox and Nintendo, including accessories.

Good source of structured discounts

---

**2\. Very - high priority**

[Gaming Games - All Offers](https://www.very.co.uk/browse/gaming-games/offers--all-offers)

Around 240 offers. Useful filters for console, game title, discount percentage and boxed products.

Excellent catalogue for automated extraction

---

**3\. The Game Collection**

[Sale](https://www.thegamecollection.net/collections/sale)

[Special offers](https://www.thegamecollection.net/pages/offers)

Around 300 sale products. Current and previous prices, platform categories and special promotions.

---

**4\. HIT (formerly Base)**

[Sale catalogue](https://hit.co.uk/collections/sale)

Around 128 products. SKU, stock status, previous price, current price and discount percentage.

Its `/collections/sale` URL structure makes Shopify's collection endpoints worth investigating.

---

**5\. SimplyGames**

[PS5 games, cheapest first](https://www.simplygames.com/ps5/games?filter=price-low-high)

[Nintendo Switch games](https://www.simplygames.com/nintendo-switch/games)

Another specialist retailer. Product listings expose crossed-out prices and reduced prices.

---

**6\. ShopTo**

[ShopTo UK](https://www.shopto.net/en/)

Digital Nintendo, Xbox and PC products as well as physical games. Its site navigation explicitly includes a PC Digital Sale section.

---

**7\. John Lewis**

[Video Games - Special Offers](https://www.johnlewis.com/browse/special-offers/video-games/_/N-eeoZno8f)

Smaller catalogue, but sometimes unusually competitive prices on Nintendo and PlayStation games. Some are price-matched rather than genuine reductions.

## 8\. CeX - a different kind of deal source

This is particularly interesting for pre-owned and retro games.

CeX has an actual public search backend powered by Algolia.

(First-party search endpoint identified)

```http
POST https://search.webuy.io/1/indexes/*/queries
Content-Type: application/json

{
  "requests": [
    {
      "indexName": "prod_cex_uk",
      "params": "query=zelda&hitsPerPage=50"
    }
  ]
}
```

Useful fields\:

```text
boxName
boxId
sellPrice
previousPrice
priceLastChanged
stores
ecomQuantity
categoryName
```

`previousPrice` and `priceLastChanged` are especially useful for detecting CeX price reductions. You can also monitor new stock and online availability.

The old CeX endpoint `wss2.cex.uk.webuy.io/v3/boxes` now returns 403; the Algolia search endpoint is the more interesting route.

Technical reference: [CeX public search implementation and endpoint analysis](https://github.com/casareanderson/cex-uk-prices)\. The endpoint was tested against the UK search index in October 2026.

## 9\. Lower-priority candidates

| Retailer  | My assessment                                                                                      |
| --------- | -------------------------------------------------------------------------------------------------- |
| ASDA      | Reddit mentions it, but I haven't identified a useful current gaming-sale catalogue.               |
| AO        | Worth watching for consoles and gaming hardware, less so individual games.                         |
| eBay UK   | Excellent for used-game bargains and auctions, but marketplace pricing rather than retailer sales. |
| Vinted    | Pre-owned bargains; no verified public deals feed.                                                 |
| Costco UK | Occasional console bundles and hardware, not a broad games catalogue.                              |

## My resulting source shortlist

For a local automated monitor, these are the additional sources I'd put into the collection\:

| Source              | Data to collect                                  |
| ------------------- | ------------------------------------------------ |
| HMV                 | Current and previous prices                      |
| Very                | Current and previous prices, discount percentage |
| The Game Collection | Sale listings                                    |
| HIT                 | Sale listings and stock                          |
| SimplyGames         | Current and previous prices                      |
| ShopTo              | Digital and physical offers                      |
| John Lewis          | Reduced-price products                           |
| CeX                 | Price changes and newly available stock          |

I would not treat every mention of a retailer on Reddit as evidence of a useful feed. HMV, Very, TGC and HIT have actual sale catalogues; CeX has a much more interesting underlying search API. Those are the strongest additions from this investigation.
