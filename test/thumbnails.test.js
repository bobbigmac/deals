import test from 'node:test';
import assert from 'node:assert/strict';
import { buildThumbnailDigest } from '../scripts/build/thumbnails.js';
import { contentAddressedJsonFile } from '../scripts/build/publish-file.js';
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

test('content-addressed JSON names change with payload bytes', () => {
  const first = contentAddressedJsonFile('data/example.json', { value: 1 });
  const second = contentAddressedJsonFile('data/example.json', { value: 2 });
  const repeat = contentAddressedJsonFile('data/example.json', { value: 1 });
  assert.match(first.file, /^data\/example\.[0-9a-f]{16}\.json$/);
  assert.equal(first.file, repeat.file);
  assert.notEqual(first.file, second.file);
  assert.equal(first.sha256.length, 64);
});
