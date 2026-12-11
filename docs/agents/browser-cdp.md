# Browser/CDP operating rules

Use the user's existing browser and debugging endpoint rather than a fresh or contextless scrape.

1. Ask the user which browser/profile and tab to use. If they already opened the target page, keep that tab.
2. Chromium-family browsers are commonly launched with `--remote-debugging-port=9222`; the endpoint must remain bound to localhost only.
3. Verify the endpoint with `curl http://127.0.0.1:9222/json/version` or `/json/list`. If it fails, ask the user to relaunch their browser with debugging enabled rather than working around it.
4. List targets with `/json`, choose the existing `type: "page"` target by URL/title/target id, and connect to that target's `webSocketDebuggerUrl`. Do not open a replacement tab unless the user explicitly asks.
5. Use `Runtime.evaluate` with `returnByValue: true` and `awaitPromise: true` for page API calls and structured page-state reads.
6. Prefer reading DOM/React state and using the page's own controls over screenshots or synthetic bulk clicking. Screenshots are optional verification evidence, not the primary data source.
7. Capture network traffic for provenance, but never persist cookies, authorization headers, bearer/id tokens, CSRF tokens or replayable session URLs.
8. Use serial, human-plausible pacing. Back off or stop on HTTP 401/403/418/429, CAPTCHA/bot checks, unusual redirects or repeated network failure.
9. Do not assume a hard-coded helper path or copy one user's private tooling/folder layout into a public workflow.

Do not expose the debugging port beyond localhost. If a login/captcha/consent wall appears on a storefront evidence page, stop and ask the user to complete it; do not attempt bypasses.

When operating on the Deals page itself, use the formal API in `./browser-api.md`. When operating on external storefront/account pages, use the source-specific guide and standalone collector linked from `./local-agent/index.json`.
