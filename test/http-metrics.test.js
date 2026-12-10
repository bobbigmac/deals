import test from 'node:test';
import assert from 'node:assert/strict';
import { formatStatusCounts, summarizeHttpMetrics } from '../scripts/sources/http.js';

test('HTTP metrics summarise clean successful collection', () => {
  const summary = summarizeHttpMetrics({
    requests: 2,
    bytes: 100,
    statusCounts: { 200: 2 },
    events: [
      { status: 200, botHint: false },
      { status: 200, botHint: false }
    ]
  });
  assert.equal(summary.clean, true);
  assert.equal(summary.successfulResponses, 2);
  assert.equal(summary.rateLimited, false);
  assert.equal(summary.botBlockSuspected, false);
  assert.deepEqual(summary.anomalies, []);
});

test('HTTP metrics expose rate limiting and likely bot filtering separately', () => {
  const summary = summarizeHttpMetrics({
    requests: 4,
    bytes: 100,
    statusCounts: { 200: 1, 403: 1, 429: 1, 'network-error': 1 },
    events: [
      { status: 200, botHint: false },
      { status: 403, botHint: true },
      { status: 429, botHint: false },
      { status: null, botHint: false, error: 'timeout after 20000ms' }
    ]
  });
  assert.equal(summary.clean, false);
  assert.equal(summary.rateLimited, true);
  assert.equal(summary.botBlockSuspected, true);
  assert.equal(summary.networkErrors, 1);
  assert.ok(summary.anomalies.some((entry) => entry.includes('rate-limited')));
  assert.ok(summary.anomalies.some((entry) => entry.includes('forbidden')));
  assert.ok(summary.anomalies.some((entry) => entry.includes('network/timeout')));
});

test('HTTP status counts format compactly for run logs', () => {
  assert.equal(formatStatusCounts({ 200: 3, 429: 1, 'network-error': 2 }), '200×3 429×1 network-error×2');
  assert.equal(formatStatusCounts({}), 'no-requests');
});
