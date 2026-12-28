// Eigene Basiskarte "OpenFireMap" & native MapLibre-GL-Basemap-Builder.
// Protomaps-Vektorkarte DACHLiLu (Feuerwehr-Stil, basemap-style.js) aus der Pipeline-Domain,
// sowie Raster-Basemaps (CARTO, Esri Satellit, OpenTopoMap, OSM, BayernAtlas).
// Außerhalb des PMTiles-Rechtecks scheint die eingebettete CARTO-Underlay-Source durch (visibility via needsUnderlay).
import { Protocol } from "pmtiles";
import { maplibregl, ensureMaplibreWorker, renderStyleToCanvas } from "./basemap-gl.js";
import { applyPrintBuildings, buildFireStyle } from "./basemap-style.js";
import { rasterizeIcons } from "./basemap-icons.js";
import { Config } from "./config.js";
import { loadBasemapManifest } from "./basemap-manifest.js";
import { openBasemapArchive } from "./basemap-source.js";
import { createWaysControl, loadWaysSource } from "./basemap-ways.js";
import { WAYS_SRC } from "./basemap-ways-style.js";
import { tileRectToBounds } from "./basemap-export-plan.js";

export { maplibregl, loadBasemapManifest };
export { needsUnderlay } from "./basemap-coverage.js";

export const UNDERLAY_SOURCE_ID = "ofm-underlay";
export const UNDERLAY_LAYER_ID = "ofm-underlay-layer";
export const RASTER_SOURCE_ID = "ofm-basemap-raster";
export const RASTER_LAYER_ID = "ofm-basemap-raster-layer";
export const TERRAIN_SOURCE_ID = "ofm-terrain-dem";
export const HILLSHADE_LAYER_ID = "ofm-terrain-hillshade";
export const TERRAIN_DEM_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";

let protocol = null;

/** Registriert Worker-URL und PMTiles-Protokoll einmalig für MapLibre GL. */
export function ensureProtocol() {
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
export async function readBasemapBounds(pmtilesUrl) {
  try {
    const file = openBasemapArchive(pmtilesUrl);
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
export function loadBasemapIcons(night = false) {
  const key = Boolean(night);
  if (!iconsPromises.has(key)) {
    iconsPromises.set(
      key,
      rasterizeIcons(key).catch((err) => {
        iconsPromises.delete(key);
        throw err;
      })
    );
  }
  return iconsPromises.get(key);
}

/** Stil der Ebene: Feuerwehr-Stil (basemap-style.js), Schriften von dieser Webseite. */
export function buildStyle(pmtilesUrl, night = false, { hillshade = true, bounds = null, buildings3d = false } = {}) {
  return buildFireStyle({ pmtilesUrl, glyphsUrl: `${location.origin}/ortsplan-fonts/{fontstack}/{range}.pbf`, night, hillshade, demBounds: bounds, buildings3d });
}

/** Meldet die Symbole bei der MapLibre-Karte an; fehlt eines trotzdem, liefert styleimagemissing es nach. */
export function registerIcons(glMap, icons) {
  if (!glMap || !icons) return;
  const add = (id) => {
    const icon = icons.get(id);
    if (icon && !glMap.hasImage(id)) glMap.addImage(id, icon.data, { pixelRatio: icon.pixelRatio });
  };
  if (!glMap.__ofmStyleImageHandlerBound) {
    glMap.__ofmStyleImageHandlerBound = true;
    glMap.on("styleimagemissing", (e) => {
      const currentIcons = glMap.__ofmCurrentIcons;
      if (!currentIcons) return;
      const icon = currentIcons.get(e.id);
      if (icon && !glMap.hasImage(e.id)) {
        try {
          glMap.addImage(e.id, icon.data, { pixelRatio: icon.pixelRatio });
        } catch {
          // Stil noch nicht bereit
        }
      }
    });
  }
  glMap.__ofmCurrentIcons = icons;
  for (const id of icons.keys()) {
    try {
      add(id);
    } catch {
      /* Stil noch nicht bereit: styleimagemissing übernimmt */
    }
  }
}

/** Expandiert `{s}`-Subdomains und `{r}`-Retina-Suffix für MapLibre-Raster-Sources. */
export function expandRasterTiles(layerCfg) {
  const retina = typeof window !== "undefined" && window.devicePixelRatio > 1 ? "@2x" : "";
  const url = String(layerCfg?.url || "").replace("{r}", retina);
  if (!url.includes("{s}")) return [url];
  const subs =
    Array.isArray(layerCfg.subdomains) && layerCfg.subdomains.length
      ? layerCfg.subdomains
      : ["a", "b", "c"];
  return subs.map((s) => url.replace("{s}", s));
}

/** Erzeugt einen nativen MapLibre-Style für eine Raster-Basiskarte aus `Config.layers`. */
export function buildRasterStyle(layerKey) {
  const rawConf = Config.layers[layerKey] || Config.layers.voyager_raster || Config.layers.voyager;
  // Bei Vektor-Ebenen (z. B. CARTO auf main) auf den konfigurierten Raster-Zwilling (exportLayer) ausweichen
  const conf = rawConf?.url ? rawConf : (Config.layers[rawConf?.exportLayer] || Config.layers.voyager_raster || Config.layers.voyager);
  return {
    version: 8,
    sources: {
      [RASTER_SOURCE_ID]: {
        type: "raster",
        tiles: expandRasterTiles(conf),
        tileSize: 256,
        maxzoom: conf.maxNativeZoom ?? conf.maxZoom ?? 18,
        attribution: rawConf?.attr || conf.attr || conf.textAttr || "",
      },
    },
    layers: [
      {
        id: RASTER_LAYER_ID,
        type: "raster",
        source: RASTER_SOURCE_ID,
      },
    ],
  };
}

/**
 * Erzeugt den nativen MapLibre-Style für "OpenFireMap" (Tag/Nacht) inklusive optionalem CARTO-Underlay.
 * Das Underlay liegt unterhalb der Protomaps-Ebenen und wird über `visibility` ein-/ausgeblendet,
 * sodass innerhalb von DACHLiLu keine Fremdkacheln geladen werden.
 *
 * @returns {Promise<{style: object, manifest: object, bounds: object|null, icons: Map|null}|null>}
 */
export async function buildOfmNativeStyle({ night = false, buildings3d = false, hillshade = true, underlayKey = "voyager", attr = "", underlayAttr = "", initialUnderlayVisible = false } = {}) {
  const manifest = await loadBasemapManifest();
  if (!manifest) return null;
  const url = `${Config.pipeline.url}/${manifest.file}`;
  const bounds = await readBasemapBounds(url);
  // Ohne bekannte Archivgrenzen keine weltweite Schummerung über den CARTO-Untergrund zeichnen
  const style = buildStyle(url, night, { hillshade: hillshade && Boolean(bounds), bounds, buildings3d });

  // Attribution an der Protomaps-Source setzen (OSM + Protomaps)
  if (style.sources?.protomaps) {
    style.sources.protomaps.attribution = attr || "";
  }

  // Eingebettete Underlay-Raster-Source (CARTO) für Gebiete außerhalb von DACHLiLu
  const rawUnderlay = Config.layers[underlayKey] || Config.layers.voyager_raster || Config.layers.voyager;
  const underlayConf = rawUnderlay?.url ? rawUnderlay : (Config.layers[rawUnderlay?.exportLayer] || Config.layers.voyager_raster);
  style.sources[UNDERLAY_SOURCE_ID] = {
    type: "raster",
    tiles: expandRasterTiles(underlayConf),
    tileSize: 256,
    maxzoom: underlayConf.maxNativeZoom ?? underlayConf.maxZoom ?? 18,
    attribution: underlayAttr || rawUnderlay?.attr || underlayConf?.attr || "",
  };
  style.layers.unshift({
    id: UNDERLAY_LAYER_ID,
    type: "raster",
    source: UNDERLAY_SOURCE_ID,
    layout: {
      visibility: initialUnderlayVisible ? "visible" : "none",
    },
  });

  // Ohne Symbole zeichnet die Karte trotzdem (nur ohne Schilder und Pfeile)
  const icons = await loadBasemapIcons(night).catch(() => null);
  return { style, manifest, bounds, icons };
}

/**
 * Quelle der Grundkarte für den Export: Datei-URL und Bereich aus dem PMTiles-Kopf.
 * @returns {Promise<{url: string, bounds: object|null}|null>} null, wenn die Basiskarte nicht veröffentlicht ist
 */
export async function getBasemapSource() {
  const manifest = await loadBasemapManifest();
  if (!manifest) return null;
  const url = `${Config.pipeline.url}/${manifest.file}`;
  return { url, bounds: await readBasemapBounds(url) };
}

/**
 * Zeichnet die Grundkarte in der Druckfassung (kräftige Gebäude) in den Export-Canvas (blockweise, siehe renderStyleToCanvas in basemap-gl.js).
 * Ausrichtung wie die Rasterkacheln des Exports: Ursprung startTileX/startTileY bei Zoom `zoom`.
 * @param {CanvasRenderingContext2D} ctx Export-Canvas, mit ctx.scale(pixelRatio) skaliert
 * @param {{url:string, startTileX:number, startTileY:number, zoom:number, width:number, height:number, left:number,
 *   top:number, pixelRatio:number, signal?:AbortSignal, onProgress?:(done:number, total:number)=>void}} o
 */
export async function renderBasemapToCanvas(ctx, o) {
  ensureProtocol();
  const bounds = o.bounds ?? await readBasemapBounds(o.url);
  const icons = await loadBasemapIcons(false).catch(() => null);
  const source = await loadWaysSource();
  o.signal?.throwIfAborted();
  const rect = tileRectToBounds(o);
  let ways = null;
  const draw = (withWays) => renderStyleToCanvas(ctx, {
    ...o,
    style: applyPrintBuildings(buildStyle(o.url, false, { hillshade: o.hillshade !== false && Boolean(bounds), bounds })),
    optionalSources: [WAYS_SRC], // die Wege sind eine Zugabe: ihr Ausfall bricht den Export nie ab
    setup: (glMap) => {
      if (icons) registerIcons(glMap, icons);
      if (!withWays) return;
      ways = createWaysControl(glMap, {
        theme: () => "day", addArchive, source, box: [rect.west, rect.south, rect.east, rect.north],
        tileTimeoutMs: Config.basemapWays.printTileTimeoutMs,
      });
      glMap.on("style.load", ways.sync);
    },
  });
  await draw(Boolean(source));
  // Mitten im Export ausgefallen: alles noch einmal ohne, sonst sähen die Blöcke verschieden aus
  if (ways?.failed) await draw(false);
}

/** Meldet ein geöffnetes Archiv beim PMTiles-Protokoll dieser Seite an. */
export function addArchive(archive) {
  ensureProtocol().add(archive);
}
