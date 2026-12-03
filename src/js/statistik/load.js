/**
 * ==========================================================================================
 * DATEI: statistik/load.js
 * ZWECK: Lädt stats/chronology.json von der Pipeline-Domain (täglich gegen 04:30 UTC von update-stats.sh
 *        im Pipeline-Repo neu geschrieben, Cache-Control 1 h, CORS für openfiremap.org) und prüft sie.
 * ==========================================================================================
 */

import { fetchJson } from '../net.js';
import { PIPELINE_URL } from '../status/load.js';
import { buildModel, validateChronology } from './model.js';

export const CHRONOLOGY_PATH = 'stats/chronology.json';
export const LOAD_TIMEOUT_MS = 15000;

/** @returns {Promise<ReturnType<typeof buildModel>>} wirft bei Netzfehler oder ungültiger Datei */
export async function loadChronology(fetcher = fetchJson) {
  const doc = await fetcher(`${PIPELINE_URL}/${CHRONOLOGY_PATH}`, { timeoutMs: LOAD_TIMEOUT_MS });
  const problem = validateChronology(doc);
  if (problem) throw new Error(`stats/chronology.json ungültig: ${problem}`);
  return buildModel(doc);
}
