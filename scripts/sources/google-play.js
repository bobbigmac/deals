import { calculateDiscountPercent, decodeEntities, isoDate, moneyMinor, parseDiscountPercent, readJson, stripTags, writeJsonAtomic } from '../cache/io.js';
import { fetchJson, fetchText, sleep } from './http.js';
import { isDiscountedOffer, makeItem, makeOffer, makePrice } from './normalize.js';
import { ADAPTER_VERSIONS } from './adapter-versions.js';

const COLLECTION_URL = 'https://play.google.com/store/apps/collection/promotion_3002a18_gamesonsale?hl=en_GB&gl=GB';
const CLUSTER_TEST_URL = 'https://play.google.com/store/apps/collection/promotion_3002a18_onsaleclustertest?hl=en_GB&gl=GB';
const DETAIL_URL = 'https://play.google.com/store/apps/details';
const PSS_ORIGIN = 'https://playstoresales.com';
const PSS_CATEGORIES_URL = `${PSS_ORIGIN}/wp-json/wc/store/v1/products/categories?per_page=100`;
const PSS_PRODUCTS_URL = `${PSS_ORIGIN}/wp-json/wc/store/v1/products`;

function firstMatch(text, regex) {
  const match = text.match(regex);
  return match ? decodeEntities(match[1]).trim() : null;
}

function parseCard(html, rank) {
  const href = firstMatch(html, /<a[^>]+href="(\/store\/apps\/details\?id=[^"]+)"/);
  const packageId = href ? new URL(href, 'https://play.google.com').searchParams.get('id') : null;
  const title = firstMatch(html, /<span class="sT93pb DdYX5 OnEJge\s*">([^<]+)<\/span>/);
  if (!packageId || !title) return null;

  const category = firstMatch(html, /<span class="sT93pb w2kbF\s*">([^<]+)<\/span>/);
  const discountText = firstMatch(html, /<span class="W0agu">([^<]+)<\/span>/);
  const originalText = firstMatch(html, /<span class="sT93pb JUF8md ePXqnb"[^>]*>([^<]+)<\/span>/);
  const currentText = firstMatch(html, /<span class="sT93pb w2kbF Q64Ric">([^<]+)<\/span>/);
  const image = firstMatch(html, /<img[^>]+src="([^"]+)"[^>]+class="[^"]*T75of stzEZd/)
    || firstMatch(html, /<img[^>]+class="[^"]*T75of stzEZd[^"]*"[^>]+src="([^"]+)"/);
  const ratingLabel = firstMatch(html, /aria-label="(Rated [^"]+ stars out of five stars)"/);

  const offer = makeOffer({
    platforms: ['Android'],
    price: makePrice({
      currency: 'GBP',
      current: currentText,
      original: originalText,
      discountPercent: parseDiscountPercent(discountText),
      rawCurrent: currentText,
      rawOriginal: originalText
    }),
    conditions: discountText ? [discountText] : []
  });
  if (!isDiscountedOffer(offer)) return null;

  return makeItem({
    source: 'google-play',
    region: 'GB',
    sourceId: packageId,
    title,
    url: new URL(href, 'https://play.google.com').toString(),
    image,
    platforms: ['Android'],
    genres: category && !/^\d+(\.\d+)?$/.test(category) ? [category] : [],
    contentKind: 'game',
    sourceRank: rank,
    offers: [offer],
    sourceMeta: {
      collection: 'promotion_3002a18_gamesonsale',
      ratingLabel: ratingLabel || null
    }
  });
}

export function parseGooglePlayCollection(html) {
  const parts = html.split('<div class="ULeU3b" role="listitem">').slice(1);
  return parts.map((part, index) => parseCard(part, index)).filter(Boolean);
}

export function parseGooglePlayClusterSaleRows(html) {
  const parts = html.split('<div class="ULeU3b" role="listitem">').slice(1);
  return parts.map((part, index) => {
    const href = firstMatch(part, /href="(\/store\/apps\/details\?id=[^"]+)"/);
    const packageId = href ? new URL(href, 'https://play.google.com').searchParams.get('id') : null;
    const title = firstMatch(part, /<div class="Epkrse\s*">([\s\S]*?)<\/div>/);
    const saleLabel = firstMatch(part, /aria-label="(Was [^"]+)"/);
    if (!packageId || !title || !saleLabel) return null;
    const image = firstMatch(part, /<img[^>]+src="([^"]+)"[^>]+class="[^"]*T75of/)
      || firstMatch(part, /<img[^>]+class="[^"]*T75of[^"]*"[^>]+src="([^"]+)"/);
    return {
      rank: index,
      packageId,
      title: stripTags(title),
      image: image || null,
      saleLabel
    };
  }).filter(Boolean);
}

function decodeGoogleJsPath(value) {
  return String(value || '')
    .replace(/\\u003d/gi, '=')
    .replace(/\\u0026/gi, '&')
    .replace(/\\u003c/gi, '<')
    .replace(/\\u003e/gi, '>')
    .replace(/\\u0027/gi, "'")
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\');
}

function packageIdFromPlayUrl(value) {
  try {
    return new URL(value).searchParams.get('id');
  } catch (_) {
    return null;
  }
}

export function parsePlayStoreSalesProducts(products) {
  if (!Array.isArray(products)) return [];
  return products.map((product, index) => {
    const packageId = packageIdFromPlayUrl(product?.add_to_cart?.url);
    const name = decodeEntities(product?.name || '').trim();
    if (!packageId || !name) return null;
    const prices = product.prices || {};
    const toMinor = (value) => {
      const number = Number(value);
      return Number.isFinite(number) ? Math.round(number) : null;
    };
    return {
      rank: index,
      productId: product.id ?? null,
      slug: product.slug || null,
      name,
      packageId,
      permalink: product.permalink || null,
      image: product.images?.[0]?.thumbnail || product.images?.[0]?.src || null,
      categories: (product.categories || []).map((category) => decodeEntities(category.name || '').trim()).filter(Boolean),
      tags: (product.tags || []).map((tag) => decodeEntities(tag.name || '').trim()).filter(Boolean),
      onSale: product.on_sale === true,
      usdRegularMinor: prices.currency_code === 'USD' ? toMinor(prices.regular_price) : null,
      usdSaleMinor: prices.currency_code === 'USD' ? toMinor(prices.sale_price || prices.price) : null
    };
  }).filter(Boolean);
}

function parseJsonLd(html) {
  const match = html.match(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/);
  if (!match) return null;
  try {
    return JSON.parse(decodeEntities(match[1]));
  } catch (_) {
    return null;
  }
}

function londonOffsetMs(instant) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(instant).reduce((acc, part) => {
    if (part.type !== 'literal') acc[part.type] = Number(part.value);
    return acc;
  }, {});
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return asUtc - instant.getTime();
}

function londonDateTimeIso(year, month, day, hour, minute) {
  const utcGuess = new Date(Date.UTC(year, month - 1, day, hour, minute, 0));
  return new Date(utcGuess.getTime() - londonOffsetMs(utcGuess)).toISOString();
}

export function parseGooglePlaySaleEnd(text) {
  const match = String(text || '').match(/Offer ends\s+(\d{1,2})\/(\d{1,2})\/(\d{4}),\s*(\d{1,2}):(\d{2})/i);
  if (!match) return null;
  const [, day, month, year, hour, minute] = match;
  return londonDateTimeIso(Number(year), Number(month), Number(day), Number(hour), Number(minute));
}

function saleTextFromHtml(html) {
  const match = html.match(/<span class="Rn9Ol">([\s\S]*?)<\/span>\s*<\/span>/);
  return match ? stripTags(match[1]) : null;
}

function reducedPriceParts(ariaLabel) {
  const match = String(ariaLabel || '').match(/^Was\s+(.+?),\s*now\s+reduced\s+to\s+(.+)$/i);
  if (!match) return null;
  let currentText = match[2].trim();
  currentText = currentText.replace(/\s+(Buy|Install)\s*$/i, '').trim();
  if (/^(Buy|Install)$/i.test(currentText)) currentText = '';
  return {
    originalText: match[1].trim(),
    currentText: currentText || null,
    freeInstall: /Install\s*$/i.test(match[2])
  };
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function parseGooglePlayStructuredOffer(html, packageId) {
  const pricePattern = /\[\s*\[\s*(\d+)\s*,\s*"GBP"\s*,\s*"((?:\\.|[^"])*)"\s*\]\s*(?:,\s*\[\s*(\d+)\s*,\s*"GBP"\s*,\s*"((?:\\.|[^"])*)"\s*\]\s*,\s*(?:null|\d+)\s*,\s*\[\s*(\d+)\s*,\s*null\s*,\s*null\s*,\s*"((?:\\.|[^"])*)"\s*\])?/g;
  const packagePattern = new RegExp(`id=${escapeRegExp(packageId)}(?![A-Za-z0-9._])`);
  const offers = [];
  const matches = [...html.matchAll(pricePattern)];
  for (const [index, match] of matches.entries()) {
    const end = Math.min(match.index + 1800, matches[index + 1]?.index ?? html.length);
    const window = html.slice(match.index, end);
    const normalizedWindow = window.replace(/\\u003d/gi, '=').replace(/\\u0026/gi, '&');
    if (!packagePattern.test(normalizedWindow)) continue;
    const expiryText = window.match(/Offer ends\s+\d{1,2}\/\d{1,2}\/\d{4},\s*\d{1,2}:\d{2}/)?.[0] || null;
    offers.push({
      currentMicros: Number(match[1]),
      currentText: match[2] || null,
      originalMicros: match[3] ? Number(match[3]) : null,
      originalText: match[4] || null,
      discountPercent: match[5] ? Number(match[5]) : null,
      discountText: match[6] || null,
      expiryText
    });
  }
  const unique = [...new Map(offers.map((offer) => [
    [offer.currentMicros, offer.originalMicros, offer.discountPercent, offer.expiryText].join(':'),
    offer
  ])).values()];
  return unique.find((offer) => offer.originalMicros > offer.currentMicros) || unique[0] || null;
}

export function parseGooglePlayDetail(html, packageId) {
  const ld = parseJsonLd(html);
  const ariaLabel = firstMatch(html, /aria-label="(Was [^"]+)"/);
  const reduced = reducedPriceParts(ariaLabel);
  const structured = parseGooglePlayStructuredOffer(html, packageId);
  const structuredSale = structured && Number.isFinite(structured.originalMicros) && structured.originalMicros > structured.currentMicros;
  if (!reduced && !structuredSale) return null;
  const offer = Array.isArray(ld?.offers) ? ld.offers[0] : null;
  const ldPrice = offer?.price !== undefined ? String(offer.price) : null;
  const ariaCurrentText = reduced?.currentText || (reduced?.freeInstall && ldPrice === '0' ? '0' : ldPrice);
  const currentText = structuredSale ? structured.currentText : ariaCurrentText;
  const originalText = structuredSale ? structured.originalText : reduced.originalText;
  const visibleSaleText = saleTextFromHtml(html);
  const structuredSaleText = structuredSale
    ? [structured.discountText, structured.expiryText].filter(Boolean).join(' • ') || null
    : null;
  const saleText = structuredSaleText || visibleSaleText;
  const detail = {
    packageId,
    title: decodeEntities(ld?.name || '').trim() || null,
    developer: decodeEntities(ld?.author?.name || '').trim() || null,
    image: ld?.image || null,
    applicationCategory: ld?.applicationCategory || null,
    contentRating: ld?.contentRating || null,
    ratingValue: ld?.aggregateRating?.ratingValue ? Number(ld.aggregateRating.ratingValue) : null,
    ratingCount: ld?.aggregateRating?.ratingCount ? Number(ld.aggregateRating.ratingCount) : null,
    currentText,
    originalText,
    currentMajor: structuredSale ? structured.currentMicros / 1000000 : null,
    originalMajor: structuredSale ? structured.originalMicros / 1000000 : null,
    currentMinor: structuredSale ? Math.round(structured.currentMicros / 10000) : moneyMinor(currentText),
    originalMinor: structuredSale ? Math.round(structured.originalMicros / 10000) : moneyMinor(originalText),
    discountPercent: structuredSale ? structured.discountPercent : parseDiscountPercent(saleText),
    saleText,
    endsAt: parseGooglePlaySaleEnd(structuredSale ? structured.expiryText : saleText),
    evidence: structuredSale ? 'structured-offer' : 'purchase-button-label',
    url: `${DETAIL_URL}?id=${encodeURIComponent(packageId)}&hl=en_GB&gl=GB`
  };
  if (!Number.isFinite(detail.currentMinor) || !Number.isFinite(detail.originalMinor)) return null;
  if (!(detail.currentMinor < detail.originalMinor)) return null;
  return detail;
}

export function parseGooglePlayCurrentDetail(html, packageId) {
  const ld = parseJsonLd(html);
  const structured = parseGooglePlayStructuredOffer(html, packageId);
  const offer = Array.isArray(ld?.offers) ? ld.offers[0] : null;
  const ldPrice = offer?.price !== undefined && offer?.priceCurrency === 'GBP' ? Number(offer.price) : null;
  const currentMajor = Number.isFinite(structured?.currentMicros)
    ? structured.currentMicros / 1000000
    : (Number.isFinite(ldPrice) ? ldPrice : null);
  if (!Number.isFinite(currentMajor)) return null;
  return {
    packageId,
    title: decodeEntities(ld?.name || '').trim() || null,
    developer: decodeEntities(ld?.author?.name || '').trim() || null,
    image: ld?.image || null,
    applicationCategory: ld?.applicationCategory || null,
    contentRating: ld?.contentRating || null,
    ratingValue: ld?.aggregateRating?.ratingValue ? Number(ld.aggregateRating.ratingValue) : null,
    ratingCount: ld?.aggregateRating?.ratingCount ? Number(ld.aggregateRating.ratingCount) : null,
    currentText: structured?.currentText || (currentMajor === 0 ? '0' : String(currentMajor)),
    currentMajor,
    currentMinor: Math.round(currentMajor * 100),
    evidence: structured ? 'structured-current-price' : 'jsonld-current-price',
    url: `${DETAIL_URL}?id=${encodeURIComponent(packageId)}&hl=en_GB&gl=GB`
  };
}

function genreFromApplicationCategory(value) {
  const match = String(value || '').match(/^GAME_(.+)$/);
  if (!match) return null;
  return match[1].toLowerCase().split('_').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(' ');
}

function mergeCandidates(collectionItems, clusterRows, salesRows) {
  const candidates = new Map();
  const addChannel = (packageId, channel, patch) => {
    const existing = candidates.get(packageId);
    if (existing) {
      Object.assign(existing, patch);
      if (!existing.channels.includes(channel)) existing.channels.push(channel);
      if (!existing.title && patch.title) existing.title = patch.title;
    } else {
      candidates.set(packageId, {
        packageId,
        title: patch.title || null,
        playStoreSales: null,
        collectionItem: null,
        clusterRow: null,
        ...patch,
        channels: [channel]
      });
    }
  };
  for (const row of salesRows) {
    addChannel(row.packageId, 'playstoresales-game-sales', {
      title: row.name,
      playStoreSales: row
    });
  }
  for (const item of collectionItems) {
    addChannel(item.sourceId, 'google-play-collection', {
      title: item.title,
      collectionItem: item
    });
  }
  for (const row of clusterRows) {
    addChannel(row.packageId, 'google-play-onsale-cluster', {
      title: row.title,
      clusterRow: row
    });
  }
  return [...candidates.values()].map((candidate, index) => ({ ...candidate, rank: index }));
}

function nearestEnd(item) {
  const ends = (item?.offers || []).map((offer) => isoDate(offer.price?.endsAt)).filter(Boolean).sort();
  return ends[0] || null;
}

function playStoreSalesDiscountPercent(pss) {
  if (!pss || !Number.isFinite(pss.usdRegularMinor) || !Number.isFinite(pss.usdSaleMinor)) return null;
  if (!(pss.usdRegularMinor > pss.usdSaleMinor)) return null;
  return calculateDiscountPercent(pss.usdRegularMinor, pss.usdSaleMinor);
}

function detailItem(detail, candidate, priceCheckedAt) {
  const collectionItem = candidate.collectionItem;
  const pss = candidate.playStoreSales;
  const genres = [
    ...(collectionItem?.genres || []),
    genreFromApplicationCategory(detail.applicationCategory),
    ...(pss?.categories || []).filter((category) => !['Featured Sales', 'Android Game Sales'].includes(category))
  ].filter(Boolean);
  const offer = makeOffer({
    platforms: ['Android'],
    price: makePrice({
      currency: 'GBP',
      current: detail.currentText ?? detail.currentMajor,
      original: detail.originalText ?? detail.originalMajor,
      discountPercent: detail.discountPercent,
      endsAt: detail.endsAt,
      rawCurrent: detail.currentText,
      rawOriginal: detail.originalText
    }),
    conditions: detail.saleText ? [detail.saleText] : []
  });
  if (!isDiscountedOffer(offer)) return null;
  return makeItem({
    source: 'google-play',
    region: 'GB',
    sourceId: candidate.packageId,
    title: detail.title || candidate.title,
    url: detail.url,
    image: detail.image || collectionItem?.image || candidate.clusterRow?.image || pss?.image || null,
    platforms: ['Android'],
    genres: [...new Set(genres)],
    contentKind: 'game',
    sourceRank: candidate.rank,
    offers: [offer],
    sourceMeta: {
      priceCheckedAt,
      discoveryChannels: candidate.channels,
      collection: collectionItem?.sourceMeta?.collection || null,
      playStoreSalesSlug: pss?.slug || null,
      playStoreSalesProductId: pss?.productId || null,
      playStoreSalesUsd: pss ? {
        regularMinor: pss.usdRegularMinor,
        saleMinor: pss.usdSaleMinor
      } : null,
      playPass: pss?.tags?.includes('Play Pass') || null,
      detailSaleText: detail.saleText || null,
      detailEvidence: detail.evidence || null,
      detailApplicationCategory: detail.applicationCategory || null,
      contentRating: detail.contentRating || null,
      ratingValue: detail.ratingValue,
      ratingCount: detail.ratingCount
    }
  });
}

function priceDropItem(detail, candidate, priceCheckedAt) {
  const pss = candidate.playStoreSales;
  const discountPercent = playStoreSalesDiscountPercent(pss);
  if (!detail || !Number.isFinite(detail.currentMinor) || !Number.isFinite(discountPercent)) return null;
  const collectionItem = candidate.collectionItem;
  const genres = [
    ...(collectionItem?.genres || []),
    genreFromApplicationCategory(detail.applicationCategory),
    ...(pss?.categories || []).filter((category) => !['Featured Sales', 'Android Game Sales'].includes(category))
  ].filter(Boolean);
  const offer = makeOffer({
    label: 'Observed PlayStoreSales price drop',
    offerKind: 'price-drop',
    platforms: ['Android'],
    price: makePrice({
      currency: 'GBP',
      current: detail.currentMajor,
      original: null,
      discountPercent,
      rawCurrent: detail.currentText,
      discountBasis: 'playstoresales-usd-price-pair',
      priceType: 'price-drop',
      upstream: {
        source: 'playstoresales',
        currency: 'USD',
        currentMinor: pss.usdSaleMinor,
        regularMinor: pss.usdRegularMinor
      }
    }),
    conditions: ['UK current price verified on Google Play; discount percentage is reported from the PlayStoreSales USD regular/sale pair because Google Play does not expose a UK original price for this price drop.']
  });
  if (!isDiscountedOffer(offer)) return null;
  return makeItem({
    source: 'google-play',
    region: 'GB',
    sourceId: candidate.packageId,
    title: detail.title || candidate.title,
    url: detail.url,
    image: detail.image || collectionItem?.image || candidate.clusterRow?.image || pss?.image || null,
    platforms: ['Android'],
    genres: [...new Set(genres)],
    contentKind: 'game',
    sourceRank: candidate.rank,
    offers: [offer],
    sourceMeta: {
      priceCheckedAt,
      discoveryChannels: candidate.channels,
      collection: collectionItem?.sourceMeta?.collection || null,
      playStoreSalesSlug: pss?.slug || null,
      playStoreSalesProductId: pss?.productId || null,
      playStoreSalesUsd: pss ? {
        regularMinor: pss.usdRegularMinor,
        saleMinor: pss.usdSaleMinor
      } : null,
      playPass: pss?.tags?.includes('Play Pass') || null,
      detailSaleText: null,
      detailEvidence: detail.evidence || null,
      priceDropEvidence: 'playstoresales-sale-price-pair+google-play-gb-current-price',
      detailApplicationCategory: detail.applicationCategory || null,
      contentRating: detail.contentRating || null,
      ratingValue: detail.ratingValue,
      ratingCount: detail.ratingCount
    }
  });
}

function carriedItem(existing, candidate) {
  const carried = structuredClone(existing);
  carried.sourceRank = candidate.rank;
  carried.sourceMeta = {
    ...(carried.sourceMeta || {}),
    discoveryChannels: candidate.channels,
    playStoreSalesSlug: candidate.playStoreSales?.slug || carried.sourceMeta?.playStoreSalesSlug || null,
    playStoreSalesProductId: candidate.playStoreSales?.productId || carried.sourceMeta?.playStoreSalesProductId || null
  };
  return carried;
}

function negativeVerificationPath(cacheRoot) {
  return cacheRoot ? `${cacheRoot}/sweeps/google-play-gb-negative-verification-v3.json` : null;
}

function readNegativeVerification(cacheRoot) {
  const file = negativeVerificationPath(cacheRoot);
  if (!file) return {};
  return readJson(file, { entries: {} })?.entries || {};
}

function writeNegativeVerification(cacheRoot, entries) {
  const file = negativeVerificationPath(cacheRoot);
  if (!file) return;
  writeJsonAtomic(file, {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    entries
  }, { pretty: true });
}

function freshNegative(entry, nowMs, ttlMs) {
  const checkedMs = new Date(entry?.checkedAt || 0).getTime();
  return Number.isFinite(checkedMs) && checkedMs > 0 && nowMs - checkedMs < ttlMs;
}

async function discoverPlayStoreSales(metrics, maxPages = 5) {
  const { json: categories } = await fetchJson(PSS_CATEGORIES_URL, { metrics, timeoutMs: 20000, retries: 1 });
  const category = (Array.isArray(categories) ? categories : []).find((entry) => entry.slug === 'games' && /android game sales/i.test(entry.name || ''))
    || (Array.isArray(categories) ? categories : []).find((entry) => entry.slug === 'games' && /\/apps\/sales\/games\//.test(entry.permalink || ''));
  if (!category?.id) throw new Error('PlayStoreSales category list did not expose Android Game Sales');

  const rows = [];
  let page = 1;
  let totalPages = 1;
  let total = null;
  do {
    const params = new URLSearchParams({
      category: String(category.id),
      per_page: '100',
      page: String(page),
      orderby: 'date',
      order: 'desc'
    });
    const { json, response } = await fetchJson(`${PSS_PRODUCTS_URL}?${params}`, { metrics, timeoutMs: 25000, retries: 1 });
    total = Number(response.headers.get('x-wp-total')) || total;
    totalPages = Number(response.headers.get('x-wp-totalpages')) || totalPages;
    rows.push(...parsePlayStoreSalesProducts(json));
    page += 1;
    if (page <= totalPages && page <= maxPages) await sleep(400);
  } while (page <= totalPages && page <= maxPages);

  const unique = [...new Map(rows.map((row) => [row.packageId, row])).values()];
  const warnings = [];
  if (!unique.length) throw new Error('PlayStoreSales Android Game Sales API returned no package IDs');
  if (totalPages > maxPages) warnings.push(`PlayStoreSales pagination capped at ${maxPages} of ${totalPages} pages.`);
  if (total && unique.length !== total) warnings.push(`PlayStoreSales reported ${total} game-sale products but ${unique.length} unique package IDs were extracted.`);
  return {
    rows: unique,
    categoryId: category.id,
    expectedRows: total || unique.length,
    pagesFetched: Math.min(totalPages, maxPages),
    complete: totalPages <= maxPages,
    warnings
  };
}

async function discoverOnSaleCluster(metrics) {
  const warnings = [];
  const { text: initialHtml } = await fetchText(CLUSTER_TEST_URL, { metrics, timeoutMs: 25000, retries: 1 });
  const fallbackRows = parseGooglePlayClusterSaleRows(initialHtml);
  let rows = fallbackRows;
  let pagesFetched = 1;
  let resolvedCluster = false;
  const match = initialHtml.match(/"(\/store\/apps\/collection\/cluster\?gsr\\u003d[^"]+)"/);
  if (!match) {
    warnings.push('Google Play on-sale cluster page did not expose its dynamic cluster URL; using the smaller initial card set.');
  } else {
    const clusterUrl = new URL(decodeGoogleJsPath(match[1]), 'https://play.google.com');
    clusterUrl.searchParams.set('hl', 'en_GB');
    clusterUrl.searchParams.set('gl', 'GB');
    const { text: clusterHtml } = await fetchText(clusterUrl.toString(), { metrics, timeoutMs: 25000, retries: 1 });
    pagesFetched += 1;
    const clusterRows = parseGooglePlayClusterSaleRows(clusterHtml);
    if (clusterRows.length >= fallbackRows.length && clusterRows.length) {
      rows = clusterRows;
      resolvedCluster = true;
    } else if (clusterRows.length) {
      rows = clusterRows;
      warnings.push(`Google Play dynamic on-sale cluster exposed only ${clusterRows.length} sale cards versus ${fallbackRows.length} initial cards; treating discovery as degraded.`);
    } else {
      warnings.push('Google Play dynamic on-sale cluster contained no parseable sale cards; using the smaller initial card set.');
    }
  }
  if (!rows.length) throw new Error('Google Play on-sale cluster discovery returned no sale package IDs');
  return { rows, pagesFetched, resolvedCluster, complete: resolvedCluster, warnings };
}

function needsDetailRefresh(existing, nowMs, priceTtlMs, expiryRefreshWindowMs) {
  if (!existing) return true;
  if (existing.lifecycle?.state !== 'active') return true;
  const end = nearestEnd(existing);
  if (end) {
    const endMs = new Date(end).getTime();
    if (!Number.isFinite(endMs) || endMs - nowMs < expiryRefreshWindowMs) return true;
  }
  const checkedMs = new Date(existing.sourceMeta?.priceCheckedAt || 0).getTime();
  if (!Number.isFinite(checkedMs) || !checkedMs) return true;
  return nowMs - checkedMs >= priceTtlMs;
}

export async function collectGooglePlay(block, context = {}) {
  const started = Date.now();
  const metrics = context.metrics || { requests: 0, bytes: 0 };
  const warnings = [];

  let collectionItems = [];
  let collectionComplete = false;
  try {
    const { text } = await fetchText(COLLECTION_URL, { metrics, timeoutMs: 25000, retries: 1 });
    collectionItems = parseGooglePlayCollection(text);
    collectionComplete = collectionItems.length > 0;
    if (!collectionItems.length) warnings.push('Google Play curated collection contained no parseable sale cards.');
  } catch (error) {
    warnings.push(`Google Play curated collection discovery failed: ${error.message}`);
  }

  let clusterDiscovery = null;
  try {
    clusterDiscovery = await discoverOnSaleCluster(metrics);
    warnings.push(...clusterDiscovery.warnings);
  } catch (error) {
    warnings.push(`Google Play on-sale cluster discovery failed: ${error.message}`);
  }

  let salesDiscovery = null;
  try {
    salesDiscovery = await discoverPlayStoreSales(metrics);
    warnings.push(...salesDiscovery.warnings);
  } catch (error) {
    warnings.push(`PlayStoreSales broad game-sale discovery failed: ${error.message}`);
  }

  const candidates = mergeCandidates(collectionItems, clusterDiscovery?.rows || [], salesDiscovery?.rows || []);
  if (!candidates.length) throw new Error('Google Play sale discovery returned no candidates from either source');

  const nowMs = Date.now();
  const priceTtlMs = (block.config?.priceTtlHours || 20) * 3600000;
  const expiryRefreshWindowMs = (block.config?.expiryRefreshWindowHours || 36) * 3600000;
  const requestDelayMs = block.config?.requestDelayMs ?? 300;
  const negativeTtlMs = (block.config?.negativeTtlHours || 12) * 3600000;
  const existingItems = context.existingItems || new Map();
  const existingById = new Map([...existingItems.values()].map((item) => [item.sourceId, item]));
  const negativeEntries = { ...readNegativeVerification(context.cacheRoot) };
  const candidateIds = new Set(candidates.map((candidate) => candidate.packageId));
  for (const packageId of Object.keys(negativeEntries)) {
    if (!candidateIds.has(packageId)) delete negativeEntries[packageId];
  }

  const detailCandidates = [];
  const carriedCandidates = [];
  let negativeCarried = 0;
  for (const candidate of candidates) {
    const existing = existingById.get(candidate.packageId);
    if (!needsDetailRefresh(existing, nowMs, priceTtlMs, expiryRefreshWindowMs)) {
      carriedCandidates.push({ candidate, existing });
      continue;
    }
    if (!existing && freshNegative(negativeEntries[candidate.packageId], nowMs, negativeTtlMs)) {
      negativeCarried += 1;
      continue;
    }
    detailCandidates.push({ candidate, existing });
  }

  const items = [];
  let detailRows = 0;
  let priceDropRows = 0;
  let detailFailures = 0;
  let notDiscountedInGb = 0;
  let expiredInGb = 0;
  let budgetExhausted = false;
  let durationExhausted = false;
  const priceCheckedAt = new Date(nowMs).toISOString();
  const maxRequests = block.budget?.maxRequests || 115;
  const maxDurationMs = block.budget?.maxDurationMs || 150000;
  let processedDetailCandidates = 0;
  const recordNegative = (candidate, status) => {
    negativeEntries[candidate.packageId] = {
      checkedAt: priceCheckedAt,
      status,
      title: candidate.title || null
    };
  };

  for (const { candidate, existing } of detailCandidates) {
    if (metrics.requests >= maxRequests) {
      budgetExhausted = true;
      break;
    }
    if (Date.now() - started >= maxDurationMs) {
      durationExhausted = true;
      break;
    }
    processedDetailCandidates += 1;
    const url = `${DETAIL_URL}?id=${encodeURIComponent(candidate.packageId)}&hl=en_GB&gl=GB`;
    try {
      const { text } = await fetchText(url, { metrics, timeoutMs: 25000, retries: 1 });
      const detail = parseGooglePlayDetail(text, candidate.packageId);
      if (detail?.endsAt && new Date(detail.endsAt).getTime() <= nowMs) {
        expiredInGb += 1;
        recordNegative(candidate, 'expired-gb');
      } else {
        let item = null;
        let priceDrop = false;
        if (detail) {
          item = detailItem(detail, candidate, priceCheckedAt);
        } else if (candidate.playStoreSales) {
          const currentDetail = parseGooglePlayCurrentDetail(text, candidate.packageId);
          item = priceDropItem(currentDetail, candidate, priceCheckedAt);
          priceDrop = Boolean(item);
        }
        if (item) {
          if (priceDrop) priceDropRows += 1;
          else detailRows += 1;
          delete negativeEntries[candidate.packageId];
          items.push(item);
        } else {
          notDiscountedInGb += 1;
          recordNegative(candidate, 'not-discounted-gb');
        }
      }
    } catch (error) {
      if ([404, 410].includes(error.status)) {
        notDiscountedInGb += 1;
        recordNegative(candidate, `unavailable-http-${error.status}`);
      } else {
        detailFailures += 1;
        if (existing) {
          items.push(carriedItem(existing, candidate));
          warnings.push(`Google Play detail refresh failed for ${candidate.packageId}; carried existing row (${error.message}).`);
        } else {
          warnings.push(`Google Play detail refresh failed for ${candidate.packageId}: ${error.message}`);
        }
      }
    }
    if (requestDelayMs) await sleep(requestDelayMs);
  }

  const unfetched = detailCandidates.slice(processedDetailCandidates);
  for (const { candidate, existing } of [...carriedCandidates, ...unfetched]) {
    if (existing) items.push(carriedItem(existing, candidate));
  }
  writeNegativeVerification(context.cacheRoot, negativeEntries);

  if (budgetExhausted) warnings.push(`Google Play detail collection stopped at request budget ${maxRequests}; some candidates were not refreshed.`);
  if (durationExhausted) warnings.push(`Google Play detail collection stopped at duration budget ${maxDurationMs}ms; some candidates were not refreshed.`);
  if (priceDropRows) warnings.push(`${priceDropRows} PlayStoreSales candidate(s) were published as observed price drops because Google Play verified the UK current price but exposed no UK original-price markdown.`);
  if (notDiscountedInGb) warnings.push(`${notDiscountedInGb} discovered candidate(s) had neither a GB Google Play markdown nor usable PlayStoreSales price-drop evidence.`);
  if (expiredInGb) warnings.push(`${expiredInGb} discovered candidate(s) had already expired in the GB Google Play detail page.`);
  if (negativeCarried) warnings.push(`${negativeCarried} candidate(s) were skipped because a recent GB detail check already found no active discount.`);

  const deduped = [...new Map(items.map((item) => [item.key, item])).values()].sort((a, b) => (a.sourceRank || 0) - (b.sourceRank || 0));
  if (!deduped.length) throw new Error('Google Play detail verification produced no discounted GB items');
  const complete = collectionComplete
    && clusterDiscovery?.complete === true
    && salesDiscovery?.complete === true
    && !budgetExhausted
    && !durationExhausted
    && detailFailures === 0;

  return {
    blockId: block.id,
    market: block.market,
    source: block.source,
    status: complete ? 'success' : 'partial',
    adapter: {
      name: 'google-play-sales',
      version: ADAPTER_VERSIONS['google-play-sales'],
      collection: 'promotion_3002a18_gamesonsale',
      cluster: 'promotion_3002a18_onsaleclustertest',
      discovery: 'google-play-collections+playstoresales-wc-store-api+google-play-detail-verification+observed-price-drops'
    },
    coverage: {
      mode: 'discover-detail',
      scope: 'google-play-collections+playstoresales-game-sales',
      complete,
      expectedRows: candidates.length,
      collectionRows: collectionItems.length,
      clusterRows: clusterDiscovery?.rows?.length || 0,
      playStoreSalesRows: salesDiscovery?.rows?.length || 0,
      detailRows,
      priceDropRows,
      carriedRows: deduped.length - detailRows - priceDropRows,
      fetchedRows: deduped.length,
      notDiscountedInGb,
      expiredInGb,
      detailFailures,
      negativeCarried,
      budgetExhausted,
      durationExhausted,
      pagesFetched: (collectionComplete ? 1 : 0) + (clusterDiscovery?.pagesFetched || 0) + (salesDiscovery?.pagesFetched || 0)
    },
    items: deduped,
    warnings,
    metrics: { ...metrics, durationMs: Date.now() - started }
  };
}
