import { contentHash, isoDate, nowIso } from './io.js';
import { readMarket, writeMarket } from './shards.js';

function checksumItem(item) {
  const copy = structuredClone(item);
  delete copy.lifecycle;
  delete copy.checksum;
  delete copy.sourceRank;
  if (copy.sourceFlags) delete copy.sourceFlags.partialCoverage;
  if (copy.sourceMeta) {
    delete copy.sourceMeta.priceObservation;
    if (Object.keys(copy.sourceMeta).length === 0) delete copy.sourceMeta;
  }
  return contentHash(copy);
}

function primaryPrice(item) {
  const offers = Array.isArray(item?.offers) ? item.offers : [];
  const primary = offers.find((offer) => offer.offerKey === item.primaryOfferKey) || offers[0];
  return primary?.price || null;
}

function applyPriceObservation(item, existing, timestamp) {
  const price = primaryPrice(item);
  if (!Number.isFinite(price?.currentMinor)) return;
  const previous = existing?.sourceMeta?.priceObservation || null;
  const current = price.currentMinor;
  const next = {
    lowestObservedMinor: current,
    lowestFirstSeenAt: timestamp,
    lowestLastSeenAt: timestamp,
    signal: 'first-observed'
  };
  if (previous && Number.isFinite(previous.lowestObservedMinor)) {
    if (current < previous.lowestObservedMinor) {
      next.lowestObservedMinor = current;
      next.lowestFirstSeenAt = timestamp;
      next.lowestLastSeenAt = timestamp;
      next.previousLowestObservedMinor = previous.lowestObservedMinor;
      next.signal = 'new-low';
    } else {
      next.lowestObservedMinor = previous.lowestObservedMinor;
      next.lowestFirstSeenAt = previous.lowestFirstSeenAt || timestamp;
      next.lowestLastSeenAt = current === previous.lowestObservedMinor ? timestamp : previous.lowestLastSeenAt;
      if (Number.isFinite(previous.previousLowestObservedMinor)) next.previousLowestObservedMinor = previous.previousLowestObservedMinor;
      next.signal = current === previous.lowestObservedMinor ? 'matches-low' : 'above-low';
    }
  }
  item.sourceMeta = {
    ...(item.sourceMeta || {}),
    priceObservation: next
  };
}

function normalizeLifecycle(existing, incoming, timestamp) {
  if (!existing) {
    return {
      state: 'active',
      firstSeenAt: timestamp,
      lastSeenAt: timestamp,
      lastChangedAt: timestamp,
      absenceCount: 0,
      seenRuns: 1
    };
  }
  const oldLifecycle = existing.lifecycle || {};
  const changed = existing.checksum !== incoming.checksum;
  return {
    state: 'active',
    firstSeenAt: oldLifecycle.firstSeenAt || timestamp,
    lastSeenAt: timestamp,
    lastChangedAt: changed ? timestamp : (oldLifecycle.lastChangedAt || timestamp),
    absenceCount: 0,
    seenRuns: (oldLifecycle.seenRuns || 0) + 1
  };
}

function expiryState(item, timestamp) {
  const offers = Array.isArray(item.offers) ? item.offers : [];
  const endTimes = offers.map((offer) => isoDate(offer?.price?.endsAt)).filter(Boolean).sort();
  if (!endTimes.length) return item.lifecycle?.state || 'active';
  const latestEnd = endTimes[endTimes.length - 1];
  return latestEnd < timestamp ? 'expired' : (item.lifecycle?.state || 'active');
}

export function mergeMarketBlock(cacheRoot, result, options = {}) {
  const timestamp = options.now || nowIso();
  const market = result.market;
  const marketState = readMarket(cacheRoot, market);
  const items = new Map(marketState.items);
  const incomingKeys = new Set();
  const warnings = [];
  let inserted = 0;
  let changed = 0;
  let unchanged = 0;
  let rejected = 0;

  for (const raw of result.items || []) {
    if (!raw?.key || !raw?.title || !Array.isArray(raw.offers) || raw.offers.length === 0) {
      rejected += 1;
      continue;
    }
    incomingKeys.add(raw.key);
    const item = structuredClone(raw);
    item.schemaVersion = item.schemaVersion || 1;
    const existing = items.get(item.key);
    applyPriceObservation(item, existing, timestamp);
    item.checksum = checksumItem(item);
    item.lifecycle = normalizeLifecycle(existing, item, timestamp);
    if (!existing) inserted += 1;
    else if (existing.checksum !== item.checksum) changed += 1;
    else unchanged += 1;
    items.set(item.key, item);
  }

  const priorActive = [...marketState.items.values()].filter((item) => item.lifecycle?.state === 'active').length;
  let coverage = structuredClone(result.coverage || { mode: 'unknown', complete: false });
  if (coverage.complete && incomingKeys.size === 0 && priorActive > 20) {
    coverage = {
      ...coverage,
      complete: false,
      suspectEmptySnapshot: true
    };
    warnings.push(`Ignored empty full-snapshot retirement for ${market}: source returned zero rows while ${priorActive} active records existed.`);
  }

  let retired = 0;
  let missing = 0;
  if (coverage.complete) {
    for (const [key, item] of items.entries()) {
      if (incomingKeys.has(key)) continue;
      if (!['active', 'missing'].includes(item.lifecycle?.state)) continue;
      const absenceCount = (item.lifecycle.absenceCount || 0) + 1;
      const next = structuredClone(item);
      next.lifecycle = {
        ...next.lifecycle,
        absenceCount,
        state: absenceCount >= 2 ? 'retired' : 'missing'
      };
      if (next.lifecycle.state === 'retired') retired += 1;
      else missing += 1;
      items.set(key, next);
    }
  }

  for (const [key, item] of items.entries()) {
    const inferred = expiryState(item, timestamp);
    if (inferred === 'expired' && item.lifecycle?.state !== 'expired') {
      const next = structuredClone(item);
      next.lifecycle = { ...next.lifecycle, state: 'expired' };
      items.set(key, next);
    }
  }

  const write = writeMarket(cacheRoot, market, items, {
    generatedAt: timestamp,
    coverage,
    adapter: result.adapter || null,
    source: result.source
  });

  return {
    market,
    inserted,
    changed,
    unchanged,
    rejected,
    retired,
    missing,
    itemCount: items.size,
    activeCount: write.manifest.activeCount,
    coverage,
    warnings,
    filesWritten: write.filesWritten,
    bytesWritten: write.bytesWritten,
    contentHash: write.manifest.contentHash
  };
}
