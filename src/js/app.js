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

  // Nach einem frischen Deployment ändert Vite die Hashes nachgeladener JS-Module.
  // Lädt ein länger offener Tab dann ein Lazy-Modul nach, fängt `vite:preloadError`
  // das ab und lädt die Seite einmalig sauber neu (mit 15-s-Schutz gegen Endlosschleifen).
  window.addEventListener('vite:preloadError', (event) => {
    const key = 'ofm_chunk_reload_at';
    const now = Date.now();
    let canAutoReload = false;
    if (navigator.onLine !== false) {
      try {
        const lastReload = Number(sessionStorage.getItem(key) || 0);
        if (!lastReload || now - lastReload > 15_000) {
          sessionStorage.setItem(key, String(now));
          canAutoReload = true;
        }
      } catch {
        // Ohne speicherbaren Reload-Schutz (z. B. gesperrter sessionStorage) nicht automatisch neu laden
        canAutoReload = false;
      }
    }
    if (canAutoReload) {
      event.preventDefault();
      window.location.reload();
      return;
    }
    // Event nicht abbrechen, damit aufrufende Module (z. B. Export) den Fehler sauber fangen können
    showNotification('OpenFireMap wurde aktualisiert — bitte Seite neu laden.', 'warning', 10000);
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  try {
    console.log('[OpenFireMapV2] App startet...');

    // 0) Pipeline frühzeitig aufwärmen (parallel zu i18n/UI/MapLibre, nicht blockierend)
    warmupPipeline();

    // 1) i18n (Default: de, Fallback: en)
    await initI18n();
    updatePageLanguage();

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

      // 5b) Sprachbedienung: Standard an, Schalter in „Info & Recht“, Notbremse Config.voice.enabled.
      // voice-ui.js wird erst geladen, wenn sie startet (voice-setting.js).
      const voiceSetting = await import('./assistant/voice-setting.js');
      voiceSetting.initVoiceSetting();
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
