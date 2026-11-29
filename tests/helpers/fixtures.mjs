/**
 * Gemeinsames `test` für alle E2E-Specs: CARTO-Kacheln kommen als graue Attrappe, nie aus dem Netz.
 *
 * WARUM: Jede echte Kachel zählt gegen das Monatskontingent des CARTO-Kontos (alle Keys zusammen). Die Tests laden
 * fast überall den Standard-Hintergrund Voyager und laufen bei jedem Pull Request und Push.
 *
 * Neue Specs importieren `test` und `expect` von hier (test/e2e-carto-stub.test.js prüft das). Selbst gestartete
 * Browser (z. B. `webkit.launch()`) brauchen zusätzlich `stubCartoTiles(page)`.
 */
import { test as base, expect } from '@playwright/test';

const CARTO_HOST = /^https:\/\/([a-z0-9-]+\.)?basemaps\.cartocdn\.com\//;

// 256 × 256 px, einfarbig hellgrau
const TILE = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAQAAAAEACAAAAAB5Gfe6AAABOElEQVR42u3QgQAAAAwEofcnPYyBrBBaz02AAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAgQIECAAAECBAioAzNsDZmmUNogAAAAAElFTkSuQmCC',
    'base64'
);

/** Leitet alle CARTO-Anfragen eines Kontexts oder einer Seite auf die Attrappe um. */
export function stubCartoTiles(target) {
    return target.route(CARTO_HOST, (route) => route.fulfill({
        status: 200,
        contentType: 'image/png',
        // Der Export lädt Kacheln mit crossOrigin="anonymous" und zeichnet sie auf ein Canvas
        headers: { 'access-control-allow-origin': '*' },
        body: TILE,
    }));
}

export const test = base.extend({
    // Am Browser statt am `context`: so sind auch Kontexte aus `browser.newContext()` und `browser.newPage()` erfasst.
    browser: [async ({ browser }, use) => {
        const newContext = browser.newContext;
        browser.newContext = async (...args) => {
            const context = await newContext.apply(browser, args);
            await stubCartoTiles(context);
            return context;
        };
        try {
            await use(browser);
        } finally {
            browser.newContext = newContext;
        }
    }, { scope: 'worker' }],
});

export { expect };
