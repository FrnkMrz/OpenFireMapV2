import { test, expect } from './helpers/fixtures.mjs';

test('IndexedDB entfernt Altbestände aus Version 1 und behält höchstens 500 Einträge', async ({ page }) => {
    await page.route('**/cache-test', route => route.fulfill({ contentType: 'text/html', body: '<title>Cache-Test</title>' }));
    await page.goto('/cache-test');
    await page.evaluate(async () => {
        const db = await new Promise((resolve, reject) => {
            const req = indexedDB.open('OFM_DB', 1);
            req.onupgradeneeded = () => req.result.createObjectStore('keyval');
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
        await new Promise((resolve, reject) => {
            const tx = db.transaction('keyval', 'readwrite');
            tx.oncomplete = resolve;
            tx.onabort = () => reject(tx.error);
            const store = tx.objectStore('keyval');
            store.put({ version: 2, ts: Date.now() - 1000, data: { name: 'Alt' }, staleTtlMs: 1 }, 'expired');
            for (let i = 0; i < 505; i++) {
                store.put({ version: 2, createdAt: Date.now() - 100 + i, data: { i } }, `entry-${i}`);
            }
        });
        db.close();
        const cache = await import('/src/js/cache.js');
        for (let i = 0; i < 32; i++) await cache.setCache(`new-${i}`, { i });
    });
    await expect.poll(() => page.evaluate(async () => {
        const cache = await import('/src/js/cache.js');
        const db = await new Promise((resolve, reject) => {
            const req = indexedDB.open('OFM_DB');
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
        const count = await new Promise((resolve, reject) => {
            const req = db.transaction('keyval').objectStore('keyval').count();
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
        db.close();
        return { count, expired: await cache.getCacheEntry('expired') };
    })).toEqual({ count: 500, expired: null });
});

test('Ortssuche verwirft alte Antworten und GPS fragt bei verweigerter Berechtigung einmal an', async ({ page }) => {
    await page.addInitScript(() => {
        const originalFetch = window.fetch.bind(window);
        window.searches = [];
        let gpsCalls = 0;
        Object.defineProperty(navigator, 'geolocation', { value: {
            getCurrentPosition(_cb, error) {
                gpsCalls++;
                error({ code: 1 });
            },
        } });
        window.gpsCalls = () => gpsCalls;
        window.fetch = (url, opts) => {
            if (!String(url).includes('nominatim.openstreetmap.org/search?')) return originalFetch(url, opts);
            return new Promise(resolve => window.searches.push({ resolve, signal: opts.signal }));
        };
    });
    await page.route('**/pipeline.openfiremap.org/**', route => route.abort());
    await page.route('**/api/interpreter', route => route.fulfill({ json: { elements: [] } }));
    await page.goto('/?lang=de#11/49.55/11.35/voyager');
    await page.waitForFunction(() => window.State?.map);
    const input = page.locator('#search-input');
    await input.fill('Alt');
    await input.press('Enter');
    await input.fill('Neu');
    await input.press('Enter');
    await page.waitForFunction(() => window.searches.length === 2);
    expect(await page.evaluate(() => window.searches[0].signal.aborted)).toBe(true);
    await page.evaluate(() => {
        window.searches[1].resolve(new Response(JSON.stringify([{ lat: '48', lon: '9' }])));
        window.searches[0].resolve(new Response(JSON.stringify([{ lat: '50', lon: '10' }])));
    });
    await expect.poll(() => page.evaluate(() => window.State.map.getCenter().lat)).toBeCloseTo(48);
    await page.locator('#locate-btn').click();
    expect(await page.evaluate(() => window.gpsCalls())).toBe(1);
});
