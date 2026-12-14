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
    await expect(page.locator('#selection-info')).toBeVisible();
    await page.evaluate(async () => (await import('/src/js/export.js')).setExportZoom(15)); // Zoom steht im Dialog „Plan erstellen“
    await expect(page.locator('#zoom-15')).toHaveAttribute('aria-pressed', 'true');
}

async function confirmDownload(page, format, title) {
    await page.locator(`#${format}-btn`).click();
    await page.locator('#export-confirm-title').fill(title);
    const download = page.waitForEvent('download');
    await page.locator('#export-confirm-ok').click();
    return download;
}

test('PNG/PDF öffnen „Plan erstellen“ mit Einstellungen, GPX/CSV nur den Titel', async ({ page }) => {
    await page.route(REVERSE, route => route.fulfill({ json: { address: { city: 'Testort' } } }));
    await prepare(page);
    const header = page.locator('#export-confirm-header');
    const options = page.locator('#export-plan-options');

    await page.locator('#pdf-btn').click();
    await expect(header).toHaveText('Plan erstellen');
    await expect(options).toBeVisible();
    await expect(page.locator('#zoom-limit-hint')).not.toBeEmpty();
    await page.locator('#zoom-16').click();
    await expect(page.locator('#zoom-16')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#export-confirm-cancel').click();
    await expect(page.locator('#export-title-modal')).toBeHidden();

    await page.locator('#export-btn-trigger').click();
    await page.locator('#gpx-btn').click();
    await expect(options).toBeHidden();
    await expect(header).not.toHaveText('Plan erstellen');
    await page.locator('#export-confirm-cancel').click();

    // Die Wahl bleibt beim nächsten Plan erhalten
    await page.locator('#export-btn-trigger').click();
    await page.locator('#png-btn').click();
    await expect(page.locator('#zoom-16')).toHaveAttribute('aria-pressed', 'true');
});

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
        window.State.selection.finalBounds = window.State.map.createBounds(49.559, 11.361, 49.561, 11.365);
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

/** PNG-Maße aus dem IHDR-Block (Bytes 16–23). */
function pngSize(buf) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

test('„Nur Karte“ lässt Rahmen und Kopf weg und schreibt die Quellenangabe ins Bild', async ({ page }) => {
    await page.route(REVERSE, route => route.fulfill({ json: { address: { city: 'Testort' } } }));
    await prepare(page);

    const planFile = await (await confirmDownload(page, 'png', 'Plan')).path();
    const plan = pngSize(await readFile(planFile));

    await page.locator('#export-btn-trigger').click();
    await page.locator('#png-btn').click();
    // Gestaltung steht im Dialog „Plan erstellen“; der Hinweis folgt dem Wechsel sofort
    await expect(page.locator('#export-confirm-plain-hint')).toBeHidden();
    await page.locator('#layout-plain').click();
    await expect(page.locator('#layout-plain')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#layout-plan')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#export-confirm-plain-hint')).toBeVisible();
    await expect(page.locator('#export-confirm-title')).toHaveAttribute('aria-describedby', 'export-confirm-plain-hint');
    await page.locator('#export-confirm-title').fill('Karte');
    const download = page.waitForEvent('download');
    await page.locator('#export-confirm-ok').click();
    const plainBuf = await readFile(await (await download).path());
    const plain = pngSize(plainBuf);

    // Rand 2 × 40 px, Kopf 170 px und Fuß 60 px entfallen (mal Pixeldichte der @2x-Kacheln)
    const ratio = (plan.width - plain.width) / 80;
    expect([1, 2]).toContain(ratio);
    expect(plan.height - plain.height).toBe(310 * ratio);

    // Unten rechts liegt der helle Quellenkasten über der grauen Kachel-Attrappe, in der Ecke selbst (Randabstand) nicht
    const probe = await page.evaluate(async ({ b64, ratio }) => {
        const { plainOverlayMetrics } = await import('/src/js/export.js');
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0);
        const { inset } = plainOverlayMetrics(img.width / ratio, img.height / ratio, 'free');
        const px = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data.slice(0, 3));
        const d = inset * ratio;
        return { box: px(img.width - d - 2, img.height - d - 2), corner: px(img.width - 2, img.height - 2) };
    }, { b64: plainBuf.toString('base64'), ratio });
    expect(Math.min(...probe.box)).toBeGreaterThan(Math.max(...probe.corner));

    // Der Hinweis gilt nur für Bilder: GPX zeigt ihn nicht
    await page.locator('#export-btn-trigger').click();
    await page.locator('#gpx-btn').click();
    await expect(page.locator('#export-confirm-plain-hint')).toBeHidden();
    await expect(page.locator('#export-confirm-title')).not.toHaveAttribute('aria-describedby', /./);
});

test('Abbruch während der PNG-Kodierung lädt nichts herunter und meldet keinen Erfolg', async ({ page }) => {
    await page.addInitScript(() => {
        // toBlob anhalten, bis der Test den Abbruch ausgelöst hat
        const toBlob = HTMLCanvasElement.prototype.toBlob;
        HTMLCanvasElement.prototype.toBlob = function (cb, ...args) {
            window.pngEncoding = true;
            window.finishPng = () => toBlob.call(this, cb, ...args);
        };
    });
    await prepare(page);
    let downloaded = false;
    page.on('download', () => { downloaded = true; });
    await page.locator('#png-btn').click();
    await page.locator('#export-confirm-title').fill('Abbruch');
    await page.locator('#export-confirm-ok').click();
    await page.waitForFunction(() => window.pngEncoding === true, null, { timeout: 30000 });
    await page.evaluate(async () => (await import('/src/js/export.js')).cancelExport());
    await page.evaluate(() => window.finishPng());
    await page.waitForTimeout(1000);
    expect(downloaded).toBe(false);
    await expect(page.locator('#notification-box')).not.toContainText('Download gestartet');
});
