import path from 'node:path';
import { ensureDir, readJson, sha256, titleKey, writeJsonAtomic } from '../cache/io.js';
import { shardFileName, shardIndexForKey } from '../cache/shards.js';

const UPSTREAM_BASE = 'https://raw.githubusercontent.com/Ephellon/game-store-catalog/main';
export const CATALOG_SHARD_COUNT = 16;

function upstreamUrl(storePath, file) {
  return `${UPSTREAM_BASE}/${storePath}/${encodeURIComponent(file)}`;
}

function entryFromPair(row) {
  if (Array.isArray(row)) return row[1] && typeof row[1] === 'object' ? row[1] : null;
  return row && typeof row === 'object' ? row : null;
}

export function normalizeEphellonEntries(payload, source) {
  if (!Array.isArray(payload)) throw new Error(`Ephellon ${source} catalog payload is not an array`);
  const entries = new Map();
  for (const row of payload) {
    const raw = entryFromPair(row);
    const id = raw?.uuid === undefined || raw?.uuid === null ? '' : String(raw.uuid).trim();
    const title = String(raw?.name || '').trim();
    if (!id || !title) continue;
    entries.set(id, {
      id,
      title,
      titleKey: titleKey(title),
      type: raw.type || 'game',
      url: raw.href || null,
      platforms: Array.isArray(raw.platforms) ? [...new Set(raw.platforms.filter(Boolean).map(String))] : [],
      rating: raw.rating || null
    });
  }
  return [...entries.values()].sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
}

export function catalogDir(cacheRoot, source) {
  return path.join(cacheRoot, 'catalogs', source);
}

export function readCatalog(cacheRoot, source) {
  const dir = catalogDir(cacheRoot, source);
  const manifest = readJson(path.join(dir, 'manifest.json'), null);
  const shardCount = manifest?.shardCount || CATALOG_SHARD_COUNT;
  const items = new Map();
  for (let index = 0; index < shardCount; index += 1) {
    const payload = readJson(path.join(dir, shardFileName(index)), null);
    for (const entry of payload?.items || []) items.set(entry.id, entry);
  }
  return { manifest, items };
}

export function writeCatalog(cacheRoot, source, entries, metadata = {}) {
  const dir = catalogDir(cacheRoot, source);
  ensureDir(dir);
  const shardCount = CATALOG_SHARD_COUNT;
  const buckets = Array.from({ length: shardCount }, () => []);
  for (const entry of entries) {
    const key = `${source}:${entry.id}`;
    buckets[shardIndexForKey(key, shardCount)].push(entry);
  }

  const shards = [];
  let bytesWritten = 0;
  let filesWritten = 0;
  for (let index = 0; index < shardCount; index += 1) {
    const items = buckets[index].sort((a, b) => a.id.localeCompare(b.id));
    const payload = {
      schemaVersion: 1,
      catalog: source,
      shard: index,
      shardCount,
      items
    };
    const file = shardFileName(index);
    const bytes = writeJsonAtomic(path.join(dir, file), payload);
    bytesWritten += bytes;
    filesWritten += 1;
    shards.push({ file, items: items.length, bytes, sha256: sha256(JSON.stringify(payload)) });
  }

  const manifest = {
    schemaVersion: 1,
    catalog: source,
    generatedAt: metadata.generatedAt || new Date().toISOString(),
    fetchedAt: metadata.fetchedAt || new Date().toISOString(),
    upstream: metadata.upstream || null,
    upstreamUpdatedAt: metadata.upstreamUpdatedAt || null,
    upstreamSize: metadata.upstreamSize || null,
    itemCount: entries.length,
    shardCount,
    shards,
    contentHash: sha256(entries.map((entry) => `${entry.id}\0${entry.title}`).sort().join('\n'))
  };
  writeJsonAtomic(path.join(dir, 'manifest.json'), manifest, { pretty: true });
  return { manifest, filesWritten, bytesWritten };
}

async function fetchUpstreamJson(storePath, file, metrics) {
  const response = await fetch(upstreamUrl(storePath, file), {
    headers: {
      accept: 'application/json',
      'user-agent': 'bobdavies-deals/0.1 (+https://github.com/bobbigmac/deals; catalog-refresh)'
    }
  });
  const text = await response.text();
  metrics.requests += 1;
  metrics.bytes += Buffer.byteLength(text);
  if (!response.ok) throw new Error(`HTTP ${response.status} fetching Ephellon ${storePath}/${file}`);
  return JSON.parse(text);
}

function freshEnough(manifest, ttlHours, now) {
  if (!manifest?.fetchedAt) return false;
  const ageMs = now.getTime() - new Date(manifest.fetchedAt).getTime();
  return Number.isFinite(ageMs) && ageMs >= 0 && ageMs < ttlHours * 3600000;
}

export async function refreshCatalogs({ cacheRoot = 'cache', configFile = 'config/catalogs.json', force = false, now = new Date() } = {}) {
  const config = readJson(configFile, null);
  if (!config?.catalogs) throw new Error(`Missing catalog registry: ${configFile}`);
  const results = [];

  for (const entry of config.catalogs.filter((catalog) => catalog.enabled)) {
    const existing = readCatalog(cacheRoot, entry.id).manifest;
    if (!force && freshEnough(existing, entry.ttlHours || 720, now)) {
      results.push({ catalog: entry.id, status: 'fresh', itemCount: existing.itemCount || 0, fetchedAt: existing.fetchedAt });
      continue;
    }

    const metrics = { requests: 0, bytes: 0 };
    try {
      const [metadata, payload] = await Promise.all([
        fetchUpstreamJson(entry.upstreamPath, '$.json', metrics),
        fetchUpstreamJson(entry.upstreamPath, '!.json', metrics)
      ]);
      const items = normalizeEphellonEntries(payload, entry.id);
      if (!items.length) throw new Error(`Ephellon ${entry.id} catalog normalized to zero entries`);
      const write = writeCatalog(cacheRoot, entry.id, items, {
        generatedAt: now.toISOString(),
        fetchedAt: now.toISOString(),
        upstream: entry.upstream,
        upstreamUpdatedAt: metadata?.date || null,
        upstreamSize: metadata?.size || null
      });
      results.push({
        catalog: entry.id,
        status: 'refreshed',
        itemCount: items.length,
        upstreamUpdatedAt: metadata?.date || null,
        metrics,
        filesWritten: write.filesWritten,
        bytesWritten: write.bytesWritten
      });
    } catch (error) {
      results.push({
        catalog: entry.id,
        status: existing ? 'stale-kept' : 'failed',
        error: error.message,
        itemCount: existing?.itemCount || 0,
        fetchedAt: existing?.fetchedAt || null
      });
    }
  }
  return { generatedAt: now.toISOString(), results };
}
