import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { planBlocks, updateRunState } from '../scripts/cache/planner.js';
import { ADAPTER_VERSIONS } from '../scripts/sources/adapter-versions.js';

const now = '2026-01-10T12:00:00.000Z';

test('planner respects freshness TTL', () => {
  const runState = {
    sources: {
      'nintendo:gb': { lastSuccessAt: '2026-01-10T09:00:00.000Z', lastAdapterVersion: ADAPTER_VERSIONS['nintendo-solr'] }
    }
  };
  const plan = planBlocks({ configFile: 'test/fixtures/sources.json', runState, now });
  assert.equal(plan.blocks.length, 0);
  assert.equal(plan.skipped.find((entry) => entry.id === 'nintendo:gb')?.reason, 'fresh');
});

test('planner schedules stale sources and manual source selection', () => {
  const runState = {
    sources: {
      'nintendo:gb': { lastSuccessAt: '2026-01-10T01:00:00.000Z', lastAdapterVersion: ADAPTER_VERSIONS['nintendo-solr'] }
    }
  };
  const plan = planBlocks({ configFile: 'test/fixtures/sources.json', runState, now, source: 'nintendo:gb' });
  assert.equal(plan.blocks.length, 1);
  assert.equal(plan.blocks[0].market, 'nintendo:gb');
  assert.equal(plan.blocks[0].reason, 'ttl-expired');
});

test('planner resumes incomplete cursor sweeps before TTL expiry', () => {
  const runState = {
    sources: {
      'nintendo:gb': {
        lastSuccessAt: '2026-01-10T11:30:00.000Z',
        lastAdapterVersion: ADAPTER_VERSIONS['nintendo-solr'],
        cursor: { nextStart: 3000, total: 11000, sortBy: 'Name_ASC' }
      }
    }
  };
  const plan = planBlocks({ configFile: 'test/fixtures/sources.json', runState, now, source: 'nintendo:gb' });
  assert.equal(plan.blocks.length, 1);
  assert.equal(plan.blocks[0].reason, 'resume-partial-sweep');
  assert.equal(plan.blocks[0].cursor.nextStart, 3000);
});

test('planner honours failure backoff and does not expose a full-refresh bypass', () => {
  const runState = {
    sources: {
      'nintendo:gb': {
        lastSuccessAt: '2026-01-10T01:00:00.000Z',
        lastAdapterVersion: ADAPTER_VERSIONS['nintendo-solr'],
        lastAttemptAt: '2026-01-10T11:55:00.000Z',
        consecutiveFailures: 1,
        backoffUntil: '2026-01-10T12:10:00.000Z'
      }
    }
  };
  const backedOff = planBlocks({ configFile: 'test/fixtures/sources.json', runState, now, source: 'nintendo:gb' });
  assert.equal(backedOff.blocks.length, 0);
  assert.equal(backedOff.skipped[0].reason, 'backoff');
  const legacyFullRequested = planBlocks({ configFile: 'test/fixtures/sources.json', runState, now, source: 'nintendo:gb', fullRefresh: true });
  assert.equal(legacyFullRequested.blocks.length, 0);
  assert.equal(legacyFullRequested.skipped[0].reason, 'backoff');
});

test('planner treats adapter logic version changes as ingestion eligibility', () => {
  const runState = {
    sources: {
      'nintendo:gb': { lastSuccessAt: '2026-01-10T09:00:00.000Z', lastAdapterVersion: 1 }
    }
  };
  const plan = planBlocks({ configFile: 'test/fixtures/sources.json', runState, now, source: 'nintendo:gb', adapterVersions: { 'nintendo-solr': 2 } });
  assert.equal(plan.blocks.length, 1);
  assert.equal(plan.blocks[0].reason, 'adapter-version-changed');

  const current = planBlocks({
    configFile: 'test/fixtures/sources.json',
    runState: { sources: { 'nintendo:gb': { lastSuccessAt: '2026-01-10T09:00:00.000Z', lastAdapterVersion: 2 } } },
    now,
    source: 'nintendo:gb',
    adapterVersions: { 'nintendo-solr': 2 }
  });
  assert.equal(current.blocks.length, 0);
  assert.equal(current.skipped[0].reason, 'fresh');
});

test('planner can compare adapter versions with existing cache manifests before run-state migration', () => {
  const cacheRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'deals-planner-cache-'));
  fs.mkdirSync(path.join(cacheRoot, 'markets', 'nintendo-gb'), { recursive: true });
  fs.writeFileSync(path.join(cacheRoot, 'markets', 'nintendo-gb', 'manifest.json'), JSON.stringify({ adapter: { version: 1 } }));
  const runState = {
    sources: {
      'nintendo:gb': { lastSuccessAt: '2026-01-10T09:00:00.000Z' }
    }
  };
  const plan = planBlocks({ configFile: 'test/fixtures/sources.json', runState, now, source: 'nintendo:gb', cacheRoot, adapterVersions: { 'nintendo-solr': 2 } });
  assert.equal(plan.blocks.length, 1);
  assert.equal(plan.blocks[0].reason, 'adapter-version-changed');
});

test('run state records the adapter version that produced a result', () => {
  const state = updateRunState({ schemaVersion: 1, sources: {} }, {
    market: 'nintendo:gb',
    config: {}
  }, {
    status: 'success',
    adapter: { name: 'nintendo-solr', version: 2 },
    coverage: { mode: 'full', complete: true }
  }, now);
  assert.equal(state.sources['nintendo:gb'].lastAdapterVersion, 2);
});

test('run state preserves explicit cooldowns and HTTP health without advancing adapter version on failure', () => {
  const state = updateRunState({ schemaVersion: 1, sources: { 'nintendo:gb': { lastAdapterVersion: 1 } } }, {
    market: 'nintendo:gb',
    config: {}
  }, {
    status: 'failed',
    error: 'rate limited',
    retryAfterMinutes: 60,
    adapter: { name: 'nintendo-solr', version: 2 },
    coverage: { mode: 'full', complete: false }
  }, now, {
    http: { requests: 3, bytes: 100, statusCounts: { 429: 1 }, rateLimited: true, botBlockSuspected: false, clientErrors: 1, serverErrors: 0, networkErrors: 0 }
  });
  const entry = state.sources['nintendo:gb'];
  assert.equal(entry.consecutiveFailures, 1);
  assert.equal(entry.backoffUntil, '2026-01-10T13:00:00.000Z');
  assert.equal(entry.lastAdapterVersion, 1);
  assert.equal(entry.lastHttp.rateLimited, true);
});

test('planner keeps fresh sources fresh when a legacy full flag is supplied', () => {
  const runState = {
    sources: {
      'nintendo:gb': { lastSuccessAt: '2026-01-10T09:00:00.000Z', lastAdapterVersion: ADAPTER_VERSIONS['nintendo-solr'] }
    }
  };
  const plan = planBlocks({ configFile: 'test/fixtures/sources.json', runState, now, fullRefresh: true });
  assert.equal(plan.blocks.length, 0);
  assert.equal(plan.skipped.find((entry) => entry.id === 'nintendo:gb')?.reason, 'fresh');
});
