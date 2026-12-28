// Ortsplan-Editor: das Blatt selbst ist die Oberfläche. Unter allem liegt eine lebende Karte in Papiergröße (sheetmap.js), darüber zeichnet
// derselbe Zeichner wie im PDF (sheet.js) Planquadrate, Titel, Legende usw. auf ein Canvas, und unsichtbare Griffflächen machen jedes Objekt
// anfassbar. Karte ziehen und zoomen ändert den Ausschnitt, Objekte lassen sich verschieben, an den Ecken vergrößern und ausblenden.
// D (design.js) ist der ganze Zustand; jede fertige Änderung landet in Verlauf, Adresse (#…) und localStorage.
import { Config } from "../config.js";
import { APP_VERSION } from "../version.js";
import { getSources } from "./sources.js";
import { fetchPlaceSuggestion, findPlace } from "./place.js";
import { basemapUntil } from "./attribution.js";
import { CSS_PX_PER_MM } from "./style.js";
import { NICE_SCALES, uiFor, groundSizeM, boundsAround } from "./layout.js";
import {
  createDesign, readDesign, reviveDesign, formatDesign, applyTemplate, fillMissing, paperOf, prettyScale, rectOf, moveObject, resizeBox, scaleObject,
  isBox, isVisible, LIMIT_CODE, OBJECTS, OPTIONAL, TEMPLATES, SIZE_MIN, SIZE_MAX, MIN_SCALE, MAX_SCALE,
} from "./design.js";
import { snapLines, snapMove, snapResize } from "./snap.js";
import { loadSheetFonts, collectSheetData, emptyData, createMeasure, paintSheet, paintIndexPage, composePages, qrUrlOf } from "./sheet.js";
import { SheetMap, registerArchives, withPrintMap } from "./sheetmap.js";
import { rasterSize } from "./raster-size.js";
import { buildPdf, planFileName } from "./pdfout.js";

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => { const e = Object.assign(document.createElement(tag), props); e.append(...children); return e; };
const de = (n, digits = 0) => n.toLocaleString("de-DE", { maximumFractionDigits: digits });
const STORE_KEY = "ofm_ortsplan_wizard";
const NAMES = { map: "Karte", title: "Titel", legend: "Legende", index: "Straßenverzeichnis", scale: "Maßstab", north: "Nordpfeil", qr: "QR-Code", note: "Eigener Text", source: "Quellenangabe" };
const SIZES = ["a4", "a3", "a2", "a1", "a0"];
const VIEW_STEPS = [1, 1.5, 2, 3, 4];
const DRAG_PX = 4, SNAP_PX = 7;

// ---- Ausgangszustand: Adresse vor zuletzt bearbeitetem Plan ----
const query = new URLSearchParams(location.search);
const SRC = await getSources(query);
const LINK_KEYS = ["p", "paper", "c", "lat", "scale", "m", "place", "o"];
let fresh = false; // ganz neu: mit der Frage nach dem Ort beginnen
function initialDesign() {
  let saved = null;
  try { saved = reviveDesign(localStorage.getItem(STORE_KEY)); } catch { /* ohne Speicher */ }
  const base = saved || createDesign({ lat: SRC.info?.lat ?? Config.defaultCenter[0], lon: SRC.info?.lon ?? Config.defaultCenter[1], place: SRC.info?.title || "" });
  const hash = new URLSearchParams(location.hash.slice(1));
  const params = LINK_KEYS.some((k) => hash.has(k)) ? hash : LINK_KEYS.some((k) => query.has(k)) ? query : null;
  fresh = !params && !saved && !SRC.dev;
  if (!params) return base;
  // Ein Link beschreibt einen eigenen Plan: Texte des letzten Plans gehören nicht dazu
  return readDesign(params, params.has("c") || params.has("lat") ? { ...base, place: "", title: "", note: "", show: { ...base.show, note: false } } : base);
}
let D = initialDesign();
D.placeAuto = !D.place;

await loadSheetFonts();
const archive = registerArchives(SRC);
const [header, baseUntil] = await Promise.all([
  archive.getHeader().catch(() => null),
  SRC.basemapMeta?.osm_data_until || archive.getMetadata().then(basemapUntil).catch(() => null),
]);
const META = { ...(SRC.fireMeta || {}), basemap_until: baseUntil };

let data = { ...emptyData(D.scale), meta: META };
let measure = createMeasure(D, data);
let rects = {};
let index = null;  // Plan des Verzeichnisses (Seitenzahl)
let vp = 1;        // Bildschirm-Pixel je mm Papier
let view = 0;      // Stufe der Ansicht (VIEW_STEPS)
let selected = null;
let locked = false; // Karte gegen versehentliches Verschieben gesperrt
let gesture = null; // laufendes Ziehen

const resetMeasure = () => { measure = createMeasure(D, data); };
if (!D.custom) applyTemplate(D, measure);

// ---- Karte ----
const frameMm = () => rectOf(D, "map", measure);
const frameCss = (f) => [Math.round(f.w * CSS_PX_PER_MM), Math.round(f.h * CSS_PX_PER_MM)];
{
  const [w, h] = frameCss(frameMm());
  $("map").style.width = `${w}px`; $("map").style.height = `${h}px`;
}
const sheetMap = new SheetMap({
  container: $("map"), src: SRC, lat: D.lat, lon: D.lon, scale: D.scale, mapStyle: D.mapStyle, limits: D.limits, pixelRatio: 1, interactive: true,
}); // ohne Randsperre (maxBounds): sie würde nur die Vorschau verschieben, Druck und QR-Code blieben beim Entwurf. Außerhalb warnt fillPanel()
const map = sheetMap.map;
let ownMove = false; // Bewegungen, die der Editor selbst auslöst, sind keine Eingaben
const quietly = (fn) => { ownMove = true; try { fn(); } finally { ownMove = false; } };
const syncMap = () => quietly(() => sheetMap.setView(D));

function sizeMap() {
  const f = rects.map, [w, h] = frameCss(f), box = $("map");
  Object.assign($("map-window").style, { left: `${f.x * vp}px`, top: `${f.y * vp}px`, width: `${f.w * vp}px`, height: `${f.h * vp}px` });
  box.style.transform = `scale(${(f.w * vp) / w}, ${(f.h * vp) / h})`;
  const ratio = Math.max(0.2, Math.min(3, (vp / CSS_PX_PER_MM) * (window.devicePixelRatio || 1)));
  const resized = box.clientWidth !== w || box.clientHeight !== h;
  if (resized) { box.style.width = `${w}px`; box.style.height = `${h}px`; }
  quietly(() => {
    if (Math.abs(map.getPixelRatio() - ratio) > 0.01) map.setPixelRatio(ratio);
    if (resized) { map.resize(); sheetMap.setView(D); }
  });
  return resized;
}

// Karte zeichnen, dann Legende und Verzeichnis neu lesen. Jeder neue Lauf überholt den vorigen.
let settleTimer = 0, readRun = 0;
function refreshSoon(ms = 150) {
  readRun++;
  setBusy("Karte wird geladen …");
  clearTimeout(settleTimer);
  settleTimer = setTimeout(refreshData, ms);
}
async function refreshData() {
  const run = ++readRun;
  try {
    if (!(await sheetMap.settle()) || run !== readRun) return;
    const next = await collectSheetData(map, { scale: D.scale, frame: frameMm(), lsym: D.lsym, lroad: D.lroad, meta: META });
    if (run !== readRun) return;
    data = next;
    resetMeasure();
    render();
    setBusy(null);
    window.__ortsplanReady = true;
    if (sheetMap.failed) toast("Ein Teil der Karte fehlt noch, die Verbindung war kurz weg.", "error", { label: "Noch einmal laden", run: () => { sheetMap.reload(); refreshSoon(0); } });
    sheetMap.failed = 0;
  } catch (err) {
    if (run !== readRun) return;
    console.error(err);
    setBusy(null);
    toast("Die Karte konnte nicht vollständig geladen werden. Verschiebe sie kurz, um es noch einmal zu versuchen.", "error");
  }
}

let viewTimer = 0;
map.on("movestart", () => { if (!ownMove) { clearTimeout(viewTimer); viewTimer = 0; select(null); } });
map.on("move", () => { if (!ownMove) showScale(sheetMap.shownScale()); });
map.on("moveend", () => {
  if (ownMove) return;
  clearTimeout(viewTimer);
  viewTimer = setTimeout(takeView, 160); // Mausrad liefert viele kurze Bewegungen: erst übernehmen, wenn Ruhe ist
});
map.on("click", () => select("map"));
function takeView() {
  viewTimer = 0;
  const c = map.getCenter(), shown = sheetMap.shownScale();
  D.lat = c.lat; D.lon = c.lng;
  if (Math.abs(shown / D.scale - 1) > 0.004) D.scale = prettyScale(shown);
  viewChanged();
  commit();
}
/** Eine noch nicht übernommene Kartenbewegung (Wartezeit oder Nachschwung) sofort übernehmen, damit nichts mit dem alten Ausschnitt weiterrechnet. */
function flushView() {
  if (!viewTimer && !map.isMoving()) return;
  map.stop();
  clearTimeout(viewTimer);
  takeView();
}
/** Mitte, Maßstab oder Kartenfeld sind neu: Karte nachführen und alles davon Abhängige auffrischen. */
function viewChanged() {
  syncMap();
  data = { ...data, scale: D.scale, cellM: emptyData(D.scale).cellM };
  resetMeasure();
  render();
  refreshSoon();
  suggestSoon();
}
function setScale(scale) {
  D.scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, scale));
  viewChanged(); commit();
}
const stepScale = (dir) => setScale(dir > 0
  ? NICE_SCALES.find((s) => s > D.scale) ?? prettyScale(D.scale * 1.5)
  : [...NICE_SCALES].reverse().find((s) => s < D.scale && D.scale <= NICE_SCALES.at(-1) * 1.5) ?? prettyScale(D.scale / 1.5));

// ---- Zeichnen ----
/** Blatt neu auslegen und malen. Ohne eigene Verschiebungen richtet die Vorlage alles nach den echten Größen aus. */
function render() {
  if (!D.custom) applyTemplate(D, measure);
  const ctx = overlayContext();
  const out = paintSheet(ctx, { design: D, data, measure });
  rects = out.rects; index = out.index;
  sizeMap();
  placeHits();
  placeSelection();
  drawPages();
  fillPanel();
}
let frameRequest = 0;
const renderSoon = () => { if (!frameRequest) frameRequest = requestAnimationFrame(() => { frameRequest = 0; render(); }); };

function overlayContext() {
  const [W, H] = paperOf(D), canvas = $("overlay"), dpr = Math.min(3, window.devicePixelRatio || 1);
  const sheet = $("sheet");
  sheet.style.width = `${W * vp}px`; sheet.style.height = `${H * vp}px`;
  const k = Math.min(vp * dpr, Config.ortsplan.canvasMaxSidePx / Math.max(W, H)), w = Math.round(W * k), h = Math.round(H * k);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const g = canvas.getContext("2d");
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, w, h);
  g.setTransform(k, 0, 0, k, 0, 0);
  return g;
}

let pagesKey = "";
/** Folgeseiten mit dem Straßenverzeichnis unter dem Blatt. */
function drawPages() {
  const n = index?.extraPages || 0, [W, H] = paperOf(D);
  const key = n ? [index.key, vp, D.place, D.title, data.entries.length].join("~") : "";
  if (key === pagesKey && index?.plan === drawPages.plan) return;
  pagesKey = key; drawPages.plan = index?.plan;
  const dpr = window.devicePixelRatio || 1, k = Math.min(vp * dpr, 6);
  $("pages").replaceChildren(...Array.from({ length: n }, (_, i) => {
    const c = el("canvas", { width: Math.round(W * k), height: Math.round(H * k) });
    c.style.width = `${W * vp}px`;
    c.setAttribute("role", "img");
    c.setAttribute("aria-label", `Seite ${i + 2}: Straßenverzeichnis`);
    const g = c.getContext("2d");
    g.scale(k, k);
    paintIndexPage(g, { design: D }, index, i);
    return el("figure", {}, el("figcaption", { textContent: `Seite ${i + 2} · Straßenverzeichnis` }), c);
  }));
}

/** Blatt in den freien Platz einpassen; die Stufen der Ansicht vergrößern davon ausgehend. */
function fitView() {
  const [W, H] = paperOf(D), s = $("scroller"), narrow = s.clientWidth < 700;
  const fit = Math.min((s.clientWidth - (narrow ? 32 : 80)) / W, (s.clientHeight - (narrow ? 90 : 118)) / H);
  vp = Math.max(0.15, fit) * VIEW_STEPS[view];
  $("view-out").disabled = view === 0; $("view-in").disabled = view === VIEW_STEPS.length - 1;
  $("view-fit").textContent = view === 0 ? "Ganzes Blatt" : `${de(VIEW_STEPS[view] * 100)} %`;
}
function setView(n) {
  const s = $("scroller"), cx = (s.scrollLeft + s.clientWidth / 2) / s.scrollWidth, cy = (s.scrollTop + s.clientHeight / 2) / s.scrollHeight;
  view = Math.max(0, Math.min(VIEW_STEPS.length - 1, n));
  fitView(); render();
  s.scrollTo(cx * s.scrollWidth - s.clientWidth / 2, view === 0 ? 0 : cy * s.scrollHeight - s.clientHeight / 2);
}

// ---- Griffflächen, Auswahl, Werkzeugleiste ----
const hits = Object.fromEntries(OBJECTS.filter((n) => n !== "map").map((name) => {
  const h = el("div", { className: "op-hit", tabIndex: 0 });
  h.dataset.name = name;
  h.setAttribute("role", "button");
  h.setAttribute("aria-label", NAMES[name]);
  h.setAttribute("aria-describedby", name === "source" ? "keys-hint-source" : "keys-hint");
  h.addEventListener("pointerdown", (e) => startMove(e, name));
  h.addEventListener("focus", () => { if (!gesture && h.matches(":focus-visible")) select(name); });
  h.addEventListener("dblclick", () => editText(name));
  $("hits").append(h);
  return [name, h];
}));
const setBox = (node, r) => Object.assign(node.style, { left: `${r.x * vp}px`, top: `${r.y * vp}px`, width: `${r.w * vp}px`, height: `${r.h * vp}px` });

function placeHits() {
  for (const [name, h] of Object.entries(hits)) {
    h.hidden = !rects[name];
    if (rects[name]) setBox(h, rects[name]);
    h.setAttribute("aria-pressed", String(selected === name));
  }
}
const handlesFor = (name) => (isBox(name) ? ["nw", "n", "ne", "e", "se", "s", "sw", "w"] : name === "source" ? ["e", "w"] : ["nw", "ne", "se", "sw"]);

function select(name) {
  if (name && !rects[name]) name = null;
  if (name === selected) return;
  selected = name;
  const box = $("selection");
  box.replaceChildren(...(name ? handlesFor(name).map((h) => {
    const node = el("span", { className: `op-h op-h-${h}` });
    node.addEventListener("pointerdown", (e) => startResize(e, name, h));
    return node;
  }) : []));
  if (name === "map") {
    const grip = el("button", { type: "button", className: "op-grip", title: "Kartenfeld verschieben" });
    grip.setAttribute("aria-label", "Kartenfeld verschieben, auch mit den Pfeiltasten");
    grip.innerHTML = ICON.move;
    grip.addEventListener("pointerdown", (e) => startMove(e, "map"));
    grip.addEventListener("keydown", (e) => objectKeys(e, "map"));
    box.append(grip);
  }
  buildToolbar();
  placeHits();
  placeSelection();
}
function placeSelection() {
  const r = selected && rects[selected], box = $("selection"), bar = $("toolbar");
  if (selected && !r) { select(null); return; }
  box.hidden = !r;
  bar.hidden = !r || !!gesture?.moved;
  if (!r) return;
  setBox(box, r);
  box.classList.toggle("small", r.w * vp < 60 || r.h * vp < 44);
  if (bar.hidden) return;
  // Über dem Objekt, sonst darunter; bei der Karte unten im Kartenfeld. Immer im sichtbaren Teil des Blatts
  const [W] = paperOf(D), bw = bar.offsetWidth, bh = bar.offsetHeight, gap = 14;
  const x = Math.max(-20, Math.min(W * vp + 20 - bw, (r.x + r.w / 2) * vp - bw / 2));
  const y = selected === "map" ? (r.y + r.h) * vp - bh - 18 : r.y * vp - bh - gap > -30 ? r.y * vp - bh - gap : (r.y + r.h) * vp + gap;
  Object.assign(bar.style, { left: `${x}px`, top: `${y}px` });
}

const svg = (d) => `<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ICON = {
  minus: svg('<path d="M5 10h10"/>'), plus: svg('<path d="M10 5v10M5 10h10"/>'),
  hide: svg('<path d="M3 3l14 14M8.3 5.300A7.6 7.6 0 0 1 10 5c4.5 0 7 5 7 5a12 12 0 0 1-2 2.600M5 7.300A12 12 0 0 0 3 10s2.5 5 7 5a7 7 0 0 0 2.3-.4"/>'),
  move: svg('<path d="M10 2v16M2 10h16M10 2 7.5 4.500M10 2l2.5 2.500M10 18l-2.5-2.500M10 18l2.5-2.500M2 10l2.5-2.500M2 10l2.5 2.500M18 10l-2.5-2.500M18 10l-2.5 2.5"/>'),
  lock: svg('<rect x="4" y="9" width="12" height="8" rx="1.5"/><path d="M7 9V6.500a3 3 0 0 1 6 0V9"/>'),
  unlock: svg('<rect x="4" y="9" width="12" height="8" rx="1.5"/><path d="M7 9V6.500a3 3 0 0 1 5.8-1"/>'),
  open: svg('<path d="M11 4h5v5M16 4l-7 7M8 5H4v11h11v-4"/>'),
  edit: svg('<path d="M4 16l.8-3.500L13 4.300l2.7 2.7-8.2 8.200z"/>'),
};
/** Knopf der Werkzeugleiste: Symbol und Beschriftung; pressed macht ihn zum Umschalter. */
function tool(icon, label, onClick, { text = "", pressed = null, disabled = false } = {}) {
  const b = el("button", { type: "button", title: label, disabled });
  b.innerHTML = icon ? ICON[icon] : "";
  if (text) b.append(el("span", { textContent: text }));
  b.setAttribute("aria-label", label);
  if (pressed !== null) b.setAttribute("aria-pressed", String(pressed));
  b.dataset.tool = label;
  b.addEventListener("click", onClick);
  return b;
}
const sep = () => el("i", { className: "op-sep" });

function buildToolbar() {
  const bar = $("toolbar"), name = selected, had = bar.contains(document.activeElement) ? document.activeElement.dataset.tool : null;
  if (!name) { bar.replaceChildren(); return; }
  bar.setAttribute("aria-label", `${NAMES[name]} bearbeiten`);
  const o = D.o[name], parts = [];
  const change = (fn) => () => { fn(); D.custom = true; render(); buildToolbar(); commit(); };
  if (name === "map") {
    parts.push(
      tool("minus", "Näher heran", () => { stepScale(-1); buildToolbar(); }), el("b", { textContent: `1 : ${de(D.scale)}` }), tool("plus", "Mehr Gebiet zeigen", () => { stepScale(1); buildToolbar(); }), sep(),
      tool(locked ? "lock" : "unlock", "Ausschnitt gegen Verschieben sperren", () => { setLocked(!locked); buildToolbar(); }, { text: locked ? "Gesperrt" : "Sperren", pressed: locked }),
    );
  } else {
    if (name !== "source") {
      const s = o.s || 1, grow = (f) => change(() => { D.o[name].s = Math.max(SIZE_MIN, Math.min(SIZE_MAX, Math.round((s + f) * 10) / 10)); });
      const label = name === "index" ? "Schrift" : "Größe";
      parts.push(tool("minus", `${label} kleiner`, grow(-0.1), { disabled: s <= SIZE_MIN }), el("b", { textContent: name === "index" && s === 1 ? "Auto" : `${de(s * 100)} %` }), tool("plus", `${label} größer`, grow(0.1), { disabled: s >= SIZE_MAX }), sep());
    }
    if (name === "legend" || name === "index") {
      const c = o.c || (name === "index" ? 0 : 1), max = name === "index" ? 6 : 4;
      parts.push(tool(null, "Zahl der Spalten ändern", change(() => { const n = c >= max ? (name === "index" ? 0 : 1) : c + 1; if (n) D.o[name].c = n; else delete D.o[name].c; }), { text: `Spalten: ${c || "Auto"}` }));
    }
    if (name === "index") parts.push(tool(null, "Verzeichnis auf eine eigene Seite stellen", () => setIndexPlace("page"), { text: "Eigene Seite" }));
    if (name === "title" || name === "note") parts.push(tool("edit", "Text ändern", () => editText(name), { text: "Text" }));
    if (name === "qr") parts.push(tool("open", "Link des QR-Codes ausprobieren", () => window.open(qrUrlOf(D), "_blank", "noopener"), { text: "Testen" }));
    if (name !== "qr") parts.push(tool(null, "Weißer Untergrund, wenn das Objekt auf der Karte liegt", change(() => { if (o.clear) delete D.o[name].clear; else D.o[name].clear = true; }), { text: "Untergrund", pressed: !o.clear }));
    if (name !== "source") parts.push(sep(), tool("hide", `${NAMES[name]} ausblenden`, () => hide(name)));
  }
  bar.replaceChildren(...parts);
  if (had) [...bar.querySelectorAll("button")].find((b) => b.dataset.tool === had)?.focus();
  placeSelection();
}
function hide(name) {
  setShown(name, false);
  toast(`${NAMES[name]} ausgeblendet.`, "info", { label: "Zurückholen", run: () => setShown(name, true) });
  $(`show-${name}`)?.focus();
}
function setLocked(on) {
  locked = on;
  for (const h of ["dragPan", "scrollZoom", "doubleClickZoom", "touchZoomRotate", "boxZoom", "keyboard"]) map[h][on ? "disable" : "enable"]();
  if (!on) { map.touchZoomRotate.disableRotation(); map.keyboard.disableRotation(); }
  $("map-window").classList.toggle("locked", on);
}
function editText(name) {
  const field = { title: "place", note: "note" }[name];
  if (field) { $(field).focus(); $(field).select(); }
}

// ---- Ziehen ----
function drag(e, onMove, onEnd) {
  if (e.button > 0) return;
  e.preventDefault(); e.stopPropagation();
  const target = e.currentTarget, x0 = e.clientX, y0 = e.clientY, before = JSON.stringify(D);
  target.setPointerCapture(e.pointerId);
  const g = gesture = { moved: false };
  const move = (ev) => {
    const px = ev.clientX - x0, py = ev.clientY - y0;
    if (!g.moved && Math.hypot(px, py) < DRAG_PX) return;
    if (!g.moved) { g.moved = true; $("sheet").classList.add("dragging"); }
    onMove(px / vp, py / vp, ev.altKey);
    renderSoon();
  };
  const end = (ev) => {
    for (const [t, f] of [["pointermove", move], ["pointerup", end], ["pointercancel", end]]) target.removeEventListener(t, f);
    gesture = null;
    $("sheet").classList.remove("dragging");
    showGuides(null);
    if (!g.moved) return;
    const cancelled = ev.type === "pointercancel";
    if (cancelled) { D = JSON.parse(before); resetMeasure(); syncMap(); } else onEnd?.();
    render(); buildToolbar();
    if (!cancelled) commit();
  };
  for (const [t, f] of [["pointermove", move], ["pointerup", end], ["pointercancel", end]]) target.addEventListener(t, f);
}
const linesFor = (name) => { const u = uiFor(...paperOf(D)); return snapLines({ rects, moving: name, paper: paperOf(D), margin: 8 * u, inset: 4 * u }); };

function startMove(e, name) {
  if (e.button > 0) return;
  select(name);
  if (name !== "map") hits[name].focus({ preventScroll: true });
  const start = { ...rects[name] }, lines = linesFor(name);
  drag(e, (dx, dy, free) => {
    let r = { ...start, x: start.x + dx, y: start.y + dy }, guides = null;
    if (!free) { const s = snapMove(r, lines, SNAP_PX / vp); r = { ...r, x: s.x, y: s.y }; guides = s.guides; }
    moveObject(D, name, r);
    showGuides(guides);
  });
}
function startResize(e, name, handle) {
  const start = { ...rects[name] }, lines = linesFor(name), s0 = D.o[name].s || 1, centre = { lat: D.lat, lon: D.lon };
  drag(e, (dx, dy, free) => {
    const [W, H] = paperOf(D);
    let guides = null;
    if (!free) ({ dx, dy, guides } = snapResize(start, handle, dx, dy, lines, SNAP_PX / vp));
    if (isBox(name)) {
      const r = resizeBox(D, name, start, handle, dx, dy);
      if (name === "map") shiftCentre(centre, start, r);
    } else if (name === "source") {
      const w = Math.max(30, start.w + (handle === "w" ? -dx : dx)), ax = handle === "w" ? 1 : 0;
      D.o.source = { ...D.o.source, w: Math.min(1, w / W), ax, ay: 0, x: (start.x + ax * start.w) / W, y: start.y / H };
      D.custom = true;
    } else scaleObject(D, name, start, handle, dx, dy, s0);
    showGuides(guides);
  }, () => {
    const r = isBox(name) ? null : rectOf(D, name, measure);
    if (r) moveObject(D, name, r); // Ecke wieder nach der Lage auf dem Blatt wählen
    if (name === "map") { refreshSoon(); suggestSoon(); }
  });
}
/** Kartenfeld an einer Seite gezogen: das Gebiet auf der stehenden Seite bleibt, wo es ist; die Mitte wandert mit. */
function shiftCentre(centre, from, to) {
  const M_PER_DEG = 111319.49, m = D.scale / 1000;
  const dx = to.x + to.w / 2 - from.x - from.w / 2, dy = to.y + to.h / 2 - from.y - from.h / 2;
  D.lat = centre.lat - (dy * m) / M_PER_DEG;
  D.lon = centre.lon + (dx * m) / (M_PER_DEG * Math.cos((centre.lat * Math.PI) / 180));
}
function showGuides(g) {
  const gx = $("guide-x"), gy = $("guide-y"), has = (v) => v !== null && v !== undefined;
  gx.hidden = !g || !has(g.x); gy.hidden = !g || !has(g.y);
  if (!gx.hidden) gx.style.left = `${g.x * vp}px`;
  if (!gy.hidden) gy.style.top = `${g.y * vp}px`;
}

// ---- Tastatur ----
function objectKeys(e, name) {
  const step = e.shiftKey ? 10 : 1, dir = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
  if (dir) { const r = rects[name]; moveObject(D, name, { ...r, x: r.x + dir[0], y: r.y + dir[1] }); }
  else if ((e.key === "+" || e.key === "-") && name !== "map" && name !== "source") {
    const o = D.o[name];
    o.s = Math.max(SIZE_MIN, Math.min(SIZE_MAX, Math.round(((o.s || 1) + (e.key === "+" ? 0.1 : -0.1)) * 10) / 10));
    D.custom = true;
  } else if ((e.key === "+" || e.key === "-") && name === "source") {
    // Quellenangabe: feste Schriftgröße, änderbar ist die Breite. Der Text bricht um und ist oft schmaler als erlaubt: vom jeweils passenden Wert aus rechnen
    const [W] = paperOf(D), shown = rects.source.w, allowed = D.o.source.w ? D.o.source.w * W : shown;
    const w = e.key === "+" ? Math.max(shown, allowed) + 10 : Math.min(shown, allowed) - 10;
    D.o.source = { ...D.o.source, w: Math.min(W, Math.max(30, w)) / W };
    D.custom = true;
  } else if ((e.key === "Delete" || e.key === "Backspace") && OPTIONAL.includes(name)) { e.preventDefault(); hide(name); return; }
  else if (e.key === "Enter" && (name === "title" || name === "note")) { e.preventDefault(); editText(name); return; }
  else return;
  e.preventDefault();
  select(name); render(); buildToolbar(); commitSoon();
}
$("hits").addEventListener("keydown", (e) => { const name = e.target.dataset?.name; if (name && !e.metaKey && !e.ctrlKey) objectKeys(e, name); });
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && selected && !$("welcome").open) { select(null); return; }
  if (!(e.metaKey || e.ctrlKey) || e.altKey || e.target.matches?.("input, textarea")) return;
  const key = e.key.toLowerCase();
  if (key === "z") { e.preventDefault(); (e.shiftKey ? redo : undo)(); }
  else if (key === "y") { e.preventDefault(); redo(); }
});
$("stage").addEventListener("pointerdown", (e) => { if (e.target === $("scroller") || e.target === $("sheet")) select(null); });

// ---- Verlauf, Adresse, Speicher ----
const history_ = { list: [], at: -1 };
function commit() {
  clearTimeout(commitTimer); commitTimer = 0;
  const now = JSON.stringify(D);
  if (now === history_.list[history_.at]) return;
  history_.list = [...history_.list.slice(0, history_.at + 1), now].slice(-80);
  history_.at = history_.list.length - 1;
  persist();
}
let commitTimer = 0;
const commitSoon = () => { clearTimeout(commitTimer); commitTimer = setTimeout(commit, 500); };
function persist() {
  const link = formatDesign(D);
  // Alles steht hinter „#“ und bleibt damit im Browser; von der Abfrage bleibt nur das Entwicklungsgebiet übrig
  window.history.replaceState(null, "", `${location.pathname}${SRC.dev ? `?area=${SRC.area}` : ""}#${link}`);
  try { localStorage.setItem(STORE_KEY, link); } catch { /* ohne Speicher */ }
  $("undo").disabled = history_.at <= 0;
  $("redo").disabled = history_.at >= history_.list.length - 1;
}
function travel(step) {
  // Nur eine noch ausstehende Eingabe sichern. Nicht immer: die Vorlage richtet Objekte beim Zeichnen nach, das ist keine Änderung und dürfte „Wiederholen“ nicht leeren
  if (commitTimer) commit();
  const next = history_.list[history_.at + step];
  if (!next) return;
  history_.at += step;
  adopt(JSON.parse(next));
  persist();
}
const undo = () => travel(-1), redo = () => travel(1);
/** Einen anderen Zustand übernehmen (Verlauf, neuer Link). */
function adopt(next) {
  const before = frameMm(), old = D;
  D = next;
  const moved = old.lat !== D.lat || old.lon !== D.lon || old.scale !== D.scale;
  const styleChanged = old.mapStyle !== D.mapStyle;
  data = { ...data, scale: D.scale, cellM: emptyData(D.scale).cellM };
  resetMeasure();
  if (old.paper !== D.paper) fitView();
  render(); buildToolbar();
  const now = frameMm();
  if (styleChanged) sheetMap.setStyleMode(D.mapStyle);
  const limitsChanged = old.limits.join() !== D.limits.join();
  sheetMap.setLimits(D.limits);
  if (moved) syncMap();
  if (moved || styleChanged || limitsChanged || before.w !== now.w || before.h !== now.h || old.lsym !== D.lsym || old.lroad !== D.lroad) refreshSoon();
}
window.addEventListener("hashchange", () => {
  const p = new URLSearchParams(location.hash.slice(1));
  if (!LINK_KEYS.some((k) => p.has(k))) return;
  const next = readDesign(p);
  adopt({ ...next, placeAuto: !next.place }); commit(); suggestSoon();
});

// ---- Seitenleiste ----
const press = (box, value) => { for (const b of $(box).children) b.setAttribute("aria-pressed", String(b.dataset.v === value)); };
const choice = (box, items, onPick) => $(box).replaceChildren(...items.map(([v, html, label]) => {
  const b = el("button", { type: "button" });
  b.innerHTML = html; b.dataset.v = v;
  if (label) b.setAttribute("aria-label", label);
  b.addEventListener("click", () => onPick(v));
  return b;
}));
/** Papier oder Vorlage geändert. Gleiche Ausrichtung: eigene Anordnung bleibt (Lagen sind Anteile); sonst legt die Vorlage neu aus. */
function relayout(fn, { keepCustom = false } = {}) {
  const [W0] = paperOf(D);
  fn();
  if (!keepCustom || !D.custom) applyTemplate(D, measure);
  else if (paperOf(D)[0] !== W0) for (const n of Object.keys(D.o)) { const r = rectOf(D, n, measure); if (r) moveObject(D, n, r); }
  select(null);
  fitView(); viewChanged(); commit();
}
choice("paper-size", SIZES.map((s) => [s, s.toUpperCase()]), (v) => relayout(() => { D.paper = v + D.paper[2]; }, { keepCustom: true }));
choice("paper-orient", [["l", '<i class="op-page l"></i>Quer'], ["p", '<i class="op-page p"></i>Hoch']], (v) => {
  if (v === D.paper[2]) return;
  const custom = D.custom;
  relayout(() => { D.paper = D.paper.slice(0, 2) + v; });
  if (custom) toast("Anordnung für das neue Format neu ausgerichtet.", "info", { label: "Rückgängig", run: undo });
});
// Kleine Bilder der Vorlagen: Karte grün, Verzeichnis als Linien, Rest als dunkle Flächen
const LINES = (x, y, w, n) => Array.from({ length: n }, (_, i) => `<path d="M${x} ${y + i * 3}h${w}" stroke="#9fb0c0" stroke-width="1.2"/>`).join("");
const THUMB = {
  klassisch: ["Klassisch", `<rect class="m" x="4" y="9" width="39" height="30"/><rect class="b" x="33" y="11" width="8" height="10"/><rect class="b" x="6" y="31" width="6" height="6"/><rect class="b" x="31" y="34" width="10" height="3"/>${LINES(46, 11, 11, 9)}`],
  rechts: ["Leiste rechts", `<rect class="m" x="4" y="9" width="37" height="30"/><rect class="b" x="44" y="9" width="13" height="9"/>${LINES(44, 21, 13, 3)}<rect class="b" x="44" y="32" width="7" height="7"/>`],
  links: ["Leiste links", `<rect class="m" x="20" y="9" width="37" height="30"/><rect class="b" x="4" y="9" width="13" height="9"/>${LINES(4, 21, 13, 3)}<rect class="b" x="4" y="32" width="7" height="7"/>`],
  unten: ["Leiste unten", `<rect class="m" x="4" y="9" width="53" height="18"/><rect class="b" x="4" y="30" width="14" height="9"/><rect class="b" x="20" y="30" width="8" height="9"/>${LINES(31, 31, 26, 3)}`],
  voll: ["Karte groß", `<rect class="m" x="3" y="3" width="55" height="36"/><rect class="b" x="5" y="5" width="16" height="6"/><rect class="b" x="47" y="5" width="9" height="12"/><rect class="b" x="5" y="30" width="7" height="7"/><rect class="b" x="45" y="33" width="11" height="4"/>`],
};
choice("templates", TEMPLATES.map((t) => [t, `<svg viewBox="0 0 61 42" aria-hidden="true"><rect class="p" x=".5" y=".5" width="60" height="41" rx="2"/>${t === "voll" ? "" : '<rect class="t" x="4" y="3" width="16" height="3"/>'}${THUMB[t][1]}</svg><span>${THUMB[t][0]}</span>`]), (v) => {
  const custom = D.custom;
  relayout(() => { D.template = v; });
  if (custom) toast(`Vorlage „${THUMB[v][0]}“ angewendet.`, "info", { label: "Rückgängig", run: undo });
});
$("tidy").addEventListener("click", () => { relayout(() => {}); toast("Alles neu ausgerichtet.", "info", { label: "Rückgängig", run: undo }); });

function setShown(name, on) {
  D.show[name] = on;
  if (name === "index" && on && D.o.index?.page2User) { delete D.o.index.page2; delete D.o.index.page2User; }
  const f = frameMm();
  if (D.custom && on) fillMissing(D, measure);
  render();
  const n = frameMm();
  if (f.w !== n.w || f.h !== n.h) refreshSoon();
  if (on && rects[name]) select(name); else if (selected === name) select(null);
  commit();
}
function setIndexPlace(where) {
  const f = frameMm();
  D.o.index = { ...D.o.index, page2: where === "page", page2User: where === "page" };
  if (where !== "page") { delete D.o.index.page2; delete D.o.index.page2User; }
  select(null); render();
  const n = frameMm();
  if (f.w !== n.w || f.h !== n.h) refreshSoon();
  commit();
  if (where === "page") toast("Das Straßenverzeichnis steht jetzt auf einer eigenen Seite.", "info", { label: "Zurück aufs Blatt", run: () => setIndexPlace("sheet") });
}
for (const name of OPTIONAL) $(`show-${name}`).addEventListener("change", (e) => {
  setShown(name, e.target.checked);
  if (name === "note" && e.target.checked) $("note").focus();
});
for (const key of ["lsym", "lroad"]) $(key).addEventListener("change", (e) => { D[key] = e.target.checked; refreshSoon(0); commit(); });
for (const key of Object.keys(LIMIT_CODE)) $(`limit-${key}`).addEventListener("change", (e) => {
  D.limits = Object.keys(LIMIT_CODE).filter((k) => (k === key ? e.target.checked : D.limits.includes(k)));
  sheetMap.setLimits(D.limits); refreshSoon(0); commit();
});
$("map-style").addEventListener("change", (e) => { D.mapStyle = e.target.value; sheetMap.setStyleMode(D.mapStyle); loadWays(); fillPanel(); refreshSoon(0); commit(); });
$("dpi").addEventListener("change", (e) => { D.dpi = Number(e.target.value); fillPanel(); commit(); });
$("scale").addEventListener("change", (e) => setScale(Number(e.target.value)));
$("scale-in").addEventListener("click", () => stepScale(-1));
$("scale-out").addEventListener("click", () => stepScale(1));
for (const key of ["place", "title", "note"]) $(key).addEventListener("input", (e) => {
  D[key] = e.target.value;
  if (key === "place") { D.placeAuto = !D.place.trim(); $("place").placeholder = "Ortsname"; }
  if (key === "note" && D.custom && !D.o.note) fillMissing(D, measure);
  render(); commitSoon();
});

function showScale(scale) {
  const s = $("scale"), v = String(prettyScale(scale));
  if (s.value === v) return;
  s.replaceChildren(...[...new Set([...NICE_SCALES, Number(v)])].sort((a, b) => a - b).map((n) => new Option(`1 : ${de(n)}`, String(n))));
  s.value = v;
}
const setIfIdle = (id, v) => { if (document.activeElement !== $(id) && $(id).value !== v) $(id).value = v; };

function fillPanel() {
  const [W, H] = paperOf(D);
  press("paper-size", D.paper.slice(0, 2)); press("paper-orient", D.paper[2]); press("templates", D.template);
  $("tidy").hidden = !D.custom;
  if ($("scale").value !== String(D.scale)) {
    $("scale").replaceChildren(...[...new Set([...NICE_SCALES, D.scale])].sort((a, b) => a - b).map((n) => new Option(`1 : ${de(n)}`, String(n))));
    $("scale").value = String(D.scale);
  }
  setIfIdle("place", D.place); setIfIdle("title", D.title); setIfIdle("note", D.note);
  for (const n of OPTIONAL) $(`show-${n}`).checked = D.show[n];
  for (const k of Object.keys(LIMIT_CODE)) { $(`limit-${k}`).checked = D.limits.includes(k); $(`limit-${k}`).disabled = D.mapStyle !== "ofm"; }
  $("lsym").checked = D.lsym; $("lroad").checked = D.lroad; $("dpi").value = String(D.dpi); $("map-style").value = D.mapStyle;
  $("note-field").hidden = !D.show.note;
  const g = groundSizeM(rects.map, D.scale);
  $("ground").textContent = `${de(g.w / 1000, 1)} × ${de(g.h / 1000, 1)} km`;
  const streets = `${data.entries.length} ${data.entries.length === 1 ? "Straße" : "Straßen"}`;
  $("index-note").textContent = !D.show.index || !index || !data.entries.length ? "" : index.extraPages
    ? `${streets}, ${isVisible(D, "index") && index.onSheet ? "Rest " : ""}auf ${index.extraPages === 1 ? "Seite 2" : `Seite 2 bis ${index.extraPages + 1}`}`
    : `${streets}, auf dem Blatt`;
  const real = Math.round((rasterSize(W, H, D.dpi).k / CSS_PX_PER_MM) * 96);
  $("dpi-note").textContent = real < D.dpi - 1 ? `Bei ${D.paper.slice(0, 2).toUpperCase()} höchstens ${real} dpi, das reicht für Plakate.` : "";
  const [w, s, e, n] = boundsAround(D.lat, D.lon, g.w, g.h);
  const outside = header && (w < header.minLon || e > header.maxLon || s < header.minLat || n > header.maxLat);
  $("warn").hidden = !outside && D.scale <= 15000;
  $("warn").textContent = outside ? "Hier gibt es keine Kartendaten. Der Ortsplan deckt Deutschland, Österreich, die Schweiz, Liechtenstein und Luxemburg ab."
    : "In diesem Maßstab liegen die Hydranten eng beieinander. Für einen Ortsplan passt 1 : 2.500 bis 1 : 7.500 am besten.";
}

// ---- Ortssuche und Ortsname ----
let searchRun = 0;
async function searchPlace(input, msg) {
  const text = input.value.trim(), run = ++searchRun;
  if (!text) return false;
  $(msg).textContent = "Suche läuft …";
  try {
    const hit = await findPlace(text);
    if (run !== searchRun) return false;
    if (!hit) { $(msg).textContent = "Nichts gefunden. Versuch es mit der Gemeinde oder Postleitzahl."; return false; }
    if (header && (hit.lon < header.minLon || hit.lon > header.maxLon || hit.lat < header.minLat || hit.lat > header.maxLat)) {
      $(msg).textContent = `${hit.name || "Der Ort"} liegt außerhalb der Karte. Der Ortsplan deckt Deutschland, Österreich, die Schweiz, Liechtenstein und Luxemburg ab.`;
      return false;
    }
    $(msg).textContent = "";
    D.lat = hit.lat; D.lon = hit.lon; D.place = hit.name; D.placeAuto = false;
    suggestedAt = centreKey();
    if (D.scale > 10000) D.scale = 5000; // zum Suchen herausgezoomt: wieder ein Maßstab, der Hydranten zeigt
    viewChanged(); commit();
    return true;
  } catch (err) {
    if (run === searchRun) $(msg).textContent = "Die Suche ist gerade nicht erreichbar. Du kannst die Karte auch selbst verschieben.";
    console.warn("Ortssuche:", err);
    return false;
  }
}
$("search").addEventListener("submit", (e) => { e.preventDefault(); searchPlace($("search-input"), "search-msg"); });

const centreKey = () => `${D.lat.toFixed(3)},${D.lon.toFixed(3)}`; // etwa 100 m genau
let suggestTimer = 0, suggestedAt = "";
/** Schlägt den Ortsnamen der Kartenmitte vor, solange niemand selbst einen eingetragen hat. */
function suggestSoon() {
  clearTimeout(suggestTimer);
  if (D.placeAuto && !$("welcome").open) suggestTimer = setTimeout(suggestPlace, 900);
}
async function suggestPlace() {
  const key = centreKey();
  if (!D.placeAuto || key === suggestedAt) return;
  try {
    const name = await fetchPlaceSuggestion(D.lat, D.lon);
    if (!D.placeAuto || key !== centreKey()) return;
    suggestedAt = key;
    if (!name || name === D.place) return;
    D.place = name;
    render();
    // Gehört zur Bewegung davor, nicht als eigener Schritt in den Verlauf
    if (history_.at >= 0) { history_.list[history_.at] = JSON.stringify(D); persist(); }
  } catch { /* ohne Vorschlag bleibt das Feld leer */ }
}

// ---- Meldungen ----
const busy = { map: null, save: null }; // Karte laden und Speichern laufen auch gleichzeitig; keins blendet die Anzeige des anderen aus
function setBusy(text, why = "map") {
  busy[why] = text;
  const shown = busy.save || busy.map;
  $("busy").hidden = !shown;
  if (shown) $("busy-text").textContent = shown;
}
let toastTimer = 0;
function toast(text, kind = "info", action = null) {
  const t = $("toast");
  clearTimeout(toastTimer);
  t.className = `op-toast ${kind}`;
  t.replaceChildren(el("span", { textContent: text }));
  if (action) t.append(el("button", { type: "button", textContent: action.label, onclick: () => { t.hidden = true; action.run(); } }));
  t.hidden = false;
  toastTimer = setTimeout(() => { t.hidden = true; }, kind === "info" ? 6000 : 12000);
}

// ---- Speichern ----
function download(blob, name) {
  const url = URL.createObjectURL(blob);
  el("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
/** Zeichnet den Plan in Druckauflösung auf einer eigenen, unsichtbaren Karte; das Blatt im Editor bleibt dabei unberührt. */
export async function exportPlan(kind) {
  const buttons = [$("pdf"), $("png")];
  if (buttons[0].disabled) return null;
  flushView();
  for (const b of buttons) b.disabled = true;
  $("app").classList.add("exporting");
  setBusy("Dein Plan wird in Druckqualität gezeichnet …", "save");
  try {
    const design = JSON.parse(JSON.stringify(D)), [W, H] = paperOf(design), frame = { ...frameMm() }, meta = META;
    const pages = await withPrintMap({ src: SRC, lat: design.lat, lon: design.lon, scale: design.scale, mapStyle: design.mapStyle, limits: design.limits, frame, pixelsPerMm: rasterSize(W, H, design.dpi).k, timeoutMs: Config.ortsplan.printTimeoutMs }, async (canvas, printMap) => {
      const printData = await collectSheetData(printMap, { scale: design.scale, frame, lsym: design.lsym, lroad: design.lroad, meta });
      return composePages({ design, data: printData, mapImage: canvas, dpi: design.dpi });
    });
    const name = (ext, page = "") => planFileName({ place: design.place, scale: design.scale, paper: design.paper, page, ext });
    if (kind === "pdf") {
      const bytes = await Promise.all(pages.map(async (p) => new Uint8Array(await p.arrayBuffer())));
      download(await buildPdf({ pages: bytes, paperMm: [W, H], title: [design.title || "Orts- und Hydrantenplan", design.place].filter(Boolean).join(" ") }), name("pdf"));
      toast(`PDF gespeichert${pages.length > 1 ? ` (${pages.length} Seiten)` : ""}. Beim Drucken „Tatsächliche Größe“ wählen, sonst stimmt der Maßstab nicht.`, "ok");
    } else {
      pages.forEach((p, i) => setTimeout(() => download(p, name("png", pages.length > 1 ? `seite${i + 1}` : "")), i * 400));
      toast(pages.length > 1 ? `${pages.length} Bilder gespeichert.` : "Bild gespeichert.", "ok");
    }
    return pages.length;
  } catch (err) {
    console.error(err);
    toast(`Speichern hat nicht geklappt: ${err.message || err} Bitte noch einmal versuchen.`, "error");
    return null;
  } finally {
    for (const b of buttons) b.disabled = false;
    $("app").classList.remove("exporting");
    setBusy(null, "save");
  }
}
$("pdf").addEventListener("click", () => exportPlan("pdf"));
$("png").addEventListener("click", () => exportPlan("png"));
$("undo").addEventListener("click", undo);
$("redo").addEventListener("click", redo);
$("view-in").addEventListener("click", () => setView(view + 1));
$("view-out").addEventListener("click", () => setView(view - 1));
$("view-fit").addEventListener("click", () => setView(0));
$("rev").textContent = `Version ${APP_VERSION}`;

// ---- Start ----
let stageSize = "";
new ResizeObserver(() => {
  const s = $("scroller"), size = `${s.offsetWidth}x${s.offsetHeight}`;
  if (size === stageSize) return;
  stageSize = size;
  fitView(); renderSoon();
}).observe($("scroller"));
fitView();
render();
commit();
sheetMap.loadOneway().then(() => { if (sheetMap.oneway) refreshSoon(); });
const loadWays = () => sheetMap.loadWays().then(() => { if (sheetMap.ways) refreshSoon(); });
loadWays();
if (map.loaded()) refreshSoon(0); else { setBusy("Karte wird geladen …"); map.once("load", () => refreshSoon(0)); }

if (fresh) {
  const w = $("welcome");
  w.showModal();
  $("welcome-search").addEventListener("submit", async (e) => { e.preventDefault(); if (await searchPlace($("welcome-input"), "welcome-msg")) w.close(); });
  $("welcome-skip").addEventListener("click", () => w.close());
  w.addEventListener("close", suggestSoon);
} else suggestSoon();

// Für die Browser-Tests und Hilfe-Bilder: Zustand lesen, ohne die Oberfläche nachzubauen
window.__ortsplan = { design: () => structuredClone(D), rects: () => structuredClone(rects), data: () => data, map, qrUrl: () => qrUrlOf(D), exportPlan };
