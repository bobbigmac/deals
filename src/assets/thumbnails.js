import { ownershipTitleKey, titleKey } from './title-key.js';

const DATA_BASE = new URL('../data/', import.meta.url);
let digestPromise = null;
let thumbnailIndex = null;

async function fetchJson(url, options = {}) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`Unable to load ${url}: HTTP ${response.status}`);
  return response.json();
}

export function buildThumbnailIndex(payload) {
  const urls = (payload.urls || []).map(([prefixIndex, suffix]) => `${prefixIndex >= 0 ? payload.prefixes[prefixIndex] : ''}${suffix}`);
  const byExactId = new Map();
  const byTitle = new Map();
  for (const [sourceIndex, id, key, urlIndex] of payload.entries || []) {
    const row = {
      source: payload.sources[sourceIndex],
      id: String(id),
      titleKey: key,
      image: urls[urlIndex]
    };
    byExactId.set(`${row.source}:${row.id.toLowerCase()}`, row);
    if (!row.titleKey) continue;
    if (!byTitle.has(row.titleKey)) byTitle.set(row.titleKey, []);
    byTitle.get(row.titleKey).push(row);
  }
  return { payload, byExactId, byTitle };
}

export async function loadThumbnailIndex() {
  if (digestPromise) return digestPromise;
  digestPromise = (async () => {
    const manifest = await fetchJson(new URL('manifest.json', DATA_BASE), { cache: 'no-cache' });
    const file = manifest.thumbnails?.file;
    if (!file) throw new Error('Data manifest does not include a thumbnail digest');
    const payload = await fetchJson(new URL(file.replace(/^data\//, ''), DATA_BASE));
    thumbnailIndex = buildThumbnailIndex(payload);
    return thumbnailIndex;
  })();
  return digestPromise;
}

export function getThumbnailIndex() {
  return thumbnailIndex;
}

function entryTitleKeys(entry) {
  const titles = [entry.title, entry.catalogTitle, ...(Array.isArray(entry.aliases) ? entry.aliases : [])];
  return [...new Set(titles.flatMap((title) => {
    const exact = titleKey(title);
    return [exact, ownershipTitleKey(title)];
  }).filter(Boolean))];
}

export function resolveThumbnail(entry, index = thumbnailIndex) {
  if (!index) return {};
  if (entry.store && entry.id) {
    const exact = index.byExactId.get(`${entry.store}:${String(entry.id).toLowerCase()}`);
    if (exact) return { image: exact.image, imageSource: exact.source };
  }
  for (const key of entryTitleKeys(entry)) {
    const candidates = index.byTitle.get(key) || [];
    if (!candidates.length) continue;
    const sameStore = candidates.find((candidate) => candidate.source === entry.store);
    const chosen = sameStore || candidates[0];
    return { image: chosen.image, imageSource: chosen.source };
  }
  return {};
}
