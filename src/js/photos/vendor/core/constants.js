/**
 * Gemeinsame Konstanten für Builder, Reader und Werkzeuge.
 * Läuft im Browser und in Node (keine Abhängigkeiten).
 */

/** Formatkennung in manifest.json. Bei inkompatiblen Änderungen hochzählen. */
export const FORMAT = 'open-object-photos/1';

/** Zoomstufe der festen Zellen (Web Mercator). Stufe 18 ≈ 100 m Kantenlänge in Mitteleuropa. */
export const CELL_ZOOM = 18;

/** Erlaubte Arten. Der Ordnername im Quellverzeichnis entspricht der Art. */
export const KINDS = Object.freeze(['fire_hydrant', 'defibrillator', 'fire_station']);

/** Standard-Suchradius für Treffer (Meter). */
export const DEFAULT_MATCH_RADIUS_M = 30;

/** Standard-Abrufradius: Zellen in diesem Umkreis werden geladen (Meter). */
export const DEFAULT_FETCH_RADIUS_M = 100;

/** Höchstwert für den Abrufradius, damit Apps nicht versehentlich große Gebiete abfragen. */
export const MAX_FETCH_RADIUS_M = 150;

/** Grenzen für Bildgrößen im Verzeichnis (längste Kante in Pixeln). */
export const MIN_LONG_EDGE_PX = 640;
export const MAX_LONG_EDGE_PX = 2048;

/** Längste Kante der Vorschaubilder (Pixel). */
export const THUMB_LONG_EDGE_PX = 480;
