/**
 * ==========================================================================================
 * DATEI: basemap-manifest.js
 * ZWECK: Lädt und prüft das Basiskarten-Manifest (basemap/de.json) ohne Leaflet-Abhängigkeit.
 *        Wird sowohl von der Hauptkarte (basemap-ofm.js) als auch vom Schlauchleitungsrechner
 *        (/relay/app.js) verwendet.
 * ==========================================================================================
 */

import { Config } from './config.js';

export const BASEMAP_PATH_RE = /^(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.pmtiles$/i;

let manifestPromise = null;

/** Liest die Zeigerdatei der Basiskarte; null, wenn sie fehlt oder ungültig ist. */
export function loadBasemapManifest() {
  if (!manifestPromise) {
    const url = `${Config.pipeline.url}/${Config.ortsplan.basemapManifest}`;
    manifestPromise = fetch(url, { signal: AbortSignal.timeout(Config.ortsplan.manifestTimeoutMs) })
      .then((r) => (r.ok ? r.json() : null))
      .then((m) => (typeof m?.file === 'string' && BASEMAP_PATH_RE.test(m.file) ? m : null))
      .catch(() => null)
      .then((m) => {
        if (!m) manifestPromise = null; // nächster Versuch beim nächsten Wählen der Ebene
        return m;
      });
  }
  return manifestPromise;
}
