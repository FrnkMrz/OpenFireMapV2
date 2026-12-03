import { test, expect } from './helpers/fixtures.mjs';
import AxeBuilder from '@axe-core/playwright';

// Statistikseite (/statistik/): stats/chronology.json wird abgefangen, damit der Test weder vom Netz noch vom
// aktuellen Datenstand abhängt.

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];
const CORS = { 'access-control-allow-origin': '*' };
const START = '2023-01';
const REGIONS = [
    ['world', 'Weltweit', 'Worldwide', 'world', 1000],
    ['de', 'Deutschland', 'Germany', 'dachlilu', 400],
    ['at', 'Österreich', 'Austria', 'dachlilu', 30],
    ['ch', 'Schweiz', 'Switzerland', 'dachlilu', 40],
    ['li', 'Liechtenstein', 'Liechtenstein', 'dachlilu', 1],
    ['lu', 'Luxemburg', 'Luxembourg', 'dachlilu', 2],
    ['fr', 'Frankreich', 'France', 'compare', 120],
    ['us', 'USA', 'United States', 'compare', 150]
];

/** 47 Monate (2023-01 .. 2026-11), Länder bis 30.11., Welt bis 2.12. (ein Monat mehr, laufend). */
function chronology() {
    const series = {};
    for (const tag of ['hydrant', 'station', 'aed']) {
        series[tag] = {};
        for (const [id, , , , per] of REGIONS) {
            const n = id === 'world' ? 48 : 47;
            const added = Array.from({ length: n }, (_, i) => (i === 20 ? -per : per + (i % 5)));
            const total = added.reduce((a, b) => a + b, 0);
            series[tag][id] = { added, total, stats_total: id === 'li' && tag === 'station' ? total + 12 : total };
        }
    }
    return {
        schema: 1, generated_at: '2026-12-03T04:30:01Z', start_month: START,
        tags: [{ id: 'hydrant', key: 'emergency', value: 'fire_hydrant' }, { id: 'station', key: 'amenity', value: 'fire_station' }, { id: 'aed', key: 'emergency', value: 'defibrillator' }],
        regions: REGIONS.map(([id, de, en, group]) => ({ id, name_de: de, name_en: en, group, source: 'x', data_until: id === 'world' ? '2026-12-02T00:59:36Z' : '2026-11-30T21:26:16Z' })),
        series
    };
}

async function mockStats(page, { status = 200, body = chronology() } = {}) {
    await page.route('https://pipeline.openfiremap.org/**', (route) => {
        if (route.request().url().endsWith('/stats/chronology.json')) {
            return status === 200
                ? route.fulfill({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) })
                : route.fulfill({ status, headers: CORS, body: 'x' });
        }
        return route.abort();
    });
}

async function open(page, query = '?lang=de') {
    await page.goto(`/statistik/${query}`);
    await page.waitForSelector('#st-content:not([hidden])');
}

test.describe('Statistikseite', () => {
    test('zeigt Einleitung, Kennzahlen, Diagramme und Tabellen auf Deutsch', async ({ page }) => {
        await mockStats(page);
        await open(page);
        await expect(page.locator('html')).toHaveAttribute('lang', 'de');
        await expect(page.locator('#sx-lede')).toContainText('Hydranten in OpenStreetMap erfasst');
        await expect(page.locator('#sx-kpis .st-kpi')).toHaveCount(5);
        await expect(page.locator('#sx-lines svg path')).toHaveCount(5); // Standardwahl: de, at, ch, fr, us (pl fehlt in der Datei)
        await expect(page.locator('#sx-bars svg rect.sx-bar')).toHaveCount(24);
        await expect(page.locator('#sx-cmp tbody tr')).toHaveCount(REGIONS.length + 1); // plus DACHLiLu
        await expect(page.locator('#sx-years tbody tr')).toHaveCount(4);
        await expect(page.locator('#sx-gap')).toBeHidden();
    });

    test('Objektart, Regionen, Achse und Zeitraum umschalten', async ({ page }) => {
        await mockStats(page);
        await open(page);
        await page.locator('.sx-obj button[data-obj="station"]').click();
        await expect(page).toHaveURL(/obj=station/);
        await expect(page.locator('#sx-lede')).toContainText('Feuerwachen');
        await expect(page.locator('#sx-gap')).toContainText('Liechtenstein');
        const world = page.locator('#sx-regions button[data-r="world"]');
        await world.click();
        await expect(world).toHaveAttribute('aria-pressed', 'true');
        await expect(world).toBeFocused();
        await expect(page.locator('#sx-lines svg path')).toHaveCount(6);
        await page.locator('#sx-scale button[data-scale="log"]').click();
        await expect(page.locator('#sx-scale button[data-scale="log"]')).toHaveAttribute('aria-pressed', 'true');
        await page.locator('#sx-range button[data-range="0"]').click();
        await expect(page.locator('#sx-bars svg rect.sx-bar')).toHaveCount(47);
        await expect(page.locator('#sx-bars svg rect.sx-bar.neg')).toHaveCount(1);
        await page.selectOption('#sx-bar-region', 'world');
        await expect(page.locator('#sx-bars svg rect.sx-bar.partial')).toHaveCount(1);
    });

    test('Englisch über den Schalter, Wahl bleibt gespeichert', async ({ page }) => {
        await mockStats(page);
        await open(page, '');
        await page.locator('.st-lang button[data-lang="en"]').click();
        await expect(page.locator('html')).toHaveAttribute('lang', 'en');
        await expect(page.locator('h1')).toHaveText('Fire service objects in OpenStreetMap');
        await page.reload();
        await page.waitForSelector('#st-content:not([hidden])');
        await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    });

    test('Tabelle sortiert per Spaltenkopf', async ({ page }) => {
        await mockStats(page);
        await open(page);
        await expect(page.locator('#sx-cmp tbody tr').first()).toHaveAttribute('data-key', 'world');
        await page.locator('#sx-cmp th button[data-k="name"]').click();
        await expect(page.locator('#sx-cmp tbody tr').first()).toHaveAttribute('data-key', 'dachlilu');
        await expect(page.locator('#sx-cmp th button[data-k="name"]')).toBeFocused();
    });

    test('Fehler beim Laden: Meldung und erneuter Versuch', async ({ page }) => {
        await mockStats(page, { status: 503 });
        await page.goto('/statistik/?lang=de');
        await expect(page.locator('#st-error')).toBeVisible();
        await page.unroute('https://pipeline.openfiremap.org/**');
        await mockStats(page);
        await page.locator('#st-retry').click();
        await expect(page.locator('#st-content')).toBeVisible();
    });

    test('ungültige Datei gilt als Fehler', async ({ page }) => {
        await mockStats(page, { body: { schema: 1, regions: [] } });
        await page.goto('/statistik/?lang=de');
        await expect(page.locator('#st-error')).toBeVisible();
    });

    for (const scheme of ['light', 'dark']) {
        test(`axe ohne Befunde (${scheme})`, async ({ page }) => {
            await page.emulateMedia({ colorScheme: scheme });
            await mockStats(page);
            await open(page);
            const res = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
            expect(res.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
        });
    }

    test('läuft auf dem Handy ohne waagerechtes Scrollen der Seite', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 800 });
        await mockStats(page);
        await open(page, '?lang=en');
        expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
    });

    test('Statusseite verlinkt die Statistik', async ({ page }) => {
        await page.route('https://pipeline.openfiremap.org/**', (route) => route.abort());
        await page.goto('/status/?lang=de');
        await expect(page.locator('.st-back a[href="/statistik/"]')).toHaveText('Statistik im Zeitverlauf');
    });
});
