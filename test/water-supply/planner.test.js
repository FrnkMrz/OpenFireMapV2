import { describe, expect, it } from 'vitest';
import { formatPlanSummary, planWaterSupply, reverseGeocodePlace, WATER_SUPPLY_TOOL_SCHEMA } from '../../src/js/water-supply/index.js';

describe('planner & tool-schema', () => {
  it('orchestriert Routing, Höhenprofil, Hydraulik und Doppel-B-Vergleich sauber offline', async () => {
    const plan = await planWaterSupply({
      from: { lat: 49.54, lon: 11.337, label: 'Saugstelle Weiher' },
      to: { lat: 49.549, lon: 11.337, label: 'Bauernhof Berg' }, // ~1.000 m Richtung Nord
      flowLpm: 800,
      lines: 1,
      routeMode: 'direct',
      elevationProvider: async (pts) => ({
        samples: pts.map((p) => ({ ...p, elevationM: 380 + (p.distanceM / 1000) * 20 })),
        tilesLoaded: 1,
        source: 'Test DEM'
      })
    });

    expect(plan.direction.compassDe).toBe('Nord');
    expect(plan.stats.totalDistanceM).toBeGreaterThan(980);
    expect(plan.stats.pumpCount).toBeGreaterThanOrEqual(3);
    expect(plan.alternativeDoubleB).not.toBeNull();
    expect(plan.alternativeDoubleB.pumpsSaved).toBeGreaterThanOrEqual(1);

    const summary = formatPlanSummary(plan);
    expect(summary).toContain('Einfach-B-Leitung: Saugstelle Weiher → Bauernhof Berg');
    expect(summary).toContain('Tipp Doppel-B:');
  });

  it('fällt bei OSRM-Fehler sanft auf Luftlinie zurück und meldet einen Hinweis', async () => {
    const failingFetch = async () => {
      throw new Error('Netzwerk aus');
    };
    const plan = await planWaterSupply({
      from: { lat: 49.54, lon: 11.337 },
      to: { lat: 49.542, lon: 11.337 },
      routeMode: 'road',
      fetchImpl: failingFetch,
      elevationProvider: async (pts) => ({
        samples: pts.map((p) => ({ ...p, elevationM: 380 })),
        tilesLoaded: 1,
        source: 'Test DEM'
      })
    });

    expect(plan.route.mode).toBe('direct');
    expect(plan.warnings.some((w) => w.type === 'route_fallback')).toBe(true);
  });

  it('nutzt BRouter Custom-Profil (Feld- & Waldwege) und parst GeoJSON-Koordinaten', async () => {
    const calls = [];
    const mockFetch = async (url, opts) => {
      calls.push({ url, method: opts?.method || 'GET' });
      if (url.endsWith('/profile')) {
        return { ok: true, json: async () => ({ profileid: 'custom_test_tracks' }) };
      }
      return {
        ok: true,
        json: async () => ({
          features: [
            {
              geometry: {
                coordinates: [
                  [11.3605, 49.5421, 360],
                  [11.366, 49.541, 400],
                  [11.3718, 49.5402, 440]
                ]
              }
            }
          ]
        })
      };
    };

    const plan = await planWaterSupply({
      from: { lat: 49.5421, lon: 11.3605, label: 'Kersbach' },
      to: { lat: 49.5402, lon: 11.3718, label: 'Weißenbach' },
      routeMode: 'tracks',
      fetchImpl: mockFetch,
      elevationProvider: async (pts) => ({
        samples: pts.map((p) => ({ ...p, elevationM: 360 + (p.distanceM / 900) * 80 })),
        tilesLoaded: 1,
        source: 'Test DEM'
      })
    });

    expect(calls[0].method).toBe('POST');
    expect(calls[1].url).toContain('profile=custom_test_tracks');
    expect(plan.route.source).toContain('BRouter');
    expect(plan.route.mode).toBe('tracks');
  });

  it('hängt angefragte Start- und Zielpunkte an, wenn der Router auf einen entfernten Weg snapt', async () => {
    const mockFetch = async (url) => {
      if (url.endsWith('/profile')) {
        return { ok: true, json: async () => ({ profileid: 'custom_snap_test' }) };
      }
      // Router snapt Start und Ziel jeweils ~50 m nach innen
      return {
        ok: true,
        json: async () => ({
          features: [
            {
              geometry: {
                coordinates: [
                  [11.361, 49.542],
                  [11.371, 49.5403]
                ]
              }
            }
          ]
        })
      };
    };

    const from = { lat: 49.5425, lon: 11.3602, label: 'Bach' };
    const to = { lat: 49.5398, lon: 11.372, label: 'Ziel' };
    const plan = await planWaterSupply({
      from,
      to,
      routeMode: 'tracks',
      fetchImpl: mockFetch,
      elevationProvider: async (pts) => ({
        samples: pts.map((p) => ({ ...p, elevationM: 380 })),
        tilesLoaded: 1,
        source: 'Test DEM'
      })
    });

    expect(plan.route.points[0]).toEqual({ lat: from.lat, lon: from.lon });
    expect(plan.route.points[plan.route.points.length - 1]).toEqual({ lat: to.lat, lon: to.lon });
    expect(plan.pumps[0].lat).toBeCloseTo(from.lat, 5);
    expect(plan.pumps[0].lon).toBeCloseTo(from.lon, 5);
  });

  it('exportiert ein gültiges KI-Tool-Schema mit Datenschutz-Platzhalter user_location', () => {
    expect(WATER_SUPPLY_TOOL_SCHEMA.name).toBe('plan_water_supply');
    expect(WATER_SUPPLY_TOOL_SCHEMA.parameters.required).toEqual(['from', 'to']);
    expect(WATER_SUPPLY_TOOL_SCHEMA.parameters.properties.from.properties.type.enum).toContain('user_location');
  });

  it('reverseGeocodePlace übernimmt Straßennamen nur innerhalb 50 m, sonst GPS-Koordinate (mit „bei Ort“)', async () => {
    // Treffer ~15 m entfernt → Straßenname + Ort
    const nearFetch = async () => ({
      ok: true,
      json: async () => ({
        features: [
          {
            geometry: { coordinates: [11.3606, 49.5421] },
            properties: { street: 'Alter Hof', district: 'Kersbach' }
          }
        ]
      })
    });
    const nearLabel = await reverseGeocodePlace(49.5421, 11.3605, { fetchImpl: nearFetch });
    expect(nearLabel).toBe('Alter Hof, Kersbach');

    // Treffer ~350 m entfernt (z. B. Waldgebiet) → GPS-Koordinate primär + "(bei Kersbach)"
    const farFetch = async () => ({
      ok: true,
      json: async () => ({
        features: [
          {
            geometry: { coordinates: [11.365, 49.5421] },
            properties: { street: 'Dorfstraße', district: 'Kersbach' }
          }
        ]
      })
    });
    const farLabel = await reverseGeocodePlace(49.5421, 11.3605, { fetchImpl: farFetch });
    expect(farLabel).toBe('49.54210, 11.36050 (bei Kersbach)');

    // Treffer > 50 m ohne Ort → reine GPS-Koordinate
    const bareFetch = async () => ({
      ok: true,
      json: async () => ({
        features: [{ geometry: { coordinates: [11.365, 49.5421] }, properties: { street: 'Waldweg' } }]
      })
    });
    const bareLabel = await reverseGeocodePlace(49.5421, 11.3605, { fetchImpl: bareFetch });
    expect(bareLabel).toBe('49.54210, 11.36050');
  });

  it('reverseGeocodePlace fällt bei Photon-Timeout automatisch auf Nominatim zurück', async () => {
    const fallbackFetch = async (url) => {
      if (url.includes('photon.komoot.io')) {
        throw new Error('The operation timed out.');
      }
      return {
        ok: true,
        json: async () => ({
          lat: '49.5468',
          lon: '11.3387',
          boundingbox: ['49.5465', '49.5471', '11.3384', '11.3390'],
          address: { road: 'Schnaittacher Weg', house_number: '5', village: 'Rollhofen' }
        })
      };
    };

    const label = await reverseGeocodePlace(49.5468, 11.3387, { fetchImpl: fallbackFetch });
    expect(label).toBe('Schnaittacher Weg 5, Rollhofen');
  });
});
