#!/usr/bin/env node
import crypto from 'node:crypto';
import { mergeMarketBlock } from './cache/merge.js';
import { appendRunLog, writeSourceStatus } from './cache/status.js';
import { nowIso, readJson, writeJsonAtomic } from './cache/io.js';
import { planBlocks } from './cache/planner.js';
import { validateCache } from './cache/validate.js';
import { readMarket } from './cache/shards.js';
import { adapterFor } from './sources/registry.js';
import { refreshCatalogs } from './catalog/ephellon.js';
import { createHttpMetrics, formatStatusCounts, summarizeHttpMetrics } from './sources/http.js';

const CACHE_ROOT = process.env.DEALS_CACHE_ROOT || 'cache';

function argValue(name) {
  const prefix = `--${name}=`;
  const found = process.argv.slice(2).find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length) : null;
}

function truthy(value) {
  return ['1', 'true', 'yes', 'on'].includes(String(value || '').toLowerCase());
}

function mergeStatusCounts(target, counts = {}) {
  for (const [status, count] of Object.entries(counts)) target[status] = (target[status] || 0) + count;
}

function annotationEscape(value) {
  return String(value).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

function annotate(kind, message) {
  if (process.env.GITHUB_ACTIONS === 'true') console.log(`::${kind}::${annotationEscape(message)}`);
}

function failureResult(block, error, metrics) {
  const authOrBotStatus = [401, 403, 418].includes(error.status);
  return {
    blockId: block.id,
    market: block.market,
    source: block.source,
    status: 'failed',
    error: error.message,
    errorStatus: error.status || null,
    retryAfterMinutes: error.status === 429 ? 60 : (authOrBotStatus ? 240 : 0),
    coverage: { mode: 'failed', complete: false, fetchedRows: 0 },
    items: [],
    warnings: [],
    metrics: {
      ...metrics,
      durationMs: 0
    }
  };
}

function blockDiagnostic({ runId, block, result, mergeSummary, http, startedAt, finishedAt }) {
  return {
    runId,
    startedAt,
    finishedAt,
    block: block.id,
    market: block.market,
    status: result.status,
    error: result.error || null,
    errorStatus: result.errorStatus || null,
    adapter: result.adapter || null,
    coverage: result.coverage || null,
    rowsRead: result.coverage?.categoryRows || result.coverage?.expectedRows || null,
    itemsAccepted: result.items?.length || 0,
    inserted: mergeSummary?.inserted || 0,
    changed: mergeSummary?.changed || 0,
    unchanged: mergeSummary?.unchanged || 0,
    retired: mergeSummary?.retired || 0,
    rejected: mergeSummary?.rejected || 0,
    missing: mergeSummary?.missing || 0,
    warnings: [...(result.warnings || []), ...(mergeSummary?.warnings || [])],
    metrics: {
      requests: result.metrics?.requests || 0,
      bytes: result.metrics?.bytes || 0,
      durationMs: result.metrics?.durationMs || 0
    },
    http,
    retryAfterMinutes: result.retryAfterMinutes || 0,
    nextCursor: result.nextCursor || null,
    durationMs: Math.max(0, new Date(finishedAt).getTime() - new Date(startedAt).getTime())
  };
}

function compactBlockLog(diagnostic) {
  const copy = { kind: 'block', ...diagnostic, http: diagnostic.http ? { ...diagnostic.http } : null };
  if (copy.http) delete copy.http.events;
  return copy;
}

function updateAndWriteRunState(state, block, result, timestamp, http) {
  const next = structuredClone(state || { schemaVersion: 1, sources: {} });
  next.schemaVersion = 1;
  next.sources = next.sources || {};
  const previous = next.sources[block.market] || {};
  const succeeded = result.status === 'success' || result.status === 'partial';
  const failureCount = succeeded ? 0 : (previous.consecutiveFailures || 0) + 1;
  const requestedCooldownMinutes = Number(result.retryAfterMinutes || 0);
  const failureBackoffMinutes = failureCount ? Math.min(720, [15, 60, 240, 720][Math.min(failureCount - 1, 3)]) : 0;
  const backoffMinutes = Math.max(failureBackoffMinutes, requestedCooldownMinutes);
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
    lastError: succeeded ? null : (result.error || 'unknown failure'),
    lastHttp: http ? {
      requests: http.requests,
      bytes: http.bytes,
      statusCounts: http.statusCounts,
      rateLimited: http.rateLimited,
      botBlockSuspected: http.botBlockSuspected,
      clientErrors: http.clientErrors,
      serverErrors: http.serverErrors,
      networkErrors: http.networkErrors
    } : (previous.lastHttp || null)
  };
  writeJsonAtomic(`${CACHE_ROOT}/run-state.json`, next, { pretty: true });
  return next;
}

async function main() {
  const startedMs = Date.now();
  const startedAt = nowIso();
  const runId = `${startedAt.replace(/[-:.TZ]/g, '').slice(0, 14)}-${crypto.randomUUID().slice(0, 8)}`;
  const source = argValue('source') || process.env.INPUT_SOURCE || null;
  const legacyFullRefreshRequested = truthy(argValue('full') || process.env.INPUT_FULL_REFRESH);
  const inputs = { source, legacyFullRefreshRequested, cacheRoot: CACHE_ROOT };
  const catalogResults = [];
  const blockResults = [];
  const compactResults = [];
  const aggregateStatusCounts = {};
  let plan = { generatedAt: startedAt, blocks: [], skipped: [] };
  let validation = null;
  let sourceStatus = null;
  let fatalError = null;

  console.log(`ingest run ${runId} started at ${startedAt}`);
  console.log(`inputs: source=${source || 'all-due'} cacheRoot=${CACHE_ROOT}`);
  if (legacyFullRefreshRequested) console.warn('--full/INPUT_FULL_REFRESH does not override freshness, cursors or backoff; normal planner state is being used.');

  try {
    try {
      const catalogResult = await refreshCatalogs({ cacheRoot: CACHE_ROOT });
      catalogResults.push(...catalogResult.results);
      for (const catalog of catalogResult.results) mergeStatusCounts(aggregateStatusCounts, catalog.metrics?.statusCounts || {});
      for (const catalog of catalogResult.results) {
        if (catalog.status === 'refreshed') console.log(`catalog ${catalog.catalog}: refreshed ${catalog.itemCount} entries`);
        else if (catalog.status === 'stale-kept') console.warn(`catalog ${catalog.catalog}: refresh failed; keeping ${catalog.itemCount} cached entries (${catalog.error})`);
      }
    } catch (error) {
      catalogResults.push({ catalog: 'all', status: 'failed', error: error.message });
      console.warn(`catalog refresh skipped: ${error.message}`);
    }

    const runState = readJson(`${CACHE_ROOT}/run-state.json`, { schemaVersion: 1, sources: {} });
    plan = planBlocks({
      runState,
      now: startedAt,
      source: source || null
    });

    console.log(`Planned ${plan.blocks.length} ingest block(s); skipped ${plan.skipped.length}.`);
    for (const skip of plan.skipped) console.log(`skip ${skip.id}: ${skip.reason}`);

    let state = runState;
    for (const block of plan.blocks) {
      const blockStarted = nowIso();
      const metrics = createHttpMetrics();
      console.log(`collect ${block.id}: ${block.reason}`);
      let result;
      let mergeSummary = null;
      try {
        const collect = adapterFor(block.adapter);
        const existingMarket = readMarket(CACHE_ROOT, block.market);
        result = await collect(block, { existingItems: existingMarket.items, cacheRoot: CACHE_ROOT, metrics });
        if ((result.status === 'success' || result.status === 'partial') && result.items.length) {
          mergeSummary = mergeMarketBlock(CACHE_ROOT, result, { now: nowIso() });
          result.contentHash = mergeSummary.contentHash;
        } else if (!result.items.length) {
          result.status = 'failed';
          result.error = 'adapter returned zero items';
        }
      } catch (error) {
        result = failureResult(block, error, metrics);
      }

      result.metrics = result.metrics || {};
      if (!result.metrics.durationMs) result.metrics.durationMs = Date.now() - new Date(blockStarted).getTime();
      const resultMetrics = { ...metrics, ...(result.metrics || {}) };
      resultMetrics.statusCounts = metrics.statusCounts || resultMetrics.statusCounts || {};
      resultMetrics.events = metrics.events || resultMetrics.events || [];
      const httpDetailed = summarizeHttpMetrics(resultMetrics, { includeEvents: true });
      const httpCompact = summarizeHttpMetrics(resultMetrics);
      mergeStatusCounts(aggregateStatusCounts, httpCompact.statusCounts);

      const finished = nowIso();
      state = updateAndWriteRunState(state, block, result, finished, httpCompact);
      const diagnostic = blockDiagnostic({
        runId,
        block,
        result,
        mergeSummary,
        http: httpDetailed,
        startedAt: blockStarted,
        finishedAt: finished
      });
      appendRunLog(CACHE_ROOT, compactBlockLog(diagnostic));
      blockResults.push(diagnostic);
      compactResults.push({
        block: block.id,
        market: block.market,
        status: result.status,
        items: result.items?.length || 0,
        error: result.error || null,
        http: {
          requests: httpCompact.requests,
          statusCounts: httpCompact.statusCounts,
          rateLimited: httpCompact.rateLimited,
          botBlockSuspected: httpCompact.botBlockSuspected
        }
      });

      const mergeText = mergeSummary ? ` inserted=${mergeSummary.inserted} changed=${mergeSummary.changed} unchanged=${mergeSummary.unchanged} retired=${mergeSummary.retired}` : '';
      console.log(`${result.status} ${block.id}: ${result.items?.length || 0} item(s); http ${httpCompact.requests} request(s), ${formatStatusCounts(httpCompact.statusCounts)}${mergeText}`);
      for (const warning of diagnostic.warnings) console.warn(`  warning ${block.market}: ${warning}`);
      for (const anomaly of httpCompact.anomalies) {
        console.warn(`  http ${block.market}: ${anomaly}`);
        annotate('warning', `${block.market}: ${anomaly}`);
      }
      if (result.status === 'failed') annotate('warning', `${block.market} ingestion failed: ${result.error || 'unknown failure'}`);
    }

    sourceStatus = writeSourceStatus(CACHE_ROOT, state);
    validation = validateCache(CACHE_ROOT);
    writeJsonAtomic(`${CACHE_ROOT}/validation.json`, {
      schemaVersion: 1,
      generatedAt: nowIso(),
      runId,
      ...validation
    }, { pretty: true });

    for (const warning of validation.warnings) console.warn(`cache warning: ${warning}`);
    if (validation.errors.length) {
      for (const error of validation.errors) console.error(`cache error: ${error}`);
      throw new Error(`Cache validation failed with ${validation.errors.length} error(s)`);
    }
  } catch (error) {
    fatalError = error;
  }

  const finishedAt = nowIso();
  const planned = plan.blocks.length;
  const failed = compactResults.filter((result) => result.status === 'failed').length;
  const partial = compactResults.filter((result) => result.status === 'partial').length;
  const succeeded = compactResults.filter((result) => result.status === 'success').length;
  const successOrPartial = succeeded + partial;
  const allAttemptedFailed = planned > 0 && successOrPartial === 0;
  const httpSummary = summarizeHttpMetrics({
    requests: blockResults.reduce((sum, result) => sum + (result.http?.requests || 0), 0)
      + catalogResults.reduce((sum, catalog) => sum + (catalog.metrics?.requests || 0), 0),
    bytes: blockResults.reduce((sum, result) => sum + (result.http?.bytes || 0), 0)
      + catalogResults.reduce((sum, catalog) => sum + (catalog.metrics?.bytes || 0), 0),
    statusCounts: aggregateStatusCounts,
    events: [
      ...catalogResults.flatMap((catalog) => catalog.metrics?.events || []),
      ...blockResults.flatMap((result) => result.http?.events || [])
    ]
  });
  const status = fatalError || allAttemptedFailed ? 'failed' : (failed || partial || !httpSummary.clean ? 'degraded' : 'ok');
  const runSummary = {
    schemaVersion: 1,
    kind: 'run',
    runId,
    startedAt,
    finishedAt,
    status,
    inputs,
    environment: {
      node: process.version,
      githubActions: process.env.GITHUB_ACTIONS === 'true',
      workflow: process.env.GITHUB_WORKFLOW || null,
      runAttempt: process.env.GITHUB_RUN_ATTEMPT || null
    },
    plan: {
      generatedAt: plan.generatedAt,
      blocks: plan.blocks.map((block) => ({ id: block.id, market: block.market, reason: block.reason, budget: block.budget })),
      skipped: plan.skipped
    },
    catalogs: catalogResults,
    results: compactResults,
    blockDiagnostics: blockResults,
    totals: {
      planned,
      succeeded,
      partial,
      failed,
      skipped: plan.skipped.length,
      requests: httpSummary.requests,
      bytes: httpSummary.bytes,
      statusCounts: httpSummary.statusCounts
    },
    http: {
      ...httpSummary,
      events: undefined
    },
    validation: validation ? { ok: validation.ok, errors: validation.errors, warnings: validation.warnings, markets: validation.markets } : null,
    sourceStatusGeneratedAt: sourceStatus?.generatedAt || null,
    fatalError: fatalError ? { message: fatalError.message, stack: fatalError.stack || null } : null,
    durationMs: Date.now() - startedMs
  };
  delete runSummary.http.events;

  writeJsonAtomic(`${CACHE_ROOT}/last-run.json`, runSummary, { pretty: true });
  const compactRunLog = {
    ...runSummary,
    blockDiagnostics: undefined,
    plan: { blocks: runSummary.plan.blocks.length, skipped: runSummary.plan.skipped }
  };
  delete compactRunLog.blockDiagnostics;
  appendRunLog(CACHE_ROOT, compactRunLog);

  console.log(JSON.stringify({
    ok: !fatalError && !allAttemptedFailed,
    runId,
    status,
    planned,
    succeeded,
    partial,
    failed,
    results: compactResults,
    http: {
      requests: httpSummary.requests,
      bytes: httpSummary.bytes,
      statusCounts: httpSummary.statusCounts,
      anomalies: httpSummary.anomalies
    },
    sources: Object.keys(sourceStatus?.sources || {}),
    durationMs: runSummary.durationMs
  }, null, 2));

  if (fatalError) throw fatalError;
  if (allAttemptedFailed) {
    annotate('error', `All ${planned} planned ingestion block(s) failed; existing cache was preserved and diagnostics were written.`);
    throw new Error(`All ${planned} planned ingestion block(s) failed`);
  }
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
