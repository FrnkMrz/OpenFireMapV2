// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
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
    compassDot,
    _testing
} from '../src/js/photos/photos.js';
import { PhotoReader } from '../src/js/photos/vendor/reader/index.js';

// Rollhofen-Beispiel: ein Hydrant, das Foto liegt 12 m entfernt
const HYDRANT = { lat: 49.5480, lon: 11.3400 };
const PHOTO = { id: 'a1b2c3d4e5f60718', kind: 'fire_hydrant', lat: 49.54811, lon: 11.34001, w: 1600, h: 1200, date: '2026-12-06', bearing: 90 };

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
        // Gleiche Zelle wie der Hydrant, Foto aber 44 m entfernt (Hydranten-Radius 30 m)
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
            await _testing.revalidatingFetch('https://x.github.io/manifest.json', { credentials: 'omit', mode: 'cors' });
            expect(spy).toHaveBeenCalledWith('https://x.github.io/manifest.json', { credentials: 'omit', mode: 'cors', cache: 'no-cache' });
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

describe('CSP', () => {
    it('erlaubt GitHub Pages für Bilder und Abrufe (Verzeichnisse und Registry)', async () => {
        const { readFileSync } = await import('node:fs');
        const html = readFileSync(`${process.cwd()}/index.html`, 'utf8');
        const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
        const directive = (name) => csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(name)) ?? '';
        expect(directive('img-src')).toContain('https://*.github.io');
        expect(directive('connect-src')).toContain('https://*.github.io');
        expect(new URL(Config.photos.registryUrl).hostname.endsWith('.github.io')).toBe(true);
    });
});

describe('parsePhotoLink', () => {
    it('liest Art und Foto-Kennung aus ?photo=, sonst null', () => {
        expect(parsePhotoLink('?photo=fire_hydrant.0123456789abcdef')).toEqual({ kind: 'fire_hydrant', id: '0123456789abcdef' });
        expect(parsePhotoLink('?x=1&photo=suction_point.aaaaaaaaaaaaaaaa')).toEqual({ kind: 'suction_point', id: 'aaaaaaaaaaaaaaaa' });
        expect(parsePhotoLink('?photo=water_tank.bbbbbbbbbbbbbbbb')).toEqual({ kind: 'water_tank', id: 'bbbbbbbbbbbbbbbb' });
        for (const bad of ['', '?photo=', '?photo=auto.0123456789abcdef', '?photo=fire_hydrant.0123', '?photo=fire_hydrant.0123456789ABCDEF', '?photo=fire_hydrant.0123456789abcdef0', null]) {
            expect(parsePhotoLink(bad)).toBeNull();
        }
    });
});

describe('Kompass', () => {
    it('normalisiert die Blickrichtung auf 0–359 Grad', () => {
        expect(normalizeBearing(248.9)).toBe(249);
        expect(normalizeBearing(359.6)).toBe(0);
        expect(normalizeBearing(-90)).toBe(270);
        for (const bad of [null, undefined, NaN, '90']) expect(normalizeBearing(bad)).toBeNull();
    });
    it('Blickrichtung oben: dreht die Rose um −Richtung per SVG-Attribut, lässt nur Hex-Farben zu', () => {
        expect(bearingCompassSvg(249)).toContain('rotate(111 24 24)');
        expect(bearingCompassSvg(0)).toContain('rotate(0 24 24)');
        // N steht bei Blick nach Osten links (Westen des Bildes), bei Blick nach Süden unten
        const nPos = (deg) => /<text x="([\d.]+)" y="([\d.]+)"/.exec(bearingCompassSvg(deg)).slice(1).map(Number);
        expect(nPos(90)[0]).toBeLessThan(15);
        expect(nPos(180)[1]).toBeGreaterThan(33);
        expect(bearingCompassSvg(90, 'red" onload="x')).not.toContain('onload');
        expect(bearingCompassSvg(90)).not.toContain('style=');
    });
});

describe('Roter Punkt im Kompass', () => {
    it('Abstand und Richtung zwischen zwei Punkten', () => {
        const north = relativePosition({ lat: 49.5, lon: 11.3 }, { lat: 49.5 + 30 / 111195, lon: 11.3 });
        expect(north.distanceM).toBeCloseTo(30, 0);
        expect(north.bearingDeg).toBeCloseTo(0, 0);
        const east = relativePosition({ lat: 49.5, lon: 11.3 }, { lat: 49.5, lon: 11.3 + 0.001 });
        expect(east.bearingDeg).toBeCloseTo(90, 0);
        expect(relativePosition({ lat: 1, lon: 2 }, null)).toBeNull();
    });
    it('Wurzel-Maßstab innen, am Ring jenseits der Reichweite', () => {
        expect(compassDot({ distanceM: 0, bearingDeg: 0 }, 50)).toEqual({ x: 24, y: 24, outside: false });
        expect(compassDot({ distanceM: 50, bearingDeg: 0 }, 50)).toEqual({ x: 24, y: 6, outside: false });
        expect(compassDot({ distanceM: 12.5, bearingDeg: 90 }, 50)).toEqual({ x: 33, y: 24, outside: false });
        expect(compassDot({ distanceM: 400, bearingDeg: 180 }, 50)).toEqual({ x: 24, y: 45, outside: true });
    });
    it('zeichnet den Punkt nur mit eigener Position', () => {
        expect(bearingCompassSvg(90)).not.toContain('#dc2626');
        expect(bearingCompassSvg(90, '#2563eb', { distanceM: 10, bearingDeg: 45 })).toContain('fill="#dc2626"');
        expect(bearingCompassSvg(90, '#2563eb', { distanceM: 500, bearingDeg: 45 })).toContain('stroke="#dc2626"');
        // Du stehst in Blickrichtung: Punkt oben, egal wohin das Foto zeigt
        const dot = (deg) => /<circle cx="([\d.]+)" cy="([\d.]+)" r="3.5"/.exec(bearingCompassSvg(deg, '#2563eb', { distanceM: 50, bearingDeg: deg })).slice(1).map(Number);
        expect(dot(250)).toEqual([24, 6]);
        expect(dot(10)).toEqual([24, 6]);
    });
});
