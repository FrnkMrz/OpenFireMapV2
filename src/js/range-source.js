/**
 * ==========================================================================================
 * DATEI: range-source.js
 * ZWECK: Liest Bereiche einer PMTiles-Datei und fängt unvollständige Antworten ab. Chromes Zwischenspeicher
 *        liefert für einen Bereich manchmal nur dessen Anfang (gemessen 26.12.2026: 1644 statt 2703 Byte,
 *        der Server selbst antwortet vollständig). Die Kachel lässt sich dann nicht entpacken und fehlt.
 *        Genutzt von den Feuerwehr-Daten (pipeline.js), der Grundkarte (basemap-source.js), der Overlay-Seite
 *        (overlay-page.js) und dem Raster-ZIP (raster-export.js).
 * ==========================================================================================
 */
import { FetchSource } from 'pmtiles';

/**
 * FetchSource, die eine zu kurze Antwort oder einen Netzfehler (TypeError, z. B. „Failed to fetch“) genau einmal am
 * Zwischenspeicher vorbei neu holt. Vollständige Antworten kosten keinen zusätzlichen Abruf. Kürzer als verlangt darf eine
 * Antwort nur am Dateiende sein; das betrifft höchstens den ersten Abruf (Kopf, 16 KiB) einer noch kleineren Datei.
 */
export class RangeSource extends FetchSource {
  async getBytes(offset, length, signal, etag) {
    try {
      const res = await super.getBytes(offset, length, signal, etag);
      if (res.data.byteLength >= length) return res;
    } catch (err) {
      if (signal?.aborted || !(err instanceof TypeError)) throw err;
    }
    signal?.throwIfAborted();
    return this.#getUncached(offset, length, signal, etag);
  }

  /** Derselbe Bereich mit `cache: "no-store"`. Ist er wieder zu kurz, endet dort die Datei. */
  async #getUncached(offset, length, signal, etag) {
    // Eigene Quelle je Abruf, damit parallele Abrufe den Zwischenspeicher weiter nutzen
    const uncached = new FetchSource(this.url, this.customHeaders, this.credentials);
    uncached.chromeWindowsNoCache = true; // so schaltet pmtiles selbst auf „no-store“ (ein Test prüft es)
    try {
      return await uncached.getBytes(offset, length, signal, etag);
    } finally {
      // Datei wurde ausgetauscht (EtagMismatch): pmtiles liest den Kopf über diese Quelle neu, er darf nicht alt sein
      if (uncached.mustReload) this.mustReload = true;
    }
  }
}
