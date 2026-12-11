import { readJson } from './cdp.mjs';

export const INCREMENTAL_SCHEMA_VERSION = 1;

function truthy(value) {
  return value === true || value === 'true' || value === '1' || value === 'yes';
}

function unique(values) {
  return [...new Set(values.filter((value) => value != null && value !== '').map(String))];
}

function compactRecord(row, keyOf, titleOf, timeOf) {
  if (!row) return null;
  return {
    key: keyOf(row) ?? null,
    title: titleOf(row) || null,
    observedAt: timeOf(row) || null,
  };
}

export function stateIsComplete(state) {
  if (!state || typeof state !== 'object') return false;
  if (state.validation?.complete === true) return true;
  const status = String(state.status || '');
  return status === 'complete' || status.startsWith('completed');
}

export function readPreviousIncrementalState(stateFile) {
  const state = readJson(stateFile, null);
  const checkpoint = state?.incremental?.checkpoint || state?.checkpoint || null;
  return {
    state,
    checkpoint,
    complete: stateIsComplete(state),
  };
}

export function checkpointSummary(checkpoint) {
  if (!checkpoint) return null;
  return {
    generatedAt: checkpoint.generatedAt || null,
    scanMode: checkpoint.scanMode || null,
    stopReason: checkpoint.stopReason || null,
    newestObservedAt: checkpoint.newestObservedAt || null,
    firstRecord: checkpoint.firstRecord || null,
    boundaryKeyCount: Array.isArray(checkpoint.boundaryKeys) ? checkpoint.boundaryKeys.length : 0,
    rowCount: checkpoint.rowCount ?? null,
  };
}

export function resolveIncrementalPlan({ args, stateFile }) {
  const scanMode = String(args?.get?.('scan-mode') || '').toLowerCase();
  const incrementalValue = args?.get?.('incremental');
  const explicitlyDisabled = ['false', '0', 'no', 'off'].includes(String(incrementalValue).toLowerCase());
  const explicitlyFull = scanMode === 'full' || truthy(args?.get?.('full'));
  const requested = scanMode === 'incremental' || (!explicitlyFull && !explicitlyDisabled);
  const previous = readPreviousIncrementalState(stateFile);
  if (!requested) {
    return {
      requested: false,
      mode: 'full',
      checkpoint: null,
      previous,
      fallbackReason: explicitlyFull ? 'full-scan-requested' : 'incremental-disabled',
    };
  }
  if (!previous.checkpoint) {
    return {
      requested: true,
      mode: 'full',
      checkpoint: null,
      previous,
      fallbackReason: 'no-checkpoint',
    };
  }
  if (!previous.complete) {
    return {
      requested: true,
      mode: 'full',
      checkpoint: null,
      previous,
      fallbackReason: 'previous-scan-incomplete',
    };
  }
  return {
    requested: true,
    mode: 'incremental',
    checkpoint: previous.checkpoint,
    previous,
    fallbackReason: null,
  };
}

export function mergeKeyedRows(scanRows, previousRows, keyOf) {
  const merged = new Map();
  const scanKeys = new Set();
  for (const row of scanRows || []) {
    const key = keyOf(row);
    if (!key) continue;
    scanKeys.add(String(key));
    if (!merged.has(String(key))) merged.set(String(key), row);
  }
  const previousKeys = new Set();
  for (const row of previousRows || []) {
    const key = keyOf(row);
    if (!key) continue;
    previousKeys.add(String(key));
    if (!merged.has(String(key))) merged.set(String(key), row);
  }
  const overlapRows = [...scanKeys].filter((key) => previousKeys.has(key)).length;
  const rows = [...merged.values()];
  return {
    rows,
    scanRows: scanRows?.length || 0,
    scanUniqueRows: scanKeys.size,
    previousRows: previousRows?.length || 0,
    previousUniqueRows: previousKeys.size,
    overlapRows,
    mergedRows: rows.length,
    newRows: Math.max(0, scanKeys.size - overlapRows),
  };
}

export function buildCheckpoint({
  source,
  scanMode,
  rows,
  keyOf,
  titleOf = () => null,
  timeOf = () => null,
  ordering,
  previousCheckpoint = null,
  boundarySize = 40,
  mergedRowCount = null,
  stopReason = null,
  notes = [],
}) {
  const scanRows = (rows || []).filter((row) => keyOf(row));
  const scanKeys = unique(scanRows.map(keyOf));
  const priorKeys = Array.isArray(previousCheckpoint?.boundaryKeys) ? previousCheckpoint.boundaryKeys : [];
  const boundaryKeys = unique([...scanKeys.slice(0, boundarySize), ...priorKeys]).slice(0, boundarySize);
  const times = scanRows.map(timeOf).filter(Boolean).sort();
  const newestAt = times.at(-1) || previousCheckpoint?.newestObservedAt || null;
  const oldestAt = times[0] || null;
  const newestRow = newestAt ? scanRows.find((row) => timeOf(row) === newestAt) : null;
  return {
    version: INCREMENTAL_SCHEMA_VERSION,
    source,
    generatedAt: new Date().toISOString(),
    scanMode,
    stopReason,
    ordering,
    rowCount: scanRows.length,
    mergedRowCount: mergedRowCount ?? scanRows.length,
    firstRecord: compactRecord(scanRows[0], keyOf, titleOf, timeOf),
    lastRecord: compactRecord(scanRows.at(-1), keyOf, titleOf, timeOf),
    newestRecord: compactRecord(newestRow || scanRows[0], keyOf, titleOf, timeOf),
    newestObservedAt: newestAt,
    oldestObservedAt: oldestAt,
    boundaryKeys,
    boundaryKeyCount: boundaryKeys.length,
    notes,
  };
}

export function incrementalStateBlock({ plan, checkpoint, merge = null, implementation }) {
  return {
    version: INCREMENTAL_SCHEMA_VERSION,
    requested: !!plan?.requested,
    mode: plan?.mode || 'full',
    fallbackReason: plan?.fallbackReason || null,
    implementation: implementation || null,
    previousCheckpoint: checkpointSummary(plan?.checkpoint),
    merge,
    checkpoint,
  };
}
