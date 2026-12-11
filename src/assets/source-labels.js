export const SOURCE_LABELS = {
  nintendo: 'Nintendo',
  playstation: 'PlayStation',
  xbox: 'Xbox',
  'google-play': 'Google Play',
  steam: 'Steam',
  gog: 'GOG',
  epic: 'Epic'
};

export const SHORT_SOURCE_LABELS = {
  nintendo: 'Nintendo',
  playstation: 'PS',
  xbox: 'Xbox',
  'google-play': 'Play',
  steam: 'Steam',
  gog: 'GOG',
  epic: 'Epic'
};

export function sourceLabel(source) {
  return SOURCE_LABELS[source] || String(source || '').replace(/-/g, ' ');
}

export function shortSourceLabel(source) {
  return SHORT_SOURCE_LABELS[source] || sourceLabel(source);
}
