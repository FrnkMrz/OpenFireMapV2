import { describe, it, expect } from 'vitest';
import { buildOsmTags, formatOsmTagsSummary } from '../../src/js/assistant/osm-tags.js';

describe('assistant/osm-tags', () => {
  it('erzeugt validierte Tags für einen Überflurhydranten mit DN 100 am Gehweg', () => {
    const res = buildOsmTags({
      objectType: 'fire_hydrant',
      hydrantType: 'pillar',
      diameterMm: 100,
      position: 'sidewalk',
      couplingType: 'storz',
      ref: 'H42'
    });

    expect(res.warnings).toEqual([]);
    expect(res.tags).toEqual({
      emergency: 'fire_hydrant',
      'fire_hydrant:type': 'pillar',
      'fire_hydrant:diameter': '100',
      'fire_hydrant:position': 'sidewalk',
      'fire_hydrant:coupling_type': 'Storz',
      ref: 'H42'
    });
    expect(res.copyText).toContain('fire_hydrant:diameter=100');
    expect(formatOsmTagsSummary(res)).toContain('OSM-Tags zum Kopieren:');
  });

  it('warnt bei unplausiblem Durchmesser und setzt ihn nicht', () => {
    const res = buildOsmTags({
      objectType: 'fire_hydrant',
      hydrantType: 'underground',
      diameterMm: 99999
    });

    expect(res.tags['fire_hydrant:diameter']).toBeUndefined();
    expect(res.warnings.length).toBe(1);
    expect(res.warnings[0]).toContain('unplausibel');
  });

  it('unterstützt Löschwasserbehälter mit Volumen und AED mit indoor', () => {
    const tank = buildOsmTags({ objectType: 'water_tank', volumeM3: '120 m³' });
    expect(tank.tags).toEqual({ emergency: 'water_tank', water_tank_volume: '120' });

    const aed = buildOsmTags({ objectType: 'defibrillator', indoor: false, name: 'Feuerwehrhaus' });
    expect(aed.tags).toEqual({ emergency: 'defibrillator', indoor: 'no', name: 'Feuerwehrhaus' });
  });

  it('wirft Fehler bei unbekanntem Objekttyp', () => {
    expect(() => buildOsmTags({ objectType: 'unknown_thing' })).toThrow(/Unbekannter Objekttyp/);
  });
});
