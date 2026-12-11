import { pageLayout } from './layout.js';
import { sourceStatusHtml } from './render-shared.js';

export function renderSettingsPage({ manifest }) {
  const body = `  <section class="hero narrow">
    <h1>Settings</h1>
    <p>Import, export, inspect and manage the data this browser holds. The static site never receives or stores personal library state server-side.</p>
  </section>

  <section class="library-callout" aria-labelledby="library-heading">
    <h2 id="library-heading">Your library stays yours</h2>
    <p class="agent-callout">Tell your local/IDE's Agent to CDP into this page for MUCH more functionality.</p>
    <p>Import a state file or point your own local IDE/browser agent at this site. It can discover the machine-readable instructions and inject only your library state into this browser. Nothing is uploaded to this static site.</p>
  </section>

  <section class="library-tools" aria-labelledby="import-heading">
    <h2 id="import-heading">Import state</h2>
    <div class="import-grid">
      <div>
        <h3>Choose a file</h3>
        <input type="file" id="library-file" accept=".json,.csv,.txt,application/json,text/plain,text/csv">
        <p class="fine-print">Use this when your local agent has written a state file but is not driving your browser through CDP.</p>
      </div>
      <div>
        <h3>Paste state</h3>
        <textarea id="library-paste" rows="12" spellcheck="false" placeholder='{"schema":"bobdavies.deals/library/v1","items":[]}'></textarea>
        <p><button type="button" id="library-import-paste">Import pasted state</button></p>
      </div>
    </div>
    <div class="library-buttons" role="group" aria-label="Library state actions">
      <button type="button" id="library-export">Export canonical JSON</button>
      <button type="button" id="library-download">Download state file</button>
      <button type="button" id="library-clear">Clear browser state</button>
    </div>
    <pre id="library-summary" tabindex="0">No library state loaded in this browser.</pre>
    <script type="text/llms.txt" data-agent-scope="library-import">
This is the no-CDP fallback for a user-controlled agent. Generate bobdavies.deals/library/v1 JSON locally, write it somewhere the user can find, and tell them to choose it here. Do not ask the user to paste raw storefront exports: convert them first, strip credentials/payment/purchaser/gift/device data, and preserve only store,id/title,state,confidence,aliases,evidence,updatedAt. Explicit aliases are operator-curated name-to-name ownership aliases; unresolved title-only rows belong in a private review dump, not in fuzzy guesses. If CDP is available, prefer window.dealsAgent.importState in the user's existing Deals tab instead of this manual upload path.
    </script>
  </section>

  <section class="data-stats-panel" aria-labelledby="data-stats-heading">
    <div class="section-heading">
      <h2 id="data-stats-heading">Client data stats</h2>
      <p>How much public backend data this page loaded, how much personal state this browser holds, and what that state is currently hiding or marking.</p>
    </div>
    <div id="data-stats">Data stats need JavaScript. No personal data is uploaded either way.</div>
    <script type="text/llms.txt" data-agent-scope="data-stats">
This panel is a counts/bytes/provenance surface only. Do not put game titles, account identifiers, credentials or raw library rows into it. The same aggregate data is available to a user-controlled agent through await window.dealsAgent.dataStats(); await window.dealsAgent.exportBundle() returns a client-export bundle containing library state, settings and aggregate stats for local backup.
    </script>
  </section>

${sourceStatusHtml(manifest)}

  <section class="schema-notes" aria-labelledby="schema-heading">
    <h2 id="schema-heading">Accepted formats</h2>
    <p>The canonical format is <code>bobdavies.deals/library/v1</code>. The importer also accepts JSON arrays, CSV with <code>store,id,title,state</code>, and newline entries such as <code>steam:1091500:Cyberpunk 2077</code>.</p>
    <p>States are <code>owned</code>, <code>subscription</code>, <code>wishlist</code>, <code>ignored</code> or <code>watch</code>. Exact storefront IDs match best. Exact titles and explicit aliases can also match, including across storefronts; uncertain names stay unresolved for operator review rather than being guessed.</p>
    <details class="format-details">
      <summary>Canonical JSON shape</summary>
      <pre><code>{
  "schema": "bobdavies.deals/library/v1",
  "generatedAt": "2026-12-10T04:00:00.000Z",
  "items": [
    {
      "store": "steam",
      "id": "1091500",
      "title": "Cyberpunk 2077",
      "state": "owned",
      "confidence": "exact-id",
      "evidence": { "type": "local-steamapps" }
    }
  ]
}</code></pre>
    </details>
    <p><a href="../ownership.schema.json">Machine-readable ownership schema</a> · <a href="../agent-instructions.md">Instructions for user-controlled agents</a> · <a href="../agent/local-agent/index.json">Local collector reference index</a></p>
    <script type="text/llms.txt" data-agent-scope="ownership-acquisition">
Storefront evidence acquisition summary; full instructions are in ../agent-instructions.md and standalone collector source metadata is in ../agent/local-agent/index.json. Steam exact IDs come from steamapps/appmanifest_APPID.acf plus libraryfolders.vdf or the signed-in browser library games array. Google Play uses Google Takeout with only Google Play Store selected and only Takeout/Google Play Store/Purchase History.json processed; those rows usually lack package IDs, so preserve title evidence and resolve exact package IDs only as needed. Xbox evidence may come from the user's Xbox/Microsoft library or order history; package family names are not product IDs. GOG account-library rows expose exact numeric product IDs. Epic transaction rows expose purchase/free-claim evidence and usually exact offerId/namespace values. PlayStation purchased-library rows expose product/title IDs. Nintendo transaction rows have transaction IDs but not storefront product IDs. Do not treat in-app purchases, subscriptions, installs, physical copies, gift-recipient rows or family-sharing access as proof of durable ownership.
    </script>
  </section>`;
  return pageLayout({
    title: 'Settings — Deals',
    description: 'Import, export and inspect local library state for the static deals dashboard.',
    body,
    depth: 1,
    pageClass: 'settings-page',
    route: 'settings/',
    imageRoute: 'og/settings.jpg',
    imageAlt: 'Deals settings opengraph card explaining local library import and data controls.'
  });
}
