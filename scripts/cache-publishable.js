#!/usr/bin/env node
import path from 'node:path';
import { readJson } from './cache/io.js';

const cacheRoot = process.argv[2] || 'cache';
const startedAt = process.env.INGEST_STARTED_AT || null;
const errors = [];

const manifest = readJson(path.join(cacheRoot, 'manifest.json'), null);
if (!manifest?.markets || !Object.keys(manifest.markets).length) errors.push('cache/manifest.json is missing or has no markets');

const validation = readJson(path.join(cacheRoot, 'validation.json'), null);
if (!validation) errors.push('cache/validation.json is missing');
else if (!validation.ok) errors.push(`cache validation failed: ${(validation.errors || []).join('; ') || 'unknown error'}`);

const lastRun = readJson(path.join(cacheRoot, 'last-run.json'), null);
if (!lastRun?.runId) errors.push('cache/last-run.json is missing or has no runId');
if (lastRun?.runId && validation?.runId && lastRun.runId !== validation.runId) {
  errors.push(`validation runId ${validation.runId} does not match last run ${lastRun.runId}`);
}
if (startedAt && lastRun?.finishedAt) {
  const startedMs = Date.parse(startedAt);
  const finishedMs = Date.parse(lastRun.finishedAt);
  if (Number.isFinite(startedMs) && Number.isFinite(finishedMs) && finishedMs + 1000 < startedMs) {
    errors.push(`last-run diagnostics are stale: finished ${lastRun.finishedAt}, workflow ingestion started ${startedAt}`);
  }
}

if (errors.length) {
  for (const error of errors) console.error(error);
  process.exit(1);
}
console.log(`cache publishable: run ${lastRun.runId}, validation ok`);
