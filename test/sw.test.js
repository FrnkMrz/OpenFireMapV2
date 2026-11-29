import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';

const source = readFileSync(resolve(__dirname, '../public/sw.js'), 'utf8');
const ORIGIN = 'https://openfiremap.org';

function loadServiceWorker() {
    const listeners = {};
    const networkResponse = { status: 200, clone() { return this; } };
    const cache = { match: vi.fn(async () => undefined), put: vi.fn(async () => {}) };
    const fetch = vi.fn(async () => networkResponse);
    vm.runInNewContext(source, {
        URL,
        console,
        self: {
            location: { origin: ORIGIN },
            addEventListener: (type, fn) => { listeners[type] = fn; },
        },
        caches: { open: vi.fn(async () => cache) },
        fetch,
    });

    function request(path, { mode = 'same-origin', method = 'GET', headers = new Map() } = {}) {
        const request = { url: new URL(path, ORIGIN).href, mode, method, headers };
        const event = { request, respondWith: vi.fn(), waitUntil: vi.fn() };
        listeners.fetch(event);
        return {
            ...event,
            response: event.respondWith.mock.calls[0]?.[0],
            background: event.waitUntil.mock.calls[0]?.[0],
        };
    }

    return { cache, fetch, networkResponse, request };
}

describe('Service Worker: App-Hülle und statische Dateien', () => {
    let sw;
    beforeEach(() => {
        sw = loadServiceWorker();
    });

    it('legt die App-Hülle (/) als /index.html ab', async () => {
        expect(await sw.request('/', { mode: 'navigate' }).response).toBe(sw.networkResponse);
        expect(sw.cache.put).toHaveBeenCalledWith('/index.html', sw.networkResponse);
    });

    it('liefert die App-Hülle bei einem Netzfehler auf der Hauptseite', async () => {
        const shell = { offline: true };
        sw.fetch.mockRejectedValue(new Error('offline'));
        sw.cache.match.mockResolvedValue(shell);
        expect(await sw.request('/index.html', { mode: 'navigate' }).response).toBe(shell);
    });

    it.each([
        ['/status/', { mode: 'navigate' }],
        ['/help/map/', { mode: 'navigate' }],
        ['/assets/vendor/leaflet.js', { method: 'HEAD' }],
        ['/assets/vendor/leaflet.js', { method: 'POST' }],
        ['https://tile.opentopomap.org/14/8802/5605.png', {}],
        ['https://tile.bayernwolke.de/14/8802/5605.png', {}],
        ['/archive.pmtiles', {}],
        ['/assets/fonts/data.woff2', { headers: new Map([['range', 'bytes=0-15']]) }],
    ])('lässt den Browser den Abruf für %s selbst behandeln', (path, options) => {
        const event = sw.request(path, options);
        expect(event.respondWith).not.toHaveBeenCalled();
        expect(sw.fetch).not.toHaveBeenCalled();
        expect(sw.cache.match).not.toHaveBeenCalled();
    });

    it('liefert ein ungehashtes Asset aus dem Cache und aktualisiert es im Hintergrund', async () => {
        const stale = { stale: true };
        sw.cache.match.mockResolvedValue(stale);
        const event = sw.request('/assets/vendor/leaflet/leaflet.js');
        expect(await event.response).toBe(stale);
        await event.background;
        expect(sw.fetch).toHaveBeenCalledWith(event.request, { cache: 'no-cache' });
        expect(sw.cache.put).toHaveBeenCalledWith(event.request, sw.networkResponse);
    });

    it('liefert ein gehashtes Asset ohne neuen Abruf aus dem Cache', async () => {
        const asset = { hashed: true };
        sw.cache.match.mockResolvedValue(asset);
        const event = sw.request('/assets/app-aBcDeF99.js');
        expect(await event.response).toBe(asset);
        await event.background;
        expect(sw.fetch).not.toHaveBeenCalled();
    });

    it('liefert bei fehlgeschlagener Aktualisierung weiter die vorhandene Datei', async () => {
        const asset = { cached: true };
        sw.cache.match.mockResolvedValue(asset);
        sw.fetch.mockRejectedValue(new Error('offline'));
        const event = sw.request('/manifest.json');
        expect(await event.response).toBe(asset);
        await expect(event.background).resolves.toBeUndefined();
        expect(sw.cache.put).not.toHaveBeenCalled();
    });
});
