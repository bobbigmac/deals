import { pageLayout } from './layout.js';
import { sourceStatusHtml } from './render-shared.js';

export function renderSettingsPage({ manifest }) {
  const body = `  <section class="hero narrow">
    <h1>Settings</h1>
    <p>Inspect, export and manage the data this browser holds. The static site never receives or stores personal library state server-side.</p>
  </section>

  <section class="library-callout" aria-labelledby="library-heading">
    <h2 id="library-heading">Operate through a local agent</h2>
    <p class="agent-callout">Chrome DevTools Protocol (CDP) control by your own local agent is the expected path for library management.</p>
    <p>Open this site in a browser your local IDE/browser agent can inspect, then ask that agent to read the machine instructions and use <code>window.dealsAgent</code>. CDP remains the expected path for storefront evidence collection and larger library operations. The upload control below is a manual transfer path for the canonical JSON file produced by <strong>Download state file</strong>; it merges rows into this browser rather than replacing existing state.</p>
  </section>

  <section class="library-tools" aria-labelledby="local-state-heading">
    <h2 id="local-state-heading">Local library state</h2>
    <p id="library-summary" class="fine-print">No library state loaded in this browser.</p>
    <div class="library-buttons" role="group" aria-label="Library state actions">
      <input type="file" id="library-file" class="visually-hidden-file" accept="application/json,.json" aria-hidden="true" tabindex="-1">
      <button type="button" id="library-upload" aria-controls="library-file">Upload state file</button>
      <button type="button" id="library-download">Download state file</button>
      <button type="button" id="library-clear">Clear browser state</button>
    </div>
    <script type="text/llms.txt" data-agent-scope="library-import">
The upload control accepts a canonical bobdavies.deals/library/v1 JSON state file and merges rows into this browser's existing state. It is intended for user-controlled device-to-device transfer of an already canonical export. Generate or repair canonical JSON locally; window.dealsAgent.importState through CDP remains the expected agent path for newly collected evidence and larger library operations. Do not use raw storefront exports directly: convert them first, strip credentials/payment/purchaser/gift/device data, and preserve only canonical fields such as store, id/title/dealKey, state, confidence, aliases, evidence, acquiredAt when evidenced, importedAt and updatedAt. Explicit aliases are operator-curated name-to-name ownership aliases; unresolved title-only rows belong in a private review dump, not in fuzzy guesses. Inspect the structured import result and report rejected or unresolved rows.
    </script>
  </section>

  <section class="data-stats-panel" aria-labelledby="data-stats-heading">
    <div class="section-heading">
      <h2 id="data-stats-heading">Client data stats</h2>
      <p>How much public backend data this page loaded, how much personal state this browser holds, and what that state is currently hiding or marking.</p>
    </div>
    <div id="data-stats">Data stats need JavaScript. No personal data leaves this browser either way.</div>
    <script type="text/llms.txt" data-agent-scope="data-stats">
This panel is a counts/bytes/provenance surface only. Do not put game titles, account identifiers, credentials or raw library rows into it. The same aggregate data is available to a user-controlled agent through await window.dealsAgent.dataStats(); await window.dealsAgent.exportBundle() returns a client-export bundle containing library state, settings and aggregate stats for local backup.
    </script>
  </section>

${sourceStatusHtml(manifest)}

  <section class="schema-notes" aria-labelledby="schema-heading">
    <h2 id="schema-heading">Accepted formats</h2>
    <p>The canonical format is <code>bobdavies.deals/library/v1</code>. The agent-facing importer also accepts JSON arrays, CSV with <code>store,id,title,state</code>, and newline entries such as <code>steam:1091500:Cyberpunk 2077</code>.</p>
    <p>States are <code>owned</code>, <code>subscription</code>, <code>wishlist</code>, <code>ignored</code> or <code>watch</code>. Exact storefront IDs match best. Exact titles and explicit aliases can also match, including across storefronts; uncertain names stay unresolved for operator review rather than being guessed.</p>
    <p><a href="../ownership.schema.json">Machine-readable ownership schema</a> · <a href="../ownership.example.json">Minimal canonical example</a> · <a href="../agent-instructions.md">Agent task router</a> · <a href="../agent/index.json">Agent resource index</a> · <a href="../agent/local-agent/index.json">Local collector reference index</a></p>
    <script type="text/llms.txt" data-agent-scope="ownership-acquisition">
Storefront evidence acquisition is source-specific. Do not use this scoped note as a combined recipe. Read ../agent/local-agent/index.json, choose the relevant storefront collector entry, then follow its linked guide and exact implementation. Scan one storefront at a time and honour that entry's incrementalSupport contract where present; do not invent ordering when it says full-scan-required. Canonical import shape and evidence-quality rules are in ../agent/library-import.md and ../ownership.schema.json. Do not treat in-app purchases, subscriptions, installs, physical copies, gift-recipient rows or family-sharing access as proof of durable ownership.
    </script>
  </section>`;
  return pageLayout({
    title: 'Settings — Deals',
    description: 'Inspect, export and merge local library state for the static deals dashboard; larger library import remains agent/CDP-driven.',
    body,
    depth: 1,
    pageClass: 'settings-page',
    route: 'settings/',
    imageRoute: 'og/settings.jpg',
    imageAlt: 'Deals settings opengraph card explaining local library import and data controls.'
  });
}
