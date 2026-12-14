import { test, expect } from './helpers/fixtures.mjs';

const SATELLITE = /server\.arcgisonline\.com\/ArcGIS\/rest\/services\/World_Imagery\/MapServer\/tile\//;
const HYDRANT = { type: 'node', id: 1, lat: 49.555, lon: 11.35, tags: { emergency: 'fire_hydrant' } };
const TILE = '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="gray"/></svg>';
const fulfillTile = (route) => route.fulfill({
    contentType: 'image/svg+xml',
    headers: { 'Access-Control-Allow-Origin': '*' },
    body: TILE,
});

async function prepare(page) {
    await page.route('**/pipeline.openfiremap.org/**', (route) => route.abort());
    await page.route('**/api/interpreter', (route) => route.fulfill({ json: { elements: [HYDRANT] } }));
    await page.route('**/nominatim.openstreetmap.org/reverse?**', (route) => route.fulfill({ json: { address: { city: 'Testort' } } }));
    await page.goto('/?lang=de#16/49.555/11.35/voyager');
    await page.locator('#export-btn-trigger').click();
    await page.locator('#select-view-btn').click();
    await page.evaluate(async () => (await import('/src/js/export.js')).setExportZoom(18)); // Zoom steht im Dialog „Plan erstellen“
    await expect(page.locator('#zoom-18')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#btn-satellite').evaluate(button => button.click());
    await expect(page.locator('#btn-satellite')).toHaveAttribute('aria-pressed', 'true');
    await page.waitForFunction(() => window.State?.cachedElements?.length > 0);
}

async function startPng(page) {
    await page.locator('#png-btn').click();
    await page.locator('#export-confirm-title').fill('Testexport');
    await page.locator('#export-confirm-ok').click();
}

test('PNG nutzt nach Ebenenwechsel ausschließlich die native Kachelstufe', async ({ page }) => {
    const tileZooms = new Set();
    await page.route(SATELLITE, (route) => {
        const zoom = Number(new URL(route.request().url()).pathname.split('/').at(-3));
        if (zoom > 16) tileZooms.add(zoom);
        if (zoom > 17) return route.abort();
        return fulfillTile(route);
    });
    await prepare(page);
    const download = page.waitForEvent('download');
    await startPng(page);
    expect((await download).suggestedFilename()).toMatch(/_Z17\.png$/);
    expect([...tileZooms]).toEqual([17]);
});

test('PNG meldet den vollständigen Kachelausfall und erlaubt einen neuen Versuch', async ({ page }) => {
    let fail = true;
    await page.route(SATELLITE, (route) => {
        if (fail && route.request().url().includes('/tile/17/')) return route.fulfill({ status: 503 });
        return fulfillTile(route);
    });
    await prepare(page);
    await startPng(page);
    await expect(page.locator('#notification-live-alert')).toContainText('Kartenhintergrund');
    await expect(page.locator('#export-setup')).toBeVisible();
    fail = false;
    const download = page.waitForEvent('download');
    await startPng(page);
    expect((await download).suggestedFilename()).toMatch(/_Z17\.png$/);
});

test('Abbruch beendet hängende Kachelabrufe ohne Fehlermeldung und erlaubt Neustart', async ({ page }) => {
    let hold = true;
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    await page.route(SATELLITE, async (route) => {
        if (hold && route.request().url().includes('/tile/17/')) {
            await pending;
            await route.abort().catch(() => {});
            return;
        }
        await fulfillTile(route);
    });

    try {
        await prepare(page);
        const tileRequest = page.waitForRequest(request => SATELLITE.test(request.url()) && request.url().includes('/tile/17/'));
        await startPng(page);
        await tileRequest;
        await page.locator('#cancel-export-btn').click();
        await expect(page.locator('#export-setup')).toBeVisible({ timeout: 2000 });
        await expect(page.locator('#notification-live-alert')).toBeEmpty();
        hold = false;
        release();
        const download = page.waitForEvent('download');
        await startPng(page);
        expect((await download).suggestedFilename()).toMatch(/_Z17\.png$/);
    } finally {
        release();
    }
});
