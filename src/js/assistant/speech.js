/**
 * ==========================================================================================
 * DATEI: assistant/speech.js
 * ZWECK: Voice-First Aufnahme- & Provider-Kapselung (Stufe 1b / 2).
 * ==========================================================================================
 * - Kapselt MediaRecorder (WebM/Opus, Safari-Fallback MP4/AAC), maximale Aufnahmedauer
 *   und Dateigröße sowie das sofortige Freigeben der Mikrofon-Tracks.
 * - Kapselt den Worker-Aufruf (POST /v1/voice bzw. /v1/command) mit umschaltbarem Provider
 *   ('cloudflare' | 'gemini'), sodass Option 1 (Gemini Flash) und Option 2 (Cloudflare
 *   Workers AI) direkt gegeneinander getestet werden können – und später lokales Whisper
 *   (Stufe 4) dieselbe Schnittstelle implementieren kann.
 */

export const DEFAULT_MAX_RECORDING_MS = 15_000;
export const DEFAULT_MAX_AUDIO_BYTES = 1_000_000; // 1 MB harte Obergrenze für kurze Sprachbefehle

const PREFERRED_MIME_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus'
];

export const VALID_VOICE_PROVIDERS = Object.freeze(['cloudflare', 'gemini']);

/**
 * Wählt den besten unterstützten Audio-MIME-Typ des aktuellen Browsers.
 *
 * @param {typeof MediaRecorder} [RecorderClass]
 * @returns {string}
 */
export function selectSupportedAudioMimeType(RecorderClass = globalThis.MediaRecorder) {
  if (!RecorderClass || typeof RecorderClass.isTypeSupported !== 'function') return '';
  for (const mime of PREFERRED_MIME_TYPES) {
    try {
      if (RecorderClass.isTypeSupported(mime)) return mime;
    } catch {
      // ignorieren und nächsten Typ prüfen
    }
  }
  return '';
}

/**
 * Übersetzt Browser-Mikrofonfehler in klare deutsche Meldungen.
 *
 * @param {unknown} err
 * @returns {{ code: string, message: string }}
 */
export function normalizeMicrophoneError(err) {
  const name = err && typeof err === 'object' ? String(err.name || '') : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return {
      code: 'mic_denied',
      message: 'Mikrofonzugriff wurde verweigert. Bitte im Browser erlauben oder kurz tippen.'
    };
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return {
      code: 'mic_not_found',
      message: 'Kein Mikrofon gefunden.'
    };
  }
  if (name === 'NotSupportedError' || name === 'TypeError') {
    return {
      code: 'mic_unsupported',
      message: 'Sprachaufnahme wird von diesem Browser nicht unterstützt.'
    };
  }
  return {
    code: 'mic_error',
    message: 'Sprachaufnahme konnte nicht gestartet werden.'
  };
}

/**
 * Erzeugt einen schlanken Push-to-Talk / Tipp-an-aus Voice-Recorder.
 * Gibt alle Mikrofon-Tracks nach stop() oder cancel() sofort frei.
 *
 * @param {object} [options]
 * @param {number} [options.maxDurationMs=15000]
 * @param {number} [options.maxBytes=1000000]
 * @param {object} [options.mediaDevices] - injizierbar für Tests
 * @param {typeof MediaRecorder} [options.MediaRecorderClass] - injizierbar für Tests
 */
export function createVoiceRecorder({
  maxDurationMs = DEFAULT_MAX_RECORDING_MS,
  maxBytes = DEFAULT_MAX_AUDIO_BYTES,
  onAutoStop = null,
  mediaDevices = globalThis.navigator?.mediaDevices,
  MediaRecorderClass = globalThis.MediaRecorder
} = {}) {
  let stream = null;
  let recorder = null;
  let chunks = [];
  let timerId = null;
  let startedAt = 0;
  let stopPromise = null;
  let pendingAutoStopPromise = null;
  let autoStopped = false;
  let resolveStop = null;
  let rejectStop = null;
  let cancelled = false;

  function cleanup() {
    if (timerId != null) {
      clearTimeout(timerId);
      timerId = null;
    }
    if (stream && typeof stream.getTracks === 'function') {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
    }
    stream = null;
    recorder = null;
    chunks = [];
  }

  function isSupported() {
    return Boolean(
      mediaDevices &&
        typeof mediaDevices.getUserMedia === 'function' &&
        typeof MediaRecorderClass === 'function'
    );
  }

  async function start() {
    if (!isSupported()) {
      const e = new Error('Sprachaufnahme wird von diesem Browser nicht unterstützt.');
      e.code = 'mic_unsupported';
      throw e;
    }
    if (recorder && recorder.state === 'recording') {
      return;
    }

    cancelled = false;
    autoStopped = false;
    pendingAutoStopPromise = null;
    chunks = [];

    try {
      stream = await mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      cleanup();
      const norm = normalizeMicrophoneError(err);
      const e = new Error(norm.message);
      e.code = norm.code;
      throw e;
    }

    const mimeType = selectSupportedAudioMimeType(MediaRecorderClass);
    const recorderOpts = mimeType ? { mimeType } : undefined;
    recorder = new MediaRecorderClass(stream, recorderOpts);
    startedAt = Date.now();

    stopPromise = new Promise((resolve, reject) => {
      resolveStop = resolve;
      rejectStop = reject;
    });

    recorder.ondataavailable = (ev) => {
      if (ev?.data && ev.data.size > 0) {
        chunks.push(ev.data);
      }
    };

    recorder.onerror = () => {
      const reject = rejectStop;
      cleanup();
      const e = new Error('Fehler während der Sprachaufnahme.');
      e.code = 'recording_error';
      if (reject) reject(e);
    };

    recorder.onstop = () => {
      const durationMs = Math.max(0, Date.now() - startedAt);
      const finalMime = recorder?.mimeType || mimeType || 'audio/webm';
      const blob = new Blob(chunks, { type: finalMime });
      const wasCancelled = cancelled;
      const wasAutoStopped = autoStopped;
      const resolve = resolveStop;
      const reject = rejectStop;
      cleanup();

      if (wasCancelled) {
        pendingAutoStopPromise = null;
        if (resolve) resolve(null);
        return;
      }
      if (blob.size === 0) {
        const e = new Error('Keine Sprache erkannt – Aufnahme war leer.');
        e.code = 'audio_empty';
        if (reject) reject(e);
        if (wasAutoStopped && typeof onAutoStop === 'function') onAutoStop(null, e);
        return;
      }
      if (blob.size > maxBytes) {
        const e = new Error('Sprachaufnahme ist zu groß (maximal 15 Sekunden).');
        e.code = 'audio_too_large';
        if (reject) reject(e);
        if (wasAutoStopped && typeof onAutoStop === 'function') onAutoStop(null, e);
        return;
      }
      const recording = { blob, mimeType: finalMime, durationMs, sizeBytes: blob.size };
      if (resolve) resolve(recording);
      if (wasAutoStopped && typeof onAutoStop === 'function') onAutoStop(recording, null);
    };

    recorder.start();
    if (Number.isFinite(maxDurationMs) && maxDurationMs > 0) {
      timerId = setTimeout(() => {
        if (recorder && recorder.state === 'recording') {
          autoStopped = true;
          pendingAutoStopPromise = stopPromise;
          recorder.stop();
        }
      }, maxDurationMs);
    }
  }

  function stop() {
    if (pendingAutoStopPromise) {
      const p = pendingAutoStopPromise;
      pendingAutoStopPromise = null;
      return p;
    }
    if (!recorder || recorder.state !== 'recording') {
      return Promise.resolve(null);
    }
    const p = stopPromise;
    recorder.stop();
    return p;
  }

  function cancel() {
    cancelled = true;
    pendingAutoStopPromise = null;
    if (recorder && recorder.state === 'recording') {
      recorder.stop();
    } else {
      cleanup();
    }
  }

  return {
    isSupported,
    start,
    stop,
    cancel
  };
}

/**
 * Erzeugt einen austauschbaren Sprach-/Befehls-Client gegen den Cloudflare-Worker-Proxy.
 * Unterstützt Option 1 ('gemini') und Option 2 ('cloudflare') über denselben Vertrag:
 *   Antwort: { transcript: string, toolCall?: { name, arguments }, refusal?: string, provider?: string }
 *
 * @param {object} config
 * @param {string} config.endpoint - Basis-URL des Workers (ohne abschließenden Slash)
 * @param {'cloudflare'|'gemini'} [config.provider='cloudflare']
 * @param {typeof fetch} [config.fetchImpl=globalThis.fetch]
 */
export function createWorkerSpeechProvider({
  endpoint,
  provider = 'cloudflare',
  token = '',
  fetchImpl = globalThis.fetch
} = {}) {
  if (!endpoint || typeof endpoint !== 'string') {
    throw new Error('Worker-Endpoint für den Sprachassistenten fehlt.');
  }
  const baseUrl = endpoint.replace(/\/+$/, '');
  const selectedProvider = VALID_VOICE_PROVIDERS.includes(provider) ? provider : 'cloudflare';
  const authToken = typeof token === 'string' ? token.trim() : '';

  function authHeaders(extra = {}) {
    return authToken ? { ...extra, 'X-Voice-Token': authToken } : extra;
  }

  async function parseWorkerResponse(res) {
    if (!res.ok) {
      if (res.status === 401) {
        const e = new Error('Test-Token fehlt oder ungültig (HTTP 401).');
        e.code = 'unauthorized';
        throw e;
      }
      if (res.status === 429) {
        const e = new Error('Zu viele Anfragen – bitte kurz warten.');
        e.code = 'rate_limited';
        throw e;
      }
      const e = new Error(`Sprachdienst nicht erreichbar (HTTP ${res.status}).`);
      e.code = 'worker_http_error';
      throw e;
    }
    const data = await res.json();
    if (!data || typeof data !== 'object') {
      const e = new Error('Ungültige Antwort vom Sprachdienst.');
      e.code = 'invalid_response';
      throw e;
    }
    const toolCalls = Array.isArray(data.toolCalls)
      ? data.toolCalls.filter((c) => c && typeof c.name === 'string')
      : data.toolCall && typeof data.toolCall.name === 'string'
        ? [data.toolCall]
        : [];
    return {
      transcript: typeof data.transcript === 'string' ? data.transcript : '',
      toolCall: toolCalls[0] || null,
      toolCalls,
      refusal: typeof data.refusal === 'string' ? data.refusal : null,
      provider: typeof data.provider === 'string' ? data.provider : selectedProvider
    };
  }

  /**
   * Sendet eine kurze Sprachaufnahme (kein GPS!) an POST /v1/voice.
   */
  async function sendVoice({ blob, lang = 'de', zoom = null, activeLayer = null, history = [], signal } = {}) {
    if (!blob || blob.size === 0) {
      throw new Error('Leere Sprachaufnahme kann nicht gesendet werden.');
    }
    if (blob.size > DEFAULT_MAX_AUDIO_BYTES) {
      const e = new Error('Sprachaufnahme überschreitet das Größenlimit.');
      e.code = 'audio_too_large';
      throw e;
    }
    const form = new FormData();
    form.append('audio', blob, 'command.webm');
    form.append('lang', String(lang || 'de'));
    form.append('provider', selectedProvider);
    if (Number.isFinite(zoom)) form.append('zoom', String(Math.round(zoom)));
    if (typeof activeLayer === 'string' && activeLayer) form.append('layer', activeLayer);
    if (Array.isArray(history) && history.length) form.append('history', JSON.stringify(history.slice(-2)));

    const res = await fetchImpl(`${baseUrl}/v1/voice`, {
      method: 'POST',
      headers: authHeaders(),
      body: form,
      signal
    });
    return parseWorkerResponse(res);
  }

  /**
   * Sendet einen kurzen Textbefehl (z. B. korrigiertes Transkript, kein GPS!) an POST /v1/command.
   */
  async function sendText({ text, lang = 'de', zoom = null, activeLayer = null, history = [], signal } = {}) {
    const clean = typeof text === 'string' ? text.trim() : '';
    if (!clean) {
      throw new Error('Leerer Befehl kann nicht gesendet werden.');
    }
    const res = await fetchImpl(`${baseUrl}/v1/command`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        text: clean.slice(0, 400),
        lang: String(lang || 'de'),
        provider: selectedProvider,
        zoom: Number.isFinite(zoom) ? Math.round(zoom) : undefined,
        layer: typeof activeLayer === 'string' && activeLayer ? activeLayer : undefined,
        history: Array.isArray(history) && history.length ? history.slice(-2) : undefined
      }),
      signal
    });
    return parseWorkerResponse(res);
  }

  return {
    provider: selectedProvider,
    sendVoice,
    sendText
  };
}
