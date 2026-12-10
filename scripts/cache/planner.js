import fs from 'node:fs';
import { readJson } from './io.js';

function minutesBetween(later, earlier) {
  return (new Date(later).getTime() - new Date(earlier).getTime()) / 60000;
}

function backoffMinutes(consecutiveFailures) {
  if (consecutiveFailures <= 0) return 0;
  return Math.min(720, [15, 60, 240, 720][Math.min(consecutiveFailures - 1, 3)]);
}

export function loadSourceConfig(file = 'config/sources.json') {
  const config = readJson(file, null);
  if (!config?.sources) throw new Error(`Missing source registry: ${file}`);
  return config.sources;
}

export function planBlocks({ configFile = 'config/sources.json', runState = {}, now = new Date().toISOString(), source = null, fullRefresh = false } = {}) {
  const sources = loadSourceConfig(configFile)
    .filter((entry) => entry.enabled)
    .filter((entry) => !source || entry.id === source)
    .sort((a, b) => (b.priority || 0) - (a.priority || 0));

  const blocks = [];
  const skipped = [];

  for (const entry of sources) {
    const state = runState.sources?.[entry.id] || {};
    const failures = state.consecutiveFailures || 0;
    const backoffUntil = state.backoffUntil || (failures ? new Date(new Date(state.lastAttemptAt || now).getTime() + backoffMinutes(failures) * 60000).toISOString() : null);
    let reason = null;

    if (fullRefresh) reason = 'manual-full-refresh';
    else if (!state.lastSuccessAt) reason = 'no-successful-run';
    else if (state.cursor && Number.isFinite(state.cursor.nextStart) && state.cursor.nextStart > 0) reason = 'resume-partial-sweep';
    else if (minutesBetween(now, state.lastSuccessAt) >= (entry.ttlMinutes || 360)) reason = 'ttl-expired';

    if (!reason) {
      skipped.push({ id: entry.id, reason: 'fresh', lastSuccessAt: state.lastSuccessAt });
      continue;
    }
    if (!fullRefresh && backoffUntil && backoffUntil > now) {
      skipped.push({ id: entry.id, reason: 'backoff', backoffUntil });
      continue;
    }

    blocks.push({
      id: `${entry.id}:${entry.operation}`,
      market: entry.id,
      source: entry.source,
      region: entry.region,
      adapter: entry.adapter,
      operation: entry.operation,
      reason,
      config: entry,
      budget: {
        maxRequests: entry.maxRequestsPerRun || 10,
        maxItems: entry.maxItems || 5000,
        maxDurationMs: entry.maxDurationMs || 120000
      },
      cursor: state.cursor || null
    });
  }

  return { generatedAt: now, blocks, skipped };
}

export function updateRunState(runState, block, result, timestamp) {
  const next = structuredClone(runState || { schemaVersion: 1, sources: {} });
  next.schemaVersion = 1;
  next.sources = next.sources || {};
  const previous = next.sources[block.market] || {};
  const succeeded = result.status === 'success' || result.status === 'partial';
  next.sources[block.market] = {
    ...previous,
    lastPlannedAt: timestamp,
    lastAttemptAt: timestamp,
    lastSuccessAt: succeeded ? timestamp : previous.lastSuccessAt || null,
    consecutiveFailures: succeeded ? 0 : (previous.consecutiveFailures || 0) + 1,
    backoffUntil: succeeded ? null : new Date(new Date(timestamp).getTime() + backoffMinutes((previous.consecutiveFailures || 0) + 1) * 60000).toISOString(),
    lastCoverageMode: result.coverage?.mode || previous.lastCoverageMode || null,
    lastContentHash: result.contentHash || previous.lastContentHash || null,
    runsSinceFull: result.coverage?.complete ? 0 : (previous.runsSinceFull || 0) + 1,
    cursor: result.nextCursor !== undefined ? result.nextCursor : (previous.cursor || null),
    lastError: succeeded ? null : (result.error || 'unknown failure')
  };
  return next;
}

export function readRunState(cacheRoot) {
  return readJson(`${cacheRoot}/run-state.json`, { schemaVersion: 1, sources: {} });
}

export function writeRunState(cacheRoot, state, writeJsonAtomic) {
  return writeJsonAtomic(`${cacheRoot}/run-state.json`, state, { pretty: true });
}
