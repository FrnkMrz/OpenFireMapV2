/**
 * ==========================================================================================
 * DATEI: water-supply/map-relay.js
 * ZWECK: Lazy-loaded Schlauchleitungs-Panel direkt auf der OpenFireMap-Hauptkarte (`State.map`).
 *        Wird erst beim Klick auf „Schlauchleitung von hier“ im Tooltip eines Hydranten,
 *        Ansaugpunkts oder einer Zisterne geladen – das Hauptbundle bleibt schlank.
 *
 * Zeichnet Route und Pumpen-Marker (P1..Pn, Z) direkt auf die laufende MapLibre-GL-Karte samt
 * allen aktiven Ebenen und Hydranten. Alle Berechnungen laufen deterministisch über
 * `src/js/water-supply/planner.js` (BRouter + Terrarium DEM + FwDV-Hydraulik).
 * ==========================================================================================
 */

import { State } from '../state.js';
import { createGeoBounds } from '../geo-bounds.js';
import { Config } from '../config.js';
import { getLang } from '../i18n.js';
import { buildDistanceTicksGeoJson, rasterizeDistanceTickIcons } from './distance-ticks.js';
import { isOtherDialogOpen, registerDialog, unregisterDialog } from '../ui.js';
import {
  compareWaterSources,
  detectVectorObstaclesFromMap,
  geocodePlace,
  mergeObstaclesIntoPlan,
  planWaterSupply,
  reverseGeocodePlace
} from './index.js';

// Bewusst nur Deutsch und Englisch (wie /relay/ und /overlay/): Fachbegriffe der Wasserförderung über lange
// Wegstrecken (B-Schläuche, Verstärkerpumpen, Doppel-B) folgen deutscher Feuerwehrnorm, andere Sprachen sehen Englisch.
// Der Knopf im Tooltip und der Tastaturhinweis kommen dagegen aus den Sprachdateien (relay_from_here, relay_keyboard_hint).
const TEXTS = {
  de: {
    title: 'Schlauchleitung (Lange Wegstrecke)',
    close: 'Schließen',
    fromLabel: 'Start (P1 · Wasserentnahme)',
    toLabel: 'Ziel (Z · Einsatzstelle)',
    toPlaceholder: 'Auf Karte klicken oder Adresse eingeben',
    flow: 'Förderstrom',
    lines: 'Leitung',
    line1: 'Einfach-B (75 mm)',
    line2: 'Doppel-B (2× 75 mm)',
    route: 'Strecke (BRouter)',
    routeTracks: 'Feld- & Waldwege',
    routeSw: 'Schlauchwagen',
    routeDirect: 'Luftlinie',
    pressure: 'Druck',
    calc: 'Berechnen',
    reset: 'Zurücksetzen',
    pickHint: 'Ziel (Z) direkt auf der Karte anklicken oder Adresse eingeben. P1 & Z sind verschiebbar.',
    computing: 'Berechne Route, Höhenprofil und Hydraulik …',
    progress: {
      route: 'Suche Weg (BRouter) …',
      route_fallback: 'BRouter antwortet nicht – suche Weg über OSRM …',
      elevation: 'Lade Höhendaten …'
    },
    resolving: 'Löse Ortsnamen auf …',
    kDist: 'Strecke',
    kElev: 'Höhendifferenz',
    kHoses: 'B-Schläuche (20 m)',
    kPumps: 'Pumpen',
    pumpsHeading: 'Pumpenstandorte',
    elevHeading: 'Höhenprofil',
    exportPng: 'Bild teilen / PNG',
    exportPdf: 'PDF (DIN A4)',
    exportingPng: 'Erzeuge DIN-A4-Bild …',
    exportingPdf: 'Erzeuge DIN-A4-PDF …',
    exportedPng: (name) => `DIN-A4-Bild bereit (${name}).`,
    exportedPdf: (name) => `DIN-A4-PDF erstellt (${name}).`,
    exportFailed: (msg) => `Export fehlgeschlagen: ${msg}`,
    staleChunkError: 'OpenFireMap wurde inzwischen aktualisiert — bitte Seite einmal neu laden.',
    reloadBtn: 'Neu laden',
    openFull: 'Im Vollbild öffnen (/relay/) ↗',
    openFullSub: '3D-Gelände, eigene Stützpunkte & Doppel-B',
    notFound: (q) => `Ort nicht gefunden: „${q}“`,
    needBoth: 'Bitte zuerst ein Ziel (Z) auf der Karte anklicken oder eine Adresse eingeben.',
    needFrom: 'Bitte zuerst eine Wasserentnahmestelle (P1) aus der Liste oder per Klick auf die Karte wählen.',
    pickFromHint: 'Wasserstelle aus dem Vergleich wählen oder auf die Karte klicken (z. B. Gewässer), um Start (P1) zu setzen.',
    compareBtn: 'Alternativen zu Z vergleichen',
    compareHint: 'Prüft bis zu 5 nahe Wasserstellen im Ausschnitt zum Ziel (Z), sortiert nach Pumpen, Strecke & Anstieg – Klick übernimmt die Route.',
    comparing: (done, total) => (total ? `Vergleiche Wasserstellen (${done}/${total}) …` : 'Suche nahe Wasserstellen …'),
    compareHeading: 'Vergleich naher Wasserentnahmestellen',
    compareDone: (evalCount, total) => `${evalCount} von ${total} Wasserstellen zum Ziel verglichen – Klick auf eine Zeile zeigt die Route.`,
    compareEmpty: 'Keine Wasserentnahmestellen im aktuellen Kartenausschnitt geladen — bitte näher heranzoomen.',
    compareUnknownDn: 'DN unbekannt',
    comparePumps: (n) => (n === 1 ? '1 Pumpe' : `${n} Pumpen`),
    compareAir: (m) => `Luftlinie ${m} m`,
    comparePending: 'Berechne Weg …',
    compareFailed: 'Berechnung fehlgeschlagen'
  },
  en: {
    title: 'Hose Relay (Long-Distance Supply)',
    close: 'Close',
    fromLabel: 'Start (P1 · Water source)',
    toLabel: 'Target (Z · Scene)',
    toPlaceholder: 'Click on map or enter address',
    flow: 'Flow rate',
    lines: 'Lines',
    line1: 'Single B (75 mm)',
    line2: 'Double B (2× 75 mm)',
    route: 'Route (BRouter)',
    routeTracks: 'Tracks & paths',
    routeSw: 'Driveable roads',
    routeDirect: 'Straight line',
    pressure: 'Pressure',
    calc: 'Calculate',
    reset: 'Reset',
    pickHint: 'Click target (Z) on the map or enter an address. P1 & Z can be dragged.',
    computing: 'Calculating route, elevation profile and hydraulics …',
    progress: {
      route: 'Finding route (BRouter) …',
      route_fallback: 'BRouter not responding – finding route via OSRM …',
      elevation: 'Loading elevation data …'
    },
    resolving: 'Resolving place name …',
    kDist: 'Distance',
    kElev: 'Elevation',
    kHoses: 'B hoses (20 m)',
    kPumps: 'Pumps',
    pumpsHeading: 'Pump locations',
    elevHeading: 'Elevation profile',
    exportPng: 'Share image / PNG',
    exportPdf: 'PDF (A4)',
    exportingPng: 'Generating A4 image …',
    exportingPdf: 'Generating A4 PDF …',
    exportedPng: (name) => `A4 image ready (${name}).`,
    exportedPdf: (name) => `A4 PDF created (${name}).`,
    exportFailed: (msg) => `Export failed: ${msg}`,
    staleChunkError: 'OpenFireMap was updated in the meantime — please reload the page.',
    reloadBtn: 'Reload',
    openFull: 'Open full view (/relay/) ↗',
    openFullSub: '3D terrain, custom waypoints & Double-B',
    notFound: (q) => `Place not found: “${q}”`,
    needBoth: 'Please click a target (Z) on the map or enter an address first.',
    needFrom: 'Please pick a water source (P1) from the comparison list or click on the map first.',
    pickFromHint: 'Pick a water source from the comparison or click on the map (e.g. a river/pond) to set start (P1).',
    compareBtn: 'Compare sources for Z',
    compareHint: 'Evaluates up to 5 nearby water sources in view toward target (Z), sorted by pumps, distance & climb — click a row to switch route.',
    comparing: (done, total) => (total ? `Comparing water sources (${done}/${total}) …` : 'Finding nearby water sources …'),
    compareHeading: 'Nearby water sources comparison',
    compareDone: (evalCount, total) => `Compared ${evalCount} of ${total} water sources toward target — click a row to display its route.`,
    compareEmpty: 'No water sources loaded in the current map view — please zoom in closer.',
    compareUnknownDn: 'DN unknown',
    comparePumps: (n) => (n === 1 ? '1 pump' : `${n} pumps`),
    compareAir: (m) => `straight ${m} m`,
    comparePending: 'Calculating route …',
    compareFailed: 'Calculation failed'
  }
};

const currentLang = () => (State.lang || getLang()) === 'de' ? 'de' : 'en';
const txt = () => (currentLang() === 'de' ? TEXTS.de : TEXTS.en);

let panelEl = null;
let initialSource = null;
let selectedFrom = null;
let selectedTo = null;
let lastPlan = null;
let generation = 0;
let isOpen = false;
let mapClickHandler = null;

// UI-Referenzen innerhalb des Panels
let ui = null;

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (v != null) node.setAttribute(k, v);
  }
  node.append(...children.filter((c) => c != null));
  return node;
}

function isStaleChunkError(err) {
  const msg = String(err?.message || err || '');
  return /Importing a module script failed|Failed to fetch dynamically imported module|error loading dynamically imported module|ChunkLoadError/i.test(
    msg
  );
}

function showExportError(err) {
  if (!ui) return;
  const L10N = txt();
  if (isStaleChunkError(err)) {
    ui.status.className = 'ofm-relay-status is-error';
    const btn = el('button', { type: 'button', class: 'ofm-relay-tip-btn' }, L10N.reloadBtn);
    btn.addEventListener('click', () => window.location.reload());
    ui.status.replaceChildren(el('span', {}, `${L10N.staleChunkError} `), btn);
    return;
  }
  setStatus(L10N.exportFailed(err?.message || String(err)), true);
}

function setStatus(msg, isError = false) {
  if (!ui) return;
  ui.status.textContent = msg;
  ui.status.className = isError ? 'ofm-relay-status is-error' : 'ofm-relay-status';
}

const EMPTY_RELAY_FC = { type: 'FeatureCollection', features: [] };
let relayRouteGeoJson = EMPTY_RELAY_FC;
let relayTicksGeoJson = EMPTY_RELAY_FC;
let relayCompareGeoJson = EMPTY_RELAY_FC;
let relayCompareLabelsGeoJson = EMPTY_RELAY_FC;
let relayMarkers = [];
let relayCompareMarkers = [];
let cachedTickIcons = null;
let lastComparison = null;
let lastComparisonParamsKey = '';

function currentPlanParamsKey() {
  if (!ui) return '';
  return `${ui.flowSelect?.value || ''}|${ui.routeSelect?.value || ''}|${ui.pressureSelect?.value || ''}`;
}

function ensureRelayRouteLayers(glMap) {
  if (!glMap) return;
  // Gestrichelte Luftlinien des Wasserstellen-Vergleichs liegen bewusst unter der aktiven roten Leitung
  if (!glMap.getSource('ofm-relay-compare')) {
    glMap.addSource('ofm-relay-compare', { type: 'geojson', data: relayCompareGeoJson });
  } else {
    glMap.getSource('ofm-relay-compare').setData(relayCompareGeoJson);
  }
  if (!glMap.getLayer('ofm-relay-compare-casing')) {
    glMap.addLayer({
      id: 'ofm-relay-compare-casing',
      type: 'line',
      source: 'ofm-relay-compare',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#ffffff', 'line-width': 3.5, 'line-opacity': 0.65 }
    });
  }
  if (!glMap.getLayer('ofm-relay-compare-line')) {
    glMap.addLayer({
      id: 'ofm-relay-compare-line',
      type: 'line',
      source: 'ofm-relay-compare',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#0b5fa5', 'line-width': 2, 'line-opacity': 0.75, 'line-dasharray': [4, 4] }
    });
  }
  if (!glMap.getSource('ofm-relay-compare-labels')) {
    glMap.addSource('ofm-relay-compare-labels', { type: 'geojson', data: relayCompareLabelsGeoJson });
  } else {
    glMap.getSource('ofm-relay-compare-labels').setData(relayCompareLabelsGeoJson);
  }
  if (!glMap.getLayer('ofm-relay-compare-label')) {
    glMap.addLayer({
      id: 'ofm-relay-compare-label',
      type: 'symbol',
      source: 'ofm-relay-compare-labels',
      layout: {
        'text-field': ['get', 'label'],
        'text-size': 11,
        'text-allow-overlap': true,
        'text-ignore-placement': true
      },
      paint: {
        'text-color': '#0b5fa5',
        'text-halo-color': '#ffffff',
        'text-halo-width': 2
      }
    });
  }
  if (!glMap.getSource('ofm-relay-route')) {
    glMap.addSource('ofm-relay-route', { type: 'geojson', data: relayRouteGeoJson });
  } else {
    glMap.getSource('ofm-relay-route').setData(relayRouteGeoJson);
  }
  if (!glMap.getLayer('ofm-relay-route-casing')) {
    glMap.addLayer({
      id: 'ofm-relay-route-casing',
      type: 'line',
      source: 'ofm-relay-route',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#ffffff', 'line-width': 8, 'line-opacity': 0.9 }
    });
  }
  if (!glMap.getLayer('ofm-relay-route-line')) {
    glMap.addLayer({
      id: 'ofm-relay-route-line',
      type: 'line',
      source: 'ofm-relay-route',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#dc2626', 'line-width': 4.5, 'line-opacity': 0.95 }
    });
  }
  if (!glMap.getSource('ofm-relay-ticks')) {
    glMap.addSource('ofm-relay-ticks', { type: 'geojson', data: relayTicksGeoJson });
  } else {
    glMap.getSource('ofm-relay-ticks').setData(relayTicksGeoJson);
  }
  if (typeof glMap.addImage === 'function' && typeof glMap.hasImage === 'function') {
    try {
      cachedTickIcons ??= rasterizeDistanceTickIcons();
      for (const [id, img] of cachedTickIcons.entries()) {
        if (!glMap.hasImage(id)) glMap.addImage(id, img.data, { pixelRatio: img.pixelRatio });
      }
    } catch { /* jsdom ohne Canvas-2D-Kontext */ }
  }
  const tickLayout = {
    'icon-image': ['get', 'iconId'],
    'icon-rotate': ['get', 'bearing'],
    'icon-rotation-alignment': 'map',
    'icon-pitch-alignment': 'map',
    'icon-allow-overlap': true,
    'icon-ignore-placement': true
  };
  if (!glMap.getLayer('ofm-relay-ticks-major')) {
    glMap.addLayer({
      id: 'ofm-relay-ticks-major',
      type: 'symbol',
      source: 'ofm-relay-ticks',
      minzoom: 12,
      filter: ['==', ['get', 'isMajor'], true],
      layout: tickLayout
    });
  }
  if (!glMap.getLayer('ofm-relay-ticks-minor')) {
    glMap.addLayer({
      id: 'ofm-relay-ticks-minor',
      type: 'symbol',
      source: 'ofm-relay-ticks',
      minzoom: 14,
      filter: ['!=', ['get', 'isMajor'], true],
      layout: tickLayout
    });
  }
}

function makeBadgeElement(label, role) {
  const cls =
    role === 'source'
      ? 'is-source'
      : role === 'target'
        ? 'is-target'
        : role === 'obstacle-critical'
          ? 'is-obstacle-critical'
          : role === 'obstacle-warning'
            ? 'is-obstacle-warning'
            : role === 'compare'
              ? 'is-compare'
              : '';
  const node = document.createElement('div');
  node.className = `ofm-relay-badge ${cls}`.trim();
  node.style.width = '26px';
  node.style.height = '26px';
  node.style.zIndex = role?.startsWith('obstacle') ? '950' : '900';
  node.textContent = label;
  return node;
}

function clearCompareOverlay() {
  for (const m of relayCompareMarkers) {
    try { m.remove(); } catch { /* ignore */ }
  }
  relayCompareMarkers = [];
  relayCompareGeoJson = EMPTY_RELAY_FC;
  relayCompareLabelsGeoJson = EMPTY_RELAY_FC;
  const glMap = State.map?.getNativeMap?.();
  if (glMap?.getSource?.('ofm-relay-compare')) {
    glMap.getSource('ofm-relay-compare').setData(EMPTY_RELAY_FC);
  }
  if (glMap?.getSource?.('ofm-relay-compare-labels')) {
    glMap.getSource('ofm-relay-compare-labels').setData(EMPTY_RELAY_FC);
  }
}

/**
 * Zeichnet dezente gestrichelte Luftlinien samt Meter-Angabe und anklickbaren Nummern-Badges
 * von Z zu allen verglichenen Wasserstellen (sofort beim Start, noch bevor BRouter fertig ist).
 */
function drawCompareAirLines(target, entries, { onPick, fit = true } = {}) {
  clearCompareOverlay();
  if (!State.map || !target || !Array.isArray(entries) || !entries.length) return;
  const features = [];
  const labelFeatures = [];
  let minLat = target.lat;
  let maxLat = target.lat;
  let minLon = target.lon;
  let maxLon = target.lon;
  let count = 1;
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const src = entry?.source;
    if (!src || !Number.isFinite(src.lat) || !Number.isFinite(src.lon)) continue;
    features.push({
      type: 'Feature',
      properties: { rank: i + 1, airDistanceM: entry.airDistanceM ?? null },
      geometry: {
        type: 'LineString',
        coordinates: [
          [src.lon, src.lat],
          [target.lon, target.lat]
        ]
      }
    });
    if (Number.isFinite(entry.airDistanceM)) {
      labelFeatures.push({
        type: 'Feature',
        properties: { label: `${entry.airDistanceM} m` },
        geometry: {
          type: 'Point',
          coordinates: [(src.lon + target.lon) / 2, (src.lat + target.lat) / 2]
        }
      });
    }
    if (src.lat < minLat) minLat = src.lat;
    if (src.lat > maxLat) maxLat = src.lat;
    if (src.lon < minLon) minLon = src.lon;
    if (src.lon > maxLon) maxLon = src.lon;
    count++;
    const airHint = Number.isFinite(entry.airDistanceM) ? ` (${txt().compareAir(entry.airDistanceM)})` : '';
    if (State.map.addMarker) {
      const badgeEl = makeBadgeElement(String(i + 1), 'compare');
      badgeEl.title = `${i + 1}. ${src.label}${airHint}`;
      if (typeof onPick === 'function') {
        badgeEl.style.cursor = 'pointer';
        badgeEl.addEventListener('click', (ev) => {
          ev.stopPropagation();
          onPick(i, entry);
        });
      }
      const m = State.map.addMarker(src.lat, src.lon, {
        element: badgeEl,
        anchor: 'center'
      });
      if (!onPick && State.map.createPopup && typeof m?.setPopup === 'function') {
        m.setPopup(State.map.createPopup({ offset: 16 }).setDOMContent(textPopup(`${i + 1}. ${src.label}${airHint}`)));
      }
      if (m) relayCompareMarkers.push(m);
    }
  }
  relayCompareGeoJson = { type: 'FeatureCollection', features };
  relayCompareLabelsGeoJson = { type: 'FeatureCollection', features: labelFeatures };
  const glMap = State.map.getNativeMap?.();
  if (glMap) ensureRelayRouteLayers(glMap);
  if (fit && count >= 2) {
    // normalizeBounds erwartet bei Arrays exakt zwei Ecken [[south, west], [north, east]]
    State.map.fitBounds([[minLat, minLon], [maxLat, maxLon]], { padding: [55, 55], maxZoom: 16 });
  }
}

function clearRelayLayer() {
  for (const m of relayMarkers) {
    try { m.remove(); } catch { /* ignore */ }
  }
  relayMarkers = [];
  relayRouteGeoJson = EMPTY_RELAY_FC;
  relayTicksGeoJson = EMPTY_RELAY_FC;
  const glMap = State.map?.getNativeMap?.();
  if (glMap?.getSource?.('ofm-relay-route')) {
    glMap.getSource('ofm-relay-route').setData(EMPTY_RELAY_FC);
  }
  if (glMap?.getSource?.('ofm-relay-ticks')) {
    glMap.getSource('ofm-relay-ticks').setData(EMPTY_RELAY_FC);
  }
}

function addRelayMarker(lat, lon, label, role, popupText, draggableKind = null) {
  if (!State.map?.addMarker) return null;
  const marker = State.map.addMarker(lat, lon, {
    element: makeBadgeElement(label, role),
    draggable: Boolean(draggableKind),
    anchor: 'center'
  });
  if (popupText && State.map.createPopup) {
    marker.setPopup(State.map.createPopup({ offset: 16 }).setDOMContent(textPopup(popupText)));
  }
  if (draggableKind) bindDraggable(marker, draggableKind);
  relayMarkers.push(marker);
  return marker;
}

function bindDraggable(marker, kind) {
  marker.on('dragend', async () => {
    const gen = ++generation;
    const { lat, lng } = marker.getLatLng();
    const tempLabel = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    if (kind === 'from') {
      selectedFrom = { lat, lon: lng, label: tempLabel };
      ui.fromInput.value = tempLabel;
    } else {
      selectedTo = { lat, lon: lng, label: tempLabel };
      ui.toInput.value = tempLabel;
    }
    ui.results.hidden = true;
    ui.compareBox.hidden = true;
    drawSelectionMarkers();
    setStatus(txt().resolving);
    const resolved = await reverseGeocodePlace(lat, lng, { lang: currentLang() });
    if (gen !== generation) return;
    if (kind === 'from') {
      selectedFrom.label = resolved;
      ui.fromInput.value = resolved;
    } else {
      selectedTo.label = resolved;
      ui.toInput.value = resolved;
    }
    if (selectedFrom && selectedTo) runPlan();
    else if (!selectedFrom && selectedTo) runCompare();
    else drawSelectionMarkers();
  });
}

function textPopup(text) {
  const node = document.createElement('span');
  node.textContent = String(text ?? '');
  return node;
}

function updateFullPageLink() {
  if (!ui?.fullLink) return;
  // Übergabe als URL-Fragment (#...), damit Koordinaten und Ortsnamen rein lokal im Browser
  // bleiben und nicht als Query-String an GitHub Pages übertragen werden.
  const params = new URLSearchParams();
  if (selectedFrom && Number.isFinite(selectedFrom.lat) && Number.isFinite(selectedFrom.lon)) {
    params.set('from', `${selectedFrom.lat.toFixed(5)},${selectedFrom.lon.toFixed(5)}`);
    if (selectedFrom.label) params.set('fromLabel', selectedFrom.label);
  }
  const rawTo = ui.toInput?.value?.trim() || '';
  if (selectedTo && Number.isFinite(selectedTo.lat) && Number.isFinite(selectedTo.lon) && rawTo === selectedTo.label) {
    params.set('to', `${selectedTo.lat.toFixed(5)},${selectedTo.lon.toFixed(5)}`);
    if (selectedTo.label) params.set('toLabel', selectedTo.label);
  } else if (rawTo) {
    params.set('toQuery', rawTo);
  }
  if (ui.flowSelect?.value) params.set('flow', ui.flowSelect.value);
  params.set('lines', '1');
  if (ui.routeSelect?.value) params.set('route', ui.routeSelect.value);
  if (ui.pressureSelect?.value) params.set('pressure', ui.pressureSelect.value);
  if (State.activeLayerKey) params.set('layer', State.activeLayerKey);
  const hash = params.toString();
  ui.fullLink.href = hash ? `./relay/#${hash}` : './relay/';
}

function drawSelectionMarkers() {
  updateFullPageLink();
  clearRelayLayer();
  if (!State.map) return;
  if (selectedFrom) {
    addRelayMarker(selectedFrom.lat, selectedFrom.lon, 'P1', 'source', selectedFrom.label, 'from');
  }
  if (selectedTo) {
    addRelayMarker(selectedTo.lat, selectedTo.lon, 'Z', 'target', selectedTo.label, 'to');
  }
}

function renderElevationSvg(plan) {
  const profile = plan.profile;
  const w = 310;
  const h = 96;
  const padL = 34;
  const padR = 10;
  const padT = 14;
  const padB = 18;
  const maxD = Math.max(1, plan.stats.totalDistanceM);
  const minE = Math.floor(plan.stats.minElevationM - 5);
  const maxE = Math.ceil(plan.stats.maxElevationM + 5);
  const spanE = Math.max(10, maxE - minE);

  const xOf = (d) => padL + (d / maxD) * (w - padL - padR);
  const yOf = (e) => padT + (1 - (e - minE) / spanE) * (h - padT - padB);

  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);

  const pathPts = profile.map((p) => `${xOf(p.distanceM).toFixed(1)},${yOf(p.elevationM).toFixed(1)}`).join(' ');
  const area = document.createElementNS(ns, 'polygon');
  area.setAttribute(
    'points',
    `${xOf(0).toFixed(1)},${(h - padB).toFixed(1)} ${pathPts} ${xOf(maxD).toFixed(1)},${(h - padB).toFixed(1)}`
  );
  area.setAttribute('fill', '#dbeafe');
  svg.appendChild(area);

  const line = document.createElementNS(ns, 'polyline');
  line.setAttribute('points', pathPts);
  line.setAttribute('fill', 'none');
  line.setAttribute('stroke', '#2563eb');
  line.setAttribute('stroke-width', '2');
  svg.appendChild(line);

  for (const pump of plan.pumps) {
    const px = xOf(pump.distanceM);
    const py = yOf(pump.elevationM);
    const vline = document.createElementNS(ns, 'line');
    vline.setAttribute('x1', px.toFixed(1));
    vline.setAttribute('x2', px.toFixed(1));
    vline.setAttribute('y1', String(padT));
    vline.setAttribute('y2', String(h - padB));
    vline.setAttribute('stroke', pump.role === 'source' ? '#2563eb' : '#dc2626');
    vline.setAttribute('stroke-dasharray', '3 2');
    svg.appendChild(vline);

    const dot = document.createElementNS(ns, 'circle');
    dot.setAttribute('cx', px.toFixed(1));
    dot.setAttribute('cy', py.toFixed(1));
    dot.setAttribute('r', '3.5');
    dot.setAttribute('fill', pump.role === 'source' ? '#2563eb' : '#dc2626');
    svg.appendChild(dot);

    const lbl = document.createElementNS(ns, 'text');
    lbl.setAttribute('x', px.toFixed(1));
    lbl.setAttribute('y', '10');
    lbl.setAttribute('text-anchor', 'middle');
    lbl.setAttribute('font-size', '8.5');
    lbl.setAttribute('font-weight', '700');
    lbl.setAttribute('fill', '#0f172a');
    lbl.textContent = pump.label;
    svg.appendChild(lbl);
  }

  for (const l of [
    { x: 2, y: padT + 5, text: `${maxE} m` },
    { x: 2, y: h - padB, text: `${minE} m` },
    { x: padL, y: h - 4, text: '0 m' },
    { x: w - padR, y: h - 4, text: `${plan.stats.totalDistanceM} m`, anchor: 'end' }
  ]) {
    const t = document.createElementNS(ns, 'text');
    t.setAttribute('x', String(l.x));
    t.setAttribute('y', String(l.y));
    t.setAttribute('font-size', '8.5');
    t.setAttribute('fill', '#475569');
    if (l.anchor) t.setAttribute('text-anchor', l.anchor);
    t.textContent = l.text;
    svg.appendChild(t);
  }

  ui.chart.replaceChildren(svg);
}

// Hintergrund des A4-Exports: Rasterebene wie gewählt; die eigene Karte selbst (nachts Dark Matter), sonst die
// CARTO-Vektorkarte; Rückfall ist die CARTO-Vektorkarte (Voyager) und danach ihr Raster-Zwilling
function resolveExportBasemap() {
  const key = State.activeLayerKey && Config.layers[State.activeLayerKey] ? State.activeLayerKey : 'ofm';
  let cfg = Config.layers[key];
  let vector;
  if (cfg?.vector) {
    const carto = Config.layers[cfg.vector === 'carto' ? key : cfg.night ? 'dark' : 'voyager'];
    vector = { styleUrl: carto.styleUrl, attribution: carto.textAttr, lang: getLang() };
    // Eigene Karte hell: auf dem Blatt dieselbe Karte in der Druckfassung, CARTO nur noch als Rückfall
    if (cfg.vector !== 'carto' && !cfg.night) vector.ofm = { attribution: `© OpenStreetMap | ${cfg.textAttr}`.replaceAll(' | ', ' · ') };
    cfg = Config.layers[carto.exportLayer];
  }
  if (!cfg?.url) return { tileUrl: undefined, tileAttribution: undefined, vector };
  const sub = Array.isArray(cfg.subdomains) && cfg.subdomains.length ? cfg.subdomains[0] : 'a';
  return {
    tileUrl: String(cfg.url).replace('{s}', sub).replace('{r}', ''),
    tileAttribution: cfg.textAttr || '',
    vector
  };
}

function buildPlanFilename(plan, ext) {
  const slug = `${plan.from.label}-${plan.to.label}`
    .toLowerCase()
    .replace(/[^a-z0-9äöüß]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
  return `schlauchleitung-${slug || 'plan'}.${ext}`;
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function exportPlanAsPng() {
  if (!lastPlan || !ui) return;
  const gen = generation;
  const L10N = txt();
  const plan = lastPlan;
  ui.exportPngBtn.disabled = true;
  ui.exportPdfBtn.disabled = true;
  setStatus(L10N.exportingPng);
  try {
    const { renderPlanToA4PngBlob } = await import('../../../relay/export-a4.js');
    const blob = await renderPlanToA4PngBlob(plan, resolveExportBasemap());
    if (gen !== generation) return;
    const filename = buildPlanFilename(plan, 'png');
    const file = typeof File === 'function' ? new File([blob], filename, { type: 'image/png' }) : null;

    const preferNativeShare = Boolean(globalThis.matchMedia?.('(pointer: coarse)').matches);
    let shared = false;
    if (preferNativeShare && file && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({
          title: `${plan.from.label} → ${plan.to.label}`,
          files: [file]
        });
        shared = true;
      } catch (shareErr) {
        // Nutzer hat Teilen-Dialog bewusst abgebrochen -> kein Zwangs-Download
        if (shareErr?.name === 'AbortError') return;
        // Bei abgelaufener User-Activation (NotAllowedError) sanft auf direkten Download zurückfallen
      }
    }
    if (!shared) {
      triggerBlobDownload(blob, filename);
    }
    if (gen === generation && ui) setStatus(L10N.exportedPng(filename));
  } catch (err) {
    if (err?.name !== 'AbortError' && gen === generation && ui) {
      showExportError(err);
    }
  } finally {
    if (ui) {
      ui.exportPngBtn.disabled = false;
      ui.exportPdfBtn.disabled = false;
    }
  }
}

async function exportPlanAsPdf() {
  if (!lastPlan || !ui) return;
  const gen = generation;
  const L10N = txt();
  const plan = lastPlan;
  ui.exportPngBtn.disabled = true;
  ui.exportPdfBtn.disabled = true;
  setStatus(L10N.exportingPdf);
  try {
    const [{ renderPlanToA4PngBlob }, { jsPDF }] = await Promise.all([
      import('../../../relay/export-a4.js'),
      import('jspdf')
    ]);
    const blob = await renderPlanToA4PngBlob(plan, resolveExportBasemap());
    if (gen !== generation) return;
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('PNG-Konvertierung fehlgeschlagen.'));
      reader.readAsDataURL(blob);
    });
    if (gen !== generation) return;
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    pdf.addImage(dataUrl, 'PNG', 0, 0, 210, 297, undefined, 'FAST');
    const filename = buildPlanFilename(plan, 'pdf');
    pdf.save(filename);
    if (gen === generation && ui) setStatus(L10N.exportedPdf(filename));
  } catch (err) {
    if (gen === generation && ui) showExportError(err);
  } finally {
    if (ui) {
      ui.exportPngBtn.disabled = false;
      ui.exportPdfBtn.disabled = false;
    }
  }
}

function getActiveMaplibreMap() {
  return State.map?.getNativeMap?.() || null;
}

function renderWarningsList(plan) {
  if (!ui) return;
  if (plan.warnings.length) {
    ui.warnings.hidden = false;
    const hasCritical = plan.warnings.some((w) => w.severity === 'critical');
    ui.warnings.classList.toggle('has-critical', hasCritical);
    ui.warnings.replaceChildren(
      ...plan.warnings.map((w) => {
        const cls = w.severity === 'critical' ? 'is-critical' : w.severity === 'info' ? 'is-info' : '';
        const item = el('li', cls ? { class: cls } : {}, w.message);
        if (Number.isFinite(w.lat) && Number.isFinite(w.lon)) {
          item.classList.add('is-clickable');
          item.addEventListener('click', () => State.map?.panTo([w.lat, w.lon]));
        }
        return item;
      })
    );
  } else {
    ui.warnings.hidden = true;
    ui.warnings.classList.remove('has-critical');
    ui.warnings.replaceChildren();
  }
}

function addObstacleMarkers(obstacles) {
  if (!State.map) return;
  for (const obs of obstacles || []) {
    if (!Number.isFinite(obs.lat) || !Number.isFinite(obs.lon)) continue;
    const role = obs.severity === 'critical' ? 'obstacle-critical' : 'obstacle-warning';
    addRelayMarker(obs.lat, obs.lon, '!', role, obs.message, null);
  }
}

function scheduleVectorObstacleCheck(plan, gen) {
  const gl = getActiveMaplibreMap();
  if (!gl) return;
  const runCheck = () => {
    if (gen !== generation || lastPlan !== plan) return;
    const extra = detectVectorObstaclesFromMap(gl, plan);
    const added = mergeObstaclesIntoPlan(plan, extra);
    if (!added.length) return;
    addObstacleMarkers(added);
    renderWarningsList(plan);
  };
  runCheck();
  if (typeof gl.once === 'function') {
    gl.once('idle', runCheck);
  }
}

function renderResult(plan) {
  lastPlan = plan;
  const L10N = txt();
  clearRelayLayer();
  if (!State.map) return;

  const coords = plan.route.points.map((p) => [p.lon, p.lat]);
  relayRouteGeoJson = {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: coords }
    }]
  };
  relayTicksGeoJson = buildDistanceTicksGeoJson(plan);
  const glMap = State.map.getNativeMap?.();
  if (glMap) {
    if (State.map.isStyleReady?.()) {
      ensureRelayRouteLayers(glMap);
    } else if (typeof glMap.once === 'function') {
      glMap.once('style.load', () => ensureRelayRouteLayers(glMap));
    }
  }

  for (const p of plan.pumps) {
    const isSource = p.role === 'source';
    const popup = isSource
      ? `${p.label}: ${plan.from.label} (${p.elevationM} m · ${p.outletBar} bar)`
      : `${p.label} @ ${p.distanceM} m (${p.hosesFromPrevious} B / ${p.hosesFromStart} ges. · ${p.elevationM} m · ${p.inletBar} → ${p.outletBar} bar)`;
    addRelayMarker(p.lat, p.lon, p.label, isSource ? 'source' : 'booster', popup, isSource ? 'from' : null);
  }

  addObstacleMarkers(plan.obstacles);

  addRelayMarker(
    plan.to.lat,
    plan.to.lon,
    'Z',
    'target',
    `Z: ${plan.to.label} (${plan.stats.endElevationM} m · ≈ ${plan.stats.endPressureBar} bar)`,
    'to'
  );

  if (plan.route.points.length) {
    const first = plan.route.points[0];
    const bounds = createGeoBounds(first.lat, first.lon, first.lat, first.lon);
    for (const pt of plan.route.points) bounds.extend([pt.lat, pt.lon]);
    State.map.fitBounds(bounds, { padding: [50, 50], maxZoom: 17 });
  }

  const s = plan.stats;
  const sign = s.netElevationChangeM > 0 ? '+' : '';
  ui.kpis.replaceChildren(
    ...[
      [L10N.kDist, `${s.totalDistanceM} m`, plan.direction.compassDe],
      [L10N.kElev, `${sign}${s.netElevationChangeM} Hm`, `↑ ${s.totalAscentM} m · max ${s.maxElevationM} m`],
      [L10N.kHoses, `${s.hosesWithReserve} Stk.`, `(${s.hosesExact} + 10 %)`],
      [L10N.kPumps, `${s.pumpCount}`, `Ziel ≈ ${s.endPressureBar} bar`]
    ].map(([label, val, sub]) =>
      el('div', { class: 'ofm-relay-kpi' },
        el('div', { class: 'ofm-relay-kpi-l' }, label),
        el('div', { class: 'ofm-relay-kpi-v' }, val),
        el('div', { class: 'ofm-relay-kpi-s' }, sub))
    )
  );

  renderWarningsList(plan);
  scheduleVectorObstacleCheck(plan, generation);

  ui.pumps.replaceChildren(
    ...plan.pumps.map((p) => {
      const btn = el(
        'button',
        { type: 'button', class: 'ofm-relay-pump-row' },
        el('strong', { class: p.role === 'source' ? 'is-source' : 'is-booster' }, p.label),
        el(
          'span',
          {},
          p.role === 'source'
            ? `0 m · ${p.elevationM} m · ${plan.from.label}`
            : `${p.distanceM} m · ${p.hosesFromPrevious} B (${p.hosesFromStart} ges.) · ${p.elevationM} m · ${p.inletBar} bar`
        )
      );
      btn.addEventListener('click', () => State.map?.panTo([p.lat, p.lon]));
      return el('li', {}, btn);
    })
  );

  renderElevationSvg(plan);
  ui.disclaimer.textContent = plan.disclaimer;
  ui.results.hidden = false;
  updateFullPageLink();
}

async function resolveTargetInput() {
  const raw = ui.toInput.value.trim();
  if (selectedTo && raw === selectedTo.label) return selectedTo;
  if (!raw) return null;

  const coordMatch = raw.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (coordMatch) {
    const lat = Number(coordMatch[1]);
    const lon = Number(coordMatch[2]);
    return { lat, lon, label: `${lat.toFixed(5)}, ${lon.toFixed(5)}` };
  }

  const center = State.map?.getCenter?.();
  const bias = center ? { lat: center.lat, lon: center.lng } : undefined;
  const hits = await geocodePlace(raw, { bias, limit: 1, lang: currentLang() });
  if (!hits.length) throw new Error(txt().notFound(raw));
  return hits[0];
}

async function runPlan({ keepComparison = false } = {}) {
  const gen = ++generation;
  if (!ui) return;
  ui.calcBtn.disabled = true;
  ui.compareBtn.disabled = true;
  lastPlan = null;
  // Vorherige Ergebnisse und alte Route/Verstärker sofort invalidieren,
  // damit bei geänderten Parametern oder Fehler keine veralteten Pumpen stehen bleiben.
  ui.results.hidden = true;
  if (!keepComparison) {
    lastComparison = null;
    ui.compareBox.hidden = true;
    clearCompareOverlay();
  }
  drawSelectionMarkers();
  setStatus(txt().computing);
  try {
    const toPt = await resolveTargetInput();
    if (gen !== generation) return;
    if (!toPt) throw new Error(txt().needBoth);
    if (!selectedFrom) throw new Error(txt().needFrom);
    selectedTo = toPt;
    ui.toInput.value = selectedTo.label;
    drawSelectionMarkers();

    const plan = await planWaterSupply({
      from: selectedFrom,
      to: selectedTo,
      flowLpm: Number(ui.flowSelect.value),
      lines: 1,
      routeMode: ui.routeSelect.value,
      pumpOutBar: Number(ui.pressureSelect.value),
      onProgress: (step) => {
        const text = txt().progress[step];
        if (gen === generation && ui && text) setStatus(text);
      }
    });
    if (gen !== generation) return;

    renderResult(plan);
    setStatus(`${plan.route.source} · ${plan.elevation.source}`);
  } catch (err) {
    if (gen !== generation) return;
    setStatus(err.message || String(err), true);
  } finally {
    if (gen === generation && ui) {
      ui.calcBtn.disabled = false;
      ui.compareBtn.disabled = false;
    }
  }
}

/** Zeigt sofort nach dem Setzen von Z die Luftlinien-Entfernungen auf Karte & Liste (noch während BRouter rechnet). */
function renderPendingComparison(target, candidates) {
  if (!ui || !Array.isArray(candidates) || !candidates.length) return;
  const L10N = txt();
  const rows = candidates.map((entry, i) => {
    const dnText = entry.source.diameterMm != null ? `DN ${entry.source.diameterMm}` : L10N.compareUnknownDn;
    const airText = Number.isFinite(entry.airDistanceM) ? L10N.compareAir(entry.airDistanceM) : '';
    return el(
      'li',
      { class: 'ofm-relay-compare-item is-pending' },
      el(
        'div',
        { class: 'ofm-relay-compare-row' },
        el(
          'div',
          { class: 'ofm-relay-compare-top' },
          el('strong', {}, `${i + 1}. ${entry.source.label}`),
          el('span', { class: 'ofm-relay-compare-dn' }, dnText)
        ),
        el('div', { class: 'ofm-relay-compare-meta' }, `${airText} · ${L10N.comparePending}`)
      )
    );
  });
  ui.compareList.replaceChildren(...rows);
  ui.compareDisclaimer.textContent = '';
  ui.compareBox.hidden = false;
  drawCompareAirLines(target, candidates, { fit: true });
}

function renderComparison(comparison) {
  lastComparison = comparison;
  lastComparisonParamsKey = currentPlanParamsKey();
  const L10N = txt();
  const rows = [];
  const rowButtons = [];

  const selectEntry = (idx, entry) => {
    if (!entry?.source) return;
    for (const other of ui.compareList.querySelectorAll('.ofm-relay-compare-row')) {
      other.classList.remove('is-active');
    }
    rowButtons[idx]?.classList.add('is-active');
    selectedFrom = {
      lat: entry.source.lat,
      lon: entry.source.lon,
      label: entry.source.label
    };
    ui.fromInput.value = selectedFrom.label;
    // Stimmen Förderstrom, Druck und Wegeprofil noch mit dem Vergleich überein, direkt anzeigen;
    // nach einer Parameter-Änderung frisch mit den aktuellen Einstellungen berechnen (ohne Vergleich zu verlieren).
    if (entry.plan && lastComparisonParamsKey === currentPlanParamsKey()) {
      // Eventuell noch laufendes runPlan() invalidieren und Buttons freigeben
      generation++;
      ui.calcBtn.disabled = false;
      ui.compareBtn.disabled = false;
      renderResult(entry.plan);
      setStatus(`${entry.plan.route.source} · ${entry.plan.elevation.source}`);
    } else {
      runPlan({ keepComparison: true });
    }
  };

  for (let i = 0; i < comparison.results.length; i++) {
    const entry = comparison.results[i];
    const dnText = entry.source.diameterMm != null ? `DN ${entry.source.diameterMm}` : L10N.compareUnknownDn;

    if (!entry.plan) {
      rowButtons.push(null);
      rows.push(
        el(
          'li',
          { class: 'ofm-relay-compare-item is-error' },
          el('div', { class: 'ofm-relay-compare-top' }, el('strong', {}, `${i + 1}. ${entry.source.label}`), el('span', { class: 'ofm-relay-compare-dn' }, dnText)),
          el('div', { class: 'ofm-relay-compare-meta' }, `${L10N.compareFailed} (${entry.error})`)
        )
      );
      continue;
    }

    const s = entry.plan.stats;
    const sign = s.netElevationChangeM > 0 ? '+' : '';
    const airM = Number.isFinite(entry.airDistanceM) ? entry.airDistanceM : null;
    const isDirectMode = ui.routeSelect?.value === 'direct';
    const distPart = airM != null && !isDirectMode
      ? `${s.totalDistanceM} m (${L10N.compareAir(airM)})`
      : `${s.totalDistanceM} m`;
    const obsList = entry.plan.obstacles || [];
    const criticalObs = obsList.filter((o) => o.severity === 'critical');
    const warnObs = obsList.filter((o) => o.severity !== 'critical');
    const obsNodes = [];
    if (criticalObs.length) {
      obsNodes.push(
        el('div', { class: 'ofm-relay-compare-obstacle is-critical' }, `⚠ ${criticalObs.map((o) => o.label).join(' · ')}`)
      );
    } else if (warnObs.length) {
      obsNodes.push(
        el('div', { class: 'ofm-relay-compare-obstacle' }, `⚠ ${warnObs.map((o) => o.label).join(' · ')}`)
      );
    }
    const btn = el(
      'button',
      { type: 'button', class: 'ofm-relay-compare-row' },
      el(
        'div',
        { class: 'ofm-relay-compare-top' },
        el('strong', {}, `${i + 1}. ${entry.source.label}`),
        el('span', { class: 'ofm-relay-compare-dn' }, dnText)
      ),
      el(
        'div',
        { class: 'ofm-relay-compare-meta' },
        `${L10N.comparePumps(s.pumpCount)} · ${distPart} · ${s.hosesWithReserve} B · ${sign}${s.netElevationChangeM} Hm`
      ),
      ...obsNodes
    );
    btn.addEventListener('click', () => selectEntry(i, entry));
    rowButtons.push(btn);
    rows.push(el('li', { class: 'ofm-relay-compare-item' }, btn));
  }

  ui.compareList.replaceChildren(...rows);
  ui.compareDisclaimer.textContent = comparison.disclaimer;
  ui.compareBox.hidden = false;
  // Nummern-Badges auf der Karte sind direkt anklickbar und wählen denselben Kandidaten wie die Liste
  drawCompareAirLines(comparison.target, comparison.results, { onPick: selectEntry, fit: true });
}

async function runCompare() {
  const gen = ++generation;
  if (!ui) return;
  const L10N = txt();
  ui.calcBtn.disabled = true;
  ui.compareBtn.disabled = true;
  lastPlan = null;
  ui.results.hidden = true;
  ui.compareBox.hidden = true;
  clearCompareOverlay();
  drawSelectionMarkers();
  setStatus(L10N.comparing(0, 0));

  try {
    const toPt = await resolveTargetInput();
    if (gen !== generation) return;
    if (!toPt) throw new Error(L10N.needBoth);
    selectedTo = toPt;
    ui.toInput.value = selectedTo.label;
    drawSelectionMarkers();

    const comparison = await compareWaterSources({
      target: selectedTo,
      sources: State.cachedPoiElements || [],
      flowLpm: Number(ui.flowSelect.value),
      lines: 1,
      routeMode: ui.routeSelect.value,
      pumpOutBar: Number(ui.pressureSelect.value),
      lang: currentLang(),
      onCandidates: (candidates) => {
        if (gen === generation && candidates.length) {
          renderPendingComparison(selectedTo, candidates);
        }
      },
      onProgress: ({ completed, total }) => {
        if (gen === generation) setStatus(L10N.comparing(completed, total));
      }
    });
    if (gen !== generation) return;

    if (!comparison.candidatesCount) {
      setStatus(L10N.compareEmpty, true);
      return;
    }

    renderComparison(comparison);
    setStatus(L10N.compareDone(comparison.evaluatedCount, comparison.candidatesCount));
  } catch (err) {
    if (gen !== generation) return;
    setStatus(err.message || String(err), true);
  } finally {
    if (gen === generation && ui) {
      ui.calcBtn.disabled = false;
      ui.compareBtn.disabled = false;
    }
  }
}

function resetRelayPlan() {
  if (!ui) return;
  generation++;
  lastPlan = null;
  lastComparison = null;
  selectedTo = null;
  if (initialSource) {
    selectedFrom = { ...initialSource };
    ui.fromInput.value = selectedFrom.label;
  }
  ui.toInput.value = '';
  ui.results.hidden = true;
  ui.compareBox.hidden = true;
  ui.calcBtn.disabled = false;
  ui.compareBtn.disabled = false;
  clearCompareOverlay();
  drawSelectionMarkers();
  setStatus(txt().pickHint);
}

function buildPanel() {
  const L10N = txt();
  const fromInput = el('input', { id: 'ofm-relay-from', type: 'text', readonly: 'readonly' });
  const toInput = el('input', { id: 'ofm-relay-to', type: 'text', placeholder: L10N.toPlaceholder, autocomplete: 'off' });

  const flowSelect = el(
    'select',
    { id: 'ofm-relay-flow' },
    ...['400', '600', '800', '1000', '1200'].map((v) => {
      const o = el('option', { value: v }, `${v} l/min`);
      if (v === '800') o.selected = true;
      return o;
    })
  );
  const routeSelect = el(
    'select',
    { id: 'ofm-relay-route' },
    el('option', { value: 'tracks', selected: '' }, L10N.routeTracks),
    el('option', { value: 'sw' }, L10N.routeSw),
    el('option', { value: 'direct' }, L10N.routeDirect)
  );
  const pressureSelect = el(
    'select',
    { id: 'ofm-relay-pressure' },
    el('option', { value: '8', selected: '' }, '8 bar'),
    el('option', { value: '10' }, '10 bar')
  );

  const calcBtn = el('button', { type: 'submit', class: 'ofm-relay-btn-primary' }, L10N.calc);
  const resetBtn = el('button', { type: 'button', class: 'ofm-relay-btn-ghost', id: 'ofm-relay-reset-btn' }, L10N.reset);
  resetBtn.addEventListener('click', resetRelayPlan);
  const compareBtn = el('button', { type: 'button', class: 'ofm-relay-btn-secondary', id: 'ofm-relay-compare-btn', title: L10N.compareHint }, L10N.compareBtn);
  compareBtn.addEventListener('click', runCompare);
  const closeBtn = el('button', { type: 'button', class: 'ofm-relay-close', 'aria-label': L10N.close }, '×');
  closeBtn.addEventListener('click', closeRelayPanel);

  const fullLink = el(
    'a',
    { href: './relay/', target: '_blank', rel: 'noopener noreferrer', class: 'ofm-relay-link ofm-relay-full-btn' },
    el('span', { class: 'ofm-relay-full-title' }, L10N.openFull),
    el('span', { class: 'ofm-relay-full-sub' }, L10N.openFullSub)
  );
  fullLink.addEventListener('pointerdown', updateFullPageLink);
  fullLink.addEventListener('focus', updateFullPageLink);

  const exportPngBtn = el('button', { type: 'button', id: 'ofm-relay-export-png', class: 'ofm-relay-export-btn is-primary' }, L10N.exportPng);
  exportPngBtn.addEventListener('click', exportPlanAsPng);
  const exportPdfBtn = el('button', { type: 'button', id: 'ofm-relay-export-pdf', class: 'ofm-relay-export-btn' }, L10N.exportPdf);
  exportPdfBtn.addEventListener('click', exportPlanAsPdf);

  const form = el(
    'form',
    { class: 'ofm-relay-form' },
    el('div', { class: 'ofm-relay-field' }, el('label', { for: 'ofm-relay-from' }, L10N.fromLabel), fromInput),
    el('div', { class: 'ofm-relay-field' }, el('label', { for: 'ofm-relay-to' }, L10N.toLabel), toInput),
    el(
      'div',
      { class: 'ofm-relay-grid3' },
      el('div', { class: 'ofm-relay-field' }, el('label', { for: 'ofm-relay-flow' }, L10N.flow), flowSelect),
      el('div', { class: 'ofm-relay-field' }, el('label', { for: 'ofm-relay-route' }, L10N.route), routeSelect),
      el('div', { class: 'ofm-relay-field' }, el('label', { for: 'ofm-relay-pressure' }, L10N.pressure), pressureSelect)
    ),
    el('div', { class: 'ofm-relay-actions' }, calcBtn, resetBtn),
    fullLink,
    el(
      'div',
      { class: 'ofm-relay-compare-trigger' },
      compareBtn,
      el('p', { class: 'ofm-relay-compare-hint' }, L10N.compareHint)
    )
  );

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    runPlan();
  });
  for (const sel of [flowSelect, routeSelect, pressureSelect]) {
    sel.addEventListener('change', () => {
      updateFullPageLink();
      if (selectedFrom && selectedTo) runPlan({ keepComparison: Boolean(lastComparison && !compareBox.hidden) });
      else if (!selectedFrom && selectedTo && !compareBox.hidden) runCompare();
    });
  }

  const status = el('div', { class: 'ofm-relay-status', role: 'status', 'aria-live': 'polite' });
  const compareList = el('ul', { class: 'ofm-relay-compare-list' });
  const compareDisclaimer = el('p', { class: 'ofm-relay-disclaimer' });
  const compareBox = el(
    'div',
    { class: 'ofm-relay-compare', hidden: '' },
    el('h3', {}, L10N.compareHeading),
    compareList,
    compareDisclaimer
  );
  const kpis = el('div', { class: 'ofm-relay-kpis' });
  const warnings = el('ul', { class: 'ofm-relay-warnings', hidden: '' });
  const chart = el('div', { class: 'ofm-relay-chart' });
  const pumps = el('ul', { class: 'ofm-relay-pumps' });
  const disclaimer = el('p', { class: 'ofm-relay-disclaimer' });
  const results = el(
    'div',
    { class: 'ofm-relay-results', hidden: '' },
    kpis,
    el('div', { class: 'ofm-relay-export-row' }, exportPngBtn, exportPdfBtn),
    warnings,
    el('h3', {}, L10N.elevHeading),
    chart,
    el('h3', {}, L10N.pumpsHeading),
    pumps,
    disclaimer
  );

  const panel = el(
    'aside',
    { id: 'ofm-relay-panel', class: 'ofm-relay-panel', 'aria-label': L10N.title },
    el('div', { class: 'ofm-relay-head' }, el('h2', {}, L10N.title), closeBtn),
    form,
    status,
    compareBox,
    results
  );

  // Klicks und Scrollen im Panel nicht an die Karte durchreichen
  for (const evType of ['click', 'dblclick', 'mousedown', 'pointerdown', 'wheel', 'touchstart']) {
    panel.addEventListener(evType, (ev) => ev.stopPropagation(), { passive: evType === 'wheel' || evType === 'touchstart' });
  }

  ui = {
    fromInput,
    toInput,
    flowSelect,
    routeSelect,
    pressureSelect,
    calcBtn,
    resetBtn,
    compareBtn,
    exportPngBtn,
    exportPdfBtn,
    fullLink,
    status,
    compareBox,
    compareList,
    compareDisclaimer,
    kpis,
    warnings,
    chart,
    pumps,
    disclaimer,
    results
  };
  return panel;
}

/**
 * Öffnet das Schlauchleitungs-Panel auf der Hauptkarte mit einem Wasserentnahmepunkt als Start (P1).
 *
 * @param {{ lat: number, lon: number, label?: string }} source
 */
function hasOtherOpenOverlay() {
  // Registrierte Dialoge (Ebenen, Export, Titel, Info & Recht, Datenstand, Foto) kennt ui.js selbst
  if (isOtherDialogOpen(panelEl)) return true;
  // Das mobile Menü (mobile-ui.js) ist nicht bei registerDialog() angemeldet
  const mobileMenu = document.getElementById('mobile-menu');
  return !!mobileMenu && !mobileMenu.hidden && !mobileMenu.classList.contains('hidden');
}

function ensurePanelReady() {
  if (!panelEl) {
    panelEl = buildPanel();
    document.body.appendChild(panelEl);
    registerDialog(panelEl, {
      modal: false,
      keepActive: ['#map'],
      close: closeRelayPanel,
      fallbacks: ['#map'],
      initialFocus: '#ofm-relay-to'
    });
  }
  panelEl.hidden = false;
  panelEl.classList.remove('hidden');

  State.map.registerStyleRestorer?.('ofm-relay-route', ensureRelayRouteLayers);

  if (!isOpen) {
    isOpen = true;
    State.map.getContainer().classList.add('ofm-relay-picking');

    mapClickHandler = async (e) => {
      // K2: Kartenklicks ignorieren, wenn ein anderes Werkzeug (z. B. Export-Auswahl) oder ein Menü offen ist
      if (State.selection?.active || hasOtherOpenOverlay()) return;
      const origTarget = e?.originalEvent?.target;
      if (origTarget?.closest?.('.ofm-marker, .ofm-relay-badge, .ofm-tooltip, .maplibregl-popup, .maplibregl-ctrl, #ofm-relay-panel, #ofm-map-context-menu')) return;

      const gen = ++generation;
      const { lat, lng } = e.latlng;
      const tempLabel = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
      const pickingFrom = !selectedFrom && Boolean(selectedTo);
      if (pickingFrom) {
        selectedFrom = { lat, lon: lng, label: tempLabel };
        ui.fromInput.value = tempLabel;
      } else {
        selectedTo = { lat, lon: lng, label: tempLabel };
        ui.toInput.value = tempLabel;
      }
      ui.results.hidden = true;
      ui.compareBox.hidden = true;
      drawSelectionMarkers();
      setStatus(txt().resolving);
      const resolved = await reverseGeocodePlace(lat, lng, { lang: currentLang() });
      if (gen !== generation) return;
      if (pickingFrom) {
        selectedFrom.label = resolved;
        ui.fromInput.value = resolved;
      } else {
        selectedTo.label = resolved;
        ui.toInput.value = resolved;
      }
      drawSelectionMarkers();
      runPlan();
    };
    State.map.on('click', mapClickHandler);
  }
}

export function openRelayFromWaterSource(source) {
  if (!State.map || !source || !Number.isFinite(source.lat) || !Number.isFinite(source.lon)) return;
  ensurePanelReady();

  const gen = ++generation;
  initialSource = {
    lat: source.lat,
    lon: source.lon,
    label: source.label || `${source.lat.toFixed(5)}, ${source.lon.toFixed(5)}`
  };
  selectedFrom = { ...initialSource };
  selectedTo = null;
  ui.fromInput.value = selectedFrom.label;
  ui.toInput.value = '';
  ui.results.hidden = true;
  ui.compareBox.hidden = true;
  lastComparison = null;
  clearCompareOverlay();
  drawSelectionMarkers();
  setStatus(txt().pickHint);

  if (source.resolveLabel) {
    reverseGeocodePlace(source.lat, source.lon, { lang: currentLang() }).then((resolved) => {
      if (gen !== generation || !selectedFrom) return;
      const prefix = source.labelPrefix ? `${source.labelPrefix} · ` : '';
      const nextLabel = `${prefix}${resolved}`;
      selectedFrom.label = nextLabel;
      if (initialSource) initialSource.label = nextLabel;
      if (ui?.fromInput) ui.fromInput.value = nextLabel;
      updateFullPageLink();
    }).catch(() => { /* Koordinaten-Label behalten */ });
  }
}

/**
 * Öffnet das Schlauchleitungs-Panel auf der Hauptkarte direkt mit der Einsatzstelle als Ziel (Z)
 * und vergleicht optional sofort die nächsten Wasserentnahmestellen rund um Z.
 *
 * @param {{ lat: number, lon: number, label?: string }} target
 * @param {{ autoCompare?: boolean }} [options]
 */
export function openRelayFromTarget(target, { autoCompare = true } = {}) {
  if (!State.map || !target || !Number.isFinite(target.lat) || !Number.isFinite(target.lon)) return;
  ensurePanelReady();

  const gen = ++generation;
  initialSource = null;
  selectedFrom = null;
  const fallbackLabel = target.label || `${target.lat.toFixed(5)}, ${target.lon.toFixed(5)}`;
  selectedTo = { lat: target.lat, lon: target.lon, label: fallbackLabel };
  ui.fromInput.value = '';
  ui.toInput.value = fallbackLabel;
  ui.results.hidden = true;
  ui.compareBox.hidden = true;
  lastComparison = null;
  clearCompareOverlay();
  drawSelectionMarkers();
  setStatus(txt().pickFromHint);

  if (!target.label) {
    reverseGeocodePlace(target.lat, target.lon, { lang: currentLang() }).then((resolved) => {
      if (!selectedTo || Math.abs(selectedTo.lat - target.lat) > 1e-6 || Math.abs(selectedTo.lon - target.lon) > 1e-6) return;
      if (ui?.toInput && ui.toInput.value === fallbackLabel) {
        selectedTo.label = resolved;
        ui.toInput.value = resolved;
        updateFullPageLink();
      }
    }).catch(() => { /* Koordinaten-Label behalten */ });
  }

  if (autoCompare && gen === generation) {
    runCompare();
  }
}

/** Schließt das Schlauchleitungs-Panel und räumt alle Overlays und Listener auf der Hauptkarte auf. */
export function closeRelayPanel() {
  generation++;
  isOpen = false;
  initialSource = null;
  selectedFrom = null;
  selectedTo = null;
  lastPlan = null;
  lastComparison = null;
  if (panelEl) {
    panelEl.hidden = true;
    panelEl.classList.add('hidden');
    unregisterDialog(panelEl);
    panelEl.remove();
    panelEl = null;
    ui = null;
  }
  clearCompareOverlay();
  clearRelayLayer();
  State.map?.unregisterStyleRestorer?.('ofm-relay-route');
  if (mapClickHandler && State.map) {
    State.map.off('click', mapClickHandler);
    mapClickHandler = null;
  }
  if (State.map) {
    State.map.getContainer().classList.remove('ofm-relay-picking');
  }
}

/** Hilfsfunktion für Tests/andere Module: Ist das Schlauchleitungs-Panel gerade aktiv? */
export function isRelayPanelOpen() {
  return isOpen;
}
