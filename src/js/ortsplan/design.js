// Entwurf eines Ortsplans (rein, ohne DOM, mit Vitest prüfbar): Papier, Ausschnitt, Texte und die Lage aller Objekte auf dem Blatt.
// Ein Objekt liegt frei auf dem Papier. Lagen sind Anteile des Papiers (0..1), damit sie beim Wechsel zwischen A4 und A0 passen.
//  - Karte und Straßenverzeichnis sind Kästen {x, y, w, h}.
//  - Alle anderen Objekte haben eine feste Ecke {x, y, ax, ay} und einen Größenfaktor s. Die Ecke ist die, die dem Papierrand am nächsten
//    liegt (ax/ay = 1: rechts/unten). Wächst zum Beispiel die Legende, weil ein Zeichen dazukommt, wächst sie dadurch immer nach innen.
// Die echten Größen liefert der Zeichner (sheet.js) über measure(name, objekt) in mm; geschätzt wird nichts.
import { Config } from "../config.js";
import { PAPER_MM, uiFor } from "./layout.js";

/** Zeichenreihenfolge, unten nach oben. */
export const OBJECTS = ["map", "index", "source", "legend", "scale", "north", "qr", "note", "title"];
/** Objekte, die sich ausblenden lassen. Karte und Quellenangabe (Lizenzpflicht) gehören immer dazu. */
export const OPTIONAL = ["title", "legend", "index", "scale", "north", "qr", "note"];
export const TEMPLATES = ["klassisch", "rechts", "links", "unten", "voll"];
export const MAP_STYLES = ["ofm", "plan"];
/** Schilder auf der Karte, die sich ausblenden lassen, mit ihrem Kürzel im Link. */
export const LIMIT_CODE = { height: "hoehen", weight: "gewichte" };
export const DPI = [150, 200, 300];
export const isBox = (name) => name === "map" || name === "index";

export const MIN_SCALE = 1000;
export const MAX_SCALE = Config.ortsplan.maxScale;
export const SIZE_MIN = 0.5, SIZE_MAX = 3;
const MIN_MAP_MM = 40, MIN_INDEX_MM = 25;
/** Platz für die Buchstaben und Zahlen der Planquadrate neben dem Kartenfeld (Einheiten von ui). */
export const GRID_MARGIN = 6;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;

export function createDesign(over = {}) {
  return {
    paper: "a3l", scale: 4000, lat: 49.45, lon: 11.08,
    title: "", place: "", note: "",
    template: "klassisch", mapStyle: "ofm", limits: Object.keys(LIMIT_CODE), custom: false,
    lsym: true, lroad: true, dpi: 200,
    show: { title: true, legend: true, index: true, scale: true, north: true, qr: true, note: false },
    o: {},
    ...over,
  };
}

export const paperOf = (design) => PAPER_MM[design.paper] || PAPER_MM.a3l;

/** Glatter Maßstab: Hunderterschritte bis 1:10.000, darüber Fünfhunderter. */
export function prettyScale(scale) {
  const s = clamp(scale, MIN_SCALE, MAX_SCALE);
  const step = s < 10000 ? 100 : 500;
  return clamp(Math.round(s / step) * step, MIN_SCALE, MAX_SCALE);
}

export function isVisible(design, name) {
  if (name === "map" || name === "source") return true;
  if (name === "index" && design.o.index?.page2) return false; // steht auf eigenen Seiten
  if (name === "note" && !design.note.trim()) return false;
  return !!design.show[name];
}

/** Rechteck eines Objekts in mm (oder null, wenn es nicht auf dem Blatt steht); es liegt immer ganz auf dem Papier. */
export function rectOf(design, name, measure) {
  const o = design.o[name];
  if (!o || !isVisible(design, name)) return null;
  const [W, H] = paperOf(design);
  let r;
  if (isBox(name)) r = { x: o.x * W, y: o.y * H, w: o.w * W, h: o.h * H };
  else {
    const m = measure(name, o);
    if (!m) return null;
    r = { x: o.x * W - (o.ax ? m.w : 0), y: o.y * H - (o.ay ? m.h : 0), w: m.w, h: m.h };
  }
  return { ...r, x: clamp(r.x, 0, Math.max(0, W - r.w)), y: clamp(r.y, 0, Math.max(0, H - r.h)) };
}

/** Alle sichtbaren Objekte mit ihren Rechtecken. */
export function rectsOf(design, measure) {
  const out = {};
  for (const name of OBJECTS) { const r = rectOf(design, name, measure); if (r) out[name] = r; }
  return out;
}

/** Lage aus einem Rechteck in mm: Kästen als x, y, w, h, sonst die Ecke, die dem Papierrand am nächsten liegt. */
export function positionFromRect([W, H], name, r) {
  if (isBox(name)) return { x: r.x / W, y: r.y / H, w: r.w / W, h: r.h / H };
  const ax = r.x + r.w / 2 > W / 2 ? 1 : 0, ay = r.y + r.h / 2 > H / 2 ? 1 : 0;
  return { x: (r.x + ax * r.w) / W, y: (r.y + ay * r.h) / H, ax, ay };
}

/** Objekt an eine neue Stelle legen; Größe, Untergrund und Spalten bleiben. */
export function moveObject(design, name, rect) {
  const [W, H] = paperOf(design);
  const m = name === "map" ? GRID_MARGIN * uiFor(W, H) : 0; // neben der Karte stehen die Planquadrat-Buchstaben
  const w = Math.min(rect.w, W - 2 * m), h = Math.min(rect.h, H - 2 * m);
  const r = { x: clamp(rect.x, m, W - m - w), y: clamp(rect.y, m, H - m - h), w, h };
  design.o[name] = { ...design.o[name], ...positionFromRect([W, H], name, r) };
  design.custom = true;
}

/** Kasten (Karte, Verzeichnis) an einer Kante oder Ecke ziehen; die Gegenseite bleibt stehen. handle: "n", "se" … */
export function resizeBox(design, name, start, handle, dx, dy) {
  const [W, H] = paperOf(design);
  const m = name === "map" ? GRID_MARGIN * uiFor(W, H) : 0, min = name === "map" ? MIN_MAP_MM : MIN_INDEX_MM;
  let l = start.x, t = start.y, r = start.x + start.w, b = start.y + start.h;
  if (handle.includes("w")) l = clamp(l + dx, m, r - min);
  if (handle.includes("e")) r = clamp(r + dx, l + min, W - m);
  if (handle.includes("n")) t = clamp(t + dy, m, b - min);
  if (handle.includes("s")) b = clamp(b + dy, t + min, H - m);
  const rect = { x: l, y: t, w: r - l, h: b - t };
  design.o[name] = { ...design.o[name], ...positionFromRect([W, H], name, rect) };
  design.custom = true;
  return rect;
}

/** Objekt an einer Ecke größer oder kleiner ziehen: die gegenüberliegende Ecke bleibt stehen, das Seitenverhältnis auch. */
export function scaleObject(design, name, start, handle, dx, dy, startS = 1) {
  const [W, H] = paperOf(design);
  const gx = handle.includes("w") ? -dx : dx, gy = handle.includes("n") ? -dy : dy;
  const factor = Math.max((start.w + gx) / start.w, (start.h + gy) / start.h);
  const ax = handle.includes("w") ? 1 : 0, ay = handle.includes("n") ? 1 : 0;
  design.o[name] = {
    ...design.o[name],
    s: round(clamp(startS * factor, SIZE_MIN, SIZE_MAX), 2),
    x: (start.x + ax * start.w) / W, y: (start.y + ay * start.h) / H, ax, ay,
  };
  design.custom = true;
}

// ---- Vorlagen ----

/**
 * Legt alle Objekte nach einer Vorlage aus. measure(name, {s, c}) liefert die echte Größe in mm.
 * Das Kartenfeld hängt nur von Papier, Vorlage und Verzeichnis ab, nie von gemessenen Größen: sonst änderte jede neue Legendenzeile den Ausschnitt.
 */
export function applyTemplate(design, measure) {
  const [W, H] = paperOf(design);
  const u = uiFor(W, H), landscape = W >= H;
  const tpl = TEMPLATES.includes(design.template) ? design.template : "klassisch";
  const o = {};
  const keep = (name) => { // Größe und Untergrund, die jemand schon gewählt hat, bleiben beim Vorlagenwechsel
    const p = design.o[name] || {};
    return { s: p.s ?? 1, ...(p.clear ? { clear: true } : {}) };
  };
  const place = (name, x, y, ax = 0, ay = 0, extra = {}) => { o[name] = { ...keep(name), ...extra, x: x / W, y: y / H, ax, ay }; };
  const box = (name, r) => { o[name] = { ...(name === "index" ? { ...pickIndex(design.o.index) } : {}), x: r.x / W, y: r.y / H, w: r.w / W, h: r.h / H }; };
  const size = (name, extra = {}) => measure(name, { ...keep(name), ...extra }) || { w: 0, h: 0 };
  const has = (name) => (name === "note" ? design.show.note && !!design.note.trim() : name === "source" || !!design.show[name]);
  const wantIndex = !!design.show.index && !design.o.index?.page2User;

  const M = 14 * u, top = 27 * u, bottom = 14 * u, gap = 5 * u, inset = 4 * u;
  const sideW = clamp(0.24 * W, 62, 92 * u);
  const stripH = clamp((landscape ? 0.26 : 0.32) * H, 62 * u, 0.42 * H);
  let map;

  if (tpl === "voll") {
    map = { x: 8 * u, y: 8 * u, w: W - 16 * u, h: H - 21 * u };
  } else if (tpl === "rechts") {
    map = { x: M, y: top, w: W - M - 7 * u - sideW - 7 * u, h: H - top - bottom };
  } else if (tpl === "links") {
    map = { x: 7 * u + sideW + 9 * u, y: top, w: W - 16 * u - sideW - M, h: H - top - bottom };
  } else if (tpl === "unten") {
    map = { x: M, y: top, w: W - 2 * M, h: H - top - stripH - 19 * u };
  } else if (!wantIndex) {
    map = { x: M, y: top, w: W - 2 * M, h: H - top - bottom };
  } else {
    map = landscape
      ? { x: M, y: top, w: W - M - 7 * u - sideW - 7 * u, h: H - top - bottom }
      : { x: M, y: top, w: W - 2 * M, h: H - top - stripH - 19 * u };
  }
  box("map", map);
  const right = map.x + map.w, low = map.y + map.h;

  // Titel und Quellenangabe: bündig mit der Karte (der Innenabstand der Kästen wird abgezogen)
  if (tpl === "voll") place("title", map.x + inset, map.y + inset);
  else place("title", tpl === "links" ? 7 * u : map.x, 5 * u);
  place("source", map.x - 2 * u, low + 4.6 * u);

  /** Legende, die in w × h passt: erst eine Spalte, dann kleiner, dann mehr Spalten. Sonst die niedrigste, die in die Breite passt, notfalls die schmalste. */
  const legendFor = (maxW, maxH) => {
    let best = null, narrowest = null;
    for (const c of [1, 2, 3, 4]) {
      for (const s of [1, 0.9, 0.8, 0.7]) {
        const m = measure("legend", { s, c });
        if (!m) return null;
        if (m.w <= maxW && m.h <= maxH) return { s, c, ...m };
        if (m.w <= maxW && (!best || m.h < best.h)) best = { s, c, ...m };
        if (!narrowest || m.w < narrowest.w) narrowest = { s, c, ...m };
      }
    }
    return best || narrowest;
  };

  if (tpl === "klassisch" || tpl === "voll") {
    const sc = size("scale"), no = size("north"), ti = size("title"), qr = size("qr");
    place("scale", right - inset, low - inset, 1, 1);
    place("qr", map.x + inset, low - inset, 0, 1);
    const northX = has("scale") ? right - inset - sc.w - 2 * u : right - inset;
    place("north", northX, low - inset, 1, 1);
    const lowest = Math.max(has("scale") ? sc.h : 0, has("north") ? no.h : 0);
    const lg = legendFor(map.w * 0.6 - (tpl === "voll" ? Math.max(0, ti.w - map.w * 0.4) : 0), map.h - 2 * inset - lowest - gap);
    place("legend", right - inset, map.y + inset, 1, 0, lg ? { s: lg.s, c: lg.c } : {});
    place("note", map.x + inset + (has("qr") ? qr.w + 2 * u : 0), low - inset, 0, 1);
    if (tpl === "voll") box("index", { x: map.x + inset, y: map.y + map.h * 0.3, w: sideW, h: map.h * 0.4 });
    else if (landscape) box("index", { x: right + 7 * u, y: map.y, w: W - 7 * u - right - 7 * u, h: map.h });
    else box("index", { x: M, y: low + 13 * u, w: W - 2 * M, h: H - low - 13 * u - 7 * u });
    if (tpl === "voll") o.index.page2 = true; // die Karte füllt das Blatt: das Verzeichnis bekommt eigene Seiten
  } else if (tpl === "rechts" || tpl === "links") {
    const sx = tpl === "rechts" ? right + 5 * u : 7 * u - 2 * u, sw = sideW + 2 * u;
    let y = map.y;
    const sc = size("scale"), no = size("north"), qr = size("qr"), nt = size("note");
    const others = (has("scale") || has("north") ? Math.max(has("scale") ? sc.h : 0, has("north") ? no.h : 0) + gap : 0) + (has("qr") ? qr.h + gap : 0) + (has("note") ? nt.h + gap : 0);
    const lg = legendFor(sw, Math.max(30 * u, map.h - others - (wantIndex ? 45 * u : 0)));
    place("legend", sx, y - 1.5 * u, 0, 0, lg ? { s: lg.s, c: lg.c } : {});
    if (has("legend") && lg) y += lg.h + gap - 1.5 * u;
    place("scale", sx, y);
    place("north", sx + (has("scale") ? sc.w + 1 * u : 0), y);
    if (has("scale") || has("north")) y += Math.max(has("scale") ? sc.h : 0, has("north") ? no.h : 0) + gap;
    // Verzeichnis zwischen den Blöcken oben und QR-Code samt Text unten
    let yb = low;
    place("qr", sx + 2 * u, yb, 0, 1);
    if (has("qr")) yb -= qr.h + gap;
    place("note", sx, yb, 0, 1);
    if (has("note")) yb -= nt.h + gap;
    const free = yb - y;
    box("index", { x: sx + 2 * u, y: free >= MIN_INDEX_MM ? y : map.y, w: sideW, h: Math.max(MIN_INDEX_MM, free) });
    if (free < 30 * u) o.index.page2 = true; // zu wenig Platz: lieber lesbar auf einer eigenen Seite
  } else {
    const y = low + 13 * u, h = H - y - 7 * u;
    let x = M - 2 * u;
    const sc = size("scale"), no = size("north"), qr = size("qr"), nt = size("note");
    const colW = Math.max(has("scale") ? sc.w : 0, has("north") ? no.w : 0);
    const lg = legendFor(W - 2 * M - (colW ? colW + gap : 0) - (has("qr") ? qr.w + gap : 0), h);
    place("legend", x, y - 1.5 * u, 0, 0, lg ? { s: lg.s, c: lg.c } : {});
    if (has("legend") && lg) x += lg.w + gap;
    place("scale", x, y - 1.5 * u);
    place("north", x, y - 1.5 * u + (has("scale") ? sc.h + 2 * u : 0));
    if (colW) x += colW + gap;
    place("qr", x, y);
    place("note", x, y + (has("qr") ? qr.h + 2 * u : 0));
    const extraW = Math.max(has("qr") ? qr.w : 0, has("note") ? nt.w : 0);
    if (extraW) x += extraW + gap;
    const free = W - M - x;
    box("index", { x: Math.min(x, W - M - MIN_INDEX_MM), y, w: Math.max(MIN_INDEX_MM, free), h });
    if (free < 50 * u) o.index.page2 = true;
  }
  if (design.o.index?.page2User) o.index = { ...o.index, page2: true, page2User: true };
  design.template = tpl;
  design.o = o;
  design.custom = false;
  return design;
}
const pickIndex = (p = {}) => ({ ...(p.c ? { c: p.c } : {}), ...(p.s ? { s: p.s } : {}) });

/** Fehlt nach dem Einblenden die Lage eines Objekts, kommt sie aus der Vorlage; eigene Verschiebungen der übrigen bleiben. */
export function fillMissing(design, measure) {
  const t = applyTemplate({ ...design, show: { ...design.show }, o: {} }, measure).o;
  for (const name of OBJECTS) if (!design.o[name] && t[name]) design.o[name] = t[name];
}

// ---- Adresse: alles hinter „#“. Diesen Teil schickt der Browser nie an einen Server. ----

const CODE = { t: "title", m: "map", l: "legend", i: "index", s: "scale", n: "north", r: "qr", x: "note", q: "source" };
const num = (v) => String(round(v, 4));

export function formatObjects(o) {
  return Object.entries(CODE).filter(([, n]) => o[n]).map(([k, n]) => {
    const p = o[n];
    const parts = isBox(n) ? [p.x, p.y, p.w, p.h].map(num) : [num(p.x), num(p.y), `${p.ax ? "r" : "l"}${p.ay ? "u" : "o"}`];
    if (p.s && p.s !== 1) parts.push(`s${num(p.s)}`);
    if (p.c) parts.push(`c${p.c}`);
    if (p.w && !isBox(n)) parts.push(`w${num(p.w)}`);
    if (p.clear) parts.push("k");
    if (p.page2User) parts.push("e"); else if (p.page2) parts.push("f");
    return `${k}:${parts.join(",")}`;
  }).join(";");
}

export function parseObjects(str) {
  const out = {};
  for (const part of String(str || "").split(";")) {
    const [k, v = ""] = part.split(":");
    const name = Object.hasOwn(CODE, k) ? CODE[k] : null;
    if (!name) continue;
    const vals = v.split(","), n = isBox(name) ? 4 : 2;
    const nums = vals.slice(0, n).map((x) => (x.trim() === "" ? NaN : Number(x)));
    if (nums.length < n || nums.some((x) => !Number.isFinite(x))) continue;
    const p = { x: clamp(nums[0], 0, 1), y: clamp(nums[1], 0, 1) };
    let rest = vals.slice(n);
    if (isBox(name)) {
      p.w = clamp(nums[2], 0.04, 1); p.h = clamp(nums[3], 0.04, 1);
      p.x = Math.min(p.x, 1 - p.w); p.y = Math.min(p.y, 1 - p.h);
    } else {
      if (!/^[lr][ou]$/.test(rest[0] || "")) continue;
      p.ax = rest[0][0] === "r" ? 1 : 0; p.ay = rest[0][1] === "u" ? 1 : 0; p.s = 1;
      rest = rest.slice(1);
    }
    for (const e of rest) {
      const val = Number(e.slice(1));
      if (e === "k") p.clear = true;
      else if (e === "e" && name === "index") { p.page2 = true; p.page2User = true; }
      else if (e === "f" && name === "index") p.page2 = true;
      else if (e[0] === "s" && Number.isFinite(val) && val > 0) p.s = clamp(val, SIZE_MIN, SIZE_MAX);
      else if (e[0] === "c" && Number.isInteger(val) && val >= 1 && val <= 6) p.c = val;
      else if (e[0] === "w" && !isBox(name) && val > 0 && val <= 1) p.w = Math.max(0.08, val);
    }
    out[name] = p;
  }
  return out;
}

export function formatDesign(d) {
  const p = new URLSearchParams();
  p.set("p", d.paper); p.set("m", String(d.scale)); p.set("c", `${d.lat.toFixed(5)},${d.lon.toFixed(5)}`); p.set("v", d.template);
  if (d.place) p.set("ort", d.place);
  if (d.title) p.set("titel", d.title);
  if (d.note) p.set("text", d.note);
  const off = OPTIONAL.filter((n) => !d.show[n]);
  p.set("aus", [...off, ...(d.lsym ? [] : ["zeichen"]), ...(d.lroad ? [] : ["strassen"]), ...Object.keys(LIMIT_CODE).filter((k) => !d.limits.includes(k)).map((k) => LIMIT_CODE[k])].join(","));
  if (d.dpi !== 200) p.set("dpi", String(d.dpi));
  p.set("st", MAP_STYLES.includes(d.mapStyle) ? d.mapStyle : "ofm");
  if (d.custom) p.set("o", formatObjects(d.o));
  else if (d.o.index?.page2User || d.o.index?.c || (d.o.index?.s ?? 1) !== 1) p.set("o", formatObjects({ index: d.o.index }));
  return p.toString();
}

/** Text ohne Steuerzeichen (Zeilenumbrüche bleiben), höchstens max Zeichen. */
const text = (v, max) => [...String(v ?? "")].filter((c) => c >= " " || c === "\n").join("").slice(0, max);

/** Übernimmt gültige Werte aus Parametern in einen Entwurf; Unbrauchbares wird übergangen. Versteht auch die Links des früheren Assistenten (?paper=…&side=…). */
export function readDesign(params, base = createDesign()) {
  const d = { ...base, show: { ...base.show }, o: { ...base.o } };
  const get = (...keys) => { for (const k of keys) if (params.has(k)) return params.get(k); return null; };
  const paper = get("p", "paper");
  if (paper && Object.hasOwn(PAPER_MM, paper)) d.paper = paper;
  const scale = Number(get("m", "scale"));
  if (Number.isFinite(scale) && scale > 0) d.scale = clamp(Math.round(scale), MIN_SCALE, MAX_SCALE);
  const c = params.has("c") ? params.get("c").split(",") : [params.get("lat"), params.get("lon")];
  const [lat, lon] = c.map((x) => (x === null || x === undefined || String(x).trim() === "" ? NaN : Number(x)));
  if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 85 && Math.abs(lon) <= 180) { d.lat = lat; d.lon = lon; }
  const place = get("ort", "place"), title = get("titel", "title"), note = get("text");
  if (place !== null) d.place = text(place, 60);
  if (title !== null) d.title = text(title, 60);
  if (note !== null) d.note = text(note, 300);
  const v = params.get("v"), side = params.get("side");
  if (TEMPLATES.includes(v)) { d.template = v; d.o = {}; d.custom = false; }
  else if (side) { d.template = { right: "rechts", left: "links", bottom: "unten", top: "unten" }[side] || "klassisch"; d.o = {}; d.custom = false; }
  if (params.has("aus")) {
    const off = params.get("aus").split(",");
    for (const n of OPTIONAL) d.show[n] = !off.includes(n);
    d.lsym = !off.includes("zeichen"); d.lroad = !off.includes("strassen");
    d.limits = Object.keys(LIMIT_CODE).filter((k) => !off.includes(LIMIT_CODE[k]));
  }
  for (const [k, n] of [["index", "index"], ["qr", "qr"]]) if (params.has(k)) d.show[n] = params.get(k) !== "0";
  for (const k of ["lsym", "lroad"]) if (params.has(k)) d[k] = params.get(k) !== "0";
  const dpi = Number(params.get("dpi"));
  if (dpi) d.dpi = DPI.includes(dpi) ? dpi : dpi < 150 ? 150 : 200;
  const st = params.get("st");
  if (MAP_STYLES.includes(st)) d.mapStyle = st;
  if (params.has("o")) {
    const o = parseObjects(params.get("o"));
    if (o.map) { d.o = o; d.custom = true; } else if (o.index) d.o = { index: o.index };
  }
  return d;
}

/** Gespeicherten Entwurf prüfen: über dieselbe Prüfung wie die Adresse, damit alte oder kaputte Einträge nie durchschlagen. */
export function reviveDesign(saved) {
  return typeof saved === "string" && saved.includes("p=") ? readDesign(new URLSearchParams(saved)) : null;
}
