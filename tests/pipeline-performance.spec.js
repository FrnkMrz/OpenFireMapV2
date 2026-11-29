import { test, expect } from './helpers/fixtures.mjs';

// Das Live-Delta nach den PMTiles fragt öffentliche Overpass-Server ab. Sind sie überlastet oder nicht erreichbar,
// zeigt die Status-Box nur den Basis-Stand ohne „Sync“, und die Tests schwankten mit der Overpass-Erreichbarkeit.
// Diese Tests prüfen Pipeline und Kachel-Cache, nicht Overpass: Overpass antwortet hier deshalb mit einem frischen,
// leeren Delta (Datenstand jetzt, keine Änderungen). Die Pipeline selbst bleibt live.
async function stubOverpassDelta(page) {
  const base = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  await page.route('**/api/interpreter', (route) => route.fulfill({
    status: 200,
    headers: { 'access-control-allow-origin': '*' },
    contentType: 'application/json',
    body: JSON.stringify({ version: 0.6, osm3s: { timestamp_osm_base: base }, elements: [] })
  }));
}

// Wartet, bis das (nachgebildete) Delta durch ist, und prüft dann die Anzeige
async function expectSynced(page) {
  await expect.poll(() => page.evaluate(() => window.State?.dataStatus?.deltaStatus), { timeout: 10000 }).toBe('success');
  await expect(page.locator('#data-status')).toContainText('+Sync');
}

test.describe('Pipeline E2E Performance & Deduplication', () => {
  test.beforeEach(async ({ page }) => {
    await stubOverpassDelta(page);
  });

  test.beforeAll(async () => {
    try {
      const res = await fetch('https://pipeline.openfiremap.org/metadata.json', { signal: AbortSignal.timeout(2000) });
      if (!res.ok) test.skip(true, 'Live pipeline endpoint not reachable');
    } catch {
      test.skip(true, 'No internet connectivity or pipeline endpoint not reachable');
    }
  });

  test('Europa: Paris wird über die Länder-Datei geladen (Manifest, Frankreich-Datei, kein Overpass vor den Daten)', async ({ page }) => {
    const urls = [];
    page.on('request', (req) => urls.push(req.url()));

    await page.goto('/#16/48.8566/2.3522');
    await page.waitForSelector('.leaflet-container');

    await expect.poll(async () => {
      return await page.evaluate(() => window.State?.cachedPoiElements?.length || 0);
    }, { timeout: 20000, intervals: [250, 500] }).toBeGreaterThan(0);

    const status = await page.evaluate(() => ({ source: window.State?.dataStatus?.source, scope: window.State?.dataStatus?.sourceScope }));
    expect(status).toEqual({ source: 'pipeline', scope: 'europe' });
    expect(urls.some((u) => u.includes('/eu/regions.json'))).toBe(true);
    expect(urls.some((u) => /\/eu\/france-\d{8}T\d{6}Z\.pmtiles/.test(u))).toBe(true);
    // Overpass darf für die Hauptdaten nicht gebraucht werden (das Live-Delta danach ist erlaubt)
    const firstOverpass = urls.findIndex((u) => u.includes('overpass'));
    const firstFrance = urls.findIndex((u) => /\/eu\/france-/.test(u));
    if (firstOverpass !== -1) expect(firstFrance).toBeLessThan(firstOverpass);
  });

  test('Pipeline Data & Boundaries load fast and deduplicated at Zoom 16', async ({ page }) => {
    const metadataRequests = [];
    const rangeRequests = [];

    page.on('request', (req) => {
      const url = req.url();
      if (url.includes('metadata.json')) {
        metadataRequests.push(url);
      } else if (url.includes('openfiremap.pmtiles')) {
        rangeRequests.push(url);
      }
    });

    const t0 = Date.now();
    // Schnaittach (DACHLiLu Pipeline-Bereich) auf Zoom 16 aufrufen
    await page.goto('/#16/49.555/11.35');
    await page.waitForSelector('.leaflet-container');

    // Warten bis POIs geladen sind
    await expect.poll(async () => {
      return await page.evaluate(() => window.State?.cachedPoiElements?.length || 0);
    }, {
      timeout: 10000,
      intervals: [250, 500]
    }).toBeGreaterThan(0);

    const durationMs = Date.now() - t0;
    console.log(`[Performance Test] POIs loaded in ${durationMs}ms`);

    // Warten bis Gemeindegrenzen geladen sind
    await expect.poll(async () => {
      return await page.evaluate(() => window.State?.cachedBoundaryElements?.length || 0);
    }, {
      timeout: 10000,
      intervals: [250, 500]
    }).toBeGreaterThan(0);

    const totalDurationMs = Date.now() - t0;
    console.log(`[Performance Test] Both POIs and Boundaries loaded in ${totalDurationMs}ms`);
    console.log(`[Performance Test] metadata.json requests: ${metadataRequests.length}`);
    console.log(`[Performance Test] PMTiles Range requests: ${rangeRequests.length}`);

    // Zusicherungen:
    // 1. metadata.json darf höchstens einmal geladen werden (Warmup + Deduplizierung)
    expect(metadataRequests.length).toBeLessThanOrEqual(1);

    // 2. PMTiles Range-Requests dürfen den sichtbaren Kachel-Grid nicht überschreiten (<= 45 Kacheln)
    expect(rangeRequests.length).toBeLessThanOrEqual(45);

    // 3. Status-Indikator muss Datenstatus der Pipeline anzeigen (Quelle: pipeline, Delta abgeschlossen)
    await expectSynced(page);
    const dataSource = await page.evaluate(() => window.State?.dataStatus?.source);
    expect(dataSource).toBe('pipeline');
  });

  test('Zoom 15 -> 16 nutzt Kacheln aus RAM-Cache ohne überflüssige Netzwerkanfragen', async ({ page }) => {
    const rangeRequests = [];

    page.on('request', (req) => {
      const url = req.url();
      if (url.includes('openfiremap.pmtiles')) {
        rangeRequests.push(url);
      }
    });

    // Startansicht auf Zoom 16
    await page.goto('/#16/49.555/11.35');
    await page.waitForSelector('.leaflet-container');

    await expect.poll(async () => {
      return await page.evaluate(() => window.State?.cachedPoiElements?.length || 0);
    }, {
      timeout: 10000,
      intervals: [250, 500]
    }).toBeGreaterThan(0);

    // Warten bis der asynchrone Hintergrundpuffer der Initialansicht abgeschlossen ist
    await page.waitForTimeout(1500);

    const callsAfterZ16 = rangeRequests.length;
    console.log(`[Zoom Test] Requests at zoom 16: ${callsAfterZ16}`);

    // Hineinzoomen auf Zoom 17 (Kacheln bleiben auf maxZoom 16)
    await page.evaluate(() => {
      window.State.map.setZoom(17);
    });

    // Kurze Pause, um eventuelle Netzwerkaktivität zu erfassen
    await page.waitForTimeout(1000);

    const callsAfterZ17 = rangeRequests.length;
    console.log(`[Zoom Test] Requests after zooming to 17: ${callsAfterZ17}`);

    // Bei hineingezoomtem Viewport decken die geladenen Grenzen den Ausschnitt bereits ab
    // und die Kacheln liegen im RAM-Cache -> 0 zusätzliche Kachelabrufe
    expect(callsAfterZ17 - callsAfterZ16).toBe(0);

    await expectSynced(page);
    const dataSource = await page.evaluate(() => window.State?.dataStatus?.source);
    expect(dataSource).toBe('pipeline');
  });
});
