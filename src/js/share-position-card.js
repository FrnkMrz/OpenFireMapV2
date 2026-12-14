/**
 * ==========================================================================================
 * DATEI: share-position-card.js
 * ZWECK: Deterministischer Generator für eine kompakte Positions-Kartenkarte (PNG + Geo-Link)
 *        zum direkten Teilen über Web Share API (z. B. WhatsApp) oder Download.
 * ==========================================================================================
 * - 100 % lokal im Browser (kein Upload, keine neuen externen Hosts).
 * - Nutzt die aktive Rasterebene bzw. bei Vektorebenen die CARTO-Vektorkarte (eigene Karte: Voyager, nachts Dark
 *   Matter) mit CARTO-Logo; scheitert sie, deren Rasterkacheln. Dazu die echte Quellenangabe
 *   (`Config.layers[*].textAttr`) + OpenStreetMap.
 * - Rendert das PNG VOR dem Teilen-Klick, sodass `navigator.share({ files, text, url })`
 *   mit frischer User-Activation läuft (kein NotAllowedError nach langsamem Kachel-Laden),
 *   und bietet bei Ablehnung / fehlender Web Share API einen Download- + Clipboard-Fallback.
 */

import { Config } from './config.js';
import { selectableLayerKey } from './default-layer.js';
import { findObjects } from './assistant/find-objects.js';
import { loadCartoLogoImage, drawCartoLogo } from './carto-logo.js';

const CARD_WIDTH = 1200;
const CARD_HEIGHT = 800;
const MAP_HEIGHT = 630;
const DEFAULT_SHARE_ZOOM = 17;
// Höchstdauer für die CARTO-Vektorkarte der Karte; danach die Rasterkacheln (das Bild soll vor dem Teilen fertig sein)
const VECTOR_TIMEOUT_MS = 10000;

/**
 * Wählt die Kartenquelle für das Bild: `vector` (CARTO-Vektorkarte, sonst null) und die CORS-fähige Raster-Kachelquelle
 * (bei Vektorkarten deren Raster-Zwilling als Rückfall) samt Quellenangabe. Die eigene Karte (`ofm`, `ofm_night`)
 * wird als CARTO Voyager bzw. Dark Matter gezeichnet.
 */
export function resolveShareTileLayer(layerKey) {
  const key = selectableLayerKey(layerKey) ?? 'voyager';
  const cfg = Config.layers[key];
  if (!cfg.vector && typeof cfg.url === 'string') {
    return {
      key,
      urlTemplate: cfg.url,
      subdomains: Array.isArray(cfg.subdomains) && cfg.subdomains.length ? cfg.subdomains : ['a', 'b', 'c'],
      attribution: cfg.textAttr || 'OpenStreetMap',
      vector: null
    };
  }
  const cartoKey = cfg.vector === 'carto' ? key : cfg.night ? 'dark' : 'voyager';
  const carto = Config.layers[cartoKey];
  const fallbackKey = carto.exportLayer;
  const fallback = Config.layers[fallbackKey] || Config.layers.osm;
  return {
    key: fallbackKey,
    urlTemplate: fallback.url,
    subdomains: Array.isArray(fallback.subdomains) && fallback.subdomains.length ? fallback.subdomains : ['a', 'b', 'c'],
    attribution: fallback.textAttr || 'CARTO / OpenStreetMap',
    vector: { key: cartoKey, styleUrl: carto.styleUrl }
  };
}

/**
 * Erzeugt den deterministischen Teilen-Text, Permalink und Dateinamen für eine Position.
 *
 * @param {object} input
 * @param {number} input.lat
 * @param {number} input.lon
 * @param {number} [input.zoom=17]
 * @param {string} [input.layerKey='ofm']
 * @param {'user_location'|'map_center'} [input.source='user_location']
 * @param {Array<object>} [input.elements=[]] - Geladene OSM-Objekte für den Hinweis „Nächster Hydrant“
 * @param {string} [input.origin='https://openfiremap.org']
 */
export function buildSharePositionPayload({
  lat,
  lon,
  zoom = DEFAULT_SHARE_ZOOM,
  layerKey = 'ofm',
  source = 'user_location',
  elements = [],
  origin = 'https://openfiremap.org'
}) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    throw new Error('Ungültige Koordinaten für Position teilen.');
  }
  const z = Math.max(12, Math.min(19, Math.round(Number.isFinite(zoom) ? zoom : DEFAULT_SHARE_ZOOM)));
  const safeLayer = typeof layerKey === 'string' && Object.hasOwn(Config.layers, layerKey) ? layerKey : Config.defaultLayer;
  const latStr = lat.toFixed(5);
  const lonStr = lon.toFixed(5);
  const baseOrigin = String(origin || 'https://openfiremap.org').replace(/\/+$/, '');
  const permalink = `${baseOrigin}/#${z}/${latStr}/${lonStr}/${safeLayer}`;
  const geoUri = `geo:${latStr},${lonStr}`;

  const nearbyWater = findObjects({
    elements,
    types: ['water_source'],
    anchor: { lat, lon },
    maxRadiusM: 500,
    limit: 12
  });
  const nearest = nearbyWater.matches[0] || null;

  const heading = source === 'user_location' ? 'Mein Standort (OpenFireMap)' : 'Position auf OpenFireMap';
  const lines = [`${heading}: ${latStr}, ${lonStr}`];
  if (nearest && nearest.distanceM != null) {
    lines.push(`Nächste Wasserstelle: ${nearest.label} (${nearest.distanceM} m ${nearest.compassDe})`);
  }
  lines.push(permalink);

  const fileName = `openfiremap-position-${latStr}-${lonStr}.png`;
  return {
    lat,
    lon,
    zoom: z,
    layerKey: safeLayer,
    source,
    title: heading,
    coordsLabel: `${latStr}° N, ${lonStr}° E`,
    permalink,
    geoUri,
    shareText: lines.join('\n'),
    fileName,
    nearestWater: nearest,
    nearbyWater: nearbyWater.matches
  };
}

function lonToWorldX(lon, zoom) {
  return ((lon + 180) / 360) * 256 * Math.pow(2, zoom);
}

function latToWorldY(lat, zoom) {
  const rad = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 256 * Math.pow(2, zoom);
}

function loadTileImage(url, timeoutMs = 4500) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    img.onload = () => finish(img);
    img.onerror = () => finish(null);
    img.src = url;
  });
}

function formatTileUrl(template, { x, y, z, subdomains }) {
  const sub = subdomains[Math.abs(x + y) % subdomains.length] || 'a';
  return template
    .replace('{s}', sub)
    .replace('{z}', String(z))
    .replace('{x}', String(x))
    .replace('{y}', String(y))
    .replace('{r}', '');
}

/**
 * Rendert ein kompaktes 1200×800 PNG-Kartenbild rund um die Position inkl. 100-m-Kreis,
 * geladenen nahen Wasserstellen, Koordinaten, Permalink und Quellenangabe.
 */
export async function renderPositionCardPngBlob(payload, { width = CARD_WIDTH, height = CARD_HEIGHT } = {}) {
  const mapH = Math.round(height * (MAP_HEIGHT / CARD_HEIGHT));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D Kontext nicht verfügbar.');

  // Hintergrund (Fallback, falls Kacheln nicht laden)
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(0, 0, width, mapH);

  const tileLayer = resolveShareTileLayer(payload.layerKey);
  const z = payload.zoom;
  const centerX = lonToWorldX(payload.lon, z);
  const centerY = latToWorldY(payload.lat, z);
  const topLeftX = centerX - width / 2;
  const topLeftY = centerY - mapH / 2;

  // CARTO-Vektorkarte (ganzer Kartenbereich in einem Block); scheitert sie, die Rasterkacheln wie bisher
  let vectorDrawn = false;
  if (tileLayer.vector) {
    try {
      const mod = await import('./basemap-carto.js');
      await mod.renderCartoToCanvas(ctx, {
        styleUrl: tileLayer.vector.styleUrl, startTileX: topLeftX / 256, startTileY: topLeftY / 256, zoom: z,
        width, height: mapH, left: 0, top: 0, pixelRatio: 1, timeoutMs: VECTOR_TIMEOUT_MS,
        lang: globalThis.document?.documentElement?.lang
      });
      vectorDrawn = true;
    } catch (err) {
      console.warn('[share] CARTO-Vektorkarte nicht gezeichnet, nutze Rasterkacheln:', err);
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(0, 0, width, mapH);
    }
  }

  const minTileX = Math.floor(topLeftX / 256);
  const maxTileX = Math.floor((topLeftX + width) / 256);
  const minTileY = Math.floor(topLeftY / 256);
  const maxTileY = Math.floor((topLeftY + mapH) / 256);
  const maxIndex = Math.pow(2, z);

  const tileJobs = [];
  for (let tx = minTileX; tx <= maxTileX && !vectorDrawn; tx++) {
    for (let ty = minTileY; ty <= maxTileY; ty++) {
      if (ty < 0 || ty >= maxIndex) continue;
      const wrappedX = ((tx % maxIndex) + maxIndex) % maxIndex;
      const url = formatTileUrl(tileLayer.urlTemplate, {
        x: wrappedX,
        y: ty,
        z,
        subdomains: tileLayer.subdomains
      });
      tileJobs.push({
        dx: Math.round(tx * 256 - topLeftX),
        dy: Math.round(ty * 256 - topLeftY),
        promise: loadTileImage(url)
      });
    }
  }

  const loaded = await Promise.all(tileJobs.map(async (j) => ({ ...j, img: await j.promise })));
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, mapH);
  ctx.clip();

  for (const tile of loaded) {
    if (tile.img) {
      try {
        ctx.drawImage(tile.img, tile.dx, tile.dy, 256, 256);
      } catch {
        // Sicherheits-Fallback bei CORS-Problem
      }
    }
  }

  // 100-m-Orientierungskreis um den Standort
  const metersPerPixel = (156543.03392 * Math.cos((payload.lat * Math.PI) / 180)) / Math.pow(2, z);
  const radius100Px = 100 / Math.max(0.01, metersPerPixel);
  const cx = width / 2;
  const cy = mapH / 2;

  ctx.beginPath();
  ctx.arc(cx, cy, radius100Px, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(37, 99, 235, 0.08)';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.setLineDash([8, 6]);
  ctx.strokeStyle = 'rgba(37, 99, 235, 0.75)';
  ctx.stroke();
  ctx.setLineDash([]);

  // Nahe Wasserentnahmestellen aus den geladenen OSM-Daten einzeichnen
  for (const obj of payload.nearbyWater || []) {
    const ox = lonToWorldX(obj.lon, z) - topLeftX;
    const oy = latToWorldY(obj.lat, z) - topLeftY;
    if (ox < -20 || ox > width + 20 || oy < -20 || oy > mapH + 20) continue;

    ctx.beginPath();
    ctx.arc(ox, oy, 11, 0, Math.PI * 2);
    ctx.fillStyle = obj.category === 'fire_hydrant' ? '#dc2626' : '#0284c7';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    const shortTag =
      obj.category === 'fire_hydrant'
        ? obj.diameterMm
          ? `H${obj.diameterMm}`
          : 'H'
        : obj.category === 'suction_point'
          ? 'S'
          : 'W';
    ctx.font = 'bold 11px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.strokeText(shortTag, ox + 14, oy + 4);
    ctx.fillText(shortTag, ox + 14, oy + 4);
  }

  // Standort-Pin in der Mitte
  ctx.beginPath();
  ctx.arc(cx, cy, 16, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(37, 99, 235, 0.25)';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, 9, 0, Math.PI * 2);
  ctx.fillStyle = '#2563eb';
  ctx.fill();
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  // CARTO-Logo bei gezeichneter Vektorkarte (Bedingung des CARTO Vector Grant)
  if (vectorDrawn) drawCartoLogo(ctx, await loadCartoLogoImage(), { x: width - 12, bottom: mapH - 12, height: 22, align: 'right' });
  ctx.restore();

  // Fußzeile mit Koordinaten, nächster Wasserstelle, Link & Attribution
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, mapH, width, height - mapH);

  const padX = 28;
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 26px system-ui, -apple-system, sans-serif';
  ctx.fillText(`${payload.title} · ${payload.coordsLabel}`, padX, mapH + 46);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '19px system-ui, -apple-system, sans-serif';
  const waterLine = payload.nearestWater
    ? `Nächste Wasserstelle: ${payload.nearestWater.label} (${payload.nearestWater.distanceM} m ${payload.nearestWater.compassDe}) · 100-m-Kreis`
    : '100-m-Orientierungskreis · Feuerwehr-Daten: OpenStreetMap';
  ctx.fillText(waterLine, padX, mapH + 84);

  ctx.fillStyle = '#93c5fd';
  ctx.font = '17px system-ui, -apple-system, sans-serif';
  ctx.fillText(payload.permalink, padX, mapH + 118);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '13px system-ui, -apple-system, sans-serif';
  const mapAttribution = vectorDrawn ? Config.layers[tileLayer.vector.key].textAttr : tileLayer.attribution;
  ctx.fillText(`Karte: ${mapAttribution} · Fachdaten: OpenStreetMap-Mitwirkende (ODbL)`, padX, mapH + 148);

  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG konnte nicht erzeugt werden.'))), 'image/png');
  });
  return { blob, tileAttribution: mapAttribution, vectorDrawn };
}

/**
 * Teilt das bereits gerenderte PNG + Link über Web Share API (synchron aus Nutzer-Klick!),
 * fällt bei Ablehnung / fehlendem File-Share sauber auf PNG-Download + Link-Kopieren zurück.
 */
export async function shareOrDownloadPositionCard({ blob, payload }) {
  const file = typeof File === 'function' ? new File([blob], payload.fileName, { type: 'image/png' }) : null;

  if (file && navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
    try {
      await navigator.share({
        title: payload.title,
        text: payload.shareText,
        url: payload.permalink,
        files: [file]
      });
      return { method: 'web_share' };
    } catch (err) {
      if (err?.name === 'AbortError') return { method: 'cancelled' };
      // NotAllowedError oder andere Fehler -> sauberer Download-Fallback
    }
  }

  // Fallback: PNG herunterladen + Link in die Zwischenablage kopieren
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = payload.fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);

  let copied = false;
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(payload.shareText);
      copied = true;
    } catch {
      // ignorieren
    }
  }
  return { method: 'download', copied };
}
