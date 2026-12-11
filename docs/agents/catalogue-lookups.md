# Offline catalogue lookups

`data/manifest.json` may list lazy catalogue artifacts under `data/catalog/`. These are compact ID/title/platform lookups derived from public store-listing snapshots. They are reference data, not current price data.

Use them to:

- resolve a title-only Xbox/PlayStation/Nintendo row to candidate storefront IDs;
- inspect exact normalized-title or explicitly aliased candidates;
- report absence explicitly when the offline catalogue does not know a title.

Do not:

- treat catalogue prices as current;
- treat catalogue presence as ownership evidence;
- use fuzzy or prefix matching to choose an ID;
- bulk-refresh the catalogues from a client-side agent.

Exact live sale data remains in the manifest-listed market JSON files. Catalogue lookup behavior in the browser is exposed through `window.dealsAgent.lookupCatalog()`; import-time resolution is reported through `catalogResolution` in the import result.

## Xbox detail lookup

Useful live detail lookup for one modern Xbox product ID:

```text
https://displaycatalog.mp.microsoft.com/v7.0/products?actionFilter=Browse&bigIds={PRODUCT_ID}&market=GB&languages=en-GB&fieldsTemplate=details
```

Fetch one product or a small batch only when the user asks for that resolution. Do not bulk refresh the whole catalogue from a client-side agent.
