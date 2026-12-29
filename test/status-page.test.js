import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Config } from '../src/js/config.js';
import {
  isValidBasemapManifest, isValidMetadata, isValidRasterManifest, isValidWaysManifest, loadPipelineData,
  PIPELINE_URL, MANIFEST_PATH, METADATA_PATH, BASEMAP_MANIFEST_PATH, WAYS_MANIFEST_PATH, RASTER_MANIFEST_URL
} from '../src/js/status/load.js';
import { COUNTRY_EN, LANGS, TEXTS, countryName, createFormatters, detectLang } from '../src/js/status/texts.js';
import population from '../src/data/status-population.json';
import snapshot from '../src/data/status-dach-snapshot.json';

const html = readFileSync(resolve(__dirname, '../status/index.html'), 'utf8');

describe('Statusseite: HTML und CSP', () => {
  const csp = {};
  for (const part of html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]*)"/i)[1].split(';')) {
    const [name, ...values] = part.trim().split(/\s+/);
    if (name) csp[name] = values;
  }

  it('lässt keine Inline-Skripte zu und lädt nur eigene Skripte', () => {
    expect(csp['script-src']).toEqual(["'self'"]);
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>\s*\S/);
  });

  it('erlaubt nur Pipeline und Raster-Pilot als Fremdquellen für Daten', () => {
    const rasterOrigin = new URL(Config.rasterExport.manifestUrl).origin;
    expect(csp['connect-src']).toContain(Config.pipeline.url);
    expect(csp['connect-src']).toContain(rasterOrigin);
    expect(csp['connect-src'].filter((s) => s.startsWith('https://')).sort()).toEqual([Config.pipeline.url, rasterOrigin].sort());
  });

  it('nutzt für jeden data-i18n-Schlüssel einen Text in beiden Sprachen', () => {
    const keys = [...html.matchAll(/data-i18n(?:-ph|-aria)?="([^"]+)"/g)].map((m) => m[1]);
    expect(keys.length).toBeGreaterThan(20);
    for (const lang of LANGS) for (const k of keys) expect(TEXTS[lang][k], `${lang}:${k}`).toBeTruthy();
  });

  it('hat eine Seitensprache und main-Landmarke', () => {
    expect(html).toMatch(/<html lang="de">/);
    expect(html).toMatch(/<main id="main"/);
  });
});

describe('Statusseite: Texte', () => {
  it('Deutsch und Englisch haben dieselben Schlüssel', () => {
    expect(Object.keys(TEXTS.en).sort()).toEqual(Object.keys(TEXTS.de).sort());
  });

  it('jeder Text ist nicht leer', () => {
    for (const lang of LANGS) for (const [k, v] of Object.entries(TEXTS[lang])) expect(v.trim(), `${lang}:${k}`).not.toBe('');
  });

  it('Einwohnerzahlen und englische Namen decken dieselben Länder ab', () => {
    expect(Object.keys(population.populationM).sort()).toEqual(Object.keys(COUNTRY_EN).sort());
    for (const v of Object.values(population.populationM)) expect(v).toBeGreaterThan(0);
  });

  it('jede Einwohnerzahl nennt ihre Quelle', () => {
    expect(Object.keys(population.sources).sort()).toEqual(Object.keys(population.populationM).sort());
    for (const [id, src] of Object.entries(population.sources)) expect(src.length, id).toBeGreaterThan(5);
  });

  it('Einwohner folgen dem Zuschnitt der Auszüge (Überseegebiete, Kanaren, Nordirland)', () => {
    const p = population.populationM;
    expect(p.france).toBeLessThan(67);          // Eurostat-FR 68,9 Mio. enthält 2,3 Mio. Überseegebiete
    expect(p.spain).toBeLessThan(47.5);         // ohne Kanaren (2,26 Mio.)
    expect(p['great-britain'] + p['ireland-and-northern-ireland']).toBeGreaterThan(70); // Nordirland in Irland, nicht in GB
    expect(p.cyprus).toBeGreaterThan(1.3);      // ganze Insel
  });

  it('countryName: englischer Name, sonst Name aus dem Manifest', () => {
    expect(countryName({ id: 'poland', nameDe: 'Polen' }, 'en')).toBe('Poland');
    expect(countryName({ id: 'poland', nameDe: 'Polen' }, 'de')).toBe('Polen');
    expect(countryName({ id: 'neuland', nameDe: 'Neuland' }, 'en')).toBe('Neuland');
  });

  it('detectLang: URL vor Speicher vor Browser, sonst Deutsch', () => {
    expect(detectLang({ search: '?lang=en', stored: 'de', browser: 'de-DE' })).toBe('en');
    expect(detectLang({ stored: 'en', browser: 'de-DE' })).toBe('en');
    expect(detectLang({ stored: 'fr', browser: 'de-AT' })).toBe('de');
    expect(detectLang({ browser: 'fr-FR' })).toBe('en');
    expect(detectLang({})).toBe('de');
    expect(detectLang({ search: '?lang=xx', browser: '' })).toBe('de');
  });

  it('Formate: Zahlen und Zeiten je Sprache in UTC', () => {
    const de = createFormatters('de');
    const en = createFormatters('en');
    expect(de.int(1022616)).toBe('1.022.616');
    expect(en.int(1022616)).toBe('1,022,616');
    expect(de.dens(9.94)).toBe('9,94');
    expect(de.dens(12.34)).toBe('12,3');
    expect(de.dens(0.37)).toBe('0,37');
    expect(de.dens(0.0006)).toBe('0,001');
    const ms = Date.parse('2026-10-20T01:08:45Z');
    expect(de.dt(ms)).toBe('20.10.2026 01:08');
    expect(en.dt(ms)).toBe('Oct 20, 2026 01:08');
    expect(de.dtick(ms)).toBe('20.10.');
    expect(en.dtick(ms)).toBe('Oct 20');
    expect(de.dt('kein Datum')).toBe('—');
    expect(de.sec(603.1)).toBe('603 s');
  });
});

describe('Statusseite: Zählung der DACHLiLu-Länder', () => {
  it('enthält jede Ebene für alle fünf Länder', () => {
    for (const layer of ['hydrants', 'fire_stations', 'water_points', 'defibrillators']) {
      expect(Object.keys(snapshot[layer]).sort(), layer).toEqual(['austria', 'germany', 'liechtenstein', 'luxembourg', 'switzerland']);
      for (const v of Object.values(snapshot[layer])) expect(v).toBeGreaterThan(0);
    }
  });
});

describe('Statusseite: Laden', () => {
  const entry = (id, over = {}) => ({
    id, name: id, bounds: [14, 35, 15, 36], file: `eu/${id}-20261018T010000Z.pmtiles`, size_bytes: 100,
    generated_at: '2026-10-18T01:00:00+00:00', osm_data_until: '2026-10-17T20:00:00Z', counts: { hydrants: 1 }, ...over
  });
  const manifest = { version: 1, regions: { malta: entry('malta') } };

  it('nutzt dieselben Pipeline- und Raster-Adressen wie die Karte', () => {
    expect(PIPELINE_URL).toBe(Config.pipeline.url);
    expect(MANIFEST_PATH).toBe(Config.pipeline.europe.manifestPath);
    expect(BASEMAP_MANIFEST_PATH).toBe(Config.ortsplan.basemapManifest);
    expect(RASTER_MANIFEST_URL).toBe(Config.rasterExport.manifestUrl);
  });

  it('holt Manifest, metadata.json, Grundkarten-, Extensions- und Overlay-Manifest', async () => {
    const urls = [];
    const basemap = { file: 'basemap/de.pmtiles', built_at: '2026-12-02T11:20:40Z', osm_data_until: '2026-12-02T04:00:00Z', size_bytes: 10e9 };
    const ways = { file: 'basemap/ways-20261227-eee2fcc1.pmtiles', built_at: '2026-12-28T16:53:44Z', osm_data_until: '2026-12-27T21:21:36Z', size_bytes: 555_912_980, ways: 10_584_354, crossings: 107_437, limits: 162_613 };
    const overlay = { file: 'dachlilu.pmtiles', published_at: '2026-11-30T23:19:21Z', size_bytes: 5e9 };
    const fetcher = async (url) => {
      urls.push(url);
      if (url.endsWith(METADATA_PATH)) return { generated_at: '2026-10-19T05:59:26Z', extracts: {} };
      if (url.endsWith(BASEMAP_MANIFEST_PATH)) return basemap;
      if (url.endsWith(WAYS_MANIFEST_PATH)) return ways;
      if (url === RASTER_MANIFEST_URL) return overlay;
      return manifest;
    };
    const out = await loadPipelineData(fetcher);
    expect(urls.sort()).toEqual([
      `${PIPELINE_URL}/${METADATA_PATH}`,
      `${PIPELINE_URL}/${MANIFEST_PATH}`,
      `${PIPELINE_URL}/${BASEMAP_MANIFEST_PATH}`,
      `${PIPELINE_URL}/${WAYS_MANIFEST_PATH}`,
      RASTER_MANIFEST_URL
    ].sort());
    expect(out).toMatchObject({ manifest, rejected: [], metadataFailed: false, basemap, ways, overlay });
  });

  it('prüft Grundkarten-, Extensions- und Overlay-Manifeste und läuft bei deren Ausfall weiter', async () => {
    expect(isValidBasemapManifest({ built_at: '2026-12-02T11:20:40Z' })).toBe(true);
    expect(isValidBasemapManifest({ built_at: 'ungueltig' })).toBe(false);
    expect(isValidBasemapManifest(null)).toBe(false);
    expect(isValidWaysManifest({ built_at: '2026-12-28T16:53:44Z' })).toBe(true);
    expect(isValidWaysManifest({ built_at: 'ungueltig' })).toBe(false);
    expect(isValidWaysManifest(null)).toBe(false);
    expect(isValidRasterManifest({ published_at: '2026-11-30T23:19:21Z' })).toBe(true);
    expect(isValidRasterManifest({ published_at: 'ungueltig' })).toBe(false);
    expect(isValidRasterManifest([])).toBe(false);

    const out = await loadPipelineData(async (url) => {
      if (url.endsWith(BASEMAP_MANIFEST_PATH) || url.endsWith(WAYS_MANIFEST_PATH) || url === RASTER_MANIFEST_URL) throw new Error('HTTP 503');
      if (url.endsWith(METADATA_PATH)) return { generated_at: '2026-10-19T05:59:26Z', extracts: {} };
      return manifest;
    });
    expect(out.basemap).toBeNull();
    expect(out.ways).toBeNull();
    expect(out.overlay).toBeNull();
    expect(out.metadataFailed).toBe(false);
  });

  it('übernimmt nur Einträge, die auch die Karte laden würde (gleiche Prüfung wie parseManifest)', async () => {
    const bad = {
      version: 1,
      regions: {
        malta: entry('malta'),
        falscheKennung: entry('anders'),                                  // Schlüssel passt nicht zur Kennung
        spain: entry('spain', { file: 'eu/portugal-20261018T010000Z.pmtiles' }), // Datei gehört zu anderem Land
        italy: entry('italy', { bounds: [10, 40, 5, 41] }),              // West größer als Ost
        greece: entry('greece', { file: '../evil.pmtiles' }),            // Pfad nach außen
        peru: entry('peru', { generated_at: 'gestern' })                 // Zeitstempel unbrauchbar
      }
    };
    const out = await loadPipelineData(async (url) => (url.endsWith(METADATA_PATH) ? {} : bad));
    expect(Object.keys(out.manifest.regions)).toEqual(['malta']);
    expect(out.rejected.sort()).toEqual(['falscheKennung', 'greece', 'italy', 'peru', 'spain']);
  });

  it('behält die Rohdaten (Zählungen) der angenommenen Einträge', async () => {
    const out = await loadPipelineData(async (url) => (url.endsWith(METADATA_PATH) ? {} : manifest));
    expect(out.manifest.regions.malta.counts).toEqual({ hydrants: 1 });
  });

  it('isValidMetadata verlangt Upload-Zeit und Auszüge', () => {
    expect(isValidMetadata({ generated_at: '2026-10-19T05:59:26+00:00', extracts: {} })).toBe(true);
    for (const bad of [null, undefined, [], {}, 'x', { generated_at: 'gestern', extracts: {} }, { generated_at: '2026-10-19T05:59:26Z' },
      { generated_at: '2026-10-19T05:59:26Z', extracts: [] }, { generated_at: 5, extracts: {} }]) {
      expect(isValidMetadata(bad), JSON.stringify(bad)).toBe(false);
    }
  });

  it('wertet ein leeres oder falsch geformtes metadata.json als Ausfall', async () => {
    for (const bad of [{}, [], { generated_at: 'x', extracts: {} }]) {
      const out = await loadPipelineData(async (url) => (url.endsWith(METADATA_PATH) ? bad : manifest));
      expect(out.metadata, JSON.stringify(bad)).toBeNull();
      expect(out.metadataFailed).toBe(true);
    }
  });

  it('läuft ohne metadata.json weiter und meldet es', async () => {
    const fetcher = async (url) => { if (url.endsWith(METADATA_PATH)) throw new Error('HTTP 503'); return manifest; };
    const out = await loadPipelineData(fetcher);
    expect(out.metadata).toBeNull();
    expect(out.metadataFailed).toBe(true);
  });

  it('wirft, wenn das Manifest fehlt oder unbrauchbar ist', async () => {
    await expect(loadPipelineData(async (url) => { if (url.endsWith(MANIFEST_PATH)) throw new Error('HTTP 404'); return {}; })).rejects.toThrow('404');
    await expect(loadPipelineData(async () => ({ version: 1 }))).rejects.toThrow('ungültig');
    await expect(loadPipelineData(async () => ({ version: 2, regions: {} }))).rejects.toThrow('ungültig');
    await expect(loadPipelineData(async () => null)).rejects.toThrow();
  });
});
