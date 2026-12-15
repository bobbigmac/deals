# PSprices UX provenance

Explored on 2026-12-10 through the user's existing Brave session using CDP. The same already-open Xbox tab was used throughout. No account access, credential use, automated crawling or batch fetching was involved. The page was read primarily as DOM/HTML/text. One display-mode change to Table and one return navigation were performed; no CAPTCHA appeared.

Starting page:

```text
https://psprices.com/region-gb/collection/all-discounts?platform=XOne
```

Observed state: `All discounts - Xbox`, GB region, 1,173 results, "Updated every hour", 36 cards on the first page, pagination to 33 pages.

## High-level page structure

- Header search is scoped to the current collection: `GET .../collection/all-discounts` with `q` plus hidden `platform`.
- Platform switching is a horizontal chip row: PS5, PS4, Xbox, Switch, Switch 2, iOS, Meta Quest, Epic, Steam.
- There is a `Revert to defaults` link beside those chips.
- The toolbar contains:
  - current sort menu (`Last update` initially);
  - `View` menu;
  - `Filter` button with an active-filter count;
  - applied filter chips and `Clear all`.
- Filters are GET form state rather than client-only state. Filter/sort/view/page all live in the URL.

## Filter model

The filter panel is grouped into clear semantic sections:

| Section | Controls observed |
| --- | --- |
| Price and discount | `price_min`, `price_max`, `discount_min`, `discount_max` |
| Content type | `show=games,addons`, `show=games`, `show=addons`; `addons_owned` for DLC only for owned games |
| Content type / taxonomy | `genres`, release year min/max |
| Ratings | minimum Metacritic, OpenCritic, OpenCritic player score; rating logic either/both |
| Languages | spoken/audio language and screen/text language |
| Publisher | typeahead publisher constraint |
| Features | in Game Pass/PS Plus, has demo, VR1 only, VR2 only |
| Where to play | available on console, PC only, Play Anywhere |
| In list | favorites only, show removed from store, announcements only, only with prices |

Important UX qualities:

- the groups are task-oriented rather than a flat field dump;
- range filters have explicit min/max;
- personal-library filters are grouped separately as `In list`;
- platform-feature filters are separate from ownership state;
- the active filter count is visible before opening the panel;
- applied filters become chips with a clear-all escape hatch;
- the form has both Reset and Apply, so editing filter controls does not unexpectedly re-run the query on every keystroke.

## Sort model

Observed sort links:

- Last update
- Price
- Price PS+/Gold
- Discount, %
- Discount, $
- Discount end date
- In-store discount
- Retail price
- Likes
- Hidden
- Popularity
- Popularity over 30 days
- Name
- Metacritic
- OpenCritic
- OpenCritic: players
- AppStore
- Addictiveness
- Time to platinum
- Platinum, %
- Stack versions
- Stack difficulty
- Quick version
- Date added
- Release date

Useful distinction: `Discount, %` and `Discount, $` are separate sorts. Percentage favours cheap shovelware; absolute saving favours expensive games with meaningful money off. A deals dashboard needs both.

Many sorts are not generally applicable to this project because they depend on PSprices account/community data or trophy metadata. They should not be copied blindly.

## Last-update grouping evidence

Follow-up read-only CDP inspection on 2026-12-15 used the already-open `all-discounts?platform=XOne` tab without navigating or activating it. In `Last update` order the result list opens with a full-width sticky day row before the cards: a `<time datetime="2026-12-15T04:24:29+03:00">December 15</time>` label plus secondary `Updated 7 hours ago` text. The card grid is a child of the same listing structure, so the date row is list grouping chrome rather than per-card metadata. This is the relevant pattern for this project: descending change-day groups, visible date separators, and stable ordering inside each day rather than reshuffling every time a continuing sale is re-verified.

## View modes

Observed view modes:

- Cards
- Table
- Reddit
- VK

Cards are media-first and scan well visually. Table is dense but still only three columns: Name, Price, Last update. The price cell carries current price, original price, discount percentage, best-price flag and end time. Reddit/VK are export/share representations rather than primary browsing interfaces.

## Card anatomy

A representative Xbox card contains:

- platform strip with Xbox branding;
- square cover image, using a blurred enlarged copy of the same image as backdrop;
- discount badge overlaid on the image;
- title;
- current price and original price;
- sale end time;
- quality flag such as `New best price` or `Best price`;
- feature chips such as `X|S`, `Play Anywhere`, `Pass`;
- Metacritic/OpenCritic score links where available;
- lazy retail-summary fragment;
- four compact action buttons above the card:
  - notifications (`subscription` action);
  - favourite/like;
  - ownership (`add_circle`);
  - hide (`visibility_off`).

The action model is important: notification/watch, favourite, ownership and hiding are distinct states. They are not interchangeable. PSprices dims hidden items rather than deleting them from the dataset.

The buttons are visually icon-only and, in the observed HTML, expose material-icon text such as `notifications` or `favorite` rather than strong accessible labels. This project should do better with real text or accessible names.

## Price-quality signals

`New best price` and `Best price` are among the most useful pieces of information on the page. They answer whether a discount is meaningful rather than merely present. The project does not need to become a full price-history archive to support a version of this: a small per-item `lowestObservedMinor`/timestamp scalar in cache is enough to distinguish:

- first time seen at this price;
- equal to lowest observed price;
- below previous lowest observed price;
- ordinary sale price.

That is compatible with the current-deals retention policy because it is one small derived scalar, not an unbounded price timeseries.

## Applicable design lessons for this dashboard

Copy the underlying model, not the clutter:

1. Keep search scoped to the loaded deal corpus and make filter state shareable through the URL.
2. Show active filter count and applied filter chips with clear all.
3. Group filters by task:
   - price/discount;
   - store/platform/features;
   - content type/genre where source data is reliable;
   - personal list state.
4. Support both percentage discount and absolute money saving sorts.
5. Include `ending soon` and `recently changed/updated` sorts; they are more actionable than alphabetical order. Render the changed/updated sort as descending day groups with date separators and use greater discount percentage as the deterministic secondary ordering inside each day.
6. Keep owned/watch/hide as separate personal states. `wishlist` can represent favourite-like positive interest, while `watch` is closer to notification intent.
7. Do not hide ignored items by destruction. Hide them by default but make "show ignored" explicit.
8. Add compact cards for scanning plus a dense table view later. Do not pretend the table needs to expose every field.
9. Add a small lowest-observed price marker during merge so deal quality can improve as cache history accumulates.
10. Do not copy rating/language/trophy sorts until the underlying data exists reliably across sources.

## Suggested initial control set for this project

Near-term feasible without inventing metadata:

- search;
- store checkboxes;
- platform/feature filter where present (`Xbox`, `PC`, `Play Anywhere`, `PS4`, `PS5`, `Switch`, `Switch 2`);
- price min/max;
- discount min/max;
- content kind (game/bundle/DLC/unknown) where reliable;
- subscription-included toggle;
- personal state filters: owned, subscription, wishlist/watch, ignored;
- sort: store order, ending soon, largest percentage, largest absolute saving, lowest price, recently changed, title.

Later, only if source quality supports it:

- genre;
- release year;
- publisher;
- review score;
- language;
- retailer/fulfilment/stock/condition.
