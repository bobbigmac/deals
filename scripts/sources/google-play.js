import { decodeEntities, parseDiscountPercent, stripTags } from '../cache/io.js';
import { fetchText } from './http.js';
import { isDiscountedOffer, makeItem, makeOffer, makePrice } from './normalize.js';

const COLLECTION_URL = 'https://play.google.com/store/apps/collection/promotion_3002a18_gamesonsale?hl=en_GB&gl=GB';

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

export async function collectGooglePlay(block, context = {}) {
  const started = Date.now();
  const metrics = context.metrics || { requests: 0, bytes: 0 };
  const { text } = await fetchText(COLLECTION_URL, { metrics, timeoutMs: 25000, retries: 1 });
  const items = parseGooglePlayCollection(text);
  if (!items.length) throw new Error('Google Play collection contained no parseable sale cards');
  const warnings = [
    `Google Play collection exposes ${items.length} curated cards; this is complete for that collection but not complete Play Store sale coverage.`
  ];
  return {
    blockId: block.id,
    market: block.market,
    source: block.source,
    status: 'success',
    adapter: { name: 'google-play-collection', version: 1, collection: 'promotion_3002a18_gamesonsale' },
    coverage: {
      mode: 'collection',
      scope: 'promotion_3002a18_gamesonsale',
      complete: true,
      expectedRows: items.length,
      fetchedRows: items.length,
      pagesFetched: 1
    },
    items,
    warnings,
    metrics: { ...metrics, durationMs: Date.now() - started }
  };
}
