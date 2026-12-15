import { test, expect, CARTO_STUB_MVT } from './helpers/fixtures.mjs';

// Der Server schickt auf den ersten Range-Abruf der Grundkarte manchmal die ganze Datei (HTTP 200 statt 206). Die Karte
// muss denselben Bereich neu holen und danach Kacheln laden, statt bis zum Neuladen leer zu bleiben (basemap-source.js).

const TILE_OFFSET = 20000; // hinter dem Kopf-Abruf (16 KiB): ein Abruf ab hier heißt, die Karte holt wirklich Kacheln

/** Kleinste gültige PMTiles-Datei (v3, unkomprimiert): eine Vektorkachel 0/0/0 für die ganze Welt. */
function tinyArchive() {
    const varint = (n) => {
        const out = [];
        while (n > 127) { out.push((n & 127) | 128); n >>>= 7; }
        return [...out, n];
    };
    const tile = CARTO_STUB_MVT;
    // Verzeichnis: 1 Eintrag, Kachel-ID 0, Lauflänge 1, Länge, Lage 0 (als 1 gespeichert)
    const dir = [1, 0, 1, ...varint(tile.length), 1];
    const file = Buffer.alloc(40000);
    file.write('PMTiles', 0, 'ascii');
    file[7] = 3;
    const u64 = (at, n) => file.writeBigUInt64LE(BigInt(n), at);
    u64(8, 127); u64(16, dir.length); // Wurzelverzeichnis
    u64(24, 200); u64(32, 2); // Metadaten
    u64(40, 202); u64(48, 0); // Unterverzeichnisse
    u64(56, TILE_OFFSET); u64(64, tile.length);
    u64(72, 1); u64(80, 1); u64(88, 1);
    file[96] = 1; // geordnet
    file[97] = 1; file[98] = 1; // keine Kompression
    file[99] = 1; // Vektorkacheln
    file.writeInt32LE(-180e7, 102); file.writeInt32LE(-85e7, 106);
    file.writeInt32LE(180e7, 110); file.writeInt32LE(85e7, 114);
    Buffer.from(dir).copy(file, 127);
    file.write('{}', 200, 'ascii');
    tile.copy(file, TILE_OFFSET);
    return file;
}

for (const path of ['/?lang=de#14/49.555/11.35/ofm', '/relay/']) {
    test(`Grundkarte lädt, obwohl der erste Abruf die ganze Datei liefert: ${path}`, async ({ page }) => {
        const file = tinyArchive();
        const requests = [];
        await page.route('**/elevation-tiles-prod/**', (route) => route.abort());
        await page.route('**/basemap/de.json', (route) => route.fulfill({ json: { file: 'basemap/test.pmtiles' } }));
        await page.route('**/basemap/test.pmtiles', (route) => {
            const [, from, to] = route.request().headers().range.match(/^bytes=(\d+)-(\d+)$/).map(Number);
            const status = requests.length === 0 ? 200 : 206;
            requests.push({ from, to, status });
            return route.fulfill({
                status,
                contentType: 'application/octet-stream',
                headers: { 'access-control-allow-origin': '*' },
                body: status === 200 ? file : file.subarray(from, to + 1),
            });
        });

        await page.goto(path);
        await expect.poll(() => requests.some((r) => r.status === 206 && r.from === TILE_OFFSET), { timeout: 15000 }).toBe(true);
        expect(requests[0]).toEqual({ from: 0, to: 16383, status: 200 });
        expect(requests[1]).toEqual({ from: 0, to: 16383, status: 206 });
    });
}
