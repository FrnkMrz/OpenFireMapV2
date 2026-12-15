/**
 * Druckkarte des Schlauchleitungsblatts: unsichtbare zweite MapLibre-Karte mit demselben Stil wie am Bildschirm
 * (Route, Wasserstellen, 3D-Gelände inklusive), aber größer, schärfer und mit kräftigen Gebäuden.
 */
import * as maplibregl from 'maplibre-gl';
import { applyPrintBuildings } from '../src/js/basemap-style.js';
import { printScale, routeBox } from './print-camera.js';

/** Rand um die Leitung: Anteil der Breite, damit die Punkt-Marken (P1, Z) ganz auf dem Blatt bleiben. */
const ROUTE_PAD = 0.045;

function waitIdle(glMap, signal) {
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    glMap.once('idle', () => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    });
    glMap.triggerRepaint();
  });
}

/**
 * Zeichnet den Druckausschnitt. 2D: genau der Ausschnitt um die ganze Leitung, auch wenn sie am Bildschirm über den Rand
 * ragt. 3D-Gelände oder gekippt: dieselbe Ansicht wie am Bildschirm, nur höher aufgelöst.
 *
 * @param {{ map: any, points: {lat:number, lon:number}[], ratio: number, targetPx: number, images: Map<string, any>,
 *   loadWater?: (bounds: any, zoom: number, signal: AbortSignal) => Promise<object|null>, timeoutMs?: number }} o
 *   loadWater: Wasserstellen für den gedruckten Ausschnitt (null = vorhandene Daten behalten)
 * @returns {Promise<{canvas: HTMLCanvasElement, project: Function, full: boolean, pad: number, remove: () => void}>}
 *   Wirft bei Zeitlimit oder fehlender Kachel; der Aufrufer nimmt dann das Bildschirmbild. remove() nicht vergessen.
 */
export async function createPrintView({ map, points, ratio, targetPx, images, loadWater, timeoutMs = 20000 }) {
  const signal = AbortSignal.timeout(timeoutMs);
  const live = map.getCanvas();
  const viewW = live.clientWidth;
  const viewH = live.clientHeight;
  const flat = !map.getTerrain() && map.getPitch() === 0;
  const box = routeBox(points.map((p) => map.project([p.lon, p.lat])), ratio, ROUTE_PAD);
  const s = printScale({
    boxW: flat ? box.w : Math.min(box.w, viewW),
    viewW: flat ? box.w : viewW,
    viewH: flat ? box.h : viewH,
    zoom: map.getZoom(),
    targetPx,
    minScale: flat ? 0 : 1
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
    glMap = new maplibregl.Map({
      container: el,
      style: applyPrintBuildings(map.getStyle()),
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
    let mapError = null;
    glMap.on('error', (e) => { mapError ??= e?.error || new Error('Ladefehler'); });
    glMap.setMissingStyleImageResolver((id) => {
      const icon = images.get(id);
      if (icon && !glMap.hasImage(id)) glMap.addImage(id, icon.data, { pixelRatio: icon.pixelRatio });
    });
    await waitIdle(glMap, signal);
    // In 2D kann das Blatt mehr zeigen als der Bildschirm: Hydranten dort nachladen, sonst fehlten sie unbemerkt
    const water = flat && loadWater ? await loadWater(glMap.getBounds(), glMap.getZoom(), signal) : null;
    if (water) {
      glMap.getSource('relay-water-sources')?.setData(water);
      await waitIdle(glMap, signal);
    }
    if (mapError) throw mapError;
    return { canvas: glMap.getCanvas(), project: (lngLat) => glMap.project(lngLat), full: flat, pad: 42 * s.scale, remove };
  } catch (err) {
    remove();
    throw err;
  }
}
