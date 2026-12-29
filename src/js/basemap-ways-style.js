// Wege nach Zustand für die Grundkarte "OpenFireMap": Feldwege Grad 1 bis 5, befestigte Wege, Pfade, kaum sichtbare Pfade,
// Treppen, dazu Bahnübergänge nach Sicherung, Durchfahrtshöhen und Gewichtsgrenzen. Quelle ist die Wege-Datei der Pipeline (basemap/ways.json), nicht die Protomaps-Datei. Rein, ohne Browser;
// Laden, Ein- und Ausbau in der laufenden Karte: basemap-ways.js.
//
// Zoomstufen wie in basemap-style.js in Leaflet-Stufen, Z() rechnet in MapLibre-Stufen um.
import { buildFireStyle, COLORS, IN_EDGE_AREA, NIGHT_COLORS } from "./basemap-style.js";
import { CROSSING_KINDS, LEVEL_CROSSING_ICON, LIMIT_ICON_PREFIX, crossingSignId } from "./basemap-icons.js";

const Z = (leafletZoom) => leafletZoom - 1;
export const WAYS_SRC = "ofm-ways";

/** Breite in px bei Leaflet-Zoom 13, 15 und 18 */
const width = ([z13, z15, z18]) => ["interpolate", ["exponential", 1.4], ["zoom"], Z(13), z13, Z(15), z15, Z(18), z18];
const get = (k) => ["get", k];
const isTrue = (k) => ["==", get(k), true];
const notTrue = (k) => ["!=", get(k), true];
const kindIs = (kind) => ["==", get("kind"), kind];

const isTrack = kindIs("track");
const isSealed = isTrue("sealed");
const isSealedTrack = ["all", isTrack, isSealed];
const isFaint = ["==", get("visibility"), "bad"];
// Befestigt, aber ohne eingetragene geschlossene Decke: Radweg ohne Angabe, Fußweg mit feinem Schotter
const isFirm = ["any", kindIs("cycleway"), isTrue("firm")];
const isWalk = ["all", ["!", isTrack], ["!", kindIs("steps")]];
const isOpenWalk = ["all", isWalk, ["!", isFaint], ["!", kindIs("sidewalk")]];
// Ohne Angabe wie Grad 3, die Mitte (Vorgabe: gleich wie MissingMile); Hilfe und Legende sagen das dazu
const grade = (g) => ["all", isTrack, notTrue("sealed"), ["==", ["coalesce", get("grade"), 3], g]];

/**
 * Aussehen je Zustand, dieselben Werte wie in MissingMile (prototype/basemap/ways.mjs, LOOKS), damit Wege in beiden
 * Karten gleich aussehen: dort und hier gemeinsam ändern. Unterscheidbar an Breite und Strichelung, nicht nur an der Farbe:
 * je schlechter der Weg, desto dünner und lückenhafter die Linie. Gleichmäßige Stufen, weil der Grad entlang eines Weges
 * oft wechselt. Durchgezogen heißt geschlossene Decke. Ein gestrichelter Feldweg wird nie durchgezogen: Das sähe aus wie eine Straße; mit geschlossener Decke wird er eine (sealedLayers).
 */
export const WAY_CLASSES = [
  { id: "faint", filter: ["all", isWalk, isFaint], color: "wayPath", minzoom: 15, w: [0.5, 1.1, 2.4], dash: [0.8, 3] },
  { id: "path", filter: ["all", isOpenWalk, ["!", isFirm], ["!", isSealed]], color: "wayPath", minzoom: 15, w: [0.6, 1.3, 2.8], dash: [2.2, 1.5] },
  { id: "steps", filter: kindIs("steps"), color: "wayPath", minzoom: 15, w: [1, 2.6, 6], dash: [0.35, 0.35] },
  { id: "track5", filter: grade(5), color: "wayTrack", minzoom: 13, w: [0.7, 1.3, 2.8], dash: [1, 2.2] },
  { id: "track4", filter: grade(4), color: "wayTrack", minzoom: 13, w: [0.9, 1.8, 3.8], dash: [2.2, 1.6] },
  { id: "track3", filter: grade(3), color: "wayTrack", minzoom: 13, w: [1.1, 2.4, 4.9], dash: [3.4, 1.3] },
  { id: "track2", filter: grade(2), color: "wayTrack", minzoom: 13, w: [1.4, 2.9, 5.8], dash: [4.8, 1.2] },
  { id: "track1", filter: grade(1), color: "wayTrack", minzoom: 13, w: [1.6, 3.4, 6.6], dash: [6.5, 1.2] },
  { id: "sidewalk", filter: ["all", kindIs("sidewalk"), ["!", isFaint]], color: "wayFirm", minzoom: 15, w: [0.4, 0.8, 1.8] },
  { id: "fine", filter: ["all", isOpenWalk, isFirm, ["!", isSealed]], color: "wayFirm", minzoom: 15, w: [0.6, 1.3, 2.8], dash: [5, 1.3] },
  { id: "firm", filter: ["all", isOpenWalk, isSealed], color: "wayFirm", minzoom: 15, w: [0.6, 1.3, 2.8] },
];

/** Was die Grundkarte unter jeden Weg auf Brücken und in Unterführungen legt */
const UNDER = [["bridge-", "bridge-paths-casing"], ["bridge-", "bridge-paths-fill"], ["tunnel-", "tunnel-ways-walls"]];

/** Ebenen der Grundkarte, die unsere Wege und Bahnübergänge ganz oder zum Teil ersetzen, siehe keptIn(). */
export const REPLACED_LAYERS = ["paths", "tracks", "tunnel-tracks", "tunnel-paths", "bridge-paths", "bridge-tracks", "level-crossings", ...UNDER.map(([, id]) => id)];

const detail = get("kind_detail");
// Die Grundkarte zeichnet auch Fußgängerzonen, Stege, Bussteige, Busspuren und Ähnliches als Weg. Die
// Wege-Datei kennt sie nicht (ausgezählt in 12 Städten, 28.12.2026), sie müssen stehen bleiben.
const NOT_IN_FILE = ["any", ["==", get("kind"), "other"], ["in", detail, ["literal", ["pedestrian", "corridor", "platform", "pier"]]]];
// Belag und Wände: für Feldwege aus der Wege-Datei, denn asphaltierte bekommen wie Zufahrten keine. Die Grundkarte kann
// sie nicht unterscheiden. Für Fuß- und Radwege bleiben sie, wie sie sind.
const NOT_TRACK = ["!=", detail, "track"];
const keptIn = (id) => (UNDER.some(([, under]) => under === id) ? NOT_TRACK : id.endsWith("paths") ? NOT_IN_FILE : null); // Feldwege und Bahnübergänge: alle ersetzt

const PLACES = {
  "": [notTrue("bridge"), notTrue("tunnel")],
  "bridge-": [isTrue("bridge"), notTrue("tunnel")],
  "tunnel-": [isTrue("tunnel")],
};

const classLayers = (C, place) => WAY_CLASSES.map((c) => ({
  id: `${WAYS_SRC}-${place}${c.id}`, type: "line", source: WAYS_SRC, "source-layer": "ways", minzoom: Z(c.minzoom),
  filter: ["all", c.filter, ...PLACES[place]],
  layout: { "line-cap": c.dash ? "butt" : "round", "line-join": "round" },
  paint: {
    "line-color": C[c.color], "line-width": width(c.w),
    ...(place === "tunnel-" ? { "line-opacity": 0.8 } : {}), ...(c.dash ? { "line-dasharray": c.dash } : {}),
  },
}));

/**
 * Feldwege mit geschlossener Decke (Asphalt, Beton, Pflaster) sehen aus wie Zufahrten (highway=service): dieselben Ebenen
 * der Grundkarte mit der Wege-Datei als Quelle (schon ab der Zoomstufe der übrigen Feldwege), jede gleich über ihrem Vorbild, damit Ränder und Füllungen verschmelzen.
 */
const sealedLayers = (base) => [["road", ""], ["bridge", "bridge-"], ["tunnel", "tunnel-"]].flatMap(([pass, place]) => ["casing", "fill"].map((part) => {
  const model = base.find((l) => l.id === `${pass}-${part}-service`);
  return { after: model.id, layers: [{ ...model, id: `${WAYS_SRC}-${model.id}`, source: WAYS_SRC, "source-layer": "ways", minzoom: Z(13), filter: ["all", isSealedTrack, ...PLACES[place]] }] };
}));

/** Brückenbelag und Tunnelwände der übrigen Feldwege, unverändert aus der Grundkarte */
const underLayers = (base) => UNDER.map(([place, id]) => ({
  after: id,
  layers: [{ ...base.find((l) => l.id === id), id: `${WAYS_SRC}-${id}`, source: WAYS_SRC, "source-layer": "ways", filter: ["all", isTrack, ["!", isSealed], ...PLACES[place]] }],
}));

/** Eigene Ebenen, die schon Kontur, Füllung oder Wand sind und auf dem Luftbild keinen hellen Rand brauchen */
export const hasOwnEdge = (id) => /-(casing|fill|walls)(-|$)/.test(id);

const baseLayers = (night) => buildFireStyle({ pmtilesUrl: "", glyphsUrl: "", hillshade: false, night }).layers;

/**
 * Bahnübergänge nach Sicherung, sonst wie die Ebene der Grundkarte: In den weiten Zoomstufen steht überall das Kreuz im
 * Kreis, ab Zoom 17 (auf Papier ab 16) das Andreaskreuz mit Schranke und Lampe. "Ohne Schranke" und "nicht bekannt" sehen
 * gleich aus (Nutzervorgabe 29.12.2026), Legende und Hilfe nennen darum immer beides. Eine Lampe steht nur, wo sie
 * eingetragen ist. Das Kreuz hat die Form des Landes (IN_EDGE_AREA). OSM hat je Gleis einen Punkt, nur einer bleibt stehen (icon-padding der Grundkarte): der mit bekannter
 * Sicherung, bei Widerspruch die schwächere, bei gleicher der mit Lampe. Reine Fußgänger-Übergänge erst ab Zoom 17 und kleiner.
 */
function crossingLayers(base, print) {
  const model = base.find((l) => l.id === "level-crossings");
  const signs = (light, edge) => ["match", get("barrier"), ...CROSSING_KINDS.filter((k) => k !== "none").flatMap((k) => [k, crossingSignId(k, light, edge)]), crossingSignId("none", light, edge)];
  const hasLight = ["==", get("light"), true];
  const byLight = (edge) => ["case", hasLight, signs(true, edge), signs(false, edge)];
  const layer = (id, kind, extra, layout) => ({
    ...model, id: `${WAYS_SRC}-${id}`, source: WAYS_SRC, "source-layer": "crossings", filter: ["==", get("kind"), kind], ...extra,
    layout: {
      ...model.layout,
      "icon-image": ["step", ["zoom"], LEVEL_CROSSING_ICON.id, Z(print ? 16 : 17), ["case", IN_EDGE_AREA, byLight(true), byLight(false)]],
      "symbol-sort-key": ["-", ["match", get("barrier"), "no", 0, "half", 1, "yes", 2, "gate", 3, "double_half", 4, "full", 5, 6], ["case", hasLight, 0.5, 0]],
      ...layout,
    },
  });
  const layers = [
    layer("crossings-foot", "foot", { minzoom: Z(17) }, { "icon-size": ["interpolate", ["linear"], ["zoom"], Z(17), 0.8, Z(19), 1.1] }),
    layer("crossings", "road"),
  ];
  if (!print) return layers;
  // Auf Papier hat der Hydrant Vorrang, die Zeichen sind aber hoch: darum kleiner als am Bildschirm (rund 5 mm breit), erst an
  // die Stelle, dann darüber, zuletzt nur das Kreuz im Kreis (an der Stelle oder darüber), damit kein Übergang ganz fehlt.
  // Alle Plätze ragen ineinander, darum erscheint je Übergang genau einer (spätere Ebenen bekommen zuerst Platz).
  const small = layers.map((l) => ({ ...l, id: `${l.id}-small`, layout: { ...l.layout, "icon-image": LEVEL_CROSSING_ICON.id } }));
  const compact = layers.map((l) => ({ ...l, layout: { ...l.layout, "icon-size": ["interpolate", ["linear"], ["zoom"], Z(15), 0.9, Z(15.99), 1.05, Z(16), 0.8, Z(19), 1.1] } }));
  return [...small.map(moveUp), ...small, ...compact.map(moveUp), ...compact];
}

// ---- Durchfahrtshöhen und Gewichtsgrenzen ----

/** Was sich einzeln schalten lässt; jeder Eintrag hat einen Schalter (basemap-limits.js) und Ebenen in limitLayers(). */
/**
 * Druckfassung eines Zeichens für den Fall, dass seine Stelle belegt ist: gleich darüber. Der untere Rand ragt in den
 * Platz des Zeichens an der richtigen Stelle (steht es dort, entfällt dieses), aber nicht bis zum Hydranten in der Mitte.
 */
const moveUp = (l) => ({ ...l, id: `${l.id}-up`, layout: { ...l.layout, "icon-anchor": "bottom", "icon-offset": [0, -12], "icon-padding": [2, 2, 5, 2] } });

export const LIMITS = ["height", "weight"];
/** Ebenen mit Bahnübergängen im Ortsplan: erst die eigenen, zuletzt die der Grundkarte */
export const CROSSING_LAYERS = [...["crossings", "crossings-foot"].flatMap((id) => ["", "-up", "-small", "-small-up"].map((place) => `${WAYS_SRC}-${id}${place}`)), "level-crossings"];
export const limitLayerIds = (limit, print = false) => limitLayers(false, print).map((l) => l.id).filter((id) => id.startsWith(`${WAYS_SRC}-${limit}-`));
/** Gewichtsgrenze einer Straße: zurückhaltender als das Schild auf Brücken */
export const LIMIT_TEXT = { day: { color: "#9c4650", halo: "#ffffff" }, night: { color: "#dba09c", halo: "#171d20" } };
// Höhere Durchfahrten passen für jedes Feuerwehrfahrzeug, leichtere Fahrzeuge als 40 t trifft eine höhere Grenze nicht
const MAX_HEIGHT_M = 4.5;
const MAX_WEIGHT_T = 40;

/**
 * Höhe und Gewicht als kleine Schilder (Nutzervorgabe 28.12.2026), hell und nachts gleich. Gewichte nur auf Brücken
 * (`bridge`): Entlang langer Straßen waren sie zu auffällig, dort steht ab Zoom 17 kleiner Text neben der Fahrbahn. "low" heißt: niedriger als
 * üblich, Höhe nicht ausgeschildert, darum "? m" statt einer erfundenen Zahl. Straßen ohne Eintrag können trotzdem eine
 * Grenze haben (steht in der Hilfe). Dezimalkomma wie auf den Schildern vor Ort (DACHLiLu), nicht nach App-Sprache.
 * Ein Schild ist ein fertiges Bild (limitSign, nachgeliefert in basemap-ways.js), kein Text: Text auf einer Linie, die
 * kürzer ist als er selbst, lässt MapLibre weg, also gerade auf Brücken und in Unterführungen.
 * "line" setzt es in die Mitte des Abschnitts, "repeat" wiederholt die Höhe nah herangezoomt auf langen Straßen.
 * Reihenfolge: spätere Ebenen bekommen zuerst Platz, also Höhe vor Gewicht, bei gleicher Art der strengere Wert.
 * print (Ortsplan): Auf Papier kann niemand hineinzoomen. Schilder erscheinen dort eine Stufe früher, und steht ein
 * Hydrant auf der Stelle, rückt das Schild darüber (`-up`), statt zu fehlen.
 */
function limitLayers(night, print = false) {
  const at = (zoom) => Z(print ? zoom - 1 : zoom);
  const isLine = ["==", ["geometry-type"], "LineString"];
  const number = (k) => ["number-format", get(k), { locale: "de", "max-fraction-digits": 2 }];
  const from = (zoom) => [">=", ["zoom"], at(zoom)];
  const road = ["coalesce", get("road"), ""];
  const isMain = ["in", road, ["literal", ["motorway", "trunk", "primary", "secondary", "tertiary"]]];
  const placement = {
    line: { "symbol-placement": "line-center" },
    repeat: { "symbol-placement": "line", "symbol-spacing": 400, "icon-padding": 24 },
    point: {},
  };
  const sign = (limit, geo, minzoom, filter, text) => ({
    id: `${WAYS_SRC}-${limit}-${geo}`, type: "symbol", source: WAYS_SRC, "source-layer": "limits", minzoom: at(minzoom),
    filter: ["all", geo === "point" ? ["!", isLine] : isLine, filter],
    layout: {
      "icon-image": ["concat", `${LIMIT_ICON_PREFIX}${limit}:`, text], "icon-rotation-alignment": "viewport",
      "icon-size": ["interpolate", ["linear"], ["zoom"], Z(15), 0.9, Z(17), 1, Z(19), 1.2],
      "symbol-sort-key": ["coalesce", get(limit), 99], ...placement[geo],
    },
  });

  const hasWeight = ["all", ["has", "weight"], ["<=", get("weight"), MAX_WEIGHT_T]];
  const tonnes = ["concat", number("weight"), " t"];
  const text = night ? LIMIT_TEXT.night : LIMIT_TEXT.day;
  const weightOnRoad = {
    id: `${WAYS_SRC}-weight-road`, type: "symbol", source: WAYS_SRC, "source-layer": "limits", minzoom: at(17),
    filter: ["all", isLine, notTrue("bridge"), hasWeight],
    layout: {
      "symbol-placement": "line", "symbol-spacing": 600, "text-field": ["concat", "max. ", tonnes], "text-font": ["Noto Sans Regular"],
      "text-size": ["interpolate", ["linear"], ["zoom"], Z(17), 9, Z(19), 11], "text-offset": [0, 1.2], "text-padding": 4,
    },
    paint: { "text-color": text.color, "text-halo-color": text.halo, "text-halo-width": 1.5 },
  };
  // Hauptstraßen ab Zoom 15, übrige Straßen ab 16, Zufahrten und Durchfahrten ohne Zahl ab 17
  const known = ["all", ["has", "height"], ["<=", get("height"), MAX_HEIGHT_M], ["any", from(17), isMain, ["all", from(16), ["!=", road, "service"]]]];
  const unknown = ["all", ["!", ["has", "height"]], isTrue("low"), from(17)];
  const height = (geo, minzoom) => sign("height", geo, minzoom, ["any", known, unknown], ["case", ["has", "height"], ["concat", number("height"), " m"], "? m"]);

  const signs = [
    sign("weight", "point", 17, ["all", hasWeight, [">=", get("weight"), 3.5]], tonnes),
    sign("weight", "line", 16, ["all", hasWeight, isTrue("bridge")], tonnes),
    height("repeat", 18), height("point", 15), height("line", 15),
  ];
  return [weightOnRoad, ...(print ? signs.filter((l) => l.layout["symbol-placement"] !== "line").map(moveUp) : []), ...signs];
}

/**
 * Wege in Paketen, jedes gleich über der Ebene `after` der Grundkarte: am Boden unter den Straßen, im Tunnel und auf
 * Brücken über dem, was sie kreuzen (sonst wäre der Durchgang unter der Fahrbahn nicht zu sehen).
 */
export function wayPlacements(night = false, print = false) {
  const C = night ? NIGHT_COLORS : COLORS;
  const base = baseLayers(night);
  return [
    { after: "tracks", layers: classLayers(C, "") },
    { after: "tunnel-paths", layers: classLayers(C, "tunnel-") },
    { after: "bridge-paths", layers: classLayers(C, "bridge-") },
    ...sealedLayers(base),
    ...underLayers(base),
    // Über allen Namen (eine fehlende Grenze wiegt schwerer als ein fehlender Straßenname), unter den Bahnübergängen
    { after: "places-locality", layers: limitLayers(night, print) },
    { after: "level-crossings", layers: crossingLayers(base, print) },
  ];
}

// ---- Grenze des Datenbereichs ----
// clipRing und coverageFilter: übernommen aus MissingMile (github.com/FrnkMrz/MissingMile, prototype/basemap/ways.mjs,
// Stand e50d58a, dort AGPL-3.0). Der Urheber Frank März stellt den Code hier zusätzlich unter der MIT-Lizenz bereit
// (Freigabe vom 28.12.2026). Angepasst: Löcher in den Flächen, eigene Schreibweise.

/** Schneidet einen Ring auf ein Rechteck [west, süd, ost, nord] zu, eine Seite nach der anderen. */
export function clipRing(ring, box) {
  let out = ring;
  for (const [axis, limit, sign] of [[0, box[0], 1], [1, box[1], 1], [0, box[2], -1], [1, box[3], -1]]) {
    const inside = (p) => (p[axis] - limit) * sign >= 0;
    const next = [];
    out.forEach((p, i) => {
      const q = out[(i || out.length) - 1];
      if (inside(p) !== inside(q)) {
        const t = (limit - q[axis]) / (p[axis] - q[axis]);
        next.push(axis ? [q[0] + (p[0] - q[0]) * t, limit] : [limit, q[1] + (p[1] - q[1]) * t]);
      }
      if (inside(p)) next.push(p);
    });
    out = next;
  }
  return out;
}

const area = (ring) => Math.abs(ring.reduce((sum, p, i) => { const q = ring[(i || ring.length) - 1]; return sum + q[0] * p[1] - p[0] * q[1]; }, 0) / 2);

/**
 * Welche Wege der Grundkarte im Rechteck noch gebraucht werden: true = alle (keine Daten hier), false = keine, sonst ein
 * Filter für die Wege jenseits der Grenze. Die Fläche wird vorher zugeschnitten, sonst prüfte MapLibre jeden Weg gegen
 * Tausende Grenzpunkte.
 * @param {{coordinates:number[][][][]}} coverage MultiPolygon aus der Zeigerdatei
 * @param {number[]} box [west, süd, ost, nord]
 */
export function coverageFilter(coverage, box) {
  const full = (box[2] - box[0]) * (box[3] - box[1]);
  const solid = (ring) => ring.length > 2 && area(ring) > full * 1e-9;
  const parts = coverage.coordinates
    .map((poly) => poly.map((ring) => clipRing(ring.slice(0, -1), box)))
    .filter(([outer]) => solid(outer))
    .map(([outer, ...holes]) => [outer, ...holes.filter(solid)]);
  if (!parts.length) return true;
  if (parts.some((p) => p.length === 1 && area(p[0]) > full * (1 - 1e-9))) return false;
  return ["!", ["within", { type: "MultiPolygon", coordinates: parts.map((p) => p.map((r) => [...r, r[0]])) }]];
}

/** Filter einer ersetzten Ebene der Grundkarte: own ist ihr eigener Filter, extra das Ergebnis von coverageFilter. */
export function narrowFilter(id, own, extra) {
  const kept = keptIn(id);
  if (extra === true) return own;
  if (extra === false) return kept ? ["all", own, kept] : false;
  return ["all", own, kept ? ["any", kept, extra] : extra];
}

/** Rechteck mit Rand auf allen Seiten, damit bei kleinen Bewegungen nichts neu berechnet wird. */
export function paddedBox({ west, south, east, north }) {
  const dx = east - west, dy = north - south;
  return [west - dx / 2, south - dy / 2, east + dx / 2, north + dy / 2];
}
export const boxContains = (box, b) => Boolean(box) && b.west >= box[0] && b.south >= box[1] && b.east <= box[2] && b.north <= box[3];

/**
 * Fertiger Stil mit Wegen, ohne den übergebenen zu verändern (Ortsplan).
 * @param {object} style Feuerwehr-Stil
 * @param {{url:string, coverage:object}} source aus loadWaysSource()
 * @param {number[]} box gezeichneter Bereich
 * @param {string[]} limits welche Grenzen erscheinen (aus LIMITS)
 */
export function withWays(style, source, box, night = false, limits = []) {
  const extra = coverageFilter(source.coverage, box);
  const added = new Map();
  const shown = new Set(limits.flatMap((limit) => limitLayerIds(limit, true)));
  for (const { after, layers } of wayPlacements(night, true)) added.set(after, [...(added.get(after) ?? []), ...layers.filter((l) => l["source-layer"] !== "limits" || shown.has(l.id))]);
  return {
    ...style,
    sources: { ...style.sources, [WAYS_SRC]: waysSourceSpec(source) },
    layers: style.layers.flatMap((l) => {
      const base = REPLACED_LAYERS.includes(l.id) ? { ...l, filter: narrowFilter(l.id, l.filter, extra) } : l;
      return [base, ...(added.get(l.id) ?? [])];
    }),
  };
}

/** Der Stil ohne Wege: eigene Ebenen und Quelle weg, die ersetzten Ebenen wieder mit ihrem vollen Filter. */
export function withoutWays(style) {
  if (!style.sources?.[WAYS_SRC]) return style;
  const sources = Object.fromEntries(Object.entries(style.sources).filter(([id]) => id !== WAYS_SRC));
  const own = new Map(baseLayers(false).map((l) => [l.id, l.filter]));
  return {
    ...style,
    sources,
    layers: style.layers.filter((l) => l.source !== WAYS_SRC).map((l) => (REPLACED_LAYERS.includes(l.id) ? { ...l, filter: own.get(l.id) } : l)),
  };
}

export const waysSourceSpec = ({ url }) => ({ type: "vector", url: `pmtiles://${url}`, attribution: "" });
