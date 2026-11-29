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
