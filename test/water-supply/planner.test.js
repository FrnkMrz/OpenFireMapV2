import { describe, expect, it } from 'vitest';
import { formatPlanSummary, planWaterSupply, WATER_SUPPLY_TOOL_SCHEMA } from '../../src/js/water-supply/index.js';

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

  it('exportiert ein gültiges KI-Tool-Schema mit Datenschutz-Platzhalter user_location', () => {
    expect(WATER_SUPPLY_TOOL_SCHEMA.name).toBe('plan_water_supply');
    expect(WATER_SUPPLY_TOOL_SCHEMA.parameters.required).toEqual(['from', 'to']);
    expect(WATER_SUPPLY_TOOL_SCHEMA.parameters.properties.from.properties.type.enum).toContain('user_location');
  });
});
