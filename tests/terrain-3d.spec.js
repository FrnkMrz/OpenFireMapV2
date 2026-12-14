import { test, expect } from './helpers/fixtures.mjs';

test.describe('3D-Gelände & 3D-Gebäude auf der Hauptkarte', () => {
    test('Standardmäßig 2D ohne Terrarium-Abrufe; 3D-Toggle aktiviert Terrain, Pitch & Nord-Reset', async ({ page }) => {
        const terrainRequests = [];
        await page.route('**/elevation-tiles-prod/**', (route) => {
            terrainRequests.push(route.request().url());
            // 1x1 transparentes PNG als Mock-Höhenkachel
            route.fulfill({
                status: 200,
                contentType: 'image/png',
                body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'),
            });
        });

        await page.goto('/?lang=de#14/49.555/11.35/voyager');
        await page.waitForSelector('.maplibregl-map');
        await page.waitForFunction(() => window.State?.map?.isStyleReady?.());

        // Im 2D-Standardbetrieb: kein Terrain, Pitch = 0, Kompass versteckt, keine Terrarium-Abrufe
        expect(await page.evaluate(() => window.State.terrainExaggeration)).toBe(0);
        expect(await page.evaluate(() => window.State.map.getPitch())).toBe(0);
        expect(await page.evaluate(() => window.State.map.getNativeMap().getTerrain())).toBeFalsy();
        await expect(page.locator('#btn-reset-north')).toBeHidden();
        expect(terrainRequests).toEqual([]);

        // Ebenenmenü öffnen und 3D-Gelände auf 1,5× schalten
        await page.locator('#layer-btn-trigger').click();
        await expect(page.locator('#layer-menu')).not.toHaveClass(/hidden/);
        await expect(page.locator('#btn-buildings-3d')).toBeDisabled(); // auf Raster-Ebene deaktiviert

        await page.locator('#btn-terrain-15').click();
        await expect(page.locator('#btn-terrain-15')).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('#btn-terrain-0')).toHaveAttribute('aria-pressed', 'false');

        await expect.poll(() => page.evaluate(() => window.State.map.getNativeMap().getTerrain()?.exaggeration ?? 0)).toBe(1.5);
        await expect.poll(() => page.evaluate(() => window.State.map.getPitch())).toBeGreaterThan(20);
        await expect(page.locator('#btn-reset-north')).toBeVisible();

        // Auf 2× erhöhen
        await page.locator('#btn-terrain-2').click();
        await expect.poll(() => page.evaluate(() => window.State.map.getNativeMap().getTerrain()?.exaggeration ?? 0)).toBe(2);

        // Nord-Reset-Button setzt Neigung zurück
        await page.keyboard.press('Escape');
        await page.locator('#btn-reset-north').click();
        await expect.poll(() => page.evaluate(() => window.State.map.getPitch())).toBeLessThan(1);
        await expect(page.locator('#btn-reset-north')).toBeHidden();

        // 3D-Gelände wieder ausschalten
        await page.locator('#layer-btn-trigger').click();
        await page.locator('#btn-terrain-0').click();
        await expect.poll(() => page.evaluate(() => window.State.map.getNativeMap().getTerrain())).toBeFalsy();
        expect(await page.evaluate(() => window.State.terrainExaggeration)).toBe(0);
    });

    test('3D-Gebäude-Schalter ist auf OpenFireMap-Vektorebene aktivierbar', async ({ page }) => {
        await page.goto('/?lang=de#16/49.555/11.35/ofm');
        await page.waitForSelector('.maplibregl-map');
        await page.waitForFunction(() => window.State?.map);

        await page.locator('#layer-btn-trigger').click();
        const b3d = page.locator('#btn-buildings-3d');
        await expect(b3d).toBeEnabled();
        await expect(b3d).toHaveAttribute('aria-pressed', 'false');

        await b3d.click();
        await expect(b3d).toHaveAttribute('aria-pressed', 'true');
        expect(await page.evaluate(() => window.State.buildings3d)).toBe(true);

        await b3d.click();
        await expect(b3d).toHaveAttribute('aria-pressed', 'false');
        expect(await page.evaluate(() => window.State.buildings3d)).toBe(false);
    });
});
