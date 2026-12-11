export const ADAPTER_VERSIONS = Object.freeze({
  'nintendo-solr': 1,
  'playstation-graphql': 1,
  'xbox-catalog': 2,
  'google-play-sales': 3,
  'steam-specials': 3
});

export function adapterVersionFor(name) {
  return ADAPTER_VERSIONS[name] ?? null;
}
