import { readFile } from 'node:fs/promises';
import { test, expect } from './helpers/fixtures.mjs';
import { CARTO_STUB_COLORS } from './helpers/fixtures.mjs';

// CARTO-Vektorkarten (Schritt 1, zusätzlich zu den Rasterebenen). Alle CARTO-Anfragen kommen aus der Attrappe in
// helpers/fixtures.mjs: Stil mit eigener Hintergrundfarbe je Karte, Vektorkachel, Schriften, Symbole.
const HYDRANT = { type: 'node', id: 1, lat: 49.555, lon: 11.35, tags: { emergency: 'fire_hydrant' } };
const STYLES = [
    { key: 'voyager_vector', style: 'voyager', raster: 'voyager' },
    { key: 'positron_vector', style: 'positron', raster: 'positron' },
    { key: 'dark_vector', style: 'dark-matter', raster: 'dark' },
];

async function stubData(page) {
    await page.route('**/api/interpreter', (route) => route.fulfill({ json: { elements: [HYDRANT] } }));
    await page.route('**/nominatim.openstreetmap.org/reverse?**', (route) => route.fulfill({ json: { address: { city: 'Testort' } } }));
}

/** Zählt CARTO-Anfragen nach Art. */
function trackCarto(page) {
    const seen = { style: [], mvt: 0, glyphs: 0, sprite: 0, raster: 0 };
    page.on('request', (req) => {
        const url = req.url();
        if (!/basemaps\.cartocdn\.com\//.test(url)) return;
        if (/-gl-style\/style\.json/.test(url)) seen.style.push(url);
        else if (/\.mvt(\?|$)/.test(url)) seen.mvt++;
        else if (/\.pbf(\?|$)/.test(url)) seen.glyphs++;
        else if (/\/sprite/.test(url)) seen.sprite++;
        else seen.raster++;
    });
    return seen;
}

async function waitForGlCanvas(page) {
    await expect(page.locator('#map .leaflet-gl-layer canvas')).toHaveCount(1);
    // Hintergrund der Attrappe ist gezeichnet (WebGL, darum über drawImage in einen 2D-Canvas gelesen)
    await expect.poll(() => page.evaluate(() => {
        const gl = document.querySelector('#map .leaflet-gl-layer canvas');
        if (!gl || !gl.width) return null;
        const c = document.createElement('canvas');
        c.width = 1; c.height = 1;
        const ctx = c.getContext('2d');
        ctx.drawImage(gl, gl.width / 2, gl.height / 4, 1, 1, 0, 0, 1, 1);
        return Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3));
    }), { timeout: 15000 }).not.toBeNull();
}

test.describe('CARTO-Vektorkarten', () => {
    for (const { key, style } of STYLES) {
        test(`${key}: Auswahl, Link, Logo, Quellenangabe und Anfragen`, async ({ page }) => {
            await stubData(page);
            const seen = trackCarto(page);
            await page.goto('/?lang=de#15/48.85660/2.35220/osm');
            await page.locator('#layer-btn-trigger').click();
            await page.locator(`#btn-${key}`).click();
            await expect(page.locator(`#btn-${key}`)).toHaveAttribute('aria-pressed', 'true');
            await expect.poll(() => page.evaluate(() => location.hash)).toMatch(new RegExp(`/${key}$`));
            await waitForGlCanvas(page);

            // Logo mit Link auf carto.com neben der Quellenangabe, Quellenangabe nennt OSM und CARTO
            const logo = page.locator('.leaflet-bottom.leaflet-right .carto-logo');
            await expect(logo).toHaveCount(1);
            await expect(logo).toBeVisible();
            await expect(logo).toHaveAttribute('href', 'https://carto.com/');
            await expect(logo).toHaveAccessibleName(/CARTO/);
            await expect(logo.locator('img')).toHaveAttribute('src', '/carto/CARTO-logo-positive.svg');
            await expect.poll(() => logo.locator('img').evaluate((img) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
            const attribution = page.locator('.leaflet-control-attribution');
            await expect(attribution).toContainText('OpenStreetMap');
            await expect(attribution).toContainText('CARTO');

            // Offizielle Style-URL mit Schlüssel; Kacheln, Symbole, Schriften aus dem Stil
            expect(seen.style.some((u) => u.startsWith(`https://basemaps.cartocdn.com/gl/${style}-gl-style/style.json?key=`))).toBe(true);
            await expect.poll(() => seen.mvt).toBeGreaterThan(0);
            await expect.poll(() => seen.sprite).toBeGreaterThan(0);
            await expect.poll(() => seen.glyphs).toBeGreaterThan(0);
            await expect(page.locator('#basemap-unavailable-alert')).toHaveCount(0);
        });
    }

    test('Link mit Vektor-Kennung startet die Vektorkarte, alte Kennungen bleiben Raster', async ({ page }) => {
        await stubData(page);
        const seen = trackCarto(page);
        await page.goto('/?lang=de#16/49.55500/11.35000/positron_vector');
        await expect(page.locator('#btn-positron_vector')).toHaveAttribute('aria-pressed', 'true');
        await waitForGlCanvas(page);

        // Bestehender Link "positron": weiter die Rasterebene, kein Vektor-Stil
        seen.style.length = 0;
        await page.goto('/?lang=de#16/49.55500/11.35000/positron');
        await page.reload();
        await expect(page.locator('#btn-positron')).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('#map .leaflet-tile-pane img[src*="light_all"]').first()).toBeAttached();
        await expect(page.locator('#map .leaflet-gl-layer')).toHaveCount(0);
        await expect(page.locator('.carto-logo')).toHaveCount(0);
        expect(seen.style).toEqual([]);
    });

    test('Schnelle Wechsel hinterlassen genau eine Ebene, kein altes Logo, keine fremde Quellenangabe', async ({ page }) => {
        await stubData(page);
        await page.goto('/?lang=de#15/48.85660/2.35220/osm');
        await expect(page.locator('#btn-osm')).toHaveAttribute('aria-pressed', 'true');
        // Ohne Menü: direkt nacheinander, während der Stil noch lädt
        await page.evaluate(() => {
            for (const key of ['voyager_vector', 'dark_vector', 'positron', 'positron_vector', 'osm', 'dark_vector']) {
                document.getElementById(`btn-${key}`).click();
            }
        });
        await expect(page.locator('#btn-dark_vector')).toHaveAttribute('aria-pressed', 'true');
        await waitForGlCanvas(page);
        await page.waitForTimeout(500);
        await expect(page.locator('#map .leaflet-gl-layer')).toHaveCount(1);
        await expect(page.locator('#map .leaflet-tile-pane .leaflet-layer:not(.leaflet-gl-layer)')).toHaveCount(0);
        await expect(page.locator('.carto-logo')).toHaveCount(1);

        // Zurück auf eine Rasterebene: WebGL-Ebene, Logo und CARTO-Angabe verschwinden
        await page.evaluate(() => document.getElementById('btn-osm').click());
        await expect(page.locator('#map .leaflet-gl-layer')).toHaveCount(0);
        await expect(page.locator('.carto-logo')).toHaveCount(0);
        await expect(page.locator('.leaflet-control-attribution')).not.toContainText('CARTO');
    });

    test('Stil nicht ladbar: Raster-Zwilling mit Hinweis, kein Logo', async ({ page }) => {
        await stubData(page);
        await page.route('**/gl/voyager-gl-style/style.json**', (route) => route.fulfill({ status: 503, body: 'down' }));
        await page.goto('/?lang=de#15/48.85660/2.35220/voyager_vector');
        await expect(page.locator('#btn-voyager_vector')).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('#map .leaflet-tile-pane img[src*="rastertiles/voyager"]').first()).toBeAttached();
        await expect(page.locator('#notification-live-status')).toContainText('Rasterkarte');
        await expect(page.locator('#map .leaflet-gl-layer')).toHaveCount(0);
        await expect(page.locator('.carto-logo')).toHaveCount(0);
    });

    test('Hängender Stil: nach der Zeitgrenze Raster-Zwilling, kein Dauer-Leerlauf', async ({ page }) => {
        test.setTimeout(60000);
        await stubData(page);
        // Antwort kommt nie (Route bleibt offen)
        await page.route('**/gl/positron-gl-style/style.json**', () => {});
        await page.goto('/?lang=de#15/48.85660/2.35220/positron_vector');
        await expect(page.locator('#btn-positron_vector')).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('#map .leaflet-tile-pane img[src*="light_all"]').first()).toBeAttached({ timeout: 25000 });
        await expect(page.locator('#notification-live-status')).toContainText('Rasterkarte');
        await expect(page.locator('.carto-logo')).toHaveCount(0);
    });

    test('Eine fehlende Vektorkachel löst keine Warnung aus, viele schon', async ({ page }) => {
        await stubData(page);
        let failed = 0;
        await page.route('**/stub/vectortiles/**', (route) => {
            if (failed++ === 0) return route.fulfill({ status: 500, body: '' });
            return route.fallback();
        });
        await page.goto('/?lang=de#15/48.85660/2.35220/voyager_vector');
        await waitForGlCanvas(page);
        await page.waitForTimeout(1000);
        expect(failed).toBeGreaterThan(1);
        await expect(page.locator('#basemap-unavailable-alert')).toHaveCount(0);

        // Alle Kacheln scheitern (z. B. Kontingent aufgebraucht, Sperre): Hinweis mit Ebenenwahl, ohne Ursache zu behaupten
        await page.unroute('**/stub/vectortiles/**');
        await page.route('**/stub/vectortiles/**', (route) => route.fulfill({ status: 403, body: '' }));
        await page.evaluate(() => document.getElementById('btn-dark_vector').click());
        await expect(page.locator('#basemap-unavailable-alert')).toBeVisible();
        await expect(page.locator('#basemap-unavailable-alert')).not.toContainText(/Kontingent|quota/i);
    });
});

/** Liest Pixel aus der heruntergeladenen PNG-Datei (im Browser dekodiert). */
async function samplePng(page, file, points) {
    const b64 = (await readFile(file)).toString('base64');
    return page.evaluate(async ({ b64, points }) => {
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0);
        return {
            width: c.width,
            height: c.height,
            pixels: points.map(([fx, fy]) => Array.from(ctx.getImageData(Math.floor(fx * c.width), Math.floor(fy * c.height), 1, 1).data.slice(0, 3))),
        };
    }, { b64, points });
}

/** Stärkster Kanal der Attrappen-Farbe (nach der Druckkurve bleibt er der stärkste). */
function dominantChannel(rgb) {
    return rgb.indexOf(Math.max(...rgb));
}

async function prepareExport(page, key, layout) {
    await stubData(page);
    // Karte auf Zoom 16, Auswahl übernehmen, dann wegschieben: Exportfläche liegt außerhalb des sichtbaren Ausschnitts
    await page.goto('about:blank'); // sonst ändert ein zweiter Aufruf im selben Tab nur den Hash
    await page.goto(`/?lang=de#16/49.55500/11.35000/${key}`);
    await expect(page.locator(`#btn-${key}`)).toHaveAttribute('aria-pressed', 'true');
    if (key.endsWith('_vector')) await waitForGlCanvas(page);
    await page.waitForFunction(() => window.State?.cachedElements?.length > 0);
    await page.locator('#export-btn-trigger').click();
    await page.locator('#select-view-btn').click();
    await page.evaluate(() => window.State.map.panBy([2000, 1500], { animate: false }));
    // Export-Zoom 17 > Kartenzoom: Bild größer als der Bildschirm, mehrere Blöcke
    await page.locator('#zoom-17').click();
    await page.locator(`#layout-${layout}`).click();
}

test.describe('CARTO-Vektorkarten im Export', () => {
    test.setTimeout(120000);

    for (const { key, style } of STYLES) {
        test(`${key}: PNG zeigt die ganze abweichende Exportfläche als Vektorkarte`, async ({ page }) => {
            const warnings = [];
            page.on('console', (m) => { if (m.type() === 'warning') warnings.push(m.text()); });
            await prepareExport(page, key, 'plain');
            const sel = await page.evaluate(() => {
                const s = window.State.selection.finalBounds;
                const v = window.State.map.getBounds();
                return { insideView: v.contains(s) };
            });
            expect(sel.insideView).toBe(false);

            await page.locator('#png-btn').click();
            await page.locator('#export-confirm-title').fill(`Vektor ${key}`);
            const download = page.waitForEvent('download');
            await page.locator('#export-confirm-ok').click();
            const file = await download;
            expect(file.suggestedFilename()).toMatch(/\.png$/);
            expect(warnings.filter((w) => w.includes('CARTO-Vektorkarte nicht gezeichnet'))).toEqual([]);

            // Raster über die ganze Fläche (ohne Rand mit Quellenangabe unten): überall die Farbe der Attrappe
            const grid = [];
            for (let x = 0.03; x < 1; x += 0.0625) for (let y = 0.03; y < 0.85; y += 0.0625) grid.push([x, y]);
            const { width, pixels } = await samplePng(page, await file.path(), grid);
            expect(width).toBeGreaterThan(1440);
            const want = dominantChannel(CARTO_STUB_COLORS[style]);
            const matching = pixels.filter((p) => dominantChannel(p) === want && Math.max(...p) - Math.min(...p) > 40);
            // Marker und Grenzen dürfen einzelne Punkte verdecken, Löcher (weiß) oder Rasterkacheln (grau) nicht
            expect(matching.length / pixels.length).toBeGreaterThan(0.95);
        });

        test(`${key}: PDF mit Vektorkarte ohne Rückfall`, async ({ page }) => {
            const warnings = [];
            page.on('console', (m) => { if (m.type() === 'warning') warnings.push(m.text()); });
            await prepareExport(page, key, 'plan');
            await page.locator('#pdf-btn').click();
            await page.locator('#export-confirm-title').fill(`Vektor ${key}`);
            const download = page.waitForEvent('download');
            await page.locator('#export-confirm-ok').click();
            const file = await download;
            expect(file.suggestedFilename()).toMatch(/\.pdf$/);
            const pdf = await readFile(await file.path());
            expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
            expect(pdf.length).toBeGreaterThan(20000);
            expect(warnings.filter((w) => w.includes('CARTO-Vektorkarte nicht gezeichnet'))).toEqual([]);
            await expect(page.locator('#notification-live-status')).not.toContainText('Rasterkarte');
        });
    }

    test('Fehlen Vektorkacheln beim Export, folgt der Raster-Zwilling mit Hinweis', async ({ page }) => {
        const warnings = [];
        page.on('console', (m) => { if (m.type() === 'warning') warnings.push(m.text()); });
        await prepareExport(page, 'voyager_vector', 'plain');
        await page.route('**/stub/vectortiles/**', (route) => route.fulfill({ status: 500, body: '' }));
        await page.locator('#png-btn').click();
        await page.locator('#export-confirm-title').fill('Rückfall');
        const download = page.waitForEvent('download');
        await page.locator('#export-confirm-ok').click();
        const file = await download;
        expect(file.suggestedFilename()).toMatch(/\.png$/);
        expect(warnings.some((w) => w.includes('CARTO-Vektorkarte nicht gezeichnet'))).toBe(true);
        await expect(page.locator('#notification-live-status')).toContainText('CARTO-Rasterkarte');
    });

    for (const layout of ['plan', 'plain']) {
        test(`Logo im Export (${layout}): bei der Vektorkarte ja, bei der Rasterkarte nein`, async ({ page }) => {
            const navyPixels = async (key) => {
                await prepareExport(page, key, layout);
                await page.locator('#png-btn').click();
                await page.locator('#export-confirm-title').fill(`Logo ${key}`);
                const download = page.waitForEvent('download');
                await page.locator('#export-confirm-ok').click();
                const file = await download;
                if (process.env.OFM_SAVE_EXPORTS) await file.saveAs(`${process.env.OFM_SAVE_EXPORTS}/${layout}-${key}.png`);
                const b64 = (await readFile(await file.path())).toString('base64');
                // Logofarbe #162945 in der Ecke, in die das Logo gehört (Plan: unten links in der Karte, Nur Karte: unten rechts)
                return page.evaluate(async ({ b64, layout }) => {
                    const img = new Image();
                    img.src = `data:image/png;base64,${b64}`;
                    await img.decode();
                    const c = document.createElement('canvas');
                    c.width = img.naturalWidth; c.height = img.naturalHeight;
                    const ctx = c.getContext('2d');
                    ctx.drawImage(img, 0, 0);
                    const w = Math.floor(c.width * 0.2);
                    const h = Math.floor(c.height * 0.25);
                    const x = layout === 'plan' ? 0 : c.width - w;
                    const d = ctx.getImageData(x, c.height - h, w, h).data;
                    let n = 0;
                    for (let i = 0; i < d.length; i += 4) {
                        if (Math.abs(d[i] - 22) < 14 && Math.abs(d[i + 1] - 41) < 14 && Math.abs(d[i + 2] - 69) < 14) n++;
                    }
                    return n;
                }, { b64, layout });
            };
            const withLogo = await navyPixels('voyager_vector');
            const raster = await navyPixels('voyager');
            // Die Quellenangabe (#0f172a) liegt farblich nahe am Logo, darum zählt der Unterschied
            expect(withLogo - raster).toBeGreaterThan(200);
        });
    }
});
