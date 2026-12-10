// Boot note for agents: the formal interface is window.dealsAgent, installed
// before dashboard initialisation. The visible page remains usable without an
// agent; API state never leaves this browser's IndexedDB/local storage.
import { importState, installLibraryApi, summary, exportState, clearState } from './library.js';
import { initDashboard } from './view.js';
import { installAgentApi } from './agent-api.js';
import { initDataStatsPanel } from './data-stats.js';
import { initLibraryStore } from './state.js';

await initLibraryStore();
installLibraryApi();
installAgentApi();
initDashboard();
initDataStatsPanel();

function writeSummary(note = null) {
  const target = document.querySelector('#library-summary');
  if (!target) return;
  target.textContent = JSON.stringify({ note, summary: summary() }, null, 2);
}

function importText(text, source) {
  try {
    const result = importState(text, { source, merge: true });
    writeSummary({ importResult: result });
  } catch (error) {
    writeSummary({ error: error.message });
  }
}

function initLibraryPage() {
  const fileInput = document.querySelector('#library-file');
  if (!fileInput) return;
  writeSummary();

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    importText(await file.text(), `file:${file.name}`);
    fileInput.value = '';
  });

  document.querySelector('#library-import-paste')?.addEventListener('click', () => {
    const textarea = document.querySelector('#library-paste');
    importText(textarea?.value || '', 'paste');
    if (textarea) textarea.value = '';
  });

  document.querySelector('#library-export')?.addEventListener('click', () => {
    const target = document.querySelector('#library-summary');
    if (target) target.textContent = JSON.stringify(exportState(), null, 2);
  });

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

initLibraryPage();
