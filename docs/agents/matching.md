# Library matching rules

The browser applies ownership/subscription/rejection state locally. Matching is deliberately conservative because false ownership suppression hides deals the user may want.

1. Exact `store` + `id` is the strongest match.
2. Exact `store` + normalized title is next, including explicit operator-supplied aliases.
3. Exact cross-store normalized title/alias matching is intentional ownership suppression: if the user owns a game anywhere, the dashboard does not need to tell them it is on sale elsewhere. This is title-level ownership evidence, not a claim that two storefront SKUs are identical.
4. Ownership matching additionally normalises only simple storefront packaging suffixes: explicit platform labels such as `(PC)`, `Windows`, `PS4 & PS5` or `Game Preview`, and common edition labels such as Standard/Deluxe/Premium/Definitive/Complete/Ultimate/Special/Anniversary/GOTY/Gold/Platinum/Enhanced/Console Edition. It does not strip subtitles, remaster/remake markers, sequel numbers, bundle names or DLC/pass wording. Those cases remain exact-only unless the operator supplies an explicit alias.
5. Offline catalogue ID resolution accepts exact normalized titles and explicit aliases only. It never accepts prefix/fuzzy matches automatically because sequels, editions, bundles and DLC often share the start of a title.
6. Manual actions in the browser outrank generated lower-confidence matches.

Exact same-title sales in multiple storefronts may display per-store price chips. That comparison is exact-title sale comparison, not SKU identity matching.

Unresolved title-only rows should be written to a private review dump. The operator/LLM should read that dump and curate explicit aliases or evidence-specific decisions. Do not use fuzzy scoring, automatic prefix acceptance or numeric ID-prefix inference to force a match.
