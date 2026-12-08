/**
 * ==========================================================================================
 * DATEI: photos/photo-gaps.js
 * ZWECK: Welche Objekte im Ausschnitt haben ein Foto, welche nicht? (Karte „Fehlende Fotos“)
 * ==========================================================================================
 * Reine Logik ohne Karte und ohne Netz: Eingabe sind die Objekte und das Ergebnis von
 * PhotoReader.photosInBounds(), Ausgabe ein Zustand je Objekt.
 *
 * Zuordnung wie der Knopf „Fotos in der Nähe“ (Entscheidung 08.12.2026): Ein Objekt hat ein Foto, wenn ein Foto
 * derselben Art mit seinem Aufnahmeort höchstens radiusM entfernt liegt (Config.photos.radiusM). Ein Foto zwischen
 * zwei nahen Hydranten zählt damit für beide. So sagen Checkliste und Tooltip immer dasselbe.
 *
 * „Fehlt“ nur bei vollständigen Daten: Liegt im Umkreis eine Zelle, deren Index nicht geladen wurde, fehlt das
 * Manifest eines Verzeichnisses dort oder reicht der Umkreis über das abgefragte Rechteck hinaus, ist der Zustand
 * „unbekannt“. Ein Ladefehler darf nie als Fotolücke erscheinen.
 */
import { DEFAULT_MATCH_RADIUS_M } from './vendor/reader/index.js';
import { bboxContains, bboxIntersects, cellKey, cellOf, cellsInRadius, distanceM, isValidLatLon } from './vendor/core/geo.js';

export const GAP_PRESENT = 'present';
export const GAP_MISSING = 'missing';
export const GAP_UNKNOWN = 'unknown';

const M_PER_DEG_LAT = 111195;

/** Radius je Art (Meter); fehlt die Art in der Tabelle, gilt der Standard des Readers. */
function radiusOf(radiusM, kind) {
    const r = radiusM?.[kind];
    return Number.isFinite(r) && r >= 0 ? r : DEFAULT_MATCH_RADIUS_M;
}

/** Größter Radius der Tabelle (für den Rand um den Ausschnitt). */
export function maxRadius(radiusM) {
    const values = Object.values(radiusM ?? {}).filter((r) => Number.isFinite(r) && r >= 0);
    return Math.max(DEFAULT_MATCH_RADIUS_M, ...values);
}

/**
 * Rechteck für photosInBounds(): der Ausschnitt plus marginM an jeder Seite (Standard: größter Radius plus 1 m),
 * damit auch Objekte am Rand ihren ganzen Umkreis abgedeckt haben.
 * @param {[number, number, number, number]} view [west, süd, ost, nord]
 */
export function photoFetchBounds(view, marginM) {
    const [west, south, east, north] = view;
    const dLat = marginM / M_PER_DEG_LAT;
    // Längengrade sind am polnäheren Rand am kürzesten: dort umrechnen, damit der Rand überall mindestens marginM breit ist
    const cos = Math.max(0.01, Math.cos(((Math.max(Math.abs(south), Math.abs(north)) + dLat) * Math.PI) / 180));
    const dLon = marginM / (M_PER_DEG_LAT * cos);
    return [Math.max(-180, west - dLon), Math.max(-90, south - dLat), Math.min(180, east + dLon), Math.min(90, north + dLat)];
}

/** Liegt der Kreis (Mittelpunkt, Radius in Metern) ganz im Rechteck? */
function circleInside(bounds, lat, lon, r) {
    const [west, south, east, north] = bounds;
    const dLat = r / M_PER_DEG_LAT;
    const dLon = r / (M_PER_DEG_LAT * Math.max(0.01, Math.cos(((Math.abs(lat) + dLat) * Math.PI) / 180)));
    return lat - dLat >= south && lat + dLat <= north && lon - dLon >= west && lon + dLon <= east;
}

/**
 * Zustand je Objekt.
 * @param {object} input
 * @param {{key:string, kind:string|null, lat:number, lon:number}[]} input.objects  Objekte (kind wie photoKindFor, null = übergehen)
 * @param {{kind:string, lat:number, lon:number}[]} input.photos  Fotos aus photosInBounds() (Aufnahmeort)
 * @param {[number, number, number, number]} input.bounds  das an photosInBounds() übergebene Rechteck
 * @param {string[]} [input.failedCells]  Zellen ohne geladenen Index ("x/y")
 * @param {{bbox:[number, number, number, number]|null}[]} [input.failedPublishers]  Verzeichnisse ohne Manifest
 * @param {Record<string, number>} [input.radiusM]  Radius je Art
 * @returns {Map<string, 'present'|'missing'|'unknown'>}
 */
export function computePhotoGaps({ objects, photos, bounds, failedCells = [], failedPublishers = [], radiusM = {} }) {
    // Fotos nach Zelle (wie die Verzeichnisse), damit je Objekt nur die Zellen im Umkreis durchsucht werden
    const byCell = new Map();
    for (const p of photos ?? []) {
        if (!p || !isValidLatLon(p.lat, p.lon)) continue;
        const key = cellKey(cellOf(p.lat, p.lon));
        if (!byCell.has(key)) byCell.set(key, []);
        byCell.get(key).push(p);
    }
    const failed = new Set(failedCells);

    const states = new Map();
    for (const o of objects ?? []) {
        if (!o?.kind || !isValidLatLon(o.lat, o.lon)) continue;
        const r = radiusOf(radiusM, o.kind);
        const keys = cellsInRadius(o.lat, o.lon, r).map(cellKey);

        // Ein gefundenes Foto ist sicher, auch wenn daneben eine Zelle fehlt
        const hit = keys.some((k) =>
            (byCell.get(k) ?? []).some((p) => p.kind === o.kind && distanceM(o.lat, o.lon, p.lat, p.lon) <= r)
        );
        if (hit) {
            states.set(o.key, GAP_PRESENT);
            continue;
        }
        const unknown =
            !bounds ||
            !circleInside(bounds, o.lat, o.lon, r) ||
            keys.some((k) => failed.has(k)) ||
            failedPublishers.some((pub) => !pub?.bbox || bboxContains(pub.bbox, o.lat, o.lon, r));
        states.set(o.key, unknown ? GAP_UNKNOWN : GAP_MISSING);
    }
    return states;
}

/**
 * Gemeinsamer Zustand mehrerer OSM-Objekte, die der Export zu einem zusammenfasst (Wachen-Cluster, 150 m):
 * Ein Foto bei einem Mitglied genügt; „fehlt“ nur, wenn es bei allen sicher fehlt. Ohne Zustand (Art ohne Fotos)
 * bleibt das Ergebnis undefined.
 * @param {(string|undefined)[]} list
 */
export function combineGapStates(list) {
    const known = (list ?? []).filter(Boolean);
    if (known.length === 0) return undefined;
    if (known.includes(GAP_PRESENT)) return GAP_PRESENT;
    if (known.includes(GAP_UNKNOWN)) return GAP_UNKNOWN;
    return GAP_MISSING;
}

/**
 * Zähler für die Anzeige („23 von 41 ohne Foto“), gesamt und je Art. Mit view zählen nur Objekte darin
 * (der sichtbare Ausschnitt, nicht der Pufferring).
 * @param {{key:string, kind:string|null, lat:number, lon:number}[]} objects
 * @param {Map<string, string>} states  Ergebnis von computePhotoGaps()
 * @param {[number, number, number, number]} [view]
 */
export function countPhotoGaps(objects, states, view) {
    const empty = () => ({ total: 0, [GAP_PRESENT]: 0, [GAP_MISSING]: 0, [GAP_UNKNOWN]: 0 });
    const result = { ...empty(), byKind: {} };
    const seen = new Set();
    for (const o of objects ?? []) {
        const state = states.get(o?.key);
        if (!state || seen.has(o.key)) continue;
        if (view && !(o.lon >= view[0] && o.lon <= view[2] && o.lat >= view[1] && o.lat <= view[3])) continue;
        seen.add(o.key);
        const k = (result.byKind[o.kind] ??= empty());
        for (const c of [result, k]) {
            c.total++;
            c[state]++;
        }
    }
    return result;
}

/**
 * Sammelt hier überhaupt eine Feuerwehr Fotos? Maßgeblich ist das Gebiet im Manifest (Ausdehnung der veröffentlichten
 * Fotos), nicht das Gebiet in der Registry: Das darf die ganze Welt sein und sagte dann überall „Foto fehlt“.
 * Ein Verzeichnis, dessen Manifest fehlt oder noch lädt, zählt als „vielleicht“ (die Objekte werden dann unbekannt).
 * @param {{url:string, bbox:number[]|null, test?:boolean}[]} publishers  Registry (PhotoReader.publishers)
 * @param {Map<string, {status:string, skipped?:boolean, manifest?:{bbox:number[]|null}}>} manifests  PhotoReader.manifests
 * @param {[number, number, number, number]} bounds
 */
export function photoCoverage(publishers, manifests, bounds) {
    return (publishers ?? []).some((p) => {
        if (!p || p.test || (p.bbox && !bboxIntersects(p.bbox, bounds))) return false;
        const e = manifests?.get(p.url);
        if (e?.status === 'ok') return Array.isArray(e.manifest?.bbox) && bboxIntersects(e.manifest.bbox, bounds);
        return !e?.skipped;
    });
}

/**
 * Zustand eines Markers. Ein gebündelter Hydrant (mehrere Objekte unter einem Symbol) fehlt, sobald eines fehlt,
 * und ist vorhanden, wenn alle vorhanden sind; sonst unbekannt.
 * @param {string} id  Schlüssel type:id
 * @param {{isHydrantCluster?:boolean, clusterMembers?:{type?:string, id:number|string}[]}} entry
 * @param {Map<string, string>} states
 */
export function markerGapState(id, entry, states) {
    if (!entry?.isHydrantCluster || !entry.clusterMembers?.length) return states.get(id) ?? null;
    const list = entry.clusterMembers.map((m) => states.get(`${m.type || 'node'}:${m.id}`));
    if (list.includes(GAP_MISSING)) return GAP_MISSING;
    if (list.every((s) => s === GAP_PRESENT)) return GAP_PRESENT;
    return list.some(Boolean) ? GAP_UNKNOWN : null;
}

/**
 * Lädt die Manifeste für ein Rechteck (PhotoReader.loadManifestsFor) und wiederholt den Aufruf, solange ein
 * betroffenes Verzeichnis danach keinen Eintrag hat. Das passiert, wenn der Aufruf ein noch laufendes Laden einer
 * anderen, inzwischen abgebrochenen Abfrage übernommen hat: Der Leser verwirft den Eintrag dann, ohne neu zu laden.
 * Ohne Wiederholung gälte das Verzeichnis als ausgefallen und seine Objekte als „nicht prüfbar“.
 * @param {{loadManifestsFor:Function, publishers:object[]|null, manifests:Map, includeTest?:boolean}} reader
 * @param {[number, number, number, number]} bounds
 * @param {AbortSignal} [signal]
 */
export async function loadManifestsForBounds(reader, bounds, signal, attempts = 3) {
    for (let i = 0; i < attempts; i++) {
        await reader.loadManifestsFor(bounds, signal);
        signal?.throwIfAborted();
        const open = (reader.publishers ?? []).some((p) =>
            (reader.includeTest || !p.test) && (!p.bbox || bboxIntersects(p.bbox, bounds)) && !reader.manifests.has(p.url)
        );
        if (!open) return;
    }
}
