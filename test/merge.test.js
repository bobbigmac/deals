import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mergeMarketBlock } from '../scripts/cache/merge.js';
import { readMarket } from '../scripts/cache/shards.js';
import { makeItem, makeOffer, makePrice } from '../scripts/sources/normalize.js';

function fixtureItem(id, price = 100) {
  return makeItem({
    source: 'test',
    region: 'GB',
    sourceId: id,
    title: `Fixture ${id}`,
    url: `https://example.com/${id}`,
    sourceRank: Number(id),
    offers: [makeOffer({
      price: makePrice({ currency: 'GBP', current: price / 100, original: 10 })
    })]
  });
}

function result(items, complete = true) {
  return {
    market: 'test:gb',
    source: 'test',
    status: 'success',
    coverage: { mode: 'full', complete, expectedRows: items.length, fetchedRows: items.length },
    items,
    warnings: []
  };
}

test('merge preserves firstSeen for unchanged items and retires only after full absences', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'deals-cache-'));
  const first = mergeMarketBlock(root, result([fixtureItem('1'), fixtureItem('2')]), { now: '2026-01-01T00:00:00.000Z' });
  assert.equal(first.inserted, 2);

  const second = mergeMarketBlock(root, result([fixtureItem('1')]), { now: '2026-01-02T00:00:00.000Z' });
  assert.equal(second.unchanged, 1);
  assert.equal(second.missing, 1);
  let market = readMarket(root, 'test:gb');
  const one = market.items.get('test:gb:1');
  const two = market.items.get('test:gb:2');
  assert.equal(one.lifecycle.firstSeenAt, '2026-01-01T00:00:00.000Z');
  assert.equal(two.lifecycle.state, 'missing');

  const third = mergeMarketBlock(root, result([fixtureItem('1')]), { now: '2026-01-03T00:00:00.000Z' });
  assert.equal(third.retired, 1);
  market = readMarket(root, 'test:gb');
  assert.equal(market.items.get('test:gb:2').lifecycle.state, 'retired');
});

test('merge tracks lowest observed price without making routine observation a content change', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'deals-cache-'));
  mergeMarketBlock(root, result([fixtureItem('1', 100)]), { now: '2026-01-01T00:00:00.000Z' });
  const repeat = mergeMarketBlock(root, result([fixtureItem('1', 100)]), { now: '2026-01-02T00:00:00.000Z' });
  assert.equal(repeat.unchanged, 1);
  let item = readMarket(root, 'test:gb').items.get('test:gb:1');
  assert.equal(item.sourceMeta.priceObservation.signal, 'matches-low');
  assert.equal(item.sourceMeta.priceObservation.lowestObservedMinor, 100);

  mergeMarketBlock(root, result([fixtureItem('1', 80)]), { now: '2026-01-03T00:00:00.000Z' });
  item = readMarket(root, 'test:gb').items.get('test:gb:1');
  assert.equal(item.sourceMeta.priceObservation.signal, 'new-low');
  assert.equal(item.sourceMeta.priceObservation.lowestObservedMinor, 80);
  assert.equal(item.sourceMeta.priceObservation.previousLowestObservedMinor, 100);
});

test('partial coverage does not retire absent items', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'deals-cache-'));
  mergeMarketBlock(root, result([fixtureItem('1'), fixtureItem('2')]), { now: '2026-01-01T00:00:00.000Z' });
  const partial = result([fixtureItem('1')], false);
  partial.coverage.mode = 'sample';
  const merged = mergeMarketBlock(root, partial, { now: '2026-01-02T00:00:00.000Z' });
  assert.equal(merged.missing, 0);
  const market = readMarket(root, 'test:gb');
  assert.equal(market.items.get('test:gb:2').lifecycle.state, 'active');
});
