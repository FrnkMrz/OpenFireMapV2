import { describe, it, expect, vi } from 'vitest';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { buildFireStyle } from '../src/js/basemap-style.js';
import { aerialProvider } from '../src/js/aerial-regions.js';
import { Config } from '../src/js/config.js';
import { readFileSync } from 'node:fs';
import { transformStops, pathBorder } from '../src/js/basemap-aerial.js';

vi.mock('../src/js/basemap-ofm.js', () => ({ HILLSHADE_LAYER_ID: 'ofm-terrain-hillshade' }));

describe('Luftbild auf der Feuerwehr-Grundkarte', () => {
    it.each([
        [53.076, 8.807, 'HB'],
        [53.54, 8.58, 'BHV'],
        [53.55, 9.99, 'HH'],
        [52.37, 9.74, 'NI'],
        [49.23, 7, 'SL'],
        [52.13, 11.63, 'ST'],
        [54.32, 10.14, 'SH'],
        [53.05, 8.63, 'NI'], [53.84, 8.7, 'NI'], [54.91, 8.31, 'SH'],
        [49.555, 11.35, 'BY'], [48.78, 9.18, 'BW'], [52.52, 13.4, 'BB'],
        [52.4, 13.06, 'BB'], [54.09, 12.13, 'MV'], [51.22, 6.78, 'NW'],
        [50, 8.27, 'RP'], [51.05, 13.74, 'SN'], [50.98, 11.03, 'TH'],
        [48.208, 16.37, 'AUT'], [46.95, 7.44, 'CHE'], [47.696, 8.69, 'BW'],
        [47.14, 9.52, null], [49.61, 6.13, null], [50.11, 8.68, null], [51.5, -0.1, null],
    ])('bestimmt für %s, %s die Quelle %s', (lat, lng, expected) => {
        expect(aerialProvider({ lat, lng })).toBe(expected);
        if (expected) expect(Config.aerial.providers[expected]).toBeDefined();
    });

    it('erlaubt und dokumentiert alle regionalen Bilddienste', () => {
        const html = readFileSync('index.html', 'utf8');
        const privacy = readFileSync('datenschutz/index.html', 'utf8');
        for (const { url } of Object.values(Config.aerial.providers)) {
            if (!url) continue; // Bayern verwendet die bestehende Kartenebene.
            const { origin, hostname } = new URL(url);
            expect(hostname).not.toContain('arcgis');
            for (const rule of ['img-src', 'connect-src']) {
                expect(html.split(rule)[1].split(';')[0]).toContain(origin);
            }
            expect(privacy).toContain(hostname);
        }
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
