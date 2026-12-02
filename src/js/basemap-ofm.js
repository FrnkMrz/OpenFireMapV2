// Eigene Basiskarte "OpenFireMap": Protomaps-Vektorkarte DACHLiLu (Feuerwehr-Stil, basemap-style.js) aus der Pipeline-Domain, gezeichnet mit MapLibre
// als Leaflet-Ebene. Wird erst beim Wählen der Ebene nachgeladen (MapLibre ist groß, das Hauptbundle bleibt schlank).
// Die Datei ist ein Rechteck um DACHLiLu plus Rand (Bereich steht im PMTiles-Kopf); außerhalb fehlen Kacheln, dort ist die
// Ebene durchsichtig und eine CARTO-Ebene darunter scheint durch (siehe map.js, needsUnderlay). Datenquelle wie beim Ortsplan: Zeigerdatei Config.ortsplan.basemapManifest.
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { Protocol, PMTiles } from "pmtiles";
import { buildFireStyle } from "./basemap-style.js";
import { rasterizeIcons } from "./basemap-icons.js";
import { planVectorBlocks, blockCamera } from "./basemap-export-plan.js";
// Die Leaflet-Anbindung importiert "leaflet"; vite.config.mjs lenkt das auf das globale window.L um (kein zweites Leaflet im Bundle)
import "@maplibre/maplibre-gl-leaflet";
import { Config } from "./config.js";

const BASEMAP_PATH_RE = /^(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.pmtiles$/i;

let protocol = null;
let manifestPromise = null;

function ensureProtocol() {
  if (protocol) return protocol;
  protocol = new Protocol();
  maplibregl.setWorkerUrl(new URL(workerUrl, location.href).href);
  maplibregl.addProtocol("pmtiles", protocol.tile);
  return protocol;
}

/**
 * Bereich der Datei aus dem PMTiles-Kopf. Die Datei wird beim Protokoll angemeldet, MapLibre nutzt denselben
 * (schon geladenen) Kopf. null, wenn der Kopf nicht lesbar ist: dann bleibt die Fremdkarte immer darunter.
 */
async function readBounds(pmtilesUrl) {
  try {
    const file = new PMTiles(pmtilesUrl);
    ensureProtocol().add(file);
    const h = await file.getHeader();
    const b = { south: h.minLat, west: h.minLon, north: h.maxLat, east: h.maxLon };
    return Object.values(b).every(Number.isFinite) && b.south < b.north && b.west < b.east ? b : null;
  } catch {
    return null;
  }
}

/** Liest die Zeigerdatei der Basiskarte; null, wenn sie fehlt oder ungültig ist. */
export function loadBasemapManifest() {
  if (!manifestPromise) {
    const url = `${Config.pipeline.url}/${Config.ortsplan.basemapManifest}`;
    manifestPromise = fetch(url, { signal: AbortSignal.timeout(Config.ortsplan.manifestTimeoutMs) })
      .then((r) => (r.ok ? r.json() : null))
      .then((m) => (typeof m?.file === "string" && BASEMAP_PATH_RE.test(m.file) ? m : null))
      .catch(() => null)
      .then((m) => {
        if (!m) manifestPromise = null; // nächster Versuch beim nächsten Wählen der Ebene
        return m;
      });
  }
  return manifestPromise;
}

const iconsPromises = new Map();

/** Schilder und Einbahnpfeil einmal rastern (SVG -> ImageData), danach für jede neue Ebene wiederverwenden. */
function loadIcons(night) {
  if (!iconsPromises.has(night)) iconsPromises.set(night, rasterizeIcons(night).catch((err) => { iconsPromises.delete(night); throw err; }));
  return iconsPromises.get(night);
}

/** Stil der Ebene: Feuerwehr-Stil (basemap-style.js), Schriften von dieser Webseite. */
export function buildStyle(pmtilesUrl, night = false) {
  return buildFireStyle({ pmtilesUrl, glyphsUrl: `${location.origin}/ortsplan-fonts/{fontstack}/{range}.pbf`, night });
}

/** Meldet die Symbole bei der MapLibre-Karte an; fehlt eines trotzdem, liefert styleimagemissing es nach. */
function registerIcons(glMap, icons) {
  const add = (id) => {
    const icon = icons.get(id);
    if (icon && !glMap.hasImage(id)) glMap.addImage(id, icon.data, { pixelRatio: icon.pixelRatio });
  };
  glMap.on("styleimagemissing", (e) => add(e.id));
  for (const id of icons.keys()) {
    try { add(id); } catch { /* Stil noch nicht bereit: styleimagemissing übernimmt */ }
  }
}

/**
 * Erzeugt die Leaflet-Ebene. Liefert null, wenn die Basiskarte nicht veröffentlicht ist.
 * @returns {Promise<{layer: L.Layer, manifest: object, bounds: object|null}|null>}
 */
export async function createOfmBasemapLayer(options = {}, night = false) {
  const manifest = await loadBasemapManifest();
  if (!manifest) return null;
  const url = `${Config.pipeline.url}/${manifest.file}`;
  const bounds = await readBounds(url);
  const style = buildStyle(url, night);
  // Ohne Symbole zeichnet die Karte trotzdem (nur ohne Schilder und Pfeile)
  const icons = await loadIcons(night).catch(() => null);
  const layer = window.L.maplibreGL({ style, interactive: false, ...options });
  if (icons) layer.once("add", () => registerIcons(layer.getMaplibreMap(), icons));
  return { layer, manifest, bounds };
}

/**
 * Quelle der Grundkarte für den Export: Datei-URL und Bereich aus dem PMTiles-Kopf.
 * @returns {Promise<{url: string, bounds: object|null}|null>} null, wenn die Basiskarte nicht veröffentlicht ist
 */
export async function getBasemapSource() {
  const manifest = await loadBasemapManifest();
  if (!manifest) return null;
  const url = `${Config.pipeline.url}/${manifest.file}`;
  return { url, bounds: await readBounds(url) };
}

/** Wartet auf "idle" (alles geladen und gezeichnet), höchstens timeoutMs; Abbruch über signal. */
function waitIdle(glMap, signal, timeoutMs) {
  return new Promise((resolve, reject) => {
    const done = (fn, v) => { clearTimeout(timer); signal?.removeEventListener("abort", onAbort); glMap.off("idle", onIdle); fn(v); };
    const onIdle = () => done(resolve);
    const onAbort = () => done(reject, signal.reason);
    const timer = setTimeout(() => done(reject, new Error("Grundkarte: Zeitlimit beim Zeichnen")), timeoutMs);
    glMap.once("idle", onIdle);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Zeichnet die Grundkarte in den Export-Canvas: unsichtbare MapLibre-Karte, Block für Block (passt in jeden
 * WebGL-Canvas), je Block mit Rand gezeichnet und nur der innere Teil übernommen (keine abgeschnittenen Beschriftungen
 * an den Nähten). Ausrichtung wie die Rasterkacheln des Exports: Ursprung startTileX/startTileY bei Zoom `zoom`.
 * @param {CanvasRenderingContext2D} ctx Export-Canvas, mit ctx.scale(pixelRatio) skaliert
 * @param {{url:string, startTileX:number, startTileY:number, zoom:number, width:number, height:number, left:number,
 *   top:number, pixelRatio:number, signal?:AbortSignal, onProgress?:(done:number, total:number)=>void}} o
 */
export async function renderBasemapToCanvas(ctx, o) {
  ensureProtocol();
  const icons = await loadIcons().catch(() => null);
  const { pad, blocks } = planVectorBlocks({ width: o.width, height: o.height, pixelRatio: o.pixelRatio });
  if (!blocks.length) return;

  const box = document.createElement("div");
  box.setAttribute("aria-hidden", "true");
  Object.assign(box.style, { position: "fixed", left: "-100000px", top: "0", width: "512px", height: "512px", pointerEvents: "none" });
  document.body.appendChild(box);
  const sizeBox = (b) => { box.style.width = `${b.w + 2 * pad}px`; box.style.height = `${b.h + 2 * pad}px`; };
  sizeBox(blocks[0]);

  const first = blockCamera(o, blocks[0]);
  let glMap = null;
  try {
    glMap = new maplibregl.Map({
      container: box,
      style: buildStyle(o.url),
      center: first.center,
      zoom: first.zoom,
      interactive: false,
      attributionControl: false,
      fadeDuration: 0, // Beschriftungen sofort voll sichtbar, sonst halb durchsichtig im Bild
      pixelRatio: o.pixelRatio,
      canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true },
    });
    if (icons) registerIcons(glMap, icons);
    for (let i = 0; i < blocks.length; i++) {
      o.signal?.throwIfAborted();
      const b = blocks[i];
      sizeBox(b);
      const idle = waitIdle(glMap, o.signal, 60000);
      glMap.resize();
      glMap.jumpTo(blockCamera(o, b));
      glMap.triggerRepaint();
      await idle;
      const pr = o.pixelRatio;
      ctx.drawImage(glMap.getCanvas(), pad * pr, pad * pr, b.w * pr, b.h * pr, o.left + b.x, o.top + b.y, b.w, b.h);
      o.onProgress?.(i + 1, blocks.length);
    }
  } finally {
    // auch wenn schon das Anlegen scheitert (kein WebGL): Hilfselement immer entfernen
    glMap?.remove();
    box.remove();
  }
}

export { needsUnderlay } from "./basemap-coverage.js";
