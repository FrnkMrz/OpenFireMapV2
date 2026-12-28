// Symbole der Grundkarte "OpenFireMap" (Feuerwehr-Stil): eckige Schilder mit Buchstaben, damit sie sich von den runden
// Feuerwehr-Symbolen der App unterscheiden. Bewusst ohne Rot (Rot gehört Hydranten und Wachen) und ohne das Grün der
// Defibrillatoren. Weiße Schrift auf jeder Farbe mit mindestens 4,5:1 (test/basemap-style.test.js).

/** Kantenlänge der Schilder in CSS-Pixeln; gerastert wird mit ICON_PIXEL_RATIO für scharfe Darstellung. */
export const ICON_CSS_PX = 18;
export const ICON_PIXEL_RATIO = 2;

/**
 * Schilder je Symbol: Farbe, Text (1-3 Zeichen) oder Form. Kinds stammen aus dem Protomaps-Schema (Ebene "pois").
 * Reihenfolge = Wichtigkeit (weiter vorn gewinnt bei Überlappung, siehe symbol-sort-key in basemap-style.js).
 */
export const POI_ICONS = [
  // Nur Krankenhäuser; "clinic" sind in den Daten meist Arztzentren und Praxen
  { id: "poi-hospital", kinds: ["hospital"], color: "#0d47a1", text: "H", iconZoom: 12, labelZoom: 14 },
  // social_facility hat im Schema keine Unterart (Altenheim wie Beratungsstelle): nur Namen mit Pflege-Bezug, siehe nameHints
  { id: "poi-care", kinds: ["nursing_home", "social_facility"], color: "#6a1b9a", text: "Pf", iconZoom: 15, labelZoom: 16,
    nameHints: { kinds: ["social_facility"], any: ["Senior", "senior", "Alten", "alten", "Pflege", "pflege", "Stift", "stift", "Hospiz", "Heim", "heim", "Behindert", "Lebenshilfe"] } },
  { id: "poi-school", kinds: ["school", "college", "university"], color: "#7a5300", text: "S", iconZoom: 14, labelZoom: 15 },
  { id: "poi-kita", kinds: ["kindergarten"], color: "#8d5b00", text: "K", iconZoom: 15, labelZoom: 16 },
  // Bahnhöfe, U-Bahn-Stationen (im Schema nicht unterschieden) und Haltepunkte (railway=halt, kind "halt"): Zug-Symbol
  { id: "poi-station", kinds: ["station", "halt"], color: "#263238", shape: "train", iconZoom: 13, labelZoom: 15 },
  { id: "poi-townhall", kinds: ["townhall"], color: "#37474f", text: "R", iconZoom: 13, labelZoom: 15 },
  { id: "poi-police", kinds: ["police"], color: "#283593", text: "Pol", iconZoom: 15, labelZoom: 16 },
  { id: "poi-fuel", kinds: ["fuel"], color: "#8a4b00", text: "T", iconZoom: 15, labelZoom: 17 },
  { id: "poi-church", kinds: ["place_of_worship"], color: "#5d5650", shape: "cross", iconZoom: 15, labelZoom: 17 },
];

/**
 * Bahnübergang (railway=level_crossing, kind "level_crossing"): Andreaskreuz, bewusst dunkel statt rot-weiß (Rot gehört den
 * Feuerwehr-Symbolen). Ob beschrankt oder unbeschrankt, liefert das Protomaps-Schema nicht, siehe CROSSING_ICONS.
 */
export const LEVEL_CROSSING_ICON = { id: "level-crossing", color: "#1f2328" };

/**
 * Bahnübergänge nach Sicherung (Zusatzdatei, basemap-ways-style.js), unterscheidbar an der Form: Schranke über die ganze
 * Straße, zwei halbe mit Lücke (`double_half`: sperrt ebenfalls ganz), über die halbe, Tor mit Strebe (`gate`), schräg
 * offen (`yes`: Art unbekannt). Ohne Schranke steht das Andreaskreuz der Grundkarte, mit Lichtzeichen dazu ein gelber
 * Punkt in der Mitte (weiß abgesetzt, damit er ohne Farbe auffällt), ohne Angabe ein dünnes Kreuz im gestrichelten
 * Kreis (Nutzervorgabe 28.12.2026). Werte: wiki.openstreetmap.org/wiki/Key:crossing:barrier
 */
// Kreuz auf weißer Scheibe mit dunklem Rand: wirkt wie ein Schild und steht auf Straße wie Gleis
const crossSvg = (height, ring) => {
  const bar = (a) => `<rect x="17" y="${50 - height / 2}" width="66" height="${height}" rx="3" transform="rotate(${a} 50 50)"/>`;
  return `<circle cx="50" cy="50" ${ring} fill="#ffffff" stroke="${LEVEL_CROSSING_ICON.color}" stroke-width="7"/><g fill="${LEVEL_CROSSING_ICON.color}">${bar(45)}${bar(-45)}</g>`;
};
const barrierSvg = (parts) => `<rect x="5" y="5" width="90" height="90" rx="18" fill="#ffffff" stroke="${LEVEL_CROSSING_ICON.color}" stroke-width="8"/><g fill="${LEVEL_CROSSING_ICON.color}">${parts}</g>`;
const post = (x) => `<rect x="${x}" y="32" width="12" height="46"/>`;
export const CROSSING_ICONS = {
  full: { id: "crossing-full", svg: barrierSvg(`${post(16)}${post(72)}<rect x="16" y="38" width="68" height="17"/>`) },
  double_half: { id: "crossing-double-half", svg: barrierSvg(`${post(16)}${post(72)}<rect x="16" y="38" width="31" height="17"/><rect x="53" y="38" width="31" height="17"/>`) },
  half: { id: "crossing-half", svg: barrierSvg(`${post(16)}<rect x="16" y="38" width="36" height="17"/>`) },
  gate: { id: "crossing-gate", svg: barrierSvg(`<rect x="16" y="26" width="10" height="52"/><rect x="74" y="26" width="10" height="52"/><rect x="16" y="32" width="68" height="9"/><rect x="16" y="61" width="68" height="9"/><path d="M22 66 L78 36" stroke="${LEVEL_CROSSING_ICON.color}" stroke-width="9"/>`) },
  yes: { id: "crossing-yes", svg: barrierSvg(`${post(20)}<rect x="20" y="56" width="62" height="17" transform="rotate(-42 26 64)"/>`) },
  light: { id: "crossing-light", svg: `${crossSvg(16, 'r="44"')}<circle cx="50" cy="50" r="19" fill="#ffffff"/><circle cx="50" cy="50" r="12" fill="#ffc400" stroke="${LEVEL_CROSSING_ICON.color}" stroke-width="5"/>` },
  unknown: { id: "crossing-unknown", svg: crossSvg(8, 'r="43" stroke-dasharray="17 10"') },
};

/**
 * Schilder für Durchfahrtshöhe und Gewichtsgrenze, je Zahl ein Bild. Einzige Ausnahme von "kein Rot" (Nutzervorgabe
 * 28.12.2026, weil für die Feuerwehr wichtig): dunkler als die Hydranten und eckig statt rund. Die Höhe hat Pfeilspitzen
 * oben und unten wie das Verkehrszeichen. Bild-ID in der Karte: "limit:height:3,5 m".
 */
export const LIMIT_RED = "#a3121f";
export const LIMIT_ICON_PREFIX = "limit:";
const GLYPH_PX = { ",": 2.8, " ": 2.8, t: 3.4, m: 8.9 }; // Arial fett bei 10 px, Ziffern und "?" höchstens 6.1

/** Schild als SVG samt Größe in CSS-Pixeln (ohne Umgebung drumherum, auch für die Legende der Hilfe) */
export function limitSign(limit, text) {
  const w = Math.ceil([...text].reduce((sum, c) => sum + (GLYPH_PX[c] ?? 5.7), 10));
  const h = limit === "height" ? 25 : 17;
  const top = (h - 15) / 2, mid = w / 2;
  const tips = limit === "height" ? `<path d="M${mid - 4} 0 h8 l-4 4.5 Z M${mid - 4} ${h} h8 l-4 -4.5 Z" fill="${LIMIT_RED}"/>` : "";
  return {
    w, h,
    body: `<rect x="1" y="${top}" width="${w - 2}" height="15" rx="3" fill="#ffffff" stroke="${LIMIT_RED}" stroke-width="1.5"/>${tips}<text x="${mid}" y="${h / 2 + 3.6}" font-family="Arial, Helvetica, sans-serif" font-weight="bold" font-size="10" text-anchor="middle" fill="${LIMIT_RED}">${text}</text>`,
  };
}

/** Liefert der Karte das Bild zu einer Schild-ID nach; null bei fremden IDs (nur im Browser). */
export async function rasterizeLimitSign(id) {
  const [, limit, text] = id.match(/^limit:(height|weight):([0-9.,?]{1,8} [mt])$/) ?? [];
  if (!limit) return null;
  const pixelRatio = 3, { w, h, body } = limitSign(limit, text);
  const img = new Image();
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w * pixelRatio}" height="${h * pixelRatio}">${body}</svg>`);
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = w * pixelRatio;
  canvas.height = h * pixelRatio;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0);
  return { data: ctx.getImageData(0, 0, canvas.width, canvas.height), pixelRatio };
}

/** Pfeil für Einbahnstraßen, zeigt in Linienrichtung (nach Osten, MapLibre dreht ihn entlang der Linie). */
export const ONEWAY_ICON = { id: "oneway-arrow", color: "#4a443b" };

const S = 100; // SVG-Koordinaten 0..100

function signSvg({ color, text, shape }) {
  const box = `<rect x="4" y="4" width="92" height="92" rx="16" fill="${color}" stroke="#ffffff" stroke-width="8"/>`;
  if (shape === "train") {
    return `${box}<rect x="28" y="18" width="44" height="52" rx="10" fill="#ffffff"/><rect x="35" y="26" width="30" height="16" rx="3" fill="${color}"/><circle cx="38" cy="58" r="5" fill="${color}"/><circle cx="62" cy="58" r="5" fill="${color}"/><path d="M34 70 L26 84 M66 70 L74 84" stroke="#ffffff" stroke-width="7" stroke-linecap="round"/>`;
  }
  if (shape === "cross") {
    return `${box}<path d="M50 20 V80 M30 40 H70" stroke="#ffffff" stroke-width="12" stroke-linecap="square" fill="none"/>`;
  }
  const size = text.length >= 3 ? 34 : text.length === 2 ? 46 : 62;
  return `${box}<text x="50" y="${50 + size * 0.36}" font-family="Arial, Helvetica, sans-serif" font-weight="bold" font-size="${size}" text-anchor="middle" fill="#ffffff">${text}</text>`;
}

/** SVG-Text eines Symbols (für Rasterung im Browser und für Tests). */
export function iconSvg(id, night = false) {
  const open = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${S} ${S}" width="${S}" height="${S}">`;
  if (id === ONEWAY_ICON.id) {
    return `${open}<path d="M8 40 H58 V24 L94 50 L58 76 V60 H8 Z" fill="${night ? "#e1e4dc" : ONEWAY_ICON.color}" stroke="${night ? "#202629" : "#ffffff"}" stroke-width="5" stroke-linejoin="round"/></svg>`;
  }
  if (id === LEVEL_CROSSING_ICON.id) {
    return `${open}${crossSvg(16, 'r="44"')}</svg>`;
  }
  const crossing = Object.values(CROSSING_ICONS).find((c) => c.id === id);
  if (crossing) return `${open}${crossing.svg}</svg>`;
  const def = POI_ICONS.find((p) => p.id === id);
  if (!def) return null;
  return `${open}${signSvg(def)}</svg>`;
}

/** Alle festen Symbole, ohne Rot; die Schilder der Grenzen (limitSign) sind die Ausnahme und entstehen je Zahl. */
export const ICON_IDS = [...POI_ICONS.map((p) => p.id), ONEWAY_ICON.id, LEVEL_CROSSING_ICON.id, ...Object.values(CROSSING_ICONS).map((c) => c.id)];

/**
 * Rastert ein Symbol (nur im Browser) zu { data: ImageData, pixelRatio } für map.addImage.
 * Der Einbahnpfeil ist flacher (Breite 2:1), damit er in eine Fahrbahn passt.
 */
export async function rasterizeIcon(id, night = false) {
  const w = ICON_CSS_PX * ICON_PIXEL_RATIO;
  const h = id === ONEWAY_ICON.id ? Math.round(w / 2) : w;
  const img = new Image();
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(iconSvg(id, night));
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (id === ONEWAY_ICON.id) ctx.drawImage(img, 0, 25, 100, 50, 0, 0, w, h); // nur der mittlere Streifen des Pfeils
  else ctx.drawImage(img, 0, 0, w, h);
  return { data: ctx.getImageData(0, 0, w, h), pixelRatio: ICON_PIXEL_RATIO };
}

/** Rastert alle Symbole. Liefert Map id -> { data, pixelRatio }. */
export async function rasterizeIcons(night = false) {
  const out = new Map();
  for (const id of ICON_IDS) out.set(id, await rasterizeIcon(id, night));
  return out;
}
