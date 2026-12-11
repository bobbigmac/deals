import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalizeGogCapture } from '../scripts/local-agent/collect-gog-library.mjs';
import { normalizeEpicCapture } from '../scripts/local-agent/collect-epic-transactions.mjs';
import { renderLocalAgentReference } from '../scripts/build/render-local-agent-reference.js';

test('GOG capture normalizes exact product IDs across visible and hidden partitions', () => {
  const product = (id, title, extra = {}) => ({
    id,
    title,
    slug: `slug-${id}`,
    url: `/en/game/slug_${id}`,
    image: `//images.example/${id}.jpg`,
    worksOn: { Windows: true, Mac: false, Linux: false },
    category: 'Action',
    rating: 4,
    isGame: true,
    isMovie: false,
    availability: { isAvailable: true, isAvailableInAccount: true },
    ...extra
  });
  const normalized = normalizeGogCapture({
    result: {
      visible: { pages: [{ page: 1, totalProducts: 1, totalPages: 1, products: [product(123, 'Visible Game')] }] },
      hidden: { pages: [{ page: 1, totalProducts: 1, totalPages: 1, products: [product(456, 'Hidden Game', { isHidden: true })] }] }
    },
    collectionMethod: 'test'
  }, { capturedAt: '2026-01-01T00:00:00.000Z' });
  assert.equal(normalized.validation.complete, true);
  assert.equal(normalized.validation.itemCount, 2);
  assert.deepEqual(normalized.items.map((item) => item.sourceId).sort(), ['123', '456']);
  assert.equal(normalized.items.find((item) => item.sourceId === '456').platform.isHidden, true);
  assert.equal(normalized.items.find((item) => item.sourceId === '123').storeUrl, 'https://www.gog.com/en/game/slug_123');
});

test('Epic capture filters marketplaces, dedupes item evidence and excludes gift recipients', () => {
  const order = (orderId, marketplaceName, merchantGroup, item) => ({
    orderType: 'PURCHASE',
    orderId,
    createdAtMillis: Date.parse('2026-01-02T00:00:00Z'),
    items: [item],
    merchantGroup,
    marketplaceName,
    total: { amount: 0, currency: 'GBP' },
    promotions: [{ type: 'PROMOTION_RULE', amount: 1299, currency: 'GBP', title: 'Free promotion' }]
  });
  const normalized = normalizeEpicCapture({
    result: {
      stopReason: 'no-next-token',
      pages: [{
        page: 1,
        orders: [
          order('order-1', 'Epic Games Store', 'EGS_MKT', { description: 'Owned Game', quantity: 1, amount: 1299, currency: 'GBP', offerId: 'offer-1', namespace: 'namespace-1' }),
          order('order-2', 'Fab Marketplace', 'UE_MKT', { description: 'Asset Pack', quantity: 1, amount: 0, currency: 'GBP', offerId: 'fab-1', namespace: 'ue' }),
          order('order-3', 'Epic Games Store', 'EGS_MKT', { description: 'Gifted Game', quantity: 1, amount: 0, currency: 'GBP', offerId: 'gift-1', namespace: 'namespace-2', giftRecipient: { redacted: true } })
        ]
      }]
    }
  }, { capturedAt: '2026-01-03T00:00:00.000Z' });
  assert.equal(normalized.validation.complete, true);
  assert.equal(normalized.validation.orders, 3);
  assert.equal(normalized.validation.egsOrders, 2);
  assert.equal(normalized.validation.nonEgsOrders, 1);
  assert.equal(normalized.validation.ownershipRows, 1);
  assert.equal(normalized.validation.giftRecipientRowsExcluded, 1);
  assert.equal(normalized.items[0].sourceId, 'offer-1');
  assert.equal(normalized.items[0].platform.namespace, 'namespace-1');
  assert.deepEqual(normalized.items[0].platform.orderIds, ['order-1']);
  assert.equal(normalized.warnings.some((warning) => warning.type === 'endpoint-broader-than-egs-filter'), true);
});

test('local-agent reference publisher exposes exact text copies and machine metadata', () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'deals-local-agent-reference-'));
  const entries = renderLocalAgentReference(root, dist);
  assert.ok(entries.length >= 8);
  for (const entry of entries) {
    const published = fs.readFileSync(path.join(dist, entry.file), 'utf8');
    const source = fs.readFileSync(path.join(root, entry.sourcePath), 'utf8');
    assert.equal(published, source);
    assert.match(entry.sha256, /^[0-9a-f]{64}$/);
    assert.ok(entry.file.endsWith('.mjs.txt'));
  }
  const index = JSON.parse(fs.readFileSync(path.join(dist, 'agent/local-agent/index.json'), 'utf8'));
  assert.equal(index.executionModel, 'standalone-node-cdp-not-browser-runtime');
  assert.ok(index.files.some((entry) => entry.executableName === 'collect-gog-library.mjs'));
  assert.ok(index.files.some((entry) => entry.executableName === 'collect-epic-transactions.mjs'));
  fs.rmSync(dist, { recursive: true, force: true });
});

