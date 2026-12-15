// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { formatWaterFeatureLabel, detectWaterFeatureAtPoint, initMapContextMenu } from '../src/js/map-context-menu.js';
import { State } from '../src/js/state.js';

describe('Karten-Kontextmenü & Gewässer-Erkennung', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    State.selection = { active: false };
  });

  it('formatiert benannte und unbenannte Gewässer-Features sauber auf Deutsch und Englisch', () => {
    expect(formatWaterFeatureLabel({ properties: { kind: 'river', name: 'Pegnitz' } }, 'de')).toEqual({
      isWater: true,
      name: 'Pegnitz',
      kindLabel: 'Fluss',
      label: 'Fluss: Pegnitz (freie Entnahmestelle)',
    });
    expect(formatWaterFeatureLabel({ properties: { kind: 'stream' } }, 'de')?.label).toBe('Bach (freie Entnahmestelle)');
    expect(formatWaterFeatureLabel({ properties: { kind: 'pond', 'name:en': 'Mill Pond' } }, 'en')?.label).toBe(
      'Pond: Mill Pond (custom suction point)'
    );
    expect(formatWaterFeatureLabel(null, 'de')).toBeNull();
  });

  it('bevorzugt benannte Gewässer-Features vor unbenannten Wasserflächen', () => {
    const glMap = {
      getLayer: (id) => id === 'water' || id === 'water-river',
      queryRenderedFeatures: vi.fn(() => [
        { properties: { kind: 'water' } },
        { properties: { kind: 'river', name: 'Schnaittach' } },
      ]),
    };
    const hit = detectWaterFeatureAtPoint(glMap, { x: 120, y: 80 }, 'de');
    expect(hit?.name).toBe('Schnaittach');
    expect(hit?.kindLabel).toBe('Fluss');
  });

  it('öffnet das Menü bei Rechtsklick ohne Drag, ignoriert aber Rechtsklick-Drag (3D-Drehen)', () => {
    const canvas = document.createElement('canvas');
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600 });
    document.body.appendChild(canvas);

    const listeners = new Map();
    const glMap = {
      getCanvas: () => canvas,
      getLayer: () => null,
      queryRenderedFeatures: () => [],
      unproject: () => ({ lat: 49.545, lng: 11.362 }),
    };
    const mapAdapter = {
      getNativeMap: () => glMap,
      on: (ev, fn) => listeners.set(ev, fn),
      off: (ev) => listeners.delete(ev),
    };

    const cleanup = initMapContextMenu(mapAdapter);

    // Rechtsklick mit Drag > 6 px (3D-Drehen) → Menü darf NICHT erscheinen
    canvas.dispatchEvent(new MouseEvent('mousedown', { button: 2, clientX: 100, clientY: 100 }));
    canvas.dispatchEvent(new MouseEvent('contextmenu', { clientX: 140, clientY: 100, cancelable: true }));
    expect(document.getElementById('ofm-map-context-menu')).toBeNull();

    // Echter Rechtsklick ohne Drag → Menü öffnet sich mit beiden Aktionen
    canvas.dispatchEvent(new MouseEvent('mousedown', { button: 2, clientX: 200, clientY: 150 }));
    canvas.dispatchEvent(new MouseEvent('contextmenu', { clientX: 202, clientY: 151, cancelable: true }));
    const menu = document.getElementById('ofm-map-context-menu');
    expect(menu).not.toBeNull();
    expect(menu.querySelectorAll('[role="menuitem"]')).toHaveLength(2);

    // Escape schließt das Menü sofort
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(document.getElementById('ofm-map-context-menu')).toBeNull();

    cleanup();
  });
});
