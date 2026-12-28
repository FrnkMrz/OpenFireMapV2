/**
 * Druckkarte des Schlauchleitungsblatts: unsichtbare zweite MapLibre-Karte mit demselben Stil wie am Bildschirm
 * (Route, Wasserstellen, 3D-Gelände inklusive), aber größer, schärfer und mit kräftigen Gebäuden.
 */
import * as maplibregl from 'maplibre-gl';
import { applyPrintBuildings } from '../src/js/basemap-style.js';
import { createWaysControl } from '../src/js/basemap-ways.js';
import { WAYS_SRC, withoutWays } from '../src/js/basemap-ways-style.js';
import { Config } from '../src/js/config.js';
import { minBoxWidth, printScale, routeBox, TOUCH_CANVAS_AREA_PX } from './print-camera.js';

/** Rand um die Leitung: Anteil der Breite, damit die Punkt-Marken (P1, Z) ganz auf dem Blatt bleiben. */
const ROUTE_PAD = 0.045;

/** Wartet, bis die Karte fertig gezeichnet ist; bei Abbruch (auch schon vorher) Fehler, ohne Listener zurückzulassen. */
export function waitIdle(glMap, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const done = (fn, v) => {
      signal.removeEventListener('abort', onAbort);
      glMap.off('idle', onIdle);
      fn(v);
    };
    const onIdle = () => done(resolve);
    const onAbort = () => done(reject, signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    glMap.once('idle', onIdle);
    glMap.triggerRepaint();
  });
}

/**
 * Zeichnet den Druckausschnitt. 2D: genau der Ausschnitt um die ganze Leitung, auch wenn sie am Bildschirm über den Rand
 * ragt. 3D-Gelände oder gekippt: dieselbe Ansicht wie am Bildschirm, nur höher aufgelöst.
 *
 * @param {{ map: any, points: {lat:number, lon:number}[], ratio: number, targetPx: number, images: Map<string, any>,
 *   ways?: {source: object, night: boolean, addArchive: Function}|null,
 *   loadWater?: (bounds: any, zoom: number, signal: AbortSignal) => Promise<object|null>, timeoutMs?: number }} o
 *   loadWater: Wasserstellen für den gedruckten Ausschnitt (null = vorhandene Daten behalten)
 * @returns {Promise<{canvas: HTMLCanvasElement, project: Function, full: boolean, pad: number, remove: () => void}>}
 *   Wirft bei Zeitlimit oder fehlender Kachel; der Aufrufer nimmt dann das Bildschirmbild. remove() nicht vergessen.
 */
export async function createPrintView({ map, points, ratio, targetPx, images, ways = null, loadWater, timeoutMs = 20000 }) {
  const abort = new AbortController();
  const { signal } = abort;
  const timer = setTimeout(() => abort.abort(new DOMException('Druckkarte: Zeitlimit', 'TimeoutError')), timeoutMs);
  const live = map.getCanvas();
  const viewW = live.clientWidth;
  const viewH = live.clientHeight;
  const flat = !map.getTerrain() && map.getPitch() === 0;
  const box = routeBox(points.map((p) => map.project([p.lon, p.lat])), ratio, ROUTE_PAD, minBoxWidth(map.getZoom()));
  const s = printScale({
    boxW: flat ? box.w : Math.min(box.w, viewW),
    viewW: flat ? box.w : viewW,
    viewH: flat ? box.h : viewH,
    zoom: map.getZoom(),
    targetPx,
    minScale: flat ? 0 : 1,
    // Maus/Trackpad als Hauptzeiger = Computer, wie beim Karten-Export (exportCanvasAreaLimit)
    maxArea: globalThis.matchMedia?.('(pointer: fine)').matches ? undefined : TOUCH_CANVAS_AREA_PX
  });
  const center = flat ? map.unproject([box.x + box.w / 2, box.y + box.h / 2]) : map.getCenter();

  const el = document.createElement('div');
  el.setAttribute('aria-hidden', 'true');
  Object.assign(el.style, { position: 'fixed', left: '-100000px', top: '0', width: `${s.width}px`, height: `${s.height}px`, pointerEvents: 'none' });
  document.body.appendChild(el);

  let glMap = null;
  const remove = () => {
    glMap?.remove();
    el.remove();
  };
  try {
    const printStyle = applyPrintBuildings(withoutWays(map.getStyle()));
    // Bearbeitungs-Hilfslinie (grüner Pumpen-Verschiebebereich) gehört nie auf das Druckblatt
    printStyle.layers = printStyle.layers.filter((l) => l.id !== 'hose-pump-range-line');
    glMap = new maplibregl.Map({
      container: el,
      style: printStyle,
      center,
      zoom: s.zoom,
      pitch: map.getPitch(),
      bearing: map.getBearing(),
      maxPitch: map.getMaxPitch(),
      interactive: false,
      attributionControl: false,
      fadeDuration: 0, // Beschriftungen sofort voll sichtbar, sonst halb durchsichtig im Bild
      pixelRatio: s.pixelRatio,
      canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true }
    });
    const missingImage = (id) => {
      const icon = images.get(id);
      if (icon && !glMap.hasImage(id)) glMap.addImage(id, icon.data, { pixelRatio: icon.pixelRatio });
    };
    glMap.setMissingStyleImageResolver(missingImage);
    let mapError = null;
    // Wege nach Zustand sind eine Zugabe: Fallen sie aus, druckt das Blatt die Wege der Grundkarte
    glMap.on('error', (e) => { if (e?.sourceId !== WAYS_SRC) mapError ??= e?.error || new Error('Ladefehler'); });
    if (ways) {
      const control = createWaysControl(glMap, {
        theme: () => (ways.night ? 'night' : 'day'),
        addArchive: ways.addArchive,
        source: ways.source,
        missingImage, // die Wege setzen einen eigenen Nachlieferer für ihre Schilder
        tileTimeoutMs: Config.basemapWays.printTileTimeoutMs
      });
      glMap.on('style.load', control.sync);
    }
    // Zu wenig Grafikspeicher: sofort zurück zum Bildschirmbild, 'idle' käme nicht oder mit leerem Bild
    glMap.on('webglcontextlost', () => abort.abort(new Error('Druckkarte: WebGL-Kontext verloren')));
    await waitIdle(glMap, signal);
    // In 2D kann das Blatt mehr zeigen als der Bildschirm: Hydranten dort nachladen, sonst fehlten sie unbemerkt
    const water = flat && loadWater ? await loadWater(glMap.getBounds(), glMap.getZoom(), signal) : null;
    if (water) {
      glMap.getSource('relay-water-sources')?.setData(water);
      await waitIdle(glMap, signal);
    }
    if (mapError) throw mapError;
    signal.throwIfAborted();
    return { canvas: glMap.getCanvas(), project: (lngLat) => glMap.project(lngLat), full: flat, pad: 42 * s.scale, remove };
  } catch (err) {
    remove();
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
