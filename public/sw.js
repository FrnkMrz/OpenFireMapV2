/**
 * Service Worker für OpenFireMapV2
 * 
 * HINWEIS ZUR ARCHITEKTUR (ONLINE-ONLY):
 * Diese PWA ist konzeptionell eine ONLINE-Anwendung. 
 * Der Service Worker speichert lediglich die "App-Hülle" (HTML, CSS, JS, UI-Icons) im Cache, 
 * damit die App sofort (ohne Ladebildschirm) startet und installierbar ist.
 * 
 * Echtzeit-Daten (Overpass-API, Nominatim) und Kartenkacheln (Tiles) werden 
 * BEWUSST NICHT vom Service Worker gecached, da ein Offline-Betrieb 
 * (z.B. im Waldbrandeinsatz ohne Netz) nicht vorgesehen ist und gefährlich 
 * veraltete Wasserentnahmestellen suggerieren könnte.
 */

const CACHE_NAME = 'ofm-v17-static';
const APP_SHELL = '/index.html';
const ASSETS = [APP_SHELL, '/manifest.json'];
// Vite-Versionen haben einen achtstelligen Hash im Dateinamen direkt unter /assets/.
const HASHED_ASSET = /^\/assets\/[^/]+-[\w-]{8}\.[\w.]+$/;

self.addEventListener('install', (event) => {
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE_NAME);
        await Promise.all(ASSETS.map(async (url) => {
            try {
                await cache.add(url);
            } catch (error) {
                console.warn(`[SW] Failed to cache ${url}:`, error);
            }
        }));
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        const keys = await caches.keys();
        await Promise.all(keys
            .filter((key) => key !== CACHE_NAME && /^ofm-v\d+-static$/.test(key))
            .map((key) => caches.delete(key)));
        await self.clients.claim();
    })());
});

async function fetchAndCache(request, cache, cacheKey, options) {
    const response = await fetch(request, options);
    if (cache && response.status === 200 && !response.redirected) {
        try {
            await cache.put(cacheKey, response.clone());
        } catch (error) {
            console.warn('[SW] Cache write failed:', error);
        }
    }
    return response;
}

self.addEventListener('fetch', (event) => {
    const request = event.request;
    const url = new URL(request.url);

    // Keine fremden Kartenkacheln, API- oder Range-Abrufe abfangen. PMTiles brauchen unveränderte Range-Header.
    if (request.method !== 'GET' || url.origin !== self.location.origin ||
        request.headers.has('range') || url.pathname.endsWith('.pmtiles')) {
        return;
    }

    if (request.mode === 'navigate') {
        // Die Hauptkarte hat eine eigene App-Hülle. Unterseiten behalten ihren normalen Netzwerkfehler.
        if (url.pathname !== '/' && url.pathname !== APP_SHELL) return;
        event.respondWith((async () => {
            const cache = await caches.open(CACHE_NAME).catch(() => null);
            try {
                return await fetchAndCache(request, cache, APP_SHELL);
            } catch (error) {
                const shell = await cache?.match(APP_SHELL).catch(() => undefined);
                if (shell) return shell;
                throw error;
            }
        })());
        return;
    }

    if (url.pathname !== '/manifest.json' && !url.pathname.startsWith('/assets/') &&
        !/\.(js|css|woff2)$/.test(url.pathname)) return;

    const immutable = HASHED_ASSET.test(url.pathname);
    const cache = caches.open(CACHE_NAME).catch(() => null);
    const cached = cache.then((store) => store?.match(request)).catch(() => undefined);
    // Gehashte Versionen bleiben nach einem Deploy eindeutig. Ungehashte Assets im Hintergrund auffrischen.
    const update = cached.then(async (existing) => (
        existing && immutable
            ? existing
            : fetchAndCache(request, await cache, request, immutable ? undefined : { cache: 'no-cache' })
    ));
    event.waitUntil(update.catch(() => {}));
    event.respondWith(cached.then((existing) => existing || update));
});
