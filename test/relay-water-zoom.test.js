import { describe, it, expect } from 'vitest';
import { WATER_ICON_MIN_ZOOM, WATER_MIN_ZOOM, clampWaterBounds, waterMinZoomForPitch } from '../relay/water-zoom.js';

describe('Wasserstellen-Zoom und 3D-Bounds in /relay/', () => {
  it('nutzt in 2D die Basis-Zoomstufe und hebt sie bei 3D-Kippwinkel an', () => {
    expect(waterMinZoomForPitch(0)).toBe(WATER_MIN_ZOOM);
    expect(waterMinZoomForPitch(-5)).toBe(WATER_MIN_ZOOM);
    expect(waterMinZoomForPitch(29)).toBeCloseTo(WATER_MIN_ZOOM + 0.5, 6);
    expect(waterMinZoomForPitch(58)).toBeCloseTo(WATER_MIN_ZOOM + 1.0, 6);
    expect(waterMinZoomForPitch(80)).toBeCloseTo(WATER_MIN_ZOOM + 1.0, 6);
    expect(waterMinZoomForPitch(80)).toBeLessThan(WATER_ICON_MIN_ZOOM);
  });

  it('lässt Bounds in 2D unverändert', () => {
    const b = { south: 49.4, north: 49.7, west: 11.1, east: 11.6 };
    expect(clampWaterBounds(b, { lat: 49.55, lng: 11.35 }, 14, 0)).toEqual(b);
    expect(clampWaterBounds(b, { lat: 49.55, lng: 11.35 }, 14, 5)).toEqual(b);
  });

  it('begrenzt riesige 3D-Horizont-Bounds auf einen Bereich um das Kamerazentrum', () => {
    const horizon = {
      getSouth: () => 49.45,
      getNorth: () => 50.8,
      getWest: () => 10.2,
      getEast: () => 12.6
    };
    const clamped = clampWaterBounds(horizon, { lat: 49.54, lng: 11.36 }, 14, 58);
    expect(clamped.south).toBeCloseTo(49.54 - 0.035, 6);
    expect(clamped.north).toBeCloseTo(49.54 + 0.035, 6);
    expect(clamped.north - clamped.south).toBeLessThan(0.1);
    expect(clamped.east - clamped.west).toBeGreaterThan(clamped.north - clamped.south);
    expect(clamped.west).toBeGreaterThan(10.2);
    expect(clamped.east).toBeLessThan(12.6);
  });

  it('vergrößert bereits kleine 3D-Bounds nicht über den sichtbaren Ausschnitt hinaus', () => {
    const tight = { south: 49.53, north: 49.55, west: 11.35, east: 11.37 };
    expect(clampWaterBounds(tight, { lat: 49.54, lng: 11.36 }, 14, 58)).toEqual(tight);
  });
});
