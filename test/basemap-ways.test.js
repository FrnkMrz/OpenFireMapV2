import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createExpression, featureFilter, validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { buildFireStyle, COLORS, NIGHT_COLORS, ROAD_CLASSES } from '../src/js/basemap-style.js';
import { CROSSING_EDGE_AREA } from '../src/js/coverage/crossing-edge.js';
import { CROSSING_SIGNS, ICON_IDS, LIMIT_RED, iconSvg, limitSign } from '../src/js/basemap-icons.js';
import {
    CROSSING_LAYERS, LIMITS, LIMIT_TEXT, REPLACED_LAYERS, WAY_CLASSES, WAYS_SRC, boxContains, clipRing, coverageFilter, hasOwnEdge, limitLayerIds, narrowFilter, paddedBox, wayPlacements, withWays, withoutWays,
} from '../src/js/basemap-ways-style.js';
import { Config } from '../src/js/config.js';

const { archives } = vi.hoisted(() => ({ archives: [] }));
vi.mock('../src/js/basemap-source.js', () => ({
    openBasemapArchive: (url) => { const a = { url, getHeader: vi.fn(async () => ({})) }; archives.push(a); return a; },
}));

const square = (w, s, e, n) => [[w, s], [e, s], [e, n], [w, n], [w, s]];
const coverage = { type: 'MultiPolygon', coordinates: [[square(0, 0, 10, 10)]] };
const base = () => buildFireStyle({ pmtilesUrl: 't', glyphsUrl: 't', hillshade: false });
const source = { url: 'https://x/ways.pmtiles', coverage, archive: {} };

const lum = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

describe('Grenze des Datenbereichs', () => {
    it('clipRing schneidet auf das Rechteck zu', () => {
        const ring = clipRing(square(0, 0, 10, 10).slice(0, -1), [5, 5, 20, 20]);
        expect(Math.min(...ring.map((p) => p[0]))).toBe(5);
        expect(Math.max(...ring.map((p) => p[0]))).toBe(10);
        expect(clipRing(square(0, 0, 1, 1).slice(0, -1), [5, 5, 6, 6])).toEqual([]);
    });

    it('innen keine, außen alle, am Rand nur die Wege jenseits der Grenze', () => {
        expect(coverageFilter(coverage, [2, 2, 3, 3])).toBe(false);
        expect(coverageFilter(coverage, [20, 20, 21, 21])).toBe(true);
        const f = coverageFilter(coverage, [9, 2, 11, 3]);
        expect(f[0]).toBe('!');
        expect(f[1][0]).toBe('within');
        const ring = f[1][1].coordinates[0][0];
        expect(ring[0]).toEqual(ring.at(-1));
        expect(Math.max(...ring.map((p) => p[0]))).toBe(10);
    });

    it('ein Loch in der Fläche zählt als außerhalb', () => {
        const holed = { coordinates: [[square(0, 0, 10, 10), square(4, 4, 6, 6)]] };
        expect(coverageFilter(holed, [1, 1, 2, 2])).toBe(false);
        expect(coverageFilter(holed, [3, 3, 7, 7])[1][1].coordinates[0]).toHaveLength(2);
    });

    it('narrowFilter und Rechtecke', () => {
        expect(narrowFilter('tracks', ['a'], true)).toEqual(['a']);
        expect(narrowFilter('tracks', ['a'], false)).toBe(false);
        expect(narrowFilter('tracks', ['a'], ['b'])).toEqual(['all', ['a'], ['b']]);
        expect(narrowFilter('paths', ['a'], true)).toEqual(['a']);
        const view = { west: 0, south: 0, east: 2, north: 2 };
        expect(paddedBox(view)).toEqual([-1, -1, 3, 3]);
        expect(boxContains(paddedBox(view), { west: 0.5, south: 0, east: 2.5, north: 2 })).toBe(true);
        expect(boxContains(paddedBox(view), { west: 2, south: 0, east: 4, north: 2 })).toBe(false);
        expect(boxContains(null, view)).toBe(false);
    });
});

describe('Stil mit Wegen', () => {
    const style = withWays(base(), source, [2, 2, 3, 3]);
    const at = (id) => { const i = style.layers.findIndex((l) => l.id === id); expect(i, id).toBeGreaterThanOrEqual(0); return i; };

    it('ersetzt nur die Wege der Grundkarte und verändert den Ausgangsstil nicht', () => {
        const before = base();
        const copy = structuredClone(before);
        withWays(before, source, [2, 2, 3, 3]);
        expect(before).toEqual(copy);
        for (const l of style.layers.filter((x) => x.source !== WAYS_SRC)) {
            expect(JSON.stringify(l.filter) !== JSON.stringify(before.layers.find((x) => x.id === l.id).filter), l.id).toBe(REPLACED_LAYERS.includes(l.id));
        }
    });

    // Was die Karte für ein Objekt zeichnet: Ebenen, deren Filter es durchlässt
    const drawn = (source, properties, s = style) => s.layers.filter((l) => l.source === source && (l['source-layer'] === 'roads' || l['source-layer'] === 'ways') && l.type === 'line'
        && featureFilter(l.filter, 'filter').filter({ zoom: 16 }, { type: 2, properties })).map((l) => l.id);
    const SRC = base().layers.find((l) => l.id === 'paths').source;

    it('zeichnet verkehrsberuhigte Bereiche auch mit der Wege-Datei ausschließlich als Wohnstraßen', () => {
        for (const [pass, flags] of [['road', {}], ['bridge', { is_bridge: true }], ['tunnel', { is_tunnel: true }]]) {
            expect(drawn(SRC, { kind: 'other', kind_detail: 'living_street', ...flags }))
                .toEqual([`${pass}-casing-minor`, `${pass}-fill-minor`]);
        }
    });

    it('Grundkarte: Fußgängerzonen, Stege und Bussteige bleiben, denn die Wege-Datei kennt sie nicht', () => {
        for (const [kind, kind_detail] of [['path', 'pedestrian'], ['path', 'corridor'], ['path', 'pier'], ['other', 'platform'], ['other', 'busway']]) {
            expect(drawn(SRC, { kind, kind_detail }), kind_detail).toEqual(['paths']);
            expect(drawn(SRC, { kind, kind_detail, is_bridge: true }), kind_detail).toEqual(['bridge-paths-casing', 'bridge-paths-fill', 'bridge-paths']);
            expect(drawn(SRC, { kind, kind_detail, is_tunnel: true }), kind_detail).toEqual(['tunnel-ways-walls', 'tunnel-paths']);
        }
        for (const kind_detail of ['path', 'footway', 'cycleway', 'steps', 'sidewalk', 'crossing', 'bridleway', 'track']) expect(drawn(SRC, { kind: 'path', kind_detail }), kind_detail).toEqual([]);
    });

    it('Brücke und Unterführung: Belag und Wände für Wege und Feldwege, für asphaltierte wie bei Zufahrten keine', () => {
        const track = { kind: 'track', grade: 2 };
        expect(drawn(SRC, { kind: 'path', kind_detail: 'track', is_bridge: true })).toEqual([]);
        expect(drawn(SRC, { kind: 'path', kind_detail: 'track', is_tunnel: true })).toEqual([]);
        expect(drawn(SRC, { kind: 'path', kind_detail: 'footway', is_bridge: true })).toEqual(['bridge-paths-casing', 'bridge-paths-fill']);
        expect(drawn(SRC, { kind: 'path', kind_detail: 'footway', is_tunnel: true })).toEqual(['tunnel-ways-walls']);
        expect(drawn(WAYS_SRC, { ...track, bridge: true })).toEqual([`${WAYS_SRC}-bridge-paths-casing`, `${WAYS_SRC}-bridge-paths-fill`, `${WAYS_SRC}-bridge-track2`]);
        expect(drawn(WAYS_SRC, { ...track, tunnel: true })).toEqual([`${WAYS_SRC}-tunnel-ways-walls`, `${WAYS_SRC}-tunnel-track2`]);
        expect(drawn(WAYS_SRC, { ...track, sealed: true, bridge: true })).toEqual([`${WAYS_SRC}-bridge-casing-service`, `${WAYS_SRC}-bridge-fill-service`]);
        expect(drawn(WAYS_SRC, { ...track, sealed: true, tunnel: true })).toEqual([`${WAYS_SRC}-tunnel-casing-service`, `${WAYS_SRC}-tunnel-fill-service`]);
        for (const id of ['bridge-paths-casing', 'bridge-paths-fill', 'tunnel-ways-walls']) expect(at(`${WAYS_SRC}-${id}`)).toBe(at(id) + 1);
    });

    it('auf dem Luftbild bekommen nur die Weglinien einen hellen Rand', () => {
        const edged = style.layers.filter((l) => l.source === WAYS_SRC && l.type === 'line' && !hasOwnEdge(l.id)).map((l) => l.id);
        expect(edged).toHaveLength(WAY_CLASSES.length * 3);
    });

    it('withoutWays stellt den Ausgangsstil wieder her, auch an der Grenze', () => {
        for (const box of [[2, 2, 3, 3], [9, 2, 11, 3], [20, 20, 21, 21]]) expect(withoutWays(withWays(base(), source, box))).toEqual(base());
        const plain = base();
        expect(withoutWays(plain)).toBe(plain);
    });

    it('Reihenfolge: Boden unter den Straßen, Tunnel darüber, Brücken ganz oben', () => {
        const ids = style.layers.filter((l) => l.source === WAYS_SRC && l.type === 'line' && !hasOwnEdge(l.id)).map((l) => l.id);
        const firstRoad = Math.min(...ROAD_CLASSES.map((c) => at(`road-casing-${c.id}`)));
        const lastRoad = Math.max(...ROAD_CLASSES.map((c) => at(`road-fill-${c.id}`)), at('rail-dash'));
        const firstBridge = Math.min(...ROAD_CLASSES.map((c) => at(`bridge-casing-${c.id}`)));
        for (const id of ids) {
            if (id.includes('-tunnel-')) { expect(at(id), id).toBeGreaterThan(lastRoad); expect(at(id), id).toBeLessThan(firstBridge); }
            else if (id.includes('-bridge-')) expect(at(id), id).toBeGreaterThan(at('bridge-paths-fill'));
            else expect(at(id), id).toBeLessThan(firstRoad);
        }
        expect(ids).toContain(`${WAYS_SRC}-tunnel-sidewalk`);
        expect(new Set(style.layers.map((l) => l.id)).size).toBe(style.layers.length);
    });

    it('Feldweg mit geschlossener Decke sieht genau aus wie eine Zufahrt und nur so', () => {
        for (const night of [false, true]) {
            const s = withWays(buildFireStyle({ pmtilesUrl: 't', glyphsUrl: 't', night }), source, [2, 2, 3, 3], night);
            const get = (id) => s.layers.find((l) => l.id === id);
            for (const id of ['road-casing-service', 'road-fill-service', 'bridge-casing-service', 'bridge-fill-service', 'tunnel-casing-service', 'tunnel-fill-service']) {
                const { paint, layout } = get(id);
                expect(get(`${WAYS_SRC}-${id}`), id).toMatchObject({ paint, layout, minzoom: 12, 'source-layer': 'ways' });
                expect(JSON.stringify(get(`${WAYS_SRC}-${id}`).filter)).toContain('["get","sealed"],true');
            }
        }
        // Kontur unter allen Füllungen, sonst läge ein Rand quer über einmündenden Straßen
        expect(at(`${WAYS_SRC}-road-casing-service`)).toBeLessThan(Math.min(...ROAD_CLASSES.map((c) => at(`road-fill-${c.id}`))));
        expect(at(`${WAYS_SRC}-bridge-casing-service`)).toBeLessThan(at(`${WAYS_SRC}-bridge-fill-service`));
        for (const c of WAY_CLASSES.filter((x) => x.id.startsWith('track'))) expect(JSON.stringify(c.filter), c.id).toContain('["!=",["get","sealed"],true]');
    });

    it('jeder Zustand ist ohne Farbe unterscheidbar: Breite oder Strichelung', () => {
        const far = (a, b) => Math.max(a, b) / Math.min(a, b) >= 1.3;
        const differs = (a, b) => a.w.some((w, i) => i > 0 && far(w, b.w[i])) || !a.dash !== !b.dash || (a.dash && a.dash.some((d, i) => far(d, b.dash[i])));
        for (const [i, a] of WAY_CLASSES.entries()) for (const b of WAY_CLASSES.slice(i + 1)) expect(differs(a, b), `${a.id} und ${b.id}`).toBe(true);
    });

    it('Feldwege: je schlechter, desto dünner und lückenhafter, nie durchgezogen, in gleichmäßigen Stufen', () => {
        const grades = [1, 2, 3, 4, 5].map((g) => WAY_CLASSES.find((c) => c.id === `track${g}`));
        for (let i = 1; i < 5; i++) {
            const [better, worse] = [grades[i - 1], grades[i]];
            worse.w.forEach((w, z) => { expect(w).toBeLessThan(better.w[z]); expect(better.w[z] / w).toBeLessThan(1.45); });
            expect(worse.dash[0] / worse.dash[1]).toBeLessThan(better.dash[0] / better.dash[1]);
        }
    });

    describe('Bahnübergänge', () => {
        const layer = style.layers.find((l) => l.id === `${WAYS_SRC}-crossings`);
        // Karte am Bildschirm; `layer` stammt aus withWays (Druckfassung)
        const screen = wayPlacements().flatMap((p) => p.layers).find((l) => l.id === layer.id);
        // MapLibre prüft `within` in Kachel-Koordinaten: eine Kachel auf Stufe 0, dort ist der Ort als Bruchteil genau genug
        const TILE = { z: 0, x: 0, y: 0 };
        const at = (lon, lat, properties) => ({ type: 1, properties, geometry: [[{ x: ((lon + 180) / 360) * 8192, y: ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 8192 }]] });
        const NUERNBERG = [11.08, 49.45];
        const val = (key, zoom, properties, place = NUERNBERG) => {
            const spec = key === 'icon-image' ? { type: 'string', 'property-type': 'data-driven', expression: { interpolated: false, parameters: ['zoom', 'feature'] } } : { type: 'number', 'property-type': 'data-driven', expression: { interpolated: false, parameters: ['zoom', 'feature'] } };
            const made = createExpression(screen.layout[key], key, spec);
            expect(made.result).toBe('success');
            return made.value.evaluate({ zoom: zoom - 1 }, at(...place, properties), undefined, TILE);
        };
        const icon = (properties, zoom = 17, place) => val('icon-image', zoom, properties, place);

        it('ab Zoom 17 eigenes Zeichen je Schranke, Lampe nur bei eingetragenem Lichtzeichen', () => {
            for (const barrier of ['full', 'double_half', 'half', 'gate', 'yes']) {
                const id = `crossing-${barrier.replace('_', '-')}`;
                expect(icon({ barrier })).toBe(id);
                expect(icon({ barrier, light: false })).toBe(id);
                expect(icon({ barrier, light: true })).toBe(`${id}-light`);
            }
            // Nutzervorgabe: ohne Schranke und nicht bekannt sehen gleich aus
            for (const p of [{ barrier: 'no' }, {}, { barrier: 'neuer-wert' }]) {
                expect(icon(p)).toBe('crossing-none');
                expect(icon({ ...p, light: true })).toBe('crossing-none-light');
            }
            for (const sign of CROSSING_SIGNS) expect(ICON_IDS).toContain(sign.id);
            expect(new Set(ICON_IDS.map((id) => iconSvg(id))).size).toBe(ICON_IDS.length);
        });

        it('roter Rand in Österreich, der Schweiz, Liechtenstein und Luxemburg, sonst die deutsche Form', () => {
            const edge = { Linz: [14.29, 48.3], Innsbruck: [11.4, 47.27], Zürich: [8.54, 47.38], Vaduz: [9.52, 47.14], Luxemburg: [6.13, 49.61] };
            for (const [name, place] of Object.entries(edge)) {
                expect(icon({}, 17, place), name).toBe('crossing-none-edge');
                expect(icon({ barrier: 'double_half', light: true }, 17, place), name).toBe('crossing-double-half-light-edge');
                expect(icon({ barrier: 'full' }, 16, place), name).toBe('level-crossing');
            }
            for (const place of [[9.18, 48.78], [11.58, 48.14], [6.96, 50.94], [13.4, 52.52]]) expect(icon({}, 17, place)).toBe('crossing-none');
        });

        it('die Grenze stimmt auch direkt an grenznahen Bahnhöfen', () => {
            const inside = ([x, y]) => CROSSING_EDGE_AREA.coordinates.some(([ring]) => ring.reduce((hit, [ax, ay], i) => {
                const [bx, by] = ring[(i || ring.length) - 1];
                return (ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !hit : hit;
            }, false));
            const abroad = { Kreuzlingen: [9.17, 47.65], Schaffhausen: [8.633, 47.698], Bregenz: [9.739, 47.503], Salzburg: [13.046, 47.813], Kufstein: [12.166, 47.583], Schaan: [9.509, 47.168], Wasserbillig: [6.505, 49.714] };
            const german = { Singen: [8.84, 47.76], Lindau: [9.68, 47.545], Freilassing: [12.977, 47.837], Passau: [13.451, 48.574], Weil: [7.609, 47.594], Trier: [6.652, 49.757] };
            for (const [name, p] of Object.entries(abroad)) expect(inside(p), name).toBe(true);
            for (const [name, p] of Object.entries(german)) expect(inside(p), name).toBe(false);
        });

        it('darunter überall das Kreuz im Kreis; auf Papier wechselt es eine Stufe früher', () => {
            for (const p of [{}, { barrier: 'full', light: true }]) for (const zoom of [15, 16, 16.9]) expect(icon(p, zoom)).toBe('level-crossing');
            const step = (l) => l.layout['icon-image'][3];
            expect(step(layer)).toBe(step(screen) - 1);
        });

        it('auf Papier kleiner und mit Ausweichstellen, zuletzt das Kreuz im Kreis, damit kein Übergang fehlt', () => {
            const own = withWays(base(), source, [2, 2, 3, 3]).layers.filter((l) => l['source-layer'] === 'crossings' && !l.id.includes('foot'));
            // spätere Ebenen bekommen zuerst Platz
            expect(own.map((l) => l.id.replace(`${WAYS_SRC}-crossings`, ''))).toEqual(['-small-up', '-small', '-up', '']);
            for (const l of own.slice(0, 2)) expect(l.layout['icon-image']).toBe('level-crossing');
            const width = (l) => { const [, , , ...stops] = l.layout['icon-size']; return stops[stops.indexOf(15) + 1]; }; // Leaflet 16
            expect(width(own[3])).toBeLessThan(1);
            expect(wayPlacements().flatMap((p) => p.layers).filter((l) => l['source-layer'] === 'crossings')).toHaveLength(2);
        });

        it('bei mehreren Gleisen gewinnt die bekannte Angabe, dann die schwächere Sicherung, dann die mit Lampe', () => {
            const rank = (properties) => val('symbol-sort-key', 17, properties);
            const order = ['no', 'half', 'yes', 'gate', 'double_half', 'full', undefined].flatMap((barrier) => [rank({ barrier, light: true }), rank({ barrier })]);
            expect(order).toEqual([...order].sort((a, b) => a - b));
            expect(new Set(order).size).toBe(order.length);
        });

        it('liegen ganz oben, gleich groß und ab demselben Zoom wie bisher, Fußgänger-Übergänge später', () => {
            const own = base().layers.find((l) => l.id === 'level-crossings');
            expect(style.layers.at(-1)).toBe(layer);
            expect(layer.minzoom).toBe(own.minzoom);
            expect(screen.layout['icon-size']).toEqual(own.layout['icon-size']);
            expect(layer.layout['icon-padding']).toEqual(own.layout['icon-padding']);
            expect(style.layers.find((l) => l.id === `${WAYS_SRC}-crossings-foot`).minzoom).toBeGreaterThan(own.minzoom);
        });
    });

    it('Feldweg ohne Angabe wie Grad 3 (gleich wie MissingMile)', () => {
        expect(JSON.stringify(WAY_CLASSES.find((c) => c.id === 'track3').filter)).toContain('["coalesce",["get","grade"],3],3');
    });

    it('Linien heben sich hell und nachts von Boden, Wald, Wiese und Acker ab (3:1)', () => {
        for (const C of [COLORS, NIGHT_COLORS]) for (const line of ['wayTrack', 'wayPath', 'wayFirm']) for (const ground of ['earth', 'forest', 'green', 'farmland', 'residential']) {
            expect(contrast(C[line], C[ground]), `${line} auf ${ground}`).toBeGreaterThanOrEqual(3);
        }
    });

    it('hell und Nacht haben dieselben Ebenen', () => {
        const strip = (night) => wayPlacements(night).map((p) => [p.after, p.layers.map((l) => [l.id, l.minzoom, l.filter])]);
        expect(strip(true)).toEqual(strip(false));
    });
});

describe('Durchfahrtshöhen und Gewichtsgrenzen', () => {
    const { layers } = wayPlacements(false).find((p) => p.after === 'places-locality');
    /** Sichtbare Ebenen eines Eintrags bei Leaflet-Zoom */
    const shown = (properties, zoom, type = 2) => layers
        .filter((l) => zoom - 1 >= l.minzoom && featureFilter(l.filter, 'filter').filter({ zoom: zoom - 1 }, { type, properties }))
        .map((l) => l.id.replace(`${WAYS_SRC}-`, ''));

    it('jede Art hat genau ihre Ebenen und einen Schalter', () => {
        expect(LIMITS.flatMap((limit) => limitLayerIds(limit)).sort()).toEqual(layers.map((l) => l.id).sort());
        expect(Object.keys(Config.basemapWays.limits)).toEqual(LIMITS);
    });

    it('Stil gültig, hell und nachts', () => {
        for (const night of [false, true]) {
            const own = wayPlacements(night).flatMap((p) => p.layers);
            const style = { ...base(), glyphs: 'f/{fontstack}/{range}.pbf', sources: { ...base().sources, [WAYS_SRC]: { type: 'vector', url: 'pmtiles://x' } }, layers: own };
            expect(validateStyleMin(style).map((e) => e.message)).toEqual([]);
        }
    });

    it('Höhe: Hauptstraßen zuerst, dann Straßen, dann Zufahrten; über 4,5 m nie', () => {
        const from = (p) => [14, 15, 16, 17].find((z) => shown(p, z).includes('height-line'));
        expect(from({ height: 3.5, road: 'primary' })).toBe(15);
        expect(from({ height: 3.5, road: 'residential' })).toBe(16);
        expect(from({ height: 3.5, road: 'service' })).toBe(17);
        expect(from({ height: 3.5 })).toBe(16);
        expect(from({ height: 4.6, road: 'primary' })).toBeUndefined();
        expect(shown({ height: 3.5, road: 'primary' }, 15, 1)).toEqual(['height-point']);
    });

    it('niedrig ohne ausgeschilderte Höhe: Fragezeichen, keine erfundene Zahl', () => {
        expect(shown({ low: true, road: 'primary' }, 16)).toEqual([]);
        expect(shown({ low: true, road: 'primary' }, 17)).toEqual(['height-line']);
        expect(layers.find((l) => l.id.endsWith('height-line')).layout['icon-image'].at(-1).at(-1)).toBe('? m');
    });

    it('Gewicht bis 40 t: Schild nur auf Brücken, auf Straßen kleiner Text erst ab Zoom 17', () => {
        expect(shown({ weight: 12, bridge: true }, 15)).toEqual([]);
        expect(shown({ weight: 12, bridge: true }, 16)).toEqual(['weight-line']);
        expect(shown({ weight: 12, bridge: true }, 18)).toEqual(['weight-line']);
        expect(shown({ weight: 12 }, 16)).toEqual([]);
        expect(shown({ weight: 12 }, 17)).toEqual(['weight-road']);
        expect(shown({ weight: 44, bridge: true }, 18)).toEqual([]);
        expect(shown({ weight: 12, bridge: true, height: 3.5 }, 17)).toEqual(['weight-line', 'height-line']);
        expect(shown({ weight: 2 }, 18, 1)).toEqual([]); // Punkte erst ab 3,5 t, darunter sind es Poller und Ähnliches
    });

    it('Rang: über allen Namen, unter den Bahnübergängen; Höhe vor Gewicht', () => {
        const order = base().layers.map((l) => l.id);
        expect(order.indexOf('places-locality')).toBeGreaterThan(order.indexOf('road-labels-major'));
        expect(order.indexOf('places-locality')).toBeLessThan(order.indexOf('level-crossings'));
        expect(layers.map((l) => l.id).indexOf(`${WAYS_SRC}-height-line`)).toBe(layers.length - 1);
    });

    it('lesbar: Schrift auf dem Schild mindestens 4,5:1; Höhe und Gewicht auch an der Form zu unterscheiden', () => {
        expect(contrast(LIMIT_RED, '#ffffff')).toBeGreaterThanOrEqual(4.5);
        for (const { color, halo } of Object.values(LIMIT_TEXT)) expect(contrast(color, halo)).toBeGreaterThanOrEqual(4.5);
        expect(limitSign('height', '12 m').body).toContain('<path');
        expect(limitSign('weight', '12 t').body).not.toContain('<path');
        expect(limitSign('weight', '12,5 t').w).toBeGreaterThan(limitSign('weight', '9 t').w);
        expect(ICON_IDS.some((id) => id.startsWith('limit'))).toBe(false); // sonst liefe die Ausnahme durch die Prüfung "kein Rot"
    });

    it('Schilder sind Bilder statt Text, sonst fehlten sie auf kurzen Brücken', () => {
        for (const l of layers.filter((x) => !x.id.endsWith('weight-road'))) {
            expect(l.layout['text-field']).toBeUndefined();
            expect(l.layout['icon-image'][1]).toMatch(/^limit:(height|weight):$/);
        }
    });

    describe('Ortsplan', () => {
        const drawn = (limits) => withWays(base(), source, [2, 2, 3, 3], false, limits).layers.filter((l) => l['source-layer'] === 'limits');
        const ids = (limits) => drawn(limits).map((l) => l.id.replace(`${WAYS_SRC}-`, ''));

        it('zeigt nur die gewählten Grenzen', () => {
            expect(ids()).toEqual([]);
            expect(ids(['height']).every((id) => id.startsWith('height-'))).toBe(true);
            expect(ids(['weight'])).toEqual(['weight-road', 'weight-point-up', 'weight-line-up', 'weight-point', 'weight-line']);
            expect(ids(LIMITS).length).toBe(ids(['height']).length + ids(['weight']).length);
        });

        it('zeigt sie eine Zoomstufe früher als die Karte, auch in den Filtern', () => {
            for (const l of layers) {
                const print = drawn(LIMITS).find((p) => p.id === l.id);
                expect(print.minzoom, l.id).toBe(l.minzoom - 1);
            }
            const line = drawn(LIMITS).find((l) => l.id.endsWith('height-line'));
            const service = (zoom) => featureFilter(line.filter, 'filter').filter({ zoom: zoom - 1 }, { type: 2, properties: { height: 3, road: 'service' } });
            expect([service(15.9), service(16)]).toEqual([false, true]);
        });

        it('das versetzte Schild ragt in den Platz des richtigen: Es erscheint nur, wenn dort keines steht', () => {
            const own = drawn(LIMITS), up = own.filter((l) => l.id.endsWith('-up'));
            expect(up).toHaveLength(4);
            expect(CROSSING_LAYERS.slice(0, -1).every((id) => withWays(base(), source, [2, 2, 3, 3]).layers.some((l) => l.id === id))).toBe(true);
            for (const l of up) {
                // Unterkante zwischen Rand des Schilds (halbe Höhe 7,5 px mal Größe 0,9) und Rand des Hydranten (3,6 mm)
                const bottom = -l.layout['icon-offset'][1] * 0.9 - l.layout['icon-padding'][2];
                expect(bottom).toBeLessThan(7.5 * 0.9);
                expect(bottom).toBeGreaterThan(5);
                expect(own.indexOf(l)).toBeLessThan(own.findIndex((o) => o.id === l.id.replace('-up', ''))); // spätere Ebenen bekommen zuerst Platz
            }
            expect(layers.some((l) => l.id.endsWith('-up'))).toBe(false); // nie auf der Karte
        });
    });
});

/** Schmale Karten-Attrappe: Ebenen, Filter, Quellen und Ereignisse */
function fakeMap(style = base()) {
    const layers = structuredClone(style.layers), sources = { ...style.sources }, handlers = new Map();
    let view = [2, 2, 3, 3];
    const find = (id) => layers.find((l) => l.id === id);
    return {
        setMissingStyleImageResolver(fn) { this.missingImage = fn; },
        getStyle: () => ({ layers, sources }), getLayer: find, getSource: (id) => sources[id],
        setLayoutProperty: (id, k, v) => { const l = find(id); l.layout = { ...l.layout, [k]: v }; },
        getFilter: (id) => find(id).filter, setFilter: (id, f) => { find(id).filter = f; },
        addSource: (id, s) => { sources[id] = s; }, removeSource: (id) => { delete sources[id]; },
        addLayer: (l, before) => { layers.splice(before ? layers.findIndex((x) => x.id === before) : layers.length, 0, { ...l }); },
        removeLayer: (id) => { layers.splice(layers.findIndex((l) => l.id === id), 1); },
        getBounds: () => ({ getWest: () => view[0], getSouth: () => view[1], getEast: () => view[2], getNorth: () => view[3] }),
        on: (n, f) => { handlers.set(n, [...(handlers.get(n) ?? []), f]); },
        off: (n, f) => { handlers.set(n, (handlers.get(n) ?? []).filter((x) => x !== f)); },
        fire: (n, e = {}) => { for (const f of handlers.get(n) ?? []) f(e); },
        moveTo(v) { view = v; this.fire('moveend'); },
    };
}

describe('Wege in der laufenden Karte', () => {
    const manifest = { file: 'basemap/ways-1.pmtiles', coverage };
    let ways, gl, control, theme, respond;
    const flush = () => vi.advanceTimersByTimeAsync(0);
    const loaded = () => gl.fire('sourcedata', { sourceId: WAYS_SRC, isSourceLoaded: true });
    const active = () => Boolean(gl.getSource(WAYS_SRC));
    const untouched = () => expect({ layers: gl.getStyle().layers, sources: gl.getStyle().sources }).toEqual({ layers: base().layers, sources: base().sources });

    beforeEach(async () => {
        vi.useFakeTimers();
        vi.resetModules();
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        archives.length = 0;
        ways = await import('../src/js/basemap-ways.js');
        respond = async () => ({ ok: true, json: async () => manifest });
        vi.stubGlobal('fetch', vi.fn((...a) => respond(...a)));
        gl = fakeMap();
        theme = 'day';
        control = ways.createWaysControl(gl, { theme: () => theme, addArchive: () => {} });
    });
    afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

    it('bisherige Wege verschwinden erst, wenn die neuen geladen sind', async () => {
        control.sync();
        await flush();
        expect(active()).toBe(true);
        expect(gl.getFilter('tracks')).toEqual(base().layers.find((l) => l.id === 'tracks').filter);
        loaded();
        for (const id of REPLACED_LAYERS) expect(gl.getFilter(id), id).toEqual(narrowFilter(id, base().layers.find((l) => l.id === id).filter, false));
    });

    it('folgt der Grenze beim Verschieben', async () => {
        control.sync(); await flush(); loaded();
        gl.moveTo([9, 2, 11, 3]);
        expect(JSON.stringify(gl.getFilter('paths'))).toContain('within');
        gl.moveTo([40, 40, 41, 41]);
        expect(gl.getFilter('paths')).toEqual(base().layers.find((l) => l.id === 'paths').filter);
    });

    const broken = {
        'Zeigerdatei fehlt': async () => ({ ok: false }),
        'Server nicht erreichbar': async () => { throw new TypeError('Netz'); },
        'kein JSON': async () => ({ ok: true, json: async () => { throw new SyntaxError('x'); } }),
        'ohne Grenze': async () => ({ ok: true, json: async () => ({ file: manifest.file }) }),
        'fremder Dateipfad': async () => ({ ok: true, json: async () => ({ ...manifest, file: 'https://evil.example/x.pmtiles' }) }),
        'offener Ring': async () => ({ ok: true, json: async () => ({ ...manifest, coverage: { type: 'MultiPolygon', coordinates: [[[[0, 0], [1, 0], [1, 1], [0, 1]]]] } }) }),
    };
    for (const [name, answer] of Object.entries(broken)) {
        it(`${name}: Grundkarte bleibt unverändert`, async () => {
            respond = answer;
            control.sync(); await flush();
            untouched();
        });
    }

    it('Kachelfehler, 404 und hängender Server bauen alles wieder aus', async () => {
        for (const failure of [
            () => gl.fire('error', { sourceId: WAYS_SRC }),
            () => gl.fire('sourcedata', { sourceId: WAYS_SRC, tile: { state: 'errored' } }),
            async () => { gl.fire('sourcedataloading', { sourceId: WAYS_SRC }); await vi.advanceTimersByTimeAsync(Config.basemapWays.tileTimeoutMs); },
        ]) {
            control.sync(); await flush(); loaded();
            expect(active()).toBe(true);
            await failure();
            untouched();
        }
    });

    it('Fehler anderer Quellen sind egal', async () => {
        control.sync(); await flush(); loaded();
        gl.fire('error', { sourceId: 'protomaps' });
        expect(active()).toBe(true);
    });

    it('versucht es nach einem Ausfall später mit einem frischen Archiv neu, nicht sofort', async () => {
        control.sync(); await flush(); loaded();
        gl.fire('error', { sourceId: WAYS_SRC });
        gl.moveTo([2, 2, 3, 3]); await flush();
        expect(active()).toBe(false);
        await vi.advanceTimersByTimeAsync(Config.basemapWays.retryMs);
        gl.moveTo([2, 2, 3, 3]); await flush();
        expect(active()).toBe(true);
        expect(archives).toHaveLength(2);
    });

    it('andere Ebene gewählt, während die Zeigerdatei lädt: kein Einbau', async () => {
        control.sync();
        theme = null;
        await flush();
        untouched();
    });

    it('Höhe und Gewicht: am Anfang an, einzeln schaltbar, die Wahl gilt beim nächsten Einbau', async () => {
        const store = new Map();
        vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) });
        const visible = (limit) => limitLayerIds(limit).map((id) => gl.getLayer(id).layout.visibility);
        control.sync(); await flush();
        for (const limit of LIMITS) expect(visible(limit)).toEqual(Array(3).fill('visible'));
        store.set(Config.basemapWays.limits.height.storageKey, '0');
        control.syncLimits();
        expect([visible('height'), visible('weight')]).toEqual([Array(3).fill('none'), Array(3).fill('visible')]);
        control.detach();
        control.syncLimits(); // ohne Ebenen ohne Wirkung
        control.sync(); await flush();
        expect(visible('height')).toEqual(Array(3).fill('none'));
    });

    it('Nachlieferer der Druckkarte bleibt erhalten', async () => {
        const missingImage = vi.fn();
        control = ways.createWaysControl(gl, { theme: () => 'day', addArchive: () => {}, source, missingImage });
        control.sync();
        await gl.missingImage('relay-pin');
        expect(missingImage).toHaveBeenCalledWith('relay-pin');
    });

    it('Notbremse: nichts laden', async () => {
        const live = (await import('../src/js/config.js')).Config; // nach resetModules eine eigene Fassung
        live.basemapWays.enabled = false;
        control.sync(); await flush();
        expect(fetch).not.toHaveBeenCalled();
        untouched();
    });
});
