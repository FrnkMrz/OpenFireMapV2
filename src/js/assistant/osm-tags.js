/**
 * ==========================================================================================
 * DATEI: assistant/osm-tags.js
 * ZWECK: Deterministischer OSM-Tag-Helfer für Feuerwehr-Objekte (Stufe 1 / KI-Tool).
 * ==========================================================================================
 * Erzeugt validierte OpenStreetMap-Tags zum Kopieren (z. B. für iD, JOSM, StreetComplete/Every Door).
 * Rät niemals fehlende Werte und liefert klare Hinweise bei unplausiblen Eingaben.
 */

import { parseDiameterMm, parseVolumeM3 } from '../water-supply/compare.js';

const VALID_HYDRANT_TYPES = new Set(['pillar', 'underground', 'wall', 'pipe']);
const VALID_POSITIONS = new Set(['lane', 'parking_lot', 'sidewalk', 'green']);
const VALID_COUPLINGS = new Set(['Storz', 'Barcelona', 'Guillemin', 'UNI', 'BS336']);

/**
 * Erzeugt validierte OSM-Tags für ein Feuerwehr-Objekt.
 *
 * @param {object} input
 * @param {'fire_hydrant'|'suction_point'|'water_tank'|'fire_water_pond'|'fire_station'|'defibrillator'} input.objectType
 * @param {'pillar'|'underground'|'wall'|'pipe'} [input.hydrantType]
 * @param {number|string} [input.diameterMm]
 * @param {'lane'|'parking_lot'|'sidewalk'|'green'} [input.position]
 * @param {number|string} [input.volumeM3]
 * @param {string} [input.couplingType]
 * @param {string} [input.ref]
 * @param {string} [input.name]
 * @param {boolean} [input.indoor]
 */
export function buildOsmTags(input = {}) {
  const objectType = String(input.objectType || '').trim().toLowerCase();
  const tags = {};
  const warnings = [];
  const helpPath = '/symbols/';

  switch (objectType) {
    case 'fire_hydrant': {
      tags.emergency = 'fire_hydrant';
      const hType = input.hydrantType ? String(input.hydrantType).trim().toLowerCase() : '';
      if (hType) {
        if (VALID_HYDRANT_TYPES.has(hType)) {
          tags['fire_hydrant:type'] = hType;
        } else {
          warnings.push(`Unbekannte Hydrantenart „${hType}“ ignoriert (erlaubt: pillar, underground, wall, pipe).`);
        }
      }

      if (input.diameterMm != null && String(input.diameterMm).trim() !== '') {
        const dn = parseDiameterMm(input.diameterMm);
        if (dn != null) {
          tags['fire_hydrant:diameter'] = String(dn);
        } else {
          warnings.push(`Durchmesser „${input.diameterMm}“ ist unplausibel (erwartet 25–2000 mm) und wurde nicht gesetzt.`);
        }
      }

      if (input.position) {
        const pos = String(input.position).trim().toLowerCase();
        if (VALID_POSITIONS.has(pos)) {
          tags['fire_hydrant:position'] = pos;
        } else {
          warnings.push(`Unbekannte Lage „${pos}“ ignoriert (erlaubt: lane, parking_lot, sidewalk, green).`);
        }
      }

      if (input.couplingType) {
        const c = String(input.couplingType).trim();
        const matched = [...VALID_COUPLINGS].find((v) => v.toLowerCase() === c.toLowerCase());
        if (matched) {
          tags['fire_hydrant:coupling_type'] = matched;
        } else {
          warnings.push(`Unbekannter Kupplungstyp „${c}“ ignoriert.`);
        }
      }
      break;
    }

    case 'suction_point': {
      tags.emergency = 'suction_point';
      break;
    }

    case 'water_tank': {
      tags.emergency = 'water_tank';
      if (input.volumeM3 != null && String(input.volumeM3).trim() !== '') {
        const vol = parseVolumeM3(input.volumeM3);
        if (vol != null) {
          tags.water_tank_volume = String(vol);
        } else {
          warnings.push(`Volumen „${input.volumeM3}“ ist unplausibel und wurde nicht gesetzt.`);
        }
      }
      break;
    }

    case 'fire_water_pond': {
      tags.emergency = 'fire_water_pond';
      break;
    }

    case 'fire_station': {
      tags.amenity = 'fire_station';
      break;
    }

    case 'defibrillator': {
      tags.emergency = 'defibrillator';
      if (typeof input.indoor === 'boolean') {
        tags.indoor = input.indoor ? 'yes' : 'no';
      }
      break;
    }

    default:
      throw new Error(`Unbekannter Objekttyp für OSM-Tag-Helfer: "${objectType}"`);
  }

  if (typeof input.ref === 'string' && input.ref.trim()) {
    tags.ref = input.ref.trim().slice(0, 64);
  }
  if (typeof input.name === 'string' && input.name.trim()) {
    tags.name = input.name.trim().slice(0, 120);
  }

  const lines = Object.entries(tags).map(([k, v]) => `${k}=${v}`);
  return {
    objectType,
    tags,
    lines,
    copyText: lines.join('\n'),
    warnings,
    helpPath
  };
}

/**
 * Formatiert die erzeugten OSM-Tags kompakt für die Fast-Path-Ergebniskarte.
 *
 * @param {ReturnType<typeof buildOsmTags>} result
 * @returns {string}
 */
export function formatOsmTagsSummary(result) {
  const parts = [`OSM-Tags zum Kopieren:\n${result.copyText}`];
  if (result.warnings.length) {
    parts.push(`Hinweis: ${result.warnings.join(' ')}`);
  }
  return parts.join('\n');
}
