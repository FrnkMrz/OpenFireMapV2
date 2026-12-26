// @vitest-environment jsdom
import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest';
import { Config } from '../src/js/config.js';
import { State } from '../src/js/state.js';
import {
    photoKindFor,
    formatPhotoDate,
    contactHref,
    photoButtonHtml,
    hasPhotosNear,
    isPhotosOn,
    decorateMarkerTooltip,
    parsePhotoLink,
    normalizeBearing,
    bearingCompassSvg,
    relativePosition,
    compassDirection,
    compassDot,
    _testing,
    cameraDistanceM,
    loadPhotoManifests
} from '../src/js/photos/photos.js';
import { PhotoReader } from '../src/js/photos/vendor/reader/index.js';

// Rollhofen-Beispiel: ein Hydrant, das Foto liegt ~8 m entfernt
const HYDRANT = { lat: 49.5480, lon: 11.3400 };
const PHOTO = { id: 'a1b2c3d4e5f60718', kind: 'fire_hydrant', lat: 49.54807, lon: 11.34001, w: 1600, h: 1200, date: '2026-12-06', bearing: 90 };

async function readerWithPhoto(photo = PHOTO) {
    const { cellKey, cellOf } = await import('../src/js/photos/vendor/core/geo.js');
    const key = cellKey(cellOf(photo.lat, photo.lon, 18));
    const base = 'https://ff-rollhofen.github.io/fotos/';
    const files = {
        [`${base}manifest.json`]: {
            format: 'open-object-photos/1', publisher: 'FF Rollhofen', contact: 'feuerwehr@example.org', license: 'CC0-1.0',
            zoom: 18, bbox: [photo.lon, photo.lat, photo.lon, photo.lat], updated: '2026-12-07T00:00:00Z',
            cells: { [key]: { [photo.kind]: 1 } }
        },
        [`${base}z18/${key}/index.json`]: { cell: key, photos: [photo] }
    };
    const fetch = vi.fn(async (url) => ({ ok: url in files, status: url in files ? 200 : 404, json: async () => files[url] }));
    const reader = new PhotoReader({ publishers: [{ name: 'FF Rollhofen', url: base, bbox: [11.32, 49.53, 11.37, 49.57] }], fetch });
    await reader.loadManifestsFor([11.33, 49.54, 11.35, 49.56]);
    return { reader, fetch };
}

function fakeMarker(ctx) {
    let content = ctx.baseHtml;
    const node = document.createElement('div');
    const tooltip = { getContent: () => content, getElement: () => node };
    return {
        __ofmPhotoCtx: ctx,
        getTooltip: () => tooltip,
        isTooltipOpen: () => true,
        setTooltipContent(html) {
            content = html;
            node.innerHTML = html;
        },
        get content() {
            return content;
        }
    };
}

beforeEach(() => {
    _testing.reset();
    localStorage.clear();
    State.keyboardTooltipMarker = null;
});

describe('photoKindFor', () => {
    it('ordnet Wache, Defibrillator, Hydrant, Ansaugpunkt und Zisterne zu, sonst null', () => {
        expect(photoKindFor({ isStation: true, tags: {} })).toBe('fire_station');
        expect(photoKindFor({ isDefib: true, tags: {} })).toBe('defibrillator');
        expect(photoKindFor({ tags: { emergency: 'fire_hydrant' } })).toBe('fire_hydrant');
        expect(photoKindFor({ tags: { emergency: 'suction_point' } })).toBe('suction_point');
        expect(photoKindFor({ tags: { emergency: 'water_tank' } })).toBe('water_tank');
        expect(photoKindFor({ tags: { emergency: 'water_tank', man_made: 'storage_tank' } })).toBe('water_tank');
        expect(photoKindFor({ tags: { emergency: 'fire_water_pond' } })).toBeNull();
        expect(photoKindFor({ tags: { emergency: 'cistern' } })).toBeNull();
    });
});

describe('Formatierung', () => {
    it('formatiert das Aufnahmedatum je Sprache, Unbekanntes bleibt', () => {
        expect(formatPhotoDate('2026-12-06', 'de')).toBe('06.12.2026');
        expect(formatPhotoDate('irgendwann', 'de')).toBe('irgendwann');
        expect(formatPhotoDate(null, 'de')).toBe('');
    });

    it('macht aus dem Kontakt nur sichere Links', () => {
        expect(contactHref('feuerwehr@example.org', 'abc')).toMatch(/^mailto:feuerwehr@example\.org\?subject=/);
        expect(contactHref('https://ff.example.org/kontakt', 'abc')).toBe('https://ff.example.org/kontakt');
        expect(contactHref('javascript:alert(1)', 'abc')).toBeNull();
        expect(contactHref('a@b.de?cc=x@y.de', 'abc')).toBeNull();
        expect(contactHref(undefined, 'abc')).toBeNull();
    });

    it('Knopf nennt die Anzahl', () => {
        const html = photoButtonHtml(3);
        expect(html).toContain('data-ofm-photos="1"');
        expect(html).toContain('(3)');
    });
});

describe('compassDirection', () => {
    const object = { lat: 49.5, lon: 11.3 };
    const south = (m) => ({ lat: 49.5 - m / 111195, lon: 11.3, photoBearingDeg: null });

    it('nimmt die gespeicherte Blickrichtung, auch 0° und nah am Objekt', () => {
        expect(compassDirection({ ...south(2), photoBearingDeg: 0 }, object)).toEqual({ deg: 0, estimated: false });
        expect(compassDirection({ ...south(20), photoBearingDeg: 249.4 }, object)).toEqual({ deg: 249, estimated: false });
    });

    it('zeigt ohne Blickrichtung die Richtung zum Objekt, aber erst ab dem Mindestabstand', () => {
        expect(compassDirection(south(20), object)).toEqual({ deg: 0, estimated: true });
        expect(compassDirection({ lat: 49.5, lon: 11.3003, photoBearingDeg: null }, object)).toEqual({ deg: 270, estimated: true });
        expect(compassDirection(south(5), object)).toBeNull();
        expect(compassDirection(south(20), null)).toBeNull();
    });

    it('zeichnet den Ersatz gestrichelt und ohne Blickkegel', () => {
        expect(bearingCompassSvg(30, '#2563eb', null, 50, true)).toContain('stroke-dasharray');
        expect(bearingCompassSvg(30, '#2563eb', null, 50, true)).not.toContain('fill-opacity');
        expect(bearingCompassSvg(30)).not.toContain('stroke-dasharray');
    });
});

describe('Einstellung und Notbremse', () => {
    it('ist standardmäßig aus', () => {
        expect(isPhotosOn()).toBe(false);
        localStorage.setItem(Config.photos.storageKey, '1');
        expect(isPhotosOn()).toBe(true);
    });

    it('Notbremse schaltet alles ab, auch wenn die Person es eingeschaltet hat', () => {
        localStorage.setItem(Config.photos.storageKey, '1');
        const before = Config.photos.enabled;
        Config.photos.enabled = false;
        try {
            expect(isPhotosOn()).toBe(false);
        } finally {
            Config.photos.enabled = before;
        }
    });
});

describe('hasPhotosNear / decorateMarkerTooltip', () => {
    it('meldet Fotos nur, wenn eingeschaltet und ein Manifest welche nennt', async () => {
        const { reader } = await readerWithPhoto();
        _testing.setReader(reader);
        const ctx = { ...HYDRANT, kind: 'fire_hydrant' };
        expect(hasPhotosNear(ctx)).toBe(false); // Einstellung aus
        localStorage.setItem(Config.photos.storageKey, '1');
        expect(hasPhotosNear(ctx)).toBe(true);
        expect(hasPhotosNear({ ...ctx, kind: 'defibrillator' })).toBe(false);
        expect(hasPhotosNear({ ...ctx, kind: null })).toBe(false);
    });

    it('zeigt den Knopf erst, wenn wirklich ein Foto im Umkreis liegt, und lädt dafür keine Bilder', async () => {
        const { reader, fetch } = await readerWithPhoto();
        _testing.setReader(reader);
        localStorage.setItem(Config.photos.storageKey, '1');
        const marker = fakeMarker({ ...HYDRANT, kind: 'fire_hydrant', title: 'Hydrant', baseHtml: '<div>Details</div>' });
        decorateMarkerTooltip(marker);
        await vi.waitFor(() => expect(marker.content).toContain('data-ofm-photos'));
        expect(marker.content.startsWith('<div>Details</div>')).toBe(true);
        expect(marker.__ofmPhotoCtx.photos).toHaveLength(1);
        expect(fetch.mock.calls.map(([u]) => u).every((u) => u.endsWith('.json'))).toBe(true);
    });

    it('kein Knopf, wenn das Foto zwar in der Zelle, aber außerhalb des Radius liegt', async () => {
        // Gleiche Zelle wie der Hydrant, Foto aber 44 m entfernt (Hydranten-Radius 12 m)
        const far = { ...PHOTO, lat: HYDRANT.lat - 0.0004, lon: HYDRANT.lon };
        const { reader } = await readerWithPhoto(far);
        _testing.setReader(reader);
        localStorage.setItem(Config.photos.storageKey, '1');
        const marker = fakeMarker({ ...HYDRANT, kind: 'fire_hydrant', title: 'Hydrant', baseHtml: '<div>Details</div>' });
        // Vorbedingung: das Manifest allein meldet hier Fotos, erst der Zellindex klärt den Abstand
        expect(hasPhotosNear(marker.__ofmPhotoCtx)).toBe(true);
        decorateMarkerTooltip(marker);
        await new Promise((r) => setTimeout(r, 20));
        expect(marker.content).toBe('<div>Details</div>');
    });

    it('entfernt den Knopf wieder, wenn Objektfotos ausgeschaltet werden', async () => {
        const { reader } = await readerWithPhoto();
        _testing.setReader(reader);
        localStorage.setItem(Config.photos.storageKey, '1');
        const marker = fakeMarker({ ...HYDRANT, kind: 'fire_hydrant', title: 'Hydrant', baseHtml: '<div>Details</div>' });
        decorateMarkerTooltip(marker);
        await vi.waitFor(() => expect(marker.content).toContain('data-ofm-photos'));
        localStorage.setItem(Config.photos.storageKey, '0');
        decorateMarkerTooltip(marker);
        expect(marker.content).toBe('<div>Details</div>');
    });
});

describe('Frischer Verzeichnisstand', () => {
    it('fragt bei jedem Verzeichnisabruf beim Server nach (kein 10-min-Zwischenspeicher von GitHub Pages)', async () => {
        const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}'));
        try {
            await _testing.revalidatingFetch('https://ff-rollhofen.github.io/fotos/manifest.json', { credentials: 'omit', mode: 'cors' });
            expect(spy).toHaveBeenCalledWith('https://ff-rollhofen.github.io/fotos/manifest.json', { credentials: 'omit', mode: 'cors', cache: 'no-cache' });
        } finally {
            spy.mockRestore();
        }
    });

    it('lädt nichts von nicht freigegebenen Hosts (Registry könnte beliebige Verzeichnisse nennen)', async () => {
        const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}'));
        try {
            await expect(_testing.revalidatingFetch('https://attacker.github.io/manifest.json')).rejects.toThrow(/nicht freigegeben/);
            await expect(_testing.revalidatingFetch('http://ff-rollhofen.github.io/fotos/manifest.json')).rejects.toThrow();
            await expect(_testing.revalidatingFetch('https://ff-rollhofen.github.io.evil.example/x')).rejects.toThrow();
            expect(spy).not.toHaveBeenCalled();
        } finally {
            spy.mockRestore();
        }
    });

    it('legt den Leser nach refreshMs neu an, vorher nicht', () => {
        const first = _testing.getReader();
        expect(_testing.getReader()).toBe(first);
        _testing.setReader(first, Date.now() - Config.photos.refreshMs - 1);
        const second = _testing.getReader();
        expect(second).not.toBe(first);
        expect(_testing.getReader()).toBe(second);
    });

    it('verwirft einen älteren Stand, wenn ein Bild fehlt, aber nicht gleich wieder', () => {
        const old = _testing.getReader();
        _testing.setReader(old, Date.now() - 60 * 1000);
        _testing.dropReader();
        expect(_testing.getReader()).not.toBe(old);
        const fresh = _testing.getReader();
        _testing.dropReader(); // gerade erst geladen: kein zweites Neuladen
        expect(_testing.getReader()).toBe(fresh);
    });
});

describe('loadPhotoManifests', () => {
    const BASE = 'https://ff-rollhofen.github.io/fotos/';
    const BOX = [11.33, 49.54, 11.35, 49.56];
    const manifest = {
        format: 'open-object-photos/1', publisher: 'FF Rollhofen', contact: 'x@example.org', license: 'CC0-1.0',
        zoom: 18, bbox: BOX, cells: {}
    };
    const use = (fetch) => {
        const reader = new PhotoReader({ publishers: [{ name: 'FF Rollhofen', url: BASE }], fetch });
        _testing.setReader(reader);
        return reader;
    };
    const good = async () => ({ ok: true, status: 200, json: async () => manifest });
    afterEach(() => vi.useRealTimers());

    it('lädt neu, wenn eine abgebrochene Abfrage den gemeinsamen Abruf mitgenommen hat (Codex #332)', async () => {
        const fetch = vi.fn((url, { signal }) => new Promise((resolve, reject) => {
            signal.addEventListener('abort', () => reject(new DOMException('abgebrochen', 'AbortError')), { once: true });
            if (fetch.mock.calls.length > 1) good().then(resolve); // der erste Abruf hängt bis zum Abbruch
        }));
        const reader = use(fetch);
        const first = new AbortController();
        const a = loadPhotoManifests(BOX, first.signal);
        const b = loadPhotoManifests(BOX, new AbortController().signal);
        await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
        first.abort();
        await expect(a).rejects.toMatchObject({ name: 'AbortError' });
        expect(await b).toBe(reader);
        expect(reader.manifests.get(BASE).status).toBe('ok');
        expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('versucht ein ausgefallenes Verzeichnis erst nach registryRetryMs erneut, mit force sofort', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        let online = false;
        const fetch = vi.fn(async () => {
            if (!online) throw new TypeError('offline');
            return good();
        });
        const reader = use(fetch);
        await loadPhotoManifests(BOX);
        await loadPhotoManifests(BOX);
        expect(fetch).toHaveBeenCalledTimes(1);
        await loadPhotoManifests(BOX, undefined, { force: true });
        expect(fetch).toHaveBeenCalledTimes(2);

        online = true;
        vi.setSystemTime(Date.now() + Config.photos.registryRetryMs - 1);
        await loadPhotoManifests(BOX);
        expect(reader.manifests.get(BASE).status).toBe('error');
        vi.setSystemTime(Date.now() + 1);
        await loadPhotoManifests(BOX);
        expect(reader.manifests.get(BASE).status).toBe('ok');
        expect(fetch).toHaveBeenCalledTimes(3);
    });
});

describe('cameraDistanceM', () => {
    it('nennt den Abstand der Kamera, auch wenn der Leser bis zum Objekt misst', () => {
        const ctx = { lat: 49.5, lon: 11.3 };
        const camera = { lat: 49.5 + 50 / 111195, lon: 11.3 };
        expect(cameraDistanceM(ctx, { ...camera, object: ctx, distanceM: 0 })).toBe(50);
        expect(cameraDistanceM(null, { ...camera, distanceM: 7.6 })).toBe(8);
    });
});

describe('CSP', () => {
    it('erlaubt für Bilder und Abrufe genau die freigegebenen Foto-Hosts, keine Platzhalter', async () => {
        const { readFileSync } = await import('node:fs');
        const html = readFileSync(`${process.cwd()}/index.html`, 'utf8');
        const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
        const sources = (name) => (csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(name)) ?? '').split(/\s+/);
        const expected = Config.photos.allowedHosts.map((h) => `https://${h}`).sort();
        for (const name of ['img-src', 'connect-src']) {
            // Quellen mit Platzhalter (*.github.io) gelten ebenfalls als GitHub Pages und fallen so im Vergleich auf
            const isGithubPages = (src) => {
                try { return new URL(src.replace('*.', 'wildcard.')).hostname.endsWith('.github.io'); } catch { return false; }
            };
            expect(sources(name).filter(isGithubPages).sort()).toEqual(expected);
        }
        expect(Config.photos.allowedHosts).toContain(new URL(Config.photos.registryUrl).hostname);
    });
});
