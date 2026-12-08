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
assign initialcost = 0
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
assign initialcost = 0
`;

const uploadedProfileIds = new Map();

async function ensureBrouterProfileId(profileKey, profileText, brouterUrl, fetchImpl) {
  const cacheKey = `${brouterUrl}::${profileKey}`;
  if (uploadedProfileIds.has(cacheKey)) return uploadedProfileIds.get(cacheKey);

  const res = await fetchImpl(`${brouterUrl}/profile`, {
    method: 'POST',
    body: profileText
  });
  if (!res.ok) throw new Error(`BRouter-Profil-Upload HTTP ${res.status}`);
  const data = await res.json();
  if (!data?.profileid) throw new Error('BRouter lieferte keine profileid.');
  uploadedProfileIds.set(cacheKey, data.profileid);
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

async function routeWithBrouter(from, to, mode, { brouterUrl = DEFAULT_BROUTER_URL, fetchImpl = globalThis.fetch } = {}) {
  const base = brouterUrl.replace(/\/$/, '');
  const profileText = mode === 'sw' ? BROUTER_PROFILE_SW : BROUTER_PROFILE_TRACKS;
  const fallbackProfile = mode === 'sw' ? 'car-eco' : 'hiking-beta';

  let profileParam;
  let usedCustom = false;
  try {
    profileParam = await ensureBrouterProfileId(mode, profileText, base, fetchImpl);
    usedCustom = true;
  } catch {
    profileParam = fallbackProfile;
  }

  const lonlats = `${from.lon},${from.lat}|${to.lon},${to.lat}`;
  const url = `${base}?lonlats=${encodeURIComponent(lonlats)}&profile=${encodeURIComponent(profileParam)}&alternativeidx=0&format=geojson`;
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`BRouter HTTP ${res.status}`);
  const data = await res.json();
  const coords = data?.features?.[0]?.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) {
    throw new Error('Keine Route in BRouter-Antwort enthalten.');
  }
  const points = attachRequestedEndpoints(
    coords.map(([lon, lat]) => ({ lat, lon })),
    from,
    to
  );
  const modeLabel = mode === 'sw' ? 'Schlauchwagen / befahrbare Wege' : 'Feld- & Waldwege';
  return {
    points,
    mode,
    source: usedCustom ? `BRouter (Feuerwehr-Profil: ${modeLabel})` : `BRouter (${fallbackProfile})`
  };
}

async function routeWithOsrm(from, to, { osrmBaseUrl = DEFAULT_OSRM_BASE_URL, fetchImpl = globalThis.fetch } = {}) {
  const baseUrl = osrmBaseUrl.replace(/\/$/, '');
  const url = `${baseUrl}/${from.lon},${from.lat};${to.lon},${to.lat}?overview=full&geometries=geojson`;
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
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

  if (mode === 'direct') {
    return {
      points: [
        { lat: from.lat, lon: from.lon },
        { lat: to.lat, lon: to.lon }
      ],
      mode: 'direct',
      source: 'Luftlinie (Querfeldein)'
    };
  }

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;

  // 1. Primär: BRouter mit maßgeschneidertem Feuerwehr-Profil
  try {
    return await routeWithBrouter(from, to, mode, {
      brouterUrl: options.brouterUrl ?? DEFAULT_BROUTER_URL,
      fetchImpl
    });
  } catch (brouterErr) {
    // 2. Fallback: OSRM
    try {
      const points = await routeWithOsrm(from, to, {
        osrmBaseUrl: options.osrmBaseUrl ?? DEFAULT_OSRM_BASE_URL,
        fetchImpl
      });
      return {
        points,
        mode,
        source: 'OSRM (Fallback)',
        fallbackNotice: `BRouter nicht verfügbar (${brouterErr.message}); Ausweich-Routing über OSRM genutzt.`
      };
    } catch (osrmErr) {
      // 3. Letzter Fallback: Luftlinie
      return {
        points: [
          { lat: from.lat, lon: from.lon },
          { lat: to.lat, lon: to.lon }
        ],
        mode: 'direct',
        source: 'Luftlinie (Fallback)',
        fallbackNotice: `Wege-Routing nicht verfügbar (${brouterErr.message} / ${osrmErr.message}); es wurde mit Luftlinie gerechnet.`
      };
    }
  }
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
  const res = await fetchImpl(`${base}?${params.toString()}`);
  if (!res.ok) throw new Error(`Geocoding fehlgeschlagen (HTTP ${res.status}).`);
  const data = await res.json();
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
