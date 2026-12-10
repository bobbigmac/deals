const SETTINGS_KEY = 'deals-settings/v1';
const LIBRARY_KEY = 'deals-library/v1';

export function loadSettings() {
  try {
    return {
      sort: 'rank',
      minDiscount: 0,
      priceMin: null,
      priceMax: null,
      stores: null,
      lowestOnly: false,
      hideOwned: true,
      showIgnored: false,
      search: '',
      ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')
    };
  } catch (_) {
    return { sort: 'rank', minDiscount: 0, priceMin: null, priceMax: null, stores: null, lowestOnly: false, hideOwned: true, showIgnored: false, search: '' };
  }
}

export function saveSettings(settings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function emptyLibrary() {
  return {
    schema: 'bobdavies.deals/library/v1',
    generatedAt: new Date().toISOString(),
    items: [],
    preferences: []
  };
}

export function loadLibrary() {
  try {
    const parsed = JSON.parse(localStorage.getItem(LIBRARY_KEY) || 'null');
    if (!parsed || parsed.schema !== 'bobdavies.deals/library/v1') return emptyLibrary();
    return {
      ...emptyLibrary(),
      ...parsed,
      items: Array.isArray(parsed.items) ? parsed.items : [],
      preferences: Array.isArray(parsed.preferences) ? parsed.preferences : []
    };
  } catch (_) {
    return emptyLibrary();
  }
}

export function saveLibrary(library) {
  const next = {
    ...library,
    schema: 'bobdavies.deals/library/v1',
    generatedAt: new Date().toISOString()
  };
  localStorage.setItem(LIBRARY_KEY, JSON.stringify(next));
  return next;
}

export function clearLibrary() {
  localStorage.removeItem(LIBRARY_KEY);
}
