import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EtagMismatch } from 'pmtiles';
import { RangeSource } from '../src/js/range-source.js';
import { BasemapSource } from '../src/js/basemap-source.js';
import { getPMTilesInstance, getVectorTile } from '../src/js/pipeline.js';

const URL_ = 'https://example.org/test.pmtiles';
const FILE = Uint8Array.from({ length: 100 }, (_, i) => i);

/** Server mit Range-Abrufen; `cut(anfrage)` kürzt die Antwort auf so viele Bytes (undefined = vollständig). */
function serve(file, cut = () => undefined, etag = () => '"a"') {
  return vi.fn(async (_url, { headers, cache, signal }) => {
    signal?.throwIfAborted();
    const [from, to] = headers.get('range').slice(6).split('-').map(Number);
    const body = file.slice(from, to + 1);
    return new Response(body.slice(0, cut({ from, cache })), { status: 206, headers: { Etag: etag({ cache }) } });
  });
}
const caches = (mock) => mock.mock.calls.map(([, init]) => init.cache);
const bytes = (res) => [...new Uint8Array(res.data)];

afterEach(() => vi.unstubAllGlobals());

describe.each([['RangeSource', RangeSource], ['BasemapSource', BasemapSource]])('%s', (_name, Source) => {
  const get = (mock, offset, length, signal, etag) => {
    vi.stubGlobal('fetch', mock);
    return new Source(URL_).getBytes(offset, length, signal, etag);
  };

  it('fragt bei vollständiger Antwort genau einmal an, mit normalem Zwischenspeicher', async () => {
    const mock = serve(FILE);
    expect(bytes(await get(mock, 10, 4))).toEqual([10, 11, 12, 13]);
    expect(caches(mock)).toEqual([undefined]);
  });

  it('holt eine gekürzte Antwort einmal am Zwischenspeicher vorbei neu', async () => {
    const mock = serve(FILE, ({ cache }) => (cache === 'no-store' ? undefined : 2));
    expect(bytes(await get(mock, 10, 4))).toEqual([10, 11, 12, 13]);
    expect(caches(mock)).toEqual([undefined, 'no-store']);
    expect(mock.mock.calls[1][1].headers.get('range')).toBe('bytes=10-13');
  });

  it('nimmt eine kurze Antwort am Dateiende nach einer Gegenprobe an', async () => {
    const mock = serve(FILE);
    expect(bytes(await get(mock, 98, 10))).toEqual([98, 99]);
    expect(mock).toHaveBeenCalledTimes(2);
  });

  it('holt nach einem Netzfehler einmal neu', async () => {
    const mock = serve(FILE);
    mock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(bytes(await get(mock, 10, 4))).toEqual([10, 11, 12, 13]);
    expect(caches(mock)).toEqual([undefined, 'no-store']);
  });

  it('holt neu, wenn die Verbindung mitten im Inhalt abbricht', async () => {
    const mock = serve(FILE);
    const broken = new ReadableStream({ start(c) { c.enqueue(new Uint8Array(2)); c.error(new TypeError('network error')); } });
    mock.mockResolvedValueOnce(new Response(broken, { status: 206 }));
    expect(bytes(await get(mock, 10, 4))).toEqual([10, 11, 12, 13]);
    expect(mock).toHaveBeenCalledTimes(2);
  });

  it('gibt bei dauerhaftem Netzfehler nach einer Wiederholung auf', async () => {
    const mock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(get(mock, 10, 4)).rejects.toThrow('Failed to fetch');
    expect(mock).toHaveBeenCalledTimes(2);
  });

  it('wiederholt nach einem Abbruch nie, auch wenn der Grund ein TypeError ist', async () => {
    const outer = new AbortController();
    const reason = new TypeError('weg');
    const mock = vi.fn(async () => { outer.abort(reason); throw reason; });
    await expect(get(mock, 10, 4, outer.signal)).rejects.toBe(reason);
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it('wiederholt nicht, wenn während einer gekürzten Antwort abgebrochen wurde', async () => {
    const outer = new AbortController();
    const mock = serve(FILE, () => { outer.abort(); return 2; });
    await expect(get(mock, 10, 4, outer.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it('meldet eine inzwischen ausgetauschte Datei und liest danach auch den Kopf frisch', async () => {
    const mock = serve(FILE, ({ cache }) => (cache ? undefined : 2), ({ cache }) => (cache ? '"b"' : '"a"'));
    vi.stubGlobal('fetch', mock);
    const source = new Source(URL_);
    await expect(source.getBytes(10, 4, undefined, '"a"')).rejects.toBeInstanceOf(EtagMismatch);
    await source.getBytes(0, 4);
    expect(caches(mock)).toEqual([undefined, 'no-store', 'reload']);
  });
});

/** Kleinste gültige PMTiles-Datei: eine Kachel 0/0/0 mit einem Punkt in der Ebene „hydrants“. */
const TILE_AT = 20000; // hinter dem ersten Abruf (16384 Byte: Kopf und Wurzelverzeichnis)
function buildArchive() {
  const msg = (tag, data) => [tag, data.length, ...data];
  const feature = [0x18, 1, ...msg(0x22, [9, 2, 2])];
  const layer = [0x78, 2, ...msg(0x0a, [...Buffer.from('hydrants')]), ...msg(0x12, feature), 0x28, 0x80, 0x20];
  const tile = gzipSync(Uint8Array.from(msg(0x1a, layer)));
  const dir = [1, 0, 1, tile.length, 1]; // Anzahl, Kachel-ID, Lauflänge, Länge, Lage + 1
  const file = new Uint8Array(TILE_AT + tile.length);
  const view = new DataView(file.buffer);
  file.set([...Buffer.from('PMTiles'), 3]);
  const u64 = (at, v) => view.setBigUint64(at, BigInt(v), true);
  u64(8, 127); u64(16, dir.length); u64(56, TILE_AT); u64(64, tile.length);
  file.set([1, 1, 2, 1, 0, 0], 96); // geordnet, Verzeichnis unkomprimiert, Kacheln gzip, MVT, Zoom 0 bis 0
  file.set(dir, 127);
  file.set(tile, TILE_AT);
  return file;
}

describe('Hauptkarte: Feuerwehr-Kachel aus einem gekürzten Zwischenspeicher', () => {
  let n = 0;
  beforeEach(() => { n++; });
  const load = (mock) => {
    vi.stubGlobal('fetch', mock);
    return getVectorTile(getPMTilesInstance(`${URL_}?v=${n}`), 0, 0, 0, undefined, `t${n}|`);
  };

  it('zeichnet die Hydranten trotz gekürzter Kachel', async () => {
    const mock = serve(buildArchive(), ({ from, cache }) => (from === TILE_AT && !cache ? 20 : undefined));
    expect((await load(mock)).layers.hydrants.length).toBe(1);
    expect(caches(mock)).toEqual([undefined, undefined, 'no-store']);
  });

  it('braucht im Normalfall keinen zusätzlichen Abruf (Kopf und Kachel)', async () => {
    const mock = serve(buildArchive());
    expect((await load(mock)).layers.hydrants.length).toBe(1);
    expect(caches(mock)).toEqual([undefined, undefined]);
  });
});
