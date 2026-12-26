import { Config } from "../config.js";

// Ortsvorschlag aus der Rahmenmitte. Bei HTTP-Fehlern bleibt das Eingabefeld frei.
export async function fetchPlaceSuggestion(lat, lon) {
  const params = new URLSearchParams({
    format: "jsonv2",
    zoom: "14",
    "accept-language": "de",
    lat: lat.toFixed(5),
    lon: lon.toFixed(5),
  });
  const response = await fetch(`${Config.nominatimUrl}/reverse?${params}`, {
    signal: AbortSignal.timeout(Config.ortsplan.placeLookupTimeoutMs),
  });
  if (!response.ok) return "";

  const address = (await response.json())?.address ?? {};
  return address.village || address.town || address.city || address.municipality || address.hamlet || address.suburb || "";
}

/**
 * Ortssuche, erst auf Enter oder Klick (die Nutzungsregeln von Nominatim verbieten Vorschläge beim Tippen).
 * Rückgabe: { name, lat, lon } oder null, wenn nichts gefunden wurde. Netzfehler werden geworfen.
 */
export async function findPlace(query) {
  const params = new URLSearchParams({ format: "jsonv2", limit: "1", addressdetails: "1", "accept-language": "de", q: query });
  const response = await fetch(`${Config.nominatimUrl}/search?${params}`, { signal: AbortSignal.timeout(Config.ortsplan.placeLookupTimeoutMs) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const hit = (await response.json())?.[0];
  const lat = Number(hit?.lat), lon = Number(hit?.lon);
  if (!hit || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const a = hit.address ?? {};
  return { name: a.village || a.town || a.city || a.municipality || a.hamlet || hit.name || "", lat, lon };
}
