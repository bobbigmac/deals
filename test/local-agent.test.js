import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalizeGogCapture } from '../scripts/local-agent/collect-gog-library.mjs';
import { normalizeEpicCapture } from '../scripts/local-agent/collect-epic-transactions.mjs';
import { normalizeItchCapture } from '../scripts/local-agent/collect-itch-library.mjs';
import { normalizeLunaCapture } from '../scripts/local-agent/collect-luna-claims.mjs';
import { renderLocalAgentReference } from '../scripts/build/render-local-agent-reference.js';
import { renderAgentLayer } from '../scripts/build/render-agent-layer.js';
import { buildCheckpoint, mergeKeyedRows, resolveIncrementalPlan } from '../scripts/local-agent/incremental.mjs';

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

test('itch capture strips download tokens, preserves exact project IDs and merges repeated rows', () => {
  const row = (id, title, page, acquiredOn, extra = {}) => ({
    page,
    gameId: id,
    title,
    creator: 'Example Creator',
    creatorSlug: 'example-creator',
    creatorUrl: 'https://example-creator.itch.io/',
    acquiredOn,
    projectUrl: `https://example-creator.itch.io/example-${id}`,
    projectPath: `example-${id}`,
    imageUrl: `https://img.example/${id}.png`,
    downloadLinkPresent: true,
    downloadTokenExported: false,
    ...extra
  });
  const normalized = normalizeItchCapture({
    result: {
      stopReason: 'empty-page',
      pages: [
        { page: 1, status: 200, itemCount: 2, items: [row('101', 'Example Game', 1, '2026-01-02'), row('102', 'Example Asset Pack', 1, '2026-01-02')] },
        { page: 2, status: 200, itemCount: 2, items: [row('101', 'Example Game', 2, '2025-12-01'), row(null, 'Title Only Item', 2, '2025-12-01')] },
        { page: 3, status: 200, itemCount: 0, items: [] }
      ]
    }
  }, { capturedAt: '2026-01-03T00:00:00.000Z' });
  assert.equal(normalized.validation.complete, true);
  assert.equal(normalized.validation.itemRows, 4);
  assert.equal(normalized.validation.ownershipRows, 3);
  assert.equal(normalized.validation.duplicateRows, 1);
  assert.equal(normalized.validation.titleOnlyRows, 1);
  const exact = normalized.items.find((item) => item.sourceId === '101');
  assert.equal(exact.storeUrl, 'https://example-creator.itch.io/example-101');
  assert.deepEqual(exact.platform.acquisitionDates, ['2025-12-01', '2026-01-02']);
  assert.equal(normalized.items.every((item) => !/download\//.test(item.storeUrl || '')), true);
  assert.equal(normalized.warnings.some((warning) => warning.type === 'heterogeneous-library'), true);
});

test('Luna capture normalizes claim evidence without turning it into a live entitlement ledger', () => {
  const claim = (suffix, title, redemptionPlatforms, extra = {}) => ({
    orderId: `amzn1.pg.order.${suffix}`,
    itemId: `amzn1.pg.item.${suffix}`,
    offerId: `amzn1.pg.offer.${suffix}`,
    itemTitle: title,
    destinationAccountType: redemptionPlatforms.includes('EPIC_STORE') ? 'EPIC' : null,
    destinationAccountExported: false,
    orderState: 'SUCCEEDED',
    orderCreationDate: '2026-01-02T03:04:05Z',
    fulfillmentInfo: {
      deliveryStatus: 'DELIVERED',
      fulfillmentLastUpdatedDate: '2026-01-02T03:04:05Z',
      claimCodeExported: false,
      deepLinkUrlExported: false
    },
    item: {
      id: `amzn1.pg.item.${suffix}`,
      grantsCode: false,
      isFGWP: true,
      requiresLinkBeforeClaim: false,
      isDirectEntitlement: redemptionPlatforms.includes('AMAZON_GAMES_APP'),
      supportedSurfaces: ['HOME_PAGE'],
      isDeepLink: false,
      assets: {
        title,
        platforms: ['PC'],
        redemptionPlatforms,
        claimInstructions: 'Example instructions',
        cardMedia: { defaultMedia: { src1x: `https://images.example/${suffix}.jpg` } }
      },
      game: {
        id: `amzn1.pg.game.${suffix}`,
        isActiveAndVisible: true,
        assets: { title, publisher: 'Example Publisher' }
      },
      offers: [{ id: `amzn1.pg.offer.${suffix}`, endTime: '2026-02-01T00:00:00Z' }]
    },
    ...extra
  });
  const normalized = normalizeLunaCapture({
    result: {
      stopReason: 'no-next-token',
      pages: [{
        page: 1,
        status: 200,
        claimCount: 2,
        claims: [
          claim('aaaaaaa1-0000-4000-8000-000000000001', 'External Game', ['EPIC_STORE']),
          claim('aaaaaaa2-0000-4000-8000-000000000002', 'Amazon App Game', ['AMAZON_GAMES_APP'])
        ],
        nextTokenPresent: false
      }]
    }
  }, { capturedAt: '2026-01-03T00:00:00.000Z' });
  assert.equal(normalized.validation.complete, true);
  assert.equal(normalized.validation.claims, 2);
  assert.equal(normalized.validation.ownershipRows, 2);
  assert.equal(normalized.validation.titleOnlyRows, 0);
  const external = normalized.items.find((item) => item.title === 'External Game');
  const amazonApp = normalized.items.find((item) => item.title === 'Amazon App Game');
  assert.equal(external.platform.externalLibraryDelivery, true);
  assert.equal(external.platform.amazonGamesAppDelivery, false);
  assert.equal(amazonApp.platform.externalLibraryDelivery, false);
  assert.equal(amazonApp.platform.amazonGamesAppDelivery, true);
  assert.equal(normalized.warnings.some((warning) => warning.type === 'access-persistence-not-verified'), true);
  assert.equal(normalized.items.every((item) => item.evidenceClaims.every((evidence) => evidence.claimCodeExported === false && !('claimCode' in evidence))), true);

  const emptyTerminated = normalizeLunaCapture({
    result: {
      stopReason: 'empty-page-with-token',
      pages: [
        { page: 1, status: 200, claimCount: 1, claims: [claim('aaaaaaa3-0000-4000-8000-000000000003', 'Terminal Game', ['EPIC_STORE'])], nextTokenPresent: true },
        { page: 2, status: 200, claimCount: 0, claims: [], nextTokenPresent: true }
      ]
    }
  });
  assert.equal(emptyTerminated.validation.complete, true);
  assert.equal(emptyTerminated.validation.stopReason, 'empty-page-with-token');
});

test('incremental scan planning defaults to checkpointed resumes but honours full-scan control', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'deals-incremental-state-'));
  const stateFile = path.join(root, 'collector-state.json');
  const args = new Map();
  let plan = resolveIncrementalPlan({ args, stateFile });
  assert.equal(plan.mode, 'full');
  assert.equal(plan.fallbackReason, 'no-checkpoint');

  fs.writeFileSync(stateFile, JSON.stringify({
    validation: { complete: true },
    incremental: { checkpoint: { newestObservedAt: '2026-01-02T00:00:00.000Z', boundaryKeys: ['row:new'] } }
  }));
  plan = resolveIncrementalPlan({ args, stateFile });
  assert.equal(plan.mode, 'incremental');
  assert.equal(plan.checkpoint.newestObservedAt, '2026-01-02T00:00:00.000Z');

  plan = resolveIncrementalPlan({ args: new Map([['scan-mode', 'full']]), stateFile });
  assert.equal(plan.mode, 'full');
  assert.equal(plan.fallbackReason, 'full-scan-requested');

  fs.writeFileSync(stateFile, JSON.stringify({
    validation: { complete: false },
    incremental: { checkpoint: { newestObservedAt: '2026-01-02T00:00:00.000Z', boundaryKeys: ['row:new'] } }
  }));
  plan = resolveIncrementalPlan({ args, stateFile });
  assert.equal(plan.mode, 'full');
  assert.equal(plan.fallbackReason, 'previous-scan-incomplete');
  fs.rmSync(root, { recursive: true, force: true });
});

test('incremental merge is scan-first and checkpoints use scan evidence rather than alphabetical output', () => {
  const scanRows = [
    { id: 'new', title: 'Newest purchase', acquiredAt: '2026-01-04' },
    { id: 'overlap', title: 'Checkpoint overlap', acquiredAt: '2026-01-02' }
  ];
  const previousRows = [
    { id: 'overlap', title: 'Checkpoint overlap', acquiredAt: '2026-01-02' },
    { id: 'old', title: 'Older purchase', acquiredAt: '2025-12-01' }
  ];
  const keyOf = (row) => `game:${row.id}`;
  const merge = mergeKeyedRows(scanRows, previousRows, keyOf);
  assert.deepEqual(merge.rows.map((row) => row.id), ['new', 'overlap', 'old']);
  assert.equal(merge.overlapRows, 1);
  assert.equal(merge.newRows, 1);
  assert.equal(merge.mergedRows, 3);

  const checkpoint = buildCheckpoint({
    source: 'test-source',
    scanMode: 'incremental',
    rows: merge.rows,
    keyOf,
    titleOf: (row) => row.title,
    timeOf: (row) => row.acquiredAt,
    ordering: { field: 'acquiredAt', direction: 'descending' },
    mergedRowCount: merge.mergedRows,
    stopReason: 'reached-incremental-checkpoint'
  });
  assert.equal(checkpoint.firstRecord.key, 'game:new');
  assert.equal(checkpoint.newestObservedAt, '2026-01-04');
  assert.equal(checkpoint.oldestObservedAt, '2025-12-01');
  assert.equal(checkpoint.boundaryKeys[0], 'game:new');
  assert.equal(checkpoint.mergedRowCount, 3);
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
  assert.ok(index.files.some((entry) => entry.executableName === 'collect-itch-library.mjs'));
  assert.ok(index.files.some((entry) => entry.executableName === 'collect-luna-claims.mjs'));
  const epic = index.files.find((entry) => entry.executableName === 'collect-epic-transactions.mjs');
  assert.equal(epic.incrementalSupport.level, 'strong');
  const steam = index.files.find((entry) => entry.executableName === 'collect-steam-library.mjs');
  assert.equal(steam.incrementalSupport.level, 'full-scan-required');
  const gog = index.files.find((entry) => entry.executableName === 'collect-gog-library.mjs');
  assert.equal(gog.guide, 'agent/local-agent/guides/gog.md');
  assert.ok(fs.existsSync(path.join(dist, gog.guide)));
  assert.ok(index.guides.some((entry) => entry.file === 'agent/local-agent/guides/README.md'));
  for (const guide of index.guides) {
    const published = fs.readFileSync(path.join(dist, guide.file), 'utf8');
    const source = fs.readFileSync(path.join(root, guide.sourcePath), 'utf8');
    assert.equal(published, source);
  }
  fs.rmSync(dist, { recursive: true, force: true });
});

test('agent layer publishes a concise linked resource graph rather than a monolithic prompt', () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'deals-agent-layer-'));
  renderLocalAgentReference(root, dist);
  renderAgentLayer(root, dist);
  const entrypoint = fs.readFileSync(path.join(dist, 'agent-instructions.md'), 'utf8');
  assert.ok(entrypoint.includes('./agent/library-import.md'));
  assert.ok(entrypoint.includes('./agent/local-agent/index.json'));
  assert.ok(!entrypoint.includes('getFilteredProducts'));
  assert.ok(!entrypoint.includes('ClaimsContextQuery'));
  const index = JSON.parse(fs.readFileSync(path.join(dist, 'agent/index.json'), 'utf8'));
  assert.equal(index.kind, 'bobdavies.deals/agent-layer/v1');
  assert.equal(index.entrypoints.schema, 'ownership.schema.json');
  const browserApi = index.documents.find((document) => document.concern === 'browser-api');
  assert.ok(browserApi.relatedCode.includes('src/assets/agent-api.js'));
  for (const document of index.documents) assert.ok(fs.existsSync(path.join(dist, document.file)), document.file);
  assert.ok(fs.existsSync(path.join(dist, 'agent/browser-api.md')));
  assert.ok(fs.existsSync(path.join(dist, 'agent/local-agent/guides/itch.md')));
  const schema = JSON.parse(fs.readFileSync(path.join(dist, 'ownership.schema.json'), 'utf8'));
  assert.equal(schema.title, 'Deals reader library state');
  fs.rmSync(dist, { recursive: true, force: true });
});

