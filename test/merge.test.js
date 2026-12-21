import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mergeMarketBlock } from '../scripts/cache/merge.js';
import { readMarket, writeMarket } from '../scripts/cache/shards.js';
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

test('refresh bookkeeping and non-deal metadata do not count as deal changes', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'deals-cache-'));
  const firstItem = fixtureItem('1', 100);
  firstItem.image = 'https://images.example.com/first.jpg';
  firstItem.sourceMeta = {
    priceCheckedAt: '2026-01-01T00:00:00.000Z',
    ratingCount: 100,
    discoveryChannels: ['collection']
  };
  mergeMarketBlock(root, result([firstItem]), { now: '2026-01-01T00:00:00.000Z' });

  const repeat = fixtureItem('1', 100);
  repeat.image = 'https://images.example.com/changed-cdn-url.jpg';
  repeat.sourceMeta = {
    priceCheckedAt: '2026-01-02T00:00:00.000Z',
    ratingCount: 125,
    discoveryChannels: ['collection', 'cluster']
  };
  const merged = mergeMarketBlock(root, result([repeat]), { now: '2026-01-02T00:00:00.000Z' });
  assert.equal(merged.changed, 0);
  assert.equal(merged.unchanged, 1);
  const item = readMarket(root, 'test:gb').items.get('test:gb:1');
  assert.equal(item.lifecycle.lastChangedAt, '2026-01-01T00:00:00.000Z');
  assert.equal(item.lifecycle.lastSeenAt, '2026-01-02T00:00:00.000Z');
});

test('non-price semantic changes update content but do not move the deal change timestamp', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'deals-cache-'));
  mergeMarketBlock(root, result([fixtureItem('1', 100)]), { now: '2026-01-01T00:00:00.000Z' });

  const repeat = fixtureItem('1', 100);
  repeat.url = 'https://example.com/1?tracking=volatile';
  repeat.platforms = ['Windows', 'macOS'];
  repeat.offers[0].label = 'Refreshed storefront label';
  repeat.offers[0].price.endsAt = '2026-01-10T00:00:00.000Z';
  repeat.offers[0].conditions = ['Offer end date changed'];
  const merged = mergeMarketBlock(root, result([repeat]), { now: '2026-01-02T00:00:00.000Z' });

  assert.equal(merged.changed, 1);
  const item = readMarket(root, 'test:gb').items.get('test:gb:1');
  assert.equal(item.url, 'https://example.com/1?tracking=volatile');
  assert.equal(item.lifecycle.lastChangedAt, '2026-01-01T00:00:00.000Z');
  assert.equal(item.lifecycle.lastSeenAt, '2026-01-02T00:00:00.000Z');
});

test('price rises and same-price offer edits do not move the deal change timestamp', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'deals-cache-'));
  mergeMarketBlock(root, result([fixtureItem('1', 80)]), { now: '2026-01-01T00:00:00.000Z' });

  const risen = mergeMarketBlock(root, result([fixtureItem('1', 90)]), { now: '2026-01-02T00:00:00.000Z' });
  assert.equal(risen.changed, 1);
  assert.equal(readMarket(root, 'test:gb').items.get('test:gb:1').lifecycle.lastChangedAt, '2026-01-01T00:00:00.000Z');

  const samePrice = fixtureItem('1', 90);
  samePrice.offers[0].price.originalMinor = 450;
  samePrice.offers[0].price.discountPercent = 80;
  const edited = mergeMarketBlock(root, result([samePrice]), { now: '2026-01-03T00:00:00.000Z' });
  assert.equal(edited.changed, 1);
  assert.equal(readMarket(root, 'test:gb').items.get('test:gb:1').lifecycle.lastChangedAt, '2026-01-01T00:00:00.000Z');
});

test('legacy checksums do not cause a one-day mass change when semantic content is unchanged', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'deals-cache-'));
  mergeMarketBlock(root, result([fixtureItem('1', 100)]), { now: '2026-01-01T00:00:00.000Z' });
  const market = readMarket(root, 'test:gb');
  const stored = market.items.get('test:gb:1');
  stored.checksum = 'legacy-volatile-content-hash';
  writeMarket(root, 'test:gb', market.items, { generatedAt: '2026-01-01T01:00:00.000Z' });

  const merged = mergeMarketBlock(root, result([fixtureItem('1', 100)]), { now: '2026-01-02T00:00:00.000Z' });
  assert.equal(merged.changed, 0);
  assert.equal(merged.unchanged, 1);
  const item = readMarket(root, 'test:gb').items.get('test:gb:1');
  assert.equal(item.lifecycle.lastChangedAt, '2026-01-01T00:00:00.000Z');
});

test('primary-price drops move the deal change timestamp', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'deals-cache-'));
  mergeMarketBlock(root, result([fixtureItem('1', 100)]), { now: '2026-01-01T00:00:00.000Z' });
  const merged = mergeMarketBlock(root, result([fixtureItem('1', 80)]), { now: '2026-01-02T00:00:00.000Z' });
  assert.equal(merged.changed, 1);
  const item = readMarket(root, 'test:gb').items.get('test:gb:1');
  assert.equal(item.lifecycle.lastChangedAt, '2026-01-02T00:00:00.000Z');
  assert.equal(item.lifecycle.lastChangedBasis, 'price-drop');
});

test('legacy polluted change dates are repaired from the first low-price observation once', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'deals-cache-'));
  mergeMarketBlock(root, result([fixtureItem('1', 100)]), { now: '2026-01-01T00:00:00.000Z' });
  mergeMarketBlock(root, result([fixtureItem('1', 80)]), { now: '2026-01-02T00:00:00.000Z' });

  let market = readMarket(root, 'test:gb');
  const polluted = market.items.get('test:gb:1');
  delete polluted.lifecycle.lastChangedBasis;
  polluted.lifecycle.lastChangedAt = '2026-01-03T00:00:00.000Z';
  writeMarket(root, 'test:gb', market.items, { generatedAt: '2026-01-03T00:00:00.000Z' });

  const repaired = mergeMarketBlock(root, result([fixtureItem('1', 80)]), { now: '2026-01-04T00:00:00.000Z' });
  assert.equal(repaired.unchanged, 1);
  let item = readMarket(root, 'test:gb').items.get('test:gb:1');
  assert.equal(item.lifecycle.lastChangedAt, '2026-01-02T00:00:00.000Z');
  assert.equal(item.lifecycle.lastChangedBasis, 'legacy-inferred');

  mergeMarketBlock(root, result([fixtureItem('1', 80)]), { now: '2026-01-05T00:00:00.000Z' });
  item = readMarket(root, 'test:gb').items.get('test:gb:1');
  assert.equal(item.lifecycle.lastChangedAt, '2026-01-02T00:00:00.000Z');
  assert.equal(item.lifecycle.lastChangedBasis, 'legacy-inferred');
});

test('returning to sale at an unchanged price counts as a new deal change day', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'deals-cache-'));
  mergeMarketBlock(root, result([fixtureItem('1', 100)]), { now: '2026-01-01T00:00:00.000Z' });
  mergeMarketBlock(root, result([]), { now: '2026-01-02T00:00:00.000Z' });
  assert.equal(readMarket(root, 'test:gb').items.get('test:gb:1').lifecycle.state, 'missing');

  const merged = mergeMarketBlock(root, result([fixtureItem('1', 100)]), { now: '2026-01-03T00:00:00.000Z' });
  assert.equal(merged.changed, 1);
  const item = readMarket(root, 'test:gb').items.get('test:gb:1');
  assert.equal(item.lifecycle.state, 'active');
  assert.equal(item.lifecycle.firstSeenAt, '2026-01-01T00:00:00.000Z');
  assert.equal(item.lifecycle.lastChangedAt, '2026-01-03T00:00:00.000Z');
  assert.equal(item.lifecycle.lastChangedBasis, 'reactivated');
});
