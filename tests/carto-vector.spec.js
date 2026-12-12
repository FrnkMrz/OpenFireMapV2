import { readFile } from 'node:fs/promises';
import { test, expect } from './helpers/fixtures.mjs';
import { CARTO_STUB_COLORS, CARTO_STUB_GLYPH_RANGE } from './helpers/fixtures.mjs';

// CARTO-Vektorkarten (haben die Rasterebenen abgelöst; Raster nur noch als Rückfall). Alle CARTO-Anfragen kommen aus
// der Attrappe in helpers/fixtures.mjs: Stil mit eigener Hintergrundfarbe je Karte, Vektorkachel, Schriften, Symbole.
const HYDRANT = { type: 'node', id: 1, lat: 49.555, lon: 11.35, tags: { emergency: 'fire_hydrant' } };
const STYLES = [
    { key: 'voyager', style: 'voyager', raster: 'rastertiles/voyager' },
    { key: 'positron', style: 'positron', raster: 'light_all' },
    { key: 'dark', style: 'dark-matter', raster: 'dark_all' },
];
const CARTO_KEYS = STYLES.map((s) => s.key);

/** Eigene Grundkarte ohne bekannten Bereich (Datei fehlt): die CARTO-Karte liegt überall darunter. */
async function stubOfmWithoutBounds(page) {
    await page.route('**/basemap/de.json', (route) => route.fulfill({ json: { file: 'basemap/test.pmtiles' } }));
    await page.route('**/basemap/test.pmtiles', (route) => route.fulfill({ status: 404, body: '' }));
}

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

    test('Alte Links öffnen die Vektorkarte, Links der Testphase werden umgeleitet, Raster ist nicht wählbar', async ({ page }) => {
        await stubData(page);
        const seen = trackCarto(page);
        // Bestehender Link "positron": jetzt die Vektorkarte, keine Rasterkacheln
        await page.goto('/?lang=de#16/49.55500/11.35000/positron');
        await expect(page.locator('#btn-positron')).toHaveAttribute('aria-pressed', 'true');
        await waitForGlCanvas(page);
        expect(seen.style.some((u) => u.includes('/gl/positron-gl-style/'))).toBe(true);
        expect(seen.raster).toBe(0);
        // Keine doppelten Knöpfe mehr
        await expect(page.locator('[id$="_vector"]')).toHaveCount(0);

        // Link aus der Testphase: dieselbe Karte, Link wird auf die heutige Kennung umgeschrieben
        await page.goto('about:blank');
        await page.goto('/?lang=de#16/49.55500/11.35000/dark_vector');
        await expect(page.locator('#btn-dark')).toHaveAttribute('aria-pressed', 'true');
        await expect.poll(() => page.evaluate(() => location.hash)).toMatch(/\/dark$/);
        await waitForGlCanvas(page);

        // Interne Rasterebene im Link: Standard-Ebene des Orts
        await page.goto('about:blank');
        await page.goto('/?lang=de#16/48.85660/2.35220/voyager_raster');
        await expect(page.locator('#btn-voyager')).toHaveAttribute('aria-pressed', 'true');
        await waitForGlCanvas(page);
    });

    test('Schnelle Wechsel hinterlassen genau eine Ebene, kein altes Logo, keine fremde Quellenangabe', async ({ page }) => {
        await stubData(page);
        await page.goto('/?lang=de#15/48.85660/2.35220/osm');
        await expect(page.locator('#btn-osm')).toHaveAttribute('aria-pressed', 'true');
        // Ohne Menü: direkt nacheinander, während der Stil noch lädt
        await page.evaluate(() => {
            for (const key of ['voyager', 'dark', 'positron', 'osm', 'voyager', 'dark']) {
                document.getElementById(`btn-${key}`).click();
            }
        });
        await expect(page.locator('#btn-dark')).toHaveAttribute('aria-pressed', 'true');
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
        await page.goto('/?lang=de#15/48.85660/2.35220/voyager');
        await expect(page.locator('#btn-voyager')).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('#map .leaflet-tile-pane img[src*="rastertiles/voyager"]').first()).toBeAttached();
        await expect(page.locator('#notification-live-status')).toContainText('Rasterkarte');
        await expect(page.locator('#map .leaflet-gl-layer')).toHaveCount(0);
        await expect(page.locator('.carto-logo')).toHaveCount(0);
    });

    test('Beschriftung folgt der App-Sprache (deutscher Name statt englischem), auch beim Sprachwechsel', async ({ page }) => {
        const ranges = [];
        page.on('request', (r) => { const m = r.url().match(/\/fonts\/[^/]+\/(\d+-\d+)\.pbf/); if (m) ranges.push(m[1]); });
        await stubData(page);
        await page.goto('/?lang=de#14/48.85660/2.35220/voyager');
        await expect.poll(() => ranges.includes(CARTO_STUB_GLYPH_RANGE.de), { timeout: 15000 }).toBe(true);
        expect(ranges).not.toContain(CARTO_STUB_GLYPH_RANGE.en);

        // Sprachwechsel zur Laufzeit: englische Namen, ohne die Ebene neu zu laden
        ranges.length = 0;
        await page.evaluate(() => window.dispatchEvent(new CustomEvent('ofm:langchange', { detail: { lang: 'en' } })));
        await expect.poll(() => ranges.includes(CARTO_STUB_GLYPH_RANGE.en), { timeout: 15000 }).toBe(true);
    });

    test('Englische Oberfläche behält CARTOs englische Namen', async ({ page }) => {
        const ranges = [];
        page.on('request', (r) => { const m = r.url().match(/\/fonts\/[^/]+\/(\d+-\d+)\.pbf/); if (m) ranges.push(m[1]); });
        await stubData(page);
        await page.goto('/?lang=en#14/48.85660/2.35220/voyager');
        await expect.poll(() => ranges.includes(CARTO_STUB_GLYPH_RANGE.en), { timeout: 15000 }).toBe(true);
        expect(ranges).not.toContain(CARTO_STUB_GLYPH_RANGE.de);
    });

    test('Hängender Stil: nach der Zeitgrenze Raster-Zwilling, kein Dauer-Leerlauf', async ({ page }) => {
        test.setTimeout(60000);
        await stubData(page);
        // Antwort kommt nie (Route bleibt offen)
        await page.route('**/gl/positron-gl-style/style.json**', () => {});
        await page.goto('/?lang=de#15/48.85660/2.35220/positron');
        await expect(page.locator('#btn-positron')).toHaveAttribute('aria-pressed', 'true');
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
        await page.goto('/?lang=de#15/48.85660/2.35220/voyager');
        await waitForGlCanvas(page);
        await page.waitForTimeout(1000);
        expect(failed).toBeGreaterThan(1);
        await expect(page.locator('#basemap-unavailable-alert')).toHaveCount(0);

        // Alle Kacheln scheitern (z. B. Kontingent aufgebraucht, Sperre): Hinweis mit Ebenenwahl, ohne Ursache zu behaupten
        await page.unroute('**/stub/vectortiles/**');
        await page.route('**/stub/vectortiles/**', (route) => route.fulfill({ status: 403, body: '' }));
        await page.evaluate(() => document.getElementById('btn-dark').click());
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
    if (CARTO_KEYS.includes(key)) await waitForGlCanvas(page);
    await page.waitForFunction(() => window.State?.cachedElements?.length > 0);
    await page.locator('#export-btn-trigger').click();
    await page.locator('#select-view-btn').click();
    await page.evaluate(() => window.State.map.panBy([2000, 1500], { animate: false }));
    // Export-Zoom 17 > Kartenzoom: Bild größer als der Bildschirm, mehrere Blöcke
    // Zoom und Gestaltung stehen im Dialog „Plan erstellen“: hier direkt setzen, die Tests öffnen ihn danach selbst
    await page.evaluate(async (mode) => {
        const m = await import('/src/js/export.js');
        m.setExportZoom(17);
        m.setExportLayout(mode);
    }, layout);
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
        await prepareExport(page, 'voyager', 'plain');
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
            const withLogo = await navyPixels('voyager');
            const raster = await navyPixels('osm');
            // Die Quellenangabe (#0f172a) liegt farblich nahe am Logo, darum zählt der Unterschied
            expect(withLogo - raster).toBeGreaterThan(200);
        });
    }
});

test.describe('CARTO-Vektorkarte als Untergrund und in weiteren Bildern', () => {
    test.setTimeout(120000);

    test('Eigene Karte: CARTO-Untergrund als Vektorkarte mit Logo, beim Wechsel restlos entfernt', async ({ page }) => {
        await stubData(page);
        await stubOfmWithoutBounds(page);
        const seen = trackCarto(page);
        await page.goto('/?lang=de#15/48.85660/2.35220/ofm');
        await expect(page.locator('#btn-ofm')).toHaveAttribute('aria-pressed', 'true');
        // Zwei WebGL-Ebenen: eigene Karte (Pane ofmVector) und CARTO darunter (tilePane)
        await expect(page.locator('#map .leaflet-tile-pane .leaflet-gl-layer')).toHaveCount(1);
        await expect(page.locator('.carto-logo')).toBeVisible();
        await expect(page.locator('.leaflet-control-attribution')).toContainText('CARTO');
        expect(seen.style.some((u) => u.includes('/gl/voyager-gl-style/'))).toBe(true);
        expect(seen.raster).toBe(0);

        // Nacht: Dark Matter darunter
        await page.evaluate(() => document.getElementById('btn-ofm_night').click());
        await expect.poll(() => seen.style.some((u) => u.includes('/gl/dark-matter-gl-style/'))).toBe(true);
        await expect(page.locator('#map .leaflet-tile-pane .leaflet-gl-layer')).toHaveCount(1);

        // Wechsel auf eine Rasterebene: beide WebGL-Ebenen, Logo und CARTO-Angabe verschwinden
        await page.evaluate(() => document.getElementById('btn-osm').click());
        await expect(page.locator('#map .leaflet-gl-layer')).toHaveCount(0);
        await expect(page.locator('.carto-logo')).toHaveCount(0);
        await expect(page.locator('.leaflet-control-attribution')).not.toContainText('CARTO');
    });

    test('Eigene Karte: scheitert der CARTO-Stil, liegt der Raster-Zwilling darunter (ohne Logo)', async ({ page }) => {
        await stubData(page);
        await stubOfmWithoutBounds(page);
        await page.route('**/gl/voyager-gl-style/style.json**', (route) => route.fulfill({ status: 503, body: 'down' }));
        await page.goto('/?lang=de#15/48.85660/2.35220/ofm');
        await expect(page.locator('#map .leaflet-tile-pane img[src*="rastertiles/voyager"]').first()).toBeAttached();
        await expect(page.locator('.carto-logo')).toHaveCount(0);
        await expect(page.locator('.leaflet-control-attribution')).toContainText('CARTO');
    });

    test('Export der eigenen Karte: Untergrund als CARTO-Vektorkarte mit Logo', async ({ page }) => {
        const warnings = [];
        page.on('console', (m) => { if (m.type() === 'warning') warnings.push(m.text()); });
        await stubOfmWithoutBounds(page);
        await prepareExport(page, 'ofm', 'plain');
        await page.locator('#png-btn').click();
        await page.locator('#export-confirm-title').fill('Untergrund');
        const download = page.waitForEvent('download');
        await page.locator('#export-confirm-ok').click();
        const file = await download;
        expect(warnings.filter((w) => w.includes('CARTO-Untergrund nicht als Vektorkarte'))).toEqual([]);
        const grid = [];
        for (let x = 0.05; x < 0.95; x += 0.1) for (let y = 0.05; y < 0.7; y += 0.1) grid.push([x, y]);
        const { pixels } = await samplePng(page, await file.path(), grid);
        const want = dominantChannel(CARTO_STUB_COLORS.voyager);
        const matching = pixels.filter((p) => dominantChannel(p) === want && Math.max(...p) - Math.min(...p) > 40);
        expect(matching.length / pixels.length).toBeGreaterThan(0.9);
    });

    test('Overlay-Seite: Voyager als Vektorkarte mit Logo und Quellenangabe', async ({ page }) => {
        const seen = trackCarto(page);
        await page.route('**/pipeline.openfiremap.org/**', (route) => route.fulfill({ status: 404, body: '' }));
        await page.goto('/overlay/?lang=de');
        await expect(page.locator('#overlay-map .leaflet-gl-layer canvas')).toHaveCount(1);
        await expect(page.locator('#overlay-map .carto-logo')).toBeVisible();
        await expect(page.locator('#overlay-map .leaflet-control-attribution')).toContainText('CARTO');
        await expect.poll(() => seen.style.some((u) => u.includes('/gl/voyager-gl-style/'))).toBe(true);
        expect(seen.raster).toBe(0);
    });

    test('Teilen-Karte: CARTO-Vektorkarte mit Logo, ohne WebGL-Stil der Raster-Zwilling', async ({ page }) => {
        await stubData(page);
        await page.goto('/?lang=de#15/48.85660/2.35220/positron');
        await waitForGlCanvas(page);
        const render = (layerKey) => page.evaluate(async (layerKey) => {
            const mod = await import('/src/js/share-position-card.js');
            const payload = mod.buildSharePositionPayload({ lat: 48.8566, lon: 2.3522, zoom: 17, layerKey });
            const { blob, vectorDrawn, tileAttribution } = await mod.renderPositionCardPngBlob(payload);
            const img = await createImageBitmap(blob);
            const c = document.createElement('canvas');
            c.width = img.width; c.height = img.height;
            const ctx = c.getContext('2d');
            ctx.drawImage(img, 0, 0);
            return { vectorDrawn, tileAttribution, pixel: Array.from(ctx.getImageData(100, 100, 1, 1).data.slice(0, 3)) };
        }, layerKey);
        const card = await render('positron');
        expect(card.vectorDrawn).toBe(true);
        expect(card.tileAttribution).toBe('© CARTO');
        expect(dominantChannel(card.pixel)).toBe(dominantChannel(CARTO_STUB_COLORS.positron));

        await page.route('**/gl/dark-matter-gl-style/style.json**', (route) => route.fulfill({ status: 503, body: '' }));
        const fallback = await render('dark');
        expect(fallback.vectorDrawn).toBe(false);
    });
});
