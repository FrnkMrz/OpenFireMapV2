import { describe, it, expect, vi } from 'vitest';

vi.mock('maplibre-gl', () => ({}));
const { waitIdle } = await import('../relay/print-map.js');

function fakeMap() {
    const idle = new Set();
    return {
        idle,
        once: (_type, fn) => idle.add(fn),
        off: (_type, fn) => idle.delete(fn),
        triggerRepaint: vi.fn()
    };
}

describe('waitIdle der Druckkarte', () => {
    it('meldet fertig und räumt die Listener ab', async () => {
        const map = fakeMap();
        const wait = waitIdle(map, new AbortController().signal);
        expect(map.triggerRepaint).toHaveBeenCalledOnce();
        for (const fn of [...map.idle]) fn();
        await wait;
        expect(map.idle.size).toBe(0);
    });

    it('bricht ab und lässt keinen idle-Listener zurück', async () => {
        const map = fakeMap();
        const abort = new AbortController();
        const wait = waitIdle(map, abort.signal);
        abort.abort(new Error('Zeitlimit'));
        await expect(wait).rejects.toThrow('Zeitlimit');
        expect(map.idle.size).toBe(0);
    });

    it('wartet nicht, wenn das Zeitlimit schon vorher abgelaufen ist', async () => {
        const map = fakeMap();
        await expect(waitIdle(map, AbortSignal.abort(new Error('Zeitlimit')))).rejects.toThrow('Zeitlimit');
        expect(map.idle.size).toBe(0);
        expect(map.triggerRepaint).not.toHaveBeenCalled();
    });
});
