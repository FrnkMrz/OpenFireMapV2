/**
 * ==========================================================================================
 * DATEI: water-supply/compare.js
 * ZWECK: Deterministischer Vergleich mehrerer Wasserentnahmestellen rund um ein Ziel (Stufe 1b).
 *
 * Grundsätze (siehe planning/ki-assistent-plan.md Abschnitt 2C & 5):
 * - Bewusst ein sachlicher Vergleich nach nachvollziehbaren Rechengrößen (Pumpenanzahl,
 *   Schlauchlänge, Höhenmeter) – KEINE taktische Empfehlung „der besten Stelle“.
 * - Fehlende OSM-Angaben (z. B. Durchmesser DN, Ergiebigkeit) werden ehrlich als `null` /
 *   „unbekannt“ geführt und niemals geschätzt. Nach Ergiebigkeit wird nicht gereiht.
 * - Teilt einen gemeinsamen Terrarium-Höhenkachel-Provider über alle Kandidaten, sodass
 *   Höhenkacheln im Zielgebiet nur einmal geladen werden.
 * ==========================================================================================
 */

import { haversineDistanceM } from './geo.js';
import { createTerrariumTileProvider } from './elevation.js';
import { isTimeoutError } from './fetch-timeout.js';
import { planWaterSupply } from './planner.js';

export const DEFAULT_COMPARE_MAX_CANDIDATES = 5;
export const MAX_COMPARE_CANDIDATES = 8;
export const DEFAULT_COMPARE_RADIUS_M = 2500;

const WATER_EMERGENCY_TYPES = new Set([
  'fire_hydrant',
  'suction_point',
  'water_tank',
  'cistern',
  'fire_water_pond'
]);

const KIND_LABELS = {
  pillar: { de: 'Überflurhydrant', en: 'Pillar hydrant' },
  underground: { de: 'Unterflurhydrant', en: 'Underground hydrant' },
  wall: { de: 'Wandhydrant', en: 'Wall hydrant' },
  pipe: { de: 'Steigleitung', en: 'Dry riser / standpipe' },
  suction_point: { de: 'Saugstelle', en: 'Suction point' },
  water_tank: { de: 'Löschwasserbehälter', en: 'Water tank' },
  fire_water_pond: { de: 'Löschwasserteich', en: 'Fire water pond' },
  hydrant: { de: 'Hydrant', en: 'Hydrant' }
};

/**
 * Parst eine OSM-Durchmesser-Angabe (z. B. "100", "DN 100", "80 mm") konservativ in mm.
 * Gibt bei fehlender oder unplausibler Angabe `null` zurück – niemals raten.
 *
 * @param {unknown} raw
 * @returns {number | null}
 */
export function parseDiameterMm(raw) {
  if (raw == null) return null;
  const str = String(raw).trim();
  if (!str) return null;
  const match = str.match(/^(?:DN\s*)?(\d+(?:[.,]\d+)?)\s*(?:mm)?$/i);
  if (!match) return null;
  const val = Number(match[1].replace(',', '.'));
  if (!Number.isFinite(val) || val < 25 || val > 2000) return null;
  return Math.round(val);
}

/**
 * Parst eine OSM-Volumenangabe (z. B. "100", "100 m3", "100 m³") konservativ in m³.
 *
 * @param {unknown} raw
 * @returns {number | null}
 */
export function parseVolumeM3(raw) {
  if (raw == null) return null;
  const str = String(raw).trim();
  if (!str) return null;
  const match = str.match(/^(\d+(?:[.,]\d+)?)\s*(?:m3|m³|cbm)?$/i);
  if (!match) return null;
  const val = Number(match[1].replace(',', '.'));
  if (!Number.isFinite(val) || val <= 0 || val > 1_000_000) return null;
  return Math.round(val);
}

/**
 * Prüft, ob ein rohes OSM-Element eine Wasserentnahmestelle ist
 * (schließt Feuerwachen und Defibrillatoren explizit aus).
 *
 * @param {object} el
 * @returns {boolean}
 */
export function isWaterSourceElement(el) {
  if (!el || typeof el !== 'object') return false;
  const tags = el.tags || {};
  if (tags.amenity === 'fire_station' || tags.building === 'fire_station') return false;
  if (tags.emergency === 'defibrillator') return false;
  if (WATER_EMERGENCY_TYPES.has(tags.emergency)) return true;
  if (typeof tags['fire_hydrant:type'] === 'string' && tags['fire_hydrant:type'].trim()) return true;
  return false;
}

function classifyKind(tags) {
  if (tags.emergency === 'suction_point') return 'suction_point';
  if (tags.emergency === 'water_tank' || tags.emergency === 'cistern') return 'water_tank';
  if (tags.emergency === 'fire_water_pond') return 'fire_water_pond';
  const fhType = String(tags['fire_hydrant:type'] || '').trim().toLowerCase();
  if (fhType === 'pillar') return 'pillar';
  if (fhType === 'underground') return 'underground';
  if (fhType === 'wall') return 'wall';
  if (fhType === 'pipe') return 'pipe';
  return 'hydrant';
}

function buildSourceLabel({ kind, diameterMm, volumeM3, ref, name, lang = 'de' }) {
  const base = (KIND_LABELS[kind] || KIND_LABELS.hydrant)[lang === 'en' ? 'en' : 'de'];
  const details = [];
  if (diameterMm != null) details.push(`DN ${diameterMm}`);
  if (volumeM3 != null) details.push(`${volumeM3} m³`);
  const suffix = name || ref;
  const head = details.length ? `${base} ${details.join(' · ')}` : base;
  return suffix ? `${head} (${suffix})` : head;
}

/**
 * Extrahiert und normalisiert Wasserentnahmestellen aus rohen OSM-/Pipeline-Elementen
 * (oder übernimmt bereits normalisierte Quellen-Objekte `{ lat, lon, label }`).
 *
 * @param {Array<object>} elements
 * @param {{ lang?: 'de' | 'en' }} [options]
 * @returns {Array<{
 *   id: string,
 *   lat: number,
 *   lon: number,
 *   kind: string,
 *   kindLabelDe: string,
 *   kindLabelEn: string,
 *   diameterMm: number | null,
 *   volumeM3: number | null,
 *   flowRateRaw: string | null,
 *   ref: string | null,
 *   name: string | null,
 *   label: string
 * }>}
 */
export function extractWaterSources(elements, { lang = 'de' } = {}) {
  if (!Array.isArray(elements)) return [];
  const out = [];
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (!el || typeof el !== 'object') continue;

    // Bereits normalisierte Quelle (ohne `tags`) direkt übernehmen
    if (!el.tags && Number.isFinite(el.lat) && Number.isFinite(el.lon)) {
      const kind = el.kind && KIND_LABELS[el.kind] ? el.kind : 'hydrant';
      const labels = KIND_LABELS[kind];
      const diameterMm = el.diameterMm != null ? parseDiameterMm(el.diameterMm) : null;
      const volumeM3 = el.volumeM3 != null ? parseVolumeM3(el.volumeM3) : null;
      out.push({
        id: String(el.id ?? `src-${i}`),
        lat: el.lat,
        lon: el.lon,
        kind,
        kindLabelDe: labels.de,
        kindLabelEn: labels.en,
        diameterMm,
        volumeM3,
        flowRateRaw: el.flowRateRaw ? String(el.flowRateRaw).trim() : null,
        ref: el.ref ? String(el.ref).trim() : null,
        name: el.name ? String(el.name).trim() : null,
        label: el.label || buildSourceLabel({ kind, diameterMm, volumeM3, ref: el.ref, name: el.name, lang })
      });
      continue;
    }

    if (!isWaterSourceElement(el)) continue;
    const lat = Number.isFinite(el.lat) ? el.lat : el.center?.lat;
    const lon = Number.isFinite(el.lon) ? el.lon : el.center?.lon;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    const tags = el.tags || {};
    const kind = classifyKind(tags);
    const labels = KIND_LABELS[kind];
    const diameterMm = parseDiameterMm(tags['fire_hydrant:diameter'] ?? tags.diameter);
    const volumeM3 = parseVolumeM3(tags['water_tank:volume'] ?? tags.volume);
    const flowRateRaw =
      typeof tags['fire_hydrant:flow_rate'] === 'string' && tags['fire_hydrant:flow_rate'].trim()
        ? tags['fire_hydrant:flow_rate'].trim()
        : typeof tags.flow_rate === 'string' && tags.flow_rate.trim()
          ? tags.flow_rate.trim()
          : null;
    const ref = typeof tags.ref === 'string' && tags.ref.trim() ? tags.ref.trim() : null;
    const name = typeof tags.name === 'string' && tags.name.trim() ? tags.name.trim() : null;
    const id = el.id != null ? `${el.type || 'node'}/${el.id}` : `osm-${i}`;

    out.push({
      id,
      lat,
      lon,
      kind,
      kindLabelDe: labels.de,
      kindLabelEn: labels.en,
      diameterMm,
      volumeM3,
      flowRateRaw,
      ref,
      name,
      label: buildSourceLabel({ kind, diameterMm, volumeM3, ref, name, lang })
    });
  }
  return out;
}

/**
 * Wählt die nächsten Wasserentnahmestellen rund um `target` per Luftlinie aus.
 * Dedupliziert nach `id` und sehr nahen Koordinaten (< 5 m).
 *
 * @param {Array<object>} elementsOrSources
 * @param {{ lat: number, lon: number }} target
 * @param {{ maxCandidates?: number, maxRadiusM?: number, lang?: 'de' | 'en' }} [options]
 */
export function selectWaterSourceCandidates(
  elementsOrSources,
  target,
  { maxCandidates = DEFAULT_COMPARE_MAX_CANDIDATES, maxRadiusM = DEFAULT_COMPARE_RADIUS_M, lang = 'de' } = {}
) {
  if (!target || !Number.isFinite(target.lat) || !Number.isFinite(target.lon)) {
    throw new Error('Zielpunkt (target) benötigt gültige Koordinaten (lat, lon).');
  }

  const limit = Math.max(1, Math.min(MAX_COMPARE_CANDIDATES, Math.floor(maxCandidates)));
  const sources = extractWaterSources(elementsOrSources, { lang });

  const withDistance = sources
    .map((source) => ({
      source,
      airDistanceM: Math.round(haversineDistanceM(source, target))
    }))
    .filter((entry) => entry.airDistanceM <= maxRadiusM)
    .sort((a, b) => a.airDistanceM - b.airDistanceM || a.source.id.localeCompare(b.source.id));

  const picked = [];
  const seenIds = new Set();
  for (const entry of withDistance) {
    if (seenIds.has(entry.source.id)) continue;
    const tooClose = picked.some(
      (prev) => haversineDistanceM(prev.source, entry.source) < 5
    );
    if (tooClose) continue;
    seenIds.add(entry.source.id);
    picked.push(entry);
    if (picked.length >= limit) break;
  }

  return picked;
}

/**
 * Vergleicht die nächsten Wasserentnahmestellen rund um ein Ziel deterministisch über
 * `planWaterSupply()` (Wege-Routing + Höhenprofil + FwDV-Hydraulik).
 *
 * Sortiert ausschließlich nach nachvollziehbaren Rechengrößen:
 * 1. Anzahl benötigter Pumpen (aufsteigend)
 * 2. Schlauchlänge / Streckenlänge in Metern (aufsteigend)
 * 3. Gesamtanstieg in Metern (aufsteigend)
 *
 * @param {object} params
 * @param {{ lat: number, lon: number, label?: string }} params.target
 * @param {Array<object>} params.sources Rohe OSM-Elemente oder normalisierte Quellen
 * @param {number} [params.maxCandidates=5]
 * @param {number} [params.maxRadiusM=2500]
 * @param {number} [params.flowLpm=800]
 * @param {number} [params.lines=1]
 * @param {'tracks' | 'sw' | 'direct'} [params.routeMode='tracks']
 * @param {number} [params.pumpOutBar=8.0]
 * @param {'de' | 'en'} [params.lang='de']
 * @param {typeof fetch} [params.fetchImpl]
 * @param {(points: Array<{lat:number, lon:number, distanceM:number}>) => Promise<{samples:any[], tilesLoaded:number, source:string}>} [params.elevationProvider]
 * @param {(progress: { completed: number, total: number, current: object }) => void} [params.onProgress]
 */
export async function compareWaterSources({
  target,
  sources,
  maxCandidates = DEFAULT_COMPARE_MAX_CANDIDATES,
  maxRadiusM = DEFAULT_COMPARE_RADIUS_M,
  flowLpm = 800,
  lines = 1,
  routeMode = 'tracks',
  pumpOutBar = 8.0,
  lang = 'de',
  fetchImpl,
  tileProvider,
  elevationProvider,
  onCandidates,
  onProgress
}) {
  if (!target || !Number.isFinite(target.lat) || !Number.isFinite(target.lon)) {
    throw new Error('Zielpunkt (target) benötigt gültige Koordinaten (lat, lon).');
  }

  const targetNormalized = {
    lat: target.lat,
    lon: target.lon,
    label: target.label || `${target.lat.toFixed(5)}, ${target.lon.toFixed(5)}`
  };

  const candidates = selectWaterSourceCandidates(sources, targetNormalized, {
    maxCandidates,
    maxRadiusM,
    lang
  });
  if (typeof onCandidates === 'function') {
    onCandidates(candidates);
  }

  // Gemeinsamer Höhenkachel-Provider, damit Terrarium-Kacheln über alle Kandidaten gecacht bleiben.
  // Wichtig: `createTerrariumTileProvider()` ist ein `(z, x, y)`-Tile-Loader (`tileProvider`),
  // kein `elevationProvider` – `sampleElevationProfile()` bleibt das Standard-Profil-Sampling.
  const sharedTileProvider = tileProvider || (elevationProvider ? undefined : createTerrariumTileProvider({ fetchImpl }));

  // Ein hängender Dienst kostet die Wartezeit nur einmal, nicht je Kandidat
  const serviceHealth = {};
  let elevationTimeout = null;
  const evaluated = [];
  for (let i = 0; i < candidates.length; i++) {
    const { source, airDistanceM } = candidates[i];
    try {
      if (elevationTimeout) throw elevationTimeout;
      const plan = await planWaterSupply({
        from: { lat: source.lat, lon: source.lon, label: source.label },
        to: targetNormalized,
        flowLpm,
        lines,
        routeMode,
        pumpOutBar,
        fetchImpl,
        tileProvider: sharedTileProvider,
        elevationProvider,
        serviceHealth
      });
      evaluated.push({ source, airDistanceM, plan, error: null });
    } catch (err) {
      // Routing fängt Zeitüberschreitungen selbst ab; hier kommt nur die der Höhendaten an
      if (isTimeoutError(err)) elevationTimeout = err;
      evaluated.push({ source, airDistanceM, plan: null, error: err?.message || String(err) });
    }
    if (typeof onProgress === 'function') {
      onProgress({ completed: i + 1, total: candidates.length, current: source });
    }
  }

  // Nur nachweislich hindernisfreie Routen (`obstaclesChecked === true` und 0 kritische Hindernisse)
  // erhalten Rang 0; ungeprüfte Fallbacks (z. B. OSRM/Luftlinie) werden nicht bevorzugt.
  const obstacleTier = (plan) => {
    if (!plan.route?.obstaclesChecked) return 1;
    const crit = (plan.obstacles || []).filter((o) => o.severity === 'critical').length;
    return crit === 0 ? 0 : 1;
  };

  evaluated.sort((a, b) => {
    if (a.plan && !b.plan) return -1;
    if (!a.plan && b.plan) return 1;
    if (!a.plan && !b.plan) return a.airDistanceM - b.airDistanceM;
    const tierA = obstacleTier(a.plan);
    const tierB = obstacleTier(b.plan);
    if (tierA !== tierB) return tierA - tierB;
    const sa = a.plan.stats;
    const sb = b.plan.stats;
    if (sa.pumpCount !== sb.pumpCount) return sa.pumpCount - sb.pumpCount;
    if (sa.totalDistanceM !== sb.totalDistanceM) return sa.totalDistanceM - sb.totalDistanceM;
    if (sa.totalAscentM !== sb.totalAscentM) return sa.totalAscentM - sb.totalAscentM;
    return a.airDistanceM - b.airDistanceM;
  });

  return {
    target: targetNormalized,
    assumptions: {
      flowLpm,
      lines,
      routeMode,
      pumpOutBar,
      maxCandidates: Math.max(1, Math.min(MAX_COMPARE_CANDIDATES, Math.floor(maxCandidates))),
      maxRadiusM
    },
    candidatesCount: candidates.length,
    evaluatedCount: evaluated.filter((e) => e.plan != null).length,
    results: evaluated,
    disclaimer:
      lang === 'en'
        ? 'Comparison sorted by calculated pumps, hose distance, and ascent only. Selecting a water source is a tactical decision. Missing OSM attributes (e.g., diameter) are shown as unknown and never estimated.'
        : 'Vergleich ausschließlich sortiert nach rechnerischer Pumpenanzahl, Schlauchlänge und Anstieg. Die Auswahl der Wasserentnahmestelle ist Einsatztaktik und bleibt beim Menschen. Fehlende OSM-Angaben (z. B. Durchmesser) werden als unbekannt ausgewiesen und nicht geschätzt.'
  };
}
