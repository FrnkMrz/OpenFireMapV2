/**
 * Offene Höhendaten über Mapzen-Terrarium-RGB-Kacheln (AWS Open Data / Copernicus DEM).
 *
 * Warum Terrarium-Kacheln?
 * - Kostenlos, kein API-Key, weltweit (inkl. Mitteleuropa / Bayern) verfügbar.
 * - Datenschutzfreundlich: Der Browser lädt nur grobe Kacheln (z=12, ~25 m/Pixel);
 *   kein fremder Höhen-API-Server sieht die genauen Start-/Zielkoordinaten.
 * - Dekodierung direkt im Browser aus dem 256×256-PNG: h = (R * 256 + G + B / 256) - 32768.
 */

import { SERVICE_TIMEOUTS_MS, withTimeout } from './fetch-timeout.js';
import { latLonToTilePixel } from './geo.js';

export const DEFAULT_TERRARIUM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
export const DEFAULT_ELEVATION_ZOOM = 12;
const TILE_SIZE = 256;

/**
 * Rechnet einen Terrarium-RGB-Pixelwert in Meter über NN um.
 *
 * @param {number} r - Rotkanal (0–255)
 * @param {number} g - Grünkanal (0–255)
 * @param {number} b - Blaukanal (0–255)
 * @returns {number} Höhe in Metern ü. NN
 */
export function terrariumRgbToMeters(r, g, b) {
  return r * 256 + g + b / 256 - 32768;
}

/**
 * Umkehrfunktion (praktisch für Tests): kodiert eine Höhe in Metern in Terrarium-RGB.
 *
 * @param {number} meters
 * @returns {[number, number, number]}
 */
export function metersToTerrariumRgb(meters) {
  const v = Math.max(0, Math.min(65535.996, meters + 32768));
  const r = Math.floor(v / 256);
  const g = Math.floor(v - r * 256);
  const b = Math.round((v - r * 256 - g) * 256);
  return [r, g, Math.min(255, b)];
}

/**
 * Dekodiert einen PNG-Blob im Browser in ein RGBA-Uint8ClampedArray (256×256).
 * Nutzt `createImageBitmap` + `OffscreenCanvas` (mit Fallback auf `<canvas>`).
 *
 * @param {Blob} blob
 * @returns {Promise<{ width: number, height: number, data: Uint8ClampedArray }>}
 */
export async function decodePngBlobInBrowser(blob) {
  const bitmap = await createImageBitmap(blob);
  try {
    const width = bitmap.width;
    const height = bitmap.height;
    let ctx;
    if (typeof OffscreenCanvas !== 'undefined') {
      const canvas = new OffscreenCanvas(width, height);
      ctx = canvas.getContext('2d', { willReadFrequently: true });
    } else if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      ctx = canvas.getContext('2d', { willReadFrequently: true });
    } else {
      throw new Error('Kein Canvas-Kontext verfügbar. In Node.js bitte eigenen tileProvider übergeben.');
    }
    ctx.drawImage(bitmap, 0, 0);
    const img = ctx.getImageData(0, 0, width, height);
    return { width, height, data: img.data };
  } finally {
    bitmap.close?.();
  }
}

/**
 * Erzeugt einen Standard-Kachellader für Terrarium-PNG-Kacheln mit In-Memory-Cache.
 *
 * @param {{ urlTemplate?: string, fetchImpl?: typeof fetch, decodePng?: Function }} [options]
 * @returns {(z: number, x: number, y: number) => Promise<{ width: number, height: number, data: Uint8ClampedArray }>}
 */
export function createTerrariumTileProvider({
  urlTemplate = DEFAULT_TERRARIUM_URL,
  fetchImpl = globalThis.fetch,
  decodePng = decodePngBlobInBrowser,
  timeoutMs = SERVICE_TIMEOUTS_MS.elevation
} = {}) {
  const cache = new Map();
  return async function getTile(z, x, y) {
    const key = `${z}/${x}/${y}`;
    if (cache.has(key)) return cache.get(key);

    const url = urlTemplate.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
    const promise = (async () => {
      const blob = await withTimeout('Höhendaten (Amazon S3)', timeoutMs, async (signal) => {
        const res = await fetchImpl(url, { signal });
        if (!res.ok) throw new Error(`Höhenkachel ${key} konnte nicht geladen werden (HTTP ${res.status}).`);
        return res.blob();
      });
      return decodePng(blob);
    })();

    cache.set(key, promise);
    try {
      return await promise;
    } catch (err) {
      cache.delete(key);
      throw err;
    }
  };
}

/**
 * Ergänzt eine Liste gesampelter Punkte (`{ lat, lon, distanceM }`) um `elevationM`
 * aus Terrarium-Höhenkacheln. Kacheln werden pro Aufruf nur einmal geladen.
 *
 * @param {Array<{ lat: number, lon: number, distanceM: number }>} points
 * @param {{
 *   zoom?: number,
 *   tileProvider?: (z: number, x: number, y: number) => Promise<{ width: number, height: number, data: Uint8ClampedArray }>,
 *   fetchImpl?: typeof fetch
 * }} [options]
 * @returns {Promise<{ samples: Array<{ lat: number, lon: number, distanceM: number, elevationM: number }>, tilesLoaded: number, source: string }>}
 */
export async function sampleElevationProfile(points, options = {}) {
  if (!Array.isArray(points) || points.length === 0) {
    throw new Error('sampleElevationProfile benötigt mindestens einen Punkt.');
  }

  const zoom = options.zoom ?? DEFAULT_ELEVATION_ZOOM;
  const tileProvider = options.tileProvider ?? createTerrariumTileProvider({ fetchImpl: options.fetchImpl });

  const lookups = points.map((p) => latLonToTilePixel(p.lat, p.lon, zoom, TILE_SIZE));
  const uniqueTileKeys = new Map();
  for (const l of lookups) {
    const k = `${zoom}/${l.tileX}/${l.tileY}`;
    if (!uniqueTileKeys.has(k)) uniqueTileKeys.set(k, { z: zoom, x: l.tileX, y: l.tileY });
  }

  const loadedTiles = new Map();
  await Promise.all(
    [...uniqueTileKeys.entries()].map(async ([k, { z, x, y }]) => {
      loadedTiles.set(k, await tileProvider(z, x, y));
    })
  );

  const samples = points.map((p, idx) => {
    const l = lookups[idx];
    const tile = loadedTiles.get(`${zoom}/${l.tileX}/${l.tileY}`);
    const offset = (l.pixelY * tile.width + l.pixelX) * 4;
    const elevationM = terrariumRgbToMeters(tile.data[offset], tile.data[offset + 1], tile.data[offset + 2]);
    return { ...p, elevationM };
  });

  return {
    samples,
    tilesLoaded: uniqueTileKeys.size,
    source: `Terrarium DEM (z=${zoom})`
  };
}
