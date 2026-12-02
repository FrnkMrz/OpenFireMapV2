// Start-Hintergrund nach Ort (rein, ohne Browser; Tests in test/default-layer.test.js).
// Liegt der Startort in DACHLiLu, startet die eigene Grundkarte, sonst CARTO Voyager. Gilt nur, wenn keine Ebene
// gewählt ist (Link ohne oder mit unbekannter Ebene); eine gewählte Ebene bleibt auch beim Verschieben der Karte.
import { Config } from './config.js';
import { isPointInPolygon } from './geometry.js';

/** Standard-Ebene für einen Ort (lat, lon). */
export function defaultLayerFor(lat, lon) {
    return isPointInPolygon(lat, lon, Config.defaultLayerArea) ? Config.defaultLayer : Config.defaultLayerElsewhere;
}

/** Gewünschte Ebene, falls es sie gibt, sonst die Standard-Ebene des Orts. */
export function resolveLayer(requestedKey, lat, lon) {
    return requestedKey && Object.hasOwn(Config.layers, requestedKey) ? requestedKey : defaultLayerFor(lat, lon);
}
