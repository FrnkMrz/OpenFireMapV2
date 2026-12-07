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
  MAX_FETCH_RADIUS_M,
  MAX_PHOTOS_SHOWN
} from '../core/constants.js';
import { bboxIntersects, bearingDeg, cellKey, cellsInRadius, distanceM, isValidLatLon } from '../core/geo.js';

export { KINDS, DEFAULT_MATCH_RADIUS_M, DEFAULT_FETCH_RADIUS_M, MAX_PHOTOS_SHOWN };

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
   * @param {Array<{name:string,url:string,bbox?:BBox|null,test?:boolean}>} [options.publishers]  statt Registry
   *   (bbox ist freiwillig: ohne bbox wird das Manifest immer geladen, das Gebiet steht dann dort)
   * @param {boolean} [options.includeTest=false]  Testverzeichnisse einbeziehen
   * @param {typeof fetch} [options.fetch]
   */
  constructor({ registryUrl, publishers, includeTest = false, fetch: fetchImpl } = {}) {
    if (!registryUrl && !publishers) throw new Error('registryUrl oder publishers angeben');
    this.registryUrl = registryUrl ?? null;
    this.publishers = publishers ? publishers.map((p) => ({ ...p, url: withSlash(p.url), bbox: p.bbox ?? null })) : null;
    this.includeTest = includeTest;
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
    this.publishers = json.publishers
      .filter((p) => p && typeof p.url === 'string' && p.url.startsWith('https://') && (p.bbox === undefined || isBbox(p.bbox)))
      .map((p) => ({ name: String(p.name ?? ''), url: withSlash(p.url), bbox: p.bbox ?? null, test: p.test === true }));
    return this.publishers;
  }

  /**
   * Lädt die Manifeste aller Verzeichnisse, deren Gebiet den Kartenausschnitt berührt.
   * @param {BBox} bounds
   */
  async loadManifestsFor(bounds, signal) {
    const publishers = await this.loadRegistry(signal);
    const relevant = publishers.filter((p) => (this.includeTest || !p.test) && (!p.bbox || bboxIntersects(p.bbox, bounds)));
    await Promise.all(relevant.map((p) => this.#loadManifest(p, signal)));
  }

  #loadManifest(p, signal) {
    const known = this.manifests.get(p.url);
    if (known?.status === 'ok' || known?.status === 'error') return known.promise;
    if (known?.status === 'loading') return known.promise;
    const entry = { status: 'loading' };
    entry.promise = this.#getJson(new URL('manifest.json', p.url).href, signal)
      .then((json) => {
        const manifest = parseManifest(json);
        if (manifest.test && !this.includeTest) throw new Error('Testverzeichnis');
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
      const base = new URL(`z${CELL_ZOOM}/${key}/`, m.baseUrl);
      results.push({
        id: p.id,
        kind: p.kind,
        lat: p.lat,
        lon: p.lon,
        accuracyM: Number.isFinite(p.accuracy) ? p.accuracy : null,
        photoBearingDeg: Number.isFinite(p.bearing) ? p.bearing : null,
        date: typeof p.date === 'string' ? p.date : null,
        width: p.w,
        height: p.h,
        distanceM: Math.round(d * 10) / 10,
        directionDeg: d < 0.5 ? null : Math.round(bearingDeg(lat, lon, p.lat, p.lon)),
        thumbUrl: new URL(`${p.id}.thumb.webp`, base).href,
        imageUrl: new URL(`${p.id}.jpg`, base).href,
        publisher: m.publisher,
        license: m.license,
        licenseUrl: m.licenseUrl,
        contact: m.contact
      });
    }
    const byDistance = (a, b) => a.distanceM - b.distanceM || a.id.localeCompare(b.id);
    results.sort(order === 'newest' ? (a, b) => (b.date ?? '').localeCompare(a.date ?? '') || byDistance(a, b) : byDistance);
    return Number.isInteger(limit) && limit >= 0 ? results.slice(0, limit) : results;
  }

  #loadCell(m, key, signal) {
    const cacheKey = `${m.baseUrl}${key}`;
    if (!this.cellIndexes.has(cacheKey)) {
      const promise = this.#getJson(new URL(`z${CELL_ZOOM}/${key}/index.json`, m.baseUrl).href, signal)
        .then((json) => parseCellIndex(json, key))
        .catch((error) => {
          this.cellIndexes.delete(cacheKey);
          if (error?.name !== 'AbortError') this.errors.push({ url: m.baseUrl, cell: key, message: error.message });
          return [];
        });
      this.cellIndexes.set(cacheKey, promise);
    }
    return this.cellIndexes.get(cacheKey);
  }
}

/** Richtung in Grad → Himmelsrichtung (deutsch, 8 Sektoren). */
export function compassLabelDe(deg) {
  if (!Number.isFinite(deg)) return '';
  const labels = ['nördlich', 'nordöstlich', 'östlich', 'südöstlich', 'südlich', 'südwestlich', 'westlich', 'nordwestlich'];
  return labels[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}
