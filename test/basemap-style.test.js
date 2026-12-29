import { describe, it, expect } from 'vitest';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { applyPrintBuildings, buildFireStyle, PRINT_BUILDING, COLORS, IN_EDGE_AREA, NIGHT_COLORS, ROAD_CLASSES, poiFilter } from '../src/js/basemap-style.js';
import { POI_ICONS, ONEWAY_ICON, LEVEL_CROSSING_ICON, ICON_IDS, LIMIT_RED, iconSvg } from '../src/js/basemap-icons.js';
import { Config } from '../src/js/config.js';

const style = buildFireStyle({ pmtilesUrl: 'https://example.org/de.pmtiles', glyphsUrl: 'https://example.org/fonts/{fontstack}/{range}.pbf' });

// --- Farbhilfen (WCAG, wie test/marker-colors.test.js) ---
const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
function luminance(hex) {
    const ch = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
    const [r, g, b] = rgb(hex);
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
}
const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
function hsl(hex) {
    const [r, g, b] = rgb(hex).map((v) => v / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    if (max === min) return { h: 0, s: 0, l };
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    const h = max === r ? ((g - b) / d + (g < b ? 6 : 0)) * 60 : max === g ? ((b - r) / d + 2) * 60 : ((r - g) / d + 4) * 60;
    return { h, s, l };
}
// "Rot" = Farbton um 0° mit nennenswerter Sättigung, weder fast weiß noch fast schwarz (Verwechslung mit Hydranten und Wachen)
const isRedLike = (hex) => { const { h, s, l } = hsl(hex); return (h < 18 || h > 340) && s > 0.35 && l > 0.2 && l < 0.85; };

const allHexIn = (value) => JSON.stringify(value).match(/#[0-9a-fA-F]{6}\b/g) || [];

describe('Feuerwehr-Stil der Grundkarte', () => {
    it('ist ein gültiger MapLibre-Stil', () => {
        expect(validateStyleMin(style).map((e) => e.message)).toEqual([]);
    });

    it('hat keine Hintergrund-Ebene (außerhalb der Datei bleibt die Fremdkarte sichtbar)', () => {
        expect(style.layers.some((l) => l.type === 'background')).toBe(false);
    });

    it('nutzt kein Rot: das gehört den Feuerwehr-Symbolen', () => {
        const colors = new Set([...allHexIn(style.layers), ...Object.values(COLORS), ...POI_ICONS.map((p) => p.color), ONEWAY_ICON.color, LEVEL_CROSSING_ICON.color, ...allHexIn(ICON_IDS.filter((id) => !id.startsWith('crossing-')).map((id) => iconSvg(id)))]);
        const red = [...colors].filter(isRedLike);
        expect(red).toEqual([]);
        // Ausnahmen (Nutzervorgabe): Andreaskreuz mit Schranke; Durchfahrtshöhe und Gewichtsgrenze, deutlich dunkler als die Hydranten
        expect(contrast(LIMIT_RED, Config.colors.hydrant)).toBeGreaterThan(1.5);
        // Gegenprobe: die Marker-Farben der App gelten als rot
        expect(isRedLike(Config.colors.hydrant)).toBe(true);
    });

    it('Schilder: weißer Buchstabe mit mindestens 4,5:1 und Name in Schildfarbe lesbar auf weißem Rand', () => {
        for (const p of POI_ICONS) {
            expect(contrast(p.color, '#ffffff'), p.id).toBeGreaterThanOrEqual(4.5);
        }
    });

    it('Schilder unterscheiden sich vom Grün der Defibrillatoren und vom Blau der Wasserstellen', () => {
        const far = (a, b) => Math.abs(hsl(a).h - hsl(b).h) > 12 || Math.abs(hsl(a).l - hsl(b).l) > 0.12;
        for (const p of POI_ICONS) {
            expect(far(p.color, Config.colors.defib), `${p.id} vs. Defi`).toBe(true);
            expect(far(p.color, Config.colors.water), `${p.id} vs. Wasser`).toBe(true);
        }
    });

    it('Beschriftungen sind auf ihrem Halo und auf den Flächen lesbar (4,5:1)', () => {
        expect(contrast(COLORS.roadLabel, COLORS.halo)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(COLORS.houseNumber, COLORS.building)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(COLORS.waterLabel, COLORS.halo)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(COLORS.subplaceLabel, COLORS.earth)).toBeGreaterThanOrEqual(4.5);
    });

    it('jedes Schild hat eine Ebene, ein Bild und eine gültige Zoomfolge', () => {
        for (const p of POI_ICONS) {
            const layer = style.layers.find((l) => l.layout?.['icon-image'] === p.id);
            expect(layer, p.id).toBeTruthy();
            expect(iconSvg(p.id), p.id).toContain('<svg');
            expect(p.labelZoom, p.id).toBeGreaterThanOrEqual(p.iconZoom);
        }
        expect(style.layers.some((l) => l.layout?.['icon-image'] === ONEWAY_ICON.id)).toBe(true);
        const lc = style.layers.find((l) => l.id === 'level-crossings');
        expect(lc.layout['icon-image']).toEqual(['step', ['zoom'], LEVEL_CROSSING_ICON.id, 16, ['case', IN_EDGE_AREA, 'crossing-none-edge', 'crossing-none']]); // Leaflet 17
        expect(lc?.filter).toEqual(['==', ['get', 'kind'], 'level_crossing']);
        // je Gleis ein Punkt: die Kreuze dürfen sich nicht überlagern (sonst drei Kreuze an einem Übergang) ...
        expect(lc.layout['icon-allow-overlap']).toBe(false);
        // Abstand wächst mit dem Zoom (bei Zoom 21 viermal so weit auseinander wie bei 19): mindestens verdoppelt je zwei Stufen
        const pad = lc.layout['icon-padding'];
        expect(pad[0]).toBe('interpolate');
        const stops = Object.fromEntries(pad.slice(3).reduce((acc, v, i, arr) => (i % 2 ? acc : [...acc, [arr[i], arr[i + 1]]]), []));
        expect(stops[20]).toBeGreaterThanOrEqual(4 * stops[18]); // Leaflet 21 vs. 19 (MapLibre eine Stufe tiefer)
        // ... und werden als oberste Symbol-Ebene vor allen Beschriftungen platziert
        expect(style.layers.at(-1).id).toBe('level-crossings');
        expect(iconSvg(LEVEL_CROSSING_ICON.id)).toContain('<svg');
        expect(new Set(ICON_IDS).size).toBe(ICON_IDS.length);
    });

    it('enthält die Punkte des ersten Stil-Durchgangs', () => {
        const ids = style.layers.map((l) => l.id);
        for (const id of ['housenumbers', 'oneway-arrows', 'water-river', 'water-stream', 'water-ditch', 'rail', 'rail-dash', 'tracks', 'landuse-hospital-line']) {
            expect(ids, id).toContain(id);
        }
        for (const c of ROAD_CLASSES) {
            expect(ids).toContain(`road-casing-${c.id}`);
            expect(ids).toContain(`bridge-casing-${c.id}`);
            expect(ids).toContain(`tunnel-casing-${c.id}`);
        }
        const kinds = POI_ICONS.flatMap((p) => p.kinds);
        for (const k of ['hospital', 'school', 'kindergarten', 'townhall', 'place_of_worship', 'station', 'halt', 'nursing_home', 'police', 'fuel']) {
            expect(kinds, k).toContain(k);
        }
    });

    it('Brücken haben eine dunklere und breitere Kontur als normale Straßen', () => {
        const road = style.layers.find((l) => l.id === 'road-casing-minor');
        const bridge = style.layers.find((l) => l.id === 'bridge-casing-minor');
        expect(contrast(bridge.paint['line-color'], COLORS.minorFill)).toBeGreaterThan(contrast(road.paint['line-color'], COLORS.minorFill));
        const at16 = (expr) => expr[expr.indexOf(15) + 1]; // Leaflet-Zoom 16 = MapLibre-Zoom 15
        expect(at16(bridge.paint['line-width'])).toBeGreaterThan(at16(road.paint['line-width']));
    });

    it('Reihenfolge: Straßen, Bahn am Boden, Straßenbrücken, Eisenbahnbrücken (Gleise verschwinden unter Brücken)', () => {
        const ids = style.layers.map((l) => l.id);
        const at = (id) => { const i = ids.indexOf(id); expect(i, id).toBeGreaterThanOrEqual(0); return i; };
        const lastRoadFill = Math.max(...ROAD_CLASSES.map((c) => at(`road-fill-${c.id}`)));
        const firstBridge = Math.min(...ROAD_CLASSES.map((c) => at(`bridge-casing-${c.id}`)));
        const lastBridgeFill = Math.max(...ROAD_CLASSES.map((c) => at(`bridge-fill-${c.id}`)));
        for (const id of ['rail', 'rail-dash', 'rail-service', 'tram']) {
            expect(at(id), id).toBeGreaterThan(lastRoadFill);
            expect(at(id), id).toBeLessThan(firstBridge);
        }
        for (const id of ['bridge-rail-casing', 'bridge-rail', 'bridge-rail-dash']) {
            expect(at(id), id).toBeGreaterThan(lastBridgeFill);
        }
        // Bahn am Boden nur ohne Brücke, Eisenbahnbrücke nur mit Brücke
        expect(JSON.stringify(style.layers[at('rail')].filter)).toContain('"!=",["get","is_bridge"],true');
        expect(JSON.stringify(style.layers[at('bridge-rail')].filter)).toContain('"==",["get","is_bridge"],true');
    });

    it('Wege unter und über Straßen: Tunnelwände über der Fahrbahn, Wegbrücken über allen Straßenbrücken', () => {
        const ids = style.layers.map((l) => l.id);
        const at = (id) => { const i = ids.indexOf(id); expect(i, id).toBeGreaterThanOrEqual(0); return i; };
        // Unterführung: über Straßen und Gleisen am Boden (sonst unsichtbar unter der Fahrbahn), unter allen Brücken
        const lastRoadFill = Math.max(...ROAD_CLASSES.map((c) => at(`road-fill-${c.id}`)));
        const firstBridge = Math.min(...ROAD_CLASSES.map((c) => at(`bridge-casing-${c.id}`)));
        for (const id of ['tunnel-ways-walls', 'tunnel-tracks', 'tunnel-paths']) {
            expect(at(id), id).toBeGreaterThan(Math.max(lastRoadFill, at('rail-dash')));
            expect(at(id), id).toBeLessThan(firstBridge);
        }
        // zwei Wände mit Lücke dazwischen, gestrichelt (Fahrbahn bleibt sichtbar)
        const walls = style.layers[at('tunnel-ways-walls')].paint;
        expect(walls['line-gap-width']).toBeTruthy();
        expect(walls['line-dasharray']).toBeTruthy();
        expect(contrast(COLORS.tunnelWall, COLORS.primaryFill)).toBeGreaterThanOrEqual(3);
        expect(contrast(COLORS.tunnelWall, COLORS.earth)).toBeGreaterThanOrEqual(3);
        const lastBridgeFill = Math.max(...ROAD_CLASSES.map((c) => at(`bridge-fill-${c.id}`)));
        for (const id of ['bridge-paths-casing', 'bridge-paths-fill', 'bridge-tracks', 'bridge-paths']) {
            expect(at(id), id).toBeGreaterThan(lastBridgeFill);
        }
        expect(at('bridge-paths-casing')).toBeLessThan(at('bridge-paths-fill'));
        expect(at('bridge-paths-fill')).toBeLessThan(at('bridge-tracks'));
        // am Boden weder Tunnel noch Brücken, sonst läge der Weg unter der Autobahn bzw. doppelt
        for (const id of ['tracks', 'paths']) {
            const f = JSON.stringify(style.layers[at(id)].filter);
            expect(f, id).toContain('"!=",["get","is_bridge"],true');
            expect(f, id).toContain('"!=",["get","is_tunnel"],true');
        }
    });

    it('Gewässer in drei Stufen: Fluss breiter und kräftiger als Bach, Graben blass und gestrichelt', () => {
        const layer = (id) => style.layers.find((l) => l.id === id);
        const order = ['water-river', 'water-stream', 'water-ditch'];
        // Breite bei Leaflet-Zoom lz aus dem interpolate-Ausdruck (Stützstellen in MapLibre-Zoom), linear genähert
        const widthAt = (expr, lz) => {
            const pts = []; for (let i = 3; i < expr.length; i += 2) pts.push([expr[i] + 1, expr[i + 1]]);
            if (lz <= pts[0][0]) return pts[0][1];
            for (let i = 1; i < pts.length; i++) if (lz <= pts[i][0]) { const [a, b] = [pts[i - 1], pts[i]]; return a[1] + (b[1] - a[1]) * (lz - a[0]) / (b[0] - a[0]); }
            return pts.at(-1)[1];
        };
        for (const lz of [14, 15, 16, 18]) {
            const w = order.map((id) => widthAt(layer(id).paint['line-width'], lz));
            for (let i = 1; i < w.length; i++) expect(w[i - 1], `${order[i - 1]} > ${order[i]} bei ${lz}`).toBeGreaterThan(w[i]);
            expect(w[0], `Fluss deutlich breiter als Bach bei ${lz}`).toBeGreaterThanOrEqual(1.5 * w[1]);
            expect(w[1], `Bach deutlich breiter als Graben bei ${lz}`).toBeGreaterThanOrEqual(2 * w[2]);
        }
        // Fluss bei mittlerem Zoom nicht breiter als eine Nebenstraße wirkt (Rückmeldung Praxistest)
        for (const lz of [13, 14, 15]) expect(widthAt(layer('water-river').paint['line-width'], lz), `Fluss bei ${lz}`).toBeLessThanOrEqual(3);
        expect(widthAt(layer('water-river').paint['line-width'], 16)).toBeLessThanOrEqual(3.5);
        // je Stufe heller (Fluss am kräftigsten)
        const lum = order.map((id) => luminance(layer(id).paint['line-color']));
        for (let i = 1; i < lum.length; i++) expect(lum[i], order[i]).toBeGreaterThan(lum[i - 1]);
        expect(layer('water-ditch').paint['line-dasharray']).toBeTruthy();
        // jeder Bach gleich (auch ohne Namen): als stream erfasst = meist noch zum Ansaugen geeignet
        expect(style.layers.some((l) => l.id === 'water-stream-minor')).toBe(false);
    });

    it('Pflege-Schild: soziale Einrichtungen nur mit Pflege-Bezug im Namen', () => {
        const care = POI_ICONS.find((p) => p.id === 'poi-care');
        const f = JSON.stringify(poiFilter(care));
        expect(f).toContain('nursing_home');
        expect(f).toContain('Senior');
        expect(f).toContain('Pflege');
        // ohne Namenshinweis bleibt der Filter ein einfacher kind-Vergleich
        expect(poiFilter(POI_ICONS.find((p) => p.id === 'poi-hospital'))).toEqual(['in', ['get', 'kind'], ['literal', ['hospital']]]);
    });
});


describe('Nachtstil der Grundkarte', () => {
    const night = buildFireStyle({ pmtilesUrl: 'https://example.org/de.pmtiles', glyphsUrl: 'https://example.org/fonts/{fontstack}/{range}.pbf', night: true });
    it('ist gültig und behält Geometrie, Filter und Zoomstufen des hellen Stils', () => {
        expect(Object.keys(NIGHT_COLORS).sort()).toEqual(Object.keys(COLORS).sort());
        expect(validateStyleMin(night).map((e) => e.message)).toEqual([]);
        expect(night.layers.map(({ paint, ...layer }) => layer)).toEqual(style.layers.map(({ paint, ...layer }) => layer));
        expect(night.layers.some((l) => l.type === 'background')).toBe(false);
        expect(night.layers.find((l) => l.id === 'road-fill-minor').paint['line-color']).toBe(NIGHT_COLORS.minorFill);
    });
    it('hält Beschriftungen und Symbole auf dunklem Grund lesbar und reserviert Rot für Feuerwehrsymbole', () => {
        for (const color of [NIGHT_COLORS.roadLabel, NIGHT_COLORS.houseNumber, NIGHT_COLORS.waterLabel, NIGHT_COLORS.poiLabel, NIGHT_COLORS.subplaceLabel]) {
            expect(contrast(color, NIGHT_COLORS.halo)).toBeGreaterThanOrEqual(4.5);
        }
        expect(contrast(NIGHT_COLORS.houseNumber, NIGHT_COLORS.building)).toBeGreaterThanOrEqual(4.5);
        expect(Object.values(NIGHT_COLORS).filter(isRedLike)).toEqual([]);
        expect(iconSvg(ONEWAY_ICON.id, true)).not.toBe(iconSvg(ONEWAY_ICON.id));
        expect(night.layers.find((l) => l.id === 'poi-hospital').paint['text-color']).toBe(NIGHT_COLORS.poiLabel);
    });

    it('trennt Flur-/Waldnamen (kind_detail=locality) dezent von echten Ortschaften', () => {
        const day = buildFireStyle({ pmtilesUrl: 'https://example.invalid/de.pmtiles', glyphsUrl: 'https://example.invalid/{fontstack}/{range}.pbf' });
        const minor = day.layers.find((l) => l.id === 'places-locality-minor');
        const main = day.layers.find((l) => l.id === 'places-locality');

        expect(minor).toBeDefined();
        expect(main).toBeDefined();
        expect(minor.minzoom).toBe(13); // Leaflet-Zoom 14 (Z(14) = 13)
        expect(minor.layout['text-font']).toEqual(['Noto Sans Italic']);
        expect(minor.paint['text-color']).toBe(COLORS.subplaceLabel);
        expect(JSON.stringify(minor.filter)).toContain('"locality"');
        expect(JSON.stringify(main.filter)).toContain('"!"');
    });

    it('rendert Gebäude optional als 3D fill-extrusion mit gedämpfter Farbe', () => {
        const style3d = buildFireStyle({
            pmtilesUrl: 'https://example.invalid/de.pmtiles',
            glyphsUrl: 'https://example.invalid/{fontstack}/{range}.pbf',
            buildings3d: true,
        });
        const b = style3d.layers.find((l) => l.id === 'buildings');
        expect(b).toBeDefined();
        expect(b.type).toBe('fill-extrusion');
        expect(b.paint['fill-extrusion-color']).toBe(COLORS.building);
        expect(JSON.stringify(b.paint['fill-extrusion-height'])).toContain('"height"');
        expect(validateStyleMin(style3d)).toEqual([]);
    });
});

describe('Druckfassung der Gebäude', () => {
    const opts = { pmtilesUrl: 'https://example.org/de.pmtiles', glyphsUrl: 'https://example.org/fonts/{fontstack}/{range}.pbf' };
    const screen = buildFireStyle(opts);
    const print = applyPrintBuildings(screen);

    it('zeichnet Gebäude deckend, dunkler und mit eigener Umrandung', () => {
        const i = print.layers.findIndex((l) => l.id === 'buildings');
        expect(print.layers[i].paint).toEqual({ 'fill-color': PRINT_BUILDING.fill });
        const outline = print.layers[i + 1];
        expect(outline).toMatchObject({ id: 'buildings-print-outline', type: 'line', 'source-layer': 'buildings', minzoom: print.layers[i].minzoom });
        expect(outline.filter).toEqual(print.layers[i].filter);
        expect(validateStyleMin(print)).toEqual([]);
    });

    it('hebt sich vom Kartengrund ab, Hausnummern bleiben lesbar', () => {
        for (const ground of [COLORS.earth, COLORS.residential, COLORS.green]) {
            expect(contrast(PRINT_BUILDING.line, ground)).toBeGreaterThanOrEqual(4.5);
        }
        expect(contrast(PRINT_BUILDING.fill, COLORS.earth)).toBeGreaterThan(1.7);
        expect(contrast(COLORS.houseNumber, PRINT_BUILDING.fill)).toBeGreaterThanOrEqual(4.5);
    });

    it('lässt Bildschirmstil, Nachtkarte, 3D-Gebäude und fremde Stile unverändert', () => {
        expect(screen.layers.find((l) => l.id === 'buildings').paint['fill-color']).toBe(COLORS.building);
        for (const style of [buildFireStyle({ ...opts, night: true }), buildFireStyle({ ...opts, buildings3d: true }), { version: 8, sources: {}, layers: [{ id: 'basemap', type: 'raster' }] }]) {
            expect(applyPrintBuildings(style)).toEqual(style);
        }
    });
});

describe('Geländeschummerung (Hillshade)', () => {
    const nightHill = buildFireStyle({
        pmtilesUrl: 'https://example.org/de.pmtiles',
        glyphsUrl: 'https://example.org/fonts/{fontstack}/{range}.pbf',
        night: true,
    });
    const flat = buildFireStyle({
        pmtilesUrl: 'https://example.org/de.pmtiles',
        glyphsUrl: 'https://example.org/fonts/{fontstack}/{range}.pbf',
        hillshade: false,
    });

    it('ist standardmäßig in Tag- und Nachtstil aktiv und lässt sich mit hillshade: false deaktivieren', () => {
        expect(validateStyleMin(style).map((e) => e.message)).toEqual([]);
        expect(validateStyleMin(nightHill).map((e) => e.message)).toEqual([]);
        expect(validateStyleMin(flat).map((e) => e.message)).toEqual([]);
        expect(style.sources['terrain-dem']).toMatchObject({ type: 'raster-dem', encoding: 'terrarium', tileSize: 256, maxzoom: 15 });
        expect(nightHill.sources['terrain-dem']).toMatchObject({ type: 'raster-dem', encoding: 'terrarium', tileSize: 256, maxzoom: 15 });
        expect(flat.sources['terrain-dem']).toBeUndefined();
        expect(flat.layers.some((l) => l.id === 'terrain-hillshade')).toBe(false);
    });

    it('platziert die Schummerung zwischen Landflächen und Gewässern/Straßen und nutzt kein Rot', () => {
        const ids = style.layers.map((l) => l.id);
        const hillIdx = ids.indexOf('terrain-hillshade');
        expect(hillIdx).toBeGreaterThan(ids.indexOf('landuse'));
        expect(hillIdx).toBeLessThan(ids.indexOf('water-river'));
        expect(hillIdx).toBeLessThan(ids.indexOf('road-fill-minor'));
        expect(allHexIn(style.layers).filter(isRedLike)).toEqual([]);
        expect(allHexIn(nightHill.layers).filter(isRedLike)).toEqual([]);
    });

    it('begrenzt die DEM-Quelle auf übergebene Archivgrenzen (demBounds), damit außerhalb nichts über CARTO liegt', () => {
        const bounded = buildFireStyle({
            pmtilesUrl: 'https://example.org/de.pmtiles',
            glyphsUrl: 'https://example.org/fonts/{fontstack}/{range}.pbf',
            demBounds: { west: 5.5, south: 45.5, east: 17.5, north: 55.2 },
        });
        expect(validateStyleMin(bounded).map((e) => e.message)).toEqual([]);
        expect(bounded.sources['terrain-dem'].bounds).toEqual([5.5, 45.5, 17.5, 55.2]);
    });
});
