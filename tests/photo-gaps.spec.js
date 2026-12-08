import { readFile } from 'node:fs/promises';
import { test, expect } from './helpers/fixtures.mjs';
import AxeBuilder from '@axe-core/playwright';
import { auditContrast } from './helpers/contrast.mjs';
import { cellKey, cellOf } from '../src/js/photos/vendor/core/geo.js';

// Modus „Fehlende Fotos zeigen“: Marker-Zustände, Zähler, Hinweise.
// Overpass liefert Objekte in New York (außerhalb von DACHLiLu und Europa), Registry, Manifest und Zellindizes
// werden nachgebildet (kein echter Abruf).
//  - H1: Foto 6 m entfernt → vorhanden
//  - H2: 100 m östlich, kein Foto → fehlt
//  - H3: 190 m südlich, seine Zelle meldet Fotos, der Zellindex schlägt fehl → unbekannt (nie „fehlt“)
//  - Defi: kein Foto → fehlt

const node = (id, lat, lon, tags) => ({ type: 'node', id, lat, lon, tags });
const H1 = node(201, 40.7128, -74.006, { emergency: 'fire_hydrant', name: 'H1' });
const H2 = node(202, 40.7128, -74.0048, { emergency: 'fire_hydrant', name: 'H2' });
const H3 = node(203, 40.7111, -74.006, { emergency: 'fire_hydrant', name: 'H3' });
const DEFIB = node(204, 40.7124, -74.0054, { emergency: 'defibrillator' });
const PHOTO = { id: 'b1b2c3d4e5f60718', kind: 'fire_hydrant', lat: 40.71285, lon: -74.00602, w: 640, h: 480, date: '2026-12-06' };
const BASE = 'https://ff-test.github.io/fotos/';
const PHOTO_CELL = cellKey(cellOf(PHOTO.lat, PHOTO.lon, 18));
const FAILED_CELL = cellKey(cellOf(H3.lat, H3.lon, 18));
if (FAILED_CELL === PHOTO_CELL) throw new Error('Testdaten: H3 muss in einer anderen Zelle liegen als das Foto');

async function openMap(page, { photosOn = true, gapsOn = true, zoom = 18, registryBbox = [-74.1, 40.6, -73.9, 40.8] } = {}) {
    const requests = [];
    await page.route('**/api/interpreter', (route) => route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ elements: [H1, H2, H3, DEFIB] })
    }));
    await page.route('https://*.github.io/**', (route) => {
        const url = route.request().url();
        requests.push(url);
        const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
        if (url.endsWith('/registry/publishers.json')) {
            return json({ format: 'open-object-photos-registry/1', publishers: [{ name: 'FF Test', url: BASE, bbox: registryBbox }] });
        }
        if (url === `${BASE}manifest.json`) {
            return json({
                format: 'open-object-photos/1', publisher: 'FF Test', contact: 'test@example.org', license: 'CC0-1.0', zoom: 18,
                bbox: [-74.007, 40.711, -74.0059, 40.7129], updated: '2026-12-07T00:00:00Z',
                cells: { [PHOTO_CELL]: { fire_hydrant: 1 }, [FAILED_CELL]: { fire_hydrant: 1 } }
            });
        }
        if (url === `${BASE}z18/${PHOTO_CELL}/index.json`) return json({ cell: PHOTO_CELL, photos: [PHOTO] });
        if (url === `${BASE}z18/${FAILED_CELL}/index.json`) return json({}, 500);
        return route.fulfill({ status: 404, body: '' });
    });
    await page.route('**/nominatim.openstreetmap.org/**', (route) => route.fulfill({ json: {} }));
    await page.addInitScript(({ photosOn, gapsOn }) => {
        if (photosOn) localStorage.setItem('ofm_photos', '1');
        if (gapsOn) localStorage.setItem('ofm_photo_gaps', '1');
    }, { photosOn, gapsOn });
    await page.goto(`/?lang=de#${zoom}/40.7124/-74.0054/voyager`);
    await page.waitForFunction(() => window.State && window.State.map);
    return requests;
}

const marker = (page, name) => page.locator(`.leaflet-marker-icon[aria-label^="Hydrant: ${name}"]`);

test.describe('Fehlende Fotos', () => {
    test('Schalter nur mit Objektfotos sichtbar; aus: keine Zellindizes, kein Zähler', async ({ page }) => {
        const requests = await openMap(page, { photosOn: false, gapsOn: false });
        await expect(marker(page, 'H1')).toHaveCount(1, { timeout: 7000 });
        await expect(page.locator('#photo-gaps-setting')).toHaveAttribute('hidden', '');
        await page.evaluate(() => document.getElementById('btn-photos').click());
        await expect(page.locator('#photo-gaps-setting')).not.toHaveAttribute('hidden');
        await expect(page.locator('#btn-photo-gaps')).toHaveAttribute('aria-pressed', 'false');
        await expect.poll(() => requests.some((u) => u.endsWith('manifest.json'))).toBe(true);
        await page.waitForTimeout(800);
        expect(requests.filter((u) => u.includes('/z18/'))).toEqual([]);
        await expect(page.locator('#photo-gap-counter')).toBeHidden();
        await expect(page.locator('.ofm-gap-missing, .ofm-gap-present')).toHaveCount(0);
    });

    test('Zustände an den Markern, Zähler, Fehler einer Zelle ergibt kein „fehlt“, Ausschalten räumt auf', async ({ page }) => {
        await openMap(page);
        const counter = page.locator('#photo-gap-counter');
        await expect(page.locator('#photo-gap-summary')).toHaveText('Fehlende Fotos: 2 von 4 · 1 nicht prüfbar', { timeout: 10000 });

        await expect(marker(page, 'H1')).toHaveClass(/ofm-gap-present/);
        await expect(marker(page, 'H1')).toHaveAttribute('aria-label', 'Hydrant: H1, Foto vorhanden');
        await expect(marker(page, 'H2')).toHaveClass(/ofm-gap-missing/);
        await expect(marker(page, 'H2')).toHaveAttribute('aria-label', 'Hydrant: H2, Foto fehlt');
        await expect(marker(page, 'H3')).not.toHaveClass(/ofm-gap-/);
        await expect(marker(page, 'H3')).toHaveAttribute('aria-label', 'Hydrant: H3');
        await expect(page.locator('.ofm-gap-missing')).toHaveCount(2);

        // Nach Art aufklappen
        const expand = page.locator('#photo-gap-expand');
        await expect(expand).toHaveAttribute('aria-expanded', 'false');
        await expand.click();
        await expect(expand).toHaveAttribute('aria-expanded', 'true');
        await expect(page.locator('#photo-gap-details li')).toHaveText(['Hydranten: 1 von 3', 'Defibrillatoren: 1 von 1']);
        const axe = await new AxeBuilder({ page }).include('#photo-gap-counter').analyze();
        expect(axe.violations.map((v) => v.id)).toEqual([]);

        // Ausschalten: Marker wie vorher, Zähler weg
        await page.evaluate(() => document.getElementById('btn-photo-gaps').click());
        await expect(page.locator('#btn-photo-gaps')).toHaveAttribute('aria-pressed', 'false');
        await expect(counter).toBeHidden();
        await expect(page.locator('.ofm-gap-missing, .ofm-gap-present')).toHaveCount(0);
        await expect(marker(page, 'H2')).toHaveAttribute('aria-label', 'Hydrant: H2');
        expect(await page.evaluate(() => localStorage.getItem('ofm_photo_gaps'))).toBe('0');
    });

    test('unter Zoom 15: Hinweis statt Prüfung', async ({ page }) => {
        const requests = await openMap(page, { zoom: 14 });
        await expect(page.locator('#photo-gap-summary')).toHaveText('Fehlende Fotos: ab Zoom 15 prüfbar, bitte näher heranzoomen');
        await page.waitForTimeout(800);
        expect(requests.filter((u) => u.includes('/z18/'))).toEqual([]);
    });

    test('Gebiet ohne Fotoverzeichnis: Hinweis, kein Marker als „fehlt“', async ({ page }) => {
        await openMap(page, { registryBbox: [11, 49, 12, 50] });
        await expect(marker(page, 'H2')).toHaveCount(1, { timeout: 7000 });
        await expect(page.locator('#photo-gap-summary')).toHaveText('Hier sammelt noch keine Feuerwehr Objektfotos');
        await expect(page.locator('.ofm-gap-missing, .ofm-gap-present')).toHaveCount(0);
    });

    test('Kontraste: Zähler aufgeklappt und Schalter im Ebenenmenü, heller und dunkler Untergrund', async ({ page }) => {
        await openMap(page);
        await expect(page.locator('#photo-gap-summary')).toHaveText(/Fehlende Fotos: 2 von 4/, { timeout: 10000 });
        await page.locator('#photo-gap-expand').click();
        await page.locator('#layer-btn-trigger').click();
        await expect(page.locator('#btn-photo-gaps')).toBeVisible();
        for (const backdrop of ['#ffffff', '#000000']) {
            for (const root of ['#photo-gap-counter', '#photo-gaps-setting']) {
                const findings = await auditContrast(page, backdrop, { root });
                expect(findings, `${root}, Untergrund ${backdrop}`).toEqual([]);
            }
        }
    });

    // --- Schritt 4: GPX/CSV ---------------------------------------------------------------------

    async function exportFile(page, format, { onlyMissing } = {}) {
        await page.locator('#export-btn-trigger').click();
        await page.locator(`#${format}-btn`).click();
        const box = page.locator('#export-only-missing');
        await expect(page.locator('#export-only-missing-row')).toBeVisible();
        await expect(box).toBeChecked();
        if (onlyMissing === false) await box.uncheck();
        await page.locator('#export-confirm-title').fill('Test');
        const download = page.waitForEvent('download');
        await page.locator('#export-confirm-ok').click();
        return readFile(await (await download).path(), 'utf8');
    }

    test('GPX „Nur Objekte ohne Foto“: nur sicher fehlende, mit Fotostand und OSM-Link; nicht prüfbare gezählt', async ({ page }) => {
        await openMap(page);
        await expect(page.locator('#photo-gap-summary')).toHaveText(/2 von 4/, { timeout: 10000 });
        const gpx = await exportFile(page, 'gpx');
        // Die Attrappe liefert Ausschnitt und Pufferring mit denselben Objekten: Namen einmal zählen
        const names = [...new Set([...gpx.matchAll(/<name>([^<]*)<\/name>/g)].map((m) => m[1]).slice(1))];
        expect(names.sort()).toEqual(['Defibrillator (AED)', 'H2']);
        expect(gpx).toContain('Foto fehlt\nhttps://www.openstreetmap.org/node/202');
        expect(gpx).not.toContain('H1');
        expect(gpx).not.toContain('H3');
        await expect(page.locator('#notification-box')).toContainText('nicht prüfbar');
    });

    test('CSV ohne Haken: alle Objekte mit Spalte Foto_Status', async ({ page }) => {
        await openMap(page);
        await expect(page.locator('#photo-gap-summary')).toHaveText(/2 von 4/, { timeout: 10000 });
        const csv = await exportFile(page, 'csv', { onlyMissing: false });
        const rows = csv.replace(/^\uFEFF/, '').split('\r\n').map((r) => r.split(';').map((c) => c.replace(/^"|"$/g, '')));
        const header = rows[0];
        const col = header.indexOf('Foto_Status');
        expect(col).toBe(header.indexOf('OSM_URL') + 1);
        const byId = Object.fromEntries(rows.slice(1).map((r) => [r[header.indexOf('OSM_ID')], r[col]]));
        expect(byId).toEqual({ 'node/201': 'vorhanden', 'node/202': 'fehlt', 'node/203': 'nicht prüfbar', 'node/204': 'fehlt' });
    });

    test('Haken nur bei GPX/CSV im Modus ab Zoom 15; ohne Modus bleibt die CSV wie bisher', async ({ page }) => {
        await openMap(page, { gapsOn: false });
        await expect(marker(page, 'H1')).toHaveCount(1, { timeout: 7000 });
        await page.locator('#export-btn-trigger').click();
        await page.locator('#csv-btn').click();
        await expect(page.locator('#export-only-missing-row')).toBeHidden();
        await page.locator('#export-confirm-title').fill('Test');
        const download = page.waitForEvent('download');
        await page.locator('#export-confirm-ok').click();
        const csv = await readFile(await (await download).path(), 'utf8');
        expect(csv).not.toContain('Foto_Status');
        expect(new Set(csv.split('\r\n')).size).toBe(5); // Kopf plus vier Objekte (Attrappe doppelt, s. o.)

        // Modus an: bei PNG kein Haken, unter Zoom 15 auch bei CSV nicht
        // Nach dem Export steht das Export-Menü wieder offen (bisheriges Verhalten)
        await expect(page.locator('#export-menu')).toBeVisible();
        await page.evaluate(() => document.getElementById('btn-photo-gaps').click());
        await page.locator('#png-btn').click();
        await expect(page.locator('#export-only-missing-row')).toBeHidden();
        await page.locator('#export-confirm-cancel').click();
        await page.evaluate(() => window.State.map.setZoom(14, { animate: false }));
        await page.evaluate(() => document.getElementById('csv-btn').click());
        await expect(page.locator('#export-only-missing-row')).toBeHidden();
    });

    test('Kontraste: Haken im Titel-Dialog', async ({ page }) => {
        await openMap(page);
        await expect(page.locator('#photo-gap-summary')).toHaveText(/2 von 4/, { timeout: 10000 });
        await page.locator('#export-btn-trigger').click();
        await page.locator('#gpx-btn').click();
        await expect(page.locator('#export-only-missing-row')).toBeVisible();
        for (const backdrop of ['#ffffff', '#000000']) {
            const findings = await auditContrast(page, backdrop, { root: '#export-title-modal' });
            expect(findings, `Untergrund ${backdrop}`).toEqual([]);
        }
        const axe = await new AxeBuilder({ page }).include('#export-title-modal').analyze();
        expect(axe.violations.map((v) => v.id)).toEqual([]);
    });
});
