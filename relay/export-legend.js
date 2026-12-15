/**
 * Reine Rechenhilfen für das DIN-A4-Schlauchleitungsblatt (ohne Browser; Tests in test/relay-export-legend.test.js):
 * - Versatz für den P1-Marker neben der Entnahmestelle (damit das Hydranten-/Saugstellen-Symbol frei bleibt)
 * - Maßstabsbalken (runde Meter-/Kilometer-Stufen passend zum tatsächlichen Druckmaßstab)
 */

const SCALE_STEPS_M = [10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000];

/**
 * Berechnet eine versetzte Position für das blaue P1-Badge entgegen der abgehenden Schlauchrichtung,
 * damit das eigentliche Hydranten- oder Saugstellen-Symbol am exakten Entnahmepunkt frei sichtbar bleibt.
 *
 * @param {{ x: number, y: number }} fromPx Position der Entnahmestelle auf dem Karten-Canvas
 * @param {{ x: number, y: number } | null} nextPx Nächster Routenpunkt (Richtung der abgehenden Leitung)
 * @param {{ distPx?: number, bounds?: { x: number, y: number, w: number, h: number, pad?: number } }} [opts]
 * @returns {{ x: number, y: number }}
 */
export function computeP1CalloutPosition(fromPx, nextPx, { distPx = 28, bounds = null } = {}) {
  let vx = -0.7071;
  let vy = -0.7071;
  if (nextPx && Number.isFinite(nextPx.x) && Number.isFinite(nextPx.y)) {
    const dx = nextPx.x - fromPx.x;
    const dy = nextPx.y - fromPx.y;
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      // Genau entgegen der abgehenden Schlauchrichtung setzen
      vx = -dx / len;
      vy = -dy / len;
    }
  }
  let x = fromPx.x + vx * distPx;
  let y = fromPx.y + vy * distPx;
  if (bounds) {
    const pad = bounds.pad ?? 22;
    x = Math.max(bounds.x + pad, Math.min(bounds.x + bounds.w - pad, x));
    y = Math.max(bounds.y + pad, Math.min(bounds.y + bounds.h - pad, y));
  }
  return { x, y };
}

/**
 * Wählt eine saubere runde Maßstabsbalken-Länge (z. B. 50 m, 100 m, 200 m, 500 m, 1 km),
 * deren Pixelbreite höchstens `maxPx` beträgt.
 *
 * @param {number} metersPerPx Meter je Zeicheneinheit (Canvas-px) im gedruckten Kartenausschnitt
 * @param {number} [maxPx=120]
 * @returns {{ meters: number, widthPx: number, label: string, halfLabel: string } | null}
 */
export function pickScaleBar(metersPerPx, maxPx = 120) {
  if (!Number.isFinite(metersPerPx) || metersPerPx <= 0 || !(maxPx > 20)) return null;
  const maxMeters = metersPerPx * maxPx;
  let chosen = SCALE_STEPS_M[0];
  for (const step of SCALE_STEPS_M) {
    if (step <= maxMeters) chosen = step;
    else break;
  }
  const widthPx = chosen / metersPerPx;
  if (widthPx < 24) return null;
  const fmt = (m) => (m >= 1000 ? `${m / 1000} km` : `${m} m`);
  return {
    meters: chosen,
    widthPx,
    label: fmt(chosen),
    halfLabel: fmt(chosen / 2)
  };
}

/**
 * Berechnet Meter je Canvas-Einheit aus zwei projizierten Punkten im Abstand von `refMeters` (Standard 100 m Ost).
 * Funktioniert für 2D, gedrehte Karten und 3D-Perspektive (am Kartenmittelpunkt) ohne Zoom-Konventions-Fehler.
 *
 * @param {number} lat Breitengrad (z. B. Mitte der Leitung)
 * @param {number} lon Längengrad
 * @param {(pt: { lat: number, lon: number }) => { cx: number, cy: number }} projectToCanvas
 * @returns {number | null}
 */
export function measureMetersPerPx(lat, lon, projectToCanvas) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || typeof projectToCanvas !== 'function') return null;
  const refMeters = 100;
  const cosLat = Math.max(0.15, Math.cos((lat * Math.PI) / 180));
  const dLon = refMeters / (111320 * cosLat);
  const a = projectToCanvas({ lat, lon });
  const b = projectToCanvas({ lat, lon: lon + dLon });
  const distPx = Math.hypot(b.cx - a.cx, b.cy - a.cy);
  return distPx > 0.5 ? refMeters / distPx : null;
}
