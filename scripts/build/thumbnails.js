import fs from 'node:fs';
import path from 'node:path';
import { writeJsonAtomic } from '../cache/io.js';
import { listMarketKeys, readMarket } from '../cache/shards.js';
import { readCatalog } from '../catalog/ephellon.js';
import { ownershipTitleKey } from '../../src/assets/title-key.js';
import { contentAddressedJsonFile } from './publish-file.js';

function validImageUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch (_) {
    return false;
  }
}

function prefixCandidates(value) {
  try {
    const url = new URL(value);
    const candidates = [`${url.origin}/`];
    for (let index = 1; index < url.pathname.length; index += 1) {
      if (url.pathname[index] === '/') candidates.push(`${url.origin}${url.pathname.slice(0, index + 1)}`);
    }
    return [...new Set(candidates)];
  } catch (_) {
    return [];
  }
}

function intern(values, indexes, value) {
  if (!indexes.has(value)) {
    indexes.set(value, values.length);
    values.push(value);
  }
  return indexes.get(value);
}

function listCatalogKeys(cacheRoot) {
  const root = path.join(cacheRoot, 'catalogs');
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

export function collectThumbnailRows(cacheRoot) {
  const rowsByExactId = new Map();
  const addRow = (row) => {
    if (!row.image || !validImageUrl(row.image) || !row.id || !row.title) return;
    const exactKey = `${row.source}:${row.id.toLowerCase()}`;
    if (!rowsByExactId.has(exactKey)) rowsByExactId.set(exactKey, row);
  };

  for (const market of listMarketKeys(cacheRoot)) {
    const state = readMarket(cacheRoot, market);
    for (const item of state.items.values()) {
      addRow({
        key: item.key,
        source: item.source,
        id: String(item.sourceId || ''),
        title: item.title,
        titleKey: ownershipTitleKey(item.title),
        image: item.image
      });
    }
  }

  for (const catalog of listCatalogKeys(cacheRoot)) {
    const state = readCatalog(cacheRoot, catalog);
    for (const item of state.items.values()) {
      addRow({
        key: `catalog:${catalog}:${item.id}`,
        source: catalog,
        id: String(item.id || ''),
        title: item.title,
        titleKey: ownershipTitleKey(item.title),
        image: item.image
      });
    }
  }

  return [...rowsByExactId.values()].sort((a, b) => a.key.localeCompare(b.key));
}

export function buildThumbnailDigest(rows) {
  const prefixUse = new Map();
  for (const row of rows) {
    for (const prefix of new Set(prefixCandidates(row.image))) {
      prefixUse.set(prefix, (prefixUse.get(prefix) || 0) + 1);
    }
  }

  const sources = [];
  const sourceIndexes = new Map();
  const prefixes = [];
  const prefixIndexes = new Map();
  const urls = [];
  const urlIndexes = new Map();
  const entries = [];

  for (const row of rows) {
    const sourceIndex = intern(sources, sourceIndexes, row.source);
    const candidates = prefixCandidates(row.image)
      .filter((prefix) => (prefixUse.get(prefix) || 0) >= 2)
      .sort((a, b) => b.length - a.length || a.localeCompare(b));
    const prefix = candidates[0] || '';
    const prefixIndex = prefix ? intern(prefixes, prefixIndexes, prefix) : -1;
    const suffix = prefix ? row.image.slice(prefix.length) : row.image;
    const urlKey = `${prefixIndex}:${suffix}`;
    if (!urlIndexes.has(urlKey)) {
      urlIndexes.set(urlKey, urls.length);
      urls.push([prefixIndex, suffix]);
    }
    entries.push([
      sourceIndex,
      row.id,
      row.titleKey,
      urlIndexes.get(urlKey)
    ]);
  }

  return {
    schema: 'bobdavies.deals/thumbnails/v1',
    entryCount: entries.length,
    encoding: {
      entries: '[sourceIndex, sourceId, ownershipTitleKey, urlIndex]',
      urls: '[prefixIndex, suffix]; prefixIndex -1 means suffix is the complete URL',
      note: 'ownershipTitleKey uses the same conservative packaging normaliser as library matching; images may come from any storefront variant and are not sale availability evidence.'
    },
    sources,
    prefixes,
    urls,
    entries
  };
}

export function writeThumbnailDigest(cacheRoot, distRoot, generatedAt) {
  const digest = buildThumbnailDigest(collectThumbnailRows(cacheRoot));
  const addressed = contentAddressedJsonFile('data/thumbnails.json', digest);
  writeJsonAtomic(path.join(distRoot, addressed.file), digest);
  return {
    digest,
    manifestEntry: {
      file: addressed.file,
      count: digest.entryCount,
      bytes: addressed.bytes,
      sha256: addressed.sha256,
      generatedAt
    }
  };
}
