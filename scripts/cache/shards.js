import path from 'node:path';
import fs from 'node:fs';
import { contentHash, ensureDir, readJson, sha256, writeJsonAtomic } from './io.js';

export const DEFAULT_SHARD_COUNT = 16;

export function marketDirectoryName(market) {
  return market.replace(/:/g, '-').toLowerCase();
}

export function shardIndexForKey(key, shardCount = DEFAULT_SHARD_COUNT) {
  const digest = sha256(String(key));
  return Number.parseInt(digest.slice(0, 8), 16) % shardCount;
}

export function shardFileName(index) {
  return `items.${String(index).padStart(2, '0')}.json`;
}

function sortObjectByKey(object) {
  return Object.fromEntries(Object.entries(object).sort(([a], [b]) => a.localeCompare(b)));
}

export function marketDir(cacheRoot, market) {
  return path.join(cacheRoot, 'markets', marketDirectoryName(market));
}

export function readMarket(cacheRoot, market) {
  const dir = marketDir(cacheRoot, market);
  const manifestPath = path.join(dir, 'manifest.json');
  const oldManifest = readJson(manifestPath, null);
  const shardCount = oldManifest?.shardCount || oldManifest?.shards?.length || DEFAULT_SHARD_COUNT;
  const items = new Map();
  const shardPayloads = new Map();

  for (let index = 0; index < shardCount; index += 1) {
    const file = shardFileName(index);
    const payload = readJson(path.join(dir, file), null);
    if (!payload?.items) continue;
    const sorted = sortObjectByKey(payload.items);
    shardPayloads.set(index, sorted);
    for (const [key, item] of Object.entries(sorted)) items.set(key, item);
  }

  return {
    dir,
    market,
    shardCount,
    manifest: oldManifest,
    items,
    shardPayloads
  };
}

export function writeMarket(cacheRoot, market, items, metadata = {}) {
  const previous = readMarket(cacheRoot, market);
  const shardCount = metadata.shardCount || previous.shardCount || DEFAULT_SHARD_COUNT;
  const dir = marketDir(cacheRoot, market);
  ensureDir(dir);

  const buckets = Array.from({ length: shardCount }, () => ({}));
  for (const [key, item] of items.entries()) {
    const index = shardIndexForKey(key, shardCount);
    buckets[index][key] = item;
  }

  const shardDescriptions = [];
  let bytesWritten = 0;
  let filesWritten = 0;

  for (let index = 0; index < shardCount; index += 1) {
    const sorted = sortObjectByKey(buckets[index]);
    const payload = {
      schemaVersion: 1,
      market,
      shard: index,
      shardCount,
      items: sorted
    };
    const oldPayload = previous.shardPayloads.get(index);
    const unchanged = oldPayload && contentHash(oldPayload) === contentHash(sorted);
    const file = shardFileName(index);
    let bytes = Buffer.byteLength(JSON.stringify(payload)) + 1;
    if (!unchanged) {
      bytes = writeJsonAtomic(path.join(dir, file), payload);
      filesWritten += 1;
      bytesWritten += bytes;
    }
    shardDescriptions.push({
      file,
      items: Object.keys(sorted).length,
      bytes,
      sha256: sha256(JSON.stringify(payload))
    });
  }

  const itemArray = [...items.values()];
  const activeCount = itemArray.filter((item) => item.lifecycle?.state === 'active').length;
  const manifest = {
    schemaVersion: 1,
    market,
    source: metadata.source || market.split(':')[0],
    region: (market.split(':')[1] || '').toUpperCase(),
    generatedAt: metadata.generatedAt,
    itemCount: items.size,
    activeCount,
    shardCount,
    shards: shardDescriptions,
    coverage: metadata.coverage || null,
    adapter: metadata.adapter || null,
    contentHash: contentHash(itemArray.map((item) => item.checksum).sort())
  };
  writeJsonAtomic(path.join(dir, 'manifest.json'), manifest, { pretty: true });

  return {
    manifest,
    filesWritten,
    bytesWritten
  };
}

export function listMarketKeys(cacheRoot) {
  const root = path.join(cacheRoot, 'markets');
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => readJson(path.join(root, entry.name, 'manifest.json'), null)?.market)
    .filter(Boolean);
}
