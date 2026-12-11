import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildCrossStorePriceIndex } from '../src/assets/cross-store.js';
import { dealCardHtml, libraryCardHtml } from '../src/assets/deal-card.js';
import { isDlcLikeTitle, publishContentKind } from '../scripts/build/render-data.js';
import { renderIndex } from '../scripts/build/render-index.js';
import { renderLibraryPage } from '../scripts/build/render-library-page.js';
import { renderSettingsPage } from '../scripts/build/render-settings-page.js';
import { loadLibraryViewSettings, loadSettings, saveLibraryViewSettings, saveSettings } from '../src/assets/state.js';
import { entryAcquiredAt, groupOwnedEntries, libraryPaginationHtml, sortLibraryGames } from '../src/assets/library-view.js';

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
  assert.ok(dealCardHtml(soon, { now }).includes('6d'));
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
  const html = renderIndex({
    generatedAt: '2026-01-10T12:00:00Z',
    manifest: { markets: [{ source: 'xbox', count: 1, degraded: false, updatedAt: '2026-01-10T12:00:00Z' }] }
  });
  assert.ok(html.includes('id="filter-hide-dlc" checked'));
  assert.ok(html.includes('input-with-suffix'));
  assert.equal(html.includes('cross-store-prices'), false);
});

test('routes expose Deals Library and right-placed Settings navigation without homepage secondary panels', () => {
  const manifest = { markets: [{ source: 'xbox', count: 1, degraded: false, updatedAt: '2026-01-10T12:00:00Z' }] };
  const html = renderIndex({
    generatedAt: '2026-01-10T12:00:00Z',
    manifest
  });
  assert.ok(html.includes('href="./library/"'));
  assert.ok(html.includes('class="nav-settings" href="./settings/"'));
  assert.equal(html.includes('Dashboard'), false);
  assert.equal(html.includes('Library import'), false);
  assert.equal(html.includes('data-stats-panel'), false);
  assert.equal(html.includes('source-status'), false);
  assert.equal(html.includes('library-callout'), false);
  assert.ok(html.includes('id="all-deals-heading"'));
  assert.ok(html.includes('deal-loading-state'));
  assert.equal(html.includes('data-library-action='), false);
  assert.equal(html.includes('deal-card'), false);
  assert.equal(html.includes('deal-card-skeleton'), false);
  assert.equal(html.includes('loading-grid'), false);
});

test('library and settings routes separate browsing from data management', () => {
  const manifest = { markets: [{ source: 'xbox', count: 1, degraded: false, updatedAt: '2026-01-10T12:00:00Z' }] };
  const library = renderLibraryPage({ manifest });
  const settings = renderSettingsPage({ manifest });
  assert.ok(library.includes('id="library-controls"'));
  assert.ok(library.includes('id="library-store-filters"'));
  assert.ok(library.includes('value="acquired"'));
  assert.ok(library.includes('value="platforms"'));
  assert.equal(library.includes('id="library-filter-store"'), false);
  assert.ok(library.includes('data-agent-scope="library-view"'));
  assert.ok(library.includes('../settings/'));
  assert.equal(settings.includes('id="library-file"'), false);
  assert.equal(settings.includes('id="library-paste"'), false);
  assert.equal(settings.includes('id="library-export"'), false);
  assert.ok(settings.includes('CDP) control by your own local agent is the expected path'));
  assert.ok(settings.includes('id="library-download"'));
  assert.ok(settings.includes('ownership.example.json'));
  assert.ok(settings.includes('id="data-stats"'));
  assert.ok(settings.includes('source-status'));
});

test('owned entries dedupe into cross-store games with acquisition fallback recency', () => {
  const groups = groupOwnedEntries([
    { store: 'steam', id: '1', title: 'The Witcher 3: Wild Hunt', state: 'owned', updatedAt: '2025-01-01T00:00:00Z' },
    { store: 'gog', id: '2', title: 'The Witcher 3: Wild Hunt Game of the Year Edition', state: 'owned', updatedAt: '2025-02-01T00:00:00Z' },
    { store: 'xbox', id: '3', title: '911 Operator', state: 'owned', acquiredAt: '2024-05-01T00:00:00Z', updatedAt: '2025-03-01T00:00:00Z' },
    { store: 'playstation', id: '4', title: '911 Operator', state: 'owned', updatedAt: '2025-04-01T00:00:00Z' },
    { store: 'steam', id: '5', title: 'Rejected Game', state: 'ignored', updatedAt: '2025-05-01T00:00:00Z' },
    { store: 'steam', id: '6', title: 'Alias Game', aliases: ['Shared Alias'], state: 'owned', updatedAt: '2025-01-01T00:00:00Z' },
    { store: 'gog', id: '7', title: 'Shared Alias', state: 'owned', updatedAt: '2025-01-02T00:00:00Z' }
  ]);
  assert.equal(groups.length, 3);
  assert.equal(groups.find((group) => group.title === 'Alias Game').storeCount, 2);
  const witcher = groups.find((group) => group.title === 'The Witcher 3: Wild Hunt');
  assert.deepEqual(witcher.stores, ['gog', 'steam']);
  assert.equal(witcher.storeCount, 2);
  assert.equal(witcher.recencyAt, '2025-02-01T00:00:00.000Z');
  const operator = groups.find((group) => group.title === '911 Operator');
  assert.equal(operator.storeCount, 2);
  assert.equal(operator.recencyAt, '2024-05-01T00:00:00.000Z');
  assert.equal(operator.recencyKind, 'acquired');
});

test('library platform sort puts games owned in more storefronts first', () => {
  const groups = groupOwnedEntries([
    { store: 'steam', id: '1', title: 'Single Store Game', state: 'owned', updatedAt: '2025-01-01T00:00:00Z' },
    { store: 'steam', id: '2', title: 'No Man\'s Sky', state: 'owned', updatedAt: '2024-01-01T00:00:00Z' },
    { store: 'gog', id: '3', title: 'No Man\'s Sky', state: 'owned', updatedAt: '2024-01-02T00:00:00Z' },
    { store: 'xbox', id: '4', title: 'No Man\'s Sky', state: 'owned', updatedAt: '2024-01-03T00:00:00Z' }
  ]);
  assert.equal(sortLibraryGames(groups, 'platforms')[0].title, 'No Man\'s Sky');
});

test('library pagination exposes bounded numbered controls', () => {
  const html = libraryPaginationHtml(1000, 5);
  assert.ok(html.includes('data-library-page="4"'));
  assert.ok(html.includes('data-library-page="5" aria-current="page"'));
  assert.ok(html.includes('data-library-page="10"'));
  assert.equal(libraryPaginationHtml(100, 1), '');
});

test('acquisition evidence accepts common collector date fields without inventing dates', () => {
  assert.equal(entryAcquiredAt({ acquiredOn: '2024-05-18' }), '2024-05-18T00:00:00.000Z');
  assert.equal(entryAcquiredAt({ platform: { acquisitionDates: ['2023-01-01', '2024-01-01'] } }), '2024-01-01T00:00:00.000Z');
  assert.equal(entryAcquiredAt({ platform: { lastClaimedAt: '2024-02-01T00:00:00.000Z' } }), '2024-02-01T00:00:00.000Z');
  assert.equal(entryAcquiredAt({ updatedAt: '2025-01-01T00:00:00Z' }), null);
});

test('library cards reuse the card shell without deal actions or thumbnail clutter', () => {
  const html = libraryCardHtml({
    source: 'steam',
    id: '1091500',
    title: 'Cyberpunk 2077',
    confidence: 'exact-id',
    image: 'https://images.example.com/xbox/cyberpunk.jpg',
    imageSource: 'xbox'
  });
  assert.ok(html.includes('deal-card library-card'));
  assert.ok(html.includes('Steam'));
  assert.equal(html.includes('image via'), false);
  assert.equal(html.includes('data-library-action'), false);
  assert.equal(html.includes('deal-price'), false);

  const canonical = libraryCardHtml({
    store: 'xbox',
    id: 'BX3M8L83BBRW',
    title: 'Canonical store entry',
    confidence: 'exact-id'
  });
  assert.ok(canonical.includes('Xbox'));
  assert.ok(canonical.includes('store-xbox'));

  const grouped = libraryCardHtml(groupOwnedEntries([
    { store: 'steam', id: '1', title: 'The Witcher 3: Wild Hunt', state: 'owned', url: 'https://store.steampowered.com/app/1', updatedAt: '2025-01-01T00:00:00Z' },
    { store: 'gog', id: '2', title: 'The Witcher 3: Wild Hunt Game of the Year Edition', state: 'owned', url: 'https://www.gog.com/game/witcher', updatedAt: '2025-02-01T00:00:00Z' }
  ])[0]);
  assert.ok(grouped.includes('store-steam'));
  assert.ok(grouped.includes('store-gog'));
  assert.ok(grouped.includes('2 owned platforms'));
  assert.ok(grouped.includes('Ingested 1 Feb 2025'));
});

test('card actions are pinned and cards use deferred offscreen rendering', () => {
  const css = fs.readFileSync(new URL('../src/assets/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.deal-card\s*{[^}]*content-visibility:\s*auto/);
  assert.match(css, /\.library-actions\s*{[^}]*margin-block-start:\s*auto/);
});

test('deals and library filter settings persist independently', () => {
  const backing = new Map();
  const original = globalThis.localStorage;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key) => backing.get(key) ?? null,
      setItem: (key, value) => backing.set(key, String(value))
    }
  });
  try {
    saveSettings({ ...loadSettings(), search: 'deal search', sort: 'price' });
    saveLibraryViewSettings({ search: 'library search', store: 'xbox', sort: 'updated' });
    assert.equal(loadSettings().search, 'deal search');
    assert.equal(loadSettings().sort, 'price');
    assert.equal(loadLibraryViewSettings().search, 'library search');
    assert.equal(loadLibraryViewSettings().store, 'xbox');
    assert.equal(loadLibraryViewSettings().sort, 'updated');
  } finally {
    if (original === undefined) delete globalThis.localStorage;
    else Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: original });
  }
});

test('browser agent API exposes the machine resource graph as structured data', () => {
  const source = fs.readFileSync(new URL('../src/assets/agent-api.js', import.meta.url), 'utf8');
  assert.ok(source.includes('async function agentIndex()'));
  assert.ok(source.includes("agent/index.json"));
  assert.ok(source.includes('agentIndex,'));
});
