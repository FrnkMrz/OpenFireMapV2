/**
 * ==========================================================================================
 * DATEI: geo-bounds.js
 * ZWECK: Leaflet- und MapLibre-unabhängige Bounding-Box-Klasse (`GeoBounds`).
 *
 * WARUM EIGENE DATEI:
 * - Entkoppelt Daten- und Geometrie-Module (`pipeline.js`, `api.js`, `export.js`) von `window.L`.
 * - Kompatibel mit Leaflet `LatLngBounds`, MapLibre `LngLatBounds` und schlichten `{ south, west, north, east }`-Objekten.
 * - Bietet sowohl Methoden (`getSouth()`, `contains()`, `extend()`, ...) als auch direkte Felder (`south`, `west`, `north`, `east`).
 * ==========================================================================================
 */

/**
 * Liest einen Punkt als `{ lat, lng }` aus `[lat, lon]`, `{ lat, lng }` oder `{ lat, lon }`.
 * @param {unknown} pt
 * @returns {{ lat: number, lng: number } | null}
 */
function parsePoint(pt) {
  if (!pt) return null;
  if (Array.isArray(pt) && pt.length >= 2) {
    const lat = Number(pt[0]);
    const lng = Number(pt[1]);
    return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
  }
  if (typeof pt === 'object') {
    const lat = Number(pt.lat);
    const lng = Number(pt.lng ?? pt.lon);
    return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
  }
  return null;
}

/**
 * Extrahiert `{ south, west, north, east }` aus Leaflet-, MapLibre-, GeoBounds- oder Plain-Objekten.
 * @param {unknown} bounds
 * @returns {{ south: number, west: number, north: number, east: number } | null}
 */
export function extractBoundsCoords(bounds) {
  if (!bounds) return null;

  if (Array.isArray(bounds) && bounds.length === 2) {
    const p1 = parsePoint(bounds[0]);
    const p2 = parsePoint(bounds[1]);
    if (!p1 || !p2) return null;
    return {
      south: Math.min(p1.lat, p2.lat),
      west: Math.min(p1.lng, p2.lng),
      north: Math.max(p1.lat, p2.lat),
      east: Math.max(p1.lng, p2.lng),
    };
  }

  if (typeof bounds !== 'object') return null;

  const south = typeof bounds.getSouth === 'function' ? bounds.getSouth() : bounds.south;
  const west = typeof bounds.getWest === 'function' ? bounds.getWest() : bounds.west;
  const north = typeof bounds.getNorth === 'function' ? bounds.getNorth() : bounds.north;
  const east = typeof bounds.getEast === 'function' ? bounds.getEast() : bounds.east;

  if (
    Number.isFinite(south) &&
    Number.isFinite(west) &&
    Number.isFinite(north) &&
    Number.isFinite(east)
  ) {
    return {
      south: Math.min(south, north),
      west: Math.min(west, east),
      north: Math.max(south, north),
      east: Math.max(west, east),
    };
  }

  return null;
}

/**
 * Geografisches Rechteck (WGS84), unabhängig von der Kartenbibliothek.
 */
export class GeoBounds {
  /**
   * @param {number} south Südliche Breite
   * @param {number} west Westliche Länge
   * @param {number} north Nördliche Breite
   * @param {number} east Östliche Länge
   */
  constructor(south, west, north, east) {
    this.south = Math.min(south, north);
    this.west = Math.min(west, east);
    this.north = Math.max(south, north);
    this.east = Math.max(west, east);
  }

  getSouth() { return this.south; }
  getWest() { return this.west; }
  getNorth() { return this.north; }
  getEast() { return this.east; }

  getSouthWest() { return { lat: this.south, lng: this.west }; }
  getNorthEast() { return { lat: this.north, lng: this.east }; }
  getNorthWest() { return { lat: this.north, lng: this.west }; }
  getSouthEast() { return { lat: this.south, lng: this.east }; }

  getCenter() {
    return {
      lat: (this.south + this.north) / 2,
      lng: (this.west + this.east) / 2,
    };
  }

  /**
   * Prüft, ob ein Punkt (`[lat, lon]`, `{ lat, lng }`, `{ lat, lon }`) oder ein anderes
   * Rechteck vollständig innerhalb dieser Grenzen liegt.
   */
  contains(target) {
    const rect = extractBoundsCoords(target);
    if (rect) {
      return (
        rect.south >= this.south &&
        rect.north <= this.north &&
        rect.west >= this.west &&
        rect.east <= this.east
      );
    }
    const pt = parsePoint(target);
    if (pt) {
      return (
        pt.lat >= this.south &&
        pt.lat <= this.north &&
        pt.lng >= this.west &&
        pt.lng <= this.east
      );
    }
    return false;
  }

  /**
   * Erweitert dieses Rechteck um einen Punkt oder ein anderes Rechteck (mutierend, gibt `this` zurück).
   */
  extend(target) {
    const rect = extractBoundsCoords(target);
    if (rect) {
      this.south = Math.min(this.south, rect.south);
      this.west = Math.min(this.west, rect.west);
      this.north = Math.max(this.north, rect.north);
      this.east = Math.max(this.east, rect.east);
      return this;
    }
    const pt = parsePoint(target);
    if (pt) {
      this.south = Math.min(this.south, pt.lat);
      this.west = Math.min(this.west, pt.lng);
      this.north = Math.max(this.north, pt.lat);
      this.east = Math.max(this.east, pt.lng);
    }
    return this;
  }

  /**
   * Vergrößert/verkleinert das Rechteck um `bufferRatio` je Richtung (wie Leaflet `pad`).
   */
  pad(bufferRatio) {
    const heightBuffer = Math.abs(this.north - this.south) * bufferRatio;
    const widthBuffer = Math.abs(this.east - this.west) * bufferRatio;
    return new GeoBounds(
      this.south - heightBuffer,
      this.west - widthBuffer,
      this.north + heightBuffer,
      this.east + widthBuffer
    );
  }

  /**
   * Vergleicht zwei Rechtecke mit Toleranz `maxMargin`.
   */
  equals(other, maxMargin = 1e-9) {
    const rect = extractBoundsCoords(other);
    if (!rect) return false;
    return (
      Math.abs(this.south - rect.south) <= maxMargin &&
      Math.abs(this.west - rect.west) <= maxMargin &&
      Math.abs(this.north - rect.north) <= maxMargin &&
      Math.abs(this.east - rect.east) <= maxMargin
    );
  }

  /** Gibt `"west,south,east,north"` zurück (kompatibel zu Leaflet `toBBoxString`). */
  toBBoxString() {
    return `${this.west},${this.south},${this.east},${this.north}`;
  }

  clone() {
    return new GeoBounds(this.south, this.west, this.north, this.east);
  }
}

/**
 * Erzeugt ein `GeoBounds`-Objekt aus `(south, west, north, east)`.
 */
export function createGeoBounds(south, west, north, east) {
  return new GeoBounds(south, west, north, east);
}

/**
 * Wandelt ein beliebiges Bounds-Objekt (Leaflet, MapLibre, GeoBounds, Plain-Objekt, `[[s, w], [n, e]]`)
 * in eine neue `GeoBounds`-Instanz um. Gibt `null` zurück, wenn die Eingabe ungültig ist.
 */
export function normalizeBounds(bounds) {
  const coords = extractBoundsCoords(bounds);
  if (!coords) return null;
  return new GeoBounds(coords.south, coords.west, coords.north, coords.east);
}
