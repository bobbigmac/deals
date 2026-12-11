# Local-agent acquisition guides

These guides document the observed evidence contract for each supported account/library surface. They are paired with the standalone collector implementations in the parent directory.

Read the guide for the specific source before running or modifying its collector. Storefronts change; verify the current rendered page before trusting selectors or endpoint fields. Keep improvements generic: no operator account names, owned titles, personal counts, credentials, cookies, tokens, private output paths or collected rows in public copies.

## Guides

- [Steam](steam.md)
- [Xbox and Microsoft account orders](xbox-microsoft.md)
- [Google Play](google-play.md)
- [GOG](gog.md)
- [Epic Games Store](epic.md)
- [itch.io](itch.md)
- [Amazon Luna / Prime Gaming claims](amazon-luna.md)
- [PlayStation](playstation.md)
- [Nintendo](nintendo.md)
- [TrueAchievements](trueachievements.md)

Collectors write personal output only to the operator-selected private directory. Raw output may still contain personal game titles, order IDs, dates and account-linked metadata even after credential/token redaction. Keep it private.

Where a guide documents an incremental checkpoint, use it: scan one storefront at a time, stop after checkpoint overlap, and merge into the private baseline. Where it says full-scan-required, do not invent a watermark from activity, playtime, install state, achievements or row order that is not acquisition order.
