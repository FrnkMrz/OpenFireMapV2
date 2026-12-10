// CARTO-Vektorkarten: Konfiguration, Stil-Prüfung und Rückfälle, ohne Browser und ohne Netz.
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

const VECTOR = { voyager: ['voyager', 'voyager_raster'], positron: ['positron', 'positron_raster'], dark: ['dark-matter', 'dark_raster'] };

describe('CARTO-Vektorebenen in Config.layers (Raster abgelöst)', () => {
    it.each(Object.entries(VECTOR))('%s: offizielle Style-URL mit Schlüssel, Raster-Zwilling, Logo', (key, [style, raster]) => {
        const conf = Config.layers[key];
        expect(conf.vector).toBe('carto');
        expect(conf.styleUrl).toBe(`https://basemaps.cartocdn.com/gl/${style}-gl-style/style.json?key=${Config.cartoApiKey}`);
        expect(conf.exportLayer).toBe(raster);
        expect(Config.layers[raster].url).toContain('basemaps.cartocdn.com');
        expect(Config.layers[raster].internal).toBe(true);
        expect(conf.cartoLogo).toBe(true);
        expect(conf.attr).toContain('OpenStreetMap');
        expect(conf.attr).toContain('carto.com/attribution/');
        expect(conf.textAttr).toBe('© CARTO');
    });

    it('exportLayer zeigt bei jeder Ebene auf eine Rasterebene', () => {
        for (const [key, conf] of Object.entries(Config.layers)) {
            if (conf.exportLayer) expect(Config.layers[conf.exportLayer].url, key).toMatch(/^https:/);
        }
    });

    it('eigene Karte: CARTO-Vektorkarte als Untergrund und im Export, Raster nur als Rückfall', () => {
        expect(Config.layers.ofm.underlay).toBe('voyager');
        expect(Config.layers.ofm_night.underlay).toBe('dark');
        expect(Config.layers.ofm.exportUnderlay).toBe('voyager');
        expect(Config.layers.ofm_night.exportUnderlay).toBe('voyager');
        expect(Config.layers.ofm.exportLayer).toBe('voyager_raster');
        expect(Config.layers.ofm.underlayAttr).toContain('carto.com/attribution/');
        expect(Config.defaultLayerElsewhere).toBe('voyager');
    });

    it('alte Links (voyager, positron, dark) und Links der Testphase (*_vector) öffnen die Vektorkarte', () => {
        for (const key of Object.keys(VECTOR)) {
            expect(resolveLayer(key, 48.8566, 2.3522)).toBe(key);
            expect(resolveLayer(`${key}_vector`, 48.8566, 2.3522)).toBe(key);
        }
    });

    it('interne Rasterebenen sind per Link nicht wählbar', () => {
        expect(resolveLayer('voyager_raster', 48.8566, 2.3522)).toBe(Config.defaultLayerElsewhere);
        expect(resolveLayer('dark_raster', 49.45, 11.08)).toBe(Config.defaultLayer);
    });

    it('S/W-Druck kehrt Dark Matter und den Raster-Rückfall um', () => {
        const inv = monochromeToneFor(Config.exportMonochrome, 'dark');
        expect(monochromeToneFor(Config.exportMonochrome, 'dark_raster')).toEqual(inv);
        expect(inv).not.toEqual(monochromeToneFor(Config.exportMonochrome, 'voyager'));
    });

    it('Positionskarte zeichnet die CARTO-Vektorkarte, Raster-Zwilling als Rückfall', () => {
        for (const [key, [, raster]] of Object.entries(VECTOR)) {
            expect(resolveShareTileLayer(key).vector.key).toBe(key);
            expect(resolveShareTileLayer(key).key).toBe(raster);
            expect(resolveShareTileLayer(`${key}_vector`).vector.key).toBe(key);
        }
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
        const { drawCartoLogo } = await import('../src/js/carto-logo.js');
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

describe('CARTO-Beschriftung in App-Sprache', () => {
    const enName = ['coalesce', ['get', 'name:en'], ['case', ['has', 'name2'], ['concat', ['get', 'name'], ' ', ['get', 'name2']], ['get', 'name']]];
    const style = () => ({
        version: 8, sources: { carto: { type: 'vector' } },
        layers: [
            { id: 'bg', type: 'background' },
            { id: 'place_city', type: 'symbol', layout: { 'text-field': structuredClone(enName) } },
            { id: 'roadname', type: 'symbol', layout: { 'text-field': ['get', 'name'] } },
        ],
    });

    it('tileNameLang: Deutsch → de, Englisch und Sprachen ohne Kachelfeld → null, Chinesisch abgebildet', async () => {
        const { tileNameLang } = await import('../src/js/basemap-carto.js');
        expect(tileNameLang('de')).toBe('de');
        expect(tileNameLang('en')).toBeNull();
        expect(tileNameLang('th')).toBeNull();
        expect(tileNameLang(undefined)).toBeNull();
        expect(tileNameLang('zh')).toBe('zh-Hans');
        expect(tileNameLang('tw')).toBe('zh-Hant');
    });

    it('localizeStyle setzt name:de vor den Namen vor Ort und lässt andere Ebenen unverändert', async () => {
        const { localizeStyle } = await import('../src/js/basemap-carto.js');
        const s = localizeStyle(style(), 'de');
        const tf = s.layers[1].layout['text-field'];
        expect(tf[1]).toEqual(['get', 'name:de']);
        expect(tf[2]).toEqual(enName[2]); // Rückfall: Name vor Ort, nicht englisch
        expect(JSON.stringify(tf)).not.toContain('name:en');
        expect(s.layers[2].layout['text-field']).toEqual(['get', 'name']);
    });

    it('localizeStyle lässt den Stil bei Englisch unverändert', async () => {
        const { localizeStyle } = await import('../src/js/basemap-carto.js');
        expect(localizeStyle(style(), 'en')).toEqual(style());
    });

    it('englishTextFields findet nur Ebenen mit name:en und kopiert sie', async () => {
        const { englishTextFields } = await import('../src/js/basemap-carto.js');
        const s = style();
        const f = englishTextFields(s);
        expect([...f.keys()]).toEqual(['place_city']);
        f.get('place_city')[1] = 'x';
        expect(s.layers[1].layout['text-field'][1]).toEqual(['get', 'name:en']);
    });
});

describe('CARTO-Export mit Beschriftung in App-Sprache', () => {
    it('renderCartoToCanvas übergibt den Stil mit name:de', async () => {
        const gl = await import('../src/js/basemap-gl.js');
        const { renderCartoToCanvas } = await import('../src/js/basemap-carto.js');
        const style = { version: 8, sources: { c: { type: 'vector' } }, layers: [{ id: 'p', type: 'symbol', layout: { 'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']] } }] };
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(style), { status: 200 })));
        gl.renderStyleToCanvas.mockClear();
        await renderCartoToCanvas({}, { styleUrl: 'https://basemaps.cartocdn.com/gl/x/style.json?key=k9', lang: 'de' });
        const passed = gl.renderStyleToCanvas.mock.calls[0][1];
        expect(passed.style.layers[0].layout['text-field'][1]).toEqual(['get', 'name:de']);
        expect(passed.failOnTileError).toBe(true);
        vi.unstubAllGlobals();
    });
});

describe('CARTO-Sprachwechsel während laufendem Kachel-Laden', () => {
    it('wendet Sprachwechsel nach style.load sofort an, auch wenn isStyleLoaded() beim Kachel-Laden false liefert', async () => {
        const { createCartoVectorLayer } = await import('../src/js/basemap-carto.js');
        const style = {
            version: 8,
            sources: { c: { type: 'vector' } },
            layers: [{ id: 'place_city', type: 'symbol', layout: { 'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']] } }],
        };
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(style), { status: 200 })));

        const layerHandlers = new Map();
        const glOnceHandlers = new Map();
        let styleLoaded = false;
        const setLayoutProperty = vi.fn();
        const glMap = {
            isStyleLoaded: () => styleLoaded,
            once: (ev, fn) => {
                if (!glOnceHandlers.has(ev)) glOnceHandlers.set(ev, []);
                glOnceHandlers.get(ev).push(fn);
            },
            on: vi.fn(),
            getLayer: (id) => (id === 'place_city' ? { id } : undefined),
            setLayoutProperty,
        };
        const fakeLayer = {
            on: (ev, fn) => {
                if (!layerHandlers.has(ev)) layerHandlers.set(ev, []);
                layerHandlers.get(ev).push(fn);
            },
            fire: vi.fn(),
            getMaplibreMap: () => glMap,
        };
        const prevL = window.L;
        window.L = { maplibreGL: vi.fn(() => fakeLayer) };

        try {
            await createCartoVectorLayer(
                { styleUrl: 'https://basemaps.cartocdn.com/gl/lang-test/style.json?key=k10', attr: 'CARTO' },
                {},
                { lang: 'de' },
            );
            for (const fn of layerHandlers.get('add') || []) fn();

            // 1. Sprachwechsel vor style.load wird vorgemerkt und bei style.load nachgeholt
            window.dispatchEvent(new CustomEvent('ofm:langchange', { detail: { lang: 'it' } }));
            expect(setLayoutProperty).not.toHaveBeenCalled();

            for (const fn of glOnceHandlers.get('style.load') || []) fn();
            expect(setLayoutProperty).toHaveBeenCalledTimes(1);
            expect(setLayoutProperty.mock.calls[0][2][1]).toEqual(['get', 'name:it']);

            // 2. Nach Pan/Zoom meldet isStyleLoaded() wieder false (Kacheln laden): Sprachwechsel greift trotzdem sofort
            styleLoaded = false;
            window.dispatchEvent(new CustomEvent('ofm:langchange', { detail: { lang: 'fr' } }));
            expect(setLayoutProperty).toHaveBeenCalledTimes(2);
            expect(setLayoutProperty.mock.calls[1][2][1]).toEqual(['get', 'name:fr']);

            for (const fn of layerHandlers.get('remove') || []) fn();
        } finally {
            window.L = prevL;
            vi.unstubAllGlobals();
        }
    });
});
