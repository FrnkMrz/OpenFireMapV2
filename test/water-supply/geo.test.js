import { describe, expect, it } from 'vitest';
import { bearingDeg, compassLabelDe, haversineDistanceM, latLonToTilePixel, polylineLengthM, resamplePolyline } from '../../src/js/water-supply/geo.js';

describe('geo', () => {
  it('berechnet Haversine-Distanz realistisch (~1 km in Rollhofen)', () => {
    const a = { lat: 49.541, lon: 11.337 };
    const b = { lat: 49.55, lon: 11.337 };
    const d = haversineDistanceM(a, b);
    expect(d).toBeGreaterThan(990);
    expect(d).toBeLessThan(1010);
  });

  it('liefert korrekte Peilung und deutsche Himmelsrichtung', () => {
    const center = { lat: 49.545, lon: 11.337 };
    expect(compassLabelDe(bearingDeg(center, { lat: 49.555, lon: 11.337 }))).toBe('Nord');
    expect(compassLabelDe(bearingDeg(center, { lat: 49.545, lon: 11.35 }))).toBe('Ost');
    expect(compassLabelDe(bearingDeg(center, { lat: 49.535, lon: 11.337 }))).toBe('Süd');
    expect(compassLabelDe(bearingDeg(center, { lat: 49.545, lon: 11.32 }))).toBe('West');
  });

  it('tastet eine Polyline exakt alle 20 m ab inkl. Start und exaktem Ende', () => {
    const start = { lat: 49.54, lon: 11.337 };
    const end = { lat: 49.541, lon: 11.337 }; // ~111.2 m
    const total = polylineLengthM([start, end]);
    const sampled = resamplePolyline([start, end], 20);

    expect(sampled[0].distanceM).toBe(0);
    expect(sampled[1].distanceM).toBe(20);
    expect(sampled[5].distanceM).toBe(100);
    expect(sampled[sampled.length - 1].distanceM).toBeCloseTo(total, 2);
    expect(sampled[sampled.length - 1].lat).toBeCloseTo(end.lat, 6);
  });

  it('rechnet Rollhofen-Koordinaten stabil in Web-Mercator-Kachelkoordinaten um', () => {
    const tp = latLonToTilePixel(49.543, 11.337, 12, 256);
    expect(tp.tileX).toBe(2176);
    expect(tp.tileY).toBe(1397);
    expect(tp.pixelX).toBeGreaterThanOrEqual(0);
    expect(tp.pixelX).toBeLessThan(256);
    expect(tp.pixelY).toBeGreaterThanOrEqual(0);
    expect(tp.pixelY).toBeLessThan(256);
  });
});
