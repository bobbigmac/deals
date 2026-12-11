import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { absoluteUrl, metadataTags } from '../scripts/build/site-metadata.js';
import { writeOpenGraphImages } from '../scripts/build/og-images.js';

test('metadata tags include canonical social image and JSON-LD', () => {
  const html = metadataTags({
    title: 'Deals — what is on sale right now',
    description: 'A static UK games-deals dashboard.',
    route: '',
    imageRoute: 'og/index.jpg'
  });
  assert.equal(absoluteUrl('library/'), 'https://bobdavies.co.uk/deals/library/');
  assert.ok(html.includes('<link rel="canonical" href="https://bobdavies.co.uk/deals/">'));
  assert.ok(html.includes('property="og:image" content="https://bobdavies.co.uk/deals/og/index.jpg"'));
  assert.ok(html.includes('property="og:image:width" content="1200"'));
  assert.ok(html.includes('property="og:image:height" content="630"'));
  assert.ok(html.includes('name="twitter:card" content="summary_large_image"'));
  assert.ok(html.includes('"@type":"WebSite"'));
});

test('opengraph writer emits substantive 1200x630 JPEG cards', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deals-og-'));
  const written = await writeOpenGraphImages(dir);
  assert.deepEqual(written.map((row) => row.file).sort(), ['og/index.jpg', 'og/library.jpg', 'og/settings.jpg']);
  for (const row of written) {
    const file = path.join(dir, row.file);
    const meta = await sharp(file).metadata();
    assert.equal(meta.format, 'jpeg');
    assert.equal(meta.width, 1200);
    assert.equal(meta.height, 630);
    assert.ok(fs.statSync(file).size > 5000);
  }
});
