/**
 * ==========================================================================================
 * DATEI: app.js
 * ZWECK: Haupt-Einstiegspunkt der Anwendung (Bootstrapping)
 *
 * Initialisiert i18n -> UI -> native MapLibre-GL-Hauptkarte -> Fotos -> Export (lazy) -> Voice (opt-in).
 * ==========================================================================================
 */

import { initMapLogic } from './map.js';
import { initPhotos } from './photos/photos.js';
import { initPhotoGaps } from './photos/photo-gaps-mode.js';
import { initI18n, updatePageLanguage } from './i18n.js';
import { setupUI, showNotification } from './ui.js';
import { State } from './state.js';
import { warmupPipeline } from './pipeline.js';

// Expose State globally for tests and debugging
if (typeof window !== 'undefined') {
  window.State = State;
}

/**
 * Blendet den zeitlich begrenzten Hinweis zur Erreichbarkeit der Kontaktadresse aus.
 */
function showEmailAvailabilityNotice() {
  const notice = document.getElementById('email-availability-notice');
  if (!notice) return;

  const expiresAt = Date.parse(notice.dataset.expiresAt ?? '');
  const remainingMs = expiresAt - Date.now();
  if (!Number.isFinite(expiresAt) || remainingMs <= 0) return;

  notice.hidden = false;
  window.setTimeout(() => {
    notice.hidden = true;
  }, remainingMs);
}

document.addEventListener('DOMContentLoaded', async () => {
  try {
    console.log('[OpenFireMapV2] App startet...');

    // 0) Pipeline frühzeitig aufwärmen (parallel zu Leaflet/i18n/UI, nicht blockierend)
    warmupPipeline();

    // 1) i18n (Default: de, Fallback: en)
    await initI18n();
    updatePageLanguage();
    showEmailAvailabilityNotice();

    // 2) UI initialisieren
    setupUI();

    // 3) Native MapLibre-GL-Karte starten (WebGL-Prüfung erfolgt in initMapLogic)
    initMapLogic();

    // 4) Objektfotos (Schalter im Ebenenmenü, Standard aus)
    if (State.map) {
      initPhotos();
      initPhotoGaps();

      // 5) Export-Logik lazy laden (jspdf + html2canvas werden erst jetzt geholt)
      const exportModule = await import('./export.js');
      exportModule.initSelectionLogic();

      // 5b) Voice-First-Prototyp nur bei explizitem ?voice=1 lazy laden (Standard: aus, 0 Overhead)
      if (new URLSearchParams(window.location.search).get('voice') === '1') {
        const voiceModule = await import('./assistant/voice-ui.js');
        voiceModule.initVoiceAssistant();
      }
    }
  } catch (err) {
    console.error('[OpenFireMapV2] Fataler Fehler beim Start:', err);
    showNotification(`Startfehler: ${err?.message ?? String(err)}`, 8000, 'error');
  }

  // PWA Service Worker Registration
  if ('serviceWorker' in navigator) {
    try {
      await navigator.serviceWorker.register('/sw.js');
      console.log('[SW] Service Worker registriert');
    } catch (e) {
      console.warn('[SW] Fehler bei Registrierung:', e);
    }
  }

  // Persistenten Speicher anfordern (verhindert aggressive IndexedDB-Löschung durch iOS Safari)
  // Gibt true zurück wenn gewährt (z.B. PWA auf dem Home Screen), false im Browser-Modus.
  if (navigator.storage && typeof navigator.storage.persist === 'function') {
    navigator.storage.persist().then(granted => {
      console.log('[Storage] Persistent storage granted:', granted);
    }).catch(e => {
      console.warn('[Storage] persist() nicht verfügbar:', e);
    });
  }
});
