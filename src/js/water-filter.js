/**
 * ==========================================================================================
 * DATEI: water-filter.js
 * ZWECK: Deterministischer Filter für Wasserentnahmestellen auf der Hauptkarte (Stufe 1d):
 *        - nach Art (Alle, Überflurhydrant, Unterflurhydrant, offenes Löschwasser / Behälter)
 *        - nach Durchmesser (Alle, „Ohne Durchmesser“-Audit für Hydranten, Mind. DN 80/100/150)
 *
 * Grundsätze (siehe planning/ki-assistent-plan.md Abschnitt 2A & 2D):
 * - Konservatives DN-Parsing (wiederverwendet `parseDiameterMm` aus `water-supply/compare.js`).
 * - Ehrliche Datenlage: Hydranten ohne DN werden bei „Mind. DN X“ NICHT angezeigt (nie raten)
 *   und lassen sich über „Ohne Durchmesser“ gezielt für die OSM-Datenpflege hervorheben.
 *
 * Stand v0.12: Die Oberfläche wurde in #341 bewusst entfernt (Praxistest). Das Modul bleibt als reine Logik für
 * spätere Sprachbefehle (planning/ki-assistent-plan.md), ist aber noch nirgends eingebunden; getestet in
 * test/water-filter.test.js.
 * ==========================================================================================
 */

export const DEFAULT_WATER_FILTER = Object.freeze({
  kind: 'all', // 'all' | 'pillar' | 'underground' | 'water_open'
  diameter: 'all' // 'all' | 'missing' | '80' | '100' | '150'
});

const VALID_KINDS = new Set(['all', 'pillar', 'underground', 'water_open']);
const VALID_DIAMETERS = new Set(['all', 'missing', '80', '100', '150']);
const OPEN_WATER_TYPES = new Set(['suction_point', 'water_tank', 'cistern', 'fire_water_pond']);
const WATER_EMERGENCY_TYPES = new Set(['fire_hydrant', 'suction_point', 'water_tank', 'cistern', 'fire_water_pond']);

function isWaterSourceElement(el) {
  if (!el || typeof el !== 'object') return false;
  const tags = el.tags || {};
  if (tags.amenity === 'fire_station' || tags.building === 'fire_station') return false;
  if (tags.emergency === 'defibrillator') return false;
  if (WATER_EMERGENCY_TYPES.has(tags.emergency)) return true;
  return typeof tags['fire_hydrant:type'] === 'string' && tags['fire_hydrant:type'].trim().length > 0;
}

function parseDiameterMm(raw) {
  if (raw == null) return null;
  const str = String(raw).trim();
  if (!str) return null;
  const match = str.match(/^(?:DN\s*)?(\d+(?:[.,]\d+)?)\s*(?:mm)?$/i);
  if (!match) return null;
  const val = Number(match[1].replace(',', '.'));
  if (!Number.isFinite(val) || val < 25 || val > 2000) return null;
  return Math.round(val);
}

/** Normalisiert ein Filter-Objekt auf gültige Werte. */
export function normalizeWaterFilter(filter) {
  const kind = VALID_KINDS.has(filter?.kind) ? filter.kind : 'all';
  const diameter = VALID_DIAMETERS.has(String(filter?.diameter ?? 'all'))
    ? String(filter.diameter)
    : 'all';
  return { kind, diameter };
}

/** Ist aktuell mindestens ein Filterkriterium aktiv? */
export function isWaterFilterActive(filter) {
  if (!filter) return false;
  const norm = normalizeWaterFilter(filter);
  return norm.kind !== 'all' || norm.diameter !== 'all';
}

function isHydrantElement(tags) {
  if (tags.emergency === 'fire_hydrant') return true;
  return typeof tags['fire_hydrant:type'] === 'string' && tags['fire_hydrant:type'].trim().length > 0;
}

/**
 * Prüft, ob ein OSM-Element zum aktiven Wasserstellen-Filter passt.
 * Bei inaktivem Filter gibt die Funktion für alle Elemente `true` zurück.
 *
 * @param {object} el
 * @param {{ kind?: string, diameter?: string }} filter
 * @returns {boolean}
 */
export function matchesWaterFilter(el, filter) {
  const norm = normalizeWaterFilter(filter);
  if (norm.kind === 'all' && norm.diameter === 'all') return true;
  if (!isWaterSourceElement(el)) return false;

  const tags = el.tags || {};
  const fhType = String(tags['fire_hydrant:type'] || '').trim().toLowerCase();

  // 1. Art-Filter
  if (norm.kind === 'pillar' && fhType !== 'pillar') return false;
  if (norm.kind === 'underground' && fhType !== 'underground') return false;
  if (norm.kind === 'water_open' && !OPEN_WATER_TYPES.has(tags.emergency)) return false;

  // 2. Durchmesser-Filter
  if (norm.diameter === 'missing') {
    // Datenpflege-Audit: gezielt Hydranten ohne eingetragenen Durchmesser (Teiche/Saugstellen haben keinen DN)
    if (!isHydrantElement(tags)) return false;
    const dn = parseDiameterMm(tags['fire_hydrant:diameter'] ?? tags.diameter);
    return dn === null;
  }

  if (norm.diameter !== 'all') {
    const minDn = Number(norm.diameter);
    const dn = parseDiameterMm(tags['fire_hydrant:diameter'] ?? tags.diameter);
    return dn !== null && dn >= minDn;
  }

  return true;
}

/** Filtert ein Array aus OSM-POI-Elementen (No-Op-Fast-Path bei inaktivem Filter). */
export function filterPoiElements(elements, filter) {
  if (!Array.isArray(elements)) return [];
  if (!isWaterFilterActive(filter)) return elements;
  return elements.filter((el) => matchesWaterFilter(el, filter));
}

/** Zählt passende und gesamte Wasserentnahmestellen im Datenbestand (optional eingeschränkt per `inBounds(el)`). */
export function countFilteredWaterSources(elements, filter, { inBounds } = {}) {
  if (!Array.isArray(elements)) return { matching: 0, total: 0 };
  let total = 0;
  let matching = 0;
  for (const el of elements) {
    if (!isWaterSourceElement(el)) continue;
    if (typeof inBounds === 'function' && !inBounds(el)) continue;
    total++;
    if (matchesWaterFilter(el, filter)) matching++;
  }
  return { matching, total };
}

/** JSON-Schema-Tool-Definition für die spätere optionale KI-Bedienschicht. */
export const WATER_FILTER_TOOL_SCHEMA = Object.freeze({
  name: 'filter_water_sources',
  description:
    'Filtert die angezeigten Wasserentnahmestellen auf der OpenFireMap-Karte nach Art (z. B. Überflur-/Unterflurhydrant, Saugstelle/Teich/Behälter) oder Durchmesser (z. B. „ohne Durchmesser“ für OSM-Datenpflege oder Mindest-DN 80/100/150).',
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      kind: {
        type: 'string',
        enum: ['all', 'pillar', 'underground', 'water_open'],
        description: 'Objektart: all, pillar (Überflur), underground (Unterflur), water_open (Saugstelle/Teich/Behälter).'
      },
      diameter: {
        type: 'string',
        enum: ['all', 'missing', '80', '100', '150'],
        description: 'Durchmesser-Filter: all, missing (Hydranten ohne DN-Angabe), oder Mindest-DN in mm (80, 100, 150).'
      }
    }
  }
});
