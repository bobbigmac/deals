// Boot note for agents: the formal interface is window.dealsAgent, installed
// before route initialisation. The visible page remains usable without an
// agent; API state never leaves this browser's IndexedDB/local storage.
import { installLibraryApi, summary, exportState, clearState } from './library.js';
import { installAgentApi } from './agent-api.js';
import { initLibraryStore } from './state.js';

await initLibraryStore();
installLibraryApi();
installAgentApi();

function bootRouteModule(selector, start, label) {
  if (!document.querySelector(selector)) return;
  start().catch((error) => console.error(`Unable to initialise ${label}`, error));
}

bootRouteModule('#deal-controls', async () => (await import('./view.js')).initDashboard(), 'deals view');
bootRouteModule('#library-controls', async () => (await import('./library-view.js')).initLibraryView(), 'library view');
bootRouteModule('#data-stats', async () => (await import('./data-stats.js')).initDataStatsPanel(), 'data stats');

function writeSummary(note = null) {
  const target = document.querySelector('#library-summary');
  if (!target) return;
  const current = summary();
  const states = Object.entries(current.counts || {})
    .sort((a, b) => b[1] - a[1])
    .map(([state, count]) => `${count.toLocaleString('en-GB')} ${state}`)
    .join(' · ');
  target.textContent = `${note ? `${note} ` : ''}${current.total.toLocaleString('en-GB')} local state rows${states ? `: ${states}` : ''}.`;
}

function initSettingsTools() {
  const target = document.querySelector('#library-summary');
  if (!target) return;
  writeSummary();

  document.querySelector('#library-download')?.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(exportState(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'deals-library.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  document.querySelector('#library-clear')?.addEventListener('click', () => {
    if (!window.confirm('Clear library state stored in this browser?')) return;
    clearState();
    writeSummary('Browser library state cleared.');
  });

  window.addEventListener('deals-library-change', () => writeSummary());
}

initSettingsTools();
