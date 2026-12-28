import { test, expect } from './helpers/fixtures.mjs';
import { tinyArchive, TILE_OFFSET } from './helpers/tiny-pmtiles.mjs';

// Wege nach Zustand in der echten Karte: Einbau, Grenze des Datenbereichs, Ausfall. Offline mit winzigen Dateien.
const ring = [[11, 49], [12, 49], [12, 50], [11, 50], [11, 49]];

async function open(page, hash, { ways = 'ok' } = {}) {
    const file = tinyArchive();
    const serve = (broken) => (route) => {
        const [, from, to] = route.request().headers().range.match(/^bytes=(\d+)-(\d+)$/).map(Number);
        if (broken && from >= TILE_OFFSET) return route.abort();
        return route.fulfill({ status: 206, contentType: 'application/octet-stream', headers: { 'access-control-allow-origin': '*' }, body: file.subarray(from, to + 1) });
    };
    await page.route('**/elevation-tiles-prod/**', (route) => route.abort());
    await page.route('**/basemap/de.json', (route) => route.fulfill({ json: { file: 'basemap/test.pmtiles' } }));
    await page.route('**/basemap/test.pmtiles', serve(false));
    await page.route('**/basemap/ways.json', (route) => (ways === 'fehlt' ? route.abort() : route.fulfill({
        json: { file: 'basemap/ways-test.pmtiles', coverage: { type: 'MultiPolygon', coordinates: [[ring]] } },
    })));
    await page.route('**/basemap/ways-test.pmtiles', serve(ways === 'kachel'));
    await page.goto(`/?lang=de${hash}`);
}

const state = (page) => page.evaluate(async () => {
    const { State } = await import('/src/js/state.js');
    const gl = State.map?.getNativeMap?.();
    if (!gl?.getLayer('tracks')) return null;
    return { ways: Boolean(gl.getLayer('ofm-ways-track1')), tracks: JSON.stringify(gl.getFilter('tracks')) };
});

for (const layer of ['ofm', 'ofm_night']) {
    test(`${layer}: im Datenbereich ersetzen die Wege nach Zustand die bisherigen`, async ({ page }) => {
        await open(page, `#14/49.555/11.35/${layer}`);
        await expect.poll(() => state(page), { timeout: 15000 }).toEqual({ ways: true, tracks: 'false' });
    });
}

test('an der Grenze bleiben die bisherigen Wege jenseits des Datenbereichs', async ({ page }) => {
    await open(page, '#14/49.555/11/ofm');
    await expect.poll(async () => (await state(page))?.tracks, { timeout: 15000 }).toContain('within');
});

for (const ways of ['fehlt', 'kachel']) {
    test(`Ausfall (${ways}): bisherige Wege bleiben, keine Meldung`, async ({ page }) => {
        const failed = page.waitForEvent('requestfailed', (r) => r.url().includes('/basemap/ways'));
        await open(page, '#14/49.555/11.35/ofm', { ways });
        await failed;
        await expect.poll(async () => { const s = await state(page); return s && !s.ways && s.tracks !== 'false' && !s.tracks.includes('within'); }, { timeout: 15000 }).toBe(true);
        await expect(page.locator('#notification-live-alert')).toBeEmpty();
    });
}

test('Durchfahrtshöhen und Gewichtsgrenzen: zwei Schalter, am Anfang an, Wahl bleibt nach dem Neuladen', async ({ page }) => {
    const visible = () => page.evaluate(async () => {
        const { State } = await import('/src/js/state.js');
        const gl = State.map?.getNativeMap?.();
        return ['height', 'weight'].map((k) => gl?.getLayer(`ofm-ways-${k}-line`) && gl.getLayoutProperty(`ofm-ways-${k}-line`, 'visibility'));
    });
    const errors = [];
    page.on('console', (m) => { if (/limit:|could not be loaded/.test(m.text())) errors.push(m.text()); });
    await open(page, '#17/49.555/11.35/ofm');
    await expect.poll(visible, { timeout: 15000 }).toEqual(['visible', 'visible']);
    await page.locator('#layer-btn-trigger').click();
    const height = page.getByRole('button', { name: 'Durchfahrtshöhen' });
    const weight = page.getByRole('button', { name: 'Gewichtsgrenzen' });
    await expect(height).toHaveAttribute('aria-pressed', 'true');
    await height.press('Enter');
    await expect(height).toHaveAttribute('aria-pressed', 'false');
    await expect(weight).toHaveAttribute('aria-pressed', 'true');
    expect(await visible()).toEqual(['none', 'visible']);
    await page.reload();
    await expect.poll(visible, { timeout: 15000 }).toEqual(['none', 'visible']);
    await page.locator('#layer-btn-trigger').click();
    await expect(height).toHaveAttribute('aria-pressed', 'false');
    // Auf fremden Karten gibt es die Daten nicht: Schalter gesperrt wie "3D-Gebäude"
    await page.locator('#btn-voyager').click();
    await page.evaluate(() => document.getElementById('layer-menu').classList.remove('hidden'));
    await expect(weight).toBeDisabled();
    expect(errors).toEqual([]);
});
