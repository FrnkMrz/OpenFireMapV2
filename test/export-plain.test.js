import { describe, expect, it } from 'vitest';
import { Config } from '../src/js/config.js';
import {
    exportAttributionText,
    exportCanvasLayout,
    largestFittingExportZoom,
    pdfPageFormat,
    plainOverlayMetrics,
    wrapAttributionLines,
} from '../src/js/export.js';

// Feste Zeichenbreite statt Canvas: 7 px je Zeichen
const measure = (s) => s.length * 7;

describe('Export „Nur Karte“: Layout', () => {
    it('hat keinen Rand, Kopf und Fuß', () => {
        const l = exportCanvasLayout(1200, 800, 'free', 'plain');
        expect(l).toMatchObject({ margin: 0, bannerH: 0, footerH: 0, mapTop: 0, mapWidth: 1200, mapHeight: 800, totalWidth: 1200, totalHeight: 800 });
    });

    it('lässt den Plan unverändert', () => {
        expect(exportCanvasLayout(1200, 800, 'free')).toEqual(exportCanvasLayout(1200, 800, 'free', 'plan'));
        expect(exportCanvasLayout(1200, 800, 'free').totalHeight).toBe(800 + 80 + 170 + 60);
    });

    it.each([
        ['a4l', 1800, 800, 297 / 210],
        ['a4l', 800, 1800, 297 / 210],
        ['a4p', 1800, 800, 210 / 297],
        ['a4p', 800, 1800, 210 / 297],
    ])('bringt bei %s die Karte selbst ins A4-Verhältnis (%i × %i)', (format, w, h, ratio) => {
        const l = exportCanvasLayout(w, h, format, 'plain');
        expect(l.mapWidth / l.mapHeight).toBeCloseTo(ratio, 2);
        expect(l.totalWidth).toBe(l.mapWidth);
        expect(l.mapWidth).toBeGreaterThanOrEqual(w);
        expect(l.mapHeight).toBeGreaterThanOrEqual(h);
    });

    it('rechnet die Canvas-Grenze ohne Rahmen (passt auf höchster Zoomstufe, der Plan nicht)', () => {
        // Karte 4000 × 4000 px bei Zoom 18: ohne Rahmen 16 Mio. px (passt in 4096²), mit Rahmen 4080 × 4310 (passt nicht)
        const z = 18;
        const tile2lon = (x) => (x / 2 ** z) * 360 - 180;
        const tile2lat = (y) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;
        const x0 = 139000, y0 = 89000, side = 4000 / 256;
        const nw = { lat: tile2lat(y0), lng: tile2lon(x0) };
        const se = { lat: tile2lat(y0 + side), lng: tile2lon(x0 + side) };
        expect(largestFittingExportZoom(nw, se, z, 'free', 12, 'plain')).toBe(18);
        expect(largestFittingExportZoom(nw, se, z, 'free', 12, 'plan')).toBe(17);
    });
});

describe('Export „Nur Karte“: Quellenangabe', () => {
    it.each(Object.keys(Config.layers))('nennt für die Ebene %s OSM-Daten, Grundkarte und OpenFireMap', (key) => {
        const conf = Config.layers[key];
        const text = exportAttributionText(conf.textAttr);
        expect(text).toContain('OpenFireMap.org');
        expect(text).toContain('© OpenStreetMap contributors (ODbL');
        expect(text.match(/OpenStreetMap contributors/g)).toHaveLength(1);
        if (!/^© OpenStreetMap contributors$/.test(conf.textAttr)) expect(text).toContain(conf.textAttr);
    });

    it('übernimmt zusammengesetzte Angaben der Vektor-Grundkarte mit Untergrund', () => {
        const text = exportAttributionText('© Protomaps | © CARTO');
        expect(text.split(' | ')).toEqual(expect.arrayContaining(['© Protomaps', '© CARTO']));
    });

    it('bricht an den Trennern um und verliert keinen Text', () => {
        const text = exportAttributionText(Config.layers.satellite.textAttr);
        const lines = wrapAttributionLines(text, 300, measure);
        expect(lines.length).toBeGreaterThan(2);
        for (const line of lines) {
            // Überlang darf nur ein einzelnes Wort sein (geht nicht anders)
            if (measure(line) > 300) expect(line).not.toContain(' ');
        }
        const words = (s) => s.replace(/\s*\|\s*/g, ' ').split(/\s+/).filter(Boolean);
        expect(words(lines.join(' '))).toEqual(words(text));
    });

    it('lässt kurze Texte in einer Zeile', () => {
        expect(wrapAttributionLines('A | B', 1000, measure)).toEqual(['A | B']);
    });
});

describe('Export „Nur Karte“: Abstände und PDF', () => {
    it('hält auf randlosem A4 den druckfreien Abstand ein', () => {
        const { inset, fontSize } = plainOverlayMetrics(3000, 2121, 'a4l');
        const mm = (inset * 297) / 3000;
        expect(mm).toBeGreaterThanOrEqual(Config.exportPlain.printSafeMm);
        expect(fontSize).toBeGreaterThanOrEqual(Config.exportPlain.fontMinPx);
    });

    it('bleibt bei kleinen Bildern lesbar und klein im Rand', () => {
        const { inset, fontSize } = plainOverlayMetrics(300, 200, 'free');
        expect(fontSize).toBe(Config.exportPlain.fontMinPx);
        expect(inset).toBeGreaterThanOrEqual(8);
        expect(inset).toBeLessThanOrEqual(10);
    });

    it('setzt die PDF-Seite bei freiem Format auf die Bildgröße, sonst A4', () => {
        expect(pdfPageFormat({ layout: 'plan', format: 'free', width: 1500, height: 1000 })).toBe('a4');
        expect(pdfPageFormat({ layout: 'plain', format: 'a4l', width: 1500, height: 1000 })).toBe('a4');
        const [w, h] = pdfPageFormat({ layout: 'plain', format: 'free', width: 1500, height: 1000 });
        expect(w).toBeCloseTo((1500 * 25.4) / Config.exportPlain.pdfDpi, 1);
        expect(h).toBeCloseTo((1000 * 25.4) / Config.exportPlain.pdfDpi, 1);
    });
});
