// Gemeinsame MapLibre-Hilfen der Vektor-Grundkarten (eigene Karte basemap-ofm.js, CARTO basemap-carto.js): Worker
// einmal anmelden und eine Karte blockweise in den Export-Canvas zeichnen. Wird nur mit einer der beiden Ebenen
// nachgeladen (MapLibre ist groß, das Hauptbundle bleibt schlank).
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { planVectorBlocks, blockCamera } from "./basemap-export-plan.js";

export { maplibregl };

let workerSet = false;

/** Meldet den MapLibre-Worker an (einmal, vor der ersten Karte). */
export function ensureMaplibreWorker() {
  if (workerSet) return;
  maplibregl.setWorkerUrl(new URL(workerUrl, location.href).href);
  workerSet = true;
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
 * Zeichnet einen MapLibre-Stil in den Export-Canvas: unsichtbare MapLibre-Karte, Block für Block (passt in jeden
 * WebGL-Canvas), je Block mit Rand gezeichnet und nur der innere Teil übernommen (keine abgeschnittenen Beschriftungen
 * an den Nähten). Ausrichtung wie die Rasterkacheln des Exports: Ursprung startTileX/startTileY bei Zoom `zoom`.
 * Gezeichnet wird immer die ganze Exportfläche (width × height), unabhängig vom sichtbaren Ausschnitt.
 * @param {CanvasRenderingContext2D} ctx Export-Canvas, mit ctx.scale(pixelRatio) skaliert
 * @param {{style:object, startTileX:number, startTileY:number, zoom:number, width:number, height:number, left:number,
 *   top:number, pixelRatio:number, signal?:AbortSignal, onProgress?:(done:number, total:number)=>void,
 *   setup?:(glMap:object)=>void, failOnTileError?:boolean, optionalSources?:string[], timeoutMs?:number}} o
 *   failOnTileError: Fehlt eine Kachel (Netzfehler, Kontingent, 403), bricht das Zeichnen ab, statt ein Bild mit
 *   Löchern zu liefern; der Aufrufer fällt dann auf Rasterkacheln zurück. optionalSources: Quellen, deren Fehler nicht zählen.
 */
export async function renderStyleToCanvas(ctx, o) {
  ensureMaplibreWorker();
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
  let tileError = null;
  try {
    glMap = new maplibregl.Map({
      container: box,
      style: o.style,
      center: first.center,
      zoom: first.zoom,
      interactive: false,
      attributionControl: false,
      fadeDuration: 0, // Beschriftungen sofort voll sichtbar, sonst halb durchsichtig im Bild
      pixelRatio: o.pixelRatio,
      canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true },
    });
    // Fehler des Stils selbst (nicht ladbar) und fehlende Kacheln merken; "idle" kommt trotzdem
    glMap.on("error", (e) => { if (!o.optionalSources?.includes(e?.sourceId)) tileError ??= e?.error || new Error("Grundkarte: Ladefehler"); });
    o.setup?.(glMap);
    for (let i = 0; i < blocks.length; i++) {
      o.signal?.throwIfAborted();
      const b = blocks[i];
      sizeBox(b);
      const idle = waitIdle(glMap, o.signal, o.timeoutMs ?? 60000);
      glMap.resize();
      glMap.jumpTo(blockCamera(o, b));
      glMap.triggerRepaint();
      await idle;
      if (o.failOnTileError && tileError) {
        throw new Error(`Grundkarte unvollständig: ${String(tileError.message || tileError).slice(0, 80)}`);
      }
      const pr = o.pixelRatio;
      ctx.drawImage(glMap.getCanvas(), pad * pr, pad * pr, b.w * pr, b.h * pr, o.left + b.x, o.top + b.y, b.w, b.h);
      o.onProgress?.(i + 1, blocks.length);
    }
  } finally {
    // auch wenn schon das Anlegen scheitert (kein WebGL): Hilfselement immer entfernen, WebGL-Kontext freigeben
    glMap?.remove();
    box.remove();
  }
}
