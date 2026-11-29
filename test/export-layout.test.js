import { describe, expect, it } from 'vitest';
import { Config } from '../src/js/config.js';
import { exportCanvasLayout, exportTileZoom } from '../src/js/export.js';
import { getElementLatLon } from '../src/js/geometry.js';

describe('Kartenexport', () => {
    it('berücksichtigt native und maximale Zoomstufen der Rasterebene', () => {
        expect(exportTileZoom(18, Config.layers.satellite)).toBe(17);
        expect(exportTileZoom(18, Config.layers.topo)).toBe(17);
        expect(exportTileZoom(18, Config.layers.voyager)).toBe(18);
        expect(exportTileZoom(19, { maxZoom: 17, maxNativeZoom: 18 })).toBe(17);
    });

    it.each([
        ['a4l', 1800, 800, 297 / 210],
        ['a4l', 800, 1800, 297 / 210],
        ['a4p', 1800, 800, 210 / 297],
        ['a4p', 800, 1800, 210 / 297],
    ])('berechnet %s einschließlich Kopf- und Fußzeile für %i × %i', (format, width, height, ratio) => {
        const layout = exportCanvasLayout(width, height, format);
        expect(layout.totalWidth / layout.totalHeight).toBeCloseTo(ratio, 3);
        expect(layout.mapWidth).toBeGreaterThanOrEqual(width);
        expect(layout.mapHeight).toBeGreaterThanOrEqual(height);
        expect(layout.mapTop).toBe(layout.margin + layout.bannerH);
    });

    it('erhält direkte Null-Koordinaten und Mittelpunkte und verwirft ungültige Werte', () => {
        expect(getElementLatLon({ lat: 51, lon: 0, center: { lat: 1, lon: 1 } })).toEqual({ lat: 51, lon: 0 });
        expect(getElementLatLon({ center: { lat: 0, lon: 9 } })).toEqual({ lat: 0, lon: 9 });
        expect(getElementLatLon({ lat: NaN, lon: 0 })).toBeNull();
    });
});
