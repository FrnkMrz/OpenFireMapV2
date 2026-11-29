// Eigene Basiskarte "OpenFireMap" (Spike): Protomaps-Vektorkarte Deutschland aus der Pipeline-Domain, gezeichnet mit MapLibre
// als Leaflet-Ebene. Wird erst beim Wählen der Ebene nachgeladen (MapLibre ist groß, das Hauptbundle bleibt schlank).
// Die Datei ist ein Rechteck um Deutschland (Bereich steht im PMTiles-Kopf); außerhalb fehlen Kacheln, dort ist die
// Ebene durchsichtig und eine CARTO-Ebene darunter scheint durch (siehe map.js, needsUnderlay). Datenquelle wie beim Ortsplan: Zeigerdatei Config.ortsplan.basemapManifest.
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { Protocol, PMTiles } from "pmtiles";
import { layers, namedFlavor } from "@protomaps/basemaps";
// Die Leaflet-Anbindung importiert "leaflet"; vite.config.mjs lenkt das auf das globale window.L um (kein zweites Leaflet im Bundle)
import "@maplibre/maplibre-gl-leaflet";
import { Config } from "./config.js";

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
      .then((m) => (typeof m?.file === "string" && !m.file.includes("..") && !m.file.startsWith("/") ? m : null))
      .catch(() => null)
      .then((m) => {
        if (!m) manifestPromise = null; // nächster Versuch beim nächsten Wählen der Ebene
        return m;
      });
  }
  return manifestPromise;
}

/**
 * Stil aus dem Protomaps-Standard ("light", Beschriftung deutsch). Ohne Hintergrund-Ebene, damit außerhalb der Datei
 * die CARTO-Ebene darunter sichtbar bleibt. Ohne Sprite: POI-Symbole fehlen bewusst (später eigener Feuerwehr-Stil).
 */
export function buildStyle(pmtilesUrl) {
  const all = layers("protomaps", namedFlavor("light"), { lang: "de" });
  return {
    version: 8,
    glyphs: `${location.origin}/ortsplan-fonts/{fontstack}/{range}.pbf`,
    sources: {
      protomaps: {
        type: "vector",
        url: `pmtiles://${pmtilesUrl}`,
        // Quellenangabe setzt map.js (Config.layers.ofm.attr), nicht die Anbindung aus den Quellen
        attribution: "",
      },
    },
    layers: all.filter((l) => l.type !== "background" && !("icon-image" in (l.layout || {}))),
  };
}

/**
 * Erzeugt die Leaflet-Ebene. Liefert null, wenn die Basiskarte nicht veröffentlicht ist.
 * @returns {Promise<{layer: L.Layer, manifest: object, bounds: object|null}|null>}
 */
export async function createOfmBasemapLayer(options = {}) {
  const manifest = await loadBasemapManifest();
  if (!manifest) return null;
  const url = `${Config.pipeline.url}/${manifest.file}`;
  const bounds = await readBounds(url);
  const style = buildStyle(url);
  const layer = window.L.maplibreGL({ style, interactive: false, ...options });
  return { layer, manifest, bounds };
}

export { needsUnderlay } from "./basemap-coverage.js";
