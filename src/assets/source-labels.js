export const SOURCE_LABELS = {
  nintendo: 'Nintendo',
  playstation: 'PlayStation',
  xbox: 'Xbox',
  'google-play': 'Google Play',
  steam: 'Steam',
  gog: 'GOG',
  epic: 'Epic',
  itch: 'itch.io',
  'amazon-luna': 'Amazon Luna',
  'amazon-games': 'Amazon Games'
};

export const SHORT_SOURCE_LABELS = {
  nintendo: 'Nintendo',
  playstation: 'PS',
  xbox: 'Xbox',
  'google-play': 'Play',
  steam: 'Steam',
  gog: 'GOG',
  epic: 'Epic',
  itch: 'itch',
  'amazon-luna': 'Luna',
  'amazon-games': 'Amazon'
};

export function sourceLabel(source) {
  return SOURCE_LABELS[source] || String(source || '').replace(/-/g, ' ');
}

export function shortSourceLabel(source) {
  return SHORT_SOURCE_LABELS[source] || sourceLabel(source);
}
