/**
 * Gemeinsame Konstanten für Builder, Reader und Werkzeuge.
 * Läuft im Browser und in Node (keine Abhängigkeiten).
 */

/** Formatkennung in manifest.json. Bei inkompatiblen Änderungen hochzählen. */
export const FORMAT = 'open-object-photos/1';

/** Zoomstufe der festen Zellen (Web Mercator). Stufe 18 ≈ 100 m Kantenlänge in Mitteleuropa. */
export const CELL_ZOOM = 18;

/**
 * Erlaubte Arten. Der Ordnername im Quellverzeichnis entspricht der Art.
 * suction_point (Ansaugpunkt, OSM emergency=suction_point) seit 07.12.2026; ältere Reader übergehen unbekannte Arten.
 * water_tank (Zisterne bzw. Löschwasserbehälter, OSM emergency=water_tank) seit 07.12.2026.
 */
export const KINDS = Object.freeze(['fire_hydrant', 'suction_point', 'water_tank', 'defibrillator', 'fire_station']);

/** Allgemeine Art „einfach ein Foto an dieser Stelle“: überall erlaubt, ohne Eintrag in publisher.json. */
export const GENERAL_KIND = 'photo';

/**
 * Name einer Art: Kleinbuchstaben, Ziffern, Unterstrich, höchstens 40 Zeichen (Ordnername, JSON-Schlüssel, CSS-Klasse).
 * Neben KINDS und GENERAL_KIND legt jeder Herausgeber eigene Arten in publisher.json fest ("kinds").
 * Reserviert: "all" (Filter „Alle“) und "constructor" (JavaScript-Objektschlüssel).
 */
export const KIND_RE = /^(?!(?:all|constructor)$)[a-z][a-z0-9_]{0,39}$/;

/** Gültiger Name einer Art? (sagt nichts darüber, ob ein Herausgeber sie festgelegt hat) */
export const isKind = (k) => typeof k === 'string' && KIND_RE.test(k);

/** Höchstzahl eigener Arten je Herausgeber und Länge ihres Anzeigenamens. */
export const MAX_CUSTOM_KINDS = 50;
export const MAX_KIND_LABEL_LENGTH = 60;

/**
 * Größter Abstand zwischen Kamera und fotografiertem Objekt (Meter), wenn ein Foto beide Positionen trägt.
 * Weiter weg ist sicher ein Versehen (vertauschte Koordinaten, falscher Punkt auf der Karte).
 */
export const MAX_OBJECT_DISTANCE_M = 5000;

/** Standard-Suchradius für Treffer (Meter). */
export const DEFAULT_MATCH_RADIUS_M = 30;

/** Standard-Abrufradius: Zellen in diesem Umkreis werden geladen (Meter). */
export const DEFAULT_FETCH_RADIUS_M = 100;

/** Höchstwert für den Abrufradius, damit Apps nicht versehentlich große Gebiete abfragen. */
export const MAX_FETCH_RADIUS_M = 150;

/**
 * Höchstzahl Zellabrufe für ein Rechteck (PhotoReader.photosInBounds), damit eine weit herausgezoomte Karte nicht
 * hunderte Dateien auf einmal abruft. Gezählt werden nur Zellen mit Fotos laut Manifest, je Verzeichnis.
 */
export const MAX_BOUNDS_CELLS = 400;

/** Grenzen für Bildgrößen im Verzeichnis (längste Kante in Pixeln). */
export const MIN_LONG_EDGE_PX = 640;
export const MAX_LONG_EDGE_PX = 2048;

/** Längste Kante der Vorschaubilder (Pixel). */
export const THUMB_LONG_EDGE_PX = 480;

/**
 * Höchstzahl Fotos je Objekt: so viele Fotos derselben Art im Umkreis von DEFAULT_MATCH_RADIUS_M
 * nimmt die Bearbeiten-Seite an (veröffentlichte und in der Sammlung zusammen). Wachen sind größer.
 */
/**
 * Höchstens so viele Fotos zeigt eine App an einem Objekt, über alle Verzeichnisse zusammen (neueste zuerst).
 * Gebiete mehrerer Wehren dürfen sich überschneiden; MAX_PHOTOS_PER_OBJECT gilt nur je Verzeichnis.
 */
export const MAX_PHOTOS_SHOWN = 6;

export const MAX_PHOTOS_PER_OBJECT = Object.freeze({ fire_hydrant: 3, suction_point: 3, water_tank: 3, defibrillator: 3, fire_station: 5 });

/** Eigene Arten eines Herausgebers; ungültige Einträge werden übergangen, eingebaute nie umbenannt. */
export function parseCustomKinds(json) {
  const out = Object.create(null);
  if (!json || typeof json !== 'object' || Array.isArray(json)) return out;
  for (const [k, def] of Object.entries(json)) {
    if (!isKind(k) || KINDS.includes(k) || k === GENERAL_KIND) continue;
    if (typeof def?.label !== 'string' || !def.label.trim() || def.label.length > MAX_KIND_LABEL_LENGTH) continue;
    const radiusOk = Number.isFinite(def.radiusM) && def.radiusM >= 1 && def.radiusM <= MAX_FETCH_RADIUS_M;
    out[k] = { label: def.label.trim(), radiusM: radiusOk ? def.radiusM : null };
  }
  return out;
}
