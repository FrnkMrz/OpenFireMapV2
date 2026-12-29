// Strassenverzeichnis des Planblatts (streetIndex): Pixel -> mm -> Planquadrat.
// Deckt den Codepfad ab, der live mit „CSS_PX_PER_MM is not defined“ scheiterte (fehlender Import).
import { test } from "vitest";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { crossingLegend, streetIndex } from "../../src/js/ortsplan/sheet.js";
import { buildStyle, CSS_PX_PER_MM } from "../../src/js/ortsplan/style.js";

// Fake-Karte: Koordinaten sind direkt mm, project() rechnet sie in CSS-Pixel um.
function fakeMap(features) {
  return {
    querySourceFeatures: () => features,
    project: ([x, y]) => ({ x: x * CSS_PX_PER_MM, y: y * CSS_PX_PER_MM }),
  };
}
const road = (name, kind, coordinates, extra = {}) => ({
  properties: { name, kind, ...extra },
  geometry: { type: "LineString", coordinates },
});

test("streetIndex ordnet benannte Strassen ihren Planquadraten zu", () => {
  const map = fakeMap([
    road("Hauptstraße", "major_road", [[5, 10], [95, 10]]),
    road("Bachweg", "minor_road", [[30, 60], [30, 90]]),
    road("Spielstraße", "other", [[30, 60], [30, 90]], { kind_detail: "living_street" }),
    road("Sonstiger Weg", "other", [[30, 60], [30, 90]]),
    road("Tunnelweg", "minor_road", [[5, 5], [95, 5]], { is_tunnel: true }),
    road("Feldweg", "path", [[5, 5], [95, 5]]),
  ]);
  const { entries, cols, rows } = streetIndex(map, { w: 100, h: 100 }, 25);
  assert.equal(cols, 4);
  assert.equal(rows, 4);
  assert.deepEqual(entries.map((e) => e.name), ["Bachweg", "Hauptstraße", "Spielstraße"]);
  for (const e of entries) assert.ok(e.cells.length > 0, `${e.name} ohne Planquadrat`);
});

test("Lint-Skript quotet das Muster, damit auch Unterordner wie src/js/ortsplan geprüft werden", () => {
  const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
  assert.match(pkg.scripts.lint, /eslint\s+(["'])src\/\*\*\/\*\.js\1/);
});

test("OpenFireMap-Feuerwehr-Stil ist Standard im Ortsplan und enthält Feuerwehr-Features für den Druck", () => {
  const orig = globalThis.location;
  globalThis.location = { origin: "https://openfiremap.org" };
  try {
    const ofm = buildStyle({ scale: 4000, pmtilesUrl: "https://pipeline.openfiremap.org/basemap/de.pmtiles", ofmUrl: "https://pipeline.openfiremap.org/data.pmtiles" });
    const ids = new Set(ofm.layers.map((l) => l.id));
    assert.ok(ofm.sources.p && ofm.sources.ofm, "Quellen p und ofm vorhanden");
    for (const id of ["bg", "poi-hospital", "poi-school", "level-crossings", "tracks", "roads-restricted", "water-pool", "oneway-arrows", "buildings-print-outline", "boundaries"]) {
      assert.ok(ids.has(id), `Ebene ${id} fehlt im Feuerwehr-Stil`);
    }
    const minorLabels = ofm.layers.find((l) => l.id === "road-labels-minor");
    const majorLabels = ofm.layers.find((l) => l.id === "road-labels-major");
    const houseNumbers = ofm.layers.find((l) => l.id === "housenumbers");
    const onewayArrows = ofm.layers.find((l) => l.id === "oneway-arrows");
    assert.equal(minorLabels.minzoom, 0);
    assert.equal(majorLabels.minzoom, 0);
    assert.equal(typeof minorLabels.layout["text-letter-spacing"], "number");
    assert.equal(typeof minorLabels.layout["text-size"], "number");
    assert.equal(houseNumbers.minzoom, 0, "Hausnummern auch bei 1:4.000 sichtbar");
    assert.equal(onewayArrows.minzoom, 0, "Einbahnpfeile auch bei 1:4.000 sichtbar");
    const plain = buildStyle({ scale: 4000, mapStyle: "plan", pmtilesUrl: "https://pipeline.openfiremap.org/basemap/de.pmtiles" });
    assert.ok(plain.layers.some((l) => l.id === "road-labels"), "Schlichter Stil bleibt weiter verfügbar");
  } finally {
    globalThis.location = orig;
  }
});

test("Bahnübergänge in der Legende: nur gezeichnete Arten, das Kreuz allein nie als „ohne Schranke“", () => {
  const map = (...drawn) => ({
    getLayer: () => ({}),
    queryRenderedFeatures: () => drawn.map(([id, icon]) => ({ layer: { id, layout: { "icon-image": icon } } })),
  });
  const texts = (...drawn) => crossingLegend(map(...drawn)).map((l) => l.text);
  assert.deepEqual(texts(), []);
  assert.deepEqual(texts(["ofm-ways-crossings", "crossing-full"], ["ofm-ways-crossings-foot", "crossing-full"], ["ofm-ways-crossings", "crossing-half-light"]), ["Bahnübergang: Halbschranke mit Lichtzeichen", "Bahnübergang: Vollschranke"]);
  assert.deepEqual(texts(["ofm-ways-crossings", "crossing-none"], ["level-crossings", "crossing-none"]), ["Bahnübergang ohne Schranke oder nicht bekannt"]);
  assert.deepEqual(texts(["ofm-ways-crossings", "crossing-none-light"]), ["Bahnübergang mit Lichtzeichen"]);
  // Österreich, Schweiz, Liechtenstein, Luxemburg: gleicher Text, eigenes Kreuz
  assert.deepEqual(texts(["ofm-ways-crossings", "crossing-none-edge"], ["ofm-ways-crossings", "crossing-full-light-edge"]), ["Bahnübergang ohne Schranke oder nicht bekannt", "Bahnübergang: Vollschranke mit Lichtzeichen"]);
  assert.deepEqual(texts(["level-crossings", "level-crossing"]), ["Bahnübergang"]);
});
