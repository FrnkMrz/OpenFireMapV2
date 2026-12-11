import { test, expect } from './helpers/fixtures.mjs';

// Export-Ausschnitt ohne Maus: sichtbaren Ausschnitt übernehmen, Auswahlmodus mit Escape abbrechen.

async function openMap(page) {
    // Die Auswahl braucht keine Fachdaten. Netzantworten dürfen den Dialog und seine Ansagen nicht beeinflussen.
    await page.route('**/pipeline.openfiremap.org/**', route => route.abort());
    await page.route('**/api/interpreter', route => route.fulfill({ json: { elements: [] } }));
    await page.goto('/?lang=de#17/48.1351/11.5820/voyager', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.leaflet-container');
    await page.waitForFunction(() => window.State && window.State.map);
}

const selection = (page) => page.evaluate(() => {
    const s = window.State.selection;
    return { active: s.active, hasRect: !!s.rect, bounds: s.finalBounds ? s.finalBounds.toBBoxString() : null };
});

async function openExportByKeyboard(page) {
    const trigger = page.locator('#export-btn-trigger');
    await trigger.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#export-menu')).toBeVisible();
}

test.describe('Export-Auswahl per Tastatur', () => {
    test('Sichtbaren Ausschnitt übernehmen: fixierte Auswahl, Hinweis, Rechteck auf der Karte', async ({ page }) => {
        await openMap(page);
        await openExportByKeyboard(page);
        await page.locator('#select-view-btn').focus();
        await page.keyboard.press('Enter');

        await expect(page.locator('#selection-info')).toBeVisible();
        await expect(page.locator('#notification-live-status')).toContainText('Sichtbarer Ausschnitt');
        const sel = await selection(page);
        expect(sel.active).toBe(false);
        expect(sel.hasRect).toBe(true);
        expect(sel.bounds).toBeTruthy();

        // Auswahl liegt innerhalb des sichtbaren Ausschnitts
        const inside = await page.evaluate(() => window.State.map.getBounds().contains(window.State.selection.finalBounds));
        expect(inside).toBe(true);
    });

    test('DIN-Formate erhalten das Seitenverhältnis (quer ca. 1,41, hoch ca. 0,71)', async ({ page }) => {
        await openMap(page);
        await openExportByKeyboard(page);
        for (const [fmt, expected] of [['a4l', 1.4142], ['a4p', 0.7071]]) {
            const format = page.locator(`#fmt-${fmt}`);
            await format.click();
            await expect(format).toHaveAttribute('aria-pressed', 'true');
            await page.locator('#select-view-btn').click();
            await expect.poll(() => page.evaluate(() => {
                const b = window.State.selection.finalBounds;
                if (!b) return null;
                const lngScale = Math.cos(((b.getNorth() + b.getSouth()) / 2) * Math.PI / 180);
                return ((b.getEast() - b.getWest()) * lngScale) / (b.getNorth() - b.getSouth());
            })).toBeCloseTo(expected, 2);
        }
    });

    test('Erneutes Übernehmen nach Verschieben ersetzt die Auswahl', async ({ page }) => {
        await openMap(page);
        await openExportByKeyboard(page);
        await page.locator('#select-view-btn').click();
        await expect(page.locator('#selection-info')).toBeVisible();
        const first = (await selection(page)).bounds;
        await page.evaluate(() => window.State.map.setView([48.14, 11.60], 17, { animate: false }));
        await page.locator('#select-view-btn').click();
        await expect.poll(async () => {
            const { bounds } = await selection(page);
            return Boolean(bounds && bounds !== first);
        }).toBe(true);
        expect(await page.evaluate(() => Object.values(window.State.map._layers).filter(l => l._latlngs && l.options.interactive === false && l.options.fillOpacity === 0.2).length)).toBe(1);
    });

    test('Escape bricht den Auswahlmodus ab und gibt das Verschieben der Karte frei', async ({ page }) => {
        await openMap(page);
        await openExportByKeyboard(page);
        await page.locator('#select-btn').click();
        await expect.poll(async () => (await selection(page)).active).toBe(true); // export.js wird beim ersten Klick nachgeladen
        expect(await page.evaluate(() => window.State.map.dragging.enabled())).toBe(false);

        // Ansagen sind vorübergehend. Zeichne sie ab dem ersten Escape auf.
        await page.evaluate(() => {
            const region = document.getElementById('notification-live-status');
            window.selectionAnnouncements = [];
            new MutationObserver(() => {
                if (region.textContent) window.selectionAnnouncements.push(region.textContent);
            }).observe(region, { childList: true, characterData: true, subtree: true });
        });

        // 1. Escape schließt den Dialog, 2. Escape bricht den Auswahlmodus ab
        await page.keyboard.press('Escape');
        await expect(page.locator('#export-menu')).toBeHidden();
        await page.keyboard.press('Escape');
        expect((await selection(page)).active).toBe(false);
        expect(await page.evaluate(() => window.State.map.dragging.enabled())).toBe(true);
        expect(await page.evaluate(() => document.getElementById('map').classList.contains('selection-mode'))).toBe(false);
        await expect.poll(() => page.evaluate(() => window.selectionAnnouncements.join(' ')))
            .toContain('Auswahl abgebrochen');
    });

    test('Eine schon fixierte Auswahl bleibt, wenn der Auswahlmodus danach nicht aktiv ist', async ({ page }) => {
        await openMap(page);
        await openExportByKeyboard(page);
        await page.locator('#select-view-btn').click();
        await expect(page.locator('#selection-info')).toBeVisible();
        const before = await selection(page);
        await page.keyboard.press('Escape'); // schließt nur den Dialog
        await page.keyboard.press('Escape'); // kein Auswahlmodus aktiv: nichts zu tun
        expect(await selection(page)).toEqual(before);
    });
});
