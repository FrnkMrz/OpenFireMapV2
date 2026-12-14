import { test, expect } from './helpers/fixtures.mjs';

// Export mit der eigenen Ebene "OpenFireMap (Test)": Ohne erreichbare Basiskarte (Pipeline gesperrt) darf der Export
// nicht scheitern, sondern zeichnet die Rasterkacheln der Rückfall-Ebene (CARTO, in den Tests eine Attrappe).
// Das Zeichnen der echten Vektorkarte prüft test/basemap-export-plan.test.js rechnerisch; es braucht die Datei auf R2.
const HYDRANT = { type: 'node', id: 1, lat: 49.555, lon: 11.35, tags: { emergency: 'fire_hydrant' } };

test('Export mit der Ebene OpenFireMap fällt ohne Basiskarte auf Rasterkacheln zurück', async ({ page }) => {
    const warnings = [];
    page.on('console', (m) => { if (m.type() === 'warning') warnings.push(m.text()); });
    await page.route('**/pipeline.openfiremap.org/**', (route) => route.abort());
    await page.route('**/api/interpreter', (route) => route.fulfill({ json: { elements: [HYDRANT] } }));
    await page.route('**/nominatim.openstreetmap.org/reverse?**', (route) => route.fulfill({ json: { address: { city: 'Testort' } } }));
    await page.goto('/?lang=de#16/49.555/11.35/ofm');
    await expect(page.locator('#btn-ofm')).toHaveAttribute('aria-pressed', 'true');
    await page.waitForFunction(() => window.State?.cachedElements?.length > 0);

    await page.locator('#export-btn-trigger').click();
    await page.locator('#select-view-btn').click();
    await page.locator('#png-btn').click();
    await page.locator('#zoom-16').click(); // im Dialog „Plan erstellen“
    await page.locator('#export-confirm-title').fill('Rückfall');
    const download = page.waitForEvent('download');
    await page.locator('#export-confirm-ok').click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/\.png$/);
    expect(warnings.some((w) => w.includes('Vektor-Grundkarte nicht gezeichnet'))).toBe(true);
    // ... und sagt es sichtbar (Warnung in der Meldungsbox, angesagt über die Status-Live-Region)
    await expect(page.locator('#notification-live-status')).toContainText('konnte nicht gezeichnet werden');
});
