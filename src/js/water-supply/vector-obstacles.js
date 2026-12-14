/**
 * Lokale Vektorkarten-Schnittprüfung für ungeroutete Schlauch-Segmente
 * (Start-/Ziel-Anschlussstücke beim Snapping sowie Luftlinie).
 *
 * Warum?
 * - BRouter prüft nur das geroutete Wegenetz (`railway=level_crossing`).
 * - Liegt ein Zielpunkt abseits im Feld hinter einer Bahnlinie oder Autobahn,
 *   snapt BRouter auf den nächsten Weg davor und `attachRequestedEndpoints()`
 *   zieht eine gerade Linie quer über die Gleise/Autobahn.
 * - Diese Hilfsfunktionen prüfen genau solche ungerouteten Segmente (sowie
 *   Luftlinien) gegen die ohnehin geladenen MapLibre-Vektorkacheln (Protomaps
 *   und CARTO/OpenMapTiles) — ohne jeden zusätzlichen Netzwerk-Request und ohne
 *   Fehlalarme bei höhenfreien Brücken/Unterführungen im gerouteten Teil.
 */

import { haversineDistanceM } from './geo.js';

const IGNORED_RAIL_DETAILS = new Set(['tram', 'disused', 'abandoned', 'subway', 'funicular', 'miniature', 'narrow_gauge']);
const MOTORWAY_VALUES = new Set(['motorway', 'motorway_link', 'trunk', 'trunk_link']);

/**
 * Prüft, ob ein Vektorkarten-Feature eine Brücke (höhenfreie Überführung) darstellt.
 */
function isBridgeFeature(feature) {
  const p = feature?.properties || {};
  return p.is_bridge === true || p.is_bridge === 1 || p.brunnel === 'bridge';
}

/**
 * Klassifiziert ein Vektorkarten-Feature (Protomaps oder CARTO/OpenMapTiles) als
 * kritisches Schlauchleitungs-Hindernis (`railway_crossing` | `motorway_crossing`) oder `null`.
 * Tunnel werden bewusst ausgeschlossen.
 *
 * @param {object} feature
 * @returns {'railway_crossing' | 'motorway_crossing' | null}
 */
export function classifyVectorObstacleFeature(feature) {
  if (!feature || typeof feature !== 'object') return null;
  const geomType = feature.geometry?.type;
  if (geomType !== 'LineString' && geomType !== 'MultiLineString') return null;
  const p = feature.properties || {};

  // Tunnel unter der Erde sind keine oberirdische Barriere für eine Schlauchleitung
  if (p.is_tunnel === true || p.is_tunnel === 1 || p.brunnel === 'tunnel') return null;

  const kind = String(p.kind || '').toLowerCase();
  const detail = String(p.kind_detail || p.subclass || '').toLowerCase();
  const cls = String(p.class || '').toLowerCase();

  // Protomaps: kind=rail | CARTO/OpenMapTiles: class=rail
  if (kind === 'rail' || cls === 'rail') {
    if (IGNORED_RAIL_DETAILS.has(detail)) return null;
    return 'railway_crossing';
  }

  // Protomaps: kind=highway (Motorway/Trunk) oder kind_detail=motorway|trunk | CARTO: class=motorway|trunk
  if (kind === 'highway' || MOTORWAY_VALUES.has(detail) || MOTORWAY_VALUES.has(cls)) {
    return 'motorway_crossing';
  }

  return null;
}

/**
 * 2D-Schnittpunkt zweier Liniensegmente `(a1 → a2)` und `(b1 → b2)` in (lon, lat).
 * Gibt `{ lat, lon, t }` (`t` ∈ [0, 1] entlang `a1 → a2`) oder `null` zurück.
 */
export function segmentIntersection(a1, a2, b1, b2) {
  const dx1 = a2.lon - a1.lon;
  const dy1 = a2.lat - a1.lat;
  const dx2 = b2.lon - b1.lon;
  const dy2 = b2.lat - b1.lat;
  const denom = dx1 * dy2 - dy1 * dx2;
  if (Math.abs(denom) < 1e-14) return null;

  const qpx = b1.lon - a1.lon;
  const qpy = b1.lat - a1.lat;
  const t = (qpx * dy2 - qpy * dx2) / denom;
  const u = (qpx * dy1 - qpy * dx1) / denom;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;

  return {
    lat: a1.lat + t * dy1,
    lon: a1.lon + t * dx1,
    t
  };
}

function getUncheckedSegmentIndices(plan) {
  const pts = plan?.route?.points;
  if (!Array.isArray(pts) || pts.length < 2) return [];
  const totalEdges = pts.length - 1;
  const lastSeg = totalEdges - 1;

  // Bei Luftlinie oder komplett ungeprüfter Route alle Segmente prüfen
  if (plan.route.mode === 'direct' || !plan.route.obstaclesChecked) {
    return Array.from({ length: totalEdges }, (_, i) => i);
  }

  // Bei segmentierten / hybriden Routen je Abschnitt genau die ungeprüften Kanten bestimmen:
  // Querfeldein-Abschnitte, Fallback-Abschnitte und interne Snapping-Anschlussstücke werden geprüft,
  // echt von BRouter geprüfte Weg-Geometrie bleibt ausgenommen (keine Brücken-Fehlalarme).
  const segments = plan.route.segments;
  if (Array.isArray(segments) && segments.length > 0) {
    const segEdgeTotal = segments.reduce(
      (sum, s) => sum + (Array.isArray(s?.points) && s.points.length >= 2 ? s.points.length - 1 : 0),
      0
    );
    if (segEdgeTotal === totalEdges) {
      const indexSet = new Set();
      let offset = 0;
      for (const seg of segments) {
        const edgeCount = Array.isArray(seg?.points) && seg.points.length >= 2 ? seg.points.length - 1 : 0;
        if (edgeCount === 0) continue;
        if (seg.type === 'direct' || !seg.obstaclesChecked) {
          for (let i = 0; i < edgeCount; i++) indexSet.add(offset + i);
        } else {
          if (seg.startSnapped) indexSet.add(offset);
          if (seg.endSnapped) indexSet.add(offset + edgeCount - 1);
        }
        offset += edgeCount;
      }
      return [...indexSet].sort((a, b) => a - b);
    }
  }

  // Rückfall für ältere Plan-Objekte ohne `route.segments`
  const indices = [];
  if (plan.route.startSnapped) indices.push(0);
  if (plan.route.endSnapped && lastSeg !== 0) indices.push(lastSeg);
  else if (plan.route.endSnapped && indices.length === 0) indices.push(0);
  return indices;
}

function computeCumulativeDistances(pts) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) {
    cum.push(cum[i - 1] + haversineDistanceM(pts[i - 1], pts[i]));
  }
  return cum;
}

function iterFeatureLineCoords(geometry) {
  if (!geometry) return [];
  if (geometry.type === 'LineString' && Array.isArray(geometry.coordinates)) {
    return [geometry.coordinates];
  }
  if (geometry.type === 'MultiLineString' && Array.isArray(geometry.coordinates)) {
    return geometry.coordinates;
  }
  return [];
}

/**
 * Prüft die ungerouteten Segmente eines `plan` gegen eine Liste von GeoJSON-Linien-Features
 * (z. B. aus `maplibreMap.queryRenderedFeatures`) und liefert neu erkannte Hindernisse.
 *
 * @param {object} plan
 * @param {Array<object>} features
 * @returns {Array<object>}
 */
export function findVectorObstaclesInFeatures(plan, features) {
  if (!plan?.route?.points || !Array.isArray(features) || !features.length) return [];
  const segIndices = getUncheckedSegmentIndices(plan);
  if (!segIndices.length) return [];

  const pts = plan.route.points;
  const cumDist = computeCumulativeDistances(pts);
  const existing = Array.isArray(plan.obstacles) ? plan.obstacles : [];
  const found = [];

  const isDuplicate = (type, pt) => {
    for (const prev of existing) {
      if (prev.type === type && Number.isFinite(prev.lat) && Number.isFinite(prev.lon)) {
        if (haversineDistanceM(prev, pt) < 60) return true;
      }
    }
    for (const prev of found) {
      if (prev.type === type && haversineDistanceM(prev, pt) < 40) return true;
    }
    return false;
  };

  for (const feature of features) {
    const obsType = classifyVectorObstacleFeature(feature);
    if (!obsType) continue;
    const lines = iterFeatureLineCoords(feature.geometry);
    if (!lines.length) continue;

    for (const segIdx of segIndices) {
      const a1 = pts[segIdx];
      const a2 = pts[segIdx + 1];
      const segLen = cumDist[segIdx + 1] - cumDist[segIdx];
      const isSnapEdge = plan.route.mode !== 'direct' && Boolean(plan.route.obstaclesChecked);

      for (const coords of lines) {
        if (!Array.isArray(coords) || coords.length < 2) continue;
        for (let k = 0; k < coords.length - 1; k++) {
          const b1 = { lon: coords[k][0], lat: coords[k][1] };
          const b2 = { lon: coords[k + 1][0], lat: coords[k + 1][1] };
          if (!Number.isFinite(b1.lat) || !Number.isFinite(b1.lon) || !Number.isFinite(b2.lat) || !Number.isFinite(b2.lon)) continue;
          const hit = segmentIntersection(a1, a2, b1, b2);
          if (!hit) continue;
          if (isDuplicate(obsType, hit)) continue;

          const distM = Math.round(cumDist[segIdx] + hit.t * segLen);
          const isRail = obsType === 'railway_crossing';
          const isBridge = isBridgeFeature(feature);
          const contextHint = isSnapEdge ? ' (Anschluss zum gewählten Punkt)' : '';
          let label;
          let message;
          if (isBridge) {
            label = isRail ? 'Bahnbrücke' : 'Autobahnbrücke';
            message = isRail
              ? `Bahnbrücke bei ca. ${distM} m${contextHint} — Durchgang / Unterführung unter den Gleisen vor Ort prüfen.`
              : `Autobahnbrücke bei ca. ${distM} m${contextHint} — Durchgang / Unterführung vor Ort prüfen.`;
          } else {
            label = isRail ? 'Bahnstrecke' : 'Autobahn / Kraftfahrstraße';
            message = isRail
              ? `Bahnstrecke bei ca. ${distM} m${contextHint} — Schlauchleitung kreuzt Gleise ohne Über-/Unterführung. Anderen Ziel-/Startpunkt oder Wasserstelle auf gleicher Gleisseite wählen.`
              : `Autobahn / Kraftfahrstraße bei ca. ${distM} m${contextHint} — nicht mit Schlauchleitung überquerbar. Brücke/Unterführung oder andere Wasserstelle wählen.`;
          }
          found.push({
            type: obsType,
            severity: isBridge ? 'warning' : 'critical',
            label,
            distanceM: distM,
            lat: hit.lat,
            lon: hit.lon,
            source: 'vector_map',
            message
          });
        }
      }
    }
  }

  found.sort((a, b) => a.distanceM - b.distanceM);
  return found;
}

/**
 * Fragt gerenderte Bahn- und Autobahn-Linien im Ausschnitt der ungerouteten Segmente direkt
 * von einer laufenden MapLibre-Instanz ab und gibt neu erkannte Hindernisse zurück.
 *
 * @param {any} maplibreMap
 * @param {object} plan
 * @returns {Array<object>}
 */
export function detectVectorObstaclesFromMap(maplibreMap, plan) {
  if (!maplibreMap || typeof maplibreMap.queryRenderedFeatures !== 'function' || typeof maplibreMap.project !== 'function') {
    return [];
  }
  const segIndices = getUncheckedSegmentIndices(plan);
  if (!segIndices.length) return [];

  const pts = plan.route.points;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const segIdx of segIndices) {
    for (const pt of [pts[segIdx], pts[segIdx + 1]]) {
      const p = maplibreMap.project([pt.lon, pt.lat]);
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }
  if (!Number.isFinite(minX)) return [];

  const pad = 12;
  try {
    const features = maplibreMap.queryRenderedFeatures([
      [minX - pad, minY - pad],
      [maxX + pad, maxY + pad]
    ]);
    return findVectorObstaclesInFeatures(plan, features);
  } catch {
    return [];
  }
}

/**
 * Fügt neu erkannte Vektorkarten-Hindernisse sauber in `plan.obstacles`, `plan.route.obstacles`
 * und ganz oben in `plan.warnings` ein (idempotent über Koordinaten-Deduplizierung).
 * Gibt die tatsächlich neu hinzugefügten Hindernisse zurück (`[]`, falls keine neu waren).
 *
 * @param {object} plan
 * @param {Array<object>} extraObstacles
 * @returns {Array<object>}
 */
export function mergeObstaclesIntoPlan(plan, extraObstacles) {
  if (!plan || !Array.isArray(extraObstacles) || !extraObstacles.length) return [];
  const existing = Array.isArray(plan.obstacles) ? plan.obstacles : [];
  const added = extraObstacles.filter(
    (o) => !existing.some((e) => e.type === o.type && haversineDistanceM(e, o) < 40)
  );
  if (!added.length) return [];

  const mergedObstacles = [...existing, ...added].sort((a, b) => (a.distanceM ?? 0) - (b.distanceM ?? 0));
  plan.obstacles = mergedObstacles;
  if (plan.route) plan.route.obstacles = mergedObstacles;

  const newWarnings = added.map((o) => ({
    type: o.type,
    severity: o.severity,
    distanceM: o.distanceM,
    lat: o.lat,
    lon: o.lon,
    message: o.message
  }));
  plan.warnings = [...newWarnings, ...(plan.warnings || [])];
  return added;
}
