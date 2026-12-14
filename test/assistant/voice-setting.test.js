// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Config } from '../../src/js/config.js';

const destroy = vi.fn();
const initVoiceAssistant = vi.fn(() => {
  const root = document.createElement('div');
  root.id = 'ofm-voice-root';
  document.body.appendChild(root);
  return { destroy: () => { destroy(); root.remove(); } };
});
vi.mock('../../src/js/assistant/voice-ui.js', () => ({ initVoiceAssistant }));

const KEY = Config.voice.storageKey;

function mountToggle() {
  document.body.innerHTML = `
    <div id="voice-setting" hidden>
      <button id="btn-voice" type="button" aria-pressed="true"></button>
    </div>`;
  return document.getElementById('btn-voice');
}

// Frische Module je Test (Zustand im Modul); die Notbremse am frisch geladenen Config setzen
async function freshModule({ enabled = true } = {}) {
  vi.resetModules();
  const { Config: fresh } = await import('../../src/js/config.js');
  fresh.voice.enabled = enabled;
  return import('../../src/js/assistant/voice-setting.js');
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('assistant/voice-setting', () => {
  beforeEach(() => {
    localStorage.clear();
    destroy.mockClear();
    initVoiceAssistant.mockClear();
    window.history.replaceState(null, '', '/');
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('ist ohne gespeicherte Wahl an; ?voice=1/0 gelten nur für den Aufruf', async () => {
    const m = await freshModule();
    expect(m.shouldStartVoice('')).toBe(true);
    localStorage.setItem(KEY, '0');
    expect(m.shouldStartVoice('')).toBe(false);
    expect(m.shouldStartVoice('?voice=1')).toBe(true);
    localStorage.setItem(KEY, '1');
    expect(m.shouldStartVoice('?voice=0')).toBe(false);
  });

  it('Notbremse Config.voice.enabled = false: nichts laden, Schalter versteckt, auch mit ?voice=1', async () => {
    const m = await freshModule({ enabled: false });
    expect(m.shouldStartVoice('?voice=1')).toBe(false);
    mountToggle();
    m.initVoiceSetting();
    await flush();
    expect(document.getElementById('voice-setting').hidden).toBe(true);
    expect(initVoiceAssistant).not.toHaveBeenCalled();
  });

  it('startet standardmäßig und zeigt den Schalter als an', async () => {
    const m = await freshModule();
    const btn = mountToggle();
    m.initVoiceSetting();
    await flush();
    expect(document.getElementById('voice-setting').hidden).toBe(false);
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    expect(initVoiceAssistant).toHaveBeenCalledTimes(1);
  });

  it('Ausschalten entfernt den Knopf und merkt sich die Wahl, Einschalten startet wieder', async () => {
    const m = await freshModule();
    const btn = mountToggle();
    m.initVoiceSetting();
    await flush();
    expect(document.getElementById('ofm-voice-root')).not.toBeNull();

    btn.click();
    await flush();
    expect(btn.getAttribute('aria-pressed')).toBe('false');
    expect(localStorage.getItem(KEY)).toBe('0');
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(document.getElementById('ofm-voice-root')).toBeNull();

    btn.click();
    await flush();
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem(KEY)).toBe('1');
    expect(initVoiceAssistant).toHaveBeenCalledTimes(2);
  });

  it('bleibt beim nächsten Besuch aus, wenn sie ausgeschaltet wurde', async () => {
    localStorage.setItem(KEY, '0');
    const m = await freshModule();
    const btn = mountToggle();
    m.initVoiceSetting();
    await flush();
    expect(btn.getAttribute('aria-pressed')).toBe('false');
    expect(initVoiceAssistant).not.toHaveBeenCalled();
  });

  it('Aus und wieder an während des Ladens: am Ende ist die Sprachbedienung an', async () => {
    const m = await freshModule();
    const btn = mountToggle();
    m.initVoiceSetting();
    btn.click(); // aus
    btn.click(); // wieder an, beides vor dem Ende des dynamischen Imports
    await flush();
    await flush();
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    expect(document.getElementById('ofm-voice-root')).not.toBeNull();
    expect(destroy).not.toHaveBeenCalled();
  });

  it('Ausschalten während des Ladens lässt keinen Knopf zurück', async () => {
    const m = await freshModule();
    const btn = mountToggle();
    m.initVoiceSetting();
    btn.click(); // vor dem Ende des dynamischen Imports
    await flush();
    await flush();
    expect(document.getElementById('ofm-voice-root')).toBeNull();
  });
});
