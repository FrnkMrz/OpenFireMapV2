import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('IndexedDB-Cache', () => {
    let cache;
    let open;
    let requests;

    beforeEach(async () => {
        vi.resetModules();
        cache = await import('../src/js/cache.js');
        requests = [];
        open = vi.fn(() => {
            const request = {};
            requests.push(request);
            return request;
        });
        vi.stubGlobal('indexedDB', { open });
        vi.stubGlobal('localStorage', {});
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    function finishOpen() {
        const txs = [];
        const db = {
            close: vi.fn(),
            transaction: vi.fn(() => {
                const result = {};
                const write = () => result;
                const tx = { error: null, objectStore: () => ({ get: write, put: write, delete: write, clear: write }) };
                txs.push({ tx, result });
                return tx;
            }),
        };
        Object.assign(requests.at(-1), { result: db }).onsuccess();
        return { db, txs };
    }

    it('teilt die Verbindung zwischen parallelen Abrufen und öffnet nach versionchange neu', async () => {
        const first = cache.getCacheEntry('a');
        const second = cache.getCacheEntry('b');
        expect(open).toHaveBeenCalledTimes(1);
        const { db, txs } = finishOpen();
        await Promise.resolve();
        expect(txs).toHaveLength(2);
        for (const { tx } of txs) tx.oncomplete();
        await expect(Promise.all([first, second])).resolves.toEqual([null, null]);

        db.onversionchange();
        expect(db.close).toHaveBeenCalledOnce();
        const reopened = cache.getCacheEntry('a');
        expect(open).toHaveBeenCalledTimes(2);
        const next = finishOpen();
        await Promise.resolve();
        next.txs[0].tx.oncomplete();
        await expect(reopened).resolves.toBeNull();
    });

    it('wartet beim Schreiben auf den Commit und fängt einen Transaktionsabbruch ab', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const settled = vi.fn();
        const pending = cache.setCache('a', { elements: [] }).then(settled);
        const { txs } = finishOpen();
        await Promise.resolve();
        const { tx } = txs[0];
        expect(settled).not.toHaveBeenCalled();
        tx.error = new DOMException('Speicher voll', 'QuotaExceededError');
        tx.onabort();
        await pending;
        expect(warn).toHaveBeenCalledWith('[Cache] Write error', tx.error);
    });

    it('wartet bei Löschen und Leeren auf den Commit', async () => {
        const done = vi.fn();
        const deletion = cache.deleteCacheEntry('a').then(done);
        const clearing = cache.clearCache().then(done);
        const { txs } = finishOpen();
        await Promise.resolve();
        expect(done).not.toHaveBeenCalled();
        expect(txs).toHaveLength(2);
        for (const { tx } of txs) tx.oncomplete();
        await Promise.all([deletion, clearing]);
        expect(done).toHaveBeenCalledTimes(2);
    });

    it('versucht es nach einem Öffnungsfehler beim nächsten Zugriff erneut', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const failed = cache.getCacheEntry('a');
        Object.assign(requests[0], { error: new Error('Öffnen fehlgeschlagen') }).onerror();
        await expect(failed).resolves.toBeNull();
        const pending = cache.getCacheEntry('a');
        expect(open).toHaveBeenCalledTimes(2);
        const { txs } = finishOpen();
        await Promise.resolve();
        txs[0].tx.oncomplete();
        await expect(pending).resolves.toBeNull();
    });
});
