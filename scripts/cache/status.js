import path from 'node:path';
import { nowIso, readJson, writeJsonAtomic } from './io.js';
import { listMarketKeys, marketDirectoryName } from './shards.js';

export function rebuildCacheIndexes(cacheRoot) {
  const markets = {};
  for (const market of listMarketKeys(cacheRoot)) {
    const manifest = readJson(path.join(cacheRoot, 'markets', marketDirectoryName(market), 'manifest.json'), null);
    if (!manifest) continue;
    markets[market] = {
      path: `markets/${marketDirectoryName(market)}`,
      itemCount: manifest.itemCount,
      activeCount: manifest.activeCount,
      shardCount: manifest.shardCount,
      lastCoverage: manifest.coverage || null,
      contentHash: manifest.contentHash,
      generatedAt: manifest.generatedAt || null
    };
  }
  const manifest = {
    schemaVersion: 1,
    cacheFormat: 'deals-cache/1',
    generatedAt: nowIso(),
    markets
  };
  writeJsonAtomic(path.join(cacheRoot, 'manifest.json'), manifest, { pretty: true });
  return manifest;
}

export function writeSourceStatus(cacheRoot, runState) {
  const cacheManifest = rebuildCacheIndexes(cacheRoot);
  const sources = {};
  for (const [market, state] of Object.entries(runState.sources || {})) {
    const cache = cacheManifest.markets[market] || {};
    const failures = state.consecutiveFailures || 0;
    sources[market] = {
      market,
      lastAttemptAt: state.lastAttemptAt || null,
      lastSuccessAt: state.lastSuccessAt || null,
      consecutiveFailures: failures,
      degraded: failures > 0 || cache.lastCoverage?.complete === false,
      coverage: cache.lastCoverage || null,
      activeCount: cache.activeCount || 0,
      itemCount: cache.itemCount || 0,
      lastError: state.lastError || null,
      lastHttp: state.lastHttp || null
    };
  }
  const status = {
    schemaVersion: 1,
    generatedAt: nowIso(),
    sources
  };
  writeJsonAtomic(path.join(cacheRoot, 'source-status.json'), status, { pretty: true });
  return status;
}

export function appendRunLog(cacheRoot, entry) {
  const file = path.join(cacheRoot, 'run-log.json');
  const log = readJson(file, []);
  log.unshift(entry);
  writeJsonAtomic(file, log.slice(0, 100), { pretty: true });
}
