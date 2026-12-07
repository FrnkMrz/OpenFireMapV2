/**
 * Wege-Routing und Geocoding für Schlauchleitungen.
 *
 * - Standardmäßig nutzt `routeHoseLine` das öffentliche OSRM-Fußwege-Profil (`foot`),
 *   da B-Leitungen entlang von Straßen, Geh- und Feldwegen verlegt werden.
 * - Alternativ steht `mode: "direct"` (Luftlinie / Querfeldein) zur Verfügung.
 * - `geocodePlace` nutzt Photon (Komoot, OSM-basiert) mit optionalem Orts-Bias.
 */

export const DEFAULT_OSRM_BASE_URL = 'https://router.project-osrm.org/route/v1/foot';
export const DEFAULT_PHOTON_URL = 'https://photon.komoot.io/api/';

/**
 * Berechnet eine Schlauch-Route zwischen `from` und `to`.
 *
 * @param {{ lat: number, lon: number }} from - Startpunkt (Wasserentnahmestelle)
 * @param {{ lat: number, lon: number }} to - Zielpunkt (Einsatzstelle)
 * @param {{ mode?: 'road' | 'direct', osrmBaseUrl?: string, fetchImpl?: typeof fetch }} [options]
 * @returns {Promise<{ points: Array<{ lat: number, lon: number }>, mode: 'road' | 'direct', source: string, fallbackNotice?: string }>}
 */
export async function routeHoseLine(from, to, options = {}) {
  const mode = options.mode ?? 'road';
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
  const baseUrl = (options.osrmBaseUrl ?? DEFAULT_OSRM_BASE_URL).replace(/\/$/, '');
  const url = `${baseUrl}/${from.lon},${from.lat};${to.lon},${to.lat}?overview=full&geometries=geojson`;

  try {
    const res = await fetchImpl(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const coords = data?.routes?.[0]?.geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) {
      throw new Error('Keine Route in OSRM-Antwort enthalten.');
    }
    const points = coords.map(([lon, lat]) => ({ lat, lon }));
    return {
      points,
      mode: 'road',
      source: 'OSRM (Wege-Routing, OSM)'
    };
  } catch (err) {
    // Sanfter Fallback auf Luftlinie, falls OSRM offline oder kein Weg in der Nähe ist
    return {
      points: [
        { lat: from.lat, lon: from.lon },
        { lat: to.lat, lon: to.lon }
      ],
      mode: 'direct',
      source: 'Luftlinie (Fallback)',
      fallbackNotice: `Wege-Routing nicht verfügbar (${err.message}); es wurde mit Luftlinie gerechnet.`
    };
  }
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
      const p = f.properties ?? {};
      const streetPart = [p.street, p.housenumber].filter(Boolean).join(' ');
      const placePart = [p.postcode, p.city || p.town || p.village || p.locality].filter(Boolean).join(' ');
      const parts = [p.name, streetPart, placePart].filter((v, idx, arr) => v && arr.indexOf(v) === idx);
      return {
        lat,
        lon,
        label: parts.join(', ') || trimmed
      };
    });
}
