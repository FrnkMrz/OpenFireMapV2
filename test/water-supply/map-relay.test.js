// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const {
  planWaterSupplyMock,
  compareWaterSourcesMock,
  reverseGeocodePlaceMock,
  geocodePlaceMock,
  detectVectorObstaclesFromMapMock,
  mergeObstaclesIntoPlanMock
} = vi.hoisted(() => ({
  planWaterSupplyMock: vi.fn(),
  compareWaterSourcesMock: vi.fn(),
  reverseGeocodePlaceMock: vi.fn(),
  geocodePlaceMock: vi.fn(),
  detectVectorObstaclesFromMapMock: vi.fn(() => []),
  mergeObstaclesIntoPlanMock: vi.fn(() => [])
}));

vi.mock('../../src/js/water-supply/index.js', () => ({
  planWaterSupply: planWaterSupplyMock,
  compareWaterSources: compareWaterSourcesMock,
  reverseGeocodePlace: reverseGeocodePlaceMock,
  geocodePlace: geocodePlaceMock,
  detectVectorObstaclesFromMap: detectVectorObstaclesFromMapMock,
  mergeObstaclesIntoPlan: mergeObstaclesIntoPlanMock
}));

import { State } from '../../src/js/state.js';
import { registerDialog, unregisterDialog } from '../../src/js/ui.js';
import {
  closeRelayPanel,
  isRelayPanelOpen,
  openRelayFromTarget,
  openRelayFromWaterSource
} from '../../src/js/water-supply/map-relay.js';

function createMockLeafletMap() {
  const listeners = new Map();
  const container = document.createElement('div');
  document.body.appendChild(container);
  const layers = new Set();

  return {
    _listeners: listeners,
    _layers: layers,
    _container: container,
    getContainer: () => container,
    on: vi.fn((event, handler) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(handler);
    }),
    off: vi.fn((event, handler) => {
      listeners.get(event)?.delete(handler);
    }),
    emit(event, payload) {
      for (const fn of listeners.get(event) || []) fn(payload);
    },
    hasLayer: vi.fn((layer) => layers.has(layer)),
    removeLayer: vi.fn((layer) => {
      layers.delete(layer);
    }),
    fitBounds: vi.fn(),
    panTo: vi.fn(),
    registerStyleRestorer: vi.fn(),
    unregisterStyleRestorer: vi.fn(),
    getNativeMap: () => ({ getSource: () => null, getLayer: () => null, addSource: vi.fn(), addLayer: vi.fn() }),
    isStyleReady: () => false,
    _activeMarkers: new Set(),
    addMarker: vi.fn((lat, lon, opts = {}) => {
      const markerListeners = new Map();
      const marker = {
        _coords: [lat, lon],
        _opts: opts,
        _popupContent: null,
        setPopup(popup) {
          marker._popupContent = popup?._domContent ?? null;
          return marker;
        },
        on(ev, fn) {
          markerListeners.set(ev, fn);
          return marker;
        },
        getLatLng() {
          return { lat, lng: lon };
        },
        remove() {
          layers.delete(marker);
        }
      };
      layers.add(marker);
      return marker;
    }),
    createPopup: vi.fn(() => {
      const popup = {
        _domContent: null,
        setDOMContent(node) {
          popup._domContent = node;
          return popup;
        }
      };
      return popup;
    })
  };
}

function createMockLeafletGlobal() {
  const makeLayerGroup = () => {
    const items = [];
    const group = {
      _items: items,
      addTo(map) {
        map._layers.add(group);
        return group;
      },
      clearLayers() {
        items.length = 0;
      },
      addLayer(item) {
        items.push(item);
      }
    };
    return group;
  };

  const makeMarker = (coords, opts = {}) => {
    const markerListeners = new Map();
    const marker = {
      _coords: coords,
      _opts: opts,
      addTo(group) {
        group.addLayer(marker);
        return marker;
      },
      bindTooltip() {
        return marker;
      },
      bindPopup(content) {
        marker._popupContent = content;
        return marker;
      },
      on(ev, fn) {
        markerListeners.set(ev, fn);
        return marker;
      },
      getLatLng() {
        return { lat: coords[0], lng: coords[1] };
      }
    };
    return marker;
  };

  const makePolyline = (coords, opts = {}) => {
    const line = {
      _coords: coords,
      _opts: opts,
      addTo(group) {
        group.addLayer(line);
        return line;
      },
      getBounds() {
        return { _coords: coords };
      }
    };
    return line;
  };

  return {
    layerGroup: vi.fn(makeLayerGroup),
    divIcon: vi.fn((opts) => ({ _divIcon: opts })),
    marker: vi.fn(makeMarker),
    polyline: vi.fn(makePolyline),
    DomEvent: {
      disableClickPropagation: vi.fn(),
      disableScrollPropagation: vi.fn()
    }
  };
}

describe('water-supply/map-relay.js', () => {
  let mockMap;

  beforeEach(() => {
    document.body.innerHTML = '';
    mockMap = createMockLeafletMap();
    globalThis.L = createMockLeafletGlobal();
    State.map = mockMap;
    State.lang = 'de';

    planWaterSupplyMock.mockReset();
    compareWaterSourcesMock.mockReset();
    reverseGeocodePlaceMock.mockReset();
    geocodePlaceMock.mockReset();
    State.cachedPoiElements = [];
    // jsdom hat keine Layout-Engine (getClientRects() liefert sonst immer []),
    // für registerDialog()-Sichtbarkeitsprüfungen wie im echten Browser simulieren.
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function () {
      if (this.hidden || this.classList.contains('hidden')) return [];
      return [{ width: 100, height: 40 }];
    });
  });

  afterEach(() => {
    closeRelayPanel();
    State.map = null;
    State.selection = { active: false };
    delete globalThis.L;
    vi.restoreAllMocks();
  });

  it('öffnet das Panel ab einem Wasserentnahmepunkt und setzt P1 + Picking-Modus', () => {
    expect(isRelayPanelOpen()).toBe(false);

    openRelayFromWaterSource({ lat: 49.5421, lon: 11.3605, label: 'Überflurhydrant DN 100' });

    expect(isRelayPanelOpen()).toBe(true);
    const panel = document.getElementById('ofm-relay-panel');
    expect(panel).not.toBeNull();
    expect(panel.querySelector('#ofm-relay-from').value).toBe('Überflurhydrant DN 100');
    expect(mockMap.getContainer().classList.contains('ofm-relay-picking')).toBe(true);
    expect(mockMap.on).toHaveBeenCalledWith('click', expect.any(Function));
  });

  it('rendert englische Beschriftungen bei State.lang !== de', () => {
    State.lang = 'en';
    openRelayFromWaterSource({ lat: 49.5421, lon: 11.3605, label: 'Pillar Hydrant' });

    const panel = document.getElementById('ofm-relay-panel');
    expect(panel.textContent).toContain('Hose Relay (Long-Distance Supply)');
    expect(panel.textContent).toContain('Calculate');
  });

  it('setzt Ziel (Z) per Kartenklick, berechnet Route/Hydraulik und zeigt KPIs, Pumpen & Profil', async () => {
    reverseGeocodePlaceMock.mockResolvedValue('Kersbach');
    planWaterSupplyMock.mockResolvedValue({
      from: { lat: 49.5421, lon: 11.3605, label: 'Hydrant A' },
      to: { lat: 49.548, lon: 11.372, label: 'Kersbach' },
      direction: { compassDe: 'Nordost' },
      route: {
        mode: 'tracks',
        points: [
          { lat: 49.5421, lon: 11.3605 },
          { lat: 49.545, lon: 11.366 },
          { lat: 49.548, lon: 11.372 }
        ]
      },
      profile: [
        { lat: 49.5421, lon: 11.3605, distanceM: 0, elevationM: 360 },
        { lat: 49.545, lon: 11.366, distanceM: 500, elevationM: 385 },
        { lat: 49.548, lon: 11.372, distanceM: 1000, elevationM: 410 }
      ],
      stats: {
        totalDistanceM: 1000,
        netElevationChangeM: 50,
        totalAscentM: 50,
        maxElevationM: 410,
        endElevationM: 410,
        hosesExact: 50,
        hosesWithReserve: 55,
        pumpCount: 3,
        boosterCount: 2,
        endPressureBar: 6.2
      },
      pumps: [
        { index: 1, label: 'P1', role: 'source', distanceM: 0, elevationM: 360, outletBar: 8, lat: 49.5421, lon: 11.3605 },
        { index: 2, label: 'P2', role: 'booster', distanceM: 360, hosesFromPrevious: 18, hosesFromStart: 18, elevationM: 378, inletBar: 1.8, outletBar: 8, lat: 49.5442, lon: 11.3645 },
        { index: 3, label: 'P3', role: 'booster', distanceM: 720, hosesFromPrevious: 18, hosesFromStart: 36, elevationM: 396, inletBar: 1.9, outletBar: 8, lat: 49.5464, lon: 11.3688 }
      ],
      alternativeDoubleB: {
        lines: 2,
        pumpCount: 2,
        pumpsSaved: 1,
        hosesWithReserve: 110
      },
      warnings: [],
      disclaimer: 'Richtwert nach FwDV.'
    });

    State.activeLayerKey = 'satellite';
    openRelayFromWaterSource({ lat: 49.5421, lon: 11.3605, label: 'Hydrant A' });
    mockMap.emit('click', { latlng: { lat: 49.548, lng: 11.372 } });

    await vi.waitFor(() => {
      expect(planWaterSupplyMock).toHaveBeenCalledTimes(1);
    });

    const panel = document.getElementById('ofm-relay-panel');
    await vi.waitFor(() => {
      expect(panel.querySelector('.ofm-relay-results').hidden).toBe(false);
    });

    expect(panel.textContent).toContain('1000 m');
    expect(panel.textContent).toContain('P2');
    expect(panel.textContent).toContain('P3');
    expect(panel.textContent).not.toContain('Tipp Doppel-B');
    expect(panel.querySelector('.ofm-relay-chart svg')).not.toBeNull();
    expect(mockMap.fitBounds).toHaveBeenCalledTimes(1);

    // Direkte Export-Buttons (PNG teilen + PDF DIN A4) direkt im Ergebnis-Panel sichtbar
    expect(panel.querySelector('#ofm-relay-export-png')).not.toBeNull();
    expect(panel.querySelector('#ofm-relay-export-pdf')).not.toBeNull();

    // Vollbild-Link als 3. Option übergibt Start, Ziel, Hintergrundkarte und Parameter per URL-Fragment an /relay/
    const fullHref = panel.querySelector('.ofm-relay-link').getAttribute('href');
    expect(fullHref).toContain('./relay/#');
    expect(fullHref).toContain('from=49.54210%2C11.36050');
    expect(fullHref).toContain('to=49.54800%2C11.37200');
    expect(fullHref).toContain('flow=800');
    expect(fullHref).toContain('lines=1');
    expect(fullHref).toContain('layer=satellite');

    // Wenn der Nutzer das Ziel-Feld manuell ändert, wird statt des veralteten `selectedTo` das aktuelle Ziel als `toQuery` übergeben
    const toInput = panel.querySelector('#ofm-relay-to');
    toInput.value = 'Weißenbach';
    panel.querySelector('.ofm-relay-link').dispatchEvent(new Event('focus'));
    const updatedHref = panel.querySelector('.ofm-relay-link').getAttribute('href');
    expect(updatedHref).not.toContain('to=49.54800');
    expect(updatedHref).toContain('toQuery=Wei%C3%9Fenbach');
  });

  it('schließt bei Escape nur das oberste offene Overlay und lässt das Relay-Panel offen (K1)', () => {
    openRelayFromWaterSource({ lat: 49.5421, lon: 11.3605, label: 'Hydrant A' });
    expect(isRelayPanelOpen()).toBe(true);

    const layerMenu = document.createElement('div');
    layerMenu.id = 'layer-menu';
    document.body.appendChild(layerMenu);
    const closeLayer = vi.fn(() => layerMenu.classList.add('hidden'));
    registerDialog(layerMenu, { modal: false, close: closeLayer });

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(closeLayer).toHaveBeenCalledTimes(1);
    expect(isRelayPanelOpen()).toBe(true);

    unregisterDialog(layerMenu);
    layerMenu.remove();
  });

  it('ignoriert Kartenklicks, solange die Export-Ausschnittwahl aktiv ist (K2)', () => {
    openRelayFromWaterSource({ lat: 49.5421, lon: 11.3605, label: 'Hydrant A' });
    State.selection = { active: true };

    mockMap.emit('click', { latlng: { lat: 49.548, lng: 11.372 } });
    expect(reverseGeocodePlaceMock).not.toHaveBeenCalled();

    State.selection = { active: false };
  });

  it('ignoriert Kartenklicks, solange ein anderer registrierter Dialog offen ist (R1, z. B. Info & Recht)', () => {
    openRelayFromWaterSource({ lat: 49.5421, lon: 11.3605, label: 'Hydrant A' });
    const legal = document.createElement('div');
    legal.id = 'legal-modal';
    document.body.appendChild(legal);
    registerDialog(legal, { modal: true, close: () => legal.classList.add('hidden') });

    mockMap.emit('click', { latlng: { lat: 49.548, lng: 11.372 } });
    expect(reverseGeocodePlaceMock).not.toHaveBeenCalled();

    legal.classList.add('hidden');
    reverseGeocodePlaceMock.mockResolvedValue({ label: 'Ziel' });
    mockMap.emit('click', { latlng: { lat: 49.548, lng: 11.372 } });
    expect(reverseGeocodePlaceMock).toHaveBeenCalledTimes(1);

    unregisterDialog(legal);
    legal.remove();
  });

  it('ignoriert Kartenklicks bei offenem mobilen Menü (nicht bei registerDialog angemeldet)', () => {
    openRelayFromWaterSource({ lat: 49.5421, lon: 11.3605, label: 'Hydrant A' });
    const menu = document.createElement('div');
    menu.id = 'mobile-menu';
    document.body.appendChild(menu);

    mockMap.emit('click', { latlng: { lat: 49.548, lng: 11.372 } });
    expect(reverseGeocodePlaceMock).not.toHaveBeenCalled();
    menu.remove();
  });

  it('schließt das Panel sauber über closeRelayPanel() und Escape-Taste', () => {
    openRelayFromWaterSource({ lat: 49.5421, lon: 11.3605, label: 'Hydrant A' });
    expect(isRelayPanelOpen()).toBe(true);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(isRelayPanelOpen()).toBe(false);
    expect(document.getElementById('ofm-relay-panel')).toBeNull();
    expect(mockMap.getContainer().classList.contains('ofm-relay-picking')).toBe(false);
    expect(mockMap.off).toHaveBeenCalledWith('click', expect.any(Function));
  });

  it('übergibt OSM-/Photon-Labels als sicheres DOM-Textelement an setDOMContent (kein HTML-Sink)', () => {
    const malicious = '<img src=x onerror="alert(1)"><a href="https://evil.test">Click</a>';
    openRelayFromWaterSource({ lat: 49.5421, lon: 11.3605, label: malicious });

    const [p1Marker] = mockMap.addMarker.mock.results.map((r) => r.value);
    expect(p1Marker._popupContent).toBeInstanceOf(HTMLElement);
    expect(p1Marker._popupContent.textContent).toBe(malicious);
    expect(p1Marker._popupContent.querySelector('a, img')).toBeNull();
  });

  it('invalidiert vorherige Ergebnisse und alte Routen-Overlays, wenn eine Neuberechnung fehlschlägt', async () => {
    reverseGeocodePlaceMock.mockResolvedValue('Kersbach');
    planWaterSupplyMock
      .mockResolvedValueOnce({
        from: { lat: 49.5421, lon: 11.3605, label: 'Hydrant A' },
        to: { lat: 49.548, lon: 11.372, label: 'Kersbach' },
        direction: { compassDe: 'Nordost' },
        route: {
          mode: 'tracks',
          source: 'BRouter',
          points: [
            { lat: 49.5421, lon: 11.3605 },
            { lat: 49.548, lon: 11.372 }
          ]
        },
        elevation: { source: 'Terrarium' },
        profile: [
          { lat: 49.5421, lon: 11.3605, distanceM: 0, elevationM: 360 },
          { lat: 49.548, lon: 11.372, distanceM: 1000, elevationM: 410 }
        ],
        stats: {
          totalDistanceM: 1000,
          netElevationChangeM: 50,
          totalAscentM: 50,
          minElevationM: 360,
          maxElevationM: 410,
          endElevationM: 410,
          hosesExact: 50,
          hosesWithReserve: 55,
          pumpCount: 3,
          boosterCount: 2,
          endPressureBar: 6.2
        },
        pumps: [
          { index: 1, label: 'P1', role: 'source', distanceM: 0, elevationM: 360, outletBar: 8, lat: 49.5421, lon: 11.3605 },
          { index: 2, label: 'P2', role: 'booster', distanceM: 360, hosesFromPrevious: 18, hosesFromStart: 18, elevationM: 378, inletBar: 1.8, outletBar: 8, lat: 49.5442, lon: 11.3645 }
        ],
        alternativeDoubleB: null,
        warnings: [],
        disclaimer: 'Richtwert nach FwDV.'
      })
      .mockRejectedValueOnce(new Error('Terrarium-Kachel nicht erreichbar'));

    openRelayFromWaterSource({ lat: 49.5421, lon: 11.3605, label: 'Hydrant A' });
    mockMap.emit('click', { latlng: { lat: 49.548, lng: 11.372 } });

    const panel = document.getElementById('ofm-relay-panel');
    await vi.waitFor(() => {
      expect(panel.querySelector('.ofm-relay-results').hidden).toBe(false);
    });

    // Parameter ändern -> Neuberechnung schlägt fehl
    const flowSelect = panel.querySelector('#ofm-relay-flow');
    flowSelect.value = '1200';
    flowSelect.dispatchEvent(new Event('change'));

    await vi.waitFor(() => {
      expect(panel.querySelector('.ofm-relay-status').textContent).toContain('Terrarium-Kachel nicht erreichbar');
    });

    // Veraltete KPIs/Pumpen sind ausgeblendet, und auf der Karte liegen nur noch P1 + Z (keine alte Route/P2)
    expect(panel.querySelector('.ofm-relay-results').hidden).toBe(true);
    expect(mockMap._layers.size).toBe(2);
  });

  it('vergleicht nahe Wasserstellen per Button und übernimmt gewählten Kandidaten direkt auf die Karte', async () => {
    const planB = {
      from: { lat: 49.546, lon: 11.37, label: 'Saugstelle Weiher' },
      to: { lat: 49.548, lon: 11.372, label: 'Kersbach' },
      direction: { compassDe: 'Nordost' },
      route: {
        mode: 'tracks',
        source: 'BRouter',
        points: [
          { lat: 49.546, lon: 11.37 },
          { lat: 49.548, lon: 11.372 }
        ]
      },
      elevation: { source: 'Terrarium' },
      profile: [
        { lat: 49.546, lon: 11.37, distanceM: 0, elevationM: 380 },
        { lat: 49.548, lon: 11.372, distanceM: 300, elevationM: 385 }
      ],
      stats: {
        totalDistanceM: 300,
        netElevationChangeM: 5,
        totalAscentM: 5,
        minElevationM: 380,
        maxElevationM: 385,
        endElevationM: 385,
        hosesExact: 15,
        hosesWithReserve: 17,
        pumpCount: 1,
        boosterCount: 0,
        endPressureBar: 6.8
      },
      pumps: [
        { index: 1, label: 'P1', role: 'source', distanceM: 0, elevationM: 380, outletBar: 8, lat: 49.546, lon: 11.37 }
      ],
      alternativeDoubleB: null,
      warnings: [],
      disclaimer: 'Richtwert nach FwDV.'
    };

    compareWaterSourcesMock.mockResolvedValue({
      target: { lat: 49.548, lon: 11.372, label: 'Kersbach' },
      candidatesCount: 1,
      evaluatedCount: 1,
      results: [
        {
          source: { id: 'node/99', lat: 49.546, lon: 11.37, diameterMm: null, label: 'Saugstelle Weiher' },
          airDistanceM: 260,
          plan: planB,
          error: null
        }
      ],
      disclaimer: 'Vergleich ohne taktische Empfehlung.'
    });

    State.cachedPoiElements = [
      { type: 'node', id: 99, lat: 49.546, lon: 11.37, tags: { emergency: 'suction_point', name: 'Weiher' } }
    ];

    openRelayFromWaterSource({ lat: 49.5421, lon: 11.3605, label: 'Hydrant A' });
    const panel = document.getElementById('ofm-relay-panel');
    panel.querySelector('#ofm-relay-to').value = '49.548, 11.372';
    panel.querySelector('#ofm-relay-compare-btn').click();

    await vi.waitFor(() => {
      expect(panel.querySelector('.ofm-relay-compare').hidden).toBe(false);
    });

    expect(compareWaterSourcesMock).toHaveBeenCalledTimes(1);
    expect(panel.textContent).toContain('Saugstelle Weiher');
    expect(panel.textContent).toContain('DN unbekannt');

    // Klick auf Vergleichszeile übernimmt Quelle sofort auf die Karte (ohne neuen planWaterSupply-Aufruf)
    panel.querySelector('.ofm-relay-compare-row').click();
    expect(panel.querySelector('#ofm-relay-from').value).toBe('Saugstelle Weiher');
    expect(panel.querySelector('.ofm-relay-results').hidden).toBe(false);
    expect(planWaterSupplyMock).not.toHaveBeenCalled();
  });

  it('startet über openRelayFromTarget direkt ab Einsatzstelle Z mit automatischem Alternativen-Vergleich', async () => {
    const mockPlan = {
      from: { lat: 49.543, lon: 11.361, label: 'Unterflurhydrant DN 100' },
      to: { lat: 49.548, lon: 11.372, label: 'Einsatzstelle Wald' },
      direction: { compassDe: 'Nordost', bearingDeg: 45 },
      route: { mode: 'tracks', points: [{ lat: 49.543, lon: 11.361 }, { lat: 49.548, lon: 11.372 }], source: 'BRouter' },
      elevation: { source: 'Terrarium DEM' },
      profile: [{ distanceM: 0, elevationM: 320 }, { distanceM: 900, elevationM: 335 }],
      pumps: [{ index: 1, role: 'source', label: 'P1', distanceM: 0, lat: 49.543, lon: 11.361, elevationM: 320, inletBar: null, outletBar: 8 }],
      stats: { totalDistanceM: 900, netElevationChangeM: 15, totalAscentM: 15, maxElevationM: 335, minElevationM: 320, hosesExact: 45, hosesWithReserve: 50, pumpCount: 1, boosterCount: 0, endPressureBar: 5.4, flowLpm: 800, flowPerLineLpm: 800, frictionPer100mBar: 1.2 },
      assumptions: { lines: 1, pumpOutBar: 8, minInletBar: 1.5, targetEndBar: 5, maxPressureBar: 10, reserveFactor: 0.1 },
      warnings: [],
      obstacles: [],
      disclaimer: 'Richtwerte.'
    };
    compareWaterSourcesMock.mockResolvedValue({
      target: { lat: 49.548, lon: 11.372, label: '49.54800, 11.37200' },
      candidatesCount: 1,
      evaluatedCount: 1,
      disclaimer: 'Richtwerte.',
      results: [
        {
          source: { id: 'node:2', lat: 49.543, lon: 11.361, kind: 'hydrant', diameterMm: 100, label: 'Unterflurhydrant DN 100' },
          airDistanceM: 340,
          plan: mockPlan,
          error: null
        }
      ]
    });

    openRelayFromTarget({ lat: 49.548, lon: 11.372, label: 'Einsatzstelle Wald' }, { autoCompare: true });
    const panel = document.getElementById('ofm-relay-panel');
    expect(panel).not.toBeNull();
    expect(panel.querySelector('#ofm-relay-to').value).toBe('Einsatzstelle Wald');
    expect(panel.querySelector('#ofm-relay-from').value).toBe('');

    await vi.waitFor(() => {
      expect(compareWaterSourcesMock).toHaveBeenCalledTimes(1);
      expect(panel.querySelector('.ofm-relay-compare').hidden).toBe(false);
    });
    expect(panel.textContent).toContain('Luftlinie 340 m');
    expect(panel.querySelector('.ofm-relay-compare-direct')).toBeNull();

    // Ändern von Förderstrom/Druck/Route im Ziel-zuerst-Modus startet den Vergleich mit neuen Parametern neu
    const flowSel = panel.querySelector('#ofm-relay-flow');
    flowSel.value = '1200';
    flowSel.dispatchEvent(new Event('change'));
    await vi.waitFor(() => {
      expect(compareWaterSourcesMock).toHaveBeenCalledTimes(2);
      expect(compareWaterSourcesMock).toHaveBeenLastCalledWith(expect.objectContaining({ flowLpm: 1200 }));
    });

    // Klick auf Vergleichszeile zeigt Route, lässt die Vergleichsliste für schnelles Zurückwechseln offen
    panel.querySelector('.ofm-relay-compare-row').click();
    expect(panel.querySelector('#ofm-relay-from').value).toBe('Unterflurhydrant DN 100');
    expect(panel.querySelector('.ofm-relay-results').hidden).toBe(false);
    expect(panel.querySelector('.ofm-relay-compare').hidden).toBe(false);

    // Umschalten auf Luftlinie im Dropdown berechnet die gewählte Strecke neu, ohne die Vergleichsliste zu verlieren
    planWaterSupplyMock.mockResolvedValue(mockPlan);
    const routeSel = panel.querySelector('#ofm-relay-route');
    routeSel.value = 'direct';
    routeSel.dispatchEvent(new Event('change'));
    await vi.waitFor(() => {
      expect(planWaterSupplyMock).toHaveBeenCalledTimes(1);
      expect(planWaterSupplyMock).toHaveBeenLastCalledWith(expect.objectContaining({ routeMode: 'direct' }));
    });
    expect(panel.querySelector('.ofm-relay-compare').hidden).toBe(false);

    // Ein erneuter Klick auf eine Vergleichszeile nach Parameterwechsel rechnet frisch mit den aktuellen Einstellungen (direct)
    panel.querySelector('.ofm-relay-compare-row').click();
    await vi.waitFor(() => {
      expect(planWaterSupplyMock).toHaveBeenCalledTimes(2);
      expect(planWaterSupplyMock).toHaveBeenLastCalledWith(expect.objectContaining({ routeMode: 'direct', flowLpm: 1200 }));
    });
  });

  it('setzt bei offenem Ziel Z ohne P1 per Klick auf die freie Karte (z. B. Gewässer) den Start P1 und berechnet', async () => {
    planWaterSupplyMock.mockResolvedValue({
      from: { lat: 49.543, lon: 11.361, label: 'Pegnitz, Rollhofen' },
      to: { lat: 49.548, lon: 11.372, label: 'Einsatzstelle' },
      direction: { compassDe: 'Nordost', bearingDeg: 45 },
      route: { mode: 'tracks', points: [{ lat: 49.543, lon: 11.361 }, { lat: 49.548, lon: 11.372 }], source: 'BRouter' },
      elevation: { source: 'Terrarium DEM' },
      profile: [{ distanceM: 0, elevationM: 320 }, { distanceM: 900, elevationM: 335 }],
      pumps: [{ index: 1, role: 'source', label: 'P1', distanceM: 0, lat: 49.543, lon: 11.361, elevationM: 320, inletBar: null, outletBar: 8 }],
      stats: { totalDistanceM: 900, netElevationChangeM: 15, totalAscentM: 15, maxElevationM: 335, minElevationM: 320, hosesExact: 45, hosesWithReserve: 50, pumpCount: 1, boosterCount: 0, endPressureBar: 5.4, flowLpm: 800, flowPerLineLpm: 800, frictionPer100mBar: 1.2 },
      assumptions: { lines: 1, pumpOutBar: 8, minInletBar: 1.5, targetEndBar: 5, maxPressureBar: 10, reserveFactor: 0.1 },
      warnings: [],
      obstacles: [],
      disclaimer: 'Richtwerte.'
    });
    reverseGeocodePlaceMock.mockResolvedValue('Pegnitz, Rollhofen');

    openRelayFromTarget({ lat: 49.548, lon: 11.372, label: 'Einsatzstelle' }, { autoCompare: false });
    mockMap.emit('click', { latlng: { lat: 49.543, lng: 11.361 } });

    await vi.waitFor(() => {
      expect(planWaterSupplyMock).toHaveBeenCalledTimes(1);
    });
    const panel = document.getElementById('ofm-relay-panel');
    expect(panel.querySelector('#ofm-relay-from').value).toBe('Pegnitz, Rollhofen');
  });

  it('erlaubt BRouter, OSRM, Photon und Terrarium-S3 in index.html CSP connect-src', () => {
    const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8');
    const match = html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"/i);
    expect(match).not.toBeNull();
    const connectSrc = match[1]
      .split(';')
      .map((s) => s.trim())
      .find((s) => s.startsWith('connect-src'));
    expect(connectSrc).toContain('https://brouter.de');
    expect(connectSrc).toContain('https://router.project-osrm.org');
    expect(connectSrc).toContain('https://photon.komoot.io');
    expect(connectSrc).toContain('https://s3.amazonaws.com/elevation-tiles-prod/');
    expect(connectSrc.split(/\s+/)).not.toContain('https://s3.amazonaws.com');
  });
});
