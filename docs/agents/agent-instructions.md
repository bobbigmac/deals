# Deals user-controlled agent guide

This is the entrypoint for a user-controlled local agent. It is an index to the machine-readable resources, not a substitute for reading the resource that matches the task.

Deals is a static UK/GB, `en-GB`, GBP-oriented games-deals dashboard. Public deal data is generated server-side; reader libraries and preferences remain in the reader's browser or files. The site does not provide account access and must never receive credentials, cookies, tokens, payment data or unrelated personal data.

## Read the resource for the task

| Task | Resource |
| --- | --- |
| Discover the machine-resource graph programmatically | [Agent layer index](./agent/index.json) |
| Produce or inspect canonical library JSON | [Library import format and workflow](./agent/library-import.md), then [ownership.schema.json](./ownership.schema.json) and [ownership.example.json](./ownership.example.json) |
| Operate an already-open Deals page | [Browser API](./agent/browser-api.md) |
| Use Chrome DevTools Protocol safely | [Browser/CDP operating rules](./agent/browser-cdp.md) |
| Understand exact/title/alias ownership matching | [Library matching rules](./agent/matching.md) |
| Collect account-library evidence from a supported storefront | [Local collector index](./agent/local-agent/index.json), then the linked guide and collector implementation for that storefront |
| Resolve title-only rows through offline reference catalogues | [Catalogue lookup rules](./agent/catalogue-lookups.md) |
| Fetch one Xbox review context only when asked | [Xbox review lookup](./agent/xbox-review-lookup.md) |

## Non-negotiable boundaries

- Use only evidence the user explicitly asks you to inspect.
- Keep personal library rows, raw evidence, account identifiers and private output paths out of public artifacts.
- Do not bypass login, consent, CAPTCHA or bot controls. Stop and ask the user.
- Do not collect or transmit credentials, cookies, tokens, payment information or unrelated personal data.
- Prefer exact storefront IDs. Label title-only evidence accurately rather than guessing IDs.
- Do not treat subscription access, installation, in-game content, gift-recipient rows or family sharing as proof of durable ownership.
- The standalone collectors are reference implementations for local execution. The Deals browser client never imports or executes them.
- For ownership updates, scan one storefront at a time and use the collector's documented checkpoint/incremental mode where available. Do not invent incremental ordering where a guide says full-scan-required.

After reading the task-specific resource, report uncertainty and rejected/unresolved rows explicitly instead of smoothing over them.
