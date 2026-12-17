/**
 * Feuerwehr-Wege-Routing (BRouter mit eigenen Schlauch-Profilen) und Geocoding.
 *
 * Warum BRouter statt OSRM?
 * - Erlaubt eigene, maßgeschneiderte Feuerwehr-Profile direkt per HTTP:
 *   1. `tracks` (Standard): Bevorzugt Feld-, Wald- und Wirtschaftswege (auch `agricultural`/`forestry`)
 *      sowie kurze Pfade; meidet Hauptstraßen und sperrt Autobahnen/Kraftfahrstraßen.
 *   2. `sw` (Schlauchwagen): Nur mit Fahrzeugen befahrbare Straßen und befestigte Feld-/Waldwege
 *      (`tracktype` grade1–3, inkl. Wirtschaftswege); sperrt schmale Pfade, Treppen und Autobahnen.
 *   3. `direct`: Luftlinie / Querfeldein.
 * - CORS-fähig (`Access-Control-Allow-Origin: *`), kein API-Key, kostenlos.
 * - Sanfte Fallback-Kette: BRouter Custom-Profil → BRouter Standardprofil → OSRM → Luftlinie.
 */

import { isTimeoutError, SERVICE_TIMEOUTS_MS, withTimeout } from './fetch-timeout.js';
import { haversineDistanceM } from './geo.js';

export const DEFAULT_BROUTER_URL = 'https://brouter.de/brouter';
export const DEFAULT_OSRM_BASE_URL = 'https://router.project-osrm.org/route/v1/foot';
export const DEFAULT_PHOTON_URL = 'https://photon.komoot.io/api/';
export const DEFAULT_PHOTON_REVERSE_URL = 'https://photon.komoot.io/reverse';

/** Eigenes BRouter-Profil: Lange Wegstrecke über Feld-/Waldwege & Pfade (zu Fuß verlegbar). */
export const BROUTER_PROFILE_TRACKS = `---context:global
assign validForFoot = true
assign considerTurnRestrictions = false
assign downhillcost = 0
assign uphillcost = 0

---context:way
assign istrack = highway=track|service|unclassified|residential|living_street
assign ispath = highway=path|footway|bridleway|cycleway
assign ismainroad = highway=primary|primary_link|secondary|secondary_link|tertiary|tertiary_link
assign isforbidden = highway=motorway|motorway_link|trunk|trunk_link|construction|proposed|raceway

assign costfactor
  switch isforbidden 10000
  switch highway=steps 3.0
  switch istrack 1.0
  switch ispath 1.15
  switch ismainroad 1.8
  2.0

---context:node
assign initialcost
  switch railway=level_crossing|crossing 1500
  0
`;

/** Eigenes BRouter-Profil: Befahrbare Straßen & gute Feld-/Waldwege für Schlauchwagen (SW). */
export const BROUTER_PROFILE_SW = `---context:global
assign validForCars = true
assign considerTurnRestrictions = false
assign downhillcost = 0
assign uphillcost = 0

---context:way
assign isgoodtrack = and highway=track not tracktype=grade4|grade5
assign islocalroad = highway=service|unclassified|residential|living_street
assign ismainroad = highway=primary|primary_link|secondary|secondary_link|tertiary|tertiary_link
assign isforbidden = highway=motorway|motorway_link|trunk|trunk_link|path|footway|steps|bridleway|cycleway|construction|proposed|raceway

assign costfactor
  switch isforbidden 10000
  switch isgoodtrack 1.05
  switch islocalroad 1.0
  switch ismainroad 1.35
  switch highway=track 4.0
  10000

---context:node
assign initialcost
  switch railway=level_crossing|crossing 1500
  switch barrier=bollard|cycle_barrier|stile|turnstile|kissing_gate 10000
  switch barrier=gate|lift_gate|swing_gate 300
  0
`;

const SW_BARRIER_VALUES = new Set(['gate', 'lift_gate', 'swing_gate', 'bollard', 'chain', 'block', 'cycle_barrier']);

function parseTagString(raw) {
  const tags = {};
  if (typeof raw !== 'string' || !raw.trim()) return tags;
  for (const token of raw.trim().split(/\s+/)) {
    const eq = token.indexOf('=');
    if (eq > 0) {
      tags[token.slice(0, eq)] = token.slice(eq + 1);
    }
  }
  return tags;
}

/**
 * Wertet die BRouter-Segmenttabelle (`feature.properties.messages`) nach taktisch relevanten
 * Hindernissen entlang der Schlauchleitung aus (Bahnübergänge, Autobahnen/Kraftfahrstraßen,
 * Furten, Bundes-/Staatsstraßen sowie Durchfahrtshindernisse im Schlauchwagen-Modus).
 *
 * @param {Array<Array<string>>} messages
 * @param {{ mode?: string, initialOffsetM?: number }} [options]
 * @returns {Array<{
 *   type: 'railway_crossing' | 'motorway_crossing' | 'ford' | 'major_road' | 'barrier',
 *   severity: 'critical' | 'warning',
 *   label: string,
 *   distanceM: number,
 *   lat: number,
 *   lon: number,
 *   message: string
 * }>}
 */
export function extractBrouterObstacles(messages, { mode = 'tracks', initialOffsetM = 0 } = {}) {
  if (!Array.isArray(messages) || messages.length < 2) return [];
  const header = Array.isArray(messages[0]) ? messages[0] : [];
  const col = (name, fallback) => {
    const idx = header.indexOf(name);
    return idx >= 0 ? idx : fallback;
  };
  const lonIdx = col('Longitude', 0);
  const latIdx = col('Latitude', 1);
  const distIdx = col('Distance', 3);
  const wayIdx = col('WayTags', 9);
  const nodeIdx = col('NodeTags', 10);

  const obstacles = [];
  const lastDistByType = new Map();
  let cumDistM = Number.isFinite(initialOffsetM) ? Math.max(0, initialOffsetM) : 0;

  const pushObstacle = (obs, dedupeRadiusM = 80) => {
    const prevDist = lastDistByType.get(obs.type);
    if (prevDist != null && Math.abs(obs.distanceM - prevDist) < dedupeRadiusM) return;
    lastDistByType.set(obs.type, obs.distanceM);
    obstacles.push(obs);
  };

  for (let i = 1; i < messages.length; i++) {
    const row = messages[i];
    if (!Array.isArray(row)) continue;

    const segDist = Number(row[distIdx]);
    if (Number.isFinite(segDist) && segDist > 0) {
      cumDistM += segDist;
    }
    const distM = Math.round(cumDistM);
    const rawLon = Number(row[lonIdx]);
    const rawLat = Number(row[latIdx]);
    // BRouter liefert Longitude/Latitude in `properties.messages` stets als ganzzahlige Mikrograd
    // (auch nahe dem Nullmeridian / Äquator, z. B. "100" = 0.0001°).
    const lon = Number.isFinite(rawLon) ? rawLon / 1e6 : NaN;
    const lat = Number.isFinite(rawLat) ? rawLat / 1e6 : NaN;
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;

    const wayTags = parseTagString(row[wayIdx]);
    const nodeTags = parseTagString(row[nodeIdx]);

    if (
      nodeTags.railway === 'level_crossing' ||
      nodeTags.railway === 'crossing' ||
      wayTags.railway === 'level_crossing' ||
      wayTags.railway === 'crossing'
    ) {
      pushObstacle(
        {
          type: 'railway_crossing',
          severity: 'critical',
          label: 'Bahnübergang',
          distanceM: distM,
          lat,
          lon,
          message: `Bahnübergang bei ca. ${distM} m — Schlauchleitung über Gleise regulär nicht zulässig (Gleissperrung nötig). Unter-/Überführung oder andere Wasserstelle prüfen.`
        },
        25
      );
    }

    if (
      wayTags.highway === 'motorway' ||
      wayTags.highway === 'motorway_link' ||
      wayTags.highway === 'trunk' ||
      wayTags.highway === 'trunk_link'
    ) {
      pushObstacle(
        {
          type: 'motorway_crossing',
          severity: 'critical',
          label: 'Autobahn / Kraftfahrstraße',
          distanceM: distM,
          lat,
          lon,
          message: `Autobahn / Kraftfahrstraße bei ca. ${distM} m — nicht mit Schlauchleitung überquerbar. Brücke/Unterführung oder andere Wasserstelle wählen.`
        },
        120
      );
    }

    if (nodeTags.ford === 'yes' || wayTags.ford === 'yes') {
      pushObstacle(
        {
          type: 'ford',
          severity: 'critical',
          label: 'Furt / Gewässerquerung',
          distanceM: distM,
          lat,
          lon,
          message: `Furt / Gewässerquerung bei ca. ${distM} m — Verlegung und Befahrbarkeit vor Ort prüfen.`
        },
        50
      );
    }

    if (
      wayTags.highway === 'primary' ||
      wayTags.highway === 'primary_link' ||
      wayTags.highway === 'secondary' ||
      wayTags.highway === 'secondary_link'
    ) {
      pushObstacle(
        {
          type: 'major_road',
          severity: 'warning',
          label: 'Bundes-/Staatsstraße',
          distanceM: distM,
          lat,
          lon,
          message: `Bundes-/Staatsstraße bei ca. ${distM} m — Schlauchbrücken und Verkehrsabsicherung einplanen.`
        },
        150
      );
    }

    if (mode === 'sw' && nodeTags.barrier && SW_BARRIER_VALUES.has(nodeTags.barrier)) {
      pushObstacle(
        {
          type: 'barrier',
          severity: 'warning',
          label: 'Schranke / Poller',
          distanceM: distM,
          lat,
          lon,
          message: `Durchfahrtshindernis (${nodeTags.barrier}) bei ca. ${distM} m — Zufahrt für Schlauchwagen prüfen.`
        },
        30
      );
    }
  }

  return obstacles;
}

const uploadedProfileIds = new Map();

/** Pause vor der einen Wiederholung, wenn BRouter wegen Überlast abgebrochen hat. */
const OVERLOAD_RETRY_DELAY_MS = 500;

/**
 * Profil-Kennungen von BRouter, gemerkt für den offenen Tab: spart den Upload (1–2 s) nach
 * Neuladen oder beim Wechsel zwischen Karte und /relay/. Bewusst sessionStorage: Die Kennung
 * ist je Upload eindeutig und soll keinen Browser über Sitzungen hinweg wiedererkennbar machen.
 */
const PROFILE_STORAGE_KEY = 'ofm_relay_profiles';

function profileCacheKey(profileKey, profileText, brouterUrl) {
  let hash = 5381;
  for (let i = 0; i < profileText.length; i++) hash = ((hash * 33) ^ profileText.charCodeAt(i)) >>> 0;
  // Prüfsumme im Schlüssel: Ein geändertes Profil wird nach einem Update neu hochgeladen
  return `${brouterUrl}::${profileKey}::${hash.toString(36)}`;
}

function readStoredProfiles() {
  try {
    const data = JSON.parse(sessionStorage.getItem(PROFILE_STORAGE_KEY) || '{}');
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
}

function rememberProfileId(cacheKey, id) {
  const stored = readStoredProfiles();
  if (id) {
    uploadedProfileIds.set(cacheKey, id);
    stored[cacheKey] = id;
  } else {
    uploadedProfileIds.delete(cacheKey);
    delete stored[cacheKey];
  }
  try {
    sessionStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // Speicher gesperrt oder nicht vorhanden: dann gilt die Kennung nur für diese Seite
  }
}

function knownProfileId(cacheKey) {
  const id = uploadedProfileIds.get(cacheKey) ?? readStoredProfiles()[cacheKey];
  return typeof id === 'string' && id ? id : null;
}

async function uploadBrouterProfile(cacheKey, profileText, brouterUrl, fetchImpl, timeoutMs) {
  const data = await withTimeout('BRouter-Profil', timeoutMs, async (signal) => {
    const res = await fetchImpl(`${brouterUrl}/profile`, { method: 'POST', body: profileText, signal });
    if (!res.ok) throw new Error(`BRouter-Profil-Upload HTTP ${res.status}`);
    return res.json();
  });
  if (!data?.profileid) throw new Error('BRouter lieferte keine profileid.');
  rememberProfileId(cacheKey, data.profileid);
  return data.profileid;
}

/**
 * Hängt die exakt angefragten Start-/Zielpunkte an die geroutete Geometrie an,
 * falls der Router auf einen nahegelegenen Weg gesnapt hat (> 2 m Abstand).
 * So gehen Anschlussstücke (z. B. vom Bach bis zum Feldweg) in Schlauchlänge und Höhe ein.
 */
function attachRequestedEndpoints(points, from, to) {
  const out = [...points];
  if (haversineDistanceM(from, out[0]) > 2) {
    out.unshift({ lat: from.lat, lon: from.lon });
  }
  if (haversineDistanceM(out[out.length - 1], to) > 2) {
    out.push({ lat: to.lat, lon: to.lon });
  }
  return out;
}

function normalizeViaPoints(viaPoints) {
  if (!Array.isArray(viaPoints)) return [];
  return viaPoints
    .filter((p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon))
    .map((p) => {
      const out = { lat: p.lat, lon: p.lon };
      if (p.directAfter) out.directAfter = true;
      if (p.routedAfter) out.routedAfter = true;
      return out;
    });
}

function polylineLengthM(points) {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += haversineDistanceM(points[i - 1], points[i]);
  }
  return total;
}

async function routeSingleLegBlock(from, to, viaPoints, mode, options, distanceOffsetM = 0) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;

  const timeouts = { ...SERVICE_TIMEOUTS_MS, ...options.timeouts };
  // Merkt sich Zeitüberschreitungen für diese Berechnung: weitere Abschnitte oder
  // Vergleichsstrecken warten nicht erneut auf denselben hängenden Server.
  const health = options.serviceHealth ?? {};

  // 1. Primär: BRouter mit maßgeschneidertem Feuerwehr-Profil
  try {
    if (health.brouter) throw health.brouter;
    return await routeWithBrouter(from, to, mode, {
      viaPoints,
      brouterUrl: options.brouterUrl ?? DEFAULT_BROUTER_URL,
      fetchImpl,
      distanceOffsetM,
      timeouts
    });
  } catch (brouterErr) {
    if (isTimeoutError(brouterErr) && !health.brouter) {
      // Gesamte Wartezeit nennen, nicht nur den Rest nach dem Profil-Upload
      brouterErr.message = `keine Antwort nach ${Math.max(1, Math.round(timeouts.brouter / 1000))} s`;
      health.brouter = brouterErr;
    }
    // 2. Fallback: OSRM
    try {
      if (health.osrm) throw health.osrm;
      options.onProgress?.('route_fallback');
      const points = await routeWithOsrm(from, to, {
        viaPoints,
        osrmBaseUrl: options.osrmBaseUrl ?? DEFAULT_OSRM_BASE_URL,
        fetchImpl,
        timeoutMs: timeouts.osrm
      });
      return {
        points,
        obstacles: [],
        obstaclesChecked: false,
        mode,
        source: 'OSRM (Fallback)',
        fallbackNotice: `BRouter nicht verfügbar (${brouterErr.message}); Ausweich-Routing über OSRM genutzt – ohne Feuerwehr-Profil, Bahnübergänge und andere Hindernisse sind nicht geprüft.`
      };
    } catch (osrmErr) {
      if (isTimeoutError(osrmErr)) health.osrm = osrmErr;
      // 3. Letzter Fallback: Luftlinie
      return {
        points: [{ lat: from.lat, lon: from.lon }, ...viaPoints.map((p) => ({ lat: p.lat, lon: p.lon })), { lat: to.lat, lon: to.lon }],
        obstacles: [],
        obstaclesChecked: false,
        mode: 'direct',
        source: 'Luftlinie (Fallback)',
        fallbackNotice: `Wege-Routing nicht verfügbar (${brouterErr.message} / ${osrmErr.message}); es wurde mit Luftlinie gerechnet.`
      };
    }
  }
}

function projectPointOnSegmentMeters(p, a, b) {
  const cosLat = Math.cos(((a.lat + b.lat) * 0.5 * Math.PI) / 180);
  const toX = (lon) => lon * 111320 * cosLat;
  const toY = (lat) => lat * 110540;
  const px = toX(p.lon);
  const py = toY(p.lat);
  const ax = toX(a.lon);
  const ay = toY(a.lat);
  const bx = toX(b.lon);
  const by = toY(b.lat);
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq > 0 ? ((px - ax) * dx + (py - ay) * dy) / lenSq : 0;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return {
    distSq: (px - cx) ** 2 + (py - cy) ** 2,
    t,
    segLenM: Math.sqrt(lenSq)
  };
}

function projectPointAlongPolyline(pt, polyline, minAlongM = 0) {
  let cumM = 0;
  let bestDistSq = Infinity;
  let bestAlongM = minAlongM;
  for (let i = 0; i < polyline.length - 1; i++) {
    const proj = projectPointOnSegmentMeters(pt, polyline[i], polyline[i + 1]);
    const segStartM = cumM;
    const segEndM = cumM + proj.segLenM;
    if (segEndM >= minAlongM) {
      let t = proj.t;
      if (segStartM + t * proj.segLenM < minAlongM && proj.segLenM > 0) {
        t = Math.min(1, (minAlongM - segStartM) / proj.segLenM);
      }
      const alongM = segStartM + t * proj.segLenM;
      // Bei korrigiertem t Abstand zum geklemmten Punkt bestimmen
      let distSq = proj.distSq;
      if (t !== proj.t) {
        const clamped = {
          lat: polyline[i].lat + t * (polyline[i + 1].lat - polyline[i].lat),
          lon: polyline[i].lon + t * (polyline[i + 1].lon - polyline[i].lon)
        };
        distSq = projectPointOnSegmentMeters(pt, clamped, clamped).distSq;
      }
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        bestAlongM = alongM;
      }
    }
    cumM = segEndM;
  }
  return { alongM: bestAlongM, distSq: bestDistSq };
}

/**
 * Bestimmt die passende Einfügeposition eines neuen Stützpunkts `pt` zwischen `from`, `vias` und `to`.
 * Liegt eine geroutete Streckengeometrie `routePoints` vor, wird der Klick entlang dieser
 * tatsächlichen Geometrie den jeweiligen Etappen (monoton je bestehendem Stützpunkt) zugeordnet,
 * damit Umwege eines Routenabschnitts nicht fälschlich einer anderen Luftlinien-Sehne zugeschlagen werden.
 *
 * @param {{ lat: number, lon: number }} pt
 * @param {{ lat: number, lon: number }} from
 * @param {Array<{ lat: number, lon: number }>} vias
 * @param {{ lat: number, lon: number }} to
 * @param {Array<{ lat: number, lon: number }> | null} [routePoints]
 * @returns {number}
 */
export function findViaInsertIndex(pt, from, vias, to, routePoints = null) {
  if (!Array.isArray(vias) || vias.length === 0) return 0;

  if (Array.isArray(routePoints) && routePoints.length >= 2) {
    let minAlongM = 0;
    const viaAlongM = [];
    for (const via of vias) {
      const proj = projectPointAlongPolyline(via, routePoints, minAlongM);
      viaAlongM.push(proj.alongM);
      minAlongM = proj.alongM;
    }
    const clickProj = projectPointAlongPolyline(pt, routePoints, 0);
    let idx = 0;
    while (idx < viaAlongM.length && clickProj.alongM > viaAlongM[idx]) {
      idx++;
    }
    return idx;
  }

  const anchors = [from, ...vias, to];
  let bestIdx = vias.length;
  let bestDistSq = Infinity;
  for (let i = 0; i < anchors.length - 1; i++) {
    const { distSq } = projectPointOnSegmentMeters(pt, anchors[i], anchors[i + 1]);
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      bestIdx = i;
    }
  }
  return bestIdx;
}

async function routeWithBrouter(from, to, mode, { viaPoints = [], brouterUrl = DEFAULT_BROUTER_URL, fetchImpl = globalThis.fetch, distanceOffsetM = 0, timeouts = SERVICE_TIMEOUTS_MS } = {}) {
  const base = brouterUrl.replace(/\/$/, '');
  const profileText = mode === 'sw' ? BROUTER_PROFILE_SW : BROUTER_PROFILE_TRACKS;
  const fallbackProfile = mode === 'sw' ? 'car-eco' : 'hiking-beta';

  // Eine gemeinsame Frist für Upload, Route und eine mögliche Wiederholung
  const deadline = Date.now() + timeouts.brouter;
  const cacheKey = profileCacheKey(mode, profileText, base);
  const upload = () => uploadBrouterProfile(
    cacheKey, profileText, base, fetchImpl, Math.min(timeouts.brouterProfile, deadline - Date.now())
  );

  const knownId = knownProfileId(cacheKey);
  let profileParam = knownId;
  let usedCustom = true;
  if (!profileParam) {
    try {
      profileParam = await upload();
    } catch {
      profileParam = fallbackProfile;
      usedCustom = false;
    }
  }

  const waypoints = [from, ...viaPoints, to];
  const lonlats = waypoints.map((p) => `${p.lon},${p.lat}`).join('|');
  const requestRoute = (profile) => withTimeout('BRouter', deadline - Date.now(), async (signal) => {
    const url = `${base}?lonlats=${encodeURIComponent(lonlats)}&profile=${encodeURIComponent(profile)}&alternativeidx=0&format=geojson`;
    const res = await fetchImpl(url, { signal });
    if (!res.ok) {
      // Unter Last bricht BRouter Anfragen selbst ab: „operation killed by thread-priority-watchdog“ (HTTP 400)
      const overloaded = /watchdog/i.test((await res.text?.().catch(() => '')) ?? '');
      const err = new Error(overloaded ? 'BRouter überlastet' : `BRouter HTTP ${res.status}`);
      err.httpStatus = res.status;
      err.overloaded = overloaded;
      throw err;
    }
    return res.json();
  });

  let data;
  try {
    data = await requestRoute(profileParam);
  } catch (err) {
    if (err.overloaded) {
      // Überlast liegt nicht am Profil: kurz warten, dann einmal mit derselben Kennung wiederholen
      await new Promise((resolve) => setTimeout(resolve, OVERLOAD_RETRY_DELAY_MS));
    } else if (knownId && err.httpStatus === 500) {
      // Gemerkte Kennung ist auf dem Server abgelaufen: einmal neu hochladen
      rememberProfileId(cacheKey, null);
      profileParam = await upload();
    } else {
      throw err;
    }
    data = await requestRoute(profileParam);
  }
  const coords = data?.features?.[0]?.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) {
    throw new Error('Keine Route in BRouter-Antwort enthalten.');
  }
  const rawPoints = coords.map(([lon, lat]) => ({ lat, lon }));
  const startSnapM = haversineDistanceM(from, rawPoints[0]);
  const endSnapM = haversineDistanceM(rawPoints[rawPoints.length - 1], to);
  const startSnapped = startSnapM > 2;
  const endSnapped = endSnapM > 2;
  const baseOffsetM = Number.isFinite(distanceOffsetM) ? Math.max(0, distanceOffsetM) : 0;
  const initialOffsetM = baseOffsetM + (startSnapped ? startSnapM : 0);
  const points = attachRequestedEndpoints(rawPoints, from, to);
  const messages = data?.features?.[0]?.properties?.messages;
  const obstaclesChecked = Array.isArray(messages) && messages.length >= 2;
  const obstacles = extractBrouterObstacles(messages, {
    mode,
    initialOffsetM
  });
  const modeLabel = mode === 'sw' ? 'Schlauchwagen / befahrbare Wege' : 'Feld- & Waldwege';
  return {
    points,
    obstacles,
    obstaclesChecked,
    startSnapped,
    endSnapped,
    mode,
    source: usedCustom ? `BRouter (Feuerwehr-Profil: ${modeLabel})` : `BRouter (${fallbackProfile})`
  };
}

async function routeWithOsrm(from, to, { viaPoints = [], osrmBaseUrl = DEFAULT_OSRM_BASE_URL, fetchImpl = globalThis.fetch, timeoutMs = SERVICE_TIMEOUTS_MS.osrm } = {}) {
  const baseUrl = osrmBaseUrl.replace(/\/$/, '');
  const waypoints = [from, ...viaPoints, to];
  const coordList = waypoints.map((p) => `${p.lon},${p.lat}`).join(';');
  const url = `${baseUrl}/${coordList}?overview=full&geometries=geojson`;
  const data = await withTimeout('OSRM', timeoutMs, async (signal) => {
    const res = await fetchImpl(url, { signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  });
  const coords = data?.routes?.[0]?.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) {
    throw new Error('Keine Route in OSRM-Antwort enthalten.');
  }
  return attachRequestedEndpoints(
    coords.map(([lon, lat]) => ({ lat, lon })),
    from,
    to
  );
}

/**
 * Berechnet eine Schlauch-Route zwischen `from` und `to`.
 *
 * @param {{ lat: number, lon: number }} from - Startpunkt (Wasserentnahmestelle)
 * @param {{ lat: number, lon: number }} to - Zielpunkt (Einsatzstelle)
 * @param {{
 *   mode?: 'tracks' | 'sw' | 'direct' | 'road',
 *   brouterUrl?: string,
 *   osrmBaseUrl?: string,
 *   fetchImpl?: typeof fetch
 * }} [options]
 * @returns {Promise<{ points: Array<{ lat: number, lon: number }>, mode: string, source: string, fallbackNotice?: string }>}
 */
export async function routeHoseLine(from, to, options = {}) {
  const rawMode = options.mode ?? 'tracks';
  const mode = rawMode === 'road' ? 'tracks' : rawMode;
  const viaPoints = normalizeViaPoints(options.viaPoints);
  options = { ...options, serviceHealth: options.serviceHealth ?? {} };

  const hasCustomRoutedSegment = mode === 'custom' && viaPoints.some((p) => p.routedAfter);
  if (mode === 'custom' && !hasCustomRoutedSegment) {
    const points = [{ lat: from.lat, lon: from.lon }, ...viaPoints.map((p) => ({ lat: p.lat, lon: p.lon })), { lat: to.lat, lon: to.lon }];
    return {
      points,
      segments: [{ type: 'direct', points, obstaclesChecked: false, startSnapped: false, endSnapped: false }],
      offroadDistanceM: 0,
      obstacles: [],
      obstaclesChecked: false,
      mode: 'custom',
      source: viaPoints.length
        ? `Eigene Strecke (${viaPoints.length} Stützpunkt${viaPoints.length === 1 ? '' : 'e'})`
        : 'Eigene Strecke (direkt)'
    };
  }

  if (mode === 'direct') {
    const points = [{ lat: from.lat, lon: from.lon }, ...viaPoints.map((p) => ({ lat: p.lat, lon: p.lon })), { lat: to.lat, lon: to.lon }];
    return {
      points,
      segments: [{ type: 'direct', points, obstaclesChecked: false, startSnapped: false, endSnapped: false }],
      offroadDistanceM: 0,
      obstacles: [],
      obstaclesChecked: false,
      mode: 'direct',
      source: 'Luftlinie (Querfeldein)'
    };
  }

  const hasOffroadSegment = mode !== 'custom' && viaPoints.some((p) => p.directAfter);
  if (!hasOffroadSegment && !hasCustomRoutedSegment) {
    const single = await routeSingleLegBlock(from, to, viaPoints, mode, options);
    return {
      ...single,
      segments: [{
        type: single.mode === 'direct' ? 'direct' : 'routed',
        points: single.points,
        obstaclesChecked: Boolean(single.obstaclesChecked),
        startSnapped: Boolean(single.startSnapped),
        endSnapped: Boolean(single.endSnapped)
      }],
      offroadDistanceM: 0
    };
  }

  // Hybrid-Routing:
  // - Im Wege-Modus: Standard = geroutet, `directAfter` = Querfeldein (Luftlinie).
  // - Im Freihand-Modus (`custom`): Standard = Luftlinie, `routedAfter` = auf Straße/Weg (BRouter `tracks`).
  const isCustomHybrid = mode === 'custom';
  const routingProfileMode = isCustomHybrid ? 'tracks' : mode;
  const nodes = [
    { lat: from.lat, lon: from.lon, isDirectLeg: isCustomHybrid },
    ...viaPoints.map((p) => ({
      lat: p.lat,
      lon: p.lon,
      isDirectLeg: isCustomHybrid ? !p.routedAfter : Boolean(p.directAfter)
    })),
    { lat: to.lat, lon: to.lon, isDirectLeg: false }
  ];

  // Teilblöcke bilden: { type: 'routed' | 'direct', nodes: [...] }
  const blocks = [];
  let i = 0;
  while (i < nodes.length - 1) {
    if (nodes[i].isDirectLeg) {
      blocks.push({ type: 'direct', nodes: [nodes[i], nodes[i + 1]] });
      i += 1;
    } else {
      const startIdx = i;
      let endIdx = i + 1;
      while (endIdx < nodes.length - 1 && !nodes[endIdx].isDirectLeg) {
        endIdx += 1;
      }
      blocks.push({ type: 'routed', nodes: nodes.slice(startIdx, endIdx + 1) });
      i = endIdx;
    }
  }

  const allPoints = [];
  const segments = [];
  const allObstacles = [];
  let obstaclesChecked = false;
  let startSnapped = false;
  let endSnapped = false;
  let routedSource = null;
  let fallbackNotice = null;
  let cumDistM = 0;
  let offroadDistanceM = 0;

  for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
    const block = blocks[bIdx];
    let segPoints;
    let segType = block.type;
    let segObstaclesChecked = false;
    let segStartSnapped = false;
    let segEndSnapped = false;

    if (block.type === 'direct') {
      segPoints = block.nodes.map((p) => ({ lat: p.lat, lon: p.lon }));
      offroadDistanceM += polylineLengthM(segPoints);
    } else {
      const bFrom = block.nodes[0];
      const bTo = block.nodes[block.nodes.length - 1];
      const bVias = block.nodes.slice(1, -1);
      const res = await routeSingleLegBlock(bFrom, bTo, bVias, routingProfileMode, options, cumDistM);
      segPoints = res.points;
      if (res.mode === 'direct') segType = 'direct';
      segObstaclesChecked = Boolean(res.obstaclesChecked);
      segStartSnapped = Boolean(res.startSnapped);
      segEndSnapped = Boolean(res.endSnapped);
      if (segObstaclesChecked) obstaclesChecked = true;
      if (bIdx === 0 && segStartSnapped) startSnapped = true;
      if (bIdx === blocks.length - 1 && segEndSnapped) endSnapped = true;
      if (!routedSource && res.source) routedSource = res.source;
      if (!fallbackNotice && res.fallbackNotice) fallbackNotice = res.fallbackNotice;
      for (const obs of res.obstacles || []) {
        allObstacles.push(obs);
      }
    }

    segments.push({
      type: segType,
      points: segPoints,
      obstaclesChecked: segObstaclesChecked,
      startSnapped: segStartSnapped,
      endSnapped: segEndSnapped
    });
    if (allPoints.length === 0) {
      allPoints.push(...segPoints);
    } else {
      allPoints.push(...segPoints.slice(1));
    }
    cumDistM += polylineLengthM(segPoints);
  }

  const offroadRoundedM = Math.round(offroadDistanceM);
  const result = {
    points: allPoints,
    segments,
    offroadDistanceM: offroadRoundedM,
    obstacles: allObstacles,
    obstaclesChecked,
    startSnapped,
    endSnapped,
    mode,
    source: routedSource
      ? `${routedSource} + Querfeldein (${offroadRoundedM} m)`
      : `Querfeldein (${offroadRoundedM} m)`
  };
  if (fallbackNotice) result.fallbackNotice = fallbackNotice;
  return result;
}

function formatPhotonFeature(f, fallback) {
  const p = f?.properties ?? {};
  const streetPart = [p.street, p.housenumber].filter(Boolean).join(' ');
  const locality = p.district || p.village || p.town || p.city || p.locality;
  // Knapp halten: bevorzugt "Straße [Nr.], Ort"; Name nur wenn keine Straße vorhanden ist
  const primary = streetPart || p.name;
  const parts = [primary, locality].filter((v, idx, arr) => v && arr.indexOf(v) === idx);
  return parts.join(', ') || fallback;
}

/**
 * Sucht eine Adresse oder einen Ortsnamen über Photon (OSM-Geocoder).
 *
 * @param {string} query - Suchbegriff, z. B. "Am Schulhaus 1, Rollhofen"
 * @param {{ bias?: { lat: number, lon: number }, limit?: number, lang?: string, photonUrl?: string, fetchImpl?: typeof fetch }} [options]
 * @returns {Promise<Array<{ lat: number, lon: number, label: string }>>}
 */
export async function geocodePlace(query, options = {}) {
  const trimmed = String(query ?? '').trim();
  if (!trimmed) return [];

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const params = new URLSearchParams({
    q: trimmed,
    limit: String(options.limit ?? 5),
    lang: options.lang ?? 'de'
  });
  if (options.bias && Number.isFinite(options.bias.lat) && Number.isFinite(options.bias.lon)) {
    params.set('lat', String(options.bias.lat));
    params.set('lon', String(options.bias.lon));
  }

  const base = options.photonUrl ?? DEFAULT_PHOTON_URL;
  const data = await withTimeout('Ortssuche (Photon)', options.timeoutMs ?? SERVICE_TIMEOUTS_MS.geocode, async (signal) => {
    const res = await fetchImpl(`${base}?${params.toString()}`, { signal });
    if (!res.ok) throw new Error(`Geocoding fehlgeschlagen (HTTP ${res.status}).`);
    return res.json();
  });
  const features = Array.isArray(data?.features) ? data.features : [];

  return features
    .filter((f) => Array.isArray(f?.geometry?.coordinates) && f.geometry.coordinates.length >= 2)
    .map((f) => {
      const [lon, lat] = f.geometry.coordinates;
      return { lat, lon, label: formatPhotonFeature(f, trimmed) };
    });
}

export const DEFAULT_REVERSE_MAX_DISTANCE_M = 50;

/**
 * Löst eine GPS-Position (lat, lon) über Photon Reverse-Geocoding in einen lesbaren
 * Straßen-/Ortsnamen auf – jedoch nur, wenn der nächste Treffer höchstens `maxDistanceM` (Standard: 50 m)
 * entfernt liegt. Bei größerem Abstand (z. B. im Wald oder auf dem Feld) bleibt die GPS-Koordinate
 * die maßgebliche Angabe (optional mit „(bei <Ort>)“ zur groben Orientierung).
 *
 * @param {number} lat
 * @param {number} lon
 * @param {{ lang?: string, maxDistanceM?: number, reverseUrl?: string, fetchImpl?: typeof fetch }} [options]
 * @returns {Promise<string>}
 */
export async function reverseGeocodePlace(lat, lon, options = {}) {
  const fallback = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
  const maxDistanceM = options.maxDistanceM ?? DEFAULT_REVERSE_MAX_DISTANCE_M;
  const timeoutMs = options.timeoutMs ?? 2500;
  try {
    const fetchImpl = options.fetchImpl ?? globalThis.fetch;
    const params = new URLSearchParams({
      lat: String(lat),
      lon: String(lon),
      lang: options.lang ?? 'de'
    });
    const base = options.reverseUrl ?? DEFAULT_PHOTON_REVERSE_URL;
    const fetchOpts =
      timeoutMs > 0 && typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? { signal: AbortSignal.timeout(timeoutMs) }
        : undefined;
    const res = await fetchImpl(`${base}?${params.toString()}`, fetchOpts);
    if (!res.ok) return fallback;
    const data = await res.json();
    const first = data?.features?.[0];
    if (!first) return fallback;

    const coords = first.geometry?.coordinates;
    const featLon = Array.isArray(coords) ? coords[0] : NaN;
    const featLat = Array.isArray(coords) ? coords[1] : NaN;
    const distM =
      Number.isFinite(featLat) && Number.isFinite(featLon)
        ? haversineDistanceM({ lat, lon }, { lat: featLat, lon: featLon })
        : Infinity;

    if (distM <= maxDistanceM) {
      return formatPhotonFeature(first, fallback);
    }

    const p = first.properties ?? {};
    const locality = p.district || p.village || p.town || p.city || p.locality;
    return locality ? `${fallback} (bei ${locality})` : fallback;
  } catch {
    return fallback;
  }
}
