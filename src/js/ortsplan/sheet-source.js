// Abruf der PMTiles-Dateien für den Ortsplan (Basiskarte und Feuerwehr-Daten).
import { BasemapSource } from "../basemap-source.js";

/** Wartezeiten vor den Wiederholungen (ms). */
const NET_RETRY_MS = [400, 1500];
/**
 * Abruf mit Wiederholung bei kurzen Netzfehlern und bei zu kurzen Antworten: Chromes Zwischenspeicher liefert für einen Bereich manchmal nur
 * dessen Anfang aus (gemessen 26.12.2026: 1644 statt 2703 Byte mit Status 206), die Kachel lässt sich dann nicht entpacken. Eine fehlende
 * Kachel wäre ein weißer Fleck oder ein fehlender Hydrant auf dem Plan.
 */
export class SheetSource extends BasemapSource {
  async getBytes(offset, length, signal, etag) {
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await super.getBytes(offset, length, signal, etag);
        return res.data.byteLength < length ? { ...res, data: await this.#uncached(offset, length, signal) } : res;
      } catch (err) {
        if (signal?.aborted || attempt >= NET_RETRY_MS.length || !(err instanceof TypeError)) throw err; // TypeError: „Failed to fetch“
        await new Promise((r) => { setTimeout(r, NET_RETRY_MS[attempt]); });
      }
    }
  }

  /** Derselbe Bereich am Zwischenspeicher vorbei; ist er wieder zu kurz, endet dort die Datei. */
  async #uncached(offset, length, signal) {
    const res = await fetch(this.url, { headers: { Range: `bytes=${offset}-${offset + length - 1}` }, cache: "no-store", signal });
    if (res.status !== 206) { res.body?.cancel(); throw new TypeError(`Bereich nicht geliefert (HTTP ${res.status})`); }
    return res.arrayBuffer();
  }
}
