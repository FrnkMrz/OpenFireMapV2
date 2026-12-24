// Freie Anordnung von Titel, Karte, Legende, Massstab, Nordpfeil, Quellenangabe und Strassenverzeichnis (rein, ohne DOM, mit `node --test` pruefbar).
// Jeder Block hat eine Lage als Anteil des Papiers (0..1, linke obere Ecke); das Verzeichnis zusaetzlich Breite und Hoehe. So bleibt die
// Anordnung beim Wechsel des Papiers sinnvoll und passt in die Adresse: pos=t:0.03,0.01;m:0.03,0.09;l:0.71,0.12;s:0.71,0.5;q:0.71,0.62;n:0.9,0.5;i:0.05,0.8,0.6,0.15
// Titel (t) und Karte (m, Lage des Kartenfensters) sind verschiebbar; die Karte rastet nahe an den Randabstaenden ein (snapMap).
// z:b,h ist die eigene Groesse des Kartenfensters als Anteil des Papiers (fehlt sie, gilt das volle Fenster der Lage; Massstab bleibt, das Fenster zeigt mehr oder weniger Gebiet).
import { PAPER_MM, computeLayout, TOP_BAND } from "./layout.js";
import { stripWidth, STRIP_TEXT_MM, SRC_STEP } from "./attribution.js";
import { QR_BLOCK_W, QR_BLOCK_H } from "./qr.js";

export const BLOCKS = ["legend", "scale", "source", "north", "qr", "title", "map", "msize", "sourcew", "qrsize", "index"];
const SHORT = { l: "legend", s: "scale", q: "source", n: "north", r: "qr", t: "title", m: "map", z: "msize", u: "sourcew", k: "qrsize", i: "index" };
/** Mindestabstand des Kartenfensters zum Papierrand (Einheiten von ui): dort stehen noch die Planquadrat-Buchstaben. */
export const MAP_MARGIN = 6;
/** Normale Randabstaende des Kartenfensters (Einheiten von ui, wie in layout.js): hier rastet die Karte beim Ziehen ein. */
export const MAP_ANCHOR = { left: 14, right: 14, top: TOP_BAND, bottom: 14 };
/** Oberkante des Titels (Einheiten von ui): so steht die Ueberschrift in der bisherigen Hoehe (Grundlinie 8,4). */
export const TITLE_Y = 3.4;
/** Bloecke, die am Kartenrand verankert sein koennen (r = rechts, b = unten): sie behalten ihren Abstand zur Kante auch mit dem echten Mass. */
const ANCHORABLE = ["legend", "scale", "source", "north", "qr"];
const MIN_INDEX = 0.04; // kleinste Breite/Hoehe des Verzeichnisses als Anteil des Papiers

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Liest den Wert aus der Adresse; unbrauchbare Teile fallen weg. Rueckgabe: Objekt mit den gelesenen Bloecken oder null. */
export function parsePos(str) {
  if (!str) return null;
  const out = {};
  for (const part of String(str).split(";")) {
    const [k, v = ""] = part.split(":");
    const name = SHORT[k.trim()];
    if (!name) continue;
    const parts = v.split(",").map((x) => x.trim());
    const need = name === "index" ? 4 : (name === "sourcew" || name === "qrsize") ? 1 : 2;
    const anchorable = ANCHORABLE.includes(name);
    // Legende, Massstab, Quelle, Nordpfeil und QR duerfen einen dritten Teil tragen: r = rechts, b = unten am Kartenrand verankert (siehe snapToFrameInset)
    if (parts.length !== need && !(anchorable && parts.length === need + 1 && /^[rb]{1,2}$/.test(parts[need]))) continue;
    const n = parts.slice(0, need).map((x) => (x === "" ? NaN : +x));
    if (n.some((x) => !Number.isFinite(x))) continue;
    out[name] = name === "index" ? { x: n[0], y: n[1], w: n[2], h: n[3] } : name === "msize" ? { w: n[0], h: n[1] } : (name === "sourcew" || name === "qrsize") ? { w: n[0] } : { x: n[0], y: n[1], ...(parts[need]?.includes("r") ? { ar: true } : {}), ...(parts[need]?.includes("b") ? { ab: true } : {}) };
  }
  return Object.keys(out).length ? clampPos(out) : null;
}

/** Haelt die Bloecke im Papier: Lage 0..1; das Verzeichnis nie ueber den Rand hinaus und nie kleiner als MIN_INDEX.
 *  Mit dims (Groesse von Legende, Massstab und Quellen als Anteil des Papiers, siehe blockDims) bleibt auch der ganze Block im Papier,
 *  sonst nur seine linke obere Ecke. */
export function clampPos(pos, dims = null) {
  const out = {};
  for (const name of BLOCKS) {
    const b = pos?.[name];
    if (!b) continue;
    if (name === "index") {
      const w = clamp(b.w, MIN_INDEX, 1), h = clamp(b.h, MIN_INDEX, 1);
      out.index = { x: clamp(b.x, 0, 1 - w), y: clamp(b.y, 0, 1 - h), w, h };
    } else if (name === "msize") {
      out.msize = { w: clamp(b.w, MIN_INDEX, 1), h: clamp(b.h, MIN_INDEX, 1) }; // Groesse, keine Lage
    } else if (name === "sourcew") {
      out.sourcew = { w: clamp(b.w, 0.08, 1) }; // Breite der Quellenangabe als Anteil des Papiers (Zeilenumbruch, "Kasten")
    } else if (name === "qrsize") {
      out.qrsize = { w: clamp(b.w, 0.025, 0.35) }; // eigene Breite des QR-Blocks als Anteil des Papiers (Hoehe folgt proportional)
    } else {
      const d = dims?.[name];
      // die Karte haelt zusaetzlich einen Mindestrand (Planquadrat-Buchstaben); sonst gilt: der ganze Block bleibt im Papier
      const mx = name === "map" && d ? d.mx || 0 : 0, my = name === "map" && d ? d.my || 0 : 0;
      out[name] = {
        x: clamp(b.x, mx, d ? Math.max(mx, 1 - d.w - mx) : 0.98),
        y: clamp(b.y, my, d ? Math.max(my, 1 - d.h - my) : 0.98),
        ...(ANCHORABLE.includes(name) && b.ar ? { ar: true } : {}),
        ...(ANCHORABLE.includes(name) && b.ab ? { ab: true } : {}),
      };
    }
  }
  return out;
}

const r4 = (v) => String(Math.round(v * 10000) / 10000);
export function formatPos(pos) {
  const p = clampPos(pos || {});
  return Object.entries(SHORT).filter(([, name]) => p[name]).map(([k, name]) => `${k}:${(name === "index" ? [p[name].x, p[name].y, p[name].w, p[name].h] : name === "msize" ? [p[name].w, p[name].h] : (name === "sourcew" || name === "qrsize") ? [p[name].w] : [p[name].x, p[name].y]).map(r4).join(",")}${p[name].ar || p[name].ab ? `,${p[name].ar ? "r" : ""}${p[name].ab ? "b" : ""}` : ""}`).join(";");
}

/** Ueberlappen sich zwei Rechtecke {x,y,w,h}? (Beruehren zaehlt nicht.) */
export const rectsOverlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/** Rechteck eines Blocks als Anteil des Papiers: Lage aus pos, Groesse geschaetzt (Verzeichnis: aus pos). ui = Oberflaechen-Faktor, W/H = Papier in mm. */
export function blockRect(name, pos, { lsym = true, lroad = true, qr = true, ui = 1, W = 420, H = 297, frame = null, title = "", place = "" } = {}) {
  const p = pos?.[name];
  if (!p) return null;
  if (name === "index") return { x: p.x, y: p.y, w: p.w, h: p.h };
  if (name === "map") return frame ? { x: p.x, y: p.y, w: frame.w / W, h: frame.h / H } : null; // Groesse des Kartenfensters in mm
  if (name === "title") { const t = estimateTitle({ title, place }); return { x: p.x, y: p.y, w: (t.w * ui) / W, h: (t.h * ui) / H }; }
  if (name === "source") { const s = sourceSize({ sourcew: pos?.sourcew?.w, frameW: frame?.w, ui, W, H }); return { x: p.x, y: p.y, w: s.w, h: s.h }; }
  if (name === "qr") {
    if (!qr) return null;
    const qs = qrSize({ qrsize: pos?.qrsize?.w, ui, W, H });
    return { x: p.x, y: p.y, w: qs.w, h: qs.h };
  }
  const sz = estimateSizes({ lsym, lroad, qr, frameW: frame?.w, ui })[name];
  return sz ? { x: p.x, y: p.y, w: (sz.w * ui) / W, h: (sz.h * ui) / H } : null;
}

/** Groesse des Titels in "virtuellen mm" (geschaetzt aus der Textlaenge: Ueberschrift fett 6 mm, Ortsname fett 9 mm). Das Blatt misst den echten Text. */
export function estimateTitle({ title = "", place = "" } = {}) {
  const head = (title || "Orts- und Hydrantenplan").length * 3.5;
  const name = (place || "Ortsname").length * 5.3;
  return { w: Math.min(260, Math.max(40, head, name)), h: 18 };
}

/** Groesse von Titel, Legende, Massstab, Nordpfeil, QR-Code und Quellen als Anteil des Papiers (geschaetzt), fuer clampPos; mit frame {w, h} (mm) auch die der Karte samt Mindestrand. */
export function blockDims({ lsym = true, lroad = true, qr = true, ui = 1, W = 420, H = 297, frame = null, title = "", place = "", sourcew = 0, qrsize = 0 } = {}) {
  const sz = estimateSizes({ lsym, lroad, qr, frameW: frame?.w, ui });
  const out = {};
  for (const name of ["legend", "scale", "source", "north", "qr"]) if (sz[name]) out[name] = { w: (sz[name].w * ui) / W, h: (sz[name].h * ui) / H };
  { const s = sourceSize({ sourcew, frameW: frame?.w, ui, W, H }); out.source = { w: s.w, h: s.h }; }
  if (qr) { const qs = qrSize({ qrsize, ui, W, H }); out.qr = { w: qs.w, h: qs.h }; }
  const t = estimateTitle({ title, place });
  out.title = { w: (t.w * ui) / W, h: (t.h * ui) / H };
  if (frame) out.map = { w: frame.w / W, h: frame.h / H, mx: (MAP_MARGIN * ui) / W, my: (MAP_MARGIN * ui) / H };
  return out;
}

/**
 * Magnet fuer das Kartenfenster: liegt die linke/rechte Kante bzw. obere/untere Kante naeher als thr mm an den normalen Randabstaenden
 * (MAP_ANCHOR), springt sie darauf; sonst bleibt die Lage frei. Jede Achse einzeln. p = Lage als Anteil des Papiers, w/h = Kartenfenster in mm.
 */
export function snapMap(p, { W, H, ui = 1, w, h, thr = 4, home = null }) {
  const near = (v, anchors) => { for (const a of anchors) if (Math.abs(v - a) <= thr) return a; return v; };
  // home: Standardlage des Kartenfensters in mm (bei fester Leiste liegt sie nicht immer auf den normalen Randabstaenden); dorthin rastet die Karte auch
  return {
    x: near(p.x * W, [...(home ? [home.x] : []), MAP_ANCHOR.left * ui, W - MAP_ANCHOR.right * ui - w]) / W,
    y: near(p.y * H, [...(home ? [home.y] : []), MAP_ANCHOR.top * ui, H - MAP_ANCHOR.bottom * ui - h]) / H,
  };
}

/**
 * Bei fester Leiste wandern Kartenfenster und Leiste gemeinsam. Klemmt die Verschiebung (dx, dy in mm) so, dass das Kartenfenster den
 * Mindestrand (MAP_MARGIN, Planquadrat-Buchstaben) und die Leiste einen kleinen Rand (2 ui) zum Papier haelt. Passt die Gruppe gar nicht
 * (breiter als das Papier), bleibt sie stehen. frame/panel: {x,y,w,h} in mm an der Standardlage; panel.w = 0 heisst keine Leiste.
 */
export function clampGroupOffset({ frame, panel = null, W, H, ui = 1, dx, dy }) {
  const axis = (d, fLo, fLen, pLo, pLen, size) => {
    let lo = MAP_MARGIN * ui - fLo, hi = size - MAP_MARGIN * ui - (fLo + fLen);
    if (panel && panel.w > 0 && panel.h > 0) { lo = Math.max(lo, 2 * ui - pLo); hi = Math.min(hi, size - 2 * ui - (pLo + pLen)); }
    return lo <= hi ? clamp(d, lo, hi) : 0;
  };
  return {
    dx: axis(dx, frame.x, frame.w, panel?.x ?? 0, panel?.w ?? 0, W),
    dy: axis(dy, frame.y, frame.h, panel?.y ?? 0, panel?.h ?? 0, H),
  };
}

/** Grobe Groesse der Bloecke in "virtuellen mm" (mal ui = mm auf dem Papier). Nur fuer die Vorschau und die Standardlage; gezeichnet wird mit den echten Massen.
 *  worst: Legende mit allen moeglichen Eintraegen (16 Symbole, Gemeindegrenze, 5 Strassenarten); sie fuellt sich je nach Kartenausschnitt nur zum Teil.
 *  Die Standardlage reserviert diesen Platz, damit die Bloecke darunter nie in die Legende ragen; die Vorschau zeigt einen typischen Umfang. */
export function estimateSizes({ lsym = true, lroad = true, qr = true, worst = false, frameW = 0, ui = 1 } = {}) {
  const rows = (lsym ? (worst ? 16 : 10) : 0) * 5.4 + (lroad ? (worst ? 5.4 + 5 * 4.86 : 6 * 4.9) : 0);
  const legend = lsym || lroad ? { w: 62, h: 5.6 + rows } : null;
  return {
    legend,
    scale: { w: 40, h: 20 },
    north: { w: 10, h: 19 },
    qr: qr ? { w: QR_BLOCK_W, h: QR_BLOCK_H } : null,
    source: { w: stripWidth(frameW, ui), h: frameW > 0 && stripWidth(frameW, ui) < 150 ? 9.5 : 6.5 },
  }; // Quellenangabe: ein Streifen am Kartenrand (eine Zeile, bei schmaler Karte zwei)
}

/**
 * Standardlage der Bloecke fuer die gewaehlte Lage der Seitenleiste (dort stehen sie, solange man sie nicht verschiebt).
 * @returns {{legend?:{x,y}, scale:{x,y}, qr?:{x,y}, source:{x,y}, index:{x,y,w,h}}} Anteile des Papiers
 */
export function defaultPos({ paper = "a3l", side = "right", fmt = "fill", lsym = true, lroad = true, qr = true } = {}) {
  const [W, H] = PAPER_MM[paper] || PAPER_MM.a3l;
  const { ui, frame, panel } = computeLayout({ wMm: W, hMm: H, side, fmt });
  const sz = estimateSizes({ lsym, lroad, qr, worst: true, frameW: frame.w, ui });
  const gap = 6 * ui;
  const out = {};
  const put = (name, x, y) => { out[name] = { x: x / W, y: y / H }; };
  const NG = 4; // Abstand zwischen Massstab und Nordpfeil
  const northAt = (xScale, yy) => put("north", xScale + (sz.scale.w + NG) * ui, yy); // der Nordpfeil steht rechts neben dem Massstab
  if (side === "top" || side === "bottom") {
    const right = panel.x + panel.w;
    const legendW = sz.legend ? sz.legend.w * ui + gap : 0;
    const scaleW = sz.scale.w + NG + sz.north.w; // Massstab und Nordpfeil nebeneinander
    let x = panel.x;
    if (sz.legend) { put("legend", x, panel.y); x += legendW; }
    put("scale", x, panel.y);
    northAt(x, panel.y);
    x += scaleW * ui + gap;
    if (sz.qr) {
      put("qr", x, panel.y);
      x += sz.qr.w * ui + gap;
    }
    const w = Math.max(0.12 * W, right - x);
    out.index = { x: x / W, y: panel.y / H, w: w / W, h: panel.h / H };
  } else {
    // Auf der Karte ("none"): Legende, Massstab und Nordpfeil stehen innen an der rechten Kartenkante, QR unten links auf der Karte,
    // das Verzeichnis ausserhalb in der Leiste (Spalte rechts bzw. Streifen unten, siehe computeLayout); sonst in der Leiste untereinander
    const onMap = side === "none";
    const x = onMap ? frame.x + frame.w - 62 * ui - 4 * ui : panel.x;
    const y0 = onMap ? frame.y + 4 * ui : panel.y;
    const bottom = onMap ? frame.y + frame.h - 2 * ui : H - 14 * ui; // auf der Karte: der Stapel bleibt im Kartenfenster
    // Platz fuer die volle Legende (und in der Seitenleiste auch QR + Verzeichnis-Mindesthoehe) reservieren;
    // passt der Stapel so nicht aufs Blatt (kleine Papiere wie A4 quer), gilt der typische Umfang
    const stackNames = onMap ? ["legend", "scale"] : ["legend", "scale", ...(sz.qr ? ["qr"] : [])];
    const minIndexH = onMap ? 0 : 30 * ui;
    const stack = (sizes) => { let yy = y0; const at = {}; for (const name of stackNames) { if (!sizes[name]) continue; at[name] = yy; yy += sizes[name].h * ui + gap; } return { at, end: yy }; };
    let st = stack(sz);
    if (st.end - (onMap ? gap : 0) + minIndexH > bottom) st = stack(estimateSizes({ lsym, lroad, qr }));
    for (const [name, yy] of Object.entries(st.at)) put(name, x, yy);
    northAt(x, st.at.scale);
    const y = st.end;
    if (sz.qr && onMap) {
      put("qr", frame.x + 4 * ui, frame.y + frame.h - (sz.qr.h + 4) * ui);
    }
    const indexH = Math.max(MIN_INDEX * H, Math.min(Math.max(30 * ui, bottom - y), H - y));
    out.index = onMap
      ? { x: panel.x / W, y: panel.y / H, w: panel.w / W, h: panel.h / H }
      : { x: x / W, y: Math.min(y, H - indexH) / H, w: panel.w / W, h: indexH / H };
  }
  // Quellenangabe: ein Streifen unter der Karte (im unteren Rand, unter den Planquadrat-Buchstaben), linksbuendig mit der Karte
  put("source", frame.x, frame.y + frame.h + 7 * ui);
  // Titel links oben (wie bisher in der Hoehe der Ueberschrift), Karte an ihrer Standardlage
  out.title = { x: (14 * ui) / W, y: (TITLE_Y * ui) / H };
  out.map = { x: frame.x / W, y: frame.y / H };
  return clampPos(out, blockDims({ lsym, lroad, qr, ui, W, H, frame }));
}

/**
 * Eigene Groesse des Kartenfensters in mm aus pos.msize (Anteile des Papiers), nie groesser als das Fenster der Lage (base {w, h} in mm).
 * Bei festem Kartenformat (ratio = Breite / Hoehe) bleibt das Seitenverhaeltnis erhalten. Ohne msize: null (volles Fenster).
 */
export function mapSizeMm(msize, { W, H, base, ratio = null }) {
  if (!msize) return null;
  let w = Math.min(base.w, msize.w * W), h = Math.min(base.h, msize.h * H);
  if (ratio) { h = Math.min(h, w / ratio); w = h * ratio; }
  return { w, h };
}

/** Standard-Abstand der Bloecke zum Kartenrand (Einheiten von ui, mm auf A3), wenn sie am Rand der Karte liegen. */
export const EDGE_INSET = 4;
/** Fang: bis zu diesem Abstand (Einheiten von ui) von der Sollkante rastet ein Block ein. */
export const EDGE_SNAP = 6;

/**
 * Block auf der Karte: liegt seine Mitte im Kartenfenster, rastet jede Kante, die hoechstens thr von "Kartenkante + inset" entfernt ist, genau darauf ein.
 * So haben alle Bloecke am Rand denselben Abstand zur Karte. rect = sichtbares Rechteck des Blocks (samt Untergrund), frame = Kartenfenster, alles in
 * derselben Einheit. Rueckgabe: neue linke obere Ecke {x, y}. Ohne inset (null oder < 0) oder ausserhalb der Karte unveraendert.
 */
export function snapToFrameInset(rect, frame, inset, thr) {
  const out = { x: rect.x, y: rect.y, ar: false, ab: false }; // ar/ab: rechts bzw. unten eingerastet (der Block bleibt dann an dieser Kante verankert)
  if (!(inset >= 0) || !frame) return out;
  const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
  if (cx < frame.x || cx > frame.x + frame.w || cy < frame.y || cy > frame.y + frame.h) return out;
  const axis = (v, len, lo, size) => {
    const a = lo + inset, b = lo + size - inset - len; // linke/obere und rechte/untere Sollkante
    const da = Math.abs(v - a), db = Math.abs(v - b);
    if (da <= thr && da <= db) return { v: a, far: false };
    if (db <= thr) return { v: b, far: true };
    return { v, far: false };
  };
  const ax = axis(rect.x, rect.w, frame.x, frame.w), ay = axis(rect.y, rect.h, frame.y, frame.h);
  out.x = ax.v; out.y = ay.v; out.ar = ax.far; out.ab = ay.far;
  return out;
}

/**
 * Groesse der Quellenangabe als Anteil des Papiers. Ohne eigene Breite (sourcew, Anteil des Papiers): ein Streifen in einer Zeile (bei schmaler Karte
 * schmaler). Mit eigener Breite bricht der Text um: je schmaler, desto mehr Zeilen (ein Kasten). Hoehe und Zeilenzahl sind geschaetzt, das Blatt misst den Text.
 */
export function sourceSize({ sourcew = 0, frameW = 0, ui = 1, W = 420, H = 297 } = {}) {
  const wv = sourcew > 0 ? Math.min((sourcew * W) / ui, STRIP_TEXT_MM) : stripWidth(frameW, ui); // virtuelle mm, nie breiter als die Zeile selbst
  const lines = Math.max(1, Math.ceil((STRIP_TEXT_MM - 0.01) / Math.max(20, wv)));
  return { w: (wv * ui) / W, h: ((2.2 + lines * SRC_STEP) * ui) / H, lines };
}

/**
 * Groesse des QR-Blocks als Anteil des Papiers (proportional zu QR_BLOCK_W x QR_BLOCK_H).
 * Ohne qrsize gilt Faktor 1 (Standardgroesse); mit qrsize skaliert der Block zwischen 0,7x und 2,4x.
 */
export function qrSize({ qrsize = 0, ui = 1, W = 420, H = 297 } = {}) {
  const rawScale = qrsize > 0 ? (qrsize * W) / (QR_BLOCK_W * ui) : 1;
  const scale = clamp(rawScale, 0.7, 2.4);
  return {
    w: (QR_BLOCK_W * scale * ui) / W,
    h: (QR_BLOCK_H * scale * ui) / H,
    scale,
  };
}
