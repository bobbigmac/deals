import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildThumbnailDigest, collectThumbnailRows } from '../scripts/build/thumbnails.js';
import { contentAddressedJsonFile } from '../scripts/build/publish-file.js';
import { loadPublishCatalogs } from '../scripts/build/render-data.js';
import { writeMarket } from '../scripts/cache/shards.js';
import { writeCatalog } from '../scripts/catalog/ephellon.js';
import { buildThumbnailIndex, resolveThumbnail } from '../src/assets/library-view.js';
import { ownershipTitleKey } from '../src/assets/title-key.js';

test('thumbnail digest compresses repeated endpoint prefixes and round-trips exact IDs', () => {
  const rows = [
    { key: 'xbox:gb:A1', source: 'xbox', id: 'A1', titleKey: ownershipTitleKey('Example Game'), image: 'https://images.example.com/shared/storefront/a.jpg' },
    { key: 'xbox:gb:2', source: 'xbox', id: '2', titleKey: ownershipTitleKey('Other Game'), image: 'https://images.example.com/shared/storefront/b.jpg' }
  ];
  const digest = buildThumbnailDigest(rows);
  assert.equal(digest.schema, 'bobdavies.deals/thumbnails/v1');
  assert.equal(digest.entryCount, 2);
  assert.ok(digest.prefixes.includes('https://images.example.com/shared/storefront/'));
  assert.deepEqual(digest.urls.map(([, suffix]) => suffix).sort(), ['a.jpg', 'b.jpg']);
  const index = buildThumbnailIndex(digest);
  assert.equal(index.byExactId.get('xbox:a1').image, 'https://images.example.com/shared/storefront/a.jpg');
  assert.equal(index.byTitle.get('example game')[0].source, 'xbox');
  assert.equal(resolveThumbnail({ store: 'xbox', id: 'A1', title: 'Unrelated Name' }, index).image, 'https://images.example.com/shared/storefront/a.jpg');
  assert.equal(resolveThumbnail({ store: 'steam', title: 'Example Game' }, index).image, 'https://images.example.com/shared/storefront/a.jpg');
});

test('thumbnail resolution prefers the matching storefront before cross-store fallback', () => {
  const digest = buildThumbnailDigest([
    { key: 'xbox:gb:A1', source: 'xbox', id: 'A1', titleKey: ownershipTitleKey('Example Game'), image: 'https://images.example.com/xbox/a.jpg' },
    { key: 'steam:gb:10', source: 'steam', id: '10', titleKey: ownershipTitleKey('Example Game'), image: 'https://images.example.com/steam/a.jpg' }
  ]);
  const index = buildThumbnailIndex(digest);
  assert.equal(resolveThumbnail({ store: 'steam', title: 'Example Game' }, index).image, 'https://images.example.com/steam/a.jpg');
  assert.equal(resolveThumbnail({ store: 'itch', title: 'Example Game' }, index).image, 'https://images.example.com/xbox/a.jpg');
});

test('thumbnail collection includes reference catalogues and prefers market rows for duplicate exact IDs', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'deals-thumbnail-cache-'));
  const item = {
    key: 'xbox:gb:A1',
    source: 'xbox',
    sourceId: 'A1',
    title: 'Example Game',
    image: 'https://images.example.com/market/a.jpg',
    checksum: 'market-a1',
    lifecycle: { state: 'active' }
  };
  writeMarket(root, 'xbox:gb', new Map([[item.key, item]]), { generatedAt: '2026-01-01T00:00:00.000Z' });
  writeCatalog(root, 'xbox', [
    { id: 'A1', title: 'Example Game', image: 'https://images.example.com/catalog/a.jpg' },
    { id: 'B2', title: 'Catalog Only Game', image: 'https://images.example.com/catalog/b.jpg' }
  ], { generatedAt: '2026-01-01T00:00:00.000Z', fetchedAt: '2026-01-01T00:00:00.000Z' });
  const rows = collectThumbnailRows(root);
  assert.equal(rows.length, 2);
  assert.equal(rows.find((row) => row.id === 'A1').image, 'https://images.example.com/market/a.jpg');
  assert.equal(rows.find((row) => row.id === 'B2').image, 'https://images.example.com/catalog/b.jpg');
  const published = loadPublishCatalogs(root);
  assert.equal(published[0].items.find((row) => row.id === 'B2').image, undefined);
});

test('content-addressed JSON names change with payload bytes', () => {
  const first = contentAddressedJsonFile('data/example.json', { value: 1 });
  const second = contentAddressedJsonFile('data/example.json', { value: 2 });
  const repeat = contentAddressedJsonFile('data/example.json', { value: 1 });
  assert.match(first.file, /^data\/example\.[0-9a-f]{16}\.json$/);
  assert.equal(first.file, repeat.file);
  assert.notEqual(first.file, second.file);
  assert.equal(first.sha256.length, 64);
});
