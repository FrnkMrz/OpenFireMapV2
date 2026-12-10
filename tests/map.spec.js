import { test, expect } from './helpers/fixtures.mjs';
 
// Hilfsfunktion: Wartet bis die App (Leaflet + UI) vollständig initialisiert ist
async function gotoReady(page, url = '/') {
    await page.goto(url);
    await page.waitForSelector('.leaflet-container');
}

// Hilfsfunktion: Klickt ein Element per JavaScript (umgeht CSS-Visibility-Checks)
async function jsClick(page, selector) {
    await page.evaluate((sel) => {
        const el = document.querySelector(sel);
        if (el) el.click();
    }, selector);
}

test('has title and map container', async ({ page }) => {
    await gotoReady(page);
    await expect(page).toHaveTitle(/.*OpenFireMap.*/);
    const mapContainer = page.locator('#map');
    await expect(mapContainer).toBeVisible();
});

test('startet am verlinkten Ort mit gesperrtem Speicher und unbekannter Ebene', async ({ page }) => {
    await page.addInitScript(() => {
        Object.defineProperty(window, 'localStorage', {
            get() { throw new DOMException('Speicher gesperrt', 'SecurityError'); },
        });
        Object.defineProperty(navigator, 'language', { value: 'de-DE' });
    });
    await gotoReady(page, '/#11/49.555/11.35/unknown');
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    // unbekannte Ebene -> Standard (Config.defaultLayer)
    await expect(page.locator('#btn-ofm')).toHaveAttribute('aria-pressed', 'true');
    // Reihenfolge im Ebenenmenü: eigene Karte hell, dann Nacht, dann CARTO
    expect(await page.locator('#layer-menu .layer-btn').evaluateAll(b => b.slice(0, 3).map(x => x.id))).toEqual(['btn-ofm', 'btn-ofm_night', 'btn-voyager']);
    const center = await page.evaluate(() => window.State.map.getCenter());
    expect(center.lat).toBeCloseTo(49.555);
    expect(center.lng).toBeCloseTo(11.35);
    await expect(page.locator('#cache-duration-select')).toHaveValue('168');
    await page.locator('#cache-duration-select').selectOption('0', { force: true });
    await expect(page.locator('#mobile-cache-duration-select')).toHaveValue('0');
});

test('Layer-Menü öffnet und schließt', async ({ page }) => {
    await gotoReady(page);

    const layerMenu = page.locator('#layer-menu');
    await expect(layerMenu).toHaveClass(/hidden/);

    // Klick öffnet das Menü
    await jsClick(page, '#layer-btn-trigger');
    await expect(layerMenu).not.toHaveClass(/hidden/);

    // Nochmal klicken schließt es
    await jsClick(page, '#layer-btn-trigger');
    await expect(layerMenu).toHaveClass(/hidden/);
});

test.describe('Ebenen-Menü schließt von selbst', () => {
    // Topo-Raster, damit keine Vektorkarte mitspielt; Zoom 6 ohne Feuerwehr-Symbole, damit der Kartenklick frei ist
    const URL = '/?lang=de#6/49.555/11.35/topo';

    test.beforeEach(async ({ page }) => {
        await page.clock.install();
        await gotoReady(page, URL);
    });

    test('ohne Maus im Menü nach 10 s', async ({ page }) => {
        const menu = page.locator('#layer-menu');
        await page.locator('#layer-btn-trigger').click();
        await expect(menu).not.toHaveClass(/hidden/);
        await page.clock.fastForward(9000);
        await expect(menu).not.toHaveClass(/hidden/);
        await page.clock.fastForward(1500);
        await expect(menu).toHaveClass(/hidden/);
        await expect(page.locator('#layer-btn-trigger')).toHaveAttribute('aria-expanded', 'false');
    });

    test('bleibt offen, solange die Maus darin ist, und schließt nach dem Verlassen', async ({ page }) => {
        const menu = page.locator('#layer-menu');
        await page.locator('#layer-btn-trigger').click();
        await menu.locator('#btn-osm').hover();
        await page.clock.fastForward(15000);
        await expect(menu).not.toHaveClass(/hidden/);
        const box = await page.locator('#map').boundingBox();
        await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.5);
        await page.clock.fastForward(10500);
        await expect(menu).toHaveClass(/hidden/);
    });

    test('Klick auf die Karte schließt sofort, die Ebene bleibt', async ({ page }) => {
        const menu = page.locator('#layer-menu');
        await page.locator('#layer-btn-trigger').click();
        await expect(menu).not.toHaveClass(/hidden/);
        const box = await page.locator('#map').boundingBox();
        await page.mouse.click(box.x + box.width * 0.7, box.y + box.height * 0.5);
        await expect(menu).toHaveClass(/hidden/);
        expect(await page.evaluate(() => window.State.activeLayerKey)).toBe('topo');
    });

    test('Klick auf die Karte lässt das Export-Menü offen', async ({ page }) => {
        const menu = page.locator('#export-menu');
        await page.locator('#export-btn-trigger').click();
        await expect(menu).not.toHaveClass(/hidden/);
        const box = await page.locator('#map').boundingBox();
        await page.mouse.click(box.x + box.width * 0.7, box.y + box.height * 0.5);
        await expect(menu).not.toHaveClass(/hidden/);
    });
});

test('wiederholte Kachelausfälle öffnen die manuelle Hintergrundwahl', async ({ page }) => {
    // Rasterebene (die CARTO-Vektorkarten prüft tests/carto-vector.spec.js)
    await gotoReady(page, '/?lang=de#14/49.555/11.35/topo');

    await page.evaluate(() => {
        const layer = Object.values(window.State.map._layers).find(candidate => candidate instanceof window.L.TileLayer);
        for (const x of [100, 101, 102]) layer.fire('tileerror', { coords: { z: 14, x, y: 200 } });
    });

    const alert = page.locator('#basemap-unavailable-alert');
    await expect(alert).toContainText('Der Kartenhintergrund ist möglicherweise nicht verfügbar');
    await alert.getByRole('button', { name: 'Hintergrund wählen' }).click();
    await expect(alert).toHaveCount(0);
    await expect(page.locator('#layer-menu')).not.toHaveClass(/hidden/);

    await page.locator('#btn-osm').click();
    await expect.poll(() => page.evaluate(() => window.State.activeLayerKey)).toBe('osm');

    await page.evaluate(() => {
        const layer = Object.values(window.State.map._layers).find(candidate => candidate instanceof window.L.TileLayer);
        for (const x of [200, 201, 202]) layer.fire('tileerror', { coords: { z: 14, x, y: 200 } });
    });
    await expect(alert).toContainText('Der Kartenhintergrund ist möglicherweise nicht verfügbar');
});

test('Export-Menü öffnet und schließt', async ({ page }) => {
    await gotoReady(page);

    const exportMenu = page.locator('#export-menu');
    await expect(exportMenu).toHaveClass(/hidden/);

    await jsClick(page, '#export-btn-trigger');
    await expect(exportMenu).not.toHaveClass(/hidden/);

    // Schließen per X-Button
    await jsClick(page, '#export-close-btn');
    await expect(exportMenu).toHaveClass(/hidden/);
});

test('Info & Recht Modal öffnet und schließt', async ({ page }) => {
    await gotoReady(page);

    const legalModal = page.locator('#legal-modal');

    await jsClick(page, '#btn-legal-trigger');
    await expect(legalModal).toBeVisible();

    await jsClick(page, '#legal-close-btn');
    await expect(legalModal).not.toBeVisible();
});

test('Suchfeld akzeptiert Eingabe', async ({ page }) => {
    await gotoReady(page);

    const searchInput = page.locator('#search-input');
    await expect(searchInput).toBeAttached();

    // Direkt per JavaScript den Wert setzen (umgeht visibility)
    await page.evaluate(() => {
        const input = document.getElementById('search-input');
        if (input) { input.value = 'Nürnberg'; input.dispatchEvent(new Event('input')); }
    });
    await expect(searchInput).toHaveValue('Nürnberg');
});

test('Leaflet-Karte ist initialisiert', async ({ page }) => {
    await gotoReady(page);

    // Leaflet-Container existiert
    const leafletContainer = page.locator('.leaflet-container');
    await expect(leafletContainer).toBeAttached();

    // Tile-Layer existiert
    const tilePane = page.locator('.leaflet-tile-pane');
    await expect(tilePane).toBeAttached();

    // Marker-Layer existiert
    const markerPane = page.locator('.leaflet-marker-pane');
    await expect(markerPane).toBeAttached();
});

test('Escape schließt offene Menüs', async ({ page }) => {
    await gotoReady(page);

    const layerMenu = page.locator('#layer-menu');

    // Menü öffnen per JS-Click
    await jsClick(page, '#layer-btn-trigger');
    await expect(layerMenu).not.toHaveClass(/hidden/);

    // Escape schließt es
    await page.keyboard.press('Escape');
    await expect(layerMenu).toHaveClass(/hidden/);
});

test('Hydranten-Ladestatus zeigt Fortschritt und erfolgreichen Abschluss', async ({ page }) => {
    await page.route('**/api/interpreter', async (route) => {
        await new Promise(resolve => setTimeout(resolve, 1200));
        await route.fulfill({
            contentType: 'application/json',
            body: JSON.stringify({
                elements: [
                    { type: 'node', id: 1, lat: 40.7122, lon: -74.006, tags: { emergency: 'fire_hydrant' } },
                    { type: 'node', id: 2, lat: 40.7132, lon: -74.005, tags: { emergency: 'fire_hydrant' } },
                    { type: 'node', id: 3, lat: 40.7142, lon: -74.004, tags: { emergency: 'water_tank' } }
                ]
            })
        });
    });

    // Koordinate außerhalb von DACHLiLu UND Europa (New York), damit Overpass getriggert wird
    await gotoReady(page, '/?lang=de#15/40.7128/-74.0060/voyager');
    const status = page.locator('#hydrant-download-status [role="status"]');
    await expect(status).toBeVisible();
    await expect(status).toContainText('Hydrantendaten werden geladen');
    await expect(status).toContainText('2 Hydranten', { timeout: 5000 });
});

test('CSV-Export-Button existiert unterhalb von GPX im Export-Menü', async ({ page }) => {
    await gotoReady(page);

    const exportMenu = page.locator('#export-menu');
    await jsClick(page, '#export-btn-trigger');
    await expect(exportMenu).not.toHaveClass(/hidden/);

    const gpxBtn = page.locator('#gpx-btn');
    const csvBtn = page.locator('#csv-btn');

    await expect(gpxBtn).toBeAttached();
    await expect(csvBtn).toBeAttached();

    // Prüfen, dass der CSV-Button nach dem GPX-Button im DOM steht
    const isCsvAfterGpx = await page.evaluate(() => {
        const gpx = document.getElementById('gpx-btn');
        const csv = document.getElementById('csv-btn');
        return gpx && csv && gpx.compareDocumentPosition(csv) & Node.DOCUMENT_POSITION_FOLLOWING;
    });
    expect(Boolean(isCsvAfterGpx)).toBe(true);
});

test('Escape schließt Export-Menü und fokussiert Trigger-Button zurück', async ({ page }) => {
    await gotoReady(page);

    const exportMenu = page.locator('#export-menu');
    await jsClick(page, '#export-btn-trigger');
    await expect(exportMenu).not.toHaveClass(/hidden/);

    await page.keyboard.press('Escape');
    await expect(exportMenu).toHaveClass(/hidden/);

    // Trigger-Button sollte fokussiert sein
    const isTriggerFocused = await page.evaluate(() => {
        return document.activeElement?.id === 'export-btn-trigger';
    });
    expect(isTriggerFocused).toBe(true);
});

test('Export-Titel-Modal schließt sich bei Klick auf Abbrechen', async ({ page }) => {
    await gotoReady(page);

    const modal = page.locator('#export-title-modal');
    await expect(modal).toHaveClass(/hidden/);

    // Modal öffnen (simulierter Klick mit vorhandenen Elementen)
    await page.evaluate(() => {
        const titleModal = document.getElementById('export-title-modal');
        if (titleModal) titleModal.classList.remove('hidden');
    });
    await expect(modal).not.toHaveClass(/hidden/);

    // Klick auf Abbrechen
    await jsClick(page, '#export-confirm-cancel');
    await expect(modal).toHaveClass(/hidden/);
});


// Zoom-Anzeige der Status-Box: Startzoom aus Permalink bzw. gespeicherter Ansicht, nicht der Platzhalter aus index.html
test.describe('Zoom-Anzeige', () => {
    test('übernimmt den Zoom aus dem Permalink beim Start', async ({ page }) => {
        await gotoReady(page, '/?lang=de#17/49.45280/11.07700/voyager');
        await expect(page.locator('#zoom-val')).toHaveText('17.0');
    });

    test('übernimmt den Zoom der gespeicherten Ansicht (ohne Hash)', async ({ page }) => {
        await page.addInitScript(() => localStorage.setItem('ofm_last_view', JSON.stringify({ center: [49.4528, 11.077], zoom: 16 })));
        await gotoReady(page, '/?lang=de');
        await expect(page.locator('#zoom-val')).toHaveText('16.0');
    });

    test('folgt dem Zoom per Tastatur', async ({ page }) => {
        await gotoReady(page, '/?lang=de#15/49.45280/11.07700/voyager');
        await expect(page.locator('#zoom-val')).toHaveText('15.0');
        await page.locator('#map').focus();
        await page.keyboard.press('+');
        await expect(page.locator('#zoom-val')).toHaveText('16.0');
    });
});

// Touch-Geräte: Details per Tipp (kein Darüberfahren möglich). Braucht echte Daten (Port 5173 wie in der CI).
// Eigener Kontext statt test.use: nur so verhält sich Chromium wie ein Telefon (mit test.use öffnete Chromium die
// Details auch ohne Fix über nachgebildete Maus-Ereignisse, der Test hätte den Fehler nicht erkannt).
test.describe('Details per Tipp auf Touch-Geräten', () => {
    for (const zoom of [17, 18]) {
        test(`Tipp auf ein Symbol öffnet die Details (Zoom ${zoom}), Tipp auf die Karte schließt sie`, async ({ browser, baseURL }) => {
            const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'de' });
            const page = await context.newPage();
            try {
                await page.goto(`/?lang=de#${zoom}/49.45280/11.07700/voyager`);
                await page.waitForFunction(() => document.querySelectorAll('.leaflet-marker-icon[aria-label="Hydrant"]').length > 5, null, { timeout: 60000 });
                await page.waitForTimeout(500);
                const xy = await page.evaluate(() => {
                    for (const el of document.querySelectorAll('.leaflet-marker-icon[aria-label="Hydrant"]')) {
                        const r = el.getBoundingClientRect();
                        const x = r.x + r.width / 2, y = r.y + r.height / 2;
                        if (x > 60 && x < innerWidth - 60 && y > 200 && y < innerHeight - 200) return [x, y];
                    }
                    return null;
                });
                expect(xy).not.toBeNull();
                await page.touchscreen.tap(xy[0], xy[1]);
                const tip = page.locator('.leaflet-tooltip:not(.range-label)');
                await expect(tip).toHaveCount(1);
                await expect(tip).toBeVisible();
                await page.touchscreen.tap(30, 420);
                await expect(tip).toHaveCount(0);
            } finally {
                await context.close();
            }
        });
    }
});

test('Maus: Klick auf ein Symbol bei Zoom 17 zeichnet nur den Radius, keine Details', async ({ page }) => {
    await gotoReady(page, '/?lang=de#17/49.45280/11.07700/voyager');
    await page.waitForFunction(() => document.querySelectorAll('.leaflet-marker-icon[aria-label="Hydrant"]').length > 5, null, { timeout: 60000 });
    const xy = await page.evaluate(() => {
        for (const el of document.querySelectorAll('.leaflet-marker-icon[aria-label="Hydrant"]')) {
            const r = el.getBoundingClientRect();
            const x = r.x + r.width / 2, y = r.y + r.height / 2;
            if (x > 300 && x < innerWidth - 300 && y > 200 && y < innerHeight - 200) return [x, y];
        }
        return null;
    });
    expect(xy).not.toBeNull();
    await page.mouse.click(xy[0], xy[1]);
    await expect(page.locator('.range-label')).toHaveCount(1);
    await expect(page.locator('.leaflet-tooltip:not(.range-label)')).toHaveCount(0);
});


test('OpenFireMap Nacht ist wählbar, verlinkbar und fällt dunkel zurück', async ({ page }) => {
    await page.route('**/basemap/de.json', route => route.fulfill({ status: 503, body: '' }));
    const darkStyle = () => page.waitForRequest(/\/gl\/dark-matter-gl-style\/style\.json/);
    const styleRequest = darkStyle();
    await gotoReady(page, '/?lang=de#14/49.555/11.35/ofm_night');
    await expect(page.locator('#btn-ofm_night')).toHaveAttribute('aria-pressed', 'true');
    // Kurztext: nicht „Nacht (Dunkel)“ wie mit dem Text der CARTO-Ebene
    await expect(page.locator('#btn-ofm_night')).toHaveText(/^\s*OpenFireMap · Nacht\s*$/);
    // Ohne eigene Grundkarte: CARTO Dark Matter als Vektorkarte (mit Logo)
    await styleRequest;
    await expect(page.locator('#map .leaflet-gl-layer canvas')).toHaveCount(1);
    await expect(page.locator('.carto-logo')).toBeVisible();
    await jsClick(page, '#btn-ofm');
    await expect(page.locator('#btn-ofm')).toHaveAttribute('aria-pressed', 'true');
    await jsClick(page, '#btn-ofm_night');
    await expect(page.locator('#btn-ofm_night')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => page.evaluate(() => window.location.hash)).toContain('/ofm_night');
    // Stil ist schon geladen (einmal je Sitzung): wieder genau eine CARTO-Karte mit Logo
    await expect(page.locator('#map .leaflet-gl-layer canvas')).toHaveCount(1);
    await expect(page.locator('.carto-logo')).toBeVisible();
});

test('Start ohne Ebene: eigene Grundkarte in DACHLiLu, sonst Voyager', async ({ page }) => {
    await page.route('**/basemap/de.json', route => route.fulfill({ status: 503, body: '' }));
    await gotoReady(page, '/?lang=de#14/48.8566/2.3522');
    await expect(page.locator('#btn-voyager')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => page.evaluate(() => window.location.hash)).toContain('/voyager');
    // nur der Hash ändert sich: neu laden, damit der Start erneut läuft
    await page.goto('/?lang=de#14/48.2082/16.3738');
    await page.reload();
    await page.waitForSelector('.leaflet-container');
    await expect(page.locator('#btn-ofm')).toHaveAttribute('aria-pressed', 'true');
});
