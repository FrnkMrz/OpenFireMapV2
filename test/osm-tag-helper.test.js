import { describe, expect, it } from 'vitest';
import {
  OSM_OBJECT_TYPES,
  OSM_TAG_HELPER_TOOL_SCHEMA,
  buildOsmTags,
  formatOsmTags
} from '../src/js/osm-tag-helper.js';

describe('osm-tag-helper.js', () => {
  it('erzeugt validierte Tags für Überflur- und Unterflurhydranten inkl. DN, Lage & Bauform', () => {
    const pillar = buildOsmTags({
      objectType: 'pillar',
      diameterMm: 'DN 100',
      position: 'sidewalk',
      style: 'dry_barrel',
      ref: 'H12'
    });

    expect(pillar.warnings).toEqual([]);
    expect(pillar.markerType).toBe('pillar');
    expect(pillar.tags).toEqual({
      emergency: 'fire_hydrant',
      'fire_hydrant:type': 'pillar',
      'pillar:type': 'dry_barrel',
      'fire_hydrant:diameter': '100',
      'fire_hydrant:position': 'sidewalk',
      ref: 'H12'
    });
    expect(formatOsmTags(pillar)).toContain('fire_hydrant:diameter=100');

    const wsh = buildOsmTags({
      objectType: 'underground',
      style: 'wsh',
      diameterMm: 80
    });
    expect(wsh.tags['fire_hydrant:style']).toBe('wsh');
    expect(wsh.tags['fire_hydrant:diameter']).toBe('80');
  });

  it('erzeugt Tags für Löschwasserbehälter, Teich, Saugstelle, Defibrillator und Feuerwehrhaus', () => {
    const tank = buildOsmTags({
      objectType: 'water_tank',
      volumeM3: '120 m³',
      tankLocation: 'surface',
      name: 'Behälter Nord'
    });
    expect(tank.tags).toEqual({
      emergency: 'water_tank',
      'water_tank:volume': '120',
      location: 'surface',
      man_made: 'storage_tank',
      name: 'Behälter Nord'
    });

    const pond = buildOsmTags({ objectType: 'fire_water_pond', access: 'yes', name: 'Dorfweiher' });
    expect(pond.tags).toEqual({
      emergency: 'fire_water_pond',
      natural: 'water',
      water: 'pond',
      access: 'yes',
      name: 'Dorfweiher'
    });

    const defib = buildOsmTags({
      objectType: 'defibrillator',
      indoor: 'no',
      defibLocation: 'Am Eingang',
      openingHours: '24/7',
      access: 'yes'
    });
    expect(defib.tags).toEqual({
      emergency: 'defibrillator',
      indoor: 'no',
      'defibrillator:location': 'Am Eingang',
      opening_hours: '24/7',
      access: 'yes'
    });

    const station = buildOsmTags({
      objectType: 'fire_station',
      name: 'FF Musterdorf',
      operator: 'Gemeinde Musterdorf',
      access: 'private' // bei Feuerwehrhaus nicht als access-Tag ausgeben
    });
    expect(station.markerType).toBe('station');
    expect(station.tags).toEqual({
      amenity: 'fire_station',
      name: 'FF Musterdorf',
      operator: 'Gemeinde Musterdorf'
    });
  });

  it('weist unplausible Werte mit Warnung ab und bereinigt Zeilenumbrüche', () => {
    const res = buildOsmTags({
      objectType: 'pillar',
      diameterMm: '5',
      position: 'roof',
      ref: 'H1\nmalicious=yes'
    });

    expect(res.tags['fire_hydrant:diameter']).toBeUndefined();
    expect(res.tags['fire_hydrant:position']).toBeUndefined();
    expect(res.tags.ref).toBe('H1 malicious=yes');
    expect(res.warnings).toHaveLength(2);

    // Nachkommastellen bei Volumen exakt erhalten (nicht still runden)
    const fracTank = buildOsmTags({ objectType: 'water_tank', volumeM3: '1,5 m³' });
    expect(fracTank.tags['water_tank:volume']).toBe('1.5');
    expect(fracTank.warnings).toEqual([]);

    // Nachkommastellen bei DN mit Warnung abweisen statt still zu runden
    const fracDn = buildOsmTags({ objectType: 'pillar', diameterMm: '100.5' });
    expect(fracDn.tags['fire_hydrant:diameter']).toBeUndefined();
    expect(fracDn.warnings).toHaveLength(1);
  });

  it('exportiert ein gültiges Tool-Schema für alle unterstützten Objekttypen', () => {
    expect(OSM_TAG_HELPER_TOOL_SCHEMA.name).toBe('osm_tag_helper');
    expect(OSM_TAG_HELPER_TOOL_SCHEMA.parameters.required).toEqual(['objectType']);
    expect(OSM_TAG_HELPER_TOOL_SCHEMA.parameters.properties.objectType.enum).toEqual([...OSM_OBJECT_TYPES]);
  });
});
