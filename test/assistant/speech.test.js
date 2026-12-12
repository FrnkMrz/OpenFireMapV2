import { describe, it, expect, vi } from 'vitest';
import {
  audioFilenameForMime,
  createVoiceRecorder,
  createWorkerSpeechProvider,
  detectAudioSignalLevel,
  encodePcm16Wav,
  selectSupportedAudioMimeType,
  normalizeMicrophoneError
} from '../../src/js/assistant/speech.js';

function createFakeMediaRecorderClass({ supportedMimes = ['audio/webm;codecs=opus'], chunkSize = 256 } = {}) {
  return class FakeMediaRecorder {
    static isTypeSupported(mime) {
      return supportedMimes.includes(mime);
    }
    constructor(stream, opts = {}) {
      this.stream = stream;
      this.mimeType = opts.mimeType || 'audio/webm';
      this.state = 'inactive';
      this.ondataavailable = null;
      this.onstop = null;
      this.onerror = null;
    }
    start() {
      this.state = 'recording';
    }
    stop() {
      this.state = 'inactive';
      if (chunkSize > 0 && this.ondataavailable) {
        this.ondataavailable({ data: new Blob([new Uint8Array(chunkSize)], { type: this.mimeType }) });
      }
      if (this.onstop) this.onstop();
    }
  };
}

describe('assistant/speech', () => {
  it('wählt den bevorzugten unterstützten Audio-MIME-Typ (inkl. Safari MP4-Fallback)', () => {
    const ChromeRec = createFakeMediaRecorderClass({ supportedMimes: ['audio/webm;codecs=opus', 'audio/webm'] });
    const SafariRec = createFakeMediaRecorderClass({ supportedMimes: ['audio/mp4'] });

    expect(selectSupportedAudioMimeType(ChromeRec)).toBe('audio/webm;codecs=opus');
    expect(selectSupportedAudioMimeType(SafariRec)).toBe('audio/mp4');
  });

  it('normalisiert Mikrofon-Fehler sauber auf Deutsch', () => {
    expect(normalizeMicrophoneError({ name: 'NotAllowedError' }).code).toBe('mic_denied');
    expect(normalizeMicrophoneError({ name: 'NotFoundError' }).code).toBe('mic_not_found');
  });

  it('nimmt Audio auf und gibt alle Mikrofon-Tracks nach stop() sofort frei', async () => {
    const trackStop = vi.fn();
    const mediaDevices = {
      getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop: trackStop }] }))
    };
    const rec = createVoiceRecorder({
      mediaDevices,
      MediaRecorderClass: createFakeMediaRecorderClass({ chunkSize: 512 })
    });

    expect(rec.isSupported()).toBe(true);
    await rec.start();
    const recording = await rec.stop();

    expect(recording).not.toBeNull();
    expect(recording.sizeBytes).toBe(512);
    expect(recording.mimeType).toBe('audio/webm;codecs=opus');
    expect(trackStop).toHaveBeenCalledTimes(1);
  });

  it('cancel() während der Mikrofon-Freigabe: Stream wird geschlossen, keine Aufnahme startet', async () => {
    const trackStop = vi.fn();
    let grant;
    const mediaDevices = {
      getUserMedia: vi.fn(() => new Promise((resolve) => { grant = () => resolve({ getTracks: () => [{ stop: trackStop }] }); }))
    };
    const Rec = createFakeMediaRecorderClass({ chunkSize: 512 });
    const created = vi.fn();
    class CountingRec extends Rec { constructor(...a) { super(...a); created(); } }
    const rec = createVoiceRecorder({ mediaDevices, MediaRecorderClass: CountingRec });

    const started = rec.start();
    rec.cancel(); // z. B. Sprachbedienung abgeschaltet, während der Browser noch fragt
    grant();
    await expect(started).rejects.toMatchObject({ code: 'recording_cancelled' });
    expect(trackStop).toHaveBeenCalledTimes(1);
    expect(created).not.toHaveBeenCalled();
  });

  it('bewahrt die Aufnahme beim automatischen Zeitlimit (onAutoStop + stop())', async () => {
    vi.useFakeTimers();
    try {
      const trackStop = vi.fn();
      const onAutoStop = vi.fn();
      const mediaDevices = {
        getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop: trackStop }] }))
      };
      const rec = createVoiceRecorder({
        maxDurationMs: 1000,
        onAutoStop,
        mediaDevices,
        MediaRecorderClass: createFakeMediaRecorderClass({ chunkSize: 128 })
      });

      await rec.start();
      vi.advanceTimersByTime(1000);

      expect(onAutoStop).toHaveBeenCalledTimes(1);
      expect(onAutoStop.mock.calls[0][0]).toMatchObject({ sizeBytes: 128 });
      expect(trackStop).toHaveBeenCalledTimes(1);

      const fromStop = await rec.stop();
      expect(fromStop).toMatchObject({ sizeBytes: 128 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('lehnt zu große Aufnahmen ab und gibt Tracks frei', async () => {
    const trackStop = vi.fn();
    const mediaDevices = {
      getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop: trackStop }] }))
    };
    const rec = createVoiceRecorder({
      maxBytes: 100,
      mediaDevices,
      MediaRecorderClass: createFakeMediaRecorderClass({ chunkSize: 200 })
    });

    await rec.start();
    await expect(rec.stop()).rejects.toMatchObject({ code: 'audio_too_large' });
    expect(trackStop).toHaveBeenCalledTimes(1);
  });

  it('sendet Audio an den Worker mit wählbarem Provider (Option 1 gemini & Option 2 cloudflare) ohne GPS', async () => {
    const calls = [];
    const fetchImpl = vi.fn(async (url, init) => {
      calls.push({ url, init });
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            transcript: 'Nächster Unterflurhydrant ab DN 100',
            toolCall: {
              name: 'find_objects',
              arguments: { types: ['fire_hydrant'], hydrantType: 'underground', minDiameterMm: 100, anchor: 'user_location' }
            }
          };
        }
      };
    });

    const blob = new Blob([new Uint8Array(64)], { type: 'audio/webm' });

    const geminiClient = createWorkerSpeechProvider({
      endpoint: 'https://example.invalid/proxy/',
      provider: 'gemini',
      fetchImpl
    });
    const res1 = await geminiClient.sendVoice({ blob, lang: 'de', zoom: 16 });
    expect(res1.provider).toBe('gemini');
    expect(res1.toolCall.name).toBe('find_objects');
    expect(calls[0].url).toBe('https://example.invalid/proxy/v1/voice');
    expect(calls[0].init.body.get('provider')).toBe('gemini');
    expect(calls[0].init.body.has('lat')).toBe(false);
    expect(calls[0].init.body.has('lon')).toBe(false);

    const cfClient = createWorkerSpeechProvider({
      endpoint: 'https://example.invalid/proxy',
      provider: 'cloudflare',
      fetchImpl
    });
    const res2 = await cfClient.sendText({ text: 'Mach Satellit an', lang: 'de' });
    expect(res2.provider).toBe('cloudflare');
    expect(calls[1].url).toBe('https://example.invalid/proxy/v1/command');
    expect(JSON.parse(calls[1].init.body)).toMatchObject({ provider: 'cloudflare', text: 'Mach Satellit an' });
  });

  it('meldet 429 Rate-Limit verständlich', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: false, status: 429 }));
    const client = createWorkerSpeechProvider({
      endpoint: 'https://example.invalid/proxy',
      provider: 'cloudflare',
      fetchImpl
    });

    await expect(client.sendText({ text: 'Test' })).rejects.toMatchObject({ code: 'rate_limited' });
  });

  it('kodiert 16-kHz-Mono-PCM-WAV mit gültigem RIFF/WAVE-Header und erkennt Stille', () => {
    const silent = new Float32Array(160);
    expect(detectAudioSignalLevel(silent)).toEqual({ peak: 0, rms: 0 });

    const tone = new Float32Array(160);
    for (let i = 0; i < tone.length; i += 1) {
      tone[i] = Math.sin((2 * Math.PI * 440 * i) / 16000) * 0.5;
    }
    const level = detectAudioSignalLevel(tone);
    expect(level.peak).toBeGreaterThan(0.45);
    expect(level.rms).toBeGreaterThan(0.3);

    const wav = encodePcm16Wav(tone, 16000);
    expect(wav.byteLength).toBe(44 + 160 * 2);
    const view = new DataView(wav);
    const riff = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
    const wave = String.fromCharCode(view.getUint8(8), view.getUint8(9), view.getUint8(10), view.getUint8(11));
    expect(riff).toBe('RIFF');
    expect(wave).toBe('WAVE');
    expect(view.getUint16(22, true)).toBe(1); // Mono
    expect(view.getUint32(24, true)).toBe(16000); // 16 kHz
    expect(view.getUint16(34, true)).toBe(16); // 16-bit PCM

    expect(audioFilenameForMime('audio/wav')).toBe('command.wav');
    expect(audioFilenameForMime('audio/mp4')).toBe('command.mp4');
    expect(audioFilenameForMime('audio/ogg;codecs=opus')).toBe('command.ogg');
    expect(audioFilenameForMime('audio/webm;codecs=opus')).toBe('command.webm');
  });
});
