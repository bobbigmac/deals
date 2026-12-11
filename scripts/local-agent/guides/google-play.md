# Google Play ownership evidence

There is currently no standalone browser/CDP Google Play collector in this directory. The intended repeatable export path is Google Takeout, limited to Play Store purchases data:

1. Ask the user to open `https://takeout.google.com/` themselves.
2. Choose **Deselect all**.
3. Select only **Google Play Store**. If Google's data-type selector offers narrower objects, include only purchases/purchase history.
4. Download and unzip the export locally.
5. Read only `Takeout/Google Play Store/Purchase History.json`.

Do not process Order History, Devices, Installs, Play Settings, payment-method details, purchaser names, gift information or unrelated Takeout content for this site. Purchase rows often look like:

```json
{
  "purchaseHistory": {
    "doc": { "documentType": "In App Item", "title": "Example item (Example Game)" },
    "purchaseTime": "2024-08-17T04:16:53.500Z",
    "invoicePrice": "£1.99"
  }
}
```

Takeout purchase rows normally expose title/document type, not the Android package ID. Do not invent a package ID. Keep app/game rows as title evidence and, when the user wants exact IDs, resolve titles one at a time through the Play Store search/details page or an already available local inventory; package IDs are the `id=` values in Play Store URLs. In-app purchases and subscriptions are evidence about that item/plan, not automatic proof that the user owns the base game. Record ambiguous cases as `uncertain` rather than hiding valid deals incorrectly.

If the user already has a saved Google Play library/order HTML capture, parse it offline rather than refetching it. Library cards link directly to `https://play.google.com/store/apps/details?id=<package>` and provide package ID/title/developer; order rows can add purchase date and price. Preserve free-install/library evidence separately from paid-order evidence.

## Incremental collection

Takeout purchase rows have purchase timestamps, but there is no repeatable browser/CDP collector or server-pagination contract in this directory. Treat each export or saved-library capture as a full snapshot and reconcile exact package IDs/title evidence offline. Do not infer acquisition order from installed status, play activity, review dates or alphabetical/library presentation order.
