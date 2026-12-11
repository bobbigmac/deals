// Data-accounting surface for the reader and for local agents. It reports
// counts/bytes/provenance only: no game titles, account identifiers or library
// rows belong in this panel.
import { exportState, libraryBreakdown, matchLibrary } from './library.js';
import { flushLibraryStore, libraryPersistenceInfo, loadSettings, settingsPersistenceInfo } from './state.js';
import { loadDealData } from './market-data.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function countBy(values) {
  const out = {};
  for (const value of values) out[value] = (out[value] || 0) + 1;
  return out;
}

function sum(rows, key) {
  return rows.reduce((total, row) => total + (Number(row[key]) || 0), 0);
}

async function storageEstimate() {
  try {
    if (!navigator.storage?.estimate) return null;
    const estimate = await navigator.storage.estimate();
    return {
      usageBytes: estimate.usage ?? null,
      quotaBytes: estimate.quota ?? null
    };
  } catch (_) {
    return null;
  }
}

export async function collectDataStats() {
  await flushLibraryStore().catch(() => null);
  const library = exportState();
  const persistence = libraryPersistenceInfo();
  const settings = settingsPersistenceInfo();
  const estimate = await storageEstimate();
  let manifest = null;
  let items = [];
  let backendError = null;
  try {
    const data = await loadDealData();
    manifest = data.manifest;
    items = data.items;
  } catch (error) {
    backendError = error?.message || String(error);
  }

  const markets = manifest?.markets || [];
  const catalogs = manifest?.catalogs || [];
  const matches = items.length ? matchLibrary(items, library) : new Map();
  const matchRows = [...matches.values()];
  const ownershipHidden = matchRows.filter((match) => ['owned', 'subscription'].includes(match.state)).length;

  return {
    schema: 'bobdavies.deals/data-stats/v1',
    generatedAt: new Date().toISOString(),
    backend: {
      ok: backendError == null,
      error: backendError,
      generatedAt: manifest?.generatedAt || null,
      marketCount: markets.length,
      dealCount: sum(markets, 'count'),
      marketBytes: sum(markets, 'bytes'),
      catalogCount: catalogs.length,
      catalogEntryCount: sum(catalogs, 'count'),
      catalogBytes: sum(catalogs, 'bytes'),
      thumbnailCount: manifest?.thumbnails?.count || 0,
      thumbnailBytes: manifest?.thumbnails?.bytes || 0,
      publishedBytes: sum(markets, 'bytes') + sum(catalogs, 'bytes') + (manifest?.thumbnails?.bytes || 0),
      markets: markets.map((market) => ({
        source: market.source,
        count: market.count,
        bytes: market.bytes,
        updatedAt: market.updatedAt,
        degraded: market.degraded === true
      })),
      catalogs: catalogs.map((catalog) => ({
        catalog: catalog.catalog,
        count: catalog.count,
        bytes: catalog.bytes,
        upstreamUpdatedAt: catalog.upstreamUpdatedAt || null,
        fetchedAt: catalog.fetchedAt || null
      }))
    },
    user: {
      schema: library.schema,
      generatedAt: library.generatedAt,
      total: (library.items || []).length,
      preferences: (library.preferences || []).length,
      ...libraryBreakdown(library),
      persistence,
      settings: {
        ...settings,
        keys: Object.keys(loadSettings()).length
      }
    },
    matching: {
      dealCount: items.length,
      matchedDeals: matches.size,
      unmatchedDeals: Math.max(0, items.length - matches.size),
      ownershipHidden,
      crossStoreMatches: matchRows.filter((match) => match.crossStore).length,
      byConfidence: countBy(matchRows.map((match) => match.confidence || 'unknown')),
      byState: countBy(matchRows.map((match) => match.state || 'unknown'))
    },
    browserStorage: {
      estimate,
      serializedUserBytes: persistence.serializedBytes,
      localStorageBytes: persistence.localStorageBytes,
      backendFetchedBytes: null
    }
  };
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MiB`;
}

function formatCount(value) {
  return Number(value || 0).toLocaleString('en-GB');
}

function metric(label, value, note = '') {
  return `<div class="data-stat"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong>${note ? `<small>${escapeHtml(note)}</small>` : ''}</div>`;
}

function countsText(counts) {
  const entries = Object.entries(counts || {});
  if (!entries.length) return 'none';
  return entries.map(([key, count]) => `${key}: ${formatCount(count)}`).join(' · ');
}

function sourceRows(rows, labelKey) {
  return rows.map((row) => `<tr><th>${escapeHtml(row[labelKey])}</th><td>${formatCount(row.count)}</td><td>${formatBytes(row.bytes)}</td><td>${row.degraded ? 'partial/degraded' : 'current'}</td></tr>`).join('');
}

export function dataStatsHtml(stats) {
  const backend = stats.backend;
  const user = stats.user;
  const matching = stats.matching;
  const estimate = stats.browserStorage.estimate || {};
  const quotaText = Number.isFinite(estimate.usageBytes) && Number.isFinite(estimate.quotaBytes)
    ? `${formatBytes(estimate.usageBytes)} of ${formatBytes(estimate.quotaBytes)}`
    : 'unavailable';
  return `<div class="data-stats-grid">
  <section class="data-stats-card" aria-labelledby="backend-data-heading">
    <h3 id="backend-data-heading">Backend/action data</h3>
    <p>Public generated storefront data downloaded with the page. It is not your library and does not include personal state.</p>
    <div class="data-stat-list">
      ${metric('Deal rows', formatCount(backend.dealCount), `${backend.marketCount} markets`)}
      ${metric('Deal payload', formatBytes(backend.marketBytes))}
      ${metric('Catalogue rows', formatCount(backend.catalogEntryCount), `${backend.catalogCount} offline catalogues`)}
      ${metric('Catalogue payload', formatBytes(backend.catalogBytes))}
      ${metric('Thumbnail digest', formatBytes(backend.thumbnailBytes), `${formatCount(backend.thumbnailCount)} observed images`)}
      ${metric('Generated', backend.generatedAt ? new Date(backend.generatedAt).toLocaleString('en-GB') : 'unknown')}
    </div>
    <details>
      <summary>Per-source backend payload</summary>
      <table class="data-stats-table"><thead><tr><th>Source</th><th>Rows</th><th>Bytes</th><th>Status</th></tr></thead><tbody>${sourceRows(backend.markets, 'source')}</tbody></table>
    </details>
  </section>

  <section class="data-stats-card" aria-labelledby="user-data-heading">
    <h3 id="user-data-heading">Your browser data</h3>
    <p>Your imported library, manual Own/Reject/Watch decisions and preferences. This stays in this browser's IndexedDB/local storage.</p>
    <div class="data-stat-list">
      ${metric('Library rows', formatCount(user.total), `${formatCount(user.exactIds)} exact IDs · ${formatCount(user.titleOnly)} title-only`)}
      ${metric('Library size', formatBytes(user.persistence.serializedBytes), `${escapeHtml(user.persistence.backend)}`)}
      ${metric('Settings size', formatBytes(user.settings.bytes))}
      ${metric('Browser storage estimate', quotaText)}
      ${metric('Persistence write', user.persistence.lastWriteAt ? new Date(user.persistence.lastWriteAt).toLocaleString('en-GB') : 'not yet written', user.persistence.lastError ? `error: ${user.persistence.lastError}` : '')}
    </div>
    <details>
      <summary>Your data provenance</summary>
      <p><strong>States:</strong> ${escapeHtml(countsText(user.counts))}</p>
      <p><strong>Stores:</strong> ${escapeHtml(countsText(user.stores))}</p>
      <p><strong>Evidence:</strong> ${escapeHtml(countsText(user.evidenceTypes))}</p>
      <p><strong>Catalogue-resolved rows:</strong> ${formatCount(user.catalogResolved)} · <strong>manual rows:</strong> ${formatCount(user.manual)}</p>
    </details>
  </section>

  <section class="data-stats-card" aria-labelledby="match-data-heading">
    <h3 id="match-data-heading">Current matching effect</h3>
    <p>How your browser data is currently affecting the loaded deal list. Cross-store means ownership evidence from one storefront matched the same title on another storefront.</p>
    <div class="data-stat-list">
      ${metric('Matched deals', formatCount(matching.matchedDeals), `${formatCount(matching.unmatchedDeals)} unmatched`)}
      ${metric('Hidden as owned/access', formatCount(matching.ownershipHidden))}
      ${metric('Cross-store matches', formatCount(matching.crossStoreMatches))}
      ${metric('Match confidence', countsText(matching.byConfidence))}
      ${metric('Matched states', countsText(matching.byState))}
    </div>
  </section>
</div>`;
}

export async function initDataStatsPanel() {
  const target = document.querySelector('#data-stats');
  if (!target) return;
  let queued = false;
  let started = false;
  async function refresh() {
    if (queued) return;
    queued = true;
    try {
      target.innerHTML = '<p class="data-stats-loading">Measuring backend and browser data…</p>';
      const stats = await collectDataStats();
      target.innerHTML = dataStatsHtml(stats);
    } catch (error) {
      target.innerHTML = `<p class="data-stats-error">Unable to measure client data: ${escapeHtml(error.message)}</p>`;
    } finally {
      queued = false;
    }
  }
  function start() {
    if (started) return;
    started = true;
    refresh();
    let timer = null;
    window.addEventListener('deals-library-change', () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, 250);
    });
  }
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      start();
    }, { rootMargin: '320px' });
    observer.observe(target);
  } else {
    start();
  }
}
