/**
 * ==========================================================================================
 * DATEI: assistant/find-objects.js
 * ZWECK: Deterministische Suche & Filterung über geladene OpenFireMap-Objekte (Stufe 1 / KI-Tool).
 * ==========================================================================================
 * Reine Logik ohne Karte und ohne Netz:
 * - Filtert nach Objekttyp, Hydrantenart, Mindest-/Höchstdurchmesser (DN), fehlendem Durchmesser,
 *   fehlenden Fotos (kompatibel mit computePhotoGaps aus photos/photo-gaps.js), Ausschnitt und Radius.
 * - Sortiert nach Luftlinienentfernung zum Referenzpunkt (z. B. lokal aufgelöste user_location oder
 *   Kartenmitte), ohne jemals Daten zu raten oder Koordinaten an ein Sprachmodell zurückzugeben.
 */

import { bearingDeg, compassLabelDe, haversineDistanceM } from '../water-supply/geo.js';
import { parseDiameterMm, parseVolumeM3 } from '../water-supply/compare.js';
import { GAP_MISSING } from '../photos/photo-gaps.js';

export const DEFAULT_FIND_LIMIT = 20;
export const MAX_FIND_LIMIT = 100;

export const OBJECT_CATEGORIES = Object.freeze([
  'fire_hydrant',
  'suction_point',
  'water_tank',
  'fire_water_pond',
  'fire_station',
  'defibrillator'
]);

const WATER_CATEGORIES = new Set([
  'fire_hydrant',
  'suction_point',
  'water_tank',
  'fire_water_pond'
]);

const HYDRANT_SUBTYPES = new Set(['pillar', 'underground', 'wall', 'pipe']);

const LABELS_DE = {
  pillar: 'Überflurhydrant',
  underground: 'Unterflurhydrant',
  wall: 'Wandhydrant',
  pipe: 'Steigleitung',
  fire_hydrant: 'Hydrant',
  suction_point: 'Saugstelle',
  water_tank: 'Löschwasserbehälter',
  fire_water_pond: 'Löschwasserteich',
  fire_station: 'Feuerwache',
  defibrillator: 'Defibrillator (AED)'
};

function extractCoords(el) {
  if (!el || typeof el !== 'object') return null;
  const lat = Number.isFinite(el.lat) ? el.lat : el.center?.lat;
  const lon = Number.isFinite(el.lon) ? el.lon : el.center?.lon;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { lat, lon };
}

/**
 * Klassifiziert ein rohes OSM-Element in eine OpenFireMap-Kategorie + optionale Hydrantenart.
 * Gibt `null` zurück, wenn das Element kein bekanntes OpenFireMap-Fachobjekt ist.
 *
 * @param {object} el
 * @returns {{ category: string, hydrantType: string | null } | null}
 */
export function classifyOsmElement(el) {
  const tags = el?.tags || {};
  if (tags.amenity === 'fire_station' || tags.building === 'fire_station') {
    return { category: 'fire_station', hydrantType: null };
  }
  if (tags.emergency === 'defibrillator') {
    return { category: 'defibrillator', hydrantType: null };
  }
  if (tags.emergency === 'suction_point') {
    return { category: 'suction_point', hydrantType: null };
  }
  if (tags.emergency === 'water_tank' || tags.emergency === 'cistern') {
    return { category: 'water_tank', hydrantType: null };
  }
  if (tags.emergency === 'fire_water_pond') {
    return { category: 'fire_water_pond', hydrantType: null };
  }
  if (tags.emergency === 'fire_hydrant' || (typeof tags['fire_hydrant:type'] === 'string' && tags['fire_hydrant:type'].trim())) {
    const raw = String(tags['fire_hydrant:type'] || '').trim().toLowerCase();
    return { category: 'fire_hydrant', hydrantType: HYDRANT_SUBTYPES.has(raw) ? raw : null };
  }
  return null;
}

/** Eindeutiger Objektschlüssel wie in der restlichen App (`node:123` / `way:456`). */
export function elementKey(el) {
  if (typeof el?.key === 'string' && el.key) return el.key;
  const type = el?.type || 'node';
  return `${type}:${el?.id ?? 'unknown'}`;
}

function buildObjectLabel({ category, hydrantType, diameterMm, volumeM3, ref, name }) {
  const base = (hydrantType && LABELS_DE[hydrantType]) || LABELS_DE[category] || 'Objekt';
  const details = [];
  if (diameterMm != null) details.push(`DN ${diameterMm}`);
  if (volumeM3 != null) details.push(`${volumeM3} m³`);
  if (ref) details.push(`#${ref}`);
  if (name) details.push(name);
  return details.length ? `${base} (${details.join(' · ')})` : base;
}

function expandRequestedTypes(types) {
  if (!Array.isArray(types) || !types.length) return null;
  const set = new Set();
  for (const t of types) {
    const norm = String(t || '').trim().toLowerCase();
    if (!norm || norm === 'any') return null;
    if (norm === 'water_source') {
      for (const c of WATER_CATEGORIES) set.add(c);
    } else if (OBJECT_CATEGORIES.includes(norm)) {
      set.add(norm);
    }
  }
  return set.size ? set : null;
}

/**
 * Sucht und filtert OpenFireMap-Objekte rein deterministisch.
 *
 * @param {object} input
 * @param {Array<object>} input.elements - Geladene OSM-Elemente (Pipeline / Overpass)
 * @param {string[]} [input.types] - Gewünschte Kategorien (z. B. ['fire_hydrant'], ['water_source'])
 * @param {'pillar'|'underground'|'wall'|'pipe'|null} [input.hydrantType]
 * @param {number|null} [input.minDiameterMm]
 * @param {number|null} [input.maxDiameterMm]
 * @param {boolean} [input.missingDiameter=false] - Nur Hydranten ohne parsierbaren Durchmesser
 * @param {boolean} [input.missingPhoto=false] - Nur Objekte mit Fotolücken-Zustand 'missing'
 * @param {Map<string, string>|null} [input.photoGapStates] - Ergebnis von computePhotoGaps()
 * @param {{ lat: number, lon: number }|null} [input.anchor] - Referenzpunkt für Entfernung/Sortierung
 * @param {number|null} [input.maxRadiusM] - Maximaler Radius um anchor in Metern
 * @param {[number, number, number, number]|null} [input.bounds] - [west, south, east, north]
 * @param {number} [input.limit=20]
 */
export function findObjects({
  elements = [],
  types = null,
  hydrantType = null,
  minDiameterMm = null,
  maxDiameterMm = null,
  missingDiameter = false,
  missingPhoto = false,
  photoGapStates = null,
  anchor = null,
  maxRadiusM = null,
  bounds = null,
  limit = DEFAULT_FIND_LIMIT
} = {}) {
  const allowedCategories = expandRequestedTypes(types);
  const normHydrantType = hydrantType ? String(hydrantType).trim().toLowerCase() : null;
  const validAnchor =
    anchor && Number.isFinite(anchor.lat) && Number.isFinite(anchor.lon)
      ? { lat: anchor.lat, lon: anchor.lon }
      : null;
  const radiusLimit = Number.isFinite(maxRadiusM) && maxRadiusM > 0 ? maxRadiusM : null;
  const clampedLimit = Math.max(1, Math.min(MAX_FIND_LIMIT, Number.isFinite(limit) ? Math.round(limit) : DEFAULT_FIND_LIMIT));

  const seen = new Set();
  const matched = [];

  for (const el of elements || []) {
    const cls = classifyOsmElement(el);
    if (!cls) continue;

    const coords = extractCoords(el);
    if (!coords) continue;

    const key = elementKey(el);
    if (seen.has(key)) continue;
    seen.add(key);

    if (allowedCategories && !allowedCategories.has(cls.category)) continue;

    if (normHydrantType) {
      if (cls.category !== 'fire_hydrant' || cls.hydrantType !== normHydrantType) continue;
    }

    if (bounds && Array.isArray(bounds) && bounds.length === 4) {
      const [west, south, east, north] = bounds;
      if (coords.lon < west || coords.lon > east || coords.lat < south || coords.lat > north) {
        continue;
      }
    }

    const tags = el.tags || {};
    const diameterMm = parseDiameterMm(tags['fire_hydrant:diameter'] ?? tags.diameter);
    const volumeM3 = parseVolumeM3(tags.water_tank_volume ?? tags.volume ?? tags.capacity);

    if (missingDiameter) {
      if (cls.category !== 'fire_hydrant' || diameterMm != null) continue;
    } else {
      if (Number.isFinite(minDiameterMm) && (diameterMm == null || diameterMm < minDiameterMm)) {
        continue;
      }
      if (Number.isFinite(maxDiameterMm) && (diameterMm == null || diameterMm > maxDiameterMm)) {
        continue;
      }
    }

    const photoGapState = photoGapStates instanceof Map ? (photoGapStates.get(key) ?? null) : null;
    if (missingPhoto) {
      // Nur echte Lücken ('missing'), niemals 'unknown' (Ladefehler/Randbereich)
      if (photoGapState !== GAP_MISSING) continue;
    }

    let distanceM = null;
    let bearing = null;
    let compassDe = null;
    if (validAnchor) {
      distanceM = Math.round(haversineDistanceM(validAnchor, coords));
      if (radiusLimit != null && distanceM > radiusLimit) continue;
      bearing = Math.round(bearingDeg(validAnchor, coords));
      compassDe = compassLabelDe(bearing);
    }

    const ref = typeof tags.ref === 'string' && tags.ref.trim() ? tags.ref.trim() : null;
    const name = typeof tags.name === 'string' && tags.name.trim() ? tags.name.trim() : null;

    matched.push({
      key,
      osmType: el.type || 'node',
      osmId: el.id ?? null,
      category: cls.category,
      hydrantType: cls.hydrantType,
      label: buildObjectLabel({
        category: cls.category,
        hydrantType: cls.hydrantType,
        diameterMm,
        volumeM3,
        ref,
        name
      }),
      lat: coords.lat,
      lon: coords.lon,
      diameterMm,
      volumeM3,
      ref,
      name,
      distanceM,
      bearingDeg: bearing,
      compassDe,
      photoGapState,
      tags
    });
  }

  if (validAnchor) {
    matched.sort((a, b) => (a.distanceM ?? Infinity) - (b.distanceM ?? Infinity) || a.key.localeCompare(b.key));
  } else {
    matched.sort((a, b) => a.label.localeCompare(b.label, 'de') || a.key.localeCompare(b.key));
  }

  return {
    matches: matched.slice(0, clampedLimit),
    totalMatched: matched.length,
    truncated: matched.length > clampedLimit,
    anchor: validAnchor,
    source: 'OpenStreetMap'
  };
}

/**
 * Formatiert das Suchergebnis deterministisch als kompakten deutschen Text (Fast-Path, 1–3 Zeilen).
 *
 * @param {ReturnType<typeof findObjects>} result
 * @param {{ missingPhoto?: boolean, missingDiameter?: boolean }} [query]
 * @returns {string}
 */
export function formatFindObjectsSummary(result, query = {}) {
  if (!result || result.totalMatched === 0) {
    return 'Keine passenden Einträge im aktuellen Kartenausschnitt gefunden (Quelle: OpenStreetMap).';
  }

  const first = result.matches[0];
  if (query.missingPhoto) {
    return `${result.totalMatched} Objekt(e) ohne Foto im Ausschnitt markiert (Quelle: OpenStreetMap + open-object-photos).`;
  }
  if (query.missingDiameter) {
    return `${result.totalMatched} Hydrant(en) ohne Durchmesser-Angabe im Ausschnitt gefunden (Quelle: OpenStreetMap).`;
  }

  const distPart =
    first.distanceM != null
      ? ` — ${first.distanceM} m Richtung ${first.compassDe}`
      : '';

  if (result.totalMatched === 1) {
    return `1 Treffer: ${first.label}${distPart} (Quelle: OpenStreetMap).`;
  }

  return `${result.totalMatched} Treffer gefunden. Nächster: ${first.label}${distPart} (Quelle: OpenStreetMap).`;
}
