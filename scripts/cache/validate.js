import { listMarketKeys, readMarket } from './shards.js';

export function validateCache(cacheRoot) {
  const errors = [];
  const warnings = [];
  const markets = [];

  for (const market of listMarketKeys(cacheRoot)) {
    const state = readMarket(cacheRoot, market);
    const seen = new Set();
    let active = 0;
    for (const [key, item] of state.items.entries()) {
      if (seen.has(key)) errors.push(`${market}: duplicate key ${key}`);
      seen.add(key);
      if (!item.title) errors.push(`${market}: ${key} missing title`);
      if (!Array.isArray(item.offers) || !item.offers.length) errors.push(`${market}: ${key} has no offers`);
      for (const offer of item.offers || []) {
        if (!Number.isFinite(offer.price?.currentMinor)) errors.push(`${market}: ${key} offer ${offer.offerKey} missing numeric current price`);
        if (offer.price?.currency && offer.price.currency !== 'GBP') {
          warnings.push(`${market}: ${key} unexpected currency ${offer.price.currency}`);
        }
      }
      if (item.lifecycle?.state === 'active') active += 1;
    }
    if (state.manifest && state.manifest.activeCount !== active) {
      warnings.push(`${market}: manifest activeCount ${state.manifest.activeCount} differs from counted ${active}`);
    }
    for (const shard of state.manifest?.shards || []) {
      if (shard.bytes > 25 * 1024 * 1024) errors.push(`${market}: shard ${shard.file} exceeds 25 MiB design budget`);
    }
    markets.push({ market, items: state.items.size, active });
  }

  return { ok: errors.length === 0, errors, warnings, markets };
}
