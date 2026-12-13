// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { State } from '../../src/js/state.js';
import { parseVoiceFlagConfig, resolveVoiceEndpointConfig, isAllowedVoiceEndpoint, initVoiceAssistant } from '../../src/js/assistant/voice-ui.js';

describe('assistant/voice-ui', () => {
  let instance = null;

  beforeEach(() => {
    document.body.innerHTML = '';
    window.sessionStorage.clear();
    State.map = {
      getCenter: () => ({ lat: 49.5, lng: 11.3 }),
      getBounds: () => ({ getWest: () => 11.29, getSouth: () => 49.49, getEast: () => 11.31, getNorth: () => 49.51 }),
      getZoom: () => 16,
      setView: vi.fn(),
      setZoom: vi.fn()
    };
    State.cachedElements = [
      {
        type: 'node',
        id: 1,
        lat: 49.5003,
        lon: 11.3002,
        tags: { emergency: 'fire_hydrant', 'fire_hydrant:type': 'underground', 'fire_hydrant:diameter': '100' }
      }
    ];
  });

  afterEach(() => {
    instance?.destroy();
    instance = null;
  });

  it('nimmt ohne ?voice=1 den Standard-Endpunkt (Allowlist, lokal der Dev-Worker), Test-Parameter nur mit ?voice=1', () => {
    expect(resolveVoiceEndpointConfig('', 'openfiremap.org')).toEqual({ endpoint: 'https://voice.openfiremap.org', provider: 'cloudflare', token: '' });
    expect(resolveVoiceEndpointConfig('', 'localhost')?.endpoint).toBe('http://localhost:8787');
    // voice_endpoint ohne ?voice=1 wird ignoriert
    expect(resolveVoiceEndpointConfig('?voice_endpoint=https://attacker.github.io', 'openfiremap.org')?.endpoint).toBe('https://voice.openfiremap.org');
    expect(resolveVoiceEndpointConfig('?voice=1&voice_endpoint=https://attacker.github.io/x', 'openfiremap.org')).toBeNull();
  });

  it('destroy() während der Mikrofon-Freigabe: Aufnahme wird abgebrochen, kein Aufnahme-Timer läuft weiter', async () => {
    window.sessionStorage.setItem('ofm_voice_consent_v1', '1');
    let grant;
    const recorder = {
      isSupported: () => true,
      start: vi.fn(() => new Promise((resolve) => { grant = resolve; })),
      stop: vi.fn(),
      cancel: vi.fn()
    };
    const tonePlayer = { unlock: vi.fn(), play: vi.fn(() => 0), close: vi.fn() };
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
    instance = initVoiceAssistant({
      endpoint: 'http://localhost:8787',
      provider: 'cloudflare',
      recorder,
      speechProvider: { provider: 'cloudflare', sendVoice: vi.fn(), sendText: vi.fn() },
      tonePlayer
    });
    document.getElementById('ofm-voice-btn').click();
    expect(recorder.start).toHaveBeenCalledTimes(1);
    instance.destroy(); // Sprachbedienung abgeschaltet, während der Browser noch fragt
    instance = null;
    const cancelsBefore = recorder.cancel.mock.calls.length;
    grant();
    await new Promise((r) => setTimeout(r, 0));
    expect(recorder.cancel.mock.calls.length).toBeGreaterThan(cancelsBefore);
    expect(tonePlayer.play).not.toHaveBeenCalledWith('start');
    expect(setIntervalSpy).not.toHaveBeenCalled();
    setIntervalSpy.mockRestore();
  });

  it('parst Feature-Flag ?voice=1 mit fester Endpoint-Allowlist (S2) und erlaubt localhost nur auf localhost', () => {
    expect(parseVoiceFlagConfig('', 'openfiremap.org')).toBeNull();
    expect(parseVoiceFlagConfig('?voice=0', 'openfiremap.org')).toBeNull();
    // Fremder Host (z. B. präparierter github.io-Link) wird strikt abgelehnt
    expect(parseVoiceFlagConfig('?voice=1&voice_endpoint=https://attacker.github.io/x', 'openfiremap.org')).toBeNull();
    expect(parseVoiceFlagConfig('?voice=1&voice_endpoint=javascript:alert(1)', 'localhost')).toBeNull();
    // localhost:8787 nur auf localhost erlaubt, nicht auf openfiremap.org
    expect(parseVoiceFlagConfig('?voice=1&voice_endpoint=http://localhost:8787', 'openfiremap.org')).toBeNull();
    expect(parseVoiceFlagConfig('?voice=1', 'localhost')).toEqual({
      endpoint: 'http://localhost:8787',
      provider: 'cloudflare',
      token: ''
    });
    expect(
      parseVoiceFlagConfig('?voice=1&voice_endpoint=http://localhost:8787&voice_provider=gemini&voice_token=abc', 'localhost')
    ).toEqual({
      endpoint: 'http://localhost:8787',
      provider: 'gemini',
      token: 'abc'
    });
    // Erlaubter Produktiv-Endpunkt auf openfiremap.org
    expect(isAllowedVoiceEndpoint('https://voice.openfiremap.org', 'openfiremap.org')).toBe(true);
    // Konto-Adressen auf workers.dev sind nicht freigegeben, nur die eigene Domain
    expect(isAllowedVoiceEndpoint('https://openfiremap-voice-proxy.example.workers.dev', 'openfiremap.org')).toBe(false);
    expect(parseVoiceFlagConfig('?voice=1', 'openfiremap.org')).toEqual({
      endpoint: 'https://voice.openfiremap.org',
      provider: 'cloudflare',
      token: ''
    });
  });

  it('zeigt beim ersten Klick die Einwilligung und führt nach Bestätigung Aufnahme + Fast-Path-Tool aus', async () => {
    const recorder = {
      isSupported: () => true,
      start: vi.fn(async () => {}),
      stop: vi.fn(async () => ({ blob: new Blob([new Uint8Array(16)], { type: 'audio/webm' }), sizeBytes: 16 })),
      cancel: vi.fn()
    };
    const speechProvider = {
      provider: 'cloudflare',
      sendVoice: vi.fn(async () => ({
        transcript: 'Nächster hunderter Unterflurhydrant',
        provider: 'cloudflare',
        toolCall: {
          name: 'find_objects',
          arguments: { types: ['fire_hydrant'], hydrantType: 'underground', minDiameterMm: 100, anchor: 'map_center', limit: 1 }
        }
      })),
      sendText: vi.fn()
    };

    const tonePlayer = {
      unlock: vi.fn(),
      play: vi.fn(() => 0),
      close: vi.fn()
    };

    instance = initVoiceAssistant({
      endpoint: 'http://localhost:8787',
      provider: 'cloudflare',
      recorder,
      speechProvider,
      tonePlayer
    });

    const btn = document.getElementById('ofm-voice-btn');
    const card = document.getElementById('ofm-voice-card');
    expect(btn).not.toBeNull();
    expect(card.hidden).toBe(true);

    // 1. Klick -> Einwilligungskarte nennt den Proxy-Host (noch keine Aufnahme!)
    btn.click();
    expect(card.hidden).toBe(false);
    expect(card.textContent).toContain('ohne GPS-Koordinaten');
    expect(card.textContent).toContain('localhost:8787');
    expect(recorder.start).not.toHaveBeenCalled();

    // Einwilligung bestätigen -> Aufnahme startet inkl. Startton & Aufnahme-Klasse
    const okBtn = [...card.querySelectorAll('button')].find((b) => b.textContent.includes('Verstanden'));
    okBtn.click();
    await Promise.resolve();
    expect(recorder.start).toHaveBeenCalledTimes(1);
    expect(tonePlayer.play).toHaveBeenCalledWith('start');
    expect(btn.classList.contains('is-recording')).toBe(true);
    expect(card.textContent).toContain('Aufnahme läuft');

    // 2. Klick auf Mikrofon -> spielt Endeton, stoppt, sendet Audio, rendert Fast-Path-Ergebniskarte & bewegt Karte
    btn.click();
    expect(tonePlayer.play).toHaveBeenCalledWith('stop');
    expect(btn.classList.contains('is-recording')).toBe(false);
    await vi.waitFor(() => {
      expect(card.textContent).toContain('Unterflurhydrant (DN 100)');
    });
    expect(speechProvider.sendVoice).toHaveBeenCalledTimes(1);
    expect(State.map.setView).toHaveBeenCalled();
  });

  it('jeder freigegebene Sprach-Endpunkt steht in connect-src der Karten-CSP', async () => {
    const { readFileSync } = await import('node:fs');
    const html = readFileSync(`${process.cwd()}/index.html`, 'utf8');
    const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
    const connectSrc = csp.split(';').map((d) => d.trim()).find((d) => d.startsWith('connect-src')).split(/\s+/);
    const { Config } = await import('../../src/js/config.js');
    for (const endpoint of Config.voice.allowedEndpoints) {
      expect(connectSrc).toContain(new URL(endpoint).origin);
    }
    expect(connectSrc.some((s) => s.endsWith('.workers.dev'))).toBe(false);
  });
});
