/**
 * ==========================================================================================
 * DATEI: status/load.js
 * ZWECK: Lädt die öffentlichen Pipeline-Dateien für die Statusseite: das Karten-Manifest
 *        (eu/regions.json) und metadata.json des DACHLiLu-Builds. Beide liegen mit
 *        `cache-control: no-cache` in Cloudflare R2 und erlauben CORS für openfiremap.org.
 *
 * Die Basis-URL steht hier und nicht über config.js: config.js zieht das Abdeckungspolygon der
 * Karte mit, das die Statusseite nicht braucht. Ein Test hält beide Werte gleich.
 * ==========================================================================================
 */

import { fetchJson } from '../net.js';
import { parseManifest } from '../europe-manifest.js';

export const PIPELINE_URL = 'https://pipeline.openfiremap.org';
export const MANIFEST_PATH = 'eu/regions.json';
export const METADATA_PATH = 'metadata.json';
export const BASEMAP_MANIFEST_PATH = 'basemap/de.json';
export const WAYS_MANIFEST_PATH = 'basemap/ways.json';
export const RASTER_MANIFEST_URL = 'https://raster-pilot.openfiremap.org/manifest.json';
export const LOAD_TIMEOUT_MS = 10000;

/**
 * metadata.json brauchbar? Für die fünf DACHLiLu-Länder braucht die Seite den Upload-Zeitpunkt und die
 * Auszüge; ein leeres Objekt oder eine Liste zählt als Ausfall (sonst verschwänden die Länder still).
 */
export function isValidMetadata(md) {
  return !!md && typeof md === 'object' && !Array.isArray(md)
    && typeof md.generated_at === 'string' && Number.isFinite(Date.parse(md.generated_at))
    && !!md.extracts && typeof md.extracts === 'object' && !Array.isArray(md.extracts);
}

/** Zeigerdatei der OpenFireMap-Grundkarte (basemap/de.json) brauchbar? Verlangt mindestens built_at. */
export function isValidBasemapManifest(bm) {
  return !!bm && typeof bm === 'object' && !Array.isArray(bm)
    && typeof bm.built_at === 'string' && Number.isFinite(Date.parse(bm.built_at));
}

/** Zeigerdatei der Extensions / Wege-Kacheln (basemap/ways.json) brauchbar? Verlangt mindestens built_at. */
export function isValidWaysManifest(wm) {
  return !!wm && typeof wm === 'object' && !Array.isArray(wm)
    && typeof wm.built_at === 'string' && Number.isFinite(Date.parse(wm.built_at));
}

/** Manifest der Overlay-Rasterkacheln (raster-pilot.openfiremap.org/manifest.json) brauchbar? Verlangt published_at. */
export function isValidRasterManifest(rm) {
  return !!rm && typeof rm === 'object' && !Array.isArray(rm)
    && typeof rm.published_at === 'string' && Number.isFinite(Date.parse(rm.published_at));
}

/**
 * Das Manifest ist Pflicht (ohne es gibt es nichts zu zeigen), metadata.json, basemap/de.json, basemap/ways.json
 * und das Overlay-Manifest sind optional: fehlt eine optionale Datei, bleiben die übrigen Abschnitte nutzbar.
 * Das Manifest wird wie in der Karte geprüft (`parseManifest`); abgelehnte Einträge stehen in `rejected`.
 * @returns {Promise<{manifest: Object, rejected: string[], metadata: Object|null, metadataFailed: boolean, basemap: Object|null, ways: Object|null, overlay: Object|null}>}
 */
export async function loadPipelineData(fetcher = fetchJson) {
  const [manifestRes, metadataRes, basemapRes, waysRes, overlayRes] = await Promise.allSettled([
    fetcher(`${PIPELINE_URL}/${MANIFEST_PATH}`, { timeoutMs: LOAD_TIMEOUT_MS }),
    fetcher(`${PIPELINE_URL}/${METADATA_PATH}`, { timeoutMs: LOAD_TIMEOUT_MS }),
    fetcher(`${PIPELINE_URL}/${BASEMAP_MANIFEST_PATH}`, { timeoutMs: LOAD_TIMEOUT_MS }),
    fetcher(`${PIPELINE_URL}/${WAYS_MANIFEST_PATH}`, { timeoutMs: LOAD_TIMEOUT_MS }),
    fetcher(RASTER_MANIFEST_URL, { timeoutMs: LOAD_TIMEOUT_MS })
  ]);
  if (manifestRes.status !== 'fulfilled') throw manifestRes.reason;
  // Dieselbe strenge Prüfung wie in der Karte: nur Einträge, die die Karte laden würde, gelten als veröffentlicht
  const raw = manifestRes.value;
  const parsed = parseManifest(raw);
  if (!parsed) throw new Error('Manifest ungültig (Version oder regions)');
  const regions = {};
  for (const id of Object.keys(parsed.regions)) regions[id] = raw.regions[id];
  const manifest = { version: raw.version, regions };
  const metadata = metadataRes.status === 'fulfilled' && isValidMetadata(metadataRes.value) ? metadataRes.value : null;
  const basemap = basemapRes.status === 'fulfilled' && isValidBasemapManifest(basemapRes.value) ? basemapRes.value : null;
  const ways = waysRes.status === 'fulfilled' && isValidWaysManifest(waysRes.value) ? waysRes.value : null;
  const overlay = overlayRes.status === 'fulfilled' && isValidRasterManifest(overlayRes.value) ? overlayRes.value : null;
  return { manifest, rejected: parsed.rejected, metadata, metadataFailed: metadata == null, basemap, ways, overlay };
}
