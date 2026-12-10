import { describe, it, expect } from 'vitest';
import { needsUnderlay } from '../src/js/basemap-coverage.js';
import { Config } from '../src/js/config.js';

// Bereich der Deutschland-Basiskarte laut PMTiles-Kopf (Stand 10.11.2026): Rechteck, reicht in die Nachbarländer
const BOUNDS = { south: 47.2, west: 5.8, north: 55.1, east: 15.1 };
// Kleiner Ausschnitt (ca. 1 km) um einen Punkt
const box = (lat, lon, d = 0.005) => ({ south: lat - d, west: lon - d, north: lat + d, east: lon + d });

describe('needsUnderlay (Ebene OpenFireMap)', () => {
  it('lädt im Rechteck der Basiskarte keine Fremdkarte, auch jenseits der Grenze', () => {
    expect(needsUnderlay(box(49.45, 11.08), BOUNDS)).toBe(false); // Nürnberg
    expect(needsUnderlay(box(52.52, 13.40), BOUNDS)).toBe(false); // Berlin
    expect(needsUnderlay(box(47.56, 7.59, 0.03), BOUNDS)).toBe(false); // Basel, über die Grenze
    expect(needsUnderlay(box(50.08, 14.42), BOUNDS)).toBe(false); // Prag
  });

  it('braucht die Fremdkarte, wenn der Ausschnitt über das Rechteck hinausragt', () => {
    expect(needsUnderlay(box(48.21, 16.37), BOUNDS)).toBe(true); // Wien
    expect(needsUnderlay(box(48.86, 2.35), BOUNDS)).toBe(true); // Paris
    expect(needsUnderlay(box(47.2, 10.0, 0.02), BOUNDS)).toBe(true); // Südrand angeschnitten
    expect(needsUnderlay({ south: 46, west: 5, north: 56, east: 16 }, BOUNDS)).toBe(true); // größer als das Rechteck
  });

  it('nimmt ohne bekannten Bereich immer die Fremdkarte', () => {
    expect(needsUnderlay(box(49.45, 11.08), null)).toBe(true);
  });

  it('Ebene ist als Vektor mit Raster-Ersatz für Export und Untergrund eingetragen', () => {
    const conf = Config.layers.ofm;
    expect(conf.vector).toBe(true);
    // Untergrund: CARTO-Vektorkarte (mit eigenem Raster-Rückfall); Export-Rückfall: Rasterebene
    expect(Config.layers[conf.underlay]?.vector).toBe('carto');
    expect(Config.layers[Config.layers[conf.underlay].exportLayer]?.url).toBeTruthy();
    expect(Config.layers[conf.exportLayer]?.url).toBeTruthy();
    expect(conf.underlayAttr).toContain('CARTO');
    // Standard beim Start ist die eigene Karte
    expect(Config.defaultLayer).toBe('ofm');
    expect(Config.layers[Config.defaultLayer].vector).toBe(true);
    expect(Config.layers.ofm_night).toMatchObject({ vector: true, night: true, underlay: 'dark', exportLayer: 'voyager_raster' });
  });
});
