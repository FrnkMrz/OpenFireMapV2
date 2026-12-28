// Karte des Ortsplans mit MapLibre. Vorschau und Druck benutzen denselben Baustein: gleicher Stil, gleiche Symbole, gleiche Straßennamen.
// Das Kartenfeld ist in CSS-Pixeln immer so groß wie auf dem Papier (96 dpi); die Vorschau wird per CSS-Transform verkleinert, der Druck
// über pixelRatio feiner gezeichnet. Der Druckmaßstab legt damit die Zoomstufe fest (zoomForScale) und umgekehrt.
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
// Der Worker ist bei maplibre-gl 6 eine eigene Datei; ?url lässt Vite sie in die Auslieferung (assets/) übernehmen, sonst fehlt sie im Build
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { PMTiles, Protocol } from "pmtiles";
import { Config } from "../config.js";
import { SheetSource } from "./sheet-source.js";
import { buildStyle, zoomForScale, CSS_PX_PER_MM } from "./style.js";
import { ICON_PX, loadIcons } from "./icons.js";
import { rasterizeIcons } from "../basemap-icons.js";
import { forgetWaysSource, loadWaysSource, supplyLimitSigns, watchWays } from "../basemap-ways.js";
import { LIMITS, boxContains, limitLayerIds, paddedBox, withWays } from "../basemap-ways-style.js";
import { collectElements, buildFeatures, setFireFeatures } from "./fire.js";
import { arrowsAlong, onlyLocalStreets } from "./oneway.js";
import { streetLabelPoints, clipLineToBox } from "./labelpoints.js";

let sheetProtocol = null;

/** Basiskarte und Feuerwehr-Daten einmal je Seite anmelden; alle Karten der Seite teilen sich Archiv und Zwischenspeicher. Gibt das Archiv der Basiskarte zurück. */
export function registerArchives({ basemapUrl, fireUrl }) {
  const protocol = new Protocol(), archive = new PMTiles(new SheetSource(basemapUrl));
  sheetProtocol = protocol;
  protocol.add(archive);
  if (fireUrl) protocol.add(new PMTiles(new SheetSource(fireUrl)));
  maplibregl.setWorkerUrl(new URL(workerUrl, location.href).href);
  maplibregl.addProtocol("pmtiles", protocol.tile);
  return archive;
}

// Symbolgröße in mm Papier, nach Maßstab abgestuft; dazwischen wird über den Logarithmus des Maßstabs interpoliert
const SIZE_TABLE = [[2500, 3.6], [5000, 3.2], [10000, 2.6], [20000, 2.2]];
export function poiSizeMm(scale) {
  if (scale <= SIZE_TABLE[0][0]) return SIZE_TABLE[0][1];
  for (let i = 1; i < SIZE_TABLE.length; i++) {
    const [s1, v1] = SIZE_TABLE[i], [s0, v0] = SIZE_TABLE[i - 1];
    if (scale <= s1) return v0 + (v1 - v0) * (Math.log(scale / s0) / Math.log(s1 / s0));
  }
  return SIZE_TABLE[SIZE_TABLE.length - 1][1];
}
const STATION_FACTOR = 1.15 * 1.6; // Feuerwehrhäuser: 1,15 wie in der App, dazu 60 % größer

const ROAD_KINDS = ["highway", "major_road", "minor_road"];
const DATA_SOURCES = ["p", "ofm"];
const EXTRA_SOURCES = ["fire", "road-labels-fb-a", "road-labels-fb-b"];
const LIMIT_LAYERS = LIMITS.flatMap((limit) => limitLayerIds(limit, true));
const EMPTY = { type: "FeatureCollection", features: [] };
let basemapIconsPromise = null;
const getBasemapIcons = () => (basemapIconsPromise ||= rasterizeIcons(false));

export class SheetMap {
  /**
   * @param {{container:HTMLElement, src:object, lat:number, lon:number, scale:number, pixelRatio:number, mapStyle?:string, limits?:string[], interactive?:boolean}} o
   *   limits: "height" und "weight", je nachdem, welche Schilder erscheinen; src: Quellen aus sources.js; das Element muss schon seine Papiergröße in CSS-Pixeln haben
   */
  constructor({ container, src, lat, lon, scale, pixelRatio, mapStyle = "ofm", limits = [], interactive = false }) {
    this.src = src;
    this.scale = scale;
    this.mapStyle = mapStyle;
    this.limits = limits;
    this.destroyed = false;
    this.run = 0;
    this.oneway = null;
    this.ways = null; // Wege nach Zustand, sobald geladen (loadWays)
    this.waysBox = null;
    this.map = new maplibregl.Map({
      container,
      style: this.style(scale),
      center: [lon, lat],
      zoom: zoomForScale(scale, lat),
      minZoom: 8, maxZoom: 19,
      pixelRatio,
      maxCanvasSize: [Config.ortsplan.canvasMaxSidePx, Config.ortsplan.canvasMaxSidePx],
      canvasContextAttributes: { preserveDrawingBuffer: !interactive },
      attributionControl: false,
      fadeDuration: 0,
      interactive,
      trackResize: false, // die Größe setzt der Editor selbst (resize()), sonst käme ein zweites, verspätetes moveend
      // Das Blatt ist nach Norden ausgerichtet: nie drehen oder kippen
      dragRotate: false, pitchWithRotate: false, touchPitch: false, maxPitch: 0,
    });
    this.loaded = new Promise((resolve) => { this.map.once("load", resolve); });
    this.failed = 0; // Kacheln oder Quellen, die auch nach den Wiederholungen fehlen
    this.map.on("error", (e) => { if (DATA_SOURCES.includes(e.sourceId)) this.failed++; console.warn("Ortsplan-Karte:", e.error?.message || e); });
    supplyLimitSigns(this.map);
    this.map.on("styleimagemissing", () => { this.ensureBasemapIcons(); });
    this.map.on("styledata", () => { this.ensureBasemapIcons(); });
    if (interactive) {
      this.map.touchZoomRotate.disableRotation();
      this.map.keyboard.disableRotation();
    }
  }

  style(scale) {
    const style = buildStyle({ scale, mapStyle: this.mapStyle, pmtilesUrl: this.src.basemapUrl, ofmUrl: this.src.fireUrl, onewayData: this.oneway ? arrowsAlong(this.oneway, scale) : null, labelSpacingMm: 10 });
    return this.ways && this.mapStyle === "ofm" ? withWays(style, this.ways, this.waysBox, false, this.limits) : style;
  }

  visibleBox() {
    const b = this.map.getBounds();
    return { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() };
  }

  /** Wege nach Zustand einbauen. Fehlen sie oder fallen sie aus, bleiben die Wege der Grundkarte; der Plan scheitert daran nie. */
  async loadWays(tileTimeoutMs = Config.basemapWays.tileTimeoutMs) {
    if (this.src.dev || this.mapStyle !== "ofm" || this.ways) return;
    const source = await loadWaysSource();
    if (!source || this.destroyed || this.ways) return;
    await this.loaded;
    if (this.destroyed || this.ways) return;
    sheetProtocol?.add(source.archive);
    this.waysBox = paddedBox(this.visibleBox());
    this.ways = source;
    const follow = () => {
      const view = this.visibleBox();
      if (boxContains(this.waysBox, view)) return;
      this.waysBox = paddedBox(view);
      this.applyStyle();
    };
    this.map.on("moveend", follow);
    watchWays(this.map, {
      timeoutMs: tileTimeoutMs,
      onFail: () => { this.map.off("moveend", follow); this.ways = null; forgetWaysSource(); this.applyStyle(); },
    });
    this.applyStyle();
  }

  /** Registriert die Symbole der OpenFireMap-Feuerwehr-Grundkarte (POI-Schilder, Bahnübergänge, Einbahnpfeil). */
  async ensureBasemapIcons() {
    if (this.destroyed || this.mapStyle !== "ofm") return;
    const icons = await getBasemapIcons();
    if (this.destroyed || this.mapStyle !== "ofm") return;
    for (const [id, img] of icons) {
      if (!this.map.hasImage(id)) this.map.addImage(id, img.data, { pixelRatio: img.pixelRatio });
    }
  }

  setStyleMode(mapStyle) {
    if (mapStyle === this.mapStyle) return;
    this.mapStyle = mapStyle;
    this.applyStyle();
    this.ensureBasemapIcons();
  }

  /** Welche Schilder für Höhe und Gewicht erscheinen. */
  setLimits(limits) {
    if (limits.join() === this.limits.join()) return;
    this.limits = limits;
    if (this.ways) this.applyStyle();
  }

  /** Einbahn-Pfeile (nur wenn es die Datei gibt): die Richtung kommt aus OSM, siehe oneway.js. */
  async loadOneway() {
    if (!this.src.onewayUrl) return;
    try {
      const r = await fetch(this.src.onewayUrl);
      if (!r.ok || !(r.headers.get("content-type") || "").includes("json")) return;
      const data = onlyLocalStreets(await r.json()), image = (await loadIcons(["oneway"])).get("oneway");
      this.oneway = data;
      if (!this.map.isStyleLoaded()) await new Promise((resolve) => { this.map.once("load", resolve); });
      if (!this.map.hasImage("oneway")) this.map.addImage("oneway", image, { pixelRatio: 1 });
      this.applyStyle();
    } catch { /* ohne Datei: keine Pfeile */ }
  }

  applyStyle() {
    // Symbole und Ersatz-Namen liegen nicht im Stil; sie werden übernommen, sonst verschwänden sie bei jedem Maßstabswechsel kurz
    this.map.setStyle(this.style(this.scale), {
      diff: true,
      transformStyle: (prev, next) => {
        if (!prev) return next;
        const extra = prev.layers.filter((l) => EXTRA_SOURCES.includes(l.source)), limitsAt = next.layers.findIndex((l) => LIMIT_LAYERS.includes(l.id));
        const at = limitsAt < 0 ? next.layers.length : limitsAt;
        return {
          ...next,
          sources: { ...next.sources, ...Object.fromEntries(EXTRA_SOURCES.filter((id) => prev.sources[id]).map((id) => [id, prev.sources[id]])) },
          // Ersatz-Namen unter die Schilder: Was weiter oben liegt, bekommt zuerst Platz, und ein Name darf keine Grenze verdrängen
          layers: [...next.layers.slice(0, at), ...extra.filter((l) => l.source !== "fire"), ...next.layers.slice(at), ...extra.filter((l) => l.source === "fire")],
        };
      },
    });
  }

  /** Mitte und Druckmaßstab setzen. Straßenbreiten und Schrift hängen am Maßstab, darum folgt der Stil. */
  setView({ lat, lon, scale }) {
    if (scale !== this.scale) { this.scale = scale; this.applyStyle(); }
    this.map.jumpTo({ center: [lon, lat], zoom: zoomForScale(scale, lat) });
  }

  /** Maßstab, den die Karte gerade zeigt (während des Zoomens). */
  shownScale() {
    const c = this.map.getCenter();
    return this.scale * 2 ** (zoomForScale(this.scale, c.lat) - this.map.getZoom());
  }

  idle() {
    return new Promise((resolve) => { this.map.once("idle", resolve); this.map.triggerRepaint(); });
  }

  /**
   * Vervollständigt die Karte, wenn alle Kacheln da sind: Feuerwehr-Symbole nach den Regeln der App, danach die Straßennamen, die keinen Platz
   * auf der Linie gefunden haben. Rückgabe false: überholt, weil inzwischen ein neuer Lauf begonnen hat.
   */
  async settle() {
    const run = ++this.run, stale = () => run !== this.run;
    await this.ensureBasemapIcons();
    if (stale()) return false;
    await this.idle();
    if (stale()) return false;
    const { map, scale } = this, poi = poiSizeMm(scale);
    const feats = buildFeatures(collectElements(map), { clusterPoi: scale <= 5000 }); // wie die App ab Zoom 17: Objekte innerhalb 5 m werden eines
    await setFireFeatures(map, feats, { station: (poi * STATION_FACTOR * CSS_PX_PER_MM) / ICON_PX, poi: (poi * CSS_PX_PER_MM) / ICON_PX });
    if (stale()) return false;
    this.setLabels("road-labels-fb-a", [], false); this.setLabels("road-labels-fb-b", [], true);
    await this.idle();
    if (stale()) return false;
    // Erst ohne Überlappung, danach für die Übrigen mit Überlappung; beides unter den Symbolen
    const obstacles = feats.map((f) => f.geometry.coordinates);
    for (const [id, overlap] of [["road-labels-fb-a", false], ["road-labels-fb-b", true]]) {
      const pts = this.unlabelledStreets(obstacles, poi);
      if (!pts.length) break;
      this.setLabels(id, pts, overlap);
      await this.idle();
      if (stale()) return false;
    }
    return true;
  }

  /** Straßen im Ausschnitt, deren Name nirgends steht: Punkt in der Mitte des längsten Stücks (labelpoints.js). */
  unlabelledStreets(obstacles, poi) {
    const { map, scale } = this;
    const layers = ["road-labels", "road-labels-minor", "road-labels-major", "road-labels-fb-a", "road-labels-fb-b"].filter((l) => map.getLayer(l));
    const placed = new Set(map.queryRenderedFeatures({ layers }).map((f) => f.properties.name));
    const b = map.getBounds(), m = ((3 * scale) / 1000) / 111320; // 3 mm Rand: Namen sollen nicht am Kartenrand abgeschnitten werden
    const box = [b.getWest() + m, b.getSouth() + m, b.getEast() - m, b.getNorth() - m];
    const feats = [];
    for (const f of map.querySourceFeatures("p", { sourceLayer: "roads" })) {
      const p = f.properties || {};
      if (!p.name || !ROAD_KINDS.includes(p.kind) || p.is_tunnel === true || placed.has(p.name)) continue;
      const lines = f.geometry.type === "LineString" ? [f.geometry.coordinates] : f.geometry.type === "MultiLineString" ? f.geometry.coordinates : [];
      const pieces = lines.flatMap((l) => clipLineToBox(l, box));
      if (pieces.length) feats.push({ properties: { name: p.name, kind: p.kind }, geometry: { type: "MultiLineString", coordinates: pieces } });
    }
    const labelMm = (kind) => (kind === "minor_road" ? 1.75 : 2.1);
    return streetLabelPoints(feats, { obstacles, clearanceOf: (name, kind) => (((name.length * 0.55 * labelMm(kind)) / 2 + (poi * 1.15) / 2 + 0.6) * scale) / 1000 });
  }

  setLabels(id, pts, overlap) {
    const { map } = this;
    const data = pts.length ? { type: "FeatureCollection", features: pts.map((p) => ({ type: "Feature", geometry: { type: "Point", coordinates: p.coord }, properties: { name: p.name, kind: p.kind, rot: p.rot, len: p.lengthM } })) } : EMPTY;
    if (map.getSource(id)) { map.getSource(id).setData(data); return; }
    if (!pts.length) return;
    const refLayer = map.getLayer("road-labels") ? "road-labels" : "road-labels-minor";
    const lay = (n) => map.getLayoutProperty(refLayer, n), paint = (n) => map.getPaintProperty(refLayer, n);
    map.addSource(id, { type: "geojson", data });
    map.addLayer({
      id, type: "symbol", source: id,
      layout: {
        "text-field": ["get", "name"],
        "text-font": lay("text-font") ?? ["Noto Sans Regular"],
        "text-size": lay("text-size") ?? 8,
        "text-letter-spacing": lay("text-letter-spacing") ?? 0.03,
        "text-rotate": ["get", "rot"], "text-rotation-alignment": "map", "text-pitch-alignment": "map",
        "text-padding": lay("text-padding") ?? 1,
        "text-allow-overlap": overlap,
        "symbol-sort-key": ["*", ["get", "len"], -1], // längere Straßen zuerst
      },
      paint: {
        "text-color": paint("text-color") ?? "#1c1c1c",
        "text-halo-color": paint("text-halo-color") ?? "#ffffff",
        "text-halo-width": paint("text-halo-width") ?? 1.5,
      },
    }, map.getLayersOrder().find((l) => l === "fire-icons" || LIMIT_LAYERS.includes(l))); // unter Schildern und Symbolen: Namen dürfen Hydranten nie verdecken
  }

  /** Alle Kacheln noch einmal laden (nach einem Ladefehler). */
  reload() {
    this.failed = 0;
    for (const id of DATA_SOURCES) if (this.map.getSource(id)) this.map.refreshTiles(id);
  }

  destroy() { this.destroyed = true; this.run++; this.map.remove(); }
}

/** Karte unsichtbar in Druckauflösung zeichnen. use(canvas, map) arbeitet mit dem fertigen Bild, danach wird alles freigegeben. */
export async function withPrintMap({ src, lat, lon, scale, frame, pixelsPerMm, mapStyle = "ofm", limits = [], timeoutMs }, use) {
  const holder = document.createElement("div");
  holder.className = "op-print-map";
  holder.setAttribute("aria-hidden", "true");
  holder.style.position = "fixed";
  holder.style.width = `${Math.round(frame.w * CSS_PX_PER_MM)}px`;
  holder.style.height = `${Math.round(frame.h * CSS_PX_PER_MM)}px`;
  document.body.append(holder);
  const sheetMap = new SheetMap({ container: holder, src, lat, lon, scale, mapStyle, limits, pixelRatio: pixelsPerMm / CSS_PX_PER_MM });
  let timer = 0;
  try {
    await Promise.race([
      Promise.all([sheetMap.loadOneway(), sheetMap.loadWays(Config.basemapWays.printTileTimeoutMs)]).then(() => sheetMap.settle()),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Die Karte braucht zu lange zum Laden.")), timeoutMs); }),
    ]);
    // Fehlende Kacheln ergäben weiße Flecken auf dem gedruckten Plan: lieber melden als still ausliefern
    if (sheetMap.failed) throw new Error("Ein Teil der Karte konnte nicht geladen werden.");
    return await use(sheetMap.map.getCanvas(), sheetMap.map);
  } finally {
    clearTimeout(timer);
    sheetMap.destroy();
    holder.remove();
  }
}
