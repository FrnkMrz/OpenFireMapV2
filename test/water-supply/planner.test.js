import { describe, expect, it } from 'vitest';
import {
  BROUTER_PROFILE_SW,
  BROUTER_PROFILE_TRACKS,
  extractBrouterObstacles,
  findViaInsertIndex,
  formatPlanSummary,
  planWaterSupply,
  reverseGeocodePlace,
  WATER_SUPPLY_TOOL_SCHEMA
} from '../../src/js/water-supply/index.js';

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

  it('bestraft Bahnübergänge in beiden BRouter-Profilen', () => {
    expect(BROUTER_PROFILE_TRACKS).toContain('railway=level_crossing|crossing');
    expect(BROUTER_PROFILE_SW).toContain('railway=level_crossing|crossing');
    expect(BROUTER_PROFILE_SW).toContain('barrier=bollard');
  });

  it('erkennt Bahnübergang, Autobahn, Furt, Hauptstraße und SW-Schranken aus BRouter-Messages', () => {
    const messages = [
      ['Longitude', 'Latitude', 'Elevation', 'Distance', 'CostPerKm', 'ElevCost', 'TurnCost', 'NodeCost', 'InitialCost', 'WayTags', 'NodeTags'],
      ['11335455', '49542002', '346', '50', '1000', '0', '0', '0', '0', 'highway=residential', ''],
      ['11335234', '49542242', '347', '40', '1000', '0', '0', '0', '0', 'highway=track', 'railway=level_crossing'],
      ['11334500', '49542500', '348', '90', '1800', '0', '0', '0', '0', 'highway=primary', ''],
      ['11334400', '49542550', '348', '30', '1800', '0', '0', '0', '0', 'highway=primary', ''],
      ['11334000', '49542600', '349', '80', '1000', '0', '0', '0', '0', 'highway=track', 'barrier=gate'],
      ['11333500', '49542700', '349', '60', '1000', '0', '0', '0', '0', 'highway=track ford=yes', '']
    ];

    const swObs = extractBrouterObstacles(messages, { mode: 'sw', initialOffsetM: 10 });
    expect(swObs.map((o) => o.type)).toEqual(['railway_crossing', 'major_road', 'barrier', 'ford']);
    expect(swObs[0]).toMatchObject({
      type: 'railway_crossing',
      severity: 'critical',
      label: 'Bahnübergang',
      distanceM: 100
    });
    expect(swObs[0].lat).toBeCloseTo(49.542242, 5);
    expect(swObs[0].lon).toBeCloseTo(11.335234, 5);

    // Im Fuß-/Feldweg-Modus werden reine Fahrzeug-Schranken nicht als SW-Hindernis gemeldet
    const tracksObs = extractBrouterObstacles(messages, { mode: 'tracks' });
    expect(tracksObs.map((o) => o.type)).toEqual(['railway_crossing', 'major_road', 'ford']);

    // Auch kleine Mikrograd-Werte nahe dem Nullmeridian (z. B. London/Greenwich) stets als / 1e6 dekodieren
    const greenwichObs = extractBrouterObstacles([
      ['Longitude', 'Latitude', 'Elevation', 'Distance', 'CostPerKm', 'ElevCost', 'TurnCost', 'NodeCost', 'InitialCost', 'WayTags', 'NodeTags'],
      ['100', '51477928', '10', '45', '1000', '0', '0', '0', '0', 'highway=track', 'railway=level_crossing']
    ]);
    expect(greenwichObs).toHaveLength(1);
    expect(greenwichObs[0].lon).toBeCloseTo(0.0001, 6);
    expect(greenwichObs[0].lat).toBeCloseTo(51.477928, 6);
  });

  it('reicht kritische Hindernisse in plan.obstacles und ganz oben in plan.warnings durch', async () => {
    const mockFetch = async (url) => {
      if (url.endsWith('/profile')) {
        return { ok: true, json: async () => ({ profileid: 'custom_obs_test' }) };
      }
      return {
        ok: true,
        json: async () => ({
          features: [
            {
              geometry: {
                coordinates: [
                  [11.3358, 49.542],
                  [11.335234, 49.542242],
                  [11.33278, 49.54116]
                ]
              },
              properties: {
                messages: [
                  ['Longitude', 'Latitude', 'Elevation', 'Distance', 'CostPerKm', 'ElevCost', 'TurnCost', 'NodeCost', 'InitialCost', 'WayTags', 'NodeTags'],
                  ['11335234', '49542242', '347', '60', '1000', '0', '0', '0', '0', 'highway=track', 'railway=level_crossing'],
                  ['11332780', '49541160', '352', '220', '1000', '0', '0', '0', '0', 'highway=track', '']
                ]
              }
            }
          ]
        })
      };
    };

    const plan = await planWaterSupply({
      from: { lat: 49.542, lon: 11.3358, label: 'Hydrant' },
      to: { lat: 49.54116, lon: 11.33278, label: 'Ziel' },
      routeMode: 'tracks',
      fetchImpl: mockFetch,
      elevationProvider: async (pts) => ({
        samples: pts.map((p) => ({ ...p, elevationM: 350 })),
        tilesLoaded: 1,
        source: 'Test DEM'
      })
    });

    expect(plan.obstacles).toHaveLength(1);
    expect(plan.obstacles[0].type).toBe('railway_crossing');
    expect(plan.warnings[0].type).toBe('railway_crossing');
    expect(plan.warnings[0].severity).toBe('critical');
    expect(formatPlanSummary(plan)).toContain('Bahnübergang');
  });

  it('übergibt viaPoints an BRouter (lonlats=from|v1|to) und OSRM-Fallback', async () => {
    const brouterUrls = [];
    const mockBrouterFetch = async (url) => {
      if (url.endsWith('/profile')) {
        return { ok: true, json: async () => ({ profileid: 'custom_via_test' }) };
      }
      brouterUrls.push(url);
      return {
        ok: true,
        json: async () => ({
          features: [
            {
              geometry: {
                coordinates: [
                  [11.3358, 49.542],
                  [11.3345, 49.5418],
                  [11.3328, 49.5412]
                ]
              }
            }
          ]
        })
      };
    };

    const via = [{ lat: 49.5418, lon: 11.3345 }];
    const plan = await planWaterSupply({
      from: { lat: 49.542, lon: 11.3358, label: 'Hydrant' },
      to: { lat: 49.5412, lon: 11.3328, label: 'Ziel' },
      viaPoints: via,
      routeMode: 'tracks',
      fetchImpl: mockBrouterFetch,
      elevationProvider: async (pts) => ({
        samples: pts.map((p) => ({ ...p, elevationM: 350 })),
        tilesLoaded: 1,
        source: 'Test DEM'
      })
    });

    expect(brouterUrls).toHaveLength(1);
    expect(decodeURIComponent(brouterUrls[0])).toContain('lonlats=11.3358,49.542|11.3345,49.5418|11.3328,49.5412');
    expect(plan.route.viaPoints).toEqual(via);
  });

  it('berechnet eigene Stützpunkt-Strecke im Modus custom direkt über alle viaPoints', async () => {
    const plan = await planWaterSupply({
      from: { lat: 49.54, lon: 11.337, label: 'Hydrant' },
      to: { lat: 49.544, lon: 11.337, label: 'Ziel' },
      viaPoints: [
        { lat: 49.542, lon: 11.34 }, // bewusster Umweg über Brücke / Unterführung
        { lat: 49.543, lon: 11.339 }
      ],
      routeMode: 'custom',
      elevationProvider: async (pts) => ({
        samples: pts.map((p) => ({ ...p, elevationM: 350 })),
        tilesLoaded: 1,
        source: 'Test DEM'
      })
    });

    expect(plan.route.mode).toBe('custom');
    expect(plan.route.obstaclesChecked).toBe(false);
    expect(plan.route.points).toHaveLength(4);
    expect(plan.route.viaPoints).toHaveLength(2);
    // Deutlich länger als direkte ~445 m wegen der Stützpunkte
    expect(plan.stats.totalDistanceM).toBeGreaterThan(600);
    expect(plan.warnings.some((w) => w.type === 'custom_route_notice')).toBe(true);
    expect(formatPlanSummary(plan)).toContain('Eigene Strecke');
  });

  it('ordnet Stützpunkt-Klicks auf gerouteten Umwegen der korrekten Etappe entlang der Route zu', () => {
    const from = { lat: 49.54, lon: 11.33 };
    const via1 = { lat: 49.54, lon: 11.34 };
    const to = { lat: 49.54, lon: 11.35 };
    // Erster Abschnitt (from -> via1) macht einen Bogen nach Osten vorbei an via1 Richtung to,
    // sodass der Umwegpunkt geometrisch näher an der Sehne via1->to liegt als an from->via1.
    const routedPoints = [
      from,
      { lat: 49.541, lon: 11.345 }, // Umweg noch VOR via1
      via1,
      to
    ];
    const clickedOnDetourBeforeVia1 = { lat: 49.541, lon: 11.3445 };

    // Mit gerouteter Geometrie: korrekt vor via1 (Index 0)
    expect(findViaInsertIndex(clickedOnDetourBeforeVia1, from, [via1], to, routedPoints)).toBe(0);
    // Klick auf dem zweiten Abschnitt (zwischen via1 und to): korrekt nach via1 (Index 1)
    expect(findViaInsertIndex({ lat: 49.54, lon: 11.346 }, from, [via1], to, routedPoints)).toBe(1);
    // Ohne geroutete Geometrie (custom/Luftlinie): klassischer Sehnen-Vergleich
    expect(findViaInsertIndex({ lat: 49.54, lon: 11.335 }, from, [via1], to, null)).toBe(0);
  });

  it('verbindet geroutete Abschnitte mit einem Querfeldein-Teilstück (directAfter) im Hybrid-Routing', async () => {
    const brouterUrls = [];
    const fetchMock = async (url, init) => {
      if (init?.method === 'POST') {
        return { ok: true, json: async () => ({ name: 'custom_test' }) };
      }
      brouterUrls.push(String(url));
      const decoded = decodeURIComponent(String(url));
      const lonlatsMatch = decoded.match(/lonlats=([^&]+)/);
      const pts = (lonlatsMatch?.[1] || '').split('|').map((pair) => pair.split(',').map(Number));
      return {
        ok: true,
        json: async () => ({
          features: [{ geometry: { coordinates: pts }, properties: {} }]
        })
      };
    };

    const via = [
      { lat: 49.5418, lon: 11.3345, directAfter: true },
      { lat: 49.5415, lon: 11.334 }
    ];
    const plan = await planWaterSupply({
      from: { lat: 49.542, lon: 11.3358, label: 'Hydrant' },
      to: { lat: 49.5412, lon: 11.3328, label: 'Ziel' },
      viaPoints: via,
      routeMode: 'tracks',
      fetchImpl: fetchMock,
      elevationProvider: async (pts) => ({
        samples: pts.map((p) => ({ ...p, elevationM: 350 })),
        tilesLoaded: 1,
        source: 'Test DEM'
      })
    });

    // Zwei BRouter-Blöcke (from -> via1 und via2 -> to), dazwischen direkter Querfeldein-Abschnitt (via1 -> via2)
    expect(brouterUrls).toHaveLength(2);
    expect(plan.route.segments.map((s) => s.type)).toEqual(['routed', 'direct', 'routed']);
    expect(plan.route.offroadDistanceM).toBeGreaterThan(20);
    expect(plan.route.source).toContain('+ Querfeldein');
    expect(plan.route.viaPoints[0].directAfter).toBe(true);
    expect(plan.warnings.some((w) => w.type === 'hybrid_offroad_notice')).toBe(true);
  });

  it('übernimmt den Gesamtstrecken-Offset auch in den Hindernis-Meldungstext nach einem Querfeldein-Abschnitt', async () => {
    let callCount = 0;
    const fetchMock = async (url, init) => {
      if (init?.method === 'POST') {
        return { ok: true, json: async () => ({ name: 'custom_test' }) };
      }
      callCount++;
      const decoded = decodeURIComponent(String(url));
      const lonlatsMatch = decoded.match(/lonlats=([^&]+)/);
      const pts = (lonlatsMatch?.[1] || '').split('|').map((pair) => pair.split(',').map(Number));
      // Zweiter gerouteter Block meldet einen Bahnübergang 100 m nach Block-Beginn
      const messages = callCount === 2
        ? [
            ['Longitude', 'Latitude', 'Elevation', 'Distance', 'CostPerKm', 'ElevCost', 'TurnCost', 'NodeCost', 'InitialCost', 'WayTags', 'NodeTags'],
            ['11333500', '49541300', '350', '100', '0', '0', '0', '0', '0', 'highway=track', 'railway=level_crossing']
          ]
        : [
            ['Longitude', 'Latitude', 'Elevation', 'Distance', 'CostPerKm', 'ElevCost', 'TurnCost', 'NodeCost', 'InitialCost', 'WayTags', 'NodeTags'],
            ['11335000', '49541900', '350', '50', '0', '0', '0', '0', '0', 'highway=track', '']
          ];
      return {
        ok: true,
        json: async () => ({
          features: [{ geometry: { coordinates: pts }, properties: { messages } }]
        })
      };
    };

    const plan = await planWaterSupply({
      from: { lat: 49.542, lon: 11.339, label: 'Hydrant' },
      to: { lat: 49.5412, lon: 11.331, label: 'Ziel' },
      viaPoints: [
        { lat: 49.542, lon: 11.336, directAfter: true },
        { lat: 49.542, lon: 11.334 }
      ],
      routeMode: 'tracks',
      fetchImpl: fetchMock,
      elevationProvider: async (pts) => ({
        samples: pts.map((p) => ({ ...p, elevationM: 350 })),
        tilesLoaded: 1,
        source: 'Test DEM'
      })
    });

    const railObs = plan.obstacles.find((o) => o.type === 'railway_crossing');
    expect(railObs).toBeDefined();
    // ~216 m (Block 1) + ~144 m (Querfeldein) + 100 m (im Block 2) ≈ 460 m (nicht 100 m!)
    expect(railObs.distanceM).toBeGreaterThan(400);
    expect(railObs.message).toContain(`ca. ${railObs.distanceM} m`);
  });

  it('rastet im Freihand-Modus (custom) einen per routedAfter markierten Abschnitt auf Straßen/Wege ein', async () => {
    const brouterUrls = [];
    const fetchMock = async (url, init) => {
      if (init?.method === 'POST') {
        return { ok: true, json: async () => ({ name: 'custom_test' }) };
      }
      brouterUrls.push(String(url));
      const decoded = decodeURIComponent(String(url));
      const lonlatsMatch = decoded.match(/lonlats=([^&]+)/);
      const pts = (lonlatsMatch?.[1] || '').split('|').map((pair) => pair.split(',').map(Number));
      return {
        ok: true,
        json: async () => ({
          features: [{ geometry: { coordinates: pts }, properties: {} }]
        })
      };
    };

    const plan = await planWaterSupply({
      from: { lat: 49.542, lon: 11.339, label: 'Hydrant' },
      to: { lat: 49.541, lon: 11.331, label: 'Ziel' },
      viaPoints: [
        { lat: 49.542, lon: 11.336, routedAfter: true },
        { lat: 49.5415, lon: 11.333 }
      ],
      routeMode: 'custom',
      fetchImpl: fetchMock,
      elevationProvider: async (pts) => ({
        samples: pts.map((p) => ({ ...p, elevationM: 350 })),
        tilesLoaded: 1,
        source: 'Test DEM'
      })
    });

    expect(brouterUrls).toHaveLength(1);
    expect(plan.route.segments.map((s) => s.type)).toEqual(['direct', 'routed', 'direct']);
    expect(plan.route.viaPoints[0].routedAfter).toBe(true);
  });
});
