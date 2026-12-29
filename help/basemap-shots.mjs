// Kartenausschnitte der OpenFireMap-Grundkarte für die Hilfe-Seite „Die OpenFireMap-Karte“ (help/content/*/basemap.md),
// je Ort hell (Ebene ofm) und dunkel (ofm_night). Aufruf aus dem Repo-Wurzelordner:
//   npm run help:basemap-shots [-- ort ...]
// Schreibt public/help/img/en-basemap-<ort>-<day|night>.jpg. Die Bilder hängen nicht von der Sprache ab (Kartenbeschriftung
// kommt aus OSM), darum nur die englische Fassung: build-help.mjs nimmt sie für jede Sprache ohne eigenes Bild.
// Feuerwehr-Symbole, Gemeindegrenzen und Bedienelemente sind ausgeblendet, damit nur die Grundkarte zu sehen ist.
// Nach einer Stiländerung neu aufnehmen (nach dem Deploy, die Aufnahme nutzt die Live-Karte).

import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const imgDir = join(root, 'public', 'help', 'img');
mkdirSync(imgDir, { recursive: true });

const BASE = process.env.HELP_SHOTS_URL || 'https://openfiremap.org/';
const VIEWPORT = { width: 880, height: 520 };

// Orte: Zoom/Breite/Länge, bewusst bekannte öffentliche Stellen
export const PLACES = {
  overview: '14/49.45000/11.08300', // Nürnberg: Straßenklassen, Bahn, Flächen
  town: '18/49.45380/11.07650', // Nürnberger Altstadt: Hausnummern, Einbahnstraßen, Gebäude
  crossing: '19/49.49858/11.25125', // Fußweg unter der B 14: Unterführung
  water: '15/49.51200/11.27500', // Pegnitz bei Lauf: Fluss, Bäche, Gräben
  level: '17/51.52474/7.39293', // Dortmund-Rahm: Vollschranke, Halbschranke mit Lichtzeichen
  limits: '17/52.52150/13.36300', // Berlin-Moabit: Durchfahrtshöhen, "? m", Gewicht an Brücke und Straße
};

const pick = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const names = Object.keys(PLACES).filter((n) => !pick.length || pick.includes(n));
  for (const [variant, layer] of [['day', 'ofm'], ['night', 'ofm_night']]) {
    await Promise.all(names.map(async (name) => {
      const ctx = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1.5, serviceWorkers: 'block', locale: 'de-DE' });
      const page = await ctx.newPage();
      await page.goto(`${BASE}#${PLACES[name]}/${layer}`);
      // Die Zusatzdatei (Wege, Bahnübergänge, Schilder) kommt nach der Grundkarte
      await page.waitForFunction(() => window.State?.map?.getNativeMap?.()?.getSource('ofm-ways'), null, { timeout: 60000 });
      await page.waitForTimeout(6000);
      await page.waitForFunction(() => { const gl = window.State.map.getNativeMap(); return gl.loaded() && gl.areTilesLoaded(); }, null, { timeout: 60000, polling: 250 });
      await page.evaluate(() => {
        const gl = window.State.map.getNativeMap();
        const own = (l) => { const s = l.source && gl.getSource(l.source); return s?.type === 'geojson'; }; // Feuerwehr-Punkte, Grenzen
        for (const l of gl.getStyle().layers.filter(own)) gl.setLayoutProperty(l.id, 'visibility', 'none');
      });
      await page.addStyleTag({
        content: 'body > *:not(main), main > *:not(#map), .maplibregl-control-container, .maplibregl-marker, .maplibregl-popup { visibility: hidden !important; }',
      });
      await page.waitForTimeout(1000);
      const path = join(imgDir, `en-basemap-${name}-${variant}.jpg`);
      await page.screenshot({ path, type: 'jpeg', quality: 72 });
      console.log(path.replace(`${root}/`, ''));
      await ctx.close();
    }));
  }
} finally {
  await browser.close();
}
