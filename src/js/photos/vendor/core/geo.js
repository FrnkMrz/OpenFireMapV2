/**
 * Geometrie-Hilfen: Zellen (Web-Mercator-Kacheln), Abstände, Richtungen.
 * Reine Funktionen, keine Abhängigkeiten.
 */
import { CELL_ZOOM } from './constants.js';

const EARTH_RADIUS_M = 6371008.8;
const MAX_LAT = 85.05112878;

const toRad = (d) => (d * Math.PI) / 180;
const toDeg = (r) => (r * 180) / Math.PI;

/** Prüft, ob lat/lon gültige Zahlen im Wertebereich sind. */
export function isValidLatLon(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}

/** Zelle (x, y) einer Position auf der Zoomstufe z. */
export function cellOf(lat, lon, z = CELL_ZOOM) {
  const n = 2 ** z;
  const clampedLat = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));
  const x = Math.floor(((lon + 180) / 360) * n);
  const latRad = toRad(clampedLat);
  const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
  return { x: Math.min(n - 1, Math.max(0, x)), y: Math.min(n - 1, Math.max(0, y)) };
}

/** Schlüssel einer Zelle, wie er in manifest.json steht: "x/y". */
export function cellKey(cell) {
  return `${cell.x}/${cell.y}`;
}

/** Zerlegt "x/y" in { x, y }; null bei ungültigem Schlüssel. */
export function parseCellKey(key) {
  const m = /^(\d+)\/(\d+)$/.exec(key);
  return m ? { x: Number(m[1]), y: Number(m[2]) } : null;
}

/** Geografisches Rechteck einer Zelle: { west, south, east, north }. */
export function cellBounds(cell, z = CELL_ZOOM) {
  const n = 2 ** z;
  const lonOf = (x) => (x / n) * 360 - 180;
  const latOf = (y) => toDeg(Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))));
  return { west: lonOf(cell.x), east: lonOf(cell.x + 1), north: latOf(cell.y), south: latOf(cell.y + 1) };
}

/** Großkreisabstand in Metern. */
export function distanceM(lat1, lon1, lat2, lon2) {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Richtung von Punkt 1 zu Punkt 2 in Grad (0 = Nord, im Uhrzeigersinn). */
export function bearingDeg(lat1, lon1, lat2, lon2) {
  const φ1 = toRad(lat1);
  const φ2 = toRad(lat2);
  const Δλ = toRad(lon2 - lon1);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/** Kürzester Abstand (Meter, Näherung) von einem Punkt zu einem Rechteck; 0, wenn der Punkt darin liegt. */
export function distanceToBoundsM(lat, lon, b) {
  const cLat = Math.max(b.south, Math.min(b.north, lat));
  const cLon = Math.max(b.west, Math.min(b.east, lon));
  return distanceM(lat, lon, cLat, cLon);
}

/**
 * Alle Zellen, die ein Kreis (Mittelpunkt, Radius in Metern) berührt.
 * Liefert [{ x, y }], sortiert nach Abstand zum Mittelpunkt.
 */
export function cellsInRadius(lat, lon, radiusM, z = CELL_ZOOM) {
  const dLat = toDeg(radiusM / EARTH_RADIUS_M);
  const dLon = dLat / Math.max(0.01, Math.cos(toRad(lat)));
  const nw = cellOf(lat + dLat, lon - dLon, z);
  const se = cellOf(lat - dLat, lon + dLon, z);
  const result = [];
  for (let x = nw.x; x <= se.x; x++) {
    for (let y = nw.y; y <= se.y; y++) {
      const d = distanceToBoundsM(lat, lon, cellBounds({ x, y }, z));
      if (d <= radiusM) result.push({ x, y, d });
    }
  }
  result.sort((a, b) => a.d - b.d);
  return result.map(({ x, y }) => ({ x, y }));
}

/** Prüft, ob ein Punkt in einem bbox-Array [west, south, east, north] liegt (mit Puffer in Metern). */
export function bboxContains(bbox, lat, lon, bufferM = 0) {
  const [west, south, east, north] = bbox;
  return distanceToBoundsM(lat, lon, { west, south, east, north }) <= bufferM;
}

/** Prüft, ob sich zwei bbox-Arrays [west, south, east, north] überschneiden. */
export function bboxIntersects(a, b) {
  return a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
}
