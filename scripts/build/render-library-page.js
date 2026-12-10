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
  </section>

  <section class="schema-notes" aria-labelledby="schema-heading">
    <h2 id="schema-heading">Accepted formats</h2>
    <p>The canonical format is <code>bobdavies.deals/library/v1</code>. The importer also accepts JSON arrays, CSV with <code>store,id,title,state</code>, and newline entries such as <code>steam:1091500:Cyberpunk 2077</code>.</p>
    <p>States are <code>owned</code>, <code>subscription</code>, <code>wishlist</code>, <code>ignored</code> or <code>watch</code>. Exact storefront IDs match best; titles can match too, but the dashboard labels lower-confidence matches.</p>
    <p><a href="../ownership.schema.json">Machine-readable ownership schema</a> · <a href="../agent-instructions.md">Instructions for user-controlled agents</a></p>
  </section>`;
  return pageLayout({
    title: 'Library import — Deals',
    description: 'Import user-owned game library state into the static deals dashboard.',
    body,
    depth: 1,
    pageClass: 'library-page'
  });
}
