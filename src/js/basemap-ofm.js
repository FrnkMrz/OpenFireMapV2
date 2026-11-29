// Eigene Basiskarte "OpenFireMap" (Spike): Protomaps-Vektorkarte Deutschland aus der Pipeline-Domain, gezeichnet mit MapLibre
// als Leaflet-Ebene. Wird erst beim Wählen der Ebene nachgeladen (MapLibre ist groß, das Hauptbundle bleibt schlank).
// Außerhalb Deutschlands fehlen Kacheln; dort ist die Ebene durchsichtig und eine CARTO-Ebene darunter scheint durch
// (siehe map.js, needsUnderlay). Datenquelle wie beim Ortsplan: Zeigerdatei Config.ortsplan.basemapManifest.
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { Protocol } from "pmtiles";
import { layers, namedFlavor } from "@protomaps/basemaps";
// Die Leaflet-Anbindung importiert "leaflet"; vite.config.mjs lenkt das auf das globale window.L um (kein zweites Leaflet im Bundle)
import "@maplibre/maplibre-gl-leaflet";
import { Config } from "./config.js";

let protocolReady = false;
let manifestPromise = null;

function ensureProtocol() {
  if (protocolReady) return;
  maplibregl.setWorkerUrl(new URL(workerUrl, location.href).href);
  maplibregl.addProtocol("pmtiles", new Protocol().tile);
  protocolReady = true;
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
 * @returns {Promise<{layer: L.Layer, manifest: object}|null>}
 */
export async function createOfmBasemapLayer(options = {}) {
  const manifest = await loadBasemapManifest();
  if (!manifest) return null;
  ensureProtocol();
  const style = buildStyle(`${Config.pipeline.url}/${manifest.file}`);
  const layer = window.L.maplibreGL({ style, interactive: false, ...options });
  return { layer, manifest };
}

export { needsUnderlay } from "./basemap-coverage.js";
