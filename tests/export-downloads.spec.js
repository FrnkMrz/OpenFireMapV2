import { readFile } from 'node:fs/promises';
import { test, expect } from './helpers/fixtures.mjs';

const REVERSE = '**/nominatim.openstreetmap.org/reverse?**';
const HYDRANT = {
    type: 'node', id: 1, lat: 49.555, lon: 11.35,
    tags: { emergency: 'fire_hydrant', name: 0 },
};
const BENCH = {
    type: 'node', id: 2, lat: 49.555, lon: 11.35,
    tags: { amenity: 'bench', name: 'Testbank' },
};

async function prepare(page) {
    await page.route('**/pipeline.openfiremap.org/**', (route) => route.abort());
    await page.addInitScript(elements => {
        const fetchImpl = window.fetch.bind(window);
        window.fetch = (url, options) => {
            if (!String(url).endsWith('/api/interpreter')) return fetchImpl(url, options);
            return Promise.resolve(new Response(JSON.stringify({ elements }), {
                headers: { 'content-type': 'application/json' },
            }));
        };
    }, [HYDRANT, BENCH]);
    await page.goto('/?lang=de#14/49.555/11.35/voyager');
    await page.locator('#export-btn-trigger').click();
    await page.locator('#select-view-btn').click();
    await page.locator('#zoom-15').click();
}

async function confirmDownload(page, format, title) {
    await page.locator(`#${format}-btn`).click();
    await page.locator('#export-confirm-title').fill(title);
    const download = page.waitForEvent('download');
    await page.locator('#export-confirm-ok').click();
    return download;
}

test('der Ortsvorschlag respektiert ein bearbeitetes und wieder geleertes Feld', async ({ page }) => {
    await page.addInitScript(() => {
        const fetchImpl = window.fetch.bind(window);
        window.finishPlaceLookup = null;
        window.fetch = (url, options) => {
            if (!String(url).includes('nominatim.openstreetmap.org/reverse?')) return fetchImpl(url, options);
            // Die Antwort kommt absichtlich trotz Abbruch an, um den UI-Schutz zu prüfen.
            return new Promise(resolve => {
                window.finishPlaceLookup = () => resolve({ ok: true, json: async () => ({ address: { city: 'Zu spät' } }) });
            });
        };
    });
    await prepare(page);
    await page.locator('#png-btn').click();
    const input = page.locator('#export-confirm-title');
    await page.waitForFunction(() => Boolean(window.finishPlaceLookup));
    await input.fill('Eigener Titel');
    await expect(input).toHaveValue('Eigener Titel');
    await input.clear();
    await page.evaluate(async () => {
        window.finishPlaceLookup();
        await new Promise(requestAnimationFrame);
    });
    await expect(input).toHaveValue('');
    await expect(input).toHaveAttribute('placeholder', 'Titel eingeben');
});

test('ein leer bestätigter PNG-Titel verwendet den ausgewählten Ausschnitt', async ({ page }) => {
    const queries = [];
    await page.route(REVERSE, route => {
        const params = new URL(route.request().url()).searchParams;
        queries.push([Number(params.get('lat')), Number(params.get('lon'))]);
        if (queries.length === 1) return route.fulfill({ status: 503 });
        return route.fulfill({ json: { address: { city: 'Auswahl Ort' } } });
    });
    await prepare(page);
    await page.evaluate(() => {
        window.State.selection.finalBounds = window.L.latLngBounds([49.559, 11.361], [49.561, 11.365]);
        window.State.selection.active = false;
    });

    await page.locator('#png-btn').click();
    await expect(page.locator('#export-confirm-title')).toHaveAttribute('placeholder', 'Titel eingeben');
    const download = page.waitForEvent('download');
    await page.locator('#export-confirm-ok').click();
    expect((await download).suggestedFilename()).toBe('Auswahl_Ort_Z15.png');
    expect(queries).toHaveLength(2);
    expect(queries[1][0]).toBeCloseTo(49.56, 5);
    expect(queries[1][1]).toBeCloseTo(11.363, 5);
});

for (const format of ['gpx', 'csv']) {
    test(`${format.toUpperCase()} zählt exportierte Objekte und hält die Download-URL gültig`, async ({ page }) => {
        await page.addInitScript(() => {
            const create = URL.createObjectURL.bind(URL);
            const revoke = URL.revokeObjectURL.bind(URL);
            window.exportBlobUrls = [];
            window.revokedBlobUrls = [];
            URL.createObjectURL = (blob) => {
                const url = create(blob);
                if (blob instanceof Blob && /csv|gpx/.test(blob.type)) window.exportBlobUrls.push(url);
                return url;
            };
            URL.revokeObjectURL = (url) => {
                window.revokedBlobUrls.push(url);
                revoke(url);
            };
        });
        await page.route(REVERSE, route => route.fulfill({ json: { address: { city: 'Testort' } } }));
        await prepare(page);
        const download = await confirmDownload(page, format, 'Gebiet/West');
        const contents = await readFile(await download.path(), 'utf8');
        expect(download.suggestedFilename()).toMatch(new RegExp(`Gebiet_West\\.${format}$`));
        expect(contents).not.toContain('Testbank');
        if (format === 'gpx') expect(contents).toContain('<name>0</name>');
        else expect(contents).toContain(';"0";');
        await expect(page.locator('#notification-live-status')).toContainText(`1 Objekte als ${format.toUpperCase()}`);
        const urls = await page.evaluate(() => ({ created: window.exportBlobUrls, revoked: window.revokedBlobUrls }));
        expect(urls.created).toHaveLength(1);
        expect(urls.revoked).not.toContain(urls.created[0]);
    });
}

for (const format of ['png', 'pdf']) {
    test(`${format.toUpperCase()} ersetzt Trennzeichen im Dateinamen`, async ({ page }) => {
        await page.route(REVERSE, route => route.fulfill({ json: { address: { city: 'Testort' } } }));
        await prepare(page);
        const download = await confirmDownload(page, format, 'Gebiet/West\\Nord');
        expect(download.suggestedFilename()).toBe(`Gebiet_West_Nord_Z15.${format}`);
    });
}
