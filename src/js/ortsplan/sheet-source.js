// Abruf der PMTiles-Dateien für den Ortsplan (Basiskarte und Feuerwehr-Daten).
import { BasemapSource } from "../basemap-source.js";

/** Wartezeit vor dem zweiten Anlauf nach einem Netzfehler (ms). */
export const NET_RETRY_MS = 1500;
/**
 * Zu kurze Antworten und ganz kurze Netzfehler fängt schon RangeSource ab (range-source.js, sofort und am Browser-Cache vorbei). Hier kommt nur
 * ein zweiter Anlauf nach einer Pause dazu: Eine fehlende Kachel wäre auf dem gedruckten Plan ein weißer Fleck oder ein fehlender Hydrant.
 */
export class SheetSource extends BasemapSource {
  async getBytes(offset, length, signal, etag) {
    try {
      return await super.getBytes(offset, length, signal, etag);
    } catch (err) {
      if (signal?.aborted || !(err instanceof TypeError)) throw err; // TypeError: „Failed to fetch“
      await new Promise((r) => { setTimeout(r, NET_RETRY_MS); });
      signal?.throwIfAborted();
      return super.getBytes(offset, length, signal, etag);
    }
  }
}
