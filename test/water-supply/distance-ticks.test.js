import { describe, it, expect } from 'vitest';
import {
  TICK_ICON_MAJOR,
  TICK_ICON_MINOR,
  buildDistanceTicksGeoJson,
  computeDistanceTicks
} from '../../src/js/water-supply/distance-ticks.js';

describe('100-m-Querstriche entlang der Schlauchleitung (distance-ticks.js)', () => {
  // Ca. 1113 m exakt nach Norden (0,01° Breite ≈ 1112 m)
  const northLine = [
    { lat: 49.50, lon: 11.35 },
    { lat: 49.51, lon: 11.35 }
  ];

  it('setzt alle 100 m einen Tick und markiert 500 m / 1000 m als Major', () => {
    const ticks = computeDistanceTicks(northLine);
    expect(ticks.map((t) => t.distanceM)).toEqual([100, 200, 300, 400, 500, 600, 700, 800, 900, 1000]);
    expect(ticks.find((t) => t.distanceM === 100).isMajor).toBe(false);
    expect(ticks.find((t) => t.distanceM === 500).isMajor).toBe(true);
    expect(ticks.find((t) => t.distanceM === 1000).isMajor).toBe(true);
    // Richtung exakt nach Norden → bearing ≈ 0° (oder 360°)
    for (const tk of ticks) {
      expect(Math.min(tk.bearing, 360 - tk.bearing)).toBeLessThan(0.5);
    }
  });

  it('lässt Ticks in unmittelbarer Nähe von Pumpen aus', () => {
    const ticks = computeDistanceTicks(northLine, { excludeDistancesM: [0, 490, 805], excludeRadiusM: 25 });
    const dists = ticks.map((t) => t.distanceM);
    expect(dists).not.toContain(500);
    expect(dists).not.toContain(800);
    expect(dists).toContain(400);
    expect(dists).toContain(600);
  });

  it('berechnet Richtung nach Osten (~90°) korrekt und liefert valides GeoJSON', () => {
    const eastLine = [
      { lat: 49.50, lon: 11.35 },
      { lat: 49.50, lon: 11.36 }
    ];
    const fc = buildDistanceTicksGeoJson({
      route: { points: eastLine },
      pumps: [{ distanceM: 0 }]
    });
    expect(fc.type).toBe('FeatureCollection');
    expect(fc.features.length).toBeGreaterThanOrEqual(6);
    const first = fc.features[0];
    expect(first.properties.distanceM).toBe(100);
    expect(first.properties.bearing).toBeGreaterThan(89);
    expect(first.properties.bearing).toBeLessThan(91);
    expect(first.properties.iconId).toBe(TICK_ICON_MINOR);
    const major = fc.features.find((f) => f.properties.distanceM === 500);
    expect(major?.properties.iconId).toBe(TICK_ICON_MAJOR);
  });

  it('liefert bei sehr kurzen Strecken (< 125 m) keine Ticks', () => {
    const tiny = [
      { lat: 49.50, lon: 11.35 },
      { lat: 49.5005, lon: 11.35 }
    ];
    expect(computeDistanceTicks(tiny)).toEqual([]);
  });
});
