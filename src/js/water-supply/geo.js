/**
 * Geodätische Hilfsfunktionen für Schlauchleitungs-Berechnungen.
 *
 * Alle Entfernungen in Metern, Koordinaten in WGS84-Dezimalgrad (lat, lon).
 * Abhängigkeitsfrei – läuft identisch in Node.js und im Browser.
 */

const EARTH_RADIUS_M = 6371008.8;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

/**
 * Berechnet die Luftlinienentfernung zweier WGS84-Punkte in Metern (Haversine).
 *
 * @param {{ lat: number, lon: number }} a
 * @param {{ lat: number, lon: number }} b
 * @returns {number} Entfernung in Metern
 */
export function haversineDistanceM(a, b) {
  const dLat = (b.lat - a.lat) * DEG_TO_RAD;
  const dLon = (b.lon - a.lon) * DEG_TO_RAD;
  const lat1 = a.lat * DEG_TO_RAD;
  const lat2 = b.lat * DEG_TO_RAD;
  const sinLat = Math.sin(dLat / 2);
  const sinLon = Math.sin(dLon / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLon * sinLon;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Berechnet den Anfangskurs (Peilung) von Punkt `a` nach Punkt `b` in Grad [0, 360).
 *
 * @param {{ lat: number, lon: number }} a
 * @param {{ lat: number, lon: number }} b
 * @returns {number} Peilung in Grad (0 = Nord, 90 = Ost, 180 = Süd, 270 = West)
 */
export function bearingDeg(a, b) {
  const lat1 = a.lat * DEG_TO_RAD;
  const lat2 = b.lat * DEG_TO_RAD;
  const dLon = (b.lon - a.lon) * DEG_TO_RAD;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * RAD_TO_DEG) + 360) % 360;
}

/**
 * Übersetzt eine Peilung in Grad in eine deutsche 8er-Himmelsrichtung.
 *
 * @param {number} deg
 * @returns {string} z. B. "Nord", "Nordost", "Ost", …
 */
export function compassLabelDe(deg) {
  const dirs = ['Nord', 'Nordost', 'Ost', 'Südost', 'Süd', 'Südwest', 'West', 'Nordwest'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

/**
 * Berechnet die Gesamtlänge einer Punktfolge (Polyline) in Metern.
 *
 * @param {Array<{ lat: number, lon: number }>} points
 * @returns {number}
 */
export function polylineLengthM(points) {
  if (!Array.isArray(points) || points.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += haversineDistanceM(points[i - 1], points[i]);
  }
  return total;
}

/**
 * Tastet eine Polyline in gleichmäßigen Abständen (Standard: 20 m = 1 B-Schlauch) ab.
 * Der Startpunkt (distanceM = 0) und der exakte Endpunkt sind immer enthalten.
 *
 * @param {Array<{ lat: number, lon: number }>} points - Mindestens 2 Punkte
 * @param {number} [stepM=20] - Schrittweite in Metern
 * @returns {Array<{ lat: number, lon: number, distanceM: number }>}
 */
export function resamplePolyline(points, stepM = 20) {
  if (!Array.isArray(points) || points.length < 2) {
    throw new Error('resamplePolyline benötigt mindestens 2 Punkte.');
  }
  if (!Number.isFinite(stepM) || stepM <= 0) {
    throw new Error(`Ungültige Schrittweite stepM: ${stepM}`);
  }

  const out = [{ lat: points[0].lat, lon: points[0].lon, distanceM: 0 }];
  let accumulated = 0;
  let nextSampleDist = stepM;

  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const segLen = haversineDistanceM(prev, curr);
    if (segLen <= 0) continue;

    while (accumulated + segLen >= nextSampleDist) {
      const t = (nextSampleDist - accumulated) / segLen;
      out.push({
        lat: prev.lat + (curr.lat - prev.lat) * t,
        lon: prev.lon + (curr.lon - prev.lon) * t,
        distanceM: nextSampleDist
      });
      nextSampleDist += stepM;
    }
    accumulated += segLen;
  }

  const lastInput = points[points.length - 1];
  const lastOut = out[out.length - 1];
  if (Math.abs(accumulated - lastOut.distanceM) > 0.01) {
    out.push({ lat: lastInput.lat, lon: lastInput.lon, distanceM: accumulated });
  }
  return out;
}

/**
 * Rechnet WGS84-Koordinaten in Web-Mercator-Kachelkoordinaten (x, y) und Pixelposition (px, py) um.
 *
 * @param {number} lat
 * @param {number} lon
 * @param {number} zoom
 * @param {number} [tileSize=256]
 * @returns {{ tileX: number, tileY: number, pixelX: number, pixelY: number }}
 */
export function latLonToTilePixel(lat, lon, zoom, tileSize = 256) {
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const n = 2 ** zoom;
  const xFloat = ((lon + 180) / 360) * n;
  const latRad = clampedLat * DEG_TO_RAD;
  const yFloat = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;

  const tileX = Math.floor(xFloat);
  const tileY = Math.floor(yFloat);
  const pixelX = Math.min(tileSize - 1, Math.max(0, Math.floor((xFloat - tileX) * tileSize)));
  const pixelY = Math.min(tileSize - 1, Math.max(0, Math.floor((yFloat - tileY) * tileSize)));

  return { tileX, tileY, pixelX, pixelY };
}
