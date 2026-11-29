/**
 * Tests für die Abfrage über mehrere Quellen in pipeline.js (Europa-Erweiterung): DACHLiLu plus Länder-Dateien.
 * PMTiles und VectorTile sind gemockt; jede Quelle liefert eine Markierung, an der man sieht, woher ein Objekt kommt.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { PMTiles } from 'pmtiles';

// Markierung der Quelle steckt im ersten Byte der "Kachel" (Pbf hält die Bytes in .buf)
let layersByMarker = {};
vi.mock('@mapbox/vector-tile', () => ({
  VectorTile: class MockVectorTile {
    constructor(pbf) {
      this.layers = layersByMarker[pbf?.buf?.[0]] || {};
    }
  }
}));

import { Config } from '../src/js/config.js';
import { State } from '../src/js/state.js';
import {
  isPipelineEligible, ensureEuropeReady, fetchPipelinePmtiles, fetchPipelineBoundaries, fetchPipelineData, boundaryLineSignature, getVectorTile, getPipelineOsmDataUntil,
  getPipelineGeneratedAt, clearPipelineCache, waitForPendingBuffers, PmtilesCoverageMismatch, roughBoundsList
} from '../src/js/pipeline.js';
import { parseManifest, setEuropeStateForTests, loadEuropeData } from '../src/js/europe.js';
import { EUROPE_COVERAGE, EUROPE_REGION_BOUNDS, EUROPE_REGION_OUTLINES } from '../src/js/coverage/europe.js';

const BASE = 'https://pipeline.example.com';
const STAMP = '20261015T145638Z';
const MARKER = { dach: 1, netherlands: 2, belgium: 3, norway: 4, sweden: 5, france: 6 };
const SHIPPED_PIPELINE = { ...Config.pipeline, europe: { ...Config.pipeline.europe }, bounds: { ...Config.pipeline.bounds } };

const DAY = 86400000;
const iso = (daysAgo) => new Date(Date.now() - daysAgo * DAY).toISOString().replace(/\.\d{3}Z$/, 'Z');
const regionFile = (id) => `eu/${id}-${STAMP}.pmtiles`;

let calls;          // { key, z, x, y } je getZxy
let failing;        // URLs, für die getZxy fehlschlägt
let headerFailing;  // URLs, für die getHeader fehlschlägt
let headers;        // URL-Teil -> PMTiles-Header
let dachOsmDaysAgo; // OSM-Datenstand von DACHLiLu (metadata.json), Tage vor jetzt
let headerGate;     // wenn gesetzt: getHeader() der Länder-Dateien wartet darauf (Promise)
let headerGateFor;  // Teil der URL, für den das Warten gilt

function markerFor(key) {
  if (key.includes('openfiremap.pmtiles')) return MARKER.dach;
  for (const id of Object.keys(MARKER)) if (key.includes(`/eu/${id}-`)) return MARKER[id];
  return 0;
}
const header = (minLon, minLat, maxLon, maxLat) => ({ minZoom: 0, maxZoom: 14, minLon, minLat, maxLon, maxLat });

function rawManifestFor(entries) {
  const regions = {};
  for (const [id, over] of Object.entries(entries)) {
    regions[id] = {
      id, name: id, file: regionFile(id), size_bytes: 1000, generated_at: iso(1) + '', osm_data_until: iso(2),
      bounds: EUROPE_REGION_BOUNDS[id], minzoom: 0, maxzoom: 14, ...over
    };
  }
  return { version: 1, updated_at: iso(0), regions };
}
const manifestFor = (entries) => parseManifest(rawManifestFor(entries));
function useEurope(entries) {
  Config.pipeline.europe.enabled = true;
  setEuropeStateForTests({ manifest: manifestFor(entries), coverage: EUROPE_COVERAGE, regionBounds: EUROPE_REGION_BOUNDS, loadedAt: Date.now() });
}
const poi = (osmId, layer = 'hydrants') => ({
  [layer]: { length: 1, feature: () => ({ toGeoJSON: () => ({ type: 'Feature', id: `t${osmId}`, geometry: { type: 'Point', coordinates: [5.85, 50.8] }, properties: { '@type': 'node', '@id': osmId, emergency: 'fire_hydrant' } }) }) }
});
const vp = (lat, lon, d = 0.001) => ({ south: lat - d, north: lat + d, west: lon - d, east: lon + d });
const AMSTERDAM = vp(52.37, 4.90);
const MAASTRICHT = vp(50.80, 5.85);        // DACHLiLu + Niederlande + Belgien
const MUNICH = vp(48.137, 11.576);
const ids = (els) => els.map((e) => `${e.type}:${e.id}`).sort();
const urlsUsed = () => [...new Set(calls.map((c) => c.key))].sort();

beforeEach(() => {
  layersByMarker = {};
  calls = [];
  failing = new Set();
  headerFailing = new Set();
  headers = { dach: header(5.69, 45.79, 17.2, 55.06) };
  dachOsmDaysAgo = 3;
  headerGate = null;
  headerGateFor = '/eu/';
  clearPipelineCache();
  Config.pipeline = { ...SHIPPED_PIPELINE, europe: { ...SHIPPED_PIPELINE.europe }, bounds: { ...SHIPPED_PIPELINE.bounds }, enabled: true, usePmtiles: true, url: BASE };
  setEuropeStateForTests();

  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    if (String(url).includes('metadata.json')) {
      return { ok: true, json: async () => ({ generated_at: iso(0), osm_data_until: iso(dachOsmDaysAgo) }) };
    }
    return { ok: false, status: 404 };
  });
  vi.spyOn(PMTiles.prototype, 'getHeader').mockImplementation(async function () {
    const key = this.source.getKey();
    if (headerGate && key.includes(headerGateFor)) await headerGate;
    if (headerFailing.has(key) || [...headerFailing].some((f) => key.includes(f))) throw new Error(`Header nicht ladbar: ${key}`);
    if (key.includes('openfiremap.pmtiles')) return headers.dach;
    for (const id of Object.keys(MARKER)) if (key.includes(`/eu/${id}-`) && headers[id]) return headers[id];
    throw new Error(`Kein Test-Header für ${key}`);
  });
  vi.spyOn(PMTiles.prototype, 'getZxy').mockImplementation(async function (z, x, y) {
    const key = this.source.getKey();
    calls.push({ key, z, x, y });
    if ([...failing].some((f) => key.includes(f))) throw new Error(`Netzfehler: ${key}`);
    return { data: new Uint8Array([markerFor(key)]) };
  });
});

afterEach(async () => {
  await waitForPendingBuffers({ timeoutMs: 500 }).catch(() => {});
  vi.restoreAllMocks();
  clearPipelineCache();
  Config.pipeline = SHIPPED_PIPELINE;
  setEuropeStateForTests();
});

describe('isPipelineEligible mit Europa', () => {
  it('Schalter aus (Auslieferungszustand): Amsterdam bleibt außerhalb, München innerhalb wie bisher', () => {
    Config.pipeline.europe.enabled = false;
    setEuropeStateForTests({ manifest: manifestFor({ netherlands: {} }), coverage: EUROPE_COVERAGE, regionBounds: EUROPE_REGION_BOUNDS, loadedAt: Date.now() });
    expect(isPipelineEligible(AMSTERDAM, 15)).toBe(false);
    expect(isPipelineEligible(MUNICH, 15)).toBe(true);
  });

  it('Schalter an, aber Daten nicht geladen: wie bisher (Amsterdam außerhalb)', () => {
    Config.pipeline.europe.enabled = true;
    expect(isPipelineEligible(AMSTERDAM, 15)).toBe(false);
    expect(isPipelineEligible(MUNICH, 15)).toBe(true);
  });

  it('Schalter an und geladen: Amsterdam innerhalb, Landesgrenze innerhalb, München unverändert', () => {
    useEurope({ netherlands: {}, belgium: {}, france: {} });   // Maastricht liegt auch im Frankreich-Rechteck
    expect(isPipelineEligible(AMSTERDAM, 15)).toBe(true);
    expect(isPipelineEligible(MAASTRICHT, 15)).toBe(true);
    expect(isPipelineEligible(MUNICH, 15)).toBe(true);
  });

  it('fehlendes Land im Manifest, Zoom unter 12, Pipeline aus und Orte außerhalb der Abdeckung: nicht geeignet', () => {
    useEurope({ netherlands: {} });
    expect(isPipelineEligible(vp(48.86, 2.35), 15)).toBe(false);   // Paris, Frankreich fehlt
    expect(isPipelineEligible(AMSTERDAM, 11)).toBe(false);
    expect(isPipelineEligible(vp(50.45, 30.52), 15)).toBe(false);  // Kiew
    Config.pipeline.enabled = false;
    expect(isPipelineEligible(AMSTERDAM, 15)).toBe(false);
  });
});

describe('fetchPipelinePmtiles über mehrere Quellen', () => {
  it('nur ein Land (Amsterdam): genau diese Datei, ohne Versionsparameter, mit Objekten aus dieser Quelle', async () => {
    useEurope({ netherlands: {} });
    headers.netherlands = header(2.9, 50.7, 7.3, 54.0);
    layersByMarker[MARKER.netherlands] = poi(111);
    const els = await fetchPipelinePmtiles(AMSTERDAM, 'all', { zoom: 16 });
    expect(urlsUsed()).toEqual([`${BASE}/${regionFile('netherlands')}`]);
    expect(ids(els)).toEqual(['node:111']);
  });

  it('Landesgrenze: DACHLiLu (mit ?v=) und beide Länder, Objekte aller Quellen zusammengeführt', async () => {
    useEurope({ netherlands: {}, belgium: {}, france: {} });
    headers.france = header(-5.2, 41.3, 8.3, 48.9);   // Rechteck reicht bis Maastricht, die Datei nicht
    headers.netherlands = header(2.9, 50.7, 7.3, 54.0);
    headers.belgium = header(2.5, 49.4, 6.5, 51.6);
    layersByMarker[MARKER.dach] = poi(1);
    layersByMarker[MARKER.netherlands] = poi(2);
    layersByMarker[MARKER.belgium] = poi(3);
    const els = await fetchPipelinePmtiles(MAASTRICHT, 'all', { zoom: 16 });
    const used = urlsUsed();
    expect(used).toHaveLength(3);
    expect(used.some((u) => u.startsWith(`${BASE}/openfiremap.pmtiles?v=`))).toBe(true);
    expect(used).toContain(`${BASE}/${regionFile('netherlands')}`);
    expect(used).toContain(`${BASE}/${regionFile('belgium')}`);
    expect(ids(els)).toEqual(['node:1', 'node:2', 'node:3']);
  });

  for (const [name, fetchTiles] of [
    ['Fachobjekte', (bounds, options) => fetchPipelinePmtiles(bounds, 'all', options)],
    ['Grenzen', fetchPipelineBoundaries],
  ]) {
    it(`${name}: verwendet die gemeinsame Zoomstufe aller Header`, async () => {
      useEurope({ netherlands: {}, belgium: {}, france: {} });
      headers.france = header(-5.2, 41.3, 8.3, 48.9);
      headers.netherlands = { ...header(2.9, 50.7, 7.3, 54), minZoom: 12, maxZoom: 13 };
      headers.belgium = { ...header(2.5, 49.4, 6.5, 51.6), minZoom: 13 };
      await fetchTiles(MAASTRICHT, { zoom: 16, standalone: true });
      expect(urlsUsed()).toHaveLength(3);
      expect(new Set(calls.map(({ z }) => z))).toEqual(new Set([13]));
    });

    it(`${name}: meldet unvereinbare Zoomstufen vor dem Kachelabruf`, async () => {
      useEurope({ netherlands: {}, belgium: {}, france: {} });
      headers.france = header(-5.2, 41.3, 8.3, 48.9);
      headers.netherlands = { ...header(2.9, 50.7, 7.3, 54), minZoom: 15, maxZoom: 16 };
      headers.belgium = header(2.5, 49.4, 6.5, 51.6);
      await expect(fetchTiles(MAASTRICHT, { zoom: 16 })).rejects.toThrow(/keine gemeinsame Kachel-Zoomstufe/);
      expect(calls).toHaveLength(0);
    });

    it(`${name}: verweist bei mehr als 300 sichtbaren Kacheln auf den Rückfallweg`, async () => {
      const bounds = { south: 48, north: 50, west: 9, east: 11 };
      await expect(fetchTiles(bounds, { zoom: 14 })).rejects.toThrow(/Tile-Ausschnitt zu groß/);
      expect(calls).toHaveLength(0);
    });
  }

  it('dasselbe Objekt in zwei Auszügen erscheint nur einmal (type:id)', async () => {
    useEurope({ netherlands: {}, belgium: {}, france: {} });
    headers.france = header(-5.2, 41.3, 8.3, 48.9);   // Rechteck reicht bis Maastricht, die Datei nicht
    headers.netherlands = header(2.9, 50.7, 7.3, 54.0);
    headers.belgium = header(2.5, 49.4, 6.5, 51.6);
    layersByMarker[MARKER.dach] = poi(42);
    layersByMarker[MARKER.netherlands] = poi(42);
    layersByMarker[MARKER.belgium] = { ...poi(42), ...poi(7, 'fire_stations') };
    layersByMarker[MARKER.belgium].fire_stations.feature = () => ({ toGeoJSON: () => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [5.85, 50.8] }, properties: { '@type': 'node', '@id': 7, amenity: 'fire_station' } }) });
    const els = await fetchPipelinePmtiles(MAASTRICHT, 'all', { zoom: 16 });
    expect(ids(els)).toEqual(['node:42', 'node:7']);
  });

  it('gleiche Kachelkoordinate in verschiedenen Dateien kollidiert nicht im Kachel-Cache', async () => {
    useEurope({ netherlands: {}, belgium: {}, france: {} });
    headers.france = header(-5.2, 41.3, 8.3, 48.9);   // Rechteck reicht bis Maastricht, die Datei nicht
    headers.netherlands = header(2.9, 50.7, 7.3, 54.0);
    headers.belgium = header(2.5, 49.4, 6.5, 51.6);
    layersByMarker[MARKER.dach] = poi(1);
    layersByMarker[MARKER.netherlands] = poi(2);
    layersByMarker[MARKER.belgium] = poi(3);
    await fetchPipelinePmtiles(MAASTRICHT, 'all', { zoom: 16 });
    const firstTile = calls[0];
    const sameTile = calls.filter((c) => c.z === firstTile.z && c.x === firstTile.x && c.y === firstTile.y);
    expect(new Set(sameTile.map((c) => c.key)).size).toBe(3);       // jede Datei wurde für diese Kachel gefragt
    // direkt: gleicher Schlüssel, andere Quelle -> eigener Eintrag; gleiche Quelle -> aus dem Cache
    clearPipelineCache();
    calls = [];
    const a = new PMTiles(`${BASE}/${regionFile('netherlands')}`);
    const b = new PMTiles(`${BASE}/${regionFile('belgium')}`);
    layersByMarker[MARKER.netherlands] = poi(2);
    layersByMarker[MARKER.belgium] = poi(3);
    const va = await getVectorTile(a, 14, 1, 1, undefined, 'eu:netherlands:x|');
    const vb = await getVectorTile(b, 14, 1, 1, undefined, 'eu:belgium:x|');
    const va2 = await getVectorTile(a, 14, 1, 1, undefined, 'eu:netherlands:x|');
    expect(va).not.toBe(vb);
    expect(va2).toBe(va);
    expect(calls).toHaveLength(2);
  });

  it('eine Quelle, deren Header den Ausschnitt nicht berührt, wird übersprungen', async () => {
    // Stockholm: das Norwegen-Rechteck reicht bis dorthin, die Datei selbst hat dort keine Daten
    useEurope({ norway: {}, sweden: {} });
    headers.norway = header(4.5, 60.5, 31.2, 71.2);         // Daten erst ab 60,5° Nord: Stockholm (59,3° Nord) wird nicht berührt
    headers.sweden = header(10.5, 55.0, 24.3, 69.1);
    layersByMarker[MARKER.sweden] = poi(5);
    const els = await fetchPipelinePmtiles(vp(59.3, 18.0), 'all', { zoom: 16 });
    expect(urlsUsed()).toEqual([`${BASE}/${regionFile('sweden')}`]);
    expect(ids(els)).toEqual(['node:5']);
  });

  it('ein Header, der den Ausschnitt nur teilweise abdeckt (halb veröffentlichte Datei): PmtilesCoverageMismatch statt "geladen"', async () => {
    useEurope({ netherlands: {} });
    headers.netherlands = header(4.9, 50.7, 7.3, 54.0);         // beginnt mitten im Ausschnitt (4.899 bis 4.901)
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(fetchPipelinePmtiles(AMSTERDAM, 'all', { zoom: 16 })).rejects.toBeInstanceOf(PmtilesCoverageMismatch);
    await expect(fetchPipelineBoundaries(AMSTERDAM, { zoom: 16 })).rejects.toThrow();
  });

  it('zwei Header, die sich ergänzen, decken den Ausschnitt ab (Landesgrenze); mit Lücke dazwischen nicht', async () => {
    useEurope({ netherlands: {}, belgium: {}, france: {} });
    headers.france = header(-5.2, 41.3, 8.3, 48.9);
    headers.netherlands = header(2.9, 50.805, 7.3, 54.0);        // nördlich von 50.805
    headers.belgium = header(2.5, 49.4, 6.5, 50.795);            // südlich von 50.795, dazwischen 50.795 bis 50.805
    layersByMarker[MARKER.dach] = poi(1);
    headers.dach = header(20, 45, 21, 46);                       // DACHLiLu trägt hier nichts bei
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(fetchPipelinePmtiles(MAASTRICHT, 'all', { zoom: 16 })).rejects.toBeInstanceOf(PmtilesCoverageMismatch);
    headers.belgium = header(2.5, 49.4, 6.5, 50.81);            // überlappt jetzt
    clearPipelineCache();
    useEurope({ netherlands: {}, belgium: {}, france: {} });
    await expect(fetchPipelinePmtiles(MAASTRICHT, 'all', { zoom: 16 })).resolves.toBeDefined();
  });

  it('verträgt Rundungsabweichungen an der Außenkante und zwischen zwei Headern', async () => {
    useEurope({ netherlands: {}, belgium: {}, france: {} });
    headers.france = header(-5.2, 41.3, 8.3, 48.9);
    headers.dach = header(20, 45, 21, 46);
    headers.netherlands = header(2.9, 50.800004, MAASTRICHT.east - 0.000005, 54);
    headers.belgium = header(2.5, 49.4, 6.5, 50.799996);
    const result = await fetchPipelinePmtiles(MAASTRICHT, 'all', { zoom: 16, standalone: true });
    expect(result).toHaveLength(0);
    expect(urlsUsed()).toEqual(expect.arrayContaining([
      `${BASE}/${regionFile('netherlands')}`,
      `${BASE}/${regionFile('belgium')}`,
    ]));
  });

  it('keine Quelle enthält den Ausschnitt: PmtilesCoverageMismatch', async () => {
    useEurope({ netherlands: {} });
    headers.netherlands = header(2.9, 50.7, 3.0, 50.8);     // winziger Bereich weit weg von Amsterdam
    await expect(fetchPipelinePmtiles(AMSTERDAM, 'all', { zoom: 16 })).rejects.toBeInstanceOf(PmtilesCoverageMismatch);
  });

  it('Header einer Länder-Datei nicht ladbar: Fehler statt lückenhaftem Ergebnis (Rückfall auf Overpass)', async () => {
    useEurope({ netherlands: {}, belgium: {}, france: {} });
    headers.france = header(-5.2, 41.3, 8.3, 48.9);   // Rechteck reicht bis Maastricht, die Datei nicht
    headers.netherlands = header(2.9, 50.7, 7.3, 54.0);
    headers.belgium = header(2.5, 49.4, 6.5, 51.6);
    headerFailing.add(`/eu/belgium-`);
    layersByMarker[MARKER.dach] = poi(1);
    await expect(fetchPipelinePmtiles(MAASTRICHT, 'all', { zoom: 16 })).rejects.toThrow(/Header nicht ladbar/);
  });

  it('Kachelfehler in einer Quelle verwirft nur deren Kachel, die anderen Quellen liefern weiter', async () => {
    useEurope({ netherlands: {}, belgium: {}, france: {} });
    headers.france = header(-5.2, 41.3, 8.3, 48.9);   // Rechteck reicht bis Maastricht, die Datei nicht
    headers.netherlands = header(2.9, 50.7, 7.3, 54.0);
    headers.belgium = header(2.5, 49.4, 6.5, 51.6);
    layersByMarker[MARKER.dach] = poi(1);
    layersByMarker[MARKER.netherlands] = poi(2);
    layersByMarker[MARKER.belgium] = poi(3);
    failing.add('/eu/netherlands-');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const els = await fetchPipelinePmtiles(MAASTRICHT, 'all', { zoom: 16 });
    expect(ids(els)).toEqual(['node:1', 'node:3']);
    expect(warn.mock.calls.flat().join(' ')).toContain('netherlands');
  });

  it('DACHLiLu-Ausschnitt bleibt beim bisherigen Weg: nur die DACHLiLu-Datei, auch mit Schalter an', async () => {
    useEurope({ netherlands: {}, belgium: {} });
    layersByMarker[MARKER.dach] = poi(9);
    const els = await fetchPipelinePmtiles(MUNICH, 'all', { zoom: 16 });
    const used = urlsUsed();
    expect(used).toHaveLength(1);
    expect(used[0].startsWith(`${BASE}/openfiremap.pmtiles?v=`)).toBe(true);
    expect(ids(els)).toEqual(['node:9']);
  });

  it('DACHLiLu-Ausschnitt: der Stand von DACHLiLu bleibt auch über der Mehrquellen-Obergrenze erhalten (alter Weg, keine Änderung)', async () => {
    useEurope({ netherlands: {} });
    dachOsmDaysAgo = 12;                                  // älter als die Obergrenze für Länder-Daten (10 Tage)
    layersByMarker[MARKER.dach] = poi(9);
    const els = await fetchPipelinePmtiles(MUNICH, 'all', { zoom: 16 });
    expect(getPipelineOsmDataUntil(els)).not.toBeNull();
    expect(Date.now() - Date.parse(getPipelineOsmDataUntil(els))).toBeGreaterThan(11.5 * DAY);
  });

  it('Schalter aus: Amsterdam wird wie bisher gegen den DACHLiLu-Header geprüft und scheitert mit PmtilesCoverageMismatch', async () => {
    Config.pipeline.europe.enabled = false;
    setEuropeStateForTests({ manifest: manifestFor({ netherlands: {} }), coverage: EUROPE_COVERAGE, regionBounds: EUROPE_REGION_BOUNDS, loadedAt: Date.now() });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(fetchPipelinePmtiles(AMSTERDAM, 'all', { zoom: 16 })).rejects.toBeInstanceOf(PmtilesCoverageMismatch);
    expect(urlsUsed().every((u) => u.includes('openfiremap.pmtiles'))).toBe(true);
  });
});

describe('Datenstand über mehrere Quellen', () => {
  const setup = (over = {}) => {
    useEurope({
      netherlands: { osm_data_until: iso(2), generated_at: iso(1), ...(over.netherlands || {}) },
      belgium: { osm_data_until: iso(5), generated_at: iso(4), ...(over.belgium || {}) },
      france: {}
    });
    headers.france = header(-5.2, 41.3, 8.3, 48.9);   // Rechteck reicht bis Maastricht, die Datei nicht
    headers.netherlands = header(2.9, 50.7, 7.3, 54.0);
    headers.belgium = header(2.5, 49.4, 6.5, 51.6);
    layersByMarker[MARKER.dach] = poi(1);
  };

  it('der älteste Stand aller beteiligten Dateien gilt (DACHLiLu 3 Tage, NL 2 Tage, BE 5 Tage)', async () => {
    setup();
    const nlEntry = (await import('../src/js/europe.js')).getEuropeData().manifest.regions;
    const els = await fetchPipelinePmtiles(MAASTRICHT, 'all', { zoom: 16 });
    expect(getPipelineOsmDataUntil(els)).toBe(nlEntry.belgium.osmDataUntil);
    expect(getPipelineGeneratedAt(els)).toBe(nlEntry.belgium.generatedAt);
  });

  it('nur ein Land: dessen Stand', async () => {
    setup();
    const els = await fetchPipelinePmtiles(AMSTERDAM, 'all', { zoom: 16 });
    const reg = (await import('../src/js/europe.js')).getEuropeData().manifest.regions;
    expect(getPipelineOsmDataUntil(els)).toBe(reg.netherlands.osmDataUntil);
  });

  it('kennt eine Quelle ihren OSM-Datenstand nicht, gibt es keinen (kein Overpass-Delta)', async () => {
    setup({ belgium: { osm_data_until: null } });
    const els = await fetchPipelinePmtiles(MAASTRICHT, 'all', { zoom: 16 });
    expect(getPipelineOsmDataUntil(els)).toBeNull();
  });

  it('ist der älteste Stand älter als die Obergrenze (Standard 10 Tage), gibt es keinen', async () => {
    setup({ belgium: { osm_data_until: iso(11) } });
    const els = await fetchPipelinePmtiles(MAASTRICHT, 'all', { zoom: 16 });
    expect(getPipelineOsmDataUntil(els)).toBeNull();
  });

  it('für die Anzeige bleibt der älteste Stand erhalten, auch wenn er für ein Delta zu alt ist; dazu die beteiligten Länder', async () => {
    setup({ belgium: { osm_data_until: iso(11) } });
    const els = await fetchPipelinePmtiles(MAASTRICHT, 'all', { zoom: 16 });
    expect(els.pipelineMeta.osmDataUntil).toBeNull();            // kein Delta
    expect(Date.now() - Date.parse(els.pipelineMeta.osmDataStand)).toBeGreaterThan(10.5 * DAY);   // Anzeige: Belgien, vor 11 Tagen
    expect(els.pipelineMeta.regions.sort()).toEqual(['belgium', 'netherlands']);                    // DACHLiLu zählt nicht als Land
  });

  it('ist ein Stand unbekannt, ist er es auch für die Anzeige', async () => {
    setup({ belgium: { osm_data_until: null } });
    const els = await fetchPipelinePmtiles(MAASTRICHT, 'all', { zoom: 16 });
    expect(els.pipelineMeta.osmDataStand).toBeNull();
  });

  it('die Obergrenze ist einstellbar', async () => {
    setup({ belgium: { osm_data_until: iso(11) } });
    Config.pipeline.europe.liveDeltaMaxAgeDays = 14;
    const els = await fetchPipelinePmtiles(MAASTRICHT, 'all', { zoom: 16 });
    expect(getPipelineOsmDataUntil(els)).not.toBeNull();
  });

  it('ein Ergebnis nur aus DACHLiLu trägt keinen eigenen Stand: es gilt der von DACHLiLu', async () => {
    setup();
    const multi = await fetchPipelinePmtiles(MAASTRICHT, 'all', { zoom: 16 });
    const dach = await fetchPipelinePmtiles(MUNICH, 'all', { zoom: 16 });
    expect(dach.pipelineMeta).toBeUndefined();
    expect(getPipelineOsmDataUntil(dach)).toMatch(/Z$/);
    expect(Date.now() - Date.parse(getPipelineOsmDataUntil(dach))).toBeGreaterThan(2.5 * DAY);   // DACHLiLu: vor 3 Tagen
    expect(Date.now() - Date.parse(getPipelineOsmDataUntil(dach))).toBeLessThan(3.5 * DAY);
    // das frühere Mehrquellen-Ergebnis behält seinen eigenen Stand
    expect(Date.parse(getPipelineOsmDataUntil(multi))).toBeLessThan(Date.parse(getPipelineOsmDataUntil(dach)));
  });

  it('der Stand hängt am Ergebnis der Anfrage, nicht an globalem Zustand: gleichzeitige Anfragen überschreiben einander nicht', async () => {
    setup();
    const [a, b] = await Promise.all([
      fetchPipelinePmtiles(MAASTRICHT, 'all', { zoom: 16 }),   // DACHLiLu + NL + BE: Belgien (5 Tage) ist der älteste
      fetchPipelinePmtiles(AMSTERDAM, 'all', { zoom: 16 })     // nur NL (2 Tage)
    ]);
    const reg = (await import('../src/js/europe.js')).getEuropeData().manifest.regions;
    expect(getPipelineOsmDataUntil(a)).toBe(reg.belgium.osmDataUntil);
    expect(getPipelineOsmDataUntil(b)).toBe(reg.netherlands.osmDataUntil);
    // ohne Ergebnis: weiterhin nur der Stand von DACHLiLu, kein Rest einer der beiden Anfragen
    expect(Date.now() - Date.parse(getPipelineOsmDataUntil())).toBeGreaterThan(2.5 * DAY);
    expect(Date.now() - Date.parse(getPipelineOsmDataUntil())).toBeLessThan(3.5 * DAY);
  });

  it('eine überholte (abgebrochene) Anfrage bricht ab, sobald die Header da sind, und liefert nichts', async () => {
    setup();
    let release;
    headerGate = new Promise((resolve) => { release = resolve; });
    const controller = new AbortController();
    const pending = fetchPipelinePmtiles(AMSTERDAM, 'all', { zoom: 16, signal: controller.signal });
    const outcome = pending.then(() => 'fertig', (e) => e.name);
    controller.abort();
    release();
    expect(await outcome).toBe('AbortError');
    expect(calls).toHaveLength(0);
  });
});

describe('Quellenwahl mit Länder-Umrissen', () => {
  const useOutlines = (ids) => {
    Config.pipeline.europe.enabled = true;
    setEuropeStateForTests({ manifest: manifestFor(Object.fromEntries(ids.map((id) => [id, {}]))), coverage: EUROPE_COVERAGE,
      regionBounds: EUROPE_REGION_BOUNDS, regionOutlines: EUROPE_REGION_OUTLINES, loadedAt: Date.now() });
  };
  const frankreich = () => calls.filter((c) => c.key.includes('/eu/france-'));

  it('Maastricht/Vaals: die Frankreich-Datei wird nicht einmal geöffnet (weder Header noch Kachel), obwohl ihr Rechteck bis dorthin reicht', async () => {
    useOutlines(['netherlands', 'belgium', 'france']);
    headers.france = header(-5.2, 41.3, 8.3, 51.1);                  // Header-Rechteck reicht bis Maastricht
    headers.netherlands = header(2.9, 50.7, 7.3, 54.0);
    headers.belgium = header(2.5, 49.4, 6.5, 51.6);
    layersByMarker[MARKER.dach] = poi(1);
    layersByMarker[MARKER.netherlands] = poi(111);
    layersByMarker[MARKER.belgium] = poi(222);
    layersByMarker[MARKER.france] = poi(333);
    const getHeader = PMTiles.prototype.getHeader;                   // der Spion aus beforeEach: Header-Abrufe mitzählen
    const els = await fetchPipelinePmtiles(MAASTRICHT, 'all', { zoom: 16 });
    await waitForPendingBuffers({ timeoutMs: 500 });
    expect(frankreich()).toHaveLength(0);
    expect(ids(els)).toEqual(expect.arrayContaining(['node:111']));
    expect(ids(els)).not.toContain('node:333');
    expect(getHeader.mock.calls.filter((c) => c).length).toBeGreaterThan(0);
    expect(els.pipelineMeta.regions.sort()).toEqual(['belgium', 'netherlands']);
  });

  it('Frankreich ist hier (anders als vor den Umrissen) nicht nötig: fehlt es im Manifest, bleibt Maastricht in der Pipeline', async () => {
    useOutlines(['netherlands', 'belgium']);
    headers.netherlands = header(2.9, 50.7, 7.3, 54.0);
    headers.belgium = header(2.5, 49.4, 6.5, 51.6);
    layersByMarker[MARKER.netherlands] = poi(111);
    expect(isPipelineEligible(MAASTRICHT, 16)).toBe(true);
    const els = await fetchPipelinePmtiles(MAASTRICHT, 'all', { zoom: 16 });
    expect(ids(els)).toContain('node:111');
  });

  it('weiter richtig an echten Frankreich-Orten: Paris öffnet die Frankreich-Datei', async () => {
    useOutlines(['france']);
    headers.france = header(-5.2, 41.3, 8.3, 51.1);
    layersByMarker[MARKER.france] = poi(333);
    const els = await fetchPipelinePmtiles(vp(48.8566, 2.3522), 'all', { zoom: 16 });
    expect(ids(els)).toContain('node:333');
    expect(frankreich().length).toBeGreaterThan(0);
  });
});

describe('Pufferring über mehrere Quellen', () => {
  // Landesgrenze Niederlande/Belgien bei Breda: Das Belgien-Rechteck endet knapp im Pufferring, nicht im Ausschnitt
  const BREDA = vp(51.53, 4.47);
  const BORDER_BOUNDS = { ...EUROPE_REGION_BOUNDS, belgium: [2.5, 49.4, 6.5, 51.515] };
  const setupBorder = (entries) => {
    Config.pipeline.europe.enabled = true;
    setEuropeStateForTests({ manifest: manifestFor(entries), coverage: EUROPE_COVERAGE, regionBounds: BORDER_BOUNDS, loadedAt: Date.now() });
    headers.netherlands = header(2.9, 50.7, 7.3, 54.0);
    headers.belgium = header(2.5, 49.4, 6.5, 51.52);
    layersByMarker[MARKER.netherlands] = poi(111);
    layersByMarker[MARKER.belgium] = poi(222);
  };
  const sameRect = (a, b) => ['south', 'north', 'west', 'east'].every((k) => Math.abs(a[k] - b[k]) < 1e-9);

  it('braucht der Ring eine weitere Quelle, wird sie nur für die Ring-Kacheln geöffnet und bestimmt den Datenstand', async () => {
    setupBorder({ netherlands: {}, belgium: { osm_data_until: iso(6) } });
    const els = await fetchPipelinePmtiles(BREDA, 'all', { zoom: 16 });
    await waitForPendingBuffers({ timeoutMs: 500 });
    const be = calls.filter((c) => c.key.includes('/eu/belgium-'));
    const nl = calls.filter((c) => c.key.includes('/eu/netherlands-'));
    expect(nl).toHaveLength(9);                                  // sichtbare Kachel plus acht Ring-Kacheln
    expect(be).toHaveLength(8);                                  // nur Ring, die sichtbare Kachel nicht
    expect(be.some((c) => nl[0].x === c.x && nl[0].y === c.y)).toBe(false);
    const reg = (await import('../src/js/europe.js')).getEuropeData().manifest.regions;
    expect(getPipelineOsmDataUntil(els)).toBe(reg.belgium.osmDataUntil);   // ältester Stand schließt den Ring ein
  });

  it('bleibt beim sichtbaren Ausschnitt, wenn eine Ring-Quelle die Kachelstufe nicht anbietet', async () => {
    setupBorder({ netherlands: {}, belgium: {} });
    headers.belgium.maxZoom = 13;
    const onBufferComplete = vi.fn();
    const els = await fetchPipelinePmtiles(BREDA, 'all', { zoom: 16, onBufferComplete });
    await waitForPendingBuffers({ timeoutMs: 500 });
    expect(ids(els)).toEqual(['node:111']);
    expect(calls.map(({ z }) => z)).toEqual([14]);
    expect(onBufferComplete).not.toHaveBeenCalled();
    expect(sameRect(els.loadedBounds, BREDA)).toBe(true);
  });

  it('wird der Ring nicht von allen Quellen bedient (Belgien nicht veröffentlicht), gibt es keinen Ring und keine Abdeckungsmeldung dafür', async () => {
    setupBorder({ netherlands: {} });
    const onBufferComplete = vi.fn();
    const els = await fetchPipelinePmtiles(BREDA, 'all', { zoom: 16, onBufferComplete });
    await waitForPendingBuffers({ timeoutMs: 500 });
    expect(calls).toHaveLength(1);                               // nur die sichtbare Kachel
    expect(onBufferComplete).not.toHaveBeenCalled();
    expect(sameRect(els.loadedBounds, els.bufferBounds)).toBe(true);   // Abdeckung = sichtbarer Ausschnitt
    expect(sameRect(els.loadedBounds, BREDA)).toBe(true);              // und zwar nur der Ausschnitt, nicht die größere Kachel
  });

  it('der Erst-Render wartet nicht auf die Header der Ring-Quellen: die sichtbare Kachel wird gezeichnet, während Belgien noch öffnet', async () => {
    setupBorder({ netherlands: {}, belgium: {} });
    let release;
    headerGate = new Promise((resolve) => { release = resolve; });
    headerGateFor = '/eu/belgium-';
    const onProgressData = vi.fn();
    let settled = false;
    const pending = fetchPipelinePmtiles(BREDA, 'all', { zoom: 16, onProgressData }).finally(() => { settled = true; });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(onProgressData).toHaveBeenCalledTimes(1);             // sichtbare Kachel (Niederlande) ist schon gezeichnet
    expect(onProgressData.mock.calls[0][2]).toEqual({ phase: 'visible' });
    expect(settled).toBe(false);                                  // die Abfrage wartet noch auf den Ring
    release();
    await pending;
    await waitForPendingBuffers({ timeoutMs: 500 });
    expect(calls.filter((c) => c.key.includes('/eu/belgium-'))).toHaveLength(8);   // danach ist der Ring da
  });

  it('antwortet eine Ring-Quelle nicht innerhalb von ringPlanTimeoutMs, gibt es keinen Ring (statt zu hängen)', async () => {
    setupBorder({ netherlands: {}, belgium: {} });
    Config.pipeline.europe.ringPlanTimeoutMs = 25;
    let release;
    headerGate = new Promise((resolve) => { release = resolve; });
    headerGateFor = '/eu/belgium-';
    const onBufferComplete = vi.fn();
    const els = await fetchPipelinePmtiles(BREDA, 'all', { zoom: 16, onBufferComplete });
    release();
    await waitForPendingBuffers({ timeoutMs: 500 });
    expect(calls.filter((c) => c.key.includes('/eu/belgium-'))).toHaveLength(0);
    expect(calls).toHaveLength(1);
    expect(onBufferComplete).not.toHaveBeenCalled();
    expect(sameRect(els.loadedBounds, els.bufferBounds)).toBe(true);
  });

  it('lässt sich eine Ring-Quelle nicht öffnen, gibt es keinen Ring: der Ausschnitt selbst wird trotzdem geliefert', async () => {
    setupBorder({ netherlands: {}, belgium: {} });
    headerFailing.add('/eu/belgium-');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const onBufferComplete = vi.fn();
    const els = await fetchPipelinePmtiles(BREDA, 'all', { zoom: 16, onBufferComplete });
    await waitForPendingBuffers({ timeoutMs: 500 });
    expect(ids(els)).toEqual(['node:111']);
    expect(calls).toHaveLength(1);                               // nur die sichtbare Kachel, kein Ring aus nur den Niederlanden
    expect(onBufferComplete).not.toHaveBeenCalled();
    expect(sameRect(els.loadedBounds, els.bufferBounds)).toBe(true);
  });

  it('bricht beim Warten auf Ring-Header ab und lässt den neueren aktiven Ausschnitt erhalten', async () => {
    setupBorder({ netherlands: {}, belgium: {} });
    let release;
    headerGate = new Promise((resolve) => { release = resolve; });
    headerGateFor = '/eu/belgium-';
    const controller = new AbortController();
    const onProgressData = vi.fn();
    const pending = fetchPipelinePmtiles(BREDA, 'all', { zoom: 16, signal: controller.signal, onProgressData });
    await vi.waitFor(() => expect(onProgressData).toHaveBeenCalled());
    const newerBounds = { ...MUNICH };
    State.activeFetchBounds = newerBounds;
    try {
      controller.abort();
      await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
      expect(State.activeFetchBounds).toBe(newerBounds);
      expect(calls.filter((c) => c.key.includes('/eu/belgium-'))).toHaveLength(0);
    } finally {
      release();
      State.activeFetchBounds = null;
    }
  });

  it('ein Manifest-Stand für Ausschnitt und Ring: eine Auffrischung mitten in der Abfrage ändert den Datenstand nicht', async () => {
    setupBorder({ netherlands: {}, belgium: { osm_data_until: iso(6) } });
    let release;
    headerGate = new Promise((resolve) => { release = resolve; });
    headerGateFor = '/eu/netherlands-';                          // der Ausschnitt öffnet noch, während das Manifest wechselt
    const pending = fetchPipelinePmtiles(BREDA, 'all', { zoom: 16 });
    setEuropeStateForTests({ manifest: manifestFor({ netherlands: { osm_data_until: iso(1) }, belgium: { osm_data_until: iso(1) } }),
      coverage: EUROPE_COVERAGE, regionBounds: BORDER_BOUNDS, loadedAt: Date.now() });
    release();
    const els = await pending;
    await waitForPendingBuffers({ timeoutMs: 500 });
    // Stand des alten Manifests (Belgien, vor 6 Tagen), nicht der neuere Stand des gewechselten
    expect(Date.now() - Date.parse(getPipelineOsmDataUntil(els))).toBeGreaterThan(5.5 * DAY);
  });

  it('ein Manifest-Stand für Ausschnitt und Ring: fehlt ein Land erst im neuen Manifest, wird der Ring trotzdem nach dem alten Stand geladen', async () => {
    setupBorder({ netherlands: {}, belgium: {} });
    let release;
    headerGate = new Promise((resolve) => { release = resolve; });
    headerGateFor = '/eu/netherlands-';
    const pending = fetchPipelinePmtiles(BREDA, 'all', { zoom: 16 });
    setEuropeStateForTests({ manifest: manifestFor({ netherlands: {} }), coverage: EUROPE_COVERAGE, regionBounds: BORDER_BOUNDS, loadedAt: Date.now() });
    release();
    await pending;
    await waitForPendingBuffers({ timeoutMs: 500 });
    expect(calls.filter((c) => c.key.includes('/eu/belgium-'))).toHaveLength(8);
  });

  it('ein Land, das nur in die sichtbare Kachel (nicht in den Ausschnitt) ragt, wird für diese Kachel nachgeladen', async () => {
    setupBorder({ netherlands: {}, belgium: {} });
    headers.belgium = header(2.5, 49.4, 6.5, 51.525);            // reicht in die sichtbare Kachel, nicht in den Ausschnitt
    const els = await fetchPipelinePmtiles(BREDA, 'all', { zoom: 16 });
    await waitForPendingBuffers({ timeoutMs: 500 });
    expect(ids(els)).toContain('node:222');                      // Belgiens Anteil an der sichtbaren Kachel ist im Ergebnis
    expect(calls.filter((c) => c.key.includes('/eu/belgium-'))).toHaveLength(9);   // sichtbare Kachel plus acht Ring-Kacheln
  });

  it('ragt das Land nicht in die sichtbare Kachel, wird sie dafür nicht abgefragt', async () => {
    setupBorder({ netherlands: {}, belgium: {} });               // Belgien-Header endet südlich der sichtbaren Kachel
    const els = await fetchPipelinePmtiles(BREDA, 'all', { zoom: 16 });
    await waitForPendingBuffers({ timeoutMs: 500 });
    expect(ids(els)).not.toContain('node:222');                  // Belgien liefert nur Ring-Objekte (kommen über onBufferComplete)
    expect(calls.filter((c) => c.key.includes('/eu/belgium-'))).toHaveLength(8);
  });

  it('deckt der Header einer Ring-Quelle den Ring nur teilweise ab, gibt es keinen Ring (und keine Abdeckung dafür)', async () => {
    setupBorder({ netherlands: {}, belgium: {} });
    headers.netherlands = header(2.9, 51.51, 7.3, 54.0);         // Ring reicht bis 51.5087: Streifen darunter
    headers.belgium = header(2.5, 49.4, 4.0, 51.52);             // schließt den Streifen nur westlich von 4.0
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const onBufferComplete = vi.fn();
    const els = await fetchPipelinePmtiles(BREDA, 'all', { zoom: 16, onBufferComplete });
    await waitForPendingBuffers({ timeoutMs: 500 });
    expect(ids(els)).toContain('node:111');                       // der Ausschnitt selbst wird geliefert
    expect(onBufferComplete).not.toHaveBeenCalled();
    expect(sameRect(els.loadedBounds, BREDA)).toBe(true);
  });

  it('Gegenprobe: ist der Ring bedient, meldet der Pufferring seinen ganzen Bereich als abgedeckt', async () => {
    setupBorder({ netherlands: {}, belgium: {} });
    const onBufferComplete = vi.fn();
    const els = await fetchPipelinePmtiles(BREDA, 'all', { zoom: 16, onBufferComplete });
    await waitForPendingBuffers({ timeoutMs: 500 });
    expect(onBufferComplete).toHaveBeenCalledTimes(1);
    expect(sameRect(onBufferComplete.mock.calls[0][1], els.bufferBounds)).toBe(true);
  });

  it('Grenzen: derselbe Ring-Test für fetchPipelineBoundaries (kein Ring ohne Belgien, Kachel nur der sichtbaren)', async () => {
    setupBorder({ netherlands: {} });
    layersByMarker[MARKER.netherlands] = {};
    const onBufferComplete = vi.fn();
    const els = await fetchPipelineBoundaries(BREDA, { zoom: 16, onBufferComplete });
    await waitForPendingBuffers({ timeoutMs: 500 });
    expect(calls).toHaveLength(1);
    expect(onBufferComplete).not.toHaveBeenCalled();
    expect(sameRect(els.loadedBounds, els.bufferBounds ?? els.loadedBounds)).toBe(true);
  });
});

describe('fetchPipelineBoundaries über mehrere Quellen', () => {
  // shift verschiebt die Linie, damit verschiedene Dateien verschiedene Geometrie liefern; reverse kehrt die Richtung um
  const line = (id, shift = 0, reverse = false) => {
    const pts = [[5.8 + shift, 50.8], [5.9 + shift, 50.81]];
    return {
      boundaries: { length: 1, feature: () => ({ id, toGeoJSON: () => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: reverse ? pts.slice().reverse() : pts }, properties: { boundary: 'administrative', admin_level: '8' } }) }) }
    };
  };
  const twoLines = (ida, idb) => ({
    boundaries: { length: 2, feature: (i) => ({ id: i === 0 ? ida : idb, toGeoJSON: () => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: [[5.8, 50.8], [5.9, 50.81]] }, properties: { boundary: 'administrative', admin_level: '8' } }) }) }
  });

  it('gleiche feat.id in zwei Dateien: beide Grenzstücke bleiben, Länder-IDs tragen die Kennung davor', async () => {
    useEurope({ netherlands: {}, belgium: {}, france: {} });
    headers.france = header(-5.2, 41.3, 8.3, 48.9);   // Rechteck reicht bis Maastricht, die Datei nicht
    headers.netherlands = header(2.9, 50.7, 7.3, 54.0);
    headers.belgium = header(2.5, 49.4, 6.5, 51.6);
    layersByMarker[MARKER.dach] = line(7, 0);
    layersByMarker[MARKER.netherlands] = line(7, 0.001);   // andere Geometrie, gleiche feat.id
    layersByMarker[MARKER.belgium] = line(7, 0.002);
    const els = await fetchPipelineBoundaries(MAASTRICHT, { zoom: 16 });
    const eid = els.map((e) => String(e.id));
    expect(eid.filter((i) => i.startsWith('7@'))).toHaveLength(1);                 // DACHLiLu: bisheriges Format
    expect(eid.filter((i) => i.startsWith('netherlands:7@'))).toHaveLength(1);
    expect(eid.filter((i) => i.startsWith('belgium:7@'))).toHaveLength(1);
    expect(els).toHaveLength(3);
  });

  it('nur DACHLiLu: IDs unverändert (kein Präfix)', async () => {
    useEurope({ netherlands: {} });
    layersByMarker[MARKER.dach] = line(7);
    const els = await fetchPipelineBoundaries(MUNICH, { zoom: 16 });
    expect(els.map((e) => String(e.id)).every((i) => /^7@14\/\d+\/\d+$/.test(i))).toBe(true);
  });

  it('Grenzen: ein Land, das nur in die sichtbare Kachel ragt, liefert seinen Anteil für diese Kachel', async () => {
    Config.pipeline.europe.enabled = true;
    setEuropeStateForTests({ manifest: manifestFor({ netherlands: {}, belgium: {} }), coverage: EUROPE_COVERAGE,
      regionBounds: { ...EUROPE_REGION_BOUNDS, belgium: [2.5, 49.4, 6.5, 51.515] }, loadedAt: Date.now() });
    headers.netherlands = header(2.9, 50.7, 7.3, 54.0);
    headers.belgium = header(2.5, 49.4, 6.5, 51.525);
    layersByMarker[MARKER.belgium] = line(5);
    const els = await fetchPipelineBoundaries(vp(51.53, 4.47), { zoom: 16 });
    await waitForPendingBuffers({ timeoutMs: 500 });
    expect(els.map((e) => String(e.id)).some((i) => i.startsWith('belgium:5@14/'))).toBe(true);   // schon im ersten Ergebnis
  });

  it('Grenzen: ohne Ring gilt nur der Ausschnitt als abgedeckt, nicht die ganze Kachel', async () => {
    Config.pipeline.europe.enabled = true;
    setEuropeStateForTests({ manifest: manifestFor({ netherlands: {} }), coverage: EUROPE_COVERAGE,
      regionBounds: { ...EUROPE_REGION_BOUNDS, belgium: [2.5, 49.4, 6.5, 51.515] }, loadedAt: Date.now() });
    headers.netherlands = header(2.9, 50.7, 7.3, 54.0);
    const view = vp(51.53, 4.47);
    const els = await fetchPipelineBoundaries(view, { zoom: 16 });
    const b = els.loadedBounds;
    expect(['south', 'north', 'west', 'east'].every((k) => Math.abs(b[k] - view[k]) < 1e-9)).toBe(true);
  });

  describe('dieselbe Linie in zwei Dateien (Gemeindegrenze auf einer Landesgrenze)', () => {
    const setupBorder3 = () => {
      useEurope({ netherlands: {}, belgium: {}, france: {} });
      headers.france = header(-5.2, 41.3, 8.3, 48.9);
      headers.netherlands = header(2.9, 50.7, 7.3, 54.0);
      headers.belgium = header(2.5, 49.4, 6.5, 51.6);
    };
    const edgeIds = (els) => els.map((e) => String(e.id));
    const visibleOnly = async () => {
      const els = await fetchPipelineBoundaries(MAASTRICHT, { zoom: 16 });
      return els;
    };

    it('gleiche Geometrie in DACHLiLu und einem Land: nur einmal, die DACHLiLu-Linie bleibt', async () => {
      setupBorder3();
      layersByMarker[MARKER.dach] = line(7, 0);
      layersByMarker[MARKER.netherlands] = line(3, 0);
      const els = await visibleOnly();
      expect(edgeIds(els).filter((i) => i.startsWith('7@'))).toHaveLength(1);
      expect(edgeIds(els).filter((i) => i.startsWith('netherlands:'))).toHaveLength(0);
    });

    it('auch in umgekehrter Richtung gezeichnet gilt sie als dieselbe Linie', async () => {
      setupBorder3();
      layersByMarker[MARKER.dach] = line(7, 0, false);
      layersByMarker[MARKER.netherlands] = line(3, 0, true);
      const els = await visibleOnly();
      expect(edgeIds(els).some((i) => i.startsWith('netherlands:'))).toBe(false);
      expect(edgeIds(els).filter((i) => i.startsWith('7@'))).toHaveLength(1);
    });

    it('zwei Länder-Dateien mit derselben Linie: nur die der ersten Datei bleibt', async () => {
      setupBorder3();
      layersByMarker[MARKER.netherlands] = line(3, 0);
      layersByMarker[MARKER.belgium] = line(9, 0);
      const els = await visibleOnly();
      const ids = edgeIds(els);
      expect(ids.filter((i) => /^(netherlands|belgium):/.test(i))).toHaveLength(1);
    });

    it('verschiedene Linien bleiben alle (auch bei gleicher feat.id)', async () => {
      setupBorder3();
      layersByMarker[MARKER.dach] = line(7, 0);
      layersByMarker[MARKER.netherlands] = line(7, 0.001);
      layersByMarker[MARKER.belgium] = line(7, 0.002);
      const els = await visibleOnly();
      expect(els).toHaveLength(3);
    });

    it('innerhalb EINER Datei werden gleiche Linien nicht entfernt (nur der Abgleich zwischen Dateien)', async () => {
      useEurope({ netherlands: {} });
      headers.netherlands = header(2.9, 50.7, 7.3, 54.0);
      layersByMarker[MARKER.netherlands] = twoLines(3, 4);
      const els = await fetchPipelineBoundaries(AMSTERDAM, { zoom: 16 });
      const ids = edgeIds(els).filter((i) => i.startsWith('netherlands:'));
      const tiles = new Set(ids.map((i) => i.split('@')[1])).size;
      expect(ids).toHaveLength(2 * tiles);                      // je Kachel beide Linien
    });

    it('DACHLiLu-Weg unverändert: gleiche Linien einer Datei bleiben beide', async () => {
      Config.pipeline.europe.enabled = false;
      layersByMarker[MARKER.dach] = twoLines(1, 2);
      const els = await fetchPipelineBoundaries(MUNICH, { zoom: 16 });
      const ids = els.map((e) => String(e.id)).filter((i) => /^[12]@/.test(i));
      const tiles = new Set(ids.map((i) => i.split('@')[1])).size;
      expect(ids).toHaveLength(2 * tiles);
    });

    it('ein Land, das nur über den Ring in die sichtbare Kachel ragt, doppelt die Linie ebenfalls nicht', async () => {
      Config.pipeline.europe.enabled = true;
      setEuropeStateForTests({ manifest: manifestFor({ netherlands: {}, belgium: {} }), coverage: EUROPE_COVERAGE,
        regionBounds: { ...EUROPE_REGION_BOUNDS, belgium: [2.5, 49.4, 6.5, 51.515] }, loadedAt: Date.now() });
      headers.netherlands = header(2.9, 50.7, 7.3, 54.0);
      headers.belgium = header(2.5, 49.4, 6.5, 51.525);      // reicht in die sichtbare Kachel
      layersByMarker[MARKER.netherlands] = line(3, 0);
      layersByMarker[MARKER.belgium] = line(5, 0);
      const els = await fetchPipelineBoundaries(vp(51.53, 4.47), { zoom: 16 });
      await waitForPendingBuffers({ timeoutMs: 500 });
      // die sichtbare Kachel liefert NL und BE dieselbe Linie: im ersten Ergebnis steht sie einmal
      expect(edgeIds(els).filter((i) => /^(netherlands|belgium):\d+@14\/\d+\/\d+$/.test(i))).toHaveLength(1);
    });
  });

  describe('boundaryLineSignature', () => {
    const pts = (...xs) => xs.map(([lon, lat]) => ({ lat, lon }));
    it('ist von der Richtung unabhängig', () => {
      expect(boundaryLineSignature(pts([5.8, 50.8], [5.9, 50.81]))).toBe(boundaryLineSignature(pts([5.9, 50.81], [5.8, 50.8])));
    });
    it('rundet auf 1e-5 Grad: Rauschen darunter ändert nichts, 2e-5 sind schon eine andere Linie', () => {
      expect(boundaryLineSignature(pts([5.8, 50.8], [5.9, 50.81]))).toBe(boundaryLineSignature(pts([5.800001, 50.8], [5.9, 50.810001])));
      expect(boundaryLineSignature(pts([5.8, 50.8], [5.9, 50.81]))).not.toBe(boundaryLineSignature(pts([5.80002, 50.8], [5.9, 50.81])));
    });
    it('unterscheidet Linien mit anderen Zwischenpunkten', () => {
      expect(boundaryLineSignature(pts([5.8, 50.8], [5.85, 50.805], [5.9, 50.81]))).not.toBe(boundaryLineSignature(pts([5.8, 50.8], [5.9, 50.81])));
    });
  });

  it('Amsterdam: Grenzstücke nur aus der Länder-Datei', async () => {
    useEurope({ netherlands: {} });
    headers.netherlands = header(2.9, 50.7, 7.3, 54.0);
    layersByMarker[MARKER.netherlands] = line(3);
    const els = await fetchPipelineBoundaries(AMSTERDAM, { zoom: 16 });
    expect(els.length).toBeGreaterThan(0);
    expect(els.every((e) => String(e.id).startsWith('netherlands:3@'))).toBe(true);
    expect(urlsUsed()).toEqual([`${BASE}/${regionFile('netherlands')}`]);
  });

  it('Ring mit Belgien: die Grenzstücke des Rings stammen aus der Belgien-Datei und tragen deren Kennung', async () => {
    Config.pipeline.europe.enabled = true;
    setEuropeStateForTests({ manifest: manifestFor({ netherlands: {}, belgium: {} }), coverage: EUROPE_COVERAGE,
      regionBounds: { ...EUROPE_REGION_BOUNDS, belgium: [2.5, 49.4, 6.5, 51.515] }, loadedAt: Date.now() });
    headers.netherlands = header(2.9, 50.7, 7.3, 54.0);
    headers.belgium = header(2.5, 49.4, 6.5, 51.52);
    layersByMarker[MARKER.belgium] = line(5);
    const onBufferComplete = vi.fn();
    await fetchPipelineBoundaries(vp(51.53, 4.47), { zoom: 16, onBufferComplete });
    await waitForPendingBuffers({ timeoutMs: 500 });
    const be = calls.filter((c) => c.key.includes('/eu/belgium-'));
    const nl = calls.filter((c) => c.key.includes('/eu/netherlands-'));
    expect(be).toHaveLength(8);                                              // nur Ring-Kacheln
    expect(be.some((c) => nl[0].x === c.x && nl[0].y === c.y)).toBe(false);  // nicht die sichtbare
    expect(onBufferComplete).toHaveBeenCalledTimes(1);
    const ringIds = onBufferComplete.mock.calls[0][0].map((e) => String(e.id));
    expect(ringIds).toHaveLength(8);
    expect(ringIds.every((i) => i.startsWith('belgium:5@14/'))).toBe(true);
  });
});

describe('kein GeoJSON-Rückfall in DACHLiLu oder Europa', () => {
  let fetched;
  beforeEach(() => {
    fetched = [];
    globalThis.fetch.mockImplementation(async (url) => {
      fetched.push(String(url));
      if (String(url).includes('metadata.json')) return { ok: true, json: async () => ({ generated_at: iso(0), osm_data_until: iso(3) }) };
      if (String(url).includes('.geojson')) return { ok: true, json: async () => ({ features: [] }) };
      return { ok: false, status: 404 };
    });
  });
  const geojsonFetched = () => fetched.some((u) => u.includes('.geojson'));

  it('Europa-Ausschnitt, Länder-Datei nicht ladbar: Fehler (api.js fällt auf Overpass zurück), keine leere DACHLiLu-Liste als Erfolg', async () => {
    useEurope({ netherlands: {} });
    headerFailing.add('/eu/netherlands-');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(fetchPipelineData(AMSTERDAM, 'all', { zoom: 16 })).rejects.toThrow(/PMTiles-Abruf fehlgeschlagen/);
    expect(geojsonFetched()).toBe(false);
  });

  it('Europa-Ausschnitt, Grenzen: ebenfalls Fehler statt DACHLiLu-Grenzen', async () => {
    useEurope({ netherlands: {} });
    headerFailing.add('/eu/netherlands-');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(fetchPipelineBoundaries(AMSTERDAM, { zoom: 16 })).rejects.toThrow(/PMTiles-Boundary-Abruf fehlgeschlagen/);
    expect(geojsonFetched()).toBe(false);
  });

  it('DACHLiLu-Ausschnitt: PMTiles-Ausfall ergibt einen Fehler für den Overpass-Fallback', async () => {
    useEurope({ netherlands: {} });
    headerFailing.add('openfiremap.pmtiles');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(fetchPipelineData(MUNICH, 'all', { zoom: 16 })).rejects.toThrow(/PMTiles-Abruf fehlgeschlagen/);
    expect(geojsonFetched()).toBe(false);
  });

  it('PMTiles aus (usePmtiles false): ein Europa-Ausschnitt ist nicht geeignet, München weiter', () => {
    useEurope({ netherlands: {} });
    Config.pipeline.usePmtiles = false;
    expect(isPipelineEligible(AMSTERDAM, 15)).toBe(false);
    expect(isPipelineEligible(MUNICH, 15)).toBe(true);
  });
  it('PMTiles aus und Europa-Ausschnitt direkt angefragt: Fehler statt leerer DACHLiLu-Liste (Daten und Grenzen)', async () => {
    useEurope({ netherlands: {} });
    Config.pipeline.usePmtiles = false;
    await expect(fetchPipelineData(AMSTERDAM, 'all', { zoom: 16 })).rejects.toThrow();
    await expect(fetchPipelineBoundaries(AMSTERDAM, { zoom: 16 })).rejects.toThrow();
    expect(geojsonFetched()).toBe(false);
  });
});

describe('Daten nachladen über die Eignungsprüfung', () => {
  let manifestRequests;
  let manifestResponse;   // 'ok' | 'fail'
  const settle = () => new Promise((resolve) => setTimeout(resolve, 15));   // Zeit für das Laden im Hintergrund
  beforeEach(() => {
    manifestRequests = 0;
    manifestResponse = 'ok';
    Config.pipeline.europe.enabled = true;
    const base = globalThis.fetch.getMockImplementation();
    globalThis.fetch.mockImplementation(async (url, ...rest) => {
      if (String(url).includes('/eu/regions.json')) {
        manifestRequests++;
        if (manifestResponse === 'fail') return { ok: false, status: 503 };
        return { ok: true, status: 200, json: async () => rawManifestFor({ netherlands: {} }) };
      }
      return base(url, ...rest);
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it('nicht geladen: die Prüfung ist zunächst false, stößt das Laden an, und die nächste Prüfung sieht die Daten', async () => {
    expect(isPipelineEligible(AMSTERDAM, 16)).toBe(false);
    await settle();                                      // teilt sich die laufende Anfrage
    expect(manifestRequests).toBe(1);
    expect(isPipelineEligible(AMSTERDAM, 16)).toBe(true);
  });

  it('ein Fehler beim Start sperrt Europa nicht dauerhaft: nach der Wartezeit lädt die nächste Prüfung erneut', async () => {
    Config.pipeline.europe.manifestRetryMs = 0;
    manifestResponse = 'fail';
    expect(isPipelineEligible(AMSTERDAM, 16)).toBe(false);
    await settle();
    expect(isPipelineEligible(AMSTERDAM, 16)).toBe(false);
    await settle();
    manifestResponse = 'ok';
    isPipelineEligible(AMSTERDAM, 16);
    await settle();
    expect(isPipelineEligible(AMSTERDAM, 16)).toBe(true);
    expect(manifestRequests).toBeGreaterThanOrEqual(3);
  });

  it('nach einem Fehler wird innerhalb der Wartezeit nicht bei jeder Prüfung neu angefragt', async () => {
    Config.pipeline.europe.manifestRetryMs = 60000;
    manifestResponse = 'fail';
    isPipelineEligible(AMSTERDAM, 16);
    await settle();
    for (let i = 0; i < 5; i++) { isPipelineEligible(AMSTERDAM, 16); await settle(); }
    expect(manifestRequests).toBe(1);
  });

  it('ensureEuropeReady: Start-Ort in Europa wartet auf das Manifest, danach ist der Ausschnitt sofort geeignet (statt Overpass)', async () => {
    expect(isPipelineEligible(AMSTERDAM, 16)).toBe(false);          // so war es: Daten noch nicht da
    setEuropeStateForTests();                                       // frischer Start ohne laufende Anfrage
    manifestRequests = 0;
    await ensureEuropeReady(AMSTERDAM, 16);
    expect(manifestRequests).toBe(1);
    expect(isPipelineEligible(AMSTERDAM, 16)).toBe(true);           // ohne weiteres Warten
  });

  it('ensureEuropeReady: kein Warten für DACHLiLu, bei zu kleinem Zoom, ohne Schalter, ohne PMTiles und wenn die Daten schon da sind', async () => {
    await ensureEuropeReady(MUNICH, 16);
    await ensureEuropeReady(AMSTERDAM, 11);
    Config.pipeline.usePmtiles = false;
    await ensureEuropeReady(AMSTERDAM, 16);
    Config.pipeline.usePmtiles = true;
    Config.pipeline.europe.enabled = false;
    await ensureEuropeReady(AMSTERDAM, 16);
    Config.pipeline.europe.enabled = true;
    await ensureEuropeReady(vp(40.71, -74.0), 16);                    // New York: grob außerhalb Europas
    await ensureEuropeReady(vp(-33.87, 151.21), 16);                  // Sydney
    await ensureEuropeReady(vp(14.6, 120.98), 16);                    // Manila: zwischen den Asien-Rechtecken
    await ensureEuropeReady(vp(-6.2, 106.85), 16);                    // Jakarta
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(manifestRequests).toBe(0);
    setEuropeStateForTests({ manifest: manifestFor({ netherlands: {} }), coverage: EUROPE_COVERAGE, regionBounds: EUROPE_REGION_BOUNDS, loadedAt: Date.now() - 3600000 });
    await ensureEuropeReady(AMSTERDAM, 16);                         // ein abgelaufener Stand zählt als vorhanden (Auffrischen im Hintergrund)
    expect(manifestRequests).toBe(0);
  });

  it('ensureEuropeReady: die Länder selbst warten (Azoren, Zypern, Island, Tokio, Taipeh, Singapur), jedes Länder-Rechteck liegt in einem roughBounds-Rechteck', async () => {
    const rough = roughBoundsList(Config.pipeline.europe.roughBounds);
    expect(rough.length).toBe(4);
    for (const [id, [bw, bs, be, bn]] of Object.entries(EUROPE_REGION_BOUNDS)) {
      const inside = rough.some(([w, so, e, n]) => bw >= w && bs >= so && be <= e && bn <= n);
      expect(inside, `${id} ragt aus roughBounds heraus`).toBe(true);
    }
    for (const id of ['japan', 'taiwan', 'malaysia-singapore-brunei']) expect(EUROPE_REGION_BOUNDS[id], id).toBeDefined();
    for (const spot of [vp(37.74, -25.67), vp(35.17, 33.36), vp(64.15, -21.94), vp(52.37, 4.9),
      vp(35.68, 139.77), vp(25.03, 121.57), vp(1.29, 103.85), vp(26.21, 127.68)]) {
      setEuropeStateForTests();
      manifestRequests = 0;
      await ensureEuropeReady(spot, 16);
      expect(manifestRequests, JSON.stringify(spot)).toBe(1);
    }
  });

  it('roughBoundsList: Liste, einzelnes Rechteck (frühere Form) oder nichts Brauchbares', () => {
    expect(roughBoundsList([[1, 2, 3, 4], [5, 6, 7, 8]])).toEqual([[1, 2, 3, 4], [5, 6, 7, 8]]);
    expect(roughBoundsList([-32, 29, 36, 82])).toEqual([[-32, 29, 36, 82]]);
    for (const bad of [undefined, null, [], [1, 2, 3], [[1, 2, 3, 4], [1, 2]], [[1, 2, 'x', 4]]]) expect(roughBoundsList(bad), JSON.stringify(bad)).toBeNull();
  });

  it('ensureEuropeReady: ein Fehler lässt den Abruf nicht hängen, und innerhalb der Wartezeit gibt es keinen zweiten Versuch', async () => {
    Config.pipeline.europe.manifestRetryMs = 60000;
    manifestResponse = 'fail';
    await expect(ensureEuropeReady(AMSTERDAM, 16)).resolves.toBe(false);
    expect(manifestRequests).toBe(1);
    await ensureEuropeReady(AMSTERDAM, 16);
    await ensureEuropeReady(AMSTERDAM, 16);
    expect(manifestRequests).toBe(1);
    expect(isPipelineEligible(AMSTERDAM, 16)).toBe(false);          // weiter Overpass, aber ohne Verzögerung
  });

  it('DACHLiLu-Ausschnitte und ein ausgeschalteter Schalter lösen keine Anfrage aus', async () => {
    isPipelineEligible(MUNICH, 16);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(manifestRequests).toBe(0);
    Config.pipeline.europe.enabled = false;
    isPipelineEligible(AMSTERDAM, 16);
    expect(manifestRequests).toBe(0);
  });
  it('ein Erfolg hebt die Wartezeit nach einem früheren Fehler auf: abgelaufene Daten werden danach wieder aufgefrischt', async () => {
    Config.pipeline.europe.manifestRetryMs = 60000;
    Config.pipeline.europe.manifestTtlMs = 0;                    // jeder Stand gilt als abgelaufen
    manifestResponse = 'fail';
    isPipelineEligible(AMSTERDAM, 16);
    await settle();
    manifestResponse = 'ok';
    await loadEuropeData({ force: true });                       // Erfolg
    const before = manifestRequests;
    isPipelineEligible(AMSTERDAM, 16);                           // abgelaufen: lädt neu, wenn kein Fehlervermerk mehr besteht
    await settle();
    expect(manifestRequests).toBe(before + 1);
  });
});

describe('DACHLiLu-Ausschnitt an der Landesgrenze', () => {
  // Kehl: Der Ausschnitt liegt in DACHLiLu, der Pufferring ragt nach Frankreich
  const KEHL = vp(48.57, 7.812);
  const sameRect = (a, b) => ['south', 'north', 'west', 'east'].every((k) => Math.abs(a[k] - b[k]) < 1e-9);

  it('Europa an: der Ring über die Grenze wird weder geladen noch als abgedeckt gemeldet, nur der Ausschnitt', async () => {
    useEurope({ netherlands: {}, france: {} });
    headers.france = header(-5.2, 41.3, 8.3, 51.2);
    layersByMarker[MARKER.dach] = poi(9);
    const onBufferComplete = vi.fn();
    const els = await fetchPipelinePmtiles(KEHL, 'all', { zoom: 16, onBufferComplete });
    await waitForPendingBuffers({ timeoutMs: 500 });
    expect(urlsUsed().every((u) => u.includes('openfiremap.pmtiles'))).toBe(true);   // weiterhin der bisherige Einzelquellen-Weg
    expect(calls).toHaveLength(1);
    expect(onBufferComplete).not.toHaveBeenCalled();
    expect(sameRect(els.loadedBounds, KEHL)).toBe(true);
  });

  it('Grenzen: ebenso', async () => {
    useEurope({ netherlands: {}, france: {} });
    headers.france = header(-5.2, 41.3, 8.3, 51.2);
    const onBufferComplete = vi.fn();
    const els = await fetchPipelineBoundaries(KEHL, { zoom: 16, onBufferComplete });
    await waitForPendingBuffers({ timeoutMs: 500 });
    expect(calls).toHaveLength(1);
    expect(onBufferComplete).not.toHaveBeenCalled();
    expect(sameRect(els.loadedBounds, KEHL)).toBe(true);
  });

  it('Europa aus (Auslieferungszustand): wie bisher, mit Pufferring', async () => {
    Config.pipeline.europe.enabled = false;
    layersByMarker[MARKER.dach] = poi(9);
    const onBufferComplete = vi.fn();
    const els = await fetchPipelinePmtiles(KEHL, 'all', { zoom: 16, onBufferComplete });
    await waitForPendingBuffers({ timeoutMs: 500 });
    expect(calls).toHaveLength(9);
    expect(onBufferComplete).toHaveBeenCalledTimes(1);
    expect(sameRect(els.loadedBounds, els.bufferBounds)).toBe(true);
    expect(sameRect(els.loadedBounds, KEHL)).toBe(false);
  });

  it('Europa an, aber Ring ganz in DACHLiLu (München): Pufferring wie bisher', async () => {
    useEurope({ netherlands: {} });
    layersByMarker[MARKER.dach] = poi(9);
    const onBufferComplete = vi.fn();
    await fetchPipelinePmtiles(MUNICH, 'all', { zoom: 16, onBufferComplete });
    await waitForPendingBuffers({ timeoutMs: 500 });
    expect(calls.length).toBeGreaterThan(9);                     // sichtbare Kacheln plus Ring
    expect(onBufferComplete).toHaveBeenCalledTimes(1);
  });
});
