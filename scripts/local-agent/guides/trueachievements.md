# TrueAchievements ownership/access evidence

Reference implementation: `../collect-trueachievements-collection.mjs`

TrueAchievements is not a storefront entitlement API or receipt source. Its collection rows are still useful user-visible evidence: an explicit Owned/Games with Gold label is durable-ownership evidence for title-level suppression, Game Pass/EA Play-style labels are subscription/access evidence, and earned achievements corroborate that the account has played the achievement list. Do not turn these rows into product-ID or receipt claims. Prefer first-party exact-ID rows where they exist; use TrueAchievements only to add otherwise-unevidenced titles or as corroborating evidence.

Observed collection procedure:

1. Use the existing authenticated tab at `https://www.trueachievements.com/gamer/<gamertag>/gamecollection`.
2. The visible Export control may require a paid/pro account. Do not assume it is available.
3. Paginate with the page's own controls. They call `AJAXList.Buttons('oGameCollectionP','<page>')` and issue POST XHRs to the same page with `executeformfunction&function=AjaxList&params=...`. Do not copy/replay those parameter strings outside the browser session.
4. Extract the rendered table rows: TrueAchievements row/game ID where exposed, title, game URL, platform icon label, TA/GS/achievement counts, completion percent, rating, time played, started/completed/last-win text, ownership label, play status and notes/contest indicators.
5. Ownership labels include values such as Owned, Xbox Game Pass, PC Game Pass, EA Play, Games with Gold and deprecated Game Pass states. These are TrueAchievements/user/site labels, not Microsoft entitlement records.
6. Keep the raw platform variant in evidence. TrueAchievements often uses trailing parenthetical platform/region/year labels to distinguish achievement lists; when importing for cross-store ownership suppression, strip those source-specific disambiguators from the canonical title, retain the raw title as metadata/alias, and dedupe titles already evidenced by first-party rows. Do not use fuzzy matching to make them fit.

## Incremental collection

The collection UI exposes rich sort controls, including date started/completed, last unlock and last scanned, but those are activity/achievement orderings rather than acquisition order. Hidden form fields such as `oGameCollection_Order` and `oGameCollection_Page` therefore do not provide a safe ownership checkpoint. Rows are also mutable: users can exclude/re-include games, subscription labels can change and achievement state is expected to change. Use full scans as the reconciliation mechanism and do not create an incremental stop rule from achievement activity.
