# Deals browser API

Use `window.dealsAgent` in an already-open Deals page after the page has booted. It is the formal user-controlled-agent boundary. Do not scrape pixels, synthesise large numbers of clicks or treat the DOM as the primary write API.

## Methods

```js
await window.dealsAgent.instructions()
await window.dealsAgent.agentIndex()
await window.dealsAgent.schema()
await window.dealsAgent.summary()
await window.dealsAgent.importState(objectOrJsonText, { source: 'cdp', merge: true })
await window.dealsAgent.exportState()
await window.dealsAgent.exportBundle()
await window.dealsAgent.dataStats()
await window.dealsAgent.matchLibrary()
await window.dealsAgent.setDealState('xbox:gb:<product-id>', 'owned')
await window.dealsAgent.setDealState('steam:gb:<appid>', null)
await window.dealsAgent.items()
await window.dealsAgent.lookupCatalog('cyberpunk', { source: 'xbox', limit: 5 })
```

`instructions()` returns the concise router text. `agentIndex()` returns the machine-readable resource graph with document hashes, source paths and related implementation files; follow the document for the task instead of treating the router as a complete prompt. `schema()` returns the canonical ownership schema.

`window.dealsLibrary` remains as a narrower compatibility API:

```js
window.dealsLibrary.importState(objectOrJsonText, { source: 'cdp', merge: true })
window.dealsLibrary.exportState()
window.dealsLibrary.clearState()
window.dealsLibrary.summary()
window.dealsLibrary.matchLibrary(items)
```

## CDP expression encoding

When passing JSON as text through a CDP expression, stringify twice:

```js
const expression = `window.dealsAgent.importState(${JSON.stringify(JSON.stringify(libraryDocument))}, { source: 'cdp', merge: true })`;
```

Use `Runtime.evaluate` with `returnByValue: true` and `awaitPromise: true`. Any standards-compliant CDP client can do this; helper scripts are conveniences, not workflow dependencies.

## Interpret results

Inspect the resolved return value. Report `rejected`, `rejectionReasons` and low-confidence matches to the user instead of assuming success. If `catalogResolution.unresolvedRows` is non-empty, write that private dump in the user's private workspace, read it yourself as the operator/LLM, curate explicit name-to-name `aliases`, and re-import. Do not solve the dump with fuzzy scoring, prefix acceptance or ID-prefix inference.

`exportState()` is the canonical library document. `exportBundle()` returns a `bobdavies.deals/client-export/v1` backup object containing library state, settings and aggregate data statistics. Save it locally as JSON or zip it outside any public repo. `dataStats()` returns only counts/bytes/provenance/matching effects, not raw library rows.

## Route boundaries

- `/` is the Deals browser. Deal cards and filters belong to that route.
- `/library/` is the paginated local owned-library browser, deduplicated across storefronts. It has independent filter state.
- `/settings/` is the data-management surface for CDP operating guidance, canonical state upload/download/clear tools, source status and aggregate data accounting. Its upload control merges an already canonical export for manual transfer; newly collected evidence and larger imports belong in this API rather than raw paste/upload workflows.

Do not use the public Deals page as a multi-site scraping runtime. Account/storefront collection belongs to the standalone local-agent collectors indexed through `./local-agent/index.json`.
