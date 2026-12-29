// Legende der OpenFireMap-Grundkarte für die Hilfe (Block :::legend in help/content/<sprache>/basemap.md).
//
// Die Muster werden beim Bauen aus dem Kartenstil selbst gezeichnet (src/js/basemap-style.js, basemap-icons.js):
// Farben, Breiten und Strichelung kommen aus denselben Ebenen wie auf der Karte, für Standard und Nacht. Ändert sich der
// Stil, stimmt die Legende ohne Handarbeit. Die Muster sind kleine SVGs nur mit Attributen (fill, stroke, …), weil die
// CSP der Hilfe keine style-Attribute erlaubt.
//
// Ein Eintrag im Markdown: "schlüssel | Bedeutung" je Zeile; die Kopfzeile kommt aus der Blockzeile
// ":::legend Standard | Nacht | Bedeutung". Unbekannte Schlüssel brechen den Build ab.

import { buildFireStyle, COLORS, NIGHT_COLORS } from '../src/js/basemap-style.js';
import { CROSSING_SIGNS, iconSvg, limitSign } from '../src/js/basemap-icons.js';
import { LIMIT_TEXT, withWays } from '../src/js/basemap-ways-style.js';

const W = 84; // Breite eines Musters in px
const ROW_H = 30; // Höhe, die hochkanten Zeichen der Bahnübergänge bekommen mehr
const CROSSING_W = 29; // wie auf der Karte bei Zoom 17

/**
 * Was ein Schlüssel zeigt:
 *   layers: Linienebenen des Stils (unten nach oben), gezeichnet bei Leaflet-Zoom `zoom`
 *   area:   Flächenfarbe (Schlüssel in COLORS), optional `line` als Rand
 *   icon:   Symbol aus basemap-icons.js
 *   sign:   Schild einer Grenze [Art, Text] aus basemap-icons.js
 *   limit:  Gewichtsgrenze als Text neben der Straße
 *   text:   Beschriftung (Farbe aus COLORS[text], Inhalt `sample`)
 */
export const LEGEND_ITEMS = {
  highway: { layers: ['road-casing-highway', 'road-fill-highway'] },
  primary: { layers: ['road-casing-primary', 'road-fill-primary'] },
  tertiary: { layers: ['road-casing-tertiary', 'road-fill-tertiary'] },
  minor: { layers: ['road-casing-minor', 'road-fill-minor'] },
  pedestrian: { layers: ['road-casing-pedestrian', 'road-fill-pedestrian'] },
  service: { layers: ['road-casing-service', 'road-fill-service'] },
  restricted: { layers: ['road-casing-minor', 'road-fill-minor', 'roads-restricted'] },
  sealed: { layers: ['ofm-ways-road-casing-service', 'ofm-ways-road-fill-service'] },
  track1: { layers: ['ofm-ways-track1'] },
  track2: { layers: ['ofm-ways-track2'] },
  track3: { layers: ['ofm-ways-track3'] },
  track4: { layers: ['ofm-ways-track4'] },
  track5: { layers: ['ofm-ways-track5'] },
  firm: { layers: ['ofm-ways-firm'] },
  fine: { layers: ['ofm-ways-fine'] },
  path: { layers: ['ofm-ways-path'] },
  faint: { layers: ['ofm-ways-faint'] },
  steps: { layers: ['ofm-ways-steps'] },
  bridge: { layers: ['bridge-casing-primary', 'bridge-fill-primary'] },
  'path-bridge': { layers: ['bridge-paths-casing', 'bridge-paths-fill', 'ofm-ways-bridge-path'] },
  tunnel: { layers: ['tunnel-casing-primary', 'tunnel-fill-primary'] },
  underpass: { layers: ['tunnel-ways-walls', 'ofm-ways-tunnel-path'], zoom: 18 },
  rail: { layers: ['rail', 'rail-dash'] },
  tram: { layers: ['tram'] },
  oneway: { icon: 'oneway-arrow', backdrop: ['road-casing-minor', 'road-fill-minor'] },
  'level-crossing': { icon: 'level-crossing' },
  ...Object.fromEntries(CROSSING_SIGNS.map(({ id }) => [id, { icon: id }])),
  height: { sign: ['height', '3,5 m'] },
  'height-unknown': { sign: ['height', '? m'] },
  weight: { sign: ['weight', '12 t'] },
  'weight-road': { limit: 'max. 12 t', layers: ['road-casing-minor', 'road-fill-minor'] },
  river: { layers: ['water-river'], zoom: 16 },
  stream: { layers: ['water-stream'], zoom: 16 },
  ditch: { layers: ['water-ditch'], zoom: 16 },
  water: { area: 'water' },
  pool: { area: 'poolFill', line: 'poolLine' },
  building: { area: 'building', line: 'buildingLine' },
  housenumber: { text: 'houseNumber', sample: '12a' },
  residential: { area: 'residential' },
  industrial: { area: 'industrial' },
  hospital: { area: 'hospital', line: 'hospitalLine' },
  school: { area: 'school', line: 'schoolLine' },
  forest: { area: 'forest' },
  green: { area: 'green' },
  farmland: { area: 'farmland' },
  cemetery: { area: 'cemetery' },
  'boundary-state': { layers: ['boundaries-state'], zoom: 12 },
  'poi-hospital': { icon: 'poi-hospital' },
  'poi-care': { icon: 'poi-care' },
  'poi-school': { icon: 'poi-school' },
  'poi-kita': { icon: 'poi-kita' },
  'poi-station': { icon: 'poi-station' },
  'poi-townhall': { icon: 'poi-townhall' },
  'poi-police': { icon: 'poi-police' },
  'poi-fuel': { icon: 'poi-fuel' },
  'poi-church': { icon: 'poi-church' },
};

const DEFAULT_ZOOM = 17;

/** Wert eines MapLibre-Ausdrucks bei MapLibre-Zoom z; nur Zahlen, Farben und interpolate über ["zoom"] */
export function evalAtZoom(expr, z) {
  if (!Array.isArray(expr) || expr[0] !== 'interpolate') return expr;
  const [, curve, input, ...stops] = expr;
  if (input?.[0] !== 'zoom') throw new Error(`Legende: unbekannter Ausdruck ${JSON.stringify(expr)}`);
  const base = curve[0] === 'exponential' ? curve[1] : 1;
  const pts = [];
  for (let i = 0; i < stops.length; i += 2) pts.push([stops[i], stops[i + 1]]);
  if (z <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const [z0, v0] = pts[i - 1];
    const [z1, v1] = pts[i];
    if (z <= z1) {
      const t = base === 1 ? (z - z0) / (z1 - z0) : (base ** (z - z0) - 1) / (base ** (z1 - z0) - 1);
      return v0 + (v1 - v0) * t;
    }
  }
  return pts.at(-1)[1];
}

const r1 = (n) => Math.round(n * 10) / 10;
const escapeAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Eine Linienebene als waagrechte SVG-Linie (Breite, Farbe, Strichelung und Abstand wie auf der Karte) */
function lineSvg(layer, z) {
  const p = layer.paint;
  const w = evalAtZoom(p['line-width'], z);
  const color = p['line-color'];
  const opacity = p['line-opacity'] === undefined ? 1 : evalAtZoom(p['line-opacity'], z);
  // MapLibre misst die Strichelung in Linienbreiten
  const dash = p['line-dasharray'] ? ` stroke-dasharray="${p['line-dasharray'].map((d) => r1(d * w)).join(' ')}"` : '';
  const op = opacity < 1 ? ` stroke-opacity="${r1(opacity * 100) / 100}"` : '';
  const one = (y) => `<line x1="0" y1="${r1(y)}" x2="${W}" y2="${r1(y)}" stroke="${color}" stroke-width="${r1(w)}"${dash}${op}/>`;
  if (p['line-gap-width'] !== undefined) {
    // zwei Linien links und rechts des Abstands (Tunnelwände)
    const gap = evalAtZoom(p['line-gap-width'], z);
    const off = gap / 2 + w / 2;
    return one(ROW_H / 2 - off) + one(ROW_H / 2 + off);
  }
  return one(ROW_H / 2);
}

function iconInline(id, night, h, H) {
  const w = h ? CROSSING_W : 20;
  const height = h ?? 20;
  return iconSvg(id, night)
    .replace(/^<svg[^>]*>/, (open) => open
      .replace(/\swidth="[^"]*"/, '').replace(/\sheight="[^"]*"/, '').replace(/\sxmlns="[^"]*"/, '')
      .replace('<svg', `<svg x="${(W - w) / 2}" y="${r1((H - height) / 2)}" width="${w}" height="${height}"`));
}

/** SVG-Muster eines Schlüssels für Standard (night=false) oder Nacht */
export function legendSwatch(key, night, style) {
  const item = LEGEND_ITEMS[key];
  if (!item) throw new Error(`Legende: unbekannter Schlüssel "${key}"`);
  const C = night ? NIGHT_COLORS : COLORS;
  const sign = CROSSING_SIGNS.find((c) => c.id === item.icon);
  const signH = sign && r1((sign.h / sign.w) * CROSSING_W);
  const H = sign ? Math.ceil(signH + 8) : ROW_H;
  const z = (item.zoom ?? DEFAULT_ZOOM) - 1; // Leaflet- in MapLibre-Zoom wie im Stil
  const byId = (id) => {
    const l = style.layers.find((x) => x.id === id);
    if (!l) throw new Error(`Legende: Ebene "${id}" fehlt im Kartenstil`);
    return l;
  };
  let inner = '';
  if (item.layers) inner = item.layers.map((id) => lineSvg(byId(id), z)).join('');
  if (item.backdrop) inner += item.backdrop.map((id) => lineSvg(byId(id), z)).join('');
  if (item.area) {
    const stroke = item.line ? ` stroke="${C[item.line]}" stroke-width="1.5"` : '';
    inner += `<rect x="6" y="3" width="${W - 12}" height="${H - 6}" rx="2" fill="${C[item.area]}"${stroke}/>`;
  }
  if (item.icon) inner += iconInline(item.icon, night, signH, H);
  if (item.sign) {
    const { w, h, body } = limitSign(...item.sign);
    inner += `<svg x="${(W - w) / 2}" y="${(H - h) / 2}" width="${w}" height="${h}">${body}</svg>`;
  }
  if (item.limit) {
    const c = night ? LIMIT_TEXT.night : LIMIT_TEXT.day;
    inner += `<text x="${W / 2}" y="${H - 1}" text-anchor="middle" font-family="sans-serif" font-size="9" fill="${c.color}" stroke="${c.halo}" stroke-width="3" paint-order="stroke">${escapeAttr(item.limit)}</text>`;
  }
  if (item.text) {
    inner += `<text x="${W / 2}" y="${H / 2 + 5}" text-anchor="middle" font-family="sans-serif" font-weight="600" font-size="13" fill="${C[item.text]}" stroke="${C.halo}" stroke-width="3" paint-order="stroke">${escapeAttr(item.sample)}</text>`;
  }
  return `<svg class="legend-swatch" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true" focusable="false"><rect width="${W}" height="${H}" fill="${C.earth}"/>${inner}</svg>`;
}

const EVERYWHERE = [[[[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]]]];
export const legendStyle = (night) => withWays(
  buildFireStyle({ pmtilesUrl: 'legend', glyphsUrl: 'legend', night }),
  { url: 'legend', coverage: { type: 'MultiPolygon', coordinates: EVERYWHERE } }, [-1, -1, 1, 1], night,
);

let styles = null;
const getStyles = () => (styles ??= {
  day: legendStyle(false),
  night: legendStyle(true),
});

/**
 * HTML-Tabelle zum Block :::legend.
 * @param {string} args Kopfzeile "Standard | Nacht | Bedeutung"
 * @param {string} inner Zeilen "schlüssel | Bedeutung (Markdown inline)"
 * @param {(s: string) => string} inline Markdown-Inline-Umwandlung
 */
export function renderLegend(args, inner, inline, file = 'legend') {
  const head = args.split('|').map((s) => s.trim());
  if (head.length !== 3 || head.some((h) => !h)) throw new Error(`${file}: :::legend braucht die Kopfzeile "Standard | Nacht | Bedeutung"`);
  const { day, night } = getStyles();
  const rows = inner.split('\n').map((l) => l.trim()).filter(Boolean).map((line) => {
    const m = line.match(/^([a-z0-9-]+)\s*\|\s*(.+)$/);
    if (!m) throw new Error(`${file}: Legendenzeile "${line}" hat nicht die Form "schlüssel | Bedeutung"`);
    const [, key, text] = m;
    if (!LEGEND_ITEMS[key]) throw new Error(`${file}: unbekannter Legendenschlüssel "${key}"`);
    return `<tr data-key="${key}"><td class="legend-cell">${legendSwatch(key, false, day)}</td><td class="legend-cell legend-night">${legendSwatch(key, true, night)}</td><td>${inline(text)}</td></tr>`;
  });
  return `<table class="legend-table"><thead><tr><th scope="col">${inline(head[0])}</th><th scope="col">${inline(head[1])}</th><th scope="col">${inline(head[2])}</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
}
