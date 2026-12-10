import { titleKey } from './title-key.js';

function priceMinor(item) {
  return Number.isFinite(item?.price?.current) ? item.price.current : null;
}

function cheaperItem(existing, incoming) {
  if (!existing) return incoming;
  const existingPrice = priceMinor(existing);
  const incomingPrice = priceMinor(incoming);
  if (!Number.isFinite(existingPrice)) return incoming;
  if (!Number.isFinite(incomingPrice)) return existing;
  return incomingPrice < existingPrice ? incoming : existing;
}

export function buildCrossStorePriceIndex(items) {
  const titleGroups = new Map();
  for (const item of items || []) {
    const key = item.titleKey || titleKey(item.title);
    if (!key || !item.source || !Number.isFinite(priceMinor(item))) continue;
    if (!titleGroups.has(key)) titleGroups.set(key, new Map());
    const bySource = titleGroups.get(key);
    bySource.set(item.source, cheaperItem(bySource.get(item.source), item));
  }

  const index = new Map();
  for (const bySource of titleGroups.values()) {
    if (bySource.size < 2) continue;
    const rows = [...bySource.values()]
      .map((item) => ({
        key: item.key,
        source: item.source,
        title: item.title,
        url: item.url,
        current: item.price.current,
        currency: item.price.currency || 'GBP'
      }))
      .sort((a, b) => a.current - b.current || a.source.localeCompare(b.source));
    if (new Set(rows.map((row) => row.currency)).size !== 1) continue;
    const lowest = rows[0].current;
    for (const row of rows) row.isLowest = row.current === lowest;
    for (const row of rows) index.set(row.key, rows);
  }
  return index;
}
