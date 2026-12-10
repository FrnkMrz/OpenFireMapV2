// Start-Hintergrund nach Ort (rein, ohne Browser; Tests in test/default-layer.test.js).
// Liegt der Startort in DACHLiLu, startet die eigene Grundkarte, sonst CARTO Voyager. Gilt nur, wenn keine Ebene
// gewählt ist (Link ohne oder mit unbekannter Ebene); eine gewählte Ebene bleibt auch beim Verschieben der Karte.
import { Config } from './config.js';
import { isPointInPolygon } from './geometry.js';

/** Standard-Ebene für einen Ort (lat, lon). */
export function defaultLayerFor(lat, lon) {
    return isPointInPolygon(lat, lon, Config.defaultLayerArea) ? Config.defaultLayer : Config.defaultLayerElsewhere;
}

/**
 * Wählbare Ebene zu einer Kennung: frühere Kennungen (Config.layerAliases) werden umgeleitet; unbekannte und interne
 * Ebenen (internal: true, z. B. CARTO-Raster als Rückfall) ergeben null.
 */
export function selectableLayerKey(requestedKey) {
    if (typeof requestedKey !== 'string' || !requestedKey) return null;
    const key = Object.hasOwn(Config.layerAliases ?? {}, requestedKey) ? Config.layerAliases[requestedKey] : requestedKey;
    return Object.hasOwn(Config.layers, key) && !Config.layers[key].internal ? key : null;
}

/** Gewünschte Ebene, falls es sie gibt, sonst die Standard-Ebene des Orts. */
export function resolveLayer(requestedKey, lat, lon) {
    return selectableLayerKey(requestedKey) ?? defaultLayerFor(lat, lon);
}
