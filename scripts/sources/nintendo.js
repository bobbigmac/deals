import { fetchJson } from './http.js';
import { isDiscountedOffer, makeItem, makeOffer, makePrice } from './normalize.js';
import { ADAPTER_VERSIONS } from './adapter-versions.js';

const ENDPOINT = 'https://searching.nintendo-europe.com/en/select';
const PAGE_SIZE = 500;

function platformNames(doc) {
  const names = new Set();
  for (const value of doc.system_names_txt || []) names.add(value);
  for (const code of doc.playable_on_txt || []) {
    if (code === 'HAC') names.add('Nintendo Switch');
    if (code === 'BEE') names.add('Nintendo Switch 2');
  }
  return [...names];
}

function normalizeDoc(doc, rank) {
  if (!doc?.title || doc.price_has_discount_b !== true) return null;
  const offer = makeOffer({
    platforms: platformNames(doc),
    price: makePrice({
      currency: 'GBP',
      current: doc.price_discounted_f ?? doc.price_lowest_f,
      original: doc.price_regular_f,
      discountPercent: doc.price_discount_percentage_f,
      rawCurrent: doc.price_discounted_f,
      rawOriginal: doc.price_regular_f
    })
  });
  if (!isDiscountedOffer(offer)) return null;
  const nsuid = doc.nsuid_txt?.[0] || doc.related_nsuids_txt?.[0] || doc.fs_id;
  if (!nsuid) return null;
  const url = doc.url ? new URL(doc.url, 'https://www.nintendo.com').toString() : null;
  return makeItem({
    source: 'nintendo',
    region: 'GB',
    sourceId: nsuid,
    title: doc.title,
    publisher: doc.publisher || null,
    url,
    image: doc.image_url_h16x9_s || doc.image_url_sq_s || null,
    platforms: platformNames(doc),
    genres: doc.pretty_game_categories_txt?.length ? doc.pretty_game_categories_txt : (doc.game_category || []),
    contentKind: doc.type === 'GAME' ? 'game' : String(doc.type || 'unknown').toLowerCase(),
    sourceRank: rank,
    offers: [offer],
    sourceMeta: {
      fsId: doc.fs_id || null,
      productCodes: doc.product_code_txt || [],
      systemType: doc.system_type || [],
      releaseDates: doc.dates_released_dts || [],
      eshopRemoved: doc.eshop_removed_b === true
    }
  });
}

export async function collectNintendo(block, context = {}) {
  const started = Date.now();
  const metrics = context.metrics || { requests: 0, bytes: 0 };
  const warnings = [];
  const items = [];
  const seenKeys = new Set();
  let start = 0;
  let total = null;
  let complete = true;

  while (total === null || start < total) {
    if (metrics.requests >= block.budget.maxRequests) {
      complete = false;
      warnings.push(`Stopped at request budget ${block.budget.maxRequests}; Nintendo snapshot is partial.`);
      break;
    }
    const params = new URLSearchParams({
      q: '*',
      wt: 'json',
      rows: String(PAGE_SIZE),
      start: String(start),
      fq: 'type:GAME AND price_has_discount_b:true',
      sort: 'price_discount_percentage_f desc, price_lowest_f desc'
    });
    const { json } = await fetchJson(`${ENDPOINT}?${params}`, { metrics, timeoutMs: 25000, retries: 1 });
    const response = json?.response;
    if (!response || !Array.isArray(response.docs)) {
      throw new Error('Nintendo Solr response missing response.docs');
    }
    total = response.numFound ?? 0;
    if (!response.docs.length) break;
    for (const [index, doc] of response.docs.entries()) {
      const item = normalizeDoc(doc, start + index);
      if (!item) continue;
      if (seenKeys.has(item.key)) {
        warnings.push(`Duplicate Nintendo key ${item.key}; keeping first occurrence.`);
        continue;
      }
      seenKeys.add(item.key);
      items.push(item);
    }
    start += response.docs.length;
    if (response.docs.length < PAGE_SIZE) break;
  }

  if (total !== null && start < total) complete = false;
  return {
    blockId: block.id,
    market: block.market,
    source: block.source,
    status: complete ? 'success' : 'partial',
    adapter: { name: 'nintendo-solr', version: ADAPTER_VERSIONS['nintendo-solr'], queryHash: 'type-game-discount-v1' },
    coverage: {
      mode: 'full',
      complete,
      expectedRows: total,
      fetchedRows: items.length,
      pagesFetched: metrics.requests
    },
    items,
    warnings,
    metrics: { ...metrics, durationMs: Date.now() - started }
  };
}
