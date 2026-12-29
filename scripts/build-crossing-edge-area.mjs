#!/usr/bin/env node
/**
 * Erzeugt src/js/coverage/crossing-edge.js: das Gebiet, in dem das Andreaskreuz einen roten Rand hat (Österreich, Schweiz,
 * Liechtenstein, Luxemburg). Nur von Hand und selten nötig (neue Bahnübergänge direkt an der Grenze): fragt einmal Overpass.
 * Die Grenze ist nur nahe an Bahnübergängen genau (5 m) und wird mit dem Abstand gröber: Die Karte prüft allein Bahnübergänge.
 * Bricht ab, wenn ein Übergang durch das Vereinfachen im falschen Land läge.
 *   node scripts/build-crossing-edge-area.mjs
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ENDPOINT = 'https://overpass-api.de/api/interpreter';
const RELATIONS = [16239, 51701, 1155955, 2171347]; // AT, CH, LI, LU
const FINE_M = 5, COARSE_M = 2000, SHARE = 0.3; // Toleranz: 30 % des Abstands zum nächsten Übergang, in diesen Grenzen
const QUERY = `[out:json][timeout:180];
(${RELATIONS.map((id) => `relation(${id});`).join('')})->.r;
.r out body;
way(r.r)->.w;
.w out geom;
node(around.w:2500)[railway~"^(level_crossing|crossing)$"];
out skel;`;

const KX = 111320 * Math.cos((47.8 * Math.PI) / 180), KY = 110574; // Meter je Grad, für diese Breiten genau genug
const toSegment = ([px, py], [ax, ay], [bx, by]) => {
  const dx = (bx - ax) * KX, dy = (by - ay) * KY, x = (px - ax) * KX, y = (py - ay) * KY;
  const t = Math.max(0, Math.min(1, (x * dx + y * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - t * dx, y - t * dy);
};
const inRing = ([x, y], ring) => ring.reduce((hit, [ax, ay], i) => {
  const [bx, by] = ring[(i || ring.length) - 1];
  return (ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !hit : hit;
}, false);

/** Setzt Wege an gemeinsamen Endpunkten zu geschlossenen Ringen zusammen */
function stitch(ways) {
  const rest = new Set(ways), rings = [];
  const key = (p) => p.join();
  while (rest.size) {
    const first = rest.values().next().value;
    rest.delete(first);
    const ring = [...first];
    while (key(ring[0]) !== key(ring.at(-1))) {
      const next = [...rest].find((w) => key(w[0]) === key(ring.at(-1)) || key(w.at(-1)) === key(ring.at(-1)));
      if (!next) throw new Error(`Grenze ist nicht geschlossen bei ${ring.at(-1)}`);
      rest.delete(next);
      ring.push(...(key(next[0]) === key(ring.at(-1)) ? next : [...next].reverse()).slice(1));
    }
    rings.push(ring);
  }
  return rings;
}

/** Douglas-Peucker mit eigener Toleranz je Punkt */
function simplify(points, tolerance) {
  const keep = new Set([0, points.length - 1]), stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let worst = 1, at = -1;
    for (let i = a + 1; i < b; i++) {
      const d = toSegment(points[i], points[a], points[b]) / tolerance[i];
      if (d > worst) { worst = d; at = i; }
    }
    if (at >= 0) { keep.add(at); stack.push([a, at], [at, b]); }
  }
  return points.filter((_, i) => keep.has(i));
}

const response = await fetch(ENDPOINT, { method: 'POST', body: new URLSearchParams({ data: QUERY }), headers: { 'User-Agent': 'OpenFireMap build script' } });
if (!response.ok) throw new Error(`Overpass: HTTP ${response.status}`);
const { elements, osm3s } = await response.json();
const uses = new Map();
for (const r of elements.filter((e) => e.type === 'relation')) {
  for (const ref of new Set(r.members.filter((m) => m.type === 'way').map((m) => m.ref))) uses.set(ref, (uses.get(ref) ?? 0) + 1);
}
if (elements.filter((e) => e.type === 'relation').length !== RELATIONS.length) throw new Error('Es fehlt ein Land');
// Grenzen zwischen den vier Ländern fallen weg
const ways = elements.filter((e) => e.type === 'way' && uses.get(e.id) === 1).map((w) => w.geometry.map((p) => [p.lon, p.lat]));
const crossings = elements.filter((e) => e.type === 'node').map((n) => [n.lon, n.lat]);
const areaKm2 = (ring) => Math.abs(ring.reduce((s, p, i) => { const q = ring[(i || ring.length) - 1]; return s + q[0] * p[1] - p[0] * q[1]; }, 0) / 2) * KX * KY / 1e6;

const exact = stitch(ways);
const rings = exact.map((ring) => {
  const tolerance = ring.map((p) => {
    const nearest = crossings.reduce((d, c) => Math.min(d, Math.hypot((c[0] - p[0]) * KX, (c[1] - p[1]) * KY)), Infinity);
    return Math.min(COARSE_M, Math.max(FINE_M, nearest * SHARE));
  });
  // Ring an der entferntesten Stelle teilen, sonst hat die Vereinfachung keine Grundlinie
  const far = ring.reduce((best, p, i) => (Math.hypot(p[0] - ring[0][0], p[1] - ring[0][1]) > Math.hypot(ring[best][0] - ring[0][0], ring[best][1] - ring[0][1]) ? i : best), 0);
  return [...simplify(ring.slice(0, far + 1), tolerance.slice(0, far + 1)), ...simplify(ring.slice(far), tolerance.slice(far)).slice(1)]
    .map((p) => p.map((v) => +v.toFixed(5)));
});
// Ausklaven (Büsingen, Campione) haben keinen Bahnübergang und fallen weg, ebenso Ringe, die beim Vereinfachen verschwinden
const isHole = (i) => exact.some((other, j) => j !== i && inRing(exact[i][0], other));
const area = rings.filter((ring, i) => ring.length > 3 && !isHole(i));
const inExact = (c) => exact.filter((ring) => inRing(c, ring)).length % 2 === 1;
const wrong = crossings.filter((c) => inExact(c) !== area.some((ring) => inRing(c, ring)));
console.log(`${exact.length} Ringe (${exact.map((r) => `${Math.round(areaKm2(r))} km²`).join(', ')}), ${area.flat().length} Punkte, ${crossings.length} Übergänge geprüft, ${wrong.length} falsch`);
if (wrong.length) throw new Error(`Falsch zugeordnet: ${wrong.slice(0, 5).join(' | ')}`);

writeFileSync(fileURLToPath(new URL('../src/js/coverage/crossing-edge.js', import.meta.url)), `/**
 * Gebiet, in dem das Andreaskreuz einen roten Rand hat: Österreich, Schweiz, Liechtenstein und Luxemburg.
 * Generiert von scripts/build-crossing-edge-area.mjs, nicht von Hand ändern.
 * Quelle: Landesgrenzen aus OpenStreetMap (© OpenStreetMap contributors, ODbL), Stand ${osm3s.timestamp_osm_base.slice(0, 10)}
 * Genau (${FINE_M} m) nur nahe an Bahnübergängen, sonst bis ${COARSE_M} m daneben: für nichts anderes verwenden.
 */
export const CROSSING_EDGE_AREA = { type: "MultiPolygon", coordinates: [
${area.map((ring) => `  [${JSON.stringify(ring)}],`).join('\n')}
] };
`);
