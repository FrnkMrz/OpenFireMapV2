import { test, expect } from './helpers/fixtures.mjs';
import { tinyArchive, TILE_OFFSET } from './helpers/tiny-pmtiles.mjs';

// Der Server schickt auf den ersten Range-Abruf der Grundkarte manchmal die ganze Datei (HTTP 200 statt 206). Die Karte
// muss denselben Bereich neu holen und danach Kacheln laden, statt bis zum Neuladen leer zu bleiben (basemap-source.js).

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
