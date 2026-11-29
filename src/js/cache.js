// src/js/cache.js
// Persistenter Cache mit IndexedDB (viel mehr Platz als LocalStorage).
// Speichert OSM-Daten über Page-Reloads hinweg.

import { readLocalPreference, writeLocalPreference } from './local-preferences.js';

const CACHE_DURATION_KEY = 'ofm_cache_hours';
let pageCacheDuration = null;

export function getCacheDuration() {
  return pageCacheDuration ?? readLocalPreference(CACHE_DURATION_KEY);
}

export function setCacheDuration(value) {
  const saved = writeLocalPreference(CACHE_DURATION_KEY, value);
  // Bei blockiertem Speicher gilt die Wahl für die geöffnete Seite.
  pageCacheDuration = saved ? null : value;
  return saved;
}

const DB_NAME = 'OFM_DB';
const STORE_NAME = 'keyval';
const DB_VERSION = 2;
const CREATED_AT_INDEX = 'by_created_at';
const MAX_CACHE_ENTRIES = 500;
const PRUNE_AFTER_WRITES = 32;
const CACHE_ENTRY_VERSION = 2;
const DEFAULT_STALE_MULTIPLIER = 3;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
let writesSincePrune = 0;
let lastPrunedAt = Date.now();

/**
 * Cache-Einstellung "Aus" (0): nichts lesen, nichts schreiben.
 * Die Datenschutzerklärung sagt zu, dass der Cache abschaltbar ist.
 */
export function isCacheDisabled() {
  return getCacheDuration() === '0';
}

export function getCachePolicy(dataClass = 'default') {
  const raw = getCacheDuration();
  const hours = raw == null ? NaN : Number(raw);
  const userTtlMs = Number.isFinite(hours) ? hours * HOUR_MS : null;

  // Wenn der Benutzer den Cache explizit auf "Aus" (0) gestellt hat:
  if (userTtlMs === 0) {
    return { dataClass, version: CACHE_ENTRY_VERSION, ttlMs: 0, staleTtlMs: 0 };
  }

  let defaultPolicy;
  switch (dataClass) {
    case 'boundaries':
      defaultPolicy = { dataClass, version: CACHE_ENTRY_VERSION, ttlMs: 30 * DAY_MS, staleTtlMs: 120 * DAY_MS };
      break;
    case 'fire_stations':
      defaultPolicy = { dataClass, version: CACHE_ENTRY_VERSION, ttlMs: 14 * DAY_MS, staleTtlMs: 45 * DAY_MS };
      break;
    case 'aed':
      defaultPolicy = { dataClass, version: CACHE_ENTRY_VERSION, ttlMs: 2 * DAY_MS, staleTtlMs: 10 * DAY_MS };
      break;
    case 'hydrants_and_water_points':
      defaultPolicy = { dataClass, version: CACHE_ENTRY_VERSION, ttlMs: 3 * DAY_MS, staleTtlMs: 14 * DAY_MS };
      break;
    default:
      defaultPolicy = { dataClass, version: CACHE_ENTRY_VERSION, ttlMs: 7 * DAY_MS, staleTtlMs: 21 * DAY_MS };
      break;
  }

  if (userTtlMs != null && userTtlMs > 0) {
    // Bei individueller Benutzereinstellung orientieren sich POIs daran:
    const ttlMs = (dataClass === 'boundaries') ? Math.max(defaultPolicy.ttlMs, userTtlMs) : userTtlMs;
    const staleTtlMs = ttlMs * DEFAULT_STALE_MULTIPLIER;
    return { dataClass, version: CACHE_ENTRY_VERSION, ttlMs, staleTtlMs };
  }

  return defaultPolicy;
}

function normalizeCacheEntry(entry) {
  if (!entry) return null;

  const createdAt = entry.createdAt ?? entry.ts ?? 0;
  const data = entry.data;
  if (!createdAt || !data) return null;

  const ttlMs = Number(entry.ttlMs ?? 0) || null;
  const staleTtlMs = Number(entry.staleTtlMs ?? 0) || (ttlMs ? ttlMs * DEFAULT_STALE_MULTIPLIER : null);

  return {
    createdAt,
    data,
    dataClass: entry.dataClass || 'legacy',
    ttlMs,
    staleTtlMs,
    version: entry.version || 1
  };
}

function resolveTtlMs(entry, ttlOverrideMs = null) {
  return Number(ttlOverrideMs ?? entry?.ttlMs ?? 0) || 0;
}

export function isCacheFresh(entry, now = Date.now()) {
  if (!entry?.createdAt) return false;
  const ttlMs = resolveTtlMs(entry);
  if (!ttlMs) return false;
  return (now - entry.createdAt) <= ttlMs;
}

export function isCacheUsableStale(entry, now = Date.now()) {
  if (!entry?.createdAt) return false;
  const staleTtlMs = Number(entry.staleTtlMs ?? 0) || resolveTtlMs(entry) * DEFAULT_STALE_MULTIPLIER;
  if (!staleTtlMs) return false;
  return (now - entry.createdAt) <= staleTtlMs;
}

let dbPromise;

function openDB() {
  if (dbPromise) return dbPromise;

  const pending = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('IndexedDB wird durch eine andere Verbindung blockiert'));
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME).createIndex(CREATED_AT_INDEX, 'createdAt');
        return;
      }
      const store = req.transaction.objectStore(STORE_NAME);
      store.createIndex(CREATED_AT_INDEX, 'createdAt');
      // Alte Datensätze mit ts erhalten ihren ursprünglichen Zeitstempel im neuen Index.
      const legacy = store.openCursor();
      legacy.onsuccess = () => {
        const cursor = legacy.result;
        if (!cursor) return;
        const record = cursor.value;
        if (!Number.isFinite(record?.createdAt)) {
          if (Number.isFinite(record?.ts)) cursor.update({ ...record, createdAt: record.ts });
          else cursor.delete();
        }
        cursor.continue();
      };
    };
    req.onsuccess = () => {
      const db = req.result;
      if (dbPromise !== pending) {
        db.close();
        return;
      }
      const forgetConnection = () => {
        if (dbPromise === pending) dbPromise = undefined;
      };
      db.onclose = forgetConnection;
      db.onversionchange = () => {
        forgetConnection();
        db.close();
      };
      resolve(db);
    };
  });
  dbPromise = pending;
  pending.catch(() => {
    if (dbPromise === pending) dbPromise = undefined;
  });
  return pending;
}

// Ein erfolgreicher Request kann beim Commit der Transaktion noch scheitern.
async function cacheRequest(mode, operation, checkEnabled = false) {
  const db = await openDB();
  if (checkEnabled && isCacheDisabled()) return undefined;
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, mode);
    const request = operation(tx.objectStore(STORE_NAME));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = (event) => reject(event.target.error || tx.error || new Error('Fehler in der IndexedDB-Transaktion'));
    tx.onabort = () => reject(tx.error || new DOMException('IndexedDB-Transaktion abgebrochen', 'AbortError'));
  });
}

/**
 * Liest Daten aus dem Cache.
 * @param {string} key 
 * @param {number} maxAgeMs 
 * @returns {Promise<object|null>}
 */
export async function getCache(key, maxAgeMs) {
  console.log('[Cache] getCache', key);
  try {
    const entry = await getCacheEntry(key);
    if (!entry) return null;

    const age = Date.now() - entry.createdAt;
    console.log('[Cache] Found entry, age:', Math.round(age / 1000), 'sec, maxAge:', Math.round(maxAgeMs / 1000), 'sec');
    if (maxAgeMs && age > maxAgeMs) {
      console.log('[Cache] Entry EXPIRED, deleting');
      deleteCacheEntry(key).catch(console.warn);
      return null;
    }

    console.log('[Cache] Returning cached data');
    return entry.data;
  } catch (e) {
    console.warn('[Cache] Read error', e);
    return null;
  }
}

export async function getCacheEntry(key) {
  if (isCacheDisabled()) return null;
  try {
    const entry = await cacheRequest('readonly', (store) => store.get(key), true);
    const normalized = normalizeCacheEntry(entry);
    if (normalized && normalized.version !== CACHE_ENTRY_VERSION) {
      deleteCacheEntry(key).catch(console.warn);
      return null;
    }
    return normalized;
  } catch (e) {
    console.warn('[Cache] Entry read error', e);
    return null;
  }
}

export async function deleteCacheEntry(key) {
  try {
    await cacheRequest('readwrite', (store) => store.delete(key));
  } catch { /* ignore */ }
}

function pruneCacheAfterWrite() {
  const now = Date.now();
  if (++writesSincePrune < PRUNE_AFTER_WRITES && now - lastPrunedAt < HOUR_MS) return;
  writesSincePrune = 0;
  lastPrunedAt = now;

  // Zählen, prüfen und löschen in einer Transaktion, damit andere Tabs keine neueren Einträge verlieren.
  void cacheRequest('readwrite', (store) => {
    const count = store.count();
    count.onsuccess = () => {
      let remaining = count.result;
      const byAge = store.index(CREATED_AT_INDEX);
      const entries = byAge.openCursor();
      entries.onsuccess = () => {
        const cursor = entries.result;
        if (!cursor) {
          if (remaining <= MAX_CACHE_ENTRIES) return;
          const oldest = byAge.openCursor();
          oldest.onsuccess = () => {
            const entry = oldest.result;
            if (!entry || remaining <= MAX_CACHE_ENTRIES) return;
            entry.delete();
            remaining--;
            entry.continue();
          };
          return;
        }
        const entry = normalizeCacheEntry(cursor.value);
        const retentionMs = entry?.staleTtlMs ?? getCachePolicy(entry?.dataClass).staleTtlMs;
        if (!entry || entry.version !== CACHE_ENTRY_VERSION || now - entry.createdAt > retentionMs) {
          cursor.delete();
          remaining--;
        }
        cursor.continue();
      };
    };
    return count;
  }, true).catch((error) => console.warn('[Cache] Prune error', error));
}

/**
 * Schreibt Daten in den Cache.
 * @param {string} key 
 * @param {object} data 
 */
export async function setCache(key, data, meta = {}) {
  console.log('[Cache] setCache', key, data?.elements?.length);
  if (isCacheDisabled()) return;
  try {
    const policy = meta?.dataClass ? getCachePolicy(meta.dataClass) : {};
    const entry = {
      createdAt: Date.now(),
      ttlMs: Number(meta.ttlMs ?? policy.ttlMs ?? 0) || null,
      staleTtlMs: Number(meta.staleTtlMs ?? policy.staleTtlMs ?? 0) || null,
      dataClass: meta.dataClass ?? policy.dataClass ?? 'default',
      version: meta.version ?? policy.version ?? CACHE_ENTRY_VERSION,
      data: data
    };

    const writtenKey = await cacheRequest('readwrite', (store) => store.put(entry, key), true);
    if (writtenKey !== undefined) pruneCacheAfterWrite();
  } catch (e) {
    console.warn('[Cache] Write error', e);
  }
}

/**
 * Löscht alle Cache-Einträge (z.B. bei Versionswechsel)
 */
export async function clearCache() {
  try {
    await cacheRequest('readwrite', (store) => store.clear());

    // Auch alten LocalStorage aufräumen, falls verfügbar.
    try {
      Object.keys(localStorage).forEach(k => {
        if (k.startsWith('OFM_CACHE')) localStorage.removeItem(k);
      });
    } catch { /* IndexedDB wurde unabhängig davon geleert. */ }
  } catch (e) {
    console.error('[Cache] Clear error', e);
  }
}
