---
devin-sessionlog: user-input
session_id: wonderful-ditto
session_title: "wonderful-ditto"
created: 2026-12-10 03:36:29 UTC
last_activity: 2026-12-10 11:47:12 UTC
entries: 21
---

# wonderful-ditto

**Only the user's verbatim input.** Machine messages live in the peer transcript file.

*Edits stick: dedupe keys on the `<!-- r:N m:ID -->` marker lines, not the text. To remove an entry permanently, delete its body and change its marker to `<!-- devin-sessionlog:removed m:ID -->` — deleting the marker outright lets backfill re-add it.*

---

<!-- r:0 m:hook:e396ee7e-a474-4ba4-b075-3b0d281bec5b h:43af87d8 -->
### 2026-12-10 03:36:29 UTC

See ChatGPT-Google_Play_Data_Extraction.md and work up something like our other bobdavies projects (have a look around), I basically want a dashboard of "what's on sale atm" with some features for tracking what I own, that includes importing to the client-side from a file generated based on my own box (so the served pages are generic to any user, but I can load in my own library for xbox, steam, play store and maybe nintendo from a text/config/json file definable as needed, so users can point their own agent at the site and it can give them a state-file for their collection, and even cdp it into their browser, instead of needing flag everything individually. The main logic should run from an action on github and serve via github pages like the blog site's build and the news site (html is mostly prebuilt and updated live via dupe data/json so the root page has content that is generic INSIDE the html, while the site can then update to the user's own config as neeed. Explore, write up a readme, use the github cli to make a public repo called "deals" (we might add stuff other than games, it's just games initially). READ the neighbouring projects first, they have build patterns I like and expect you to model this project around. No "simpler solution", I've given you specific instructions, don't phone it in.

---

<!-- r:0 m:hook:81515d66-878e-492e-af7c-8fdb9b73ba61 h:a835e474 -->
### 2026-12-10 03:44:23 UTC

you're kinda rushing ahead and losing a lot of knowledge, write more documentation about endpoints, formats found, types of content, bot blocks etc, so you have some provenace around each market's queryability

---

<!-- r:0 m:hook:37425adc-02d2-4a2a-83a5-3cd87ca49667 h:e2efe2b1 -->
### 2026-12-10 03:46:15 UTC

you'll also need more consideration of the data structures that support them, cos I don't want you to just hack a complete rerun every time, see the bobdavies/news for a pretty decent branch-based cache and plan for the dataset to be updateable in blocks that don't violate any github limits. You've been kinda running ahead of yourself, but need to make more sensible infrastructure to support features... this is NOT a prototype, I want some engineering here to make this work sustainably. 

---

<!-- r:0 m:hook:a2ea8de1-5e53-4d50-97f4-0f7f3c84b8fd h:00157385 -->
### 2026-12-10 04:29:22 UTC

you probably don't want to be refetching full details for every sku, especially since most of it doesn't change, and can be often pulled from simple offline caches... See https://github.com/Ephellon/game-store-catalog and/or https://github.com/jamesruddick/xbox-live-marketplace-archive which are imperfect but good enough for backending (we don't care about games that are not on sale, so don't need to reindex the entire store, but might keep our own lists of say sku/pid to name, so the user can search and get SOME information, even if our system doesn't have data on it, it can try to fetch it or tell the operating local-ide-agent what id to check for. Don't try to solve np-hard problems here

---

<!-- r:0 m:hook:2ad1de40-bc6d-4832-98d2-294a0103c2c5 h:bc989d63 -->
### 2026-12-10 04:30:08 UTC

our /home/bobbigmac/projects/xbox-reviews-complaint has some useful context here for fetching reviews as needed, too

---

<!-- r:0 m:hook:c3f0b37f-9a7b-48f6-8049-ef043cfb1a13 h:3dc98c68 -->
### 2026-12-10 04:31:21 UTC

don't worry about licensing, it's only for me, I'll check what's needed, but I'm pretty sure store listings are fair game given the thousands of sites that already relist them

---

<!-- r:0 m:hook:21eafff4-b0e3-4894-b33e-b5c77edf25d2 h:99793644 -->
### 2026-12-10 04:45:30 UTC

use cdp to explore psprices.com as me  (don't spam it, it has bot-blocking dialed up quite high, if you hit a captcha wait for me to complete it and always use only the same tab, i opened a couple for you to use), for looking at what filters/sorts experience makes sense.

---

<!-- r:0 m:hook:559a98b4-c603-4b67-9160-c9e17efe1bfb h:835ee9eb -->
### 2026-12-10 04:48:31 UTC

your image ingestion is pretty poor, and you often end up blind down rabbit-holes... prefer to find and extract the html (you don't need heuristics, YOU are an LLM who can read these pages just fine, better in html/txt than via screenshots)

---

<!-- r:0 m:hook:294795d9-4136-4757-99f5-63335bedb32a h:a1c50876 -->
### 2026-12-10 04:50:52 UTC

the webpage (client-side only) should also contain an exposed-internal API for local-agents to operate, documented IN the page header (search for a common practice, see if one developed yet, but I'm thinking of it as like a metatag  or hidden section in the html AND a formal api inside the client INTENDED to be operated by an agent via local CDP, with file-upload (the file format defined inside the page too) as a fallback for the user who doesn't want to enable cdp but does want their local agent to produce files), it should also include information on how to find the user's real owned games and the games respective IDs from each of the concerned storefronts. Google play should use the takeout path with ONLY the play store purchases entry, I think we documented this in projects/bobdavies/my-links or maybe my-user-scripts, which also has some docs about using CDP that we can include in the machine-layer of the page). attacht he instructions for hte agent to the appropriate backend of the relevant html sections and as comments on the js, assuming the agent is going to first download the html page, and encouter some kind of AGENTS meta-instruction, then the page js/etc where additional and more specific info can be found, don't just dump a wall of text into one block, but the machine instructions BEHIND the user-visible parts that are relevant to the user (don't distract the human with the stuff intended for the machine, just let them know they can direct their local ide/agent at this site for more functionality, their agent can walk them through anything else needed). The information surface of the site should be primarily focused on what deals are available, and each should have a flag for the user to indicate they own it (for simple non-bulk usage) or don't want it (reject). Use a design-style similar to bobdavies my-apps page, borrowing some of the nicer design features of the my-videos subproject... the user here cares about when products they don't own (and have not declared disinterest) are on sale, especially for an all-time lowest-price. 

---

<!-- r:0 m:hook:a1530e09-65e2-41c5-b5a5-3cf3b91a8e8e h:d0d0581d -->
### 2026-12-10 05:32:40 UTC

add an AGENTS.md with all the technical details so far. and a README.md that is just simple human-facing. They will not be expected to run this project, it's only about goals and a top level view of what's included in plain english, and a line at the end that says like For ALL technical info, see AGENTS.md. As far as the user cares, this is an information hub its local ide/agent can use to help maintain an uptodate dash of sales and deals they might be interested in, with known inventory tracking support and a nice UI/UX, we are not a game store, do not ship ads, it's a client-side only 'app' intended to be viewed/browsed by a human, but expected to managed and maintained, IN the client, by a local operater agent, and scripts it writes and runs on behalf of the local human. The 'server' (the github action) is only responsible for collecting deals from a few places, but the human can fork the project and have their agent do whatever they want with it. We are licensed under the CANP (Corporations Are Not People license, a sovereign license, we have a peer project here somewhere which includes it, found it here /home/bobbigmac/projects/sovereign-software-definition/conformant/CANP.md).

---

<!-- r:0 m:hook:a09c3cad-141b-4817-9dbc-8d4fb8954f33 h:2b89fece -->
### 2026-12-10 05:38:15 UTC

we can also plan to add some plugins later to also support sites like https://psprices.com/, the various store wishlists and dekudeals, and can even include some information that helps inform the agent how/where to search for additional deals (like amazon) acting AS the user, but running specific searches the user can register for things that aren't very specific. We will support fetching humblebundle and fanatical.com items for bundles too (maybe r/gamebundles will make a useful proxy for these with some light filtering), tho I think we can run both of those from our backend (I just don't want to build a plugin for everything, if we can tell the user's local agent where to find stuff and how to put it into the dataset, we can also encourage it to wire up a daily cron job or similar). This repo is public but the benefit is encouraging users to build their own systems for these things, we are basically just providing a client that is smart enough to help them do it, without putting every individual user's demands onto a single shared server, when we don't want their data, or anything, if they want to scan for deals on porn or guns I don't care because I don't, and I don't want to know if they do, I just want a nice ui for myself to track new deals that might be of interest to me, without being expsed to unrelated ads I don't care about either. To make the wishlist more useful, we'll also help support having the agent snag lowest-ever prices from say steamdb, isthereanydeal, and other places, by telling it where to find them on the web, not handling it on our server, we do NOT want user data, so it's not our job to remember all prices of every game, ever... we only care about when things are on sale, and keep only the bare minimum of information about seen-games, properly compressed by design, not a complex history of every time we ever smelled it. The client can support much more complex data, and SHOULD be using indexdb either directly or via a real good data manager (iirc, projects/gud-tools has a good example of complex long-term persistence and import/export for save, instead of depending on a server).

I might even consider argos, currys, and other retail stores, target, cex/cashgenerator/cashconverter (and notes about say target/walmart in other markets), but probably best handled by just having YOU browse those sites via cdb to identify their patterns, and logging them as things a local agent might LIKE to add to ITs support tools or its local fork, rather than something we want to disgest.

---

<!-- r:0 m:hook:7605c519-a605-42f9-a13e-5e139b7e8500 h:2f696629 -->
### 2026-12-10 06:04:23 UTC

npm run dev should let run it locally

---

<!-- r:0 m:hook:4bf25d7d-7e67-4cde-b437-f2cf12339738 h:7cf6468c -->
### 2026-12-10 06:05:15 UTC

it can use the same branch-cache as the deployed app, so we're not repeating calls

---

<!-- r:0 m:hook:08408569-9703-4d17-b0c1-1e0bde3e6c92 h:94936ae0 -->
### 2026-12-10 10:56:04 UTC

iirc our news server separates build phase (so we can rebuild on commit) from our daily collect/scrape process. Do we do that properly on this project too? 

If so, good, if not, we should.

Then run an update on local so the cache branch has an appropriate dataset (i.e. the action/ci and local ingestion should be working against the same source). Run it with logging to file, cos I want to be able to see what happened, and be certain we're not hitting 429s or other wierd codes, and that we're scraping responsibly, cos from actions we're VERY like to be botblocked just for operating from a github IP address, so it should also be smart enough to report that reasonably. Again, the news project has some pretty good error/run/state tracking, be sure you didn't just throw together some shit, use good patterns that give us visibility even if/when everything fails

---

<!-- r:0 m:hook:28d8741b-e51a-478c-81c6-262e3fd564ea h:ca1ba504 -->
### 2026-12-10 11:20:18 UTC

`Do not use `--full=true` routinely; it intentionally bypasses freshness/backoff behaviour.` this is going to be ignored, don't let it bypass freshness or backoff states. WE are decidnng th efunctionality here, an exception is allowable but it must be by parameter presence, AND emit a major warning... the entire point is to NEVER query any endpoint any more often than is absolutely necessary, even in development. Most of these nedpoints are pretty permissive because they're stores and have to work, but it's our responsibility to never disregard/ignore/lose any data we fetch, we should always use it properly to be up to date, so our call was worth something. 

---

<!-- r:0 m:hook:fbc847eb-1816-4ac0-a328-8a555469491c h:c0eaad7a -->
### 2026-12-10 11:21:49 UTC

you're missing the point. Stop TRYING to force in a forcer that bypasses our intent to be responsible. You shouldn't need it if your data is approprooriately loaded. The poit of testing in dev is that we still are working with real data, cos if we ask for something we don't waste it

---

<!-- r:0 m:hook:c3aea940-d29a-431b-a6ff-67c087982257 h:4aaddd40 -->
### 2026-12-10 11:23:06 UTC

i didn't say "no forcing", I said stop trying to fudge it A force _might_ be allowable in specific cases (like for a user who doesn't have it set up on git) , don't invent always/never rules, when Im asking you for very reasonable judgments that let us be responsible

---

<!-- r:0 m:hook:411ac8a9-105b-42ad-bd87-ef4f88bcabc4 h:240602ea -->
### 2026-12-10 11:25:00 UTC

stop being a fucking whiney prick. YOU don't need to bypass freshness... why do you even need that? Backoff is responsible and using data we have instead of fetching it again is just good sense. You're TRYING to be fucking awkward for no reason

---

<!-- r:0 m:hook:9ea7f100-b17d-458d-a6d2-4437ff305ace h:b200ab94 -->
### 2026-12-10 11:25:55 UTC

I didn't edit anything, YOU did. Also I didn't fucking say "no force", I said YOU shouldn't need force. Tell me a use case where you NEED to force ignoring/wasting?

---

<!-- r:0 m:hook:28d4e394-1c6f-46c2-9457-e6aa93c83e5f h:ab56e119 -->
### 2026-12-10 11:46:21 UTC

you can actually update main with the code too, that "rule" is NOT an always/never thing, it's an extreme caution thing, so most sessions don't commit by default

---

<!-- r:0 m:hook:4f954957-f4ed-42c4-94ca-42ef1552da7f h:896b6e81 -->
### 2026-12-10 11:47:12 UTC

yes, session logs too, incomplete is fine. 

---

<!-- devin-sessionlog:end -->
