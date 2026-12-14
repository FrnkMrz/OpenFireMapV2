/**
 * Sprachbedienung an/aus (Mikrofon-Knopf auf der Karte).
 *
 * Standard: an. Der Schalter in „Info & Recht“ (#btn-voice) merkt sich die Wahl im localStorage
 * (Config.voice.storageKey: '0' aus, '1' an), bis man ihn wieder umlegt.
 * Config.voice.enabled = false ist die Notbremse: nichts laden, Schalter ausblenden.
 * ?voice=1 lädt immer (Testaufruf mit Endpunkt-Parametern), ?voice=0 lässt die Sprachbedienung für diesen Aufruf aus.
 * voice-ui.js (samt Spracherkennung) wird erst geladen, wenn die Sprachbedienung wirklich startet.
 */
import { Config } from '../config.js';
import { readLocalPreference, writeLocalPreference } from '../local-preferences.js';

let handle = null;
let starting = null;
// Letzter gewünschter Zustand: entscheidet, wenn ein Laden noch läuft und dazwischen geschaltet wurde
let wantOn = false;

/** Darf die Sprachbedienung überhaupt angeboten werden (Notbremse)? */
export function isVoiceAvailable() {
  return Config.voice?.enabled !== false;
}

/** Nutzerwahl aus dem Speicher: ohne Eintrag (oder ohne Speicherzugriff) an. */
export function isVoicePreferenceOn() {
  return readLocalPreference(Config.voice?.storageKey || 'ofm_voice') !== '0';
}

/** Soll die Sprachbedienung beim Start geladen werden? */
export function shouldStartVoice(search = globalThis.window?.location?.search || '') {
  if (!isVoiceAvailable()) return false;
  const flag = new URLSearchParams(search).get('voice');
  if (flag === '1') return true;
  if (flag === '0') return false;
  return isVoicePreferenceOn();
}

function disposeVoice() {
  handle?.destroy();
  handle = null;
}

async function startVoice() {
  wantOn = true;
  if (handle) return handle;
  if (!starting) {
    starting = import('./voice-ui.js')
      .then((m) => {
        handle = m.initVoiceAssistant();
        return handle;
      })
      .finally(() => {
        starting = null;
        // Während des Ladens ausgeschaltet (und nicht wieder an): gleich wieder entfernen
        if (!wantOn) disposeVoice();
      });
  }
  return starting;
}

async function stopVoice() {
  wantOn = false;
  // Läuft der Start noch, räumt dessen Abschluss auf (oder lässt die Sprachbedienung an, falls inzwischen wieder eingeschaltet)
  if (starting) {
    await starting.catch(() => null);
    return;
  }
  disposeVoice();
}

function renderToggle(btn, on) {
  btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  btn.classList.toggle('active', on);
}

/**
 * Schalter verdrahten und die Sprachbedienung bei Bedarf starten (im Hintergrund).
 */
export function initVoiceSetting() {
  const row = document.getElementById('voice-setting');
  const btn = document.getElementById('btn-voice');
  if (!isVoiceAvailable()) {
    if (row) row.hidden = true;
    return;
  }

  const on = shouldStartVoice();
  if (row && btn) {
    row.hidden = false;
    renderToggle(btn, on);
    btn.addEventListener('click', async () => {
      const next = btn.getAttribute('aria-pressed') !== 'true';
      renderToggle(btn, next);
      writeLocalPreference(Config.voice?.storageKey || 'ofm_voice', next ? '1' : '0');
      try {
        if (next) await startVoice();
        else await stopVoice();
      } catch (err) {
        console.warn('Sprachbedienung konnte nicht umgeschaltet werden:', err);
      }
    });
  }

  // Nicht abwarten: der Start der Karte (Service Worker usw.) soll nicht auf den Sprach-Chunk warten
  if (on) startVoice().catch((err) => console.warn('Sprachbedienung konnte nicht geladen werden:', err));
}
