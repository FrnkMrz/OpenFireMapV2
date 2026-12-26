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
  GENERAL_KIND,
  isKind,
  KINDS,
  MAX_BOUNDS_CELLS,
  MAX_FETCH_RADIUS_M,
  MAX_PHOTOS_SHOWN,
  parseCustomKinds
} from '../core/constants.js';
import { bboxIntersects, bearingDeg, cellBounds, cellKey, cellsInRadius, distanceM, isValidLatLon, parseCellKey } from '../core/geo.js';

export { GENERAL_KIND, KINDS, DEFAULT_MATCH_RADIUS_M, DEFAULT_FETCH_RADIUS_M, MAX_BOUNDS_CELLS, MAX_PHOTOS_SHOWN };

/** Gleichzeitige Zellabrufe in photosInBounds(). */
const BOUNDS_CONCURRENCY = 6;
const SHARED_RETRIES = 5; // so oft lädt eine Abfrage selbst neu, wenn andere den gemeinsamen Abruf abbrechen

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

/**
 * Welche Arten sind gefragt? Ohne Angabe nur die Feuerwehr-Arten (KINDS), wie vor den freien Arten: Eine bestehende
 * App bekommt so nie ungefragt andere Fotos. 'all' = alle Arten, auch allgemeine und eigene.
 * @returns {(kind:string) => boolean}
 */
function kindFilter({ kind, kinds }) {
  if (kind !== undefined && kinds !== undefined) throw new Error('Nur kind oder kinds angeben');
  if (kinds === 'all') return () => true;
  const list = kind !== undefined ? [kind] : (kinds ?? KINDS);
  if (!Array.isArray(list)) throw new Error('kinds: Liste oder "all" erwartet');
  for (const k of list) if (!isKind(k)) throw new Error(`Unbekannte Art: ${k}`);
  return (k) => list.includes(k);
}

/** Suchradius einer Art: vom Herausgeber festgelegt, sonst der Standard. */
const radiusOf = (m, kind) => m.kinds[kind]?.radiusM ?? DEFAULT_MATCH_RADIUS_M;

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
  const cells = parseCounts(json.cells);
  // Zelle eines Objekts → Zellen der Kameras, in denen seine Fotos liegen (freiwillig)
  const objectCells = new Map();
  if (json.objectCells && typeof json.objectCells === 'object') {
    for (const [key, from] of Object.entries(json.objectCells)) {
      if (!CELL_RE.test(key) || !from || typeof from !== 'object') continue;
      const links = new Map([...parseCounts(from)].filter(([k]) => k !== key && cells.has(k)));
      if (links.size) objectCells.set(key, links);
    }
  }
  return {
    publisher: json.publisher,
    contact: json.contact,
    license: json.license,
    licenseUrl: typeof json.licenseUrl === 'string' && json.licenseUrl.startsWith('https://') ? json.licenseUrl : null,
    test: json.test === true,
    bbox: json.bbox ?? null, // null = leeres Verzeichnis
    updated: json.updated,
    kinds: parseCustomKinds(json.kinds),
    cells,
    objectCells
  };
}

/** Anzahl je Art und Zelle; ungültige Einträge werden übergangen. */
function parseCounts(json) {
  const out = new Map();
  for (const [key, counts] of Object.entries(json)) {
    if (!CELL_RE.test(key) || !counts || typeof counts !== 'object') continue;
    const clean = {};
    for (const [k, n] of Object.entries(counts)) if (isKind(k) && Number.isInteger(n) && n > 0) clean[k] = n;
    if (Object.keys(clean).length) out.set(key, clean);
  }
  return out;
}

const hasKind = (counts, wanted) => Object.keys(counts ?? {}).some(wanted);

/**
 * Zellen, deren Index man für die Zelle key braucht: sie selbst (Fotos liegen in der Zelle der Kamera) und die Zellen
 * der Kameras, von denen aus ein Objekt in key fotografiert wurde. Nur solche mit Fotos der gesuchten Arten.
 */
function sourceCells(m, key, wanted) {
  const out = hasKind(m.cells.get(key), wanted) ? [key] : [];
  for (const [from, counts] of m.objectCells.get(key) ?? []) if (hasKind(counts, wanted)) out.push(from);
  return out;
}

const validPoint = (o) => Boolean(o) && isValidLatLon(o.lat, o.lon);

/** Bezugspunkt eines Fotos: das fotografierte Objekt, sonst (Position unbekannt) die Kamera. */
const anchorOf = (p) => p.object ?? p;

/** Prüft einen Zellindex; ungültige Einträge werden verworfen. */
export function parseCellIndex(json, expectedKey) {
  if (!json || json.cell !== expectedKey || !Array.isArray(json.photos)) throw new Error(`Zellindex ${expectedKey} ungültig`);
  return json.photos
    .filter(
    (p) =>
      p &&
      ID_RE.test(p.id) &&
      isKind(p.kind) &&
      isValidLatLon(p.lat, p.lon) &&
      Number.isInteger(p.w) &&
      Number.isInteger(p.h)
    )
    .map((p) => (p.object === undefined || validPoint(p.object) ? p : { ...p, object: undefined })); // unbrauchbare Objektposition: Foto zählt an der Kamera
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
   * Ein fehlgeschlagenes Manifest wird gemerkt und nicht von selbst erneut abgerufen, damit ein totes Verzeichnis
   * nicht bei jeder Kartenbewegung angefragt wird. retryFailed: true versucht es noch einmal.
   * @param {BBox} bounds
   * @param {AbortSignal} [signal]
   * @param {{retryFailed?: boolean}} [options]
   */
  async loadManifestsFor(bounds, signal, { retryFailed = false } = {}) {
    const publishers = await this.loadRegistry(signal);
    await Promise.all(this.#relevantPublishers(publishers, bounds).map(async (p) => {
      await this.#loadManifest(p, signal, retryFailed);
      // Kein Eintrag: Eine andere Abfrage hatte den gemeinsamen Abruf angestoßen und abgebrochen, also selbst laden
      for (let i = 0; i < SHARED_RETRIES && !this.manifests.has(p.url) && !signal?.aborted; i++) await this.#loadManifest(p, signal);
    }));
  }

  #relevantPublishers(publishers, bounds) {
    return publishers.filter((p) =>
      (this.includeTest || !p.test) &&
      (!p.bbox || bboxIntersects(p.bbox, bounds)) &&
      (!this.sourceRepo || p.sourceRepo === this.sourceRepo)
    );
  }

  #loadManifest(p, signal, retryFailed = false) {
    const known = this.manifests.get(p.url);
    if (known && !(retryFailed && known.status === 'error' && !known.skipped)) return known.promise;
    const entry = { status: 'loading' };
    entry.promise = this.#getJson(new URL('manifest.json', p.url).href, signal)
      .then((json) => {
        const manifest = parseManifest(json);
        if (manifest.test && !this.includeTest) {
          entry.skipped = true; // gewollt übergangen, kein Ausfall
          throw new Error('Testverzeichnis');
        }
        entry.status = 'ok';
        entry.manifest = { ...manifest, baseUrl: p.url, usedKinds: new Set([...manifest.cells.values()].flatMap((c) => Object.keys(c))) };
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
   * kind, kinds und radiusM wie bei photosNear().
   */
  hasPhotosNear({ lat, lon, kind, kinds, radiusM }) {
    if (!isValidLatLon(lat, lon) || (kind && !isKind(kind))) return false;
    const wanted = kindFilter({ kind: kind || undefined, kinds });
    const cache = new Map();
    const keysFor = (r) => {
      if (!cache.has(r)) cache.set(r, cellsInRadius(lat, lon, r).map(cellKey));
      return cache.get(r);
    };
    return this.#loadedManifests().some((m) =>
      [...m.usedKinds].some((k) => wanted(k) && keysFor(radiusM ?? radiusOf(m, k)).some((key) => sourceCells(m, key, (x) => x === k).length))
    );
  }

  /**
   * Arten, zu denen die geladenen Verzeichnisse Fotos haben, z. B. für eine Auswahl in der App. label und radiusM
   * sind null, wenn der Herausgeber nichts festgelegt hat (eingebaute Arten übersetzt die App selbst).
   * Legen mehrere Herausgeber dieselbe Art fest, gilt hier der erste; an jedem Foto steht der eigene (kindLabel).
   * @returns {Array<{kind:string, label:string|null, radiusM:number|null}>}
   */
  availableKinds() {
    const out = new Map();
    for (const m of this.#loadedManifests()) {
      for (const k of m.usedKinds) {
        const def = m.kinds[k];
        if (!out.get(k)?.label) out.set(k, { kind: k, label: def?.label ?? null, radiusM: def?.radiusM ?? null });
      }
    }
    return [...out.values()];
  }

  /**
   * Fotos im Umkreis eines Suchpunkts, aus allen geladenen Verzeichnissen zusammen.
   * Lädt dazu die Zellen im Abrufradius, die laut Manifest Fotos der gesuchten Arten enthalten.
   * kind: eine Art. kinds: mehrere Arten oder 'all'. Ohne beides: die Feuerwehr-Arten (KINDS).
   * Gemessen wird bis zum fotografierten Objekt, wenn seine Position bekannt ist, sonst bis zur Kamera
   * (distanceM, directionDeg). lat/lon am Ergebnis ist immer die Kamera.
   * radiusM: ohne Angabe der Radius, den der Herausgeber für die Art festgelegt hat, sonst 30 m.
   * order 'distance' (Standard): nächstes zuerst. order 'newest': neuestes Aufnahmedatum zuerst (ohne Datum zuletzt),
   * bei gleichem Tag das nähere; so zum Anzeigen gedacht, mit limit = MAX_PHOTOS_SHOWN.
   * Nach einem Abbruch über signal ist das Ergebnis leer oder unvollständig: signal.aborted prüfen, bevor es angezeigt wird.
   * Nicht ladbare Zellen fehlen im Ergebnis und stehen in reader.errors.
   * @param {{lat:number, lon:number, kind?:string, kinds?:string[]|'all', radiusM?:number, fetchRadiusM?:number, order?:'distance'|'newest', limit?:number, signal?:AbortSignal}} q
   */
  async photosNear({ lat, lon, kind, kinds, radiusM, fetchRadiusM = DEFAULT_FETCH_RADIUS_M, order = 'distance', limit, signal }) {
    if (!isValidLatLon(lat, lon)) throw new Error('Ungültige Position');
    const wanted = kindFilter({ kind, kinds });

    const jobs = [];
    for (const m of this.#loadedManifests()) {
      const radii = [...m.usedKinds].filter(wanted).map((k) => radiusM ?? radiusOf(m, k));
      if (!radii.length) continue;
      const fetchRadius = Math.min(Math.max(fetchRadiusM, ...radii), MAX_FETCH_RADIUS_M);
      const keys = new Set(cellsInRadius(lat, lon, fetchRadius).flatMap((c) => sourceCells(m, cellKey(c), wanted)));
      for (const key of keys) {
        jobs.push(this.#loadCell(m, key, signal).then((photos) => photos.map((p) => ({ p, m, key }))));
      }
    }
    const loaded = (await Promise.all(jobs)).flat();

    const results = [];
    for (const { p, m, key } of loaded) {
      if (!wanted(p.kind)) continue;
      const at = anchorOf(p);
      const d = distanceM(lat, lon, at.lat, at.lon);
      if (d > (radiusM ?? radiusOf(m, p.kind))) continue;
      results.push(
        photoResult(p, m, key, {
          distanceM: Math.round(d * 10) / 10,
          directionDeg: d < 0.5 ? null : Math.round(bearingDeg(lat, lon, at.lat, at.lon))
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
   * @param {{kinds?:string[]|'all', maxCells?:number, signal?:AbortSignal}} [options]
   * @returns {Promise<{photos:object[], cells:string[], failedCells:string[], failedPublishers:{url:string, name:string, bbox:BBox|null}[]}>}
   * @throws {TooManyCellsError} mehr als maxCells Zellabrufe nötig (vor jedem Abruf)
   */
  async photosInBounds(bounds, { kinds = KINDS, maxCells = MAX_BOUNDS_CELLS, signal } = {}) {
    if (!isBbox(bounds)) throw new Error('Ungültiges Rechteck');
    const wanted = kindFilter({ kinds });
    signal?.throwIfAborted();

    const jobs = [];
    for (const m of this.#loadedManifests()) {
      const needed = new Map(); // zu ladende Zelle → Zellen im Rechteck, die sie braucht
      for (const at of new Set([...m.cells.keys(), ...m.objectCells.keys()])) {
        const c = cellBounds(parseCellKey(at));
        if (!bboxIntersects([c.west, c.south, c.east, c.north], bounds)) continue;
        for (const key of sourceCells(m, at, wanted)) needed.set(key, [...(needed.get(key) ?? []), at]);
      }
      for (const [key, usedBy] of needed) jobs.push({ m, key, usedBy });
    }
    if (jobs.length > maxCells) throw new TooManyCellsError(jobs.length, maxCells);

    const photos = [];
    const failed = new Set();
    let next = 0;
    const worker = async () => {
      while (next < jobs.length) {
        signal?.throwIfAborted();
        const { m, key, usedBy } = jobs[next++];
        let list;
        try {
          list = await this.#sharedCellIndex(m, key, signal);
        } catch (error) {
          if (signal?.aborted) throw signal.reason ?? error;
          for (const k of [key, ...usedBy]) failed.add(k); // auch dort, wo die Objekte stehen, ist nichts bekannt
          continue;
        }
        for (const p of list) if (wanted(p.kind)) photos.push(photoResult(p, m, key));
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

  /**
   * Wie #cellIndex, für mehrere Abfragen zugleich: Der eigene Abbruch wirkt sofort, auch wenn eine andere Abfrage
   * die Zelle lädt. Bricht dagegen die andere ab, die den Abruf angestoßen hatte, wird die Zelle selbst geladen.
   */
  async #sharedCellIndex(m, key, signal) {
    for (let i = 0; ; i++) {
      signal?.throwIfAborted(); // vor dem Abruf: sonst liefe er ins Leere und niemand finge seinen Fehler ab
      try {
        return await untilAborted(this.#cellIndex(m, key, signal), signal);
      } catch (error) {
        if (signal?.aborted || error?.name !== 'AbortError' || i >= SHARED_RETRIES) throw error;
      }
    }
  }

  /** Wie #sharedCellIndex, ein Fehler ergibt eine leere Zelle (photosNear: fehlende Zellen stören die Anzeige nicht). */
  #loadCell(m, key, signal) {
    return this.#sharedCellIndex(m, key, signal).catch(() => []);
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
  const o = p.object ?? null;
  const cameraM = o ? distanceM(o.lat, o.lon, p.lat, p.lon) : null;
  return {
    id: p.id,
    kind: p.kind,
    kindLabel: m.kinds[p.kind]?.label ?? null, // nur bei eigenen Arten des Herausgebers
    lat: p.lat,
    lon: p.lon,
    // Fotografiertes Objekt (null = unbekannt) und der Weg von dort zur Kamera
    object: o ? { lat: o.lat, lon: o.lon } : null,
    cameraDistanceM: o ? Math.round(cameraM * 10) / 10 : null,
    cameraDirectionDeg: o && cameraM >= 0.5 ? Math.round(bearingDeg(o.lat, o.lon, p.lat, p.lon)) % 360 : null,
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
