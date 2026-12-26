// Papierformate und Umrechnungen des Ortsplans (rein, ohne DOM, mit Vitest prüfbar). Alle Maße in Millimetern auf dem Papier.

export const PAPER_MM = {
  a4l: [297, 210], a4p: [210, 297], a3l: [420, 297], a3p: [297, 420],
  a2l: [594, 420], a2p: [420, 594], a1l: [841, 594], a1p: [594, 841],
  a0l: [1189, 841], a0p: [841, 1189],
};

/** Größenfaktor für Schrift und Abstände: A3 (und A4, damit es lesbar bleibt) = 1, A2 = 1,4, A1 = 2, A0 = 2,8. */
export const uiFor = (wMm, hMm) => Math.max(1, Math.max(wMm, hMm) / 420);

/** Bodenmaße des Kartenfelds in Metern bei Druckmaßstab 1:scale. */
export function groundSizeM(frame, scale) {
  return { w: (frame.w * scale) / 1000, h: (frame.h * scale) / 1000 };
}

/** Rechteck [West, Süd, Ost, Nord] (Grad) mit Mitte (lat, lon) und Bodenmaßen in Metern. */
export function boundsAround(lat, lon, wM, hM) {
  const dLat = hM / 2 / 110540;
  const dLon = wM / 2 / (111320 * Math.cos((lat * Math.PI) / 180));
  return [lon - dLon, lat - dLat, lon + dLon, lat + dLat];
}

/** Sinnvolle Druckmaßstäbe für die Auswahl. */
export const NICE_SCALES = [1000, 1500, 2000, 2500, 3000, 4000, 5000, 7500, 10000, 15000, 20000, 25000];
