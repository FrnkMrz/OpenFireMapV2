import { describe, it, expect } from 'vitest';
import { GeoBounds, createGeoBounds, normalizeBounds, extractBoundsCoords } from '../src/js/geo-bounds.js';
import { haversineDistanceMeters } from '../src/js/geometry.js';

describe('GeoBounds', () => {
  it('normalisiert vertauschte Koordinaten und bietet Felder + Getter', () => {
    const b = createGeoBounds(50, 12, 48, 10);
    expect(b).toBeInstanceOf(GeoBounds);
    expect(b.south).toBe(48);
    expect(b.west).toBe(10);
    expect(b.north).toBe(50);
    expect(b.east).toBe(12);
    expect(b.getSouth()).toBe(48);
    expect(b.getWest()).toBe(10);
    expect(b.getNorth()).toBe(50);
    expect(b.getEast()).toBe(12);
    expect(b.getSouthWest()).toEqual({ lat: 48, lng: 10 });
    expect(b.getNorthEast()).toEqual({ lat: 50, lng: 12 });
    expect(b.getCenter()).toEqual({ lat: 49, lng: 11 });
    expect(b.toBBoxString()).toBe('10,48,12,50');
  });

  it('prüft contains() für Punkte ([lat, lon], {lat, lng}, {lat, lon}) und Rechtecke', () => {
    const outer = createGeoBounds(48.0, 10.0, 50.0, 12.0);
    const inner = createGeoBounds(48.5, 10.5, 49.5, 11.5);
    const overlapping = createGeoBounds(49.5, 11.5, 50.5, 12.5);

    expect(outer.contains([49.0, 11.0])).toBe(true);
    expect(outer.contains({ lat: 48.0, lng: 10.0 })).toBe(true);
    expect(outer.contains({ lat: 50.0, lon: 12.0 })).toBe(true);
    expect(outer.contains([50.1, 11.0])).toBe(false);

    expect(outer.contains(inner)).toBe(true);
    expect(outer.contains({ south: 48.5, west: 10.5, north: 49.5, east: 11.5 })).toBe(true);
    expect(outer.contains(overlapping)).toBe(false);
    expect(outer.contains(null)).toBe(false);
  });

  it('erweitert Grenzen mit extend() für Punkte und Rechtecke', () => {
    const b = createGeoBounds(48, 10, 49, 11);
    b.extend([50, 12]);
    expect(b.getNorthEast()).toEqual({ lat: 50, lng: 12 });

    b.extend({ getSouth: () => 47, getWest: () => 9, getNorth: () => 48.5, getEast: () => 10.5 });
    expect(b.getSouthWest()).toEqual({ lat: 47, lng: 9 });
    expect(b.getNorthEast()).toEqual({ lat: 50, lng: 12 });
  });

  it('unterstützt clone(), pad() und equals()', () => {
    const b = createGeoBounds(48, 10, 50, 12);
    const copy = b.clone();
    expect(copy).not.toBe(b);
    expect(b.equals(copy)).toBe(true);

    const padded = b.pad(0.5);
    expect(padded.south).toBe(47);
    expect(padded.west).toBe(9);
    expect(padded.north).toBe(51);
    expect(padded.east).toBe(13);
  });

  it('normalizeBounds() konvertiert Leaflet-, MapLibre-, Plain- und Array-Formate', () => {
    const fromGetter = normalizeBounds({
      getSouth: () => 48.1,
      getWest: () => 11.5,
      getNorth: () => 48.2,
      getEast: () => 11.6,
    });
    expect(fromGetter).toBeInstanceOf(GeoBounds);
    expect(fromGetter.toBBoxString()).toBe('11.5,48.1,11.6,48.2');

    const fromPlain = normalizeBounds({ south: 48.1, west: 11.5, north: 48.2, east: 11.6 });
    expect(fromPlain.equals(fromGetter)).toBe(true);

    const fromArray = normalizeBounds([[48.1, 11.5], [48.2, 11.6]]);
    expect(fromArray.equals(fromGetter)).toBe(true);

    expect(normalizeBounds(null)).toBeNull();
    expect(extractBoundsCoords({})).toBeNull();
  });
});

describe('haversineDistanceMeters', () => {
  it('berechnet 0 m für identische Punkte und realistische Distanz in Mitteleuropa', () => {
    expect(haversineDistanceMeters(49.542, 11.365, 49.542, 11.365)).toBe(0);
    // ~111,2 km für 1° Breite
    const oneDegLat = haversineDistanceMeters(49.0, 11.0, 50.0, 11.0);
    expect(oneDegLat).toBeGreaterThan(110500);
    expect(oneDegLat).toBeLessThan(111900);
  });
});
