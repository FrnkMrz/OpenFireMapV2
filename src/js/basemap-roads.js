// Protomaps liefert verkehrsberuhigte Bereiche als kind=other, kind_detail=living_street.
// Nur für die Darstellung in der Ebene „roads“ wie Wohnstraßen behandeln.
export const ROAD_KIND = ["case", ["==", ["get", "kind_detail"], "living_street"], "minor_road", ["get", "kind"]];

export const STREET_KINDS = ["highway", "major_road", "minor_road"];

// Dieselbe Zuordnung für Ersatzbeschriftung und Straßenverzeichnis des Ortsplans.
export function namedStreetKind(p) {
  if (!p.name || p.is_tunnel === true) return null;
  const kind = p.kind_detail === "living_street" ? "minor_road" : p.kind;
  return STREET_KINDS.includes(kind) ? kind : null;
}
