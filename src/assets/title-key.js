export function titleKey(title) {
  return String(title || '')
    .replace(/[™®©]/g, '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

const PLATFORM_SUFFIXES = [
  'game preview',
  'windows pc',
  'windows',
  'pc',
  'xbox series x s',
  'xbox one',
  'ps4 and ps5',
  'ps4',
  'ps5',
  'playstation 4',
  'playstation 5',
  'nintendo switch',
  'switch'
];

const EDITION_SUFFIXES = [
  'game of the year edition',
  'goty edition',
  'standard edition',
  'deluxe edition',
  'premium edition',
  'definitive edition',
  'complete edition',
  'ultimate edition',
  'special edition',
  'anniversary edition',
  'gold edition',
  'platinum edition',
  'enhanced edition',
  'console edition',
  'deluxe',
  'ultimate',
  'complete',
  'enhanced'
];

function stripSuffix(key, suffixes) {
  for (const suffix of suffixes) {
    if (key.endsWith(` ${suffix}`)) return key.slice(0, -suffix.length).trim();
  }
  return key;
}

// Ownership matching uses a deliberately small packaging normaliser: exact
// platform labels and common edition suffixes are treated as storefront
// packaging for the same game. It does not strip subtitles, remaster/remake
// markers, sequel numbers, bundle names or DLC/pass wording; those cases stay
// exact-only unless the operator supplies an explicit alias.
export function ownershipTitleKeyFromKey(key) {
  let normalized = String(key || '');
  for (let index = 0; index < 4; index += 1) {
    const next = stripSuffix(stripSuffix(normalized, PLATFORM_SUFFIXES), EDITION_SUFFIXES);
    if (next === normalized) return normalized;
    normalized = next;
  }
  return normalized;
}

export function ownershipTitleKey(title) {
  return ownershipTitleKeyFromKey(titleKey(title));
}
