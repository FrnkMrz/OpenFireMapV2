/**
 * ==========================================================================================
 * DATEI: assistant/voice-ui.js
 * ZWECK: Minimalistische 1-Knopf-Sprachbedienung (Voice-First, lazy-loaded hinter ?voice=1).
 * ==========================================================================================
 * Leitprinzip „Simplicity / weniger ist mehr“:
 * - Kein Chat-Fenster, kein Chat-Verlauf, kein Tippen nötig.
 * - Ein einziger schlichter Mikrofon-Knopf; beim ersten Klick klare Einwilligung.
 * - Nach der Aufnahme: 1-Zeilen-Transkript (optional korrigierbar) + kompakte deterministische
 *   Ergebniskarte (Fast-Path) + bis zu 3 Aktions-Chips, während die Karte sofort mitzieht.
 *
 * Aktivierung zum Testen (Standard aus, 0 Einfluss auf normale Nutzer):
 *   ?voice=1&voice_endpoint=http://localhost:8787&voice_provider=cloudflare
 *   ?voice=1&voice_endpoint=http://localhost:8787&voice_provider=gemini
 */

import { State } from '../state.js';
import { Config } from '../config.js';
import { getPhotoGapStates, isPhotoGapsOn } from '../photos/photo-gaps-mode.js';
import { ASSISTANT_DISCLAIMER_DE, dispatchToolSequence } from './registry.js';
import { findObjects, selectDiverseTopMatches } from './find-objects.js';
import {
  createVoiceRecorder,
  createVoiceTonePlayer,
  createWorkerSpeechProvider,
  VALID_VOICE_PROVIDERS
} from './speech.js';

const CONSENT_STORAGE_KEY = 'ofm_voice_consent_v1';
const DEFAULT_LOCAL_ENDPOINT = 'http://localhost:8787';
const AUTO_HIDE_MAP_ACTION_MS = 4500;
const AUTO_HIDE_RESULT_MS = 8500;
const HIGHLIGHT_DURATION_MS = 15000;

/**
 * Prüft, ob ein Proxy-Endpunkt in der festen Allowlist aus Config.voice steht.
 * `http://localhost:8787` ist ausschließlich beim lokalen Entwickeln (localhost / 127.0.0.1) zulässig.
 */
export function isAllowedVoiceEndpoint(rawEndpoint, hostname = globalThis.window?.location?.hostname || '') {
  if (typeof rawEndpoint !== 'string' || !rawEndpoint.trim()) return false;
  let parsed;
  try {
    parsed = new URL(rawEndpoint.trim());
  } catch {
    return false;
  }
  const normalized = parsed.origin;
  const allowlist = Array.isArray(Config.voice?.allowedEndpoints) ? Config.voice.allowedEndpoints : [];
  if (allowlist.some((allowed) => {
    try {
      return new URL(allowed).origin === normalized;
    } catch {
      return false;
    }
  })) {
    return true;
  }
  const isLocalHost = hostname === 'localhost' || hostname === '127.0.0.1';
  if (isLocalHost && Config.voice?.localDevEndpoint) {
    try {
      return new URL(Config.voice.localDevEndpoint).origin === normalized;
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Liest die Feature-Flag-Konfiguration aus den URL-Parametern.
 * Gibt `null` zurück, wenn `?voice=1` nicht gesetzt oder der Endpunkt nicht in der Allowlist ist.
 *
 * @param {string} [search]
 * @param {string} [hostname]
 */
export function parseVoiceFlagConfig(
  search = globalThis.window?.location?.search || '',
  hostname = globalThis.window?.location?.hostname || ''
) {
  const params = new URLSearchParams(search);
  if (params.get('voice') !== '1') return null;

  const isLocalHost = hostname === 'localhost' || hostname === '127.0.0.1';
  const fallbackEndpoint = isLocalHost
    ? (Config.voice?.localDevEndpoint || DEFAULT_LOCAL_ENDPOINT)
    : (Config.voice?.allowedEndpoints?.[0] || '');
  const rawEndpoint = (params.get('voice_endpoint') || fallbackEndpoint).trim();
  if (!isAllowedVoiceEndpoint(rawEndpoint, hostname)) return null;

  const normalizedEndpoint = new URL(rawEndpoint).origin;
  const rawProvider = (params.get('voice_provider') || 'cloudflare').trim().toLowerCase();
  const provider = VALID_VOICE_PROVIDERS.includes(rawProvider) ? rawProvider : 'cloudflare';
  const token = (params.get('voice_token') || '').trim();

  return { endpoint: normalizedEndpoint, provider, token };
}

/**
 * Endpunkt für den Start: mit ?voice=1 aus den Test-Parametern (parseVoiceFlagConfig),
 * sonst der Standard (localhost: lokaler Worker, sonst erster Eintrag der Allowlist).
 * Ob die Sprachbedienung überhaupt startet, entscheidet voice-setting.js.
 */
export function resolveVoiceEndpointConfig(
  search = globalThis.window?.location?.search || '',
  hostname = globalThis.window?.location?.hostname || ''
) {
  if (new URLSearchParams(search).get('voice') === '1') return parseVoiceFlagConfig(search, hostname);
  const isLocalHost = hostname === 'localhost' || hostname === '127.0.0.1';
  const endpoint = isLocalHost
    ? (Config.voice?.localDevEndpoint || DEFAULT_LOCAL_ENDPOINT)
    : (Config.voice?.allowedEndpoints?.[0] || '');
  if (!isAllowedVoiceEndpoint(endpoint, hostname)) return null;
  return { endpoint: new URL(endpoint).origin, provider: 'cloudflare', token: '' };
}

/** Entfernt `voice_token` nach dem Einlesen aus der Adresszeile, damit es nicht im Verlauf bleibt. */
function stripVoiceTokenFromUrl() {
  try {
    if (!globalThis.window?.history?.replaceState || !globalThis.window?.location) return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has('voice_token')) return;
    url.searchParams.delete('voice_token');
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // ignorieren
  }
}

function getCurrentMapContext() {
  const map = State.map;
  let mapCenter = null;
  let mapBounds = null;
  let zoom = null;

  if (map && typeof map.getCenter === 'function') {
    const c = map.getCenter();
    if (c && Number.isFinite(c.lat) && Number.isFinite(c.lng)) {
      mapCenter = { lat: c.lat, lon: c.lng };
    }
  }
  if (map && typeof map.getBounds === 'function') {
    const b = map.getBounds();
    if (b && typeof b.getWest === 'function') {
      mapBounds = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
    }
  }
  if (map && typeof map.getZoom === 'function') {
    zoom = map.getZoom();
  }

  return {
    elements: Array.isArray(State.cachedElements) ? State.cachedElements : [],
    userLocation: State.lastUserPosition || null,
    photoGapStates: isPhotoGapsOn() ? getPhotoGapStates() : null,
    mapCenter,
    mapBounds,
    zoom,
    activeLayer: State.activeLayerKey || null
  };
}

const LAYER_BUTTON_IDS = {
  basemap: 'btn-ofm',
  ofm: 'btn-ofm',
  ofm_night: 'btn-ofm_night',
  bayern: 'btn-bayern',
  bayern_dop: 'btn-bayern_dop',
  satellite: 'btn-satellite',
  topo: 'btn-topo',
  osm: 'btn-osm',
  osmde: 'btn-osmde',
  voyager: 'btn-voyager',
  positron: 'btn-positron',
  dark: 'btn-dark'
};

async function geocodeViaNominatim(query, ctx = {}) {
  const params = new URLSearchParams({
    format: 'json',
    limit: '1',
    'accept-language': 'de',
    q: query
  });
  // Aktuellen Kartenausschnitt als weichen Hinweis (viewbox, bounded=0) mitgeben,
  // damit z. B. „Weißenbach“ in der eigenen Region bevorzugt wird
  if (Array.isArray(ctx.mapBounds) && ctx.mapBounds.length === 4) {
    const [w, s, e, n] = ctx.mapBounds;
    const padLon = Math.max(0.5, (e - w) * 4);
    const padLat = Math.max(0.3, (n - s) * 4);
    params.set('viewbox', `${(w - padLon).toFixed(4)},${(n + padLat).toFixed(4)},${(e + padLon).toFixed(4)},${(s - padLat).toFixed(4)}`);
    params.set('bounded', '0');
  }

  const res = await fetch(`${Config.nominatimUrl}/search?${params.toString()}`, {
    signal: AbortSignal.timeout(5000)
  });
  if (!res.ok) throw new Error(`Ortssuche fehlgeschlagen (HTTP ${res.status}).`);
  const data = await res.json();
  if (!Array.isArray(data) || !data.length) return null;
  const lat = Number(data[0].lat);
  const lon = Number(data[0].lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return { lat, lon, label: data[0].display_name || query };
}

let highlightClearTimer = null;

const EMPTY_HIGHLIGHT_FC = { type: 'FeatureCollection', features: [] };
let highlightGeoJson = EMPTY_HIGHLIGHT_FC;

function ensureVoiceHighlightLayer(glMap) {
  if (!glMap) return;
  if (!glMap.getSource('ofm-voice-highlights')) {
    glMap.addSource('ofm-voice-highlights', { type: 'geojson', data: highlightGeoJson });
  } else {
    glMap.getSource('ofm-voice-highlights').setData(highlightGeoJson);
  }
  if (!glMap.getLayer('ofm-voice-highlights-circle')) {
    glMap.addLayer({
      id: 'ofm-voice-highlights-circle',
      type: 'circle',
      source: 'ofm-voice-highlights',
      paint: {
        'circle-radius': 16,
        'circle-color': '#ef4444',
        'circle-opacity': 0.18,
        'circle-stroke-color': '#dc2626',
        'circle-stroke-width': 3,
      },
    });
  }
}

function clearMapHighlights() {
  if (highlightClearTimer != null) {
    clearTimeout(highlightClearTimer);
    highlightClearTimer = null;
  }
  highlightGeoJson = EMPTY_HIGHLIGHT_FC;
  const glMap = State.map?.getNativeMap?.();
  if (glMap?.getSource?.('ofm-voice-highlights')) {
    glMap.getSource('ofm-voice-highlights').setData(EMPTY_HIGHLIGHT_FC);
  }
}

function showMapHighlights(matches = []) {
  clearMapHighlights();
  if (!State.map || !matches.length) return;
  const features = [];
  for (const m of matches.slice(0, 20)) {
    if (!Number.isFinite(m.lat) || !Number.isFinite(m.lon)) continue;
    features.push({
      type: 'Feature',
      properties: {},
      geometry: { type: 'Point', coordinates: [m.lon, m.lat] },
    });
  }
  if (!features.length) return;
  highlightGeoJson = { type: 'FeatureCollection', features };
  State.map.registerStyleRestorer?.('ofm-voice-highlights', ensureVoiceHighlightLayer);
  const glMap = State.map.getNativeMap?.();
  if (glMap && State.map.isStyleReady?.()) {
    ensureVoiceHighlightLayer(glMap);
  }
  highlightClearTimer = setTimeout(clearMapHighlights, HIGHLIGHT_DURATION_MS);
}

async function applyMapAction(mapAction, ctx = {}) {
  if (!mapAction || !State.map) return { movedTo: null };

  if (mapAction.type === 'highlight_objects') {
    if (Array.isArray(mapAction.matches) && mapAction.matches.length) {
      showMapHighlights(mapAction.matches);
    }
    if (mapAction.focus) {
      State.map.setView([mapAction.focus.lat, mapAction.focus.lon], Math.max(State.map.getZoom(), 17));
    }
    return { movedTo: null };
  }

  let movedTo = null;
  if (mapAction.type === 'batch' && Array.isArray(mapAction.actions)) {
    for (const act of mapAction.actions) {
      if (act.type === 'goto_query' && act.query) {
        const hit = await geocodeViaNominatim(act.query, ctx);
        if (hit) {
          State.map.setView([hit.lat, hit.lon], Config.searchZoom || 16);
          movedTo = { lat: hit.lat, lon: hit.lon };
        } else {
          throw new Error(`Ort „${act.query}“ wurde nicht gefunden.`);
        }
      } else if (act.type === 'set_layer' && act.layer) {
        const btnId = LAYER_BUTTON_IDS[act.layer];
        const btn = btnId ? document.getElementById(btnId) : null;
        if (btn) btn.click();
      } else if (act.type === 'zoom_delta' && Number.isInteger(act.delta)) {
        State.map.setZoom(State.map.getZoom() + act.delta);
      } else if (act.type === 'set_hydrant_radius') {
        const toggle = document.getElementById('hydrant-radius-toggle');
        if (toggle && Boolean(toggle.checked) !== Boolean(act.enabled)) toggle.click();
      } else if (act.type === 'set_photo_gaps_mode') {
        const btn = document.getElementById('btn-photo-gaps');
        if (act.enabled && btn?.hidden) {
          document.getElementById('btn-photos')?.click();
        }
        if (btn) {
          const isActive = btn.getAttribute('aria-pressed') === 'true' || btn.classList.contains('active');
          if (isActive !== Boolean(act.enabled)) btn.click();
        }
      }
    }
  }
  return { movedTo };
}

function isDestinationDataReady(targetLat, targetLon) {
  if (State.isFetchingData) return false;
  if (State.activeFetchBounds && typeof State.activeFetchBounds.contains === 'function') {
    if (State.activeFetchBounds.contains([targetLat, targetLon])) return true;
  }
  const b = State.map?.getBounds?.();
  if (!b || !Array.isArray(State.cachedElements)) return false;
  return State.cachedElements.some((el) => {
    const lat = Number.isFinite(el?.lat) ? el.lat : el?.center?.lat;
    const lon = Number.isFinite(el?.lon) ? el.lon : el?.center?.lon;
    return Number.isFinite(lat) && Number.isFinite(lon) && b.contains([lat, lon]);
  });
}

function waitForDestinationData(targetLat, targetLon, timeoutMs = 6000) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ready) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('ofm:markersrendered', onRendered);
      clearInterval(pollId);
      clearTimeout(timer);
      resolve(ready);
    };
    const check = () => {
      if (isDestinationDataReady(targetLat, targetLon)) finish(true);
    };
    const onRendered = () => check();
    const pollId = setInterval(check, 200);
    const timer = setTimeout(() => finish(isDestinationDataReady(targetLat, targetLon)), timeoutMs);
    window.addEventListener('ofm:markersrendered', onRendered);
    // Mindestens 250 ms warten, damit map.js seinen debounced Fetch am neuen Ort starten kann
    setTimeout(check, 250);
  });
}

async function resolvePointSpec(spec, ctx) {
  if (!spec || typeof spec !== 'object') return null;
  if (spec.type === 'user_location') {
    const pos = ctx.userLocation || ctx.mapCenter;
    return pos ? { lat: pos.lat, lon: pos.lon, label: spec.label || 'Standort' } : null;
  }
  if (spec.type === 'coordinates' && Number.isFinite(spec.lat) && Number.isFinite(spec.lon)) {
    return { lat: spec.lat, lon: spec.lon, label: spec.label || `${spec.lat.toFixed(5)}, ${spec.lon.toFixed(5)}` };
  }
  if (spec.type === 'query' && spec.query) {
    const hit = await geocodeViaNominatim(spec.query, ctx);
    return hit ? { lat: hit.lat, lon: hit.lon, label: spec.label || hit.label } : null;
  }
  if (spec.type === 'nearest_water_source') {
    const found = findObjects({
      elements: ctx.elements,
      types: ['water_source'],
      anchor: ctx.userLocation || ctx.mapCenter,
      limit: 1
    });
    const first = found.matches[0];
    return first ? { lat: first.lat, lon: first.lon, label: first.label } : null;
  }
  return null;
}

async function executeChipAction(chip, { onRerunRelay } = {}) {
  if (!chip?.action) return;
  if (chip.action === 'focus_object' && State.map && chip.payload) {
    State.map.setView([chip.payload.lat, chip.payload.lon], Math.max(State.map.getZoom(), 18));
  } else if (chip.action === 'start_relay' && chip.payload && Number.isFinite(chip.payload.lat)) {
    const relayMod = await import('../water-supply/map-relay.js');
    relayMod.openRelayFromWaterSource({
      lat: chip.payload.lat,
      lon: chip.payload.lon,
      label: chip.payload.label
    });
  } else if (chip.action === 'rerun_relay' && typeof onRerunRelay === 'function') {
    await onRerunRelay(chip.payload);
  } else if (chip.action === 'copy_text' && chip.payload?.text && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(chip.payload.text);
  } else if (chip.action === 'open_url' && typeof chip.payload?.url === 'string') {
    const raw = chip.payload.url;
    if (!raw.startsWith('/') && !raw.startsWith('https://')) return;
    const url = URL.canParse(raw, window.location.origin) ? new URL(raw, window.location.origin) : null;
    if (url && (raw.startsWith('/') ? url.origin === window.location.origin : url.protocol === 'https:')) {
      window.open(url.href, '_blank', 'noopener,noreferrer');
    }
  } else if (chip.action === 'set_photo_gaps_mode') {
    const btn = document.getElementById('btn-photo-gaps');
    if (chip.payload?.enabled && btn?.hidden) {
      document.getElementById('btn-photos')?.click();
    }
    if (btn) {
      const isActive = btn.getAttribute('aria-pressed') === 'true' || btn.classList.contains('active');
      if (isActive !== Boolean(chip.payload?.enabled)) btn.click();
    }
  }
}

function createMicSvg() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '22');
  svg.setAttribute('height', '22');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  const path1 = document.createElementNS(ns, 'path');
  path1.setAttribute('d', 'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z');
  const path2 = document.createElementNS(ns, 'path');
  path2.setAttribute('d', 'M19 10v2a7 7 0 0 1-14 0v-2');
  const line = document.createElementNS(ns, 'line');
  line.setAttribute('x1', '12');
  line.setAttribute('x2', '12');
  line.setAttribute('y1', '19');
  line.setAttribute('y2', '22');

  svg.append(path1, path2, line);
  return svg;
}

function createStopSvg() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '20');
  svg.setAttribute('height', '20');
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('aria-hidden', 'true');

  const rect = document.createElementNS(ns, 'rect');
  rect.setAttribute('x', '6');
  rect.setAttribute('y', '6');
  rect.setAttribute('width', '12');
  rect.setAttribute('height', '12');
  rect.setAttribute('rx', '2.5');

  svg.append(rect);
  return svg;
}

function vibrateShort(pattern) {
  try {
    globalThis.navigator?.vibrate?.(pattern);
  } catch {
    // ignorieren
  }
}

/**
 * Initialisiert die minimalistische 1-Knopf-Sprachbedienung (nur bei ?voice=1).
 *
 * @param {object} [options]
 * @param {string} [options.endpoint]
 * @param {'cloudflare'|'gemini'} [options.provider]
 * @param {HTMLElement} [options.mountPoint=document.body]
 * @param {ReturnType<typeof createVoiceRecorder>} [options.recorder]
 * @param {ReturnType<typeof createWorkerSpeechProvider>} [options.speechProvider]
 */
export function initVoiceAssistant(options = {}) {
  const flag = resolveVoiceEndpointConfig();
  const endpoint = options.endpoint || flag?.endpoint;
  const provider = options.provider || flag?.provider || 'cloudflare';
  const token = options.token ?? flag?.token ?? '';
  if (!endpoint) return null;
  if (flag?.token) stripVoiceTokenFromUrl();

  const mountPoint = options.mountPoint || document.body;
  if (!mountPoint || document.getElementById('ofm-voice-root')) return null;

  let isRecording = false;
  let isBusy = false;
  let disposed = false; // destroy() gelaufen (z. B. Sprachbedienung in „Info & Recht“ abgeschaltet)
  let autoHideTimer = null;
  let recordingTimerId = null;
  let recordingStartedAt = 0;
  let previewObjectUrl = null;
  // Kurzzeit-Gedächtnis für Folgefragen (max. 2 eigene Befehle + Tool-Namen, niemals GPS!)
  const recentHistory = [];
  const tonePlayer = options.tonePlayer || createVoiceTonePlayer();

  function stopRecordingTimer() {
    if (recordingTimerId != null) {
      clearInterval(recordingTimerId);
      recordingTimerId = null;
    }
  }

  function revokePreviewUrl() {
    if (previewObjectUrl) {
      try {
        URL.revokeObjectURL(previewObjectUrl);
      } catch {
        // ignorieren
      }
      previewObjectUrl = null;
    }
  }

  function cancelAutoHide() {
    if (autoHideTimer != null) {
      clearTimeout(autoHideTimer);
      autoHideTimer = null;
    }
  }

  function scheduleAutoHide(ms) {
    cancelAutoHide();
    if (!Number.isFinite(ms) || ms <= 0) return;
    autoHideTimer = setTimeout(() => {
      if (!isRecording && !isBusy) {
        card.hidden = true;
      }
      autoHideTimer = null;
    }, ms);
  }

  const recorder =
    options.recorder ||
    createVoiceRecorder({
      onAutoStop(recording, err) {
        if (!isRecording) return;
        void processCompletedRecording(recording, err);
      }
    });
  const speechProvider =
    options.speechProvider || createWorkerSpeechProvider({ endpoint, provider, token });

  const root = document.createElement('div');
  root.id = 'ofm-voice-root';

  const card = document.createElement('div');
  card.id = 'ofm-voice-card';
  card.hidden = true;
  card.setAttribute('role', 'status');
  card.setAttribute('aria-live', 'polite');
  card.style.cssText =
    'width:min(380px,calc(100vw - 24px));max-height:calc(100dvh - 110px);overflow-y:auto;background:#ffffff;color:#0f172a;border:1px solid #cbd5e1;border-radius:16px;padding:14px 16px;box-shadow:0 10px 28px rgba(15,23,42,0.18);font-size:15px;line-height:1.45;';
  card.addEventListener('pointerenter', cancelAutoHide);
  card.addEventListener('focusin', cancelAutoHide);

  const micBtn = document.createElement('button');
  micBtn.id = 'ofm-voice-btn';
  micBtn.type = 'button';
  micBtn.setAttribute('aria-label', 'Sprachbefehl starten');
  micBtn.setAttribute('aria-pressed', 'false');
  micBtn.title = `Sprachbefehl (${provider})`;
  micBtn.style.cssText =
    'width:52px;height:52px;border-radius:9999px;border:none;background:#b91c1c;color:#ffffff;display:flex;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 6px 18px rgba(185,28,28,0.35);transition:transform 0.15s ease,background 0.15s ease;';
  micBtn.appendChild(createMicSvg());

  root.append(card, micBtn);
  mountPoint.appendChild(root);

  function hasConsent() {
    try {
      return window.sessionStorage?.getItem(CONSENT_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  }

  function grantConsent() {
    try {
      window.sessionStorage?.setItem(CONSENT_STORAGE_KEY, '1');
    } catch {
      // ignorieren (z. B. privater Modus)
    }
  }

  function setButtonVisual(state) {
    micBtn.classList.toggle('is-recording', state === 'recording');
    micBtn.classList.toggle('is-busy', state === 'busy');
    if (state === 'recording') {
      micBtn.style.background = '#dc2626';
      micBtn.style.transform = 'scale(1.08)';
      micBtn.setAttribute('aria-pressed', 'true');
      micBtn.setAttribute('aria-label', 'Aufnahme stoppen');
      micBtn.replaceChildren(createStopSvg());
    } else if (state === 'busy') {
      micBtn.style.background = '#475569';
      micBtn.style.transform = 'scale(1)';
      micBtn.setAttribute('aria-pressed', 'false');
      micBtn.setAttribute('aria-label', 'Verarbeite Sprachbefehl …');
      micBtn.replaceChildren(createMicSvg());
    } else {
      micBtn.style.background = '#b91c1c';
      micBtn.style.transform = 'scale(1)';
      micBtn.setAttribute('aria-pressed', 'false');
      micBtn.setAttribute('aria-label', 'Sprachbefehl starten');
      micBtn.replaceChildren(createMicSvg());
    }
  }

  function renderRecordingCard() {
    cancelAutoHide();
    card.hidden = false;
    card.replaceChildren();

    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:center;gap:8px;';

    const dot = document.createElement('span');
    dot.className = 'ofm-voice-rec-dot';
    dot.setAttribute('aria-hidden', 'true');

    const elapsedSec = Math.max(0, Math.floor((Date.now() - recordingStartedAt) / 1000));
    const mm = String(Math.floor(elapsedSec / 60));
    const ss = String(elapsedSec % 60).padStart(2, '0');

    const label = document.createElement('span');
    label.style.cssText = 'font-weight:700;color:#b91c1c;font-size:16px;';
    label.textContent = `Aufnahme läuft … ${mm}:${ss}`;

    const hint = document.createElement('span');
    hint.style.cssText = 'margin-left:auto;font-size:13px;color:#64748b;';
    hint.textContent = 'Zum Stoppen tippen';

    row.append(dot, label, hint);
    card.appendChild(row);
  }

  function renderStatusMessage(text, isError = false) {
    cancelAutoHide();
    card.hidden = false;
    card.replaceChildren();
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;justify-content:space-between;align-items:flex-start;gap:8px;';

    const msg = document.createElement('p');
    msg.style.cssText = `margin:0;font-size:15px;font-weight:500;color:${isError ? '#b91c1c' : '#1e293b'};`;
    msg.textContent = text;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '×';
    closeBtn.setAttribute('aria-label', 'Schließen');
    closeBtn.style.cssText = 'border:none;background:none;font-size:24px;line-height:1;cursor:pointer;color:#64748b;min-width:28px;min-height:28px;padding:0 4px;display:inline-flex;align-items:center;justify-content:center;';
    closeBtn.addEventListener('click', () => {
      card.hidden = true;
    });

    row.append(msg, closeBtn);
    card.appendChild(row);
  }

  function renderConsentCard() {
    cancelAutoHide();
    card.hidden = false;
    card.replaceChildren();

    const title = document.createElement('strong');
    title.textContent = `Sprachbedienung (Test · ${provider})`;
    title.style.cssText = 'display:block;margin-bottom:6px;font-size:16px;';

    let endpointHost = endpoint;
    try {
      endpointHost = new URL(endpoint).host;
    } catch {
      // Fallback bleibt endpoint
    }

    const info = document.createElement('p');
    info.style.cssText = 'margin:0 0 12px 0;color:#334155;font-size:14px;line-height:1.45;';
    info.textContent =
      `Deine kurze Sprachaufnahme wird ohne GPS-Koordinaten an den Proxy „${endpointHost}“ übertragen und dort nicht gespeichert. ` +
      ASSISTANT_DISCLAIMER_DE;

    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.textContent = 'Abbrechen';
    cancelBtn.style.cssText =
      'padding:8px 13px;border-radius:10px;border:1px solid #cbd5e1;background:#f8fafc;color:#334155;cursor:pointer;font-size:14px;';
    cancelBtn.addEventListener('click', () => {
      card.hidden = true;
    });

    const okBtn = document.createElement('button');
    okBtn.type = 'button';
    okBtn.textContent = 'Verstanden & sprechen';
    okBtn.style.cssText =
      'padding:8px 14px;border-radius:10px;border:none;background:#b91c1c;color:#ffffff;cursor:pointer;font-size:14px;font-weight:600;';
    okBtn.addEventListener('click', () => {
      grantConsent();
      void startRecordingFlow();
    });

    actions.append(cancelBtn, okBtn);
    card.append(title, info, actions);
  }

  function renderResultCard({
    transcript,
    providerName,
    summary,
    chips = [],
    matches = [],
    shareCard = null,
    autoHideMs = AUTO_HIDE_RESULT_MS
  }) {
    cancelAutoHide();
    revokePreviewUrl();
    card.hidden = false;
    card.replaceChildren();

    const header = document.createElement('div');
    header.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;gap:8px;';

    const badge = document.createElement('span');
    badge.textContent = `Sprache · ${providerName || provider}`;
    badge.style.cssText =
      'font-size:12px;font-weight:600;color:#475569;background:#f1f5f9;padding:3px 9px;border-radius:9999px;';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '×';
    closeBtn.setAttribute('aria-label', 'Schließen');
    closeBtn.style.cssText = 'border:none;background:none;font-size:24px;line-height:1;cursor:pointer;color:#64748b;min-width:28px;min-height:28px;padding:0 4px;display:inline-flex;align-items:center;justify-content:center;';
    closeBtn.addEventListener('click', () => {
      cancelAutoHide();
      revokePreviewUrl();
      card.hidden = true;
    });

    header.append(badge, closeBtn);
    card.appendChild(header);

    // 1-Zeilen-Transkript („Verstanden: …“, editierbar als schlanker Korrektur-Fallback)
    const labelEl = document.createElement('label');
    labelEl.textContent = 'Verstanden:';
    labelEl.style.cssText = 'display:block;font-size:12px;font-weight:600;color:#64748b;margin-bottom:4px;';
    card.appendChild(labelEl);

    const form = document.createElement('form');
    form.style.cssText = 'display:flex;gap:6px;margin-bottom:10px;';
    const input = document.createElement('input');
    input.type = 'text';
    input.value = transcript || '';
    input.placeholder = transcript ? 'Befehl korrigieren …' : 'Kein Transkript geliefert (hier optional tippen) …';
    input.setAttribute('aria-label', 'Verstandener Befehl');
    // 16 px verhindert nebenbei das automatische iOS-Safari-Reinzoomen beim Antippen
    input.style.cssText =
      'flex:1;min-width:0;padding:7px 10px;border:1px solid #cbd5e1;border-radius:10px;font-size:16px;background:#f8fafc;color:#0f172a;';
    form.appendChild(input);
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const edited = input.value.trim();
      if (edited) void runTextCommand(edited);
    });
    card.appendChild(form);

    const actionLabel = document.createElement('div');
    actionLabel.textContent = 'Ausgeführt:';
    actionLabel.style.cssText = 'font-size:12px;font-weight:600;color:#64748b;margin-bottom:3px;';
    card.appendChild(actionLabel);

    const summaryEl = document.createElement('p');
    summaryEl.style.cssText = 'margin:0;white-space:pre-line;color:#0f172a;font-size:16px;font-weight:500;line-height:1.45;';
    summaryEl.textContent = summary;
    card.appendChild(summaryEl);

    if (shareCard?.blob && shareCard?.payload) {
      previewObjectUrl = URL.createObjectURL(shareCard.blob);
      const previewImg = document.createElement('img');
      previewImg.src = previewObjectUrl;
      previewImg.alt = shareCard.payload.title;
      previewImg.style.cssText =
        'display:block;width:100%;height:auto;border-radius:10px;border:1px solid #cbd5e1;margin-top:8px;';
      card.appendChild(previewImg);

      const shareRow = document.createElement('div');
      shareRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;';

      const shareBtn = document.createElement('button');
      shareBtn.type = 'button';
      shareBtn.textContent = 'Teilen (WhatsApp / …)';
      shareBtn.style.cssText =
        'padding:9px 14px;border-radius:9999px;border:none;background:#15803d;color:#ffffff;font-weight:600;cursor:pointer;font-size:14px;';
      shareBtn.addEventListener('click', () => {
        void shareCard.shareNow().then((res) => {
          if (res?.method === 'download') {
            summaryEl.textContent = res.copied
              ? 'PNG gespeichert und Geo-Link kopiert!'
              : 'PNG gespeichert!';
          }
        });
      });

      const copyLinkBtn = document.createElement('button');
      copyLinkBtn.type = 'button';
      copyLinkBtn.textContent = 'Geo-Link kopieren';
      copyLinkBtn.style.cssText =
        'padding:9px 13px;border-radius:9999px;border:1px solid #cbd5e1;background:#f8fafc;color:#0f172a;cursor:pointer;font-size:14px;';
      copyLinkBtn.addEventListener('click', () => {
        if (navigator.clipboard?.writeText) {
          void navigator.clipboard.writeText(shareCard.payload.shareText).then(() => {
            summaryEl.textContent = 'Geo-Link in Zwischenablage kopiert!';
          });
        }
      });

      shareRow.append(shareBtn, copyLinkBtn);
      card.appendChild(shareRow);
    }

    if (Array.isArray(matches) && matches.length > 1) {
      const list = document.createElement('div');
      list.style.cssText = 'display:flex;flex-direction:column;gap:4px;margin-top:8px;';
      for (const m of selectDiverseTopMatches(matches, 5)) {
        const itemBtn = document.createElement('button');
        itemBtn.type = 'button';
        const dist = m.distanceM != null ? `${m.distanceM} m ${m.compassDe}` : '';
        itemBtn.textContent = dist ? `${m.label} · ${dist}` : m.label;
        itemBtn.style.cssText =
          'text-align:left;padding:8px 11px;border-radius:10px;border:1px solid #e2e8f0;background:#f8fafc;color:#0f172a;cursor:pointer;font-size:15px;font-weight:500;';
        itemBtn.addEventListener('click', () => {
          if (State.map && Number.isFinite(m.lat) && Number.isFinite(m.lon)) {
            State.map.setView([m.lat, m.lon], Math.max(State.map.getZoom(), 18));
          }
        });
        list.appendChild(itemBtn);
      }
      card.appendChild(list);
    }

    if (chips.length) {
      const chipRow = document.createElement('div');
      chipRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;';
      for (const chip of chips) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = chip.label;
        btn.style.cssText =
          'padding:7px 12px;border-radius:9999px;border:1px solid #cbd5e1;background:#f8fafc;color:#0f172a;cursor:pointer;font-size:14px;font-weight:500;';
        btn.addEventListener('click', () => {
          void executeChipAction(chip, {
            onRerunRelay: (relayArgs) =>
              handleWorkerPayload({
                transcript: 'Doppel-B testen',
                provider: providerName || provider,
                toolCalls: [{ name: 'plan_water_supply', arguments: relayArgs }]
              })
          });
        });
        chipRow.appendChild(btn);
      }
      card.appendChild(chipRow);
    }

    scheduleAutoHide(autoHideMs);
  }

  function buildExecutionContext() {
    const base = getCurrentMapContext();
    return {
      ...base,
      async planWaterSupply(args) {
        const from = await resolvePointSpec(args.from, base);
        const to = await resolvePointSpec(args.to, base);
        if (!from || !to) {
          throw new Error('Start- oder Zielpunkt für die Schlauchleitung konnte nicht aufgelöst werden.');
        }
        const ws = await import('../water-supply/index.js');
        return ws.planWaterSupply({
          from,
          to,
          flowLpm: args.flowLpm,
          lines: args.lines,
          routeMode: args.routeMode,
          pumpOutBar: args.pumpOutBar
        });
      },
      async compareWaterSources(args) {
        const target = await resolvePointSpec(args.target, base);
        if (!target) {
          throw new Error('Zielpunkt für den Wasserstellen-Vergleich konnte nicht aufgelöst werden.');
        }
        const ws = await import('../water-supply/index.js');
        return ws.compareWaterSources({
          target,
          elements: base.elements,
          maxCandidates: args.maxCandidates,
          maxRadiusM: args.maxRadiusM,
          flowLpm: args.flowLpm,
          lines: args.lines,
          routeMode: args.routeMode,
          pumpOutBar: args.pumpOutBar
        });
      }
    };
  }

  async function handleWorkerPayload(payload) {
    const calls = Array.isArray(payload.toolCalls) && payload.toolCalls.length
      ? payload.toolCalls
      : payload.toolCall
        ? [payload.toolCall]
        : [];

    if (payload.refusal && !calls.length) {
      renderResultCard({
        transcript: payload.transcript,
        providerName: payload.provider,
        summary: payload.refusal,
        chips: []
      });
      return;
    }

    if (!calls.length) {
      renderStatusMessage('Kein passender Befehl erkannt. Bitte kurz wiederholen.', true);
      return;
    }

    const totalSteps = calls.length;
    let stepIndex = 0;

    let preparedShareCard = null;

    const dispatched = await dispatchToolSequence(calls, {
      getContext: buildExecutionContext,
      async onStepResult(step) {
        stepIndex += 1;
        if (!step.mapAction) return;
        const ctx = getCurrentMapContext();
        if (step.mapAction.type === 'prepare_position_card') {
          const shareMod = await import('../share-position-card.js');
          const sharePayload = shareMod.buildSharePositionPayload({
            lat: step.mapAction.lat,
            lon: step.mapAction.lon,
            zoom: Math.max(16, ctx.zoom || 17),
            layerKey: ctx.activeLayer || Config.defaultLayer,
            source: step.mapAction.source,
            elements: ctx.elements,
            origin: window.location.origin
          });
          const { blob } = await shareMod.renderPositionCardPngBlob(sharePayload);
          preparedShareCard = {
            blob,
            payload: sharePayload,
            shareNow: () => shareMod.shareOrDownloadPositionCard({ blob, payload: sharePayload })
          };
          step.summary = `Positions-Karte bereit (${sharePayload.coordsLabel}). Tippe auf „Teilen“.`;
          return;
        }
        const applied = await applyMapAction(step.mapAction, ctx);
        // Falls danach noch ein weiteres Tool folgt (z. B. erst Ortssprung, dann Hydrantensuche),
        // auf echte Kartendaten am Zielort warten statt auf veralteten Daten zu suchen.
        if (applied?.movedTo && stepIndex < totalSteps) {
          const ready = await waitForDestinationData(applied.movedTo.lat, applied.movedTo.lon, 6000);
          if (!ready) {
            throw new Error(
              'Kartendaten am Zielort laden noch – bitte kurz warten und die Suche erneut starten.'
            );
          }
        }
      }
    });

    if (payload.transcript || dispatched.tools.length) {
      recentHistory.push({ text: payload.transcript || '', tools: dispatched.tools });
      while (recentHistory.length > 2) recentHistory.shift();
    }

    const onlyMapControl = dispatched.tools.length > 0 && dispatched.tools.every((t) => t === 'map_control');
    const findStep = [...dispatched.steps].reverse().find((s) => s.tool === 'find_objects' && s.data?.matches?.length);
    renderResultCard({
      transcript: payload.transcript,
      providerName: payload.provider,
      summary: preparedShareCard
        ? `Positions-Karte bereit (${preparedShareCard.payload.coordsLabel}). Tippe auf „Teilen“.`
        : dispatched.summary,
      chips: dispatched.chips,
      matches: findStep ? findStep.data.matches : [],
      shareCard: preparedShareCard,
      autoHideMs: preparedShareCard ? 0 : onlyMapControl ? AUTO_HIDE_MAP_ACTION_MS : AUTO_HIDE_RESULT_MS
    });
  }

  async function runTextCommand(text) {
    if (isBusy) return;
    isBusy = true;
    setButtonVisual('busy');
    renderStatusMessage('Führe Befehl aus …');
    try {
      const ctx = getCurrentMapContext();
      const payload = await speechProvider.sendText({
        text,
        lang: 'de',
        zoom: ctx.zoom,
        activeLayer: ctx.activeLayer,
        history: recentHistory
      });
      await handleWorkerPayload(payload);
    } catch (err) {
      renderStatusMessage(err?.message || 'Fehler bei der Befehlsausführung.', true);
    } finally {
      isBusy = false;
      setButtonVisual('idle');
    }
  }

  async function startRecordingFlow() {
    if (isBusy || isRecording) return;
    tonePlayer.unlock();
    try {
      await recorder.start();
      if (disposed) {
        // Während der Mikrofon-Freigabe abgeschaltet: keine Aufnahme ohne sichtbare Bedienung
        recorder.cancel();
        return;
      }
      isRecording = true;
      recordingStartedAt = Date.now();
      tonePlayer.play('start');
      vibrateShort(30);
      setButtonVisual('recording');
      renderRecordingCard();
      stopRecordingTimer();
      recordingTimerId = setInterval(() => {
        if (isRecording) renderRecordingCard();
      }, 1000);
    } catch (err) {
      stopRecordingTimer();
      isRecording = false;
      if (disposed) return;
      setButtonVisual('idle');
      renderStatusMessage(err?.message || 'Mikrofon konnte nicht gestartet werden.', true);
    }
  }

  async function processCompletedRecording(rec, recErr = null) {
    const wasRecording = isRecording;
    stopRecordingTimer();
    isRecording = false;
    if (wasRecording) {
      tonePlayer.play('stop');
      vibrateShort([20, 35, 20]);
    }
    if (recErr) {
      isBusy = false;
      setButtonVisual('idle');
      renderStatusMessage(recErr?.message || 'Sprachaufnahme fehlgeschlagen.', true);
      return;
    }
    if (!rec) {
      isBusy = false;
      setButtonVisual('idle');
      card.hidden = true;
      return;
    }
    isBusy = true;
    setButtonVisual('busy');
    renderStatusMessage('Verarbeite Sprachbefehl …');

    try {
      const ctx = getCurrentMapContext();
      const payload = await speechProvider.sendVoice({
        blob: rec.blob,
        lang: 'de',
        zoom: ctx.zoom,
        activeLayer: ctx.activeLayer,
        history: recentHistory
      });
      await handleWorkerPayload(payload);
    } catch (err) {
      renderStatusMessage(err?.message || 'Sprachbefehl konnte nicht verarbeitet werden.', true);
    } finally {
      isBusy = false;
      setButtonVisual('idle');
    }
  }

  async function stopRecordingFlow() {
    if (!isRecording) return;
    stopRecordingTimer();
    isRecording = false;
    tonePlayer.play('stop');
    vibrateShort([20, 35, 20]);
    isBusy = true;
    setButtonVisual('busy');
    renderStatusMessage('Verarbeite Sprachbefehl …');

    try {
      const rec = await recorder.stop();
      await processCompletedRecording(rec);
    } catch (err) {
      isBusy = false;
      setButtonVisual('idle');
      renderStatusMessage(err?.message || 'Sprachbefehl konnte nicht verarbeitet werden.', true);
    }
  }

  micBtn.addEventListener('click', () => {
    if (isBusy) return;
    // Web Audio auf iOS Safari direkt synchron im Klick-Handler entsperren
    tonePlayer.unlock();
    if (isRecording) {
      void stopRecordingFlow();
      return;
    }
    if (!hasConsent()) {
      renderConsentCard();
      return;
    }
    void startRecordingFlow();
  });

  return {
    destroy() {
      disposed = true;
      cancelAutoHide();
      stopRecordingTimer();
      tonePlayer.close();
      revokePreviewUrl();
      clearMapHighlights();
      recorder.cancel();
      root.remove();
    }
  };
}
