import { fetchJson, fetchText } from './http.js';
import { isDiscountedOffer, makeItem, makeOffer, makePrice } from './normalize.js';
import { ADAPTER_VERSIONS } from './adapter-versions.js';

const RECO_URL = 'https://reco-public.rec.mp.microsoft.com/channels/Reco/V8.0/Lists/Computed/Deal?market=GB&language=en-GB&itemTypes=Game&deviceFamily=Windows.Xbox&count=2000&skipItems=0';
const SALES_PAGE = 'https://www.xbox.com/en-GB/promotions/sales/sales-and-specials';
const CATALOG_URL = 'https://displaycatalog.mp.microsoft.com/v7.0/products';
const EMERALD_URL = 'https://emerald.xboxservices.com/xboxcomfd/browse?locale=en-GB';
const GAME_DEALS_CHANNEL_KEY = 'BROWSE_CHANNELID=DYNAMICCHANNEL.GAMEDEALS_FILTERS=';
const GAME_DEALS_CHANNEL_ID = 'DYNAMICCHANNEL.GAMEDEALS';

function extractBalancedJson(text, marker) {
  const markerIndex = text.indexOf(marker);
  if (markerIndex < 0) return null;
  const start = text.indexOf('{', markerIndex);
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, index + 1);
    }
  }
  return null;
}

function idsFromReco(json) {
  const candidates = json?.Items || json?.items || json?.Results || json?.results || [];
  if (!Array.isArray(candidates)) return [];
  return candidates.map((entry) => entry?.Id || entry?.id || entry?.ProductId || entry?.productId).filter(Boolean);
}

async function fetchEmeraldPage(encodedCT, metrics) {
  const payload = {
    Filters: '',
    ReturnFilters: !encodedCT,
    ChannelKeyToBeUsedInResponse: GAME_DEALS_CHANNEL_KEY,
    ChannelId: GAME_DEALS_CHANNEL_ID
  };
  if (encodedCT) payload.EncodedCT = encodedCT;
  const { json } = await fetchJson(EMERALD_URL, {
    method: 'POST',
    body: JSON.stringify(payload),
    metrics,
    timeoutMs: 25000,
    retries: 1,
    headers: {
      'content-type': 'application/json',
      'x-ms-api-version': '1.1',
      'ms-cv': `deals-static-collector.${Date.now()}`,
      origin: 'https://www.xbox.com',
      referer: 'https://www.xbox.com/'
    }
  });
  const channel = json?.channels?.[GAME_DEALS_CHANNEL_KEY];
  if (!channel || !Array.isArray(channel.products)) {
    throw new Error('Xbox Emerald response missing game-deals channel products');
  }
  return channel;
}

async function discoverWithEmerald(metrics, maxPages = 50) {
  const ids = [];
  const seen = new Set();
  let encodedCT = null;
  let totalExpected = null;
  let pages = 0;
  do {
    const channel = await fetchEmeraldPage(encodedCT, metrics);
    pages += 1;
    totalExpected = channel.totalItems ?? totalExpected;
    for (const product of channel.products) {
      const id = product?.productId || product?.ProductId;
      if (!id || seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
    }
    encodedCT = channel.encodedCT || null;
  } while (encodedCT && pages < maxPages);
  if (!ids.length) throw new Error('Xbox Emerald discovery returned no product IDs');
  const complete = !encodedCT;
  return {
    ids,
    mode: 'emerald',
    complete,
    totalExpected,
    discoveryPages: pages,
    warnings: complete ? [] : [`Xbox Emerald pagination stopped after ${pages} pages; discovery is partial.`]
  };
}

async function discoverWithReco(metrics) {
  const { json } = await fetchJson(RECO_URL, { metrics, timeoutMs: 25000, retries: 1 });
  const ids = [...new Set(idsFromReco(json))];
  if (!ids.length) throw new Error('Microsoft Reco response contained no product IDs');
  return {
    ids,
    mode: 'reco',
    complete: true,
    totalExpected: json?.TotalCount || json?.totalCount || ids.length,
    warnings: []
  };
}

async function discoverWithSalesPage(metrics) {
  const { text } = await fetchText(SALES_PAGE, { metrics, timeoutMs: 25000, retries: 1 });
  const stateText = extractBalancedJson(text, '__PRELOADED_STATE__');
  if (!stateText) throw new Error('Xbox sales page did not expose window.__PRELOADED_STATE__ JSON');
  const state = JSON.parse(stateText);
  const channelData = state?.content?.channels?.channelData || {};
  const key = Object.keys(channelData).find((name) => name.includes('DYNAMICCHANNEL.GAMEDEALS'));
  const data = key ? channelData[key]?.data : null;
  const products = Array.isArray(data?.products) ? data.products : [];
  const ids = [...new Set(products.map((entry) => entry?.productId || entry?.ProductId).filter(Boolean))];
  if (!ids.length) throw new Error('Xbox sales page fallback contained no game deal product IDs');
  return {
    ids,
    mode: 'fallback',
    complete: false,
    totalExpected: data?.totalItems || null,
    warnings: [`Xbox discovery services unavailable; HTML fallback exposed ${ids.length} of ${data?.totalItems || 'unknown'} advertised sale products.`]
  };
}

function platformLabel(platformName) {
  if (platformName === 'Windows.Xbox') return 'Xbox';
  if (platformName === 'Windows.Desktop') return 'PC';
  return platformName;
}

function imageFor(localized) {
  const images = localized?.Images || [];
  const preferred = images.find((image) => image.ImagePurpose === 'Poster')
    || images.find((image) => image.ImagePurpose === 'BoxArt')
    || images.find((image) => image.ImagePurpose === 'BrandedKeyArt')
    || images[0];
  if (!preferred?.Uri) return null;
  return preferred.Uri.startsWith('//') ? `https:${preferred.Uri}` : preferred.Uri;
}

function normalizedOffers(product) {
  const groups = new Map();
  for (const skuAvailability of product.DisplaySkuAvailabilities || []) {
    const skuId = skuAvailability?.Sku?.SkuId || 'unknown-sku';
    for (const availability of skuAvailability?.Availabilities || []) {
      const price = availability?.OrderManagementData?.Price;
      const currency = price?.CurrencyCode;
      if (currency !== 'GBP') continue;
      if (!Number.isFinite(price?.ListPrice) || !Number.isFinite(price?.MSRP)) continue;
      if (!(price.ListPrice < price.MSRP)) continue;
      const actions = availability?.Actions || [];
      const purchasable = actions.includes('Purchase') || actions.includes('Gift') || actions.includes('Redeem') || price.ListPrice > 0;
      if (!purchasable) continue;
      const platforms = (availability?.Conditions?.ClientConditions?.AllowedPlatforms || []).map((entry) => platformLabel(entry.PlatformName)).filter(Boolean);
      const merchandisingTags = availability?.Properties?.MerchandisingTags || [];
      const subscriptionDiscount = merchandisingTags.some((tag) => /EAAccess|GamePass/i.test(tag));
      const offer = makeOffer({
        offerKey: `${skuId}/${availability.AvailabilityId || 'availability'}`,
        label: skuId === '0010' ? 'Standard edition' : `SKU ${skuId}`,
        offerKind: subscriptionDiscount ? 'subscription-discount' : 'sale',
        platforms,
        price: makePrice({
          currency,
          current: price.ListPrice,
          original: price.MSRP,
          startsAt: availability?.Conditions?.StartDate,
          endsAt: availability?.Conditions?.EndDate
        }),
        conditions: subscriptionDiscount ? ['Discount requires subscription eligibility'] : []
      });
      const dedupeKey = JSON.stringify([skuId, offer.price.currentMinor, offer.price.originalMinor, offer.price.endsAt, platforms.sort()]);
      if (!groups.has(dedupeKey)) groups.set(dedupeKey, offer);
    }
  }
  return [...groups.values()].sort((a, b) => {
    const kindDiff = (a.offerKind === 'sale' ? 0 : 1) - (b.offerKind === 'sale' ? 0 : 1);
    if (kindDiff) return kindDiff;
    const discountDiff = (b.price.discountPercent || 0) - (a.price.discountPercent || 0);
    return discountDiff || (a.price.currentMinor || 0) - (b.price.currentMinor || 0);
  }).slice(0, 4);
}

function normalizeProduct(product, rank, existing = null, priceCheckedAt = null) {
  const localized = product?.LocalizedProperties?.[0] || {};
  const offers = normalizedOffers(product).filter(isDiscountedOffer);
  if (!product?.ProductId || !localized.ProductTitle || !offers.length) return null;
  const platforms = [...new Set(offers.flatMap((offer) => offer.platforms || []))];
  const detectedKind = ['Game', 'Durable'].includes(product.ProductType) || product.ProductKind === 'Game' || product.Properties?.PrimaryCategory === 'Game' ? 'game' : 'unknown';
  return makeItem({
    source: 'xbox',
    region: 'GB',
    sourceId: product.ProductId,
    title: localized.ProductTitle,
    publisher: localized.PublisherName || existing?.publisher || null,
    developer: localized.DeveloperName || existing?.developer || null,
    url: `https://www.xbox.com/en-GB/games/store/p/${product.ProductId}`,
    image: imageFor(localized) || existing?.image || null,
    platforms: platforms.length ? platforms : (existing?.platforms || ['Xbox']),
    genres: product.Properties?.Categories || existing?.genres || [],
    contentKind: detectedKind !== 'unknown' ? detectedKind : (existing?.contentKind || 'unknown'),
    sourceRank: rank,
    offers,
    sourceMeta: {
      ...(existing?.sourceMeta || {}),
      productType: product.ProductType || existing?.sourceMeta?.productType || null,
      productKind: product.ProductKind || existing?.sourceMeta?.productKind || null,
      packageFamilyName: product.Properties?.PackageFamilyName || existing?.sourceMeta?.packageFamilyName || null,
      releaseDate: product.MarketProperties?.[0]?.OriginalReleaseDate || existing?.sourceMeta?.releaseDate || null,
      catalogTemplate: product.ProductASchema || product.Properties ? 'details' : 'browse',
      priceCheckedAt: priceCheckedAt || existing?.sourceMeta?.priceCheckedAt || null
    }
  });
}

async function fetchCatalogChunk(ids, metrics, fieldsTemplate = 'browse') {
  const params = new URLSearchParams({
    actionFilter: 'Browse',
    bigIds: ids.join(','),
    fieldsTemplate,
    market: 'GB',
    languages: 'en-GB'
  });
  const { json } = await fetchJson(`${CATALOG_URL}?${params}`, { metrics, timeoutMs: 30000, retries: 1 });
  return Array.isArray(json?.Products) ? json.Products : [];
}

async function fetchCatalog(ids, metrics, budget, warnings, fieldsTemplate = 'browse') {
  const products = [];
  let remaining = [...ids];
  let chunkSize = 50;
  while (remaining.length) {
    if (metrics.requests >= budget.maxRequests) {
      warnings.push(`Stopped Xbox detail collection at request budget ${budget.maxRequests}; ${remaining.length} IDs were not refreshed.`);
      break;
    }
    const chunk = remaining.slice(0, chunkSize);
    try {
      products.push(...await fetchCatalogChunk(chunk, metrics, fieldsTemplate));
      remaining = remaining.slice(chunk.length);
    } catch (error) {
      if (chunk.length > 1) {
        chunkSize = Math.max(10, Math.floor(chunk.length / 2));
        warnings.push(`Xbox detail chunk of ${chunk.length} failed (${error.message}); retrying with chunk size ${chunkSize}.`);
        continue;
      }
      warnings.push(`Xbox detail lookup failed for ${chunk[0]}: ${error.message}`);
      remaining = remaining.slice(1);
    }
  }
  return { products, exhaustedBudget: remaining.length > 0, missingIds: remaining };
}

export async function collectXbox(block, context = {}) {
  const started = Date.now();
  const metrics = context.metrics || { requests: 0, bytes: 0 };
  let discovery;
  const warnings = [];
  try {
    discovery = await discoverWithEmerald(metrics, Math.min(50, Math.max(1, block.budget.maxRequests - 2)));
  } catch (emeraldError) {
    warnings.push(`Xbox Emerald discovery failed: ${emeraldError.message}`);
    try {
      discovery = await discoverWithReco(metrics);
    } catch (recoError) {
      warnings.push(`Microsoft Reco discovery failed: ${recoError.message}`);
      discovery = await discoverWithSalesPage(metrics);
    }
  }
  warnings.push(...discovery.warnings);
  if (discovery.totalExpected && discovery.ids.length !== discovery.totalExpected) {
    warnings.push(`Xbox discovery reported totalItems=${discovery.totalExpected} but pagination exhausted after ${discovery.ids.length} unique visible IDs.`);
  }

  const existingItems = context.existingItems || new Map();
  const existingById = new Map([...existingItems.values()].map((item) => [item.sourceId, item]));
  const priceTtlMs = (block.config.priceTtlHours || 24) * 3600000;
  const expiryRefreshWindowMs = (block.config.expiryRefreshWindowHours || 36) * 3600000;
  const runTime = Date.now();

  const needsMetadataDetail = (id) => {
    const existing = existingById.get(id);
    if (!existing) return true;
    return existing.sourceMeta?.metadataRefreshNeeded === true;
  };
  const nearestEnd = (item) => {
    const ends = (item?.offers || []).map((offer) => offer.price?.endsAt).filter(Boolean).sort();
    return ends[0] || null;
  };
  const needsPriceRefresh = (id, force = false) => {
    const existing = existingById.get(id);
    if (!existing || force) return true;
    if (existing.lifecycle?.state !== 'active') return true;
    const end = nearestEnd(existing);
    if (!end) return true;
    const endTime = new Date(end).getTime();
    if (!Number.isFinite(endTime) || endTime - runTime < expiryRefreshWindowMs) return true;
    const checkedAt = new Date(existing.sourceMeta?.priceCheckedAt || existing.lifecycle?.lastSeenAt || 0).getTime();
    if (!Number.isFinite(checkedAt) || runTime - checkedAt >= priceTtlMs) return true;
    return false;
  };

  const detailCap = existingItems.size === 0 ? Number.POSITIVE_INFINITY : (block.config.metadataDetailMax || 150);
  const detailCandidates = discovery.ids.filter(needsMetadataDetail);
  const detailIds = detailCandidates.slice(0, detailCap);
  const overflowNewIds = new Set(detailCandidates.slice(detailIds.length));
  if (detailCandidates.length > detailIds.length) {
    warnings.push(`Xbox metadata detail refresh capped at ${detailIds.length} of ${detailCandidates.length} candidates; overflow items still receive detail-price refreshes where budget allows.`);
  }
  const detailSet = new Set(detailIds);
  const priceIds = discovery.ids.filter((id) => !detailSet.has(id) && needsPriceRefresh(id, overflowNewIds.has(id)));
  const priceSet = new Set(priceIds);
  const carriedIds = discovery.ids.filter((id) => !detailSet.has(id) && !priceSet.has(id));

  const detailBudget = {
    maxRequests: block.budget.maxRequests
  };
  const detailResult = detailIds.length
    ? await fetchCatalog(detailIds, metrics, detailBudget, warnings, 'details')
    : { products: [], exhaustedBudget: false, missingIds: [] };
  const priceResult = priceIds.length
    ? await fetchCatalog(priceIds, metrics, detailBudget, warnings, 'details')
    : { products: [], exhaustedBudget: false, missingIds: [] };
  const products = [...detailResult.products, ...priceResult.products];
  const missingIds = [...detailResult.missingIds, ...priceResult.missingIds];
  const exhaustedBudget = detailResult.exhaustedBudget || priceResult.exhaustedBudget;
  const byId = new Map(products.map((product) => [product.ProductId, product]));
  const items = [];
  const priceCheckedAt = new Date(runTime).toISOString();
  for (const [index, id] of discovery.ids.entries()) {
    const product = byId.get(id);
    if (product) {
      const item = normalizeProduct(product, index, existingById.get(id) || null, priceCheckedAt);
      if (item) items.push(item);
      continue;
    }
    if (carriedIds.includes(id)) {
      const carried = structuredClone(existingById.get(id));
      if (!carried) continue;
      carried.sourceRank = index;
      items.push(carried);
    }
  }
  if (!items.length) throw new Error('Xbox catalog returned no discounted products from discovered IDs');
  const complete = discovery.complete === true && !exhaustedBudget && missingIds.length === 0;

  return {
    blockId: block.id,
    market: block.market,
    source: block.source,
    status: complete ? 'success' : 'partial',
    adapter: { name: 'xbox-catalog', version: ADAPTER_VERSIONS['xbox-catalog'], discovery: discovery.mode, detailRows: detailResult.products.length, priceRows: priceResult.products.length },
    coverage: {
      mode: discovery.mode,
      complete,
      expectedRows: discovery.totalExpected,
      discoveredIds: discovery.ids.length,
      catalogRows: products.length,
      detailRows: detailResult.products.length,
      priceRows: priceResult.products.length,
      carriedRows: carriedIds.length,
      fetchedRows: items.length,
      missingIds: missingIds.length
    },
    items,
    warnings,
    metrics: { ...metrics, durationMs: Date.now() - started }
  };
}
