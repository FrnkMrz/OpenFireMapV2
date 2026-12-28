import { test, expect } from './helpers/fixtures.mjs';
import { stubOrtsplan } from './helpers/ortsplan-stub.mjs';

const dop = '**/wmts/by_dop/**';
const bw = '**/owsproxy/ows/**';
const tile = route => route.fulfill({ path: 'public/favicons/favicon-16x16.png', contentType: 'image/png' });

async function setup(page) {
    await stubOrtsplan(page);
    // Flache Terrarium-Kachel auf 0 m, damit der 3D-Test keine künstlichen Gipfel erzeugt.
    const flat = await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 256;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#800000';
        ctx.fillRect(0, 0, 256, 256);
        return canvas.toDataURL().split(',')[1];
    });
    await page.route('https://s3.amazonaws.com/**', route => route.fulfill({
        contentType: 'image/png', body: Buffer.from(flat, 'base64'),
    }));
    await page.route('**/api/interpreter', route => route.fulfill({ json: { elements: [] } }));
    await page.route(dop, tile);
    await page.route(bw, tile);
    await page.route('https://maps.wien.gv.at/**', tile);
    await page.route('https://wmts.geo.admin.ch/**', tile);
    await page.goto('/?lang=de#17/49.555/11.345/ofm');
    await expect(page.locator('#aerial-controls')).not.toHaveAttribute('hidden', '');
}

async function property(page, id, prop) {
    return page.evaluate(async ([id, prop]) => {
        const { State } = await import('/src/js/state.js');
        const gl = State.map.getNativeMap();
        const layer = gl.getLayer(id);
        if (!layer || (prop === 'fill-extrusion-opacity' && layer.type !== 'fill-extrusion')) return null;
        return gl.getPaintProperty(id, prop) ?? 1;
    }, [id, prop]);
}

async function move(page, center) {
    await page.evaluate(async center => {
        const { State } = await import('/src/js/state.js');
        State.map.getNativeMap().jumpTo({ center });
    }, center);
}

async function openMenu(page) {
    if (!(await page.locator('#layer-menu').isVisible())) await page.locator('#layer-btn-trigger').click();
}

async function choose(page, button) {
    await openMenu(page);
    await page.locator(button).click();
}

test('Luftbild erst auf Wunsch, Regler per Tastatur, Nacht, Gelände und Gebäude, zurück zum Original', async ({ page }) => {
    // Gekippte 3D-Ansicht mit Luftbild: Rechner ohne Grafikkarte (GitHub) brauchten im vollen Fenster zeitweise über 14 s, nach
    // 15 s schaltet die App das Luftbild ab. Kleineres Fenster (gut 40 % schneller), breit genug für die Desktop-Ansicht.
    test.setTimeout(60000);
    await page.setViewportSize({ width: 1400, height: 480 });
    let count = 0;
    page.on('request', req => { if (req.url().includes('by_dop') || req.url().includes('ibasemaps-api')) count++; });
    await setup(page);
    const toggle = page.getByRole('switch', { name: /Luftbild/ });
    const slider = page.getByRole('slider', { name: 'Luftbild' });
    const fills = () => property(page, 'landuse', 'fill-opacity');
    await openMenu(page);
    await expect(toggle).not.toBeChecked();
    await expect(slider).toBeHidden();
    expect(count).toBe(0);
    await toggle.press('Space');
    await expect(slider).toHaveValue('50');
    await expect.poll(fills).toBe(0.5);
    expect(count).toBeGreaterThan(0);
    await expect(page.locator('.maplibregl-ctrl-attrib')).toContainText('Bayerische Vermessungsverwaltung');
    await expect(page.locator('#export-plan-options [data-i18n=aerial_export]')).not.toHaveAttribute('hidden', '');
    await slider.press('End');
    await expect.poll(fills).toBe(0);
    await page.locator('#btn-ofm_night').click();
    await expect.poll(() => property(page, 'ofm-aerial', 'raster-brightness-max')).toBe(0.55);
    await expect.poll(fills).toBe(0);
    await choose(page, '#btn-terrain-1');
    await choose(page, '#btn-buildings-3d');
    await expect.poll(() => property(page, 'buildings', 'fill-extrusion-opacity'), { timeout: 14000 }).toBe(0);
    await openMenu(page);
    await expect(slider).toHaveValue('100');
    await toggle.uncheck();
    await expect.poll(fills).toBe(1);
    expect(await property(page, 'buildings', 'fill-extrusion-opacity')).toBe(0.85);
    await expect(page.locator('.maplibregl-ctrl-attrib')).not.toContainText('Bayerische Vermessungsverwaltung');
});

test('Norddeutsche Luftbilder wechseln mit der Kartenmitte und nutzen die richtige Aufnahme', async ({ page }) => {
    await setup(page);
    await openMenu(page);
    const layers = [
        [[8.807, 53.076], 'dop10_2025_HB', 'Bremen'],
        [[8.58, 53.54], 'dop10_2025_BHV', 'Bremerhaven'],
        [[9.74, 52.37], 'ni_dop20', 'LGLN'],
        [[9.99, 53.55], 'dop_zeitreihe_unbelaubt', 'Hamburg'],
        [[10.14, 54.32], 'sh_dop20_rgb', 'LVermGeo SH'],
    ];
    await page.route('**/*?SERVICE=WMS&**', tile);
    await page.locator('#aerial-toggle').check();
    for (const [center, layer, name] of layers) {
        const request = page.waitForRequest(req => new URL(req.url()).searchParams.get('LAYERS') === layer);
        await move(page, center);
        const params = new URL((await request).url()).searchParams;
        expect(params.get('TIME')).toBe(name === 'Hamburg' ? '2026' : null);
        await expect(page.locator('#aerial-provider')).toHaveText(name);
        await expect.poll(() => property(page, 'earth', 'fill-opacity')).toBe(0.25);
    }
});

test('Gebietswechsel und Ausfall stellen die normale Karte wieder her', async ({ page }) => {
    await setup(page);
    await openMenu(page);
    await page.locator('#aerial-toggle').check();
    await expect.poll(() => property(page, 'earth', 'fill-opacity')).toBe(0.25);
    const request = page.waitForRequest(bw);
    await move(page, [9.18, 48.78]);
    const bbox = new URL((await request).url()).searchParams.get('BBOX').split(',');
    expect(bbox).toHaveLength(4);
    expect(bbox.every(v => Number.isFinite(Number(v)))).toBe(true);
    await expect(page.locator('#aerial-provider')).toHaveText('LGL-BW');
    for (const [center, name] of [[[16.37, 48.208], 'basemap.at'], [[7.44, 46.95], 'swisstopo']]) {
        await move(page, center);
        await expect(page.locator('#aerial-provider')).toHaveText(name);
        await expect(page.locator('.maplibregl-ctrl-attrib')).toContainText(name);
        await expect.poll(() => property(page, 'earth', 'fill-opacity')).toBe(0.25);
    }
    await move(page, [8.68, 50.11]);
    await expect(page.locator('#aerial-controls')).toBeHidden();
    expect(await property(page, 'earth', 'fill-opacity')).toBe(1);
    await page.route(dop, route => route.fulfill({ status: 503, body: '' }));
    await move(page, [11.345, 49.555]);
    await expect(page.locator('#notification-box')).toContainText('Luftbild nicht verfügbar');
    await expect(page.locator('#aerial-toggle')).not.toBeChecked();
    expect(await property(page, 'earth', 'fill-opacity')).toBe(1);
});

test('Handy: Regler bleibt beim Einschalten im Ebenenmenü bedienbar', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setup(page);
    await page.locator('#mobile-burger-btn').click();
    await page.locator('#mobile-open-layers').click();
    await page.locator('#aerial-toggle').check();
    await page.locator('#aerial-level').fill('75');
    await expect.poll(() => property(page, 'landuse', 'fill-opacity')).toBe(0.25);
    await expect(page.locator('#aerial-settings output')).toHaveText('75 %');
});

test('Ebenenwechsel merkt sich den Regler und ein späterer Kachelfehler setzt alle Flächen zurück', async ({ page }) => {
    await setup(page);
    await openMenu(page);
    await page.locator('#aerial-toggle').check();
    await page.locator('#aerial-level').fill('80');
    await expect.poll(() => property(page, 'landuse', 'fill-opacity')).toBeCloseTo(0.2);
    await choose(page, '#btn-voyager');
    await expect(page.locator('#aerial-controls')).toHaveAttribute('hidden', '');
    await choose(page, '#btn-ofm');
    await expect.poll(() => property(page, 'landuse', 'fill-opacity')).toBeCloseTo(0.2);
    await page.route(dop, route => route.fulfill({ status: 404, body: '' }));
    await move(page, [11.58, 48.14]);
    await expect(page.locator('#notification-box')).toContainText('Luftbild nicht verfügbar');
    expect(await property(page, 'landuse', 'fill-opacity')).toBe(1);
    expect(await property(page, 'ofm-aerial-paths', 'line-width')).toBeNull();
    await expect(page.locator('#export-plan-options [data-i18n=aerial_export]')).toHaveAttribute('hidden', '');
});

test('iPhone: Quellen klappen ein und lassen sich dauerhaft wieder öffnen', async ({ page }) => {
    await page.setViewportSize({ width: 402, height: 874 });
    await setup(page);
    const info = page.locator('#map .ofm-phone-credits summary');
    const text = page.locator('#map .maplibregl-ctrl-attrib-inner');
    await expect(info).toHaveAccessibleName('Kartenquellen und Lizenzen');
    await expect(text).toBeVisible();
    await expect(text).toBeHidden({ timeout: 9000 });
    await page.locator('#aerial-toggle').evaluate(el => el.click());
    await expect(text).toContainText('Bayerische Vermessungsverwaltung');
    await expect(text).toBeVisible();
    await expect(text).toBeHidden({ timeout: 9000 });
    await expect(info).toHaveAttribute('data-source', /Bayerische/);
    await page.setViewportSize({ width: 402, height: 800 });
    await expect(text).toBeHidden();
    await info.click();
    await expect(text).toBeVisible();
    // Länger als die automatische Einblenddauer warten, auch ohne Fokus auf dem Knopf.
    await info.evaluate(el => el.blur());
    await page.waitForTimeout(5500);
    await expect(text).toBeVisible();
    await info.press('Enter');
    await expect(text).toBeHidden();
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(text).toBeVisible();
    await expect(info).toBeHidden();
});
