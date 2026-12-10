/**
 * Gemeinsames `test` für alle E2E-Specs: CARTO-Anfragen kommen als Attrappe, nie aus dem Netz.
 *
 * WARUM: Jede echte Kachel zählt gegen das Monatskontingent des CARTO-Kontos (alle Keys zusammen). Die Tests laden
 * fast überall den Standard-Hintergrund Voyager und laufen bei jedem Pull Request und Push.
 *
 * Neue Specs importieren `test` und `expect` von hier (test/e2e-carto-stub.test.js prüft das). Selbst gestartete
 * Browser (z. B. `webkit.launch()`) brauchen zusätzlich `stubCartoTiles(page)`.
 *
 * Je Ressourcentyp eine passende Antwort: Rasterkacheln (PNG, grau), Vektor-Stil (style.json, kleiner gültiger Stil mit
 * eigener Hintergrundfarbe je Karte, siehe CARTO_STUB_COLORS), Vektorkacheln (.mvt, ein Punkt mit Namen), Schriften
 * (.pbf, leer) und Symbole (sprite*.json leer, sprite*.png 1 × 1 px).
 */
import { test as base, expect } from '@playwright/test';
import { crc32, deflateSync } from 'node:zlib';

const CARTO_HOST = /^https:\/\/([a-z0-9-]+\.)?basemaps\.cartocdn\.com\//;

// 256 × 256 px, einfarbig hellgrau
const TILE = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAQAAAAEACAAAAAB5Gfe6AAABOElEQVR42u3QgQAAAAwEofcnPYyBrBBaz02AAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAioAzNsDZmmUNogAAAAAElFTkSuQmCC',
    'base64'
);

/** Hintergrundfarbe der Stil-Attrappe je CARTO-Vektorkarte: Tests erkennen daran, welche Karte gezeichnet wurde. */
export const CARTO_STUB_COLORS = Object.freeze({
    voyager: [51, 102, 204],
    positron: [51, 170, 102],
    'dark-matter': [170, 51, 102],
});

const STUB_TILES = 'https://tiles.basemaps.cartocdn.com/stub';

/** Kleiner, gültiger MapLibre-Stil wie die echten CARTO-Stile (Vektorquelle, Schriften, Symbole). */
export function cartoStubStyle(name) {
    const [r, g, b] = CARTO_STUB_COLORS[name] ?? [128, 128, 128];
    return {
        version: 8,
        name: `stub-${name}`,
        sources: {
            carto: {
                type: 'vector',
                tiles: [`${STUB_TILES}/vectortiles/{z}/{x}/{y}.mvt`],
                minzoom: 0,
                maxzoom: 14,
                attribution: '© OpenStreetMap contributors © CARTO',
            },
        },
        glyphs: `${STUB_TILES}/fonts/{fontstack}/{range}.pbf`,
        sprite: `${STUB_TILES}/sprite`,
        layers: [
            { id: 'background', type: 'background', paint: { 'background-color': `rgb(${r},${g},${b})` } },
            {
                id: 'place',
                type: 'symbol',
                source: 'carto',
                'source-layer': 'place',
                // wie CARTO: englischer Name bevorzugt, sonst der Name vor Ort
                layout: { 'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']], 'text-font': ['Open Sans Regular'], 'text-size': 12 },
            },
        ],
    };
}

// --- Minimale Vektorkachel (Mapbox Vector Tile, Protobuf): Ebene "place" mit einem Punkt in der Mitte.
// Namen in verschiedenen Schriften, damit die angeforderten Schrift-Bereiche zeigen, welcher Name gezeichnet wird:
// name:en griechisch (Bereich 768-1023), name:de kyrillisch (1024-1279), name lateinisch.
export const CARTO_STUB_GLYPH_RANGE = { en: '768-1023', de: '1024-1279' }
function varint(n) {
    const out = [];
    while (n > 127) { out.push((n & 127) | 128); n >>>= 7; }
    out.push(n);
    return out;
}
const field = (num, bytes) => [...varint((num << 3) | 2), ...varint(bytes.length), ...bytes];
const fieldVarint = (num, n) => [...varint(num << 3), ...varint(n)];
const text = (str) => [...Buffer.from(str, 'utf8')];
const zigzag = (n) => (n << 1) ^ (n >> 31);
const feature = [
    ...fieldVarint(1, 1),
    ...field(2, [0, 0, 1, 1, 2, 2].flatMap(varint)),
    ...fieldVarint(3, 1),
    ...field(4, [...varint((1 & 7) | (1 << 3)), ...varint(zigzag(2048)), ...varint(zigzag(2048))]),
];
const layer = [
    ...fieldVarint(15, 2),
    ...field(1, text('place')),
    ...field(2, feature),
    ...field(3, text('name')),
    ...field(3, text('name:en')),
    ...field(3, text('name:de')),
    ...field(4, field(1, text('Test'))),
    ...field(4, field(1, text('Ωmega'))),
    ...field(4, field(1, text('Жdeutsch'))),
    ...fieldVarint(5, 4096),
];
export const CARTO_STUB_MVT = Buffer.from(field(3, layer));

/** Gültiges PNG (1 × 1 px, durchsichtig) für die Symbole: MapLibre dekodiert strenger als <img>. */
function pngChunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(1, 0);
ihdr.writeUInt32BE(1, 4);
ihdr.set([8, 6, 0, 0, 0], 8); // 8 Bit, RGBA
export const CARTO_STUB_SPRITE_PNG = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(Buffer.from([0, 0, 0, 0, 0]))),
    pngChunk('IEND', Buffer.alloc(0)),
]);

/** Antwort für eine CARTO-URL je Ressourcentyp. */
function cartoStubResponse(url) {
    // Der Export lädt Kacheln mit crossOrigin="anonymous" und zeichnet sie auf ein Canvas; MapLibre lädt per fetch
    const headers = { 'access-control-allow-origin': '*' };
    const path = new URL(url).pathname;
    const style = path.match(/\/gl\/([a-z-]+)-gl-style\/style\.json$/);
    if (style) return { status: 200, contentType: 'application/json', headers, body: JSON.stringify(cartoStubStyle(style[1])) };
    if (path.endsWith('.mvt')) return { status: 200, contentType: 'application/x-protobuf', headers, body: CARTO_STUB_MVT };
    if (path.endsWith('.pbf')) return { status: 200, contentType: 'application/x-protobuf', headers, body: Buffer.alloc(0) };
    if (/\/sprite(@2x)?\.json$/.test(path)) return { status: 200, contentType: 'application/json', headers, body: '{}' };
    if (/\/sprite(@2x)?\.png$/.test(path)) return { status: 200, contentType: 'image/png', headers, body: CARTO_STUB_SPRITE_PNG };
    return { status: 200, contentType: 'image/png', headers, body: TILE };
}

/** Leitet alle CARTO-Anfragen eines Kontexts oder einer Seite auf die Attrappe um. */
export function stubCartoTiles(target) {
    return target.route(CARTO_HOST, (route) => route.fulfill(cartoStubResponse(route.request().url())));
}

export const test = base.extend({
    // Am Browser statt am `context`: so sind auch Kontexte aus `browser.newContext()` und `browser.newPage()` erfasst.
    browser: [async ({ browser }, use) => {
        const newContext = browser.newContext;
        browser.newContext = async (...args) => {
            const context = await newContext.apply(browser, args);
            await stubCartoTiles(context);
            return context;
        };
        try {
            await use(browser);
        } finally {
            browser.newContext = newContext;
        }
    }, { scope: 'worker' }],
});

export { expect };
