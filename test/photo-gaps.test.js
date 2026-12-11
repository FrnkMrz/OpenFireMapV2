import { describe, it, expect, vi } from 'vitest';
import { Config } from '../src/js/config.js';
import {
    combineGapStates,
    computePhotoGaps,
    countPhotoGaps,
    loadManifestsForBounds,
    markerGapState,
    maxRadius,
    photoCoverage,
    photoFetchBounds,
    GAP_MISSING,
    GAP_PRESENT,
    GAP_UNKNOWN
} from '../src/js/photos/photo-gaps.js';
import { PhotoReader } from '../src/js/photos/vendor/reader/index.js';
import { cellKey, cellOf, cellsInRadius, distanceM } from '../src/js/photos/vendor/core/geo.js';

// Rollhofen: Punkte in Metern versetzt
const O = { lat: 49.548, lon: 11.34 };
const at = (northM, eastM = 0) => ({
    lat: O.lat + northM / 111195,
    lon: O.lon + eastM / (111195 * Math.cos((O.lat * Math.PI) / 180))
});
const R = Config.photos.radiusM;
const VIEW = [O.lon - 0.01, O.lat - 0.01, O.lon + 0.01, O.lat + 0.01];
const BOUNDS = photoFetchBounds(VIEW, maxRadius(R) + 1);
const obj = (key, kind, pos) => ({ key, kind, ...pos });
const ph = (kind, pos) => ({ kind, ...pos });
const gaps = (objects, photos, extra = {}) => computePhotoGaps({ objects, photos, bounds: BOUNDS, radiusM: R, ...extra });

describe('computePhotoGaps', () => {
    it('Foto im Umkreis: vorhanden, sonst fehlt', () => {
        const s = gaps(
            [obj('node/1', 'fire_hydrant', at(0)), obj('node/2', 'fire_hydrant', at(500))],
            [ph('fire_hydrant', at(8))]
        );
        expect(s.get('node/1')).toBe(GAP_PRESENT);
        expect(s.get('node/2')).toBe(GAP_MISSING);
    });

    it('Grenze wie im Tooltip: Hydrant 12 m zählt, 13 m nicht; andere 30 m; Wachen 60 m', () => {
        expect(R.fire_hydrant).toBe(12);
        expect(R.suction_point).toBe(30);
        expect(R.fire_station).toBe(60);
        const s = gaps(
            [
                obj('a', 'fire_hydrant', at(0)),
                obj('b', 'fire_hydrant', at(200)),
                obj('c', 'fire_station', at(400)),
                obj('d', 'fire_station', at(600))
            ],
            [ph('fire_hydrant', at(11.9)), ph('fire_hydrant', at(213)), ph('fire_station', at(459)), ph('fire_station', at(661))]
        );
        expect([...s.values()]).toEqual([GAP_PRESENT, GAP_MISSING, GAP_PRESENT, GAP_MISSING]);
    });

    it('zwei Hydranten 20 m auseinander, ein Foto dazwischen: beide vorhanden (Entscheidung 08.12.)', () => {
        const s = gaps([obj('a', 'fire_hydrant', at(0)), obj('b', 'fire_hydrant', at(20))], [ph('fire_hydrant', at(10))]);
        expect(s.get('a')).toBe(GAP_PRESENT);
        expect(s.get('b')).toBe(GAP_PRESENT);
    });

    it('nur Fotos derselben Art zählen', () => {
        const s = gaps(
            [obj('h', 'fire_hydrant', at(0)), obj('w', 'water_tank', at(0, 5)), obj('d', 'defibrillator', at(0, 10))],
            [ph('defibrillator', at(0, 10)), ph('water_tank', at(0, 5))]
        );
        expect(s.get('h')).toBe(GAP_MISSING);
        expect(s.get('w')).toBe(GAP_PRESENT);
        expect(s.get('d')).toBe(GAP_PRESENT);
    });

    it('Objekte ohne fotografierbare Art und ungültige Positionen werden übergangen', () => {
        const s = gaps([obj('x', null, at(0)), obj('y', 'fire_hydrant', { lat: NaN, lon: 11 })], []);
        expect(s.size).toBe(0);
    });

    it('fehlgeschlagene Zelle im Umkreis: unbekannt statt fehlt; ein gefundenes Foto bleibt sicher', () => {
        const near = at(0);
        const failedCell = cellKey(cellsInRadius(near.lat, near.lon, R.fire_hydrant)[0]);
        const s = gaps(
            [obj('a', 'fire_hydrant', near), obj('b', 'fire_hydrant', at(5)), obj('c', 'fire_hydrant', at(800))],
            [ph('fire_hydrant', at(8))],
            { failedCells: [failedCell] }
        );
        expect(s.get('a')).toBe(GAP_PRESENT);
        expect(s.get('b')).toBe(GAP_PRESENT);
        expect(s.get('c')).toBe(GAP_MISSING);
        const t = gaps([obj('a', 'fire_hydrant', near)], [], { failedCells: [failedCell] });
        expect(t.get('a')).toBe(GAP_UNKNOWN);
    });

    it('Verzeichnis ohne Manifest: in seinem Gebiet unbekannt, ohne Gebiet überall', () => {
        const objects = [obj('in', 'fire_hydrant', at(0)), obj('out', 'fire_hydrant', at(800))];
        const area = [O.lon - 0.001, O.lat - 0.001, O.lon + 0.001, O.lat + 0.001];
        const s = gaps(objects, [], { failedPublishers: [{ bbox: area }] });
        expect(s.get('in')).toBe(GAP_UNKNOWN);
        expect(s.get('out')).toBe(GAP_MISSING);
        // Umkreis berührt das Gebiet von außen (Hydrant 8 m vor dem Rand): auch unbekannt
        const edge = at(0, (0.001 + 8 / (111195 * Math.cos((O.lat * Math.PI) / 180))) * 111195 * Math.cos((O.lat * Math.PI) / 180));
        expect(gaps([obj('edge', 'fire_hydrant', edge)], [], { failedPublishers: [{ bbox: area }] }).get('edge')).toBe(GAP_UNKNOWN);
        const all = gaps(objects, [], { failedPublishers: [{ bbox: null }] });
        expect([...all.values()]).toEqual([GAP_UNKNOWN, GAP_UNKNOWN]);
    });

    it('Umkreis reicht über das abgefragte Rechteck hinaus: unbekannt', () => {
        const bounds = [O.lon - 0.001, O.lat - 0.001, O.lon + 0.001, O.lat + 0.001];
        const s = computePhotoGaps({
            objects: [obj('mid', 'fire_hydrant', at(0)), obj('rand', 'fire_hydrant', at(100))],
            photos: [],
            bounds,
            radiusM: R
        });
        expect(s.get('mid')).toBe(GAP_MISSING);
        expect(s.get('rand')).toBe(GAP_UNKNOWN);
        expect(computePhotoGaps({ objects: [obj('x', 'fire_hydrant', at(0))], photos: [] }).get('x')).toBe(GAP_UNKNOWN);
    });

    it('photoFetchBounds: jedes Objekt im Ausschnitt hat seinen ganzen Umkreis im Rechteck', () => {
        const corners = [
            { lat: VIEW[3], lon: VIEW[0] },
            { lat: VIEW[3], lon: VIEW[2] },
            { lat: VIEW[1], lon: VIEW[0] },
            { lat: VIEW[1], lon: VIEW[2] }
        ];
        const s = gaps(corners.map((p, i) => obj(`k${i}`, 'fire_station', p)), []);
        expect([...s.values()].every((v) => v === GAP_MISSING)).toBe(true);
    });
});

describe('countPhotoGaps', () => {
    it('zählt gesamt und je Art, nur im sichtbaren Ausschnitt, jedes Objekt einmal', () => {
        const objects = [
            obj('a', 'fire_hydrant', at(0)),
            obj('b', 'fire_hydrant', at(100)),
            obj('c', 'defibrillator', at(200)),
            obj('d', 'fire_hydrant', at(5000)), // außerhalb des Ausschnitts
            obj('a', 'fire_hydrant', at(0)), // doppelt
            obj('e', null, at(0))
        ];
        const states = new Map([
            ['a', GAP_PRESENT],
            ['b', GAP_MISSING],
            ['c', GAP_UNKNOWN],
            ['d', GAP_MISSING]
        ]);
        const view = [O.lon - 0.005, O.lat - 0.005, O.lon + 0.005, O.lat + 0.005];
        expect(countPhotoGaps(objects, states, view)).toEqual({
            total: 3,
            present: 1,
            missing: 1,
            unknown: 1,
            byKind: {
                fire_hydrant: { total: 2, present: 1, missing: 1, unknown: 0 },
                defibrillator: { total: 1, present: 0, missing: 0, unknown: 1 }
            }
        });
        expect(countPhotoGaps(objects, states).total).toBe(4);
    });
});

describe('Checkliste und Tooltip sagen dasselbe', () => {
    it('vorhanden genau dann, wenn photosNear() mit demselben Radius etwas findet', async () => {
        // Zufällige, aber feste Lage (einfacher LCG): 60 Objekte, 40 Fotos in 600 m × 600 m
        let seed = 42;
        const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
        const kinds = ['fire_hydrant', 'water_tank', 'fire_station'];
        const objects = Array.from({ length: 60 }, (_, i) => obj(`n${i}`, kinds[i % 3], at(rnd() * 600 - 300, rnd() * 600 - 300)));
        const photos = Array.from({ length: 40 }, (_, i) => ({
            id: i.toString(16).padStart(16, '0'),
            kind: kinds[i % 3],
            w: 10,
            h: 10,
            ...at(rnd() * 600 - 300, rnd() * 600 - 300)
        }));

        const base = 'https://wehr.example.org/fotos/';
        const cells = {};
        const indexes = {};
        for (const p of photos) {
            const key = cellKey(cellOf(p.lat, p.lon));
            (cells[key] ??= {})[p.kind] = (cells[key][p.kind] ?? 0) + 1;
            (indexes[`${base}z18/${key}/index.json`] ??= { cell: key, photos: [] }).photos.push(p);
        }
        const files = {
            [`${base}manifest.json`]: {
                format: 'open-object-photos/1', publisher: 'FF Test', contact: 'x@example.org', license: 'CC0-1.0',
                zoom: 18, bbox: [O.lon - 0.01, O.lat - 0.01, O.lon + 0.01, O.lat + 0.01], cells
            },
            ...indexes
        };
        const fetch = async (url) => ({ ok: url in files, status: url in files ? 200 : 404, json: async () => files[url] });
        const reader = new PhotoReader({ publishers: [{ name: 'FF Test', url: base }], fetch });
        await reader.loadManifestsFor(BOUNDS);

        const res = await reader.photosInBounds(BOUNDS);
        expect(res.failedCells).toEqual([]);
        const states = computePhotoGaps({ objects, photos: res.photos, bounds: BOUNDS, radiusM: R, ...res });

        let present = 0;
        for (const o of objects) {
            const near = await reader.photosNear({ lat: o.lat, lon: o.lon, kind: o.kind, radiusM: R[o.kind] });
            const expected = near.length ? GAP_PRESENT : GAP_MISSING;
            expect(states.get(o.key), `${o.key} ${o.kind}`).toBe(expected);
            if (near.length) present++;
        }
        // Die Stichprobe muss beide Fälle enthalten, sonst sagt der Vergleich nichts
        expect(present).toBeGreaterThan(3);
        expect(objects.length - present).toBeGreaterThan(3);
        // Abstände nachrechnen (Plausibilität der Zufallslage)
        expect(Math.max(...objects.map((o) => distanceM(O.lat, O.lon, o.lat, o.lon)))).toBeLessThan(450);
    });
});

describe('photoCoverage', () => {
    const view = [11.33, 49.54, 11.35, 49.56];
    const ok = (bbox) => ({ status: 'ok', manifest: { bbox } });
    it('maßgeblich ist das Gebiet im Manifest, nicht das Weltgebiet der Registry', () => {
        const pubs = [{ url: 'a/', bbox: [-180, -90, 180, 90] }];
        expect(photoCoverage(pubs, new Map([['a/', ok([11.0, 49.4, 11.36, 49.57])]]), view)).toBe(true);
        expect(photoCoverage(pubs, new Map([['a/', ok([13.0, 52.0, 13.1, 52.1])]]), view)).toBe(false);
        // Leeres Verzeichnis (kein bbox im Manifest)
        expect(photoCoverage(pubs, new Map([['a/', ok(null)]]), view)).toBe(false);
    });
    it('fehlendes oder ladendes Manifest zählt als „vielleicht“, Testverzeichnisse und fremde Gebiete nicht', () => {
        expect(photoCoverage([{ url: 'a/', bbox: null }], new Map([['a/', { status: 'error' }]]), view)).toBe(true);
        expect(photoCoverage([{ url: 'a/', bbox: null }], new Map(), view)).toBe(true);
        expect(photoCoverage([{ url: 'a/', bbox: null }], new Map([['a/', { status: 'error', skipped: true }]]), view)).toBe(false);
        expect(photoCoverage([{ url: 'a/', bbox: null, test: true }], new Map(), view)).toBe(false);
        expect(photoCoverage([{ url: 'a/', bbox: [0, 0, 1, 1] }], new Map(), view)).toBe(false);
        expect(photoCoverage(null, new Map(), view)).toBe(false);
    });
});

describe('markerGapState', () => {
    const states = new Map([['node:1', GAP_PRESENT], ['node:2', GAP_MISSING], ['node:3', GAP_PRESENT], ['node:4', GAP_UNKNOWN]]);
    it('einzelner Marker: sein Zustand, sonst null', () => {
        expect(markerGapState('node:2', {}, states)).toBe(GAP_MISSING);
        expect(markerGapState('node:9', {}, states)).toBe(null);
    });
    it('Bündel: fehlt, sobald eines fehlt; vorhanden nur, wenn alle vorhanden', () => {
        const cluster = (...ids) => ({ isHydrantCluster: true, clusterMembers: ids.map((id) => ({ type: 'node', id })) });
        expect(markerGapState('node:1', cluster(1, 2), states)).toBe(GAP_MISSING);
        expect(markerGapState('node:1', cluster(1, 3), states)).toBe(GAP_PRESENT);
        expect(markerGapState('node:1', cluster(1, 4), states)).toBe(GAP_UNKNOWN);
        expect(markerGapState('node:7', cluster(7, 8), states)).toBe(null);
    });
});

describe('loadManifestsForBounds', () => {
    const base = 'https://ff-test.github.io/fotos/';
    const manifest = {
        format: 'open-object-photos/1', publisher: 'FF Test', contact: 'x@example.org', license: 'CC0-1.0',
        zoom: 18, bbox: VIEW, cells: {}
    };
    // Manifest-Abruf, der erst auf release() antwortet und bei Abbruch mit AbortError endet
    function slowFetch() {
        const calls = [];
        const fetch = (url, { signal } = {}) => new Promise((resolve, reject) => {
            const call = { url, release: () => resolve({ ok: true, status: 200, json: async () => manifest }) };
            calls.push(call);
            signal?.addEventListener('abort', () => reject(new DOMException('abgebrochen', 'AbortError')), { once: true });
        });
        return { fetch, calls };
    }

    it('lädt neu, wenn ein übernommenes Laden einer abgebrochenen Abfrage verworfen wurde (Codex #332)', async () => {
        const { fetch, calls } = slowFetch();
        const reader = new PhotoReader({ publishers: [{ name: 'FF Test', url: base }], fetch });
        const first = new AbortController();
        const firstRun = reader.loadManifestsFor(BOUNDS, first.signal);
        await Promise.resolve();
        expect(calls).toHaveLength(1);

        // Zweite Prüfung startet, bricht die erste ab und übernimmt deren laufendes Laden
        const second = new AbortController();
        first.abort();
        const run = loadManifestsForBounds(reader, BOUNDS, second.signal);
        await firstRun;
        await vi.waitFor(() => expect(calls).toHaveLength(2));
        calls[1].release();
        await run;
        expect(reader.manifests.get(base)?.status).toBe('ok');

        // Ohne Wiederholung bliebe das Verzeichnis ohne Eintrag (so meldete es photosInBounds als ausgefallen)
        const { fetch: fetch2 } = slowFetch();
        const plain = new PhotoReader({ publishers: [{ name: 'FF Test', url: base }], fetch: fetch2 });
        const a = new AbortController();
        const aRun = plain.loadManifestsFor(BOUNDS, a.signal);
        await Promise.resolve();
        a.abort();
        await plain.loadManifestsFor(BOUNDS, new AbortController().signal);
        await aRun;
        expect(plain.manifests.has(base)).toBe(false);
    });

    it('ruft nur einmal auf, wenn alle Manifeste da sind, und übergeht Testverzeichnisse und fremde Gebiete', async () => {
        const fetch = async () => ({ ok: true, status: 200, json: async () => manifest });
        const reader = new PhotoReader({
            publishers: [
                { name: 'FF Test', url: base },
                { name: 'Test', url: 'https://t.github.io/x/', test: true },
                { name: 'Fern', url: 'https://f.github.io/x/', bbox: [0, 0, 1, 1] }
            ],
            fetch
        });
        const spy = vi.spyOn(reader, 'loadManifestsFor');
        await loadManifestsForBounds(reader, BOUNDS);
        expect(spy).toHaveBeenCalledTimes(1);
    });

    it('gibt nach drei Versuchen auf und bricht mit dem Signal ab', async () => {
        const reader = { publishers: [{ url: base, bbox: null }], manifests: new Map(), loadManifestsFor: vi.fn(async () => {}) };
        await loadManifestsForBounds(reader, BOUNDS);
        expect(reader.loadManifestsFor).toHaveBeenCalledTimes(3);
        const ctrl = new AbortController();
        reader.loadManifestsFor = vi.fn(async () => ctrl.abort());
        await expect(loadManifestsForBounds(reader, BOUNDS, ctrl.signal)).rejects.toThrow();
        expect(reader.loadManifestsFor).toHaveBeenCalledTimes(1);
    });
});

describe('combineGapStates (Wachen-Cluster im Export)', () => {
    it('ein Foto bei einem Mitglied genügt', () => {
        expect(combineGapStates([GAP_MISSING, GAP_PRESENT])).toBe(GAP_PRESENT);
        expect(combineGapStates([GAP_UNKNOWN, GAP_PRESENT])).toBe(GAP_PRESENT);
    });
    it('„fehlt“ nur, wenn es bei allen sicher fehlt', () => {
        expect(combineGapStates([GAP_MISSING, GAP_MISSING])).toBe(GAP_MISSING);
        expect(combineGapStates([GAP_MISSING, GAP_UNKNOWN])).toBe(GAP_UNKNOWN);
    });
    it('ohne Zustand bleibt es offen', () => {
        expect(combineGapStates([undefined])).toBeUndefined();
        expect(combineGapStates([])).toBeUndefined();
        expect(combineGapStates([undefined, GAP_MISSING])).toBe(GAP_MISSING);
    });
});
