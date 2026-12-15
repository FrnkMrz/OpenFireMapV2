/**
 * Technisches DIN-A4-Datenblatt (Feuerwehr-Stil) für berechnete Schlauchleitungen.
 *
 * Wird sowohl für den PNG-Export (WhatsApp / Teilen / Download) als auch für den
 * DIN-A4-/PDF-Ausdruck (`window.print()`) genutzt, damit die OpenFireMap-Vektorkarte
 * im Ausdruck zuverlässig und scharf mitgedruckt wird.
 *
 * Format: 2480 × 3508 px (DIN A4 Hochformat @ 300 DPI), gezeichnet in Einheiten von 1240 × 1754.
 */

import { ELEVATION_TEXT_ATTRIBUTION } from '../src/js/config.js';
import { computeDistanceTicks } from '../src/js/water-supply/distance-ticks.js';
import { computeP1CalloutPosition, measureMetersPerPx, pickScaleBar } from './export-legend.js';

const A4_W = 1240;
const A4_H = 1754;
/** Pixel je Zeicheneinheit: 2 = 300 dpi, sonst verschwimmen feine Linien (Gebäude) im Druck. */
const SHEET_SCALE = 2;
const TILE_SIZE = 256;
const BAYERN_ATTRIBUTION = '© Bayerische Vermessungsverwaltung (OpenData)';
const BAYERN_TILE_URL = 'https://wmtsod1.bayernwolke.de/wmts/by_webkarte/smerc/{z}/{x}/{y}';

/** Quellenangabe der Höhendaten (Mapzen Terrain Tiles) ohne das Präfix „Relief:“ der Karte. */
export function elevationCredit() {
  return ELEVATION_TEXT_ATTRIBUTION.replace(/^Relief:\s*/, '');
}

function lonToWorldX(lon, zoom) {
  return ((lon + 180) / 360) * 2 ** zoom * TILE_SIZE;
}

function latToWorldY(lat, zoom) {
  const rad = (Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** zoom * TILE_SIZE;
}

function chooseZoom(points, boxW, boxH, maxZoom = 16, step = 1) {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const p of points) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lon < minLon) minLon = p.lon;
    if (p.lon > maxLon) maxLon = p.lon;
  }
  const padW = boxW * 0.82;
  const padH = boxH * 0.82;
  for (let z = maxZoom; z >= 10; z -= step) {
    const dx = Math.abs(lonToWorldX(maxLon, z) - lonToWorldX(minLon, z));
    const dy = Math.abs(latToWorldY(minLat, z) - latToWorldY(maxLat, z));
    if (dx <= padW && dy <= padH) {
      return { zoom: z, centerLat: (minLat + maxLat) / 2, centerLon: (minLon + maxLon) / 2 };
    }
  }
  return { zoom: 12, centerLat: (minLat + maxLat) / 2, centerLon: (minLon + maxLon) / 2 };
}

function loadTileImage(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.closePath();
}

/**
 * Zeichnet P1 leicht versetzt neben dem exakten Entnahmepunkt (mit feinem Zielring und Zeigerlinie),
 * damit das Hydranten- oder Saugstellen-Symbol an der Entnahmestelle frei sichtbar bleibt.
 */
function drawP1Callout(ctx, fromPt, nextPt, label, bounds) {
  const pos = computeP1CalloutPosition({ x: fromPt.cx, y: fromPt.cy }, nextPt ? { x: nextPt.cx, y: nextPt.cy } : null, {
    distPx: 28,
    bounds
  });
  ctx.save();
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(fromPt.cx, fromPt.cy);
  ctx.lineTo(pos.x, pos.y);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4.2;
  ctx.stroke();
  ctx.strokeStyle = '#2563eb';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Feiner offener Zielring direkt am Entnahmepunkt (lässt das Symbol in der Mitte frei)
  ctx.beginPath();
  ctx.arc(fromPt.cx, fromPt.cy, 5.5, 0, Math.PI * 2);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.strokeStyle = '#2563eb';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.restore();

  drawBadge(ctx, pos.x, pos.y, label, '#2563eb');
}

function drawBadge(ctx, x, y, text, fill) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, 17, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 13px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 0.5);
  ctx.restore();
}

async function drawMapSection(ctx, plan, x, y, w, h, mapInstance, tileUrlTemplate = BAYERN_TILE_URL, tileAttribution = '', vector = null, cartoLogo = false, liveAttribution = '', printView = null) {
  ctx.save();
  roundRect(ctx, x, y, w, h, 10);
  ctx.fillStyle = '#f3f0ea';
  ctx.fill();
  ctx.clip();

  if (mapInstance && typeof mapInstance.getCanvas === 'function') {
    // Druckkarte (print-map.js) oder, falls sie nicht gezeichnet werden konnte, das Bildschirmbild
    const srcCanvas = printView?.canvas ?? mapInstance.getCanvas();
    const project = printView?.project ?? ((lngLat) => mapInstance.project(lngLat));
    const cssW = srcCanvas.clientWidth || srcCanvas.width;
    const cssH = srcCanvas.clientHeight || srcCanvas.height;
    const dprX = srcCanvas.width / cssW;
    const dprY = srcCanvas.height / cssH;

    // Bounding-Box der gesamten Route inkl. Start/Ziel/Pumpen im Live-Canvas bestimmen,
    // damit auch bei hohen Nord-Süd-Routen kein Endpunkt oder Pumpen-Marker abgeschnitten wird.
    const allPts = [...plan.route.points, ...plan.pumps, plan.to];
    let minPx = Infinity;
    let maxPx = -Infinity;
    let minPy = Infinity;
    let maxPy = -Infinity;
    for (const pt of allPts) {
      const pr = project([pt.lon, pt.lat]);
      if (pr.x < minPx) minPx = pr.x;
      if (pr.x > maxPx) maxPx = pr.x;
      if (pr.y < minPy) minPy = pr.y;
      if (pr.y > maxPy) maxPy = pr.y;
    }

    const pad = printView?.pad ?? 42;
    const reqX1 = Math.max(0, minPx - pad);
    const reqY1 = Math.max(0, minPy - pad);
    const reqX2 = Math.min(cssW, maxPx + pad);
    const reqY2 = Math.min(cssH, maxPy + pad);
    const reqW = Math.max(1, reqX2 - reqX1);
    const reqH = Math.max(1, reqY2 - reqY1);

    const targetRatio = w / h;
    let cropW = reqW;
    let cropH = reqH;
    if (cropW / cropH < targetRatio) cropW = cropH * targetRatio;
    else cropH = cropW / targetRatio;

    let offsetCssX;
    let offsetCssY;
    let drawX = x;
    let drawY = y;
    let drawW = w;
    let drawH = h;

    if (printView?.full) {
      // Druckkarte in 2D ist schon genau der Ausschnitt
      offsetCssX = 0;
      offsetCssY = 0;
      cropW = cssW;
      cropH = cssH;
    } else if (cropW <= cssW && cropH <= cssH) {
      // Vollständige Route passt sauber im Ziel-Seitenverhältnis in den sichtbaren Canvas
      const cx = (reqX1 + reqX2) / 2;
      const cy = (reqY1 + reqY2) / 2;
      offsetCssX = Math.max(0, Math.min(cssW - cropW, cx - cropW / 2));
      offsetCssY = Math.max(0, Math.min(cssH - cropH, cy - cropH / 2));
    } else {
      // Route ist höher/breiter als ein Crop erlaubt → gesamten Canvas vollständig (contain) einpassen
      offsetCssX = 0;
      offsetCssY = 0;
      cropW = cssW;
      cropH = cssH;
      const scale = Math.min(w / cssW, h / cssH);
      drawW = cssW * scale;
      drawH = cssH * scale;
      drawX = x + (w - drawW) / 2;
      drawY = y + (h - drawH) / 2;
    }

    ctx.drawImage(
      srcCanvas,
      offsetCssX * dprX,
      offsetCssY * dprY,
      cropW * dprX,
      cropH * dprY,
      drawX,
      drawY,
      drawW,
      drawH
    );

    const scaleX = drawW / cropW;
    const scaleY = drawH / cropH;
    const projectPt = (pt) => {
      const p = project([pt.lon, pt.lat]);
      return { cx: drawX + (p.x - offsetCssX) * scaleX, cy: drawY + (p.y - offsetCssY) * scaleY };
    };

    const routePts = plan.route?.points || [];
    const nextAfterStart = routePts.length > 1 ? projectPt(routePts[Math.min(3, routePts.length - 1)]) : projectPt(plan.to);
    const mapBox = { x, y, w, h, pad: 24 };
    for (const p of plan.pumps) {
      const pt = projectPt(p);
      if (p.role === 'source') drawP1Callout(ctx, pt, nextAfterStart, p.label, mapBox);
      else drawBadge(ctx, pt.cx, pt.cy, p.label, '#dc2626');
    }
    for (const obs of plan.obstacles || []) {
      if (!Number.isFinite(obs.lat) || !Number.isFinite(obs.lon)) continue;
      const { cx, cy } = projectPt(obs);
      drawBadge(ctx, cx, cy, '!', obs.severity === 'critical' ? '#b91c1c' : '#d97706');
    }
    const endPt = projectPt(plan.to);
    drawBadge(ctx, endPt.cx, endPt.cy, 'Z', '#16a34a');

    const midLat = (plan.from.lat + plan.to.lat) / 2;
    const midLon = (plan.from.lon + plan.to.lon) / 2;
    const metersPerPx = measureMetersPerPx(midLat, midLon, projectPt);
    const bearingDeg = typeof mapInstance.getBearing === 'function' ? mapInstance.getBearing() : 0;

    // CARTO-Logo bei aktiver CARTO-Vektorkarte im Live-Canvas (Bedingung des CARTO Vector Grant)
    if (cartoLogo) {
      const { loadCartoLogoImage, drawCartoLogo } = await import('../src/js/carto-logo.js');
      drawCartoLogo(ctx, await loadCartoLogoImage(), { x: x + 10, bottom: y + h - 10, height: 18, align: 'left' });
    }

    // Quellenangabe der sichtbaren Ebene (liveAttribution aus Config.layers[*].textAttr, z. B. Protomaps und Höhendaten);
    // ohne Angabe die bisherige Kurzform. Zu lange Angaben werden kleiner gesetzt, nie abgeschnitten.
    const liveLabel = liveAttribution
      ? `Karte: © OpenStreetMap · ${liveAttribution}`
      : (cartoLogo ? 'Karte: © OpenStreetMap · © CARTO' : 'Karte: openfiremap.org / © OpenStreetMap');
    const logoSpace = cartoLogo ? 90 : 0;
    const maxLabelW = w - 16 - logoSpace;
    let fontPx = 11;
    ctx.font = `${fontPx}px system-ui, -apple-system, sans-serif`;
    while (fontPx > 7 && ctx.measureText(liveLabel).width + 20 > maxLabelW) {
      fontPx -= 0.5;
      ctx.font = `${fontPx}px system-ui, -apple-system, sans-serif`;
    }
    const liveW = Math.min(maxLabelW, Math.ceil(ctx.measureText(liveLabel).width) + 20);
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.fillRect(x + w - liveW, y + h - 24, liveW, 24);
    ctx.fillStyle = '#334155';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(liveLabel, x + w - 10, y + h - 12);

    ctx.restore();
    ctx.save();
    roundRect(ctx, x, y, w, h, 10);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
    return { attribution: liveAttribution || '', metersPerPx, bearingDeg };
  }

  // Fallback über Bayern Webkarte, falls kein MapLibre-Canvas übergeben wurde
  const frameFor = (maxZoom, step) => {
    const { zoom: z, centerLat, centerLon } = chooseZoom([...plan.route.points, plan.to], w, h, maxZoom, step);
    return { zoom: z, originX: lonToWorldX(centerLon, z) - w / 2, originY: latToWorldY(centerLat, z) - h / 2 };
  };

  // Eigene Grundkarte in der Druckfassung (beliebige Zoomstufe); außerhalb ihres Gebiets oder bei Fehlern weiter unten CARTO
  let ofmFrame = null;
  if (vector?.ofm) {
    try {
      const [mod, { tileRectToBounds }] = await Promise.all([
        import('../src/js/basemap-ofm.js'),
        import('../src/js/basemap-export-plan.js')
      ]);
      const source = await mod.getBasemapSource();
      if (!source) throw new Error('Grundkarte nicht veröffentlicht');
      const frame = frameFor(18, 0.25);
      const area = { startTileX: frame.originX / TILE_SIZE, startTileY: frame.originY / TILE_SIZE, zoom: frame.zoom, width: w, height: h };
      if (!mod.needsUnderlay(tileRectToBounds(area), source.bounds)) {
        await mod.renderBasemapToCanvas(ctx, {
          ...area, url: source.url, bounds: source.bounds, left: x, top: y, pixelRatio: SHEET_SCALE, timeoutMs: 20000, failOnTileError: true
        });
        ofmFrame = frame;
      }
    } catch (err) {
      console.warn('[relay] OpenFireMap-Grundkarte nicht gezeichnet, nutze CARTO:', err);
      ctx.fillStyle = '#f3f0ea';
      ctx.fillRect(x, y, w, h);
    }
  }
  const { zoom, originX, originY } = ofmFrame ?? frameFor(16, 1);

  const minTileX = Math.floor(originX / TILE_SIZE);
  const maxTileX = Math.floor((originX + w) / TILE_SIZE);
  const minTileY = Math.floor(originY / TILE_SIZE);
  const maxTileY = Math.floor((originY + h) / TILE_SIZE);

  // CARTO-Vektorkarte (Hauptkarte auf einer CARTO- oder der eigenen Ebene); scheitert sie, die Kacheln darunter
  let vectorDrawn = false;
  if (!ofmFrame && vector?.styleUrl) {
    try {
      const mod = await import('../src/js/basemap-carto.js');
      await mod.renderCartoToCanvas(ctx, {
        styleUrl: vector.styleUrl, startTileX: originX / TILE_SIZE, startTileY: originY / TILE_SIZE, zoom,
        width: w, height: h, left: x, top: y, pixelRatio: SHEET_SCALE, timeoutMs: 15000, lang: vector.lang
      });
      vectorDrawn = true;
    } catch (err) {
      console.warn('[relay] CARTO-Vektorkarte nicht gezeichnet, nutze Kacheln:', err);
      ctx.fillStyle = '#f3f0ea';
      ctx.fillRect(x, y, w, h);
    }
  }

  const tileTpl = tileUrlTemplate || BAYERN_TILE_URL;
  const jobs = [];
  for (let tx = minTileX; tx <= maxTileX && !vectorDrawn && !ofmFrame; tx++) {
    for (let ty = minTileY; ty <= maxTileY; ty++) {
      const url = tileTpl.replace('{z}', String(zoom)).replace('{x}', String(tx)).replace('{y}', String(ty));
      jobs.push(
        loadTileImage(url).then((img) => {
          if (img) ctx.drawImage(img, x + tx * TILE_SIZE - originX, y + ty * TILE_SIZE - originY, TILE_SIZE, TILE_SIZE);
        })
      );
    }
  }
  await Promise.all(jobs);

  const toCanvas = (pt) => ({
    cx: x + lonToWorldX(pt.lon, zoom) - originX,
    cy: y + latToWorldY(pt.lat, zoom) - originY
  });

  const segments = Array.isArray(plan.route.segments) && plan.route.segments.length
    ? plan.route.segments
    : [{ type: 'routed', points: plan.route.points }];

  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const seg of segments) {
    if (!Array.isArray(seg.points) || seg.points.length < 2) continue;
    ctx.beginPath();
    seg.points.forEach((pt, idx) => {
      const { cx, cy } = toCanvas(pt);
      if (idx === 0) ctx.moveTo(cx, cy);
      else ctx.lineTo(cx, cy);
    });
    ctx.setLineDash([]);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 10;
    ctx.stroke();
    ctx.setLineDash(seg.type === 'direct' ? [12, 9] : []);
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 6;
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Dezente 100-m-Querstriche (5 B-Schläuche) senkrecht zur roten Leitung
  const pumpDists = (plan.pumps || []).map((p) => p?.distanceM).filter(Number.isFinite);
  const ticks = computeDistanceTicks(plan.route.points, { excludeDistancesM: pumpDists });
  for (const tk of ticks) {
    if (!tk.isMajor && zoom < 14) continue;
    const { cx, cy } = toCanvas(tk);
    // bearing: 0° = Nord (0, -1), 90° = Ost (1, 0) → Normale 90° quer dazu: (cos(b), sin(b))
    const rad = (tk.bearing * Math.PI) / 180;
    const half = tk.isMajor ? 8 : 6;
    const dx = Math.cos(rad) * half;
    const dy = Math.sin(rad) * half;
    ctx.beginPath();
    ctx.moveTo(cx - dx, cy - dy);
    ctx.lineTo(cx + dx, cy + dy);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = tk.isMajor ? 4.4 : 3.8;
    ctx.stroke();
    ctx.strokeStyle = tk.isMajor ? '#991b1b' : '#b91c1c';
    ctx.lineWidth = tk.isMajor ? 2.2 : 1.6;
    ctx.stroke();
  }

  const routePts = plan.route?.points || [];
  const nextAfterStart = routePts.length > 1 ? toCanvas(routePts[Math.min(3, routePts.length - 1)]) : toCanvas(plan.to);
  const mapBox = { x, y, w, h, pad: 24 };
  for (const p of plan.pumps) {
    const pt = toCanvas(p);
    if (p.role === 'source') drawP1Callout(ctx, pt, nextAfterStart, p.label, mapBox);
    else drawBadge(ctx, pt.cx, pt.cy, p.label, '#dc2626');
  }
  for (const obs of plan.obstacles || []) {
    if (!Number.isFinite(obs.lat) || !Number.isFinite(obs.lon)) continue;
    const { cx, cy } = toCanvas(obs);
    drawBadge(ctx, cx, cy, '!', obs.severity === 'critical' ? '#b91c1c' : '#d97706');
  }
  const endPt = toCanvas(plan.to);
  drawBadge(ctx, endPt.cx, endPt.cy, 'Z', '#16a34a');

  const midLat = (plan.from.lat + plan.to.lat) / 2;
  const midLon = (plan.from.lon + plan.to.lon) / 2;
  const metersPerPx = measureMetersPerPx(midLat, midLon, toCanvas);

  // CARTO-Logo bei gezeichneter Vektorkarte (Bedingung des CARTO Vector Grant), links unten
  if (vectorDrawn) {
    const { loadCartoLogoImage, drawCartoLogo } = await import('../src/js/carto-logo.js');
    drawCartoLogo(ctx, await loadCartoLogoImage(), { x: x + 10, bottom: y + h - 10, height: 18, align: 'left' });
  }

  const attribution = (ofmFrame && vector.ofm.attribution) || (vectorDrawn && vector.attribution) || tileAttribution || BAYERN_ATTRIBUTION;
  const attrLabel = `Karte: ${attribution}`;
  ctx.font = '11px system-ui, -apple-system, sans-serif';
  const attrW = Math.min(w - 16, Math.ceil(ctx.measureText(attrLabel).width) + 20);
  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.fillRect(x + w - attrW, y + h - 24, attrW, 24);
  ctx.fillStyle = '#334155';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText(attrLabel, x + w - 10, y + h - 12);

  ctx.restore();
  ctx.save();
  roundRect(ctx, x, y, w, h, 10);
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
  return { attribution, metersPerPx, bearingDeg: 0 };
}

/** Zweizeilige Einsatz-Legende mit Entnahme-Typ, Maßstabsbalken und Nordpfeil direkt unter dem Kartenausschnitt. */
function drawMapLegend(ctx, plan, x, y, w, h, { metersPerPx = null, bearingDeg = 0 } = {}) {
  ctx.save();
  roundRect(ctx, x, y, w, h, 7);
  ctx.fillStyle = '#f8fafc';
  ctx.fill();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Roter Hinweisschild-Akzent links (analog zur Online-Hilfe)
  ctx.save();
  roundRect(ctx, x, y, w, h, 7);
  ctx.clip();
  ctx.fillStyle = '#c8102e';
  ctx.fillRect(x, y, 4, h);
  ctx.restore();

  const rightBoxW = 216;
  const rightX = x + w - rightBoxW;
  ctx.strokeStyle = '#dbe2e9';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(rightX, y + 7);
  ctx.lineTo(rightX, y + h - 7);
  ctx.stroke();

  const row1Y = y + 16;
  const row2Y = y + 37;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  const drawDot = (cx, cy, fill, badge, label, bold = false) => {
    ctx.beginPath();
    ctx.arc(cx + 8, cy, 8, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 8.5px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(badge, cx + 8, cy + 0.5);
    ctx.textAlign = 'left';
    ctx.fillStyle = bold ? '#0f1b2a' : '#334155';
    ctx.font = `${bold ? '700' : '600'} 11px system-ui, -apple-system, sans-serif`;
    ctx.fillText(label, cx + 21, cy + 0.5);
    return cx + 21 + Math.ceil(ctx.measureText(label).width) + 18;
  };

  // Zeile 1: konkreter Entnahme-Typ bei P1 + P2 + Z
  const rawFrom = String(plan.from?.label || 'Entnahme').trim();
  const fromShort = rawFrom.length > 44 ? `${rawFrom.slice(0, 43)}…` : rawFrom;
  let cx1 = x + 14;
  cx1 = drawDot(cx1, row1Y, '#2563eb', 'P1', `Entnahme: ${fromShort}`, true);
  if (cx1 + 110 < rightX) cx1 = drawDot(cx1, row1Y, '#dc2626', 'P2', 'Verstärker');
  if (cx1 + 70 < rightX) drawDot(cx1, row1Y, '#16a34a', 'Z', 'Ziel');

  // Zeile 2: Schlauchleitung + 100-m-Strich, optional Querfeldein & Hindernis
  let cx2 = x + 14;
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = 3.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx2, row2Y);
  ctx.lineTo(cx2 + 26, row2Y);
  ctx.stroke();
  ctx.strokeStyle = '#991b1b';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx2 + 13, row2Y - 5);
  ctx.lineTo(cx2 + 13, row2Y + 5);
  ctx.stroke();
  ctx.fillStyle = '#334155';
  ctx.font = '600 11px system-ui, -apple-system, sans-serif';
  const lineLbl = 'Schlauchleitung (Querstrich = 100 m / 5 B)';
  ctx.fillText(lineLbl, cx2 + 32, row2Y + 0.5);
  cx2 += 32 + Math.ceil(ctx.measureText(lineLbl).width) + 18;

  const hasDirect = (plan.route?.segments || []).some((seg) => seg.type === 'direct') || plan.route?.mode === 'direct';
  if (hasDirect && cx2 + 100 < rightX) {
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 3;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(cx2, row2Y);
    ctx.lineTo(cx2 + 22, row2Y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#334155';
    ctx.fillText('Querfeldein', cx2 + 28, row2Y + 0.5);
    cx2 += 28 + Math.ceil(ctx.measureText('Querfeldein').width) + 18;
  }

  if ((plan.obstacles || []).length && cx2 + 95 < rightX) {
    drawDot(cx2, row2Y, '#d97706', '!', 'Hindernis');
  }

  // Rechte Spalte: Maßstabsbalken (zweigeteilt) + Nordpfeil
  const sb = pickScaleBar(metersPerPx, 118);
  if (sb) {
    const sx = rightX + 16;
    const sy = y + 29;
    const sw = sb.widthPx;
    const sh = 6;
    ctx.fillStyle = '#0f1b2a';
    ctx.fillRect(sx, sy, sw / 2, sh);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(sx + sw / 2, sy, sw / 2, sh);
    ctx.strokeStyle = '#0f1b2a';
    ctx.lineWidth = 1;
    ctx.strokeRect(sx, sy, sw, sh);

    ctx.fillStyle = '#334155';
    ctx.font = '600 9.5px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('0', sx, sy - 7);
    ctx.textAlign = 'center';
    ctx.fillText(sb.halfLabel, sx + sw / 2, sy - 7);
    ctx.textAlign = 'right';
    ctx.fillText(sb.label, sx + sw, sy - 7);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#64748b';
    ctx.font = '500 9px system-ui, -apple-system, sans-serif';
    ctx.fillText('Maßstab', sx, sy + 14);
  }

  // Nordpfeil (gedreht um -bearingDeg, sodass N immer nach Norden zeigt)
  const nx = x + w - 28;
  const ny = y + h / 2 + 2;
  ctx.save();
  ctx.translate(nx, ny);
  ctx.rotate((-bearingDeg * Math.PI) / 180);
  ctx.beginPath();
  ctx.moveTo(0, -13);
  ctx.lineTo(6, 7);
  ctx.lineTo(0, 3);
  ctx.closePath();
  ctx.fillStyle = '#c8102e';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0, -13);
  ctx.lineTo(-6, 7);
  ctx.lineTo(0, 3);
  ctx.closePath();
  ctx.fillStyle = '#0f1b2a';
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#0f1b2a';
  ctx.font = 'bold 9.5px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('N', nx, y + 10);

  ctx.restore();
}

/** Druckkarte anlegen, zeichnen lassen und immer wieder freigeben; scheitert sie, bleibt das Bildschirmbild. */
async function withPrintView(createView, w, h, draw) {
  let view = null;
  if (createView) {
    try {
      view = await createView({ ratio: w / h, targetPx: w * SHEET_SCALE });
    } catch (err) {
      console.warn('[relay] Druckkarte nicht gezeichnet, nutze das Bildschirmbild:', err);
    }
  }
  try {
    return await draw(view);
  } finally {
    view?.remove();
  }
}

function drawElevationSection(ctx, plan, x, y, w, h) {
  ctx.save();
  roundRect(ctx, x, y, w, h, 8);
  ctx.fillStyle = '#f8fafc';
  ctx.fill();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.25;
  ctx.stroke();

  const padL = 68;
  const padR = 24;
  const padT = 28;
  const padB = 30;
  const maxD = Math.max(1, plan.stats.totalDistanceM);
  const minE = Math.floor(plan.stats.minElevationM - 5);
  const maxE = Math.ceil(plan.stats.maxElevationM + 5);
  const spanE = Math.max(10, maxE - minE);

  const xOf = (d) => x + padL + (d / maxD) * (w - padL - padR);
  const yOf = (e) => y + padT + (1 - (e - minE) / spanE) * (h - padT - padB);

  // Dezente horizontale Hilfslinien
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  for (let frac of [0.25, 0.5, 0.75]) {
    const gy = y + padT + frac * (h - padT - padB);
    ctx.beginPath();
    ctx.moveTo(x + padL, gy);
    ctx.lineTo(x + w - padR, gy);
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.moveTo(xOf(0), y + h - padB);
  for (const p of plan.profile) ctx.lineTo(xOf(p.distanceM), yOf(p.elevationM));
  ctx.lineTo(xOf(maxD), y + h - padB);
  ctx.closePath();
  ctx.fillStyle = '#dbeafe';
  ctx.fill();

  ctx.beginPath();
  plan.profile.forEach((p, i) => {
    if (i === 0) ctx.moveTo(xOf(p.distanceM), yOf(p.elevationM));
    else ctx.lineTo(xOf(p.distanceM), yOf(p.elevationM));
  });
  ctx.strokeStyle = '#1d4ed8';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  for (const p of plan.pumps) {
    const px = xOf(p.distanceM);
    const py = yOf(p.elevationM);
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = p.role === 'source' ? '#2563eb' : '#dc2626';
    ctx.lineWidth = 1.75;
    ctx.beginPath();
    ctx.moveTo(px, y + padT);
    ctx.lineTo(px, y + h - padB);
    ctx.stroke();
    ctx.restore();

    ctx.beginPath();
    ctx.arc(px, py, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = p.role === 'source' ? '#2563eb' : '#dc2626';
    ctx.fill();

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 13px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(p.label, px, y + 18);
  }

  ctx.fillStyle = '#475569';
  ctx.font = '12px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(`${maxE} m`, x + padL - 10, y + padT + 5);
  ctx.fillText(`${minE} m`, x + padL - 10, y + h - padB);
  ctx.textAlign = 'left';
  ctx.fillText('0 m', x + padL, y + h - 9);
  ctx.textAlign = 'right';
  ctx.fillText(`${plan.stats.totalDistanceM} m`, x + w - padR, y + h - 9);

  ctx.restore();
}

/**
 * Erzeugt das technische Feuerwehr-DIN-A4-Datenblatt als PNG-Blob.
 *
 * @param {Awaited<ReturnType<import('../src/planner.js').planWaterSupply>>} plan
 * @param {{ map?: any, tileUrl?: string, tileAttribution?: string, liveAttribution?: string, cartoLogo?: boolean,
 *   vector?: { styleUrl: string, attribution?: string, lang?: string, ofm?: { attribution: string } },
 *   createView?: (o: { ratio: number, targetPx: number }) => Promise<object|null> }} [options]
 *   vector: CARTO-Vektorkarte vor den Kacheln, mit ofm davor die eigene Grundkarte; createView: Druckkarte zu `map`
 * @returns {Promise<Blob>}
 */
export async function renderPlanToA4PngBlob(plan, { map, tileUrl, tileAttribution, vector, cartoLogo = false, liveAttribution = '', createView } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = A4_W * SHEET_SCALE;
  canvas.height = A4_H * SHEET_SCALE;
  const ctx = canvas.getContext('2d');
  ctx.scale(SHEET_SCALE, SHEET_SCALE);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, A4_W, A4_H);

  // Feuerwehr-Kopfzeilenbalken
  ctx.fillStyle = '#b91c1c';
  ctx.fillRect(0, 0, A4_W, 14);

  const M = 52;
  const W = A4_W - 2 * M;
  const s = plan.stats;
  const a = plan.assumptions;
  const lineLabel = s.lines === 1 ? 'Einfach-B (75 mm)' : s.lines === 2 ? 'Doppel-B (2× 75 mm)' : `${s.lines}× B`;
  const routeLabel =
    plan.route.mode === 'direct'
      ? 'Luftlinie'
      : plan.route.mode === 'custom'
        ? 'Eigene Strecke'
        : plan.route.mode === 'sw'
          ? 'Schlauchwagen-Wege'
          : 'Feld- & Waldwege';
  const now = new Date();
  const dateStr = now.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const timeStr = now.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

  // Kopfblock (technisch, Feuerwehr-Datenblatt)
  ctx.fillStyle = '#b91c1c';
  ctx.font = 'bold 14px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('OPENFIREMAP.ORG  ·  WASSERFÖRDERUNG ÜBER LANGE WEGSTRECKE', M, 44);

  ctx.fillStyle = '#475569';
  ctx.font = '600 14px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(`Erstellt: ${dateStr}, ${timeStr} Uhr`, A4_W - M, 44);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 28px system-ui, -apple-system, sans-serif';
  ctx.fillText(`${plan.from.label}  →  ${plan.to.label}`, M, 82);

  ctx.fillStyle = '#334155';
  ctx.font = '14px system-ui, -apple-system, sans-serif';
  ctx.fillText(
    `Leitung: ${lineLabel}  |  Förderstrom: ${s.flowLpm} l/min (${s.flowPerLineLpm} l/min je Leitung)  |  Pumpen: ${a.pumpOutBar} bar  |  Route: ${routeLabel}`,
    M,
    104
  );
  ctx.fillStyle = '#64748b';
  ctx.font = '12.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(
    `GPS: Start ${plan.from.lat.toFixed(5)}, ${plan.from.lon.toFixed(5)}  ·  Ziel ${plan.to.lat.toFixed(5)}, ${plan.to.lon.toFixed(5)}`,
    M,
    122
  );

  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(M, 132);
  ctx.lineTo(A4_W - M, 132);
  ctx.stroke();

  // 1. Kartenausschnitt + zweizeilige Einsatz-Legende mit Maßstab & Nordpfeil direkt darunter
  const mapMeta = await withPrintView(createView, W, 506, (view) =>
    drawMapSection(ctx, plan, M, 142, W, 506, map, tileUrl, tileAttribution, vector, cartoLogo, liveAttribution, view));
  drawMapLegend(ctx, plan, M, 656, W, 52, mapMeta || {});

  // 2. KPI-Leiste (4 technische Kennzahlen)
  const kpiY = 716;
  const kpiH = 92;
  const gap = 14;
  const kpiW = (W - 3 * gap) / 4;
  const sign = s.netElevationChangeM > 0 ? '+' : '';
  const kpis = [
    { label: 'STRECKENLÄNGE', val: `${s.totalDistanceM} m`, sub: `Richtung ${plan.direction.compassDe} (${plan.direction.bearingDeg}°)` },
    { label: 'HÖHENDIFFERENZ', val: `${sign}${s.netElevationChangeM} Hm`, sub: `Anstieg ${s.totalAscentM} m · Gipfel ${s.maxElevationM} m` },
    { label: 'B-SCHLÄUCHE (20 m)', val: `${s.hosesWithReserve} Stk.`, sub: `exakt ${s.hosesExact} (+${Math.round(a.reserveFactor * 100)} % Reserve)` },
    { label: 'PUMPENBEDARF', val: `${s.pumpCount} Pumpen`, sub: `1× Entn. + ${s.boosterCount}× Verst. · Ziel ${s.endPressureBar} bar` }
  ];

  kpis.forEach((k, i) => {
    const bx = M + i * (kpiW + gap);
    roundRect(ctx, bx, kpiY, kpiW, kpiH, 8);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.fillStyle = '#64748b';
    ctx.font = '700 12px system-ui, -apple-system, sans-serif';
    ctx.fillText(k.label, bx + 14, kpiY + 22);

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 26px system-ui, -apple-system, sans-serif';
    ctx.fillText(k.val, bx + 14, kpiY + 54);

    ctx.fillStyle = '#475569';
    ctx.font = '13px system-ui, -apple-system, sans-serif';
    ctx.fillText(k.sub, bx + 14, kpiY + 77);
  });

  // 3. Höhenprofil
  let cursorY = 834;
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 17px system-ui, -apple-system, sans-serif';
  ctx.fillText('HÖHENPROFIL & PUMPENPUNKTE', M, cursorY);
  cursorY += 12;
  drawElevationSection(ctx, plan, M, cursorY, W, 175);
  cursorY += 202;

  // 4. Technische Pumpen-Tabelle
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 17px system-ui, -apple-system, sans-serif';
  ctx.fillText(`PUMPENSTANDORTE (ÜBERGABEDRUCK AM ZIEL: CA. ${s.endPressureBar} BAR)`, M, cursorY);
  cursorY += 14;

  // Tabellenkopf
  roundRect(ctx, M, cursorY, W, 30, 5);
  ctx.fillStyle = '#e2e8f0';
  ctx.fill();
  ctx.fillStyle = '#1e293b';
  ctx.font = 'bold 13px system-ui, -apple-system, sans-serif';
  const cols = { p: M + 12, dist: M + 78, hose: M + 168, elev: M + 382, pres: M + 495, note: M + 668 };
  ctx.fillText('Punkt', cols.p, cursorY + 20);
  ctx.fillText('Strecke', cols.dist, cursorY + 20);
  ctx.fillText('B-Schläuche (Abschn./ges.)', cols.hose, cursorY + 20);
  ctx.fillText('Höhe ü. NN', cols.elev, cursorY + 20);
  ctx.fillText('Druck (Ein → Aus)', cols.pres, cursorY + 20);
  ctx.fillText('Funktion / Hinweis', cols.note, cursorY + 20);
  cursorY += 32;

  ctx.font = '14px system-ui, -apple-system, sans-serif';
  const shownPumps = plan.pumps.slice(0, 8);
  for (const [idx, p] of shownPumps.entries()) {
    if (idx % 2 === 1) {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(M, cursorY, W, 26);
    }
    ctx.fillStyle = p.role === 'source' ? '#1d4ed8' : '#b91c1c';
    ctx.font = 'bold 14px system-ui, -apple-system, sans-serif';
    ctx.fillText(p.label, cols.p, cursorY + 18);

    ctx.fillStyle = '#0f172a';
    ctx.font = '14px system-ui, -apple-system, sans-serif';
    ctx.fillText(`${p.distanceM} m`, cols.dist, cursorY + 18);
    ctx.fillText(
      p.role === 'source' ? '–' : `${p.hosesFromPrevious} Stk. (${p.hosesFromStart} ges.)`,
      cols.hose,
      cursorY + 18
    );
    ctx.fillText(`${p.elevationM} m`, cols.elev, cursorY + 18);
    ctx.fillText(p.role === 'source' ? `– → ${p.outletBar} bar` : `${p.inletBar} bar → ${p.outletBar} bar`, cols.pres, cursorY + 18);
    ctx.fillStyle = '#475569';
    ctx.fillText(p.role === 'source' ? 'Wasserentnahmestelle' : p.reason, cols.note, cursorY + 18);
    cursorY += 26;
  }

  // Ziel-Zeile (letzter Abschnitt bis Einsatzstelle / Verteiler)
  const lastPump = plan.pumps[plan.pumps.length - 1];
  const lastSegDist = Math.max(0, s.totalDistanceM - lastPump.distanceM);
  const lastSegHoses = Math.ceil(lastSegDist / a.hoseLengthM) * s.lines;
  if (shownPumps.length % 2 === 1) {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(M, cursorY, W, 26);
  }
  ctx.fillStyle = '#15803d';
  ctx.font = 'bold 14px system-ui, -apple-system, sans-serif';
  ctx.fillText('Z', cols.p, cursorY + 18);
  ctx.fillStyle = '#0f172a';
  ctx.font = '14px system-ui, -apple-system, sans-serif';
  ctx.fillText(`${s.totalDistanceM} m`, cols.dist, cursorY + 18);
  ctx.fillText(`${lastSegHoses} Stk. (${s.hosesExact} ges.)`, cols.hose, cursorY + 18);
  ctx.fillText(`${s.endElevationM} m`, cols.elev, cursorY + 18);
  ctx.fillText(`≈ ${s.endPressureBar} bar`, cols.pres, cursorY + 18);
  ctx.fillStyle = '#475569';
  ctx.fillText('Ziel / Verteiler', cols.note, cursorY + 18);
  cursorY += 28;

  // Warnungen (falls vorhanden — kritische Hindernisse zuerst, max. 3 Zeilen)
  if (plan.warnings.length) {
    cursorY += 10;
    for (const w of plan.warnings.slice(0, 3)) {
      const isCrit = w.severity === 'critical';
      roundRect(ctx, M, cursorY, W, 32, 6);
      ctx.fillStyle = isCrit ? '#fee2e2' : '#fef3c7';
      ctx.fill();
      ctx.fillStyle = isCrit ? '#991b1b' : '#92400e';
      ctx.font = `${isCrit ? '700' : '600'} 13px system-ui, -apple-system, sans-serif`;
      ctx.fillText(`⚠ ${w.message}`, M + 12, cursorY + 20, W - 24);
      cursorY += 36;
    }
  }

  // 5. Kompakter Technik- & Formel-Kasten (FwDV-Richtwerte, fest über der Fußzeile positioniert)
  const formulaY = A4_H - 228;
  roundRect(ctx, M, formulaY, W, 118, 8);
  ctx.fillStyle = '#f1f5f9';
  ctx.fill();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.25;
  ctx.stroke();

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 14px system-ui, -apple-system, sans-serif';
  ctx.fillText('RECHENGRUNDLAGE (FEUERWEHR-HYDRAULIK / FwDV-RICHTWERTE)', M + 16, formulaY + 24);

  ctx.fillStyle = '#334155';
  ctx.font = '13px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillText(
    `• Reibungsverlust B-Schlauch (75 mm):  Δp_R = 0,01875 · (Q/100)² bar/100 m  →  aktuell ${s.frictionPer100mBar} bar/100 m bei ${s.flowPerLineLpm} l/min`,
    M + 16,
    formulaY + 50
  );
  ctx.fillText(
    `• Geodätische Höhe (alle 20 m):        Δp_geo = 0,1 bar/m · Δh  (1 bar je 10 m Steigung / Gefälle, inkl. Kuppen & Täler)`,
    M + 16,
    formulaY + 72
  );
  ctx.fillText(
    `• Betriebsgrenzen:                     Ausgang ${a.pumpOutBar} bar | Mindesteingang ${a.minInletBar} bar | Zieldruck ≥ ${a.targetEndBar} bar | Warnung > ${a.maxPressureBar} bar`,
    M + 16,
    formulaY + 94
  );

  // 6. Fußzeile: Lizenzinformationen & Haftungshinweis
  const footY = A4_H - 76;
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(M, footY);
  ctx.lineTo(A4_W - M, footY);
  ctx.stroke();

  // Quellenangabe der Live-Karte steht im Kartenfeld (liveAttribution), hier nur die Kachel-Variante (Platz in einer Zeile)
  const mapCredits = tileAttribution ? ` · Hintergrund: ${tileAttribution}` : '';
  ctx.fillStyle = '#475569';
  ctx.font = '11.5px system-ui, -apple-system, sans-serif';
  ctx.fillText(
    `Daten & Lizenzen: Kartendaten © OpenStreetMap-Mitwirkende (ODbL 1.0)${mapCredits} · Routing: ${plan.route.source} · Höhen: ${plan.elevation.source}`,
    M,
    footY + 22,
    W
  );
  ctx.fillText(plan.disclaimer, M, footY + 42);
  // Höhendaten (Terrarium = Mapzen Terrain Tiles) verlangen Namensnennung, eigene Zeile
  if (/^Terrarium/i.test(plan.elevation.source || '')) {
    ctx.fillText(`Höhendaten: ${elevationCredit()}`, M, footY + 60, W);
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('DIN-A4-Export fehlgeschlagen.'))), 'image/png');
  });
}

/**
 * Rendert nur den Kartenausschnitt (inkl. Route und Pumpen-Markern) als PNG-Data-URL
 * für das echte HTML-/PDF-Druckblatt mit klickbaren GPS-Links.
 *
 * @param {Awaited<ReturnType<import('../src/planner.js').planWaterSupply>>} plan
 * @param {{ map?: any, width?: number, height?: number, cartoLogo?: boolean, liveAttribution?: string,
 *   createView?: (o: { ratio: number, targetPx: number }) => Promise<object|null> }} [options]
 * @returns {Promise<string>}
 */
export async function renderMapImageDataUrl(plan, { map, width = 1136, height = 520, cartoLogo = false, liveAttribution = '', createView, onMeta } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width * SHEET_SCALE;
  canvas.height = height * SHEET_SCALE;
  const ctx = canvas.getContext('2d');
  ctx.scale(SHEET_SCALE, SHEET_SCALE);
  const meta = await withPrintView(createView, width, height, (view) =>
    drawMapSection(ctx, plan, 0, 0, width, height, map, BAYERN_TILE_URL, '', null, cartoLogo, liveAttribution, view));
  if (meta) onMeta?.(meta);
  return canvas.toDataURL('image/png');
}
