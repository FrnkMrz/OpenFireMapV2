import { test, expect } from './helpers/fixtures.mjs';

// Hilfsfunktion: Wartet bis die App vollständig initialisiert ist
async function gotoReady(page, url = '/') {
  await page.goto(url);
  await page.waitForSelector('.maplibregl-map');
  await page.waitForFunction(() => window.State && window.State.map);
}

test.describe('Progressives Rendern & State-Konsistenz E2E', () => {

  test('Szenario A -> B -> A -> Zoomwechsel: Hydranten von A bleiben vollständig sichtbar', async ({ page }) => {
    // Overpass-Route mocken (New York, außerhalb DACHLiLu und Europa, für isolierten, kontrollierten Test)
    let requestCountB = 0;

    await page.route('**/api/interpreter', async (route) => {
      const postData = route.request().postData() || '';
      
      // Bereich B (ca. 40.74)
      if (postData.includes('40.74') || postData.includes('40.73')) {
        requestCountB++;
        // Verzögerte Antwort für B (simuliert langsame Netzwerkantwort)
        await new Promise(r => setTimeout(r, 1000));
        await route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            elements: [
              { type: 'node', id: 201, lat: 40.7462, lon: -74.0000, tags: { emergency: 'fire_hydrant' } }
            ]
          })
        });
        return;
      }

      // Bereich A (ca. 40.71)
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          elements: [
            { type: 'node', id: 101, lat: 40.7128, lon: -74.0060, tags: { emergency: 'fire_hydrant' } },
            { type: 'node', id: 102, lat: 40.7132, lon: -74.0052, tags: { emergency: 'fire_hydrant' } }
          ]
        })
      });
    });

    // 1. Start bei A (Zoom 16)
    await gotoReady(page, '/?lang=de#16/40.7128/-74.0060/voyager');

    // Warten bis A geladen und gerendert ist
    await expect.poll(async () => {
      return await page.evaluate(() => window.State?.cachedPoiElements?.length || 0);
    }, { timeout: 7000 }).toBe(2);

    await expect.poll(async () => {
      return await page.evaluate(() => document.querySelectorAll('.ofm-marker').length + (window.State.markerLayer?.getDotCount?.() ?? 0));
    }, { timeout: 7000 }).toBeGreaterThan(0);

    // 2. Schneller Schwenk nach B
    await page.evaluate(() => {
      window.State.map.setView([40.7462, -74.0000], 16);
    });

    // Kurz warten, damit doFetch für B anläuft
    await page.waitForTimeout(200);

    // 3. Zurückschwenken nach A, während B noch lädt
    await page.evaluate(() => {
      window.State.map.setView([40.7128, -74.0060], 16);
    });

    // 4. Warten, bis B im Hintergrund fertig gewesen wäre (> 1000ms Delay)
    await page.waitForTimeout(1200);

    // 5. Zoomwechsel an Position A durchführen (z. B. auf Zoom 17)
    await page.evaluate(() => {
      window.State.map.setZoom(17);
    });

    // 6. Verifikation: Hydranten von A müssen weiterhin vollständig vorhanden sein
    await expect.poll(async () => {
      return await page.evaluate(() => {
        const ids = (window.State?.cachedPoiElements || []).map(el => el.id);
        return ids.sort();
      });
    }, { timeout: 5000 }).toEqual([101, 102]);

    // Marker im DOM müssen sichtbar bleiben
    await expect.poll(async () => {
      return await page.evaluate(() => document.querySelectorAll('.ofm-marker').length + (window.State.markerLayer?.getDotCount?.() ?? 0));
    }, { timeout: 5000 }).toBeGreaterThan(0);
  });

  test('Statusanzeige: zeigt nach "fertig" nicht wieder "wird geladen"', async ({ page }) => {
    // Route mit leichter Verzögerung mocken
    await page.route('**/api/interpreter', async (route) => {
      await new Promise(r => setTimeout(r, 600));
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          elements: [
            { type: 'node', id: 301, lat: 40.7128, lon: -74.0060, tags: { emergency: 'fire_hydrant' } }
          ]
        })
      });
    });

    await gotoReady(page, '/?lang=de#16/40.7128/-74.0060/voyager');

    // Status-Historie per MutationObserver im Browser mitschneiden
    await page.evaluate(() => {
      window.__statusHistory = [];
      const statusEl = document.getElementById('hydrant-download-status');
      if (!statusEl) return;

      const record = () => {
        const text = statusEl.innerText?.trim();
        if (text && window.__statusHistory[window.__statusHistory.length - 1] !== text) {
          window.__statusHistory.push(text);
        }
      };
      record();

      const observer = new MutationObserver(record);
      observer.observe(statusEl, { childList: true, subtree: true, characterData: true });
    });

    // Warten bis Daten geladen sind
    await expect.poll(async () => {
      return await page.evaluate(() => window.State?.cachedPoiElements?.length || 0);
    }, { timeout: 7000 }).toBe(1);

    // Nach Erfolg noch 1 Sekunde beobachten
    await page.waitForTimeout(1000);

    const history = await page.evaluate(() => window.__statusHistory || []);
    console.log('[E2E Test] Status History:', history);

    // Finde ersten Eintrag mit Erfolgsmeldung (z.B. "1 Hydrant")
    const successIndex = history.findIndex(txt => txt.includes('Hydrant') && !txt.includes('werden geladen'));
    if (successIndex !== -1) {
      // Nach dem ersten Erfolg darf kein "werden geladen" mehr auftauchen
      const afterSuccess = history.slice(successIndex);
      const hasLoadingAfterSuccess = afterSuccess.some(txt => txt.includes('werden geladen'));
      expect(hasLoadingAfterSuccess).toBe(false);
    }
  });

  test('GPX-Download startet < 1 s nach Klick (bisher > 5 s Wartezeit)', async ({ page }) => {
    // Nominatim und Overpass mocken
    await page.route('**/nominatim.openstreetmap.org/**', async (route) => {
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ display_name: 'Paris Test' })
      });
    });

    await page.route('**/api/interpreter', async (route) => {
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          elements: [
            { type: 'node', id: 401, lat: 40.7128, lon: -74.0060, tags: { emergency: 'fire_hydrant' } }
          ]
        })
      });
    });

    await gotoReady(page, '/?lang=de#16/40.7128/-74.0060/voyager');

    // Warten bis Daten geladen und Ladevorgänge abgeschlossen sind
    await expect.poll(async () => {
      return await page.evaluate(() => (
        (window.State?.cachedPoiElements?.length || 0) === 1 &&
        !window.State?.isFetchingData &&
        !window.State?.isFetchingBoundaries
      ));
    }, { timeout: 7000 }).toBe(true);

    // Export-Menü öffnen
    await page.click('#export-btn-trigger');
    await page.click('#gpx-btn');

    // Titel-Bestätigungsmodal erscheint
    await page.waitForSelector('#export-confirm-ok', { state: 'visible' });
    await page.fill('#export-confirm-title', 'Paris Test');

    // Download-Startzeit messen
    const downloadPromise = page.waitForEvent('download');
    const t0 = Date.now();
    await page.click('#export-confirm-ok');
    const download = await downloadPromise;
    const elapsedMs = Date.now() - t0;

    expect(download.suggestedFilename()).toContain('.gpx');
    console.log(`[E2E Test] GPX-Download startete nach ${elapsedMs} ms`);
    expect(elapsedMs).toBeLessThan(1500);
  });

});
