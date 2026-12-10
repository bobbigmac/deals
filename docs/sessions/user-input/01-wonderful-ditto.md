---
devin-sessionlog: user-input
session_id: wonderful-ditto
session_title: "wonderful-ditto"
created: 2026-12-10 03:36:29 UTC
last_activity: 2026-12-10 04:50:52 UTC
entries: 9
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

<!-- devin-sessionlog:end -->
