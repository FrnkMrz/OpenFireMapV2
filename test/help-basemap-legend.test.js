import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Marked } from 'marked';
import { LEGEND_ITEMS, evalAtZoom, legendSwatch, renderLegend } from '../scripts/help-basemap-legend.mjs';
import { buildFireStyle, COLORS, NIGHT_COLORS } from '../src/js/basemap-style.js';
import { renderArticle } from '../scripts/build-help.mjs';

// Legende der Hilfe-Seite „Die OpenFireMap-Karte“: Muster kommen aus dem Kartenstil, nicht von Hand.

const root = resolve(__dirname, '..');
const marked = new Marked({ gfm: true });
const inline = (t) => marked.parseInline(t);
const day = buildFireStyle({ pmtilesUrl: 't', glyphsUrl: 't' });
const night = buildFireStyle({ pmtilesUrl: 't', glyphsUrl: 't', night: true });
const legendKeys = (lang) => {
  const md = readFileSync(resolve(root, `help/content/${lang}/basemap.md`), 'utf8');
  return [...md.matchAll(/^:::legend[^\n]*\n([\s\S]*?)^:::\s*$/gm)]
    .flatMap((m) => m[1].split('\n').filter((l) => l.trim()).map((l) => l.split('|')[0].trim()));
};

describe('Hilfe: Legende der Grundkarte', () => {
  it('jeder Schlüssel lässt sich hell und dunkel zeichnen (Ebenen gibt es im Stil)', () => {
    for (const key of Object.keys(LEGEND_ITEMS)) {
      expect(() => legendSwatch(key, false, day), key).not.toThrow();
      expect(() => legendSwatch(key, true, night), key).not.toThrow();
    }
  });

  it('Farben kommen aus dem Stil, je Fassung die eigene', () => {
    const river = (n, s) => legendSwatch('river', n, s);
    expect(river(false, day)).toContain(COLORS.waterLineMajor);
    expect(river(true, night)).toContain(NIGHT_COLORS.waterLineMajor);
    expect(legendSwatch('hospital', false, day)).toContain(COLORS.hospitalLine);
    expect(legendSwatch('forest', true, night)).toContain(NIGHT_COLORS.forest);
    // Untergrund des Musters = Grundfarbe der Karte
    expect(river(true, night)).toContain(`fill="${NIGHT_COLORS.earth}"`);
  });

  it('Breiten folgen dem Stil: Fluss breiter als Bach, Bach breiter als Graben, Graben gestrichelt', () => {
    const w = (key) => Number(legendSwatch(key, false, day).match(/<line[^>]*stroke-width="([\d.]+)"/)[1]);
    expect(w('river')).toBeGreaterThan(w('stream'));
    expect(w('stream')).toBeGreaterThan(w('ditch'));
    expect(legendSwatch('ditch', false, day)).toContain('stroke-dasharray');
    expect(w('highway')).toBeGreaterThan(w('service'));
  });

  it('Unterführung zeigt zwei Tunnelwände', () => {
    const svg = legendSwatch('underpass', false, day);
    expect(svg.match(new RegExp(`stroke="${COLORS.tunnelWall}"`, 'g'))).toHaveLength(2);
  });

  it('keine Inline-Stile oder Skripte (CSP der Hilfe)', () => {
    for (const key of Object.keys(LEGEND_ITEMS)) {
      for (const svg of [legendSwatch(key, false, day), legendSwatch(key, true, night)]) {
        expect(svg, key).not.toMatch(/\sstyle=|<style|<script|\son[a-z]+=/i);
      }
    }
  });

  it('wertet interpolate-Ausdrücke wie MapLibre aus', () => {
    const lin = ['interpolate', ['linear'], ['zoom'], 10, 1, 20, 3];
    expect(evalAtZoom(lin, 5)).toBe(1);
    expect(evalAtZoom(lin, 15)).toBe(2);
    expect(evalAtZoom(lin, 25)).toBe(3);
    const exp = ['interpolate', ['exponential', 2], ['zoom'], 0, 0, 2, 3];
    expect(evalAtZoom(exp, 1)).toBeCloseTo(1); // (2^1-1)/(2^2-1) = 1/3 von 3
    expect(evalAtZoom('#fff', 3)).toBe('#fff');
  });

  it('Deutsch und Englisch nutzen dieselben Schlüssel, alle bekannt', () => {
    const de = legendKeys('de');
    expect(de.length).toBeGreaterThan(30);
    expect(legendKeys('en')).toEqual(de);
    for (const key of de) expect(LEGEND_ITEMS, key).toHaveProperty(key);
  });

  it('bricht bei unbekanntem Schlüssel oder falscher Kopfzeile ab', () => {
    expect(() => renderLegend('A | B | C', 'gibtsnicht | x', inline)).toThrow(/unbekannter Legendenschlüssel/);
    expect(() => renderLegend('A | B', 'river | x', inline)).toThrow(/Kopfzeile/);
    expect(() => renderLegend('A | B | C', 'river ohne Strich', inline)).toThrow(/Form/);
  });

  it('erzeugt eine Tabelle mit Kopfzeile und je Zeile zwei Mustern', () => {
    const html = renderLegend('Hell | Nacht | Bedeutung', 'river | **Fluss**', inline);
    expect(html).toContain('<th scope="col">Hell</th>');
    expect(html.match(/class="legend-swatch"/g)).toHaveLength(2);
    expect(html).toContain('<strong>Fluss</strong>');
  });

  it('Bildpaar: zwei Bilder mit Beschriftung im Alternativtext', () => {
    const md = ':::figure basemap-overview-day pair=basemap-overview-night labels=Hell,Bei_Nacht\nNürnberg.\n:::\n';
    const { html } = renderArticle(md, { lang: 'de', shots: {}, root, file: 't', marked });
    expect(html.match(/<img /g)).toHaveLength(2);
    expect(html).toContain('alt="Bei Nacht: Nürnberg."');
    expect(html).toContain('/help/img/en-basemap-overview-night.jpg');
    expect(() => renderArticle(':::figure basemap-overview-day pair=basemap-overview-night\nx\n:::\n', { lang: 'de', shots: {}, root, file: 't', marked })).toThrow(/labels/);
  });
});
