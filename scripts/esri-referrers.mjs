// Nur den tatsächlich genutzten Dienst prüfen. Manche ArcGIS-Fehler kommen mit HTTP 200.
// Keine URLs, Fehlerobjekte oder Antworttexte protokollieren: sie können den Schlüssel enthalten.
import { ESRI_IMAGERY_URL } from '../src/js/esri-imagery.js';

async function probe(key, origin, x, request) {
    const url = new URL(ESRI_IMAGERY_URL.replace('{z}', '16').replace('{y}', '22480').replace('{x}', String(x)));
    url.searchParams.set('token', key);
    const response = await request(url, {
        headers: origin ? { Origin: origin, Referer: origin + '/' } : {},
        redirect: 'error',
        signal: AbortSignal.timeout(6000),
    });
    const data = new Uint8Array(await response.arrayBuffer());
    if (response.ok && response.headers.get('content-type')?.startsWith('image/jpeg')
        && data[0] === 255 && data[1] === 216) return 'image';
    // Ein Timeout, 404, 429 oder 5xx beweist keine funktionierende Zugriffskontrolle.
    const denied = [401, 403, 498, 499];
    if (denied.includes(response.status)) return 'denied';
    if (response.status === 200) {
        const error = JSON.parse(new TextDecoder().decode(data))?.error;
        if (denied.includes(error?.code)) return 'denied';
    }
    return 'unknown';
}

export async function referrersEnforced(key, request = fetch) {
    if (!key) return false;
    try {
        // Verschiedene Kacheln gegen Cache-Treffer. Positivprobe zuletzt, damit ein
        // abgelaufener Schlüssel nicht als funktionierende Beschränkung durchgeht.
        return await probe(key, 'https://example.org', 34434, request) === 'denied'
            && await probe(key, null, 34435, request) === 'denied'
            && await probe(key, 'https://openfiremap.org', 34436, request) === 'image';
    } catch {
        return false;
    }
}

export function checkEsriForBuild() {
    return {
        name: 'check-esri-referrers',
        apply: 'build',
        async configResolved(config) {
            const key = config.env.VITE_ESRI_API_KEY?.trim();
            if (key && !await referrersEnforced(key)) {
                delete config.env.VITE_ESRI_API_KEY;
                config.logger.warn('Esri-Referrer-Schutz nicht bestätigt. Build ohne Esri-Schlüssel, Luftbild nur in Bayern.');
            }
        },
    };
}
