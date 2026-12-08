/**
 * ==========================================================================================
 * DATEI: osm-tag-helper.js
 * ZWECK: Deterministischer OSM-Tag-Helfer für Feuerwehr-Objekte (Stufe 1c).
 *
 * Erzeugt validierte OpenStreetMap-Tags (`key=value`) für Hydranten, Löschwasserstellen,
 * Defibrillatoren und Feuerwehrhäuser – direkt nutzbar im Formular auf `/symbols/` und
 * später 1:1 als Tool `osm_tag_helper` für einen optionalen Bedien-Assistenten.
 *
 * Grundsätze:
 * - Konservative Validierung: unplausible Werte (z. B. Durchmesser < 25 mm oder > 2000 mm,
 *   Zeilenumbrüche/Steuerzeichen) werden abgewiesen statt still übernommen.
 * - Niemals raten: optionale Felder bleiben weg, wenn nichts bekannt ist.
 * ==========================================================================================
 */

export const OSM_OBJECT_TYPES = Object.freeze([
  'pillar',
  'underground',
  'wall',
  'pipe',
  'suction_point',
  'water_tank',
  'fire_water_pond',
  'defibrillator',
  'fire_station'
]);

const HYDRANT_POSITIONS = new Set(['lane', 'sidewalk', 'parking_lot', 'green']);
const ACCESS_VALUES = new Set(['yes', 'permissive', 'private', 'customers']);
const TANK_LOCATIONS = new Set(['underground', 'surface']);

function cleanText(raw, maxLen = 120) {
  if (raw == null) return '';
  const cleaned = String(raw).replace(/[\r\n\t]+/g, ' ').trim();
  return cleaned.slice(0, maxLen);
}

function parseOptionalNumber(raw, min, max, { allowDecimal = false } = {}) {
  const str = cleanText(raw, 32);
  if (!str) return { value: null, invalid: false };
  const pattern = allowDecimal
    ? /^(?:DN\s*)?(\d+(?:[.,]\d+)?)\s*(?:mm|m3|m³|cbm)?$/i
    : /^(?:DN\s*)?(\d+)\s*(?:mm|m3|m³|cbm)?$/i;
  const match = str.match(pattern);
  if (!match) return { value: null, invalid: true };
  const normalized = match[1].replace(',', '.');
  const n = Number(normalized);
  if (!Number.isFinite(n) || n < min || n > max) return { value: null, invalid: true };
  // Messwert exakt erhalten (kein stilles Runden, nur überflüssige Nullen normalisieren)
  return { value: String(n), invalid: false };
}

/**
 * Erzeugt validierte OpenStreetMap-Tags samt Marker-Typ für die Live-Vorschau
 * und allfällige Eingabe-Warnungen.
 *
 * @param {{
 *   objectType: string,
 *   diameterMm?: string | number | null,
 *   position?: string | null,
 *   style?: string | null,
 *   couplings?: string | null,
 *   volumeM3?: string | number | null,
 *   tankLocation?: string | null,
 *   access?: string | null,
 *   indoor?: boolean | 'yes' | 'no' | null,
 *   openingHours?: string | null,
 *   defibLocation?: string | null,
 *   ref?: string | null,
 *   name?: string | null,
 *   operator?: string | null,
 *   description?: string | null,
 *   lang?: 'de' | 'en'
 * }} input
 * @returns {{
 *   objectType: string,
 *   markerType: string,
 *   tags: Record<string, string>,
 *   lines: string[],
 *   warnings: string[]
 * }}
 */
export function buildOsmTags(input = {}) {
  const lang = input.lang === 'en' ? 'en' : 'de';
  const objectType = OSM_OBJECT_TYPES.includes(input.objectType) ? input.objectType : 'pillar';
  const tags = {};
  const warnings = [];
  let markerType = objectType;

  const isHydrant = objectType === 'pillar' || objectType === 'underground' || objectType === 'wall' || objectType === 'pipe';

  if (isHydrant) {
    tags.emergency = 'fire_hydrant';
    tags['fire_hydrant:type'] = objectType;

    if (objectType === 'underground' && input.style === 'wsh') {
      tags['fire_hydrant:style'] = 'wsh';
    }
    if (objectType === 'pillar' && input.style === 'dry_barrel') {
      tags['pillar:type'] = 'dry_barrel';
    }

    const dn = parseOptionalNumber(input.diameterMm, 25, 2000, { allowDecimal: false });
    if (dn.invalid) {
      warnings.push(
        lang === 'en'
          ? 'Diameter ignored: please enter a whole number in mm between 25 and 2000 (e.g., 80, 100, 150).'
          : 'Durchmesser ignoriert: bitte eine ganze Zahl in mm zwischen 25 und 2000 angeben (z. B. 80, 100, 150).'
      );
    } else if (dn.value) {
      tags['fire_hydrant:diameter'] = dn.value;
    }

    const pos = cleanText(input.position, 32).toLowerCase();
    if (pos) {
      if (HYDRANT_POSITIONS.has(pos)) {
        tags['fire_hydrant:position'] = pos;
      } else {
        warnings.push(
          lang === 'en'
            ? `Unknown hydrant position ignored: “${pos}”.`
            : `Unbekannte Hydranten-Lage ignoriert: „${pos}“.`
        );
      }
    }

    const couplings = cleanText(input.couplings, 32);
    if (couplings) {
      tags['fire_hydrant:couplings'] = couplings;
    }
  } else if (objectType === 'suction_point') {
    tags.emergency = 'suction_point';
  } else if (objectType === 'water_tank') {
    tags.emergency = 'water_tank';
    const vol = parseOptionalNumber(input.volumeM3, 0.1, 1_000_000, { allowDecimal: true });
    if (vol.invalid) {
      warnings.push(
        lang === 'en'
          ? 'Volume ignored: please enter a positive number in m³ (e.g., 100).'
          : 'Volumen ignoriert: bitte eine positive Zahl in m³ angeben (z. B. 100).'
      );
    } else if (vol.value) {
      tags['water_tank:volume'] = vol.value;
    }
    const loc = cleanText(input.tankLocation, 32).toLowerCase();
    if (loc && TANK_LOCATIONS.has(loc)) {
      tags.location = loc;
      if (loc === 'surface') tags.man_made = 'storage_tank';
    }
  } else if (objectType === 'fire_water_pond') {
    tags.emergency = 'fire_water_pond';
    tags.natural = 'water';
    tags.water = 'pond';
  } else if (objectType === 'defibrillator') {
    tags.emergency = 'defibrillator';
    if (input.indoor === true || input.indoor === 'yes') tags.indoor = 'yes';
    else if (input.indoor === false || input.indoor === 'no') tags.indoor = 'no';

    const defibLoc = cleanText(input.defibLocation, 140);
    if (defibLoc) tags['defibrillator:location'] = defibLoc;

    const hours = cleanText(input.openingHours, 64);
    if (hours) tags.opening_hours = hours;
  } else if (objectType === 'fire_station') {
    tags.amenity = 'fire_station';
    markerType = 'station';
  }

  // Gemeinsame optionale Zusatz-Tags
  const access = cleanText(input.access, 32).toLowerCase();
  if (access && ACCESS_VALUES.has(access) && objectType !== 'fire_station') {
    tags.access = access;
  }

  const ref = cleanText(input.ref, 48);
  if (ref) tags.ref = ref;

  const name = cleanText(input.name, 100);
  if (name) tags.name = name;

  const operator = cleanText(input.operator, 100);
  if (operator) tags.operator = operator;

  const description = cleanText(input.description, 160);
  if (description) tags.description = description;

  const lines = Object.entries(tags).map(([k, v]) => `${k}=${v}`);

  return {
    objectType,
    markerType,
    tags,
    lines,
    warnings
  };
}

/** Formatiert das Ergebnis von `buildOsmTags()` als mehrzeiligen `key=value`-Block zum Kopieren. */
export function formatOsmTags(result) {
  if (!result || !Array.isArray(result.lines)) return '';
  return result.lines.join('\n');
}

/** JSON-Schema-Tool-Definition für die spätere optionale KI-Bedienschicht (`osm_tag_helper`). */
export const OSM_TAG_HELPER_TOOL_SCHEMA = Object.freeze({
  name: 'osm_tag_helper',
  description:
    'Erzeugt validierte OpenStreetMap-Tags (key=value) zum Eintragen von Hydranten, Saugstellen, Löschwasserbehältern, Löschwasserteichen, Defibrillatoren oder Feuerwehrhäusern. Niemals Werte raten – nur übergeben, was der Nutzer nennt.',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['objectType'],
    properties: {
      objectType: {
        type: 'string',
        enum: [...OSM_OBJECT_TYPES],
        description: 'Art des Feuerwehr- oder Löschwasser-Objekts.'
      },
      diameterMm: {
        type: 'integer',
        minimum: 25,
        maximum: 2000,
        description: 'Nur bei Hydranten, falls abgelesen: Leitungsdurchmesser DN in mm (z. B. 80, 100, 150).'
      },
      position: {
        type: 'string',
        enum: ['lane', 'sidewalk', 'parking_lot', 'green'],
        description: 'Nur bei Hydranten: Lage (Fahrbahn, Gehweg, Parkplatz, Grünfläche).'
      },
      volumeM3: {
        type: 'integer',
        minimum: 1,
        maximum: 1000000,
        description: 'Nur bei water_tank: Fassungsvermögen in m³.'
      },
      tankLocation: {
        type: 'string',
        enum: ['underground', 'surface'],
        description: 'Nur bei water_tank: unterirdisch oder oberirdisch.'
      },
      access: {
        type: 'string',
        enum: ['yes', 'permissive', 'private', 'customers'],
        description: 'Zugänglichkeit (z. B. bei Saugstelle, Teich oder Defibrillator).'
      },
      indoor: {
        type: 'boolean',
        description: 'Nur bei defibrillator: im Gebäude (true) oder außen (false).'
      },
      openingHours: {
        type: 'string',
        description: 'Nur bei defibrillator: z. B. "24/7".'
      },
      defibLocation: {
        type: 'string',
        description: 'Nur bei defibrillator: kurze Standortbeschreibung (z. B. "Am Eingang des Feuerwehrhauses").'
      },
      ref: { type: 'string', description: 'Hydranten-Nummer oder Kennung (falls bekannt).' },
      name: { type: 'string', description: 'Name des Objekts (z. B. "FF Musterdorf", "Dorfweiher").' },
      operator: { type: 'string', description: 'Betreiber (z. B. "Gemeinde Musterdorf").' },
      description: { type: 'string', description: 'Kurzer sachlicher Lagehinweis.' }
    }
  }
});
