// Wann braucht die Ebene "OpenFireMap" eine Fremdkarte darunter? Die Basiskarte ist ein Rechteck um Deutschland
// (Bereich aus dem PMTiles-Kopf, reicht weit in die Nachbarländer). Liegt der Ausschnitt ganz darin, hat die eigene Karte
// überall Kacheln und CARTO lädt gar nicht. Ohne bekannten Bereich bleibt die Fremdkarte immer darunter.

/**
 * @param {{south:number, west:number, north:number, east:number}} rect Kartenausschnitt
 * @param {{south:number, west:number, north:number, east:number}|null} bounds Bereich der Basiskarte
 */
export function needsUnderlay(rect, bounds) {
  if (!bounds) return true;
  return !(rect.south >= bounds.south && rect.north <= bounds.north && rect.west >= bounds.west && rect.east <= bounds.east);
}
