// CARTO-Vektorkarten (Schritt 1): Konfiguration, Stil-Prüfung und Rückfälle, ohne Browser und ohne Netz.
// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { Config } from '../src/js/config.js';
import { resolveLayer } from '../src/js/default-layer.js';
import { resolveShareTileLayer } from '../src/js/share-position-card.js';
import { monochromeToneFor } from '../src/js/print-tone.js';

// basemap-carto.js zieht MapLibre und die Leaflet-Anbindung nach (brauchen WebGL bzw. window.L); hier nur die reine Prüfung
vi.mock('../src/js/basemap-gl.js', () => ({ renderStyleToCanvas: vi.fn(), ensureMaplibreWorker: vi.fn() }));
vi.mock('@maplibre/maplibre-gl-leaflet', () => ({}));
const { isUsableStyle, loadCartoStyle } = await import('../src/js/basemap-carto.js');

const VECTOR = { voyager_vector: ['voyager', 'voyager'], positron_vector: ['positron', 'positron'], dark_vector: ['dark-matter', 'dark'] };

describe('CARTO-Vektorebenen in Config.layers', () => {
    it.each(Object.entries(VECTOR))('%s: offizielle Style-URL mit Schlüssel, Raster-Zwilling, Logo', (key, [style, raster]) => {
        const conf = Config.layers[key];
        expect(conf.vector).toBe('carto');
        expect(conf.styleUrl).toBe(`https://basemaps.cartocdn.com/gl/${style}-gl-style/style.json?key=${Config.cartoApiKey}`);
        expect(conf.exportLayer).toBe(raster);
        expect(Config.layers[raster].url).toContain('basemaps.cartocdn.com');
        expect(conf.cartoLogo).toBe(true);
        expect(conf.attr).toContain('OpenStreetMap');
        expect(conf.attr).toContain('carto.com');
        expect(conf.textAttr).toBe('© CARTO');
    });

    it('Rasterebenen und ihre Kennungen bleiben unverändert', () => {
        for (const key of ['voyager', 'positron', 'dark']) {
            expect(Config.layers[key].vector).toBeUndefined();
            expect(Config.layers[key].url).toMatch(/^https:\/\/\{s\}\.basemaps\.cartocdn\.com\//);
        }
        expect(Config.defaultLayerElsewhere).toBe('voyager');
        expect(Config.layers.ofm.underlay).toBe('voyager');
        expect(Config.layers.ofm.exportLayer).toBe('voyager');
    });

    it('Links mit alten und neuen Kennungen lösen auf die genannte Ebene auf', () => {
        for (const key of ['voyager', 'positron', 'dark', ...Object.keys(VECTOR)]) {
            expect(resolveLayer(key, 48.8566, 2.3522)).toBe(key);
        }
    });

    it('S/W-Druck kehrt Dark Matter wie Dark um', () => {
        expect(monochromeToneFor(Config.exportMonochrome, 'dark_vector')).toEqual(monochromeToneFor(Config.exportMonochrome, 'dark'));
    });

    it('Positionskarte nimmt den Raster-Zwilling', () => {
        expect(resolveShareTileLayer('voyager_vector').key).toBe('voyager');
        expect(resolveShareTileLayer('positron_vector').key).toBe('positron');
        expect(resolveShareTileLayer('dark_vector').key).toBe('dark');
        // unverändert für die eigene Karte
        expect(resolveShareTileLayer('ofm').key).toBe('voyager');
        expect(resolveShareTileLayer('ofm_night').key).toBe('dark');
    });
});

describe('isUsableStyle', () => {
    const ok = { version: 8, sources: { a: { type: 'vector' } }, layers: [{ id: 'bg', type: 'background' }] };
    it('nimmt einen MapLibre-Stil an', () => expect(isUsableStyle(ok)).toBe(true));
    it.each([
        ['null', null],
        ['Text', '<html>'],
        ['falsche Version', { ...ok, version: 7 }],
        ['ohne Quellen', { ...ok, sources: {} }],
        ['ohne Ebenen', { ...ok, layers: [] }],
    ])('lehnt %s ab', (_, style) => expect(isUsableStyle(style)).toBe(false));
});

describe('loadCartoStyle', () => {
    const style = { version: 8, sources: { a: { type: 'vector' } }, layers: [{ id: 'bg', type: 'background' }] };

    it('lädt einmal je URL und gibt jedem Aufrufer eine eigene Kopie', async () => {
        const fetchMock = vi.fn(async () => new Response(JSON.stringify(style), { status: 200 }));
        vi.stubGlobal('fetch', fetchMock);
        const a = await loadCartoStyle('https://basemaps.cartocdn.com/gl/x/style.json?key=k1');
        const b = await loadCartoStyle('https://basemaps.cartocdn.com/gl/x/style.json?key=k1');
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(a).toEqual(style);
        expect(a).not.toBe(b);
        vi.unstubAllGlobals();
    });

    it('merkt sich keinen Fehlschlag (nächster Versuch lädt neu)', async () => {
        const fetchMock = vi.fn()
            .mockResolvedValueOnce(new Response('down', { status: 503 }))
            .mockResolvedValueOnce(new Response(JSON.stringify(style), { status: 200 }));
        vi.stubGlobal('fetch', fetchMock);
        const url = 'https://basemaps.cartocdn.com/gl/y/style.json?key=k2';
        await expect(loadCartoStyle(url)).rejects.toThrow('HTTP 503');
        await expect(loadCartoStyle(url)).resolves.toEqual(style);
        expect(fetchMock).toHaveBeenCalledTimes(2);
        vi.unstubAllGlobals();
    });

    it('lehnt eine ungültige Antwort ab', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response('{"error":"quota"}', { status: 200 })));
        await expect(loadCartoStyle('https://basemaps.cartocdn.com/gl/z/style.json?key=k3')).rejects.toThrow('ungültige Antwort');
        vi.unstubAllGlobals();
    });
});
