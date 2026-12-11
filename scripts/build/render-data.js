import fs from 'node:fs';
import path from 'node:path';
import { contentHash, readJson, sha256, titleKey, writeJsonAtomic } from '../cache/io.js';
import { listMarketKeys, readMarket } from '../cache/shards.js';
import { readCatalog } from '../catalog/ephellon.js';

function primaryOffer(item) {
  const offers = Array.isArray(item.offers) ? item.offers : [];
  return offers.find((offer) => offer.offerKey === item.primaryOfferKey) || offers[0] || null;
}

function publishOffer(offer) {
  return {
    key: offer.offerKey,
    label: offer.label,
    kind: offer.offerKind,
    platforms: offer.platforms || [],
    price: {
      currency: offer.price?.currency || 'GBP',
      current: offer.price?.currentMinor ?? null,
      original: offer.price?.originalMinor ?? null,
      discount: offer.price?.discountPercent ?? null,
      startsAt: offer.price?.startsAt || null,
      endsAt: offer.price?.endsAt || null,
      discountBasis: offer.price?.discountBasis || null,
      priceType: offer.price?.priceType || 'sale',
      upstream: offer.price?.upstream || null
    },
    availability: offer.availability || null,
    conditions: offer.conditions || []
  };
}

const PLAYSTATION_GAME_CLASSIFICATIONS = new Set([
  'full game',
  'game bundle',
  'premium edition',
  'bundle'
]);

export function isDlcLikeTitle(title) {
  const key = ` ${titleKey(title)} `;
  return [
    ' dlc ',
    ' add on ',
    ' addon ',
    ' season pass ',
    ' expansion pass ',
    ' booster course pass '
  ].some((phrase) => key.includes(phrase));
}

export function publishContentKind(item) {
  if (item.contentKind === 'dlc') return 'dlc';
  const meta = item.sourceMeta || {};
  if (item.source === 'xbox') {
    const productType = String(meta.productType || '').toLowerCase();
    const productKind = String(meta.productKind || '').toLowerCase();
    if ((productType && productType !== 'game') || (productKind && productKind !== 'game')) return 'dlc';
  }
  if (item.source === 'playstation' && meta.classification) {
    const classification = String(meta.classification).toLowerCase();
    return PLAYSTATION_GAME_CLASSIFICATIONS.has(classification) ? 'game' : 'dlc';
  }
  if (isDlcLikeTitle(item.title)) return 'dlc';
  return item.contentKind || 'game';
}

export function publishItem(item) {
  const primary = primaryOffer(item);
  return {
    key: item.key,
    source: item.source,
    region: item.region,
    id: item.sourceId,
    title: item.title,
    titleKey: item.titleKey,
    subtitle: item.subtitle || null,
    publisher: item.publisher || item.developer || null,
    url: item.url,
    image: item.image || null,
    platforms: item.platforms || [],
    genres: item.genres || [],
    kind: publishContentKind(item),
    rank: Number.isFinite(item.sourceRank) ? item.sourceRank : 999999,
    price: primary ? publishOffer(primary).price : null,
    priceObservation: item.sourceMeta?.priceObservation || null,
    offers: (item.offers || []).map(publishOffer),
    offerCount: (item.offers || []).length,
    flags: {
      subscriptionIncluded: item.sourceFlags?.subscriptionIncluded === true,
      partialCoverage: item.sourceFlags?.partialCoverage === true
    },
    firstSeenAt: item.lifecycle?.firstSeenAt || null,
    lastChangedAt: item.lifecycle?.lastChangedAt || null
  };
}

export function loadPublishMarkets(cacheRoot) {
  const markets = [];
  for (const market of listMarketKeys(cacheRoot)) {
    const state = readMarket(cacheRoot, market);
    const source = market.split(':')[0];
    const items = [...state.items.values()]
      .filter((item) => item.lifecycle?.state === 'active')
      .map(publishItem)
      .filter((item) => item.price && Number.isFinite(item.price.current))
      .sort((a, b) => a.rank - b.rank || a.title.localeCompare(b.title));
    markets.push({
      market,
      source,
      region: market.split(':')[1]?.toUpperCase() || 'GB',
      items,
      cacheManifest: state.manifest
    });
  }
  return markets.sort((a, b) => a.source.localeCompare(b.source));
}

export function loadPublishCatalogs(cacheRoot) {
  const root = path.join(cacheRoot, 'catalogs');
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const catalog = readCatalog(cacheRoot, entry.name);
      if (!catalog.manifest || !catalog.items.size) return null;
      return {
        source: entry.name,
        manifest: catalog.manifest,
        items: [...catalog.items.values()].sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id))
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.source.localeCompare(b.source));
}

function jsonBytesAndHash(payload) {
  const body = JSON.stringify(payload) + '\n';
  return { bytes: Buffer.byteLength(body), sha256: sha256(body) };
}

export function writePublishData(cacheRoot, distRoot, generatedAt) {
  const markets = loadPublishMarkets(cacheRoot);
  const catalogs = loadPublishCatalogs(cacheRoot);
  const sourceStatus = readJson(path.join(cacheRoot, 'source-status.json'), { sources: {} });
  const dataDir = path.join(distRoot, 'data');
  const manifestMarkets = [];
  const manifestCatalogs = [];
  const files = {};

  for (const market of markets) {
    const payload = {
      schemaVersion: 1,
      market: market.market,
      source: market.source,
      region: market.region,
      generatedAt,
      coverage: market.cacheManifest?.coverage || null,
      count: market.items.length,
      items: market.items
    };
    const file = `data/${market.source}.json`;
    writeJsonAtomic(path.join(distRoot, file), payload);
    const info = jsonBytesAndHash(payload);
    files[file] = payload;
    const status = sourceStatus.sources?.[market.market] || {};
    manifestMarkets.push({
      market: market.market,
      source: market.source,
      region: market.region,
      file,
      count: market.items.length,
      bytes: info.bytes,
      sha256: info.sha256,
      updatedAt: market.cacheManifest?.generatedAt || generatedAt,
      coverage: market.cacheManifest?.coverage || null,
      degraded: status.degraded === true || market.cacheManifest?.coverage?.complete === false,
      lastSuccessAt: status.lastSuccessAt || null,
      lastError: status.lastError || null
    });
  }

  for (const catalog of catalogs) {
    const payload = {
      schemaVersion: 1,
      catalog: catalog.source,
      generatedAt,
      upstream: catalog.manifest.upstream || null,
      upstreamUpdatedAt: catalog.manifest.upstreamUpdatedAt || null,
      count: catalog.items.length,
      items: catalog.items
    };
    const file = `data/catalog/${catalog.source}.json`;
    writeJsonAtomic(path.join(distRoot, file), payload);
    const info = jsonBytesAndHash(payload);
    files[file] = payload;
    manifestCatalogs.push({
      catalog: catalog.source,
      file,
      count: catalog.items.length,
      bytes: info.bytes,
      sha256: info.sha256,
      upstreamUpdatedAt: catalog.manifest.upstreamUpdatedAt || null,
      fetchedAt: catalog.manifest.fetchedAt || null
    });
  }

  const flat = markets.flatMap((market) => market.items);
  const featurePool = flat.filter((item) => item.kind !== 'dlc');
  const byDiscount = [...featurePool].sort((a, b) => (b.price.discount || 0) - (a.price.discount || 0) || a.price.current - b.price.current).slice(0, 24);
  const endingSoon = [...featurePool]
    .filter((item) => item.price.endsAt)
    .sort((a, b) => a.price.endsAt.localeCompare(b.price.endsAt))
    .slice(0, 24);
  const perStore = Object.fromEntries(markets.map((market) => [market.source, market.items.filter((item) => item.kind !== 'dlc').slice(0, 12)]));
  const featured = {
    schemaVersion: 1,
    generatedAt,
    sections: {
      perStore,
      largestDiscount: byDiscount,
      endingSoon
    }
  };
  writeJsonAtomic(path.join(dataDir, 'featured.json'), featured);
  files['data/featured.json'] = featured;

  const manifest = {
    schemaVersion: 1,
    generatedAt,
    markets: manifestMarkets,
    catalogs: manifestCatalogs,
    featured: 'data/featured.json',
    ownershipSchema: 'ownership.schema.json',
    agentInstructions: 'agent-instructions.md'
  };
  writeJsonAtomic(path.join(dataDir, 'manifest.json'), manifest, { pretty: true });
  files['data/manifest.json'] = manifest;

  return { markets, catalogs, featured, manifest, files };
}
