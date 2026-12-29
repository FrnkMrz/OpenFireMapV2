// Nimmt die Bildschirmfotos für die Hilfe von der Live-Karte auf (Playwright, Chromium) und misst dabei die Lage der
// erklärten Bedienelemente. Aufruf aus dem Repo-Wurzelordner:
//   node help/screenshots.mjs
// Schreibt je Sprache public/help/img/<sprache>-<bild>.jpg (Karte, Menüs, Export, Datenstand, Hydrant, Ortsplan)
// sowie help/shots.json (Hotspot-Positionen in Prozent, Bildgrößen der Ausschnitte). Nach einer Änderung der Oberfläche neu aufnehmen; die Nummern im Bild folgen dann
// von selbst, weil build-help.mjs die Positionen aus shots.json liest.

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { listHelpLanguages } from '../scripts/build-help.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const imgDir = join(root, 'public', 'help', 'img');
mkdirSync(imgDir, { recursive: true });

// Fester Ort: Nürnberger Altstadt, Zoom 17 (Symbole sichtbar), Hintergrund OpenFireMap (Standard in DACHLiLu)
const BASE = process.env.HELP_SHOTS_URL || 'https://openfiremap.org/';
const BASEMAP = 'ofm';
const HASH = `#17/49.45280/11.07700/${BASEMAP}`;
// HELP_SHOTS_LANGS=de,en nimmt nur diese Sprachen auf (zum Probieren; shots.json enthält dann nur sie)
const LANGS = process.env.HELP_SHOTS_LANGS ? process.env.HELP_SHOTS_LANGS.split(',') : listHelpLanguages(root);

// Modus „Fehlende Fotos“ (Seite Objektfotos, nur Deutsch und Englisch): Rollhofen, die einzige Feuerwehr mit Fotos.
// HELP_SHOTS_ONLY=photo-gaps nimmt nur dieses Bild auf und ergänzt help/shots.json, statt alles neu aufzunehmen.
// HELP_SHOTS_ONLY=plan nimmt nur die Bilder des Ortsplans auf (mit HELP_SHOTS_URL=http://localhost:5173/ auch vor dem Veröffentlichen).
const PHOTO_GAPS_HASH = '#17/49.54220/11.33720/ofm';
const PHOTO_GAPS_LANGS = ['de', 'en'];
const ONLY = process.env.HELP_SHOTS_ONLY || '';
if (ONLY && !['photo-gaps', 'plan'].includes(ONLY)) throw new Error(`HELP_SHOTS_ONLY=${ONLY} unbekannt (nur photo-gaps oder plan)`);

// Ankerpunkt eines Hotspots relativ zum Element: below = unter der Mitte, right = rechts innen, left = links oben
function anchor(box, where) {
  switch (where) {
    case 'below': return { x: box.x + box.width / 2, y: box.y + box.height + 14 };
    case 'right': return { x: box.x + box.width - 22, y: box.y + box.height / 2 };
    case 'outright': return { x: box.x + box.width + 16, y: box.y + box.height / 2 };
    case 'topleft': return { x: box.x + 4, y: box.y + 4 };
    case 'left': return { x: box.x - 16, y: box.y + box.height / 2 };
    default: return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }
}

async function measure(page, spots, viewport, clip = { x: 0, y: 0, ...viewport }) {
  const out = {};
  for (const [id, { selector, where, pick }] of Object.entries(spots)) {
    const el = pick ? await pick(page, viewport) : page.locator(selector).first();
    const box = el ? await el.boundingBox() : null;
    if (!box) throw new Error(`Hotspot ${id}: ${selector || 'pick'} nicht gefunden`);
    const p = anchor(box, where);
    out[id] = { x: +(100 * (p.x - clip.x) / clip.width).toFixed(2), y: +(100 * (p.y - clip.y) / clip.height).toFixed(2) };
  }
  return out;
}

// Ein gut sichtbarer Hydrant nahe einer festen Stelle (Mitte oben), damit der Hotspot nicht am Rand klebt
async function pickMarker(page, viewport) {
  const markers = page.locator('.ofm-marker');
  const n = await markers.count();
  let best = null, bestD = Infinity;
  for (let i = 0; i < n; i++) {
    const box = await markers.nth(i).boundingBox();
    if (!box) continue;
    const d = Math.hypot(box.x - viewport.width * 0.57, box.y - viewport.height * 0.36);
    if (d < bestD) { bestD = d; best = markers.nth(i); }
  }
  return best;
}

async function settle(page) {
  await page.waitForFunction(() => document.querySelectorAll('.ofm-marker').length > 30, null, { timeout: 60000 });
  // Karte (MapLibre, seit #391 ohne Leaflet): warten, bis alle Kacheln gezeichnet sind
  await page.waitForFunction(() => {
    const gl = window.State?.map?.getNativeMap?.();
    return !!gl && gl.loaded() && gl.areTilesLoaded();
  }, null, { timeout: 60000, polling: 250 });
  await waitForDataStatus(page);
  await page.waitForTimeout(3000);
}

// Datenstand fertig: Laden und Live-Aktualisierung („Sync…“ in jeder Sprache)
// zeigt data-status.js blau an, fertige Zustände grün. Overpass braucht
// manchmal über eine Minute, darum lange Frist und Warnung statt Abbruch.
async function waitForDataStatus(page) {
  const done = await page.waitForFunction(() => {
    const el = document.getElementById('data-status');
    return el && el.textContent.trim() && !el.className.includes('text-blue-400');
  }, null, { timeout: 120000, polling: 500 }).then(() => true, () => false);
  if (!done) console.warn(`  Datenstand noch nicht fertig: ${await page.locator('#data-status').textContent().catch(() => '?')}`);
}


// Ausschnitt um ein Element mit Rand, auf das Fenster begrenzt
async function clipAround(page, selector, viewport, pad = { top: 24, right: 24, bottom: 24, left: 24 }) {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`${selector} nicht sichtbar`);
  const x = Math.max(0, Math.floor(box.x - pad.left));
  const y = Math.max(0, Math.floor(box.y - pad.top));
  const right = Math.min(viewport.width, Math.ceil(box.x + box.width + pad.right));
  const bottom = Math.min(viewport.height, Math.ceil(box.y + box.height + pad.bottom));
  return { x, y, width: right - x, height: bottom - y };
}

async function shot(page, name, lang, clip) {
  const path = join(imgDir, `${lang}-${name}.jpg`);
  await page.screenshot({ path, type: 'jpeg', quality: 78, ...(clip ? { clip } : {}) });
  return clip ? { w: clip.width, h: clip.height } : null;
}

const exportSpots = {
  format: { selector: '#fmt-free', where: 'left' },
  select: { selector: '#select-btn', where: 'left' },
  view: { selector: '#select-view-btn', where: 'left' },
  png: { selector: '#png-btn', where: 'left' },
  gpx: { selector: '#gpx-btn', where: 'left' },
  relay: { selector: '#export-open-relay', where: 'left' }
};

// Dialog „Plan erstellen“ (nach PNG/PDF): Zoom, Grundkarte und Gestaltung stehen seit dem Aufräumen des Export-Menüs dort
const titleSpots = {
  zoom: { selector: '#zoom-15', where: 'left' },
  color: { selector: '#color-color', where: 'left' },
  layout: { selector: '#layout-plan', where: 'left' }
};

const DESKTOP = { width: 1440, height: 900 };
// Das Export-Menü ist höher als 900 px (seit dem Schalter „Gestaltung“): für sein Bild ein höheres Fenster, sonst fehlt CSV
const DESKTOP_EXPORT = { width: 1440, height: 1000 };
const MOBILE = { width: 390, height: 844 };

const desktopSpots = {
  search: { selector: '#desktop-controls input', where: 'below' },
  locate: { selector: '#locate-btn', where: 'below' },
  layers: { selector: '#layer-btn-trigger', where: 'below' },
  export: { selector: '#export-btn-trigger', where: 'below' },
  share: { selector: '#desktop-controls [data-i18n-aria-label="share_map"]', where: 'below' },
  marker: { pick: pickMarker, where: 'outright' },
  status: { selector: '#desktop-status-dock', where: 'topleft' },
  legal: { selector: '#btn-legal-trigger', where: 'outright' }
};
const mobileSpots = {
  menu: { selector: '#mobile-burger-btn', where: 'below' },
  status: { selector: '#status-box', where: 'below' },
  layers: { selector: '#mobile-open-layers', where: 'right' },
  share: { selector: '#mobile-open-share', where: 'right' },
  search: { selector: '#mobile-open-search', where: 'right' },
  legal: { selector: '#mobile-open-legal', where: 'right' },
  locate: { selector: '#mobile-locate-btn', where: 'outright' }
};

// Marker eines Zustands möglichst nahe der Bildmitte
function pickGapMarker(cls) {
  return async (page, viewport) => {
    const markers = page.locator(`.ofm-marker.${cls}`);
    const n = await markers.count();
    let best = null, bestD = Infinity;
    for (let i = 0; i < n; i++) {
      const box = await markers.nth(i).boundingBox();
      if (!box || box.x < 40 || box.y < 120 || box.x > viewport.width - 80 || box.y > viewport.height - 160) continue;
      const d = Math.hypot(box.x - viewport.width * 0.5, box.y - viewport.height * 0.45);
      if (d < bestD) { bestD = d; best = markers.nth(i); }
    }
    return best;
  };
}

const photoGapsSpots = {
  counter: { selector: '#photo-gap-counter', where: 'left' },
  missing: { pick: pickGapMarker('ofm-gap-missing'), where: 'outright' },
  present: { pick: pickGapMarker('ofm-gap-present'), where: 'outright' }
};

async function photoGapsShot(browser, lang) {
  const ctx = await browser.newContext({ viewport: DESKTOP, locale: lang, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => {
    localStorage.setItem('ofm_photos', '1');
    localStorage.setItem('ofm_photo_gaps', '1');
  });
  const page = await ctx.newPage();
  await page.goto(`${BASE}?lang=${lang}${PHOTO_GAPS_HASH}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await settle(page);
  // Zähler zeigt ein Ergebnis („… 2 von 24“), Marker tragen ihren Zustand
  await page.waitForFunction(() => /\d+\D+\d+/.test(document.getElementById('photo-gap-summary')?.textContent || '')
    && document.querySelector('.ofm-gap-missing') && document.querySelector('.ofm-gap-present'), null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  await shot(page, 'photo-gaps', lang);
  const spots = await measure(page, photoGapsSpots, DESKTOP);
  await ctx.close();
  return spots;
}

const result = {};
// Software-WebGL für die Vektor-Grundkarte im Headless-Browser
/** Bilder des Ortsplans: fertiges Blatt, ausgewählte Legende, Schalter samt QR-Code, Vorlage „Leiste rechts“. */
async function planShots(browser) {
  const plan = await browser.newContext({ viewport: DESKTOP, locale: 'de', deviceScaleFactor: 1 });
  const pp = await plan.newPage();
  await pp.goto(`${BASE}ortsplan/#c=49.55880,11.33900&p=a3l&m=4000&ort=Schnaittach`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  const ready = async () => {
    await pp.waitForTimeout(600);
    await pp.waitForFunction(() => window.__ortsplanReady === true && document.getElementById('busy').hidden, null, { timeout: 60000 });
    // Zusatzdaten (Wege, Bahnübergänge, Höhen) kommen nach der Grundkarte: warten, bis sie in der Legende stehen
    await pp.waitForFunction(() => window.__ortsplan.data().limits.length > 0, null, { timeout: 60000 });
    await pp.waitForTimeout(400);
  };
  const shot = (name) => pp.screenshot({ path: join(imgDir, `de-${name}.jpg`), type: 'jpeg', quality: 74 });
  await ready();
  await shot('plan-1');
  await pp.click('[data-name="legend"]');
  await pp.waitForTimeout(300);
  await shot('plan-2');
  await pp.keyboard.press('Escape');
  await pp.locator('#h-parts').evaluate((el) => { const p = document.getElementById('panel'); p.scrollTop += el.getBoundingClientRect().top - p.getBoundingClientRect().top - 24; });
  await pp.click('[data-name="qr"]');
  await pp.waitForTimeout(300);
  await shot('plan-3');
  await pp.keyboard.press('Escape');
  await pp.locator('#panel').evaluate((el) => { el.scrollTop = 0; });
  await pp.getByRole('button', { name: 'Leiste rechts' }).click();
  await ready();
  await shot('plan-sheet');
  await plan.close();
  for (const lang of LANGS.filter((l) => l !== 'de')) {
    for (const name of ['plan-1', 'plan-2', 'plan-3', 'plan-sheet']) copyFileSync(join(imgDir, `de-${name}.jpg`), join(imgDir, `${lang}-${name}.jpg`));
  }
}

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  if (ONLY === 'plan') {
    await planShots(browser);
    console.log('Ortsplan-Bilder geschrieben nach', imgDir);
    await browser.close();
    process.exit(0);
  }
  for (const lang of ONLY ? [] : LANGS) {
    const url = `${BASE}?lang=${lang}${HASH}`;
    result[lang] = {};

    const desk = await browser.newContext({ viewport: DESKTOP, locale: lang, deviceScaleFactor: 1 });
    const d = await desk.newPage();
    await d.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await settle(d);
    await d.screenshot({ path: join(imgDir, `${lang}-desktop.jpg`), type: 'jpeg', quality: 74 });
    result[lang].desktop = await measure(d, desktopSpots, DESKTOP);

    // Kartenebenen-Menü
    await d.click('#layer-btn-trigger');
    await d.waitForTimeout(600);
    result[lang].sizes = {};
    result[lang].sizes.layers = await shot(d, 'layers', lang, await clipAround(d, '#layer-menu', DESKTOP, { top: 90, right: 40, bottom: 30, left: 30 }));
    await d.keyboard.press('Escape');
    await d.waitForTimeout(300);

    // Export-Menü mit Nummern
    await d.setViewportSize(DESKTOP_EXPORT);
    await d.waitForTimeout(800);
    await d.click('#export-btn-trigger');
    await d.waitForTimeout(600);
    const exportClip = await clipAround(d, '#export-menu', DESKTOP_EXPORT, { top: 30, right: 30, bottom: 30, left: 50 });
    result[lang].sizes.export = await shot(d, 'export', lang, exportClip);
    result[lang].export = await measure(d, exportSpots, DESKTOP_EXPORT, exportClip);
    await d.setViewportSize(DESKTOP);
    await d.waitForTimeout(600);

    // Titel-Dialog (Ortsname kommt von Nominatim)
    await d.click('#png-btn');
    await d.waitForTimeout(3500);
    const titleClip = await clipAround(d, '#export-title-modal', DESKTOP, { top: 40, right: 40, bottom: 40, left: 40 });
    result[lang].sizes.title = await shot(d, 'title', lang, titleClip);
    result[lang].title = await measure(d, titleSpots, DESKTOP, titleClip);
    await d.keyboard.press('Escape');
    await d.waitForTimeout(400);

    // Datenstand-Popover: erst warten, bis die Live-Aktualisierung durch ist
    await waitForDataStatus(d);
    await d.waitForTimeout(2000);
    await d.click('#data-info-btn');
    await d.waitForTimeout(700);
    result[lang].sizes.data = await shot(d, 'data', lang, await clipAround(d, '#data-info-popover', DESKTOP, { top: 30, right: 30, bottom: 30, left: 30 }));
    await d.keyboard.press('Escape');

    // Hydrant mit Details und 100-m-Kreis (Zoom 18)
    await d.goto(`${BASE}?lang=${lang}#18/49.45280/11.07700/${BASEMAP}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await settle(d);
    const m18 = await pickMarker(d, DESKTOP);
    await m18.click();
    await d.waitForTimeout(800);
    await m18.hover(); // Details-Tooltip öffnet ab Zoom 18 beim Darüberfahren
    await d.waitForTimeout(900);
    const mb = await m18.boundingBox();
    const mclip = { x: Math.max(0, Math.round(mb.x - 360)), y: Math.max(0, Math.round(mb.y - 230)), width: 760, height: 470 };
    result[lang].sizes.marker = await shot(d, 'marker', lang, mclip);
    await desk.close();

    const mob = await browser.newContext({ viewport: MOBILE, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: lang });
    const m = await mob.newPage();
    await m.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await settle(m);
    await m.screenshot({ path: join(imgDir, `${lang}-mobile.jpg`), type: 'jpeg', quality: 70 });
    await m.click('#mobile-burger-btn');
    await m.waitForTimeout(800);
    await m.screenshot({ path: join(imgDir, `${lang}-mobile-menu.jpg`), type: 'jpeg', quality: 70 });
    result[lang].mobile = await measure(m, mobileSpots, MOBILE);
    await m.click('#mobile-open-layers');
    await m.waitForTimeout(700);
    await m.screenshot({ path: join(imgDir, `${lang}-mobile-layers.jpg`), type: 'jpeg', quality: 70 });
    await mob.close();
  }

  for (const lang of PHOTO_GAPS_LANGS.filter((l) => LANGS.includes(l))) {
    (result[lang] ??= {})['photo-gaps'] = await photoGapsShot(browser, lang);
  }
  if (ONLY) {
    // Nur das eine Bild: Lagen in die vorhandene shots.json einsetzen, alles andere bleibt
    const file = join(root, 'help', 'shots.json');
    const old = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
    for (const [lang, sets] of Object.entries(result)) old[lang] = { ...(old[lang] || {}), ...sets };
    writeFileSync(file, JSON.stringify(old, null, 2) + '\n');
    console.log('Bild photo-gaps geschrieben nach', imgDir);
    await browser.close();
    process.exit(0);
  }

  // Ortsplan (Oberfläche nur Deutsch): einmal aufnehmen, für jede Sprache ablegen.
  await planShots(browser);
} finally {
  await browser.close();
}

// Teillauf (HELP_SHOTS_LANGS): Lagen der übrigen Sprachen aus der vorhandenen Datei behalten
const shotsFile = join(root, 'help', 'shots.json');
const kept = process.env.HELP_SHOTS_LANGS && existsSync(shotsFile) ? JSON.parse(readFileSync(shotsFile, 'utf8')) : {};
writeFileSync(shotsFile, JSON.stringify({ ...kept, taken: new Date().toISOString().slice(0, 10), ...result }, null, 2) + '\n');
console.log('Bilder geschrieben nach', imgDir);
