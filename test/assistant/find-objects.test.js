import { describe, it, expect } from 'vitest';
import {
  findObjects,
  classifyOsmElement,
  formatFindObjectsSummary
} from '../../src/js/assistant/find-objects.js';
import { GAP_MISSING, GAP_PRESENT, GAP_UNKNOWN } from '../../src/js/photos/photo-gaps.js';

const ANCHOR = { lat: 49.5000, lon: 11.3000 };

const SAMPLE_ELEMENTS = [
  {
    type: 'node',
    id: 1,
    lat: 49.5005,
    lon: 11.3002,
    tags: { emergency: 'fire_hydrant', 'fire_hydrant:type': 'underground', 'fire_hydrant:diameter': '100', ref: 'H12' }
  },
  {
    type: 'node',
    id: 2,
    lat: 49.5002,
    lon: 11.3001,
    tags: { emergency: 'fire_hydrant', 'fire_hydrant:type': 'pillar', 'fire_hydrant:diameter': '80' }
  },
  {
    type: 'node',
    id: 3,
    lat: 49.5015,
    lon: 11.3010,
    tags: { emergency: 'fire_hydrant', 'fire_hydrant:type': 'underground' }
  },
  {
    type: 'node',
    id: 4,
    lat: 49.5040,
    lon: 11.3040,
    tags: { emergency: 'suction_point', name: 'Pegnitz-Steg' }
  },
  {
    type: 'way',
    id: 5,
    center: { lat: 49.5060, lon: 11.3060 },
    tags: { emergency: 'cistern', water_tank_volume: '100 m³' }
  },
  {
    type: 'node',
    id: 6,
    lat: 49.5008,
    lon: 11.3005,
    tags: { amenity: 'fire_station', name: 'FF Musterdorf' }
  },
  {
    type: 'node',
    id: 7,
    lat: 49.5003,
    lon: 11.3004,
    tags: { emergency: 'defibrillator', name: 'Rathaus' }
  },
  {
    type: 'node',
    id: 8,
    lat: 49.5001,
    lon: 11.3001,
    tags: { entrance: 'yes' } // kein Fachobjekt -> ignorieren
  }
];

describe('assistant/find-objects', () => {
  it('klassifiziert alle OpenFireMap-Kategorien und ignoriert Fremdobjekte', () => {
    expect(classifyOsmElement(SAMPLE_ELEMENTS[0])).toEqual({ category: 'fire_hydrant', hydrantType: 'underground' });
    expect(classifyOsmElement(SAMPLE_ELEMENTS[4])).toEqual({ category: 'water_tank', hydrantType: null });
    expect(classifyOsmElement(SAMPLE_ELEMENTS[5])).toEqual({ category: 'fire_station', hydrantType: null });
    expect(classifyOsmElement(SAMPLE_ELEMENTS[7])).toBeNull();
  });

  it('findet den nächsten Unterflurhydranten mit mindestens DN 100', () => {
    const res = findObjects({
      elements: SAMPLE_ELEMENTS,
      types: ['fire_hydrant'],
      hydrantType: 'underground',
      minDiameterMm: 100,
      anchor: ANCHOR,
      limit: 1
    });

    expect(res.totalMatched).toBe(1);
    expect(res.matches[0].key).toBe('node:1');
    expect(res.matches[0].diameterMm).toBe(100);
    expect(res.matches[0].distanceM).toBeGreaterThan(0);
    expect(res.matches[0].compassDe).toBeTruthy();
    expect(formatFindObjectsSummary(res)).toContain('Unterflurhydrant (DN 100 · #H12)');
    expect(formatFindObjectsSummary(res)).toContain('Quelle: OpenStreetMap');
  });

  it('findet Hydranten ohne Durchmesser-Angabe (Datenqualitäts-Audit)', () => {
    const res = findObjects({
      elements: SAMPLE_ELEMENTS,
      missingDiameter: true,
      anchor: ANCHOR
    });

    expect(res.totalMatched).toBe(1);
    expect(res.matches[0].key).toBe('node:3');
    expect(formatFindObjectsSummary(res, { missingDiameter: true })).toContain('1 Hydrant(en) ohne Durchmesser-Angabe');
  });

  it('filtert fehlende Fotos strikt auf GAP_MISSING und zählt GAP_UNKNOWN niemals als Lücke', () => {
    const photoGapStates = new Map([
      ['node:1', GAP_PRESENT],
      ['node:2', GAP_MISSING],
      ['node:3', GAP_UNKNOWN],
      ['node:4', GAP_MISSING]
    ]);

    const res = findObjects({
      elements: SAMPLE_ELEMENTS,
      types: ['water_source'],
      missingPhoto: true,
      photoGapStates,
      anchor: ANCHOR
    });

    expect(res.matches.map((m) => m.key)).toEqual(['node:2', 'node:4']);
    expect(formatFindObjectsSummary(res, { missingPhoto: true })).toContain('2 Objekt(e) ohne Foto');
  });

  it('respektiert maxRadiusM und bounds sowie Deduplizierung', () => {
    const res = findObjects({
      elements: [...SAMPLE_ELEMENTS, SAMPLE_ELEMENTS[0]],
      types: ['water_source'],
      anchor: ANCHOR,
      maxRadiusM: 120
    });

    // node:1 (~57 m) und node:2 (~23 m) liegen drin; node:3 (~182 m), node:4, way:5 außerhalb
    expect(res.matches.map((m) => m.key)).toEqual(['node:2', 'node:1']);
  });

  it('listet bei water_source-Übersicht je Kategorie die nächste Stelle mit Entfernung und ehrlichem Gewässer-Hinweis', () => {
    const res = findObjects({
      elements: SAMPLE_ELEMENTS,
      types: ['water_source'],
      anchor: ANCHOR
    });

    const summary = formatFindObjectsSummary(res, { types: ['water_source'] });
    expect(summary).toContain('Wasserentnahmestellen gefunden');
    expect(summary).toContain('Überflurhydrant');
    expect(summary).toContain('Saugstelle (Pegnitz-Steg)');
    expect(summary).toContain('Löschwasserbehälter (100 m³)');
    expect(summary).toContain('Allgemeine Flüsse/Seen');
  });

  it('bewahrt bei vielen nahen Hydranten vor dem Abschneiden (limit) je Kategorie den nächsten Treffer', () => {
    const manyHydrants = Array.from({ length: 25 }, (_, i) => ({
      type: 'node',
      id: 1000 + i,
      lat: 49.5001 + i * 0.00005,
      lon: 11.3001,
      tags: { emergency: 'fire_hydrant', 'fire_hydrant:type': 'underground', 'fire_hydrant:diameter': '100' }
    }));
    const farSuction = {
      type: 'node',
      id: 2001,
      lat: 49.5050,
      lon: 11.3050,
      tags: { emergency: 'suction_point', name: 'Mühlbach' }
    };
    const farPond = {
      type: 'node',
      id: 2002,
      lat: 49.5060,
      lon: 11.3060,
      tags: { emergency: 'fire_water_pond', name: 'Dorfweiher' }
    };

    const res = findObjects({
      elements: [...manyHydrants, farSuction, farPond],
      types: ['water_source'],
      anchor: ANCHOR,
      limit: 5
    });

    expect(res.totalMatched).toBe(27);
    expect(res.matches).toHaveLength(5);
    const categories = new Set(res.matches.map((m) => m.category));
    expect(categories.has('fire_hydrant')).toBe(true);
    expect(categories.has('suction_point')).toBe(true);
    expect(categories.has('fire_water_pond')).toBe(true);
  });

  it('meldet ehrlich, wenn keine Treffer vorliegen', () => {
    const res = findObjects({
      elements: SAMPLE_ELEMENTS,
      types: ['fire_water_pond'],
      anchor: ANCHOR
    });

    expect(res.totalMatched).toBe(0);
    expect(formatFindObjectsSummary(res)).toContain('Keine passenden Einträge');
  });
});
