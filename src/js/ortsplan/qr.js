// QR-Code fuer das Ortsplan-Blatt (rein, ohne DOM, mit Vitest pruefbar).
// Erzeugt lokal im Browser eine scharfe QR-Matrix ohne externe Dienste (CSP-konform) und baut den
// Permalink zur entsprechenden Ansicht auf openfiremap.org (#zoom/lat/lon).
import { encode } from "uqr";
import { zoomForScale } from "./style.js";

/** Groesse des QR-Blocks in "virtuellen mm" (A3 = 1; groessere Papiere skalieren mit ui mit). */
export const QR_CODE_MM = 18;
export const QR_BLOCK_W = 22;
export const QR_BLOCK_H = 25;

/** Begleittext unter dem QR-Code auf dem gedruckten Blatt. */
export const QR_CAPTION_TOP = "Digitale Karte";
export const QR_CAPTION_URL = "openfiremap.org";

/**
 * Permalink fuer die OpenFireMap-Hauptkarte passend zu Ausschnitt und Druckmassstab.
 * Koordinaten auf 5 Nachkommastellen (~1 m) fuer eine kurze, leicht scannbare URL.
 */
export function openFireMapUrl({ lat, lon, scale, origin = "https://openfiremap.org" }) {
  const safeLat = Number.isFinite(lat) ? Math.max(-85, Math.min(85, lat)) : 49.5;
  const safeLon = Number.isFinite(lon) ? Math.max(-180, Math.min(180, lon)) : 11.0;
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 5000;
  const z = Math.max(13, Math.min(18, Math.round(zoomForScale(safeScale, safeLat))));
  const base = String(origin).replace(/\/+$/, "");
  return `${base}/#${z}/${safeLat.toFixed(5)}/${safeLon.toFixed(5)}`;
}

/**
 * Kodiert einen Text als quadratische QR-Matrix (Fehlerkorrektur M = 15 %, 2 Module Ruhezone).
 * Rueckgabe: { size: number, data: boolean[][] }
 */
export function encodeQrMatrix(text) {
  const res = encode(String(text || ""), { ecc: "M", border: 2 });
  return { size: res.size, data: res.data };
}
