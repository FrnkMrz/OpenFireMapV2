/**
 * Kleine Basiskarte für die Ortsplan-Tests: eine gültige PMTiles-Datei mit genau einer Kachel (z15) und einer Straße.
 * Damit läuft der Editor ohne Netz; Feuerwehr-Daten und Nominatim kommen ebenfalls als Attrappe.
 */
import { zxyToTileId } from 'pmtiles';

const Z = 15, X = 17414, Y = 11180, N = 2 ** Z;
export const STUB_CENTER = {
    lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * (Y + 0.5)) / N))) * 180) / Math.PI,
    lon: ((X + 0.5) / N) * 360 - 180,
};

const varint = (n) => { const out = []; for (; n > 127; n = Math.floor(n / 128)) out.push((n % 128) | 128); out.push(n); return out; };
const bytes = (field, data) => [...varint(field * 8 + 2), ...varint(data.length), ...data];
const uint = (field, n) => [...varint(field * 8), ...varint(n)];
const str = (s) => [...Buffer.from(s, 'utf8')];
const zigzag = (n) => (n < 0 ? -n * 2 - 1 : n * 2);

/** Eine Kachel mit der Ebene „roads“: Teststraße quer durch die Mitte. */
function tile() {
    const geometry = [9, zigzag(200), zigzag(2100), 10, zigzag(3600), zigzag(0)].flatMap(varint);
    const feature = [...bytes(2, [0, 0, 1, 1]), ...uint(3, 2), ...bytes(4, geometry)];
    const layer = [
        ...bytes(1, str('roads')), ...bytes(2, feature),
        ...bytes(3, str('name')), ...bytes(3, str('kind')),
        ...bytes(4, bytes(1, str('Teststraße'))), ...bytes(4, bytes(1, str('minor_road'))),
        ...uint(5, 4096), ...uint(15, 2),
    ];
    return Buffer.from(bytes(3, layer));
}

function archive() {
    const data = tile(), meta = Buffer.from('{"vector_layers":[]}');
    const root = Buffer.from([1, ...varint(zxyToTileId(Z, X, Y)), 1, ...varint(data.length), 1]); // ein Eintrag: ID, Lauflänge, Länge, Lage + 1
    const head = Buffer.alloc(127);
    head.write('PMTiles', 0, 'latin1'); head[7] = 3;
    const sizes = [127, root.length, 127 + root.length, meta.length, 0, 0, 127 + root.length + meta.length, data.length, 1, 1, 1];
    sizes.forEach((v, i) => head.writeBigUInt64LE(BigInt(v), 8 + i * 8));
    head[96] = 1; head[97] = 1; head[98] = 1; head[99] = 1; head[100] = Z; head[101] = Z;
    [5, 45, 17, 56].forEach((v, i) => head.writeInt32LE(v * 1e7, 102 + i * 4));
    return Buffer.concat([head, root, meta, data, Buffer.alloc(20000)]); // Füllung: pmtiles liest immer die ersten 16 KiB
}

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': '*' };

export async function stubOrtsplan(page, { search = [], ways = false } = {}) {
    const file = archive();
    await page.route('https://pipeline.openfiremap.org/**', (route) => {
        const url = new URL(route.request().url());
        if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...CORS, 'Access-Control-Allow-Headers': '*' } });
        if (url.pathname === '/basemap/de.json') return route.fulfill({ headers: CORS, json: { file: 'basemap/stub.pmtiles', osm_data_until: '2026-12-01T00:00:00Z' } });
        // Zusatzdatei (Wege, Grenzen): hier dieselbe Kachel, es zählt nur, welche Ebenen der Plan einbaut
        if (ways && url.pathname === '/basemap/ways.json') return route.fulfill({ headers: CORS, json: { file: 'basemap/ways-stub.pmtiles', coverage: { type: 'MultiPolygon', coordinates: [[[[5, 45], [17, 45], [17, 56], [5, 56], [5, 45]]]] } } });
        if (url.pathname === '/metadata.json') return route.fulfill({ headers: CORS, json: { generated_at: 'stub', osm_data_until: '2026-12-02T00:00:00Z' } });
        const range = /bytes=(\d+)-(\d+)/.exec(route.request().headers().range || '');
        if (!url.pathname.endsWith('.pmtiles') || !range) return route.fulfill({ status: 404, headers: CORS, body: '' });
        const body = file.subarray(Number(range[1]), Number(range[2]) + 1);
        return route.fulfill({ status: 206, headers: { ...CORS, 'Content-Range': `bytes ${range[1]}-${range[2]}/${file.length}`, 'Content-Type': 'application/octet-stream' }, body });
    });
    await page.route('https://nominatim.openstreetmap.org/**', (route) => route.fulfill({
        headers: CORS, json: route.request().url().includes('/search') ? search : { address: { village: 'Testdorf' } },
    }));
}
