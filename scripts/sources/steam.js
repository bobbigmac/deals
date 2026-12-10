import { decodeEntities } from '../cache/io.js';
import { fetchJson, sleep } from './http.js';
import { isDiscountedOffer, makeItem, makeOffer, makePrice } from './normalize.js';

function firstMatch(text, regex) {
  const match = text.match(regex);
  return match ? decodeEntities(match[1]).trim() : null;
}

function cleanUrl(url) {
  return url ? decodeEntities(url).replace(/\\/g, '') : null;
}

export function parseSteamResults(html, offset = 0) {
  const rows = html.split(/<a href="https:\\?\/\\?\/store\.steampowered\.com\\?\/app\\?\//).slice(1);
  const items = [];
  for (const [index, row] of rows.entries()) {
    const fullRow = `<a href="https://store.steampowered.com/app/${row}`;
    const appId = firstMatch(fullRow, /data-ds-appid="(\d+)"/);
    const title = firstMatch(fullRow, /<span class="title">([^<]+)<\/span>/);
    if (!appId || !title) continue;
    const image = firstMatch(fullRow, /<div class="search_capsule"><img src="([^"]+)"/);
    const originalText = firstMatch(fullRow, /<div class="discount_original_price">([^<]+)<\/div>/);
    const currentText = firstMatch(fullRow, /<div class="discount_final_price">([^<]+)<\/div>/);
    const discountText = firstMatch(fullRow, /<div class="discount_pct"[^>]*>([^<]+)<\/div>/);
    const href = cleanUrl(firstMatch(fullRow, /^<a href="([^"]+)"/));
    const platforms = [];
    if (/platform_img win/.test(fullRow)) platforms.push('Windows');
    if (/platform_img mac/.test(fullRow)) platforms.push('macOS');
    if (/platform_img linux/.test(fullRow)) platforms.push('Linux');
    const offer = makeOffer({
      platforms,
      price: makePrice({
        currency: 'GBP',
        current: currentText,
        original: originalText,
        discountPercent: discountText,
        rawCurrent: currentText,
        rawOriginal: originalText
      })
    });
    if (!isDiscountedOffer(offer)) continue;
    items.push(makeItem({
      source: 'steam',
      region: 'GB',
      sourceId: appId,
      title,
      url: href ? href.replace(/\/$/, '') : `https://store.steampowered.com/app/${appId}/`,
      image,
      platforms,
      contentKind: 'game',
      sourceRank: offset + index,
      offers: [offer]
    }));
  }
  return items;
}

export async function collectSteam(block) {
  const started = Date.now();
  const metrics = { requests: 0, bytes: 0 };
  const warnings = [];
  const byId = new Map();
  const count = 100;
  const delayMs = block.config.requestDelayMs ?? 125;
  let total = null;
  let complete = false;
  let pages = 0;

  for (let start = 0; total === null || start < total; start += count) {
    if (metrics.requests >= block.budget.maxRequests) {
      warnings.push(`Stopped Steam collection at request budget ${block.budget.maxRequests} before all reported specials were fetched.`);
      break;
    }
    const params = new URLSearchParams({
      query: '',
      start: String(start),
      count: String(count),
      dynamic_data: '',
      sort_by: block.config.sortBy || 'Name_ASC',
      category1: '998',
      specials: '1',
      snr: '1_7_7_7000_7',
      filter: 'specials',
      infinite: '1',
      cc: 'gb',
      l: 'en'
    });
    const url = `https://store.steampowered.com/search/results/?${params}`;
    const { json } = await fetchJson(url, { metrics, timeoutMs: 25000, retries: 1 });
    if (!json?.results_html) throw new Error('Steam search response missing results_html');
    total = json.total_count ?? total;
    pages += 1;
    const pageItems = parseSteamResults(json.results_html, start);
    if (!pageItems.length) {
      warnings.push(`Steam page starting at ${start} produced no discounted game rows; stopping sweep early.`);
      break;
    }
    for (const item of pageItems) byId.set(item.sourceId, item);
    if (start + count >= total) complete = true;
    if (!complete && delayMs) await sleep(delayMs);
  }

  const items = [...byId.values()];
  if (!complete) warnings.push(`Steam coverage is partial: ${items.length} unique rows fetched from ${total || 'unknown'} reported game specials.`);
  return {
    blockId: block.id,
    market: block.market,
    source: block.source,
    status: complete ? 'success' : 'partial',
    adapter: { name: 'steam-specials', version: 2, sortBy: block.config.sortBy || 'Name_ASC' },
    coverage: {
      mode: complete ? 'full' : 'partial-sweep',
      complete,
      expectedRows: total,
      fetchedRows: items.length,
      pagesFetched: pages
    },
    items,
    warnings,
    metrics: { ...metrics, durationMs: Date.now() - started }
  };
}
