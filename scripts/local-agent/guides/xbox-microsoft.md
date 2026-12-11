# Xbox and Microsoft account ownership evidence

Reference implementations:

- `../collect-xbox-access-library.mjs`
- `../collect-ms-orders.mjs`

Useful evidence:

- the Xbox web library already open in the user's browser at `https://play.xbox.com/library?tab=fullLibrary`;
- Microsoft account order history the user explicitly opens at `https://account.microsoft.com/billing/orders?period=SevenYears&type=All`;
- installed games under XboxGames or Microsoft Store package state;
- title-only rows resolved against the manifest-listed offline Xbox catalogue artifact or, for one as-needed detail lookup, the documented DisplayCatalog endpoint.

The Xbox web library is an access/entitlement surface, not a complete console-owned-games export. Do not treat its **Owned** count as total account ownership: the web surface appears cloud/Play Anywhere/ROG-Ally oriented and can be much smaller than the console's owned-library count. Collect what is visible, mark the coverage gap, and use order history plus TrueAchievements-style title-level evidence to fill labelled gaps without pretending either is a complete entitlement export.

## Xbox web library

1. Use the existing authenticated browser tab through CDP. Do not open a fresh tab or replay requests with copied cookies.
2. Click the library's own catalog filters: All, Owned, Game Pass, EA Play, Ubisoft+, Games with Gold and Hidden. Record each count and membership rather than summing them; the catalogs overlap.
3. Scroll the virtualized grid serially with short delays. React state on the rows exposes `productId`, entitlement/install flags and rich `productInfo` objects. Preserve exact IDs, titles, publisher/developer, subscription IDs/dates, SKU/package data, installable-on flags, action flags, cloud IDs, product kind/attributes and platform/variant evidence where present.
4. GTA+ may not have a separate visible catalog filter even when it is active. Preserve subscription-product evidence in row metadata; the public GTA+ product ID observed for this surface is `CFQ7TTC0HX8W`.
5. Capture network traffic for provenance, but do not treat zero API requests as failure: much of the SPA state may be preloaded or cached. Do not reconstruct/replay private service calls outside the page.
6. Modern Xbox product IDs are the alphanumeric IDs in product URLs such as `/games/store/<slug>/<PRODUCT_ID>`. Installed package family names are not product IDs.
7. Game Pass/EA Play/Ubisoft+/GTA+ access must become `subscription`, not `owned`. Games with Gold is an acquisition/entitlement layer rather than a current recurring-subscription label: preserve it explicitly in evidence and do not erase it by collapsing everything into a generic state. If Owned and subscription catalogs overlap, preserve both facts in evidence even though the canonical state chooses the stronger durable-owned state.

Microsoft's public Game Pass detection documentation currently names these subscription IDs: `CFQ7TTC0K6L8` Game Pass for Console (retired), `CFQ7TTC10QFD` Game Pass Starter Edition, `CFQ7TTC0KGQ8` PC Game Pass, `CFQ7TTC0K5DJ` Game Pass Essential, `CFQ7TTC0P85B` Game Pass Premium and `CFQ7TTC0KHS0` Game Pass Ultimate. Source: `https://docs.xbox.com/publishing/xstore-commerce/xstore-detecting-game-pass`. Preserve unknown subscription IDs raw rather than inventing labels.

## Microsoft account order history

1. Use the already open order-history tab and scroll the internal `#main-content-landing` container; the window itself may not scroll.
2. The page loads continuation XHRs shaped like `/billing/orders/list?period=SevenYears&orderTypeFilter=All&...&continuationToken=...`. Observe these inside the browser session only.
3. React `orderModel` objects expose order IDs, dates, totals, payment instrument labels and `items[]` with `productId`, title, item type/state, purchase/refund/subscription flags and bundle children.
4. The web UI is limited to the selected seven-year window. Record that limit. Refunded/revoked rows are not ownership evidence until interpreted through `itemState`, `isReturned`, `isCanceled` and related flags.
5. Order history is useful independent purchase/redemption evidence, but still not the complete Xbox console entitlement view.

## Incremental collection

Microsoft order history is the stronger incremental source. It is reverse-chronological by `localSubmittedDate`, exposes exact `orderId` values and follows its own continuation control inside the seven-year window. Rows expose date-only values, so incremental scans re-scan the newest checkpoint date and stop only after loading an older date. Merge by exact order ID. Use full scans periodically because refunds/cancellations and item-state transitions matter.

The Xbox web library does have a **Recently added** sort option, but inspected React rows expose no acquisition/added timestamp. More importantly, it is a mutable access/entitlement surface, not a purchase ledger. Product-ID overlap can help discovery but cannot prove revocation, subscription transition or console-license state. Treat the web access library as a full-scan/current-state collector; use incremental Microsoft order history for additions where possible.
