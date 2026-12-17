/**
 * End-to-End-Orchestrierung für die Berechnung einer langen Schlauchleitung.
 *
 * Verbindet:
 * 1. Routing (`routeHoseLine`)
 * 2. 20-m-Resampling (`resamplePolyline`)
 * 3. Höhenprofil (`sampleElevationProfile`)
 * 4. Hydraulik-Simulation (`calculateWaterSupply`)
 * 5. Automatischen Doppel-B-Vergleich (wenn sinnvoll)
 */

import { bearingDeg, compassLabelDe, resamplePolyline } from './geo.js';
import { calculateWaterSupply, DEFAULT_HYDRAULICS } from './hydraulics.js';
import { sampleElevationProfile } from './elevation.js';
import { routeHoseLine } from './routing.js';

/**
 * Plant eine Wasserförderung über lange Wegstrecken zwischen `from` und `to`.
 *
 * @param {{
 *   from: { lat: number, lon: number, label?: string },
 *   to: { lat: number, lon: number, label?: string },
 *   flowLpm?: number,
 *   lines?: number,
 *   routeMode?: 'road' | 'direct',
 *   pumpOutBar?: number,
 *   minInletBar?: number,
 *   targetEndBar?: number,
 *   maxPressureBar?: number,
 *   reserveFactor?: number,
 *   hoseLengthM?: number,
 *   routeProvider?: typeof routeHoseLine,
 *   elevationProvider?: typeof sampleElevationProfile,
 *   tileProvider?: Function,
 *   fetchImpl?: typeof fetch,
 *   timeouts?: Partial<typeof import('./fetch-timeout.js').SERVICE_TIMEOUTS_MS>,
 *   serviceHealth?: object,
 *   onProgress?: (step: 'route' | 'route_fallback' | 'elevation') => void
 * }} params
 */
export async function planWaterSupply(params) {
  if (!params?.from || !params?.to) {
    throw new Error('planWaterSupply benötigt sowohl `from` als auch `to` mit { lat, lon }.');
  }

  const routeFn = params.routeProvider ?? routeHoseLine;
  const elevationFn = params.elevationProvider ?? sampleElevationProfile;
  const hoseLengthM = params.hoseLengthM ?? DEFAULT_HYDRAULICS.hoseLengthM;

  const viaPoints = Array.isArray(params.viaPoints)
    ? params.viaPoints
        .filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon))
        .map((p) => {
          const out = { lat: p.lat, lon: p.lon };
          if (p.directAfter) out.directAfter = true;
          if (p.routedAfter) out.routedAfter = true;
          return out;
        })
    : [];

  // 1. Strecke bestimmen
  params.onProgress?.('route');
  const route = await routeFn(params.from, params.to, {
    mode: params.routeMode ?? 'tracks',
    viaPoints,
    fetchImpl: params.fetchImpl,
    timeouts: params.timeouts,
    serviceHealth: params.serviceHealth,
    onProgress: params.onProgress
  });

  // 2. Auf exakte Schlauchlängen-Schritte (Standard 20 m) resamplen
  const resampled = resamplePolyline(route.points, hoseLengthM);

  // 3. Höhenprofil entlang der Strecke laden
  params.onProgress?.('elevation');
  const elevation = await elevationFn(resampled, {
    tileProvider: params.tileProvider,
    fetchImpl: params.fetchImpl
  });

  // 4. Deterministische Hydraulik-Berechnung
  const hydraulicsOptions = {
    flowLpm: params.flowLpm ?? DEFAULT_HYDRAULICS.flowLpm,
    lines: params.lines ?? DEFAULT_HYDRAULICS.lines,
    hoseLengthM,
    pumpOutBar: params.pumpOutBar ?? DEFAULT_HYDRAULICS.pumpOutBar,
    minInletBar: params.minInletBar ?? DEFAULT_HYDRAULICS.minInletBar,
    targetEndBar: params.targetEndBar ?? DEFAULT_HYDRAULICS.targetEndBar,
    maxPressureBar: params.maxPressureBar ?? DEFAULT_HYDRAULICS.maxPressureBar,
    reserveFactor: params.reserveFactor ?? DEFAULT_HYDRAULICS.reserveFactor
  };

  const result = calculateWaterSupply(elevation.samples, hydraulicsOptions);

  const obstacles = Array.isArray(route.obstacles) ? route.obstacles : [];
  const criticalObstacleWarnings = obstacles
    .filter((o) => o.severity === 'critical')
    .map((o) => ({
      type: o.type,
      severity: o.severity,
      distanceM: o.distanceM,
      lat: o.lat,
      lon: o.lon,
      message: o.message
    }));
  const otherObstacleWarnings = obstacles
    .filter((o) => o.severity !== 'critical')
    .map((o) => ({
      type: o.type,
      severity: o.severity,
      distanceM: o.distanceM,
      lat: o.lat,
      lon: o.lon,
      message: o.message
    }));

  const warnings = [...criticalObstacleWarnings, ...otherObstacleWarnings, ...result.warnings];
  if (route.fallbackNotice) {
    warnings.push({ type: 'route_fallback', severity: 'warning', message: route.fallbackNotice });
  }
  if (route.mode === 'direct') {
    warnings.push({
      type: 'direct_no_obstacle_check',
      severity: 'info',
      message: 'Luftlinie prüft keine Hindernisse wie Bahnlinien, Autobahnen oder Gewässer — Verlauf auf der Karte prüfen.'
    });
  } else if (route.mode === 'custom') {
    warnings.push({
      type: 'custom_route_notice',
      severity: 'info',
      message: 'Eigene Strecke über Stützpunkte — Verlauf (z. B. Unterführung, Brücke, Durchlass) auf der Karte und vor Ort prüfen.'
    });
  } else if (route.offroadDistanceM > 0) {
    const isSw = route.mode === 'sw';
    warnings.push({
      type: 'hybrid_offroad_notice',
      severity: isSw ? 'warning' : 'info',
      message: isSw
        ? `Enthält Querfeldein-Abschnitt (${route.offroadDistanceM} m, gestrichelt) — nicht mit Schlauchwagen befahrbar, Handverlegung und Gelände vor Ort prüfen.`
        : `Enthält Querfeldein-Abschnitt (${route.offroadDistanceM} m, gestrichelt) — Begehbarkeit und Hindernisse (Zäune, Gräben) vor Ort prüfen.`
    });
  }

  // 5. Automatischer Vergleich mit Doppel-B-Leitung, wenn Einfach-B >= 2 Pumpen braucht
  let alternativeDoubleB = null;
  if (hydraulicsOptions.lines === 1 && result.stats.pumpCount >= 2) {
    const doubleResult = calculateWaterSupply(elevation.samples, { ...hydraulicsOptions, lines: 2 });
    const pumpsSaved = result.stats.pumpCount - doubleResult.stats.pumpCount;
    if (pumpsSaved > 0) {
      alternativeDoubleB = {
        pumpCount: doubleResult.stats.pumpCount,
        boosterCount: doubleResult.stats.boosterCount,
        pumpsSaved,
        hosesExact: doubleResult.stats.hosesExact,
        hosesWithReserve: doubleResult.stats.hosesWithReserve,
        frictionPer100mBar: doubleResult.stats.frictionPer100mBar,
        endPressureBar: doubleResult.stats.endPressureBar
      };
    }
  }

  const deg = bearingDeg(params.from, params.to);

  return {
    from: {
      lat: params.from.lat,
      lon: params.from.lon,
      label: params.from.label || 'Wasserentnahmestelle'
    },
    to: {
      lat: params.to.lat,
      lon: params.to.lon,
      label: params.to.label || 'Einsatzstelle'
    },
    direction: {
      bearingDeg: Math.round(deg),
      compassDe: compassLabelDe(deg)
    },
    route: {
      mode: route.mode,
      source: route.source,
      points: route.points,
      segments:
        Array.isArray(route.segments) && route.segments.length
          ? route.segments
          : [{ type: route.mode === 'direct' || route.mode === 'custom' ? 'direct' : 'routed', points: route.points }],
      offroadDistanceM: route.offroadDistanceM || 0,
      viaPoints,
      obstacles,
      obstaclesChecked: Boolean(route.obstaclesChecked),
      startSnapped: Boolean(route.startSnapped),
      endSnapped: Boolean(route.endSnapped)
    },
    obstacles,
    elevation: {
      source: elevation.source,
      tilesLoaded: elevation.tilesLoaded
    },
    assumptions: result.assumptions,
    stats: result.stats,
    pumps: result.pumps,
    warnings,
    profile: result.profile,
    alternativeDoubleB,
    disclaimer:
      'Rechnerische Abschätzung für Planung und Übung (Richtwerte nach FwDV). Im Einsatz zählen tatsächlicher Manometerdruck, Schlauchzustand, Armaturen und Gelände.'
  };
}

/**
 * Berechnet nur die Hydraulik eines bestehenden Plans mit manuell verschobenen Verstärkerpumpen
 * lokal in < 1 ms neu (ohne erneutes Routing oder Höhenkachel-Laden).
 *
 * @param {object} plan - bestehender Plan aus `planWaterSupply()`
 * @param {Record<number, number>} [pinnedBoosterIndices] - z. B. `{ 2: 18 }` für P2 an Sample-Index 18
 * @returns {object} neuer Plan mit aktualisierten Pumpen, Profil, Stats & Warnungen
 */
export function recalculatePlanHydraulics(plan, pinnedBoosterIndices = {}) {
  if (!plan || !Array.isArray(plan.profile) || plan.profile.length < 2) return plan;
  const samples = plan.profile.map((p) => ({
    lat: p.lat,
    lon: p.lon,
    distanceM: p.distanceM,
    elevationM: p.elevationM
  }));
  const hydraulicsOptions = {
    ...DEFAULT_HYDRAULICS,
    ...(plan.assumptions || {}),
    pinnedBoosterIndices
  };
  const result = calculateWaterSupply(samples, hydraulicsOptions);

  // Bestehende Routen-/Hindernis-Warnungen behalten, alte Hydraulik-Warnungen durch die neuen ersetzen
  const HYDRAULIC_WARNING_TYPES = new Set(['steep_segment', 'low_target_pressure', 'overpressure', 'double_b_recommended']);
  const nonHydraulicWarnings = (plan.warnings || []).filter((w) => !HYDRAULIC_WARNING_TYPES.has(w.type));
  const warnings = [...nonHydraulicWarnings, ...result.warnings];

  let alternativeDoubleB = null;
  if (hydraulicsOptions.lines === 1 && result.stats.pumpCount >= 2) {
    const doubleResult = calculateWaterSupply(samples, { ...hydraulicsOptions, lines: 2, pinnedBoosterIndices: {} });
    const pumpsSaved = result.stats.pumpCount - doubleResult.stats.pumpCount;
    if (pumpsSaved > 0) {
      alternativeDoubleB = {
        pumpCount: doubleResult.stats.pumpCount,
        boosterCount: doubleResult.stats.boosterCount,
        pumpsSaved,
        hosesExact: doubleResult.stats.hosesExact,
        hosesWithReserve: doubleResult.stats.hosesWithReserve,
        frictionPer100mBar: doubleResult.stats.frictionPer100mBar,
        endPressureBar: doubleResult.stats.endPressureBar
      };
    }
  }

  return {
    ...plan,
    assumptions: result.assumptions,
    stats: result.stats,
    pumps: result.pumps,
    warnings,
    profile: result.profile,
    alternativeDoubleB
  };
}
