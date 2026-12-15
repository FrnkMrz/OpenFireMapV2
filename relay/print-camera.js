/**
 * Rechenhilfen für die Druckkarte des Schlauchleitungsblatts (rein, ohne Browser; Tests in test/relay-print-camera.test.js).
 *
 * Das Blatt übernimmt nicht das Bildschirmbild, sondern zeichnet die Karte neu: so viele CSS-Pixel breit, dass
 * Beschriftungen lesbar bleiben (PRINT_CSS_WIDTH auf 192 mm: 12 px ≈ 2,3 mm), und mit so vielen Gerätepixeln, dass
 * das 300-dpi-Blatt sie nicht hochrechnen muss. Dadurch steigt auch die Zoomstufe, und Gebäude (ab MapLibre-Zoom 14)
 * erscheinen bei längeren Leitungen, die am Bildschirm weiter herausgezoomt sind.
 */

export const PRINT_CSS_WIDTH = 1000;
/** Grenze je Kante der WebGL-Zeichenfläche (MapLibre-Standard, auch auf Mobilgeräten verfügbar). */
export const MAX_CANVAS_PX = 4096;
/** Näher heran bringt nichts: kurze Leitungen werden dann nur größer beschriftet. */
export const MAX_PRINT_ZOOM = 18.5;

/** Rechteck im Seitenverhältnis `ratio`, das alle Punkte (CSS-Pixel) samt Rand enthält (pad als Anteil der Breite). */
export function routeBox(points, ratio, pad) {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  // Rand rundum gleich breit: w = Breite + 2·pad·w, ebenso h = Höhe + 2·pad·w mit h = w / ratio
  const w = Math.max(1, (maxX - minX) / (1 - 2 * pad), (maxY - minY) / (1 / ratio - 2 * pad));
  const h = w / ratio;
  return { x: (minX + maxX) / 2 - w / 2, y: (minY + maxY) / 2 - h / 2, w, h };
}

/**
 * Vergrößerung und Pixeldichte der Druckkarte.
 * @param {{boxW:number, viewW:number, viewH:number, zoom:number, targetPx:number, minScale?:number}} o
 *   boxW: Breite des gedruckten Ausschnitts, viewW/viewH: gezeichnete Fläche (je CSS-Pixel der Bildschirmkarte),
 *   zoom: Zoom der Bildschirmkarte, targetPx: Breite des Ausschnitts auf dem Blatt in Pixeln,
 *   minScale: Untergrenze der Vergrößerung (2D keine: das Blatt hängt nicht vom Zoom am Bildschirm ab)
 * @returns {{scale:number, width:number, height:number, zoom:number, pixelRatio:number}}
 */
export function printScale({ boxW, viewW, viewH, zoom, targetPx, minScale = 0 }) {
  const longest = Math.max(viewW, viewH);
  const scale = Math.max(minScale, Math.min(PRINT_CSS_WIDTH / boxW, 2 ** (MAX_PRINT_ZOOM - zoom), MAX_CANVAS_PX / longest));
  const pixelRatio = Math.min(Math.max(1, targetPx / (boxW * scale)), MAX_CANVAS_PX / (longest * scale));
  return { scale, width: Math.round(viewW * scale), height: Math.round(viewH * scale), zoom: zoom + Math.log2(scale), pixelRatio };
}
