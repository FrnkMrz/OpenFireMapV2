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

// Ortssuche ueber Nominatim fuer die Suchleiste im Ortsplan-Assistenten.
export async function searchPlaces(query, { signal } = {}) {
  const q = String(query || "").trim();
  if (q.length < 2) return [];
  const params = new URLSearchParams({
    format: "jsonv2",
    limit: "5",
    addressdetails: "1",
    "accept-language": "de",
    q,
  });
  const timeout = AbortSignal.timeout(Config.ortsplan.placeLookupTimeoutMs);
  const combined = signal && typeof AbortSignal.any === "function" ? AbortSignal.any([signal, timeout]) : signal || timeout;
  const response = await fetch(`${Config.nominatimUrl}/search?${params}`, { signal: combined });
  if (!response.ok) return [];
  const list = await response.json();
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => {
      const lat = Number(item.lat);
      const lon = Number(item.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
      const addr = item.address || {};
      const shortName = item.name || addr.village || addr.town || addr.city || addr.municipality || String(item.display_name || "").split(",")[0].trim();
      const parts = String(item.display_name || "").split(",").map((s) => s.trim()).filter(Boolean);
      const sub = parts.slice(1, 4).join(", ");
      return { name: shortName, sub, lat, lon };
    })
    .filter(Boolean);
}
