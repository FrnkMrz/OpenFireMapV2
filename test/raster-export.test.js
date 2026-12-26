import { afterEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { zxyToTileId } from 'pmtiles';
import { buildRasterZip, formatArchiveSize, planRasterTiles, RASTER_ARCHIVE_NAME } from '../src/js/raster-export.js';

vi.mock('../src/js/config.js', () => ({
  Config: { rasterExport: {
    manifestUrl: 'https://raster.example/manifest.json',
    minZoom: 12, maxZoom: 18, maxTiles: 2000, maxPngBytes: 100000, parallel: 4,
  } },
}));

const area = { west: 11.318, south: 49.517, east: 11.319, north: 49.518 };
const archiveKey = `germany-${'a'.repeat(64)}.pmtiles`;
const png = Uint8Array.from(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAIAAAUAAUeqocEAAAAASUVORK5CYII=', 'base64',
));

function varint(value) {
  const bytes = [];
  while (value >= 128) {
    bytes.push(128 + value % 128);
    value = Math.floor(value / 128);
  }
  return [...bytes, value];
}

const TILE_AT = 20000; // hinter dem ersten Abruf (16384 Byte: Kopf und Wurzelverzeichnis), wie im echten Archiv

/** `cut(anfrage)` kürzt die Antwort auf so viele Bytes (undefined = vollständig). */
function serveTestArchive(tile, file = archiveKey, cut = () => undefined) {
  const directory = Uint8Array.from([1, ...varint(zxyToTileId(tile.z, tile.x, tile.y)), 1, png.length, 1]);
  const data = new Uint8Array(TILE_AT + png.length);
  data.set([80, 77, 84, 105, 108, 101, 115, 3]);
  const view = new DataView(data.buffer);
  for (const [offset, value] of [[8, 127], [16, directory.length], [56, TILE_AT],
    [64, png.length], [72, 1], [80, 1], [88, 1]]) {
    view.setBigUint64(offset, BigInt(value), true);
  }
  data.set([1, 1, 1, 2, 12, 18], 96);
  [5, 47, 16, 56].forEach((coordinate, index) => view.setInt32(102 + 4 * index, coordinate * 1e7, true));
  data.set(directory, 127);
  data.set(png, TILE_AT);
  return vi.fn((url, request) => {
    if (String(url).endsWith('/manifest.json')) {
      return Promise.resolve(Response.json({
        schema_version: 1, file, published_at: '2026-11-09T12:00:00Z',
      }));
    }
    const range = new Headers(request.headers).get('range');
    if (!range) throw new Error('Das Archiv wurde ohne Range angefragt.');
    const [, from, to] = /^bytes=(\d+)-(\d+)$/.exec(range);
    const start = Number(from);
    const end = Math.min(Number(to), data.length - 1);
    const body = data.slice(start, end + 1);
    return Promise.resolve(new Response(body.slice(0, cut({ start, cache: request.cache })), {
      status: 206,
      headers: { 'Content-Range': `bytes ${start}-${end}/${data.length}`, ETag: '"fixture"' },
    }));
  });
}

afterEach(() => vi.unstubAllGlobals());

describe('Rasterexport', () => {
  it('schreibt den vorhandenen PNG-Inhalt und die Quellenangabe in ein ZIP und liest per Range', async () => {
    const selected = planRasterTiles(area, 12, 15, 2000);
    const tile = selected.find(({ z }) => z === 15);
    vi.stubGlobal('location', new URL('https://openfiremap.org'));
    const fetch = serveTestArchive(tile);
    vi.stubGlobal('fetch', fetch);

    const progress = vi.fn();
    const zip = await buildRasterZip(area, 15, new AbortController(), progress);
    const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
    expect(Object.keys(files).sort()).toEqual([`${tile.z}/${tile.x}/${tile.y}.png`, 'ATTRIBUTION.txt', 'selection.json']);
    expect(files[`${tile.z}/${tile.x}/${tile.y}.png`]).toEqual(png);
    expect(strFromU8(files['ATTRIBUTION.txt'])).toContain('© OpenStreetMap contributors');
    expect(progress).toHaveBeenLastCalledWith(selected.length, selected.length);
    expect(fetch.mock.calls).toHaveLength(3);
  });

  describe('gekürzte Antwort aus dem Zwischenspeicher des Browsers', () => {
    const tile = planRasterTiles(area, 12, 15, 2000).find(({ z }) => z === 15);
    const archiveCaches = (fetch) => fetch.mock.calls.slice(1).map(([, init]) => init.cache);
    const build = (cut, controller = new AbortController()) => {
      vi.stubGlobal('location', new URL('https://openfiremap.org'));
      const fetch = serveTestArchive(tile, archiveKey, cut);
      vi.stubGlobal('fetch', fetch);
      return { fetch, zip: buildRasterZip(area, 15, controller, vi.fn()) };
    };

    it('schreibt die vollständige Kachel ins ZIP (PNG ist unkomprimiert, der Fehler fiele sonst nicht auf)', async () => {
      const { fetch, zip } = build(({ start, cache }) => (start === TILE_AT && !cache ? 20 : undefined));
      const files = unzipSync(new Uint8Array(await (await zip).arrayBuffer()));
      expect(files[`${tile.z}/${tile.x}/${tile.y}.png`]).toEqual(png);
      expect(archiveCaches(fetch)).toEqual([undefined, undefined, 'no-store']);
    });

    it('braucht bei vollständigen Antworten keinen zusätzlichen Abruf', async () => {
      const { fetch, zip } = build();
      await zip;
      expect(archiveCaches(fetch)).toEqual([undefined, undefined]);
    });

    it('holt nach einem Abbruch durch den Nutzer nichts neu', async () => {
      const controller = new AbortController();
      const { fetch, zip } = build(({ start }) => {
        if (start !== TILE_AT) return undefined;
        controller.abort();
        return 20;
      }, controller);
      await expect(zip).rejects.toMatchObject({ name: 'AbortError' });
      expect(archiveCaches(fetch)).toEqual([undefined, undefined]);
    });
  });

  it.each([
    ['germany', `germany-${'a'.repeat(64)}.pmtiles`],
    ['dachlilu', `dachlilu-${'0123456789abcdef'.repeat(4)}.pmtiles`],
  ])('akzeptiert den Archivnamen mit Präfix %s und lädt das Archiv unter diesem Namen', async (_, file) => {
    const tile = planRasterTiles(area, 12, 15, 2000).find(({ z }) => z === 15);
    vi.stubGlobal('location', new URL('https://openfiremap.org'));
    const fetch = serveTestArchive(tile, file);
    vi.stubGlobal('fetch', fetch);

    expect(RASTER_ARCHIVE_NAME.test(file)).toBe(true);
    const zip = await buildRasterZip(area, 15, new AbortController(), vi.fn());
    const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
    expect(JSON.parse(strFromU8(files['selection.json'])).source).toBe(file);
    expect(String(fetch.mock.calls[1][0])).toBe(`https://raster.example/${file}`);
  });

  it.each([
    ['fremdes Präfix', `austria-${'a'.repeat(64)}.pmtiles`],
    ['germany mit 63 Hex-Zeichen', `germany-${'a'.repeat(63)}.pmtiles`],
    ['dachlilu mit 63 Hex-Zeichen', `dachlilu-${'a'.repeat(63)}.pmtiles`],
    ['Großbuchstaben', `dachlilu-${'A'.repeat(64)}.pmtiles`],
    ['Pfad davor', `../dachlilu-${'a'.repeat(64)}.pmtiles`],
    ['Unterordner', `x/germany-${'a'.repeat(64)}.pmtiles`],
    ['Anhang', `dachlilu-${'a'.repeat(64)}.pmtiles.bak`],
  ])('lehnt einen ungültigen Archivnamen ab (%s), ohne das Archiv anzufragen', async (_, file) => {
    vi.stubGlobal('location', new URL('https://openfiremap.org'));
    const fetch = serveTestArchive({ z: 12, x: 0, y: 0 }, file);
    vi.stubGlobal('fetch', fetch);

    expect(RASTER_ARCHIVE_NAME.test(file)).toBe(false);
    await expect(buildRasterZip(area, 15, new AbortController(), vi.fn())).rejects.toThrow('raster_zip_unavailable');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('verwirft eine zu große Auswahl vor jeglichem Netzwerkzugriff', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await expect(buildRasterZip({ west: 10, south: 49, east: 12, north: 51 }, 18,
      new AbortController(), vi.fn())).rejects.toThrow('raster_zip_limit');
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('formatArchiveSize', () => {
  it('rechnet dezimal wie die Texte (5.343.451.815 Byte = 5,3 GB)', () => {
    expect(formatArchiveSize(5343451815, 'de')).toBe('5,3 GB');
    expect(formatArchiveSize(5343451815, 'en')).toBe('5.3 GB');
  });

  it('wählt die Einheit nach Zehnerpotenzen', () => {
    expect(formatArchiveSize(999, 'en')).toBe('999 B');
    expect(formatArchiveSize(1000, 'en')).toBe('1.0 KB');
    expect(formatArchiveSize(4_400_000_000, 'de')).toBe('4,4 GB');
    expect(formatArchiveSize(12_000_000_000_000, 'en')).toBe('12,000.0 GB');
  });

  it('liefert null bei fehlender oder ungültiger Größe', () => {
    expect(formatArchiveSize(NaN, 'de')).toBeNull();
    expect(formatArchiveSize(0, 'de')).toBeNull();
  });

  it('fällt bei unbekannter Sprache auf Englisch zurück', () => {
    expect(formatArchiveSize(5343451815, 'not a locale!')).toBe('5.3 GB');
  });
});
