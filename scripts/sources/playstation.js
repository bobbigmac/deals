import { fetchJson } from './http.js';
import { isDiscountedOffer, makeItem, makeOffer, makePrice } from './normalize.js';
import { ADAPTER_VERSIONS } from './adapter-versions.js';

const ENDPOINT = 'https://web.np.playstation.com/api/graphql/v1/op';
const CATEGORY_ID = '803cee19-e5a1-4d59-a463-0b6b2701bf7c';
const PERSISTED_HASH = '4ce7d410a4db2c8b635a48c1dcec375906ff63b19dadd87e073f8fd0c0481d35';
const PAGE_SIZE = 1000;

function numericPrice(display) {
  if (!display) return null;
  if (/free/i.test(display)) return 0;
  return display;
}

function imageFor(product) {
  const media = Array.isArray(product.media) ? product.media : [];
  const preferred = media.find((entry) => entry.role === 'GAMEHUB_COVER_ART' && entry.type === 'IMAGE')
    || media.find((entry) => entry.type === 'IMAGE');
  return preferred?.url || null;
}

function normalizeProduct(product, rank) {
  if (!product?.id || !product?.name || !product?.price) return null;
  const priceInfo = product.price;
  const rawBase = priceInfo.basePrice;
  const rawDiscounted = priceInfo.discountedPrice;
  const included = /included/i.test(String(rawDiscounted || '')) || priceInfo.isTiedToSubscription === true;
  const offer = makeOffer({
    offerKind: included ? 'subscription-included' : (priceInfo.isFree ? 'free' : 'sale'),
    platforms: product.platforms || [],
    price: makePrice({
      currency: 'GBP',
      current: numericPrice(rawDiscounted),
      original: numericPrice(rawBase),
      discountPercent: priceInfo.discountText,
      rawCurrent: rawDiscounted,
      rawOriginal: rawBase
    }),
    conditions: priceInfo.upsellText ? [priceInfo.upsellText] : []
  });
  const discounted = isDiscountedOffer(offer);
  if (!discounted) return null;
  return makeItem({
    source: 'playstation',
    region: 'GB',
    sourceId: product.id,
    title: product.name,
    publisher: product.publisherName || null,
    url: `https://store.playstation.com/en-gb/product/${product.id}`,
    image: imageFor(product),
    platforms: product.platforms || [],
    contentKind: /add-on/i.test(product.localizedStoreDisplayClassification || '') ? 'dlc' : 'game',
    sourceRank: rank,
    offers: [offer],
    sourceFlags: {
      categoryRow: true,
      actualDiscount: discounted,
      subscriptionIncluded: included
    },
    sourceMeta: {
      npTitleId: product.npTitleId || null,
      classification: product.localizedStoreDisplayClassification || null,
      serviceBranding: priceInfo.serviceBranding || []
    }
  });
}

function requestUrl(offset) {
  const variables = {
    id: CATEGORY_ID,
    pageArgs: { size: PAGE_SIZE, offset },
    sortBy: null,
    filterBy: [],
    facetOptions: []
  };
  const extensions = {
    persistedQuery: {
      version: 1,
      sha256Hash: PERSISTED_HASH
    }
  };
  const params = new URLSearchParams({
    operationName: 'categoryGridRetrieve',
    variables: JSON.stringify(variables),
    extensions: JSON.stringify(extensions)
  });
  return `${ENDPOINT}?${params}`;
}

export async function collectPlayStation(block, context = {}) {
  const started = Date.now();
  const metrics = context.metrics || { requests: 0, bytes: 0 };
  const warnings = [];
  const items = [];
  let offset = 0;
  let total = null;
  let isLast = false;
  let complete = true;
  let categoryRows = 0;

  while (!isLast) {
    if (metrics.requests >= block.budget.maxRequests) {
      complete = false;
      warnings.push(`Stopped at request budget ${block.budget.maxRequests}; PlayStation snapshot is partial.`);
      break;
    }
    const { json } = await fetchJson(requestUrl(offset), {
      metrics,
      timeoutMs: 30000,
      retries: 1,
      headers: {
        'x-apollo-operation-name': 'categoryGridRetrieve',
        'apollo-require-preflight': 'true',
        'x-psn-store-locale-override': 'en-GB'
      }
    });
    const grid = json?.data?.categoryGridRetrieve;
    if (!grid?.pageInfo || !Array.isArray(grid.products)) {
      throw new Error('PlayStation GraphQL response missing data.categoryGridRetrieve.products');
    }
    total = grid.pageInfo.totalCount ?? total;
    isLast = grid.pageInfo.isLast === true;
    const pageItems = grid.products;
    categoryRows += pageItems.length;
    for (const [index, product] of pageItems.entries()) {
      const item = normalizeProduct(product, offset + index);
      if (item) items.push(item);
    }
    offset += pageItems.length;
    if (!pageItems.length) break;
  }

  if (categoryRows > items.length) {
    warnings.push(`${categoryRows - items.length} PlayStation category rows were not ordinary discounted purchase offers.`);
  }
  if (total !== null && offset < total) complete = false;

  return {
    blockId: block.id,
    market: block.market,
    source: block.source,
    status: complete ? 'success' : 'partial',
    adapter: { name: 'playstation-graphql', version: ADAPTER_VERSIONS['playstation-graphql'], categoryId: CATEGORY_ID, persistedHash: PERSISTED_HASH },
    coverage: {
      mode: 'full',
      complete,
      expectedRows: total,
      fetchedRows: items.length,
      categoryRows,
      pagesFetched: metrics.requests
    },
    items,
    warnings,
    metrics: { ...metrics, durationMs: Date.now() - started }
  };
}
