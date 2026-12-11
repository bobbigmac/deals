import { calculateDiscountPercent, isoDate, moneyMinor, parseDiscountPercent, titleKey } from '../cache/io.js';

export function makePrice({
  currency = 'GBP',
  current = null,
  original = null,
  discountPercent = null,
  startsAt = null,
  endsAt = null,
  rawCurrent = null,
  rawOriginal = null,
  discountBasis = null,
  priceType = 'sale',
  upstream = null
}) {
  const currentMinor = moneyMinor(current);
  const originalMinor = moneyMinor(original);
  const explicitDiscount = parseDiscountPercent(discountPercent);
  return {
    currency,
    currentMinor,
    originalMinor,
    discountPercent: explicitDiscount ?? calculateDiscountPercent(originalMinor, currentMinor),
    startsAt: isoDate(startsAt),
    endsAt: isoDate(endsAt),
    rawCurrent: rawCurrent ?? null,
    rawOriginal: rawOriginal ?? null,
    discountBasis,
    priceType,
    upstream
  };
}

export function makeItem({
  source,
  region,
  sourceId,
  title,
  subtitle = null,
  publisher = null,
  developer = null,
  url,
  image = null,
  platforms = [],
  genres = [],
  contentKind = 'game',
  sourceRank = null,
  offers = [],
  sourceFlags = {},
  sourceMeta = {}
}) {
  const regionKey = String(region).toLowerCase();
  return {
    schemaVersion: 1,
    key: `${source}:${regionKey}:${sourceId}`,
    source,
    region: String(region).toUpperCase(),
    sourceId: String(sourceId),
    contentKind,
    title: String(title || '').trim(),
    subtitle,
    titleKey: titleKey(title),
    baseTitleKey: titleKey(String(title || '').replace(/[:\-–—].*$/, '')),
    publisher,
    developer,
    url,
    image,
    platforms: [...new Set(platforms.filter(Boolean))],
    genres,
    sourceRank,
    offers,
    primaryOfferKey: offers[0]?.offerKey || null,
    sourceFlags: {
      categoryRow: true,
      actualDiscount: true,
      subscriptionIncluded: false,
      ...sourceFlags
    },
    sourceMeta
  };
}

export function makeOffer({
  offerKey = 'primary',
  label = 'Standard offer',
  offerKind = 'sale',
  platforms = [],
  price,
  availability = {},
  conditions = []
}) {
  return {
    offerKey,
    label,
    offerKind,
    platforms,
    price,
    availability: {
      status: 'available',
      stock: null,
      fulfilment: ['download'],
      ...availability
    },
    conditions
  };
}

export function isDiscountedOffer(offer) {
  const price = offer?.price || {};
  if (!Number.isFinite(price.currentMinor)) return false;
  if (!Number.isFinite(price.originalMinor)) return price.currentMinor === 0 || Number.isFinite(price.discountPercent);
  return price.currentMinor < price.originalMinor;
}
