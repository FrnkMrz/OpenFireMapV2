import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { Protocol } from 'pmtiles';
import {
  DEFAULT_TERRARIUM_URL,
  detectVectorObstaclesFromMap,
  extractWaterSources,
  findViaInsertIndex,
  geocodePlace,
  mergeObstaclesIntoPlan,
  planWaterSupply,
  recalculatePlanHydraulics,
  reverseGeocodePlace
} from '../src/js/water-supply/index.js';
import { ensureEuropeReady, fetchPipelinePmtiles } from '../src/js/pipeline.js';
import { Config, ELEVATION_ATTRIBUTION, ELEVATION_TEXT_ATTRIBUTION } from '../src/js/config.js';
import { loadBasemapManifest } from '../src/js/basemap-manifest.js';
import { openBasemapArchive } from '../src/js/basemap-source.js';
import { createWaysControl } from '../src/js/basemap-ways.js';
import { buildFireStyle } from '../src/js/basemap-style.js';
import { rasterizeIcons } from '../src/js/basemap-icons.js';
import { getMarkerSvg } from '../src/js/marker-symbols-core.js';
import { elevationCredit, renderMapImageDataUrl, renderPlanToA4PngBlob } from './export-a4.js';
import { pickScaleBar } from './export-legend.js';
import { createPrintView } from './print-map.js';
import { WATER_ICON_MIN_ZOOM, WATER_MIN_ZOOM, clampWaterBounds, waterMinZoomForPitch } from './water-zoom.js';
import { buildDistanceTicksGeoJson, rasterizeDistanceTickIcons } from '../src/js/water-supply/distance-ticks.js';

const ROLLHOFEN_CENTER = { lat: 49.542, lon: 11.365 };
const PIPELINE_URL = Config.pipeline.url;
// Platzhalter {fontstack} und {range} dürfen nicht URL-kodiert werden (MapLibre ersetzt sie wörtlich)
const GLYPHS_URL = `${window.location.origin}/ortsplan-fonts/{fontstack}/{range}.pbf`;

/** Beispielstrecke zum schnellen Testen. */
const PRESETS = {
  'kersbach-weissenbach': {
    from: { lat: 49.54226, lon: 11.35965, label: 'Dorfstraße, Kersbach' },
    to: { lat: 49.53979, lon: 11.37184, label: 'Jurastraße 6, Weißenbach' }
  }
};

// DOM-Elemente
const form = document.getElementById('plan-form');
const fromInput = document.getElementById('from-input');
const toInput = document.getElementById('to-input');
const flowSelect = document.getElementById('flow-select');
const modeSelect = document.getElementById('mode-select');
const pressureSelect = document.getElementById('pressure-select');
const basemapSelect = document.getElementById('basemap-select');
const calcBtn = document.getElementById('calc-btn');
const resetBtn = document.getElementById('reset-btn');
const viaBar = document.getElementById('via-bar');
const editModeBtn = document.getElementById('edit-mode-btn');
const editModeBanner = document.getElementById('edit-mode-banner');
const editModeDoneBtn = document.getElementById('edit-mode-done-btn');
const addViaBtn = document.getElementById('add-via-btn');
const snapRoadsBtn = document.getElementById('snap-roads-btn');
const clearViaBtn = document.getElementById('clear-via-btn');
const statusEl = document.getElementById('status');
const resultPanel = document.getElementById('result-panel');
const kpiGrid = document.getElementById('kpi-grid');
const warningsList = document.getElementById('warnings-list');
const pumpsList = document.getElementById('pumps-list');
const elevationChart = document.getElementById('elevation-chart');
const disclaimerText = document.getElementById('disclaimer-text');
const exportPngBtn = document.getElementById('export-png-btn');
const exportShareBtn = document.getElementById('export-share-btn');
const exportPdfBtn = document.getElementById('export-pdf-btn');
const backToMapLink = document.getElementById('back-to-map-link');
const printSheet = document.getElementById('print-sheet');

let selectedFrom = null;
let selectedTo = null;
let relayLines = 1;
let cachedTickIcons = null;
let viaPoints = [];
let pinnedBoosterIndices = {};
let editMode = false;
let addingViaMode = false;
let lastPlan = null;
let planGeneration = 0;
let activeMarkers = [];
let map = null;
let mapReady = false;
let styleOverlayGen = 0;
let waterHoverPopup = null;
let cachedPmtilesUrl = null;
let cachedPmtilesBounds = null;
let pmtilesProtocol = null;
let currentLayerKey = 'ofm';
// Ebene, die tatsächlich zu sehen ist (nach einem Rückfall die Rückfall-Ebene): bestimmt die Quellenangabe im Export
let shownLayerKey = 'ofm';

function expandRasterTiles(layerCfg) {
  const url = String(layerCfg.url || '').replace('{r}', '');
  if (!url.includes('{s}')) return [url];
  const subs = Array.isArray(layerCfg.subdomains) && layerCfg.subdomains.length ? layerCfg.subdomains : ['a', 'b', 'c'];
  return subs.map((s) => url.replace('{s}', s));
}

function isValidLayerKey(layerKey) {
  return typeof layerKey === 'string' && Object.hasOwn(Config.layers, layerKey);
}

function buildRasterStyle(layerKey) {
  const cfg = isValidLayerKey(layerKey) ? Config.layers[layerKey] : Config.layers.bayern;
  return {
    version: 8,
    sources: {
      basemap: {
        type: 'raster',
        tiles: expandRasterTiles(cfg),
        tileSize: 256,
        maxzoom: cfg.maxNativeZoom ?? cfg.maxZoom ?? 18,
        // Quellenangabe wie auf der Hauptkarte (HTML mit Links, inkl. OpenStreetMap)
        attribution: cfg.attr || cfg.textAttr || ''
      }
    },
    layers: [{ id: 'basemap', type: 'raster', source: 'basemap' }]
  };
}

async function resolvePmtilesUrl() {
  if (cachedPmtilesUrl) return cachedPmtilesUrl;
  const manifest = await loadBasemapManifest();
  if (!manifest?.file) throw new Error('Ungültiges oder fehlendes Basemap-Manifest');
  cachedPmtilesUrl = `${PIPELINE_URL}/${manifest.file}`;
  cachedPmtilesBounds = await readPmtilesBounds(cachedPmtilesUrl);
  return cachedPmtilesUrl;
}

/**
 * Bereich der Grundkarte aus dem PMTiles-Kopf (wie basemap-ofm.js readBounds): begrenzt die Geländeschummerung auf das
 * Gebiet der Datei. null, wenn der Kopf nicht lesbar ist; dann ohne Schummerung (keine weltweiten Höhenkacheln).
 */
async function readPmtilesBounds(url) {
  try {
    const file = openBasemapArchive(url);
    pmtilesProtocol?.add(file);
    const h = await file.getHeader();
    const b = { south: h.minLat, west: h.minLon, north: h.maxLat, east: h.maxLon };
    return Object.values(b).every(Number.isFinite) && b.south < b.north && b.west < b.east ? b : null;
  } catch {
    return null;
  }
}

/** Quellenangabe der sichtbaren Ebene als Text für den A4-Export (Teile mit „ · “ getrennt). */
function shownAttributionText() {
  const cfg = Config.layers[shownLayerKey];
  const base = String(cfg?.textAttr || '').split(' | ').filter(Boolean).join(' · ');
  if (terrain3dActive && !/Mapzen Terrain Tiles/i.test(base)) {
    return base ? `${base} · ${ELEVATION_TEXT_ATTRIBUTION}` : ELEVATION_TEXT_ATTRIBUTION;
  }
  return base;
}

let cartoVectorActive = false;
let waysControl = null; // Wege nach Zustand auf der eigenen Grundkarte
const addArchive = (archive) => pmtilesProtocol?.add(archive);
let cartoLogoControl = null;

function createRelayCartoLogoControl() {
  let el = null;
  return {
    onAdd() {
      const link = document.createElement('a');
      link.className = 'maplibregl-ctrl carto-logo';
      link.href = Config.cartoLogo.href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.title = 'CARTO';
      Object.assign(link.style, {
        display: 'inline-flex',
        alignItems: 'center',
        padding: '3px 6px',
        borderRadius: '4px',
        background: 'rgba(255, 255, 255, 0.92)',
        boxShadow: '0 1px 3px rgba(0, 0, 0, 0.25)',
      });
      if (Config.cartoLogo.src) {
        const img = document.createElement('img');
        img.src = Config.cartoLogo.src;
        img.alt = 'CARTO';
        img.width = Config.cartoLogo.width;
        img.height = Config.cartoLogo.height;
        img.style.display = 'block';
        link.appendChild(img);
      } else {
        link.textContent = 'CARTO';
      }
      el = link;
      return link;
    },
    onRemove() {
      el?.remove();
      el = null;
    }
  };
}

function syncCartoLogo(active) {
  cartoVectorActive = Boolean(active);
  if (!map) return;
  if (cartoVectorActive && !cartoLogoControl) {
    cartoLogoControl = createRelayCartoLogoControl();
    map.addControl(cartoLogoControl, 'bottom-right');
  } else if (!cartoVectorActive && cartoLogoControl) {
    map.removeControl(cartoLogoControl);
    cartoLogoControl = null;
  }
}

async function buildStyleForLayer(layerKey) {
  const key = isValidLayerKey(layerKey) ? layerKey : 'ofm';
  const cfg = Config.layers[key];
  if (!cfg.vector) {
    return { style: buildRasterStyle(key), cartoVector: false, shownKey: key };
  }
  if (cfg.vector === 'carto') {
    try {
      const { loadCartoStyle, localizeStyle } = await import('../src/js/basemap-carto.js');
      const style = await loadCartoStyle(cfg.styleUrl);
      return { style: localizeStyle(style, document.documentElement.lang || 'de'), cartoVector: Boolean(cfg.cartoLogo), shownKey: key };
    } catch (err) {
      const fallbackKey = cfg.exportLayer && Config.layers[cfg.exportLayer] ? cfg.exportLayer : 'bayern';
      setStatus(`CARTO-Vektorkarte nicht erreichbar (${err.message}) – Fallback auf Rasterkarte aktiv.`, true);
      return { style: buildRasterStyle(fallbackKey), cartoVector: false, shownKey: fallbackKey };
    }
  }
  try {
    const pmtilesUrl = await resolvePmtilesUrl();
    const bounds = cachedPmtilesBounds;
    const style = buildFireStyle({
      pmtilesUrl,
      glyphsUrl: GLYPHS_URL,
      night: Boolean(cfg.night),
      // Schummerung nur im Gebiet der Grundkarte (wie auf der Hauptkarte)
      hillshade: Boolean(bounds),
      demBounds: bounds
    });
    // Quellenangabe der Grundkarte (OpenStreetMap, Protomaps, Höhendaten) in der MapLibre-Quellenangabe
    style.sources.protomaps.attribution = cfg.attr || '';
    style.layers.unshift({
      id: 'bg',
      type: 'background',
      paint: { 'background-color': cfg.night ? '#141923' : '#f3f0ea' }
    });
    return { style, cartoVector: false, shownKey: key };
  } catch (err) {
    setStatus(`OpenFireMap-Vektorkarte nicht erreichbar (${err.message}) – Fallback auf Bayern Webkarte aktiv.`, true);
    return { style: buildRasterStyle('bayern'), cartoVector: false, shownKey: 'bayern' };
  }
}

function setStatus(msg, isError = false) {
  statusEl.textContent = msg;
  statusEl.className = isError ? 'status error' : 'status';
}

function makeBadgeElement(text, cls = '', sizePx = 28) {
  const el = document.createElement('div');
  el.className = `pump-badge ${cls}`.trim();
  el.style.width = `${sizePx}px`;
  el.style.height = `${sizePx}px`;
  el.textContent = text;
  return el;
}

function syncViaUi() {
  const hasEndpoints = Boolean(selectedFrom && selectedTo);
  if (viaBar) viaBar.hidden = !hasEndpoints;
  if (!hasEndpoints) {
    editMode = false;
    addingViaMode = false;
  }
  if (!editMode) {
    addingViaMode = false;
  }
  if (editModeBtn) {
    editModeBtn.setAttribute('aria-pressed', String(editMode));
    editModeBtn.textContent = editMode ? '✓ Bearbeiten beenden' : '✎ Leitung bearbeiten';
  }
  if (editModeBanner) {
    editModeBanner.hidden = !(hasEndpoints && editMode);
  }
  if (addViaBtn) {
    addViaBtn.hidden = !editMode;
    addViaBtn.setAttribute('aria-pressed', String(addingViaMode));
    addViaBtn.textContent = addingViaMode ? 'Stützpunkt-Modus beenden' : '+ Stützpunkt setzen';
  }
  if (snapRoadsBtn) {
    snapRoadsBtn.hidden = !(editMode && modeSelect?.value === 'custom');
  }
  if (clearViaBtn) {
    clearViaBtn.hidden = !(editMode && viaPoints.length > 0);
    clearViaBtn.textContent = `Stützpunkte löschen (${viaPoints.length})`;
  }
  if (map) {
    map.getCanvas().style.cursor = addingViaMode ? 'crosshair' : '';
  }
  syncExportButtons();
}

function setEditMode(next) {
  const enabled = Boolean(next) && Boolean(selectedFrom && selectedTo);
  if (editMode === enabled) {
    syncViaUi();
    return;
  }
  editMode = enabled;
  if (!editMode) addingViaMode = false;
  syncViaUi();
  if (lastPlan) {
    renderResult(lastPlan, { fitBounds: false });
  } else {
    drawSelectionMarkers();
  }
  setStatus(
    editMode
      ? 'Bearbeitungsmodus aktiv: P1, Z, Stützpunkte und grün markierte Pumpen lassen sich ziehen.'
      : 'Bearbeitungsmodus beendet (Ansicht-Modus).'
  );
}

function buildRouteGeoJson(plan) {
  const segments = Array.isArray(plan?.route?.segments) && plan.route.segments.length
    ? plan.route.segments
    : [{ type: 'routed', points: plan?.route?.points || [] }];
  return {
    type: 'FeatureCollection',
    features: segments
      .filter((seg) => Array.isArray(seg.points) && seg.points.length >= 2)
      .map((seg) => ({
        type: 'Feature',
        properties: { segmentType: seg.type === 'direct' ? 'direct' : 'routed' },
        geometry: {
          type: 'LineString',
          coordinates: seg.points.map((p) => [p.lon, p.lat])
        }
      }))
  };
}

function addViaMarker(pt, idx) {
  const viaRef = pt;
  const modeVal = modeSelect?.value || 'tracks';
  const isCustomMode = modeVal === 'custom';
  const isOffroad = !isCustomMode && Boolean(pt.directAfter);
  const isRoutedSnap = isCustomMode && Boolean(pt.routedAfter);
  const cls = [
    'via',
    isOffroad ? 'is-offroad' : '',
    isRoutedSnap ? 'is-routed-snap' : '',
    editMode ? 'is-editable' : ''
  ].filter(Boolean).join(' ');
  const el = makeBadgeElement(String(idx + 1), cls, 22);
  el.title = editMode
    ? `Stützpunkt ${idx + 1} – ziehen zum Verschieben, Klick für Optionen, Rechtsklick zum Entfernen`
    : `Stützpunkt ${idx + 1} – zum Bearbeiten „Leitung bearbeiten“ aktivieren`;

  const popupWrap = document.createElement('div');
  popupWrap.className = 'via-popup';
  const info = document.createElement('div');
  info.textContent = `Stützpunkt ${idx + 1} (${pt.lat.toFixed(5)}, ${pt.lon.toFixed(5)})`;

  const showOffroadToggle = !isCustomMode && modeVal !== 'direct';
  let segmentBtn = null;
  if (showOffroadToggle) {
    segmentBtn = document.createElement('button');
    segmentBtn.type = 'button';
    segmentBtn.className = isOffroad ? 'is-offroad-btn is-active' : 'is-offroad-btn';
    segmentBtn.textContent = isOffroad ? '✓ Querfeldein → zurück auf Wege' : 'Ab hier querfeldein (Luftlinie)';
  } else if (isCustomMode) {
    segmentBtn = document.createElement('button');
    segmentBtn.type = 'button';
    segmentBtn.className = isRoutedSnap ? 'is-offroad-btn is-active' : 'is-offroad-btn';
    segmentBtn.textContent = isRoutedSnap ? '✓ Auf Straße/Weg → zurück auf Freihand' : 'Ab hier auf Straße/Weg legen';
  }

  const removeBtn = document.createElement('button');
  removeBtn.type = 'button';
  removeBtn.textContent = 'Stützpunkt entfernen';

  const popup = new maplibregl.Popup({ offset: 14 }).setDOMContent(popupWrap);
  const marker = new maplibregl.Marker({ element: el, draggable: editMode })
    .setLngLat([pt.lon, pt.lat])
    .setPopup(popup)
    .addTo(map);

  if (segmentBtn) {
    segmentBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (isCustomMode) {
        viaRef.routedAfter = !viaRef.routedAfter;
      } else {
        viaRef.directAfter = !viaRef.directAfter;
      }
      popup.remove();
      if (selectedFrom && selectedTo) runPlan({ fitBounds: false });
      else drawSelectionMarkers();
    });
  }

  const removeSelf = () => {
    const currentIdx = viaPoints.indexOf(viaRef);
    if (currentIdx < 0) return;
    viaPoints.splice(currentIdx, 1);
    marker.remove();
    syncViaUi();
    if (selectedFrom && selectedTo) runPlan({ fitBounds: false });
    else drawSelectionMarkers();
  };
  removeBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    removeSelf();
  });
  popupWrap.append(info, ...(segmentBtn ? [segmentBtn] : []), removeBtn);

  el.addEventListener('contextmenu', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    removeSelf();
  });

  marker.on('dragend', () => {
    const currentIdx = viaPoints.indexOf(viaRef);
    if (currentIdx < 0) return;
    const { lat, lng } = marker.getLngLat();
    viaRef.lat = lat;
    viaRef.lon = lng;
    if (selectedFrom && selectedTo) runPlan({ fitBounds: false });
    else drawSelectionMarkers();
  });

  activeMarkers.push(marker);
}

function buildContiguousRuns(indices) {
  if (!Array.isArray(indices) || indices.length < 2) return [];
  const runs = [];
  let start = indices[0];
  let prev = indices[0];
  for (let i = 1; i < indices.length; i++) {
    if (indices[i] === prev + 1) {
      prev = indices[i];
    } else {
      if (prev > start) runs.push([start, prev]);
      start = indices[i];
      prev = indices[i];
    }
  }
  if (prev > start) runs.push([start, prev]);
  return runs;
}

function setPumpRangeHighlight(plan, validIndices) {
  if (!map || !mapReady || !map.getSource('hose-pump-range')) return;
  const profile = plan?.profile;
  const runs = buildContiguousRuns(validIndices);
  if (!Array.isArray(profile) || !runs.length) {
    clearPumpRangeHighlight();
    return;
  }
  const features = runs.map(([s, e]) => ({
    type: 'Feature',
    geometry: {
      type: 'LineString',
      coordinates: profile.slice(s, e + 1).map((p) => [p.lon, p.lat])
    }
  }));
  map.getSource('hose-pump-range').setData({ type: 'FeatureCollection', features });
}

function showAllPumpRanges(plan) {
  if (!map || !mapReady || !map.getSource('hose-pump-range')) return;
  const profile = plan?.profile;
  if (!Array.isArray(profile) || !Array.isArray(plan?.pumps)) {
    clearPumpRangeHighlight();
    return;
  }
  const features = [];
  for (const p of plan.pumps) {
    if (p.role !== 'booster' || !Array.isArray(p.validIndices) || p.validIndices.length < 2) continue;
    for (const [s, e] of buildContiguousRuns(p.validIndices)) {
      features.push({
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: profile.slice(s, e + 1).map((pt) => [pt.lon, pt.lat])
        }
      });
    }
  }
  map.getSource('hose-pump-range').setData({ type: 'FeatureCollection', features });
}

function clearPumpRangeHighlight() {
  if (!map || !mapReady || !map.getSource('hose-pump-range')) return;
  map.getSource('hose-pump-range').setData({ type: 'FeatureCollection', features: [] });
}

function findClosestSampleIndexInValidSet(profile, lat, lon, validIndices) {
  let bestIdx = validIndices[0];
  let bestDistSq = Infinity;
  const cosLat = Math.cos((lat * Math.PI) / 180);
  for (const i of validIndices) {
    if (i < 0 || i >= profile.length) continue;
    const dx = (profile[i].lon - lon) * cosLat;
    const dy = profile[i].lat - lat;
    const dSq = dx * dx + dy * dy;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function addBoosterMarker(plan, pump, pumpNumber) {
  const validIndices = Array.isArray(pump.validIndices) && pump.validIndices.length ? pump.validIndices : [pump.index];
  const hasRange = validIndices.length > 1;
  const canDrag = editMode && hasRange;
  const cls = [canDrag ? 'is-editable' : '', pump.pinned ? 'is-pinned' : ''].filter(Boolean).join(' ');
  const el = makeBadgeElement(pump.label, cls);
  el.title = canDrag
    ? `${pump.label} – entlang der grünen Leitung verschiebbar (${pump.minDistanceM} m – ${pump.maxDistanceM} m)`
    : hasRange
      ? `${pump.label} – zum Verschieben „Leitung bearbeiten“ einschalten (${pump.minDistanceM} m – ${pump.maxDistanceM} m)`
      : `${pump.label} bei ${pump.distanceM} m (kein hydraulischer Spielraum)`;

  const popupWrap = document.createElement('div');
  popupWrap.className = 'via-popup';
  const info = document.createElement('div');
  info.textContent = `${pump.label} bei ${pump.distanceM} m (${pump.hosesFromStart} B-Schläuche · ${pump.elevationM} m ü. NN · Eingang ${pump.inletBar} bar)`;
  popupWrap.append(info);

  const rangeInfo = document.createElement('div');
  rangeInfo.className = 'pump-range-hint';
  rangeInfo.textContent = hasRange
    ? editMode
      ? `Verschiebbar auf Leitung: ${pump.minDistanceM} m – ${pump.maxDistanceM} m`
      : `Verschiebbar (${pump.minDistanceM} m – ${pump.maxDistanceM} m) – „Leitung bearbeiten“ aktivieren`
    : 'Fixiert – kein hydraulischer Spielraum ohne zusätzliche Pumpe.';
  popupWrap.append(rangeInfo);

  const popup = new maplibregl.Popup({ offset: 18 }).setDOMContent(popupWrap);
  const marker = new maplibregl.Marker({
    element: el,
    draggable: canDrag
  })
    .setLngLat([pump.lon, pump.lat])
    .setPopup(popup)
    .addTo(map);

  if (pump.pinned) {
    const resetPinBtn = document.createElement('button');
    resetPinBtn.type = 'button';
    resetPinBtn.className = 'is-offroad-btn';
    resetPinBtn.textContent = 'Auf Automatik zurücksetzen';
    resetPinBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      popup.remove();
      delete pinnedBoosterIndices[pumpNumber];
      if (!lastPlan) return;
      lastPlan = recalculatePlanHydraulics(lastPlan, pinnedBoosterIndices);
      renderResult(lastPlan, { fitBounds: false });
      setStatus(`${pump.label} wieder auf automatischen Standort gesetzt.`);
    });
    popupWrap.append(resetPinBtn);
  }

  if (canDrag) {
    let lastSnappedIdx = pump.index;
    marker.on('dragstart', () => {
      popup.remove();
      lastSnappedIdx = pump.index;
      setPumpRangeHighlight(plan, validIndices);
      setStatus(`${pump.label} verschieben: zulässiger Bereich ${pump.minDistanceM} m – ${pump.maxDistanceM} m (grün markiert).`);
    });
    marker.on('drag', () => {
      const { lat, lng } = marker.getLngLat();
      const idx = findClosestSampleIndexInValidSet(plan.profile, lat, lng, validIndices);
      lastSnappedIdx = idx;
      const pt = plan.profile[idx];
      if (pt) {
        marker.setLngLat([pt.lon, pt.lat]);
        setStatus(`${pump.label} → ${Math.round(pt.distanceM)} m (zulässig: ${pump.minDistanceM} m – ${pump.maxDistanceM} m)`);
      }
    });
    marker.on('dragend', () => {
      if (!lastPlan) {
        clearPumpRangeHighlight();
        return;
      }
      pinnedBoosterIndices[pumpNumber] = lastSnappedIdx;
      lastPlan = recalculatePlanHydraulics(lastPlan, pinnedBoosterIndices);
      renderResult(lastPlan, { fitBounds: false });
      const updated = lastPlan.pumps[pumpNumber - 1];
      if (updated) {
        setStatus(`${updated.label} auf ${updated.distanceM} m gesetzt (Eingang ${updated.inletBar} bar · Ziel ${lastPlan.stats.endPressureBar} bar).`);
      }
    });
  }

  activeMarkers.push(marker);
}

function clearMapOverlays() {
  for (const m of activeMarkers) m.remove();
  activeMarkers = [];
  clearPumpRangeHighlight();
  if (map && mapReady && map.getSource('hose-route')) {
    map.getSource('hose-route').setData({ type: 'FeatureCollection', features: [] });
  }
  if (map && mapReady && map.getSource('hose-route-ticks')) {
    map.getSource('hose-route-ticks').setData({ type: 'FeatureCollection', features: [] });
  }
}

function addMarker(pt, label, cls, popupText, draggableKind = null) {
  const canDrag = Boolean(draggableKind) && editMode;
  const fullCls = [cls, canDrag ? 'is-editable' : ''].filter(Boolean).join(' ');
  const marker = new maplibregl.Marker({
    element: makeBadgeElement(label, fullCls),
    draggable: canDrag
  })
    .setLngLat([pt.lon, pt.lat])
    .setPopup(new maplibregl.Popup({ offset: 18 }).setText(popupText))
    .addTo(map);

  if (draggableKind) {
    marker.on('dragend', async () => {
      const gen = ++planGeneration;
      const { lat, lng } = marker.getLngLat();
      const tempLabel = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
      if (draggableKind === 'from') {
        selectedFrom = { lat, lon: lng, label: tempLabel };
        fromInput.value = tempLabel;
      } else {
        selectedTo = { lat, lon: lng, label: tempLabel };
        toInput.value = tempLabel;
      }
      setStatus('Löse Ortsnamen auf …');
      const label = await reverseGeocodePlace(lat, lng);
      if (gen !== planGeneration) return;
      if (draggableKind === 'from') {
        selectedFrom.label = label;
        fromInput.value = label;
      } else {
        selectedTo.label = label;
        toInput.value = label;
      }
      if (selectedFrom && selectedTo) runPlan({ fitBounds: false });
      else drawSelectionMarkers();
    });
  }
  activeMarkers.push(marker);
}

function drawSelectionMarkers() {
  clearMapOverlays();
  if (selectedFrom) addMarker(selectedFrom, 'P1', 'source', `${selectedFrom.label} (ziehbar)`, 'from');
  viaPoints.forEach((pt, idx) => addViaMarker(pt, idx));
  if (selectedTo) addMarker(selectedTo, 'Z', 'target', `${selectedTo.label} (ziehbar)`, 'to');
  syncViaUi();
}

let lastWaterSourcesGeoJson = { type: 'FeatureCollection', features: [] };
let waterSourcesAbort = null;
let waterSourcesTimer = null;

const WATER_ICON_KINDS = [
  'underground',
  'pillar',
  'wall',
  'pipe',
  'hydrant',
  'suction_point',
  'water_tank',
  'fire_water_pond'
];
const WATER_ICON_KIND_SET = new Set(WATER_ICON_KINDS);
const WATER_ICON_CSS_PX = 24;
const WATER_ICON_PIXEL_RATIO = 2;
let waterIconsPromise = null;

function rasterizeWaterSourceIcons() {
  if (waterIconsPromise) return waterIconsPromise;
  waterIconsPromise = (async () => {
    const out = new Map();
    const px = WATER_ICON_CSS_PX * WATER_ICON_PIXEL_RATIO;
    for (const kind of WATER_ICON_KINDS) {
      const svg = getMarkerSvg(kind, WATER_ICON_CSS_PX, 2, {}, Config.colors);
      const img = new Image();
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = px;
      canvas.height = px;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, px, px);
      out.set(`ofm-ws-${kind}`, {
        data: ctx.getImageData(0, 0, px, px),
        pixelRatio: WATER_ICON_PIXEL_RATIO
      });
    }
    return out;
  })().catch((err) => {
    waterIconsPromise = null;
    throw err;
  });
  return waterIconsPromise;
}

function waterSourcesToGeoJson(elements) {
  const sources = extractWaterSources(elements, { lang: 'de' });
  return {
    type: 'FeatureCollection',
    features: sources.map((src) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [src.lon, src.lat] },
      properties: {
        id: src.id,
        kind: src.kind,
        iconId: `ofm-ws-${WATER_ICON_KIND_SET.has(src.kind) ? src.kind : 'hydrant'}`,
        isNatural: src.kind === 'suction_point' || src.kind === 'water_tank' || src.kind === 'fire_water_pond',
        label: src.label
      }
    }))
  };
}

async function loadWaterSources(bounds, zoom, signal) {
  const roundedZoom = Math.round(zoom);
  await ensureEuropeReady(bounds, roundedZoom);
  signal.throwIfAborted();
  const result = await fetchPipelinePmtiles(bounds, 'pois', { zoom: roundedZoom, signal, standalone: true });
  signal.throwIfAborted();
  return waterSourcesToGeoJson(Array.isArray(result) ? result : result?.elements || []);
}

/** Wasserstellen für den gedruckten Ausschnitt (kann größer sein als der Bildschirm). */
async function loadPrintWaterSources(bounds, zoom, signal) {
  if (zoom < WATER_MIN_ZOOM) return null;
  try {
    return await loadWaterSources(bounds, zoom, signal);
  } catch (err) {
    // Außerhalb der Abdeckung gibt es auch am Bildschirm keine. Sonst (und immer bei Abbruch oder Zeitlimit) lieber das
    // Bildschirmbild als ein Blatt mit Lücken.
    if (signal.aborted || lastWaterSourcesGeoJson.features.length) throw err;
    return null;
  }
}

/** Druckkarte für das A4-Blatt: gleicher Stil, gleiche Ansicht, aber scharf und mit kräftigen Gebäuden. */
async function createSheetView(plan, { ratio, targetPx }) {
  if (!map || !mapReady) return null;
  const icons = await Promise.all([
    rasterizeIcons(Boolean(Config.layers[shownLayerKey]?.night)).catch(() => new Map()),
    rasterizeWaterSourceIcons()
  ]);
  const tickIcons = (cachedTickIcons ??= rasterizeDistanceTickIcons());
  return createPrintView({
    map,
    points: [...plan.route.points, ...plan.pumps, plan.to],
    ratio,
    targetPx,
    images: new Map([...icons.flatMap((m) => [...m]), ...tickIcons]),
    ways: waysControl?.source ? { source: waysControl.source, night: Boolean(Config.layers[shownLayerKey]?.night), addArchive } : null,
    loadWater: loadPrintWaterSources
  });
}

let appliedWaterRange = '';

function clearWaterSourcesOverlay() {
  lastWaterSourcesGeoJson = { type: 'FeatureCollection', features: [] };
  map?.getSource('relay-water-sources')?.setData(lastWaterSourcesGeoJson);
}

/** Passt die Mindest-Zoomstufe der Hydranten-Kreise sofort an den 3D-Kippwinkel an. */
function syncWaterLayerMinZoom(force = false) {
  if (!map || !map.getLayer('relay-water-circles')) return;
  const minZoom = Math.round(waterMinZoomForPitch(map.getPitch()) * 10) / 10;
  const maxZoom = map.getLayer('relay-water-icons') ? WATER_ICON_MIN_ZOOM : 24;
  const key = `${minZoom}:${maxZoom}`;
  if (!force && appliedWaterRange === key) return;
  appliedWaterRange = key;
  map.setLayerZoomRange('relay-water-circles', minZoom, maxZoom);
}

async function refreshWaterSourcesOverlay() {
  if (!map || !mapReady || !map.getSource('relay-water-sources')) return;
  // Laufenden Abruf immer zuerst abbrechen, sonst kann er nach dem Leeren veraltete Punkte zurückschreiben
  if (waterSourcesAbort) {
    waterSourcesAbort.abort();
    waterSourcesAbort = null;
  }
  const zoom = map.getZoom();
  const pitch = map.getPitch();
  syncWaterLayerMinZoom();
  if (zoom < waterMinZoomForPitch(pitch)) {
    clearWaterSourcesOverlay();
    return;
  }
  const controller = new AbortController();
  waterSourcesAbort = controller;
  try {
    const bounds = clampWaterBounds(map.getBounds(), map.getCenter(), zoom, pitch);
    const data = await loadWaterSources(bounds, zoom, controller.signal);
    if (controller.signal.aborted) return;
    lastWaterSourcesGeoJson = data;
    map.getSource('relay-water-sources')?.setData(lastWaterSourcesGeoJson);
  } catch {
    // Bei Ladefehler (z. B. außerhalb der Abdeckung) keine veralteten Punkte stehen lassen
    if (!controller.signal.aborted) clearWaterSourcesOverlay();
  }
}

function scheduleWaterSourcesRefresh() {
  clearTimeout(waterSourcesTimer);
  waterSourcesTimer = setTimeout(refreshWaterSourcesOverlay, 250);
}

function ensureWaterIconLayer() {
  if (!map || !map.getSource('relay-water-sources') || map.getLayer('relay-water-icons')) return;
  const beforeId = map.getLayer('hose-route-casing') ? 'hose-route-casing' : undefined;
  map.addLayer(
    {
      id: 'relay-water-icons',
      type: 'symbol',
      source: 'relay-water-sources',
      minzoom: WATER_ICON_MIN_ZOOM,
      layout: {
        'icon-image': ['get', 'iconId'],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 14.5, 0.72, 16, 0.92, 18, 1.05],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true
      }
    },
    beforeId
  );
  syncWaterLayerMinZoom(true);
}

function ensureRouteLayers() {
  if (!map) return;
  if (!map.getSource('relay-water-sources')) {
    map.addSource('relay-water-sources', {
      type: 'geojson',
      data: lastWaterSourcesGeoJson
    });
    map.addLayer({
      id: 'relay-water-circles',
      type: 'circle',
      source: 'relay-water-sources',
      minzoom: WATER_MIN_ZOOM,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, 2.2, 13.8, 3.8, 14.5, 5.5, 16, 7.5, 18, 9.5],
        'circle-color': ['case', ['get', 'isNatural'], '#2563eb', '#dc2626'],
        'circle-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0, 13.4, 0.9, 14, 1],
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 13, 0.6, 14.5, 1.3, 16, 1.8],
        'circle-stroke-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0, 13.4, 0.9, 14, 1]
      }
    });
    syncWaterLayerMinZoom(true);
  }

  if (map.getSource('hose-route')) return;
  map.addSource('hose-pump-range', {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] }
  });
  map.addLayer({
    id: 'hose-pump-range-line',
    type: 'line',
    source: 'hose-pump-range',
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': '#10b981', 'line-width': 15, 'line-opacity': 0.72 }
  });
  map.addSource('hose-route', {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] }
  });
  map.addLayer({
    id: 'hose-route-casing',
    type: 'line',
    source: 'hose-route',
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': '#ffffff', 'line-width': 9, 'line-opacity': 0.9 }
  });
  map.addLayer({
    id: 'hose-route-line',
    type: 'line',
    source: 'hose-route',
    filter: ['!=', ['get', 'segmentType'], 'direct'],
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': '#dc2626', 'line-width': 5 }
  });
  map.addLayer({
    id: 'hose-route-direct',
    type: 'line',
    source: 'hose-route',
    filter: ['==', ['get', 'segmentType'], 'direct'],
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': '#dc2626', 'line-width': 5, 'line-dasharray': [2.2, 1.8] }
  });
  // Dezente 100-m-Querstriche (5 B-Schläuche) entlang der roten Leitung
  map.addSource('hose-route-ticks', {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] }
  });
  try {
    cachedTickIcons ??= rasterizeDistanceTickIcons();
    for (const [id, img] of cachedTickIcons.entries()) {
      if (!map.hasImage(id)) map.addImage(id, img.data, { pixelRatio: img.pixelRatio });
    }
  } catch { /* Canvas-Fallback */ }
  const tickLayout = {
    'icon-image': ['get', 'iconId'],
    'icon-rotate': ['get', 'bearing'],
    'icon-rotation-alignment': 'map',
    'icon-pitch-alignment': 'map',
    'icon-allow-overlap': true,
    'icon-ignore-placement': true
  };
  map.addLayer({
    id: 'hose-route-ticks-major',
    type: 'symbol',
    source: 'hose-route-ticks',
    minzoom: 12,
    filter: ['==', ['get', 'isMajor'], true],
    layout: tickLayout
  });
  map.addLayer({
    id: 'hose-route-ticks-minor',
    type: 'symbol',
    source: 'hose-route-ticks',
    minzoom: 14,
    filter: ['!=', ['get', 'isMajor'], true],
    layout: tickLayout
  });
}

const TERRAIN_EXAGGERATION_STEPS = [
  { value: 1.0, label: '1×', hint: 'realistisch / Alpen' },
  { value: 1.5, label: '1,5×', hint: 'Mittelgebirge / Standard' },
  { value: 2.0, label: '2×', hint: 'Flachland / verstärkt' }
];
let terrain3dActive = false;
let terrainExaggerationIdx = 1; // Standard: 1,5× (Mittelgebirge)
let terrainToggleBtn = null;
let terrainFactorBtn = null;

function currentTerrainStep() {
  return TERRAIN_EXAGGERATION_STEPS[terrainExaggerationIdx] || TERRAIN_EXAGGERATION_STEPS[1];
}

function ensureTerrainSource() {
  if (!map || map.getSource('relay-terrain-dem')) return;
  map.addSource('relay-terrain-dem', {
    type: 'raster-dem',
    tiles: [DEFAULT_TERRARIUM_URL],
    tileSize: 256,
    encoding: 'terrarium',
    maxzoom: 12,
    attribution: ELEVATION_ATTRIBUTION.replace(/^\|\s*/, '')
  });
}

function applyTerrainState({ animate = false } = {}) {
  if (!map || !mapReady) return;
  const step = currentTerrainStep();
  if (terrainToggleBtn) {
    terrainToggleBtn.setAttribute('aria-pressed', String(terrain3dActive));
    terrainToggleBtn.classList.toggle('is-active', terrain3dActive);
    terrainToggleBtn.title = terrain3dActive ? '3D-Gelände ausschalten (2D-Ansicht)' : '3D-Gelände einschalten';
  }
  if (terrainFactorBtn) {
    terrainFactorBtn.hidden = !terrain3dActive;
    terrainFactorBtn.textContent = step.label;
    terrainFactorBtn.title = `3D-Überhöhung: ${step.label} (${step.hint}) – Klick zum Wechseln`;
    terrainFactorBtn.setAttribute('aria-label', `3D-Überhöhung ${step.label} (${step.hint}) wechseln`);
  }
  try {
    if (terrain3dActive) {
      ensureTerrainSource();
      map.setTerrain({ source: 'relay-terrain-dem', exaggeration: step.value });
      if (animate && map.getPitch() < 35) {
        map.easeTo({ pitch: 58, duration: 600 });
      }
    } else {
      map.setTerrain(null);
      if (map.getSource('relay-terrain-dem')) map.removeSource('relay-terrain-dem');
      if (animate && (map.getPitch() > 0 || map.getBearing() !== 0)) {
        map.easeTo({ pitch: 0, bearing: 0, duration: 500 });
      }
    }
  } catch {
    // WebGL-Fallback ohne Terrain-Support still abfangen
  }
}

function createTerrainToggleControl() {
  let container = null;
  return {
    onAdd() {
      container = document.createElement('div');
      container.className = 'maplibregl-ctrl maplibregl-ctrl-group';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'relay-3d-btn';
      btn.textContent = '3D';
      btn.setAttribute('aria-label', '3D-Gelände umschalten');
      btn.setAttribute('aria-pressed', String(terrain3dActive));
      btn.title = '3D-Gelände einschalten';
      btn.addEventListener('click', () => {
        terrain3dActive = !terrain3dActive;
        applyTerrainState({ animate: true });
      });
      terrainToggleBtn = btn;

      const step = currentTerrainStep();
      const factorBtn = document.createElement('button');
      factorBtn.type = 'button';
      factorBtn.className = 'relay-3d-factor-btn';
      factorBtn.textContent = step.label;
      factorBtn.hidden = !terrain3dActive;
      factorBtn.title = `3D-Überhöhung: ${step.label} (${step.hint}) – Klick zum Wechseln`;
      factorBtn.setAttribute('aria-label', `3D-Überhöhung ${step.label} (${step.hint}) wechseln`);
      factorBtn.addEventListener('click', () => {
        terrainExaggerationIdx = (terrainExaggerationIdx + 1) % TERRAIN_EXAGGERATION_STEPS.length;
        applyTerrainState({ animate: false });
      });
      terrainFactorBtn = factorBtn;

      container.append(btn, factorBtn);
      return container;
    },
    onRemove() {
      terrainToggleBtn = null;
      terrainFactorBtn = null;
      container?.remove();
      container = null;
    }
  };
}

async function initMap(initialLayerKey = 'ofm') {
  const protocol = new Protocol();
  pmtilesProtocol = protocol;
  maplibregl.setWorkerUrl(new URL(workerUrl, window.location.href).href);
  maplibregl.addProtocol('pmtiles', protocol.tile);

  currentLayerKey = isValidLayerKey(initialLayerKey) ? initialLayerKey : 'ofm';
  if (basemapSelect) basemapSelect.value = currentLayerKey;

  const { style, cartoVector, shownKey } = await buildStyleForLayer(currentLayerKey);
  shownLayerKey = shownKey;

  map = new maplibregl.Map({
    container: 'map',
    style,
    center: [ROLLHOFEN_CENTER.lon, ROLLHOFEN_CENTER.lat],
    zoom: 13.5,
    maxPitch: 75,
    canvasContextAttributes: { preserveDrawingBuffer: true }
  });

  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
  map.addControl(createTerrainToggleControl(), 'top-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');
  syncCartoLogo(cartoVector);

  waterHoverPopup = new maplibregl.Popup({
    closeButton: false,
    closeOnClick: false,
    offset: 14
  });

  waysControl = createWaysControl(map, {
    theme: () => {
      const cfg = Config.layers[shownLayerKey];
      return cfg?.vector !== true ? null : cfg.night ? 'night' : 'day';
    },
    addArchive
  });

  const restoreStyleOverlays = async () => {
    const gen = ++styleOverlayGen;
    waterHoverPopup?.remove();
    ensureRouteLayers();
    applyTerrainState({ animate: false });
    waysControl.sync();
    if (lastPlan && map.getSource('hose-route')) {
      map.getSource('hose-route').setData(buildRouteGeoJson(lastPlan));
    }
    if (lastPlan && map.getSource('hose-route-ticks')) {
      map.getSource('hose-route-ticks').setData(buildDistanceTicksGeoJson(lastPlan));
    }
    try {
      const icons = await rasterizeIcons(Boolean(Config.layers[shownLayerKey]?.night));
      if (gen !== styleOverlayGen || !map) return;
      for (const [id, img] of icons.entries()) {
        if (!map.hasImage(id)) map.addImage(id, img.data, { pixelRatio: img.pixelRatio });
      }
    } catch {
      // Basemap-Icons optional
    }
    try {
      const wsIcons = await rasterizeWaterSourceIcons();
      if (gen !== styleOverlayGen || !map) return;
      for (const [id, img] of wsIcons.entries()) {
        if (!map.hasImage(id)) map.addImage(id, img.data, { pixelRatio: img.pixelRatio });
      }
      ensureWaterIconLayer();
    } catch {
      // Fallback: relay-water-circles bleiben sichtbar
    }
  };

  map.on('load', () => {
    mapReady = true;
    restoreStyleOverlays();
    refreshWaterSourcesOverlay();
  });

  map.on('style.load', () => {
    if (mapReady) {
      restoreStyleOverlays();
      refreshWaterSourcesOverlay();
    }
  });

  map.on('pitch', () => {
    if (mapReady) syncWaterLayerMinZoom();
  });

  map.on('moveend', () => {
    if (mapReady) scheduleWaterSourcesRefresh();
  });

  const handleWaterHover = (e) => {
    if (!addingViaMode) map.getCanvas().style.cursor = 'pointer';
    const feat = e.features?.[0];
    if (!feat?.geometry?.coordinates || !waterHoverPopup) return;
    const label = feat.properties?.label || 'Wasserstelle';
    waterHoverPopup
      .setLngLat(feat.geometry.coordinates)
      .setText(`${label} · Klick = Start (P1)`)
      .addTo(map);
  };
  const handleWaterLeave = () => {
    map.getCanvas().style.cursor = addingViaMode ? 'crosshair' : '';
    waterHoverPopup?.remove();
  };
  for (const layerId of ['relay-water-icons', 'relay-water-circles']) {
    map.on('mouseenter', layerId, handleWaterHover);
    map.on('mousemove', layerId, handleWaterHover);
    map.on('mouseleave', layerId, handleWaterLeave);
  }

  for (const layerId of ['hose-route-line', 'hose-route-direct', 'hose-route-casing']) {
    map.on('mouseenter', layerId, () => {
      if (!editMode) return;
      map.getCanvas().style.cursor = addingViaMode ? 'crosshair' : 'copy';
    });
    map.on('mouseleave', layerId, () => {
      map.getCanvas().style.cursor = addingViaMode ? 'crosshair' : '';
    });
  }

  if (basemapSelect) {
    let styleGeneration = 0;
    basemapSelect.addEventListener('change', async () => {
      const nextKey = basemapSelect.value;
      if (!isValidLayerKey(nextKey) || nextKey === currentLayerKey) return;
      const gen = ++styleGeneration;
      currentLayerKey = nextKey;
      const { style: nextStyle, cartoVector, shownKey } = await buildStyleForLayer(nextKey);
      if (gen !== styleGeneration) return;
      shownLayerKey = shownKey;
      map.setStyle(nextStyle);
      syncCartoLogo(cartoVector);
    });
  }

  map.on('click', async (e) => {
    // Klick direkt auf einen bestehenden Marker oder ein Popup nicht als neuen Kartenpunkt werten
    if (e.originalEvent?.target?.closest?.('.maplibregl-marker, .maplibregl-popup')) return;
    waterHoverPopup?.remove();

    // 1. Aktiver Stützpunkt-Modus: beliebigen Kartenpunkt als ziehbaren Zwischenpunkt einfügen
    if (addingViaMode && selectedFrom && selectedTo) {
      const pt = { lat: e.lngLat.lat, lon: e.lngLat.lng };
      const routedPts = lastPlan?.route?.mode === 'custom' || lastPlan?.route?.mode === 'direct' ? null : lastPlan?.route?.points;
      const idx = findViaInsertIndex(pt, selectedFrom, viaPoints, selectedTo, routedPts);
      viaPoints.splice(idx, 0, pt);
      syncViaUi();
      runPlan({ fitBounds: false });
      return;
    }

    // 2. Klick direkt auf die rote Schlauchlinie fügt im Bearbeitungsmodus dort einen ziehbaren Stützpunkt ein
    const routeLayers = ['hose-route-line', 'hose-route-direct', 'hose-route-casing'].filter((id) => map.getLayer(id));
    if (editMode && lastPlan && selectedFrom && selectedTo && routeLayers.length) {
      const routeHits = map.queryRenderedFeatures(e.point, { layers: routeLayers });
      if (routeHits.length) {
        const pt = { lat: e.lngLat.lat, lon: e.lngLat.lng };
        const routedPts = lastPlan.route?.mode === 'custom' || lastPlan.route?.mode === 'direct' ? null : lastPlan.route?.points;
        const idx = findViaInsertIndex(pt, selectedFrom, viaPoints, selectedTo, routedPts);
        viaPoints.splice(idx, 0, pt);
        syncViaUi();
        runPlan({ fitBounds: false });
        return;
      }
    }

    // 3. Klick auf einen eingeblendeten Hydranten / eine Wasserstelle setzt diesen direkt als Startpunkt (P1)
    const waterLayers = ['relay-water-icons', 'relay-water-circles'].filter((id) => map.getLayer(id));
    if (waterLayers.length) {
      const waterHits = map.queryRenderedFeatures(e.point, { layers: waterLayers });
      if (waterHits.length) {
        const hit = waterHits[0];
        const [lon, lat] = hit.geometry.coordinates;
        const label = hit.properties?.label || `Wasserstelle (${lat.toFixed(5)}, ${lon.toFixed(5)})`;
        ++planGeneration;
        selectedFrom = { lat, lon, label };
        viaPoints = [];
        addingViaMode = false;
        fromInput.value = label;
        syncViaUi();
        if (selectedTo) {
          runPlan();
        } else {
          lastPlan = null;
          resultPanel.hidden = true;
          drawSelectionMarkers();
          setStatus(`Start (P1) auf ${label} gesetzt. Jetzt Ziel auf der Karte anklicken oder Adresse eingeben.`);
        }
        return;
      }
    }

    const gen = ++planGeneration;
    const { lat, lng } = e.lngLat;
    const tempLabel = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    if (!selectedFrom || (selectedFrom && selectedTo)) {
      selectedFrom = { lat, lon: lng, label: tempLabel };
      selectedTo = null;
      viaPoints = [];
      addingViaMode = false;
      lastPlan = null;
      fromInput.value = tempLabel;
      toInput.value = '';
      resultPanel.hidden = true;
      drawSelectionMarkers();
      setStatus('Start gesetzt. Jetzt Ziel auf der Karte anklicken oder Adresse eingeben.');
      const resolved = await reverseGeocodePlace(lat, lng);
      if (gen !== planGeneration) return;
      selectedFrom.label = resolved;
      fromInput.value = resolved;
      drawSelectionMarkers();
    } else {
      // Ziel sofort synchron setzen und anzeigen, damit der 2. Klick unmittelbar sichtbar reagiert
      selectedTo = { lat, lon: lng, label: tempLabel };
      toInput.value = tempLabel;
      drawSelectionMarkers();
      setStatus('Ziel gesetzt – ermittle Ortsnamen und berechne Schlauchleitung …');
      const resolved = await reverseGeocodePlace(lat, lng);
      if (gen !== planGeneration) return;
      selectedTo.label = resolved;
      toInput.value = resolved;
      drawSelectionMarkers();
      runPlan();
    }
  });
}

async function resolvePoint(inputValue, cachedPoint, fallbackLabel) {
  const trimmed = inputValue.trim();
  if (cachedPoint && trimmed === cachedPoint.label) return cachedPoint;
  if (!trimmed) return null;

  const coordMatch = trimmed.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (coordMatch) {
    const lat = Number(coordMatch[1]);
    const lon = Number(coordMatch[2]);
    return { lat, lon, label: `${fallbackLabel} (${lat.toFixed(5)}, ${lon.toFixed(5)})` };
  }

  const hits = await geocodePlace(trimmed, { bias: ROLLHOFEN_CENTER, limit: 1 });
  if (!hits.length) throw new Error(`Ort nicht gefunden: „${trimmed}“`);
  return hits[0];
}

function renderElevationSvg(plan) {
  const profile = plan.profile;
  const w = 360;
  const h = 130;
  const padL = 36;
  const padR = 12;
  const padT = 16;
  const padB = 22;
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
    dot.setAttribute('r', '4');
    dot.setAttribute('fill', pump.role === 'source' ? '#2563eb' : '#dc2626');
    svg.appendChild(dot);

    const lbl = document.createElementNS(ns, 'text');
    lbl.setAttribute('x', px.toFixed(1));
    lbl.setAttribute('y', '12');
    lbl.setAttribute('text-anchor', 'middle');
    lbl.setAttribute('font-size', '9');
    lbl.setAttribute('font-weight', '700');
    lbl.setAttribute('fill', '#0f172a');
    lbl.textContent = pump.label;
    svg.appendChild(lbl);
  }

  const labels = [
    { x: 4, y: padT + 6, text: `${maxE} m` },
    { x: 4, y: h - padB, text: `${minE} m` },
    { x: padL, y: h - 5, text: '0 m' },
    { x: w - padR, y: h - 5, text: `${plan.stats.totalDistanceM} m`, anchor: 'end' }
  ];
  for (const l of labels) {
    const t = document.createElementNS(ns, 'text');
    t.setAttribute('x', String(l.x));
    t.setAttribute('y', String(l.y));
    t.setAttribute('font-size', '9');
    t.setAttribute('fill', '#475569');
    if (l.anchor) t.setAttribute('text-anchor', l.anchor);
    t.textContent = l.text;
    svg.appendChild(t);
  }

  elevationChart.replaceChildren(svg);
}

function renderResult(plan, { fitBounds = true } = {}) {
  clearMapOverlays();
  ensureRouteLayers();

  const coords = plan.route.points.map((p) => [p.lon, p.lat]);
  map.getSource('hose-route').setData(buildRouteGeoJson(plan));
  map.getSource('hose-route-ticks')?.setData(buildDistanceTicksGeoJson(plan));
  if (editMode) {
    showAllPumpRanges(plan);
  } else {
    clearPumpRangeHighlight();
  }

  // Pumpen-Marker (P1 frei ziehbar, Verstärkerpumpen P2..Pn im zulässigen Bereich entlang der Leitung ziehbar)
  for (let i = 0; i < plan.pumps.length; i++) {
    const p = plan.pumps[i];
    if (p.role === 'source') {
      const popup = `${p.label}: ${plan.from.label} (${p.elevationM} m ü. NN, ${p.outletBar} bar) – zum Verschieben ziehen`;
      addMarker(p, p.label, 'source', popup, 'from');
    } else {
      addBoosterMarker(plan, p, i + 1);
    }
  }

  // Ziehbare Stützpunkte (1, 2, …)
  viaPoints.forEach((pt, idx) => addViaMarker(pt, idx));

  // Hindernis-Marker (Bahnübergang, Hauptstraße, Furt, Schranke)
  for (const obs of plan.obstacles || []) {
    if (!Number.isFinite(obs.lat) || !Number.isFinite(obs.lon)) continue;
    addMarker(obs, '!', obs.severity === 'critical' ? 'obstacle-critical' : 'obstacle-warning', obs.message);
  }

  // Ziel-Marker (ziehbar)
  addMarker(
    plan.to,
    'Z',
    'target',
    `Ziel: ${plan.to.label} (${plan.stats.endElevationM} m ü. NN · Zieldruck ca. ${plan.stats.endPressureBar} bar) – zum Verschieben ziehen`,
    'to'
  );

  syncViaUi();

  // Ausschnitt sauber einpassen (nicht bei Stützpunkt-/Marker-Feinjustierung)
  if (fitBounds) {
    const bounds = coords.reduce((b, c) => b.extend(c), new maplibregl.LngLatBounds(coords[0], coords[0]));
    map.fitBounds(bounds, { padding: 60, duration: 400 });
  }

  // KPI-Karten
  const s = plan.stats;
  const sign = s.netElevationChangeM > 0 ? '+' : '';
  const routeLabel =
    plan.route.mode === 'direct'
      ? 'Luftlinie'
      : plan.route.mode === 'custom'
        ? 'Eigene Strecke'
        : plan.route.mode === 'sw'
          ? 'Schlauchwagen'
          : 'Feld- & Waldwege';
  const kpis = [
    { label: 'Strecke', value: `${s.totalDistanceM} m`, sub: `${routeLabel} · ${plan.direction.compassDe}` },
    { label: 'Höhenprofil', value: `${sign}${s.netElevationChangeM} Hm`, sub: `Anstieg ${s.totalAscentM} m · max. ${s.maxElevationM} m` },
    { label: 'B-Schläuche (20 m)', value: `${s.hosesWithReserve} Stk.`, sub: `exakt ${s.hosesExact} (+10 % Reserve)` },
    { label: 'Pumpen', value: `${s.pumpCount} gesamt`, sub: `1× Entnahme + ${s.boosterCount}× Verstärker · Ziel ${s.endPressureBar} bar` }
  ];

  kpiGrid.replaceChildren(
    ...kpis.map((k) => {
      const box = document.createElement('div');
      box.className = 'kpi';
      const lbl = document.createElement('div');
      lbl.className = 'kpi-label';
      lbl.textContent = k.label;
      const val = document.createElement('div');
      val.className = 'kpi-value';
      val.textContent = k.value;
      const sub = document.createElement('div');
      sub.className = 'kpi-sub';
      sub.textContent = k.sub;
      box.append(lbl, val, sub);
      return box;
    })
  );

  const renderWarnings = (p) => {
    if (p.warnings.length) {
      warningsList.hidden = false;
      warningsList.classList.toggle('has-critical', p.warnings.some((w) => w.severity === 'critical'));
      warningsList.replaceChildren(
        ...p.warnings.map((w) => {
          const li = document.createElement('li');
          if (w.severity === 'critical') li.className = 'is-critical';
          li.textContent = w.message;
          return li;
        })
      );
    } else {
      warningsList.hidden = true;
      warningsList.classList.remove('has-critical');
      warningsList.replaceChildren();
    }
  };

  // Warnungen
  renderWarnings(plan);

  // Vektorkarten-Schnittprüfung (z. B. Bahnstrecke im Ziel-Snapping-Anschlussstück oder bei Luftlinie)
  const genAtRender = planGeneration;
  const runVectorObstacleCheck = () => {
    if (genAtRender !== planGeneration || lastPlan !== plan) return;
    const extra = detectVectorObstaclesFromMap(map, plan);
    const added = mergeObstaclesIntoPlan(plan, extra);
    if (!added.length) return;
    for (const obs of added) {
      if (!Number.isFinite(obs.lat) || !Number.isFinite(obs.lon)) continue;
      addMarker(obs, '!', obs.severity === 'critical' ? 'obstacle-critical' : 'obstacle-warning', obs.message);
    }
    renderWarnings(plan);
  };
  runVectorObstacleCheck();
  map.once('idle', runVectorObstacleCheck);

  // Pumpenliste
  pumpsList.replaceChildren(
    ...plan.pumps.map((p) => {
      const li = document.createElement('li');
      const strong = document.createElement('strong');
      strong.textContent = `${p.label} `;
      const rangeSuffix =
        p.role === 'booster' && Number.isFinite(p.minDistanceM) && Number.isFinite(p.maxDistanceM) && p.maxDistanceM > p.minDistanceM
          ? ` · verschiebbar ${p.minDistanceM}–${p.maxDistanceM} m`
          : '';
      const rest = document.createTextNode(
        p.role === 'source'
          ? `Start (0 m · ${p.elevationM} m ü. NN): ${plan.from.label}`
          : `bei ${p.distanceM} m (${p.hosesFromStart} B-Schläuche · ${p.elevationM} m ü. NN · Eingang ${p.inletBar} bar${rangeSuffix})`
      );
      li.append(strong, rest);
      if (p.pinned) {
        const badge = document.createElement('span');
        badge.className = 'pump-pinned-badge';
        badge.textContent = 'manuell';
        li.append(' ', badge);
      }
      return li;
    })
  );

  renderElevationSvg(plan);
  disclaimerText.textContent = plan.disclaimer;
  resultPanel.hidden = false;
}

/** Sagt, auf welchen Dienst gerade gewartet wird. */
const PROGRESS_TEXTS = {
  route: 'Suche Weg (BRouter) …',
  route_fallback: 'BRouter antwortet nicht – suche Weg über OSRM …',
  elevation: 'Lade Höhendaten …'
};

async function runPlan({ fitBounds = true } = {}) {
  const gen = ++planGeneration;
  pinnedBoosterIndices = {};
  calcBtn.disabled = true;
  setStatus('Berechne Route, Höhenprofil und Hydraulik …');
  try {
    const fromPt = await resolvePoint(fromInput.value, selectedFrom, 'Start');
    if (gen !== planGeneration) return;
    const toPt = await resolvePoint(toInput.value, selectedTo, 'Ziel');
    if (gen !== planGeneration) return;
    if (!fromPt || !toPt) {
      throw new Error('Bitte Start und Ziel eingeben oder zwei Punkte auf der Karte anklicken.');
    }
    if (fromPt !== selectedFrom || toPt !== selectedTo) {
      viaPoints = [];
      addingViaMode = false;
    }
    selectedFrom = fromPt;
    selectedTo = toPt;
    fromInput.value = selectedFrom.label;
    toInput.value = selectedTo.label;

    const plan = await planWaterSupply({
      from: selectedFrom,
      to: selectedTo,
      viaPoints,
      flowLpm: Number(flowSelect.value),
      lines: relayLines,
      routeMode: modeSelect.value,
      pumpOutBar: Number(pressureSelect.value),
      onProgress: (step) => {
        if (gen === planGeneration && PROGRESS_TEXTS[step]) setStatus(PROGRESS_TEXTS[step]);
      }
    });
    if (gen !== planGeneration) return;

    lastPlan = plan;
    renderResult(plan, { fitBounds });
    setStatus(`Fertig (${plan.route.source} · ${plan.elevation.source}, ${plan.elevation.tilesLoaded} Kachel(n)).`);
  } catch (err) {
    if (gen !== planGeneration) return;
    setStatus(err.message || String(err), true);
  } finally {
    if (gen === planGeneration) calcBtn.disabled = false;
  }
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  runPlan();
});

modeSelect.addEventListener('change', () => {
  if (modeSelect.value === 'custom' && selectedFrom && selectedTo) {
    editMode = true;
  }
  syncViaUi();
  if (selectedFrom && selectedTo) {
    runPlan({ fitBounds: false });
  }
});

editModeBtn?.addEventListener('click', () => {
  setEditMode(!editMode);
});

editModeDoneBtn?.addEventListener('click', () => {
  setEditMode(false);
});

snapRoadsBtn?.addEventListener('click', () => {
  if (!selectedFrom || !selectedTo) return;
  for (const vp of viaPoints) {
    delete vp.routedAfter;
    delete vp.directAfter;
  }
  modeSelect.value = 'tracks';
  syncViaUi();
  runPlan({ fitBounds: false });
  setStatus('Freihand-Strecke über alle Stützpunkte auf Straßen & Wege eingerastet.');
});

addViaBtn?.addEventListener('click', () => {
  if (!selectedFrom || !selectedTo) return;
  addingViaMode = !addingViaMode;
  syncViaUi();
  if (addingViaMode) {
    setStatus('Stützpunkt-Modus aktiv: Klicke auf die Karte (z. B. Unterführung/Brücke), um Zwischenpunkte zu setzen.');
  } else {
    setStatus('Stützpunkt-Modus beendet.');
  }
});

clearViaBtn?.addEventListener('click', () => {
  viaPoints = [];
  addingViaMode = false;
  syncViaUi();
  if (selectedFrom && selectedTo) runPlan({ fitBounds: false });
  else drawSelectionMarkers();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (addingViaMode) {
      addingViaMode = false;
      syncViaUi();
      setStatus('Stützpunkt-Modus beendet.');
    } else if (editMode) {
      setEditMode(false);
    }
  }
});

resetBtn.addEventListener('click', () => {
  planGeneration++;
  selectedFrom = null;
  selectedTo = null;
  viaPoints = [];
  pinnedBoosterIndices = {};
  editMode = false;
  addingViaMode = false;
  lastPlan = null;
  calcBtn.disabled = false;
  fromInput.value = '';
  toInput.value = '';
  resultPanel.hidden = true;
  clearMapOverlays();
  syncViaUi();
  setStatus('Zurückgesetzt. Wähle ein Beispiel oder klicke Start & Ziel auf der Karte.');
});

function buildPrintableHtmlSheet(plan, mapDataUrl, mapMeta = {}) {
  const s = plan.stats;
  const a = plan.assumptions;
  const lineLabel = s.lines === 1 ? 'Einfach-B (75 mm)' : s.lines === 2 ? 'Doppel-B (2× 75 mm)' : `${s.lines}× B`;
  const routeLabel =
    plan.route.mode === 'direct'
      ? 'Luftlinie'
      : plan.route.mode === 'custom'
        ? 'Eigene Strecke'
        : plan.route.mode === 'sw'
          ? 'Schlauchwagen-Wege'
          : 'Feld- & Waldwege';
  const now = new Date();
  const dateStr = now.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const timeStr = now.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const sign = s.netElevationChangeM > 0 ? '+' : '';

  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  };
  const ofmLink = (lat, lon) => {
    const link = document.createElement('a');
    link.href = `https://openfiremap.org/#18/${lat.toFixed(5)}/${lon.toFixed(5)}`;
    link.textContent = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
    return link;
  };

  // Kopfzeile
  const head = el('div', 'ps-head');
  const toprow = el('div', 'ps-toprow');
  toprow.append(
    el('span', '', 'OPENFIREMAP.ORG · WASSERFÖRDERUNG ÜBER LANGE WEGSTRECKE'),
    el('span', 'ps-date', `Erstellt: ${dateStr}, ${timeStr} Uhr`)
  );
  head.append(
    toprow,
    el('div', 'ps-title', `${plan.from.label} → ${plan.to.label}`),
    el('div', 'ps-meta', `Leitung: ${lineLabel} | Förderstrom: ${s.flowLpm} l/min (${s.flowPerLineLpm} l/min je Leitung) | Pumpen: ${a.pumpOutBar} bar | Route: ${routeLabel}`)
  );

  // Karte
  const img = el('img', 'ps-map');
  img.src = mapDataUrl;
  img.alt = 'OpenFireMap Kartenausschnitt der Schlauchleitung';

  // Zweizeilige Einsatz-Legende mit Entnahme-Typ, Maßstabsbalken und Nordpfeil
  const legend = el('div', 'ps-legend');
  const legendLeft = el('div', 'ps-legend-left');
  const row1 = el('div', 'ps-legend-row');
  const row2 = el('div', 'ps-legend-row');
  const addLegendDot = (parent, cls, badge, label, bold = false) => {
    const item = el('span', bold ? 'ps-legend-item is-strong' : 'ps-legend-item');
    item.append(el('span', `ps-legend-dot ${cls}`, badge), document.createTextNode(` ${label}`));
    parent.append(item);
  };
  const rawFrom = String(plan.from?.label || 'Entnahme').trim();
  const fromShort = rawFrom.length > 46 ? `${rawFrom.slice(0, 45)}…` : rawFrom;
  addLegendDot(row1, 'is-source', 'P1', `Entnahme: ${fromShort}`, true);
  addLegendDot(row1, 'is-booster', 'P2', 'Verstärker');
  addLegendDot(row1, 'is-target', 'Z', 'Ziel');

  const lineItem = el('span', 'ps-legend-item');
  lineItem.append(el('span', 'ps-legend-line'), document.createTextNode(' Schlauchleitung (Querstrich = 100 m / 5 B)'));
  row2.append(lineItem);
  const hasDirect = (plan.route?.segments || []).some((seg) => seg.type === 'direct') || plan.route?.mode === 'direct';
  if (hasDirect) {
    const dirItem = el('span', 'ps-legend-item');
    dirItem.append(el('span', 'ps-legend-line is-direct'), document.createTextNode(' Querfeldein'));
    row2.append(dirItem);
  }
  if ((plan.obstacles || []).length) {
    addLegendDot(row2, 'is-obstacle', '!', 'Hindernis');
  }
  legendLeft.append(row1, row2);
  legend.append(legendLeft);

  const legendRight = el('div', 'ps-legend-right');
  const sb = pickScaleBar(mapMeta?.metersPerPx, 118);
  if (sb) {
    const scaleBox = el('div', 'ps-scale');
    const labels = el('div', 'ps-scale-labels');
    labels.append(el('span', '', '0'), el('span', '', sb.halfLabel), el('span', '', sb.label));
    const bar = el('div', 'ps-scale-bar');
    // 1136 Canvas-px entsprechen ~190 mm Druckbreite → exakte physikalische Breite ohne Verzerrung
    const mmW = (sb.widthPx / 1136) * 190;
    bar.style.width = `${mmW.toFixed(1)}mm`;
    labels.style.width = `${mmW.toFixed(1)}mm`;
    scaleBox.append(labels, bar, el('div', 'ps-scale-cap', 'Maßstab'));
    legendRight.append(scaleBox);
  }
  const north = el('div', 'ps-north');
  const arrow = el('span', 'ps-north-arrow', '▲');
  const bearingDeg = Number(mapMeta?.bearingDeg) || 0;
  if (bearingDeg) arrow.style.transform = `rotate(${-bearingDeg}deg)`;
  north.append(el('span', 'ps-north-n', 'N'), arrow);
  legendRight.append(north);
  legend.append(legendRight);

  // KPIs
  const kpisWrap = el('div', 'ps-kpis');
  for (const [l, v, sub] of [
    ['Streckenlänge', `${s.totalDistanceM} m`, `Richtung ${plan.direction.compassDe} (${plan.direction.bearingDeg}°)`],
    ['Höhendifferenz', `${sign}${s.netElevationChangeM} Hm`, `Anstieg ${s.totalAscentM} m · Gipfel ${s.maxElevationM} m`],
    ['B-Schläuche (20 m)', `${s.hosesWithReserve} Stk.`, `exakt ${s.hosesExact} (+${Math.round(a.reserveFactor * 100)} % Res.)`],
    ['Pumpenbedarf', `${s.pumpCount} Pumpen`, `1× Entn. + ${s.boosterCount}× Verst. · Ziel ${s.endPressureBar} bar`]
  ]) {
    const box = el('div', 'ps-kpi');
    box.append(el('div', 'ps-kpi-l', l), el('div', 'ps-kpi-v', v), el('div', 'ps-kpi-s', sub));
    kpisWrap.append(box);
  }

  // Höhenprofil (SVG aus UI klonen)
  const chartBox = el('div', 'ps-chart');
  const svgClone = elevationChart.querySelector('svg')?.cloneNode(true);
  if (svgClone) chartBox.append(svgClone);

  // Pumpen-Tabelle mit klickbaren OpenFireMap-GPS-Links
  const table = el('table', 'ps-table');
  const thead = document.createElement('thead');
  const htr = document.createElement('tr');
  for (const h of ['Punkt', 'Strecke', 'B-Schläuche (Abschn. / ges.)', 'Höhe', 'Druck', 'GPS (OpenFireMap-Link)', 'Funktion']) {
    htr.append(el('th', '', h));
  }
  thead.append(htr);
  table.append(thead);

  const tbody = document.createElement('tbody');
  for (const p of plan.pumps) {
    const tr = document.createElement('tr');
    const tdP = el('td', '', p.label);
    tdP.style.fontWeight = '700';
    tdP.style.color = p.role === 'source' ? '#1d4ed8' : '#b91c1c';
    const tdGps = document.createElement('td');
    tdGps.append(ofmLink(p.lat, p.lon));
    tr.append(
      tdP,
      el('td', '', `${p.distanceM} m`),
      el('td', '', p.role === 'source' ? '–' : `${p.hosesFromPrevious} Stk. (${p.hosesFromStart} ges.)`),
      el('td', '', `${p.elevationM} m`),
      el('td', '', p.role === 'source' ? `– → ${p.outletBar} bar` : `${p.inletBar} → ${p.outletBar} bar`),
      tdGps,
      el('td', '', p.role === 'source' ? 'Wasserentnahme' : p.reason)
    );
    tbody.append(tr);
  }

  // Ziel-Zeile
  const lastPump = plan.pumps[plan.pumps.length - 1];
  const lastSegHoses = Math.ceil(Math.max(0, s.totalDistanceM - lastPump.distanceM) / a.hoseLengthM) * s.lines;
  const zTr = document.createElement('tr');
  const zTd = el('td', '', 'Z');
  zTd.style.fontWeight = '700';
  zTd.style.color = '#15803d';
  const zGps = document.createElement('td');
  zGps.append(ofmLink(plan.to.lat, plan.to.lon));
  zTr.append(
    zTd,
    el('td', '', `${s.totalDistanceM} m`),
    el('td', '', `${lastSegHoses} Stk. (${s.hosesExact} ges.)`),
    el('td', '', `${s.endElevationM} m`),
    el('td', '', `≈ ${s.endPressureBar} bar`),
    zGps,
    el('td', '', 'Ziel / Verteiler')
  );
  tbody.append(zTr);
  table.append(tbody);

  // Rechengrundlage
  const formula = el('div', 'ps-formula');
  formula.append(
    el('strong', '', 'Rechengrundlage (Feuerwehr-Hydraulik / FwDV-Richtwerte):'),
    el('code', '', `• Reibungsverlust B-75: Δp_R = 0,01875 · (Q/100)² bar/100 m → aktuell ${s.frictionPer100mBar} bar/100 m bei ${s.flowPerLineLpm} l/min`),
    el('code', '', '• Geodätische Höhe (alle 20 m): Δp_geo = 0,1 bar/m · Δh (1 bar je 10 m Steigung/Gefälle, inkl. Kuppen & Täler)'),
    el('code', '', `• Betriebsgrenzen: Ausgang ${a.pumpOutBar} bar | Mindesteingang ${a.minInletBar} bar | Zieldruck ≥ ${a.targetEndBar} bar | Warnung > ${a.maxPressureBar} bar`)
  );

  // Fußzeile (Lizenzen + Disclaimer, kein doppelter Zeitstempel)
  const foot = el('div', 'ps-foot');
  foot.append(
    el('div', '', `Daten & Lizenzen: Kartendaten © OpenStreetMap-Mitwirkende (ODbL 1.0) · Routing: ${plan.route.source} · Höhen: ${plan.elevation.source} (Open Data${/^Terrarium/i.test(plan.elevation.source || '') ? `: ${elevationCredit()}` : ''})`),
    el('div', '', plan.disclaimer)
  );

  printSheet.replaceChildren(
    head,
    img,
    legend,
    kpisWrap,
    el('div', 'ps-h2', 'Höhenprofil & Pumpenpunkte'),
    chartBox,
    el('div', 'ps-h2', `Pumpenstandorte & GPS-Links (Zieldruck ca. ${s.endPressureBar} bar)`),
    table,
    formula,
    foot
  );
}

window.addEventListener('beforeprint', () => {
  if (!lastPlan || printSheet.childElementCount > 0) return;
  try {
    const srcCanvas = map?.getCanvas?.();
    const fallbackUrl = srcCanvas ? srcCanvas.toDataURL('image/png') : '';
    buildPrintableHtmlSheet(lastPlan, fallbackUrl);
  } catch {
    // Fallback ignoriert
  }
});

let exportBusy = false;

// „Bild teilen“ nur anzeigen, wenn der Browser Web Share unterstützt
if (exportShareBtn && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
  exportShareBtn.hidden = false;
}

// „← Zurück zur Hauptkarte“ übernimmt aktuelle Kartenposition und Ebene als Permalink-Fragment
function updateBackToMapLink() {
  if (!backToMapLink || !map || !mapReady) return;
  const c = map.getCenter();
  if (!c || !Number.isFinite(c.lat) || !Number.isFinite(c.lng)) return;
  // MapLibre-Zoom + 1 = App-Zoom-Konvention der Hauptkarte
  const appZoom = Math.max(4, Math.min(19, Math.round(map.getZoom() + 1)));
  const layer = currentLayerKey || 'ofm';
  backToMapLink.href = `/#${appZoom}/${c.lat.toFixed(5)}/${c.lng.toFixed(5)}/${encodeURIComponent(layer)}`;
}
backToMapLink?.addEventListener('pointerdown', updateBackToMapLink);
backToMapLink?.addEventListener('focus', updateBackToMapLink);

/** Sperrt alle Export-Knöpfe im Bearbeitungsmodus (grüne Hilfslinien) sowie während ein Export läuft. */
function syncExportButtons() {
  const blocked = exportBusy || editMode;
  const tip = editMode ? 'Zum Exportieren zuerst „Bearbeiten beenden“ klicken.' : '';
  for (const btn of [exportPngBtn, exportShareBtn, exportPdfBtn]) {
    if (!btn) continue;
    btn.disabled = blocked;
    btn.title = tip;
  }
}

/** Sperrt alle Export-Knöpfe, solange einer arbeitet: sonst entstünden zwei Druckkarten (WebGL) zugleich. */
function lockExportButtons(activeBtn, busyText) {
  const origText = activeBtn.textContent;
  exportBusy = true;
  syncExportButtons();
  activeBtn.textContent = busyText;
  return () => {
    exportBusy = false;
    activeBtn.textContent = origText;
    syncExportButtons();
  };
}

function buildPngFilename(plan) {
  const slug = `${plan.from.label}-${plan.to.label}`
    .toLowerCase()
    .replace(/[^a-z0-9äöüß]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
  return `schlauchleitung-${slug || 'plan'}.png`;
}

function triggerPngDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

exportPdfBtn.addEventListener('click', async () => {
  if (!lastPlan || editMode) return;
  const plan = lastPlan;
  const unlock = lockExportButtons(exportPdfBtn, 'Drucke …');
  try {
    let mapMeta = {};
    const mapDataUrl = await renderMapImageDataUrl(plan, {
      map,
      cartoLogo: cartoVectorActive,
      liveAttribution: shownAttributionText(),
      createView: (o) => createSheetView(plan, o),
      onMeta: (m) => { mapMeta = m; }
    });
    buildPrintableHtmlSheet(plan, mapDataUrl, mapMeta);
    await new Promise((r) => setTimeout(r, 80));
    window.print();
  } catch (err) {
    setStatus(`Druckvorbereitung fehlgeschlagen: ${err.message || err}`, true);
  } finally {
    unlock();
  }
});

exportPngBtn.addEventListener('click', async () => {
  if (!lastPlan || editMode) return;
  const plan = lastPlan;
  const unlock = lockExportButtons(exportPngBtn, 'Speichere …');
  try {
    // createView zeichnet die Karte für den Druck neu; map dient als Rückfall (Bildschirmbild)
    const blob = await renderPlanToA4PngBlob(plan, {
      map, cartoLogo: cartoVectorActive, liveAttribution: shownAttributionText(), createView: (o) => createSheetView(plan, o)
    });
    const filename = buildPngFilename(plan);
    triggerPngDownload(blob, filename);
    setStatus(`DIN-A4-Bild gespeichert (${filename}).`);
  } catch (err) {
    setStatus(`Export fehlgeschlagen: ${err.message || err}`, true);
  } finally {
    unlock();
  }
});

exportShareBtn?.addEventListener('click', async () => {
  if (!lastPlan || editMode) return;
  const plan = lastPlan;
  const unlock = lockExportButtons(exportShareBtn, 'Teile …');
  try {
    const blob = await renderPlanToA4PngBlob(plan, {
      map, cartoLogo: cartoVectorActive, liveAttribution: shownAttributionText(), createView: (o) => createSheetView(plan, o)
    });
    const filename = buildPngFilename(plan);
    const file = new File([blob], filename, { type: 'image/png' });
    let shared = false;
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ title: `Schlauchleitungsplan: ${plan.from.label} → ${plan.to.label}`, files: [file] });
        shared = true;
      } catch (shareErr) {
        if (shareErr?.name === 'AbortError') throw shareErr;
        // Dauerte das Zeichnen länger als die Klick-Freigabe des Browsers (NotAllowedError): stattdessen herunterladen
      }
    }
    if (!shared) triggerPngDownload(blob, filename);
    setStatus(shared ? `DIN-A4-Bild geteilt (${filename}).` : `DIN-A4-Bild gespeichert (${filename}).`);
  } catch (err) {
    if (err?.name !== 'AbortError') {
      setStatus(`Teilen fehlgeschlagen: ${err.message || err}`, true);
    }
  } finally {
    unlock();
  }
});

for (const btn of document.querySelectorAll('[data-preset]')) {
  btn.addEventListener('click', () => {
    const preset = PRESETS[btn.dataset.preset];
    if (!preset) return;
    selectedFrom = { ...preset.from };
    selectedTo = { ...preset.to };
    viaPoints = [];
    addingViaMode = false;
    fromInput.value = selectedFrom.label;
    toInput.value = selectedTo.label;
    syncViaUi();
    runPlan();
  });
}

function parseCoordParam(raw) {
  if (!raw) return null;
  const match = String(raw).trim().match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lon = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return null;
  }
  return { lat, lon };
}

function setSelectIfValid(selectEl, value) {
  if (!selectEl || !value) return;
  for (const opt of selectEl.options) {
    if (opt.value === value) {
      selectEl.value = value;
      return;
    }
  }
}

function readRelayParams() {
  // Bevorzugt URL-Fragment (#..., verlässt nie den Browser), mit Fallback auf Query-String (?...)
  const hashRaw = window.location.hash ? window.location.hash.slice(1) : '';
  if (hashRaw && hashRaw.includes('=')) {
    return new URLSearchParams(hashRaw);
  }
  return new URLSearchParams(window.location.search);
}

function applyUrlParams() {
  const params = readRelayParams();
  setSelectIfValid(flowSelect, params.get('flow'));
  if (params.get('lines') === '2') relayLines = 2;
  setSelectIfValid(modeSelect, params.get('route'));
  setSelectIfValid(pressureSelect, params.get('pressure'));

  const fromCoords = parseCoordParam(params.get('from'));
  const toCoords = parseCoordParam(params.get('to'));
  const toQuery = (params.get('toQuery') || '').trim();

  if (fromCoords) {
    const label = (params.get('fromLabel') || '').trim() || `${fromCoords.lat.toFixed(5)}, ${fromCoords.lon.toFixed(5)}`;
    selectedFrom = { ...fromCoords, label };
    fromInput.value = label;
  }
  if (toCoords) {
    const label = (params.get('toLabel') || '').trim() || `${toCoords.lat.toFixed(5)}, ${toCoords.lon.toFixed(5)}`;
    selectedTo = { ...toCoords, label };
    toInput.value = label;
  } else if (toQuery) {
    selectedTo = null;
    toInput.value = toQuery;
  }

  if (selectedFrom && (selectedTo || toQuery)) {
    runPlan();
    return true;
  }
  if (selectedFrom) {
    drawSelectionMarkers();
    if (map) {
      map.jumpTo({ center: [selectedFrom.lon, selectedFrom.lat], zoom: 16 });
    }
    setStatus('Start aus der Hauptkarte übernommen – jetzt Ziel (Z) auf der Karte anklicken oder eingeben.');
    return true;
  }
  return false;
}

const initialLayerParam = readRelayParams().get('layer');
setStatus('Lade Grundkarte …');
initMap(initialLayerParam || 'ofm').then(() => {
  const handled = applyUrlParams();
  if (!handled && !statusEl.classList.contains('error')) {
    setStatus('Bereit – wähle „Kersbach → Weißenbach“ oder klicke zwei Punkte auf der Karte.');
  }
});
