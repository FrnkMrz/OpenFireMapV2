/**
 * Rechenhilfen für Sichtbarkeit und Ladebereich der Hydranten/Wasserstellen in `/relay/` (rein, ohne Browser;
 * Tests in test/relay-water-zoom.test.js).
 *
 * In der gekippten 3D-Ansicht liegt `map.getZoom()` am Kamerazentrum im Vordergrund, während der Blick weit über
 * das Tal bis zum Horizont reicht. Ohne Kipp-Korrektur bleiben die Hydranten-Kreise beim Rauszoomen zu lange sichtbar,
 * und `map.getBounds()` spannt ein riesiges Rechteck bis zum Horizont auf (Kachellimit → alte Daten bleiben stehen).
 */

/** Basis-Mindestzoom (MapLibre-Zoom) in 2D für Wasserstellen-Kreise. */
export const WATER_MIN_ZOOM = 13;
/** MapLibre-Zoom, ab dem echte Wasserstellen-Symbole statt Kreise gezeichnet werden. */
export const WATER_ICON_MIN_ZOOM = 14.5;
/** Kippwinkel der Standard-3D-Ansicht in `/relay/`. */
const REF_3D_PITCH_DEG = 58;
/** Zusätzlicher Mindestzoom bei vollem 3D-Kippwinkel (MapLibre 14 ≈ Leaflet 15). */
const MAX_PITCH_ZOOM_OFFSET = 1.0;

/**
 * Effektiver Mindestzoom für Wasserstellen abhängig vom 3D-Kippwinkel (`pitch` in Grad).
 * In 2D (`pitch = 0`) gilt `WATER_MIN_ZOOM` (13); bei `pitch = 58°` steigt die Schwelle auf 14.0,
 * damit die Punkte in der weiten 3D-Übersicht rechtzeitig verschwinden.
 * @param {number} [pitch=0]
 * @returns {number}
 */
export function waterMinZoomForPitch(pitch = 0) {
  if (!Number.isFinite(pitch) || pitch <= 0) return WATER_MIN_ZOOM;
  const t = Math.min(1, pitch / REF_3D_PITCH_DEG);
  return WATER_MIN_ZOOM + t * MAX_PITCH_ZOOM_OFFSET;
}

/**
 * Begrenzt `bounds` im gekippten 3D-Modus auf einen sinnvollen Bereich um das Kamerazentrum.
 * Verhindert, dass `map.getBounds()` bei 58° Kippwinkel bis zum Horizont (50–150 km) ausufert und
 * den PMTiles-Abruf am Kachellimit scheitern lässt.
 *
 * @param {{ getSouth?: Function, getNorth?: Function, getWest?: Function, getEast?: Function,
 *   south?: number, north?: number, west?: number, east?: number }} bounds
 * @param {{ lat: number, lng?: number, lon?: number }} center
 * @param {number} zoom
 * @param {number} [pitch=0]
 * @returns {{ south: number, north: number, west: number, east: number }}
 */
export function clampWaterBounds(bounds, center, zoom, pitch = 0) {
  const south = typeof bounds.getSouth === 'function' ? bounds.getSouth() : bounds.south;
  const north = typeof bounds.getNorth === 'function' ? bounds.getNorth() : bounds.north;
  const west = typeof bounds.getWest === 'function' ? bounds.getWest() : bounds.west;
  const east = typeof bounds.getEast === 'function' ? bounds.getEast() : bounds.east;

  if (!Number.isFinite(pitch) || pitch <= 5 || !center || !Number.isFinite(center.lat)) {
    return { south, north, west, east };
  }
  const cLon = Number.isFinite(center.lng) ? center.lng : center.lon;
  if (!Number.isFinite(cLon)) return { south, north, west, east };

  // Halbe Kantenlänge in Grad: bei Zoom 14 ca. 0,035° (~3,9 km je Richtung → ~7,8 × 7,8 km),
  // skaliert mit dem Zoom und gedeckelt auf max. 0,07° (~7,8 km Radius), sodass die Kachelzahl sicher klein bleibt.
  const z = Number.isFinite(zoom) ? zoom : WATER_MIN_ZOOM;
  const halfLat = Math.min(0.07, Math.max(0.008, 0.035 * 2 ** (14 - z)));
  const cosLat = Math.max(0.2, Math.cos((center.lat * Math.PI) / 180));
  const halfLon = halfLat / cosLat;

  return {
    south: Math.max(south, center.lat - halfLat),
    north: Math.min(north, center.lat + halfLat),
    west: Math.max(west, cLon - halfLon),
    east: Math.min(east, cLon + halfLon)
  };
}
