const SETTINGS_KEY = 'deals-settings/v1';
const LIBRARY_VIEW_SETTINGS_KEY = 'deals-library-view-settings/v1';
const LEGACY_LIBRARY_KEY = 'deals-library/v1';
const DB_NAME = 'bobdavies-deals';
const DB_STORE = 'client-data';
const LIBRARY_IDB_KEY = 'library/v1';

let libraryMemory = null;
let dbPromise = null;
let writeQueue = Promise.resolve();
let persistence = {
  backend: 'uninitialised',
  migratedFromLocalStorage: false,
  lastWriteAt: null,
  lastError: null,
  lastWriteBytes: 0
};

function localStore() {
  try {
    return globalThis.localStorage || null;
  } catch (_) {
    return null;
  }
}

function byteLength(value) {
  return new Blob([value]).size;
}

export function loadSettings() {
  try {
    return {
      sort: 'rank',
      minDiscount: 0,
      priceMin: null,
      priceMax: null,
      stores: null,
      lowestOnly: false,
      hideDlc: true,
      hideOwned: true,
      showIgnored: false,
      search: '',
      ...JSON.parse(localStore()?.getItem(SETTINGS_KEY) || '{}')
    };
  } catch (_) {
    return { sort: 'rank', minDiscount: 0, priceMin: null, priceMax: null, stores: null, lowestOnly: false, hideDlc: true, hideOwned: true, showIgnored: false, search: '' };
  }
}

export function saveSettings(settings) {
  localStore()?.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function loadLibraryViewSettings() {
  const defaults = { search: '', stores: null, sort: 'acquired' };
  try {
    return { ...defaults, ...JSON.parse(localStore()?.getItem(LIBRARY_VIEW_SETTINGS_KEY) || '{}') };
  } catch (_) {
    return defaults;
  }
}

export function saveLibraryViewSettings(settings) {
  localStore()?.setItem(LIBRARY_VIEW_SETTINGS_KEY, JSON.stringify(settings));
}

export function emptyLibrary() {
  return {
    schema: 'bobdavies.deals/library/v1',
    generatedAt: new Date().toISOString(),
    items: [],
    preferences: []
  };
}

function normalizeLibrary(parsed) {
  if (!parsed || parsed.schema !== 'bobdavies.deals/library/v1') return null;
  return {
    ...emptyLibrary(),
    ...parsed,
    items: Array.isArray(parsed.items) ? parsed.items : [],
    preferences: Array.isArray(parsed.preferences) ? parsed.preferences : []
  };
}

function loadLegacyLibrary() {
  try {
    return normalizeLibrary(JSON.parse(localStore()?.getItem(LEGACY_LIBRARY_KEY) || 'null'));
  } catch (_) {
    return null;
  }
}

function openDatabase() {
  if (!globalThis.indexedDB) return Promise.resolve(null);
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = globalThis.indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(DB_STORE)) request.result.createObjectStore(DB_STORE);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Unable to open IndexedDB'));
      request.onblocked = () => reject(new Error('IndexedDB open blocked'));
    });
  }
  return dbPromise;
}

function idbGet(db, key) {
  return new Promise((resolve, reject) => {
    const request = db.transaction(DB_STORE, 'readonly').objectStore(DB_STORE).get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB read failed'));
  });
}

function idbPut(db, key, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, 'readwrite');
    tx.objectStore(DB_STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB write failed'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB write aborted'));
  });
}

function idbDelete(db, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, 'readwrite');
    tx.objectStore(DB_STORE).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB delete failed'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB delete aborted'));
  });
}

function enqueueWrite(operation) {
  writeQueue = writeQueue
    .catch(() => null)
    .then(operation)
    .then(() => {
      persistence.lastWriteAt = new Date().toISOString();
      persistence.lastError = null;
    })
    .catch((error) => {
      persistence.lastError = error?.message || String(error);
    });
  return writeQueue;
}

export async function initLibraryStore() {
  if (libraryMemory) return libraryMemory;
  const legacy = loadLegacyLibrary();
  try {
    const db = await openDatabase();
    if (!db) throw new Error('IndexedDB unavailable');
    const stored = normalizeLibrary(await idbGet(db, LIBRARY_IDB_KEY));
    libraryMemory = stored || legacy || emptyLibrary();
    persistence.backend = 'indexeddb';
    if (!stored && legacy) {
      persistence.migratedFromLocalStorage = true;
      enqueueWrite(async () => {
        await idbPut(db, LIBRARY_IDB_KEY, libraryMemory);
        localStore()?.removeItem(LEGACY_LIBRARY_KEY);
      });
    }
  } catch (error) {
    libraryMemory = legacy || emptyLibrary();
    persistence.backend = localStore() ? 'localstorage-fallback' : 'memory-only';
    persistence.lastError = error?.message || String(error);
  }
  return libraryMemory;
}

export function loadLibrary() {
  if (libraryMemory) return libraryMemory;
  libraryMemory = loadLegacyLibrary() || emptyLibrary();
  return libraryMemory;
}

export function saveLibrary(library) {
  const next = {
    ...library,
    schema: 'bobdavies.deals/library/v1',
    generatedAt: new Date().toISOString()
  };
  libraryMemory = next;
  const serialized = JSON.stringify(next);
  persistence.lastWriteBytes = byteLength(serialized);
  if (persistence.backend === 'indexeddb' || globalThis.indexedDB) {
    enqueueWrite(async () => {
      const db = await openDatabase();
      if (!db) throw new Error('IndexedDB unavailable');
      await idbPut(db, LIBRARY_IDB_KEY, next);
    });
  } else if (localStore()) {
    try {
      localStore().setItem(LEGACY_LIBRARY_KEY, serialized);
      persistence.backend = 'localstorage-fallback';
      persistence.lastWriteAt = new Date().toISOString();
      persistence.lastError = null;
    } catch (error) {
      persistence.lastError = error?.message || String(error);
    }
  }
  return next;
}

export function clearLibrary() {
  libraryMemory = emptyLibrary();
  persistence.lastWriteBytes = 0;
  localStore()?.removeItem(LEGACY_LIBRARY_KEY);
  if (persistence.backend === 'indexeddb' || globalThis.indexedDB) {
    enqueueWrite(async () => {
      const db = await openDatabase();
      if (!db) throw new Error('IndexedDB unavailable');
      await idbDelete(db, LIBRARY_IDB_KEY);
    });
  }
}

export function flushLibraryStore() {
  return writeQueue;
}

export function libraryPersistenceInfo() {
  const library = loadLibrary();
  const serialized = JSON.stringify(library);
  const storage = localStore();
  let localStorageBytes = 0;
  let localStorageKeys = 0;
  if (storage) {
    try {
      localStorageKeys = storage.length;
      for (let index = 0; index < storage.length; index += 1) {
        const key = storage.key(index);
        localStorageBytes += byteLength(String(key)) + byteLength(storage.getItem(key) || '');
      }
    } catch (_) {}
  }
  return {
    ...persistence,
    schema: library.schema,
    generatedAt: library.generatedAt,
    serializedBytes: byteLength(serialized),
    itemBytes: byteLength(JSON.stringify(library.items || [])),
    preferenceBytes: byteLength(JSON.stringify(library.preferences || [])),
    localStorageKeys,
    localStorageBytes,
    legacyLocalStorageKeyPresent: storage?.getItem(LEGACY_LIBRARY_KEY) != null
  };
}

export function settingsPersistenceInfo() {
  const serialized = localStore()?.getItem(SETTINGS_KEY) || '';
  return {
    key: SETTINGS_KEY,
    bytes: serialized ? byteLength(serialized) : 0
  };
}
