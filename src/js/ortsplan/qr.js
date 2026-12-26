// QR-Code für den Ortsplan (rein, ohne DOM, mit Vitest prüfbar): entsteht im Browser, ohne fremden Dienst.
import { encode } from "uqr";

/** Größe des QR-Blocks in „virtuellen mm“ (A3 = 1; größere Papiere und der Größenfaktor skalieren mit). */
export const QR_CODE_MM = 20;
export const QR_CAPTION_TOP = "Karte am Handy";
export const QR_CAPTION_URL = "openfiremap.org";

/** Kleinste Kartenbreite, die ein Smartphone im Hochformat zeigt (CSS-Pixel). */
const PHONE_WIDTH_PX = 390;
/** Unter Zoom 15 zeigt die Karte keine Hydranten, über 18 fehlt der Überblick. */
export const QR_MIN_ZOOM = 15, QR_MAX_ZOOM = 18;

/**
 * Link auf genau diesen Ausschnitt der OpenFireMap: gleiche Mitte, und die Zoomstufe so, dass die gedruckte Kartenbreite möglichst ganz auf
 * ein Smartphone passt. Die Karte rechnet mit 256-px-Kacheln: Meter je Pixel = 156543 · cos(Breite) / 2^Zoom.
 */
export function openFireMapUrl({ lat, lon, widthM, origin = "https://openfiremap.org" }) {
  const metersPerPx = Math.max(1, widthM) / PHONE_WIDTH_PX;
  const z = Math.round(Math.log2((156543.03 * Math.cos((lat * Math.PI) / 180)) / metersPerPx));
  return `${origin}/#${Math.max(QR_MIN_ZOOM, Math.min(QR_MAX_ZOOM, z))}/${lat.toFixed(5)}/${lon.toFixed(5)}`;
}

let memo = { text: null, matrix: null };
/** Text als quadratische QR-Matrix (Fehlerkorrektur M, 2 Module Ruhezone; die weiße Karte darum ergänzt den Rest). */
export function encodeQrMatrix(text) {
  if (memo.text !== text) {
    const { size, data } = encode(String(text), { ecc: "M", border: 2 });
    memo = { text, matrix: { size, data } };
  }
  return memo.matrix;
}
