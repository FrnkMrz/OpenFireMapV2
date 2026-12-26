import { test, expect } from './helpers/fixtures.mjs';
import AxeBuilder from '@axe-core/playwright';
import { cellKey, cellOf } from '../src/js/photos/vendor/core/geo.js';

// Objektfotos: Schalter, Knopf im Tooltip, Dialog, Aufnahmeort, Tastatur.
// Overpass liefert einen Hydranten in New York (außerhalb von DACHLiLu und Europa), die Registry und das
// Fotoverzeichnis auf GitHub Pages werden nachgebildet (kein echter Abruf).

const HYDRANT = { type: 'node', id: 101, lat: 40.7128, lon: -74.0060, tags: { emergency: 'fire_hydrant', name: 'Testhydrant' } };
const PHOTO = { id: 'a1b2c3d4e5f60718', kind: 'fire_hydrant', lat: 40.71285, lon: -74.00602, w: 640, h: 480, date: '2026-12-06', bearing: 200 };
const BASE = 'https://ff-rollhofen.github.io/e2e-fotos/';
const CELL = cellKey(cellOf(PHOTO.lat, PHOTO.lon, 18));
// 1×1-PNG für Vorschau und Bild
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

async function openMap(page, { photosOn, element = HYDRANT, photo = PHOTO, label = 'Hydrant: Testhydrant', path = '/?lang=de#18/40.7129/-74.0058/voyager' }) {
    const objectCell = photo.object && cellKey(cellOf(photo.object.lat, photo.object.lon, 18));
    const cell = cellKey(cellOf(photo.lat, photo.lon, 18));
    const requests = [];
    await page.route('**/api/interpreter', (route) => route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ elements: [element] })
    }));
    await page.route('https://*.github.io/**', (route) => {
        const url = route.request().url();
        requests.push(url);
        const json = (body) => route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
        if (url.endsWith('/registry/publishers.json')) {
            return json({ format: 'open-object-photos-registry/1', publishers: [{ name: 'FF Test', url: BASE, bbox: [-74.1, 40.6, -73.9, 40.8] }] });
        }
        if (url === `${BASE}manifest.json`) {
            return json({
                format: 'open-object-photos/1', publisher: 'FF Test', contact: 'test@example.org', license: 'CC0-1.0',
                licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/', zoom: 18,
                bbox: [photo.lon, photo.lat, photo.lon, photo.lat], updated: '2026-12-07T00:00:00Z', cells: { [cell]: { [photo.kind]: 1 } },
                ...(objectCell && objectCell !== cell ? { objectCells: { [objectCell]: { [cell]: { [photo.kind]: 1 } } } } : {})
            });
        }
        if (url === `${BASE}z18/${cell}/index.json`) return json({ cell, photos: [photo] });
        if (/\.(webp|jpg)$/.test(url)) return route.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: PNG });
        return route.fulfill({ status: 404, body: '' });
    });
    if (photosOn) await page.addInitScript(() => localStorage.setItem('ofm_photos', '1'));
    await page.goto(path);
    await page.waitForFunction(() => window.State && window.State.map);
    await expect(page.locator(`.ofm-marker[aria-label="${label}"]`)).toHaveCount(1, { timeout: 7000 });
    return requests;
}

test.describe('Objektfotos', () => {
    test('standardmäßig aus: keine Abrufe bei GitHub Pages, kein Knopf', async ({ page }) => {
        const requests = await openMap(page, { photosOn: false });
        await expect(page.locator('#btn-photos')).toHaveAttribute('aria-pressed', 'false');
        // BETA-Zeichen führt zur Hilfeseite (Deutsch), mit sprechendem Namen
        const beta = page.locator('#photos-beta');
        await expect(beta).toHaveAttribute('href', '/help/object-photos/');
        await expect(beta).toHaveAttribute('aria-label', /Beta: Objektfotos werden noch getestet/);
        const marker = page.locator('.ofm-marker[aria-label="Hydrant: Testhydrant"]');
        await marker.focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('.ofm-tooltip').filter({ hasText: 'Testhydrant' })).toBeVisible();
        await page.waitForTimeout(500);
        await expect(page.locator('[data-ofm-photos]')).toHaveCount(0);
        expect(requests).toEqual([]);
    });

    test('Knopf im Tooltip, Dialog mit Vorschau, Großansicht mit Aufnahmeort, Escape schließt', async ({ page }) => {
        const requests = await openMap(page, { photosOn: true });
        await expect(page.locator('#btn-photos')).toHaveAttribute('aria-pressed', 'true');
        await expect.poll(() => requests.some((u) => u.endsWith('manifest.json'))).toBe(true);

        const marker = page.locator('.ofm-marker[aria-label="Hydrant: Testhydrant"]');
        await marker.focus();
        await page.keyboard.press('Enter');
        const button = page.locator('.ofm-tooltip [data-ofm-photos]');
        await expect(button).toContainText('Fotos in der Nähe (1)');
        await expect(page.locator('#notification-live-status')).toContainText('Taste F');
        // Bis hierher keine Bilder, nur JSON
        expect(requests.filter((u) => !u.endsWith('.json'))).toEqual([]);

        await button.click();
        const modal = page.locator('#photo-modal');
        await expect(modal).toBeVisible();
        await expect(page.locator('#photo-subtitle')).toContainText('Testhydrant');
        await expect(modal.locator('img')).toHaveCount(1);
        await expect(modal).toContainText('FF Test');
        await expect(modal).toContainText('06.12.2026');
        await expect(page.locator('.ofm-tooltip').filter({ hasText: 'Testhydrant' })).toHaveCount(0);

        await modal.locator('[data-photo-index="0"]').click();
        await expect(modal.getByRole('link', { name: 'Original öffnen' })).toHaveAttribute('href', `${BASE}z18/${CELL}/${PHOTO.id}.jpg`);
        await expect(modal.getByRole('link', { name: 'Problem melden' })).toHaveAttribute('href', /^mailto:test@example\.org/);
        await expect(page.locator('.ofm-photo-position')).toHaveCount(1);
        const axe = await new AxeBuilder({ page }).include('#photo-modal').analyze();
        expect(axe.violations.map((v) => v.id)).toEqual([]);

        await page.keyboard.press('Escape');
        await expect(modal).toBeHidden();
        await expect(page.locator('.ofm-photo-position')).toHaveCount(0);
        await expect(marker).toBeFocused();
    });

    test('Taste F am Marker öffnet den Dialog, der Schalter schaltet wieder aus', async ({ page }) => {
        await openMap(page, { photosOn: true });
        const marker = page.locator('.ofm-marker[aria-label="Hydrant: Testhydrant"]');
        await marker.focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('.ofm-tooltip [data-ofm-photos]')).toBeVisible();
        await page.keyboard.press('f');
        await expect(page.locator('#photo-modal')).toBeVisible();
        await page.keyboard.press('Escape');

        await page.evaluate(() => document.getElementById('btn-photos').click());
        await expect(page.locator('#btn-photos')).toHaveAttribute('aria-pressed', 'false');
        expect(await page.evaluate(() => localStorage.getItem('ofm_photos'))).toBe('0');
    });
});

test.describe('Objektfotos an einer Zisterne', () => {
    test('Zisterne (emergency=water_tank) zeigt den Foto-Knopf und das Zisternen-Foto', async ({ page }) => {
        const tank = { type: 'node', id: 102, lat: 40.7128, lon: -74.0060, tags: { emergency: 'water_tank', name: 'Testzisterne' } };
        const photo = { ...PHOTO, id: 'b2c3d4e5f6071829', kind: 'water_tank' };
        const label = 'Löschwasserstelle: Testzisterne';
        await openMap(page, { photosOn: true, element: tank, photo, label });
        const marker = page.locator(`.ofm-marker[aria-label="${label}"]`);
        await marker.focus();
        await page.keyboard.press('Enter');
        const button = page.locator('.ofm-tooltip [data-ofm-photos]');
        await expect(button).toContainText('Fotos in der Nähe (1)');
        await button.click();
        await expect(page.locator('#photo-modal')).toBeVisible();
        await expect(page.locator('#photo-subtitle')).toContainText('Testzisterne');
    });
});

test.describe('Objektfotos an einer Feuerwache ohne Blickrichtung', () => {
    test('Kompass zeigt ersatzweise die Richtung zur Wache und sagt das im Text', async ({ page }) => {
        const station = { type: 'node', id: 103, lat: 40.7128, lon: -74.0060, tags: { amenity: 'fire_station', name: 'Testwache' } };
        // rund 20 m südlich der Wache aufgenommen: Richtung zur Wache = Norden
        const photo = { ...PHOTO, id: 'c3d4e5f607182930', kind: 'fire_station', lat: 40.71262, lon: -74.0060, bearing: undefined };
        const label = 'Feuerwache: Testwache';
        await openMap(page, { photosOn: true, element: station, photo, label });
        await page.locator(`.ofm-marker[aria-label="${label}"]`).focus();
        await page.keyboard.press('Enter');
        await page.locator('.ofm-tooltip [data-ofm-photos]').click();
        const modal = page.locator('#photo-modal');
        await modal.locator('[data-photo-index="0"]').click();
        const compass = modal.getByRole('img', { name: /Richtung vom Aufnahmeort zum Objekt/ });
        await expect(compass).toBeVisible();
        await expect(compass).toContainText('≈ 0°');
        await expect(modal).toContainText('Der Punkt auf der Karte zeigt den Aufnahmeort. Der Kompass zeigt die Richtung vom Aufnahmeort zum Objekt');
        const axe = await new AxeBuilder({ page }).include('#photo-modal').analyze();
        expect(axe.violations.map((v) => v.id)).toEqual([]);
    });
});

test.describe('Foto-Link', () => {
    const north = (m) => 40.7128 + m / 111195;
    const linkTo = (p) => `/?lang=de&photo=${p.kind}.${p.id}#18/${p.lat.toFixed(5)}/${p.lon.toFixed(5)}/voyager`;
    const cases = [
        ['ohne Objektposition: Marker am Aufnahmeort', { ...PHOTO }, 'Testhydrant', 6],
        ['Kamera 50 m entfernt, Objektposition am Hydranten (Codex #425)', { ...PHOTO, lat: north(50), lon: HYDRANT.lon, object: { lat: HYDRANT.lat, lon: HYDRANT.lon } }, 'Testhydrant', 50],
        ['Objekt ohne Marker auf der Karte', { ...PHOTO, lat: north(90), lon: HYDRANT.lon, object: { lat: north(60), lon: HYDRANT.lon } }, 'Fotos in der Nähe', 30]
    ];
    for (const [name, photo, title, meters] of cases) {
        test(name, async ({ page }) => {
            test.setTimeout(45000);
            await openMap(page, { photosOn: false, photo, path: linkTo(photo) });
            const modal = page.locator('#photo-modal');
            await expect(modal).toBeVisible({ timeout: 20000 });
            await expect(modal.getByRole('img', { name: new RegExp(`${title}.*aufgenommen ${meters} m vom Objekt`) })).toBeVisible();
            await expect(page).not.toHaveURL(/photo=/);
        });
    }
});

test.describe('Objektfotos mit Touch', () => {
    test.use({ hasTouch: true });

    test('Tipp auf den Marker zeigt den Knopf, Tipp auf den Knopf öffnet den Dialog', async ({ page }) => {
        await openMap(page, { photosOn: true });
        await page.locator('.ofm-marker[aria-label="Hydrant: Testhydrant"]').tap();
        const button = page.locator('.ofm-tooltip [data-ofm-photos]');
        await expect(button).toBeVisible();
        // iOS schickt vor dem Klick ein mouseover; ändert sich dabei der Inhalt, löst Safari den Klick nicht aus
        const stays = await button.evaluate((b) => {
            b.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
            return b.isConnected;
        });
        expect(stays).toBe(true);
        await button.tap();
        await expect(page.locator('#photo-modal')).toBeVisible();
    });
});
