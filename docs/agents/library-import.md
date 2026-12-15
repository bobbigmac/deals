# Library import format and workflow

The canonical state document is `bobdavies.deals/library/v1`. The machine-readable schema is published at `../ownership.schema.json` when this file is deployed under `/deals/agent/`; a minimal downloadable canonical file is at `../ownership.example.json`.

```json
{
  "schema": "bobdavies.deals/library/v1",
  "generatedAt": "2026-12-10T04:00:00.000Z",
  "agent": { "name": "your-agent-name", "version": "1" },
  "items": [
    {
      "store": "steam",
      "id": "1091500",
      "title": "Cyberpunk 2077",
      "state": "owned",
      "confidence": "exact-id",
      "evidence": { "type": "local-steamapps", "detail": "steamapps/appmanifest_1091500.acf" }
    }
  ],
  "preferences": []
}
```

## Item rules

- Every item needs `store`, `state`, and at least one of `id`, `title` or `dealKey`.
- Valid states: `owned`, `subscription`, `wishlist`, `ignored`, `watch`.
- Prefer exact storefront IDs. Use title-only entries when IDs are unavailable and mark confidence accordingly.
- `aliases` are explicit operator/LLM-curated alternative names for the same ownership concept. They are name-to-name associations, not claims that two SKUs are identical and not a licence to guess IDs.
- Do not include cookies, tokens, credentials, email addresses, payment information or unrelated personal data.
- Installed software is evidence of installation, not always proof of purchase. Use `evidence.type` accurately.
- Do not mark subscription access as permanent ownership. Use `subscription`.
- `acquiredAt` is evidence-backed acquisition/claim/purchase time. `updatedAt` or `importedAt` is ingestion bookkeeping; never present ingestion time as acquisition evidence.

## Evidence quality rules

- `owned`: the user owns a durable copy/licence.
- `subscription`: access depends on Game Pass, PS Plus, Nintendo Switch Online, Play Plus or another subscription.
- `wishlist`: positive interest; does not hide a deal.
- `watch`: stronger monitoring intent; does not hide a deal.
- `ignored`: explicit rejection/disinterest; hidden by default.
- Installed evidence is installation evidence, not automatically purchase evidence.
- Cross-store title matches are only supporting evidence and must remain visible as lower confidence.

## Producing the document

Use only evidence the user explicitly asks you to inspect. Prefer exact IDs, but do not fabricate them: a clearly labelled title-only entry is better than a guessed ID. Preserve acquisition evidence in `evidence.type`/`evidence.detail` without copying sensitive raw export rows.

For supported storefront/account surfaces, use the standalone local-agent collectors indexed at `./local-agent/index.json` and read the guide linked for that source. Collector output is evidence, not automatically canonical import state: downstream import must preserve the distinction between ownership, subscription access, transaction evidence, installation and heterogeneous claim rows.

Operate one storefront at a time. Where that collector's guide/index entry advertises incremental support, let the collector use its private checkpoint instead of re-ingesting every page; use `--scan-mode=full` only when a reconciliation scan is justified or the guide says no acquisition checkpoint exists. Incremental scans merge additions/overlap into the prior baseline and must never be used as evidence that absent older rows were revoked. Weak-overlap storefronts such as GOG and PlayStation still require periodic full scans; mutable current-access surfaces such as the Xbox web library are full-scan reconciliation surfaces rather than purchase ledgers.

## File handoff

A canonical JSON file is a useful local handoff artifact for an agent and can also be transferred manually between the user's devices. The Settings upload control is only for such an already canonical export and merges it into existing browser state. Do not ask the user to paste or upload raw storefront exports. Convert evidence first, strip credentials/payment/purchaser/gift/device data, and preserve only the canonical fields. Include `acquiredAt` only when the source establishes an acquisition/claim/purchase time; use `importedAt`/`updatedAt` for ingestion bookkeeping instead of guessing acquisition time.

## CDP import

When the user already has a Deals page open in a CDP-enabled browser, use the formal browser API documented in `./browser-api.md`. If evidence was written to a local canonical JSON file, read that file locally and pass its object/text to `window.dealsAgent.importState` through CDP. Inspect the return value and report rejected rows, rejection reasons, low-confidence matches and unresolved catalogue rows instead of assuming success.
