import path from 'node:path';
import { decodeEntities, nowIso, readJson, writeJsonAtomic } from '../cache/io.js';
import { fetchJson, sleep } from './http.js';
import { isDiscountedOffer, makeItem, makeOffer, makePrice } from './normalize.js';
import { ADAPTER_VERSIONS } from './adapter-versions.js';

function firstMatch(text, regex) {
  const match = text.match(regex);
  return match ? decodeEntities(match[1]).trim() : null;
}

function cleanUrl(url) {
  return url ? decodeEntities(url).replace(/\\/g, '') : null;
}

function canonicalUrl(url) {
  const cleaned = cleanUrl(url);
  if (!cleaned) return null;
  try {
    const parsed = new URL(cleaned);
    parsed.searchParams.delete('snr');
    return parsed.toString().replace(/\/$/, '');
  } catch (_) {
    return cleaned.replace(/\/$/, '');
  }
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
      url: canonicalUrl(href) || `https://store.steampowered.com/app/${appId}`,
      image,
      platforms,
      contentKind: 'game',
      sourceRank: offset + index,
      offers: [offer]
    }));
  }
  return items;
}

function sweepFile(cacheRoot, market) {
  return path.join(cacheRoot || 'cache', 'sweeps', `${market.replace(/[^a-z0-9]+/gi, '-')}.json`);
}

function sweepIsUsable(sweep, block) {
  if (!sweep || sweep.sortBy !== (block.config.sortBy || 'Name_ASC')) return false;
  const ageMs = Date.now() - new Date(sweep.startedAt || 0).getTime();
  return Number.isFinite(ageMs) && ageMs < 72 * 3600 * 1000;
}

function saveSweep(file, block, byId, total, nextStart, startedAt) {
  writeJsonAtomic(file, {
    schemaVersion: 1,
    market: block.market,
    source: block.source,
    sortBy: block.config.sortBy || 'Name_ASC',
    startedAt,
    updatedAt: nowIso(),
    total,
    nextStart,
    items: [...byId.values()]
  });
}

export async function collectSteam(block, { cacheRoot = 'cache', metrics: sharedMetrics = null } = {}) {
  const started = Date.now();
  const metrics = sharedMetrics || { requests: 0, bytes: 0 };
  const warnings = [];
  const count = 100;
  const delayMs = block.config.requestDelayMs ?? 1000;
  const maxDurationMs = block.config.maxDurationMs || Number.POSITIVE_INFINITY;
  const maxItems = block.config.maxItems || Number.POSITIVE_INFINITY;
  const sortBy = block.config.sortBy || 'Name_ASC';
  const file = sweepFile(cacheRoot, block.market);
  const cursor = block.cursor || null;
  const priorSweep = readJson(file, null);
  const canResume = cursor
    && Number.isFinite(cursor.nextStart)
    && cursor.nextStart > 0
    && cursor.sortBy === sortBy
    && sweepIsUsable(priorSweep, block);

  const byId = new Map((canResume ? priorSweep.items || [] : []).map((item) => [item.sourceId, item]));
  const sweepStartedAt = canResume ? priorSweep.startedAt : nowIso();
  let start = canResume ? cursor.nextStart : 0;
  let total = canResume ? (priorSweep.total || cursor.total || null) : null;
  let complete = false;
  let pages = 0;
  let stoppedEarly = false;
  let rateLimited = false;

  while (total === null || start < total) {
    if (metrics.requests >= block.budget.maxRequests) {
      warnings.push(`Stopped Steam collection at request budget ${block.budget.maxRequests}; sweep resumes at ${start}.`);
      stoppedEarly = true;
      break;
    }
    if (Date.now() - started >= maxDurationMs) {
      warnings.push(`Stopped Steam collection at duration budget ${maxDurationMs}ms; sweep resumes at ${start}.`);
      stoppedEarly = true;
      break;
    }
    if (byId.size >= maxItems) {
      warnings.push(`Stopped Steam collection at item cap ${maxItems}; sweep position ${start} is preserved but coverage is intentionally partial.`);
      stoppedEarly = true;
      break;
    }
    const params = new URLSearchParams({
      query: '',
      start: String(start),
      count: String(count),
      dynamic_data: '',
      sort_by: sortBy,
      category1: '998',
      specials: '1',
      snr: '1_7_7_7000_7',
      filter: 'specials',
      infinite: '1',
      cc: 'gb',
      l: 'en'
    });
    const url = `https://store.steampowered.com/search/results/?${params}`;
    let json;
    try {
      ({ json } = await fetchJson(url, { metrics, timeoutMs: 25000, retries: 0 }));
    } catch (error) {
      stoppedEarly = true;
      if (error.status === 429) rateLimited = true;
      const status = error.status ? `HTTP ${error.status}` : error.message;
      warnings.push(`Steam sweep stopped at ${start}: ${status}; ${byId.size} unique row(s) preserved for resumable partial coverage.`);
      if (!byId.size) throw error;
      break;
    }
    if (!json?.results_html) throw new Error('Steam search response missing results_html');
    total = json.total_count ?? total;
    pages += 1;
    const pageItems = parseSteamResults(json.results_html, start);
    if (!pageItems.length) {
      warnings.push(`Steam page starting at ${start} produced no discounted game rows; stopping sweep early.`);
      stoppedEarly = true;
      break;
    }
    for (const item of pageItems) byId.set(item.sourceId, item);
    start += count;
    saveSweep(file, block, byId, total, start, sweepStartedAt);
    if (start >= total) complete = true;
    if (!complete && delayMs) await sleep(delayMs);
  }

  const items = [...byId.values()];
  const nextCursor = complete ? null : {
    nextStart: start,
    total,
    sortBy,
    sweepStartedAt
  };
  if (!complete) warnings.push(`Steam coverage is partial: ${items.length} unique rows preserved from ${total || 'unknown'} reported game specials; next run resumes at ${start}.`);
  return {
    blockId: block.id,
    market: block.market,
    source: block.source,
    status: complete ? 'success' : 'partial',
    adapter: { name: 'steam-specials', version: ADAPTER_VERSIONS['steam-specials'], sortBy, resumableSweep: true },
    coverage: {
      mode: complete ? 'full' : 'partial-sweep',
      complete,
      expectedRows: total,
      fetchedRows: items.length,
      pagesFetched: pages,
      resumeStart: canResume ? cursor.nextStart : 0,
      nextStart: complete ? null : start,
      stoppedEarly
    },
    nextCursor,
    retryAfterMinutes: rateLimited ? 60 : 0,
    items,
    warnings,
    metrics: { ...metrics, durationMs: Date.now() - started }
  };
}
