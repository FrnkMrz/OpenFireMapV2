/**
 * Welche Schlüssel brauchen eine Übersetzung in allen Sprachen?
 *
 * Die Overlay-Seite /overlay/ gibt es nur auf Deutsch und Englisch (Seite für Einbinder im DACHLiLu-Raum,
 * Texte ändern sich mit dem Pilotbetrieb, Leitfaden-PDF deutsch; overlay-page.js zeigt anderen Sprachen
 * Englisch). Ihre Schlüssel (overlay_*, raster_zip_*) stehen darum nur in de.js und en.js. Ausnahme:
 * overlay_page_link ist der Link im Menü der Hauptkarte und wird überall übersetzt.
 * Genutzt von scripts/i18n-check.mjs und test/i18n-completeness.test.js.
 */
export function isDeEnOnlyKey(key) {
  if (key === 'overlay_page_link') return false;
  return key.startsWith('overlay_') || key.startsWith('raster_zip_');
}
