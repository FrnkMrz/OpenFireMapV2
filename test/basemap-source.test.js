import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EtagMismatch } from 'pmtiles';
import { BasemapSource, FULL_RESPONSE_RETRY_DELAYS_MS, openBasemapArchive } from '../src/js/basemap-source.js';

const URL_ = 'https://example.org/basemap/test.pmtiles';
const TRIES = FULL_RESPONSE_RETRY_DELAYS_MS.length + 1;

/** Volle Datei statt Bereich: Body endet nie, wie beim Laden der großen Datei. */
const full = (etag = '"a"') => new Response(new ReadableStream({}), { status: 200, headers: { 'Content-Length': '10000000000', Etag: etag } });
const part = (bytes = [1, 2, 3, 4]) => new Response(new Uint8Array(bytes), { status: 206, headers: { Etag: '"a"' } });

let fetchMock;
const signals = () => fetchMock.mock.calls.map(([, init]) => init.signal);

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('BasemapSource', () => {
  it('holt nach 200 (ganze Datei) denselben Bereich neu und bricht die volle Antwort ab, auch mit übergebenem Signal', async () => {
    fetchMock.mockResolvedValueOnce(full()).mockResolvedValueOnce(part());
    const outer = new AbortController();
    const p = new BasemapSource(URL_).getBytes(8, 4, outer.signal);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(signals()[0].aborted).toBe(true);
    await vi.runAllTimersAsync();
    expect([...new Uint8Array((await p).data)]).toEqual([1, 2, 3, 4]);
    expect(fetchMock.mock.calls.map(([, init]) => init.headers.get('range'))).toEqual(['bytes=8-11', 'bytes=8-11']);
    expect(signals()[1].aborted).toBe(false);
    expect(outer.signal.aborted).toBe(false);
  });

  it('gibt bei dauerhaft 200 nach den Wiederholungen den Fehler weiter und lässt keine Antwort offen', async () => {
    fetchMock.mockImplementation(async () => full());
    const p = new BasemapSource(URL_).getBytes(0, 4);
    const check = expect(p).rejects.toThrow(/content-length/);
    await vi.runAllTimersAsync();
    await check;
    expect(fetchMock).toHaveBeenCalledTimes(TRIES);
    expect(signals().every((s) => s.aborted)).toBe(true);
  });

  it('wiederholt nach Abbruch in der Wartezeit nicht und reicht den Abbruchgrund weiter', async () => {
    fetchMock.mockImplementation(async () => full());
    const outer = new AbortController();
    const p = new BasemapSource(URL_).getBytes(0, 4, outer.signal);
    const check = expect(p).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(10);
    outer.abort();
    await check;
    await vi.runAllTimersAsync();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('bricht den laufenden Abruf mit dem übergebenen Signal ab', async () => {
    fetchMock.mockImplementation((_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason));
    }));
    const outer = new AbortController();
    const p = new BasemapSource(URL_).getBytes(0, 4, outer.signal);
    const reason = new Error('weg');
    outer.abort(reason);
    await expect(p).rejects.toBe(reason);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('fragt mit bereits abgebrochenem Signal gar nicht an', async () => {
    await expect(new BasemapSource(URL_).getBytes(0, 4, AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reicht EtagMismatch ohne Wiederholung weiter', async () => {
    fetchMock.mockResolvedValueOnce(full('"b"'));
    await expect(new BasemapSource(URL_).getBytes(0, 4, undefined, '"a"')).rejects.toBeInstanceOf(EtagMismatch);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(signals()[0].aborted).toBe(true);
  });

  it('wiederholt andere Fehler nicht', async () => {
    fetchMock.mockResolvedValueOnce(new Response('', { status: 503 }));
    await expect(new BasemapSource(URL_).getBytes(0, 4)).rejects.toThrow('503');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('meldet sich unter der Datei-URL an (wie die Standardquelle von pmtiles)', () => {
    expect(openBasemapArchive(URL_).source.getKey()).toBe(URL_);
  });
});
