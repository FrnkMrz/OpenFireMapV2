// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Overpass-Hinweise: fetchWithRetry darf nur Meldungen schließen, die der Request selbst gezeigt hat.
// Fremde Meldungen ("Link kopiert", Export, Warnung "zeige Cache") dürfen nicht verschwinden.

// Wie ui.js: Meldung in #notification-box, jede mit eigener ID; hideNotification(id) schließt nur die passende
let seq = 0;
const showNotification = vi.fn((msg) => {
    let box = document.getElementById('notification-box');
    if (!box) { box = document.createElement('div'); box.id = 'notification-box'; document.body.appendChild(box); }
    box.innerHTML = '<span class="notification-text"></span>';
    box.querySelector('.notification-text').textContent = msg;
    box.dataset.notificationId = String(++seq);
    return seq;
});
const hideNotification = vi.fn((id = null) => {
    const box = document.getElementById('notification-box');
    if (box && (id === null || box.dataset.notificationId === String(id))) box.dataset.hidden = '1';
});
vi.mock('../src/js/ui.js', () => ({ showNotification, hideNotification }));

const okResponse = () => Promise.resolve({ ok: true, json: async () => ({ elements: [{ type: 'node', id: 1 }] }) });
const serverError = () => Promise.resolve({ ok: false, status: 500, statusText: 'err', text: async () => '', headers: new Headers() });

describe('fetchWithRetry: Benachrichtigungen gehören dem Request', () => {
    let fetchWithRetry;
    const realFetch = globalThis.fetch;

    beforeEach(async () => {
        vi.resetModules();
        showNotification.mockClear();
        hideNotification.mockClear();
        document.body.innerHTML = '';
        localStorage.clear();
        vi.useFakeTimers();
        vi.stubGlobal('navigator', { ...globalThis.navigator, onLine: true });
        ({ _testing: { fetchWithRetry } } = await import('../src/js/api.js'));
    });

    afterEach(() => {
        globalThis.fetch = realFetch;
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    const run = async (opts) => {
        const settled = fetchWithRetry('[out:json];node(1);out;', { reqId: 'test', signal: new AbortController().signal, ...opts })
            .then((json) => ({ json }), (err) => ({ err }));
        await vi.advanceTimersByTimeAsync(5000);
        return settled;
    };

    it('schließt den eigenen Retry-Hinweis nach erfolgreichem Neuversuch', async () => {
        globalThis.fetch = vi.fn().mockImplementationOnce(serverError).mockImplementation(okResponse);
        const { json, err } = await run({});
        expect(err).toBeUndefined();
        expect(json.elements).toHaveLength(1);
        // "Serverfehler, neuer Versuch" + "Versuche Server …"
        expect(showNotification).toHaveBeenCalledTimes(2);
        expect(hideNotification).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['https://overpass-api.de/api/interpreter', 'Server 1'],
        ['https://z.overpass-api.de/api/interpreter', 'Server 2'],
        ['https://lz4.overpass-api.de/api/interpreter', 'Server 3'],
        ['https://other.example/api/interpreter', 'Alternativ-Server'],
    ])('benennt beim Retry den tatsächlich verwendeten Server %s', async (endpoint, label) => {
        const { Config } = await import('../src/js/config.js');
        const originals = Config.overpassEndpoints;
        Config.overpassEndpoints = ['https://first.example/api/interpreter', endpoint];
        vi.spyOn(Math, 'random').mockReturnValue(0.99);
        globalThis.fetch = vi.fn().mockImplementationOnce(serverError).mockImplementation(okResponse);
        try {
            const { err } = await run({});
            expect(err).toBeUndefined();
            expect(globalThis.fetch.mock.calls[1][0]).toBe(endpoint);
            expect(showNotification).toHaveBeenCalledWith(expect.stringContaining(` ${label}...`), 60000, 'info');
        } finally {
            Config.overpassEndpoints = originals;
        }
    });

    it('lässt Meldungen anderer Abläufe in Ruhe, wenn ein stiller Request erfolgreich ist', async () => {
        globalThis.fetch = vi.fn().mockImplementationOnce(serverError).mockImplementation(okResponse);
        const { err } = await run({ silent: true });
        expect(err).toBeUndefined();
        expect(showNotification).not.toHaveBeenCalled();
        expect(hideNotification).not.toHaveBeenCalled();
    });

    it('schließt den eigenen Hinweis auch beim Abbruch, aber nicht ohne eigenen Hinweis', async () => {
        // Mit eigenem Hinweis: erst 500 (Hinweis), dann Abbruch
        globalThis.fetch = vi.fn().mockImplementationOnce(serverError)
            .mockImplementation(() => Promise.reject(new DOMException('aborted', 'AbortError')));
        const withOwn = await run({});
        expect(withOwn.err?.name).toBe('AbortError');
        expect(showNotification).toHaveBeenCalled();
        expect(hideNotification).toHaveBeenCalledTimes(1);

        // Ohne eigenen Hinweis: sofortiger Abbruch
        hideNotification.mockClear();
        globalThis.fetch = vi.fn(() => Promise.reject(new DOMException('aborted', 'AbortError')));
        const without = await run({ reqId: 'test2' });
        expect(without.err?.name).toBe('AbortError');
        expect(hideNotification).not.toHaveBeenCalled();
    });

    const box = () => document.getElementById('notification-box');
    const boxText = () => box().querySelector('.notification-text').textContent;

    it('räumt eine Meldung nicht weg, die inzwischen ein anderer Ablauf angezeigt hat (Erfolg und Abbruch)', async () => {
        // Erfolg: Nach dem eigenen Hinweis ersetzt jemand die Meldung, dann klappt der Neuversuch
        globalThis.fetch = vi.fn().mockImplementationOnce(serverError).mockImplementationOnce(() => {
            showNotification('Link kopiert!');
            return okResponse();
        });
        const ok = await run({});
        expect(ok.err).toBeUndefined();
        expect(boxText()).toBe('Link kopiert!');
        expect(box().dataset.hidden).toBeUndefined();

        // Abbruch: dasselbe, aber der zweite Versuch wird abgebrochen
        globalThis.fetch = vi.fn().mockImplementationOnce(serverError).mockImplementationOnce(() => {
            showNotification('Link kopiert!');
            return Promise.reject(new DOMException('aborted', 'AbortError'));
        });
        const aborted = await run({ reqId: 'test2' });
        expect(aborted.err?.name).toBe('AbortError');
        expect(boxText()).toBe('Link kopiert!');
        expect(box().dataset.hidden).toBeUndefined();
    });

    it('räumt auch dann nichts weg, wenn der andere Ablauf exakt denselben Text zeigt (zwei überlappende Requests)', async () => {
        // Zweiter Vordergrund-Request (z. B. Export) zeigt während des Neuversuchs denselben Hinweistext
        globalThis.fetch = vi.fn().mockImplementationOnce(serverError).mockImplementationOnce(() => {
            showNotification(boxText());
            return okResponse();
        });
        const before = seq;
        const ok = await run({});
        expect(ok.err).toBeUndefined();
        expect(seq).toBeGreaterThan(before + 1); // Hinweise des Requests + die zweite, textgleiche Meldung
        expect(box().dataset.hidden).toBeUndefined();
    });
});
