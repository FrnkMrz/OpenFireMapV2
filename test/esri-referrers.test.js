import { expect, it, vi } from 'vitest';
import { referrersEnforced, checkEsriForBuild } from '../scripts/esri-referrers.mjs';

const image = () => new Response(Uint8Array.from([255, 216, 255]), { headers: { 'Content-Type': 'image/jpeg' } });
const denied = () => new Response(null, { status: 403 });

it('prüft fremde, fehlende und erlaubte Herkunft am selben Dienst ohne Weiterleitungen', async () => {
    const request = vi.fn().mockResolvedValueOnce(denied())
        .mockResolvedValueOnce(Response.json({ error: { code: 498 } })).mockResolvedValueOnce(image());
    expect(await referrersEnforced('test', request)).toBe(true);
    expect(request.mock.calls.map(([, opts]) => opts.headers.Referer)).toEqual([
        'https://example.org/', undefined, 'https://openfiremap.org/',
    ]);
    for (const [url, opts] of request.mock.calls) {
        expect(url.origin).toBe('https://ibasemaps-api.arcgis.com');
        expect(opts.redirect).toBe('error');
    }
});

it('sperrt bei unwirksamer Einschränkung, abgelaufenem Schlüssel und Netzfehler', async () => {
    expect(await referrersEnforced('test', async () => image())).toBe(false);
    expect(await referrersEnforced('test', async () => denied())).toBe(false);
    expect(await referrersEnforced('test', async () => new Response(null, { status: 503 }))).toBe(false);
    expect(await referrersEnforced('test', async () => { throw Error('offline'); })).toBe(false);
    const request = vi.fn().mockResolvedValueOnce(denied()).mockResolvedValueOnce(image());
    expect(await referrersEnforced('test', request)).toBe(false);
});

it('entfernt den Schlüssel vor der Auslieferung ohne ihn zu protokollieren', async () => {
    const request = vi.fn(async () => image());
    vi.stubGlobal('fetch', request);
    try {
        const config = { env: {}, logger: { warn: vi.fn() } };
        const plugin = checkEsriForBuild();
        await plugin.configResolved(config);
        expect(request).not.toHaveBeenCalled();
        config.env.VITE_ESRI_API_KEY = 'kein-echter-schluessel';
        await plugin.configResolved(config);
        expect(config.env.VITE_ESRI_API_KEY).toBeUndefined();
        expect(config.logger.warn.mock.calls.flat().join('')).not.toContain('kein-echter-schluessel');
    } finally {
        vi.unstubAllGlobals();
    }
});
