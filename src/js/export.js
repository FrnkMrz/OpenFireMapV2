/**
 * ==========================================================================================
 * DATEI: export.js
 * ZWECK: Exportiert die Karte als Bild (PNG) oder Daten (GPX)
 * ==========================================================================================
 * * LERN-ZIELE DIESER DATEI:
 * 1. Mathematik: Wie rechnet man Längen- und Breitengrade in Pixel um? (Mercator-Projektion)
 * 2. Canvas API: Wie nutzt man Clipping (ctx.clip), um überstehende Linien abzuschneiden?
 * 3. Asynchronität: Wie lädt man hunderte Kacheln gleichzeitig?
 * 4. Reverse Geocoding: Wie finden wir den Ortsnamen für den Titel heraus?
 */

import { State } from "./state.js";
import { Config } from "./config.js";
import { createGeoBounds, normalizeBounds } from "./geo-bounds.js";
import { fetchDataForExport } from "./api.js";
import { waitForPendingBuffers, isBoundaryElement } from "./pipeline.js";
import { t, getLang } from "./i18n.js";
import { showNotification, hideNotification, toggleExportMenu } from "./ui.js";
import { rectSizeKm, isRectWithinKm, clampOffsetToKm, getElementLatLon } from "./geometry.js";
import { cancelSelectionMode } from "./map.js";
import { loadCartoLogoImage, drawCartoLogo } from "./carto-logo.js";
import { getHydrantMarkerType, getWaterMarkerKind } from "./marker-symbols.js";
import { jsPDF } from "jspdf";
import { applyPrintTone, monochromeToneFor } from "./print-tone.js";
import { tileRectToBounds } from "./basemap-export-plan.js";
import { photoStatesForExport, photoGapKey } from "./photos/photo-gaps-mode.js";
import { GAP_MISSING, GAP_PRESENT, GAP_UNKNOWN, combineGapStates } from "./photos/photo-gaps.js";

// Ebene des Exports = gewählte Ebene. Vektor-Ebenen (z. B. "ofm") zeichnet basemap-ofm.js; ihre Raster-Ebene
// "exportLayer" dient als Untergrund außerhalb der Datei und als Rückfall, wenn das Zeichnen scheitert.
function exportLayerKey() {
  return Config.layers[State.activeLayerKey] ? State.activeLayerKey : Config.defaultLayer;
}

const OSM_DATA_ATTRIBUTION = "© OpenStreetMap contributors (ODbL; https://www.openstreetmap.org/copyright)";

function exportFilenameTitle(title) {
  return (title || "OpenFireMap_Export").replace(/[\s.:/\\]/g, "_");
}

async function resolveExportTitle(bounds, signal) {
  const entered = document.getElementById("export-confirm-title")?.value?.trim();
  if (entered) return entered;
  const center = bounds.getCenter();
  return fetchLocationTitle(center.lat, center.lng, signal);
}

/**
 * Generiert den Dateinamen nach dem Muster:
 * YYYY-MM-DD_HH-mm_Z{Zoom}_{Titel}
 */
function getExportFilename(title, zoom) {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const hour = String(now.getHours()).padStart(2, '0');
  const minute = String(now.getMinutes()).padStart(2, '0');

  const safeTitle = exportFilenameTitle(title);
  return `${year}-${month}-${day}_${hour}-${minute}_Z${zoom}_${safeTitle}`;
}

/* =============================================================================
   HILFSFUNKTIONEN: PRE-PROCESSING FÜR EXPORT (Clustering nur für Feuerwachen)
   -----------------------------------------------------------------------------
   Warum hier?
   - Export nutzt getrennte POI-/Boundary-Caches und führt sie gezielt zusammen.
   - Auf der Karte clustern wir Feuerwachen (150 m), damit nicht mehrere Haus-Icons
     auf einem Gelände erscheinen (z.B. mehrere Gebäude einer Wache).
   - Damit Export und Karte identisch sind, wenden wir das gleiche Clustering auch
     im Export an – aber strikt NUR für Fire Stations.
   ============================================================================= */

const EXPORT_FIRE_STATION_CLUSTER_RADIUS_M = 150;

function isFireStation(el) {
  const tags = el?.tags;
  return !!(
    tags &&
    (tags.amenity === "fire_station" || tags.building === "fire_station")
  );
}

function elementKey(el) {
  // Overpass IDs können sich zwischen node/way/relation überschneiden.
  // Daher immer type + id kombinieren.
  const t = el?.type || "node";
  return `${t}:${el?.id}`;
}

function tagCount(el) {
  const t = el?.tags;
  return t ? Object.keys(t).length : 0;
}

function mergeMissingTags(targetTags, sourceTags) {
  if (!sourceTags) return;
  for (const [k, v] of Object.entries(sourceTags)) {
    if (
      targetTags[k] === undefined ||
      targetTags[k] === null ||
      targetTags[k] === ""
    ) {
      targetTags[k] = v;
    }
  }
}

// Haversine (Meter)
function distanceMeters(a, b) {
  const R = 6371000;
  const toRad = (x) => (x * Math.PI) / 180;

  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);

  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const s1 = Math.sin(dLat / 2);
  const s2 = Math.sin(dLon / 2);

  const h = s1 * s1 + Math.cos(lat1) * Math.cos(lat2) * (s2 * s2);
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  return R * c;
}

/**
 * Clustert ausschließlich Feuerwachen (amenity/building=fire_station) innerhalb radiusM.
 * Alle anderen Elemente bleiben unverändert.
 *
 * Strategie:
 * - Master: Element mit den meisten Tags (höchste "Qualität")
 * - Merge: fehlende Tags in den Master übernehmen
 * - Position: geometrischer Mittelpunkt aller Cluster-Mitglieder
 */
/**
 * Ursprüngliche OSM-Objekte je zusammengefasster Wache (für den Fotostand: Fotos liegen an den echten Positionen,
 * nicht am Mittelpunkt des Clusters).
 */
const clusterMembers = new WeakMap();

function preprocessElementsForExport(
  rawElements,
  radiusM = EXPORT_FIRE_STATION_CLUSTER_RADIUS_M,
) {
  if (!Array.isArray(rawElements) || rawElements.length === 0)
    return rawElements || [];

  const fireStations = [];
  const others = [];

  for (const el of rawElements) {
    if (isFireStation(el)) fireStations.push(el);
    else others.push(el);
  }

  if (fireStations.length <= 1) return rawElements;

  // Sortierung: "beste" Elemente zuerst
  fireStations.sort((a, b) => tagCount(b) - tagCount(a));

  const processed = new Set();
  const clustered = [];

  for (let i = 0; i < fireStations.length; i++) {
    const master = fireStations[i];
    const masterKey = elementKey(master);
    if (processed.has(masterKey)) continue;

    const masterPos = getElementLatLon(master);
    if (!masterPos) {
      // Ohne Position macht Clustering keinen Sinn.
      processed.add(masterKey);
      clustered.push(master);
      continue;
    }

    processed.add(masterKey);

    // Master klonen, damit wir die aktuell vorbereiteten Export-Daten nicht nebenbei mutieren.
    const merged = {
      ...master,
      tags: { ...(master.tags || {}) },
    };

    let sumLat = masterPos.lat;
    let sumLon = masterPos.lon;
    let count = 1;
    const members = [master];

    for (let j = i + 1; j < fireStations.length; j++) {
      const cand = fireStations[j];
      const candKey = elementKey(cand);
      if (processed.has(candKey)) continue;

      const candPos = getElementLatLon(cand);
      if (!candPos) continue;

      if (distanceMeters(masterPos, candPos) < radiusM) {
        processed.add(candKey);
        mergeMissingTags(merged.tags, cand.tags || {});
        members.push(cand);
        sumLat += candPos.lat;
        sumLon += candPos.lon;
        count++;
      }
    }

    // Mittelpunkt setzen (inkrementell über sum/count)
    const avgLat = sumLat / count;
    const avgLon = sumLon / count;

    // Für node-basierte Exporte erwarten wir lat/lon.
    merged.lat = avgLat;
    merged.lon = avgLon;

    // Für way/relation-Objekte erwartet der Rest oft center.* (zur Sicherheit beides).
    merged.center = { lat: avgLat, lon: avgLon };

    clusterMembers.set(merged, members);
    clustered.push(merged);
  }

  // Reihenfolge ist für Export egal; wir lassen "clustered + others".
  return clustered.concat(others);
}

function getCachedExportElements() {
  return [
    ...(State.cachedPoiElements || []),
    ...(State.cachedBoundaryElements || []),
  ];
}

function getPreparedCachedExportElements() {
  return preprocessElementsForExport(getCachedExportElements());
}

/* =============================================================================
   TEIL 1: DAS AUSWAHL-WERKZEUG (Das blaue Rechteck)
   ============================================================================= */

/**
 * Setzt das Export-Format (PNG oder GPX) und aktualisiert die UI-Buttons.
 * Hinweis: Hier passiert keine Export-Logik, nur State + UI.
 */
export function setExportFormat(fmt) {
  State.exportFormat = fmt;
  document.querySelectorAll(".fmt-btn").forEach((b) => {
    b.classList.remove(
      "active",
      "text-blue-300",
      "border-blue-400/50",
      "bg-white/10",
    );
    b.classList.add("bg-white/5");
    b.setAttribute("aria-pressed", "false");
  });
  const btn = document.getElementById(`fmt-${fmt}`);
  if (btn) {
    btn.classList.add(
      "active",
      "text-blue-300",
      "border-blue-400/50",
      "bg-white/10",
    );
    btn.setAttribute("aria-pressed", "true");
  }
  clearSelection();
  updateZoomLimitHint();
}

/**
 * Grundkarte farbig ('color') oder in Graustufen ('bw') für PNG/PDF. Nur State + UI (Schaltergruppe mit aria-pressed).
 */
export function setExportColorMode(mode) {
  if (mode !== "color" && mode !== "bw") return;
  State.exportColorMode = mode;
  document.querySelectorAll(".color-btn").forEach((b) => {
    const on = b.id === `color-${mode}`;
    b.classList.toggle("active", on);
    b.classList.toggle("text-blue-300", on);
    b.classList.toggle("border-blue-400/50", on);
    b.classList.toggle("bg-white/10", on);
    b.classList.toggle("bg-white/5", !on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });
}

/**
 * Gestaltung für PNG/PDF: 'plan' (Rahmen, Titel, Lizenzen) oder 'plain' (nur Karte, Quellenangabe im Bild).
 * Nur State + UI, wird bewusst nicht gespeichert.
 */
export function setExportLayout(mode) {
  if (mode !== "plan" && mode !== "plain") return;
  State.exportLayout = mode;
  document.querySelectorAll(".layout-btn").forEach((b) => {
    const on = b.id === `layout-${mode}`;
    b.classList.toggle("active", on);
    b.classList.toggle("text-blue-300", on);
    b.classList.toggle("border-blue-400/50", on);
    b.classList.toggle("bg-white/10", on);
    b.classList.toggle("bg-white/5", !on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
  });
  updateZoomLimitHint();
}

/**
 * Setzt die Ziel-Zoomstufe für den PNG-Export.
 */
export function setExportZoom(zoom) {
  const z = exportTileZoom(zoom, Config.layers[exportLayerKey()]);
  State.exportZoomLevel = z;
  document.querySelectorAll(".zoom-btn").forEach((b) => {
    b.classList.remove(
      "active",
      "text-blue-300",
      "border-blue-400/50",
      "bg-white/10",
    );
    b.classList.add("bg-white/5");
    b.setAttribute("aria-pressed", "false");
  });
  const btn = document.getElementById(`zoom-${z}`);
  if (btn) {
    btn.classList.add(
      "active",
      "text-blue-300",
      "border-blue-400/50",
      "bg-white/10",
    );
    btn.setAttribute("aria-pressed", "true");
  }
  updateZoomLimitHint();
}

/** Leaflet-Bounds als schlichtes Rechteck (für die Größenprüfung in geometry.js) */
function boundsToRect(bounds) {
  return { south: bounds.getSouth(), west: bounds.getWest(), north: bounds.getNorth(), east: bounds.getEast() };
}

const withMaxKm = (text) => String(text).replaceAll("{km}", String(Config.exportMaxSideKm));

/**
 * Begrenzt die Export-Fläche (Config.exportMaxSideKm je Seite). Gilt für jede Quelle der Fläche:
 * gezogenes Rechteck, übernommener Ausschnitt und den sichtbaren Kartenausschnitt ohne Auswahl.
 */
function assertExportArea(bounds) {
  if (!isRectWithinKm(boundsToRect(bounds), Config.exportMaxSideKm)) {
    throw new Error(withMaxKm(t("export_area_too_large")));
  }
}

/** Meldet, dass die Auswahl auf die Höchstgröße begrenzt wurde (nur wenn sie sie erreicht). */
function noticeIfLimited(bounds) {
  const { widthKm, heightKm } = rectSizeKm(boundsToRect(bounds));
  if (Math.max(widthKm, heightKm) >= Config.exportMaxSideKm * 0.995) {
    showNotification(withMaxKm(t("export_area_limited")), 4000, "info");
  }
}

/**
 * Daten für GPX und CSV. Ab Kartenzoom 15 liegen Hydranten im Karten-Cache. Darunter hält der Cache nur Feuerwachen:
 * dann lädt der Export die Daten für die Fläche selbst (Pipeline, sonst Overpass, jeweils mit Frist), ohne Grenzen.
 */
async function loadElementsForListExport(bounds) {
  if (State.map.getZoom() >= 15) {
    let waitCycles = 0;
    while (State.isFetchingData && waitCycles < 25) {
      await new Promise(r => setTimeout(r, 100));
      waitCycles++;
    }
    await waitForPendingBuffers({ timeoutMs: 3000 });
    return getPreparedCachedExportElements();
  }

  const noticeId = showNotification(t("loading_data"), 60000, "info");
  try {
    const data = await fetchDataForExport(bounds, 15, new AbortController().signal, { boundaries: false });
    return preprocessElementsForExport(data.elements || []);
  } catch (e) {
    const key = typeof e?.message === "string" && e.message.startsWith("err_") ? e.message : "err_generic";
    throw new Error(t(key), { cause: e });
  } finally {
    hideNotification(noticeId);
  }
}

/**
 * Startet den "Auswahlmodus": Nutzer zieht ein Rechteck auf der Karte.
 * Das Rechteck definiert den Export-Ausschnitt (Bounds).
 */
const EMPTY_SELECTION_FC = { type: "FeatureCollection", features: [] };
let selectionGeoJson = EMPTY_SELECTION_FC;

function boundsToSelectionGeoJson(bounds) {
  const b = normalizeBounds(bounds);
  if (!b) return EMPTY_SELECTION_FC;
  const s = b.getSouth();
  const w = b.getWest();
  const n = b.getNorth();
  const e = b.getEast();
  return {
    type: "FeatureCollection",
    features: [{
      type: "Feature",
      properties: {},
      geometry: {
        type: "Polygon",
        coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]],
      },
    }],
  };
}

function ensureSelectionOverlayLayers(glMap) {
  if (!glMap) return;
  if (!glMap.getSource("ofm-export-selection")) {
    glMap.addSource("ofm-export-selection", { type: "geojson", data: selectionGeoJson });
  } else {
    glMap.getSource("ofm-export-selection").setData(selectionGeoJson);
  }
  if (!glMap.getLayer("ofm-export-selection-fill")) {
    glMap.addLayer({
      id: "ofm-export-selection-fill",
      type: "fill",
      source: "ofm-export-selection",
      paint: {
        "fill-color": Config.colors.selection,
        "fill-opacity": 0.2,
      },
    });
  }
  if (!glMap.getLayer("ofm-export-selection-line")) {
    glMap.addLayer({
      id: "ofm-export-selection-line",
      type: "line",
      source: "ofm-export-selection",
      paint: {
        "line-color": Config.colors.selection,
        "line-width": 2,
      },
    });
  }
}

function setSelectionRectBounds(bounds) {
  const normalized = normalizeBounds(bounds);
  selectionGeoJson = boundsToSelectionGeoJson(normalized);
  const glMap = State.map?.getNativeMap?.();
  if (glMap && State.map.isStyleReady?.()) {
    ensureSelectionOverlayLayers(glMap);
  }
  if (!normalized) {
    State.selection.rect = null;
    return null;
  }
  State.selection.rect = {
    getBounds: () => normalized,
    setBounds: (next) => setSelectionRectBounds(next),
  };
  return State.selection.rect;
}

function clearSelectionRect() {
  selectionGeoJson = EMPTY_SELECTION_FC;
  const glMap = State.map?.getNativeMap?.();
  if (glMap?.getSource?.("ofm-export-selection")) {
    glMap.getSource("ofm-export-selection").setData(EMPTY_SELECTION_FC);
  }
  State.selection.rect = null;
}

export function startSelection() {
  clearSelection();
  // Im 3D-Modus erst auf 2D Nord-oben zurücksetzen, damit DIN-Seitenverhältnisse unverzerrt bleiben
  if (State.map?.getPitch?.() > 0 || Math.abs(State.map?.getBearing?.() || 0) > 0.5) {
    State.map.resetNorthPitch?.({ animate: false });
  }
  State.selection.active = true;
  State.selection.clearRect = clearSelectionRect;
  State.map.dragging.disable();
  State.map.getContainer().classList.add("selection-mode");
  showNotification(t("drag_area"), 3000, 'info');
}

/**
 * Tastaturweg zur Auswahl: übernimmt den gerade sichtbaren Kartenausschnitt als Export-Auswahl
 * (bei DIN-Formaten im passenden Seitenverhältnis, mittig, mit etwas Rand), ohne Rechteck zu ziehen.
 * Wer den Ausschnitt anders will, verschiebt/zoomt die Karte (Pfeiltasten, +/−) und übernimmt erneut.
 */
export function useViewAsSelection() {
  if (!State.map) return;
  cancelSelectionMode();
  clearSelection();

  const view = State.map.getBounds();
  const center = view.getCenter();
  const lngScale = Math.cos((center.lat * Math.PI) / 180);
  let height = (view.getNorth() - view.getSouth()) * 0.8; // Grad Breite
  let width = (view.getEast() - view.getWest()) * 0.8; // Grad Länge

  if (State.exportFormat !== "free") {
    // gleiche Seitenverhältnisse wie beim Ziehen mit der Maus (Breite : Höhe in Metern)
    const ratio = State.exportFormat === "a4l" ? 1.4142 : 0.7071;
    const widthForHeight = (height * ratio) / lngScale;
    if (widthForHeight <= width) width = widthForHeight;
    else height = (width * lngScale) / ratio;
  }

  ({ dLat: height, dLng: width } = clampOffsetToKm(height, width, center.lat, Config.exportMaxSideKm));

  const bounds = createGeoBounds(
    center.lat - height / 2,
    center.lng - width / 2,
    center.lat + height / 2,
    center.lng + width / 2,
  );
  State.selection.clearRect = clearSelectionRect;
  setSelectionRectBounds(bounds);
  State.selection.finalBounds = bounds;
  document.getElementById("selection-info").classList.remove("hidden");
  showNotification(t("area_from_view"), 3000, "success");
  noticeIfLimited(bounds);
  updateZoomLimitHint();
}

function clearSelection() {
  clearSelectionRect();
  State.selection.startPoint = null;
  State.selection.finalBounds = null;
  document.getElementById("selection-info").classList.add("hidden");
  updateZoomLimitHint();
}

/**
 * Zentraler Event-Handler für die Rechteck-Auswahl.
 * - 'down': Startpunkt setzen
 * - 'move': Rechteck anpassen (inkl. Option: Quadrat erzwingen)
 * - 'up'  : Auswahl finalisieren
 */
export function handleSelectionEvents(e, type) {
  if (!State.selection.active) return;

  if (type === "down") {
    // Ein erneuter Start darf niemals das vorherige Rechteck zurücklassen.
    clearSelectionRect();
    const pt = e.latlng || (e.lngLat ? { lat: e.lngLat.lat, lng: e.lngLat.lng } : null);
    if (!pt) return;
    State.selection.startPoint = pt;
    setSelectionRectBounds(createGeoBounds(pt.lat, pt.lng, pt.lat, pt.lng));
  } else if (
    type === "move" &&
    State.selection.startPoint &&
    State.selection.rect
  ) {
    let current = e.latlng || (e.lngLat ? { lat: e.lngLat.lat, lng: e.lngLat.lng } : null);
    if (!current) return;
    if (State.exportFormat !== "free") {
      const ratio = State.exportFormat === "a4l" ? 1.4142 : 0.7071;
      const start = State.selection.startPoint;
      const lngScale = Math.cos((start.lat * Math.PI) / 180);
      const dy = Math.abs(current.lat - start.lat);
      const dx = (dy * ratio) / lngScale;
      const latDir = current.lat > start.lat ? 1 : -1;
      const lngDir = current.lng > start.lng ? 1 : -1;
      current = { lat: start.lat + latDir * dy, lng: start.lng + lngDir * dx };
    }
    // Höchstgröße: die Ecke folgt der Maus nur bis zur Grenze (Seitenverhältnis bleibt)
    const start = State.selection.startPoint;
    const limited = clampOffsetToKm(current.lat - start.lat, current.lng - start.lng, start.lat, Config.exportMaxSideKm);
    current = { lat: start.lat + limited.dLat, lng: start.lng + limited.dLng };
    setSelectionRectBounds(createGeoBounds(start.lat, start.lng, current.lat, current.lng));
  } else if (type === "up" && State.selection.startPoint) {
    State.selection.finalBounds = State.selection.rect?.getBounds?.() || null;
    State.selection.active = false;
    State.selection.startPoint = null;
    State.map.dragging.enable();
    State.map.getContainer().classList.remove("selection-mode");
    document.getElementById("selection-info").classList.remove("hidden");
    noticeIfLimited(State.selection.finalBounds);
    updateZoomLimitHint();
  }
}

/* =============================================================================
   TEIL 2: GPX EXPORT
   ============================================================================= */

function escapeXML(value) {
  return String(value ?? "").replace(/[<>&'"]/g, (c) => {
    switch (c) {
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case "&":
        return "&amp;";
      case "'":
        return "&apos;";
      case '"':
        return "&quot;";
    }
  });
}

const EXPORT_WATER_TAGS = ["fire_hydrant", "water_tank", "suction_point", "fire_water_pond", "cistern"];

function exportablePointsInBounds(elements, bounds) {
  return elements.flatMap((element) => {
    const tags = element.tags || {};
    const isStation = isFireStation(element);
    const isDefib = tags.emergency === "defibrillator";
    const isWater = typeof tags.emergency === "string" && EXPORT_WATER_TAGS.some((tag) => tags.emergency.includes(tag));
    if (!isStation && !isDefib && !isWater) return [];
    const point = getElementLatLon(element);
    return point && bounds.contains([point.lat, point.lon])
      ? [{ element, tags, isStation, isDefib, ...point }]
      : [];
  });
}

/**
 * Fotostand für GPX/CSV (Modus „Fehlende Fotos“, ui.js entscheidet, ob er angeboten wird).
 * Ohne options.photoCheck: null, alles wie bisher. Mit options.onlyMissing bleiben nur Objekte, deren Foto sicher
 * fehlt; „nicht prüfbar“ fällt heraus (ein Ladefehler darf nie als Lücke erscheinen) und wird in der Meldung gezählt.
 * @returns {Promise<{points:object[], states:Map<string,string>|null, unknown:number}>}
 */
async function applyPhotoStates(points, bounds, options = {}) {
  if (!options.photoCheck) return { points, states: null, unknown: 0 };
  // Wachen-Cluster: an den echten Positionen der Mitglieder prüfen, nicht am Mittelpunkt (der kann weiter als der
  // Radius von jedem Foto entfernt liegen). Das Rechteck umfasst darum auch Mitglieder knapp außerhalb der Auswahl.
  const membersOf = (element) => clusterMembers.get(element) ?? [element];
  const elements = points.flatMap(({ element }) => membersOf(element));
  const box = [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()];
  for (const el of elements) {
    const pos = getElementLatLon(el);
    if (!pos) continue;
    box[0] = Math.min(box[0], pos.lon);
    box[1] = Math.min(box[1], pos.lat);
    box[2] = Math.max(box[2], pos.lon);
    box[3] = Math.max(box[3], pos.lat);
  }
  const raw = await photoStatesForExport(elements, box);
  const states = new Map();
  for (const { element } of points) {
    const state = combineGapStates(membersOf(element).map((m) => raw.get(photoGapKey(m))));
    if (state) states.set(photoGapKey(element), state);
  }
  if (!options.onlyMissing) return { points, states, unknown: 0 };
  let unknown = 0;
  const missing = points.filter(({ element }) => {
    const state = states.get(photoGapKey(element));
    if (state === GAP_UNKNOWN) unknown++;
    return state === GAP_MISSING;
  });
  return { points: missing, states, unknown };
}

/**
 * Nichts zu exportieren nach dem Filter „Nur Objekte ohne Foto“. Sind Objekte nicht prüfbar (Zellindex oder
 * Verzeichnis nicht geladen), ist das keine Entwarnung: dann Warnung statt „Im Bereich fehlt kein Foto“.
 */
function notifyNothingMissing(unknown) {
  if (unknown) {
    showNotification(`${t("photo_gaps_error")} · ${t("photo_gaps_unknown").replaceAll("{n}", String(unknown))}`, 5000, "warning");
  } else {
    showNotification(t("export_no_missing"), 4000, "info");
  }
}

/** Erfolgsmeldung, mit Hinweis auf nicht prüfbare Objekte (nicht im Export). */
function listExportSuccess(count, key, unknown) {
  let text = `${count} ${t(key) || t("gpx_success")}`;
  if (unknown) text += ` · ${t("photo_gaps_unknown").replaceAll("{n}", String(unknown))}`;
  showNotification(text, unknown ? 5000 : 3000, "success");
}

/** Text des Fotostands je Objekt (GPX-Beschreibung); leer für Arten ohne Fotos (z. B. Löschteich). */
function photoStateText(state) {
  if (state === GAP_MISSING) return t("marker_photo_missing");
  if (state === GAP_PRESENT) return t("marker_photo_present");
  if (state === GAP_UNKNOWN) return t("marker_photo_unknown");
  return "";
}

/** CSV-Spalte Foto_Status (feste deutsche Werte wie die übrigen Spalten). */
const CSV_PHOTO_STATE = { [GAP_MISSING]: "fehlt", [GAP_PRESENT]: "vorhanden", [GAP_UNKNOWN]: "nicht prüfbar" };

function downloadExportBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.download = filename;
  link.href = url;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    // Der Browser kann die Datei erst nach dem Klick aus der Objekt-URL lesen.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}

/**
 * Exportiert alle relevanten Punkte im ausgewählten Ausschnitt als GPX-Waypoints.
 * WICHTIG: Für Konsistenz mit der Karte werden Feuerwachen vorab geclustert (150 m),
 * Hydranten/AED/Wasserstellen bleiben 1:1.
 */
export async function exportAsGPX(options = {}) {
  try {
    const bounds = State.selection.finalBounds || State.map.getBounds();
    assertExportArea(bounds);
    const elementsForExport = await loadElementsForListExport(bounds);
    const allPoints = exportablePointsInBounds(elementsForExport, bounds);

    if (allPoints.length === 0) {
      showNotification(t("no_objects"), 3000, 'warning');
      return;
    }
    const { points: pointsToExport, states, unknown } = await applyPhotoStates(allPoints, bounds, options);
    if (pointsToExport.length === 0) {
      notifyNothingMissing(unknown);
      return;
    }

    const displayTitle = await resolveExportTitle(bounds);
    const filename = getExportFilename(displayTitle, State.exportZoomLevel);

    let gpx = '<?xml version="1.0" encoding="UTF-8"?>\n';
    gpx +=
      '<gpx version="1.1" creator="OpenFireMap V2" xmlns="http://www.topografix.com/GPX/1/1">\n';
    gpx += `  <metadata><name>${escapeXML(displayTitle || "Hydranten Export")}</name><copyright author="OpenStreetMap contributors"><license>https://www.openstreetmap.org/copyright</license></copyright><time>${new Date().toISOString()}</time></metadata>\n`;

    pointsToExport.forEach(({ element, tags, isStation, isDefib, lat, lon }) => {
      const tagName = String(tags.name ?? "");
      let name = tagName || (isStation ? t("station") : isDefib ? t("defib") : t("hydrant"));
      if (!tagName && tags["fire_hydrant:type"]) {
        let hType = tags["fire_hydrant:type"];
        if (hType === 'underground' && tags['fire_hydrant:style']?.toLowerCase() === 'wsh') hType = 'wsh';
        name = `H ${hType}`;
      }
      if (!tagName && tags.ref)
        name = `${isStation ? "Wache" : "H"} ${tags.ref}`;

      let desc = [];
      // Im Modus „Fehlende Fotos“: Fotostand und OSM-Link zuerst (zum Abgehen draußen)
      if (states) {
        const stateText = photoStateText(states.get(photoGapKey(element)));
        if (stateText) desc.push(stateText);
        if (element.id) desc.push(`https://www.openstreetmap.org/${element.type || "node"}/${element.id}`);
      }
      for (const [k, v] of Object.entries(tags)) {
        desc.push(`${k}: ${v}`);
      }

      gpx += `  <wpt lat="${lat}" lon="${lon}">\n`;
      gpx += `    <name>${escapeXML(name)}</name>\n`;
      gpx += `    <desc>${escapeXML(desc.join("\n"))}</desc>\n`;
      gpx += `    <sym>${isStation ? "Fire Station" : "Hydrant"}</sym>\n`;
      gpx += `  </wpt>\n`;
    });

    gpx += "</gpx>";

    const blob = new Blob([gpx], { type: "application/gpx+xml" });
    downloadExportBlob(blob, `${filename}.gpx`);

    listExportSuccess(pointsToExport.length, "gpx_success", unknown);
    toggleExportMenu();
  } catch (e) {
    console.error("GPX Fehler:", e);
    showNotification("GPX Fehler: " + e.message, 5000, 'error');
  }
}

/**
 * Ein CSV-Feld in Anführungszeichen. Schutz gegen Formel-Injection (OWASP „CSV Injection“): OSM-Werte stammen von
 * Dritten; beginnt ein Wert mit = + - @ oder Tab/Zeilenumbruch, würden Excel und LibreOffice ihn als Formel ausführen
 * (z. B. name="=HYPERLINK(…)"). Solchen Werten wird ein Apostroph vorangestellt. Reine Zahlen wie negative Koordinaten
 * („-3.70379“) bleiben unverändert, damit sie als Zahl lesbar bleiben.
 */
export function escapeCSV(val) {
  if (val === null || val === undefined) return '""';
  let str = String(val);
  if (/^[=+\-@\t\r]/.test(str) && !/^[+-]?\d+(?:[.,]\d+)?$/.test(str)) str = `'${str}`;
  return `"${str.replace(/"/g, '""')}"`;
}

/**
 * Ermittelt die Spalte "Untertyp" für den CSV-Export.
 * OSM-Tags sind flach (Key mit Doppelpunkt), daher fire_station:type statt tags.fire_station.type.
 */
export function getCsvSubtype(tags, isStation, isDefib) {
  if (isStation) return tags["fire_station:type"] || tags.building || "Feuerwehr";
  if (isDefib) return "AED";
  const subtype = tags["fire_hydrant:type"] || tags.emergency || "";
  if (subtype === 'underground' && tags['fire_hydrant:style']?.toLowerCase() === 'wsh') {
    return 'WSH (Württembergischer Schachthydrant)';
  }
  return subtype;
}

/**
 * Exportiert alle relevanten Punkte im ausgewählten Ausschnitt als CSV-Tabelle.
 * UTF-8 BOM für Excel-Kompatibilität, Semikolon als Trennzeichen.
 */
export async function exportAsCSV(options = {}) {
  try {
    const bounds = State.selection.finalBounds || State.map.getBounds();
    assertExportArea(bounds);
    const elementsForExport = await loadElementsForListExport(bounds);
    const allPoints = exportablePointsInBounds(elementsForExport, bounds);

    if (allPoints.length === 0) {
      showNotification(t("no_objects"), 3000, 'warning');
      return;
    }
    const { points: pointsToExport, states, unknown } = await applyPhotoStates(allPoints, bounds, options);
    if (pointsToExport.length === 0) {
      notifyNothingMissing(unknown);
      return;
    }

    const displayTitle = await resolveExportTitle(bounds);
    const filename = getExportFilename(displayTitle, State.exportZoomLevel);

    const headers = [
      "Typ",
      "Subtyp",
      "Name",
      "Kennung_Ref",
      "Breitengrad",
      "Laengengrad",
      "Durchmesser_mm",
      "Druck_bar",
      "Durchfluss_l_min",
      "Strasse",
      "Hausnummer",
      "Postleitzahl",
      "Ort",
      "Betreiber",
      "OSM_ID",
      "OSM_URL",
      ...(states ? ["Foto_Status"] : []),
      "Datenquelle",
      "Datenlizenz"
    ];

    const rows = [headers.map(escapeCSV).join(";")];

    pointsToExport.forEach(({ element: el, tags, isStation, isDefib, lat, lon }) => {
      const type = isStation ? "Feuerwache" : isDefib ? "Defibrillator" : "Hydrant / Wasserstelle";
      const subtype = getCsvSubtype(tags, isStation, isDefib);

      const name = tags.name ?? "";
      const ref = tags.ref ?? "";
      const diameter = tags["fire_hydrant:diameter"] || tags.diameter || "";
      const pressure = tags["fire_hydrant:pressure"] || tags.pressure || "";
      const flow = tags["fire_hydrant:flow"] || tags.flow || "";
      const street = tags["addr:street"] || "";
      const housenumber = tags["addr:housenumber"] || "";
      const postcode = tags["addr:postcode"] || "";
      const city = tags["addr:city"] || "";
      const operator = tags.operator || "";
      const osmType = el.type || "node";
      const osmId = el.id ? `${osmType}/${el.id}` : "";
      const osmUrl = el.id ? `https://www.openstreetmap.org/${osmType}/${el.id}` : "";

      const row = [
        type,
        subtype,
        name,
        ref,
        lat,
        lon,
        diameter,
        pressure,
        flow,
        street,
        housenumber,
        postcode,
        city,
        operator,
        osmId,
        osmUrl,
        ...(states ? [CSV_PHOTO_STATE[states.get(photoGapKey(el))] ?? ""] : []),
        "OpenStreetMap contributors",
        "ODbL — https://www.openstreetmap.org/copyright"
      ];

      rows.push(row.map(escapeCSV).join(";"));
    });

    const csvContent = "\uFEFF" + rows.join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    downloadExportBlob(blob, `${filename}.csv`);

    listExportSuccess(pointsToExport.length, "csv_success", unknown);
    toggleExportMenu();
  } catch (e) {
    console.error("CSV Fehler:", e);
    showNotification("CSV Fehler: " + e.message, 5000, 'error');
  }
}

/* =============================================================================
   TEIL 3: PNG EXPORT
   ============================================================================= */

/**
 * Bricht einen laufenden PNG-Export ab (Tile-Downloads etc.).
 * Nutzt AbortController, damit Fetches sauber beendet werden.
 */
export function cancelExport() {
  if (State.controllers.export) State.controllers.export.abort();
}

/* -----------------------------------------------------------------------------
   Tile-/Projektion-Helfer (WebMercator)
   -----------------------------------------------------------------------------
   Leaflet-Kacheln sind in "Tiles" organisiert:
   - Zoom z: Welt ist in 2^z Tiles pro Achse geteilt
   - lat/lon -> Tile-Koordinaten (x/y) per WebMercator-Formel
   Diese Funktionen sind reine Mathematik und haben keine Nebenwirkungen.
----------------------------------------------------------------------------- */
const worldSize = (z) => Math.pow(2, z);
const lat2tile = (lat, z) =>
  ((1 -
    Math.log(
      Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180),
    ) /
    Math.PI) /
    2) *
  worldSize(z);
const lon2tile = (lon, z) => ((lon + 180) / 360) * worldSize(z);

/* -----------------------------------------------------------------------------
   Bildgrenze je Browser
   -----------------------------------------------------------------------------
   Safari auf iPhone/iPad legt höchstens 16,7 Mio. Pixel je Canvas an (Config.exportCanvasMaxAreaPx), bei Zoom 18
   also etwa 1,5 × 1,5 km. Am Computer schaffen Chrome, Firefox und Safari deutlich mehr. Darum wird dort einmal je
   Sitzung gemessen, ob ein Canvas der großen Grenze (Config.exportCanvasLargeAreaPx) wirklich funktioniert.
----------------------------------------------------------------------------- */
let measuredCanvasArea = null;

/**
 * Legt der Browser einen Canvas side × side an und lässt sich die letzte Ecke beschreiben und lesen? Zu große Canvas
 * liefern je nach Browser keinen Kontext, werfen einen Fehler oder bleiben leer. Der Speicher wird sofort freigegeben.
 */
export function canvasWorks(side, doc = globalThis.document) {
  let c = null;
  try {
    c = doc.createElement("canvas");
    c.width = side;
    c.height = side;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) return false;
    ctx.fillStyle = "#0a141e";
    ctx.fillRect(side - 1, side - 1, 1, 1);
    const d = ctx.getImageData(side - 1, side - 1, 1, 1).data;
    return d[0] === 10 && d[1] === 20 && d[2] === 30 && d[3] === 255;
  } catch {
    return false;
  } finally {
    if (c) {
      c.width = 0;
      c.height = 0;
    }
  }
}

/**
 * Größte erlaubte Fläche des Export-Canvas in Pixeln: die große Grenze nur am Computer (Maus/Trackpad als Hauptzeiger)
 * und nur, wenn der Browser einen solchen Canvas tatsächlich anlegt; sonst die sichere Grenze. Einmal gemessen.
 */
export function exportCanvasAreaLimit() {
  if (measuredCanvasArea === null) {
    const safe = Config.exportCanvasMaxAreaPx;
    const large = Config.exportCanvasLargeAreaPx;
    const desktop = !!globalThis.matchMedia?.("(pointer: fine)").matches;
    measuredCanvasArea = large > safe && desktop && globalThis.document && canvasWorks(Math.floor(Math.sqrt(large)))
      ? large
      : safe;
  }
  return measuredCanvasArea;
}

/** Nur für Tests: Messung verwerfen. */
export function resetExportCanvasAreaLimit() {
  measuredCanvasArea = null;
}

/**
 * Höchste Zoomstufe ab `zoom` abwärts (bis `minZoom`), bei der das Export-Bild samt Kopf, Fuß und Format (A4) noch in
 * die Canvas-Grenze passt (exportCanvasAreaLimit). null, wenn auch `minZoom` nicht passt.
 * @param {{lat:number, lng:number}} nw @param {{lat:number, lng:number}} se
 */
export function largestFittingExportZoom(nw, se, zoom, format, minZoom = 12, layout = "plan", maxArea = exportCanvasAreaLimit()) {
  for (let z = zoom; z >= minZoom; z--) {
    const w = (lon2tile(se.lng, z) - lon2tile(nw.lng, z)) * 256;
    const h = (lat2tile(se.lat, z) - lat2tile(nw.lat, z)) * 256;
    const { totalWidth, totalHeight } = exportCanvasLayout(w, h, format, layout);
    if (fitsExportCanvas(totalWidth, totalHeight, maxArea)) return z;
  }
  return null;
}

/** Größte quadratische Fläche (km Seitenlänge, auf 0,1 gerundet), die bei Zoom z an Breite lat in die Canvas-Grenze passt. */
export function maxExportSideKm(zoom, lat, layout = "plan", maxArea = exportCanvasAreaLimit()) {
  const sidePx = Math.sqrt(maxArea) - 2 * exportCanvasLayout(1, 1, "free", layout).margin; // Rand links und rechts
  const mPerPx = (Math.cos((lat * Math.PI) / 180) * 2 * Math.PI * 6378137) / (256 * 2 ** zoom);
  return Math.floor((sidePx * mPerPx) / 100) / 10;
}

/**
 * Zoomstufe des Bild-Exports für eine Fläche nach den aktuellen Einstellungen: gewünscht (durch die Ebene begrenzt),
 * tatsächlich (passt in die Bildgrenze, null = gar nicht) und die größte Seitenlänge bei der gewünschten Stufe.
 */
function exportZoomPlan(bounds) {
  const layerConf = Config.layers[exportLayerKey()];
  const rasterConf = layerConf.vector ? Config.layers[layerConf.exportLayer] : layerConf;
  const wantedZoom = exportTileZoom(exportTileZoom(State.exportZoomLevel, layerConf), rasterConf);
  const layout = State.exportLayout === "plain" ? "plain" : "plan";
  const fitZoom = largestFittingExportZoom(bounds.getNorthWest(), bounds.getSouthEast(), wantedZoom, State.exportFormat, 12, layout);
  const km = Math.min(maxExportSideKm(wantedZoom, bounds.getCenter().lat, layout), Config.exportMaxSideKm);
  return { layerConf, rasterConf, wantedZoom, fitZoom, layout, km };
}

/** Kilometer mit einer Nachkommastelle im Zahlformat der Sprache (3,1 bzw. 3.1). */
function formatKm(km) {
  try {
    return new Intl.NumberFormat(getLang(), { maximumFractionDigits: 1 }).format(km);
  } catch {
    return String(km);
  }
}

/**
 * Hinweis unter den Zoom-Knöpfen: bis zu welcher Fläche die gewählte Stufe reicht und ob der aktuelle Ausschnitt
 * (Auswahl, sonst sichtbare Karte) mit einer kleineren Stufe exportiert würde. Aufruf bei jeder Änderung von Zoom,
 * Format, Gestaltung, Auswahl und Kartenausschnitt.
 */
export function updateZoomLimitHint() {
  const el = document.getElementById("zoom-limit-hint");
  if (!el || !State.map) return;
  const bounds = State.selection.finalBounds || State.map.getBounds();
  const { wantedZoom, fitZoom, km } = exportZoomPlan(bounds);
  const kmText = formatKm(km);
  let text = t("export_zoom_limit").replaceAll("{z}", wantedZoom).replaceAll("{km}", kmText);
  let warn = false;
  if (!isRectWithinKm(boundsToRect(bounds), Config.exportMaxSideKm)) {
    text += ` ${withMaxKm(t("export_area_too_large"))}`;
    warn = true;
  } else if (fitZoom === null) {
    text += ` ${t("too_large")}`;
    warn = true;
  } else if (fitZoom < wantedZoom) {
    text += ` ${t("export_zoom_limit_over").replaceAll("{to}", fitZoom)}`;
    warn = true;
  }
  el.textContent = text;
  el.classList.toggle("text-amber-300", warn);
  el.classList.toggle("text-slate-400", !warn);
}



/**
 * HILFSFUNKTION: KERN-RENDER-LOGIK
 * Erzeugt ein Canvas mit der Karte, Overlays, Titel etc.
 * Gibt { canvas, filename, targetZoom } zurück.
 */
export function fitsExportCanvas(width, height, maxArea = exportCanvasAreaLimit()) {
  return width > 0 && height > 0
    && width <= Config.exportCanvasMaxSidePx && height <= Config.exportCanvasMaxSidePx
    && width * height <= maxArea;
}

/**
 * Pixeldichte des Export-Canvas: 2, wenn die Ebene hochaufgelöste Kacheln anbietet ({r} → @2x, CARTO) und der
 * doppelte Canvas in jedem Browser sicher machbar ist, sonst 1. Grenze ist die Fläche (Safari/iOS: 16,7 Mio. Pixel)
 * und die Seitenlänge (14000 px wie beim normalen Export).
 */
export function getExportPixelRatio(layerConf, width, height, maxArea = exportCanvasAreaLimit()) {
  // Vektor-Ebenen zeichnen in jeder Auflösung; Raster-Ebenen nur, wenn sie @2x-Kacheln anbieten
  if (!layerConf?.vector && !layerConf?.url?.includes("{r}")) return 1;
  const w = width * 2;
  const h = height * 2;
  return fitsExportCanvas(w, h, maxArea) ? 2 : 1;
}

/**
 * Legt den Kachel-Ursprung des Exports auf ganze Geräte-Pixel (1/(256·pixelRatio) Kachel).
 *
 * Liegt eine Kachelkante zwischen zwei Geräte-Pixeln, glättet der Canvas beide Kacheln an dieser Kante: jede deckt
 * das Grenzpixel nur anteilig, der weiße Untergrund scheint durch (bei 0,5 px Versatz rund 25 %, eine dunkle Zeile
 * mit Helligkeit 85 wird 170). Rand und Kopfzeile sind ganzzahlig, also reicht es, den Ursprung einzurasten.
 * Die Verschiebung beträgt höchstens ein halbes Geräte-Pixel; Marker und Grenzen nutzen denselben Ursprung.
 * @param {number} startTile Kachel-Koordinate (Fließkommazahl) der linken bzw. oberen Kartenkante
 * @param {number} pixelRatio 1 oder 2
 * @returns {number}
 */
export function snapTileOrigin(startTile, pixelRatio) {
  const step = 256 * pixelRatio;
  return Math.round(startTile * step) / step;
}

/**
 * Zeichnet die geladenen Kacheln ({x, y, img}) in logischen Pixeln (Canvas ist mit ctx.scale(pixelRatio) skaliert).
 * left/top: linke obere Ecke der Karte auf dem Canvas.
 */
export function drawExportTiles(ctx, tiles, { startTileX, startTileY, left, top }) {
  for (const r of tiles) {
    const px = (r.x - startTileX) * 256 + left;
    const py = (r.y - startTileY) * 256 + top;
    ctx.drawImage(r.img, px, py, 256, 256);
  }
}

export function exportTileZoom(zoom, layer) {
  return Math.min(zoom, layer.maxZoom ?? Infinity, layer.maxNativeZoom ?? Infinity);
}

/**
 * Maße des Export-Bilds. layout 'plan': Rand, Kopf (Titel, Lizenzen) und Fußzeile um die Karte; 'plain' („Nur Karte“):
 * nur die Karte, die Quellenangabe steht dann im Bild (drawPlainOverlay). Bei DIN-Formaten hat die ganze Seite das
 * A4-Verhältnis, bei 'plain' also die Karte selbst.
 */
export function exportCanvasLayout(width, height, format, layout = "plan") {
  const plain = layout === "plain";
  const margin = plain ? 0 : 40;
  const bannerH = plain ? 0 : 170;
  const footerH = plain ? 0 : 60;
  const horizontalSpace = 2 * margin;
  const verticalSpace = 2 * margin + bannerH + footerH;

  if (format === "a4l" || format === "a4p") {
    const ratio = format === "a4l" ? 297 / 210 : 210 / 297;
    const pageHeight = Math.max(height + verticalSpace, (width + horizontalSpace) / ratio);
    width = pageHeight * ratio - horizontalSpace;
    height = pageHeight - verticalSpace;
  }

  const mapWidth = Math.round(width);
  const mapHeight = Math.round(height);
  return {
    margin, bannerH, footerH, mapWidth, mapHeight,
    mapTop: margin + bannerH,
    totalWidth: mapWidth + horizontalSpace,
    totalHeight: mapHeight + verticalSpace,
  };
}

const OSM_CONTRIBUTORS_ONLY = /^©\s*OpenStreetMap contributors$/i;

/**
 * Quellenangabe im Bild bei „Nur Karte“: Herkunft, OSM-Daten (Objekte und Grenzen, ODbL) und die Grundkarte, die
 * tatsächlich gezeichnet wurde (basemapAttribution wie im Plan-Kopf, Teile mit " | " getrennt). Ein bloßes
 * „© OpenStreetMap contributors“ der Grundkarte (Ebenen OSM, OSM Deutschland) steht schon im OSM-Teil.
 * @param {string} basemapAttribution
 * @returns {string}
 */
export function exportAttributionText(basemapAttribution) {
  const basemap = String(basemapAttribution || "")
    .split(" | ")
    .map((s) => s.trim())
    .filter((s) => s && !OSM_CONTRIBUTORS_ONLY.test(s));
  return ["OpenFireMap.org", OSM_DATA_ATTRIBUTION, ...basemap].join(" | ");
}

/**
 * Bricht die Quellenangabe in Zeilen von höchstens maxWidth um: zuerst an den Trennern " | ", ein zu langer Teil
 * (z. B. Esri) an Leerzeichen. Es geht nie Text verloren; ein einzelnes überlanges Wort bleibt eine eigene Zeile.
 * @param {string} text
 * @param {number} maxWidth
 * @param {(s: string) => number} measure Breite eines Texts (ctx.measureText(s).width)
 * @returns {string[]}
 */
export function wrapAttributionLines(text, maxWidth, measure) {
  const lines = [];
  let cur = "";
  const fits = (s) => measure(s) <= maxWidth;
  for (const seg of String(text).split(" | ")) {
    const joined = cur ? `${cur} | ${seg}` : seg;
    if (fits(joined)) { cur = joined; continue; }
    if (cur) lines.push(cur);
    if (fits(seg)) { cur = seg; continue; }
    cur = "";
    for (const word of seg.split(" ")) {
      const cand = cur ? `${cur} ${word}` : word;
      if (!cur || fits(cand)) cur = cand;
      else { lines.push(cur); cur = word; }
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

/**
 * Schriftgröße und Randabstand (logische Pixel) für Quellenangabe und Maßstab bei „Nur Karte“. Der Abstand entspricht
 * Config.exportPlain.printSafeMm auf dem Blatt: DIN-Formate füllen A4 randlos, freie Formate werden als PDF mit pdfDpi
 * gesetzt. Bei kleinen Bildern höchstens 5 % der kürzeren Seite, mindestens 8 px.
 */
export function plainOverlayMetrics(totalWidth, totalHeight, format) {
  const c = Config.exportPlain;
  const fontSize = Math.min(c.fontMaxPx, Math.max(c.fontMinPx, Math.round(Math.max(totalWidth, totalHeight) / c.fontPerPx)));
  const mmPerPx = format === "a4l" ? 297 / totalWidth : format === "a4p" ? 210 / totalWidth : 25.4 / c.pdfDpi;
  const inset = Math.max(8, Math.min(Math.ceil(c.printSafeMm / mmPerPx), Math.round(0.05 * Math.min(totalWidth, totalHeight))));
  return { fontSize, inset };
}

/** Maßstabsbalken: runde Länge (m) und Breite (px), höchstens 30 % von maxWidth. */
function scaleBarSize(mPerPx, maxWidth) {
  for (const d of [1000, 500, 250, 100, 50]) {
    if (d / mPerPx <= maxWidth * 0.3) return { distM: d, scaleW: d / mPerPx };
  }
  return { distM: 100, scaleW: 100 / mPerPx };
}

/** Zeichnet den Maßstab (weißer Kasten, Balken, Beschriftung); x/y = linkes Ende der Grundlinie. */
function drawScaleBar(ctx, x, y, { distM, scaleW }, fontPx = 18) {
  ctx.fillStyle = "rgba(255, 255, 255, 0.8)";
  ctx.fillRect(x - 10, y - fontPx - 32, scaleW + 20, fontPx + 42);
  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x, y - 10);
  ctx.lineTo(x, y);
  ctx.lineTo(x + scaleW, y);
  ctx.lineTo(x + scaleW, y - 10);
  ctx.stroke();
  ctx.fillStyle = "#0f172a";
  ctx.font = `bold ${fontPx}px Arial`;
  ctx.textAlign = "center";
  ctx.fillText(`${distM} m`, x + scaleW / 2, y - 15);
}

/**
 * „Nur Karte“: Quellenangabe unten rechts in einem halbtransparenten weißen Kasten (umgebrochen statt gestaucht) und
 * der Maßstab unten links. Ist der Kasten so breit, dass der Maßstab daneben keinen Platz hat, steht der Maßstab
 * darüber. Bilder schmaler als scaleBarMinWidthPx bekommen keinen Maßstab.
 */
function drawPlainOverlay(ctx, { width, height, format, attribution, mPerPx }) {
  const { fontSize, inset } = plainOverlayMetrics(width, height, format);
  const pad = Math.round(fontSize * 0.5);
  const lineH = Math.round(fontSize * 1.3);
  ctx.font = `${fontSize}px Arial, sans-serif`;
  const usable = width - 2 * inset - 2 * pad;
  const maxText = width >= Config.exportPlain.scaleBarMinWidthPx
    ? Math.max(usable * Config.exportPlain.attributionMaxShare, Math.min(usable, 260))
    : usable;
  const lines = wrapAttributionLines(attribution, maxText, (s) => ctx.measureText(s).width);
  const textW = Math.min(usable, Math.max(...lines.map((l) => ctx.measureText(l).width)));
  const boxW = textW + 2 * pad;
  const boxH = lines.length * lineH + 2 * pad - (lineH - fontSize);
  const boxX = width - inset - boxW;
  const boxY = height - inset - boxH;

  ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
  ctx.fillRect(boxX, boxY, boxW, boxH);
  ctx.fillStyle = "#0f172a";
  ctx.textAlign = "right";
  ctx.textBaseline = "top";
  lines.forEach((line, i) => ctx.fillText(line, width - inset - pad, boxY + pad + i * lineH, usable));
  ctx.textBaseline = "alphabetic";
  const box = { boxX, boxY, boxW, inset, fontSize };

  if (width < Config.exportPlain.scaleBarMinWidthPx) return box;
  const scaleFont = Math.max(14, Math.round(fontSize * 1.2));
  const bar = scaleBarSize(mPerPx, width);
  const scaleBoxW = bar.scaleW + 20;
  const besideBox = boxX - inset >= inset + scaleBoxW;
  const x = inset + 10;
  const y = besideBox ? height - inset - 10 : boxY - inset - 10;
  drawScaleBar(ctx, x, y, bar, scaleFont);
  return box;
}

function loadExportTiles(tiles, layer, pixelRatio, signal) {
  signal.throwIfAborted();
  const concurrency = 6;
  const subdomains = layer.subdomains?.length ? layer.subdomains : ["a", "b", "c"];
  const active = new Set();
  const results = [];
  let index = 0;

  return new Promise((resolve, reject) => {
    const cleanup = (image) => {
      image.onload = null;
      image.onerror = null;
      active.delete(image);
    };
    const abort = () => {
      for (const image of active) {
        cleanup(image);
        image.removeAttribute("src");
      }
      reject(signal.reason);
    };

    const next = () => {
      if (index === tiles.length && active.size === 0) {
        signal.removeEventListener("abort", abort);
        if (results.length === 0) reject(new Error(t("basemap_unavailable")));
        else resolve(results);
        return;
      }
      while (active.size < concurrency && index < tiles.length) {
        const item = tiles[index++];
        const subdomain = subdomains[Math.abs(item.x + item.y) % subdomains.length];
        const url = layer.url
          .replace("{s}", subdomain)
          .replace("{z}", item.z)
          .replace("{x}", item.x)
          .replace("{y}", item.y)
          .replace("{r}", pixelRatio === 2 ? "@2x" : "");
        const image = new Image();
        active.add(image);
        image.crossOrigin = "anonymous";
        image.onload = () => {
          cleanup(image);
          results.push({ ...item, img: image });
          next();
        };
        image.onerror = () => {
          cleanup(image);
          console.warn("Tile error", url);
          next();
        };
        image.src = url;
      }
    };

    signal.addEventListener("abort", abort, { once: true });
    next();
  });
}

async function generateMapCanvas(signal) {
  console.log("=== EXPORT RENDER START ===");

  // 1. UI UPDATE
  const exportMenu = document.getElementById("export-menu");
  if (exportMenu) exportMenu.classList.remove("hidden"); // Ensure parent is visible!

  document.getElementById("export-setup").classList.add("hidden");
  document.getElementById("export-progress").classList.remove("hidden");


  function setStatus(msg) {
    console.log("Status:", msg);
    const titleEl = document.querySelector(".exporting-active");
    if (titleEl) titleEl.innerText = msg;
  }

  setStatus(t("locating"));

  // 2. PARAMETER
  const layerKey = exportLayerKey();
  const bounds = State.selection.finalBounds || State.map.getBounds();
  assertExportArea(bounds);
  // Raster-Ebene: die gewählte; bei Vektor-Ebenen der Untergrund/Rückfall (muss dieselbe Zoomstufe können).
  // Passt das Bild bei der gewählten Zoomstufe nicht in die Canvas-Grenze (exportCanvasAreaLimit), automatisch die
  // höchste Stufe nehmen, die passt; runImageExport meldet das nach dem Download (zoomReduced)
  const { layerConf, rasterConf, wantedZoom, fitZoom, layout, km } = exportZoomPlan(bounds);
  const isVector = !!layerConf.vector;
  if (fitZoom === null) throw new Error(t("too_large"));
  const targetZoom = fitZoom;
  const zoomReduced = fitZoom < wantedZoom ? { from: wantedZoom, to: fitZoom, km } : null;

  // DATEN LADEN (Explizit für diesen Ausschnitt & Zoom)
  setStatus(t("loading_data") || "Lade Daten..."); // Fallback String falls Key fehlt
  let elementsForExport = [];

  // NEU: Wenn wir aktuell auf Zoom < 15 sind, sind KEINE Hydranten im Cache.
  // Wir müssen zwingend die API fragen, da jeder Export zwingend Hydranten beinhalten soll,
  // unabhängig von der gewählten Export-Zoomstufe.
  const currentMapZoom = State.map.getZoom();
  const needsStrictOnlineFetch = currentMapZoom < 15;

  if (!needsStrictOnlineFetch) {
    // Falls die Karte gerade noch Daten im Hintergrund lädt (z. B. nach einem Pan), 
    // oder der Pufferring noch läuft, warten wir mit Timeout (max. 10s), damit wir den finalen Cache haben.
    let waitCycles = 0;
    const MAX_WAIT_CYCLES = 50;
    while (State.isFetchingData && waitCycles < MAX_WAIT_CYCLES) {
      signal.throwIfAborted();
      setStatus(`${t("loading_data") || "Lade Daten..."} (Warte auf Karte)`);
      await new Promise(r => setTimeout(r, 100));
      waitCycles++;
    }
    if (waitCycles >= MAX_WAIT_CYCLES) {
      console.warn("Export: Timeout beim Warten auf Hintergrund-Ladevorgang der Karte. Fahre mit verfügbaren Daten fort.");
    }
    await waitForPendingBuffers({ signal, timeoutMs: 5000 });
    signal.throwIfAborted();

    // Liegt der gewünschte Export-Ausschnitt VOLLSTÄNDIG innerhalb der BBox,
    // die die App zuletzt für die Darstellung geladen hat?
    const availableCachedElements = getCachedExportElements();
    if (availableCachedElements.length > 0) {
      // loadedPoiBounds = tatsächlich geladener Bereich (Pipeline inkl. Pufferring, Overpass = Query-Bounds)
      const loadedBounds = State.loadedPoiBounds || State.queryBounds;
      if (loadedBounds && loadedBounds.contains(bounds)) {
        console.log("Export: Cache enthält Daten für diesen KOMPLETTEN Bereich -> Nutze Cache.");
        elementsForExport = preprocessElementsForExport(availableCachedElements);
      } else {
        console.log("Export: Bereich ist zu groß oder liegt außerhalb des Karten-Caches -> Erzwinge Download.");
      }
    }
  }

  // Wenn Cache nicht reichte oder needsStrictOnlineFetch true war -> Online-Abfrage
  if (elementsForExport.length === 0) {
    try {
      console.log(`Fetching export data for bounds. Strict Online Fetch? ${needsStrictOnlineFetch}`);
      const data = await fetchDataForExport(bounds, targetZoom, signal);
      elementsForExport = preprocessElementsForExport(data.elements || []);

      // Fallback: Wenn Online leer, aber Cache existiert (vielleicht knapp daneben?), war vorher schon Handled.
      // Aber hier nochmal zur Sicherheit.
      const fallbackCachedElements = getCachedExportElements();
      if (elementsForExport.length === 0 && fallbackCachedElements.length > 0) {
        console.warn("Export: Online-Daten leer, nutze Cache als Fallback.");
        elementsForExport = preprocessElementsForExport(fallbackCachedElements);
      }

      showNotification(`Export: ${elementsForExport.length} Objekte (Online geladen).`, 3000, 'info');
    } catch (e) {
      if (e?.name === 'AbortError') throw e;
      // Unter Zoom 15 hält der Karten-Cache nur Feuerwachen (keine Hydranten): ein Plan daraus wäre still unvollständig.
      // Dann lieber eine Fehlermeldung statt eines Exports ohne Hydranten (oder endlosem Warten).
      if (needsStrictOnlineFetch && State.loadedPoiMode !== 'all') {
        const key = typeof e?.message === 'string' && e.message.startsWith('err_') ? e.message : 'err_generic';
        throw new Error(t(key), { cause: e });
      }
      console.warn("Export-Fetch fehlgeschlagen, nutze Cache als Fallback", e);
      const fallbackCachedElements = getCachedExportElements();
      elementsForExport = preprocessElementsForExport(fallbackCachedElements);
      showNotification(`Export Warnung: Ladefehler, nutze Cache (${elementsForExport.length} Objekte).`, 5000, 'warning');
    }
  } else {
    showNotification(`Export: ${elementsForExport.length} Objekte (aus Cache).`, 2000, 'info');
  }
  signal.throwIfAborted();
  console.log("Final export elements count:", elementsForExport.length);

  const nw = bounds.getNorthWest();
  const se = bounds.getSouthEast();

  // 3. ORTSBESTIMMUNG
  const displayTitle = await resolveExportTitle(bounds, signal);
  signal.throwIfAborted();

  // 4. GRÖSSE BERECHNEN (Präzise Pixel-Mathe für exakte Export-Proportionen)
  const exactMapW = (lon2tile(se.lng, targetZoom) - lon2tile(nw.lng, targetZoom)) * 256;
  const exactMapH = (lat2tile(se.lat, targetZoom) - lat2tile(nw.lat, targetZoom)) * 256;
  const { margin, bannerH, footerH, mapWidth, mapHeight, mapTop, totalWidth, totalHeight } =
    exportCanvasLayout(exactMapW, exactMapH, State.exportFormat, layout);

  const tempCanvas = document.createElement("canvas");
  const tempCtx = tempCanvas.getContext("2d");
  tempCtx.font = "bold 44px Arial, sans-serif";
  const titleText = displayTitle || "Ort- und Hydrantenplan";
  const titleWidth = tempCtx.measureText(titleText).width;

  // Zentrum der Auswahl in WebMercator
  const centerTileX = (lon2tile(nw.lng, targetZoom) + lon2tile(se.lng, targetZoom)) / 2;
  const centerTileY = (lat2tile(nw.lat, targetZoom) + lat2tile(se.lat, targetZoom)) / 2;

  // Doppelte Auflösung (@2x-Kacheln), wenn die Ebene sie anbietet und der Canvas klein genug bleibt.
  // Gezeichnet wird weiter in logischen Pixeln (ctx.scale), Kacheln, Marker und Schrift werden dadurch schärfer.
  const pixelRatio = getExportPixelRatio(layerConf, totalWidth, totalHeight);

  // Logischer Kachel-Startpunkt dieses Canvas-Ausschnitts, auf ganze Geräte-Pixel gelegt (sonst helle Nähte, s. snapTileOrigin)
  const startTileX = snapTileOrigin(centerTileX - (mapWidth / 256) / 2, pixelRatio);
  const startTileY = snapTileOrigin(centerTileY - (mapHeight / 256) / 2, pixelRatio);
  const endTileX = startTileX + (mapWidth / 256);
  const endTileY = startTileY + (mapHeight / 256);

  // Kacheln, die tatsächlich heruntergeladen werden müssen (Integer-Index)
  const tileX1 = Math.floor(startTileX);
  const tileY1 = Math.floor(startTileY);
  const tileX2 = Math.ceil(endTileX) - 1;
  const tileY2 = Math.ceil(endTileY) - 1;

  const mPerPx =
    (Math.cos((bounds.getCenter().lat * Math.PI) / 180) *
      2 *
      Math.PI *
      6378137) /
    (256 * Math.pow(2, targetZoom));

  if (!fitsExportCanvas(totalWidth * pixelRatio, totalHeight * pixelRatio)) {
    throw new Error(t("too_large"));
  }

  // 5. CANVAS
  // (Schlüssel "export_rendering" gab es in keiner Sprache: die Statuszeile zeigte den Rohtext)
  setStatus(t("loading_tiles"));

  // Kurzer Timeout, damit das UI den Status aktualisieren kann, bevor der Main Thread blockiert
  await new Promise(resolve => setTimeout(resolve, 50));
  signal.throwIfAborted();

  const canvas = document.createElement("canvas");
  canvas.width = totalWidth * pixelRatio;
  canvas.height = totalHeight * pixelRatio;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error(t("too_large"));
  ctx.scale(pixelRatio, pixelRatio);

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, totalWidth, totalHeight);

  // 6. KACHELN LADEN
  setStatus(`${t("loading_tiles")} (Z${targetZoom})...`);
  const tileQueue = [];
  for (let x = tileX1; x <= tileX2; x++) {
    for (let y = tileY1; y <= tileY2; y++) {
      tileQueue.push({ x, y, z: targetZoom });
    }
  }

  // Nur innerhalb der eigentlichen Karte zeichnen (schützt Rand & Header vor Kacheln/Icons)
  ctx.save();
  ctx.beginPath();
  ctx.rect(margin, mapTop, mapWidth, mapHeight);
  ctx.clip();

  // 7. ZEICHNEN: Vektor-Grundkarte (eigene Ebene) oder Rasterkacheln
  const drawRaster = async () => {
    const results = await loadExportTiles(tileQueue, rasterConf, pixelRatio, signal);
    signal.throwIfAborted();
    drawExportTiles(ctx, results, { startTileX, startTileY, left: margin, top: mapTop });
  };
  // Quellenangabe der Grundkarte im Kopf: hängt davon ab, was tatsächlich gezeichnet wurde
  let basemapAttribution = rasterConf.textAttr || "";
  let vectorDrawn = false;
  let basemapFallback = null; // Grund (Text); runImageExport meldet ihn nach dem Download (sonst überschreibt "Download gestartet" die Warnung)
  let basemapFallbackKey = "export_basemap_fallback"; // Text der Meldung je Art der Vektorkarte
  let cartoLogo = null; // { img } nur bei gezeichneter CARTO-Vektorkarte (Logo-Pflicht des Vector Grant)
  if (isVector && layerConf.vector === "carto") {
    // CARTO-Vektorkarte: weltweit, also kein Untergrund. Gezeichnet wird die ganze Exportfläche bei der Export-Zoomstufe,
    // nicht der sichtbare Ausschnitt. Fehlt eine Kachel oder scheitert WebGL: Raster-Zwilling derselben Karte.
    basemapFallbackKey = "export_carto_vector_fallback";
    try {
      const mod = await import("./basemap-carto.js");
      signal.throwIfAborted();
      setStatus(`${t("loading_tiles")} (Z${targetZoom})`);
      await mod.renderCartoToCanvas(ctx, {
        styleUrl: layerConf.styleUrl, startTileX, startTileY, zoom: targetZoom, width: mapWidth, height: mapHeight,
        left: margin, top: mapTop, pixelRatio, signal, lang: getLang(),
        onProgress: (done, total) => { if (total > 1 && done < total) setStatus(`${t("loading_tiles")} (Z${targetZoom}, ${done + 1}/${total})`); },
      });
      vectorDrawn = true;
      basemapAttribution = layerConf.textAttr || "";
      if (layerConf.cartoLogo) cartoLogo = { img: await loadCartoLogoImage() };
    } catch (e) {
      if (signal.aborted) throw signal.reason ?? e;
      console.warn("Export: CARTO-Vektorkarte nicht gezeichnet, nutze Rasterkacheln", e);
      basemapFallback = String(e?.message || e || "?").slice(0, 120);
      // Teilweise gezeichnete Blöcke nicht unter den Rasterkacheln stehen lassen
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(margin, mapTop, mapWidth, mapHeight);
    }
  } else if (isVector) {
    try {
      const mod = await import("./basemap-ofm.js");
      const source = await mod.getBasemapSource();
      if (!source) throw new Error("Grundkarte nicht veröffentlicht");
      signal.throwIfAborted();
      const rect = tileRectToBounds({ startTileX, startTileY, width: mapWidth, height: mapHeight, zoom: targetZoom });
      const underlay = mod.needsUnderlay(rect, source.bounds);
      // Außerhalb der Datei ist die Vektorkarte durchsichtig: dort die CARTO-Vektorkarte darunter, wie auf dem
      // Bildschirm (mit Logo); scheitert sie, deren Rasterkacheln
      let underlayDrawn = false;
      const underlayConf = Config.layers[layerConf.exportUnderlay];
      if (underlay && underlayConf?.vector === "carto") {
        try {
          const cmod = await import("./basemap-carto.js");
          signal.throwIfAborted();
          await cmod.renderCartoToCanvas(ctx, {
            styleUrl: underlayConf.styleUrl, startTileX, startTileY, zoom: targetZoom, width: mapWidth, height: mapHeight,
            left: margin, top: mapTop, pixelRatio, signal, lang: getLang(),
          });
          underlayDrawn = true;
          if (underlayConf.cartoLogo) cartoLogo = { img: await loadCartoLogoImage() };
        } catch (err) {
          if (signal.aborted) throw signal.reason ?? err;
          console.warn("Export: CARTO-Untergrund nicht als Vektorkarte gezeichnet, nutze Rasterkacheln", err);
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(margin, mapTop, mapWidth, mapHeight);
        }
      }
      if (underlay && !underlayDrawn) {
        // Fehlt der Untergrund (z. B. CARTO gesperrt), bleibt der Rand eben weiß; die eigene Karte wird trotzdem gezeichnet
        underlayDrawn = await drawRaster().then(() => true, (err) => {
          if (signal.aborted) throw signal.reason ?? err;
          console.warn("Export: Untergrund außerhalb der Grundkarte fehlt", err);
          return false;
        });
      }
      setStatus(`${t("loading_tiles")} (Z${targetZoom})`);
      await mod.renderBasemapToCanvas(ctx, {
        url: source.url, bounds: source.bounds, startTileX, startTileY, zoom: targetZoom, width: mapWidth, height: mapHeight,
        left: margin, top: mapTop, pixelRatio, signal,
        onProgress: (done, total) => { if (total > 1 && done < total) setStatus(`${t("loading_tiles")} (Z${targetZoom}, ${done + 1}/${total})`); },
      });
      vectorDrawn = true;
      basemapAttribution = [layerConf.textAttr, underlayDrawn ? rasterConf.textAttr : ""].filter(Boolean).join(" | ");
    } catch (e) {
      if (signal.aborted) throw signal.reason ?? e;
      // Kein WebGL, Basiskarte nicht erreichbar o. Ä.: Export wie bisher mit der Raster-Ebene. Sichtbar melden, sonst wundert
      // man sich über die CARTO-Karte im Ergebnis; der Grund steht in der Konsole.
      console.warn("Export: Vektor-Grundkarte nicht gezeichnet, nutze Rasterkacheln", e);
      // Kurzer technischer Grund für die Meldung (z. B. kein WebGL, Zeitlimit), damit man ohne Konsole sieht, woran es lag
      basemapFallback = String(e?.message || e || "?").slice(0, 120);
      cartoLogo = null; // die Rasterkacheln überdecken einen schon gezeichneten CARTO-Untergrund
    }
  }
  if (!vectorDrawn) await drawRaster();

  // Druckkurve (und ggf. S/W): nur die Kacheln, vor Grenzen und Markern (deren Farben bleiben unverändert)
  // getImageData arbeitet in Geräte-Pixeln, darum der Bereich mal pixelRatio
  applyPrintTone(
    ctx,
    margin * pixelRatio,
    mapTop * pixelRatio,
    mapWidth * pixelRatio,
    mapHeight * pixelRatio,
    // Druckkurve je gezeichneter Ebene: Rasterkacheln (bei Vektor-Ebenen der Rückfall) bzw. die Vektorkarte selbst
    // (eigene Grundkarte ohne Eintrag: schon kräftig genug); S/W für jede Ebene
    Config.exportPrintTone?.[vectorDrawn ? layerKey : (isVector ? layerConf.exportLayer : layerKey)] ?? null,
    State.exportColorMode === "bw" ? monochromeToneFor(Config.exportMonochrome, vectorDrawn ? layerKey : (isVector ? layerConf.exportLayer : layerKey)) : null,
  );

  // 8. OVERLAYS ZEICHNEN
  setStatus(t("render_infra"));



  console.log("Export: Rendering markers...", elementsForExport.length);

  // Versatz berechnen (für exakte Positionierung der Marker)
  const originTileX = startTileX;
  const originTileY = startTileY;

  // Boundaries zeichnen (z.B. Gemeindegrenzen)
  for (const el of elementsForExport) {
    if (isBoundaryElement(el)) {
      // Linie zeichnen
      const coords = el.geometry.map(p => {
        const px = (lon2tile(p.lon, targetZoom) - originTileX) * 256 + margin;
        const py = (lat2tile(p.lat, targetZoom) - originTileY) * 256 + mapTop;
        return [px, py];
      });

      ctx.beginPath();
      ctx.strokeStyle = (layerKey === 'satellite') ? Config.colors.boundsSatellite : Config.colors.bounds;
      ctx.lineWidth = (layerKey === 'satellite') ? 3 : 1;
      ctx.setLineDash([10, 10]);
      ctx.moveTo(coords[0][0], coords[0][1]);
      for (let i = 1; i < coords.length; i++) ctx.lineTo(coords[i][0], coords[i][1]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // Marker zeichnen
  // ... (Code bleibt gleich, nur Kontext ist ctx)
  for (const el of elementsForExport) {
    if (isBoundaryElement(el)) continue; // Schon gemalt

    const point = getElementLatLon(el);
    if (!point) continue;
    const { lat, lon } = point;

    const tx = (lon2tile(lon, targetZoom) - originTileX) * 256 + margin;
    const ty = (lat2tile(lat, targetZoom) - originTileY) * 256 + mapTop;

    const tags = el.tags || {};
    const isStation = tags.amenity === "fire_station" || tags.building === "fire_station";
    let type = isStation
      ? "station"
      : tags.emergency === "defibrillator"
        ? "defibrillator"
        : tags["fire_hydrant:type"] || tags.emergency || "fire_hydrant";
    type = getHydrantMarkerType(type, tags);

    if (
      tx < margin ||
      tx > mapWidth + margin ||
      ty < mapTop ||
      ty > mapHeight + mapTop
    )
      continue;

    // Wir zeichnen jetzt IMMER das volle Icon, egal welche Zoomstufe der Export ist. 
    // Der Nutzer wünscht explizit gut lesbare Hydranten auf allen Plänen.
    drawCanvasIcon(ctx, tx, ty, type, isStation, type === 'defibrillator', tags);
  }
  ctx.restore();

  // 9. RAHMEN ODER QUELLENANGABE IM BILD
  setStatus(t("layout_final"));
  const attribution = exportAttributionText(basemapAttribution);

  if (layout === "plain") {
    const box = drawPlainOverlay(ctx, { width: totalWidth, height: totalHeight, format: State.exportFormat, attribution, mPerPx });
    // Logo rechts über der Quellenangabe, wie auf der Karte
    if (cartoLogo) {
      drawCartoLogo(ctx, cartoLogo.img, {
        x: totalWidth - box.inset, bottom: box.boxY - Math.round(box.fontSize * 0.3),
        height: Math.max(16, Math.round(box.fontSize * 1.4)), align: "right",
      });
    }
    const safeTitle = exportFilenameTitle(titleText);
    return { canvas, filename: `${safeTitle}_Z${targetZoom}`, basemapFallback, basemapFallbackKey, zoomReduced, layout, pixelRatio, title: titleText, attribution };
  }

  ctx.fillStyle = Config.colors.bgHeader;
  ctx.fillRect(margin, margin, mapWidth, bannerH);
  ctx.strokeStyle = "rgba(15, 23, 42, 0.2)";
  ctx.lineWidth = 3;
  ctx.strokeRect(margin, margin, mapWidth, bannerH);
  ctx.strokeRect(margin, mapTop, mapWidth, mapHeight);

  const centerX = margin + mapWidth / 2;
  ctx.fillStyle = Config.colors.textMain;
  ctx.textAlign = "center";
  const titleFontSize = Math.max(18, Math.min(44, ((mapWidth - 40) / titleWidth) * 44));
  ctx.font = `bold ${titleFontSize}px Arial, sans-serif`;
  ctx.fillText(titleText, centerX, margin + 55);

  const now = new Date();
  ctx.font = "22px Arial, sans-serif";
  ctx.fillStyle = Config.colors.textSub;
  const localeMap = { de: "de-DE", en: "en-US" };
  const dateLocale = localeMap[getLang()] || "en-US";
  const dateStr = now.toLocaleDateString(dateLocale, { year: "numeric", month: "long" });
  ctx.fillText(
    `${t("legend_date")}: ${dateStr} | ${t("legend_res")}: Zoom ${targetZoom} (~${(mPerPx / pixelRatio).toFixed(2)} m/px)`,
    centerX,
    margin + 95,
  );

  ctx.font = "italic 16px Arial, sans-serif";
  ctx.fillStyle = "#64748b";
  ctx.fillText(OSM_DATA_ATTRIBUTION, centerX, margin + 123, mapWidth - 24);
  ctx.fillText(
    basemapAttribution,
    centerX,
    margin + 146,
    mapWidth - 24,
  );

  // CARTO-Logo unten links in der Karte (rechts steht der Maßstab), Quellenangabe steht im Kopf
  if (cartoLogo) drawCartoLogo(ctx, cartoLogo.img, { x: margin + 16, bottom: mapTop + mapHeight - 16, height: 28, align: "left" });

  // Maßstab unten rechts in der Karte
  const bar = scaleBarSize(mPerPx, mapWidth);
  drawScaleBar(ctx, margin + mapWidth - bar.scaleW - 40, mapTop + mapHeight - 40, bar);

  // Footer
  const footerY = mapTop + mapHeight + footerH / 2 + 10;
  ctx.fillStyle = Config.colors.textSub;
  ctx.textAlign = "left";
  ctx.font = "16px Arial, sans-serif";
  ctx.fillText("OpenFireMap.org", margin, footerY);
  ctx.textAlign = "right";
  const timeStr = now.toLocaleString(dateLocale, {
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  });
  ctx.fillText(timeStr, margin + mapWidth, footerY);

  const safeTitle = exportFilenameTitle(titleText);
  return { canvas, filename: `${safeTitle}_Z${targetZoom}`, basemapFallback, basemapFallbackKey, zoomReduced, layout, pixelRatio, title: titleText, attribution };
}

// -----------------------------------------------------------
// EXPORT IMPL: PNG
// -----------------------------------------------------------
export function exportAsPNG() {
  return runImageExport(async ({ canvas, filename }, signal) => {
    const statusEl = document.querySelector(".exporting-active");
    if (statusEl) statusEl.innerText = "Speichere PNG...";

    // Als Blob statt Data-URL: große Bilder (Zoom 18 über mehrere km) ergäben eine Data-URL von vielen 100 MB, die der
    // Browser als Link nicht mehr zuverlässig herunterlädt. Den Dateinamen behält downloadExportBlob (Link im DOM,
    // Objekt-URL erst nach einer Minute freigegeben).
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    // Abbruch während der Kodierung: nichts herunterladen (runImageExport meldet dann auch keinen Erfolg)
    signal.throwIfAborted();
    if (!blob) throw new Error(t("too_large"));
    downloadExportBlob(blob, `${filename}.png`);
  }, "Download gestartet (PNG)!");
}

// -----------------------------------------------------------
// EXPORT IMPL: PDF
// -----------------------------------------------------------
export function exportAsPDF() {
  return runImageExport(({ canvas, filename, layout, pixelRatio, title, attribution }) => {
    const statusEl = document.querySelector(".exporting-active");
    if (statusEl) statusEl.innerText = "Erstelle PDF...";

    // 1. PDF initialisieren
    // A4, Orientierung nach dem Canvas. „Nur Karte“ im freien Format: Seite so groß wie das Bild (keine weißen Ränder)
    const orient = canvas.width > canvas.height ? "l" : "p";
    const pdf = new jsPDF({
      orientation: orient,
      unit: "mm",
      format: pdfPageFormat({ layout, format: State.exportFormat, width: canvas.width / (pixelRatio || 1), height: canvas.height / (pixelRatio || 1) }),
      compress: true
    });
    // Quellenangabe auch in den Dateieigenschaften (ersetzt nicht die sichtbare Angabe im Bild)
    pdf.setProperties({ title: title || filename, subject: attribution || "", creator: "OpenFireMap.org" });

    // 2. Maße berechnen (Einpassen auf A4)
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();

    // Ratio
    const ratioCanvas = canvas.width / canvas.height;
    const ratioPage = pageWidth / pageHeight;

    let renderW, renderH;

    if (ratioCanvas > ratioPage) {
      // Breiter als Seite -> Breite füllen
      renderW = pageWidth;
      renderH = pageWidth / ratioCanvas;
    } else {
      // Höher als Seite -> Höhe füllen
      renderH = pageHeight;
      renderW = pageHeight * ratioCanvas;
    }

    // Zentrieren
    const x = (pageWidth - renderW) / 2;
    const y = (pageHeight - renderH) / 2;

    // 3. Canvas als Bild hinzufügen
    // toDataURL ist synchron und kann bei riesigen Canvas blocken, aber jsPDF braucht es.
    const imgData = canvas.toDataURL("image/jpeg", 0.92); // JPEG für kleinere PDF-Größe; 0,92 hält feine Linien und Schrift sauber
    if (imgData === "data:,") throw new Error(t("too_large"));
    pdf.addImage(imgData, "JPEG", x, y, renderW, renderH);

    // 4. Speichern
    pdf.save(`${filename}.pdf`);
  }, "Download gestartet (PDF)!");
}

/**
 * Seitenformat des PDF: A4, außer „Nur Karte“ im freien Format, dann [Breite, Höhe] in mm aus den logischen Pixeln
 * bei Config.exportPlain.pdfDpi (DIN-Formate haben bei „Nur Karte“ schon das A4-Verhältnis und füllen die Seite).
 */
export function pdfPageFormat({ layout, format, width, height }) {
  if (layout !== "plain" || format === "a4l" || format === "a4p") return "a4";
  const mmPerPx = 25.4 / Config.exportPlain.pdfDpi;
  return [Math.round(width * mmPerPx * 10) / 10, Math.round(height * mmPerPx * 10) / 10];
}

async function runImageExport(download, message) {
  cancelExport();
  const controller = new AbortController();
  State.controllers.export = controller;
  try {
    const result = await generateMapCanvas(controller.signal);
    controller.signal.throwIfAborted();
    await download(result, controller.signal);
    controller.signal.throwIfAborted();
    toggleExportMenu();
    // Eigene Karte gewählt, aber CARTO exportiert: als Warnung zusammen mit der Download-Meldung, damit sie stehen bleibt
    // Hinweise nach dem Download (sonst überschreibt "Download gestartet" sie): kleinere Zoomstufe, Rückfall auf CARTO
    const notes = [];
    if (result.zoomReduced) {
      const z = result.zoomReduced;
      notes.push(t("export_zoom_reduced").replaceAll("{to}", z.to).replaceAll("{from}", z.from).replaceAll("{km}", formatKm(z.km)));
    }
    if (result.basemapFallback) notes.push(`${t(result.basemapFallbackKey || "export_basemap_fallback")} (${result.basemapFallback})`);
    if (notes.length) showNotification([message, ...notes].join(" "), 12000, 'warning');
    else showNotification(message, 3000, 'success');
  } catch (error) {
    if (State.controllers.export === controller && !controller.signal.aborted && error?.name !== "AbortError") {
      console.error("EXPORT FEHLER:", error);
      showNotification("FEHLER: " + error.message, 8000, 'error');
    }
  } finally {
    if (State.controllers.export === controller) {
      State.controllers.export = null;
      document.getElementById("export-progress")?.classList.add("hidden");
      document.getElementById("export-setup")?.classList.remove("hidden");
    }
  }
}

// ... (Code davor bleibt unverändert)

/**
 * NEU: Initialisiert die Auswahl-Logik (Maus-Events).
 * Damit muss die app.js nicht mehr die Details kennen.
 */
/**
 * Initialisiert alle UI- und Map-Event-Listener für den Export-Workflow.
 * Diese Funktion wird genau einmal beim App-Start aufgerufen.
 */
export function initSelectionLogic() {
  if (!State.map) {
    console.error("Export-Logik Fehler: Karte noch nicht bereit.");
    return;
  }

  State.selection.clearRect = clearSelectionRect;
  State.map.registerStyleRestorer?.("ofm-export-selection", ensureSelectionOverlayLayers);

  // Die Event-Listener direkt an die Karte hängen
  State.map.on("mousedown", (e) => handleSelectionEvents(e, "down"));
  State.map.on("mousemove", (e) => handleSelectionEvents(e, "move"));
  State.map.on("mouseup", (e) => handleSelectionEvents(e, "up"));
  // Hinweis zur Zoom-Grenze hängt ohne Auswahl am sichtbaren Ausschnitt: nur bei offenem Export-Menü neu rechnen
  State.map.on("moveend", () => {
    if (!document.getElementById("export-menu")?.classList.contains("hidden")) updateZoomLimitHint();
  });

  console.log("Auswahl-Werkzeug wurde initialisiert.");
}

/**
 * Holt den Ortsnamen für eine Koordinate (z.B. für den Export-Titel).
 */
export async function fetchLocationTitle(lat, lon, signal) {
  try {
    const res = await fetch(
      `${Config.nominatimUrl}/reverse?format=json&lat=${lat}&lon=${lon}&zoom=18`,
      { signal },
    );
    if (!res.ok) return "";
    const d = await res.json();
    const addr = d?.address || {};
    const city = addr.city || addr.town || addr.village || addr.municipality || t("export_unknown_city");
    const suburb = addr.suburb || addr.neighbourhood || addr.hamlet || "";
    return city ? (suburb ? `${city} - ${suburb}` : city) : "";
  } catch (e) {
    if (!signal?.aborted) console.warn("Reverse Geocoding failed", e);
    return "";
  }
}

const iconCache = {};

/**
 * Hilfsfunktion zum Zeichnen der Icons auf Canvas (statt SVG-String parsing).
 * Nutzt Offscreen-Caching zur Performance-Steigerung und Vermeidung
 * von Safari-Bugs (fillText auf riesigen Canvases wird oft verschluckt).
 */
function drawCanvasIcon(ctx, x, y, type, isStation, isDefib, tags = {}) {
  const c = Config.colors;
  const waterKind = getWaterMarkerKind(type, tags);
  const cacheKey = isStation ? 'station' : (isDefib ? 'defib' : `${type}:${waterKind || ''}`);

  // Icon generieren und cachen, falls noch nicht vorhanden
  if (!iconCache[cacheKey]) {
    const offCanvas = document.createElement("canvas");
    offCanvas.width = 100;
    offCanvas.height = 100;
    const offCtx = offCanvas.getContext("2d");

    if (isStation) {
      // Wache: Haus-Symbol
      offCtx.fillStyle = c.station;
      offCtx.strokeStyle = "white";
      offCtx.lineWidth = 4;
      offCtx.beginPath();
      offCtx.moveTo(10, 40); offCtx.lineTo(50, 5); offCtx.lineTo(90, 40); offCtx.lineTo(90, 90); offCtx.lineTo(10, 90); offCtx.closePath();
      offCtx.fill(); offCtx.stroke();
      // Tor
      offCtx.fillStyle = "white";
      offCtx.globalAlpha = 0.9;
      offCtx.fillRect(30, 55, 40, 35);
      offCtx.globalAlpha = 1;
    } else if (isDefib) {
      // Defi: Herz + Blitz
      offCtx.fillStyle = c.defib;
      offCtx.strokeStyle = "white";
      offCtx.lineWidth = 5;
      offCtx.beginPath(); offCtx.arc(50, 50, 45, 0, Math.PI * 2); offCtx.fill(); offCtx.stroke();
      // Herz
      offCtx.fillStyle = "white";
      offCtx.beginPath(); offCtx.moveTo(50, 80); offCtx.quadraticCurveTo(10, 40, 50, 35); offCtx.quadraticCurveTo(90, 40, 50, 80); offCtx.fill();
      // Blitz
      offCtx.strokeStyle = c.defib; offCtx.lineWidth = 3;
      offCtx.beginPath(); offCtx.moveTo(55, 45); offCtx.lineTo(45, 55); offCtx.lineTo(55, 55); offCtx.lineTo(45, 65); offCtx.stroke();
    } else {
      // Hydrant / Wasser
      const isWater = Boolean(waterKind);
      const color = isWater ? c.water : c.hydrant;

      // Kreis
      offCtx.fillStyle = color;
      offCtx.strokeStyle = "white";
      offCtx.lineWidth = 5;
      offCtx.beginPath(); offCtx.arc(50, 50, 45, 0, Math.PI * 2); offCtx.fill(); offCtx.stroke();

      if (waterKind && waterKind !== 'groundwater_pipe') {
        offCtx.strokeStyle = "white";
        offCtx.lineWidth = 6;
        offCtx.lineCap = "round";
        offCtx.lineJoin = "round";
        if (waterKind === 'closed_water_tank') {
          offCtx.strokeRect(27, 31, 46, 39);
          offCtx.beginPath(); offCtx.moveTo(34, 25); offCtx.lineTo(66, 25); offCtx.stroke();
          offCtx.beginPath(); offCtx.moveTo(31, 53); offCtx.quadraticCurveTo(40, 47, 50, 53); offCtx.quadraticCurveTo(60, 59, 69, 53); offCtx.stroke();
        } else if (waterKind === 'water_tank') {
          offCtx.strokeRect(27, 34, 46, 38);
          offCtx.beginPath(); offCtx.moveTo(31, 54); offCtx.quadraticCurveTo(40, 48, 50, 54); offCtx.quadraticCurveTo(60, 60, 69, 54); offCtx.stroke();
        } else if (waterKind === 'open_water') {
          for (const y of [43, 57, 71]) {
            offCtx.beginPath(); offCtx.moveTo(25, y);
            offCtx.quadraticCurveTo(37, y - 10, 50, y);
            offCtx.quadraticCurveTo(63, y + 10, 75, y);
            offCtx.stroke();
          }
        } else if (waterKind === 'suction_point') {
          offCtx.beginPath(); offCtx.moveTo(72, 24); offCtx.lineTo(48, 58); offCtx.stroke();
          offCtx.beginPath(); offCtx.arc(45, 62, 7, 0, 2 * Math.PI); offCtx.stroke();
          offCtx.beginPath(); offCtx.moveTo(25, 70); offCtx.quadraticCurveTo(37, 62, 50, 70); offCtx.quadraticCurveTo(63, 78, 75, 70); offCtx.stroke();
        }
      } else if (type === 'wall') {
        offCtx.fillStyle = "none";
        offCtx.strokeStyle = "white";
        offCtx.lineWidth = 6;
        offCtx.beginPath(); offCtx.arc(42, 52, 18, 0, 2 * Math.PI); offCtx.stroke();
        offCtx.beginPath(); offCtx.moveTo(64, 34); offCtx.lineTo(64, 70); offCtx.stroke();
      } else {
        // Buchstabe und extra Grafiken
        let char = '';
        if (type === 'underground') char = 'U';
        if (type === 'wsh') {
          char = 'W';
          offCtx.strokeStyle = "white";
          offCtx.lineWidth = 4;
          offCtx.setLineDash([6, 4]);
          offCtx.beginPath(); 
          offCtx.arc(50, 50, 36, 0, Math.PI * 2); 
          offCtx.stroke();
          offCtx.setLineDash([]);
        }
        if (type === 'pillar') char = 'O';
        if (type === 'pipe') char = 'I';
        if (type === 'dry_barrel') char = 'Ø';

        if (char) {
          offCtx.fillStyle = "white";
          offCtx.font = "bold 50px Arial, sans-serif";
          offCtx.textAlign = "center";
          offCtx.textBaseline = "middle";
          offCtx.fillText(char, 50, 55);
        }
      }
    }
    iconCache[cacheKey] = offCanvas;
  }

  // Auf Ziel-Canvas zeichnen
  const scale = isStation ? 0.4 : 0.35;
  const size = 100 * scale;
  ctx.drawImage(iconCache[cacheKey], x - size / 2, y - size / 2, size, size);
}
