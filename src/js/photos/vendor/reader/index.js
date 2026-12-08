/**
 * Reader: findet Fotos in der Nähe einer Position (Browser und Node, keine Abhängigkeiten).
 *
 * Datenschutz:
 *  - Die Position (Suchpunkt) wird nie übertragen. Abgerufen werden nur Manifeste und feste ~100-m-Zellen.
 *  - Es werden nur Zellen abgefragt, in denen laut Manifest Fotos liegen.
 *  - Abrufe ohne Cookies und ohne Referrer.
 */
import {
  CELL_ZOOM,
  DEFAULT_FETCH_RADIUS_M,
  DEFAULT_MATCH_RADIUS_M,
  FORMAT,
  KINDS,
  MAX_BOUNDS_CELLS,
  MAX_FETCH_RADIUS_M,
  MAX_PHOTOS_SHOWN
} from '../core/constants.js';
import { bboxIntersects, bearingDeg, cellBounds, cellKey, cellsInRadius, distanceM, isValidLatLon, parseCellKey } from '../core/geo.js';

export { KINDS, DEFAULT_MATCH_RADIUS_M, DEFAULT_FETCH_RADIUS_M, MAX_BOUNDS_CELLS, MAX_PHOTOS_SHOWN };

/** Gleichzeitige Zellabrufe in photosInBounds(). */
const BOUNDS_CONCURRENCY = 6;

/** photosInBounds(): Der Ausschnitt berührt mehr Fotozellen als erlaubt; nichts wurde abgerufen. */
export class TooManyCellsError extends Error {
  constructor(cells, max) {
    super(`Zu viele Fotozellen im Ausschnitt: ${cells} (höchstens ${max})`);
    this.name = 'TooManyCellsError';
    this.cells = cells;
    this.max = max;
  }
}

const REGISTRY_FORMAT = 'open-object-photos-registry/1';
const ID_RE = /^[0-9a-f]{16}$/;
const CELL_RE = /^\d+\/\d+$/;

/** @typedef {[number, number, number, number]} BBox  [west, süd, ost, nord] */

function isBbox(b) {
  return Array.isArray(b) && b.length === 4 && b.every(Number.isFinite) && b[0] <= b[2] && b[1] <= b[3];
}

function withSlash(url) {
  return url.endsWith('/') ? url : `${url}/`;
}

/** Prüft ein Manifest; wirft bei Fehlern. */
export function parseManifest(json) {
  if (!json || json.format !== FORMAT) throw new Error(`Unbekanntes Format: ${json?.format}`);
  if (json.zoom !== CELL_ZOOM) throw new Error(`Unerwartete Zoomstufe: ${json.zoom}`);
  if (!json.cells || typeof json.cells !== 'object') throw new Error('Manifest: cells fehlt');
  const empty = Object.keys(json.cells).length === 0;
  if (!(empty && json.bbox === undefined) && !isBbox(json.bbox)) throw new Error('Manifest: bbox ungültig');
  for (const t of ['publisher', 'contact', 'license']) {
    if (typeof json[t] !== 'string' || !json[t]) throw new Error(`Manifest: ${t} fehlt`);
  }
  const cells = new Map();
  for (const [key, counts] of Object.entries(json.cells)) {
    if (!CELL_RE.test(key) || !counts || typeof counts !== 'object') continue;
    const clean = {};
    for (const k of KINDS) if (Number.isInteger(counts[k]) && counts[k] > 0) clean[k] = counts[k];
    if (Object.keys(clean).length) cells.set(key, clean);
  }
  return {
    publisher: json.publisher,
    contact: json.contact,
    license: json.license,
    licenseUrl: typeof json.licenseUrl === 'string' && json.licenseUrl.startsWith('https://') ? json.licenseUrl : null,
    test: json.test === true,
    bbox: json.bbox ?? null, // null = leeres Verzeichnis
    updated: json.updated,
    cells
  };
}

/** Prüft einen Zellindex; ungültige Einträge werden verworfen. */
export function parseCellIndex(json, expectedKey) {
  if (!json || json.cell !== expectedKey || !Array.isArray(json.photos)) throw new Error(`Zellindex ${expectedKey} ungültig`);
  return json.photos.filter(
    (p) =>
      p &&
      ID_RE.test(p.id) &&
      KINDS.includes(p.kind) &&
      isValidLatLon(p.lat, p.lon) &&
      Number.isInteger(p.w) &&
      Number.isInteger(p.h)
  );
}

export class PhotoReader {
  /**
   * @param {object} options
   * @param {string} [options.registryUrl]  URL von publishers.json
   * @param {Array<{name:string,url:string,bbox?:BBox|null,test?:boolean,sourceRepo?:string}>} [options.publishers]  statt Registry
   *   (bbox ist freiwillig: ohne bbox wird das Manifest immer geladen, das Gebiet steht dann dort)
   * @param {boolean} [options.includeTest=false]  Testverzeichnisse einbeziehen
   * @param {typeof fetch} [options.fetch]
   */
  constructor({ registryUrl, publishers, includeTest = false, sourceRepo, fetch: fetchImpl } = {}) {
    if (!registryUrl && !publishers) throw new Error('registryUrl oder publishers angeben');
    this.registryUrl = registryUrl ?? null;
    this.publishers = publishers ? publishers.map((p) => ({ ...p, url: withSlash(p.url), bbox: p.bbox ?? null, sourceRepo: p.sourceRepo?.toLowerCase() ?? null })) : null;
    this.includeTest = includeTest;
    this.sourceRepo = sourceRepo?.toLowerCase() ?? null;
    this.fetchImpl = fetchImpl ?? globalThis.fetch.bind(globalThis);
    /** @type {Map<string, {status:'loading'|'ok'|'error', promise?:Promise<any>, manifest?:any, error?:Error}>} */
    this.manifests = new Map();
    /** @type {Map<string, Promise<any[]>>} */
    this.cellIndexes = new Map();
    this.errors = [];
  }

  async #getJson(url, signal) {
    const res = await this.fetchImpl(url, { credentials: 'omit', referrerPolicy: 'no-referrer', mode: 'cors', signal });
    if (!res.ok) throw new Error(`HTTP ${res.status} für ${url}`);
    return res.json();
  }

  /**
   * Lädt die Registry (einmal). Das Gebiet (bbox) eines Eintrags ist nur ein Vorfilter und freiwillig:
   * Fehlt es, lädt der Reader das Manifest des Verzeichnisses bei der ersten Abfrage, egal wo (einmal je Sitzung).
   * Gebiete verschiedener Verzeichnisse dürfen sich überschneiden.
   */
  async loadRegistry(signal) {
    if (this.publishers) return this.publishers;
    const json = await this.#getJson(this.registryUrl, signal);
    if (json?.format !== REGISTRY_FORMAT || !Array.isArray(json.publishers)) throw new Error('Registry: unbekanntes Format');
    if (json.publishers.some((p) => p?.sourceRepo !== undefined && (typeof p.sourceRepo !== 'string' || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(p.sourceRepo)))) {
      throw new Error('Registry: sourceRepo ungültig');
    }
    this.publishers = json.publishers
      .filter((p) => p && typeof p.url === 'string' && p.url.startsWith('https://') && (p.bbox === undefined || isBbox(p.bbox)))
      .map((p) => ({ name: String(p.name ?? ''), url: withSlash(p.url), bbox: p.bbox ?? null, test: p.test === true, sourceRepo: p.sourceRepo?.toLowerCase() ?? null }));
    return this.publishers;
  }

  /**
   * Lädt die Manifeste aller Verzeichnisse, deren Gebiet den Kartenausschnitt berührt.
   * @param {BBox} bounds
   */
  async loadManifestsFor(bounds, signal) {
    const publishers = await this.loadRegistry(signal);
    await Promise.all(this.#relevantPublishers(publishers, bounds).map((p) => this.#loadManifest(p, signal)));
  }

  #relevantPublishers(publishers, bounds) {
    return publishers.filter((p) =>
      (this.includeTest || !p.test) &&
      (!p.bbox || bboxIntersects(p.bbox, bounds)) &&
      (!this.sourceRepo || p.sourceRepo === this.sourceRepo)
    );
  }

  #loadManifest(p, signal) {
    const known = this.manifests.get(p.url);
    if (known?.status === 'ok' || known?.status === 'error') return known.promise;
    if (known?.status === 'loading') return known.promise;
    const entry = { status: 'loading' };
    entry.promise = this.#getJson(new URL('manifest.json', p.url).href, signal)
      .then((json) => {
        const manifest = parseManifest(json);
        if (manifest.test && !this.includeTest) {
          entry.skipped = true; // gewollt übergangen, kein Ausfall
          throw new Error('Testverzeichnis');
        }
        entry.status = 'ok';
        entry.manifest = { ...manifest, baseUrl: p.url };
      })
      .catch((error) => {
        if (error?.name === 'AbortError') {
          this.manifests.delete(p.url); // später erneut versuchen
          return;
        }
        entry.status = 'error';
        entry.error = error;
        this.errors.push({ url: p.url, message: error.message });
      });
    this.manifests.set(p.url, entry);
    return entry.promise;
  }

  #loadedManifests() {
    return [...this.manifests.values()].filter((e) => e.status === 'ok').map((e) => e.manifest);
  }

  /**
   * Ohne Netzabruf: Könnte es Fotos dieser Art im Umkreis geben? (Grundlage: Manifest-Zellen,
   * die den Kreis berühren. Ob ein Foto wirklich im Umkreis liegt, klärt photosNear().)
   */
  hasPhotosNear({ lat, lon, kind, radiusM = DEFAULT_MATCH_RADIUS_M }) {
    if (!isValidLatLon(lat, lon)) return false;
    const keys = cellsInRadius(lat, lon, radiusM).map(cellKey);
    return this.#loadedManifests().some((m) => keys.some((k) => (kind ? m.cells.get(k)?.[kind] : m.cells.has(k))));
  }

  /**
   * Fotos im Umkreis eines Suchpunkts, aus allen geladenen Verzeichnissen zusammen.
   * Lädt dazu die Zellen im Abrufradius, die laut Manifest Fotos enthalten.
   * order 'distance' (Standard): nächstes zuerst. order 'newest': neuestes Aufnahmedatum zuerst (ohne Datum zuletzt),
   * bei gleichem Tag das nähere; so zum Anzeigen gedacht, mit limit = MAX_PHOTOS_SHOWN.
   * @param {{lat:number, lon:number, kind?:string, radiusM?:number, fetchRadiusM?:number, order?:'distance'|'newest', limit?:number, signal?:AbortSignal}} q
   */
  async photosNear({ lat, lon, kind, radiusM = DEFAULT_MATCH_RADIUS_M, fetchRadiusM = DEFAULT_FETCH_RADIUS_M, order = 'distance', limit, signal }) {
    if (!isValidLatLon(lat, lon)) throw new Error('Ungültige Position');
    if (kind !== undefined && !KINDS.includes(kind)) throw new Error(`Unbekannte Art: ${kind}`);
    const fetchRadius = Math.min(Math.max(fetchRadiusM, radiusM), MAX_FETCH_RADIUS_M);
    const keys = cellsInRadius(lat, lon, fetchRadius).map(cellKey);

    const jobs = [];
    for (const m of this.#loadedManifests()) {
      for (const key of keys) {
        if (!m.cells.has(key)) continue;
        jobs.push(this.#loadCell(m, key, signal).then((photos) => photos.map((p) => ({ p, m, key }))));
      }
    }
    const loaded = (await Promise.all(jobs)).flat();

    const results = [];
    for (const { p, m, key } of loaded) {
      if (kind && p.kind !== kind) continue;
      const d = distanceM(lat, lon, p.lat, p.lon);
      if (d > radiusM) continue;
      results.push(
        photoResult(p, m, key, {
          distanceM: Math.round(d * 10) / 10,
          directionDeg: d < 0.5 ? null : Math.round(bearingDeg(lat, lon, p.lat, p.lon))
        })
      );
    }
    const byDistance = (a, b) => a.distanceM - b.distanceM || a.id.localeCompare(b.id);
    results.sort(order === 'newest' ? (a, b) => (b.date ?? '').localeCompare(a.date ?? '') || byDistance(a, b) : byDistance);
    return Number.isInteger(limit) && limit >= 0 ? results.slice(0, limit) : results;
  }

  /**
   * Alle Fotos in einem Rechteck, aus allen geladenen Verzeichnissen zusammen (z. B. für eine Karte „Objekte ohne Foto“).
   * Lädt jede Zelle, die das Rechteck berührt und laut Manifest Fotos der gesuchten Arten enthält; höchstens
   * BOUNDS_CONCURRENCY gleichzeitig. Das Rechteck selbst wird nie übertragen, nur feste Zellen.
   *
   * Fotos liegen nach Zelle, nicht genau im Rechteck: Die Liste enthält auch Fotos knapp außerhalb (Zellrand).
   * failedCells nennt die Zellen, deren Index nicht geladen werden konnte (Schlüssel "x/y"); dort ist unbekannt,
   * ob Fotos liegen. failedPublishers nennt Verzeichnisse, deren Gebiet das Rechteck berührt, deren Manifest aber
   * fehlt (Fehler oder noch nicht geladen); in deren Gebiet ist gar nichts bekannt. Wer aus der Liste „kein Foto“
   * ableitet, muss beides ausnehmen.
   * Vorher loadManifestsFor() für das Rechteck aufrufen.
   *
   * @param {BBox} bounds  [west, süd, ost, nord]
   * @param {{kinds?:string[], maxCells?:number, signal?:AbortSignal}} [options]
   * @returns {Promise<{photos:object[], cells:string[], failedCells:string[], failedPublishers:{url:string, name:string, bbox:BBox|null}[]}>}
   * @throws {TooManyCellsError} mehr als maxCells Zellabrufe nötig (vor jedem Abruf)
   */
  async photosInBounds(bounds, { kinds = KINDS, maxCells = MAX_BOUNDS_CELLS, signal } = {}) {
    if (!isBbox(bounds)) throw new Error('Ungültiges Rechteck');
    for (const k of kinds) if (!KINDS.includes(k)) throw new Error(`Unbekannte Art: ${k}`);
    signal?.throwIfAborted();

    const jobs = [];
    for (const m of this.#loadedManifests()) {
      for (const [key, counts] of m.cells) {
        if (!kinds.some((k) => counts[k])) continue;
        const c = cellBounds(parseCellKey(key));
        if (bboxIntersects([c.west, c.south, c.east, c.north], bounds)) jobs.push({ m, key });
      }
    }
    if (jobs.length > maxCells) throw new TooManyCellsError(jobs.length, maxCells);

    const photos = [];
    const failed = new Set();
    let next = 0;
    const worker = async () => {
      while (next < jobs.length) {
        signal?.throwIfAborted();
        const { m, key } = jobs[next++];
        let list;
        try {
          // Die Zelle kann schon von einer anderen Abfrage geladen werden (ohne dieses signal): Abbruch selbst beachten
          list = await untilAborted(this.#cellIndex(m, key, signal), signal);
        } catch (error) {
          if (signal?.aborted) throw signal.reason ?? error;
          // Abbruch durch eine andere Abfrage, die dieselbe Zelle angestoßen hatte: einmal selbst laden
          try {
            if (error?.name !== 'AbortError') throw error;
            list = await untilAborted(this.#cellIndex(m, key, signal), signal);
          } catch (again) {
            if (signal?.aborted) throw signal.reason ?? again;
            failed.add(key);
            continue;
          }
        }
        for (const p of list) if (kinds.includes(p.kind)) photos.push(photoResult(p, m, key));
      }
    };
    await Promise.all(Array.from({ length: Math.min(BOUNDS_CONCURRENCY, jobs.length) }, worker));
    signal?.throwIfAborted();
    photos.sort((a, b) => a.id.localeCompare(b.id) || a.publisher.localeCompare(b.publisher));
    const failedPublishers = this.#relevantPublishers(this.publishers ?? [], bounds)
      .filter((p) => {
        const e = this.manifests.get(p.url);
        return e?.status !== 'ok' && !e?.skipped;
      })
      .map((p) => ({ url: p.url, name: p.name, bbox: p.bbox }));
    return { photos, cells: [...new Set(jobs.map((j) => j.key))].sort(), failedCells: [...failed].sort(), failedPublishers };
  }

  /** Zellindex aus dem Zwischenspeicher; ein Fehler wird geworfen (und nicht gespeichert). */
  #cellIndex(m, key, signal) {
    const cacheKey = `${m.baseUrl}${key}`;
    if (!this.cellIndexes.has(cacheKey)) {
      const promise = this.#getJson(new URL(`z${CELL_ZOOM}/${key}/index.json`, m.baseUrl).href, signal)
        .then((json) => parseCellIndex(json, key))
        .catch((error) => {
          this.cellIndexes.delete(cacheKey);
          if (error?.name !== 'AbortError') this.errors.push({ url: m.baseUrl, cell: key, message: error.message });
          throw error;
        });
      this.cellIndexes.set(cacheKey, promise);
    }
    return this.cellIndexes.get(cacheKey);
  }

  /** Wie #cellIndex, ein Fehler ergibt eine leere Zelle (photosNear: fehlende Zellen stören die Anzeige nicht). */
  #loadCell(m, key, signal) {
    return this.#cellIndex(m, key, signal).catch(() => []);
  }
}

/** Wartet auf promise, wirft aber sofort, sobald signal abbricht (auch wenn promise selbst weiterläuft). */
function untilAborted(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      }
    );
  });
}

/** Ein Foto, wie Apps es bekommen (Adressen, Herausgeber, Lizenz); extra z. B. Abstand und Richtung. */
function photoResult(p, m, key, extra = {}) {
  const base = new URL(`z${CELL_ZOOM}/${key}/`, m.baseUrl);
  return {
    id: p.id,
    kind: p.kind,
    lat: p.lat,
    lon: p.lon,
    accuracyM: Number.isFinite(p.accuracy) ? p.accuracy : null,
    photoBearingDeg: Number.isFinite(p.bearing) ? p.bearing : null,
    date: typeof p.date === 'string' ? p.date : null,
    width: p.w,
    height: p.h,
    ...extra,
    thumbUrl: new URL(`${p.id}.thumb.webp`, base).href,
    imageUrl: new URL(`${p.id}.jpg`, base).href,
    publisher: m.publisher,
    license: m.license,
    licenseUrl: m.licenseUrl,
    contact: m.contact
  };
}

/** Richtung in Grad → Himmelsrichtung (deutsch, 8 Sektoren). */
export function compassLabelDe(deg) {
  if (!Number.isFinite(deg)) return '';
  const labels = ['nördlich', 'nordöstlich', 'östlich', 'südöstlich', 'südlich', 'südwestlich', 'westlich', 'nordwestlich'];
  return labels[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}
