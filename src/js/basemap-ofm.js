// Eigene Basiskarte "OpenFireMap": Protomaps-Vektorkarte DACHLiLu (Feuerwehr-Stil, basemap-style.js) aus der Pipeline-Domain, gezeichnet mit MapLibre
// als Leaflet-Ebene. Wird erst beim Wählen der Ebene nachgeladen (MapLibre ist groß, das Hauptbundle bleibt schlank).
// Die Datei ist ein Rechteck um DACHLiLu plus Rand (Bereich steht im PMTiles-Kopf); außerhalb fehlen Kacheln, dort ist die
// Ebene durchsichtig und eine CARTO-Ebene darunter scheint durch (siehe map.js, needsUnderlay). Datenquelle wie beim Ortsplan: Zeigerdatei Config.ortsplan.basemapManifest.
import { Protocol, PMTiles } from "pmtiles";
import { maplibregl, ensureMaplibreWorker, renderStyleToCanvas } from "./basemap-gl.js";
import { buildFireStyle } from "./basemap-style.js";
import { rasterizeIcons } from "./basemap-icons.js";
// Die Leaflet-Anbindung importiert "leaflet"; vite.config.mjs lenkt das auf das globale window.L um (kein zweites Leaflet im Bundle)
import "@maplibre/maplibre-gl-leaflet";
import { Config } from "./config.js";
import { loadBasemapManifest } from "./basemap-manifest.js";

export { loadBasemapManifest };

let protocol = null;

function ensureProtocol() {
  if (protocol) return protocol;
  protocol = new Protocol();
  ensureMaplibreWorker();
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

const iconsPromises = new Map();

/** Schilder und Einbahnpfeil einmal rastern (SVG -> ImageData), danach für jede neue Ebene wiederverwenden. */
function loadIcons(night) {
  if (!iconsPromises.has(night)) iconsPromises.set(night, rasterizeIcons(night).catch((err) => { iconsPromises.delete(night); throw err; }));
  return iconsPromises.get(night);
}

/** Stil der Ebene: Feuerwehr-Stil (basemap-style.js), Schriften von dieser Webseite. */
export function buildStyle(pmtilesUrl, night = false, { hillshade = true, bounds = null } = {}) {
  return buildFireStyle({ pmtilesUrl, glyphsUrl: `${location.origin}/ortsplan-fonts/{fontstack}/{range}.pbf`, night, hillshade, demBounds: bounds });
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
export async function createOfmBasemapLayer(options = {}, night = false, { hillshade = true } = {}) {
  const manifest = await loadBasemapManifest();
  if (!manifest) return null;
  const url = `${Config.pipeline.url}/${manifest.file}`;
  const bounds = await readBounds(url);
  // Ohne bekannte Archivgrenzen keine weltweite Schummerung über den CARTO-Untergrund zeichnen
  const style = buildStyle(url, night, { hillshade: hillshade && Boolean(bounds), bounds });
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

/**
 * Zeichnet die Grundkarte in den Export-Canvas (blockweise, siehe renderStyleToCanvas in basemap-gl.js).
 * Ausrichtung wie die Rasterkacheln des Exports: Ursprung startTileX/startTileY bei Zoom `zoom`.
 * @param {CanvasRenderingContext2D} ctx Export-Canvas, mit ctx.scale(pixelRatio) skaliert
 * @param {{url:string, startTileX:number, startTileY:number, zoom:number, width:number, height:number, left:number,
 *   top:number, pixelRatio:number, signal?:AbortSignal, onProgress?:(done:number, total:number)=>void}} o
 */
export async function renderBasemapToCanvas(ctx, o) {
  ensureProtocol();
  const bounds = o.bounds ?? await readBounds(o.url);
  const icons = await loadIcons().catch(() => null);
  await renderStyleToCanvas(ctx, {
    ...o,
    style: buildStyle(o.url, false, { hillshade: o.hillshade !== false && Boolean(bounds), bounds }),
    setup: icons ? (glMap) => registerIcons(glMap, icons) : undefined,
  });
}

export { needsUnderlay } from "./basemap-coverage.js";
