#!/usr/bin/env node
import { mergeMarketBlock } from './cache/merge.js';
import { appendRunLog, writeSourceStatus } from './cache/status.js';
import { nowIso, readJson, writeJsonAtomic } from './cache/io.js';
import { planBlocks } from './cache/planner.js';
import { validateCache } from './cache/validate.js';
import { readMarket } from './cache/shards.js';
import { adapterFor } from './sources/registry.js';
import { refreshCatalogs } from './catalog/ephellon.js';

const CACHE_ROOT = process.env.DEALS_CACHE_ROOT || 'cache';

function argValue(name) {
  const prefix = `--${name}=`;
  const found = process.argv.slice(2).find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length) : null;
}

function truthy(value) {
  return ['1', 'true', 'yes', 'on'].includes(String(value || '').toLowerCase());
}

async function main() {
  const started = Date.now();
  const timestamp = nowIso();
  const source = argValue('source') || process.env.INPUT_SOURCE || null;
  const fullRefresh = truthy(argValue('full') || process.env.INPUT_FULL_REFRESH);
  const runState = readJson(`${CACHE_ROOT}/run-state.json`, { schemaVersion: 1, sources: {} });
  try {
    const catalogResult = await refreshCatalogs({ cacheRoot: CACHE_ROOT });
    for (const catalog of catalogResult.results) {
      if (catalog.status === 'refreshed') console.log(`catalog ${catalog.catalog}: refreshed ${catalog.itemCount} entries`);
      else if (catalog.status === 'stale-kept') console.warn(`catalog ${catalog.catalog}: refresh failed; keeping ${catalog.itemCount} cached entries (${catalog.error})`);
    }
  } catch (error) {
    console.warn(`catalog refresh skipped: ${error.message}`);
  }
  const plan = planBlocks({
    runState,
    now: timestamp,
    source: source || null,
    fullRefresh
  });

  console.log(`Planned ${plan.blocks.length} ingest block(s); skipped ${plan.skipped.length}.`);
  for (const skip of plan.skipped) console.log(`skip ${skip.id}: ${skip.reason}`);

  let state = runState;
  const results = [];

  for (const block of plan.blocks) {
    const blockStarted = nowIso();
    console.log(`collect ${block.id}: ${block.reason}`);
    let result;
    let mergeSummary = null;
    try {
      const collect = adapterFor(block.adapter);
      const existingMarket = readMarket(CACHE_ROOT, block.market);
      result = await collect(block, { existingItems: existingMarket.items, cacheRoot: CACHE_ROOT });
      if ((result.status === 'success' || result.status === 'partial') && result.items.length) {
        mergeSummary = mergeMarketBlock(CACHE_ROOT, result, { now: nowIso() });
        result.contentHash = mergeSummary.contentHash;
      } else if (!result.items.length) {
        result.status = 'failed';
        result.error = 'adapter returned zero items';
      }
    } catch (error) {
      result = {
        blockId: block.id,
        market: block.market,
        source: block.source,
        status: 'failed',
        error: error.message,
        coverage: { mode: 'failed', complete: false, fetchedRows: 0 },
        items: [],
        warnings: [],
        metrics: { requests: 0, bytes: 0, durationMs: 0 }
      };
    }

    const finished = nowIso();
    state = updateAndWriteRunState(state, block, result, finished);
    const logEntry = {
      timestamp: finished,
      startedAt: blockStarted,
      block: block.id,
      market: block.market,
      status: result.status,
      error: result.error || null,
      coverage: result.coverage,
      rowsRead: result.coverage?.categoryRows || result.coverage?.expectedRows || null,
      itemsAccepted: result.items?.length || 0,
      inserted: mergeSummary?.inserted || 0,
      changed: mergeSummary?.changed || 0,
      unchanged: mergeSummary?.unchanged || 0,
      retired: mergeSummary?.retired || 0,
      rejected: mergeSummary?.rejected || 0,
      warnings: [...(result.warnings || []), ...(mergeSummary?.warnings || [])],
      metrics: result.metrics || {},
      durationMs: Date.now() - new Date(blockStarted).getTime()
    };
    appendRunLog(CACHE_ROOT, logEntry);
    results.push({ block: block.id, status: result.status, items: result.items?.length || 0, error: result.error || null });
    console.log(`${result.status} ${block.id}: ${result.items?.length || 0} item(s)`);
  }

  const status = writeSourceStatus(CACHE_ROOT, state);
  const validation = validateCache(CACHE_ROOT);
  writeJsonAtomic(`${CACHE_ROOT}/validation.json`, {
    schemaVersion: 1,
    generatedAt: nowIso(),
    ...validation
  }, { pretty: true });

  for (const warning of validation.warnings) console.warn(`cache warning: ${warning}`);
  if (validation.errors.length) {
    for (const error of validation.errors) console.error(`cache error: ${error}`);
    throw new Error(`Cache validation failed with ${validation.errors.length} error(s)`);
  }

  console.log(JSON.stringify({
    ok: true,
    planned: plan.blocks.length,
    results,
    sources: Object.keys(status.sources),
    durationMs: Date.now() - started
  }, null, 2));
}

function updateAndWriteRunState(state, block, result, timestamp) {
  const next = structuredClone(state || { schemaVersion: 1, sources: {} });
  next.schemaVersion = 1;
  next.sources = next.sources || {};
  const previous = next.sources[block.market] || {};
  const succeeded = result.status === 'success' || result.status === 'partial';
  const failureCount = succeeded ? 0 : (previous.consecutiveFailures || 0) + 1;
  const cooldownMinutes = succeeded ? Number(result.retryAfterMinutes || 0) : 0;
  const backoffMinutes = failureCount ? Math.min(720, [15, 60, 240, 720][Math.min(failureCount - 1, 3)]) : cooldownMinutes;
  next.sources[block.market] = {
    ...previous,
    lastPlannedAt: timestamp,
    lastAttemptAt: timestamp,
    lastSuccessAt: succeeded ? timestamp : previous.lastSuccessAt || null,
    consecutiveFailures: failureCount,
    backoffUntil: backoffMinutes ? new Date(new Date(timestamp).getTime() + backoffMinutes * 60000).toISOString() : null,
    lastCoverageMode: result.coverage?.mode || previous.lastCoverageMode || null,
    lastContentHash: result.contentHash || previous.lastContentHash || null,
    runsSinceFull: result.coverage?.complete ? 0 : (previous.runsSinceFull || 0) + 1,
    cursor: result.nextCursor !== undefined ? result.nextCursor : (previous.cursor || null),
    lastError: succeeded ? null : (result.error || 'unknown failure')
  };
  writeJsonAtomic(`${CACHE_ROOT}/run-state.json`, next, { pretty: true });
  return next;
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
