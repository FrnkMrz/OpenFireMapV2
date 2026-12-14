/**
 * ==========================================================================================
 * DATEI: map-engine.js
 * ZWECK: Native MapLibre-GL-Fassade für die Hauptkarte.
 *
 * Kapselt:
 * - WebGL-Verfügbarkeitsprüfung (`hasWebGLSupport`)
 * - Einheitliche App-Zoom-Skala (`glZoom = appZoom - 1`, 256-px-Skala für Permalinks, Pipeline, UI)
 * - Koordinaten-Konvention (`[lat, lon]` / `{ lat, lng }` ↔ MapLibre `[lon, lat]`)
 * - Zentrale Wiederherstellung aller GeoJSON-Overlays nach `map.setStyle()` (`registerStyleRestorer`)
 * - Multi-Event-Handling (`on('moveend zoomend', fn)`) und `prefers-reduced-motion`
 * ==========================================================================================
 */

import { maplibregl, ensureProtocol, TERRAIN_SOURCE_ID, HILLSHADE_LAYER_ID, TERRAIN_DEM_URL } from './basemap-ofm.js';
import { createGeoBounds, normalizeBounds } from './geo-bounds.js';

/** Rechnet App-Zoom (256-px-Skala) in MapLibre-Zoom (512-px-Skala) um. */
export function toGlZoom(appZoom) {
  return Math.max(0, Number(appZoom) - 1);
}

/** Rechnet MapLibre-Zoom (512-px-Skala) in App-Zoom (256-px-Skala) um. */
export function toAppZoom(glZoom) {
  return Number(glZoom) + 1;
}

/** Prüft vor dem Anlegen der MapLibre-Instanz, ob der Browser einen WebGL-Kontext erzeugen kann. */
export function hasWebGLSupport() {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false }) ||
      canvas.getContext('webgl', { failIfMajorPerformanceCaveat: false }) ||
      canvas.getContext('experimental-webgl');
    return Boolean(gl);
  } catch {
    return false;
  }
}

/** Erzeugt ein geschlossenes GeoJSON-Polygon für einen geodätischen Kreis um `(lat, lon)`. */
export function createCirclePolygon(lat, lon, radiusMeters, steps = 64) {
  const coords = [];
  const latRad = (lat * Math.PI) / 180;
  const mPerDegLat = 111320;
  const mPerDegLon = 111320 * Math.cos(latRad);
  for (let i = 0; i <= steps; i++) {
    const angle = (i / steps) * 2 * Math.PI;
    const dLat = (radiusMeters * Math.cos(angle)) / mPerDegLat;
    const dLon = (radiusMeters * Math.sin(angle)) / mPerDegLon;
    coords.push([lon + dLon, lat + dLat]);
  }
  return {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'Polygon',
      coordinates: [coords],
    },
  };
}

/** Normalisiert `[lat, lon]`, `{ lat, lng }` oder `{ lat, lon }` zu `[lon, lat]` für MapLibre. */
export function toLngLat(point) {
  if (Array.isArray(point) && point.length >= 2) {
    return [Number(point[1]), Number(point[0])];
  }
  if (point && typeof point === 'object') {
    return [Number(point.lng ?? point.lon), Number(point.lat)];
  }
  return [0, 0];
}

/**
 * Erzeugt die native MapLibre-GL-Karte mit schlanker App-Fassade.
 *
 * @param {string|HTMLElement} container
 * @param {{
 *   center: [number, number],
 *   zoom: number,
 *   style: object,
 *   prefersReducedMotion?: () => boolean,
 *   maxPitch?: number,
 *   onContextLost?: () => void
 * }} options
 */
export function createMapEngine(container, options) {
  ensureProtocol();
  const isReducedMotion = options.prefersReducedMotion || (() => false);

  const glMap = new maplibregl.Map({
    container,
    style: options.style,
    center: toLngLat(options.center),
    zoom: toGlZoom(options.zoom),
    maxPitch: options.maxPitch ?? 0,
    pitch: 0,
    bearing: 0,
    attributionControl: false,
    // Bei reduzierter Bewegung keine Trägheit / Fade-Animationen
    fadeDuration: isReducedMotion() ? 0 : 150,
  });

  // Kompakte, barrierefreie Quellenangabe unten rechts (Kontrast via src/input.css)
  glMap.addControl(new maplibregl.AttributionControl({ compact: false }), 'bottom-right');

  // Barrierefreie Tastaturbedienung direkt auf #map (statt doppeltem Tab-Stopp auf dem inneren Canvas).
  // Respektiert `prefers-reduced-motion` (sofortiger Sprung ohne Animation).
  const containerEl = glMap.getContainer();
  if (containerEl) {
    if (!containerEl.hasAttribute('tabindex')) containerEl.setAttribute('tabindex', '0');
    glMap.keyboard.disable();
    const canvasEl = glMap.getCanvas();
    if (canvasEl) canvasEl.setAttribute('tabindex', '-1');
    const PAN_STEP_PX = 80;
    containerEl.addEventListener('keydown', (e) => {
      // Nur wenn die Karte selbst fokussiert ist (nicht bei Fokus auf einem Marker oder Kind-Button)
      if (e.target !== containerEl && e.target !== canvasEl) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const duration = isReducedMotion() ? 0 : 200;
      if (e.key === 'ArrowUp') { e.preventDefault(); glMap.panBy([0, -PAN_STEP_PX], { duration }); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); glMap.panBy([0, PAN_STEP_PX], { duration }); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); glMap.panBy([-PAN_STEP_PX, 0], { duration }); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); glMap.panBy([PAN_STEP_PX, 0], { duration }); }
      else if (e.key === '+' || e.key === '=') { e.preventDefault(); glMap.easeTo({ zoom: glMap.getZoom() + 1, duration }); }
      else if (e.key === '-' || e.key === '_') { e.preventDefault(); glMap.easeTo({ zoom: glMap.getZoom() - 1, duration }); }
    });
  }

  // Kontextverlust abfangen (z. B. GPU-Reset oder Tab-Hintergrund auf Mobilgeräten)
  const canvas = glMap.getCanvas();
  if (canvas && typeof options.onContextLost === 'function') {
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      options.onContextLost();
    });
  }

  // Zentrale Registry für GeoJSON-Overlays, die nach jedem `setStyle()` wiederhergestellt werden
  const styleRestorers = new Map();
  let styleReady = false;

  const runStyleRestorers = () => {
    styleReady = true;
    for (const fn of styleRestorers.values()) {
      try {
        fn(glMap);
      } catch (err) {
        console.warn('[MapEngine] Fehler beim Wiederherstellen eines Overlays:', err);
      }
    }
  };

  glMap.on('load', runStyleRestorers);
  glMap.on('style.load', () => {
    // Bei setStyle() feuert style.load erneut; beim Erststart sorgt isStyleLoaded/load dafür, dass alle Overlays stehen
    runStyleRestorers();
  });

  // Event-Wrapper-Map, damit `off()` dieselbe Wrapper-Funktion abmelden kann
  const listenerWrappers = new WeakMap();

  function wrapEventHandler(eventName, fn) {
    if (eventName !== 'click' && eventName !== 'mousedown' && eventName !== 'mousemove' && eventName !== 'mouseup') {
      return fn;
    }
    let byEvent = listenerWrappers.get(fn);
    if (!byEvent) {
      byEvent = new Map();
      listenerWrappers.set(fn, byEvent);
    }
    if (!byEvent.has(eventName)) {
      byEvent.set(eventName, (e) => {
        // Einheitliches `e.latlng` bereitstellen (zusätzlich zu MapLibres `e.lngLat`)
        if (e && e.lngLat && !e.latlng) {
          e.latlng = { lat: e.lngLat.lat, lng: e.lngLat.lng };
        }
        fn(e);
      });
    }
    return byEvent.get(eventName);
  }

  // Tastaturbedienung der Karte: MapLibre's KeyboardHandler dreht/kippt standardmäßig auch mit Shift;
  // bei reduzierter Bewegung soll Pfeiltasten-Panning sofort ohne Animation erfolgen.
  const facade = {
    /** Gibt die zugrundeliegende native `maplibregl.Map`-Instanz zurück. */
    getNativeMap: () => glMap,

    /** Prüft, ob der aktuelle MapLibre-Style geladen und für addSource/addLayer bereit ist (unabhängig von laufenden Kachel-Downloads). */
    isStyleReady: () => styleReady,

    getContainer: () => glMap.getContainer(),

    getCenter: () => {
      const c = glMap.getCenter();
      return { lat: c.lat, lng: c.lng };
    },

    getZoom: () => toAppZoom(glMap.getZoom()),

    getBounds: () => {
      const raw = normalizeBounds(glMap.getBounds());
      // Bei stark gekippter 3D-Kamera reicht glMap.getBounds() bis zum Horizont (z. B. 50 km).
      // Für Datenabrufe (Pipeline/Overpass) begrenzen wir die BBox auf die äquivalente 2D-Größe um das Zentrum.
      if (!raw || glMap.getPitch() <= 15) return raw;
      const c = glMap.getCenter();
      const rect = glMap.getContainer()?.getBoundingClientRect?.();
      const widthPx = rect?.width || 1024;
      const heightPx = rect?.height || 768;
      const appZoom = toAppZoom(glMap.getZoom());
      const metersPerPx = (156543.03392 * Math.cos((c.lat * Math.PI) / 180)) / (2 ** appZoom);
      // 1,2× Puffer um das äquivalente 2D-Fenster
      const halfH = ((heightPx * metersPerPx) / 2) * 1.2 / 111320;
      const halfW = ((widthPx * metersPerPx) / 2) * 1.2 / (111320 * Math.max(0.1, Math.cos((c.lat * Math.PI) / 180)));
      return createGeoBounds(
        Math.max(raw.getSouth(), c.lat - halfH),
        Math.max(raw.getWest(), c.lng - halfW),
        Math.min(raw.getNorth(), c.lat + halfH),
        Math.min(raw.getEast(), c.lng + halfW)
      );
    },

    getPitch: () => glMap.getPitch(),

    getBearing: () => glMap.getBearing(),

    setCamera({ pitch, bearing, animate = true } = {}) {
      const opts = {};
      if (Number.isFinite(pitch)) opts.pitch = pitch;
      if (Number.isFinite(bearing)) opts.bearing = bearing;
      if (!animate || isReducedMotion()) {
        glMap.jumpTo(opts);
      } else {
        glMap.easeTo({ ...opts, duration: 350 });
      }
      return facade;
    },

    resetNorthPitch({ animate = true } = {}) {
      return facade.setCamera({ pitch: 0, bearing: 0, animate });
    },

    /**
     * Aktiviert oder deaktiviert echtes 3D-Gelände (Mapzen Terrarium DEM) sowie optionales Hillshade.
     * Lädt Terrarium-Kacheln erst, wenn `exaggeration > 0` gesetzt wird.
     */
    applyTerrain({ exaggeration = 0, hillshade = false, night = false } = {}) {
      const ex = Number(exaggeration) || 0;
      if (!styleReady) return;

      if (ex <= 0) {
        if (glMap.getTerrain()) glMap.setTerrain(null);
        if (glMap.getLayer(HILLSHADE_LAYER_ID)) {
          try { glMap.removeLayer(HILLSHADE_LAYER_ID); } catch { /* ignore */ }
        }
        return;
      }

      if (!glMap.getSource(TERRAIN_SOURCE_ID)) {
        glMap.addSource(TERRAIN_SOURCE_ID, {
          type: 'raster-dem',
          tiles: [TERRAIN_DEM_URL],
          tileSize: 256,
          encoding: 'terrarium',
          maxzoom: 15,
          attribution: 'DEM © Mapzen / AWS Open Data',
        });
      }

      if (hillshade && !glMap.getLayer(HILLSHADE_LAYER_ID)) {
        // Unterhalb von Straßen/Gebäuden/Labels einfügen, falls die Ebene `buildings` existiert
        const beforeId = glMap.getLayer('buildings') ? 'buildings' : undefined;
        try {
          glMap.addLayer({
            id: HILLSHADE_LAYER_ID,
            type: 'hillshade',
            source: TERRAIN_SOURCE_ID,
            paint: {
              'hillshade-exaggeration': night ? 0.25 : 0.35,
              'hillshade-shadow-color': night ? '#000000' : '#334155',
              'hillshade-highlight-color': night ? '#334155' : '#ffffff',
            },
          }, beforeId);
        } catch {
          // Hillshade optional
        }
      } else if (!hillshade && glMap.getLayer(HILLSHADE_LAYER_ID)) {
        try { glMap.removeLayer(HILLSHADE_LAYER_ID); } catch { /* ignore */ }
      }

      glMap.setTerrain({ source: TERRAIN_SOURCE_ID, exaggeration: ex });
    },

    createBounds: (south, west, north, east) => createGeoBounds(south, west, north, east),

    setView(latlng, appZoom, opts = {}) {
      const targetZoom = Number.isFinite(appZoom) ? toGlZoom(appZoom) : glMap.getZoom();
      const center = toLngLat(latlng);
      if (opts.animate === false || isReducedMotion()) {
        glMap.jumpTo({ center, zoom: targetZoom });
      } else {
        glMap.easeTo({ center, zoom: targetZoom, duration: opts.duration ?? 300 });
      }
      return facade;
    },

    flyTo(latlng, appZoom, opts = {}) {
      const targetZoom = Number.isFinite(appZoom) ? toGlZoom(appZoom) : glMap.getZoom();
      const center = toLngLat(latlng);
      if (opts.animate === false || isReducedMotion()) {
        glMap.jumpTo({ center, zoom: targetZoom });
      } else {
        glMap.flyTo({ center, zoom: targetZoom, speed: 1.4 });
      }
      return facade;
    },

    setZoom(appZoom, opts = {}) {
      const targetZoom = toGlZoom(appZoom);
      if (opts.animate === false || isReducedMotion()) {
        glMap.jumpTo({ zoom: targetZoom });
      } else {
        glMap.easeTo({ zoom: targetZoom, duration: opts.duration ?? 250 });
      }
      return facade;
    },

    panTo(latlng, opts = {}) {
      const center = toLngLat(latlng);
      if (opts.animate === false || isReducedMotion()) {
        glMap.jumpTo({ center });
      } else {
        glMap.panTo(center, { duration: opts.duration ?? 300 });
      }
      return facade;
    },

    panBy(offset, opts = {}) {
      const duration = opts.animate === false || isReducedMotion() ? 0 : (opts.duration ?? 250);
      glMap.panBy(offset, { duration });
      return facade;
    },

    fitBounds(bounds, opts = {}) {
      const nb = normalizeBounds(bounds);
      if (!nb) return facade;
      const padding = Array.isArray(opts.padding)
        ? { top: opts.padding[0], bottom: opts.padding[0], left: opts.padding[1], right: opts.padding[1] }
        : (opts.padding ?? 40);
      glMap.fitBounds(
        [[nb.west, nb.south], [nb.east, nb.north]],
        {
          padding,
          maxZoom: Number.isFinite(opts.maxZoom) ? toGlZoom(opts.maxZoom) : undefined,
          duration: opts.animate === false || isReducedMotion() ? 0 : (opts.duration ?? 350),
        }
      );
      return facade;
    },

    /**
     * Verschiebt die Karte minimal, damit `latlng` innerhalb des sichtbaren Bereichs
     * (abzüglich `paddingTopLeft` / `paddingBottomRight`) liegt.
     */
    panInside(latlng, { paddingTopLeft = [20, 20], paddingBottomRight = [20, 20] } = {}) {
      const pt = glMap.project(toLngLat(latlng));
      const rect = glMap.getContainer().getBoundingClientRect();
      const [padL, padT] = paddingTopLeft;
      const [padR, padB] = paddingBottomRight;
      let dx = 0;
      let dy = 0;
      if (pt.x < padL) dx = pt.x - padL;
      else if (pt.x > rect.width - padR) dx = pt.x - (rect.width - padR);
      if (pt.y < padT) dy = pt.y - padT;
      else if (pt.y > rect.height - padB) dy = pt.y - (rect.height - padB);
      if (dx !== 0 || dy !== 0) {
        facade.panBy([dx, dy]);
      }
      return facade;
    },

    /** Sperrt oder entsperrt das Ziehen der Karte (z. B. während Export-Rechteck-Auswahl). */
    dragging: {
      enable: () => glMap.dragPan.enable(),
      disable: () => glMap.dragPan.disable(),
      enabled: () => glMap.dragPan.isEnabled(),
    },

    /** Registriert Event-Listener (unterstützt auch Leerzeichen-getrennte Event-Namen wie `'moveend zoomend'`). */
    on(eventSpec, fn) {
      for (const name of String(eventSpec).trim().split(/\s+/)) {
        if (!name) continue;
        glMap.on(name, wrapEventHandler(name, fn));
      }
      return facade;
    },

    off(eventSpec, fn) {
      for (const name of String(eventSpec).trim().split(/\s+/)) {
        if (!name) continue;
        glMap.off(name, wrapEventHandler(name, fn));
      }
      return facade;
    },

    fire(eventName, data) {
      glMap.fire(eventName, data);
      return facade;
    },

    /** Wechselt den MapLibre-Style; registrierte Overlays werden über `style.load` automatisch wiederhergestellt. */
    setStyle(nextStyle) {
      styleReady = false;
      glMap.setStyle(nextStyle, { diff: false });
      return facade;
    },

    /** Meldet eine Funktion an, die nach jedem `style.load` (und sofort, falls Style schon geladen) aufgerufen wird. */
    registerStyleRestorer(id, fn) {
      styleRestorers.set(id, fn);
      if (styleReady && glMap.isStyleLoaded()) {
        try {
          fn(glMap);
        } catch (err) {
          console.warn(`[MapEngine] Sofort-Aufruf Restorer "${id}" fehlgeschlagen:`, err);
        }
      }
    },

    unregisterStyleRestorer(id) {
      styleRestorers.delete(id);
    },

    /** Erzeugt einen nativen `maplibregl.Marker` und hängt `.getLatLng()` für einheitlichen Zugriff an. */
    addMarker(lat, lon, opts = {}) {
      const marker = new maplibregl.Marker(opts).setLngLat([lon, lat]).addTo(glMap);
      marker.getLatLng = () => {
        const ll = marker.getLngLat();
        return { lat: ll.lat, lng: ll.lng };
      };
      return marker;
    },

    /** Erzeugt ein natives `maplibregl.Popup`. */
    createPopup(opts = {}) {
      return new maplibregl.Popup(opts);
    },

    remove() {
      styleRestorers.clear();
      glMap.remove();
    },
  };

  return facade;
}
