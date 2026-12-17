/**
 * Abrufe fremder Dienste (BRouter, OSRM, Photon, Höhenkacheln) mit Zeitgrenze.
 * Ohne Grenze wartet der Browser bei einem hängenden Server eine Minute und länger.
 */

/** Zeitgrenzen in Millisekunden. */
export const SERVICE_TIMEOUTS_MS = Object.freeze({
  /** BRouter insgesamt (Profil-Upload + Route); meist 0,1–4 s, unter Last über 10 s. */
  brouter: 20000,
  /** Davon höchstens für den Profil-Upload; danach rechnet BRouter mit einem Standardprofil. */
  brouterProfile: 8000,
  osrm: 8000,
  geocode: 8000,
  elevation: 12000
});

export function isTimeoutError(err) {
  return err?.name === 'TimeoutError';
}

/**
 * Führt `run(signal)` aus und bricht nach `timeoutMs` mit einem `TimeoutError` ab.
 * Die Grenze umfasst auch das Lesen der Antwort, sofern `run` das mit erledigt, und
 * greift selbst dann, wenn `run` das Signal nicht beachtet.
 *
 * @template T
 * @param {string} label Name des Dienstes für die Meldung
 * @param {number} timeoutMs
 * @param {(signal: AbortSignal) => Promise<T>} run
 * @returns {Promise<T>}
 */
export async function withTimeout(label, timeoutMs, run) {
  const controller = new AbortController();
  let timer;
  const expired = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`${label}: keine Antwort nach ${Math.max(1, Math.round(timeoutMs / 1000))} s`);
      err.name = 'TimeoutError';
      reject(err);
      controller.abort(err);
    }, Math.max(0, timeoutMs));
  });
  try {
    return await Promise.race([run(controller.signal), expired]);
  } finally {
    clearTimeout(timer);
  }
}
