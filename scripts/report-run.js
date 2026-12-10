#!/usr/bin/env node
import path from 'node:path';
import { readJson } from './cache/io.js';
import { formatStatusCounts } from './sources/http.js';

const CACHE_ROOT = process.env.DEALS_CACHE_ROOT || 'cache';

function cell(value) {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
}

function truncate(value, length = 150) {
  const text = String(value || '');
  return text.length > length ? `${text.slice(0, length - 1)}…` : text;
}

function coverageText(coverage) {
  if (!coverage) return '';
  const rows = coverage.fetchedRows ?? coverage.discoveredIds ?? coverage.categoryRows;
  const expected = coverage.expectedRows ?? coverage.total;
  const mode = coverage.mode || 'unknown';
  const completeness = coverage.complete === true ? 'complete' : 'partial';
  return `${mode}/${completeness}${rows !== undefined ? ` ${rows}${expected ? `/${expected}` : ''}` : ''}`;
}

const run = readJson(path.join(CACHE_ROOT, 'last-run.json'), null);
if (!run) {
  console.log(`## Deals ingestion diagnostics\n\nNo \`${path.join(CACHE_ROOT, 'last-run.json')}\` diagnostics file exists.`);
  process.exit(0);
}

const lines = [];
lines.push('## Deals ingestion diagnostics');
lines.push('');
lines.push(`- Run: \`${run.runId}\``);
lines.push(`- Status: **${run.status}**`);
lines.push(`- Started: ${run.startedAt}; finished: ${run.finishedAt}; duration: ${Math.round((run.durationMs || 0) / 1000)}s`);
lines.push(`- Blocks: ${run.totals?.planned ?? 0} planned, ${run.totals?.succeeded ?? 0} success, ${run.totals?.partial ?? 0} partial, ${run.totals?.failed ?? 0} failed, ${run.totals?.skipped ?? 0} skipped`);
lines.push(`- HTTP: ${run.totals?.requests ?? 0} requests, ${run.totals?.bytes ?? 0} bytes, statuses \`${formatStatusCounts(run.totals?.statusCounts || {})}\``);
if (run.validation) lines.push(`- Cache validation: ${run.validation.ok ? 'ok' : 'failed'}${run.validation.errors?.length ? ` (${run.validation.errors.length} errors)` : ''}`);

if (run.fatalError?.message) {
  lines.push('');
  lines.push(`Fatal error: \`${cell(truncate(run.fatalError.message, 240))}\``);
}

lines.push('');
lines.push('| Source | Result | Items | Coverage | HTTP | Notes |');
lines.push('| --- | ---: | ---: | --- | --- | --- |');
for (const block of run.blockDiagnostics || []) {
  const notes = [];
  if (block.error) notes.push(block.error);
  for (const anomaly of block.http?.anomalies || []) notes.push(anomaly);
  for (const warning of block.warnings || []) notes.push(warning);
  lines.push(`| ${cell(block.market)} | ${cell(block.status)} | ${block.itemsAccepted ?? 0} | ${cell(coverageText(block.coverage))} | ${cell(`${block.http?.requests ?? 0} req; ${formatStatusCounts(block.http?.statusCounts || {})}`)} | ${cell(truncate(notes.join('; '), 220))} |`);
}

const anomalies = [...new Set((run.blockDiagnostics || []).flatMap((block) => (block.http?.anomalies || []).map((anomaly) => `${block.market}: ${anomaly}`)))];
if (anomalies.length) {
  lines.push('');
  lines.push('### HTTP/bot-blocking anomalies');
  for (const anomaly of anomalies) lines.push(`- ${anomaly}`);
}

const catalogNotes = (run.catalogs || []).filter((catalog) => !['fresh', 'refreshed'].includes(catalog.status));
if (catalogNotes.length) {
  lines.push('');
  lines.push('### Catalog refresh notes');
  for (const catalog of catalogNotes) lines.push(`- ${catalog.catalog}: ${catalog.status}${catalog.error ? ` — ${catalog.error}` : ''}`);
}

if (run.plan?.skipped?.length) {
  lines.push('');
  lines.push('### Skipped as fresh/backed-off');
  for (const skip of run.plan.skipped) lines.push(`- ${skip.id}: ${skip.reason}${skip.backoffUntil ? ` until ${skip.backoffUntil}` : ''}`);
}

lines.push('');
lines.push(`Machine detail: \`${path.join(CACHE_ROOT, 'last-run.json')}\`; rolling compact history: \`${path.join(CACHE_ROOT, 'run-log.json')}\`.`);
console.log(lines.join('\n'));
