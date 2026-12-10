/**
 * ==========================================================================================
 * DATEI: map.js
 * ZWECK: Karte und Marker (Mit Smart-Tooltips)
 * ==========================================================================================
 */

import { State } from './state.js';
import { readLocalPreference } from './local-preferences.js';
import { Config } from './config.js';
import { defaultLayerFor, resolveLayer } from './default-layer.js';
import { getElementLatLon } from './geometry.js';
import { t, getLang } from './i18n.js';
import { createCartoLogoControl } from './carto-logo.js';
import { fetchBoundaryData, fetchOSMData, retryPoiDelta } from './api.js';
import { isPipelineEligible, lon2tile, lat2tile, computeQueryZoom, isBoundaryElement } from './pipeline.js';
import { showNotification, announceStatus } from './ui.js';
import { createHydrantDownloadStatus } from './hydrant-download-status.js';
import { updateDataStatus, setDeltaRetryHandler } from './data-status.js';
import { getHydrantMarkerType, getMarkerSvg, getWaterMarkerKind } from './marker-symbols.js';
import { DEFAULT_BASEMAP_TILE_ERROR_CONFIG, monitorTileErrors } from './tile-error-monitor.js';
import { photoKindFor, decorateMarkerTooltip, openPhotoDialogFor, photoKeyboardHint } from './photos/photos.js';

let activeBaseTileLayer = null;
// Ebene "OpenFireMap" (Vektor, basemap-ofm.js): Vektor-Ebene, Fremdkarte darunter und deren Umschalter bei Kartenbewegung
let activeVectorLayer = null;
let activeUnderlayLayer = null;
let underlayMoveHandler = null;
let vectorRequestId = 0;
let stopActiveBaseTileMonitor = null;
// CARTO-Logo mit Link auf carto.com, solange eine CARTO-Vektorkarte sichtbar ist (conf.cartoLogo)
let cartoLogoControl = null;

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
    State.markerLayer = L.layerGroup();
    State.boundaryLayer = L.layerGroup();
    State.rangeLayerGroup = L.layerGroup();
    State.distanceLayerGroup = L.layerGroup(); // blaue Linie + Label

    // NEU: Wir initialisieren einen Cache für die Marker-Verwaltung.
    // Speichert: ID -> { marker: LeafletMarker, type: String, mode: String }
    State.markerCache = new Map();

    // Tooltip-State (global, weil Tooltips über viele Marker hinweg koordiniert werden müssen)
    // - openTooltipMarker: Referenz auf den Marker, dessen Tooltip gerade sichtbar ist.
    //   Damit erzwingen wir: "max. 1 Tooltip gleichzeitig".
    //   Öffnet ein neuer Tooltip, schließen wir den alten sofort.
    State.openTooltipMarker = null;
    // Marker, dessen Tooltip per Tastatur geöffnet wurde (darf auch unter Zoom 18 offen bleiben)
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

    // 1) Startposition bestimmen: Permalink-Hash > localStorage > Config-Default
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
    } else {
        // 1b) Fallback: letzte Position aus localStorage
        try {
            const savedView = localStorage.getItem('ofm_last_view');
            if (savedView) {
                const parsed = JSON.parse(savedView);
                if (Array.isArray(parsed.center) && parsed.center.length === 2 &&
                    typeof parsed.center[0] === 'number' && typeof parsed.center[1] === 'number' &&
                    typeof parsed.zoom === 'number') {
                    startCenter = parsed.center;
                    startZoom = parsed.zoom;
                }
            }
        } catch (e) {
            console.warn('Fehler beim Laden der letzten Position:', e);
        }
    }

    State.map = L.map('map', {
        zoomControl: false,
        preferCanvas: true, // <--- WICHTIG: Beschleunigt das Rendering massiv
        center: startCenter,
        zoom: startZoom,
        // Barrierefreiheit: Wer "Animationen reduzieren" eingestellt hat, bekommt keine Zoom-/Fade-Animationen
        zoomAnimation: !prefersReducedMotion(),
        fadeAnimation: !prefersReducedMotion(),
        markerZoomAnimation: !prefersReducedMotion(),
        // Auch das Nachlaufen (Trägheit) nach dem Ziehen ist eine JS-Animation, die das CSS nicht abschaltet
        inertia: !prefersReducedMotion()
    });

    // Leaflets Tastatursteuerung (Pfeiltasten), Popup-Autopan und panTo rufen panBy ohne "animate: false" auf.
    // Bei reduzierter Bewegung (zur Aufrufzeit geprüft) wird daraus ein direkter Sprung.
    const originalPanBy = State.map.panBy.bind(State.map);
    State.map.panBy = (offset, options) =>
        originalPanBy(offset, prefersReducedMotion() ? { ...options, animate: false } : options);

    State.boundaryLayer.addTo(State.map);
    State.rangeLayerGroup.addTo(State.map);
    State.distanceLayerGroup.addTo(State.map);
    State.markerLayer.addTo(State.map);

    setBaseLayer(resolveLayer(startLayer, startCenter[0], startCenter[1]));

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
        State.queryBounds = L.latLngBounds([[south, west], [north, east]]);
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

        // 0) BayernAtlas: Buttons ein-/ausblenden anhand der Bounding Box
        const center = State.map.getCenter();
        const bavariaBounds = L.latLngBounds([47.27, 8.97], [50.56, 13.84]);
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

    State.map.on('click', () => {
        if (!State.selection.active) {
            State.rangeLayerGroup.clearLayers();
            clearDistanceLine();
            // Per Tipp oder Tastatur geöffnete Details schließt ein Tipp auf die freie Karte (Hover-Tooltips schließt ihr Timer)
            if (State.keyboardTooltipMarker) {
                try { State.keyboardTooltipMarker.closeTooltip(); } catch { /* ignore */ }
            }
        }
    });

    // Zoom-Anzeige: bei jeder Zoomänderung und einmal sofort. Die Startposition (Permalink, gespeicherte Ansicht)
    // setzt schon der L.map-Konstruktor, bevor dieser Listener existiert; sonst bliebe der Platzhalter 14.0 aus index.html stehen.
    const updateZoomDisplay = () => {
        const el = document.getElementById('zoom-val');
        if (el) el.innerText = State.map.getZoom().toFixed(1);
    };
    State.map.on('zoom zoomend', updateZoomDisplay);
    updateZoomDisplay();

    // Initial load: 
    // Wir feuern 'moveend' SOFORT, damit Daten ohne Verzögerung geladen werden.
    State.map.fire('moveend');
}

function createBaseTileLayer(key) {
    const conf = Config.layers[key];
    const options = { attribution: conf.attr, maxZoom: conf.maxZoom };
    if (conf.subdomains) options.subdomains = conf.subdomains;
    if (conf.maxNativeZoom) options.maxNativeZoom = conf.maxNativeZoom;
    return L.tileLayer(conf.url, options);
}

/**
 * CARTO-Logo unten rechts über der Quellenangabe (Leaflet stapelt spätere Steuerelemente unten darüber). Ohne
 * Config.cartoLogo.src steht der Name als Text-Link da.
 */
function setCartoLogo(visible) {
    if (!visible) {
        cartoLogoControl?.remove();
        cartoLogoControl = null;
        return;
    }
    if (cartoLogoControl) return;
    cartoLogoControl = createCartoLogoControl().addTo(State.map);
}

function clearVectorBasemap() {
    vectorRequestId++;
    setCartoLogo(false);
    if (underlayMoveHandler) State.map.off('moveend', underlayMoveHandler);
    underlayMoveHandler = null;
    if (activeVectorLayer) {
        State.map.removeLayer(activeVectorLayer);
        State.map.attributionControl?.removeAttribution(activeVectorLayer.options.ofmAttribution);
    }
    activeVectorLayer = null;
    // Der CARTO-Untergrund der eigenen Karte ist (als Vektorkarte) keine Kachelebene: einzeln entfernen
    if (activeUnderlayLayer && State.map.hasLayer(activeUnderlayLayer)) State.map.removeLayer(activeUnderlayLayer);
    activeUnderlayLayer = null;
}

/**
 * Ebene "OpenFireMap": Vektorkarte (nachgeladen) in eigenem Pane über den Kacheln, die CARTO-Vektorkarte (conf.underlay)
 * darunter nur, solange der Ausschnitt über das Rechteck der Basiskarte hinausragt; scheitert sie (Stil, WebGL), ihr
 * Raster-Zwilling. Fehlt die Basiskarte selbst, erscheint die CARTO-Karte allein (mit ihren eigenen Rückfällen).
 */
async function setVectorBaseLayer(key, conf) {
    const requestId = vectorRequestId;
    const underlayConf = Config.layers[conf.underlay];

    let mod = null;
    let created = null;
    try {
        mod = await import('./basemap-ofm.js');
        if (requestId !== vectorRequestId) return;
        if (!State.map.getPane('ofmVector')) {
            const pane = State.map.createPane('ofmVector');
            pane.style.zIndex = '250'; // über tilePane (200), unter Grenzen/Markern (overlayPane 400)
            pane.style.pointerEvents = 'none';
        }
        created = await mod.createOfmBasemapLayer({ pane: 'ofmVector', ofmAttribution: conf.attr }, conf.night === true);
    } catch (err) {
        console.warn('[basemap] OpenFireMap-Ebene nicht geladen:', err);
    }
    if (requestId !== vectorRequestId) return;

    // Basiskarte nicht veröffentlicht, Laden oder WebGL gescheitert: nur die CARTO-Karte, mit ihrer eigenen Quellenangabe
    const fallbackToUnderlay = () => setCartoVectorLayer(key, underlayConf);

    if (!created) {
        await fallbackToUnderlay();
        return;
    }
    try {
        created.layer.addTo(State.map);
    } catch (err) {
        console.warn('[basemap] OpenFireMap-Ebene konnte nicht gestartet werden:', err);
        try {
            if (State.map.hasLayer(created.layer)) State.map.removeLayer(created.layer);
        } catch {
            // Teilweise initialisierte Ebene ignorieren
        }
        activeVectorLayer = null;
        await fallbackToUnderlay();
        return;
    }
    activeVectorLayer = created.layer;
    // Die Leaflet-Anbindung nennt nur die Quellen des Stils; OSM und Protomaps kommen aus der Ebenen-Konfiguration
    State.map.attributionControl?.addAttribution(conf.attr);

    // Untergrund: erst beim ersten Bedarf erzeugen, danach je nach Ausschnitt hinzufügen/entfernen. Quellenangabe nur
    // CARTO (OSM steht schon bei der eigenen Karte), Logo nur, solange die CARTO-Vektorkarte sichtbar ist.
    let underlay = null;
    let underlayIsVector = false;
    let creating = null;
    let wanted = false;
    const useRasterTwin = () => {
        const tile = createBaseTileLayer(underlayConf.exportLayer);
        tile.options.attribution = conf.underlayAttr;
        return tile;
    };
    const watch = (layer) => {
        stopActiveBaseTileMonitor?.();
        stopActiveBaseTileMonitor = monitorTileErrors(layer, {
            ...DEFAULT_BASEMAP_TILE_ERROR_CONFIG,
            isActive: () => State.activeLayerKey === key && activeUnderlayLayer === layer && State.map.hasLayer(layer),
            onUnavailable: showBasemapUnavailableAlert,
        });
    };
    const ensureUnderlay = () => {
        creating ??= (async () => {
            let layer;
            try {
                const cmod = await import('./basemap-carto.js');
                layer = await cmod.createCartoVectorLayer({ ...underlayConf, attr: conf.underlayAttr }, {}, { getLang });
                underlayIsVector = true;
            } catch (err) {
                console.warn('[basemap] CARTO-Untergrund als Vektorkarte nicht geladen, nutze Raster:', err);
                layer = useRasterTwin();
                underlayIsVector = false;
            }
            return layer;
        })();
        return creating;
    };
    const showUnderlay = async () => {
        const layer = await ensureUnderlay();
        if (requestId !== vectorRequestId || !wanted) return;
        if (underlay !== layer) {
            underlay = layer;
            activeUnderlayLayer = layer;
            watch(layer);
        }
        if (State.map.hasLayer(underlay)) return;
        try {
            underlay.addTo(State.map);
        } catch (err) {
            if (!underlayIsVector) throw err;
            console.warn('[basemap] CARTO-Untergrund konnte nicht gestartet werden, nutze Raster:', err);
            try {
                if (State.map.hasLayer(underlay)) State.map.removeLayer(underlay);
            } catch {
                // Teilweise initialisierte Ebene ignorieren
            }
            underlayIsVector = false;
            const tile = useRasterTwin();
            creating = Promise.resolve(tile);
            underlay = tile;
            activeUnderlayLayer = tile;
            watch(tile);
            tile.addTo(State.map);
        }
        if (underlayIsVector) setCartoLogo(true);
    };
    const hideUnderlay = () => {
        if (underlay && State.map.hasLayer(underlay)) State.map.removeLayer(underlay);
        setCartoLogo(false);
    };

    const sync = () => {
        const b = State.map.getBounds();
        wanted = mod.needsUnderlay({ south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() }, created.bounds);
        if (wanted) {
            showUnderlay().catch((err) => console.warn('[basemap] CARTO-Untergrund nicht angezeigt:', err));
        } else {
            hideUnderlay();
        }
    };
    underlayMoveHandler = sync;
    State.map.on('moveend', sync);
    sync();
}

/**
 * CARTO-Vektorkarte (Voyager, Positron, Dark Matter; basemap-carto.js). Scheitern Stil oder WebGL, erscheint der
 * Raster-Zwilling derselben Karte (conf.exportLayer) mit einem Hinweis; ein anderer Anbieter wird nie gewählt.
 * Schnelle Wechsel: vectorRequestId verwirft überholte Ladevorgänge, bevor eine Ebene (und ihr WebGL-Kontext) entsteht.
 */
async function setCartoVectorLayer(key, conf) {
    const requestId = vectorRequestId;
    let layer = null;
    try {
        const mod = await import('./basemap-carto.js');
        if (requestId !== vectorRequestId) return;
        layer = await mod.createCartoVectorLayer(conf, {}, { lang: getLang() });
    } catch (err) {
        console.warn('[basemap] CARTO-Vektorkarte nicht geladen:', err);
    }
    if (requestId !== vectorRequestId) return;

    if (layer) {
        try {
            layer.addTo(State.map);
        } catch (err) {
            console.warn('[basemap] CARTO-Vektorkarte konnte nicht gestartet werden:', err);
            try {
                if (State.map.hasLayer(layer)) State.map.removeLayer(layer);
            } catch {
                // Teilweise initialisierte Ebene ignorieren
            }
            layer = null;
        }
    }

    if (!layer) {
        const tileLayer = createBaseTileLayer(conf.exportLayer);
        activeBaseTileLayer = tileLayer;
        stopActiveBaseTileMonitor = monitorTileErrors(tileLayer, {
            ...DEFAULT_BASEMAP_TILE_ERROR_CONFIG,
            isActive: () => State.activeLayerKey === key && activeBaseTileLayer === tileLayer,
            onUnavailable: showBasemapUnavailableAlert,
        });
        tileLayer.addTo(State.map);
        showNotification(t('basemap_vector_fallback'), 6000, 'warning');
        return;
    }

    activeVectorLayer = layer;
    // Einzelne fehlende Kacheln lösen nichts aus, erst mehrere verschiedene im Zeitfenster (wie bei Rasterebenen)
    stopActiveBaseTileMonitor = monitorTileErrors(layer, {
        ...DEFAULT_BASEMAP_TILE_ERROR_CONFIG,
        isActive: () => State.activeLayerKey === key && activeVectorLayer === layer,
        onUnavailable: showBasemapUnavailableAlert,
    });
    if (conf.cartoLogo) setCartoLogo(true);
}

export function setBaseLayer(requestedKey) {
    const c = State.map.getCenter();
    const key = resolveLayer(requestedKey, c.lat, c.lng);
    State.activeLayerKey = key;
    hideBasemapUnavailableAlert();
    stopActiveBaseTileMonitor?.();
    stopActiveBaseTileMonitor = null;
    clearVectorBasemap();
    State.map.eachLayer(layer => {
        if (layer instanceof L.TileLayer) State.map.removeLayer(layer);
    });
    const conf = Config.layers[key];
    if (conf.vector === 'carto') {
        setCartoVectorLayer(key, conf).catch((err) => {
            console.warn('[basemap] Unerwarteter Fehler beim Laden der CARTO-Vektorkarte:', err);
        });
        finishBaseLayerSwitch(key);
        return;
    }
    if (conf.vector) {
        setVectorBaseLayer(key, conf).catch((err) => {
            console.warn('[basemap] Unerwarteter Fehler beim Laden der Vektor-Ebene:', err);
        });
        finishBaseLayerSwitch(key);
        return;
    }
    activeBaseTileLayer = createBaseTileLayer(key);
    const tileLayer = activeBaseTileLayer;
    stopActiveBaseTileMonitor = monitorTileErrors(tileLayer, {
        ...DEFAULT_BASEMAP_TILE_ERROR_CONFIG,
        isActive: () => State.activeLayerKey === key && activeBaseTileLayer === tileLayer,
        onUnavailable: showBasemapUnavailableAlert,
    });
    tileLayer.addTo(State.map);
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

    State.boundaryLayer.eachLayer(layer => {
        if (layer instanceof L.Polyline) {
            layer.setStyle({ color: boundsColor, weight: boundsWeight });
        }
    });

    // Permalink aktualisieren (Layer hat sich geändert)
    updatePermalink();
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
    let html = `<div class="p-2 min-w-[200px]"><div class="font-bold text-sm border-b border-white/20 pb-1 mb-2 text-blue-400">${clusterMembers.length} ${t('cluster_info')}</div><div class="flex flex-col gap-3">`;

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
    if (State.selection.rect && State.map && !State.selection.finalBounds) State.map.removeLayer(State.selection.rect);
    if (!State.selection.finalBounds) State.selection.rect = null;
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

// Kreis-Funktion (jetzt mit Config-Farbe)
export function showRangeCircle(lat, lon) {
    State.rangeLayerGroup.clearLayers();
    const currentZoom = State.map.getZoom();

    if (currentZoom < 16) return;

    L.circle([lat, lon], {
        color: Config.colors.rangeCircle,
        fillColor: Config.colors.rangeCircle,
        fillOpacity: 0.15,
        radius: 100,
        weight: 2,
        dashArray: '5, 8',
        interactive: false
    }).addTo(State.rangeLayerGroup);

    // Bei < 17 nur den Kreis (Label wäre zu störend / würde überlappen)
    if (currentZoom >= 17) {
        // Berechne den genauen Punkt für das Label: 11 Uhr Position auf der Linie (Radius = 100m)
        // 11 Uhr bedeutet: -30° (oder 330°) Richtung Nord-West
        // dy (Nord) = 100m * cos(30°) ≈ 86.6m
        // dx (West) = 100m * sin(-30°) = -50m
        const latRad = lat * (Math.PI / 180);
        const mPerDegLat = 111320; // 1° Latitude = ~111.32 km überall
        const mPerDegLon = 111320 * Math.cos(latRad); // 1° Longitude = schrumpft je nach Breitengrad
        
        const latOffset = 86.6 / mPerDegLat;
        const lonOffset = -50 / mPerDegLon;

        // Marker für das Text-Label genau auf der Kreislinie bei 11 Uhr
        L.marker([lat + latOffset, lon + lonOffset], { opacity: 0, interactive: false })
            .addTo(State.rangeLayerGroup)
            .bindTooltip('100 m', {
                permanent: true,
                direction: 'center',
                className: 'range-label',
                offset: [0, 0]
            })
            .openTooltip();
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

    // Linie zeichnen
    L.polyline([[startLat, startLon], [targetLat, targetLon]], {
        color: '#3b82f6', // tailwind blue-500
        weight: 3,
        dashArray: '5, 8',
        interactive: false
    }).addTo(State.distanceLayerGroup);

    // Label zeichnen (Text mit Shadow statt weißer Box, leicht verschoben)
    const midLat = (startLat + targetLat) / 2;
    const midLon = (startLon + targetLon) / 2;

    const labelIcon = L.divIcon({
        className: 'distance-label-icon',
        html: `<div style="padding: 2px 6px; font-size: 13px; font-weight: 800; color: #1d4ed8; white-space: nowrap; transform: translate(-50%, -120%); text-shadow: -1px -1px 0 #fff, 1px -1px 0 #fff, -1px 1px 0 #fff, 1px 1px 0 #fff; pointer-events: none;">${dist} m</div>`,
        iconSize: [0, 0]
    });

    L.marker([midLat, midLon], { icon: labelIcon, interactive: false }).addTo(State.distanceLayerGroup);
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
    // ------------------------------------------------------------
    // Pre-Processing: intelligentes Clustering NUR für Feuerwehrwachen
    // ------------------------------------------------------------
    // Wir clustern hier bewusst VOR dem Rendering, damit:
    // - alle nachfolgenden Logiken (Zoom-Filter, Diffing, Tooltip, etc.) unverändert bleiben
    // - nur amenity=fire_station betroffen ist
    // - Hydranten/Defis/Wasserstellen/Sirenen etc. exakt so bleiben, wie sie aus Overpass kommen
    const preprocessedElements = clusterFireStations(elements, 150);

    // POI-Clustering: Hydranten/Wasserstellen < 5m auf Z17/Z18 bündeln
    const displayElements = clusterPOIs(preprocessedElements, zoom, 5);

    // 1. Vorbereitung: Welche Marker sollen aktuell angezeigt werden?
    // Wir sammeln hier nur die Daten, wir zeichnen noch nicht.
    const markersToKeep = new Set();
    const renderedLocations = []; // Für die Duplikat-Prüfung (z.B. bei Wachen)

    displayElements.forEach(el => {
        const tags = el.tags || {};
        const id = osmKey(el); // Stabiler Key: type:id

        // --- A. Datenvalidierung ---
        const position = getElementLatLon(el);
        if (!position) return;
        const { lat, lon } = position;

        // --- B. Typ-Bestimmung ---
        const isStation = tags.amenity === 'fire_station' || tags.building === 'fire_station';
        const isDefib = tags.emergency === 'defibrillator';
        // Fallback für Typen
        let type = isStation ? 'station' : (isDefib ? 'defibrillator' : (tags['fire_hydrant:type'] || tags.emergency));
        type = getHydrantMarkerType(type, tags);

        // --- C. Zoom-Filter (Sichtbarkeit) ---
        // Stationen ab Zoom 12, Hydranten/Defis ab Zoom 15
        if (isStation && zoom < 12) return;
        if (!isStation && !isDefib && zoom < 15) return;
        if (isDefib && zoom < 15) return;

        // --- E. Duplikat-Check für Stationen (Räumliche Nähe) ---
        const alreadyDrawn = renderedLocations.some(loc => Math.abs(loc.lat - lat) < 0.0001 && Math.abs(loc.lon - lon) < 0.0001);
        if (isStation && alreadyDrawn) return;
        if (isStation) renderedLocations.push({ lat, lon });

        // --- F. Darstellungs-Modus bestimmen ---
        // Wir müssen wissen, ob der Marker als "Punkt" oder als "SVG-Icon" dargestellt werden soll.
        // Das ändert sich je nach Zoomstufe.
        let mode;
        if (isStation) {
            mode = (zoom < 14) ? 'dot' : 'svg';
        } else if (isDefib) {
            mode = (zoom < 17) ? 'dot' : 'svg';
        } else {
            // Hydranten etc.
            mode = (zoom < 17) ? 'dot' : 'svg';
        }

        // Wir merken uns, dass diese ID in diesem Durchlauf gültig ist
        markersToKeep.add(id);

        // WICHTIGER FIX: Wenn dieses Element ein Master-Cluster ist, 
        // müssen wir AUCH die IDs aller Kandidaten-Mitglieder in markersToKeep eintragen.
        // Andernfalls löscht der Garbage-Collector nachher die gecachten Dot-Marker der
        // Kandidaten, was beim Rauszoomen zu massivem Flackern und Fehl-Rendern führt, 
        // weil die Map denkt, sie seien gelöscht worden.
        if (el.isHydrantCluster && el.clusterMembers) {
            el.clusterMembers.forEach(member => {
                const memberId = `${member.type || 'node'}:${member.id}`;
                markersToKeep.add(memberId);

                // Wir müssen auch sicherstellen, dass die Kandidaten-Einträge im Cache
                // gelöscht werden, damit sie optisch verschwinden und Platz für das Badge machen.
                // Nur der Master darf "überleben" und gezeichnet werden.
                if (memberId !== id && State.markerCache.has(memberId)) {
                    const cachedCand = State.markerCache.get(memberId);
                    State.markerLayer.removeLayer(cachedCand.marker);
                    State.markerCache.delete(memberId);
                }
            });
        }

        // --- G. DIFFING LOGIK (Das Herzstück) ---

        // Prüfen, ob wir den Marker schon haben
        const cached = State.markerCache.get(id);

        // Position und Tags gehören zum Marker (Lage, Symbol, Tooltip). Ändert ein Overpass-Delta
        // ein Objekt mit gleicher OSM-ID, muss der Marker neu gezeichnet werden.
        const sameContent = cached && cached.lat === lat && cached.lon === lon && sameTags(cached.tags, tags) &&
            sameClusterMembers(cached.clusterMembers, el.isHydrantCluster ? el.clusterMembers : undefined);

        // Fall 1: Marker existiert UND Modus (Dot vs SVG), Cluster-Status und Inhalt sind unverändert
        if (cached &&
            sameContent &&
            cached.mode === mode &&
            cached.isHydrantCluster === el.isHydrantCluster &&
            cached.clusterCount === el.clusterCount) {
            // Nichts tun! Der Marker bleibt einfach auf der Karte.
            // Das verhindert das Flackern und spart Rechenleistung.
            return;
        }

        // Fall 2: Marker existiert, aber Modus, Cluster-Status oder Inhalt hat sich geändert
        if (cached) {
            // Alten Marker entfernen, da er neu gezeichnet werden muss
            State.markerLayer.removeLayer(cached.marker);
            State.markerCache.delete(id);
        }

        // Fall 3: Marker ist neu (oder wurde gerade in Fall 2 gelöscht) -> Neu erstellen
        createAndAddMarker(id, lat, lon, type, tags, mode, zoom, isStation, isDefib, el.isHydrantCluster, el.clusterCount, el.clusterMembers);
    });

    // --- H. AUFRÄUMEN (Garbage Collection) ---
    // Wir entfernen alle Marker von der Karte, die im aktuellen Datensatz NICHT mehr vorkommen.
    // Bei partiellen Zwischen-Renderings wird das Aufräumen übersprungen, um Flackern zu verhindern.
    if (!isPartial) {
        for (const [id, entry] of State.markerCache) {
            if (!markersToKeep.has(id)) {
                State.markerLayer.removeLayer(entry.marker);
                State.markerCache.delete(id);
            }
        }
    }
    // Modus „Fehlende Fotos“ (photo-gaps-mode.js) setzt die Zustände an neu gezeichneten Markern
    if (typeof window !== 'undefined') window.dispatchEvent?.(new CustomEvent('ofm:markersrendered'));
}

export function renderBoundaries(elements, zoom) {
    State.boundaryLayer.clearLayers();
    if (!Array.isArray(elements) || elements.length === 0 || zoom < 14) return;

    const isSat = (State.activeLayerKey === 'satellite');
    const bColor = isSat ? Config.colors.boundsSatellite : State.activeLayerKey === 'ofm_night' ? Config.colors.boundsNight : Config.colors.bounds;
    const bWeight = isSat ? 3 : 1;

    for (const el of elements) {
        if (!isBoundaryElement(el)) continue;

        const latlngs = el.geometry.map(p => [p.lat, p.lon]);
        L.polyline(latlngs, {
            color: bColor,
            weight: bWeight,
            dashArray: '10, 10',
            opacity: 0.7
        }).addTo(State.boundaryLayer);
    }
}

/**
 * Hilfsfunktion zum Erstellen eines einzelnen Markers.
 * Ausgelagert für bessere Lesbarkeit.
 */
function createAndAddMarker(id, lat, lon, type, tags, mode, zoom, isStation, isDefib, isHydrantCluster, clusterCount, clusterMembers) {
    let marker;
    let iconHtml;
    let className = '';
    let size = [28, 28];
    let zIndex;

    // 1. Icon Konfiguration basierend auf Modus
    if (mode === 'dot') {
        // Kleine Punkte für niedrige Zoomstufen. Sie sind ohne Name und in großer Zahl da, daher kein Tab-Stopp
        // (keyboard: false); erreichbar sind die Objekte per Tastatur ab dem Symbol-Modus (Zoom 17).
        if (isStation) {
            marker = L.marker([lat, lon], { keyboard: false, icon: L.divIcon({ html: '<div class="station-square"></div>', iconSize: [10, 10] }) });
        } else if (isDefib) {
            marker = L.marker([lat, lon], { keyboard: false, icon: L.divIcon({ className: 'defib-dot', iconSize: [10, 10] }) });
        } else {
            // Wasser/Hydranten Unterscheidung für Dots
            const isWater = Boolean(getWaterMarkerKind(type, tags));
            className = isWater ? 'tank-dot' : 'hydrant-dot';
            marker = L.marker([lat, lon], { keyboard: false, icon: L.divIcon({ className, iconSize: [10, 10] }) });
        }
    } else {
        if (isStation) {
            size = [32, 32]; zIndex = 1000;
        } else if (isDefib) {
            size = [28, 28]; zIndex = 2000;
        } else {
            zIndex = 0;
            // Falls keines davon, bleibt size auf [28, 28] vom Standard oben
        }

        // Übersteuerung für Clustering
        const finalType = isHydrantCluster ? 'cluster_badge' : type;
        iconHtml = getMarkerSvg(finalType, size[0], clusterCount, tags); // Explicit Pixel Size übergeben
        className = 'icon-container';

        marker = L.marker([lat, lon], {
            icon: L.divIcon({ className, html: iconHtml, iconSize: size }),
            zIndexOffset: zIndex
        });

        // Klick-Event für Hydranten-Radius
        if (!isStation && !isDefib) {
            marker.on('click', (e) => {
                L.DomEvent.stopPropagation(e);
                showRangeCircle(lat, lon);
            });
        }
    }

    // 2. Tooltip Logik (Smart Tooltips ab Zoom-Level 18)
    if (marker && className === 'icon-container') {
        // Tooltip-Inhalt einmalig binden; öffnen/schließen wir per Event-Logik

        /**
         * ----------------------------------------------------------------------------------
         * SMART-TOOLTIP-LOGIK
         * ----------------------------------------------------------------------------------
         * Anforderungen:
         * 1) Tooltip öffnet bei Mouseover (nicht bei Klick).
         *    Klick bleibt frei für andere Features (z.B. 100 m Radius um die Position).
         * 2) Tooltip bleibt offen, solange der User:
         *    - auf dem Marker ist ODER
         *    - mit der Maus im Tooltip selbst steht (Tooltip ist "interactive").
         * 3) Wenn der User raus geht, schließt der Tooltip nach 3 Sekunden.
         *    (kleiner Puffer, damit man den Tooltip bequem "anfahren" kann).
         * 4) Es darf immer nur ein Tooltip offen sein:
         *    Öffnet ein neuer Tooltip, schließen wir den vorherigen sofort.
         *
         * Performance-Hinweis:
         * Kommentare kosten keine Laufzeit. Die Event-Handler bleiben klein,
         * und wir binden Tooltip-DOM-Listener pro Tooltip-Container nur einmal.
         */

        marker.unbindTooltip();
        const markerTitle = getMarkerLabel({ type, tags, isStation, isDefib, isHydrantCluster, clusterCount });
        const relayBtnHtml = !isStation && !isDefib
            ? `<div class="ofm-relay-row px-2 pb-2"><button type="button" data-ofm-relay="1"`
              + ` class="w-full flex items-center justify-center gap-1.5 rounded-lg bg-slate-100 hover:bg-red-50 text-slate-800 hover:text-red-700 border border-slate-300 text-xs font-semibold px-2 py-1 focus:outline-hidden focus:ring-2 focus:ring-red-300">`
              + `<span>${escapeHtml(t('relay_from_here'))}</span></button></div>`
            : '';
        const tooltipHtml = generateTooltip(tags, clusterMembers) + relayBtnHtml;
        // Objektfotos: Kontext für den Knopf „Fotos in der Nähe“ (photos.js ergänzt den Tooltip beim Öffnen)
        marker.__ofmPhotoCtx = {
            lat,
            lon,
            kind: photoKindFor({ isStation, isDefib, tags }),
            title: markerTitle,
            baseHtml: tooltipHtml
        };
        marker.bindTooltip(tooltipHtml, {
            interactive: true,
            permanent: false,
            direction: 'top',
            opacity: 0.95
        });

        // Timer-Handle für das verzögerte Schließen (3 s).
        // Wir verwenden setTimeout statt "sofort schließen", weil das UX-mäßig
        // sonst nervt: Marker verlassen -> Tooltip wäre weg, bevor man ihn erreicht.
        let closeTimer = null;

        // Nur ein Tooltip gleichzeitig offen:
        // - Wenn bereits ein Tooltip offen ist (State.openTooltipMarker),
        //   schließen wir ihn, sobald ein anderer Marker seinen Tooltip öffnen will.
        // - Wenn der "neue" Marker identisch ist, tun wir nichts.
        const closeOtherOpenTooltip = (currentMarker) => {
            const openMarker = State.openTooltipMarker;
            if (!openMarker) return;
            if (openMarker === currentMarker) return;
            try { openMarker.closeTooltip(); } catch { /* ignore */ }
            State.openTooltipMarker = null;
        };

        // Alte Listener sicher entfernen, damit wir nichts stapeln
        marker.off('mouseover');
        marker.off('mouseout');
        marker.off('tooltipopen');
        marker.off('tooltipclose');
        // Leaflet hängt standardmäßig auch ein Click-Handler für Tooltips an (besonders relevant auf Touch-Geräten).
        // Das kollidiert bei uns mit "Click = 100 m Radius" und mit "Tooltip nur per Hover".
        // Daher: alle Click-Listener entfernen und unseren Radius-Click danach gezielt wieder anbinden.
        marker.off('click');

        // Touch-Geräte kennen kein Darüberfahren: Dort öffnet ein Tipp die Details, ab Zoom 17 wie per Tastatur.
        // Mit der Maus bleibt es bei „Details beim Darüberfahren ab Zoom 18“, der Klick zeichnet nur Radius und Linie.
        const isTouchTap = (e) => {
            const oe = e?.originalEvent;
            if (oe && typeof oe.pointerType === 'string' && oe.pointerType) return oe.pointerType !== 'mouse';
            if (oe?.sourceCapabilities?.firesTouchEvents) return true;
            return typeof window !== 'undefined' && !!window.matchMedia?.('(hover: none)').matches;
        };
        const openDetailsByTap = () => {
            if (State.map.getZoom() < 17) return;
            if (closeTimer) {
                clearTimeout(closeTimer);
                closeTimer = null;
            }
            closeOtherOpenTooltip(marker);
            // „Ausdrücklich geöffnet“ wie per Tastatur: tooltipopen lässt den Tooltip dann auch unter Zoom 18 offen
            State.keyboardTooltipMarker = marker;
            marker.openTooltip();
            State.openTooltipMarker = marker;
        };

        // Klick: 100 m Radius und Distanz-Linie (Hydranten/Wasser), auf Touch-Geräten zusätzlich die Details.
        marker.on('click', (e) => {
            L.DomEvent.stopPropagation(e);
            if (!isStation && !isDefib) {
                drawBlueLine(lat, lon); // Update Linie
                showRangeCircle(lat, lon);
            }
            if (isTouchTap(e)) openDetailsByTap();
        });


        // Mouseover auf den Marker: Tooltip sofort öffnen (ab Zoom >= 18).
        // Wichtig: Das passiert unabhängig vom Klick-Handling (Radius etc.).
        marker.on('mouseover', function () {
            if (State.map.getZoom() < 18) return;

            if (closeTimer) {
                clearTimeout(closeTimer);
                closeTimer = null;
            }
            // Schon offen (auch Mausereignisse aus dem Tooltip landen hier): nicht neu öffnen. Leaflet schriebe den
            // Inhalt neu; iOS wertet eine Änderung beim mouseover als „Darüberfahren“ und löst den Klick nicht aus.
            if (this.isTooltipOpen()) {
                State.openTooltipMarker = this;
                return;
            }
            closeOtherOpenTooltip(this);
            this.openTooltip();
            State.openTooltipMarker = this;
        });

        // Mouseout vom Marker: Tooltip nicht sofort schließen,
        // sondern nach 3 s. Der Timer wird abgebrochen, wenn der User
        // in den Tooltip fährt (mouseenter auf Tooltip-DOM).
        marker.on('mouseout', function () {
            if (State.map.getZoom() < 18) return;

            closeTimer = setTimeout(() => {
                this.closeTooltip();
            }, 3000);
        });

        // Tooltip-DOM ist sichtbar:
        // - Hier greifen wir den Tooltip-Container ab, um 'mouseenter'/'mouseleave'
        //   direkt auf dem Tooltip zu hören (nicht nur auf dem Marker).
        // - So bleibt der Tooltip offen, während man ihn liest oder anklickt.
        // - Gleichzeitig erzwingen wir die "nur ein Tooltip offen"-Regel auch dann,
        //   wenn Leaflet den Tooltip aus anderen Gründen öffnet (Touch/Keyboard).
        marker.on('tooltipopen', function (e) {
            // Tooltips gibt es nur ab Zoom-Level 18. Falls Leaflet ihn aus anderen Gründen öffnet: sofort schließen.
            // Ausnahme: per Tastatur geöffnet (Enter/Leertaste), dort gilt der Symbol-Modus ab Zoom 17.
            if (State.map.getZoom() < 18 && State.keyboardTooltipMarker !== marker) {
                try { marker.closeTooltip(); } catch { /* ignore */ }
                return;
            }
            // Tooltip kann auch über Touch / Keyboard öffnen: Regel trotzdem durchziehen.
            closeOtherOpenTooltip(marker);
            State.openTooltipMarker = marker;
            decorateMarkerTooltip(marker);

            const tooltipNode = e?.tooltip?._container;
            if (!tooltipNode) return;

            // Listener nur einmal pro Tooltip-Container binden.
            // Ohne diese Flagge würden wir bei jedem tooltipopen erneut Listener anheften
            // und der Timer würde mehrfach feuern (klassischer Event-Leak).
            if (tooltipNode.__ofmBound) return;
            tooltipNode.__ofmBound = true;

            L.DomEvent.on(tooltipNode, 'mouseenter', () => {
                if (closeTimer) {
                    clearTimeout(closeTimer);
                    closeTimer = null;
                }
            });

            L.DomEvent.on(tooltipNode, 'mouseleave', () => {
                closeTimer = setTimeout(() => {
                    marker.closeTooltip();
                }, 3000);
            });

            // Knopf „Schlauchleitung von hier“ (lazy-loaded erst beim Klick)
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
        });
        // Tooltip schließt (egal wodurch): Aufräumen.
        // - globalen "openTooltipMarker" zurücksetzen, falls er auf diesen Marker zeigt
        // - laufenden closeTimer abbrechen
        marker.on('tooltipclose', function () {
            if (State.openTooltipMarker === marker) {
                State.openTooltipMarker = null;
            }
            if (State.keyboardTooltipMarker === marker) {
                State.keyboardTooltipMarker = null;
            }
            if (closeTimer) {
                clearTimeout(closeTimer);
                closeTimer = null;
            }
        });

        // --- Tastaturbedienung (Barrierefreiheit) ---
        // Enter/Leertaste auf dem fokussierten Marker: Details öffnen (wie Hover), bei Hydranten zusätzlich
        // Radius und Distanz-Linie (wie Klick) und die Details als Text ansagen. Escape schließt (closeMapOverlays).
        const label = getMarkerLabel({ type, tags, isStation, isDefib, isHydrantCluster, clusterCount });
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
            announceStatus(getMarkerDetailsText(label, tags, clusterMembers) + (extraHints ? ` ${extraHints}` : ''));
        };

        marker.on('add', () => {
            const el = marker.getElement();
            if (!el || el.__ofmKeyBound) return;
            el.__ofmKeyBound = true;
            el.setAttribute('aria-label', label);
            // keydown mit preventDefault verhindert Leaflets eigenen keypress-Klick: kein doppeltes Auslösen
            L.DomEvent.on(el, 'keydown', (e) => {
                // Taste F: Objektfotos in der Nähe (angesagt, sobald der Tooltip den Knopf zeigt)
                if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey) {
                    if (marker.__ofmPhotoCtx?.photos?.length) {
                        L.DomEvent.preventDefault(e);
                        L.DomEvent.stopPropagation(e);
                        openPhotoDialogFor(marker);
                    }
                    return;
                }
                // Taste S: Schlauchleitung von dieser Wasserentnahmestelle starten (Barrierefreiheit)
                if ((e.key === 's' || e.key === 'S') && !e.ctrlKey && !e.metaKey && !e.altKey) {
                    if (!isStation && !isDefib) {
                        L.DomEvent.preventDefault(e);
                        L.DomEvent.stopPropagation(e);
                        try { marker.closeTooltip(); } catch { /* ignore */ }
                        import('./water-supply/map-relay.js')
                            .then((m) => m.openRelayFromWaterSource({ lat, lon, label: markerTitle }))
                            .catch((err) => console.warn('[Relay] Modul nicht geladen:', err?.message ?? err));
                    }
                    return;
                }
                if (e.key !== 'Enter' && e.key !== ' ') return;
                L.DomEvent.preventDefault(e);
                L.DomEvent.stopPropagation(e);
                activateByKeyboard();
            });
        });

    }

    // 3. Marker zur Karte hinzufügen
    if (marker) {
        marker.addTo(State.markerLayer);

        // 4. In den Cache speichern (inkl. Tags, damit wir später nicht raten müssen)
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
            clusterMembers: isHydrantCluster ? clusterMembers : undefined
        });
    }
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
