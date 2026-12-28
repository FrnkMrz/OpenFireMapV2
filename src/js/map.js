/**
 * ==========================================================================================
 * DATEI: map.js
 * ZWECK: Karte und Marker (Mit Smart-Tooltips)
 * ==========================================================================================
 */

import { State } from './state.js';
import { readLocalPreference } from './local-preferences.js';
import { Config } from './config.js';
import { initMapCredits } from './map-credits.js';
import { createAerialControl } from './basemap-aerial.js';
import { initLimitSwitches, syncLimitSwitches } from './basemap-limits.js';
import { defaultLayerFor, resolveLayer } from './default-layer.js';
import { getElementLatLon } from './geometry.js';
import { createGeoBounds } from './geo-bounds.js';
import { t, getLang } from './i18n.js';
import { createMapLibreCartoLogoControl } from './carto-logo.js';
import { fetchBoundaryData, fetchOSMData, retryPoiDelta } from './api.js';
import { isPipelineEligible, lon2tile, lat2tile, computeQueryZoom, isBoundaryElement } from './pipeline.js';
import { showNotification, announceStatus } from './ui.js';
import { createHydrantDownloadStatus } from './hydrant-download-status.js';
import { updateDataStatus, setDeltaRetryHandler } from './data-status.js';
import { getHydrantMarkerType, getMarkerSvg, getWaterMarkerKind } from './marker-symbols.js';
import { DEFAULT_BASEMAP_TILE_ERROR_CONFIG, monitorMapLibreTileErrors } from './tile-error-monitor.js';
import { photoKindFor, decorateMarkerTooltip, openPhotoDialogFor, photoKeyboardHint } from './photos/photos.js';
import { createMapEngine, hasWebGLSupport, createCirclePolygon } from './map-engine.js';
import { initMapContextMenu } from './map-context-menu.js';
import {
    buildRasterStyle,
    buildOfmNativeStyle,
    registerIcons,
    needsUnderlay,
    UNDERLAY_LAYER_ID,
    UNDERLAY_SOURCE_ID,
    RASTER_SOURCE_ID,
    addArchive,
} from './basemap-ofm.js';
import { createWaysControl } from './basemap-ways.js';

// Ebene "OpenFireMap" & CARTO-Vektor: Underlay-Umschalter, Logo, Sprachwechsel und Request-Token
let aerialControl = null;
let activeOfmIcons = null;
let activeOfmBounds = null;
let underlayMoveHandler = null;
let cartoLogoControl = null;
let cartoLangChangeHandler = null;
let vectorRequestId = 0;
let stopActiveBaseTileMonitor = null;

// Aktuelle GeoJSON-Daten der MapLibre-Overlays (für style.load-Wiederherstellung)
const EMPTY_FC = { type: 'FeatureCollection', features: [] };
let boundaryGeoJson = EMPTY_FC;
let boundaryStyle = { color: Config.colors.bounds, weight: 1 };
let dotMarkersGeoJson = EMPTY_FC;
let rangeCircleGeoJson = EMPTY_FC;
let rangeLabelMarker = null;
let distanceLineGeoJson = EMPTY_FC;
let distanceLabelMarker = null;

/** Zeigt im Karten-Container einen barrierefreien Hinweis, wenn WebGL nicht verfügbar ist. */
function showWebGLUnavailableNotice() {
    const container = document.getElementById('map');
    if (!container) return;
    container.innerHTML = '';
    const box = document.createElement('div');
    box.id = 'webgl-unavailable-notice';
    box.setAttribute('role', 'alert');
    box.style.cssText = 'display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;padding:24px;text-align:center;background:#0f172a;color:#f8fafc;gap:12px;';
    const title = document.createElement('h2');
    title.style.cssText = 'font-size:1.25rem;font-weight:700;margin:0;';
    title.textContent = 'WebGL ist erforderlich';
    const text = document.createElement('p');
    text.style.cssText = 'max-width:460px;font-size:0.95rem;line-height:1.5;color:#cbd5e1;margin:0;';
    text.textContent = 'Die interaktive Karte benötigt WebGL. Bitte aktiviere die Hardware-Beschleunigung in den Browser-Einstellungen oder lade die Seite neu.';
    box.append(title, text);
    container.appendChild(box);
}

function hideBasemapUnavailableAlert() {
    document.getElementById('basemap-unavailable-alert')?.remove();
}

function showBasemapUnavailableAlert() {
    hideBasemapUnavailableAlert();

    const alert = document.createElement('div');
    alert.id = 'basemap-unavailable-alert';
    alert.className = 'basemap-unavailable-alert';
    alert.setAttribute('role', 'alert');

    const message = document.createElement('p');
    message.textContent = t('basemap_unavailable');

    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = t('basemap_choose_layer');
    button.addEventListener('click', () => {
        hideBasemapUnavailableAlert();
        document.getElementById('layer-btn-trigger')?.click();
    });

    alert.append(message, button);
    document.body.appendChild(alert);
}

// ---------------------------------------------------------------------------
// Permalink — URL-Hash Hilfsfunktionen
// Format: #zoom/lat/lon/layer  (z.B. #17/48.1234/9.5678/topo)
// ---------------------------------------------------------------------------

/** Liest den URL-Hash und gibt {lat, lon, zoom, layer} zurück oder null. */
function parsePermalinkHash() {
    const hash = window.location.hash.replace(/^#/, '');
    if (!hash) return null;
    const parts = hash.split('/');
    if (parts.length < 3) return null;

    const zoom = Number(parts[0]);
    const lat  = Number(parts[1]);
    const lon  = Number(parts[2]);
    const layer = parts[3] || null; // optional

    if (!Number.isFinite(zoom) || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    if (zoom < 1 || zoom > 22) return null;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;

    return { lat, lon, zoom: Math.round(zoom), layer };
}

let _permalinkTimer = null;

/** Aktualisiert den URL-Hash mit der aktuellen Kartenposition (debounced). */
function updatePermalink() {
    if (_permalinkTimer) clearTimeout(_permalinkTimer);
    _permalinkTimer = setTimeout(() => {
        if (!State.map) return;
        const c = State.map.getCenter();
        const z = Math.round(State.map.getZoom());
        const layer = State.activeLayerKey || Config.defaultLayer;
        const newHash = `#${z}/${c.lat.toFixed(5)}/${c.lng.toFixed(5)}/${layer}`;
        if (window.location.hash !== newHash) {
            window.history.replaceState(null, '', newHash);
        }
    }, 300);
}

/**
 * Teilt die aktuelle Kartenansicht via Web Share API (Mobile)
 * oder kopiert den Link in die Zwischenablage (Desktop-Fallback).
 */
export async function shareMap() {
    if (!State.map) return;
    // Permalink sofort aktualisieren, damit der geteilte Link aktuell ist
    const c = State.map.getCenter();
    const z = Math.round(State.map.getZoom());
    const layer = State.activeLayerKey || Config.defaultLayer;
    const url = `${window.location.origin}${window.location.pathname}#${z}/${c.lat.toFixed(5)}/${c.lng.toFixed(5)}/${layer}`;

    // Web Share API (native Share-Sheet auf Mobile)
    if (navigator.share) {
        try {
            await navigator.share({
                title: 'OpenFireMap.org',
                text: t('share_map') || 'Kartenansicht teilen',
                url
            });
            return; // Erfolgreich geteilt
        } catch (e) {
            // User hat Share-Dialog abgebrochen – kein Fehler
            if (e.name === 'AbortError') return;
            console.warn('[Share] Web Share fehlgeschlagen, Fallback auf Clipboard', e);
        }
    }

    // Fallback: Zwischenablage
    try {
        await navigator.clipboard.writeText(url);
        showNotification(t('link_copied') || 'Link kopiert!', 3000, 'success');
    } catch {
        // Letzter Fallback: prompt
        window.prompt(t('link_copied') || 'Link kopiert!', url);
    }
}

/**
 * Decken die geladenen POIs den aktuellen Kartenausschnitt ab? Bounds, Modus und Datenquelle müssen passen.
 * Liegt auf Modulebene (nur State + isPipelineEligible), damit Tests sie ohne initMapLogic() aufrufen können:
 * initMapLogic() feuert sofort 'moveend' und startet damit echte Abrufe.
 */
function poiCoverageMatchesMode(mode) {
    if (!State.loadedPoiBounds || !State.map) return false;
    const viewBounds = State.map.getBounds();
    if (!State.loadedPoiBounds.contains(viewBounds)) return false;
    // Die Datenquelle muss zum Ausschnitt passen: Liegt er komplett im Pipeline-Gebiet, zählen nur Pipeline-Daten
    // (sonst bliebe ein Grenzbereich, der per Overpass geladen wurde, bei Overpass hängen). Liegt er (teilweise)
    // außerhalb, reichen Pipeline-Daten nicht, denn sie kennen dort nichts.
    if (State.loadedPoiSource) {
        const wantsPipeline = isPipelineEligible(viewBounds, State.map.getZoom());
        const hasPipelineData = State.loadedPoiSource !== 'overpass';
        if (wantsPipeline !== hasPipelineData) return false;
    }
    if (mode === 'all') return State.loadedPoiMode === 'all';
    if (mode === 'stations') return State.loadedPoiMode === 'stations' || State.loadedPoiMode === 'all';
    return false;
}


/**
 * Barrierefreiheit: Hat die Person "Animationen reduzieren" im Betriebssystem eingestellt?
 */
export function prefersReducedMotion() {
    return typeof window !== 'undefined'
        && typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Springt zu einer Position: Flug-Animation normal, Sprung ohne Animation bei reduzierter Bewegung.
 */
export function moveMapTo(latlng, zoom) {
    if (!State.map) return;
    if (prefersReducedMotion()) State.map.setView(latlng, zoom, { animate: false });
    else State.map.flyTo(latlng, zoom);
}

export function initMapLogic() {
    // Knopf im Datenstand-Popover: Overpass-Live-Delta nach einem Fehler erneut versuchen
    setDeltaRetryHandler(retryPoiDelta);

    // Vorab-Prüfung auf WebGL (MapLibre GL benötigt einen WebGL-Kontext)
    if (!hasWebGLSupport()) {
        showWebGLUnavailableNotice();
        return;
    }

    // NEU: Wir initialisieren einen Cache für die Marker-Verwaltung.
    // Speichert: ID -> { marker: MapLibreMarker|null, type: String, mode: String, ... }
    State.markerCache = new Map();

    // Tooltip-State (global, weil Tooltips über viele Marker hinweg koordiniert werden müssen)
    State.openTooltipMarker = null;
    State.keyboardTooltipMarker = null;

    // Escape in der Karte schließt Details und 100-m-Radius (Dialoge behandelt registerDialog() in ui.js zuerst)
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || e.defaultPrevented) return;
        // Auswahlmodus des Exports (Rechteck ziehen) abbrechen: sonst bleibt das Verschieben der Karte gesperrt
        if (cancelSelectionMode()) {
            e.preventDefault();
            showNotification(t('selection_cancelled'), 2000, 'info');
            return;
        }
        if (!State.map?.getContainer().contains(e.target)) return;
        if (closeMapOverlays()) e.preventDefault();
    });

    // 1) Startposition bestimmen: Permalink-Hash vor Config-Default
    let startCenter = Config.defaultCenter;
    let startZoom = Config.defaultZoom;
    let startLayer;

    // 1a) Permalink-Hash hat höchste Priorität
    const permalink = parsePermalinkHash();
    if (permalink) {
        startCenter = [permalink.lat, permalink.lon];
        startZoom = permalink.zoom;
        startLayer = permalink.layer;
        console.log('[Permalink] Starte mit Hash-Position:', permalink);
    }

    const initialLayerKey = resolveLayer(startLayer, startCenter[0], startCenter[1]);
    const initialConf = Config.layers[initialLayerKey] || Config.layers.voyager;
    // Synchroner Erst-Style: bei Vektor-Ebenen leer (vermeidet unnötige Raster-Requests vor dem Vektor-Stil),
    // bei reinen Raster-Ebenen direkt deren Raster-Style.
    const bootstrapStyle = initialConf.vector
        ? { version: 8, sources: {}, layers: [] }
        : buildRasterStyle(initialLayerKey);

    try {
        State.map = createMapEngine('map', {
            center: startCenter,
            zoom: startZoom,
            style: bootstrapStyle,
            prefersReducedMotion,
            maxPitch: 70, // Echtes 3D-Gelände & Kippen/Drehen
            onContextLost: () => {
                showNotification('WebGL-Kontext verloren – bitte Seite neu laden.', 8000, 'error');
            },
        });
    } catch (err) {
        console.error('[Map] MapLibre-Initialisierung fehlgeschlagen:', err);
        showWebGLUnavailableNotice();
        return;
    }

    // --- Overlay-Controller (GeoJSON-Sources + DOM-Marker, überleben jeden Style-Wechsel) ---
    const ensureBoundariesLayer = (glMap) => {
        if (!glMap.getSource('ofm-boundaries')) {
            glMap.addSource('ofm-boundaries', { type: 'geojson', data: boundaryGeoJson });
        } else {
            glMap.getSource('ofm-boundaries').setData(boundaryGeoJson);
        }
        if (!glMap.getLayer('ofm-boundaries-line')) {
            glMap.addLayer({
                id: 'ofm-boundaries-line',
                type: 'line',
                source: 'ofm-boundaries',
                paint: {
                    'line-color': boundaryStyle.color,
                    'line-width': boundaryStyle.weight,
                    'line-opacity': 0.7,
                    'line-dasharray': [5, 5],
                },
            });
        } else {
            glMap.setPaintProperty('ofm-boundaries-line', 'line-color', boundaryStyle.color);
            glMap.setPaintProperty('ofm-boundaries-line', 'line-width', boundaryStyle.weight);
        }
    };

    const ensureDotMarkersLayer = (glMap) => {
        if (!glMap.getSource('ofm-poi-dots')) {
            glMap.addSource('ofm-poi-dots', { type: 'geojson', data: dotMarkersGeoJson });
        } else {
            glMap.getSource('ofm-poi-dots').setData(dotMarkersGeoJson);
        }
        if (!glMap.getLayer('ofm-poi-dots-circle')) {
            glMap.addLayer({
                id: 'ofm-poi-dots-circle',
                type: 'circle',
                source: 'ofm-poi-dots',
                // App-Zoom 12 = MapLibre-Zoom 11; Hydranten/Wasser/Defis erst ab App-Zoom 15 (= MapLibre 14),
                // sodass sie beim Rauszoomen sofort während der Zoom-Geste verschwinden (nicht erst nach moveend).
                minzoom: 11,
                paint: {
                    'circle-radius': [
                        'case',
                        ['==', ['get', 'gapState'], 'missing'], 6,
                        5,
                    ],
                    'circle-color': [
                        'match',
                        ['get', 'dotKind'],
                        'defib', '#15803d',
                        'water', '#0284c7',
                        '#ef4444',
                    ],
                    'circle-opacity': [
                        'step', ['zoom'],
                        ['case', ['==', ['get', 'dotKind'], 'station'], 1, 0],
                        14,
                        ['case', ['==', ['get', 'gapState'], 'present'], 0.35, 1],
                    ],
                    'circle-stroke-color': [
                        'case',
                        ['==', ['get', 'gapState'], 'missing'], '#7c3aed',
                        '#ffffff',
                    ],
                    'circle-stroke-width': [
                        'case',
                        ['==', ['get', 'gapState'], 'missing'], 3,
                        1.5,
                    ],
                    'circle-stroke-opacity': [
                        'step', ['zoom'],
                        ['case', ['==', ['get', 'dotKind'], 'station'], 1, 0],
                        14,
                        1,
                    ],
                },
            });
        }
    };

    const ensureRangeCircleLayer = (glMap) => {
        if (!glMap.getSource('ofm-range-circle')) {
            glMap.addSource('ofm-range-circle', { type: 'geojson', data: rangeCircleGeoJson });
        } else {
            glMap.getSource('ofm-range-circle').setData(rangeCircleGeoJson);
        }
        if (!glMap.getLayer('ofm-range-circle-fill')) {
            glMap.addLayer({
                id: 'ofm-range-circle-fill',
                type: 'fill',
                source: 'ofm-range-circle',
                paint: {
                    'fill-color': Config.colors.rangeCircle,
                    'fill-opacity': 0.15,
                },
            });
        }
        if (!glMap.getLayer('ofm-range-circle-line')) {
            glMap.addLayer({
                id: 'ofm-range-circle-line',
                type: 'line',
                source: 'ofm-range-circle',
                paint: {
                    'line-color': Config.colors.rangeCircle,
                    'line-width': 2,
                    'line-dasharray': [3, 4],
                },
            });
        }
    };

    const ensureDistanceLineLayer = (glMap) => {
        if (!glMap.getSource('ofm-distance-line')) {
            glMap.addSource('ofm-distance-line', { type: 'geojson', data: distanceLineGeoJson });
        } else {
            glMap.getSource('ofm-distance-line').setData(distanceLineGeoJson);
        }
        if (!glMap.getLayer('ofm-distance-line-layer')) {
            glMap.addLayer({
                id: 'ofm-distance-line-layer',
                type: 'line',
                source: 'ofm-distance-line',
                paint: {
                    'line-color': '#3b82f6',
                    'line-width': 3,
                    'line-dasharray': [3, 4],
                },
            });
        }
    };

    // Icons und 3D-Gelände nach Style-Wechsel zuerst wiederherstellen, danach alle GeoJSON-Overlays
    State.map.registerStyleRestorer('ofm-icons', (glMap) => {
        if (activeOfmIcons) registerIcons(glMap, activeOfmIcons);
    });
    State.map.registerStyleRestorer('ofm-terrain', () => {
        const layerConf = Config.layers[State.activeLayerKey] || {};
        State.map.applyTerrain?.({
            exaggeration: State.terrainExaggeration || 0,
            hillshade: layerConf.vector === true,
            night: layerConf.night === true,
        });
    });
    initMapCredits(State.map.getNativeMap());
    aerialControl = createAerialControl(State.map, () => State.activeLayerKey, showNotification);
    // Wege nach Zustand: Das Luftbild legt Ränder um die Wege, es wird darum beim Ein- und Ausbau kurz zurückgenommen
    const waysControl = createWaysControl(State.map.getNativeMap(), {
        theme: () => {
            const conf = Config.layers[State.activeLayerKey];
            return conf?.vector !== true ? null : conf.night ? 'night' : 'day';
        },
        addArchive,
        beforeChange: () => aerialControl?.detach(),
        afterChange: () => aerialControl?.sync(),
    });
    State.map.registerStyleRestorer('ofm-ways', waysControl.sync);
    initLimitSwitches(waysControl.syncLimits);
    State.map.registerStyleRestorer('ofm-aerial', () => aerialControl?.sync());
    State.map.registerStyleRestorer('ofm-boundaries', ensureBoundariesLayer);
    State.map.registerStyleRestorer('ofm-range-circle', ensureRangeCircleLayer);
    State.map.registerStyleRestorer('ofm-distance-line', ensureDistanceLineLayer);
    State.map.registerStyleRestorer('ofm-poi-dots', ensureDotMarkersLayer);

    // Schlanke Overlay-Controller auf State (konsistente API für map.js, photos.js und Tests)
    const activeDomMarkers = new Set();
    const dotFeaturesById = new Map();
    const syncDotSource = () => {
        dotMarkersGeoJson = { type: 'FeatureCollection', features: Array.from(dotFeaturesById.values()) };
        const glMap = State.map?.getNativeMap?.();
        if (glMap?.getSource?.('ofm-poi-dots')) {
            glMap.getSource('ofm-poi-dots').setData(dotMarkersGeoJson);
        }
    };
    State.markerLayer = {
        addMarker(m) {
            activeDomMarkers.add(m);
        },
        removeLayer(m) {
            if (!m) return;
            try { m.closeTooltip?.(); } catch { /* ignore */ }
            try { m.remove?.(); } catch { /* ignore */ }
            activeDomMarkers.delete(m);
        },
        clearLayers() {
            for (const m of activeDomMarkers) {
                try { m.closeTooltip?.(); } catch { /* ignore */ }
                try { m.remove?.(); } catch { /* ignore */ }
            }
            activeDomMarkers.clear();
            dotFeaturesById.clear();
            State.markerCache?.clear();
            syncDotSource();
        },
        eachLayer(fn) {
            for (const m of activeDomMarkers) fn(m);
        },
        getLayers() {
            return Array.from(activeDomMarkers);
        },
        /**
         * Aktualisiert die WebGL-Dot-Marker.
         * Bei `merge: true` (partielles Streaming) bleiben bereits gerenderte Dots erhalten und werden per ID zusammengeführt.
         */
        setDotFeatures(features, { merge = false } = {}) {
            if (!merge) {
                dotFeaturesById.clear();
            }
            for (const f of features) {
                const fid = f?.properties?.id;
                if (!fid) continue;
                const existing = dotFeaturesById.get(fid);
                const gapState = f.properties.gapState ?? existing?.properties?.gapState ?? '';
                dotFeaturesById.set(fid, {
                    ...f,
                    properties: { ...f.properties, gapState },
                });
            }
            syncDotSource();
        },
        removeDot(id) {
            if (dotFeaturesById.delete(id)) syncDotSource();
        },
        /** Überträgt Foto-Lücken-Zustände (`missing` | `present` | `''`) in den WebGL-Dot-Layer (Zoom 15–16). */
        setDotGapStates(gapMap) {
            if (dotFeaturesById.size === 0) return;
            let changed = false;
            for (const [id, feat] of dotFeaturesById) {
                const nextState = gapMap?.get(id) ?? '';
                if ((feat.properties.gapState ?? '') !== nextState) {
                    dotFeaturesById.set(id, {
                        ...feat,
                        properties: { ...feat.properties, gapState: nextState },
                    });
                    changed = true;
                }
            }
            if (changed) syncDotSource();
        },
        getDotCount() {
            return dotFeaturesById.size;
        },
    };

    State.boundaryLayer = {
        clearLayers() {
            boundaryGeoJson = EMPTY_FC;
            const glMap = State.map?.getNativeMap?.();
            if (glMap?.getSource?.('ofm-boundaries')) {
                glMap.getSource('ofm-boundaries').setData(EMPTY_FC);
            }
        },
        setFeatures(features, color, weight) {
            boundaryGeoJson = { type: 'FeatureCollection', features };
            boundaryStyle = { color, weight };
            const glMap = State.map?.getNativeMap?.();
            if (glMap && State.map.isStyleReady()) {
                ensureBoundariesLayer(glMap);
            }
        },
        updateStyle(color, weight) {
            boundaryStyle = { color, weight };
            const glMap = State.map?.getNativeMap?.();
            if (glMap?.getLayer?.('ofm-boundaries-line')) {
                glMap.setPaintProperty('ofm-boundaries-line', 'line-color', color);
                glMap.setPaintProperty('ofm-boundaries-line', 'line-width', weight);
            }
        },
    };

    State.rangeLayerGroup = {
        clearLayers() {
            rangeCircleGeoJson = EMPTY_FC;
            const glMap = State.map?.getNativeMap?.();
            if (glMap?.getSource?.('ofm-range-circle')) {
                glMap.getSource('ofm-range-circle').setData(EMPTY_FC);
            }
            if (rangeLabelMarker) {
                try { rangeLabelMarker.remove(); } catch { /* ignore */ }
                rangeLabelMarker = null;
            }
        },
        getLayers() {
            const list = [...rangeCircleGeoJson.features];
            if (rangeLabelMarker) list.push(rangeLabelMarker);
            return list;
        },
    };

    State.distanceLayerGroup = {
        clearLayers() {
            distanceLineGeoJson = EMPTY_FC;
            const glMap = State.map?.getNativeMap?.();
            if (glMap?.getSource?.('ofm-distance-line')) {
                glMap.getSource('ofm-distance-line').setData(EMPTY_FC);
            }
            if (distanceLabelMarker) {
                try { distanceLabelMarker.remove(); } catch { /* ignore */ }
                distanceLabelMarker = null;
            }
        },
        getLayers() {
            const list = [...distanceLineGeoJson.features];
            if (distanceLabelMarker) list.push(distanceLabelMarker);
            return list;
        },
    };

    setBaseLayer(initialLayerKey);

    let debounceTimer;
    let isFirstLoad = true; // NEU: Flag für Sofort-Start
    // Merkt sich, für welchen "Daten-Modus" + Karten-Ausschnitt wir zuletzt geladen haben.
    // Damit vermeiden wir unnötige Requests beim minimalen Verschieben oder bei Zoom-Änderungen,
    // die am Ladeumfang nichts ändern.
    let lastRenderBucket = null;
    let lastFetchKey = null;
    let lastMotionAt = 0;
    let latestFetchIntent = 0;
    let currentFetchIntent = 0;
    let lastRenderedFetchIntent = 0;
    let lastRenderedBoundaryIntent = 0;
    let idleRefreshTimer = null;
    let retryTimer = null;
    const RAPID_INTERACTION_MS = 1200;
    const IDLE_REFRESH_MS = 900;
    const hydrantDownloadStatus = createHydrantDownloadStatus(
        document.getElementById('hydrant-download-status'),
        {
            onRetry: () => {
                lastFetchKey = null;
                State.map.fire('moveend');
            }
        }
    );


    // Debug/Tracing (aktivieren mit: localStorage.setItem('OFM_DEBUG','1') + Reload)
    const DEBUG = readLocalPreference('OFM_DEBUG') === '1';
    const dbg = (...args) => { if (DEBUG) console.debug('[OFM]', ...args); };

    if (DEBUG) {
        // Overlay für schnelle Sichtbarkeit
        const el = document.createElement('div');
        el.id = 'ofm-debug';
        el.style.cssText = 'position:fixed;bottom:10px;left:10px;z-index:9999;background:rgba(0,0,0,0.7);color:#fff;padding:8px 10px;border-radius:8px;font:12px/1.3 monospace;max-width:40vw;pointer-events:none;';
        el.textContent = 'OFM_DEBUG=1';
        document.body.appendChild(el);

        const set = (s) => { const e = document.getElementById('ofm-debug'); if (e) e.textContent = s; };
        window.addEventListener('ofm:overpass', (ev) => {
            const d = ev.detail || {};
            const z = State.map?.getZoom?.() ?? '?';
            const m = State.queryMeta ? ` pad=${State.queryMeta.padMeters}m snap=${State.queryMeta.snapMeters}m` : '';
            const parts = [
                `${d.phase || 'evt'} z=${z}${m}`,
                d.dataset ? `ds=${d.dataset}` : '',
                d.endpoint ? `ep=${d.endpoint.replace('https://', '')}` : '',
                Number.isFinite(d.elements) ? `el=${d.elements}` : '',
                d.ms ? `${d.ms}ms` : '',
                d.status ? `HTTP ${d.status}` : ''
            ].filter(Boolean);
            const line = parts.join(' ');
            set(line);
        });

        State.map?.on?.('zoomstart movestart', () => {
            lastMotionAt = Date.now();
            latestFetchIntent += 1;
            if (idleRefreshTimer) {
                clearTimeout(idleRefreshTimer);
                idleRefreshTimer = null;
            }
            if (retryTimer) {
                clearTimeout(retryTimer);
                retryTimer = null;
            }
            const z = State.map.getZoom();
            set(`move/zoom… z=${z}`);
        });
    }

    // Die Bewegungssteuerung darf nicht vom optionalen Debug-Modus abhängen.
    // Ohne diesen Listener wurden laufende Antworten bei normaler Nutzung erst
    // bei moveend invalidiert und geplante Wiederholungen nicht sofort verworfen.
    if (!DEBUG) {
        State.map.on('zoomstart movestart', () => {
            lastMotionAt = Date.now();
            latestFetchIntent += 1;
            if (idleRefreshTimer) {
                clearTimeout(idleRefreshTimer);
                idleRefreshTimer = null;
            }
            if (retryTimer) {
                clearTimeout(retryTimer);
                retryTimer = null;
            }
        });
    }


    // Ab wann wird was geladen? Muss 1:1 zur Logik in api.js passen.
    // - < 12: gar nichts
    // - 12-14: nur Feuerwachen (Stations)
    // - >= 15: alles (Stations + Hydranten/AED/Wasserstellen)
    const getLoadMode = (zoom) => {
        if (zoom < 12) return 'none';
        if (zoom < 15) return 'stations';
        return 'all';
    };

    // Zoom-Buckets: wir rendern nur neu, wenn sich der Bucket ändert.
    // Das nimmt beim Zoomen massiv Druck von CPU/DOM.
    const getZoomBucket = (zoom) => {
        if (zoom < 12) return 'z<12';
        if (zoom < 15) return 'z12-14';
        if (zoom < 17) return 'z15-16';
        if (zoom < 18) return 'z17';
        return 'z18+';
    };

    const boundaryCoverageMatchesView = (zoom) => {
        if (zoom < 14) return true;
        if (!State.loadedBoundaryBounds || !State.map) return false;
        return State.loadedBoundaryBounds.contains(State.map.getBounds());
    };

    // Hilfsfunktion: Bounding Box des aktuellen Viewports als stabiler String.
    // Wir runden bewusst,
    // Liefert eine (gepufferte + gesnappte) BBox-Key-String-Repräsentation.
    // Idee:
    // - Wir fragen bewusst GRÖSSER ab als der sichtbare Kartenausschnitt (Padding in Metern).
    //   So führt ein leichtes Verschieben nicht sofort zu einem neuen Overpass-Request.
    // - Zusätzlich "snappen" wir die Abfrage-BBox auf ein grobes Grid (ebenfalls in Metern),
    //   damit minimale Bewegungen/Pixel-Rauschen nicht ständig einen neuen Key erzeugen.
    const getRoundedBBox = () => {
        const rawZoom = State.map.getZoom();
        const center = State.map.getCenter();

        // CACHE-FIX 2.0:
        // Damit Cache-Keys über Zoom-Stufen hinweg (15 <-> 18) identisch bleiben,
        // dürfen wir NICHT die ViewBox nehmen (die wird beim Zoomen kleiner).
        // Wir nehmen den Center und einen fixen Radius, der dem "Reference Zoom" entspricht.

        let radiusMeters;
        let snapMeters;

        // Bucket: High Zoom (Hydranten) -> Wir simulieren immer ein Z15-Fenster
        if (rawZoom >= 15) {
            radiusMeters = 2500; // ca. 5km Box (etwas größer für mehr Overlap)
            snapMeters = 1000;   // 1km-Raster: stabil über Zoom-Animationen hinweg (400m war zu fein)
        }
        // Bucket: Mid Zoom (Feuerwachen) -> Wir simulieren ein Z12-Fenster
        else if (rawZoom >= 12) {
            radiusMeters = 15000; // Riesige Box
            snapMeters = 1000;
        }
        // Fallback (eigentlich 'none')
        else {
            radiusMeters = 50000;
            snapMeters = 5000;
        }

        // Umrechnung Meter -> Grad
        // Schritt 1: Lat snappen – metersPerDegLon von der gesnapten Lat ableiten.
        // So sind dLon und snapLon für alle center.lat innerhalb derselben Snap-Zelle
        // identisch → stabiler Longitude-Key auch bei minimalen Zoom-Animations-Drifts.
        const metersPerDegLat = 111320;
        const snapLat = snapMeters / metersPerDegLat;
        const snap = (v, step) => Math.round(v / step) * step;

        const snappedLat = snap(center.lat, snapLat);
        const metersPerDegLon = 111320 * Math.cos(snappedLat * Math.PI / 180);

        const dLat = radiusMeters / metersPerDegLat;
        const dLon = radiusMeters / metersPerDegLon;
        const snapLon = snapMeters / metersPerDegLon;

        const snappedLng = snap(center.lng, snapLon);

        const south = snappedLat - dLat;
        const north = snappedLat + dLat;
        const west = snappedLng - dLon;
        const east = snappedLng + dLon;

        // Für api.js
        State.queryBounds = createGeoBounds(south, west, north, east);
        const bboxStr = `${south.toFixed(5)},${west.toFixed(5)},${north.toFixed(5)},${east.toFixed(5)}`;
        State.queryMeta = {
            zoom: rawZoom,
            bbox: bboxStr,
            snapMeters // Info
        };

        // Cache Key
        return bboxStr;
    };

    // Liefert einen stabilen Key basierend auf den Kacheln der lokalen Pipeline
    const getTileBBoxKey = (zoom) => {
        if (!State.map) return '';
        const b = State.map.getBounds();
        const qZoom = computeQueryZoom(zoom);
        const minX = lon2tile(b.getWest(), qZoom);
        const maxX = lon2tile(b.getEast(), qZoom);
        const minY = lat2tile(b.getNorth(), qZoom);
        const maxY = lat2tile(b.getSouth(), qZoom);
        return `pl:${qZoom}:${minX}_${maxX}_${minY}_${maxY}`;
    };


    function onViewChange() {
        // Permalink-Hash aktualisieren
        updatePermalink();

        aerialControl?.sync();

        // 0) BayernAtlas: Buttons ein-/ausblenden anhand der Bounding Box
        const center = State.map.getCenter();
        const bavariaBounds = createGeoBounds(47.27, 8.97, 50.56, 13.84);
        const btnBayern = document.getElementById('btn-bayern');
        const btnBayernDop = document.getElementById('btn-bayern_dop');

        if (bavariaBounds.contains(center)) {
            if (btnBayern) btnBayern.style.display = '';
            if (btnBayernDop) btnBayernDop.style.display = '';
        } else {
            if (btnBayern) btnBayern.style.display = 'none';
            if (btnBayernDop) btnBayernDop.style.display = 'none';
            
            // Wenn man Bayern verlässt, aber der Layer noch aktiv ist -> Fallback
            if (State.activeLayerKey === 'bayern' || State.activeLayerKey === 'bayern_dop') {
                setBaseLayer(defaultLayerFor(center.lat, center.lng));
            }
        }

        const zoom = State.map.getZoom();

        // 0) Blaue Linie auf Zoom < 17 verbergen, sonst neu rendern falls Ziel aktiv
        if (zoom < 17) {
            if (State.distanceLayerGroup) State.distanceLayerGroup.clearLayers();
        } else if (State.distanceTarget && State.userMarker) {
            drawBlueLine(State.distanceTarget.lat, State.distanceTarget.lon, true);
        }

        // 1) Re-Rendering aus Cache, aber nur bei Bucket-Wechsel.
        // Beim Zoomen (vor allem raus) wollen wir sofort reagieren, aber nicht bei jedem moveend alles neu bauen.
        const bucket = getZoomBucket(zoom);
        if (State.cachedPoiElements && bucket !== lastRenderBucket) {
            lastRenderBucket = bucket;
            renderMarkers(State.cachedPoiElements, zoom);
            renderBoundaries(State.cachedBoundaryElements, zoom);
        }

        // Tooltips gibt es nur ab Zoom 18. Bei Zoom-Out: offenen Tooltip sofort schließen.
        if (zoom < 18 && State.openTooltipMarker && State.keyboardTooltipMarker !== State.openTooltipMarker) {
            try { State.openTooltipMarker.closeTooltip(); } catch { /* ignore */ }
            State.openTooltipMarker = null;
        }

        // 2) Daten-Loading nur, wenn es auch Sinn ergibt
        const mode = getLoadMode(zoom);
        if (mode === 'none') {
            // Unter Zoom 12 laden wir gar nichts. api.js räumt zusätzlich auf.
            // Wichtig: UI nicht im "Warten"-Status hängen lassen.
            updateDataStatus({ loadPhase: 'standby' });
            State.markerLayer.clearLayers();
            State.boundaryLayer.clearLayers();
            State.cachedPoiElements = [];
            State.cachedBoundaryElements = [];
            State.cachedElements = [];
            State.loadedPoiBounds = null;
            State.loadedPoiSource = null;
            State.loadedBoundaryBounds = null;
            State.loadedPoiMode = null;
            return;
        }

        const currentViewBounds = State.map.getBounds();
        const hasActiveRequest = Boolean(
            State.isFetchingData ||
            State.isFetchingBoundaries ||
            (State.pendingBufferFetches && State.pendingBufferFetches.size > 0)
        );
        const isCoveredByActiveFetch = Boolean(hasActiveRequest && State.activeFetchBounds && State.activeFetchBounds.contains(currentViewBounds));
        let abortedForeignRequest = false;

        // Wenn der Nutzer den Bereich einer laufenden Anfrage verlassen hat: sofort abbrechen!
        if (hasActiveRequest && !isCoveredByActiveFetch) {
            if (State.controllers.fetch) {
                State.controllers.fetch.abort();
                State.controllers.fetch = null;
            }
            if (State.controllers.boundaryFetch) {
                State.controllers.boundaryFetch.abort();
                State.controllers.boundaryFetch = null;
            }
            State.isFetchingData = false;
            State.isFetchingBoundaries = false;
            State.pendingBufferFetches?.clear();
            State.activeFetchBounds = null;
            abortedForeignRequest = true;
        }

        const isCoveredByLoaded = poiCoverageMatchesMode(mode) && boundaryCoverageMatchesView(zoom);

        if (isCoveredByLoaded || isCoveredByActiveFetch) {
            if (debounceTimer) {
                clearTimeout(debounceTimer);
                debounceTimer = null;
            }
            if (idleRefreshTimer) {
                clearTimeout(idleRefreshTimer);
                idleRefreshTimer = null;
            }

            // Nur wenn tatsächlich eine laufende Anfrage für einen anderen Ausschnitt
            // abgebrochen wurde, müssen wir veraltete Intents invalidieren und
            // Marker & Boundaries sauber aus State neu rendern (isPartial: false),
            // um eventuelle Teildaten eines abgebrochenen Requests B aus dem DOM zu entfernen!
            if (abortedForeignRequest) {
                latestFetchIntent += 1;
                currentFetchIntent = latestFetchIntent;

                renderMarkers(State.cachedPoiElements || [], zoom, { isPartial: false });
                if (zoom >= 14) {
                    renderBoundaries(State.cachedBoundaryElements || [], zoom);
                }
            }

            updateDataStatus({ loadPhase: 'ready' });
            window.dispatchEvent(new CustomEvent('ofm:overpass', {
                detail: {
                    phase: 'covered_by_loaded_bounds',
                    dataset: 'view',
                    mode,
                    zoom
                }
            }));
            return;
        }

        // 3) Request-Gating: nur neu laden, wenn sich Mode oder Viewport sinnvoll geändert hat
        const inPipeline = isPipelineEligible(State.map.getBounds(), zoom);
        if (inPipeline) {
            // Wechsel Overpass -> Pipeline: veraltete Overpass-Bounds (z. B. aus einem anderen Land) verwerfen,
            // api.js fällt dann auf die aktuellen Kartengrenzen zurück.
            State.queryBounds = null;
            State.queryMeta = null;
        }
        const bboxKey = inPipeline ? getTileBBoxKey(zoom) : getRoundedBBox();
        dbg('gate', { zoom, mode, bboxKey, queryMeta: State.queryMeta });
        const boundaryFlag = (zoom >= 14) ? 'b1' : 'b0';
        const fetchKey = `${mode}|${boundaryFlag}|${bboxKey}`;
        const fetchIntent = ++latestFetchIntent;

        if (debounceTimer) clearTimeout(debounceTimer);

        // Debounce je nach Zoom & Pipeline (lokale Pipeline braucht dank < 30ms Latenz kaum Debounce)
        const debounceMs = inPipeline ? 100 :
            (zoom <= 15) ? 200 :  // Schneller Start für Stations/Low-Zoom
                (zoom === 16) ? 300 :
                    (zoom === 17) ? 250 :
                        200;

        // 4) Sofort-Start beim ersten Mal (KEIN Debounce)
        if (isFirstLoad) {
            isFirstLoad = false;
            if (debounceTimer) clearTimeout(debounceTimer);

            // Sofort ausführen
            doFetch();
            return;
        }

        debounceTimer = setTimeout(doFetch, debounceMs);

        async function doFetch() {
            currentFetchIntent = fetchIntent;
            const movingRecently = !inPipeline && (Date.now() - lastMotionAt) < RAPID_INTERACTION_MS;
            const hasStaleToKeep = (State.cachedPoiElements?.length || State.cachedBoundaryElements?.length);

            // Wenn sich seit dem letzten gestarteten Fetch nichts geändert hat UND der Bereich abgedeckt ist: skip.
            if (fetchKey === lastFetchKey && poiCoverageMatchesMode(mode)) {
                updateDataStatus({ loadPhase: 'ready' });
                return;
            }

            if (movingRecently && hasStaleToKeep) {
                updateDataStatus({ loadPhase: 'ready' });
                window.dispatchEvent(new CustomEvent('ofm:overpass', {
                    detail: {
                        phase: 'hold_stale_while_moving',
                        dataset: 'view',
                        fetchKey
                    }
                }));
                if (idleRefreshTimer) clearTimeout(idleRefreshTimer);
                idleRefreshTimer = setTimeout(() => {
                    if (fetchIntent !== latestFetchIntent) return;
                    doFetch();
                }, IDLE_REFRESH_MS);
                return;
            }

            // Status "Warten" setzen
            updateDataStatus({ loadPhase: 'waiting' });

            lastFetchKey = fetchKey;
            dbg('fetchOSMData()', { fetchKey });
            window.dispatchEvent(new CustomEvent('ofm:overpass', { detail: { phase: 'trigger', dataset: 'view', fetchKey } }));

            try {
                // Status auf "Lädt" setzen (SWR Pattern: wir zeigen Cache, laden aber neu)
                updateDataStatus({ loadPhase: 'loading' });

                // SWR: Wir geben renderMarkers als Callback mit, 
                // damit Cache-Daten sofort gezeichnet werden.
                const poiPromise = fetchOSMData((cachedData, isPartial = false) => {
                    if (fetchIntent !== currentFetchIntent) return;
                    renderMarkers(cachedData, zoom, { isPartial });
                }, (status) => {
                    if (fetchIntent === currentFetchIntent) {
                        hydrantDownloadStatus.update(status);
                    }
                });
                // Gemeindegrenzen asynchron im Hintergrund laden – blockiert POIs nicht!
                fetchBoundaryData((cachedBoundaryData) => {
                    if (fetchIntent >= lastRenderedBoundaryIntent && fetchIntent === currentFetchIntent) {
                        renderBoundaries(cachedBoundaryData, zoom);
                    }
                }).then((boundaryData) => {
                    if (fetchIntent >= lastRenderedBoundaryIntent && fetchIntent === currentFetchIntent && boundaryData) {
                        lastRenderedBoundaryIntent = fetchIntent;
                        renderBoundaries(boundaryData, zoom);
                    }
                }).catch((boundaryErr) => {
                    if (boundaryErr?.name !== 'AbortError') {
                        console.warn('[Map] Gemeindegrenzen konnten nicht geladen werden (nicht kritisch):', boundaryErr?.message);
                    }
                });

                const data = await poiPromise;

                // Nur abbrechen, wenn bereits ein NEUERER Abruf fertig gerendert wurde.
                // Ein reiner movestart durch kontinuierliche Safari-Gestensteuerung
                // darf fertig geladene Kacheldaten NIEMALS verwerfen!
                if (fetchIntent < lastRenderedFetchIntent || fetchIntent !== currentFetchIntent) return;
                lastRenderedFetchIntent = fetchIntent;

                if (data) {
                    renderMarkers(data, zoom);

                    updateDataStatus({ loadPhase: 'ready' });

                    // Kein hideNotification() hier: api.js schließt seine Server-Hinweise (Wartezeit, Serverwechsel)
                    // selbst. Ein pauschales Schließen würde auch die Warnung "Verbindungsfehler – zeige Cache"
                    // (Daten kommen dann trotzdem zurück) sowie fremde Meldungen wie "Link kopiert" wegräumen.
                } else if (data === null) {
                    // Kein Fehler, aber leere Query (z.B. Zoom zu klein)
                    updateDataStatus({ loadPhase: 'waiting' });
                }
            } catch (err) {
                if (err?.name === 'AbortError') {
                    // Nichts tun, neue Anfrage läuft schon
                    return;
                }

                if (fetchIntent < lastRenderedFetchIntent || fetchIntent !== currentFetchIntent) return;

                // Fehlerbehandlung
                const statusEl = document.getElementById('data-status');
                if (statusEl) {
                    const msgKey = (err?.status === 429) ? 'err_ratelimit' :
                        (err?.status >= 500) ? 'err_server' : 'status_error';
                    statusEl.innerText = t(msgKey);
                    statusEl.className = 'text-red-500 font-bold';
                }

                // Ein Fehler darf den Bereich nicht dauerhaft blockieren: lastFetchKey
                // würde sonst einen weiteren Versuch erst nach einer Kartenbewegung erlauben.
                lastFetchKey = null;
                if (retryTimer) clearTimeout(retryTimer);
                retryTimer = setTimeout(() => {
                    retryTimer = null;
                    if (fetchIntent === latestFetchIntent && fetchIntent === currentFetchIntent) doFetch();
                }, 8000);
            }
        } // end doFetch
    }
    _testing.onViewChange = onViewChange;
    State.map.on('moveend zoomend', onViewChange);

    State.map.on('click', (e) => {
        if (e?.originalEvent?.target?.closest?.('.ofm-marker, .ofm-tooltip, .maplibregl-popup')) return;
        if (!State.selection.active) {
            State.rangeLayerGroup.clearLayers();
            clearDistanceLine();
            // Per Tipp oder Tastatur geöffnete Details schließt ein Tipp auf die freie Karte (Hover-Tooltips schließt ihr Timer)
            if (State.keyboardTooltipMarker) {
                try { State.keyboardTooltipMarker.closeTooltip(); } catch { /* ignore */ }
            }
        }
    });

    // Zoom-Anzeige: bei jeder Zoomänderung und einmal sofort. Die Startposition (Permalink oder Standardansicht)
    // setzt schon der Map-Konstruktor, bevor dieser Listener existiert; sonst bliebe der Platzhalter 14.0 aus index.html stehen.
    const updateZoomDisplay = () => {
        const el = document.getElementById('zoom-val');
        if (el) el.innerText = State.map.getZoom().toFixed(1);
    };
    State.map.on('zoom zoomend', updateZoomDisplay);
    updateZoomDisplay();

    // Kompass-/Nord-Reset-Button aktualisieren (nur sichtbar bei gekippter oder gedrehter Karte)
    const updateCompassButton = () => {
        const btn = document.getElementById('btn-reset-north');
        if (!btn || !State.map) return;
        const pitch = State.map.getPitch?.() || 0;
        const bearing = State.map.getBearing?.() || 0;
        const tiltedOrRotated = pitch > 1 || Math.abs(bearing) > 1;
        btn.classList.toggle('hidden', !tiltedOrRotated);
        const icon = btn.querySelector('svg');
        if (icon) icon.style.transform = `rotate(${-bearing}deg)`;
    };
    State.map.on('rotate pitch moveend', updateCompassButton);
    updateCompassButton();

    // Kontextmenü (Rechtsklick / langes Drücken): Einsatzstelle Z vergleichen oder freie Entnahmestelle P1 (z. B. Gewässer) setzen
    initMapContextMenu(State.map);

    // Initial load: 
    // Wir feuern 'moveend' SOFORT, damit Daten ohne Verzögerung geladen werden.
    State.map.fire('moveend');
}

function setCartoLogo(visible) {
    const glMap = State.map?.getNativeMap?.();
    if (!visible) {
        if (cartoLogoControl && glMap) {
            try { glMap.removeControl(cartoLogoControl); } catch { /* ignore */ }
        }
        cartoLogoControl = null;
        return;
    }
    if (cartoLogoControl || !glMap) return;
    cartoLogoControl = createMapLibreCartoLogoControl();
    glMap.addControl(cartoLogoControl, 'bottom-right');
}

function clearVectorBasemap() {
    vectorRequestId++;
    setCartoLogo(false);
    if (cartoLangChangeHandler) {
        window.removeEventListener('ofm:langchange', cartoLangChangeHandler);
        cartoLangChangeHandler = null;
    }
    if (underlayMoveHandler && State.map) State.map.off('moveend', underlayMoveHandler);
    underlayMoveHandler = null;
    activeOfmIcons = null;
    activeOfmBounds = null;
}

/**
 * CARTO-Vektorkarte (Voyager, Positron, Dark Matter; basemap-carto.js) nativ in MapLibre GL.
 * Scheitert der Stil, erscheint der Raster-Zwilling (`conf.exportLayer`) mit einem Hinweis (ohne Logo).
 */
async function setCartoVectorLayer(key, conf) {
    const requestId = vectorRequestId;
    const glMap = State.map.getNativeMap();
    let loaded = null;
    let mod = null;
    try {
        mod = await import('./basemap-carto.js');
        if (requestId !== vectorRequestId) return;
        loaded = await mod.loadLocalizedCartoStyle(conf.styleUrl, getLang());
    } catch (err) {
        console.warn('[basemap] CARTO-Vektorkarte nicht geladen:', err);
    }
    if (requestId !== vectorRequestId) return;

    if (!loaded) {
        State.map.setStyle(buildRasterStyle(conf.exportLayer || 'voyager_raster'));
        stopActiveBaseTileMonitor = monitorMapLibreTileErrors(glMap, {
            ...DEFAULT_BASEMAP_TILE_ERROR_CONFIG,
            sourceIds: [RASTER_SOURCE_ID],
            isActive: () => State.activeLayerKey === key,
            onUnavailable: showBasemapUnavailableAlert,
        });
        showNotification(t('basemap_vector_fallback'), 6000, 'warning');
        return;
    }

    const { style, originals } = loaded;
    const sourceIds = Object.keys(style.sources || {});
    // Quellenangabe konsistent aus der Ebenen-Konfiguration (OSM + CARTO) setzen
    if (sourceIds.length > 0 && conf.attr) {
        for (const sid of sourceIds) {
            style.sources[sid].attribution = sid === sourceIds[0] ? conf.attr : '';
        }
    }

    State.map.setStyle(style);
    if (conf.cartoLogo) setCartoLogo(true);

    // Beschriftungssprache bei Sprachwechsel zur Laufzeit aktualisieren (ohne Neuladen)
    const onLangChange = (ev) => {
        if (requestId !== vectorRequestId) return;
        const nextLang = ev?.detail?.lang ?? getLang();
        mod.applyCartoLanguageToMap(glMap, originals, nextLang);
    };
    cartoLangChangeHandler = onLangChange;
    window.addEventListener('ofm:langchange', onLangChange);

    stopActiveBaseTileMonitor = monitorMapLibreTileErrors(glMap, {
        ...DEFAULT_BASEMAP_TILE_ERROR_CONFIG,
        sourceIds,
        isActive: () => State.activeLayerKey === key,
        onUnavailable: showBasemapUnavailableAlert,
    });
}

/**
 * Ebene "OpenFireMap": Vektorkarte (Protomaps) mit eingebetteter CARTO-Underlay-Source,
 * die nur sichtbar geschaltet wird, solange der Ausschnitt über das Rechteck der Basiskarte hinausragt.
 * Fehlt die Basiskarte, greift die CARTO-Vektorkarte (`conf.underlay`, mit automatischem Raster-Fallback).
 */
async function setVectorBaseLayer(key, conf) {
    const requestId = vectorRequestId;
    const glMap = State.map.getNativeMap();

    const syncUnderlayVisibility = () => {
        if (!glMap.getLayer(UNDERLAY_LAYER_ID)) return;
        const b = State.map.getBounds();
        const need = needsUnderlay({ south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() }, activeOfmBounds);
        glMap.setLayoutProperty(UNDERLAY_LAYER_ID, 'visibility', need ? 'visible' : 'none');
    };

    let created = null;
    try {
        const b = State.map.getBounds();
        created = await buildOfmNativeStyle({
            night: conf.night === true,
            buildings3d: Boolean(State.buildings3d),
            underlayKey: conf.underlay || 'voyager',
            attr: conf.attr || '',
            underlayAttr: conf.underlayAttr || '',
            initialUnderlayVisible: needsUnderlay({ south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() }, null),
        });
    } catch (err) {
        console.warn('[basemap] OpenFireMap-Ebene nicht geladen:', err);
    }
    if (requestId !== vectorRequestId) return;

    if (!created) {
        // Basiskarte nicht veröffentlicht oder Manifest nicht erreichbar: CARTO-Vektorkarte (mit eigenem Raster-Fallback)
        const underlayConf = Config.layers[conf.underlay] || Config.layers.voyager;
        if (underlayConf.vector === 'carto') {
            await setCartoVectorLayer(key, underlayConf);
            return;
        }
        State.map.setStyle(buildRasterStyle(conf.underlay || 'voyager'));
        stopActiveBaseTileMonitor = monitorMapLibreTileErrors(glMap, {
            ...DEFAULT_BASEMAP_TILE_ERROR_CONFIG,
            sourceIds: [RASTER_SOURCE_ID],
            isActive: () => State.activeLayerKey === key,
            onUnavailable: showBasemapUnavailableAlert,
        });
        return;
    }

    activeOfmIcons = created.icons;
    activeOfmBounds = created.bounds;
    const currentBounds = State.map.getBounds();
    const initialNeed = needsUnderlay(
        { south: currentBounds.getSouth(), west: currentBounds.getWest(), north: currentBounds.getNorth(), east: currentBounds.getEast() },
        activeOfmBounds
    );
    const underlayLayer = created.style.layers.find((l) => l.id === UNDERLAY_LAYER_ID);
    if (underlayLayer?.layout) {
        underlayLayer.layout.visibility = initialNeed ? 'visible' : 'none';
    }

    State.map.setStyle(created.style);
    if (activeOfmIcons) registerIcons(glMap, activeOfmIcons);

    stopActiveBaseTileMonitor = monitorMapLibreTileErrors(glMap, {
        ...DEFAULT_BASEMAP_TILE_ERROR_CONFIG,
        sourceIds: [UNDERLAY_SOURCE_ID, 'protomaps'],
        isActive: () => State.activeLayerKey === key,
        onUnavailable: showBasemapUnavailableAlert,
    });

    underlayMoveHandler = syncUnderlayVisibility;
    State.map.on('moveend', syncUnderlayVisibility);
}

export function setBaseLayer(requestedKey) {
    if (!State.map) return;
    const c = State.map.getCenter();
    const key = resolveLayer(requestedKey, c.lat, c.lng);
    aerialControl?.detach();
    State.activeLayerKey = key;
    hideBasemapUnavailableAlert();
    stopActiveBaseTileMonitor?.();
    stopActiveBaseTileMonitor = null;
    clearVectorBasemap();

    const conf = Config.layers[key];
    const glMap = State.map.getNativeMap();
    if (conf.vector === 'carto') {
        setCartoVectorLayer(key, conf).catch((err) => {
            console.warn('[basemap] Unerwarteter Fehler beim Laden der CARTO-Vektorkarte:', err);
        });
        finishBaseLayerSwitch(key);
        return;
    }
    if (conf.vector === true) {
        setVectorBaseLayer(key, conf).catch((err) => {
            console.warn('[basemap] Unerwarteter Fehler beim Laden der Vektor-Ebene:', err);
        });
        finishBaseLayerSwitch(key);
        return;
    }

    State.map.setStyle(buildRasterStyle(key));
    stopActiveBaseTileMonitor = monitorMapLibreTileErrors(glMap, {
        ...DEFAULT_BASEMAP_TILE_ERROR_CONFIG,
        sourceIds: [RASTER_SOURCE_ID],
        isActive: () => State.activeLayerKey === key,
        onUnavailable: showBasemapUnavailableAlert,
    });
    finishBaseLayerSwitch(key);
}

function finishBaseLayerSwitch(key) {
    document.querySelectorAll('.layer-btn').forEach(btn => {
        btn.classList.remove('active');
        btn.setAttribute('aria-pressed', 'false');
    });
    const btn = document.getElementById(`btn-${key}`);
    if (btn) {
        btn.classList.add('active');
        btn.setAttribute('aria-pressed', 'true');
    }

    // Boundaries aktualisieren (Farbe je nach Hintergrund)
    // Gelb für Satellit, Dunkelgrau für alles andere
    const isSat = (key === 'satellite');
    const boundsColor = isSat ? Config.colors.boundsSatellite : key === 'ofm_night' ? Config.colors.boundsNight : Config.colors.bounds;
    const boundsWeight = isSat ? 3 : 1;

    State.boundaryLayer?.updateStyle?.(boundsColor, boundsWeight);

    // Permalink aktualisieren (Layer hat sich geändert)
    updatePermalink();
    syncBuildings3DButtonState();
    syncLimitSwitches(Config.layers[key]?.vector === true);
}

function syncTerrainButtonsState() {
    const val = Number(State.terrainExaggeration) || 0;
    document.querySelectorAll('[data-terrain-exaggeration]').forEach((btn) => {
        const btnVal = Number(btn.dataset.terrainExaggeration);
        const active = Math.abs(btnVal - val) < 0.01;
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        btn.classList.toggle('active', active);
    });
}

function syncBuildings3DButtonState() {
    const btn = document.getElementById('btn-buildings-3d');
    if (!btn) return;
    const isVector = Config.layers[State.activeLayerKey]?.vector === true;
    const active = Boolean(State.buildings3d) && isVector;
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    btn.classList.toggle('active', active);
    btn.disabled = !isVector;
    btn.classList.toggle('opacity-50', !isVector);
    btn.classList.toggle('cursor-not-allowed', !isVector);
}

/**
 * Schaltet echtes 3D-Gelände (Terrarium-DEM) mit wählbarem Überhöhungsfaktor (`0 | 1 | 1.5 | 2`).
 */
export function setTerrain3D(exaggeration) {
    const prev = Number(State.terrainExaggeration) || 0;
    const next = Number(exaggeration) || 0;
    State.terrainExaggeration = next;
    syncTerrainButtonsState();
    if (!State.map) return;

    const layerConf = Config.layers[State.activeLayerKey] || {};
    State.map.applyTerrain?.({
        exaggeration: next,
        hillshade: layerConf.vector === true,
        night: layerConf.night === true,
    });

    aerialControl?.syncTerrain();
    if (next > 0 && prev === 0 && (State.map.getPitch?.() || 0) < 10) {
        State.map.setCamera?.({ pitch: 50, animate: true });
    } else if (next === 0 && !State.buildings3d) {
        State.map.resetNorthPitch?.({ animate: true });
    }
}

/**
 * Schaltet optionale 3D-Gebäude (`fill-extrusion`) auf OpenFireMap Tag/Nacht um.
 */
export function setBuildings3D(enabled) {
    const next = Boolean(enabled);
    State.buildings3d = next;
    syncBuildings3DButtonState();
    if (!State.map) return;

    const conf = Config.layers[State.activeLayerKey];
    if (conf?.vector === true) {
        setBaseLayer(State.activeLayerKey);
        if (next && (State.map.getPitch?.() || 0) < 10) {
            State.map.setCamera?.({ pitch: 45, animate: true });
        } else if (!next && (Number(State.terrainExaggeration) || 0) === 0) {
            State.map.resetNorthPitch?.({ animate: true });
        }
    }
}

/** Setzt Neigung (Pitch) und Drehung (Bearing) auf 2D Nord-oben zurück. */
export function resetMapOrientation() {
    State.map?.resetNorthPitch?.({ animate: true });
}

/**
 * ==========================================================================================
 * INTELLIGENTES CLUSTERING (NUR FEUERWACHEN)
 * ==========================================================================================
 * Ziel:
 * - Mehrere OSM-Objekte, die faktisch dasselbe Feuerwehrhaus beschreiben (z.B. Node + Way),
 *   sollen innerhalb eines Radius von 150 m zu EINEM Marker zusammengefasst werden.
 * - Strikt nur für amenity=fire_station.
 * - Hydranten, Löschwasser-Objekte, Sirenen, Defis etc. bleiben komplett unberührt.
 *
 * Umsetzung:
 * - Pre-Processing der Overpass-Elemente VOR dem Rendering.
 * - Basis-Objekt ("Master") ist das Element mit den meisten Tags (höchste Detailtiefe).
 * - Fehlende Tags werden vom Kandidaten in den Master kopiert.
 * - Position wird auf den geometrischen Mittelpunkt des Clusters gesetzt.
 *
 * Hinweis zur Laufzeit:
 * - Kommentare kosten keine CPU.
 * - Der Cluster-Loop läuft nur über Feuerwehrwachen (typisch: wenige Dutzend) und ist damit
 *   in der Praxis günstig.
 */

function isFireStation(element) {
    /**
     * Fire-Station-Erkennung (nur für das Clustering).
     *
     * Praxis-Problem: In OSM werden Wachen nicht immer sauber als *ein* Objekt mit
     * amenity=fire_station gemappt. Häufig gibt es:
     * - amenity=fire_station (klassisch, oft Node/Way/Relation)
     * - building=fire_station (einzelne Gebäude auf dem Gelände)
     *
     * Damit wir bei Standorten wie „FW Nürnberg Süd“ nicht 10 Haus-Icons bekommen,
     * behandeln wir beides als „Fire Station“ für das Clustering.
     *
     * WICHTIG: Hydranten, Löschwasserstellen, Sirenen, Defis etc. bleiben außen vor,
     * weil wir hier weiterhin NUR auf diese Fire-Station-Tags matchen.
     */
    if (!element || !element.tags) return false;
    const t = element.tags;
    return (t.amenity === 'fire_station' || t.building === 'fire_station');
}

/**
 * Haversine-Distanz in Metern.
 * Genau genug für 150 m Cluster-Radius.
 */
function distanceMeters(a, b) {
    const R = 6371000; // Meter
    const toRad = (deg) => deg * Math.PI / 180;

    const dLat = toRad(b.lat - a.lat);
    const dLon = toRad(b.lon - a.lon);

    const lat1 = toRad(a.lat);
    const lat2 = toRad(b.lat);

    const sin1 = Math.sin(dLat / 2);
    const sin2 = Math.sin(dLon / 2);

    const h = sin1 * sin1 + Math.cos(lat1) * Math.cos(lat2) * sin2 * sin2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

// OSM-Typ und -ID gemeinsam: node, way und relation können dieselbe ID haben.
function osmKey(el) {
    return `${el.type || 'node'}:${el.id}`;
}

// Gleiche Tags (Schlüssel und Werte), unabhängig von der Objektidentität: Kachel- und
// Overpass-Objekte werden bei jedem Abruf neu erzeugt.
function sameTags(a, b) {
    if (a === b) return true;
    const aKeys = Object.keys(a || {});
    const bKeys = Object.keys(b || {});
    return aKeys.length === bKeys.length && aKeys.every((k) => a[k] === b?.[k]);
}

// Gleiche Cluster-Mitglieder (OSM-ID, Position, Tags): Der Tooltip eines Clusters entsteht aus allen
// Mitgliedern, nicht nur aus dem Hauptobjekt.
function sameClusterMembers(a, b) {
    if (a === b) return true;
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((m, i) => {
        const n = b[i];
        return osmKey(m) === osmKey(n) &&
            (m.lat ?? m.center?.lat) === (n.lat ?? n.center?.lat) &&
            (m.lon ?? m.center?.lon) === (n.lon ?? n.center?.lon) &&
            sameTags(m.tags, n.tags);
    });
}

function countTags(tags) {
    if (!tags) return 0;
    // Nur eigene Keys zählen, keine Prototyp-Spielereien.
    return Object.keys(tags).length;
}

/**
 * Clustert Fire-Station-Elemente innerhalb von 150 m.
 * Gibt eine neue Element-Liste zurück: clusteredFireStations + others
 */
function clusterFireStations(rawElements, radiusMeters = 150) {
    if (!Array.isArray(rawElements) || rawElements.length === 0) return rawElements;

    // Schritt A: Trennen
    const fireStations = [];
    const others = [];

    for (const el of rawElements) {
        if (isFireStation(el)) fireStations.push(el);
        else others.push(el);
    }

    // Keine Wachen? Dann nix zu tun.
    if (fireStations.length < 2) return rawElements;

    // Schritt B: Sortierung nach "Qualität" (Anzahl Tags), absteigend.
    fireStations.sort((a, b) => countTags(b.tags) - countTags(a.tags));

    // Schritt C: Clustering
    const processed = new Set();
    const clustered = [];

    for (const master of fireStations) {
        if (!master || processed.has(osmKey(master))) continue;

        const masterPos = getElementLatLon(master);
        if (!masterPos) {
            // Wenn wir keine Koordinate haben, können wir nicht sinnvoll clustern.
            clustered.push(master);
            processed.add(osmKey(master));
            continue;
        }

        // Kandidaten im Umkreis sammeln (nur die übrigen Wachen)
        const members = [];
        for (const cand of fireStations) {
            if (!cand || cand === master || processed.has(osmKey(cand))) continue;
            const candPos = getElementLatLon(cand);
            if (candPos && distanceMeters(masterPos, candPos) < radiusMeters) {
                // Kandidat gehört zum Cluster -> wird nicht als eigener Marker gerendert
                processed.add(osmKey(cand));
                members.push({ cand, candPos });
            }
        }

        if (members.length === 0) {
            processed.add(osmKey(master));
            clustered.push(master);
            continue;
        }

        // Eigenes Objekt für den Cluster: Die Elemente im Cache bleiben unverändert. Früher wurde der Master selbst
        // auf den Mittelpunkt gesetzt; bei jedem Neuzeichnen wanderte er so weiter zum Nachbarn, und Prüfungen an
        // den echten Positionen (Fehlende Fotos, Export) sahen den verschobenen Punkt.
        const merged = { ...master, tags: { ...(master.tags || {}) } };
        let sumLat = masterPos.lat;
        let sumLon = masterPos.lon;
        for (const { cand, candPos } of members) {
            // Merge: Fehlende Tags in den Master kopieren. Leere Strings zählen als fehlend.
            for (const [k, v] of Object.entries(cand.tags || {})) {
                if (merged.tags[k] === undefined || merged.tags[k] === '') merged.tags[k] = v;
            }
            sumLat += candPos.lat;
            sumLon += candPos.lon;
        }

        // Position auf den Cluster-Mittelpunkt setzen
        const count = members.length + 1;
        merged.lat = sumLat / count;
        merged.lon = sumLon / count;
        // Falls es ein center-Objekt gibt (z.B. Way/Relation), ziehen wir es nach.
        if (master.center && typeof master.center === 'object') {
            merged.center = { ...master.center, lat: merged.lat, lon: merged.lon };
        }

        processed.add(osmKey(master));
        clustered.push(merged);
    }

    // Schritt D: Zusammenfügen
    return clustered.concat(others);
}


/**
 * ==========================================================================================
 * POI CLUSTERING (Z17/Z18: Nahe Wasserstellen bündeln)
 * ==========================================================================================
 */
function clusterPOIs(rawElements, zoom, radiusMeters = 5) {
    if (zoom < 17 || zoom >= 19) return rawElements; // Nur auf Z17 und Z18 aktiv
    if (!Array.isArray(rawElements) || rawElements.length === 0) return rawElements;

    const pois = [];
    const others = [];

    for (const el of rawElements) {
        if (isFireStation(el) || (el.tags && el.tags.emergency === 'defibrillator')) {
            others.push(el);
        } else {
            const pos = getElementLatLon(el);
            if (pos) pois.push(el);
            else others.push(el);
        }
    }

    if (pois.length < 2) return rawElements;

    const processed = new Set();
    const clustered = [];

    // Priorisiere Hydranten von links nach rechts / oben nach unten, um stabile Cluster-Zentren zu behalten
    pois.sort((a, b) => {
        if (typeof a.id === 'number' && typeof b.id === 'number') {
            return a.id - b.id;
        }
        return String(a.id || '').localeCompare(String(b.id || ''));
    });

    for (const rawMaster of pois) {
        if (processed.has(osmKey(rawMaster))) continue;

        const masterPos = getElementLatLon(rawMaster);
        let sumLat = masterPos.lat;
        let sumLon = masterPos.lon;
        let memberCount = 1;
        const clusterMembers = [rawMaster];

        for (const cand of pois) {
            if (cand === rawMaster || processed.has(osmKey(cand))) continue;

            const candPos = getElementLatLon(cand);
            if (distanceMeters(masterPos, candPos) < radiusMeters) {
                processed.add(osmKey(cand));
                clusterMembers.push(cand);
                sumLat += candPos.lat;
                sumLon += candPos.lon;
                memberCount++;
            }
        }

        if (memberCount > 1) {
            // Unabhängiges Cluster-Objekt erzeugen, damit wir rawElements NICHT kaputt mutieren
            // Das verhindert, dass die Geometrie in Z16 oder nach Reloads abdriftet
            const clusterMaster = {
                ...rawMaster,
                isHydrantCluster: true,
                clusterCount: memberCount,
                clusterMembers: clusterMembers,
                lat: sumLat / memberCount,
                lon: sumLon / memberCount
            };
            if (clusterMaster.center) {
                clusterMaster.center = { ...clusterMaster.center, lat: clusterMaster.lat, lon: clusterMaster.lon };
            }
            clustered.push(clusterMaster);
        } else {
            // Nur Einzelobjekt kopieren
            clustered.push({ ...rawMaster, isHydrantCluster: false, clusterCount: 1, clusterMembers: [] });
        }

        processed.add(osmKey(rawMaster));
    }

    return clustered.concat(others);
}

/**
 * Barrierefreiheit: Name eines Markers für Screenreader ("Hydrant: Name oder Nummer").
 * Cluster nennen nur die Anzahl, die Einzelobjekte stehen in den Details.
 */
export function getMarkerLabel({ type, tags, isStation, isDefib, isHydrantCluster, clusterCount }) {
    if (isHydrantCluster) return `${clusterCount} ${t('cluster_info')}`;
    const water = Boolean(getWaterMarkerKind(type, tags));
    const typeLabel = t(isStation ? 'station' : (isDefib ? 'defib' : (water ? 'marker_water' : 'hydrant')));
    const detail = tags?.name || tags?.ref || '';
    return detail ? `${typeLabel}: ${detail}` : typeLabel;
}

/**
 * Barrierefreiheit: Details eines Markers als reiner Text (gleicher Inhalt wie der Tooltip) zum Ansagen.
 */
export function getMarkerDetailsText(label, tags, clusterMembers) {
    const describe = (tg) => Object.entries(tg || {}).map(([k, v]) => `${k}: ${v}`).join('. ');
    if (clusterMembers && clusterMembers.length > 0) {
        return `${label}. ` + clusterMembers
            .map((m, i) => `${i + 1}. ${m.tags?.name || t('details_hydrant')}. ${describe(m.tags)}`)
            .join('. ');
    }
    const text = describe(tags);
    return text ? `${label}. ${text}` : label;
}

function generateTooltip(tags, clusterMembers) {
    // Single POI Logic
    if (!clusterMembers || clusterMembers.length === 0) {
        const safeTags = tags || {};
        const tooltipTitle = escapeHtml(safeTags.name || t('details_hydrant'));
        let html = `<div class="p-2 min-w-[180px]"><div class="font-bold text-sm border-b border-white/20 pb-1 mb-1 text-blue-400">${tooltipTitle}</div>`;
        
        if (safeTags['fire_hydrant:style']?.toLowerCase() === 'wsh') {
            html += `<div class="text-xs text-orange-400 font-bold mb-2 pb-1 border-b border-white/10 italic">${escapeHtml(t('wsh_hint') || "Württembergischer Schachthydrant")}</div>`;
        }

        html += `<div class="text-xs font-mono grid grid-cols-[auto_1fr] gap-x-2 gap-y-1">`;
        for (const [key, val] of Object.entries(safeTags)) {
            html += `<div class="text-slate-400 text-right">${escapeHtml(key)}:</div><div class="text-slate-200 wrap-break-word">${escapeHtml(val)}</div>`;
        }
        return html + `</div></div>`;
    }

    // Cluster Logic: Render alle enthaltenen Hydranten
    let html = `<div class="p-2 min-w-[200px]"><div class="font-bold text-sm border-b border-white/20 pb-1 mb-2 text-blue-400">${clusterMembers.length} ${escapeHtml(t('cluster_info'))}</div><div class="flex flex-col gap-3">`;

    clusterMembers.forEach((member, i) => {
        const safeTags = member.tags || {};
        const displayName = escapeHtml(safeTags.name || t('details_hydrant'));
        html += `<div class="text-xs bg-white/5 rounded-sm p-1"><div class="font-bold text-slate-300 mb-1 border-b border-white/10 pb-0.5">${i + 1}. ${displayName}</div>`;
        
        if (safeTags['fire_hydrant:style']?.toLowerCase() === 'wsh') {
            html += `<div class="text-xs text-orange-400 font-bold mb-1 pb-1 border-b border-white/10 italic">${escapeHtml(t('wsh_hint') || "Württembergischer Schachthydrant")}</div>`;
        }
        
        html += `<div class="font-mono grid grid-cols-[auto_1fr] gap-x-2 gap-y-1">`;
        for (const [key, val] of Object.entries(safeTags)) {
            html += `<div class="text-slate-400 text-right">${escapeHtml(key)}:</div><div class="text-slate-200 wrap-break-word">${escapeHtml(val)}</div>`;
        }
        html += `</div></div>`;
    });

    html += `</div></div>`;
    return html;
}


/**
 * Bricht den Auswahlmodus des Exports ab (Rechteck ziehen), gibt das Verschieben der Karte wieder frei
 * und entfernt das angefangene Rechteck. Eine schon fixierte Auswahl bleibt unberührt.
 * @returns {boolean} true, wenn der Modus aktiv war
 */
export function cancelSelectionMode() {
    if (!State.selection?.active) return false;
    if (!State.selection.finalBounds) {
        if (typeof State.selection.clearRect === 'function') State.selection.clearRect();
        State.selection.rect = null;
    }
    State.selection.active = false;
    State.selection.startPoint = null;
    if (State.map) {
        State.map.dragging.enable();
        State.map.getContainer().classList.remove('selection-mode');
    }
    return true;
}

/**
 * Schließt den offenen Marker-Tooltip, den 100-m-Radius und die Distanz-Linie. Der Fokus bleibt auf dem Marker.
 * @returns {boolean} true, wenn etwas geschlossen wurde
 */
export function closeMapOverlays() {
    let closed = false;
    if (State.openTooltipMarker) {
        try { State.openTooltipMarker.closeTooltip(); } catch { /* ignore */ }
        State.openTooltipMarker = null;
        closed = true;
    }
    if (State.rangeLayerGroup && State.rangeLayerGroup.getLayers().length > 0) {
        State.rangeLayerGroup.clearLayers();
        closed = true;
    }
    // Die blaue Distanz-Linie gehört zur Aktivierung (wie beim Klick auf die Karte entfernt sie Escape wieder)
    if (State.distanceTarget || (State.distanceLayerGroup && State.distanceLayerGroup.getLayers().length > 0)) {
        clearDistanceLine();
        closed = true;
    }
    return closed;
}

// Kreis-Funktion (GeoJSON-Polygon + optionales 100-m-Label auf 11 Uhr)
export function showRangeCircle(lat, lon) {
    State.rangeLayerGroup.clearLayers();
    const currentZoom = State.map.getZoom();

    if (currentZoom < 16) return;

    rangeCircleGeoJson = {
        type: 'FeatureCollection',
        features: [createCirclePolygon(lat, lon, 100, 64)],
    };
    const glMap = State.map.getNativeMap();
    if (glMap?.getSource?.('ofm-range-circle')) {
        glMap.getSource('ofm-range-circle').setData(rangeCircleGeoJson);
    }

    // Bei < 17 nur den Kreis (Label wäre zu störend / würde überlappen)
    if (currentZoom >= 17) {
        // 11 Uhr Position auf der Kreislinie (Radius = 100 m)
        const latRad = lat * (Math.PI / 180);
        const mPerDegLat = 111320;
        const mPerDegLon = 111320 * Math.cos(latRad);
        const latOffset = 86.6 / mPerDegLat;
        const lonOffset = -50 / mPerDegLon;

        const labelEl = document.createElement('div');
        labelEl.className = 'range-label';
        labelEl.style.pointerEvents = 'none';
        labelEl.textContent = '100 m';
        rangeLabelMarker = State.map.addMarker(lat + latOffset, lon + lonOffset, {
            element: labelEl,
            anchor: 'center',
        });
    }
}

// ============================================================================
// BLAUE DISTANZ-LINIE
// ============================================================================

export function clearDistanceLine() {
    if (State.distanceLayerGroup) {
        State.distanceLayerGroup.clearLayers();
    }
    State.distanceTarget = null;
}

export function drawBlueLine(targetLat, targetLon, isRedraw = false) {
    if (!State.userMarker) {
        clearDistanceLine();
        return;
    }
    const zoom = State.map.getZoom();

    // Position immer speichern, auch wenn wir sie gerade wegen Zoom nicht rendern
    if (!isRedraw) {
        State.distanceTarget = { lat: targetLat, lon: targetLon };
    }

    if (zoom < 17) {
        if (State.distanceLayerGroup) State.distanceLayerGroup.clearLayers();
        return;
    }

    const { lat: startLat, lng: startLon } = State.userMarker.getLatLng();

    // Wenn der Nutzer-Marker nicht im sichtbaren Bereich der Karte liegt (z.B. weit weg gescrollt), Linie nicht zeichnen
    if (!State.map.getBounds().contains([startLat, startLon])) {
        if (State.distanceLayerGroup) State.distanceLayerGroup.clearLayers();
        return;
    }

    if (State.distanceLayerGroup) {
        State.distanceLayerGroup.clearLayers();
    }

    const dist = Math.round(distanceMeters({ lat: startLat, lon: startLon }, { lat: targetLat, lon: targetLon }));

    // Linie zeichnen (GeoJSON-Source)
    distanceLineGeoJson = {
        type: 'FeatureCollection',
        features: [{
            type: 'Feature',
            properties: {},
            geometry: {
                type: 'LineString',
                coordinates: [[startLon, startLat], [targetLon, targetLat]],
            },
        }],
    };
    const glMap = State.map.getNativeMap();
    if (glMap?.getSource?.('ofm-distance-line')) {
        glMap.getSource('ofm-distance-line').setData(distanceLineGeoJson);
    }

    // Label zeichnen (Text mit Shadow statt weißer Box, leicht verschoben)
    const midLat = (startLat + targetLat) / 2;
    const midLon = (startLon + targetLon) / 2;

    const labelEl = document.createElement('div');
    labelEl.className = 'distance-label-icon';
    labelEl.style.cssText = 'padding: 2px 6px; font-size: 13px; font-weight: 800; color: #1d4ed8; white-space: nowrap; transform: translateY(-100%); text-shadow: -1px -1px 0 #fff, 1px -1px 0 #fff, -1px 1px 0 #fff, 1px 1px 0 #fff; pointer-events: none;';
    labelEl.textContent = `${dist} m`;
    distanceLabelMarker = State.map.addMarker(midLat, midLon, {
        element: labelEl,
        anchor: 'center',
    });
}

export function drawLineToNearest() {
    if (!State.userMarker) return;

    let closest = null;
    let minDist = Infinity;
    const { lat: startLat, lng: startLon } = State.userMarker.getLatLng();

    for (const data of State.markerCache.values()) {
        // Only consider markers that are currently rendered and not stations/defibs
        if (data.marker && !data.isStation && !data.isDefib) {
            const markerLatLng = data.marker.getLatLng();
            const dist = distanceMeters({ lat: startLat, lon: startLon }, { lat: markerLatLng.lat, lon: markerLatLng.lng });
            if (dist < minDist) {
                minDist = dist;
                closest = { lat: markerLatLng.lat, lon: markerLatLng.lng };
            }
        }
    }

    if (closest) {
        drawBlueLine(closest.lat, closest.lon);
    }
}
/**
 * Rendert die Marker basierend auf den übergebenen Daten (elements).
 * OPTIMIERUNG: Nutzt "Diffing", um Flackern zu verhindern.
 * Es werden nur Marker entfernt/hinzugefügt, die sich tatsächlich geändert haben.
 */
export function renderMarkers(elements, zoom, { isPartial = false } = {}) {
    const preprocessedElements = clusterFireStations(elements, 150);
    const displayElements = clusterPOIs(preprocessedElements, zoom, 5);

    const markersToKeep = new Set();
    const renderedLocations = [];
    const dotFeatures = [];

    displayElements.forEach(el => {
        const tags = el.tags || {};
        const id = osmKey(el);

        const position = getElementLatLon(el);
        if (!position) return;
        const { lat, lon } = position;

        const isStation = tags.amenity === 'fire_station' || tags.building === 'fire_station';
        const isDefib = tags.emergency === 'defibrillator';
        let type = isStation ? 'station' : (isDefib ? 'defibrillator' : (tags['fire_hydrant:type'] || tags.emergency));
        type = getHydrantMarkerType(type, tags);

        if (isStation && zoom < 12) return;
        if (!isStation && !isDefib && zoom < 15) return;
        if (isDefib && zoom < 15) return;

        const alreadyDrawn = renderedLocations.some(loc => Math.abs(loc.lat - lat) < 0.0001 && Math.abs(loc.lon - lon) < 0.0001);
        if (isStation && alreadyDrawn) return;
        if (isStation) renderedLocations.push({ lat, lon });

        let mode;
        if (isStation) {
            mode = (zoom < 14) ? 'dot' : 'svg';
        } else if (isDefib) {
            mode = (zoom < 17) ? 'dot' : 'svg';
        } else {
            mode = (zoom < 17) ? 'dot' : 'svg';
        }

        markersToKeep.add(id);

        if (el.isHydrantCluster && el.clusterMembers) {
            el.clusterMembers.forEach(member => {
                const memberId = `${member.type || 'node'}:${member.id}`;
                markersToKeep.add(memberId);

                if (memberId !== id && State.markerCache.has(memberId)) {
                    const cachedCand = State.markerCache.get(memberId);
                    if (cachedCand.marker) State.markerLayer.removeLayer(cachedCand.marker);
                    State.markerCache.delete(memberId);
                }
            });
        }

        if (mode === 'dot') {
            const cached = State.markerCache.get(id);
            if (cached?.marker) {
                State.markerLayer.removeLayer(cached.marker);
            }
            const isWater = !isStation && !isDefib && Boolean(getWaterMarkerKind(type, tags));
            const dotKind = isStation ? 'station' : isDefib ? 'defib' : isWater ? 'water' : 'hydrant';
            dotFeatures.push({
                type: 'Feature',
                properties: { id, dotKind },
                geometry: { type: 'Point', coordinates: [lon, lat] },
            });
            State.markerCache.set(id, {
                marker: null,
                mode: 'dot',
                type,
                tags,
                lat,
                lon,
                isStation,
                isDefib,
                isHydrantCluster: false,
                clusterCount: 1,
            });
            return;
        }

        const cached = State.markerCache.get(id);
        const sameContent = cached && cached.lat === lat && cached.lon === lon && sameTags(cached.tags, tags) &&
            sameClusterMembers(cached.clusterMembers, el.isHydrantCluster ? el.clusterMembers : undefined);

        if (cached &&
            cached.marker &&
            sameContent &&
            cached.mode === mode &&
            cached.isHydrantCluster === el.isHydrantCluster &&
            cached.clusterCount === el.clusterCount) {
            return;
        }

        if (cached) {
            if (cached.marker) State.markerLayer.removeLayer(cached.marker);
            else State.markerLayer?.removeDot?.(id);
            State.markerCache.delete(id);
        }

        createAndAddMarker(id, lat, lon, type, tags, mode, zoom, isStation, isDefib, el.isHydrantCluster, el.clusterCount, el.clusterMembers);
    });

    if (!isPartial) {
        for (const [id, entry] of State.markerCache) {
            if (!markersToKeep.has(id)) {
                if (entry.marker) State.markerLayer.removeLayer(entry.marker);
                State.markerCache.delete(id);
            }
        }
    }

    // Bei partiellem Zwischen-Render vorhandene Dots per ID zusammenführen, sonst exakt ersetzen
    if (!isPartial) {
        State.markerLayer?.setDotFeatures?.(dotFeatures, { merge: false });
    } else if (dotFeatures.length > 0) {
        State.markerLayer?.setDotFeatures?.(dotFeatures, { merge: true });
    }

    // Modus „Fehlende Fotos“ (photo-gaps-mode.js) setzt die Zustände an neu gezeichneten Markern
    if (typeof window !== 'undefined') window.dispatchEvent?.(new CustomEvent('ofm:markersrendered'));
}

export function renderBoundaries(elements, zoom) {
    State.boundaryLayer?.clearLayers?.();
    if (!Array.isArray(elements) || elements.length === 0 || zoom < 14) return;

    const isSat = (State.activeLayerKey === 'satellite');
    const bColor = isSat ? Config.colors.boundsSatellite : State.activeLayerKey === 'ofm_night' ? Config.colors.boundsNight : Config.colors.bounds;
    const bWeight = isSat ? 3 : 1;

    const features = [];
    for (const el of elements) {
        if (!isBoundaryElement(el)) continue;
        features.push({
            type: 'Feature',
            properties: {},
            geometry: {
                type: 'LineString',
                coordinates: el.geometry.map(p => [p.lon, p.lat]),
            },
        });
    }
    State.boundaryLayer?.setFeatures?.(features, bColor, bWeight);
}

/**
 * Erstellt einen barrierefreien DOM-Marker (SVG-Symbol) inkl. Smart-Tooltip (MapLibre Popup)
 * und Tastaturbedienung (Enter, Leertaste, F, S, Escape).
 */
function createAndAddMarker(id, lat, lon, type, tags, mode, zoom, isStation, isDefib, isHydrantCluster, clusterCount, clusterMembers) {
    let size = [28, 28];
    let zIndex = 1;
    if (isStation) {
        size = [32, 32];
        zIndex = 1000;
    } else if (isDefib) {
        size = [28, 28];
        zIndex = 2000;
    }

    const finalType = isHydrantCluster ? 'cluster_badge' : type;
    const iconHtml = getMarkerSvg(finalType, size[0], clusterCount, tags);
    const markerTitle = getMarkerLabel({ type, tags, isStation, isDefib, isHydrantCluster, clusterCount });

    const el = document.createElement('div');
    el.className = 'ofm-marker icon-container';
    el.style.width = `${size[0]}px`;
    el.style.height = `${size[1]}px`;
    el.style.zIndex = String(zIndex);
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    el.setAttribute('aria-label', markerTitle);
    el.innerHTML = iconHtml;

    const marker = State.map.addMarker(lat, lon, {
        element: el,
        anchor: 'center',
    });

    const relayBtnHtml = !isStation && !isDefib
        ? `<div class="ofm-relay-row px-2 pb-2"><button type="button" data-ofm-relay="1"`
          + ` class="w-full flex items-center justify-center gap-1.5 rounded-lg bg-slate-100 hover:bg-red-50 text-slate-800 hover:text-red-700 border border-slate-300 text-xs font-semibold px-2 py-1 focus:outline-hidden focus:ring-2 focus:ring-red-300">`
          + `<span>${escapeHtml(t('relay_from_here'))}</span></button></div>`
        : '';
    const baseTooltipHtml = generateTooltip(tags, clusterMembers) + relayBtnHtml;
    let currentTooltipHtml = baseTooltipHtml;
    let activePopup = null;
    let closeTimer = null;

    marker.__ofmPhotoCtx = {
        lat,
        lon,
        kind: photoKindFor({ isStation, isDefib, tags }),
        title: markerTitle,
        baseHtml: baseTooltipHtml,
    };

    const closeOtherOpenTooltip = (currentMarker) => {
        const openMarker = State.openTooltipMarker;
        if (!openMarker || openMarker === currentMarker) return;
        try { openMarker.closeTooltip(); } catch { /* ignore */ }
        State.openTooltipMarker = null;
    };

    const bindTooltipInteractions = (tooltipNode) => {
        if (!tooltipNode || tooltipNode.__ofmBound) return;
        tooltipNode.__ofmBound = true;

        tooltipNode.addEventListener('mouseenter', () => {
            if (closeTimer) {
                clearTimeout(closeTimer);
                closeTimer = null;
            }
        });
        tooltipNode.addEventListener('mouseleave', () => {
            closeTimer = setTimeout(() => {
                marker.closeTooltip();
            }, 3000);
        });

        for (const evType of ['pointerdown', 'mousedown', 'touchstart']) {
            tooltipNode.addEventListener(evType, (ev) => {
                if (!ev.target?.closest?.('[data-ofm-relay]')) return;
                ev.stopPropagation();
                if (evType === 'mousedown') ev.preventDefault();
            }, { passive: evType !== 'mousedown' });
        }
        tooltipNode.addEventListener('click', (ev) => {
            if (!ev.target?.closest?.('[data-ofm-relay]')) return;
            ev.preventDefault();
            ev.stopPropagation();
            try { marker.closeTooltip(); } catch { /* ignore */ }
            import('./water-supply/map-relay.js')
                .then((m) => m.openRelayFromWaterSource({ lat, lon, label: markerTitle }))
                .catch((err) => console.warn('[Relay] Modul nicht geladen:', err?.message ?? err));
        });
    };

    const tooltipHandle = {
        getContent: () => currentTooltipHtml,
        getElement: () => activePopup?.getElement?.()?.querySelector('.ofm-tooltip') ?? null,
    };

    marker.getTooltip = () => tooltipHandle;
    marker.isTooltipOpen = () => Boolean(activePopup && activePopup.isOpen());

    marker.setTooltipContent = (html) => {
        currentTooltipHtml = html;
        if (activePopup) {
            const inner = activePopup.getElement()?.querySelector('.ofm-tooltip');
            if (inner) {
                inner.innerHTML = html;
            } else {
                activePopup.setHTML(`<div class="ofm-tooltip">${html}</div>`);
            }
        }
    };

    marker.openTooltip = () => {
        if (!State.map) return;
        if (State.map.getZoom() < 18 && State.keyboardTooltipMarker !== marker) {
            return;
        }
        closeOtherOpenTooltip(marker);
        if (!activePopup) {
            activePopup = State.map.createPopup({
                closeButton: false,
                closeOnClick: false,
                focusAfterOpen: false,
                offset: [0, -Math.round(size[1] / 2) - 4],
                className: 'ofm-tooltip-popup',
                maxWidth: 'none',
            });
            activePopup.on('close', () => {
                if (State.openTooltipMarker === marker) State.openTooltipMarker = null;
                if (State.keyboardTooltipMarker === marker) State.keyboardTooltipMarker = null;
                if (closeTimer) {
                    clearTimeout(closeTimer);
                    closeTimer = null;
                }
            });
        }
        activePopup
            .setLngLat([lon, lat])
            .setHTML(`<div class="ofm-tooltip">${currentTooltipHtml}</div>`)
            .addTo(State.map.getNativeMap());

        State.openTooltipMarker = marker;
        const tooltipNode = tooltipHandle.getElement();
        bindTooltipInteractions(tooltipNode);
        decorateMarkerTooltip(marker);
    };

    marker.closeTooltip = () => {
        if (closeTimer) {
            clearTimeout(closeTimer);
            closeTimer = null;
        }
        if (activePopup) {
            try { activePopup.remove(); } catch { /* ignore */ }
        }
        if (State.openTooltipMarker === marker) State.openTooltipMarker = null;
        if (State.keyboardTooltipMarker === marker) State.keyboardTooltipMarker = null;
    };

    const isTouchTap = (e) => {
        if (e && typeof e.pointerType === 'string' && e.pointerType) return e.pointerType !== 'mouse';
        if (e?.sourceCapabilities?.firesTouchEvents) return true;
        return typeof window !== 'undefined' && !!window.matchMedia?.('(hover: none)').matches;
    };

    const openDetailsByTap = () => {
        if (State.map.getZoom() < 17) return;
        if (closeTimer) {
            clearTimeout(closeTimer);
            closeTimer = null;
        }
        closeOtherOpenTooltip(marker);
        State.keyboardTooltipMarker = marker;
        marker.openTooltip();
        State.openTooltipMarker = marker;
    };

    // Klick: 100-m-Radius und Distanz-Linie (Hydranten/Wasser), auf Touch-Geräten zusätzlich die Details
    el.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!isStation && !isDefib) {
            drawBlueLine(lat, lon);
            showRangeCircle(lat, lon);
        }
        if (isTouchTap(e)) openDetailsByTap();
    });

    // Hover: Details ab App-Zoom >= 18
    el.addEventListener('mouseenter', () => {
        if (State.map.getZoom() < 18) return;
        if (closeTimer) {
            clearTimeout(closeTimer);
            closeTimer = null;
        }
        if (marker.isTooltipOpen()) {
            State.openTooltipMarker = marker;
            return;
        }
        closeOtherOpenTooltip(marker);
        marker.openTooltip();
        State.openTooltipMarker = marker;
    });

    el.addEventListener('mouseleave', () => {
        if (State.map.getZoom() < 18) return;
        closeTimer = setTimeout(() => {
            marker.closeTooltip();
        }, 3000);
    });

    // Tastaturbedienung (Barrierefreiheit)
    const activateByKeyboard = () => {
        if (closeTimer) {
            clearTimeout(closeTimer);
            closeTimer = null;
        }
        closeOtherOpenTooltip(marker);
        State.keyboardTooltipMarker = marker;
        marker.openTooltip();
        State.openTooltipMarker = marker;
        if (!isStation && !isDefib) {
            drawBlueLine(lat, lon);
            showRangeCircle(lat, lon);
        }
        const photoHint = photoKeyboardHint(marker);
        const relayHint = !isStation && !isDefib ? t('relay_keyboard_hint') : '';
        const extraHints = [photoHint, relayHint].filter(Boolean).join(' ');
        announceStatus(getMarkerDetailsText(markerTitle, tags, clusterMembers) + (extraHints ? ` ${extraHints}` : ''));
    };

    el.addEventListener('keydown', (e) => {
        if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey) {
            if (marker.__ofmPhotoCtx?.photos?.length) {
                e.preventDefault();
                e.stopPropagation();
                openPhotoDialogFor(marker);
            }
            return;
        }
        if ((e.key === 's' || e.key === 'S') && !e.ctrlKey && !e.metaKey && !e.altKey) {
            if (!isStation && !isDefib) {
                e.preventDefault();
                e.stopPropagation();
                try { marker.closeTooltip(); } catch { /* ignore */ }
                import('./water-supply/map-relay.js')
                    .then((m) => m.openRelayFromWaterSource({ lat, lon, label: markerTitle }))
                    .catch((err) => console.warn('[Relay] Modul nicht geladen:', err?.message ?? err));
            }
            return;
        }
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        e.stopPropagation();
        activateByKeyboard();
    });

    State.markerLayer.addMarker(marker);
    State.markerCache.set(id, {
        marker,
        mode,
        type,
        tags,
        lat,
        lon,
        isStation,
        isDefib,
        isHydrantCluster,
        clusterCount,
        clusterMembers: isHydrantCluster ? clusterMembers : undefined,
    });
}


/**
 * Sicherheitsfunktion gegen Code-Injection (XSS)
 * Wandelt gefährliche Zeichen in harmlose HTML-Entities um.
 */
function escapeHtml(text) {
    if (text === null || text === undefined) return '';
    return String(text)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

// ---- Test-Exports (nur für Unit-Tests, nicht für die App) ----
export const _testing = {
    isFireStation,
    getElementLatLon,
    distanceMeters,
    countTags,
    clusterPOIs,
    clusterFireStations,
    onViewChange: null,
    poiCoverageMatchesMode
};
