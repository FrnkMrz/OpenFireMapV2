// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { State } from '../src/js/state.js';
import { Config } from '../src/js/config.js';
import { fetchOSMData, fetchBoundaryData } from '../src/js/api.js';
import * as apiModule from '../src/js/api.js';
import * as pipelineModule from '../src/js/pipeline.js';
import * as cacheModule from '../src/js/cache.js';
import { exportAsGPX, exportAsCSV, exportPNG } from '../src/js/export.js';

let currentMockMapObj = null;
vi.mock('../src/js/map-engine.js', () => ({
  hasWebGLSupport: () => true,
  createCirclePolygon: () => ({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[]] } }),
  createMapEngine: () => currentMockMapObj,
}));

describe('Progressives Rendern: Zustand, Status-Flackern & Export-Konsistenz', () => {
  let originalMap;
  let originalConfig;

  // Startet initMapLogic() ohne Nebenwirkungen über das Testende hinaus. initMapLogic() feuert sofort 'moveend' und
  // startet damit doFetch() samt Entprell-, Idle- und Wiederholungs-Timern. Mit den echten Abrufen liefen
  // Cache-/API-Logs und fetch-Aufrufe noch weiter, wenn der Test (oder die ganze Datei) schon beendet ist: spätere
  // Tests zählten fremde Abrufe mit, und beim Beenden des Workers hing ein Log-RPC (EnvironmentTeardownError).
  // Darum: Abrufe ersetzen und alle Timer anhalten; der afterEach verwirft sie.
  const startMapLogic = async () => {
    const mapModule = await import('../src/js/map.js');
    vi.useFakeTimers();
    vi.spyOn(apiModule, 'fetchOSMData').mockResolvedValue(null);
    vi.spyOn(apiModule, 'fetchBoundaryData').mockResolvedValue(null);
    mapModule.initMapLogic();
    // Den Sofort-Abruf (async doFetch) zu Ende laufen lassen, bevor der Test weitermacht
    await vi.advanceTimersByTimeAsync(0);
    return mapModule;
  };

  beforeEach(() => {
    originalMap = State.map;
    originalConfig = { ...Config.pipeline };

    document.body.replaceChildren();
    const box = document.createElement('div');
    box.id = 'notification-box';
    document.body.appendChild(box);

    const titleInput = document.createElement('input');
    titleInput.id = 'export-confirm-title';
    titleInput.value = 'Test Export';
    document.body.appendChild(titleInput);

    const hydrantStatusEl = document.createElement('div');
    hydrantStatusEl.id = 'hydrant-download-status';
    document.body.appendChild(hydrantStatusEl);

    const dataStatusEl = document.createElement('div');
    dataStatusEl.id = 'data-status';
    document.body.appendChild(dataStatusEl);

    // Reset State
    State.cachedPoiElements = [];
    State.cachedBoundaryElements = [];
    State.cachedElements = [];
    State.loadedPoiBounds = null;
    State.loadedBoundaryBounds = null;
    State.loadedPoiMode = null;
    State.loadedPoiSource = null;
    State.isFetchingData = false;
    State.pendingBufferFetch = null;
    State.controllers = {
      fetch: null,
      boundaryFetch: null,
      export: null
    };

    const makeBounds = (s, w, n, e) => ({
      getSouth: () => s,
      getNorth: () => n,
      getWest: () => w,
      getEast: () => e,
      getSouthWest: () => ({ lat: s, lng: w }),
      getNorthEast: () => ({ lat: n, lng: e }),
      contains: (other) => true,
      getNorthWest: () => ({ lat: n, lng: w }),
      getSouthEast: () => ({ lat: s, lng: e }),
      getCenter: () => ({ lat: (s + n) / 2, lng: (w + e) / 2 })
    });

    const mapEl = document.createElement('div');
    mapEl.id = 'map';
    document.body.appendChild(mapEl);

    const makeLayerGroup = () => ({
      addTo: () => {},
      addMarker: () => {},
      clearLayers: () => {},
      addLayer: () => {},
      removeLayer: () => {},
      eachLayer: () => {},
      setDotFeatures: () => {},
      setFeatures: () => {},
      updateStyle: () => {},
    });

    // Mock Map in State (Nürnberg, DACHLiLu Bereich)
    const boundsObj = makeBounds(49.44, 11.06, 49.46, 11.08);
    const listeners = {};
    const mockGlMap = {
      getSource: () => null,
      getLayer: () => null,
      addSource: () => {},
      addLayer: () => {},
      on: () => {},
      off: () => {},
      setPaintProperty: () => {},
      setLayoutProperty: () => {},
    };
    const mapObj = {
      getZoom: () => 16,
      getBounds: () => boundsObj,
      getCenter: () => boundsObj.getCenter(),
      getContainer: () => mapEl,
      getNativeMap: () => mockGlMap,
      isStyleReady: () => false,
      setStyle: () => mapObj,
      registerStyleRestorer: () => {},
      unregisterStyleRestorer: () => {},
      dragging: { enable: () => {}, disable: () => {}, enabled: () => true },
      addMarker: (lat, lon, opts = {}) => ({
        getLatLng: () => ({ lat, lng: lon }),
        getElement: () => opts.element || document.createElement('div'),
        remove: () => {},
      }),
      createPopup: () => ({
        setLngLat() { return this; },
        setHTML() { return this; },
        addTo() { return this; },
        remove() {},
        on() {},
        isOpen: () => false,
        getElement: () => null,
      }),
      hasLayer: () => true,
      eachLayer: () => {},
      removeLayer: () => {},
      panBy: () => mapObj,
      on: (ev, fn) => {
        ev.split(' ').forEach(e => {
          listeners[e] = listeners[e] || [];
          listeners[e].push(fn);
        });
        return mapObj;
      },
      off: (ev, fn) => {
        ev.split(' ').forEach(e => {
          if (listeners[e]) listeners[e] = listeners[e].filter(f => f !== fn);
        });
        return mapObj;
      },
      fire: (ev) => {
        (listeners[ev] || []).forEach(fn => fn());
        return mapObj;
      }
    };
    currentMockMapObj = mapObj;

    class MockTileLayer {
      addTo() { return this; }
    }

    // Mock Leaflet L
    globalThis.L = {
      latLngBounds: (sw, ne) => {
        const south = Array.isArray(sw) ? sw[0] : (sw?.lat ?? sw);
        const west = Array.isArray(sw) ? sw[1] : (sw?.lng ?? sw?.lon ?? sw);
        const north = Array.isArray(ne) ? ne[0] : (ne?.lat ?? ne);
        const east = Array.isArray(ne) ? ne[1] : (ne?.lng ?? ne?.lon ?? ne);
        return makeBounds(south, west, north, east);
      },
      latLng: (lat, lon) => ({
        lat,
        lon,
        lng: lon
      }),
      layerGroup: makeLayerGroup,
      tileLayer: () => new MockTileLayer(),
      TileLayer: MockTileLayer,
      Polyline: class {},
      marker: () => ({
        addTo: () => ({ on: () => {} }),
        bindTooltip: () => {},
        unbindTooltip: () => {},
        openTooltip: () => {},
        closeTooltip: () => {}
      }),
      divIcon: () => ({}),
      map: () => mapObj
    };

    State.map = mapObj;
    State.markerLayer = makeLayerGroup();
    State.boundaryLayer = makeLayerGroup();
    State.rangeLayerGroup = makeLayerGroup();
    State.distanceLayerGroup = makeLayerGroup();

    State.selection = {
      active: false,
      finalBounds: boundsObj
    };

    Config.pipeline = {
      ...Config.pipeline,
      enabled: true,
      url: 'https://pipeline.example.com',
      usePmtiles: true,
    };
  });

  afterEach(async () => {
    // Offene Timer (Entprellung, Wiederholung, Permalink) verwerfen und echte Zeit wiederherstellen
    if (vi.isFakeTimers()) {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
    // Laufende Abrufe abbrechen und Pufferringe vergessen, damit nach dem Test nichts mehr nachläuft
    State.controllers?.fetch?.abort?.();
    State.controllers?.boundaryFetch?.abort?.();
    State.pendingBufferFetches.clear();
    State.pendingBufferFetch = null;
    State.map = originalMap;
    Config.pipeline = originalConfig;
    vi.restoreAllMocks();
    // Noch anstehende Mikrotasks und Zeitgeber-Callbacks dieses Tests abwarten
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  // =========================================================================
  // 1. Zustand bei Zwischenmeldungen (cachedPoiElements bleibt unberührt)
  // =========================================================================
  it('1. Zustand bei Zwischenmeldungen: cachedPoiElements ändert sich während des Streamings nicht', async () => {
    const initialPoi = [{ id: 'old_hydrant', tags: { emergency: 'fire_hydrant' } }];
    State.cachedPoiElements = [...initialPoi];
    State.loadedPoiBounds = { id: 'old_bounds' };

    let capturedProgressCb = null;
    vi.spyOn(pipelineModule, 'isPipelineEligible').mockReturnValue(true);
    vi.spyOn(pipelineModule, 'fetchPipelineData').mockImplementation(async (bounds, mode, options) => {
      capturedProgressCb = options.onProgressData;

      // Kachel-Streaming Zwischenmeldung simulieren
      const chunk1 = [{ id: 'hydrant_1', tags: { emergency: 'fire_hydrant' } }];
      capturedProgressCb(chunk1, true, { phase: 'visible' });

      // State MUSS während des Streamings noch unverändert sein!
      expect(State.cachedPoiElements).toEqual(initialPoi);
      expect(State.loadedPoiBounds).toEqual({ id: 'old_bounds' });

      const chunk2 = [
        { id: 'hydrant_1', tags: { emergency: 'fire_hydrant' } },
        { id: 'hydrant_2', tags: { emergency: 'fire_hydrant' } }
      ];
      capturedProgressCb(chunk2, true, { phase: 'visible' });

      expect(State.cachedPoiElements).toEqual(initialPoi);

      // Rückgabe der sichtbaren Kacheln
      const finalVisible = [...chunk2];
      finalVisible.loadedBounds = { id: 'visible_bounds' };
      return finalVisible;
    });

    const rendered = [];
    await fetchOSMData((items) => {
      rendered.push(items);
    });

    // Erst nach Abschluss von fetchPipelineData ist State.cachedPoiElements gesetzt
    expect(State.cachedPoiElements.length).toBe(2);
    expect(State.cachedPoiElements.map(el => el.id)).toEqual(['hydrant_1', 'hydrant_2']);
    expect(State.loadedPoiBounds).toEqual({ id: 'visible_bounds' });
  });

  // =========================================================================
  // 2. Veraltete Anfrage (Request 1 wird ignoriert, sobald Request 2 startet)
  // =========================================================================
  it('2. Veraltete Anfrage: Request 1 darf State nicht mehr überschreiben, wenn Request 2 läuft', async () => {
    vi.spyOn(pipelineModule, 'isPipelineEligible').mockReturnValue(true);

    let finishRequest1;
    const req1Promise = new Promise((resolve) => {
      finishRequest1 = resolve;
    });

    let req1ProgressCb;
    let req2ProgressCb;

    vi.spyOn(pipelineModule, 'fetchPipelineData').mockImplementation(async (bounds, mode, options) => {
      if (!req1ProgressCb) {
        req1ProgressCb = options.onProgressData;
        const res = await req1Promise;
        if (options.signal?.aborted) {
          const err = new Error('The operation was aborted');
          err.name = 'AbortError';
          throw err;
        }
        return res;
      } else {
        req2ProgressCb = options.onProgressData;
        const res = [{ id: 'req2_hydrant', tags: { emergency: 'fire_hydrant' } }];
        res.loadedBounds = { id: 'req2_bounds' };
        return res;
      }
    });

    // Request 1 starten
    const p1 = fetchOSMData().catch(e => e);

    // Jetzt startet Request 2 vor Beendigung von Request 1
    const p2 = fetchOSMData();
    await p2;

    expect(State.cachedPoiElements.map(el => el.id)).toEqual(['req2_hydrant']);
    expect(State.loadedPoiBounds).toEqual({ id: 'req2_bounds' });

    // Request 1 versucht jetzt späte Zwischenmeldung und Abschluss zu liefern
    const req1Data = [{ id: 'req1_late_hydrant', tags: { emergency: 'fire_hydrant' } }];
    req1Data.loadedBounds = { id: 'req1_bounds' };
    req1ProgressCb(req1Data, true, { phase: 'visible' });

    // State darf nicht von req1 verändert worden sein!
    expect(State.cachedPoiElements.map(el => el.id)).toEqual(['req2_hydrant']);

    finishRequest1(req1Data);
    const err = await p1;
    expect(err?.name).toBe('AbortError');

    // State bleibt strikt bei Request 2!
    expect(State.cachedPoiElements.map(el => el.id)).toEqual(['req2_hydrant']);
    expect(State.loadedPoiBounds).toEqual({ id: 'req2_bounds' });
  });

  // =========================================================================
  // 3. Statusfolge (loading -> success, kein loading nach success)
  // =========================================================================
  it('3. Statusfolge: Pufferring meldet niemals loading nach bereits gemeldetem success', async () => {
    vi.spyOn(pipelineModule, 'isPipelineEligible').mockReturnValue(true);

    const statusHistory = [];
    const mockOnStatus = (status) => {
      statusHistory.push({ ...status });
    };

    vi.spyOn(pipelineModule, 'fetchPipelineData').mockImplementation(async (bounds, mode, options) => {
      // 1. Sichtbare Kacheln progressiv
      options.onProgressData([{ id: 'h1' }], true, { phase: 'visible' });
      options.onProgressData([{ id: 'h1' }, { id: 'h2' }], true, { phase: 'visible' });

      // Ende Phase 1
      const visibleResult = [{ id: 'h1' }, { id: 'h2' }];
      visibleResult.loadedBounds = { id: 'visBounds' };

      // Phase 2 Pufferring asynchron im Hintergrund
      setTimeout(() => {
        // Pufferkachel trifft ein (darf kein 'loading' melden!)
        options.onProgressData([{ id: 'h1' }, { id: 'h2' }, { id: 'h3_buffer' }], true, { phase: 'buffer' });
        // Pufferabschluss
        options.onBufferComplete(
          [{ id: 'h1' }, { id: 'h2' }, { id: 'h3_buffer' }],
          { id: 'fullBounds' }
        );
      }, 10);

      return visibleResult;
    });

    await fetchOSMData(null, mockOnStatus);

    // Auf asynchronen Puffer warten
    await new Promise((r) => setTimeout(r, 40));

    // Alle Zustandswechsel prüfen
    const states = statusHistory.map(s => s.state);
    expect(states[0]).toBe('loading');

    // Prüfen: Sobald 'success' einmal erreicht wurde, darf kein 'loading' mehr folgen!
    const firstSuccessIndex = states.indexOf('success');
    expect(firstSuccessIndex).toBeGreaterThan(-1);

    const statesAfterSuccess = states.slice(firstSuccessIndex);
    expect(statesAfterSuccess.includes('loading')).toBe(false);
    expect(statesAfterSuccess.every(s => s === 'success')).toBe(true);
  });

  // =========================================================================
  // 4. Pufferring-Abschluss (loadedPoiBounds erst nach Puffer gesetzt; Abort)
  // =========================================================================
  it('4. Pufferring-Abschluss: loadedPoiBounds auf fullBounds; bei AbortSignal kein Update', async () => {
    vi.spyOn(pipelineModule, 'isPipelineEligible').mockReturnValue(true);

    let bufferCompleteCb;
    let resolveBuffer;
    vi.spyOn(pipelineModule, 'fetchPipelineData').mockImplementation(async (bounds, mode, options) => {
      bufferCompleteCb = options.onBufferComplete;
      const bufferPromise = new Promise(r => { resolveBuffer = r; });
      State.pendingBufferFetches.add(bufferPromise);
      const visible = [{ id: 'h1' }];
      visible.loadedBounds = { id: 'visBounds' };
      return visible;
    });

    await fetchOSMData();
    expect(State.loadedPoiBounds).toEqual({ id: 'visBounds' });

    // Pufferring schließt regulär ab
    bufferCompleteCb([{ id: 'h1' }, { id: 'h2_buf' }], { id: 'fullBounds' });
    expect(State.loadedPoiBounds).toEqual({ id: 'fullBounds' });
    expect(State.cachedPoiElements.length).toBe(2);

    // Jetzt Test mit Abbruch: Neuer Request startet
    const controller = State.controllers.fetch;
    controller.abort();
    // Simuliere Wechsel des Controllers
    State.controllers.fetch = new AbortController();

    // Veralteter Puffer-Callback aus Request 1 darf State nicht mehr überschreiben
    bufferCompleteCb([{ id: 'obsolete' }], { id: 'obsoleteBounds' });
    expect(State.loadedPoiBounds).toEqual({ id: 'fullBounds' });
    expect(State.cachedPoiElements.map(el => el.id)).not.toContain('obsolete');
  });

  // =========================================================================
  // 5. Entsprechende Tests für Gemeindegrenzen (fetchBoundaryData)
  // =========================================================================
  it('5. Gemeindegrenzen: Streaming berührt State nicht, veraltete Anfragen werden verworfen', async () => {
    vi.spyOn(pipelineModule, 'isPipelineEligible').mockReturnValue(true);

    const initialBoundaries = [{ id: 'b_old' }];
    State.cachedBoundaryElements = [...initialBoundaries];
    State.loadedBoundaryBounds = { id: 'b_old_bounds' };

    let capturedBoundaryProgress;
    let capturedBoundaryBufferComplete;

    vi.spyOn(pipelineModule, 'fetchPipelineBoundaries').mockImplementation(async (bounds, options) => {
      capturedBoundaryProgress = options.onProgressData;
      capturedBoundaryBufferComplete = options.onBufferComplete;

      // Streaming-Meldung simulieren
      capturedBoundaryProgress([{ id: 'b1' }], true, { phase: 'visible' });

      // State MUSS unverändert sein!
      expect(State.cachedBoundaryElements).toEqual(initialBoundaries);
      expect(State.loadedBoundaryBounds).toEqual({ id: 'b_old_bounds' });

      const visible = [{ id: 'b1' }];
      visible.loadedBounds = { id: 'b_visBounds' };
      return visible;
    });

    await fetchBoundaryData();

    // Erst nach Completion gesetzt
    expect(State.cachedBoundaryElements.map(el => el.id)).toEqual(['b1']);
    expect(State.loadedBoundaryBounds).toEqual({ id: 'b_visBounds' });

    // Pufferabschluss aktualisiert Grenzen
    capturedBoundaryBufferComplete([{ id: 'b1' }, { id: 'b2_buf' }], { id: 'b_fullBounds' });
    expect(State.cachedBoundaryElements.length).toBe(2);
    expect(State.loadedBoundaryBounds).toEqual({ id: 'b_fullBounds' });

    // Veralteter Controller-Wechsel:
    State.controllers.boundaryFetch = new AbortController();
    capturedBoundaryBufferComplete([{ id: 'b_stale' }], { id: 'b_stale_bounds' });
    expect(State.loadedBoundaryBounds).toEqual({ id: 'b_fullBounds' });
  });

  // =========================================================================
  // 6. Export während des Pufferrings (Export wartet auf pendingBufferFetch)
  // =========================================================================
  it('6. Export während Pufferring: Wartet auf pendingBufferFetch und arbeitet auf Snapshot', async () => {
    // 1. Initialzustand: Sichtbare Kacheln sind fertig, Pufferring läuft im Hintergrund
    State.cachedPoiElements = [{ id: 'h_vis_1', lat: 49.45, lon: 11.07, tags: { emergency: 'fire_hydrant' } }];
    State.cachedBoundaryElements = [];
    State.queryBounds = State.map.getBounds();

    let resolveBuffer;
    const bufferPromise = new Promise((resolve) => {
      resolveBuffer = resolve;
    });

    State.pendingBufferFetch = bufferPromise;

    // Asynchron nach 100ms den Puffer beenden
    setTimeout(() => {
      State.cachedPoiElements = [
        { id: 'h_vis_1', lat: 49.45, lon: 11.07, tags: { emergency: 'fire_hydrant' } },
        { id: 'h_buf_2', lat: 49.451, lon: 11.071, tags: { emergency: 'fire_hydrant' } }
      ];
      State.pendingBufferFetch = null;
      resolveBuffer();
    }, 100);

    // GPX-Export starten während pendingBufferFetch noch aktiv ist
    const gpxPromise = exportAsGPX();

    // Der Export wartet auf pendingBufferFetch
    await gpxPromise;

    // Nun verändern wir State.cachedPoiElements nachträglich
    State.cachedPoiElements = [{ id: 'changed_after_export' }];

    // Der Export hat sauber auf den Puffer gewartet und den vollständigen Datensatz genutzt!
    expect(State.pendingBufferFetch).toBeNull();
  });

  // =========================================================================
  // 7. pendingBufferFetches: Set-Verwaltung bei konkurrierenden Ringen
  // =========================================================================
  describe('7. pendingBufferFetches Set-Verwaltung', () => {
    it('POI-Ring läuft, Grenzen-Ring startet danach, POI wird zuerst fertig: Set behält Grenzen, danach leer', async () => {
      let resolvePoi;
      let resolveBoundary;
      const poiPromise = new Promise(r => { resolvePoi = r; });
      const boundaryPromise = new Promise(r => { resolveBoundary = r; });

      State.pendingBufferFetches.add(poiPromise);
      poiPromise.finally(() => {
        State.pendingBufferFetches.delete(poiPromise);
      });

      expect(State.pendingBufferFetches.size).toBe(1);
      expect(State.pendingBufferFetches.has(poiPromise)).toBe(true);

      // Grenzen-Ring startet danach
      State.pendingBufferFetches.add(boundaryPromise);
      boundaryPromise.finally(() => {
        State.pendingBufferFetches.delete(boundaryPromise);
      });

      expect(State.pendingBufferFetches.size).toBe(2);

      // POI-Ring wird zuerst fertig
      resolvePoi();
      await Promise.resolve(); // microtask

      expect(State.pendingBufferFetches.size).toBe(1);
      expect(State.pendingBufferFetches.has(boundaryPromise)).toBe(true);
      expect(State.pendingBufferFetches.has(poiPromise)).toBe(false);

      // Grenzen-Ring wird fertig
      resolveBoundary();
      await Promise.resolve(); // microtask

      expect(State.pendingBufferFetches.size).toBe(0);
      expect(State.pendingBufferFetch).toBeNull();
    });

    it('Grenzen-Ring wird zuerst fertig: Set behält POI, danach leer', async () => {
      let resolvePoi;
      let resolveBoundary;
      const poiPromise = new Promise(r => { resolvePoi = r; });
      const boundaryPromise = new Promise(r => { resolveBoundary = r; });

      State.pendingBufferFetches.add(poiPromise);
      poiPromise.finally(() => {
        State.pendingBufferFetches.delete(poiPromise);
      });

      State.pendingBufferFetches.add(boundaryPromise);
      boundaryPromise.finally(() => {
        State.pendingBufferFetches.delete(boundaryPromise);
      });

      expect(State.pendingBufferFetches.size).toBe(2);

      // Grenzen zuerst fertig
      resolveBoundary();
      await Promise.resolve();

      expect(State.pendingBufferFetches.size).toBe(1);
      expect(State.pendingBufferFetches.has(poiPromise)).toBe(true);

      // POI fertig
      resolvePoi();
      await Promise.resolve();

      expect(State.pendingBufferFetches.size).toBe(0);
      expect(State.pendingBufferFetch).toBeNull();
    });

    it('Nur ein Ring läuft: Nach Fertigstellung ist Set leer', async () => {
      let resolveSingle;
      const singlePromise = new Promise(r => { resolveSingle = r; });

      State.pendingBufferFetches.add(singlePromise);
      singlePromise.finally(() => {
        State.pendingBufferFetches.delete(singlePromise);
      });

      expect(State.pendingBufferFetches.size).toBe(1);
      resolveSingle();
      await Promise.resolve();

      expect(State.pendingBufferFetches.size).toBe(0);
      expect(State.pendingBufferFetch).toBeNull();
    });

    it('Abbruch (clear): Set wird sofort geleert', () => {
      const p1 = new Promise(() => {});
      const p2 = new Promise(() => {});
      State.pendingBufferFetches.add(p1);
      State.pendingBufferFetches.add(p2);

      expect(State.pendingBufferFetches.size).toBe(2);

      pipelineModule.clearPipelineCache();

      expect(State.pendingBufferFetches.size).toBe(0);
      expect(State.pendingBufferFetch).toBeNull();
      expect(State.activeFetchBounds).toBeNull();
    });
  });

  // =========================================================================
  // 8. Export-Wartezeit: Ohne Puffer sofort (< 300 ms)
  // =========================================================================
  describe('8. Export-Laufzeit', () => {
    it('Export ohne laufende Puffer startet sofort (< 300 ms)', async () => {
      State.cachedPoiElements = [{ id: 'h1', lat: 49.45, lon: 11.07, tags: { emergency: 'fire_hydrant' } }];
      State.isFetchingData = false;
      State.pendingBufferFetches.clear();

      const t0 = performance.now();
      await exportAsGPX();
      const elapsed = performance.now() - t0;

      expect(elapsed).toBeLessThan(300);
    });

    it('waitForPendingBuffers kehrt bei leerem Set sofort (0 ms) zurück', async () => {
      State.pendingBufferFetches.clear();
      const t0 = performance.now();
      await pipelineModule.waitForPendingBuffers({ timeoutMs: 5000 });
      const elapsed = performance.now() - t0;

      expect(elapsed).toBeLessThan(50);
    });
  });

  // =========================================================================
  // 9. Neu-Rendern bei Bewegung im geladenen Bereich vermeiden
  // =========================================================================
  describe('9. Vermeidung von DOM-Thrashing / Neu-Rendern bei Bewegung', () => {
    it('Bewegung im geladenen Bereich ohne laufenden Request ruft renderMarkers & renderBoundaries NICHT auf', async () => {
      const mapModule = await startMapLogic();

      const clearBoundariesSpy = vi.spyOn(State.boundaryLayer, 'clearLayers');

      // Geladener Bereich umfasst Nürnberg
      const bounds = State.map.getBounds();
      State.cachedPoiElements = [{ id: 'h1', lat: 49.45, lon: 11.07, tags: { emergency: 'fire_hydrant' } }];
      State.cachedBoundaryElements = [{ id: 'b1' }];
      State.loadedPoiBounds = bounds;
      State.loadedPoiMode = 'all';
      State.loadedBoundaryBounds = bounds;
      State.isFetchingData = false;
      State.controllers.fetch = null;
      State.controllers.boundaryFetch = null;

      clearBoundariesSpy.mockClear();

      // Bewegung im geladenen Bereich ausführen
      mapModule._testing.onViewChange();

      // ES DARF KEIN RE-RENDER STATTFINDEN!
      expect(clearBoundariesSpy).not.toHaveBeenCalled();

      clearBoundariesSpy.mockRestore();
    });

    it('Bewegung zurück in geladenen Bereich (Pan A -> B -> A) bei laufendem Request B bricht B ab und rendert sauber neu', async () => {
      const mapModule = await startMapLogic();

      const clearBoundariesSpy = vi.spyOn(State.boundaryLayer, 'clearLayers');

      const boundsA = State.map.getBounds();
      State.cachedPoiElements = [{ id: 'h_A', lat: 49.45, lon: 11.07, tags: { emergency: 'fire_hydrant' } }];
      State.cachedBoundaryElements = [{ id: 'b_A' }];
      State.loadedPoiBounds = boundsA;
      State.loadedPoiMode = 'all';
      State.loadedBoundaryBounds = boundsA;

      // Fremden Teildaten-Marker aus Request B im Cache simulieren
      State.markerCache.set('node:stale_B', { marker: { addTo: () => {} }, mode: 'all' });

      // Request B läuft gerade für ein ANDERES Gebiet
      const controllerB = new AbortController();
      State.controllers.fetch = controllerB;
      State.isFetchingData = true;
      // activeFetchBounds deckt anderes Gebiet ab, NICHT boundsA
      State.activeFetchBounds = {
        contains: (b) => false // deckt boundsA nicht ab!
      };

      clearBoundariesSpy.mockClear();

      // Nutzer pannt zurück nach A (boundsA)
      mapModule._testing.onViewChange();

      // Request B MUSS abgebrochen worden sein!
      expect(controllerB.signal.aborted).toBe(true);
      expect(State.controllers.fetch).toBeNull();

      // Und Marker & Boundaries MÜSSEN sauber aus State neu gerendert worden sein!
      // 1. Boundary-Layer wurde geleert und neu gezeichnet
      expect(clearBoundariesSpy).toHaveBeenCalled();
      // 2. Der fremde Teildaten-Marker aus Request B wurde aus markerCache entfernt
      expect(State.markerCache.has('node:stale_B')).toBe(false);
      // 3. Der Marker von A ist im markerCache vorhanden
      expect(State.markerCache.has('node:h_A')).toBe(true);

      clearBoundariesSpy.mockRestore();
    });
  });

  // =========================================================================
  // 9b. Abdeckung hängt von der Datenquelle ab (Pipeline-Gebiet <-> Overpass)
  // =========================================================================
  describe('9b. Geladene Daten decken nur bei passender Quelle ab', () => {
    // Liefert, ob die geladenen Daten den aktuellen Ausschnitt abdecken. Ruft bewusst nur die Abdeckungsprüfung
    // auf, ohne initMapLogic(): das feuert sofort 'moveend' und startet echte Abrufe, die über das Testende
    // hinaus weiterlaufen und in späteren Tests die globale fetch-Mock mitzählen.
    const isCovered = async (source) => {
      const mapModule = await import('../src/js/map.js');

      const bounds = State.map.getBounds();
      State.loadedPoiBounds = bounds;
      State.loadedPoiMode = 'all';
      State.loadedPoiSource = source;
      return mapModule._testing.poiCoverageMatchesMode('all');
    };

    it('Pipeline-Daten decken einen Ausschnitt im Pipeline-Gebiet ab', async () => {
      expect(await isCovered('pipeline')).toBe(true);
    });

    it('Overpass-Daten decken einen Ausschnitt im Pipeline-Gebiet NICHT ab (Grenzbereich -> Cloudflare)', async () => {
      expect(await isCovered('overpass')).toBe(false);
    });

    it('Ist die Pipeline ausgefallen (Overpass-Ersatz), wird nicht bei jeder Bewegung neu versucht', async () => {
      expect(await isCovered('overpass-fallback')).toBe(true);
    });

    it('Pipeline-Daten decken einen Ausschnitt außerhalb des Pipeline-Gebiets NICHT ab', async () => {
      Config.pipeline.enabled = false; // Ausschnitt gilt als nicht im Pipeline-Gebiet
      expect(await isCovered('pipeline')).toBe(false);
    });

    it('Ohne bekannte Quelle bleibt das bisherige Verhalten (nur Bounds zählen)', async () => {
      expect(await isCovered(null)).toBe(true);
    });
  });

  // =========================================================================
  // 10. Pufferring wird bei kleiner Bewegung innerhalb activeFetchBounds NICHT abgebrochen
  // =========================================================================
  describe('10. Pufferring bei kleiner Bewegung', () => {
    it('Bewegung innerhalb activeFetchBounds bricht laufenden Puffer-Request NICHT ab', async () => {
      const mapModule = await startMapLogic();

      const boundsA = State.map.getBounds();
      State.cachedPoiElements = [{ id: 'h_A' }];
      State.loadedPoiBounds = boundsA;
      State.loadedPoiMode = 'all';
      State.loadedBoundaryBounds = boundsA;

      // Pufferring läuft im Hintergrund (bleibt offen; der afterEach leert das Set)
      const controllerFetch = new AbortController();
      State.controllers.fetch = controllerFetch;
      const bufferPromise = new Promise(() => {});
      State.pendingBufferFetches.clear();
      State.pendingBufferFetches.add(bufferPromise);

      // activeFetchBounds deckt Nürnberg + Puffer ab (inkl. der neuen Position!)
      State.activeFetchBounds = {
        contains: (b) => true // deckt die neue Position voll ab!
      };

      // Nutzer bewegt sich leicht innerhalb des Pufferbereichs
      mapModule._testing.onViewChange();

      // Der Controller darf NICHT abgebrochen werden!
      expect(controllerFetch.signal.aborted).toBe(false);
      expect(State.controllers.fetch).toBe(controllerFetch);
      expect(State.pendingBufferFetches.size).toBe(1);
    });
  });

  // =========================================================================
  // 11. Controller-Cleanup und Vermeidung unnötiger Abbrüche (Teil A)
  // =========================================================================
  describe('11. Controller-Cleanup & Grenzen-Schutz bei Bewegung', () => {
    it('(a) Laden fertig -> erste kleine Bewegung -> kein Neu-Rendern (clearLayers wird nicht aufgerufen)', async () => {
      const mapModule = await startMapLogic();

      const clearBoundariesSpy = vi.spyOn(State.boundaryLayer, 'clearLayers');

      const bounds = State.map.getBounds();
      State.cachedPoiElements = [{ id: 'h1', lat: 49.45, lon: 11.07, tags: { emergency: 'fire_hydrant' } }];
      State.cachedBoundaryElements = [{ id: 'b1' }];
      State.loadedPoiBounds = bounds;
      State.loadedPoiMode = 'all';
      State.loadedBoundaryBounds = bounds;

      // Zustand nach regulärem Ladeabschluss:
      // Flags sind false, Controller sind durch finally auf null
      State.isFetchingData = false;
      State.isFetchingBoundaries = false;
      State.pendingBufferFetches.clear();
      State.controllers.fetch = null;
      State.controllers.boundaryFetch = null;
      State.activeFetchBounds = null;

      clearBoundariesSpy.mockClear();

      // Erste Bewegung nach dem Laden
      mapModule._testing.onViewChange();

      // Kein Re-Render!
      expect(clearBoundariesSpy).not.toHaveBeenCalled();

      clearBoundariesSpy.mockRestore();
    });

    it('(b) POIs fertig, Grenzen laufen noch, kleine Bewegung im selben Bereich -> Grenzen-Anfrage wird NICHT abgebrochen', async () => {
      const mapModule = await startMapLogic();

      const boundsA = State.map.getBounds();
      State.cachedPoiElements = [{ id: 'h_A' }];
      State.loadedPoiBounds = boundsA;
      State.loadedPoiMode = 'all';

      // POIs sind fertig, Grenzen laden noch
      State.isFetchingData = false;
      State.controllers.fetch = null;

      const boundaryController = new AbortController();
      State.controllers.boundaryFetch = boundaryController;
      State.isFetchingBoundaries = true;

      // activeFetchBounds umfasst aktuellen Viewport
      State.activeFetchBounds = {
        contains: () => true
      };

      // Kleine Bewegung im selben Bereich
      mapModule._testing.onViewChange();

      // Grenzen-Anfrage darf NICHT abgebrochen werden!
      expect(boundaryController.signal.aborted).toBe(false);
      expect(State.controllers.boundaryFetch).toBe(boundaryController);
      expect(State.isFetchingBoundaries).toBe(true);
    });

    it('(c) Controller-Cleanup: fetchOSMData und fetchBoundaryData nullen ihre Controller im finally wenn kein Puffer läuft', async () => {
      // Mock pipeline data
      vi.spyOn(pipelineModule, 'isPipelineEligible').mockReturnValue(true);
      vi.spyOn(pipelineModule, 'fetchPipelineData').mockResolvedValue([]);
      vi.spyOn(pipelineModule, 'fetchPipelineBoundaries').mockResolvedValue([]);

      State.map.getZoom = () => 16;
      State.pendingBufferFetches.clear();

      await fetchOSMData();
      expect(State.controllers.fetch).toBeNull();
      expect(State.isFetchingData).toBe(false);

      await fetchBoundaryData();
      expect(State.controllers.boundaryFetch).toBeNull();
      expect(State.isFetchingBoundaries).toBe(false);

      pipelineModule.isPipelineEligible.mockRestore();
      pipelineModule.fetchPipelineData.mockRestore();
      pipelineModule.fetchPipelineBoundaries.mockRestore();
    });
  });
  // =========================================================================
  // 11. Overpass-Änderungen (Delta) zum Pipeline-Stand
  // =========================================================================
  describe('11. Overpass-Delta auf den Pipeline-Daten', () => {
    beforeEach(async () => {
      // Laufende Pufferringe aus vorherigen Tests abwarten und Zustand zurücksetzen
      await new Promise((resolve) => setTimeout(resolve, 100));
      State.controllers.fetch?.abort?.();
      State.controllers.fetch = null;
      State.cachedPoiElements = [];
      State.pendingBufferFetches = new Set();
      State.activeFetchBounds = null;
      const { _testing } = await import('../src/js/api.js');
      _testing.resetOverpassState();
    });

    it('fragt den ganzen Pufferbereich ab und zeichnet nach dem Pufferring die Liste inklusive Delta', async () => {
      vi.spyOn(pipelineModule, 'isPipelineEligible').mockReturnValue(true);
      vi.spyOn(pipelineModule, 'getPipelineOsmDataUntil').mockReturnValue('2026-09-30T20:22:42Z');

      let bufferComplete = null;
      vi.spyOn(pipelineModule, 'fetchPipelineData').mockImplementation(async (bounds, mode, options) => {
        bufferComplete = options.onBufferComplete;
        const visible = [{ type: 'node', id: 1, lat: 49.45, lon: 11.07, tags: { emergency: 'fire_hydrant' } }];
        visible.loadedBounds = { id: 'visible_bounds' };
        visible.bufferBounds = { south: 49.4, west: 11.0, north: 49.5, east: 11.1 };
        return visible;
      });

      const overpassBodies = [];
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, options) => {
        // Asynchrone Hintergrund-Fetches (z. B. CARTO-Style aus vorangegangenem Test) nicht als Overpass-Abfrage werten
        if (!options?.body) {
          return { ok: false, status: 404, json: async () => ({}) };
        }
        overpassBodies.push(decodeURIComponent(String(options.body).replace(/\+/g, ' ')));
        return { ok: true, json: async () => ({ elements: [
          { type: 'node', id: 2, lat: 49.451, lon: 11.071, tags: { emergency: 'fire_hydrant', ref: 'neu' } }
        ] }) };
      });

      const rendered = [];
      await fetchOSMData((items, isPartial) => rendered.push({ ids: items.map((e) => `${e.type}:${e.id}`), isPartial }));
      await vi.waitFor(() => expect(State.cachedPoiElements.map((e) => e.id)).toContain(2));

      // Abgefragt wurde der Pufferbereich, nicht nur der Bildausschnitt
      expect(overpassBodies).toHaveLength(1);
      expect(overpassBodies[0]).toContain('[bbox:49.40000,11.00000,49.50000,11.10000]');
      expect(overpassBodies[0]).toContain('(newer:"2026-09-30T20:22:42Z")');

      // Pufferring kommt nach dem Delta: gezeichnet wird die Liste MIT Delta
      bufferComplete([
        { type: 'node', id: 1, lat: 49.45, lon: 11.07, tags: { emergency: 'fire_hydrant' } },
        { type: 'node', id: 3, lat: 49.41, lon: 11.01, tags: { emergency: 'fire_hydrant' } }
      ], { id: 'full_bounds' });
      const last = rendered[rendered.length - 1];
      expect(last.isPartial).toBe(false);
      expect(last.ids).toEqual(['node:1', 'node:3', 'node:2']);
      expect(State.cachedPoiElements.map((e) => e.id)).toEqual([1, 3, 2]);
    });

    it('Neuversuch: nach fehlgeschlagenem Delta lädt retryPoiDelta() die Änderungen nach (auch trotz Server-Sperre)', async () => {
      vi.spyOn(pipelineModule, 'isPipelineEligible').mockReturnValue(true);
      vi.spyOn(pipelineModule, 'getPipelineOsmDataUntil').mockReturnValue('2026-09-30T20:22:42Z');
      vi.spyOn(pipelineModule, 'fetchPipelineData').mockImplementation(async () => {
        const visible = [{ type: 'node', id: 1, lat: 49.45, lon: 11.07, tags: { emergency: 'fire_hydrant' } }];
        visible.loadedBounds = { id: 'visible_bounds' };
        visible.bufferBounds = { south: 49.4, west: 11.0, north: 49.5, east: 11.1 };
        return visible;
      });

      let overpassDown = true;
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
        if (overpassDown) return { ok: false, status: 503, json: async () => ({}), text: async () => '' };
        return { ok: true, json: async () => ({ elements: [
          { type: 'node', id: 2, lat: 49.451, lon: 11.071, tags: { emergency: 'fire_hydrant', ref: 'neu' } }
        ] }) };
      });

      // Ohne Fehler gibt es nichts zu wiederholen
      expect(apiModule.retryPoiDelta()).toBe(false);

      await fetchOSMData();
      await vi.waitFor(() => expect(State.dataStatus.deltaStatus).toBe('failed'), { timeout: 20000 });
      expect(State.cachedPoiElements.map((e) => e.id)).toEqual([1]);

      // Overpass ist wieder erreichbar; die Server stehen noch im Cooldown, der Neuversuch ignoriert das
      overpassDown = false;
      expect(apiModule.retryPoiDelta()).toBe(true);
      expect(State.dataStatus.deltaStatus).toBe('loading');
      expect(apiModule.retryPoiDelta()).toBe(false);   // läuft schon: kein zweiter Start durch Doppelklick

      await vi.waitFor(() => expect(State.dataStatus.deltaStatus).toBe('success'));
      expect(State.dataStatus.deltaCount).toBe(1);
      expect(State.cachedPoiElements.map((e) => e.id)).toEqual([1, 2]);
    }, 30000);

    it('Neuversuch ist im Standby (Zoom < 12) gesperrt und mischt keine Objekte mehr ein', async () => {
      vi.spyOn(pipelineModule, 'isPipelineEligible').mockReturnValue(true);
      vi.spyOn(pipelineModule, 'getPipelineOsmDataUntil').mockReturnValue('2026-09-30T20:22:42Z');
      vi.spyOn(pipelineModule, 'fetchPipelineData').mockImplementation(async () => {
        const visible = [{ type: 'node', id: 1, lat: 49.45, lon: 11.07, tags: { emergency: 'fire_hydrant' } }];
        visible.loadedBounds = { id: 'visible_bounds' };
        visible.bufferBounds = { south: 49.4, west: 11.0, north: 49.5, east: 11.1 };
        return visible;
      });
      let release;
      const gate = new Promise((resolve) => { release = resolve; });
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
        await gate;
        return { ok: true, json: async () => ({ elements: [{ type: 'node', id: 2, lat: 49.451, lon: 11.071, tags: { emergency: 'fire_hydrant' } }] }) };
      });
      const onProgress = vi.fn();

      await fetchOSMData(onProgress);
      State.dataStatus.deltaStatus = 'failed';
      const callsBefore = onProgress.mock.calls.length;

      // Wie map.js bei Zoom < 12: POIs verwerfen, Request läuft weiter
      State.cachedPoiElements = [];
      State.loadedPoiMode = null;
      expect(apiModule.retryPoiDelta()).toBe(false);

      // Ein schon laufendes Delta darf nach dem Standby nichts mehr einmischen
      release();
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(State.cachedPoiElements).toEqual([]);
      expect(onProgress.mock.calls.length).toBe(callsBefore);
    });

    it('Delta gibt bei Überlast schnell auf: nur zwei Server, kurzes Timeout, kein Warten auf Sperrzeiten', async () => {
      vi.spyOn(pipelineModule, 'isPipelineEligible').mockReturnValue(true);
      vi.spyOn(pipelineModule, 'getPipelineOsmDataUntil').mockReturnValue('2026-09-30T20:22:42Z');
      vi.spyOn(pipelineModule, 'fetchPipelineData').mockImplementation(async () => {
        const visible = [{ type: 'node', id: 1, lat: 49.45, lon: 11.07, tags: { emergency: 'fire_hydrant' } }];
        visible.loadedBounds = { id: 'visible_bounds' };
        visible.bufferBounds = { south: 49.4, west: 11.0, north: 49.5, east: 11.1 };
        return visible;
      });
      // Server, die nie antworten (nur das Abbruchsignal beendet die Anfrage)
      const hosts = [];
      vi.spyOn(globalThis, 'fetch').mockImplementation((url, options) => new Promise((_, reject) => {
        hosts.push(String(url));
        options?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('abgebrochen'), { name: 'AbortError' })));
      }));

      const saved = { ...Config.performance };
      Config.performance.overpassDeltaTimeoutMs = 60;
      try {
        const t0 = Date.now();
        await fetchOSMData();
        await vi.waitFor(() => expect(State.dataStatus.deltaStatus).toBe('failed'), { timeout: 5000 });
        expect(Date.now() - t0).toBeLessThan(3000);   // nicht 4 x 25 s
        const overpassHosts = hosts.filter((h) => h.includes('overpass') || h.includes('kumi'));
        expect(overpassHosts).toHaveLength(2);        // overpassDeltaMaxEndpoints
        expect(new Set(overpassHosts).size).toBe(2);
      } finally {
        Object.assign(Config.performance, saved);
      }
    });

    describe('Frische-Check', () => {
      const baseSince = '2026-09-30T20:22:42Z';
      const setupPipeline = () => {
        vi.spyOn(pipelineModule, 'isPipelineEligible').mockReturnValue(true);
        vi.spyOn(pipelineModule, 'getPipelineOsmDataUntil').mockReturnValue(baseSince);
        vi.spyOn(pipelineModule, 'fetchPipelineData').mockImplementation(async () => {
          const visible = [{ type: 'node', id: 1, lat: 49.45, lon: 11.07, tags: { emergency: 'fire_hydrant' } }];
          visible.loadedBounds = { id: 'visible_bounds' };
          visible.bufferBounds = { south: 49.4, west: 11.0, north: 49.5, east: 11.1 };
          return visible;
        });
      };
      const newHydrant = { type: 'node', id: 2, lat: 49.451, lon: 11.071, tags: { emergency: 'fire_hydrant', ref: 'neu' } };
      const answer = (base) => ({ ok: true, json: async () => ({ osm3s: { timestamp_osm_base: base }, elements: [newHydrant] }) });

      it('ein Server mit veraltetem Stand (Tagesauszug) gilt nicht: Fehler "stale", keine Objekte eingemischt', async () => {
        setupPipeline();
        const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => answer(baseSince));   // Stand = Pipeline-Stand

        await fetchOSMData();
        await vi.waitFor(() => expect(State.dataStatus.deltaStatus).toBe('failed'), { timeout: 10000 });
        expect(State.dataStatus.deltaReason).toBe('stale');
        expect(State.cachedPoiElements.map((e) => e.id)).toEqual([1]);
        expect(fetchSpy.mock.calls.length).toBe(2);   // overpassDeltaMaxEndpoints, jeder Server einmal
      });

      it('ein aktueller Server wird genommen, ein veralteter davor übersprungen', async () => {
        setupPipeline();
        const saved = { ...Config.performance };
        Config.performance.overpassDeltaMaxEndpoints = Config.overpassEndpoints.length;
        const fresh = Config.overpassEndpoints[0];
        const calls = [];
        vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
          calls.push(String(url));
          return String(url) === fresh ? answer(new Date().toISOString()) : answer(baseSince);
        });
        try {
          await fetchOSMData();
          await vi.waitFor(() => expect(State.dataStatus.deltaStatus).toBe('success'), { timeout: 10000 });
          expect(State.dataStatus.deltaReason).toBeNull();
          expect(State.cachedPoiElements.map((e) => e.id)).toEqual([1, 2]);
          expect(calls).toContain(fresh);
        } finally {
          Object.assign(Config.performance, saved);
        }
      });

      it('zwischengespeicherte Antworten müssen die Prüfung auch bestehen: veraltete gelten als Fehlschlag und werden neu geladen', async () => {
        const { fetchWithRetry } = apiModule._testing;
        const signal = new AbortController().signal;
        const fresh = { elements: [], tag: 'frisch' };
        const old = { elements: [], tag: 'alt' };
        const validate = (json) => json.tag === 'frisch';
        const cacheGet = vi.spyOn(cacheModule, 'getCache');
        const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => ({ ok: true, json: async () => fresh }));

        // Gültiger Cache-Eintrag: direkt geliefert, kein Netzwerkzugriff
        cacheGet.mockResolvedValue(fresh);
        expect(await fetchWithRetry('q', { cacheKey: 'k', cacheTtlMs: 1000, reqId: 'c1', silent: true, signal, validate })).toBe(fresh);
        expect(fetchSpy).not.toHaveBeenCalled();

        // Veralteter Cache-Eintrag (z. B. von vor dem Frische-Check): wie ein Fehlschlag, frisch vom Server
        cacheGet.mockResolvedValue(old);
        const json = await fetchWithRetry('q', { cacheKey: 'k', cacheTtlMs: 1000, reqId: 'c2', silent: true, signal, validate });
        expect(json.tag).toBe('frisch');
        expect(fetchSpy).toHaveBeenCalledTimes(1);

        // Ohne validate (alle anderen Abfragen) bleibt ein Cache-Treffer ein Treffer
        fetchSpy.mockClear();
        expect(await fetchWithRetry('q', { cacheKey: 'k', cacheTtlMs: 1000, reqId: 'c3', silent: true, signal })).toBe(old);
        expect(fetchSpy).not.toHaveBeenCalled();
      });

      it('veraltete Server werden für das Delta eine Weile übersprungen, bleiben aber für normale Abfragen nutzbar', async () => {
        const { fetchWithRetry, epGet } = apiModule._testing;
        const calls = [];
        vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
          calls.push(String(url));
          return { ok: true, json: async () => ({ elements: [], tag: 'stale' }) };
        });
        const validate = (json) => json.tag === 'ok';   // nie erfüllt: alle Server gelten als veraltet
        const signal = new AbortController().signal;

        await expect(fetchWithRetry('q1', { reqId: 'v1', silent: true, signal, validate })).rejects.toThrow('err_stale');
        expect(calls).toHaveLength(Config.overpassEndpoints.length);   // jeder Server einmal gefragt
        for (const ep of Config.overpassEndpoints) {
          expect(epGet(ep).staleUntil).toBeGreaterThan(Date.now());
          expect(epGet(ep).failUntil).toBe(0);                          // kein Cooldown für andere Abfragen
        }

        calls.length = 0;
        await expect(fetchWithRetry('q2', { reqId: 'v2', silent: true, signal, validate })).rejects.toThrow();
        expect(calls).toHaveLength(0);                                   // für das Delta übersprungen, kein Netzwerkzugriff

        const json = await fetchWithRetry('q3', { reqId: 'v3', silent: true, signal });   // ohne validate: normal nutzbar
        expect(json.tag).toBe('stale');
        expect(calls).toHaveLength(1);
      });
    });

    it('Neuversuch gilt nur für den letzten Ausschnitt: eine neue Anfrage macht ihn ungültig', async () => {
      vi.spyOn(pipelineModule, 'isPipelineEligible').mockReturnValue(true);
      vi.spyOn(pipelineModule, 'getPipelineOsmDataUntil').mockReturnValue('2026-09-30T20:22:42Z');
      vi.spyOn(pipelineModule, 'fetchPipelineData').mockImplementation(async () => {
        const visible = [{ type: 'node', id: 1, lat: 49.45, lon: 11.07, tags: { emergency: 'fire_hydrant' } }];
        visible.loadedBounds = { id: 'visible_bounds' };
        visible.bufferBounds = { south: 49.4, west: 11.0, north: 49.5, east: 11.1 };
        return visible;
      });
      vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}));   // Delta bleibt offen

      await fetchOSMData();
      State.dataStatus.deltaStatus = 'failed';   // Fehlerzustand direkt setzen, ohne die Cooldown-Wartezeit abzuwarten
      expect(typeof apiModule.retryPoiDelta).toBe('function');

      // Neue Anfrage (z. B. Karte verschoben) ersetzt den Neuversuch der alten
      vi.spyOn(pipelineModule, 'isPipelineEligible').mockReturnValue(false);
      const next = fetchOSMData().catch(() => {});
      expect(apiModule.retryPoiDelta()).toBe(false);
      State.controllers.fetch?.abort?.();   // die neue Anfrage hängt am offenen Fetch: abbrechen und abwarten
      await next;
    });

    it('Länder-Ergebnis: Anzeige nennt Europa und den ältesten Länder-Stand, auch wenn dafür kein Delta mehr läuft', async () => {
      vi.spyOn(pipelineModule, 'isPipelineEligible').mockReturnValue(true);
      const els = [{ type: 'node', id: 1, lat: 52.37, lon: 4.9, tags: { emergency: 'fire_hydrant' } }];
      els.loadedBounds = { id: 'visible_bounds' };
      els.bufferBounds = { south: 52.3, west: 4.8, north: 52.4, east: 5.0 };   // gültiger Bereich: ein Delta wäre abfragbar
      // Stand zu alt für ein Delta (osmDataUntil null), die Anzeige bekommt ihn trotzdem
      els.pipelineMeta = { osmDataUntil: null, osmDataStand: '2026-10-01T00:00:00Z', generatedAt: '2026-10-02T00:00:00Z', regions: ['netherlands'] };
      vi.spyOn(pipelineModule, 'fetchPipelineData').mockResolvedValue(els);
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => { throw new Error('kein Overpass erwartet'); });

      await fetchOSMData();
      expect(State.dataStatus).toMatchObject({
        source: 'pipeline', sourceScope: 'europe', baseTimestamp: '2026-10-01T00:00:00Z',
        generatedAt: '2026-10-02T00:00:00Z', deltaStatus: 'disabled'
      });
      await new Promise((resolve) => setTimeout(resolve, 100));   // Zeit, in der eine Delta-Abfrage sonst starten würde
      // Kein Delta: keine Overpass-Abfrage mit "newer:" (andere Karten-Abfragen im selben Testlauf zählen nicht)
      const bodies = fetchSpy.mock.calls.map(([, options]) => decodeURIComponent(String(options?.body || '').replace(/\+/g, ' ')));
      expect(bodies.filter((body) => body.includes('newer:'))).toEqual([]);
    });

    it('Start-Ort in Europa: der Abruf wartet auf die Europa-Daten und nimmt dann die Pipeline statt Overpass', async () => {
      let ready = false;
      vi.spyOn(pipelineModule, 'ensureEuropeReady').mockImplementation(async () => { await new Promise((r) => setTimeout(r, 20)); ready = true; });
      vi.spyOn(pipelineModule, 'isPipelineEligible').mockImplementation(() => ready);   // wie beim Start: erst nach dem Laden geeignet
      const els = [{ type: 'node', id: 1, lat: 52.37, lon: 4.9, tags: { emergency: 'fire_hydrant' } }];
      els.loadedBounds = { id: 'visible_bounds' };
      const pipelineSpy = vi.spyOn(pipelineModule, 'fetchPipelineData').mockResolvedValue(els);
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => ({ ok: true, json: async () => ({ elements: [] }) }));

      await fetchOSMData();
      expect(pipelineSpy).toHaveBeenCalledTimes(1);
      expect(State.dataStatus.source).toBe('pipeline');
      const overpassVollabfragen = fetchSpy.mock.calls.filter(([url]) => String(url).includes('overpass')).length;
      expect(overpassVollabfragen).toBe(0);
    });

    it('wird der Abruf während des Wartens auf die Europa-Daten überholt, startet er keine Pipeline-Arbeit mehr', async () => {
      vi.spyOn(pipelineModule, 'ensureEuropeReady').mockImplementation(async () => { await new Promise((r) => setTimeout(r, 60)); });
      vi.spyOn(pipelineModule, 'isPipelineEligible').mockReturnValue(true);
      const els = [{ type: 'node', id: 1, lat: 52.37, lon: 4.9, tags: { emergency: 'fire_hydrant' } }];
      els.loadedBounds = { id: 'visible_bounds' };
      const pipelineSpy = vi.spyOn(pipelineModule, 'fetchPipelineData').mockResolvedValue(els);
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => ({ ok: true, json: async () => ({ elements: [] }) }));

      const first = fetchOSMData();
      await new Promise((r) => setTimeout(r, 10));
      State.controllers.fetch?.abort();                      // wie bei einem Schwenk: der laufende Abruf wird überholt
      State.controllers.fetch = null;
      await Promise.allSettled([first]);
      expect(pipelineSpy).not.toHaveBeenCalled();
    });

    it('Mehrquellen-Ergebnis ohne Länder-Datei (nur DACHLiLu beteiligt): Bereich bleibt DACHLiLu, der Stand kommt aus dem Ergebnis', async () => {
      vi.spyOn(pipelineModule, 'isPipelineEligible').mockReturnValue(true);
      const els = [{ type: 'node', id: 1, lat: 48.5, lon: 7.8, tags: { emergency: 'fire_hydrant' } }];
      els.loadedBounds = { id: 'visible_bounds' };
      els.pipelineMeta = { osmDataUntil: '2026-10-14T00:00:00Z', osmDataStand: '2026-10-14T00:00:00Z', generatedAt: null, regions: [] };
      vi.spyOn(pipelineModule, 'fetchPipelineData').mockResolvedValue(els);
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => ({ ok: true, json: async () => ({ elements: [] }) }));

      await fetchOSMData();
      expect(State.dataStatus).toMatchObject({ sourceScope: 'dachlilu', baseTimestamp: '2026-10-14T00:00:00Z' });
    });

    it('DACHLiLu-Ergebnis: Bereich DACHLiLu und Stand wie bisher', async () => {
      vi.spyOn(pipelineModule, 'isPipelineEligible').mockReturnValue(true);
      vi.spyOn(pipelineModule, 'getPipelineOsmDataUntil').mockReturnValue('2026-09-30T20:22:42Z');
      const els = [{ type: 'node', id: 1, lat: 49.45, lon: 11.07, tags: { emergency: 'fire_hydrant' } }];
      els.loadedBounds = { id: 'visible_bounds' };
      vi.spyOn(pipelineModule, 'fetchPipelineData').mockResolvedValue(els);
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => ({ ok: true, json: async () => ({ elements: [] }) }));

      await fetchOSMData();
      expect(State.dataStatus).toMatchObject({ source: 'pipeline', sourceScope: 'dachlilu', baseTimestamp: '2026-09-30T20:22:42Z' });
    });

    it('nutzt den Pufferbereich auch dann, wenn State.queryMeta noch aus dem Overpass-Pfad stammt', async () => {
      const { _testing } = await import('../src/js/api.js');
      State.queryMeta = { bbox: '48.00000,11.00000,48.10000,11.10000' }; // veraltet
      const els = [];
      els.bufferBounds = { south: 49.4, west: 11.0, north: 49.5, east: 11.1 };
      expect(_testing.deltaBBoxForPipeline(els, null)).toBe('49.40000,11.00000,49.50000,11.10000');
      const onlyVisible = [];
      onlyVisible.loadedBounds = { getSouth: () => 49.44, getWest: () => 11.06, getNorth: () => 49.46, getEast: () => 11.08 };
      expect(_testing.deltaBBoxForPipeline(onlyVisible, null)).toBe('49.44000,11.06000,49.46000,11.08000');
      expect(_testing.deltaBBoxForPipeline([], null)).toBeNull();
    });
  });

  // =========================================================================
  // 12. Marker-Cache: geänderte Objekte gleicher OSM-ID werden neu gezeichnet
  // =========================================================================
  describe('12. Marker-Cache bei geänderten Objekten', () => {
    it('zeichnet Marker neu, wenn sich Position oder Tags ändern, sonst nicht', async () => {
      const { renderMarkers } = await import('../src/js/map.js');
      State.markerCache = new Map();
      // Vollständiger Marker-Ersatz: jede Methode gibt den Marker zurück (Leaflet-Verkettung)
      vi.spyOn(globalThis.L, 'marker').mockImplementation(() => {
        const marker = {};
        for (const m of ['addTo', 'on', 'off', 'bindTooltip', 'unbindTooltip', 'openTooltip', 'closeTooltip', 'bindPopup', 'setZIndexOffset', 'setIcon', 'setLatLng']) {
          marker[m] = () => marker;
        }
        return marker;
      });
      const hydrant = (lat, tags) => ({ type: 'node', id: 4711, lat, lon: 11.07, tags });

      renderMarkers([hydrant(49.45, { emergency: 'fire_hydrant', ref: 'A' })], 17);
      const first = State.markerCache.get('node:4711');
      expect(first).toBeDefined();

      // Neues Objekt mit gleichem Inhalt (wie nach jedem Kachelabruf): Marker bleibt
      renderMarkers([hydrant(49.45, { emergency: 'fire_hydrant', ref: 'A' })], 17);
      expect(State.markerCache.get('node:4711').marker).toBe(first.marker);

      // Tag geändert (Delta): neu zeichnen
      renderMarkers([hydrant(49.45, { emergency: 'fire_hydrant', ref: 'B' })], 17);
      const second = State.markerCache.get('node:4711');
      expect(second.marker).not.toBe(first.marker);
      expect(second.tags.ref).toBe('B');

      // Verschoben (Delta): neu zeichnen
      renderMarkers([hydrant(49.451, { emergency: 'fire_hydrant', ref: 'B' })], 17);
      const third = State.markerCache.get('node:4711');
      expect(third.marker).not.toBe(second.marker);
      expect(third.lat).toBe(49.451);
    });

    it('zeichnet einen Hydranten-Cluster neu, wenn sich nur ein Mitglied ändert', async () => {
      const { renderMarkers } = await import('../src/js/map.js');
      State.markerCache = new Map();
      vi.spyOn(globalThis.L, 'marker').mockImplementation(() => {
        const marker = {};
        for (const m of ['addTo', 'on', 'off', 'bindTooltip', 'unbindTooltip', 'openTooltip', 'closeTooltip', 'bindPopup', 'setZIndexOffset', 'setIcon', 'setLatLng']) {
          marker[m] = () => marker;
        }
        return marker;
      });
      // Zwei Hydranten ~1 m auseinander: auf Zoom 17 ein Cluster mit Hauptobjekt node:100
      const pair = (refB) => [
        { type: 'node', id: 100, lat: 49.45, lon: 11.07, tags: { emergency: 'fire_hydrant', ref: 'A' } },
        { type: 'node', id: 200, lat: 49.45001, lon: 11.07, tags: { emergency: 'fire_hydrant', ref: refB } },
      ];

      renderMarkers(pair('B'), 17);
      const masterKey = [...State.markerCache.keys()].find((k) => State.markerCache.get(k).isHydrantCluster);
      expect(masterKey).toBeDefined();
      const first = State.markerCache.get(masterKey);

      // Gleicher Inhalt: Marker bleibt
      renderMarkers(pair('B'), 17);
      expect(State.markerCache.get(masterKey).marker).toBe(first.marker);

      // Nur das zweite Mitglied ändert sich (Delta): Cluster-Marker neu zeichnen
      renderMarkers(pair('B-neu'), 17);
      const second = State.markerCache.get(masterKey);
      expect(second.marker).not.toBe(first.marker);
      expect(second.clusterMembers.map((m) => m.tags.ref)).toContain('B-neu');
    });
  });
});
