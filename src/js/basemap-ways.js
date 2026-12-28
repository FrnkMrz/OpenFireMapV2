// Wege nach Zustand in der laufenden Karte: Zeigerdatei laden und prüfen, Ebenen ein- und wieder ausbauen.
// Grundsatz: Die Wege sind eine Zugabe. Fehlt die Datei, scheitert eine Kachel oder antwortet der Server nicht, baut sich
// alles still wieder aus und die Wege der Grundkarte erscheinen. Aussehen und Grenze: basemap-ways-style.js.
import { Config } from "./config.js";
import { BASEMAP_PATH_RE } from "./basemap-manifest.js";
import { rasterizeLimitSign } from "./basemap-icons.js";
import { limitIsOn } from "./basemap-limits.js";
import { openBasemapArchive } from "./basemap-source.js";
import { LIMITS, WAYS_SRC, REPLACED_LAYERS, boxContains, coverageFilter, limitLayerIds, narrowFilter, paddedBox, waysSourceSpec, wayPlacements } from "./basemap-ways-style.js";

const isPoint = (p) => Array.isArray(p) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;
const isRing = (r) => Array.isArray(r) && r.length >= 4 && r.every(isPoint) && r[0][0] === r.at(-1)[0] && r[0][1] === r.at(-1)[1];

/** Prüft die Zeigerdatei streng; null, wenn etwas nicht stimmt (dann bleiben die bisherigen Wege). */
export function parseWaysManifest(m) {
  if (typeof m?.file !== "string" || !BASEMAP_PATH_RE.test(m.file)) return null;
  const c = m.coverage;
  if (c?.type !== "MultiPolygon" || !Array.isArray(c.coordinates) || !c.coordinates.length) return null;
  if (!c.coordinates.every((poly) => Array.isArray(poly) && poly.length && poly.every(isRing))) return null;
  return { file: m.file, coverage: { type: c.type, coordinates: c.coordinates } };
}

/** Bricht das Warten nach ms ab; pmtiles nimmt für den Kopf kein Abbruchsignal. */
function within(ms, promise) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Zeitlimit")), ms); })]).finally(() => clearTimeout(timer));
}

let pending = null;

/**
 * Quelle der Wege, einmal je Seite geladen; null, wenn abgeschaltet, nicht erreichbar oder ungültig (nächster Aufruf
 * versucht es neu). Das Archiv muss vor dem Zeichnen beim Protokoll der jeweiligen Seite angemeldet werden.
 * @returns {Promise<{url:string, coverage:object, archive:object}|null>}
 */
export function loadWaysSource() {
  const { enabled, manifest, timeoutMs } = Config.basemapWays;
  if (!enabled) return Promise.resolve(null);
  pending ??= (async () => {
    const r = await fetch(`${Config.pipeline.url}/${manifest}`, { signal: AbortSignal.timeout(timeoutMs) });
    const m = r.ok ? parseWaysManifest(await r.json()) : null;
    if (!m) return null;
    const url = `${Config.pipeline.url}/${m.file}`;
    const archive = openBasemapArchive(url);
    await within(timeoutMs, archive.getHeader()); // erst eine lesbare Datei darf die bisherigen Wege ersetzen
    return { url, coverage: m.coverage, archive };
  })().catch(() => null).then((source) => {
    if (!source) pending = null;
    return source;
  });
  return pending;
}

/**
 * Schilder für Höhe und Gewicht entstehen erst, wenn eine Kachel ihre Zahl braucht; ohne Bild fehlt nur dieses Schild.
 * Die Karte kennt nur einen Nachlieferer: Wer selbst einen braucht, gibt ihn als missingImage mit (Druckkarte).
 */
export function supplyLimitSigns(gl, missingImage) {
  gl.setMissingStyleImageResolver(async (id) => {
    missingImage?.(id);
    const icon = await rasterizeLimitSign(id).catch(() => null);
    if (icon && !gl.hasImage(id)) gl.addImage(id, icon.data, { pixelRatio: icon.pixelRatio });
  });
}

/** Nach einem Ausfall: nächstes Mal neu öffnen (pmtiles merkt sich auch gescheiterte Abrufe). */
export function forgetWaysSource() { pending = null; }

/** Meldet einmal onFail, sobald eine Kachel der Wege scheitert oder zu lange aussteht. Rückgabe: Beobachtung beenden. */
export function watchWays(gl, { timeoutMs, onFail, onLoaded }) {
  let timer = null;
  const stop = () => {
    clearTimeout(timer);
    timer = null;
    for (const [name, fn] of Object.entries(handlers)) gl.off(name, fn);
  };
  const fail = () => { stop(); onFail(); };
  const settled = () => { clearTimeout(timer); timer = null; onLoaded?.(); };
  const handlers = {
    error: (e) => { if (e.sourceId === WAYS_SRC) fail(); },
    sourcedataloading: (e) => { if (e.sourceId === WAYS_SRC) timer ??= setTimeout(fail, timeoutMs); },
    sourcedata: (e) => {
      if (e.sourceId !== WAYS_SRC) return;
      if (e.tile?.state === "errored") fail(); // HTTP 404 meldet MapLibre so statt als error
      else if (e.isSourceLoaded) settled();
    },
    // Abgebrochene Kacheln (schnelles Schwenken) melden nichts mehr, die Karte wird aber fertig
    idle: () => settled(),
  };
  for (const [name, fn] of Object.entries(handlers)) gl.on(name, fn);
  return stop;
}

const boundsOf = (gl) => {
  const b = gl.getBounds();
  return { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() };
};

/**
 * Hält die Wege in einer MapLibre-Karte. sync() nach jedem geladenen Stil aufrufen; mehrfach schadet nicht.
 * @param {object} gl MapLibre-Karte
 * @param {{theme:()=>("day"|"night"|null), addArchive:(archive:object)=>void, source?:object, box?:number[],
 *   tileTimeoutMs?:number, missingImage?:(id:string)=>void, beforeChange?:()=>void, afterChange?:()=>void}} o
 *   theme: null = gerade keine eigene Grundkarte; source: schon geladen (Druck, dann wird sofort eingebaut);
 *   box: fester Bereich statt des sichtbaren (Export in Blöcken)
 */
export function createWaysControl(gl, o) {
  const { retryMs, tileTimeoutMs } = Config.basemapWays;
  let session = null;
  let run = 0;
  let failedAt = 0;

  const replaced = () => REPLACED_LAYERS.filter((id) => gl.getLayer(id));

  function setBase(extra) {
    for (const [id, own] of session.filters) {
      const filter = narrowFilter(id, own, extra);
      // Rand der Wege auf dem Luftbild (basemap-aerial.js) folgt seiner Ebene
      for (const layer of [id, `ofm-aerial-${id}`]) if (gl.getLayer(layer)) gl.setFilter(layer, filter);
    }
  }

  /** Durchfahrtshöhen und Gewichte nach der gespeicherten Wahl zeigen oder verbergen (auch in Export und Schlauchleitung) */
  function syncLimits() {
    for (const limit of LIMITS) {
      for (const id of limitLayerIds(limit)) if (gl.getLayer(id)) gl.setLayoutProperty(id, "visibility", limitIsOn(limit) ? "visible" : "none");
    }
  }

  function look() {
    if (!session?.ready || !gl.getLayer(session.layers[0])) return;
    const view = boundsOf(gl);
    if (o.box ? session.box : boxContains(session.box, view)) return;
    session.box = o.box ?? paddedBox(view);
    setBase(coverageFilter(session.source.coverage, session.box));
  }

  function detach() {
    const old = session;
    if (!old) return;
    gl.off("moveend", look);
    old.stopWatching();
    // Nach einem Stilwechsel sind die Ebenen schon weg
    if (gl.getLayer(old.layers[0])) {
      o.beforeChange?.();
      setBase(true);
      for (const id of old.layers) gl.removeLayer(id);
      gl.removeSource(WAYS_SRC);
      session = null;
      o.afterChange?.();
    }
    session = null;
  }

  function attach(source, theme) {
    o.addArchive(source.archive);
    supplyLimitSigns(gl, o.missingImage);
    o.beforeChange?.();
    const order = gl.getStyle().layers.map((l) => l.id);
    gl.addSource(WAYS_SRC, waysSourceSpec(source));
    const layers = [];
    for (const place of wayPlacements(theme === "night")) {
      const before = order[order.indexOf(place.after) + 1];
      for (const layer of place.layers) { gl.addLayer(layer, before); layers.push(layer.id); }
    }
    syncLimits();
    session = { source, theme, layers, box: null, ready: false, filters: replaced().map((id) => [id, gl.getFilter(id)]) };
    // Die bisherigen Wege gehen erst, wenn die neuen da sind
    session.stopWatching = watchWays(gl, {
      timeoutMs: o.tileTimeoutMs ?? tileTimeoutMs,
      onLoaded: () => { if (session && !session.ready) { session.ready = true; look(); } },
      onFail: () => { failedAt = Date.now(); forgetWaysSource(); console.warn("[basemap] Wege nach Zustand nicht verfügbar, bisherige Wege bleiben"); detach(); },
    });
    gl.on("moveend", look);
    o.afterChange?.();
  }

  function sync() {
    const theme = o.theme();
    if (session && session.theme === theme && gl.getLayer(session.layers[0])) return;
    detach();
    const mine = ++run;
    if (!theme || replaced().length !== REPLACED_LAYERS.length) return;
    if (o.source) { attach(o.source, theme); return; }
    loadWaysSource().then((source) => {
      if (mine !== run || session) return;
      if (!source) { failedAt = Date.now(); return; }
      if (o.theme() === theme && replaced().length === REPLACED_LAYERS.length && !gl.getSource(WAYS_SRC)) attach(source, theme);
    }).catch((err) => console.warn("[basemap] Wege nach Zustand nicht eingebaut:", err));
  }

  if (!o.source) gl.on("moveend", () => {
    if (session || !failedAt || Date.now() - failedAt < retryMs) return;
    failedAt = 0;
    sync();
  });

  return { sync, syncLimits, detach, get active() { return Boolean(session); }, get failed() { return failedAt > 0; }, get source() { return session?.source ?? null; } };
}
