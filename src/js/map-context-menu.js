/**
 * Kontextmenü auf der Hauptkarte (Rechtsklick auf Desktop, langes Drücken auf Touch):
 * Ermöglicht direkten Einstieg in den Schlauchleitungsrechner sowohl von der Einsatzstelle (Z)
 * („Wasserstellen vergleichen“) als auch von jedem beliebigen Kartenpunkt als freie Wasserentnahme (P1)
 * – inklusive automatischer Gewässer-Erkennung auf der OpenFireMap-Vektorkarte.
 */

import { State } from './state.js';
import { getLang } from './i18n.js';

const WATER_LAYERS = [
  'water-river',
  'water-stream',
  'water',
  'water-pool',
  'water-ditch',
  'water-label-line',
  'water-label-area',
];

const WATER_KIND_LABELS = {
  de: {
    river: 'Fluss',
    canal: 'Kanal',
    stream: 'Bach',
    ditch: 'Graben',
    drain: 'Graben',
    lake: 'See',
    pond: 'Teich',
    reservoir: 'Speicherbecken',
    swimming_pool: 'Becken',
    water: 'Gewässer',
  },
  en: {
    river: 'River',
    canal: 'Canal',
    stream: 'Stream',
    ditch: 'Ditch',
    drain: 'Drain',
    lake: 'Lake',
    pond: 'Pond',
    reservoir: 'Reservoir',
    swimming_pool: 'Pool',
    water: 'Water body',
  },
};

const TEXTS = {
  de: {
    menuLabel: 'Karten-Aktionen an dieser Position',
    compareTitle: 'Einsatzstelle (Z): Wasserstellen vergleichen',
    compareSub: 'Findet die günstigsten Hydranten & Saugstellen rund um diesen Punkt',
    startTitle: 'Wasserentnahme (P1) ab hier',
    startSub: 'Freie Entnahmestelle (auch ohne eingetragenen Hydranten)',
    startWaterTitle: 'Ab Gewässer starten (P1)',
    freeSource: 'Freie Entnahmestelle',
    waterSource: 'Gewässer (freie Entnahmestelle)',
  },
  en: {
    menuLabel: 'Map actions at this location',
    compareTitle: 'Incident site (Z): compare water sources',
    compareSub: 'Finds the best hydrants & suction points around this spot',
    startTitle: 'Water source (P1) from here',
    startSub: 'Custom suction point (even without a mapped hydrant)',
    startWaterTitle: 'Start from water body (P1)',
    freeSource: 'Custom water source',
    waterSource: 'Water body (custom suction point)',
  },
};

function langKey() {
  return getLang?.() === 'de' ? 'de' : 'en';
}

function txt() {
  return TEXTS[langKey()] || TEXTS.de;
}

/**
 * Formatiert ein erkanntes Vektor-Gewässer-Feature für Menü und Startpunkt-Label.
 * Rein und ohne Browser-Abhängigkeit testbar.
 *
 * @param {object|null} feature MapLibre-Feature aus `queryRenderedFeatures`
 * @param {'de'|'en'} [lang='de']
 * @returns {{ isWater: boolean, name: string, kindLabel: string, label: string } | null}
 */
export function formatWaterFeatureLabel(feature, lang = 'de') {
  if (!feature || typeof feature !== 'object') return null;
  const props = feature.properties || {};
  const dict = WATER_KIND_LABELS[lang] || WATER_KIND_LABELS.de;
  const kind = String(props.kind || props.class || 'water').toLowerCase();
  const kindLabel = dict[kind] || dict.water;
  const rawName = (lang === 'de' ? (props['name:de'] || props.name) : (props['name:en'] || props.name)) || '';
  const name = String(rawName).trim();
  const suffix = lang === 'de' ? 'freie Entnahmestelle' : 'custom suction point';
  const label = name ? `${kindLabel}: ${name} (${suffix})` : `${kindLabel} (${suffix})`;
  return { isWater: true, name, kindLabel, label };
}

/**
 * Prüft per `queryRenderedFeatures`, ob an der Klickposition ein Gewässer-Layer der Vektorkarte liegt.
 * @param {any} glMap
 * @param {{ x: number, y: number }} point
 * @param {'de'|'en'} [lang]
 */
export function detectWaterFeatureAtPoint(glMap, point, lang = langKey()) {
  if (!glMap || typeof glMap.queryRenderedFeatures !== 'function' || !point) return null;
  const activeLayers = WATER_LAYERS.filter((id) => {
    try {
      return Boolean(glMap.getLayer(id));
    } catch {
      return false;
    }
  });
  if (!activeLayers.length) return null;
  try {
    const pad = 10;
    const features = glMap.queryRenderedFeatures(
      [[point.x - pad, point.y - pad], [point.x + pad, point.y + pad]],
      { layers: activeLayers }
    );
    if (!Array.isArray(features) || !features.length) return null;
    // Bevorzuge benannte Gewässer-Features (z. B. Fluss/Bach mit Namen) vor unbenannten Polygonen
    const named = features.find((f) => f?.properties?.name || f?.properties?.['name:de'] || f?.properties?.['name:en']);
    return formatWaterFeatureLabel(named || features[0], lang);
  } catch {
    return null;
  }
}

/**
 * Registriert das Karten-Kontextmenü (Rechtsklick auf Desktop, langes Drücken auf Touch).
 * @param {any} mapAdapter Wrapper aus `map-engine.js`
 */
export function initMapContextMenu(mapAdapter) {
  const glMap = mapAdapter?.getNativeMap?.();
  const canvas = glMap?.getCanvas?.();
  if (!glMap || !canvas) return () => {};

  let menuEl = null;
  let rightDownPos = null;
  let longPressTimer = null;
  let touchStartPos = null;

  const closeMenu = () => {
    if (!menuEl) return;
    menuEl.remove();
    menuEl = null;
  };

  const openMenu = ({ clientX, clientY, point, lat, lon }) => {
    closeMenu();
    if (State.selection?.active) return;

    const L = txt();
    const lang = langKey();
    const water = detectWaterFeatureAtPoint(glMap, point, lang);

    const el = document.createElement('div');
    el.id = 'ofm-map-context-menu';
    el.className = 'ofm-map-context-menu';
    el.setAttribute('role', 'menu');
    el.setAttribute('aria-label', L.menuLabel);

    const coordsEl = document.createElement('div');
    coordsEl.className = 'ofm-map-ctx-coords';
    coordsEl.textContent = water?.name
      ? `${water.kindLabel} ${water.name} · ${lat.toFixed(5)}, ${lon.toFixed(5)}`
      : `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
    el.appendChild(coordsEl);

    const makeItem = (title, sub, accent, onClick) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `ofm-map-ctx-item ${accent}`;
      btn.setAttribute('role', 'menuitem');
      const strong = document.createElement('strong');
      strong.textContent = title;
      const small = document.createElement('span');
      small.textContent = sub;
      btn.append(strong, small);
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        closeMenu();
        onClick();
      });
      return btn;
    };

    el.appendChild(
      makeItem(L.compareTitle, L.compareSub, 'is-target', () => {
        import('./water-supply/map-relay.js')
          .then((m) => m.openRelayFromTarget({ lat, lon }, { autoCompare: true }))
          .catch((err) => console.error('[Relay] Ziel-Vergleich konnte nicht geladen werden:', err));
      })
    );

    const startTitle = water ? L.startWaterTitle : L.startTitle;
    const startSub = water ? water.label : L.startSub;
    el.appendChild(
      makeItem(startTitle, startSub, 'is-source', () => {
        const sourcePayload = water
          ? { lat, lon, label: water.label, labelPrefix: water.name ? `${water.kindLabel}: ${water.name}` : water.kindLabel, resolveLabel: !water.name }
          : { lat, lon, label: `${L.freeSource} (${lat.toFixed(5)}, ${lon.toFixed(5)})`, labelPrefix: L.freeSource, resolveLabel: true };
        import('./water-supply/map-relay.js')
          .then((m) => m.openRelayFromWaterSource(sourcePayload))
          .catch((err) => console.error('[Relay] Freie Entnahmestelle konnte nicht geladen werden:', err));
      })
    );

    document.body.appendChild(el);
    menuEl = el;

    // Im Viewport klemmen, damit das Menü weder rechts noch unten abgeschnitten wird
    const rect = el.getBoundingClientRect();
    const pad = 10;
    const left = Math.max(pad, Math.min(clientX, window.innerWidth - rect.width - pad));
    const top = Math.max(pad, Math.min(clientY, window.innerHeight - rect.height - pad));
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
  };

  const isIgnoredTarget = (target) =>
    Boolean(target?.closest?.('.ofm-marker, .ofm-relay-badge, .ofm-tooltip, .maplibregl-popup, .maplibregl-ctrl, #ofm-relay-panel, #ofm-map-context-menu'));

  const onMouseDown = (e) => {
    if (e.button === 2) {
      rightDownPos = { x: e.clientX, y: e.clientY };
    }
  };

  const onContextMenu = (e) => {
    if (isIgnoredTarget(e.target) || State.selection?.active) return;
    // Rechtsklick-Ziehen dreht/kippt die 3D-Karte in MapLibre → Menü nur bei echtem Klick ohne Drag öffnen
    if (rightDownPos && Math.hypot(e.clientX - rightDownPos.x, e.clientY - rightDownPos.y) > 6) {
      rightDownPos = null;
      return;
    }
    rightDownPos = null;
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const point = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    const lngLat = glMap.unproject([point.x, point.y]);
    if (!lngLat || !Number.isFinite(lngLat.lat) || !Number.isFinite(lngLat.lng)) return;
    openMenu({ clientX: e.clientX, clientY: e.clientY, point, lat: lngLat.lat, lon: lngLat.lng });
  };

  const cancelLongPress = () => {
    if (longPressTimer) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
    touchStartPos = null;
  };

  const onTouchStart = (e) => {
    cancelLongPress();
    if (e.touches.length !== 1 || isIgnoredTarget(e.target) || State.selection?.active) return;
    const touch = e.touches[0];
    touchStartPos = { x: touch.clientX, y: touch.clientY };
    longPressTimer = setTimeout(() => {
      if (!touchStartPos) return;
      const { x: clientX, y: clientY } = touchStartPos;
      cancelLongPress();
      const rect = canvas.getBoundingClientRect();
      const point = { x: clientX - rect.left, y: clientY - rect.top };
      const lngLat = glMap.unproject([point.x, point.y]);
      if (!lngLat || !Number.isFinite(lngLat.lat) || !Number.isFinite(lngLat.lng)) return;
      openMenu({ clientX, clientY, point, lat: lngLat.lat, lon: lngLat.lng });
    }, 550);
  };

  const onTouchMove = (e) => {
    if (!touchStartPos || e.touches.length !== 1) {
      cancelLongPress();
      return;
    }
    const touch = e.touches[0];
    if (Math.hypot(touch.clientX - touchStartPos.x, touch.clientY - touchStartPos.y) > 10) {
      cancelLongPress();
    }
  };

  const onDocPointerDown = (e) => {
    if (menuEl && !menuEl.contains(e.target)) closeMenu();
  };
  const onDocKeyDown = (e) => {
    if (e.key === 'Escape') closeMenu();
  };

  canvas.addEventListener('mousedown', onMouseDown);
  canvas.addEventListener('contextmenu', onContextMenu);
  canvas.addEventListener('touchstart', onTouchStart, { passive: true });
  canvas.addEventListener('touchmove', onTouchMove, { passive: true });
  canvas.addEventListener('touchend', cancelLongPress, { passive: true });
  canvas.addEventListener('touchcancel', cancelLongPress, { passive: true });
  document.addEventListener('pointerdown', onDocPointerDown, true);
  document.addEventListener('keydown', onDocKeyDown);
  mapAdapter.on('movestart zoomstart', closeMenu);

  return () => {
    closeMenu();
    cancelLongPress();
    canvas.removeEventListener('mousedown', onMouseDown);
    canvas.removeEventListener('contextmenu', onContextMenu);
    canvas.removeEventListener('touchstart', onTouchStart);
    canvas.removeEventListener('touchmove', onTouchMove);
    canvas.removeEventListener('touchend', cancelLongPress);
    canvas.removeEventListener('touchcancel', cancelLongPress);
    document.removeEventListener('pointerdown', onDocPointerDown, true);
    document.removeEventListener('keydown', onDocKeyDown);
    mapAdapter.off('movestart zoomstart', closeMenu);
  };
}
