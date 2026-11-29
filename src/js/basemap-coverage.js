// Wann braucht die Ebene "OpenFireMap" eine Fremdkarte darunter? Immer, außer der Ausschnitt liegt ganz im
// Deutschland-Umriss (500 m nach innen gepuffert): dann hat die eigene Karte überall Kacheln, CARTO lädt gar nicht.
import { isRectInPolygon } from "./geometry.js";
import { GERMANY_COVERAGE } from "./coverage/germany.js";

/** @param {{south:number, west:number, north:number, east:number}} rect */
export function needsUnderlay({ south, west, north, east }) {
  return !isRectInPolygon(south, west, north, east, GERMANY_COVERAGE);
}
