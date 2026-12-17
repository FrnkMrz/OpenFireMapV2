import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const FROM = { lat: 49.542, lon: 11.3358, label: 'Hydrant' };
const TO = { lat: 49.5412, lon: 11.3328, label: 'Ziel' };
const COORDS = [[FROM.lon, FROM.lat], [TO.lon, TO.lat]];
const FAST = { brouter: 60, brouterProfile: 20, osrm: 30, geocode: 30, elevation: 30 };

const json = (data) => ({ ok: true, status: 200, json: async () => data });
const brouterRoute = () => json({ features: [{ geometry: { coordinates: COORDS } }] });
const osrmRoute = () => json({ routes: [{ geometry: { coordinates: COORDS } }] });
const isUpload = (url) => url.endsWith('/profile');
const isOsrm = (url) => url.includes('project-osrm');
/** Antwortet nie; meldet sich nur beim Abbruch wie ein echtes fetch. */
const hang = (signal) => new Promise((_, reject) => {
  signal?.addEventListener('abort', () => reject(signal.reason));
});
const flatElevation = async (pts) => ({
  samples: pts.map((p) => ({ ...p, elevationM: 350 })), tilesLoaded: 1, source: 'Test'
});

function memoryStorage() {
  const data = new Map();
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k)
  };
}

/** Frisches Modul = neuer Seitenaufruf (leerer Arbeitsspeicher, sessionStorage bleibt). */
async function freshPage() {
  vi.resetModules();
  return import('../../src/js/water-supply/index.js');
}

describe('Zeitgrenzen und gemerktes Profil', () => {
  beforeEach(() => vi.stubGlobal('sessionStorage', memoryStorage()));
  afterEach(() => vi.unstubAllGlobals());

  it('wechselt bei hängendem BRouter auf OSRM und sagt, dass Hindernisse ungeprüft sind', async () => {
    const ws = await freshPage();
    const steps = [];
    const timeouts = { ...FAST, brouter: 1500 };
    const plan = await ws.planWaterSupply({
      from: FROM, to: TO, timeouts, elevationProvider: flatElevation,
      onProgress: (s) => steps.push(s),
      fetchImpl: (url, opts) => (isOsrm(url) ? osrmRoute() : hang(opts.signal))
    });
    expect(plan.route.source).toContain('OSRM');
    expect(plan.route.obstaclesChecked).toBe(false);
    const notice = plan.warnings.find((w) => w.type === 'route_fallback');
    expect(notice.message).toContain('(keine Antwort nach 2 s)');
    expect(notice.message).toContain('nicht geprüft');
    expect(steps).toEqual(['route', 'route_fallback', 'elevation']);
  });

  it('bricht auch ab, wenn nur der Antworttext hängt', async () => {
    const ws = await freshPage();
    const route = await ws.routeHoseLine(FROM, TO, {
      timeouts: FAST,
      fetchImpl: async (url) => {
        if (isOsrm(url)) return osrmRoute();
        if (isUpload(url)) return json({ profileid: 'custom_1' });
        return { ok: true, json: () => new Promise(() => {}) };
      }
    });
    expect(route.source).toContain('OSRM');
  });

  it('rechnet bei hängendem Profil-Upload mit dem BRouter-Standardprofil weiter', async () => {
    const ws = await freshPage();
    const route = await ws.routeHoseLine(FROM, TO, {
      timeouts: FAST,
      fetchImpl: async (url, opts) => (isUpload(url) ? hang(opts.signal) : brouterRoute())
    });
    expect(route.source).toBe('BRouter (hiking-beta)');
  });

  it('wartet in einer Hybrid-Strecke nur einmal auf den hängenden BRouter', async () => {
    const ws = await freshPage();
    let brouterCalls = 0;
    await ws.routeHoseLine(FROM, TO, {
      timeouts: FAST,
      viaPoints: [{ lat: 49.5418, lon: 11.335, directAfter: true }, { lat: 49.5415, lon: 11.334 }],
      fetchImpl: (url, opts) => {
        if (isOsrm(url)) return osrmRoute();
        brouterCalls++;
        return hang(opts.signal);
      }
    });
    expect(brouterCalls).toBe(2); // ein Upload, eine Route, nicht je Abschnitt
  });

  it('meldet hängende Höhendaten mit dem Namen des Dienstes', async () => {
    const ws = await freshPage();
    const tileProvider = ws.createTerrariumTileProvider({ timeoutMs: 20, fetchImpl: (_, opts) => hang(opts.signal) });
    await expect(ws.sampleElevationProfile([{ ...FROM, distanceM: 0 }], { tileProvider }))
      .rejects.toThrow(/Höhendaten .*keine Antwort/);
  });

  it('wartet beim Vergleich nur einmal auf hängende Höhendaten', async () => {
    const ws = await freshPage();
    let calls = 0;
    const result = await ws.compareWaterSources({
      target: TO, routeMode: 'direct',
      sources: [1, 2, 3].map((i) => ({ id: i, lat: FROM.lat + i * 0.001, lon: FROM.lon, label: `H${i}` })),
      elevationProvider: async () => {
        calls++;
        throw Object.assign(new Error('keine Antwort'), { name: 'TimeoutError' });
      }
    });
    expect(result.candidatesCount).toBe(3);
    expect(calls).toBe(1);
  });

  it('lädt das Profil nach einem Neuladen im selben Tab nicht erneut hoch', async () => {
    let uploads = 0;
    const used = [];
    const fetchImpl = async (url) => {
      if (isUpload(url)) return json({ profileid: `custom_${++uploads}` });
      used.push(new URL(url).searchParams.get('profile'));
      return brouterRoute();
    };
    await (await freshPage()).routeHoseLine(FROM, TO, { fetchImpl });
    await (await freshPage()).routeHoseLine(FROM, TO, { fetchImpl });
    expect(uploads).toBe(1);
    expect(used).toEqual(['custom_1', 'custom_1']);
  });

  it('lädt ein auf dem Server abgelaufenes Profil einmal neu hoch', async () => {
    let uploads = 0;
    let expired = false;
    const fetchImpl = async (url) => {
      if (isUpload(url)) return json({ profileid: `custom_${++uploads}` });
      if (expired && url.includes('custom_1')) return { ok: false, status: 500 };
      return brouterRoute();
    };
    await (await freshPage()).routeHoseLine(FROM, TO, { fetchImpl });
    expired = true;
    const route = await (await freshPage()).routeHoseLine(FROM, TO, { fetchImpl });
    expect(uploads).toBe(2);
    expect(route.source).toContain('Feuerwehr-Profil');
  });

  it('wiederholt bei Überlast einmal mit demselben Profil statt neu hochzuladen', async () => {
    const ws = await freshPage();
    const calls = [];
    const route = await ws.routeHoseLine(FROM, TO, {
      fetchImpl: async (url) => {
        calls.push(isUpload(url) ? 'upload' : 'route');
        if (isUpload(url)) return json({ profileid: 'custom_1' });
        if (calls.length === 2) {
          return { ok: false, status: 400, text: async () => 'operation killed by thread-priority-watchdog after 0 seconds' };
        }
        return brouterRoute();
      }
    });
    expect(calls).toEqual(['upload', 'route', 'route']);
    expect(route.source).toContain('Feuerwehr-Profil');
  });

  it('geht bei anderen BRouter-Fehlern ohne Wiederholung zu OSRM', async () => {
    const ws = await freshPage();
    let routeCalls = 0;
    const route = await ws.routeHoseLine(FROM, TO, {
      fetchImpl: async (url) => {
        if (isOsrm(url)) return osrmRoute();
        if (isUpload(url)) return json({ profileid: 'custom_1' });
        routeCalls++;
        return { ok: false, status: 400, text: async () => 'target island detected for section 0' };
      }
    });
    expect(routeCalls).toBe(1);
    expect(route.fallbackNotice).toContain('BRouter HTTP 400');
  });

  it('kommt ohne sessionStorage aus', async () => {
    vi.stubGlobal('sessionStorage', { getItem() { throw new Error('gesperrt'); }, setItem() { throw new Error('gesperrt'); } });
    const ws = await freshPage();
    const route = await ws.routeHoseLine(FROM, TO, {
      fetchImpl: async (url) => (isUpload(url) ? json({ profileid: 'custom_1' }) : brouterRoute())
    });
    expect(route.source).toContain('Feuerwehr-Profil');
  });
});
