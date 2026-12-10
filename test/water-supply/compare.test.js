import { describe, expect, it, vi } from 'vitest';
import {
  COMPARE_WATER_SOURCES_TOOL_SCHEMA,
  compareWaterSources,
  extractWaterSources,
  formatComparisonSummary,
  isWaterSourceElement,
  parseDiameterMm,
  parseVolumeM3,
  selectWaterSourceCandidates
} from '../../src/js/water-supply/index.js';

describe('water-supply/compare.js', () => {
  it('parst Durchmesser (DN) und Volumen konservativ und rät niemals bei fehlenden Angaben', () => {
    expect(parseDiameterMm('100')).toBe(100);
    expect(parseDiameterMm('DN 150')).toBe(150);
    expect(parseDiameterMm('80 mm')).toBe(80);
    expect(parseDiameterMm('')).toBeNull();
    expect(parseDiameterMm(null)).toBeNull();
    expect(parseDiameterMm('unbekannt')).toBeNull();
    expect(parseDiameterMm('5')).toBeNull();

    expect(parseVolumeM3('100')).toBe(100);
    expect(parseVolumeM3('45 m³')).toBe(45);
    expect(parseVolumeM3('0')).toBeNull();
    expect(parseVolumeM3('viel')).toBeNull();
  });

  it('filtert Wasserentnahmestellen sauber aus OSM-Elementen (ohne Wachen und AEDs)', () => {
    const raw = [
      { type: 'node', id: 1, lat: 49.54, lon: 11.36, tags: { emergency: 'fire_hydrant', 'fire_hydrant:type': 'pillar', 'fire_hydrant:diameter': '100', ref: 'H12' } },
      { type: 'way', id: 2, center: { lat: 49.541, lon: 11.361 }, tags: { emergency: 'fire_water_pond', name: 'Dorfweiher' } },
      { type: 'node', id: 3, lat: 49.542, lon: 11.362, tags: { emergency: 'suction_point' } },
      { type: 'node', id: 4, lat: 49.543, lon: 11.363, tags: { emergency: 'water_tank', 'water_tank:volume': '120' } },
      { type: 'node', id: 5, lat: 49.544, lon: 11.364, tags: { amenity: 'fire_station', name: 'FF Musterdorf' } },
      { type: 'node', id: 6, lat: 49.545, lon: 11.365, tags: { emergency: 'defibrillator' } }
    ];

    expect(isWaterSourceElement(raw[0])).toBe(true);
    expect(isWaterSourceElement(raw[4])).toBe(false);
    expect(isWaterSourceElement(raw[5])).toBe(false);

    const sources = extractWaterSources(raw);
    expect(sources).toHaveLength(4);
    expect(sources[0]).toMatchObject({
      id: 'node/1',
      kind: 'pillar',
      diameterMm: 100,
      ref: 'H12',
      label: 'Überflurhydrant DN 100 (H12)'
    });
    expect(sources[1]).toMatchObject({
      id: 'way/2',
      kind: 'fire_water_pond',
      diameterMm: null,
      label: 'Löschwasserteich (Dorfweiher)'
    });
    expect(sources[3]).toMatchObject({
      id: 'node/4',
      kind: 'water_tank',
      volumeM3: 120
    });
  });

  it('wählt Kandidaten nach Luftlinie, Radius-Limit und Deduplizierung (< 5 m) aus', () => {
    const target = { lat: 49.54, lon: 11.36 };
    const elements = [
      { type: 'node', id: 10, lat: 49.541, lon: 11.36, tags: { emergency: 'fire_hydrant' } }, // ~111 m
      { type: 'node', id: 11, lat: 49.54101, lon: 11.36, tags: { emergency: 'fire_hydrant' } }, // < 5 m Duplikat
      { type: 'node', id: 12, lat: 49.545, lon: 11.36, tags: { emergency: 'suction_point' } }, // ~556 m
      { type: 'node', id: 13, lat: 49.59, lon: 11.36, tags: { emergency: 'fire_hydrant' } } // > 5 km (außerhalb Radius)
    ];

    const picked = selectWaterSourceCandidates(elements, target, { maxCandidates: 5, maxRadiusM: 2000 });
    expect(picked.map((p) => p.source.id)).toEqual(['node/10', 'node/12']);
  });

  it('sortiert im Vergleich nach Pumpenanzahl, dann Schlauchlänge (flache Quelle schlägt steile kürzere)', async () => {
    const target = { lat: 49.55, lon: 11.36, label: 'Übungsobjekt Berg' };
    const elements = [
      // Quelle A: 600 m Luftlinie, aber 110 Hm steil bergauf -> braucht mehr Pumpen
      { type: 'node', id: 1, lat: 49.5446, lon: 11.36, tags: { emergency: 'fire_hydrant', 'fire_hydrant:type': 'underground', 'fire_hydrant:diameter': '80' } },
      // Quelle B: 700 m Luftlinie, aber eben -> braucht weniger Pumpen
      { type: 'node', id: 2, lat: 49.5563, lon: 11.36, tags: { emergency: 'suction_point', name: 'Weiher Nord' } }
    ];

    const progressEvents = [];
    const elevationProvider = vi.fn(async (pts) => {
      // Quelle A liegt südlich von target (lat < 49.55) -> steiler Anstieg 300 m -> 410 m
      const isSouthSource = pts[0].lat < 49.55;
      const total = pts[pts.length - 1].distanceM || 1;
      return {
        samples: pts.map((p) => ({
          ...p,
          elevationM: isSouthSource ? 300 + (p.distanceM / total) * 110 : 410
        })),
        tilesLoaded: 1,
        source: 'Test DEM'
      };
    });

    const comparison = await compareWaterSources({
      target,
      sources: elements,
      routeMode: 'direct',
      flowLpm: 800,
      lines: 1,
      elevationProvider,
      onProgress: (ev) => progressEvents.push(ev)
    });

    expect(comparison.candidatesCount).toBe(2);
    expect(comparison.evaluatedCount).toBe(2);
    expect(progressEvents).toHaveLength(2);
    // Quelle B (Weiher Nord, eben) landet vor Quelle A (steil bergauf), weil weniger Pumpen nötig sind
    expect(comparison.results[0].source.id).toBe('node/2');
    expect(comparison.results[1].source.id).toBe('node/1');
    expect(comparison.results[0].plan.stats.pumpCount).toBeLessThan(comparison.results[1].plan.stats.pumpCount);

    const summary = formatComparisonSummary(comparison);
    expect(summary).toContain('Wasserstellen-Vergleich für Übungsobjekt Berg');
    expect(summary).toContain('Saugstelle (Weiher Nord) [DN unbekannt]');
    expect(summary).toContain('Unterflurhydrant DN 80 [DN 80]');
    expect(summary).toContain('Auswahl der Wasserentnahmestelle ist Einsatztaktik');
  });

  it('bricht nicht ab, wenn ein einzelner Kandidat fehlschlägt, und exportiert das Tool-Schema', async () => {
    let call = 0;
    const comparison = await compareWaterSources({
      target: { lat: 49.55, lon: 11.36, label: 'Ziel' },
      sources: [
        { id: 's1', lat: 49.551, lon: 11.36, label: 'Hydrant 1' },
        { id: 's2', lat: 49.552, lon: 11.36, label: 'Hydrant 2' }
      ],
      routeMode: 'direct',
      elevationProvider: async (pts) => {
        call++;
        if (call === 1) throw new Error('DEM-Fehler');
        return { samples: pts.map((p) => ({ ...p, elevationM: 380 })), tilesLoaded: 1, source: 'Test DEM' };
      }
    });

    expect(comparison.evaluatedCount).toBe(1);
    expect(comparison.results[0].plan).not.toBeNull();
    expect(comparison.results[1].plan).toBeNull();
    expect(comparison.results[1].error).toContain('DEM-Fehler');
    expect(COMPARE_WATER_SOURCES_TOOL_SCHEMA.name).toBe('compare_water_sources');
    expect(COMPARE_WATER_SOURCES_TOOL_SCHEMA.parameters.required).toEqual(['target']);
  });

  it('berücksichtigt emergency=cistern konsistent als water_tank', () => {
    const cistern = {
      type: 'node',
      id: 77,
      lat: 49.541,
      lon: 11.361,
      tags: { emergency: 'cistern', 'water_tank:volume': '80', name: 'Zisterne Sportplatz' }
    };
    expect(isWaterSourceElement(cistern)).toBe(true);
    const [src] = extractWaterSources([cistern]);
    expect(src).toMatchObject({
      id: 'node/77',
      kind: 'water_tank',
      volumeM3: 80,
      label: 'Löschwasserbehälter 80 m³ (Zisterne Sportplatz)'
    });
  });

  it('nutzt im Standardpfad (ohne elevationProvider) sampleElevationProfile mit shared tileProvider', async () => {
    const tileCalls = [];
    const mockTileProvider = vi.fn(async (z, x, y) => {
      tileCalls.push({ z, x, y });
      // Synthetische 256×256-Terrarium-Kachel mit konstanter Höhe (ca. 384 m)
      const data = new Uint8ClampedArray(256 * 256 * 4);
      for (let i = 0; i < data.length; i += 4) {
        data[i] = 129; // R -> (129*256 + 128) - 32768 = 384 m
        data[i + 1] = 128;
        data[i + 2] = 0;
        data[i + 3] = 255;
      }
      return { width: 256, height: 256, data };
    });

    const comparison = await compareWaterSources({
      target: { lat: 49.55, lon: 11.36, label: 'Ziel' },
      sources: [
        { id: 's1', lat: 49.551, lon: 11.36, label: 'Hydrant 1' },
        { id: 's2', lat: 49.552, lon: 11.36, label: 'Hydrant 2' }
      ],
      routeMode: 'direct',
      tileProvider: mockTileProvider
    });

    expect(comparison.evaluatedCount).toBe(2);
    expect(comparison.results.every((r) => r.plan != null && r.error == null)).toBe(true);
    expect(tileCalls.length).toBeGreaterThan(0);
    for (const c of tileCalls) {
      expect(Number.isInteger(c.z)).toBe(true);
      expect(Number.isInteger(c.x)).toBe(true);
      expect(Number.isInteger(c.y)).toBe(true);
    }
  });

  it('sortiert Wasserstellen ohne kritische Hindernisse (z. B. Bahnübergang) vor Kandidaten mit Bahnübergang', async () => {
    const target = { lat: 49.54116, lon: 11.33278, label: 'Einsatzstelle' };
    const sources = [
      // Näher, aber jenseits der Bahnlinie (mit Bahnübergang)
      { id: 'over-tracks', lat: 49.542, lon: 11.3358, label: 'Hydrant Ost (über Gleise)' },
      // Etwas weiter, aber auf gleicher Gleisseite (frei)
      { id: 'same-side', lat: 49.5435, lon: 11.33, label: 'Hydrant West (gleiche Seite)' }
    ];

    const mockFetch = async (url) => {
      if (url.endsWith('/profile')) {
        return { ok: true, json: async () => ({ profileid: 'custom_cmp_obs' }) };
      }
      const isEast = url.includes('11.3358');
      return {
        ok: true,
        json: async () => ({
          features: [
            {
              geometry: {
                coordinates: isEast
                  ? [
                      [11.3358, 49.542],
                      [11.33278, 49.54116]
                    ]
                  : [
                      [11.33, 49.5435],
                      [11.33278, 49.54116]
                    ]
              },
              properties: {
                messages: isEast
                  ? [
                      ['Longitude', 'Latitude', 'Elevation', 'Distance', 'CostPerKm', 'ElevCost', 'TurnCost', 'NodeCost', 'InitialCost', 'WayTags', 'NodeTags'],
                      ['11335234', '49542242', '347', '80', '1000', '0', '0', '0', '0', 'highway=track', 'railway=level_crossing']
                    ]
                  : [
                      ['Longitude', 'Latitude', 'Elevation', 'Distance', 'CostPerKm', 'ElevCost', 'TurnCost', 'NodeCost', 'InitialCost', 'WayTags', 'NodeTags'],
                      ['11331000', '49542000', '350', '340', '1000', '0', '0', '0', '0', 'highway=track', '']
                    ]
              }
            }
          ]
        })
      };
    };

    const res = await compareWaterSources({
      target,
      sources,
      routeMode: 'tracks',
      fetchImpl: mockFetch,
      elevationProvider: async (pts) => ({
        samples: pts.map((p) => ({ ...p, elevationM: 350 })),
        tilesLoaded: 1,
        source: 'Test DEM'
      })
    });

    expect(res.results.map((r) => r.source.id)).toEqual(['same-side', 'over-tracks']);
    expect(formatComparisonSummary(res)).toContain('⚠ Bahnübergang');
  });

  it('bevorzugt ungeprüfte Fallback-Routen nicht gegenüber geprüften Routen mit Bahnübergang', async () => {
    const target = { lat: 49.54116, lon: 11.33278, label: 'Einsatzstelle' };
    const sources = [
      // Ungeprüfter Direct-Fallback (1.000 m, 3 Pumpen)
      { id: 'unchecked-fallback', lat: 49.5502, lon: 11.33278, label: 'Hydrant Nord (Fallback)' },
      // Geprüft, kurz (237 m, 1 Pumpe), aber mit Bahnübergang
      { id: 'checked-crossing', lat: 49.542, lon: 11.3358, label: 'Hydrant Ost (Bahnübergang)' },
      // Geprüft und frei (340 m, 1 Pumpe)
      { id: 'verified-free', lat: 49.5435, lon: 11.33, label: 'Hydrant West (frei)' }
    ];

    const mockFetch = async (url) => {
      if (url.endsWith('/profile')) {
        return { ok: true, json: async () => ({ profileid: 'custom_cmp_fallback' }) };
      }
      if (url.includes('49.5502')) {
        throw new Error('BRouter & OSRM offline');
      }
      const isEast = url.includes('11.3358');
      return {
        ok: true,
        json: async () => ({
          features: [
            {
              geometry: {
                coordinates: isEast
                  ? [
                      [11.3358, 49.542],
                      [11.33278, 49.54116]
                    ]
                  : [
                      [11.33, 49.5435],
                      [11.33278, 49.54116]
                    ]
              },
              properties: {
                messages: isEast
                  ? [
                      ['Longitude', 'Latitude', 'Elevation', 'Distance', 'CostPerKm', 'ElevCost', 'TurnCost', 'NodeCost', 'InitialCost', 'WayTags', 'NodeTags'],
                      ['11335234', '49542242', '347', '80', '1000', '0', '0', '0', '0', 'highway=track', 'railway=level_crossing']
                    ]
                  : [
                      ['Longitude', 'Latitude', 'Elevation', 'Distance', 'CostPerKm', 'ElevCost', 'TurnCost', 'NodeCost', 'InitialCost', 'WayTags', 'NodeTags'],
                      ['11331000', '49542000', '350', '340', '1000', '0', '0', '0', '0', 'highway=track', '']
                    ]
              }
            }
          ]
        })
      };
    };

    const res = await compareWaterSources({
      target,
      sources,
      routeMode: 'tracks',
      fetchImpl: mockFetch,
      elevationProvider: async (pts) => ({
        samples: pts.map((p) => ({ ...p, elevationM: 350 })),
        tilesLoaded: 1,
        source: 'Test DEM'
      })
    });

    expect(res.results.map((r) => r.source.id)).toEqual(['verified-free', 'checked-crossing', 'unchecked-fallback']);
    expect(res.results[0].plan.route.obstaclesChecked).toBe(true);
    expect(res.results[2].plan.route.obstaclesChecked).toBe(false);
  });
});
