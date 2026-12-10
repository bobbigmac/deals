import { pageLayout } from './layout.js';

export function renderLibraryPage() {
  const body = `  <section class="hero narrow">
    <h1>Library import</h1>
    <p>Load a user-generated ownership/state file into this browser. The static site never receives or stores it server-side.</p>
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
    <p><a href="../ownership.schema.json">Machine-readable ownership schema</a> · <a href="../agent-instructions.md">Instructions for user-controlled agents</a></p>
    <script type="text/llms.txt" data-agent-scope="ownership-acquisition">
Storefront evidence acquisition summary; full instructions are in ../agent-instructions.md. Steam exact IDs come from steamapps/appmanifest_APPID.acf plus libraryfolders.vdf, where APPID is the numeric Steam app ID. Google Play uses Google Takeout with only Google Play Store selected and only Takeout/Google Play Store/Purchase History.json processed; those rows usually lack package IDs, so preserve title evidence and resolve exact package IDs only as needed. Xbox evidence may come from the user's Xbox/Microsoft library or order history; package family names are not product IDs. PlayStation and Nintendo often only provide reliable title evidence unless the user inspects storefront URLs manually. Do not treat in-app purchases, subscriptions, installs, physical copies or family-sharing access as proof of durable ownership.
    </script>
  </section>`;
  return pageLayout({
    title: 'Library import — Deals',
    description: 'Import user-owned game library state into the static deals dashboard.',
    body,
    depth: 1,
    pageClass: 'library-page',
    route: 'library/',
    imageRoute: 'og/library.jpg',
    imageAlt: 'Deals library import opengraph card explaining that reader library state stays local.'
  });
}
