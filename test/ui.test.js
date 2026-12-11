import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCrossStorePriceIndex } from '../src/assets/cross-store.js';
import { dealCardHtml } from '../src/assets/deal-card.js';
import { isDlcLikeTitle, publishContentKind } from '../scripts/build/render-data.js';
import { renderIndex } from '../scripts/build/render-index.js';

function deal(key, source, title, current, extra = {}) {
  return {
    key,
    source,
    id: key,
    title,
    titleKey: title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(),
    url: `https://example.invalid/${key}`,
    price: { currency: 'GBP', current, original: current * 4, discount: 75, endsAt: extra.endsAt || null },
    platforms: extra.platforms || [],
    ...extra
  };
}

test('cross-store price index compares exact same titles across stores only', () => {
  const xbox = deal('xbox:gb:1', 'xbox', 'Example Game', 200);
  const steam = deal('steam:gb:1', 'steam', 'Example Game', 150);
  const ps = deal('playstation:gb:1', 'playstation', 'Example Game Deluxe', 100);
  const index = buildCrossStorePriceIndex([xbox, steam, ps]);
  assert.deepEqual(index.get('xbox:gb:1').map((row) => [row.source, row.current]), [['steam', 150], ['xbox', 200]]);
  assert.equal(index.get('xbox:gb:1')[0].isLowest, true);
  assert.equal(index.get('playstation:gb:1'), undefined);
});

test('deal cards keep only thumbnail discount and current price', () => {
  const html = dealCardHtml(deal('xbox:gb:1', 'xbox', 'Example Game', 200));
  assert.equal((html.match(/75% off/g) || []).length, 1);
  assert.equal(html.includes('<s>'), false);
  assert.equal(html.includes('deal-saving'), false);
  assert.equal(html.includes('deal-store'), false);
  assert.ok(html.includes('<strong>£2.00</strong>'));
});

test('deal cards mark PlayStoreSales price-drop percentages as approximate', () => {
  const item = deal('google-play:gb:1', 'google-play', 'Observed Drop', 249, {
    price: {
      currency: 'GBP',
      current: 249,
      original: null,
      discount: 90,
      endsAt: null,
      discountBasis: 'playstoresales-usd-price-pair',
      priceType: 'price-drop'
    }
  });
  const html = dealCardHtml(item);
  assert.ok(html.includes('≈90% off'));
  assert.ok(html.includes('Approximate discount reported by PlayStoreSales'));
  assert.equal(html.includes('£0.00'), false);
});

test('deal cards show ending only inside the final week', () => {
  const now = new Date('2026-01-10T12:00:00Z');
  const soon = deal('xbox:gb:1', 'xbox', 'Example Game', 200, { endsAt: '2026-01-16T12:00:00Z' });
  const later = deal('xbox:gb:2', 'xbox', 'Example Game', 200, { endsAt: '2026-01-18T12:00:01Z' });
  assert.ok(dealCardHtml(soon, { now }).includes('6d left'));
  assert.equal(dealCardHtml(later, { now }).includes('ending-badge'), false);
});

test('publish kind classification uses explicit metadata plus conservative DLC phrases', () => {
  assert.equal(publishContentKind({ source: 'xbox', title: 'Example Pack', contentKind: 'game', sourceMeta: { productType: 'Durable', productKind: 'Durable' } }), 'dlc');
  assert.equal(publishContentKind({ source: 'playstation', title: 'Example Costume', contentKind: 'game', sourceMeta: { classification: 'Costume' } }), 'dlc');
  assert.equal(publishContentKind({ source: 'playstation', title: 'Example Game', contentKind: 'game', sourceMeta: { classification: 'Full Game' } }), 'game');
  assert.equal(isDlcLikeTitle('Example Game: Season Pass'), true);
  assert.equal(isDlcLikeTitle('Example Game'), false);
});

test('cross-store chips appear only when exact same title is on sale in multiple stores', () => {
  const xbox = deal('xbox:gb:1', 'xbox', 'Example Game', 200);
  const steam = deal('steam:gb:1', 'steam', 'Example Game', 150);
  const other = deal('playstation:gb:1', 'playstation', 'Other Game', 100);
  const index = buildCrossStorePriceIndex([xbox, steam, other]);
  const xboxHtml = dealCardHtml(xbox, { crossPrices: index.get(xbox.key) || [] });
  const otherHtml = dealCardHtml(other, { crossPrices: index.get(other.key) || [] });
  assert.ok(xboxHtml.includes('cross-store-prices'));
  assert.ok(xboxHtml.includes('best'));
  assert.equal((xboxHtml.match(/price-chip/g) || []).length, 2);
  assert.equal(otherHtml.includes('cross-store-prices'), false);
});

test('server-rendered controls default DLC hiding on and use compact percent input', () => {
  const item = deal('xbox:gb:1', 'xbox', 'Example Game', 200);
  const html = renderIndex({
    generatedAt: '2026-01-10T12:00:00Z',
    items: [item],
    manifest: { markets: [{ source: 'xbox', count: 1, degraded: false, updatedAt: '2026-01-10T12:00:00Z' }] },
    featured: { sections: { largestDiscount: [item], endingSoon: [], perStore: { xbox: [item] } } }
  });
  assert.ok(html.includes('id="filter-hide-dlc" checked'));
  assert.ok(html.includes('input-with-suffix'));
  assert.equal(html.includes('cross-store-prices'), false);
});
