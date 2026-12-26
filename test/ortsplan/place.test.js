import { afterEach, describe, expect, it, vi } from "vitest";
import { Config } from "../../src/js/config.js";
import { fetchPlaceSuggestion, findPlace } from "../../src/js/ortsplan/place.js";

describe("Ortsvorschlag für den Ortsplan", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("verwendet die konfigurierte Nominatim-Adresse und die gerundete Rahmenmitte", async () => {
    const originalUrl = Config.nominatimUrl;
    Config.nominatimUrl = "https://nominatim.example.test";
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ address: { village: "Ort", city: "Stadt" } }) }));
    vi.stubGlobal("fetch", fetch);
    try {
      expect(await fetchPlaceSuggestion(49.555551, 11.333336)).toBe("Ort");
      const [url, options] = fetch.mock.calls[0];
      const target = new URL(url);
      expect(target.origin).toBe(Config.nominatimUrl);
      expect(target.pathname).toBe("/reverse");
      expect(Object.fromEntries(target.searchParams)).toMatchObject({
        "accept-language": "de", lat: "49.55555", lon: "11.33334",
      });
      expect(options.signal).toBeInstanceOf(AbortSignal);
    } finally {
      Config.nominatimUrl = originalUrl;
    }
  });

  it("verwendet den Antwortinhalt bei HTTP-Fehlern nicht", async () => {
    const json = vi.fn(async () => ({ address: { village: "Ort" } }));
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 503, json })));
    expect(await fetchPlaceSuggestion(49.55, 11.33)).toBe("");
    expect(json).not.toHaveBeenCalled();
  });

  it("Ortssuche: liefert Ort und Lage, null ohne Treffer und meldet HTTP-Fehler", async () => {
    const reply = (body, ok = true) => vi.fn(async () => ({ ok, status: ok ? 200 : 503, json: async () => body }));
    const hit = reply([{ lat: "49.5259", lon: "11.3203", name: "91233", address: { village: "Rollhofen", municipality: "Neunkirchen am Sand" } }]);
    vi.stubGlobal("fetch", hit);
    expect(await findPlace("Rollhofen & Umland")).toEqual({ name: "Rollhofen", lat: 49.5259, lon: 11.3203 });
    const target = new URL(hit.mock.calls[0][0]);
    expect(target.pathname).toBe("/search");
    expect(target.searchParams.get("q")).toBe("Rollhofen & Umland");
    vi.stubGlobal("fetch", reply([]));
    expect(await findPlace("gibtesnicht")).toBeNull();
    vi.stubGlobal("fetch", reply(null, false));
    await expect(findPlace("x")).rejects.toThrow("503");
  });
});
