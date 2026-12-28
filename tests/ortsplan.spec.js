import { test, expect } from './helpers/fixtures.mjs';
import AxeBuilder from '@axe-core/playwright';
import { stubOrtsplan, STUB_CENTER } from './helpers/ortsplan-stub.mjs';

// Ortsplan (/ortsplan/): Zugang, Hinweise und der Editor. Der Editor läuft mit einer winzigen Basiskarte aus tests/helpers/ortsplan-stub.mjs,
// also ohne Netz. /ortsplan/blatt/ leitet nur noch weiter.

const PAGES = ['/ortsplan/', '/ortsplan/blatt/'];
const MANIFEST = '**/basemap/de.json';

test.use({ locale: 'de-DE' });

for (const path of PAGES) {
    test(`${path}: Smartphone bekommt einen Hinweis statt des Editors`, async ({ browser }) => {
        const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'de-DE' });
        const page = await ctx.newPage();
        await page.goto(path);
        const notice = page.locator('#ortsplan-notice');
        await expect(notice).toBeVisible();
        await expect(notice.locator('h1')).toHaveText('Bitte am Computer öffnen');
        await expect(page.locator('[data-ortsplan-app]:visible')).toHaveCount(0);
        await expect(notice.getByRole('link', { name: /Zur Karte/ })).toHaveAttribute('href', '/');
        await ctx.close();
    });
}

test('/ortsplan/: ohne veröffentlichte Basiskarte erscheint ein Hinweis', async ({ page }) => {
    await page.route(MANIFEST, (route) => route.fulfill({ status: 404, body: 'nicht da' }));
    await page.goto('/ortsplan/');
    const notice = page.locator('#ortsplan-notice');
    await expect(notice.locator('h1')).toHaveText('Basiskarte noch nicht verfügbar');
    await expect(page.locator('[data-ortsplan-app]:visible')).toHaveCount(0);
});

test('Ortsplan startet mit ungültigem Basiskarten-Zeiger im Hinweiszustand', async ({ page }) => {
    await page.route(MANIFEST, (route) => route.fulfill({ json: { file: 'basemap/de.json' } }));
    await page.route('**/pipeline.openfiremap.org/metadata.json', (route) => route.fulfill({ json: {} }));
    await page.goto('/ortsplan/');
    await expect(page.locator('#ortsplan-notice h1')).toHaveText('Basiskarte noch nicht verfügbar');
    await expect(page.locator('[data-ortsplan-app]:visible')).toHaveCount(0);
});

test('/ortsplan/: Hinweise erscheinen auf Englisch, wenn der Browser nicht Deutsch spricht', async ({ browser }) => {
    const ctx = await browser.newContext({ locale: 'en-GB' });
    const page = await ctx.newPage();
    await page.route(MANIFEST, (route) => route.fulfill({ status: 404, body: '' }));
    await page.goto('/ortsplan/');
    await expect(page.locator('#ortsplan-notice h1')).toHaveText('Base map not available yet');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await ctx.close();
});

test('/ortsplan/: nicht indexierbar, mit eigener Content-Security-Policy', async ({ page }) => {
    await page.route(MANIFEST, (route) => route.fulfill({ status: 404, body: '' }));
    await page.goto('/ortsplan/');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain('https://pipeline.openfiremap.org');
    expect(csp).not.toMatch(/unsafe-eval|https:\/\/\*/);
});

test('Hinweisseite ist barrierefrei (axe)', async ({ page }) => {
    await page.route(MANIFEST, (route) => route.fulfill({ status: 404, body: '' }));
    await page.goto('/ortsplan/');
    await expect(page.locator('#ortsplan-notice')).toBeVisible();
    const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(res.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
});

test('Impressum und Datenschutz sind von den Ortsplan-Seiten erreichbar und nennen den Ortsplan', async ({ page }) => {
    await page.route(MANIFEST, (route) => route.fulfill({ status: 404, body: '' }));
    await page.goto('/ortsplan/');
    await page.getByRole('link', { name: 'Impressum und Datenschutz' }).click();
    await expect(page).toHaveURL(/\/datenschutz\/$/);
    await expect(page.locator('h1').first()).toHaveText('Datenschutzerklärung');
    await expect(page.locator('section[aria-labelledby="privacy-de"]')).toContainText('ofm_ortsplan_wizard');
    await expect(page.locator('section[aria-labelledby="privacy-de"]')).toContainText('Ortsplan');
    await expect(page.locator('a[href="/impressum/"]').first()).toBeVisible();
});

// ---- Editor ----

const AT = `c=${STUB_CENTER.lat.toFixed(5)},${STUB_CENTER.lon.toFixed(5)}`;
const axe = async (page) => {
    const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    return res.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
};

async function openEditor(page, hash = `${AT}&p=a4l&m=4000&ort=Testdorf`, options) {
    await stubOrtsplan(page, options);
    await page.goto(`/ortsplan/${hash ? `#${hash}` : ''}`);
    await page.waitForFunction(() => window.__ortsplanReady === true, null, { timeout: 30_000 });
}
const rect = (page, name) => page.evaluate((n) => window.__ortsplan.rects()[n], name);
const design = (page) => page.evaluate(() => window.__ortsplan.design());

/** Mit der Maus von der Mitte eines Elements aus ziehen (ohne Einrasten: Alt gedrückt). */
async function dragBy(page, locator, dx, dy) {
    const b = await locator.boundingBox();
    const x = b.x + b.width / 2, y = b.y + b.height / 2;
    await page.keyboard.down('Alt');
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.up('Alt');
}

test('Editor: Objekte lassen sich auf dem Blatt verschieben, vergrößern und zurücknehmen', async ({ page }) => {
    await openEditor(page);
    await expect(page.locator('#index-note')).toHaveText('1 Straße, auf dem Blatt');
    const before = await rect(page, 'qr');

    await dragBy(page, page.locator('[data-name="qr"]'), 120, -80);
    const moved = await rect(page, 'qr');
    expect(moved.x).toBeGreaterThan(before.x + 10);
    expect(moved.y).toBeLessThan(before.y - 10);
    await expect(page).toHaveURL(/[#&]o=/); // die Anordnung steht im Link, hinter „#“
    expect(new URL(page.url()).search).toBe('');

    await dragBy(page, page.locator('.op-h-ne'), 40, -40);
    const bigger = await rect(page, 'qr');
    expect(bigger.w).toBeGreaterThan(moved.w * 1.2);
    expect(bigger.w / bigger.h).toBeCloseTo(moved.w / moved.h, 1);

    await page.keyboard.press('ControlOrMeta+z');
    await page.keyboard.press('ControlOrMeta+z');
    expect((await rect(page, 'qr')).x).toBeCloseTo(before.x, 1);
    await page.locator('#redo').click();
    expect((await rect(page, 'qr')).x).toBeCloseTo(moved.x, 1);
});

test('Editor: Karte verschieben ändert Ausschnitt und Link des QR-Codes', async ({ page }) => {
    await openEditor(page);
    const from = await design(page), link = await page.evaluate(() => window.__ortsplan.qrUrl());
    expect(link).toBe(`https://openfiremap.org/#16/${from.lat.toFixed(5)}/${from.lon.toFixed(5)}`);
    const box = await page.locator('#map-window').boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 5; i++) { await page.mouse.move(x - i * 12, y); await page.waitForTimeout(30); }
    await page.mouse.up();
    await expect.poll(async () => (await design(page)).lon).toBeGreaterThan(from.lon + 0.0005);
    expect(await page.evaluate(() => window.__ortsplan.qrUrl())).not.toBe(link);
    expect((await design(page)).scale).toBe(4000);
});

test('Editor: Speichern direkt nach dem Verschieben nimmt den neuen Ausschnitt', async ({ page }) => {
    await openEditor(page);
    const from = await design(page);
    // Ohne Pause zwischen Bewegung und Klick: takeView() wartet sonst 160 ms auf Ruhe
    const at = await page.evaluate(async () => {
        const o = window.__ortsplan;
        o.map.panBy([80, 0], { animate: false });
        const pages = o.exportPlan('png'), taken = o.design();
        return { center: o.map.getCenter(), taken, pages: await pages };
    });
    expect(at.taken.lon).toBeGreaterThan(from.lon + 0.0005);
    expect(at.taken.lon).toBeCloseTo(at.center.lng, 5);
    expect(at.pages).toBe(1);

    // Auch mitten in einer laufenden Bewegung
    const moving = await page.evaluate(() => {
        const o = window.__ortsplan;
        o.map.panBy([-300, 0], { duration: 4000 });
        return new Promise((resolve) => { setTimeout(async () => {
            const pages = o.exportPlan('png'), taken = o.design();
            resolve({ lon: taken.lon, center: o.map.getCenter().lng, moving: o.map.isMoving(), pages: await pages });
        }, 700); });
    });
    expect(moving.moving).toBe(false);
    expect(moving.lon).toBeLessThan(at.taken.lon);
    expect(moving.lon).toBeCloseTo(moving.center, 5);
    expect(moving.pages).toBe(1);
});

test('Editor: abgebrochenes Ziehen stellt alles wieder her', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await openEditor(page);
    const before = { design: await design(page), qr: await rect(page, 'qr') };
    await page.locator('[data-name="qr"]').click();
    const h = await page.locator('.op-h-ne').boundingBox();
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
    await page.mouse.down();
    await page.mouse.move(h.x + 50, h.y - 50, { steps: 5 });
    await expect.poll(async () => (await rect(page, 'qr')).w).toBeGreaterThan(before.qr.w * 1.1);
    await page.locator('.op-h-ne').evaluate((n) => n.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 1 })));
    await page.mouse.up();
    expect(await design(page)).toEqual(before.design); // auch custom bleibt false
    expect(await rect(page, 'qr')).toEqual(before.qr);
    await expect(page.locator('#undo')).toBeDisabled();
    expect(errors).toEqual([]);
});

test('Editor: Plus und Minus ändern bei der Quellenangabe die Breite, wie angesagt', async ({ page }) => {
    await openEditor(page);
    const source = page.locator('[data-name="source"]');
    await expect(source).toHaveAccessibleDescription(/ändern die Breite/);
    await expect(page.locator('[data-name="legend"]')).toHaveAccessibleDescription(/ändern die Größe/);
    const before = await rect(page, 'source');
    await source.focus();
    for (let i = 0; i < 6; i++) await page.keyboard.press('-');
    const narrow = await rect(page, 'source');
    expect(narrow.w).toBeLessThan(before.w - 40);
    expect(narrow.h).toBeGreaterThan(before.h);
    for (let i = 0; i < 12; i++) await page.keyboard.press('+');
    expect((await rect(page, 'source')).w).toBeGreaterThan(narrow.w + 40);
});

test('Editor: Tastatur verschiebt, blendet aus und holt zurück', async ({ page }) => {
    await openEditor(page);
    const legend = page.locator('[data-name="legend"]');
    const before = await rect(page, 'legend');
    await legend.focus();
    await page.keyboard.press('Shift+ArrowLeft');
    expect((await rect(page, 'legend')).x).toBeCloseTo(before.x - 10, 1);
    await page.keyboard.press('Delete');
    await expect(legend).toBeHidden();
    await expect(page.locator('#show-legend')).not.toBeChecked();
    await page.getByRole('button', { name: 'Zurückholen' }).click();
    await expect(legend).toBeVisible();
    expect((await rect(page, 'legend')).x).toBeCloseTo(before.x - 10, 1);
});

test('Editor: Papier, Vorlage und eigene Texte', async ({ page }) => {
    await openEditor(page);
    await page.getByRole('button', { name: 'Hoch', exact: true }).click();
    await page.getByRole('button', { name: 'A2', exact: true }).click();
    await page.getByRole('button', { name: 'Leiste rechts' }).click();
    await page.locator('#show-note').check();
    await page.locator('#note').fill('Feuerwehr Testdorf');
    const d = await design(page);
    expect(d).toMatchObject({ paper: 'a2p', template: 'rechts', note: 'Feuerwehr Testdorf', custom: false });
    await expect(page.locator('[data-name="note"]')).toBeVisible();
    // Nach dem Neuladen ist alles noch da, auch ohne Link
    await expect.poll(() => page.evaluate(() => localStorage.getItem('ofm_ortsplan_wizard'))).toContain('Feuerwehr');
    await page.goto('/symbols/');
    await page.goto('/ortsplan/');
    await page.waitForFunction(() => window.__ortsplanReady === true);
    expect(await design(page)).toMatchObject({ paper: 'a2p', note: 'Feuerwehr Testdorf', place: 'Testdorf' });
});

test('Editor: Durchfahrtshöhen und Gewichtsgrenzen lassen sich einzeln ausschalten, die Wahl steht im Link', async ({ page }) => {
    const layers = () => page.evaluate(() => window.__ortsplan.map.getLayersOrder().filter((id) => /^ofm-ways-(height|weight)-line$/.test(id)));
    await openEditor(page, undefined, { ways: true });
    const height = page.locator('#limit-height'), weight = page.locator('#limit-weight');
    await expect(height).toBeChecked();
    await expect(weight).toBeChecked();
    await expect.poll(layers, { timeout: 15_000 }).toEqual(['ofm-ways-weight-line', 'ofm-ways-height-line']);

    await weight.uncheck();
    await expect.poll(layers).toEqual(['ofm-ways-height-line']);
    await expect(page).toHaveURL(/aus=[^&]*gewichte/);
    await page.locator('#undo').click();
    await expect(weight).toBeChecked();
    await expect.poll(layers).toEqual(['ofm-ways-weight-line', 'ofm-ways-height-line']);

    // Der schlichte Stil hat keine Schilder: Schalter gesperrt, die Wahl bleibt
    await page.locator('.op-more summary').click();
    await page.locator('#map-style').selectOption('plan');
    await expect(height).toBeDisabled();
    await expect.poll(layers).toEqual([]);
    await page.locator('#map-style').selectOption('ofm');
    await expect(height).toBeEnabled();
    await expect(height).toBeChecked();
});

test('Editor: erster Besuch fragt nach dem Ort', async ({ page }) => {
    await openEditor(page, '', { search: [{ lat: String(STUB_CENTER.lat), lon: String(STUB_CENTER.lon), address: { town: 'Neustadt' } }] });
    const dialog = page.getByRole('dialog', { name: /Dein Ort/ });
    await expect(dialog).toBeVisible();
    expect(await axe(page)).toEqual([]);
    await page.locator('#welcome-input').fill('Neustadt');
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    await expect(page.locator('#place')).toHaveValue('Neustadt');
    expect((await design(page)).lat).toBeCloseTo(STUB_CENTER.lat, 4);
});

test('Editor: Ort außerhalb der Karte wird abgelehnt, der Plan bleibt stehen', async ({ page }) => {
    await openEditor(page, undefined, { search: [{ lat: '40.41', lon: '-3.70', address: { city: 'Madrid' } }] });
    const before = await design(page);
    await page.locator('#search-input').fill('Madrid');
    await page.keyboard.press('Enter');
    await expect(page.locator('#search-msg')).toContainText('Madrid liegt außerhalb der Karte');
    expect(await design(page)).toEqual(before);
});

test('Editor: Link außerhalb der Karte: Vorschau, Entwurf und QR-Code zeigen dieselbe Stelle, mit Warnung', async ({ page }) => {
    await openEditor(page, 'c=40.41000,-3.70000&p=a4l&m=4000&ort=Madrid');
    const shown = await page.evaluate(() => ({ ...window.__ortsplan.map.getCenter(), qr: window.__ortsplan.qrUrl() }));
    expect(shown.lat).toBeCloseTo(40.41, 4);
    expect(shown.lng).toBeCloseTo(-3.7, 4);
    expect(shown.qr).toContain('/40.41000/-3.70000');
    await expect(page.locator('#warn')).toContainText('keine Kartendaten');
});

test('Editor: PDF und PNG speichern', async ({ page }) => {
    await openEditor(page);
    const pdf = page.waitForEvent('download');
    await page.locator('#pdf').click();
    expect((await pdf).suggestedFilename()).toBe('ortsplan-testdorf-a4-1-4000.pdf');
    await expect(page.locator('#toast')).toContainText('Tatsächliche Größe');
    const png = page.waitForEvent('download');
    await page.locator('#png').click();
    expect((await png).suggestedFilename()).toBe('ortsplan-testdorf-a4-1-4000.png');
});

test('Editor ist barrierefrei (axe), auch mit ausgewähltem Objekt', async ({ page }) => {
    await openEditor(page);
    await page.locator('.op-more summary').click();
    expect(await axe(page)).toEqual([]);
    await page.locator('[data-name="legend"]').click();
    await expect(page.locator('#toolbar')).toBeVisible();
    expect(await axe(page)).toEqual([]);
});

test('/ortsplan/blatt/: alte Links öffnen den Editor mit denselben Einstellungen', async ({ page }) => {
    await stubOrtsplan(page);
    await page.goto(`/ortsplan/blatt/?paper=a2p&scale=5000&lat=${STUB_CENTER.lat}&lon=${STUB_CENTER.lon}&place=Altdorf&side=bottom`);
    await page.waitForFunction(() => window.__ortsplanReady === true);
    await expect(page).toHaveURL(/\/ortsplan\/#/);
    expect(await design(page)).toMatchObject({ paper: 'a2p', scale: 5000, place: 'Altdorf', template: 'unten' });
});
