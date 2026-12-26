import { describe, it, expect, vi } from 'vitest';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { buildFireStyle } from '../src/js/basemap-style.js';
import { aerialProvider, transformStops, pathBorder } from '../src/js/basemap-aerial.js';

vi.mock('../src/js/basemap-ofm.js', () => ({ HILLSHADE_LAYER_ID: 'ofm-terrain-hillshade' }));

describe('Luftbild auf der Feuerwehr-Grundkarte', () => {
    it('trennt Bayern, das übrige OFM-Gebiet und den Bereich außerhalb der Karte', () => {
        expect(aerialProvider({ lat: 49.555, lng: 11.35 }, '')).toBe('bayern_dop');
        // Stuttgart liegt im alten Bayern-Rechteck, aber außerhalb des Polygons.
        expect(aerialProvider({ lat: 48.78, lng: 9.18 }, 'test')).toBe('esri');
        expect(aerialProvider({ lat: 48.78, lng: 9.18 }, '')).toBeNull();
        expect(aerialProvider({ lat: 48.208, lng: 16.37 }, 'test')).toBe('esri');
        expect(aerialProvider({ lat: 51.5, lng: -0.1 }, 'test')).toBeNull();
    });

    it('skaliert nur die Werte, ohne Zoomstufen oder Originalausdruck zu verändern', () => {
        const original = ['step', ['zoom'], 0.6, 14, 1];
        expect(transformStops(original, v => v / 2)).toEqual(['step', ['zoom'], 0.3, 14, 0.5]);
        expect(original[2]).toBe(0.6);
        expect(transformStops(0.8, v => v / 2)).toBe(0.4);
    });

    it.each([false, true])('liefert gültige Wegeränder und Zoom-Ausdrücke (Nacht %s)', night => {
        const style = buildFireStyle({ night, pmtilesUrl: 'https://example.org/a.pmtiles', glyphsUrl: 'https://example.org/{fontstack}/{range}.pbf' });
        const buildings = style.layers.find(l => l.id === 'buildings');
        const opacity = transformStops(buildings.paint['fill-opacity'], v => v / 2);
        expect(opacity.slice(-4)).toEqual([14, 0.3, 15, 0.5]);
        buildings.paint['fill-opacity'] = opacity;
        const paths = style.layers.filter(l => /^(bridge-|tunnel-)?(paths|tracks)$/.test(l.id));
        expect(paths).toHaveLength(6);
        for (const layer of paths) {
            const border = pathBorder(layer, night);
            expect(border.paint['line-width'].at(-1)).toBeGreaterThan(layer.paint['line-width'].at(-1));
            expect(border.filter).toEqual(layer.filter);
            style.layers.push(border);
        }
        expect(validateStyleMin(style).map(e => e.message)).toEqual([]);
    });
});
