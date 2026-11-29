import { describe, it, expect } from 'vitest';
import { needsUnderlay } from '../src/js/basemap-coverage.js';
import { Config } from '../src/js/config.js';

// Kleiner Ausschnitt (ca. 1 km) um einen Punkt
const box = (lat, lon, d = 0.005) => ({ south: lat - d, west: lon - d, north: lat + d, east: lon + d });

describe('needsUnderlay (Ebene OpenFireMap)', () => {
  it('lädt in Deutschland keine Fremdkarte', () => {
    expect(needsUnderlay(box(49.45, 11.08))).toBe(false); // Nürnberg
    expect(needsUnderlay(box(52.52, 13.40))).toBe(false); // Berlin
    expect(needsUnderlay(box(53.55, 9.99))).toBe(false); // Hamburg
    expect(needsUnderlay(box(48.14, 11.58))).toBe(false); // München
  });

  it('braucht die Fremdkarte außerhalb und über der Grenze', () => {
    expect(needsUnderlay(box(48.21, 16.37))).toBe(true); // Wien
    expect(needsUnderlay(box(48.86, 2.35))).toBe(true); // Paris
    expect(needsUnderlay(box(47.56, 7.59, 0.03))).toBe(true); // Basel, Ausschnitt über die Grenze
    expect(needsUnderlay({ south: 47, west: 5, north: 55, east: 15 })).toBe(true); // ganz Deutschland mit Nachbarn
  });

  it('Ebene ist als Vektor mit Raster-Ersatz für Export und Untergrund eingetragen', () => {
    const conf = Config.layers.ofm;
    expect(conf.vector).toBe(true);
    expect(Config.layers[conf.underlay]?.url).toBeTruthy();
    expect(Config.layers[conf.exportLayer]?.url).toBeTruthy();
  });
});
