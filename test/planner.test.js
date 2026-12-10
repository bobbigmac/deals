import test from 'node:test';
import assert from 'node:assert/strict';
import { planBlocks } from '../scripts/cache/planner.js';

const now = '2026-01-10T12:00:00.000Z';

test('planner respects freshness TTL', () => {
  const runState = {
    sources: {
      'nintendo:gb': { lastSuccessAt: '2026-01-10T09:00:00.000Z' }
    }
  };
  const plan = planBlocks({ configFile: 'test/fixtures/sources.json', runState, now });
  assert.equal(plan.blocks.length, 0);
  assert.equal(plan.skipped.find((entry) => entry.id === 'nintendo:gb')?.reason, 'fresh');
});

test('planner schedules stale sources and manual source selection', () => {
  const runState = {
    sources: {
      'nintendo:gb': { lastSuccessAt: '2026-01-10T01:00:00.000Z' }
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

test('planner keeps fresh sources fresh when a legacy full flag is supplied', () => {
  const runState = {
    sources: {
      'nintendo:gb': { lastSuccessAt: '2026-01-10T09:00:00.000Z' }
    }
  };
  const plan = planBlocks({ configFile: 'test/fixtures/sources.json', runState, now, fullRefresh: true });
  assert.equal(plan.blocks.length, 0);
  assert.equal(plan.skipped.find((entry) => entry.id === 'nintendo:gb')?.reason, 'fresh');
});
