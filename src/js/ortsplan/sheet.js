// Zeichnet das Planblatt: Karte, Planquadrate und alle Objekte. Derselbe Zeichner malt die Vorschau im Editor und das fertige PDF,
// darum sieht beides gleich aus. Gezeichnet wird auf ein 2D-Canvas in MILLIMETERN (ctx.scale).
//  - collectSheetData(): was die Karte hergibt (Legende, Straßen), einmal je Ausschnitt
//  - createMeasure():    echte Größe eines Objekts in mm, für Vorlagen und Griffe
//  - paintSheet():       Blatt 1
//  - composePages():     fertige Seiten in Druckauflösung
import { ROAD_CLASSES, CSS_PX_PER_MM } from "./style.js";
import { loadIcons } from "./icons.js";
import { CROSSING_ICONS, LEVEL_CROSSING_ICON, LIMIT_ICON_PREFIX, rasterizeIcon, rasterizeLimitSign } from "../basemap-icons.js";
import { CROSSING_LAYERS, LIMIT_TEXT, LIMITS, limitLayerIds } from "../basemap-ways-style.js";
import { cellsOfSegment, colLabel, formatCells } from "./grid.js";
import { makeFitter, planBlock, drawColumns } from "./indexblock.js";
import { fitText } from "./fittext.js";
import { paperOf, rectsOf } from "./design.js";
import { uiFor } from "./layout.js";
import { OSM_NOTICE, SRC_SIZE, SRC_STEP, SRC_FOOT_SIZE, attributionStrip } from "./attribution.js";
import { encodeQrMatrix, openFireMapUrl, QR_CODE_MM, QR_CAPTION_TOP, QR_CAPTION_URL } from "./qr.js";
import { rasterSize } from "./raster-size.js";

// Schriften der Website (selbst gehostet, siehe ortsplan.css); Noto Sans und Arial springen für fehlende Zeichen ein
const FONT = "'Barlow', 'Noto Sans', Arial, sans-serif";
const FONT_DISPLAY = "'Barlow Condensed', 'Arial Narrow', Arial, sans-serif";
const INK = "#0f1b2a", INK_2 = "#3d4a59", SIGNAL = "#c8102e";
export const DEFAULT_TITLE = "Orts- und Hydrantenplan";

const NICE_CELLS_M = [100, 200, 250, 500, 1000, 2000, 5000];
const NICE_BAR_M = [20, 50, 100, 200, 250, 500, 1000, 2000, 5000];

function nearest(list, target, scale) {
  let best = list[0], bd = Infinity;
  for (const v of list) {
    const d = Math.abs((v / scale) * 1000 - target);
    if (d < bd) { bd = d; best = v; }
  }
  return best;
}
export const chooseCellM = (scale) => nearest(NICE_CELLS_M, 35, scale);

/** Lädt die Schriften, bevor etwas gemessen oder gezeichnet wird (ein Canvas wartet nicht von selbst darauf). */
export async function loadSheetFonts() {
  const sample = "Straße ÄÖÜ äöü ő ł 1:4.000";
  await Promise.all(["400 10px Barlow", "600 10px Barlow", "600 10px 'Barlow Condensed'", "700 10px 'Barlow Condensed'"].map((f) => document.fonts.load(f, sample)));
}

/** Planquadrat-Zuordnung aller benannten Strassen im Kartenausschnitt (Pixel -> mm -> Zelle). */
export function streetIndex(map, frame, cellMm) {
  const cols = Math.ceil(frame.w / cellMm), rows = Math.ceil(frame.h / cellMm);
  const byName = new Map();
  const roads = map.querySourceFeatures("p", { sourceLayer: "roads" });
  for (const f of roads) {
    const p = f.properties || {};
    if (!p.name || !["highway", "major_road", "minor_road"].includes(p.kind) || p.is_tunnel === true) continue;
    const lines = f.geometry.type === "LineString" ? [f.geometry.coordinates] : f.geometry.type === "MultiLineString" ? f.geometry.coordinates : [];
    for (const line of lines) {
      // Alle Eckpunkte in mm im Kartenfenster; jede Teilstrecke wird auf den Rahmen geschnitten und Zelle fuer Zelle verfolgt.
      const mm = line.map(([lng, lat]) => {
        const pt = map.project([lng, lat]);
        return [pt.x / CSS_PX_PER_MM, pt.y / CSS_PX_PER_MM];
      });
      for (let i = 1; i < mm.length; i++) {
        for (const [c, r] of cellsOfSegment(mm[i - 1][0], mm[i - 1][1], mm[i][0], mm[i][1], cellMm, frame.w, frame.h)) {
          let set = byName.get(p.name);
          if (!set) byName.set(p.name, (set = new Set()));
          set.add(c * 1000 + r);
        }
      }
    }
  }
  const entries = [...byName.entries()].map(([name, set]) => ({
    name,
    cells: formatCells([...set].map((k) => [Math.floor(k / 1000), k % 1000])),
  }));
  entries.sort((a, b) => a.name.localeCompare(b.name, "de"));
  return { entries, cols, rows };
}

function iconToCanvas(data) {
  const c = document.createElement("canvas");
  c.width = data.width; c.height = data.height;
  c.getContext("2d").putImageData(data, 0, 0);
  return c;
}

const LEGEND = [
  { icon: "station", text: "Feuerwache / Feuerwehrhaus" },
  { icon: "underground", text: "Unterflurhydrant (U)" },
  { icon: "pillar", text: "Überflurhydrant (O)" },
  { icon: "wall", text: "Wandhydrant" },
  { icon: "wsh", text: "Schachthydrant WSH (W)" },
  { icon: "pipe", text: "Hydrant Typ Rohr (I)" },
  { icon: "dry_barrel", text: "Hydrant Typ Trockensäule (Ø)" },
  { icon: "plain", text: "Hydrant, Typ unbekannt" },
  { icon: "water_tank", text: "Löschwasserbehälter" },
  { icon: "closed_water_tank", text: "Löschwasserbehälter, abgedeckt" },
  { icon: "open_water", text: "Offenes Löschwasser (Teich, Becken)" },
  { icon: "suction_point", text: "Saugstelle" },
  { icon: "groundwater_pipe", text: "Rohrhydrant, Grundwasser (I)" },
  { icon: "defibrillator", text: "Defibrillator (AED)" },
  { icon: "badge-2", text: "Objekte innerhalb 5 m (Zahl = Anzahl)" },
];

// Beispielzahlen in der Form der Schilder; ohne sign steht der kleine Text, den die Karte neben die Fahrbahn schreibt
const LIMIT_LEGEND = [
  { id: "height", sign: "height:3,5 m", text: "Durchfahrtshöhe" },
  { id: "low", sign: "height:? m", text: "Niedriger als üblich, Höhe unbekannt" },
  { id: "bridge", sign: "weight:16 t", text: "Gewichtsgrenze einer Brücke" },
  { id: "road", text: "Gewichtsgrenze einer Straße" },
];
const LIMIT_MM_PER_PX = 0.155;

const CROSSING_LEGEND = [
  { icon: CROSSING_ICONS.full.id, text: "Bahnübergang: Vollschranke" },
  { icon: CROSSING_ICONS.double_half.id, text: "Bahnübergang: doppelte Halbschranke" },
  { icon: CROSSING_ICONS.half.id, text: "Bahnübergang: Halbschranke" },
  { icon: CROSSING_ICONS.gate.id, text: "Bahnübergang: Tor" },
  { icon: CROSSING_ICONS.yes.id, text: "Bahnübergang: Schranke, Art unbekannt" },
  { icon: LEVEL_CROSSING_ICON.id, text: "Bahnübergang ohne Schranke" },
  { icon: CROSSING_ICONS.light.id, text: "Bahnübergang ohne Schranke, mit Lichtzeichen" },
  { icon: CROSSING_ICONS.unknown.id, text: "Bahnübergang, Schranke nicht bekannt" },
];

/** Legende der Bahnübergänge auf der Karte. Steht irgendwo das Kreuz der Grundkarte, sagt das Kreuz nichts über Schranken. */
export function crossingLegend(map) {
  const layers = CROSSING_LAYERS.filter((id) => map.getLayer(id));
  if (!layers.length) return [];
  const drawn = map.queryRenderedFeatures({ layers });
  const used = new Set(drawn.map((f) => String(f.layer.layout["icon-image"])));
  const plain = drawn.some((f) => f.layer.id === "level-crossings");
  return CROSSING_LEGEND.filter((l) => used.has(l.icon)).map((l) => (plain && l.icon === LEVEL_CROSSING_ICON.id ? { ...l, text: "Bahnübergang" } : l));
}

/** Welche Arten von Grenzen die Karte gerade zeigt. */
function shownLimits(map) {
  const layers = LIMITS.flatMap((limit) => limitLayerIds(limit, true)).filter((id) => map.getLayer(id));
  if (!layers.length) return new Set();
  return new Set(map.queryRenderedFeatures({ layers }).map(({ layer, properties }) => {
    if (layer.id.endsWith("weight-road")) return "road";
    if (limitLayerIds("weight", true).includes(layer.id)) return "bridge";
    return properties.height === undefined ? "low" : "height";
  }));
}

/**
 * Liest aus der gezeichneten Karte, was auf dem Blatt stehen soll. frame = Kartenfeld in mm.
 * In die Legende kommt nur, was im Ausschnitt wirklich vorkommt.
 */
export async function collectSheetData(map, { scale, frame, lsym = true, lroad = true, meta = {} }) {
  const has = (id) => !!map.getLayer(id) && map.queryRenderedFeatures({ layers: [id] }).length > 0;
  const used = new Set();
  if (map.getLayer("fire-icons")) {
    for (const f of map.queryRenderedFeatures({ layers: ["fire-icons"] })) used.add(f.properties.icon.startsWith("badge-") ? "badge-2" : f.properties.icon);
  }
  const symbols = lsym ? LEGEND.filter((l) => used.has(l.icon)) : [];
  if (lsym && has("oneway-arrows")) symbols.push({ icon: "oneway", text: "Einbahnstraße (Pfeil = erlaubte Fahrtrichtung)" });
  const limitsUsed = lsym ? shownLimits(map) : new Set();
  const limits = await Promise.all(LIMIT_LEGEND.filter((l) => limitsUsed.has(l.id)).map(async (l) => {
    const icon = l.sign && await rasterizeLimitSign(LIMIT_ICON_PREFIX + l.sign);
    return { ...l, image: icon && iconToCanvas(icon.data), mm: icon && LIMIT_MM_PER_PX / icon.pixelRatio };
  }));
  const crossings = lsym ? await Promise.all(crossingLegend(map).map(async (l) => ({ ...l, image: iconToCanvas((await rasterizeIcon(l.icon)).data) }))) : [];
  const roads = lroad ? [...ROAD_CLASSES].reverse().filter((c) => has(`road-fill-${c.id}`) || has(`bridge-fill-${c.id}`)) : [];
  const images = await loadIcons(symbols.map((l) => l.icon));
  const cellM = chooseCellM(scale);
  return {
    scale, cellM, meta,
    symbols, limits, crossings, roads, boundary: lroad && has("boundaries"),
    icons: new Map([...images].map(([id, img]) => [id, iconToCanvas(img)])),
    entries: streetIndex(map, frame, (cellM / scale) * 1000).entries,
  };
}

/** Leerer Datensatz: damit steht das Blatt schon, bevor die Karte geladen ist. */
export const emptyData = (scale) => ({ scale, cellM: chooseCellM(scale), meta: {}, symbols: [], limits: [], crossings: [], roads: [], boundary: false, icons: new Map(), entries: [] });

/** Breite des Maßstabsblocks in virtuellen mm. */
const SCALE_W = 34;

// ---- Zeichner für die einzelnen Objekte ----
// Jeder Zeichner malt ab (0, 0) in „virtuellen mm“ (A3 = 1) und gibt seine Größe zurück. Papiergröße (ui) und Größenfaktor (s) stecken in ctx.scale.

const PAD = { legend: [3, 2.6], scale: [3, 2.2], north: [1.6, 1.6], source: [2, 1.4], note: [3, 2.4], title: [0, 0], qr: [0, 0] };

function pen(g, halo = false) {
  const font = (size, { weight = 400, display = false } = {}) => { g.font = `${weight} ${size}px ${display ? FONT_DISPLAY : FONT}`; };
  return {
    g,
    width(s, size, style) { font(size, style); return g.measureText(s).width; },
    text(s, x, y, size, { align = "left", color = INK, ...style } = {}) {
      font(size, style); g.textAlign = align;
      if (halo) { g.save(); g.strokeStyle = "rgba(255,255,255,0.92)"; g.lineWidth = size * 0.3; g.lineJoin = "round"; g.strokeText(s, x, y); g.restore(); }
      g.fillStyle = color; g.fillText(s, x, y);
    },
    wrap(str, size, maxW) {
      font(size);
      const out = []; let cur = "";
      for (const w of str.split(" ")) {
        const t = cur ? `${cur} ${w}` : w;
        if (cur && g.measureText(t).width > maxW) { out.push(cur); cur = w; } else cur = t;
      }
      out.push(cur);
      return out;
    },
  };
}

const PAINT = {
  title(p, { design, vw }) {
    const maxW = Math.max(40, vw - 10);
    const fit = (t, size, minSize, weight) => fitText({ text: t, size, minSize, maxW, measure: (s, z) => p.width(s, z, { weight, display: true }) });
    const head = fit(design.title || DEFAULT_TITLE, 6.4, 3.4, 600), name = fit(design.place, 11, 4.5, 700);
    const h = name.text ? 17.6 : 7;
    p.text(head.text, 0, 5.2, head.size, { weight: 600, display: true, color: INK_2 });
    if (name.text) p.text(name.text, 0, 16.2, name.size, { weight: 700, display: true });
    return { w: Math.max(p.width(head.text, head.size, { weight: 600, display: true }), name.text ? p.width(name.text, name.size, { weight: 700, display: true }) : 0), h };
  },

  legend(p, { data, o }) {
    const { g } = p, ROW = 5.4, SIZE = 2.6, TX = 6.4;
    const rows = data.symbols.map((l) => ({ h: ROW, label: l.text, draw: (x, y) => { const c = data.icons.get(l.icon); if (c) g.drawImage(c, x, y - 4.1, 4.4, 4.4); } }));
    for (const l of data.limits) rows.push({ h: ROW, label: l.text, draw: (x, y) => {
      if (l.image) g.drawImage(l.image, x, y - 1.9 - (l.image.height * l.mm) / 2, l.image.width * l.mm, l.image.height * l.mm);
      else p.text("max. 16 t", x, y - 1.3, 1.45, { color: LIMIT_TEXT.day.color });
    } });
    for (const l of data.crossings) rows.push({ h: ROW, label: l.text, draw: (x, y) => g.drawImage(l.image, x + 0.2, y - 3.9, 4, 4) });
    if (data.boundary) rows.push({ h: ROW, label: "Gemeindegrenze", draw: (x, y) => {
      g.save(); g.strokeStyle = "rgba(51,51,51,0.8)"; g.lineWidth = 0.35; g.setLineDash([1.6, 1.1]);
      g.beginPath(); g.moveTo(x, y - 1.9); g.lineTo(x + 4.4, y - 1.9); g.stroke(); g.restore();
    } });
    for (const c of data.roads) rows.push({ h: ROW * 0.9, label: c.label, draw: (x, y) => {
      const w = Math.min(3.4, Math.max((c.realM / data.scale) * 1000, c.minMm));
      g.lineCap = "butt";
      for (const [color, lw] of [[c.casing, w + 0.44], [c.fill, w]]) { g.strokeStyle = color; g.lineWidth = lw; g.beginPath(); g.moveTo(x, y - 1.9); g.lineTo(x + 4.4, y - 1.9); g.stroke(); }
    } });
    if (!rows.length) return null;
    p.text("Legende", 0, 3.2, 4.2, { weight: 700, display: true });
    // Spalten gleich hoch füllen
    const n = Math.min(rows.length, o.c || 1), top = 4.6, total = rows.reduce((a, r) => a + r.h, 0);
    let x = 0, y = top, colW = 0, col = 0, h = 0;
    for (const r of rows) {
      if (col < n - 1 && y > top && y - top + r.h / 2 > total / n) { x += colW + 5; col++; y = top; colW = 0; }
      y += r.h; h = Math.max(h, y);
      r.draw(x, y);
      p.text(r.label, x + TX, y - 0.9, SIZE);
      colW = Math.max(colW, TX + p.width(r.label, SIZE));
    }
    return { w: x + colW, h };
  },

  scale(p, { data, k }) {
    const { g } = p;
    // Die Leiste muss auf dem Papier stimmen: ihre Länge hängt vom Maßstab ab, nicht vom Größenfaktor k (= ui · s)
    // und die Karte darunter ist immer gleich breit, damit beim Zoomen nichts an Nachbarn stößt.
    const barM = [...NICE_BAR_M].reverse().find((m) => (m / data.scale) * 1000 <= SCALE_W * k) ?? NICE_BAR_M[0], bar = (barM / data.scale) * 1000 / k;
    p.text(`Maßstab 1 : ${data.scale.toLocaleString("de-DE")}`, 0, 3.2, 4.2, { weight: 700, display: true });
    g.fillStyle = INK; g.fillRect(0, 5.6, bar / 2, 1.5);
    g.fillStyle = "#fff"; g.fillRect(bar / 2, 5.6, bar / 2, 1.5);
    g.strokeStyle = INK; g.lineWidth = 0.25; g.strokeRect(0, 5.6, bar, 1.5);
    const unit = (m) => (m >= 1000 ? `${(m / 1000).toLocaleString("de-DE")} km` : `${m} m`);
    const end = unit(barM), half = unit(barM / 2);
    p.text("0", 0, 9.9, 2.3);
    if (bar > 22) p.text(half, bar / 2, 9.9, 2.3, { align: "center" });
    p.text(end, bar, 9.9, 2.3, { align: "right" });
    const cell = `Planquadrat ${unit(data.cellM)} × ${unit(data.cellM)}`;
    p.text(cell, 0, 13.4, 2.3, { color: INK_2 });
    return { w: Math.max(SCALE_W, bar, p.width(cell, 2.3), p.width(`Maßstab 1 : ${data.scale.toLocaleString("de-DE")}`, 4.2, { weight: 700, display: true })), h: 14 };
  },

  north(p) {
    const { g } = p, cx = 4, tip = 4.2, base = 15;
    p.text("N", cx, 3.2, 4.2, { weight: 700, display: true, align: "center" });
    const half = (dx, fill) => { g.fillStyle = fill; g.beginPath(); g.moveTo(cx, tip); g.lineTo(cx + dx, base); g.lineTo(cx, base - 2.2); g.closePath(); g.fill(); g.strokeStyle = INK; g.lineWidth = 0.3; g.lineJoin = "round"; g.stroke(); };
    half(3.4, INK); half(-3.4, "#fff");
    return { w: 8, h: 15.2 };
  },

  qr(p, { design }) {
    const { g } = p, m = encodeQrMatrix(qrUrlOf(design)), w = 27, h = 31, x0 = (w - QR_CODE_MM) / 2, y0 = 2.4, mod = QR_CODE_MM / m.size;
    g.fillStyle = "#fff"; g.strokeStyle = "rgba(15,27,42,0.28)"; g.lineWidth = 0.2;
    g.beginPath(); g.roundRect(0, 0, w, h, 1.4); g.fill(); g.stroke();
    g.fillStyle = "#000";
    // Zusammenhängende Felder einer Zeile als ein Rechteck: keine hellen Haarlinien zwischen den Modulen
    m.data.forEach((row, r) => {
      for (let c = 0; c < m.size; c++) {
        if (!row[c]) continue;
        const from = c;
        while (c + 1 < m.size && row[c + 1]) c++;
        g.fillRect(x0 + from * mod, y0 + r * mod, (c - from + 1) * mod, mod + 0.01);
      }
    });
    p.text(QR_CAPTION_TOP, w / 2, 25.6, 2.35, { weight: 600, align: "center" });
    p.text(QR_CAPTION_URL, w / 2, 28.8, 2.3, { align: "center", color: SIGNAL, weight: 600 });
    return { w, h };
  },

  note(p, { design }) {
    const lines = design.note.trim().split("\n").slice(0, 12);
    let w = 0;
    lines.forEach((l, i) => { p.text(l, 0, 3 + i * 4.6, 3.4, { weight: i === 0 && lines.length > 1 ? 600 : 400 }); w = Math.max(w, p.width(l, 3.4, { weight: i === 0 && lines.length > 1 ? 600 : 400 })); });
    return { w, h: 3.8 + (lines.length - 1) * 4.6 };
  },

  source(p, { data, o, vw, mapW }) {
    const full = attributionStrip(data.meta?.osm_data_until, data.meta?.basemap_until);
    const maxW = o.w ? Math.max(30, o.w * vw - 2 * PAD.source[0]) : Math.max(62, Math.min(mapW, vw) - 4);
    const lines = p.wrap(full, SRC_SIZE, maxW);
    lines.forEach((l, i) => p.text(l, 0, 1.8 + i * SRC_STEP, SRC_SIZE, { color: INK_2 }));
    return { w: Math.max(...lines.map((l) => p.width(l, SRC_SIZE))), h: 2.2 + (lines.length - 1) * SRC_STEP };
  },
};

/** Link hinter dem QR-Code: die Mitte und Breite des gedruckten Ausschnitts. */
export function qrUrlOf(design) {
  const [W] = paperOf(design), mapW = (design.o.map?.w ?? 0.7) * W;
  return openFireMapUrl({ lat: design.lat, lon: design.lon, widthM: (mapW * design.scale) / 1000 });
}

/** Malt ein Objekt ab der linken oberen Ecke (x, y in mm) und gibt seine Größe in mm zurück. */
function paintObject(g, name, o, { design, data }, { x = 0, y = 0, onMap = false } = {}) {
  const [W, H] = paperOf(design), k = uiFor(W, H) * (o.s || 1), [px, py] = PAD[name];
  g.save();
  g.translate(x, y); g.scale(k, k);
  g.textBaseline = "alphabetic";
  g.translate(px, py);
  const size = PAINT[name](pen(g, onMap && !!o.clear), { design, data, o, k, vw: W / k, mapW: ((design.o.map?.w ?? 1) * W) / k });
  g.restore();
  return size && { w: (size.w + 2 * px) * k, h: (size.h + 2 * py) * k };
}

/** Größe eines Objekts in mm, gemessen am echten Zeichner (auf einer Wegwerf-Fläche) und gemerkt, bis sich ein Text oder die Daten ändern. */
export function createMeasure(design, data) {
  const g = document.createElement("canvas").getContext("2d");
  const cache = new Map();
  return (name, o) => {
    const [W] = paperOf(design);
    const key = [name, o.s || 1, o.c || 1, o.w || 0, design.paper, name === "title" ? `${design.title}|${design.place}` : name === "note" ? design.note : name === "source" ? design.o.map?.w : W].join("~");
    if (!cache.has(key)) cache.set(key, paintObject(g, name, o, { design, data }));
    return cache.get(key);
  };
}

const overlaps = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/** Helle Karte unter einem Objekt, das auf dem Kartenbild liegt. */
function paintCard(g, r, u) {
  g.save();
  g.fillStyle = "rgba(255,255,255,0.95)"; g.strokeStyle = "rgba(15,27,42,0.32)"; g.lineWidth = 0.2 * u;
  g.beginPath(); g.roundRect(r.x, r.y, r.w, r.h, 1.4 * u); g.fill(); g.stroke();
  g.restore();
}

function paintGrid(g, frame, cellMm, u) {
  const cols = Math.ceil(frame.w / cellMm), rows = Math.ceil(frame.h / cellMm), p = pen(g);
  g.save();
  g.beginPath(); g.rect(frame.x, frame.y, frame.w, frame.h); g.clip();
  g.strokeStyle = "rgba(60,60,60,0.5)"; g.lineWidth = 0.13 * Math.sqrt(u);
  g.beginPath();
  for (let i = 1; i < cols; i++) { g.moveTo(frame.x + i * cellMm, frame.y); g.lineTo(frame.x + i * cellMm, frame.y + frame.h); }
  for (let j = 1; j < rows; j++) { g.moveTo(frame.x, frame.y + j * cellMm); g.lineTo(frame.x + frame.w, frame.y + j * cellMm); }
  g.stroke();
  g.restore();
  g.strokeStyle = INK; g.lineWidth = 0.4 * Math.sqrt(u); g.strokeRect(frame.x, frame.y, frame.w, frame.h);
  const fs = 3 * u, st = { weight: 600, align: "center" };
  for (let i = 0; i < cols; i++) {
    const rest = Math.min(cellMm, frame.w - i * cellMm);
    if (rest < fs) continue; // schmaler Rest am Rand: kein Platz für einen eigenen Buchstaben
    const cx = frame.x + i * cellMm + rest / 2;
    p.text(colLabel(i), cx, frame.y - 1.4 * u, fs, st);
    p.text(colLabel(i), cx, frame.y + frame.h + fs * 0.72 + 1.4 * u, fs, st);
  }
  for (let j = 0; j < rows; j++) {
    const rest = Math.min(cellMm, frame.h - j * cellMm);
    if (rest < fs) continue;
    const cy = frame.y + j * cellMm + rest / 2 + fs * 0.36;
    p.text(String(j + 1), frame.x - 2.8 * u, cy, fs, st);
    p.text(String(j + 1), frame.x + frame.w + 2.8 * u, cy, fs, st);
  }
}

// ---- Straßenverzeichnis ----

const NEXT_TOP = 26; // Beginn der Spalten auf einer eigenen Seite

/** Plant Schriftgröße, Spalten und Folgeseiten des Verzeichnisses. box in mm oder null (alles auf eigenen Seiten). */
export function planIndex({ design, data, box }) {
  const [W, H] = paperOf(design), u = uiFor(W, H), total = data.entries.length, o = design.o.index || {};
  const key = [design.paper, box?.w, box?.h, o.s || 0, o.c || 0].join("~");
  if (data.indexPlan?.key === key) return data.indexPlan;
  const g = document.createElement("canvas").getContext("2d"), p = pen(g);
  const attempt = (f, withBox) => {
    const fs = 2.4 * f, lineH = 3.15 * f;
    const fitW = makeFitter({ entries: data.entries, measure: (s) => p.width(s, fs), lineH });
    const head = 6.2;
    const plan = planBlock({
      total, fitW, lineH, cols: o.c || 0,
      box: withBox ? { w: box.w / u, h: box.h / u - head - 1 } : null,
      cont: { w: W / u - 24, h: H / u - 13 - NEXT_TOP },
      minColW: 16 * fs, idealColW: 26 * fs, maxColW: 38 * fs,
    });
    return { plan, fs, lineH, fitW, head, f };
  };
  let res;
  if (!total) res = { plan: { first: null, rest: null, placedFirst: 0 } };
  else if (!box) {
    // Eigene Seite: so groß wie möglich, solange alles auf eine Seite passt
    for (const f of o.s && o.s !== 1 ? [o.s] : [2.2, 1.9, 1.6, 1.4, 1.2]) { res = attempt(f, false); if ((res.plan.rest?.pages.length || 0) <= 1) break; }
  }
  else {
    // Ohne eigene Schriftgröße wird die Schrift so groß, wie alles noch in den Kasten passt
    for (const f of o.s && o.s !== 1 ? [o.s] : [1.5, 1.3, 1.15, 1, 0.9]) { res = attempt(f, true); if (!res.plan.rest) break; }
    if (res.plan.rest && !(o.s && o.s !== 1)) res = attempt(1, true);
  }
  data.indexPlan = { ...res, key, total, onSheet: res.plan.placedFirst, extraPages: res.plan.rest?.pages.length || 0 };
  return data.indexPlan;
}

function paintColumns(p, plan, part, columns, x0, y0) {
  drawColumns({ gc: p.g, fitW: plan.fitW, columns, colW: part.colW, gap: part.gap, x0, y0, fsI: plan.fs, isz: plan.f, lineH: plan.lineH, font: FONT,
    tf: (s, x, y, size, st = {}) => p.text(s, x, y, size, { color: INK, ...st }) });
}

function paintIndex(g, { design, data }, r, frame) {
  const u = uiFor(...paperOf(design)), plan = planIndex({ design, data, box: r }), first = plan.plan.first;
  const onMap = overlaps(r, frame), clear = !!design.o.index.clear;
  const title = plan.total ? `Straßenverzeichnis` : "Straßenverzeichnis: keine Straßen im Ausschnitt";
  if (onMap && !clear) paintCard(g, { x: r.x - 2.5 * u, y: r.y - 2 * u, w: r.w + 5 * u, h: (first ? Math.min(r.h, (plan.head + first.height + 1) * u) : 8 * u) + 3 * u }, u);
  g.save();
  g.translate(r.x, r.y); g.scale(u, u);
  const p = pen(g, onMap && clear);
  const head = fitText({ text: title, size: 4.6, minSize: 2.6, maxW: r.w / u, measure: (s, z) => p.width(s, z, { weight: 700, display: true }) });
  p.text(head.text, 0, 3.4, head.size, { weight: 700, display: true });
  if (first) paintColumns(p, plan, first, first.columns, 0, plan.head + plan.fs);
  else if (plan.total) p.text("steht auf einer eigenen Seite", 0, 7.2, 2.4, { color: INK_2 });
  g.restore();
}

/** Eine Seite nur mit dem Straßenverzeichnis (page = 0 für die erste). g ist auf mm skaliert. */
export function paintIndexPage(g, { design }, plan, page) {
  const [W, H] = paperOf(design), u = uiFor(W, H), rest = plan.plan.rest;
  g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
  g.save(); g.scale(u, u);
  const p = pen(g);
  const name = [design.place || design.title || DEFAULT_TITLE, "Straßenverzeichnis"].join(" · ");
  const head = fitText({ text: name, size: 9, minSize: 5, maxW: W / u - 60, measure: (s, z) => p.width(s, z, { weight: 700, display: true }) });
  p.text(head.text, 12, 16.8, head.size, { weight: 700, display: true });
  p.text(`Seite ${page + 2} von ${rest.pages.length + 1}`, W / u - 12, 16.8, 3, { align: "right", color: INK_2 });
  paintColumns(p, plan, rest, rest.pages[page], 12, NEXT_TOP);
  p.text(OSM_NOTICE, 12, H / u - 6, SRC_FOOT_SIZE, { color: INK_2 }); // die Straßennamen stammen aus OSM: Quellenangabe auch hier
  g.restore();
}

/** Malt Blatt 1. g ist auf mm skaliert. mapImage fehlt in der Vorschau (dort liegt die lebende Karte darunter). Rückgabe: Rechtecke der Objekte und Plan des Verzeichnisses. */
export function paintSheet(g, { design, data, measure, mapImage = null }) {
  const [W, H] = paperOf(design), u = uiFor(W, H), rects = rectsOf(design, measure), frame = rects.map;
  if (mapImage) { g.fillStyle = "#fff"; g.fillRect(0, 0, W, H); g.drawImage(mapImage, frame.x, frame.y, frame.w, frame.h); }
  paintGrid(g, frame, (data.cellM / data.scale) * 1000, u);
  for (const [name, r] of Object.entries(rects)) {
    if (name === "map") continue;
    if (name === "index") { paintIndex(g, { design, data }, r, frame); continue; }
    const o = design.o[name], onMap = overlaps(r, frame);
    if (onMap && !o.clear && name !== "qr") paintCard(g, name === "title" ? { x: r.x - 2.5 * u, y: r.y - 2.5 * u, w: r.w + 6 * u, h: r.h + 5 * u } : r, u);
    paintObject(g, name, o, { design, data }, { x: r.x, y: r.y, onMap });
  }
  const index = design.show.index ? planIndex({ design, data, box: rects.index || null }) : null;
  return { rects, index };
}

/** Fertige Seiten als PNG-Blobs in Druckauflösung: das Blatt, danach die Seiten des Verzeichnisses. */
export async function composePages({ design, data, mapImage, dpi }) {
  const [W, H] = paperOf(design), { k, width, height } = rasterSize(W, H, dpi);
  const page = async (paint) => {
    const c = document.createElement("canvas");
    c.width = width; c.height = height;
    const g = c.getContext("2d");
    if (!g) throw new Error("Zeichenfläche für das Planblatt nicht verfügbar.");
    g.scale(k, k);
    const result = paint(g);
    const blob = await new Promise((resolve) => c.toBlob(resolve, "image/png"));
    c.width = c.height = 0; // Speicher sofort freigeben: ein A1-Blatt belegt über 100 MB
    if (!blob) throw new Error("Planblatt konnte nicht als Bild gespeichert werden.");
    return { blob, result };
  };
  const first = await page((g) => paintSheet(g, { design, data, measure: createMeasure(design, data), mapImage }));
  const pages = [first.blob], plan = first.result.index;
  for (let i = 0; i < (plan?.extraPages || 0); i++) pages.push((await page((g) => paintIndexPage(g, { design }, plan, i))).blob);
  return pages;
}
