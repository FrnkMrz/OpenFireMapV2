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

describe('CARTO-Logo', () => {
    it('nutzt die offizielle Datei aus public/ (SVG ohne Skripte und externe Verweise)', async () => {
        const { readFileSync } = await import('node:fs');
        expect(Config.cartoLogo.src).toBe('/carto/CARTO-logo-positive.svg');
        const svg = readFileSync(`public${Config.cartoLogo.src}`, 'utf8');
        expect(svg).toMatch(/^<svg[^>]+viewBox="0 0 230 90"/);
        expect(svg).not.toMatch(/<script|href=|url\(/i);
        expect(Config.cartoLogo.width / Config.cartoLogo.height).toBeCloseTo(230 / 90, 0);
    });

    it('drawCartoLogo zeichnet Bild im Seitenverhältnis auf weißem Feld, rechts- oder linksbündig', async () => {
        const { drawCartoLogo } = await import('../src/js/export.js');
        const calls = [];
        const ctx = {
            save() {}, restore() {}, measureText: (s) => ({ width: s.length * 10 }),
            fillRect: (...a) => calls.push(['fillRect', ...a]),
            drawImage: (...a) => calls.push(['drawImage', ...a.slice(1)]),
            fillText: (...a) => calls.push(['fillText', ...a]),
        };
        const img = { naturalWidth: 230, naturalHeight: 90 };
        const right = drawCartoLogo(ctx, img, { x: 1000, bottom: 500, height: 20, align: 'right' });
        expect(right).toEqual({ x: 1000 - (51 + 10), y: 500 - 30, w: 61, h: 30 });
        expect(calls).toContainEqual(['drawImage', right.x + 5, right.y + 5, 51, 20]);
        const left = drawCartoLogo(ctx, null, { x: 10, bottom: 100, height: 20, align: 'left' });
        expect(left.x).toBe(10);
        expect(calls.some((c) => c[0] === 'fillText' && c[1] === 'CARTO')).toBe(true);
    });
});

describe('loadCartoStyle: Zeitgrenze und Abbruch', () => {
    const style = { version: 8, sources: { a: { type: 'vector' } }, layers: [{ id: 'bg', type: 'background' }] };
    // fetch, das erst antwortet, wenn release() aufgerufen wird, und auf das Abbruchsignal reagiert
    const stalledFetch = () => {
        let release;
        const fn = vi.fn((_, { signal }) => new Promise((resolve, reject) => {
            release = () => resolve(new Response(JSON.stringify(style), { status: 200 }));
            signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
        }));
        return { fn, release: () => release() };
    };

    it('hängende Anfrage endet nach der Zeitgrenze und wird verworfen', async () => {
        const first = stalledFetch();
        vi.stubGlobal('fetch', first.fn);
        const url = 'https://basemaps.cartocdn.com/gl/t/style.json?key=k4';
        await expect(loadCartoStyle(url, { timeoutMs: 20 })).rejects.toMatchObject({ name: 'TimeoutError' });
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(style), { status: 200 })));
        await expect(loadCartoStyle(url, { timeoutMs: 20 })).resolves.toEqual(style);
        vi.unstubAllGlobals();
    });

    it('Abbruch beendet nur das Warten dieses Aufrufers, die gemeinsame Anfrage läuft für andere weiter', async () => {
        const stalled = stalledFetch();
        vi.stubGlobal('fetch', stalled.fn);
        const url = 'https://basemaps.cartocdn.com/gl/u/style.json?key=k5';
        const ctrl = new AbortController();
        const exportWait = loadCartoStyle(url, { signal: ctrl.signal, timeoutMs: 5000 });
        const mapWait = loadCartoStyle(url, { timeoutMs: 5000 });
        ctrl.abort(new DOMException('abgebrochen', 'AbortError'));
        await expect(exportWait).rejects.toMatchObject({ name: 'AbortError' });
        stalled.release();
        await expect(mapWait).resolves.toEqual(style);
        expect(stalled.fn).toHaveBeenCalledTimes(1);
        vi.unstubAllGlobals();
    });

    it('Config.cartoStyleTimeoutMs ist gesetzt', () => {
        expect(Config.cartoStyleTimeoutMs).toBeGreaterThan(0);
    });
});
