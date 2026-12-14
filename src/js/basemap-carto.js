// CARTO-Vektorkarten (Voyager, Positron, Dark Matter) als Leaflet-Ebene über MapLibre (dieselbe Anbindung wie die eigene
// Grundkarte, basemap-ofm.js). Wird erst beim Wählen der Ebene nachgeladen.
//
// Stil: der gehostete CARTO-Stil (Config.layers.<ebene>.styleUrl, mit Schlüssel). CARTO setzt den Schlüssel selbst in
// alle URLs des Stils (Kacheln, Schriften, Symbole). Der Stil wird einmal je Sitzung geladen und für Anzeige und Export
// geteilt; ein Fehlschlag wird nicht gemerkt (nächster Versuch lädt neu).
//
// Beschriftung: CARTOs Stile zeigen Orts-, Länder- und Gewässernamen bevorzugt englisch (["get","name:en"], sonst der
// Name vor Ort). Die Kacheln enthalten Namen in vielen Sprachen (name:de, name:fr …); localizeStyle tauscht name:en
// gegen die App-Sprache, fehlt sie, bleibt der Name vor Ort. Laut CARTO-FAQ sind Farben, Beschriftungen und
// Sichtbarkeit im Browser änderbar; Stil-URL, Schlüssel und Quellenangabe bleiben unverändert.
import { renderStyleToCanvas, ensureMaplibreWorker } from "./basemap-gl.js";
import { Config } from "./config.js";

const styles = new Map();

// Sprachen mit eigenem Namensfeld in den CARTO-Kacheln (carto.streets v2, Protomaps-Schema; geprüft 10.12.2026)
const TILE_NAME_LANGS = new Set([
  "ar", "bg", "cs", "da", "de", "el", "es", "et", "fa", "fi", "fr", "ga", "he", "hi", "hr", "hu", "id", "it", "ja",
  "ko", "lt", "lv", "mr", "mt", "ne", "nl", "no", "pl", "pt", "ro", "ru", "sk", "sl", "sv", "tr", "uk", "ur", "vi",
  "zh-Hans", "zh-Hant",
]);
// App-Sprachcodes, die in den Kacheln anders heißen
const APP_TO_TILE_LANG = { zh: "zh-Hans", tw: "zh-Hant", yue: "zh-Hant" };

/**
 * Namensfeld-Sprache der Kacheln für eine App-Sprache, oder null: dann bleibt CARTOs Original (englisch, sonst vor
 * Ort). null auch für Englisch und für Sprachen ohne eigenes Feld in den Kacheln.
 * @param {string} [appLang]
 * @returns {string|null}
 */
export function tileNameLang(appLang) {
  const l = APP_TO_TILE_LANG[appLang] ?? appLang;
  return l && l !== "en" && TILE_NAME_LANGS.has(l) ? l : null;
}

/** Ersetzt in einem Ausdruck jedes ["get","name:en"] durch ["get","name:<lang>"] (neue Kopie, Original bleibt). */
export function localizeTextField(expr, lang) {
  if (!Array.isArray(expr)) return expr;
  if (expr.length === 2 && expr[0] === "get" && expr[1] === "name:en") return ["get", `name:${lang}`];
  return expr.map((e) => localizeTextField(e, lang));
}

/**
 * Original-Beschriftungen aller Ebenen, die einen englischen Namen bevorzugen: id → text-field.
 * @param {object} style
 * @returns {Map<string, any>}
 */
export function englishTextFields(style) {
  const out = new Map();
  for (const layer of style.layers) {
    const tf = layer.layout?.["text-field"];
    if (tf !== undefined && JSON.stringify(tf).includes('["get","name:en"]')) out.set(layer.id, structuredClone(tf));
  }
  return out;
}

/**
 * Stellt die Beschriftung eines Stils auf die App-Sprache um (verändert style).
 * @param {object} style Kopie aus loadCartoStyle
 * @param {string} [appLang]
 * @returns {object} style
 */
export function localizeStyle(style, appLang) {
  const lang = tileNameLang(appLang);
  if (!lang) return style;
  const fields = englishTextFields(style);
  for (const layer of style.layers) {
    if (fields.has(layer.id)) layer.layout["text-field"] = localizeTextField(fields.get(layer.id), lang);
  }
  return style;
}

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
 * Lädt einen CARTO-Vektorstil für natives MapLibre GL, lokalisiert Beschriftungen auf `appLang`
 * und gibt zusätzlich `originals` (Original-`text-field` je Ebene) für Sprachwechsel zur Laufzeit zurück.
 */
export async function loadLocalizedCartoStyle(styleUrl, appLang, opts = {}) {
  const style = await loadCartoStyle(styleUrl, opts);
  const originals = englishTextFields(style);
  localizeStyle(style, appLang);
  return { style, originals };
}

/**
 * Aktualisiert die Beschriftungssprache eines bereits geladenen CARTO-Vektorstils im laufenden MapLibre-GL-Objekt,
 * ohne den Stil oder Kacheln neu zu laden.
 */
export function applyCartoLanguageToMap(glMap, originals, appLang) {
  if (!glMap || !originals || originals.size === 0) return;
  const target = tileNameLang(appLang);
  for (const [id, tf] of originals) {
    if (!glMap.getLayer(id)) continue;
    glMap.setLayoutProperty(id, "text-field", target ? localizeTextField(tf, target) : tf);
  }
}

/**
 * Erzeugt die Leaflet-Ebene einer CARTO-Vektorkarte. Die Quellenangabe kommt aus der Ebenen-Konfiguration
 * (conf.attr), nicht aus dem Stil: so nimmt Leaflet sie beim Entfernen der Ebene sicher wieder weg.
 * Kachelfehler meldet die Ebene als Leaflet-Ereignis "tileerror" mit coords (wie eine Rasterebene), damit dieselbe
 * Fehlerüberwachung greift (tile-error-monitor.js: erst mehrere verschiedene Kacheln lösen die Warnung aus).
 * Die Beschriftung folgt der App-Sprache und wechselt mit dem Ereignis "ofm:langchange" ohne Neuladen. Wird die
 * Ebene entfernt und wieder hinzugefügt (Untergrund der eigenen Karte), entsteht die Karte neu: dann gilt getLang().
 * @param {{styleUrl:string, attr:string}} conf
 * @param {object} [options] weitere Optionen für L.maplibreGL (z. B. pane)
 * @param {{lang?: string, getLang?: () => string}} [labels] App-Sprache beim Erzeugen bzw. ihre aktuelle Abfrage
 */
export async function createCartoVectorLayer(conf, options = {}, { lang, getLang } = {}) {
  // Die Leaflet-Anbindung importiert "leaflet" (Alias auf window.L) und darf erst hier geladen werden,
  // damit Seiten ohne Leaflet (z. B. /relay/) loadCartoStyle/localizeStyle importieren können.
  await import("@maplibre/maplibre-gl-leaflet");
  ensureMaplibreWorker();
  const style = await loadCartoStyle(conf.styleUrl);
  const originals = englishTextFields(style);
  let shownLang = getLang?.() ?? lang;
  localizeStyle(style, shownLang);
  // isStyleLoaded() prüft in MapLibre auch laufende Kachel- und Sprite-Abrufe und wird beim Verschieben/Zoomen wieder
  // false. Sobald "style.load" einmal für die aktuelle Karte gefeuert hat, sind die Ebenen da und setLayoutProperty
  // funktioniert sofort, ohne auf ein weiteres (nie kommendes) "style.load" zu warten.
  let styleReady = false;
  let pendingLangApply = false;
  const applyLang = (appLang) => {
    shownLang = appLang;
    // auch der gespeicherte Stil, aus dem die Karte beim Wieder-Hinzufügen neu entsteht
    for (const l of style.layers) if (originals.has(l.id)) {
      const target = tileNameLang(appLang);
      l.layout["text-field"] = target ? localizeTextField(originals.get(l.id), target) : originals.get(l.id);
    }
    const glMap = layer.getMaplibreMap?.();
    if (!glMap) return;
    if (!styleReady && !glMap.isStyleLoaded?.()) {
      pendingLangApply = true;
      return;
    }
    styleReady = true;
    const target = tileNameLang(appLang);
    for (const [id, tf] of originals) {
      if (!glMap.getLayer(id)) continue; // CARTO hat die Ebene umbenannt oder entfernt: still überspringen
      glMap.setLayoutProperty(id, "text-field", target ? localizeTextField(tf, target) : tf);
    }
  };
  const onLangChange = (ev) => applyLang(ev?.detail?.lang);
  const layer = window.L.maplibreGL({
    style,
    interactive: false,
    attributionControl: { customAttribution: conf.attr },
    ...options,
  });
  layer.on("add", () => {
    styleReady = false;
    pendingLangApply = false;
    const glMap = layer.getMaplibreMap?.();
    if (glMap) {
      if (glMap.isStyleLoaded?.()) {
        styleReady = true;
      } else {
        glMap.once?.("style.load", () => {
          styleReady = true;
          if (pendingLangApply) {
            pendingLangApply = false;
            applyLang(shownLang);
          }
        });
      }
      glMap.on?.("error", (e) => {
        const c = e?.tile?.tileID?.canonical;
        if (c && Number.isFinite(c.z) && Number.isFinite(c.x) && Number.isFinite(c.y)) {
          layer.fire("tileerror", { coords: { z: c.z, x: c.x, y: c.y }, error: e.error });
        }
      });
    }
    window.addEventListener("ofm:langchange", onLangChange);
    const now = getLang?.();
    if (now !== undefined && now !== shownLang) applyLang(now);
  });
  layer.on("remove", () => {
    styleReady = false;
    pendingLangApply = false;
    window.removeEventListener("ofm:langchange", onLangChange);
  });
  return layer;
}

/**
 * Zeichnet eine CARTO-Vektorkarte in den Export-Canvas (ganze Exportfläche, blockweise). Fehlt eine Kachel, wirft
 * die Funktion (kein Bild mit Löchern); der Export fällt dann auf den Raster-Zwilling zurück.
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} o wie renderStyleToCanvas (basemap-gl.js), dazu styleUrl und lang (App-Sprache der Beschriftung)
 */
export async function renderCartoToCanvas(ctx, o) {
  const style = localizeStyle(await loadCartoStyle(o.styleUrl, { signal: o.signal }), o.lang);
  await renderStyleToCanvas(ctx, { ...o, style, failOnTileError: true });
}
