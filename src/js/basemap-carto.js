// CARTO-Vektorkarten (Voyager, Positron, Dark Matter) als Leaflet-Ebene über MapLibre (dieselbe Anbindung wie die eigene
// Grundkarte, basemap-ofm.js). Wird erst beim Wählen der Ebene nachgeladen.
//
// Stil: der gehostete CARTO-Stil (Config.layers.<ebene>.styleUrl, mit Schlüssel). CARTO setzt den Schlüssel selbst in
// alle URLs des Stils (Kacheln, Schriften, Symbole). Der Stil wird einmal je Sitzung geladen und für Anzeige und Export
// geteilt; ein Fehlschlag wird nicht gemerkt (nächster Versuch lädt neu).
import { renderStyleToCanvas, ensureMaplibreWorker } from "./basemap-gl.js";
import { Config } from "./config.js";
// Die Leaflet-Anbindung importiert "leaflet"; vite.config.mjs lenkt das auf das globale window.L um
import "@maplibre/maplibre-gl-leaflet";

const styles = new Map();

/** Prüft grob, ob die Antwort ein MapLibre-Stil ist (keine HTML-Fehlerseite, kein leeres Objekt). */
export function isUsableStyle(style) {
  return !!style && typeof style === "object" && style.version === 8
    && !!style.sources && typeof style.sources === "object" && Object.keys(style.sources).length > 0
    && Array.isArray(style.layers) && style.layers.length > 0;
}

/** Wartet auf p, bricht aber für diesen Aufrufer bei signal ab (p selbst läuft für andere weiter). */
function abortable(p, signal) {
  if (!signal) return p;
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    p.then(
      (v) => { signal.removeEventListener("abort", onAbort); resolve(v); },
      (e) => { signal.removeEventListener("abort", onAbort); reject(e); },
    );
  });
}

/**
 * Lädt den CARTO-Stil (einmal je URL). Wirft bei HTTP-Fehler, ungültiger Antwort, Zeitüberschreitung oder Abbruch.
 * Die gemeinsame Anfrage endet spätestens nach timeoutMs (Config.cartoStyleTimeoutMs) und wird dann verworfen: eine
 * hängende Anfrage darf weder die Ebene dauerhaft leer lassen noch spätere Auswahlen blockieren.
 * @param {string} url Style-URL mit Schlüssel
 * @param {{signal?: AbortSignal, timeoutMs?: number}} [opts] signal bricht nur das Warten dieses Aufrufers ab
 * @returns {Promise<object>}
 */
export function loadCartoStyle(url, { signal, timeoutMs = Config.cartoStyleTimeoutMs } = {}) {
  if (!styles.has(url)) {
    const p = (async () => {
      const res = await fetch(url, { credentials: "omit", signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) throw new Error(`CARTO-Stil: HTTP ${res.status}`);
      const style = await res.json();
      if (!isUsableStyle(style)) throw new Error("CARTO-Stil: ungültige Antwort");
      return style;
    })();
    styles.set(url, p);
    p.catch(() => { if (styles.get(url) === p) styles.delete(url); });
  }
  // Kopie je Aufrufer: MapLibre darf das Objekt verändern, ohne dass andere Karten (Anzeige, Export) das sehen
  return abortable(styles.get(url), signal).then((style) => structuredClone(style));
}

/**
 * Erzeugt die Leaflet-Ebene einer CARTO-Vektorkarte. Die Quellenangabe kommt aus der Ebenen-Konfiguration
 * (conf.attr), nicht aus dem Stil: so nimmt Leaflet sie beim Entfernen der Ebene sicher wieder weg.
 * Kachelfehler meldet die Ebene als Leaflet-Ereignis "tileerror" mit coords (wie eine Rasterebene), damit dieselbe
 * Fehlerüberwachung greift (tile-error-monitor.js: erst mehrere verschiedene Kacheln lösen die Warnung aus).
 * @param {{styleUrl:string, attr:string}} conf
 * @param {object} [options] weitere Optionen für L.maplibreGL (z. B. pane)
 */
export async function createCartoVectorLayer(conf, options = {}) {
  ensureMaplibreWorker();
  const style = await loadCartoStyle(conf.styleUrl);
  const layer = window.L.maplibreGL({
    style,
    interactive: false,
    attributionControl: { customAttribution: conf.attr },
    ...options,
  });
  layer.on("add", () => {
    const glMap = layer.getMaplibreMap();
    glMap?.on("error", (e) => {
      const c = e?.tile?.tileID?.canonical;
      if (c && Number.isFinite(c.z) && Number.isFinite(c.x) && Number.isFinite(c.y)) {
        layer.fire("tileerror", { coords: { z: c.z, x: c.x, y: c.y }, error: e.error });
      }
    });
  });
  return layer;
}

/**
 * Zeichnet eine CARTO-Vektorkarte in den Export-Canvas (ganze Exportfläche, blockweise). Fehlt eine Kachel, wirft
 * die Funktion (kein Bild mit Löchern); der Export fällt dann auf den Raster-Zwilling zurück.
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} o wie renderStyleToCanvas (basemap-gl.js), dazu styleUrl
 */
export async function renderCartoToCanvas(ctx, o) {
  const style = await loadCartoStyle(o.styleUrl, { signal: o.signal });
  await renderStyleToCanvas(ctx, { ...o, style, failOnTileError: true });
}
