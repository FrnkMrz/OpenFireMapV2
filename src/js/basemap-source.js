/**
 * ==========================================================================================
 * DATEI: basemap-source.js
 * ZWECK: Öffnet die Grundkarte (basemap/*.pmtiles) und fängt den Fall ab, dass der Server auf einen
 *        Range-Abruf die ganze Datei schickt (HTTP 200 statt 206), z. B. beim ersten Abruf nach einer Pause.
 *        Genutzt von Hauptkarte und Export (basemap-ofm.js), /relay/ und /ortsplan/.
 * ==========================================================================================
 */
import { PMTiles } from 'pmtiles';
import { RangeSource } from './range-source.js';

/** Wartezeiten vor den Wiederholungen (ms); danach gilt der Abruf als gescheitert. */
export const FULL_RESPONSE_RETRY_DELAYS_MS = Object.freeze([300, 1200]);

/** Meldung von pmtiles bei „200 mit ganzer Datei“; eine eigene Fehlerklasse gibt es dort nicht (ein Test prüft sie). */
const FULL_RESPONSE_RE = /^Server returned no content-length header or content-length exceeding request/;

/** Wartet ms Millisekunden; ein Abbruch über signal beendet das Warten sofort mit dessen Grund. */
export function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * RangeSource (zu kurze Antworten, Netzfehler) mit Wiederholung bei „200 mit ganzer Datei“. Sie muss hier in getBytes passieren: PMTiles merkt sich auch gescheiterte Abrufe von
 * Kopf und Verzeichnissen, ein neuer Versuch von außen bekäme nur denselben Fehler.
 */
export class BasemapSource extends RangeSource {
  async getBytes(offset, length, signal, etag) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.#fetchOnce(offset, length, signal, etag);
      } catch (err) {
        signal?.throwIfAborted();
        if (attempt >= FULL_RESPONSE_RETRY_DELAYS_MS.length || !FULL_RESPONSE_RE.test(err?.message)) throw err;
        await wait(FULL_RESPONSE_RETRY_DELAYS_MS[attempt], signal);
      }
    }
  }

  /** Ein Abruf mit eigenem Abbruch: pmtiles bricht die volle Antwort mit fremdem Signal nicht ab, der Browser lüde sie weiter. */
  async #fetchOnce(offset, length, signal, etag) {
    signal?.throwIfAborted();
    const controller = new AbortController();
    const onAbort = () => controller.abort(signal.reason);
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      return await super.getBytes(offset, length, controller.signal, etag);
    } catch (err) {
      controller.abort();
      throw err;
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
  }
}

/** PMTiles-Archiv der Grundkarte. Vor dem Zeichnen per `protocol.add()` anmelden, sonst legt Protocol.tile eins ohne Wiederholung an. */
export function openBasemapArchive(url) {
  return new PMTiles(new BasemapSource(url));
}
