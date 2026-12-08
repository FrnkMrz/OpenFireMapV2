import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WATER_FILTER,
  WATER_FILTER_TOOL_SCHEMA,
  countFilteredWaterSources,
  filterPoiElements,
  isWaterFilterActive,
  matchesWaterFilter,
  normalizeWaterFilter
} from '../src/js/water-filter.js';

const SAMPLE_ELEMENTS = [
  { id: 1, tags: { emergency: 'fire_hydrant', 'fire_hydrant:type': 'pillar', 'fire_hydrant:diameter': '100' } },
  { id: 2, tags: { emergency: 'fire_hydrant', 'fire_hydrant:type': 'underground', 'fire_hydrant:diameter': '80' } },
  { id: 3, tags: { emergency: 'fire_hydrant', 'fire_hydrant:type': 'underground' } }, // ohne DN
  { id: 4, tags: { emergency: 'fire_hydrant', 'fire_hydrant:type': 'pillar', diameter: '150' } },
  { id: 5, tags: { emergency: 'suction_point' } },
  { id: 6, tags: { emergency: 'cistern', volume: '80' } },
  { id: 7, tags: { emergency: 'fire_water_pond' } },
  { id: 8, tags: { amenity: 'fire_station' } },
  { id: 9, tags: { emergency: 'defibrillator' } }
];

describe('water-filter.js', () => {
  it('ist im Standardzustand inaktiv und lässt alle Elemente unverändert durch', () => {
    expect(isWaterFilterActive(DEFAULT_WATER_FILTER)).toBe(false);
    expect(filterPoiElements(SAMPLE_ELEMENTS, DEFAULT_WATER_FILTER)).toBe(SAMPLE_ELEMENTS);
  });

  it('filtert nach Art (Überflur, Unterflur, offenes Löschwasser/Behälter inkl. cistern)', () => {
    expect(filterPoiElements(SAMPLE_ELEMENTS, { kind: 'pillar', diameter: 'all' }).map((e) => e.id)).toEqual([1, 4]);
    expect(filterPoiElements(SAMPLE_ELEMENTS, { kind: 'underground', diameter: 'all' }).map((e) => e.id)).toEqual([2, 3]);
    expect(filterPoiElements(SAMPLE_ELEMENTS, { kind: 'water_open', diameter: 'all' }).map((e) => e.id)).toEqual([5, 6, 7]);
  });

  it('findet gezielt Hydranten „ohne Durchmesser“ für die OSM-Datenpflege (ohne Teiche/Saugstellen)', () => {
    const missing = filterPoiElements(SAMPLE_ELEMENTS, { kind: 'all', diameter: 'missing' });
    expect(missing.map((e) => e.id)).toEqual([3]);
  });

  it('filtert ehrlich nach Mindest-DN (unbekannte DN werden nicht geraten)', () => {
    expect(filterPoiElements(SAMPLE_ELEMENTS, { kind: 'all', diameter: '80' }).map((e) => e.id)).toEqual([1, 2, 4]);
    expect(filterPoiElements(SAMPLE_ELEMENTS, { kind: 'all', diameter: '100' }).map((e) => e.id)).toEqual([1, 4]);
    expect(filterPoiElements(SAMPLE_ELEMENTS, { kind: 'all', diameter: '150' }).map((e) => e.id)).toEqual([4]);
    expect(matchesWaterFilter(SAMPLE_ELEMENTS[2], { kind: 'all', diameter: '80' })).toBe(false);
  });

  it('zählt passende und gesamte Wasserstellen korrekt (auch mit Viewport-Filter) und normalisiert ungültige Eingaben', () => {
    expect(countFilteredWaterSources(SAMPLE_ELEMENTS, { kind: 'all', diameter: '100' })).toEqual({
      matching: 2,
      total: 7
    });
    expect(
      countFilteredWaterSources(SAMPLE_ELEMENTS, { kind: 'all', diameter: '100' }, {
        inBounds: (el) => el.id <= 3
      })
    ).toEqual({
      matching: 1,
      total: 3
    });
    expect(normalizeWaterFilter({ kind: 'bogus', diameter: '999' })).toEqual(DEFAULT_WATER_FILTER);
    expect(WATER_FILTER_TOOL_SCHEMA.name).toBe('filter_water_sources');
  });
});
