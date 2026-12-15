/**
 * Geometrie- und Symbol-Helfer für dezente 100-m-Querstriche (Hektometer-Marken = 5 B-Schläuche)
 * entlang einer berechneten Schlauchleitung. Rein berechenbar ohne Browser-Abhängigkeit
 * (`computeDistanceTicks`, `buildDistanceTicksGeoJson`); `rasterizeDistanceTickIcons` läuft im Browser.
 */

const EARTH_RADIUS_M = 6371008.8;
const TO_RAD = Math.PI / 180;
const TO_DEG = 180 / Math.PI;

export const TICK_ICON_MINOR = 'ofm-hose-tick';
export const TICK_ICON_MAJOR = 'ofm-hose-tick-major';

function haversineMeters(a, b) {
  const dLat = (b.lat - a.lat) * TO_RAD;
  const dLon = (b.lon - a.lon) * TO_RAD;
  const lat1 = a.lat * TO_RAD;
  const lat2 = b.lat * TO_RAD;
  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Kompassrichtung (0° = Nord, 90° = Ost) von Punkt a nach Punkt b. */
function segmentBearingDeg(a, b) {
  const lat1 = a.lat * TO_RAD;
  const lat2 = b.lat * TO_RAD;
  const dLon = (b.lon - a.lon) * TO_RAD;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * TO_DEG) + 360) % 360;
}

/**
 * Berechnet alle `stepM` (Standard 100 m) eine Position samt Streckenwinkel entlang der Polyline.
 * Punkte in unmittelbarer Nähe von `excludeDistancesM` (Start, Ziel, Pumpen) werden ausgelassen.
 *
 * @param {Array<{ lat: number, lon: number }>} points
 * @param {{ stepM?: number, majorStepM?: number, excludeDistancesM?: number[], excludeRadiusM?: number }} [opts]
 * @returns {Array<{ lat: number, lon: number, distanceM: number, bearing: number, isMajor: boolean }>}
 */
export function computeDistanceTicks(
  points,
  { stepM = 100, majorStepM = 500, excludeDistancesM = [], excludeRadiusM = 25 } = {}
) {
  if (!Array.isArray(points) || points.length < 2 || !(stepM > 0)) return [];

  // Gesamtlänge vorab berechnen, damit das Zielende sauber ausgeschlossen werden kann
  const segLens = [];
  let totalM = 0;
  for (let i = 1; i < points.length; i++) {
    const len = haversineMeters(points[i - 1], points[i]);
    segLens.push(len);
    totalM += len;
  }
  if (totalM < stepM + excludeRadiusM) return [];

  const excluded = [0, totalM, ...excludeDistancesM.filter(Number.isFinite)];
  const isNearExcluded = (d) => excluded.some((ex) => Math.abs(d - ex) < excludeRadiusM);

  const ticks = [];
  let acc = 0;
  let nextDist = stepM;

  for (let i = 1; i < points.length && nextDist < totalM; i++) {
    const a = points[i - 1];
    const b = points[i];
    const segLen = segLens[i - 1];
    if (segLen <= 0.01) continue;

    while (nextDist <= acc + segLen && nextDist < totalM) {
      if (!isNearExcluded(nextDist)) {
        const t = (nextDist - acc) / segLen;
        const lat = a.lat + (b.lat - a.lat) * t;
        const lon = a.lon + (b.lon - a.lon) * t;
        const bearing = segmentBearingDeg(a, b);
        const isMajor = majorStepM > 0 && nextDist % majorStepM === 0;
        ticks.push({ lat, lon, distanceM: nextDist, bearing, isMajor });
      }
      nextDist += stepM;
    }
    acc += segLen;
  }

  return ticks;
}

/**
 * Erzeugt eine GeoJSON-FeatureCollection der 100-m-Querstriche für MapLibre (`symbol`-Layer).
 * @param {any} plan Berechneter Schlauchleitungsplan
 * @param {{ stepM?: number, majorStepM?: number, excludeRadiusM?: number }} [opts]
 */
export function buildDistanceTicksGeoJson(plan, opts = {}) {
  const points = plan?.route?.points;
  const pumpDists = Array.isArray(plan?.pumps)
    ? plan.pumps.map((p) => p?.distanceM).filter(Number.isFinite)
    : [];
  const ticks = computeDistanceTicks(points, { ...opts, excludeDistancesM: pumpDists });
  return {
    type: 'FeatureCollection',
    features: ticks.map((tk) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [tk.lon, tk.lat] },
      properties: {
        distanceM: tk.distanceM,
        bearing: tk.bearing,
        isMajor: tk.isMajor,
        iconId: tk.isMajor ? TICK_ICON_MAJOR : TICK_ICON_MINOR
      }
    }))
  };
}

/**
 * Rastert die zwei kleinen Querstrich-Icons (100 m & 500 m) synchron auf einem 2D-Canvas für `map.addImage`.
 * Bei `bearing = 0°` (Nord) liegt der Strich waagerecht – damit steht er bei jeder Drehung exakt 90° quer zur Route.
 * @returns {Map<string, { data: ImageData, pixelRatio: number }>}
 */
export function rasterizeDistanceTickIcons() {
  const pixelRatio = 2;
  const makeIcon = (cssW, cssH, lineW, color) => {
    const canvas = document.createElement('canvas');
    canvas.width = cssW * pixelRatio;
    canvas.height = cssH * pixelRatio;
    const ctx = canvas.getContext('2d');
    ctx.scale(pixelRatio, pixelRatio);
    const cy = cssH / 2;
    const pad = 2;
    ctx.lineCap = 'round';
    // Weißer Außenrand für Lesbarkeit auf Luftbildern & dunklen Karten
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = lineW + 2.4;
    ctx.beginPath();
    ctx.moveTo(pad, cy);
    ctx.lineTo(cssW - pad, cy);
    ctx.stroke();
    // Signalroter Kernstrich
    ctx.strokeStyle = color;
    ctx.lineWidth = lineW;
    ctx.beginPath();
    ctx.moveTo(pad, cy);
    ctx.lineTo(cssW - pad, cy);
    ctx.stroke();
    return { data: ctx.getImageData(0, 0, canvas.width, canvas.height), pixelRatio };
  };

  const out = new Map();
  out.set(TICK_ICON_MINOR, makeIcon(14, 7, 1.8, '#b91c1c'));
  out.set(TICK_ICON_MAJOR, makeIcon(18, 8, 2.4, '#991b1b'));
  return out;
}
