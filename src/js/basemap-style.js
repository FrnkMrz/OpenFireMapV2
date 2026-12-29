// Feuerwehr-Stil der Grundkarte "OpenFireMap" (MapLibre-Style für die Protomaps-Datei, Schema v4).
// Ziel: ruhiger Untergrund für die Feuerwehr-Symbole der App. Kein Rot (gehört Hydranten und Wachen), gedeckte Flächen,
// überzeichnete Straßen wie im Ortsplan, früh lesbare Hausnummern, Einbahnpfeile, deutliche Brücken und Tunnel,
// Bahn und Bahnhöfe, einsatzwichtige Gebäude (Kliniken, Schulen, Kitas, Pflege, Rathaus, Kirchen, Polizei, Tankstellen)
// und Gewässer nach Bedeutung gestaffelt. Ideenliste: planning/eigene-basiskarte-plan.md.
//
// Zoomstufen: Die Leaflet-Anbindung zeigt MapLibre eine Stufe tiefer als Leaflet (512-px-Kacheln). Alle Angaben unten sind
// in Leaflet-Stufen (wie in der Adresse und der Zoom-Anzeige der App) geschrieben und werden mit Z() umgerechnet.

import { POI_ICONS, ONEWAY_ICON, LEVEL_CROSSING_ICON, crossingSignId } from "./basemap-icons.js";
import { CROSSING_EDGE_AREA } from "./coverage/crossing-edge.js";
import { ROAD_KIND } from "./basemap-roads.js";
import { DEFAULT_TERRARIUM_URL } from "./water-supply/elevation.js";

/** Bahnübergang in Österreich, der Schweiz, Liechtenstein oder Luxemburg: Dort hat das Andreaskreuz einen roten Rand */
export const IN_EDGE_AREA = ["within", CROSSING_EDGE_AREA];

const Z = (leafletZoom) => leafletZoom - 1;
const SRC = "protomaps";
const DEM_SRC = "terrain-dem";

/** Farben an einer Stelle; test/basemap-style.test.js prüft, dass keine davon rot ist. */
export const COLORS = {
  earth: "#f3f0ea",
  residential: "#ece8e1",
  industrial: "#e2e0e7",
  hospital: "#e5dcf1",
  hospitalLine: "#8f7bb3",
  school: "#f3eac2",
  schoolLine: "#b59a4f",
  forest: "#d2e3c3",
  green: "#e0ebd1",
  farmland: "#eeeedd",
  cemetery: "#dae4d0",
  wetland: "#d8e7e4",
  sand: "#eee8da",
  water: "#8ec5f0",
  waterLineMajor: "#2a7fd4",
  waterLineStream: "#4a9ae0",
  waterLineMinor: "#a7cdee",
  poolFill: "#7fc0f2",
  poolLine: "#2f7fc4",
  waterLabel: "#1a5a99",
  building: "#dbd4c7",
  buildingLine: "#aea38f",
  roadCasing: "#776f62",
  bridgeCasing: "#2e2a25",
  tunnelCasing: "#9d968a",
  tunnelFill: "#f4f2ed",
  tunnelWall: "#5f584d",
  minorFill: "#ffffff",
  serviceFill: "#fbfaf7",
  pedestrianFill: "#f2efe8",
  tertiaryFill: "#fff3b8",
  primaryFill: "#ffdc73",
  highwayFill: "#f5b062",
  path: "#8a7f6d",
  track: "#8a6a35",
  // Wege nach Zustand (basemap-ways-style.js), Farben wie in MissingMile: Feldweg, Pfad, befestigter Weg
  wayTrack: "#70511c",
  wayPath: "#5b4f66",
  wayFirm: "#7a6f86",
  restricted: "#8a8174",
  rail: "#55595c",
  railDash: "#ffffff",
  tram: "#6f7478",
  boundary: "#8d8d8d",
  roadLabel: "#1c1c1c",
  houseNumber: "#3b2d14",
  placeLabel: "#2a2a2a",
  subplaceLabel: "#5c5c5c",
  poiLabel: "#25324a",
  halo: "#ffffff",
  hillshadeShadow: "#353c32",
  hillshadeHighlight: "#ffffff",
  hillshadeAccent: "#444c40",
};

// Gedämpfte Nachtfarben; Rot bleibt für die Feuerwehr-Symbole reserviert.
export const NIGHT_COLORS = {
  earth: "#20262a", residential: "#292f33", industrial: "#30303b",
  hospital: "#393047", hospitalLine: "#a695bd", school: "#393629", schoolLine: "#ad9b64",
  forest: "#20372f", green: "#293a31", farmland: "#32362e", cemetery: "#304036",
  wetland: "#263b3b", sand: "#393932", water: "#234961", waterLineMajor: "#5596bd",
  waterLineStream: "#5085a5", waterLineMinor: "#496b7c", poolFill: "#315d76", poolLine: "#6aa1c0",
  waterLabel: "#b3d5eb", building: "#474b4d", buildingLine: "#777d7e",
  roadCasing: "#161b1f", bridgeCasing: "#a9b0b1", tunnelCasing: "#929b9d", tunnelFill: "#363e42", tunnelWall: "#a4aaa8",
  minorFill: "#697174", serviceFill: "#515a5d", pedestrianFill: "#5b6262", tertiaryFill: "#807b65",
  primaryFill: "#93845f", highwayFill: "#a0875d", path: "#939b93", track: "#b3a17a",
  wayTrack: "#c9b27c", wayPath: "#b8c0ce", wayFirm: "#98a1b0",
  restricted: "#d2d3cb", rail: "#a8b0b1", railDash: "#30373a", tram: "#929b9e",
  boundary: "#888f91", roadLabel: "#f1f0e9", houseNumber: "#fff5d5", placeLabel: "#eeefea",
  subplaceLabel: "#c7cecb", poiLabel: "#e4e6e2", halo: "#171d20",
  hillshadeShadow: "#020406", hillshadeHighlight: "#7e929c", hillshadeAccent: "#0d1316",
};
const FONT = ["Noto Sans Regular"];
const FONT_MEDIUM = ["Noto Sans Medium"];
const FONT_ITALIC = ["Noto Sans Italic"];

/** Linienbreite über Leaflet-Zoomstufen: stops = [[lz, px], ...] */
const width = (stops) => ["interpolate", ["exponential", 1.6], ["zoom"], ...stops.flatMap(([lz, px]) => [Z(lz), px])];
const size = (stops) => ["interpolate", ["linear"], ["zoom"], ...stops.flatMap(([lz, px]) => [Z(lz), px])];

const get = (k) => ["get", k];
const isTrue = (k) => ["==", get(k), true];
const notTrue = (k) => ["!=", get(k), true];
const kindIn = (...kinds) => ["in", get("kind"), ["literal", kinds]];
const detailIn = (...d) => ["in", get("kind_detail"), ["literal", d]];
const isMinorRoad = ["==", ROAD_KIND, "minor_road"];

// Straßenklassen, unten nach oben; Breiten der Füllung in px je Leaflet-Zoom (überzeichnet gegenüber Protomaps).
export const ROAD_CLASSES = [
  { id: "service", filter: ["all", ["==", get("kind"), "minor_road"], ["==", get("kind_detail"), "service"]], fill: COLORS.serviceFill, minzoom: 14, w: [[14, 0.6], [16, 2.5], [18, 7], [19, 11]] },
  { id: "pedestrian", filter: ["all", ["==", get("kind"), "minor_road"], ["==", get("kind_detail"), "pedestrian"]], fill: COLORS.pedestrianFill, minzoom: 14, w: [[14, 1], [16, 4], [18, 11], [19, 16]] },
  { id: "minor", filter: ["all", isMinorRoad, ["!", detailIn("service", "pedestrian")]], fill: COLORS.minorFill, minzoom: 12, w: [[12, 0.5], [14, 1.4], [16, 5], [18, 12], [19, 18]] },
  { id: "tertiary", filter: ["all", ["==", get("kind"), "major_road"], detailIn("tertiary", "secondary", "tertiary_link", "secondary_link")], fill: COLORS.tertiaryFill, minzoom: 9, w: [[9, 0.6], [12, 1.4], [14, 2.8], [16, 7], [18, 15], [19, 22]] },
  { id: "primary", filter: ["all", ["==", get("kind"), "major_road"], ["!", detailIn("tertiary", "secondary", "tertiary_link", "secondary_link")]], fill: COLORS.primaryFill, minzoom: 7, w: [[7, 0.6], [10, 1.2], [12, 2], [14, 3.5], [16, 8.5], [18, 17], [19, 24]] },
  { id: "highway", filter: ["==", get("kind"), "highway"], fill: COLORS.highwayFill, minzoom: 6, w: [[6, 0.6], [9, 1.2], [12, 2.4], [14, 4], [16, 10], [18, 18], [19, 26]] },
];

// Kontur: ab Zoom 14 zwei Pixel, darunter eines; Brücken deutlich breiter und dunkler.
const casingOf = (stops, extraLow, extraHigh) => stops.map(([lz, px]) => [lz, px + (lz >= 14 ? extraHigh : extraLow)]);

function roadLayers(C) {
  const classes = ROAD_CLASSES.map((c) => ({ ...c, fill: C[`${c.id}Fill`] }));
  const out = [];
  const notTunnel = notTrue("is_tunnel");
  const isTrack = ["==", get("kind_detail"), "track"];
  const isWay = ["in", ROAD_KIND, ["literal", ["path", "other"]]];
  const isPath = ["all", isWay, ["!=", get("kind_detail"), "track"]];

  // Wege und Wirtschaftswege im Tunnel (Unterführung unter Straße, Autobahn oder Bahn): über den Straßen und Gleisen am
  // Boden gezeichnet, als zwei gestrichelte Tunnelwände (line-gap-width) mit dem Weg dazwischen. So bleibt die Fahrbahn
  // sichtbar und man erkennt den Durchgang (wichtig für die Zufahrt); unter den Straßen gezeichnet endete der Weg am Rand.
  const tunnelWays = () => {
    const inTunnel = ["all", isWay, isTrue("is_tunnel")];
    return [
      {
        id: "tunnel-ways-walls", type: "line", source: SRC, "source-layer": "roads", minzoom: Z(15),
        filter: inTunnel,
        layout: { "line-cap": "butt", "line-join": "round" },
        paint: {
          "line-color": C.tunnelWall, "line-width": width([[15, 0.8], [18, 1.4], [20, 2]]),
          "line-gap-width": width([[15, 3], [18, 7], [20, 14]]), "line-dasharray": [3, 2],
        },
      },
      {
        id: "tunnel-tracks", type: "line", source: SRC, "source-layer": "roads", minzoom: Z(13),
        filter: ["all", inTunnel, isTrack],
        layout: { "line-cap": "butt" },
        paint: { "line-color": C.track, "line-opacity": 0.8, "line-width": width([[13, 0.7], [15, 1.4], [18, 3]]), "line-dasharray": [1.5, 1.5] },
      },
      {
        id: "tunnel-paths", type: "line", source: SRC, "source-layer": "roads", minzoom: Z(15),
        filter: ["all", inTunnel, isPath],
        layout: { "line-cap": "butt" },
        paint: { "line-color": C.path, "line-opacity": 0.8, "line-width": width([[15, 0.8], [18, 1.8]]), "line-dasharray": [1.5, 1.5] },
      },
    ];
  };

  // Tunnel: blass, Kontur gestrichelt, unter allem anderen
  for (const c of classes) {
    out.push({
      id: `tunnel-casing-${c.id}`, type: "line", source: SRC, "source-layer": "roads", minzoom: Z(Math.max(c.minzoom, 13)),
      filter: ["all", c.filter, isTrue("is_tunnel")],
      layout: { "line-cap": "butt", "line-join": "round" },
      paint: { "line-color": C.tunnelCasing, "line-width": width(casingOf(c.w, 1, 2)), "line-dasharray": [2, 1.5] },
    });
  }
  for (const c of classes) {
    out.push({
      id: `tunnel-fill-${c.id}`, type: "line", source: SRC, "source-layer": "roads", minzoom: Z(Math.max(c.minzoom, 13)),
      filter: ["all", c.filter, isTrue("is_tunnel")],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": C.tunnelFill, "line-width": width(c.w) },
    });
  }

  // Wege: Fuß- und Radwege gestrichelt, Wirtschafts- und Waldwege kräftiger (Zufahrt Wald- und Flächenbrand)
  out.push({
    id: "paths", type: "line", source: SRC, "source-layer": "roads", minzoom: Z(15),
    filter: ["all", isPath, notTunnel, notTrue("is_bridge")],
    layout: { "line-cap": "butt" },
    paint: { "line-color": C.path, "line-width": width([[15, 0.8], [18, 1.8]]), "line-dasharray": [2, 1.6] },
  });
  out.push({
    id: "tracks", type: "line", source: SRC, "source-layer": "roads", minzoom: Z(13),
    filter: ["all", isTrack, notTunnel, notTrue("is_bridge")],
    layout: { "line-cap": "butt" },
    paint: { "line-color": C.track, "line-width": width([[13, 0.7], [15, 1.4], [18, 3]]), "line-dasharray": [3, 1.5] },
  });

  // Bahn: dunkle Linie mit weißen Strichen (klassisch), Straßenbahn dünn und durchgezogen; stillgelegte Strecken nicht.
  // Abstell-, Rangier- und Anschlussgleise (service=yard/siding/spur) dünn und ohne Striche, sonst wird ein Bahnhofsvorfeld zum Zebra.
  const railBase = ["all", ["==", get("kind"), "rail"], ["!", detailIn("tram", "disused", "abandoned", "subway", "funicular")], notTunnel];
  const railWidth = [[8, 0.6], [12, 1.4], [14, 2.4], [16, 3.6], [18, 5]];
  const railLayers = (prefix, bridge) => {
    const base = ["all", railBase, bridge];
    const main = ["all", base, ["!", ["has", "service"]]];
    const layers = [];
    if (prefix) {
      // Eisenbahnbrücke: dunkle Kontur wie bei Straßenbrücken
      layers.push({
        id: `${prefix}rail-casing`, type: "line", source: SRC, "source-layer": "roads", minzoom: Z(12),
        filter: ["all", ["==", get("kind"), "rail"], ["!=", get("kind_detail"), "disused"], notTunnel, bridge],
        layout: { "line-cap": "butt" },
        paint: { "line-color": C.bridgeCasing, "line-width": width(railWidth.map(([lz, px]) => [lz, px + (lz >= 14 ? 5 : 2)])) },
      });
    }
    layers.push(
      {
        id: `${prefix}rail-service`, type: "line", source: SRC, "source-layer": "roads", minzoom: Z(13),
        filter: ["all", base, ["has", "service"]],
        paint: { "line-color": C.rail, "line-opacity": 0.55, "line-width": width([[13, 0.5], [16, 1], [18, 1.6]]) },
      },
      {
        id: `${prefix}rail`, type: "line", source: SRC, "source-layer": "roads", minzoom: Z(8),
        filter: main,
        paint: { "line-color": C.rail, "line-width": width(railWidth) },
      },
      {
        id: `${prefix}rail-dash`, type: "line", source: SRC, "source-layer": "roads", minzoom: Z(13),
        filter: main,
        paint: { "line-color": C.railDash, "line-width": width([[13, 0.6], [16, 1.6], [18, 2.4]]), "line-dasharray": [3, 3] },
      },
      {
        id: `${prefix}tram`, type: "line", source: SRC, "source-layer": "roads", minzoom: Z(14),
        filter: ["all", ["==", get("kind"), "rail"], ["==", get("kind_detail"), "tram"], notTunnel, bridge],
        paint: { "line-color": C.tram, "line-width": width([[14, 0.8], [18, 2]]) },
      },
    );
    return layers;
  };

  // Reihenfolge von unten nach oben: Straßen am Boden, Bahn am Boden, Straßenbrücken, Eisenbahnbrücken. So verschwinden
  // Gleise unter einer Straßenbrücke und Straßen unter einer Eisenbahnbrücke. Je Durchgang erst alle Konturen, dann alle Füllungen.
  for (const [pass, bridge] of [["road", notTrue("is_bridge")], ["bridge", isTrue("is_bridge")]]) {
    const isBridge = pass === "bridge";
    for (const c of classes) {
      // Nebenstraßen erst ab Zoom 14 mit Kontur, sonst wird die Übersicht zu dicht
      const casingMin = ["minor", "service", "pedestrian"].includes(c.id) ? Math.max(c.minzoom, 14) : c.minzoom;
      out.push({
        id: `${pass}-casing-${c.id}`, type: "line", source: SRC, "source-layer": "roads",
        minzoom: Z(isBridge ? Math.max(casingMin, 12) : casingMin),
        filter: ["all", c.filter, notTunnel, bridge],
        layout: { "line-cap": isBridge ? "butt" : "round", "line-join": "round" },
        paint: {
          "line-color": isBridge ? C.bridgeCasing : C.roadCasing,
          "line-width": width(isBridge ? casingOf(c.w, 2, 5) : casingOf(c.w, 0.8, 2)),
        },
      });
    }
    for (const c of classes) {
      out.push({
        id: `${pass}-fill-${c.id}`, type: "line", source: SRC, "source-layer": "roads",
        minzoom: Z(isBridge ? Math.max(c.minzoom, 12) : c.minzoom),
        filter: ["all", c.filter, notTunnel, bridge],
        layout: { "line-cap": isBridge ? "butt" : "round", "line-join": "round" },
        paint: { "line-color": c.fill, "line-width": width(c.w) },
      });
    }
    if (isBridge) {
      // Weg- und Wirtschaftswegbrücken (z. B. über die Autobahn): Brückenkontur mit hellem Belag, darauf die Wegsignatur,
      // damit der Weg sichtbar über die Fahrbahn weiterläuft (vorher nur ein dünner schwarzer Strich bzw. unter der Straße)
      const pathBridge = ["all", isWay, notTunnel, isTrue("is_bridge")];
      out.push(
        {
          id: "bridge-paths-casing", type: "line", source: SRC, "source-layer": "roads", minzoom: Z(15),
          filter: pathBridge,
          layout: { "line-cap": "butt", "line-join": "round" },
          paint: { "line-color": C.bridgeCasing, "line-width": width([[15, 4], [18, 9], [19, 12]]) },
        },
        {
          id: "bridge-paths-fill", type: "line", source: SRC, "source-layer": "roads", minzoom: Z(15),
          filter: pathBridge,
          layout: { "line-cap": "butt", "line-join": "round" },
          paint: { "line-color": C.serviceFill, "line-width": width([[15, 2.4], [18, 6], [19, 8]]) },
        },
        {
          id: "bridge-tracks", type: "line", source: SRC, "source-layer": "roads", minzoom: Z(13),
          filter: ["all", pathBridge, isTrack],
          layout: { "line-cap": "butt" },
          paint: { "line-color": C.track, "line-width": width([[13, 0.7], [15, 1.4], [18, 3]]), "line-dasharray": [3, 1.5] },
        },
        {
          id: "bridge-paths", type: "line", source: SRC, "source-layer": "roads", minzoom: Z(15),
          filter: ["all", pathBridge, isPath],
          layout: { "line-cap": "butt" },
          paint: { "line-color": C.path, "line-width": width([[15, 0.8], [18, 1.8]]), "line-dasharray": [2, 1.6] },
        },
      );
      out.push(...railLayers("bridge-", isTrue("is_bridge")));
    } else {
      // Zufahrt beschränkt (privat, gesperrt): gestrichelte Mittellinie auf der Fahrbahn
      out.push({
        id: "roads-restricted", type: "line", source: SRC, "source-layer": "roads", minzoom: Z(16),
        filter: ["all", isMinorRoad, ["has", "access"], ["!", ["in", get("access"), ["literal", ["yes", "permissive", "designated", "destination"]]]], notTunnel, notTrue("is_bridge")],
        paint: { "line-color": C.restricted, "line-width": width([[16, 1], [18, 2]]), "line-dasharray": [2, 2] },
      });
      out.push(...railLayers("", notTrue("is_bridge")));
      out.push(...tunnelWays());
    }
  }
  return out;
}

function landLayers(C) {
  return [
    { id: "earth", type: "fill", source: SRC, "source-layer": "earth", paint: { "fill-color": C.earth } },
    {
      id: "landcover", type: "fill", source: SRC, "source-layer": "landcover", maxzoom: Z(9),
      paint: {
        "fill-color": ["match", get("kind"), "forest", C.forest, ["grassland", "scrub"], C.green, "farmland", C.farmland, "urban_area", C.residential, ["barren", "glacier"], C.sand, C.earth],
      },
    },
    {
      id: "landuse", type: "fill", source: SRC, "source-layer": "landuse",
      paint: {
        "fill-color": ["match", get("kind"),
          ["forest", "wood"], C.forest,
          ["park", "garden", "grass", "grassland", "meadow", "pitch", "playground", "recreation_ground", "village_green", "golf_course", "dog_park", "scrub", "allotments", "nature_reserve", "protected_area", "national_park"], C.green,
          ["farmland", "orchard", "vineyard"], C.farmland,
          "cemetery", C.cemetery,
          ["wetland"], C.wetland,
          ["sand", "beach", "bare_rock", "quarry"], C.sand,
          "residential", C.residential,
          ["industrial", "commercial", "retail", "railway", "military", "aerodrome", "brownfield", "construction"], C.industrial,
          "hospital", C.hospital,
          ["school", "kindergarten", "university", "college"], C.school,
          "rgba(0,0,0,0)"],
      },
    },
    // Gelände von Kliniken und Schulen zusätzlich umrandet: einsatzwichtig, auch ohne Symbol erkennbar
    {
      id: "landuse-hospital-line", type: "line", source: SRC, "source-layer": "landuse", minzoom: Z(14),
      filter: ["==", get("kind"), "hospital"],
      paint: { "line-color": C.hospitalLine, "line-width": width([[14, 0.8], [18, 2]]) },
    },
    {
      id: "landuse-school-line", type: "line", source: SRC, "source-layer": "landuse", minzoom: Z(15),
      filter: kindIn("school", "kindergarten", "university", "college"),
      paint: { "line-color": C.schoolLine, "line-width": width([[15, 0.8], [18, 1.6]]) },
    },
  ];
}

function waterLayers(C) {
  const line = (id, kinds, color, minzoom, w, extra = {}) => ({
    id, type: "line", source: SRC, "source-layer": "water", minzoom: Z(minzoom),
    filter: ["all", ["==", ["geometry-type"], "LineString"], kindIn(...kinds)],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": color, "line-width": width(w), ...extra },
  });
  return [
    {
      id: "water", type: "fill", source: SRC, "source-layer": "water",
      filter: ["all", ["==", ["geometry-type"], "Polygon"], ["!", kindIn("swimming_pool", "fountain")]],
      paint: { "fill-color": C.water },
    },
    // Drei Stufen: Flüsse und Kanäle kräftig und breit, Bäche (stream) deutlich (meist noch zum Ansaugen geeignet),
    // Gräben und Drainagen (künstlich, kleiner) blass und gestrichelt, damit sie nicht mit Bächen verwechselt werden.
    line("water-ditch", ["ditch", "drain"], C.waterLineMinor, 15, [[15, 0.5], [18, 1.2], [19, 1.6]], { "line-dasharray": [4, 2] }),
    line("water-stream", ["stream"], C.waterLineStream, 13, [[13, 0.8], [15, 1.6], [18, 3], [19, 3.6]]),
    // Mittellinie: breite Flüsse haben zusätzlich ihre Wasserfläche, darum bei hohem Zoom etwas zurücknehmen.
    // Zwischen 13 und 16 nur langsam breiter (vorher wirkten kleine Flüsse dort wie Hauptstraßen).
    line("water-river", ["river", "canal"], C.waterLineMajor, 9, [[9, 1.2], [12, 2.2], [13, 2.4], [14, 2.6], [15, 3], [16, 3.4], [18, 5]],
      { "line-opacity": ["interpolate", ["linear"], ["zoom"], Z(15), 1, Z(17), 0.65] }),
    {
      id: "water-pool", type: "fill", source: SRC, "source-layer": "water", minzoom: Z(16),
      filter: ["==", get("kind"), "swimming_pool"],
      paint: { "fill-color": C.poolFill, "fill-outline-color": C.poolLine },
    },
  ];
}

function buildingLayers(C, buildings3d = false) {
  if (buildings3d) {
    return [
      {
        id: "buildings", type: "fill-extrusion", source: SRC, "source-layer": "buildings", minzoom: Z(15),
        filter: kindIn("building", "building_part"),
        paint: {
          "fill-extrusion-color": C.building,
          "fill-extrusion-height": ["interpolate", ["linear"], ["zoom"], Z(15), 0, Z(16), ["coalesce", ["get", "height"], 8]],
          "fill-extrusion-base": ["interpolate", ["linear"], ["zoom"], Z(15), 0, Z(16), ["coalesce", ["get", "min_height"], 0]],
          "fill-extrusion-opacity": 0.85,
        },
      },
    ];
  }
  return [
    {
      id: "buildings", type: "fill", source: SRC, "source-layer": "buildings", minzoom: Z(15),
      filter: kindIn("building", "building_part"),
      paint: {
        "fill-color": C.building,
        "fill-outline-color": C.buildingLine,
        "fill-opacity": ["interpolate", ["linear"], ["zoom"], Z(15), 0.6, Z(16), 1],
      },
    },
  ];
}

/** Gebäude im Druck: dunkler als am Bildschirm, weil helles Beige auf Papier im Kartengrund verschwindet. */
export const PRINT_BUILDING = { fill: "#c2b5a0", line: "#5a5044" };

/**
 * Druckfassung eines Stils: Gebäude satter, voll deckend und mit echter Umrandung (fill-outline-color ist immer nur einen
 * Gerätepixel breit, im Export also haarfein). Nur die helle Grundkarte in 2D; Nachtkarte, 3D-Gebäude und fremde Stile
 * bleiben unverändert. Verändert den übergebenen Stil nicht.
 */
export function applyPrintBuildings(style) {
  const layers = style.layers.flatMap((l) => {
    if (l.id !== "buildings" || l.type !== "fill" || l.paint?.["fill-color"] !== COLORS.building) return [l];
    const { id: _id, type: _type, paint: _paint, ...base } = l;
    return [
      { ...l, paint: { "fill-color": PRINT_BUILDING.fill } },
      {
        ...base, id: "buildings-print-outline", type: "line",
        layout: { "line-join": "miter" },
        paint: { "line-color": PRINT_BUILDING.line, "line-width": size([[15, 0.5], [16, 0.8], [17, 1.1], [18, 1.5], [19, 2]]) },
      },
    ];
  });
  return { ...style, layers };
}

function boundaryLayers(C) {
  // Gemeindegrenzen zeichnet die App selbst (Pipeline); hier nur Staats- und Landesgrenzen
  return [
    {
      id: "boundaries-country", type: "line", source: SRC, "source-layer": "boundaries",
      filter: ["<=", get("kind_detail"), 2],
      paint: { "line-color": C.boundary, "line-width": width([[5, 0.8], [12, 1.6], [16, 2.4]]), "line-dasharray": [4, 2, 1, 2] },
    },
    {
      id: "boundaries-state", type: "line", source: SRC, "source-layer": "boundaries",
      filter: ["all", [">", get("kind_detail"), 2], ["<=", get("kind_detail"), 4]],
      paint: { "line-color": C.boundary, "line-width": width([[6, 0.6], [14, 1.2]]), "line-dasharray": [3, 2] },
    },
  ];
}

/** Filter eines Schilds: Kinds, bei nameHints zusätzlich ein Namensteil für die angegebenen Kinds. */
export function poiFilter(p) {
  if (!p.nameHints) return kindIn(...p.kinds);
  const name = ["coalesce", get("name"), ""];
  const hinted = ["all", kindIn(...p.nameHints.kinds), ["any", ...p.nameHints.any.map((h) => ["in", h, name])]];
  const plain = p.kinds.filter((k) => !p.nameHints.kinds.includes(k));
  return plain.length ? ["any", kindIn(...plain), hinted] : hinted;
}

function labelLayers(C, night = false) {
  const halo = (w = 1.6) => ({ "text-halo-color": C.halo, "text-halo-width": w });
  const out = [];

  // Einbahnstraßen: Pfeil in Linienrichtung (Protomaps liefert oneway=yes in Zeichenrichtung)
  out.push({
    id: "oneway-arrows", type: "symbol", source: SRC, "source-layer": "roads", minzoom: Z(17),
    filter: ["all", ["==", get("oneway"), "yes"], ["in", ROAD_KIND, ["literal", ["minor_road", "major_road"]]]],
    layout: {
      "symbol-placement": "line",
      "symbol-spacing": 110,
      "icon-image": ONEWAY_ICON.id,
      "icon-size": size([[17, 0.75], [19, 1]]),
      "icon-rotation-alignment": "map",
      "icon-keep-upright": false,
      "icon-padding": 2,
    },
  });

  out.push({
    id: "water-label-line", type: "symbol", source: SRC, "source-layer": "water", minzoom: Z(12),
    filter: ["all", ["has", "name"], ["==", ["geometry-type"], "LineString"], ["any", kindIn("river", "canal"), ["all", ["==", get("kind"), "stream"], [">=", ["zoom"], Z(15)]]]],
    layout: { "symbol-placement": "line", "text-field": get("name"), "text-font": FONT_ITALIC, "text-size": size([[12, 11], [16, 13], [18, 15]]), "symbol-spacing": 350, "text-letter-spacing": 0.08 },
    paint: { "text-color": C.waterLabel, ...halo(1.4) },
  });
  out.push({
    id: "water-label-area", type: "symbol", source: SRC, "source-layer": "water", minzoom: Z(13),
    filter: ["all", ["has", "name"], ["==", ["geometry-type"], "Point"], kindIn("lake", "water", "basin", "reservoir")],
    layout: { "text-field": get("name"), "text-font": FONT_ITALIC, "text-size": size([[13, 11], [17, 14]]), "text-max-width": 8 },
    paint: { "text-color": C.waterLabel, ...halo(1.4) },
  });

  out.push({
    id: "road-labels-minor", type: "symbol", source: SRC, "source-layer": "roads", minzoom: Z(15),
    filter: ["all", ["has", "name"], isMinorRoad],
    layout: { "symbol-placement": "line", "text-field": get("name"), "text-font": FONT, "text-size": size([[15, 11], [17, 13], [19, 15]]), "symbol-spacing": 260, "text-padding": 2 },
    paint: { "text-color": C.roadLabel, ...halo() },
  });
  out.push({
    id: "road-labels-major", type: "symbol", source: SRC, "source-layer": "roads", minzoom: Z(12),
    filter: ["all", ["has", "name"], kindIn("major_road", "highway")],
    layout: { "symbol-placement": "line", "text-field": get("name"), "text-font": FONT_MEDIUM, "text-size": size([[12, 11], [15, 12.5], [18, 15]]), "symbol-spacing": 320, "text-padding": 2 },
    paint: { "text-color": C.roadLabel, ...halo() },
  });

  // Hausnummern: früh und kräftig (Einsatzadresse finden)
  out.push({
    id: "housenumbers", type: "symbol", source: SRC, "source-layer": "buildings", minzoom: Z(17),
    filter: ["all", ["==", get("kind"), "address"], ["has", "addr_housenumber"]],
    layout: { "text-field": get("addr_housenumber"), "text-font": FONT_MEDIUM, "text-size": size([[17, 11], [18, 13], [19, 15]]), "text-padding": 1 },
    paint: { "text-color": C.houseNumber, ...halo(1.5) },
  });

  // Einsatzwichtige Objekte: Schild (Symbol) und Name; der Name erscheint erst ab labelZoom
  POI_ICONS.forEach((p, i) => {
    out.push({
      id: `poi-${p.id.replace(/^poi-/, "")}`, type: "symbol", source: SRC, "source-layer": "pois", minzoom: Z(p.iconZoom),
      filter: poiFilter(p),
      layout: {
        "icon-image": p.id,
        "icon-size": size([[p.iconZoom, 0.85], [17, 1.1]]),
        "icon-allow-overlap": false,
        "symbol-sort-key": i,
        "text-field": ["step", ["zoom"], "", Z(p.labelZoom), ["coalesce", get("name"), ""]],
        "text-font": FONT_MEDIUM,
        "text-size": size([[p.labelZoom, 11], [18, 13]]),
        "text-anchor": "left",
        "text-offset": [1.1, 0],
        "text-max-width": 9,
        "text-optional": true,
      },
      paint: { "text-color": night ? C.poiLabel : p.color, ...halo(1.5) },
    });
  });

  out.push({
    id: "places-subplace", type: "symbol", source: SRC, "source-layer": "places", minzoom: Z(13), maxzoom: Z(17),
    filter: kindIn("neighbourhood", "macrohood"),
    layout: { "text-field": get("name"), "text-font": FONT_MEDIUM, "text-size": size([[13, 10.5], [16, 12.5]]), "text-transform": "uppercase", "text-letter-spacing": 0.08, "text-max-width": 8 },
    paint: { "text-color": C.subplaceLabel, ...halo(1.4) },
  });
  // Unbewohnte Flur-, Wald- und Hügelnamen sowie Einzelhöfe (OSM place=locality / isolated_dwelling / farm / allotments)
  // kommen in Protomaps v4 ebenfalls unter kind="locality", werden aber über kind_detail getrennt:
  // kleiner, kursiv, gedimmt und erst ab Zoom 14, damit sie nicht wie echte Ortschaften wirken (z. B. „Dünnholz“).
  const isMinorLocality = detailIn("locality", "isolated_dwelling", "farm", "allotments");
  out.push({
    id: "places-locality-minor", type: "symbol", source: SRC, "source-layer": "places", minzoom: Z(14),
    filter: ["all", ["==", get("kind"), "locality"], isMinorLocality],
    layout: {
      "text-field": get("name"),
      "text-font": FONT_ITALIC,
      "text-size": size([[14, 10], [16, 11.5]]),
      "text-max-width": 8,
    },
    paint: { "text-color": C.subplaceLabel, ...halo(1.2) },
  });
  out.push({
    id: "places-locality", type: "symbol", source: SRC, "source-layer": "places",
    filter: ["all", ["==", get("kind"), "locality"], ["!", isMinorLocality]],
    layout: {
      "text-field": get("name"),
      "text-font": FONT_MEDIUM,
      "text-size": ["interpolate", ["linear"], ["zoom"], Z(6), ["interpolate", ["linear"], ["coalesce", get("population_rank"), 0], 0, 10, 15, 16], Z(14), ["interpolate", ["linear"], ["coalesce", get("population_rank"), 0], 0, 14, 15, 22]],
      "symbol-sort-key": ["-", 0, ["coalesce", get("population_rank"), 0]],
      "text-max-width": 8,
    },
    paint: { "text-color": C.placeLabel, ...halo(1.8) },
  });
  // Bahnübergänge: Andreaskreuz, ab Zoom 15. OSM hat je Gleis einen eigenen Punkt (zweigleisig: zwei Kreuze wenige Meter
  // auseinander, bei mehreren Gleisen entsprechend mehr); die Kreuze verdrängen sich deshalb gegenseitig, pro Übergang bleibt eines. Als oberste Symbol-Ebene
  // werden sie zuerst platziert, Beschriftungen weichen ihnen aus (icon-ignore-placement: andere dürfen darüber, sie selbst
  // aber nicht übereinander).
  out.push({
    id: "level-crossings", type: "symbol", source: SRC, "source-layer": "pois", minzoom: Z(15),
    filter: ["==", get("kind"), "level_crossing"],
    layout: {
      // ab Zoom 17 das Zeichen "ohne Schranke oder nicht bekannt": Das Schema sagt nichts über Schranken
      "icon-image": ["step", ["zoom"], LEVEL_CROSSING_ICON.id, Z(17), ["case", IN_EDGE_AREA, crossingSignId("none", false, true), crossingSignId("none")]],
      "icon-size": size([[15, 0.9], [17, 1.2], [19, 1.5]]),
      "icon-allow-overlap": false,
      "icon-ignore-placement": false,
      // Abstand wächst mit dem Zoom (Basis 2 = gleiche Strecke im Gelände): Punkte innerhalb von rund 15 m fallen bei jedem
      // Zoom zu einem Kreuz zusammen, auch bei drei, vier Gleisen und bei Zoom 21 (dort liegen die Gleise ~100 px auseinander)
      "icon-padding": ["interpolate", ["exponential", 2], ["zoom"], Z(17), 4, Z(19), 24, Z(21), 140, Z(22), 290],
    },
  });
  return out;
}

/** Optionale Geländeschummerung (Hillshade) aus Terrarium-DEM-Kacheln; liegt zwischen Flächen und Gewässern/Straßen. */
function hillshadeLayers(C, night) {
  return [
    {
      id: "terrain-hillshade",
      type: "hillshade",
      source: DEM_SRC,
      paint: {
        "hillshade-shadow-color": C.hillshadeShadow,
        "hillshade-highlight-color": C.hillshadeHighlight,
        "hillshade-accent-color": C.hillshadeAccent,
        "hillshade-exaggeration": night ? 0.78 : 0.72,
        "hillshade-illumination-direction": 315,
      },
    },
  ];
}

/** Normiert optional übergebene Archiv-Grenzen auf MapLibre-[west, south, east, north]. */
function normalizeDemBounds(b) {
  if (!b) return null;
  const arr = Array.isArray(b) ? b : [b.west, b.south, b.east, b.north];
  if (arr.length !== 4 || !arr.every(Number.isFinite)) return null;
  const [west, south, east, north] = arr;
  return west < east && south < north ? [west, south, east, north] : null;
}

/**
 * Vollständiger Stil. Ohne Hintergrund-Ebene: außerhalb der Datei bleibt die Ebene durchsichtig und die Fremdkarte
 * darunter sichtbar (siehe map.js). Symbole (Schilder, Einbahnpfeil) liefert basemap-icons.js über map.addImage.
 * @param {{pmtilesUrl: string, glyphsUrl: string, night?: boolean, hillshade?: boolean, demTilesUrl?: string, demBounds?: {west:number,south:number,east:number,north:number}|number[]|null, buildings3d?: boolean}} opts
 */
export function buildFireStyle({ pmtilesUrl, glyphsUrl, night = false, hillshade = true, demTilesUrl = DEFAULT_TERRARIUM_URL, demBounds = null, buildings3d = false }) {
  const C = night ? NIGHT_COLORS : COLORS;
  const sources = {
    // Quellenangabe setzt map.js (Config.layers.ofm.attr), nicht die Anbindung aus den Quellen
    [SRC]: { type: "vector", url: `pmtiles://${pmtilesUrl}`, attribution: "" },
  };
  if (hillshade) {
    const bounds = normalizeDemBounds(demBounds);
    sources[DEM_SRC] = {
      type: "raster-dem",
      tiles: [demTilesUrl],
      tileSize: 256,
      maxzoom: 15,
      encoding: "terrarium",
      ...(bounds ? { bounds } : {}),
    };
  }
  return {
    version: 8,
    glyphs: glyphsUrl,
    sources,
    layers: [
      ...landLayers(C),
      ...(hillshade ? hillshadeLayers(C, night) : []),
      ...waterLayers(C),
      ...buildingLayers(C, buildings3d),
      ...roadLayers(C),
      ...boundaryLayers(C),
      ...labelLayers(C, night),
    ],
  };
}
