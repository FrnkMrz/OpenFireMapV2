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
 * Bahnübergang (railway=level_crossing, kind "level_crossing"), ohne Aussage über die Sicherung: dunkles Kreuz im Kreis.
 * Es steht in den weiten Zoomstufen für jeden Übergang; ab Zoom 17 lösen es die CROSSING_SIGNS ab (Nutzervorgabe 29.12.2026).
 */
export const LEVEL_CROSSING_ICON = { id: "level-crossing", color: "#1f2328" };
const levelCrossingSvg = () => {
  const bar = (a) => `<rect x="17" y="42" width="66" height="16" rx="3" transform="rotate(${a} 50 50)"/>`;
  return `<circle cx="50" cy="50" r="44" fill="#ffffff" stroke="${LEVEL_CROSSING_ICON.color}" stroke-width="7"/><g fill="${LEVEL_CROSSING_ICON.color}">${bar(45)}${bar(-45)}</g>`;
};

/**
 * Bahnübergänge nach Sicherung (Zusatzdatei, basemap-ways-style.js) ab Zoom 17: Andreaskreuz stehend und rot-weiß wie an der
 * Straße, darunter die Schranke, darüber die Lampe (`-light`). Rot ist hier wie bei den Grenzen ausdrückliche Nutzervorgabe
 * (29.12.2026); die Lampe sitzt in einem dunklen Gehäuse, damit sie kein Hydrant wird. `none` heißt "ohne Schranke oder nicht
 * bekannt". `-edge` ist die Form der Nachbarländer (coverage/crossing-edge.js). Zwischen Kreuz, Lampe und Schranke bleibt immer Luft. Werte: wiki.openstreetmap.org/wiki/Key:crossing:barrier
 */
const SIGN_W = 120; // SVG-Koordinaten, 5 je CSS-Pixel
const SIGN_RED = "#d32f2f";
const SIGN_GAP = 11, LAMP_H = 60, CROSS_TOP = 7, CROSS_H = 100, BAR_H = 15, STRIPE = 7;

const rect = (x, y, w, h, fill, more = "") => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"${more}/>`;
const signCross = (cy) => {
  const both = (inner) => [60, -60].map((a) => `<g transform="rotate(${a} 60 ${cy})">${inner}</g>`).join("");
  const y = cy - 8.5, end = 25;
  return both(rect(9.5, y - 4.5, 101, 26, LEVEL_CROSSING_ICON.color))
    + both(rect(14, y, 92, 17, "#ffffff") + rect(14, y, end, 17, SIGN_RED) + rect(106 - end, y, end, 17, SIGN_RED));
};
/** Österreich, Schweiz, Liechtenstein, Luxemburg: weiß mit rotem Rand und spitzen Enden (Nutzervorgabe 29.12.2026, "Entwurf 1") */
const signCrossEdge = (cy) => {
  const both = (inner) => [60, -60].map((a) => `<g transform="rotate(${a} 60 ${cy})">${inner}</g>`).join("");
  const l = 54, h = 12.5, core = 10;
  return both(`<path d="M${60 - l} ${cy} L${60 - l + h} ${cy - h} H${60 + l - h} L${60 + l} ${cy} L${60 + l - h} ${cy + h} H${60 - l + h} Z" fill="${SIGN_RED}"/>`)
    + both(rect(20, cy - core / 2, 80, core, "#ffffff")); // zuletzt, damit das Weiß in der Mitte durchgeht
};
const signLamp = () => rect(37, 7, 46, 44, LEVEL_CROSSING_ICON.color, ' rx="9"') + `<circle cx="60" cy="29" r="14.5" fill="#ff3b30" stroke="#ffffff" stroke-width="3"/>`;
const signBar = (x1, x2, y) => {
  const n = Math.round((x2 - x1) / STRIPE) | 1, w = (x2 - x1) / n; // ungerade: beide Enden rot
  const stripes = Array.from({ length: (n + 1) / 2 }, (_, i) => rect(+(x1 + 2 * i * w).toFixed(2), y, +w.toFixed(2), BAR_H, SIGN_RED)).join("");
  return rect(x1 - 3.5, y - 3.5, x2 - x1 + 7, BAR_H + 7, LEVEL_CROSSING_ICON.color) + rect(x1, y, x2 - x1, BAR_H, "#ffffff") + stripes;
};
const signPost = (x, y) => rect(x, y, 9, BAR_H + 12, LEVEL_CROSSING_ICON.color);
const RAISED = 27; // so viel Platz braucht die schräge Schranke über ihrem Pfosten
const SIGN_BARRIERS = {
  none: null,
  half: (y) => signBar(62, 110, y + 6) + signPost(104, y), // von rechts zur Mitte: Rechtsverkehr (Nutzervorgabe)
  double_half: (y) => signBar(10, 51, y + 6) + signBar(69, 110, y + 6) + signPost(7, y) + signPost(104, y),
  full: (y) => signBar(10, 110, y + 6) + signPost(7, y) + signPost(104, y),
  gate: (y) => rect(10, y + 7, 100, BAR_H + 3, "#ffffff") + `<path d="M10 ${y + 7} H110 V${y + BAR_H + 10} H10 Z M10 ${y + BAR_H + 10} L110 ${y + 7}" fill-opacity="0" stroke="${SIGN_RED}" stroke-width="7"/>`,
  yes: (y) => `<g transform="rotate(-14 10 ${y + RAISED + 6 + BAR_H})">${signBar(10, 106, y + RAISED + 6)}</g>` + signPost(7, y + RAISED),
};
// Weißer Rand: dieselben Formen noch einmal breit und weiß darunter, damit das Zeichen auch nachts ohne Kasten auffällt
const signHalo = (svg) => `<g fill="#ffffff" stroke="#ffffff" stroke-width="13" stroke-linejoin="round">${svg.replace(/ (fill|stroke|stroke-width)="[^"]*"/g, "")}</g>${svg}`;

function crossingSign(kind, light, edge) {
  const top = CROSS_TOP + (light ? LAMP_H : 0), draw = SIGN_BARRIERS[kind], y = top + CROSS_H + SIGN_GAP;
  const svg = (light ? signLamp() : "") + (edge ? signCrossEdge : signCross)(top + 50) + (draw ? draw(y) : "");
  const h = draw ? y + BAR_H + 20 + (kind === "yes" ? RAISED : 0) : top + CROSS_H + CROSS_TOP;
  return { id: `crossing-${kind.replace("_", "-")}${light ? "-light" : ""}${edge ? "-edge" : ""}`, kind, light, edge, w: SIGN_W, h, svg: signHalo(svg) };
}
export const CROSSING_KINDS = Object.keys(SIGN_BARRIERS);
export const CROSSING_SIGNS = [false, true].flatMap((edge) => CROSSING_KINDS.flatMap((kind) => [crossingSign(kind, false, edge), crossingSign(kind, true, edge)]));
export const crossingSignId = (kind, light = false, edge = false) => CROSSING_SIGNS.find((c) => c.kind === kind && c.light === light && c.edge === edge).id;

/**
 * Schilder für Durchfahrtshöhe und Gewichtsgrenze, je Zahl ein Bild. Mit CROSSING_SIGNS die Ausnahme von "kein Rot" (Nutzervorgabe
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
    return `${open}${levelCrossingSvg()}</svg>`;
  }
  const sign = CROSSING_SIGNS.find((c) => c.id === id);
  if (sign) return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${sign.w} ${sign.h}" width="${sign.w}" height="${sign.h}">${sign.svg}</svg>`;
  const def = POI_ICONS.find((p) => p.id === id);
  if (!def) return null;
  return `${open}${signSvg(def)}</svg>`;
}

/** Alle festen Symbole. Rot tragen nur CROSSING_SIGNS und die Schilder der Grenzen (limitSign, entstehen je Zahl). */
export const ICON_IDS = [...POI_ICONS.map((p) => p.id), ONEWAY_ICON.id, LEVEL_CROSSING_ICON.id, ...CROSSING_SIGNS.map((c) => c.id)];

/**
 * Rastert ein Symbol (nur im Browser) zu { data: ImageData, pixelRatio } für map.addImage.
 * Der Einbahnpfeil ist flacher (Breite 2:1), damit er in eine Fahrbahn passt.
 */
export async function rasterizeIcon(id, night = false) {
  const sign = CROSSING_SIGNS.find((c) => c.id === id);
  // Zeichen der Bahnübergänge: hochkant und feiner gerastert, sonst verschwimmen die Streifen der Schranke
  const pixelRatio = sign ? 3 : ICON_PIXEL_RATIO;
  const w = sign ? (sign.w / 5) * pixelRatio : ICON_CSS_PX * pixelRatio;
  const h = sign ? Math.round((sign.h / 5) * pixelRatio) : id === ONEWAY_ICON.id ? Math.round(w / 2) : w;
  const img = new Image();
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(iconSvg(id, night));
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (id === ONEWAY_ICON.id) ctx.drawImage(img, 0, 25, 100, 50, 0, 0, w, h); // nur der mittlere Streifen des Pfeils
  else ctx.drawImage(img, 0, 0, w, h);
  return { data: ctx.getImageData(0, 0, w, h), pixelRatio };
}

/** Rastert alle Symbole. Liefert Map id -> { data, pixelRatio }. */
export async function rasterizeIcons(night = false) {
  const out = new Map();
  for (const id of ICON_IDS) out.set(id, await rasterizeIcon(id, night));
  return out;
}
