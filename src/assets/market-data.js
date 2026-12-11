import { buildCrossStorePriceIndex } from './cross-store.js';

const DATA_BASE = new URL('../data/', import.meta.url);
let dataPromise = null;

export async function fetchDataJson(file, options = {}) {
  const response = await fetch(new URL(file, DATA_BASE), options);
  if (!response.ok) throw new Error(`Unable to load ${file}: HTTP ${response.status}`);
  return response.json();
}

export async function loadDealData() {
  if (dataPromise) return dataPromise;
  dataPromise = (async () => {
    const manifest = await fetchDataJson('manifest.json', { cache: 'no-cache' });
    const payloads = await Promise.all(manifest.markets.map((market) => fetchDataJson(market.file.replace(/^data\//, ''))));
    const items = payloads.flatMap((payload) => payload.items || []);
    const itemByKey = new Map(items.map((item) => [item.key, item]));
    const sourceOrder = new Map(manifest.markets.map((market, index) => [market.source, index]));
    const crossStorePriceIndex = buildCrossStorePriceIndex(items);
    window.dealsDataItems = items;
    return { manifest, items, itemByKey, sourceOrder, crossStorePriceIndex };
  })();
  return dataPromise;
}
