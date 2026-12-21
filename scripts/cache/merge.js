import { contentHash, isoDate, nowIso } from './io.js';
import { readMarket, writeMarket } from './shards.js';

function sortedStrings(values) {
  return [...new Set((Array.isArray(values) ? values : []).map((value) => String(value ?? '')).filter(Boolean))].sort();
}

function checksumPrice(price = {}) {
  return {
    currency: price.currency || null,
    currentMinor: price.currentMinor ?? null,
    originalMinor: price.originalMinor ?? null,
    discountPercent: price.discountPercent ?? null,
    startsAt: isoDate(price.startsAt),
    endsAt: isoDate(price.endsAt),
    discountBasis: price.discountBasis || null,
    priceType: price.priceType || 'sale',
    upstream: price.upstream ? {
      source: price.upstream.source || null,
      currency: price.upstream.currency || null,
      currentMinor: price.upstream.currentMinor ?? null,
      regularMinor: price.upstream.regularMinor ?? null
    } : null
  };
}

function checksumOffer(offer = {}) {
  return {
    offerKey: offer.offerKey || null,
    label: offer.label || null,
    offerKind: offer.offerKind || null,
    platforms: sortedStrings(offer.platforms),
    price: checksumPrice(offer.price),
    availability: {
      status: offer.availability?.status || null,
      stock: offer.availability?.stock ?? null,
      fulfilment: sortedStrings(offer.availability?.fulfilment)
    },
    conditions: sortedStrings(offer.conditions)
  };
}

function checksumItem(item) {
  const offers = (Array.isArray(item.offers) ? item.offers : [])
    .map(checksumOffer)
    .sort((a, b) => String(a.offerKey).localeCompare(String(b.offerKey)) || contentHash(a).localeCompare(contentHash(b)));
  return contentHash({
    key: item.key,
    source: item.source,
    region: item.region,
    sourceId: item.sourceId,
    contentKind: item.contentKind || null,
    title: item.title,
    subtitle: item.subtitle || null,
    url: item.url,
    platforms: sortedStrings(item.platforms),
    offers,
    primaryOfferKey: item.primaryOfferKey || null,
    sourceFlags: {
      actualDiscount: item.sourceFlags?.actualDiscount === true,
      subscriptionIncluded: item.sourceFlags?.subscriptionIncluded === true
    }
  });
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

function primaryPriceDropped(existing, incoming) {
  const before = primaryPrice(existing)?.currentMinor;
  const after = primaryPrice(incoming)?.currentMinor;
  return Number.isFinite(before) && Number.isFinite(after) && after < before;
}

function legacyInferredLastChangedAt(existing) {
  return existing?.sourceMeta?.priceObservation?.lowestFirstSeenAt
    || existing?.lifecycle?.firstSeenAt
    || existing?.lifecycle?.lastChangedAt
    || null;
}

function normalizeLifecycle(existing, incoming, timestamp) {
  if (!existing) {
    return {
      state: 'active',
      firstSeenAt: timestamp,
      lastSeenAt: timestamp,
      lastChangedAt: timestamp,
      lastChangedBasis: 'first-seen',
      absenceCount: 0,
      seenRuns: 1
    };
  }
  const oldLifecycle = existing.lifecycle || {};
  const reactivated = oldLifecycle.state && oldLifecycle.state !== 'active';
  const priceDropped = primaryPriceDropped(existing, incoming);
  let lastChangedAt = oldLifecycle.lastChangedAt || timestamp;
  let lastChangedBasis = oldLifecycle.lastChangedBasis || null;
  if (reactivated) {
    lastChangedAt = timestamp;
    lastChangedBasis = 'reactivated';
  } else if (priceDropped) {
    lastChangedAt = timestamp;
    lastChangedBasis = 'price-drop';
  } else if (!lastChangedBasis) {
    lastChangedAt = legacyInferredLastChangedAt(existing) || lastChangedAt;
    lastChangedBasis = 'legacy-inferred';
  }
  return {
    state: 'active',
    firstSeenAt: oldLifecycle.firstSeenAt || timestamp,
    lastSeenAt: timestamp,
    lastChangedAt,
    lastChangedBasis,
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
    const existingChecksum = existing ? checksumItem(existing) : null;
    applyPriceObservation(item, existing, timestamp);
    item.checksum = checksumItem(item);
    item.lifecycle = normalizeLifecycle(existing, item, timestamp);
    if (!existing) inserted += 1;
    else if (existingChecksum !== item.checksum || (existing.lifecycle?.state && existing.lifecycle.state !== 'active')) changed += 1;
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
