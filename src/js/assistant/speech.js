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

const TARGET_WAV_SAMPLE_RATE = 16_000;
const SILENCE_PEAK_THRESHOLD = 0.008;
const SILENCE_RMS_THRESHOLD = 0.002;

/**
 * Liefert einen passenden Dateinamen zum Audio-MIME-Typ (vermeidet .webm-Endung für MP4/WAV).
 *
 * @param {string} [mimeType]
 * @returns {string}
 */
export function audioFilenameForMime(mimeType = '') {
  const lower = String(mimeType || '').toLowerCase();
  if (lower.includes('wav')) return 'command.wav';
  if (lower.includes('mp4') || lower.includes('m4a') || lower.includes('aac')) return 'command.mp4';
  if (lower.includes('ogg')) return 'command.ogg';
  return 'command.webm';
}

/**
 * Berechnet Spitzenpegel und Effektivwert (RMS) eines Float32-Mono-Signals.
 *
 * @param {Float32Array} samples
 * @returns {{ peak: number, rms: number }}
 */
export function detectAudioSignalLevel(samples) {
  if (!samples || samples.length === 0) return { peak: 0, rms: 0 };
  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const v = Math.abs(samples[i]);
    if (v > peak) peak = v;
    sumSq += samples[i] * samples[i];
  }
  return { peak, rms: Math.sqrt(sumSq / samples.length) };
}

/**
 * Kodiert Float32-Mono-Samples ([-1, 1]) als Standard-16-Bit-PCM-WAV (RIFF/WAVE).
 * Ideal für Whisper (16 kHz Mono = 32 KB/s, 15 s = 480 KB).
 *
 * @param {Float32Array} samples
 * @param {number} [sampleRate=16000]
 * @returns {ArrayBuffer}
 */
export function encodePcm16Wav(samples, sampleRate = TARGET_WAV_SAMPLE_RATE) {
  const numSamples = samples.length;
  const dataBytes = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  function writeAscii(offset, str) {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  }

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM-Chunk-Größe
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // ByteRate = sampleRate * 1 * 16/8
  view.setUint16(32, 2, true); // BlockAlign
  view.setUint16(34, 16, true); // BitsPerSample
  writeAscii(36, 'data');
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }
  return buffer;
}

/**
 * Wandelt ein Browser-Audio-Blob (z. B. iOS-Safari audio/mp4) lokal in sauberes
 * 16-kHz-Mono-PCM-WAV um, damit Whisper keine fragmentierten MP4/AAC-Container
 * fehlinterpretiert. Prüft außerdem auf reine Stille.
 *
 * @param {Blob} blob
 * @param {object} [opts]
 * @returns {Promise<{ blob: Blob, mimeType: string, peak: number, rms: number } | null>}
 */
export async function transcodeBlobToWav16k(
  blob,
  {
    AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext,
    OfflineAudioContextClass = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext
  } = {}
) {
  if (!blob || !AudioContextClass || !OfflineAudioContextClass) return null;
  if (typeof blob.arrayBuffer !== 'function') return null;

  let ctx = null;
  try {
    const rawBuf = await blob.arrayBuffer();
    ctx = new AudioContextClass();
    const decoded = await ctx.decodeAudioData(rawBuf.slice(0));
    const targetLen = Math.max(1, Math.ceil(decoded.duration * TARGET_WAV_SAMPLE_RATE));
    const offline = new OfflineAudioContextClass(1, targetLen, TARGET_WAV_SAMPLE_RATE);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    const channelData = rendered.getChannelData(0);
    const level = detectAudioSignalLevel(channelData);

    if (level.peak < SILENCE_PEAK_THRESHOLD && level.rms < SILENCE_RMS_THRESHOLD) {
      const err = new Error('Kein Ton aufgenommen – bitte erst nach dem Startton sprechen.');
      err.code = 'audio_silent';
      throw err;
    }

    const wavBuf = encodePcm16Wav(channelData, TARGET_WAV_SAMPLE_RATE);
    return {
      blob: new Blob([wavBuf], { type: 'audio/wav' }),
      mimeType: 'audio/wav',
      peak: level.peak,
      rms: level.rms
    };
  } catch (err) {
    if (err?.code === 'audio_silent') throw err;
    // Fallback: Original-Blob weiterverwenden, falls Browser-Dekodierung fehlschlägt
    return null;
  } finally {
    if (ctx && typeof ctx.close === 'function') {
      try {
        await ctx.close();
      } catch {
        // ignorieren
      }
    }
  }
}

/**
 * Erzeugt kurze, angenehme akustische Signaltöne per Web Audio API (ohne externe Dateien).
 * Wichtig für iOS Safari: `unlock()` direkt im Klick-Handler aufrufen!
 */
export function createVoiceTonePlayer({
  AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext
} = {}) {
  let ctx = null;

  function ensureContext() {
    if (!AudioContextClass) return null;
    if (!ctx || ctx.state === 'closed') {
      try {
        ctx = new AudioContextClass();
      } catch {
        return null;
      }
    }
    return ctx;
  }

  function unlock() {
    const audioCtx = ensureContext();
    if (audioCtx && audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
      try {
        void audioCtx.resume();
      } catch {
        // ignorieren
      }
    }
  }

  /**
   * Spielt einen kurzen Zwei-Ton-Hinweis ('start' aufsteigend, 'stop' absteigend).
   *
   * @param {'start'|'stop'} kind
   * @returns {number} Dauer in ms (0 falls kein Web Audio verfügbar)
   */
  function play(kind) {
    const audioCtx = ensureContext();
    if (!audioCtx || typeof audioCtx.createOscillator !== 'function') return 0;
    try {
      if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
        void audioCtx.resume();
      }
      const now = audioCtx.currentTime;
      const notes =
        kind === 'start'
          ? [
              { freq: 523.25, start: 0, dur: 0.065 }, // C5
              { freq: 783.99, start: 0.07, dur: 0.085 } // G5
            ]
          : [
              { freq: 659.25, start: 0, dur: 0.06 }, // E5
              { freq: 440.0, start: 0.065, dur: 0.08 } // A4
            ];

      for (const n of notes) {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(n.freq, now + n.start);
        gain.gain.setValueAtTime(0.0001, now + n.start);
        gain.gain.linearRampToValueAtTime(0.14, now + n.start + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now + n.start);
        osc.stop(now + n.start + n.dur + 0.01);
      }
      return kind === 'start' ? 165 : 150;
    } catch {
      return 0;
    }
  }

  function close() {
    if (ctx && typeof ctx.close === 'function') {
      try {
        void ctx.close();
      } catch {
        // ignorieren
      }
    }
    ctx = null;
  }

  return { unlock, play, close };
}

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
      try {
        stream = await mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1
          }
        });
      } catch (constraintErr) {
        // Falls Browser/Gerät erweiterte Audio-Constraints ablehnt, auf einfaches { audio: true } zurückfallen
        const name = String(constraintErr?.name || '');
        if (name === 'OverconstrainedError' || name === 'TypeError') {
          stream = await mediaDevices.getUserMedia({ audio: true });
        } else {
          throw constraintErr;
        }
      }
    } catch (err) {
      cleanup();
      const norm = normalizeMicrophoneError(err);
      const e = new Error(norm.message);
      e.code = norm.code;
      throw e;
    }

    // cancel() während der Mikrofon-Freigabe (z. B. Sprachbedienung abgeschaltet): Stream sofort schließen,
    // nichts aufnehmen. Sonst liefe nach dem Erlauben eine Aufnahme ohne sichtbaren Stopp-Knopf.
    if (cancelled) {
      cleanup(); // stoppt die Spuren des eben erhaltenen Streams
      const e = new Error('Sprachaufnahme abgebrochen.');
      e.code = 'recording_cancelled';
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

    recorder.onstop = async () => {
      const durationMs = Math.max(0, Date.now() - startedAt);
      let finalMime = recorder?.mimeType || mimeType || 'audio/webm';
      let blob = new Blob(chunks, { type: finalMime });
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

      // iOS Safari liefert audio/mp4 (fragmentiertes MP4/AAC), das Whisper oft schlecht dekodiert.
      // Nicht-WebM/Ogg-Aufnahmen wandeln wir lokal in natives 16-kHz-Mono-PCM-WAV um und prüfen auf Stille.
      const lowerMime = String(finalMime).toLowerCase();
      if (!lowerMime.includes('webm') && !lowerMime.includes('ogg')) {
        try {
          const converted = await transcodeBlobToWav16k(blob);
          if (converted) {
            blob = converted.blob;
            finalMime = converted.mimeType;
          }
        } catch (convErr) {
          if (reject) reject(convErr);
          if (wasAutoStopped && typeof onAutoStop === 'function') onAutoStop(null, convErr);
          return;
        }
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

    // 250-ms-Timeslice sorgt insbesondere in iOS Safari dafür, dass Audio-Chunks zuverlässig geschrieben werden.
    recorder.start(250);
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
    form.append('audio', blob, audioFilenameForMime(blob.type));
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
