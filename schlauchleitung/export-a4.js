/**
 * DIN-A4-Export (PNG-Bild für WhatsApp / E-Mail / Ausdruck) für berechnete Schlauchleitungen.
 *
 * Rendert vollständig lokal im Browser auf ein hochauflösendes Canvas (1240 × 1754 px = DIN A4 @ 150 DPI):
 *   1. Kopfzeile mit Titel, Parametern und Zeitstempel
 *   2. Echter Kartenausschnitt (Bayern Webkarte OpenData mit CORS) + Route + Pumpen-Marker
 *   3. Eckdaten (Strecke, Höhenprofil, B-Schläuche, Pumpen)
 *   4. Pumpenstandorte-Tabelle (P1..Pn)
 *   5. Höhenprofil mit eingezeichneten Pumpenpunkten
 *   6. Hinweise / Doppel-B-Tipp und FwDV-Disclaimer
 */

import { latLonToTilePixel } from '../src/js/water-supply/geo.js';

const A4_W = 1240;
const A4_H = 1754;
const TILE_SIZE = 256;

const BAYERN_TILE_URL = 'https://wmtsod1.bayernwolke.de/wmts/by_webkarte/smerc/{z}/{x}/{y}';

function lonToWorldX(lon, zoom) {
  return ((lon + 180) / 360) * 2 ** zoom * TILE_SIZE;
}

function latToWorldY(lat, zoom) {
  const rad = (Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** zoom * TILE_SIZE;
}

function chooseZoom(points, boxW, boxH) {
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
  for (let z = 16; z >= 10; z--) {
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

function drawBadge(ctx, x, y, text, fill) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, 18, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 14px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 0.5);
  ctx.restore();
}

async function drawMapSection(ctx, plan, x, y, w, h, mapInstance) {
  ctx.save();
  roundRect(ctx, x, y, w, h, 14);
  ctx.fillStyle = '#f3f0ea';
  ctx.fill();
  ctx.clip();

  if (mapInstance && typeof mapInstance.getCanvas === 'function') {
    // Live-Vektorkarte (OpenFireMap) direkt aus dem MapLibre-Canvas übernehmen (center-crop auf Box-Seitenverhältnis)
    const srcCanvas = mapInstance.getCanvas();
    const cssW = srcCanvas.clientWidth || srcCanvas.width;
    const cssH = srcCanvas.clientHeight || srcCanvas.height;
    const dprX = srcCanvas.width / cssW;
    const dprY = srcCanvas.height / cssH;

    const targetRatio = w / h;
    const srcRatio = cssW / cssH;
    let cropCssW = cssW;
    let cropCssH = cssH;
    if (srcRatio > targetRatio) {
      cropCssW = cssH * targetRatio;
    } else {
      cropCssH = cssW / targetRatio;
    }
    const offsetCssX = (cssW - cropCssW) / 2;
    const offsetCssY = (cssH - cropCssH) / 2;

    ctx.drawImage(
      srcCanvas,
      offsetCssX * dprX,
      offsetCssY * dprY,
      cropCssW * dprX,
      cropCssH * dprY,
      x,
      y,
      w,
      h
    );

    const scaleX = w / cropCssW;
    const scaleY = h / cropCssH;
    const projectPt = (pt) => {
      const p = mapInstance.project([pt.lon, pt.lat]);
      return { cx: x + (p.x - offsetCssX) * scaleX, cy: y + (p.y - offsetCssY) * scaleY };
    };

    // Pumpen-Marker & Ziel-Marker scharf über das Vektorbild zeichnen
    for (const p of plan.pumps) {
      const { cx, cy } = projectPt(p);
      drawBadge(ctx, cx, cy, p.label, p.role === 'source' ? '#2563eb' : '#dc2626');
    }
    const endPt = projectPt(plan.to);
    drawBadge(ctx, endPt.cx, endPt.cy, 'Z', '#16a34a');

    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.fillRect(x + w - 270, y + h - 26, 270, 26);
    ctx.fillStyle = '#334155';
    ctx.font = '12px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText('Karte: OpenFireMap / © OpenStreetMap', x + w - 10, y + h - 13);

    ctx.restore();
    ctx.save();
    roundRect(ctx, x, y, w, h, 14);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
    return;
  }

  const { zoom, centerLat, centerLon } = chooseZoom(plan.route.points, w, h);
  const centerX = lonToWorldX(centerLon, zoom);
  const centerY = latToWorldY(centerLat, zoom);
  const originX = centerX - w / 2;
  const originY = centerY - h / 2;

  const minTileX = Math.floor(originX / TILE_SIZE);
  const maxTileX = Math.floor((originX + w) / TILE_SIZE);
  const minTileY = Math.floor(originY / TILE_SIZE);
  const maxTileY = Math.floor((originY + h) / TILE_SIZE);

  const jobs = [];
  for (let tx = minTileX; tx <= maxTileX; tx++) {
    for (let ty = minTileY; ty <= maxTileY; ty++) {
      const url = BAYERN_TILE_URL.replace('{z}', String(zoom)).replace('{x}', String(tx)).replace('{y}', String(ty));
      jobs.push(
        loadTileImage(url).then((img) => {
          if (img) {
            ctx.drawImage(img, x + tx * TILE_SIZE - originX, y + ty * TILE_SIZE - originY, TILE_SIZE, TILE_SIZE);
          }
        })
      );
    }
  }
  await Promise.all(jobs);

  const toCanvas = (pt) => ({
    cx: x + lonToWorldX(pt.lon, zoom) - originX,
    cy: y + latToWorldY(pt.lat, zoom) - originY
  });

  // Route (weiße Kontur + roter Schlauch)
  ctx.beginPath();
  plan.route.points.forEach((pt, idx) => {
    const { cx, cy } = toCanvas(pt);
    if (idx === 0) ctx.moveTo(cx, cy);
    else ctx.lineTo(cx, cy);
  });
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 10;
  ctx.stroke();
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = 6;
  ctx.stroke();

  // Pumpen-Marker
  for (const p of plan.pumps) {
    const { cx, cy } = toCanvas(p);
    drawBadge(ctx, cx, cy, p.label, p.role === 'source' ? '#2563eb' : '#dc2626');
  }
  // Ziel-Marker
  const endPt = toCanvas(plan.to);
  drawBadge(ctx, endPt.cx, endPt.cy, 'Z', '#16a34a');

  // Karten-Attribution unten rechts
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(x + w - 340, y + h - 26, 340, 26);
  ctx.fillStyle = '#334155';
  ctx.font = '12px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText('Karte: © Bayerische Vermessungsverwaltung (OpenData)', x + w - 10, y + h - 13);

  ctx.restore();

  // Rahmen
  ctx.save();
  roundRect(ctx, x, y, w, h, 14);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

function drawElevationSection(ctx, plan, x, y, w, h) {
  ctx.save();
  roundRect(ctx, x, y, w, h, 12);
  ctx.fillStyle = '#f8fafc';
  ctx.fill();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const padL = 68;
  const padR = 24;
  const padT = 32;
  const padB = 34;
  const maxD = Math.max(1, plan.stats.totalDistanceM);
  const minE = Math.floor(plan.stats.minElevationM - 5);
  const maxE = Math.ceil(plan.stats.maxElevationM + 5);
  const spanE = Math.max(10, maxE - minE);

  const xOf = (d) => x + padL + (d / maxD) * (w - padL - padR);
  const yOf = (e) => y + padT + (1 - (e - minE) / spanE) * (h - padT - padB);

  // Fläche unter der Höhenkurve
  ctx.beginPath();
  ctx.moveTo(xOf(0), y + h - padB);
  for (const p of plan.profile) ctx.lineTo(xOf(p.distanceM), yOf(p.elevationM));
  ctx.lineTo(xOf(maxD), y + h - padB);
  ctx.closePath();
  ctx.fillStyle = '#dbeafe';
  ctx.fill();

  // Höhenlinie
  ctx.beginPath();
  plan.profile.forEach((p, i) => {
    if (i === 0) ctx.moveTo(xOf(p.distanceM), yOf(p.elevationM));
    else ctx.lineTo(xOf(p.distanceM), yOf(p.elevationM));
  });
  ctx.strokeStyle = '#2563eb';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Pumpen-Linien & Labels
  for (const p of plan.pumps) {
    const px = xOf(p.distanceM);
    const py = yOf(p.elevationM);
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = p.role === 'source' ? '#2563eb' : '#dc2626';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, y + padT);
    ctx.lineTo(px, y + h - padB);
    ctx.stroke();
    ctx.restore();

    ctx.beginPath();
    ctx.arc(px, py, 6, 0, Math.PI * 2);
    ctx.fillStyle = p.role === 'source' ? '#2563eb' : '#dc2626';
    ctx.fill();

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 14px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(p.label, px, y + 20);
  }

  // Achsenbeschriftung
  ctx.fillStyle = '#475569';
  ctx.font = '13px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(`${maxE} m`, x + padL - 10, y + padT + 6);
  ctx.fillText(`${minE} m`, x + padL - 10, y + h - padB);
  ctx.textAlign = 'left';
  ctx.fillText('0 m', x + padL, y + h - 10);
  ctx.textAlign = 'right';
  ctx.fillText(`${plan.stats.totalDistanceM} m`, x + w - padR, y + h - 10);

  ctx.restore();
}

/**
 * Erzeugt eine druck- und WhatsApp-fertige DIN-A4-PNG-Grafik (Blob) aus dem berechneten Plan.
 *
 * @param {Awaited<ReturnType<import('../src/planner.js').planWaterSupply>>} plan
 * @returns {Promise<Blob>}
 */
export async function renderPlanToA4PngBlob(plan, { map } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = A4_W;
  canvas.height = A4_H;
  const ctx = canvas.getContext('2d');

  // Hintergrund
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, A4_W, A4_H);

  // Roter Feuerwehr-Kopfbalken
  ctx.fillStyle = '#b91c1c';
  ctx.fillRect(0, 0, A4_W, 12);

  const M = 56; // Seitenrand
  const W = A4_W - 2 * M;
  const s = plan.stats;
  const lineLabel = s.lines === 1 ? 'Einfach-B (75 mm)' : s.lines === 2 ? 'Doppel-B (2× 75 mm)' : `${s.lines}× B`;
  const nowStr = new Date().toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });

  // Titelblock
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 34px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('Schlauchleitungsplan (Lange Wegstrecke)', M, 68);

  ctx.fillStyle = '#475569';
  ctx.font = '20px system-ui, -apple-system, sans-serif';
  ctx.fillText(`${plan.from.label}  →  ${plan.to.label}`, M, 102);

  ctx.font = '15px system-ui, -apple-system, sans-serif';
  const routeLabel =
    plan.route.mode === 'direct' ? 'Luftlinie' : plan.route.mode === 'sw' ? 'Schlauchwagen-Wege' : 'Feld- & Waldwege';
  ctx.fillText(
    `${lineLabel} · ${s.flowLpm} l/min · ${plan.assumptions.pumpOutBar} bar Ausgangsdruck · ${routeLabel} · Stand: ${nowStr}`,
    M,
    130
  );

  // 1. Kartenausschnitt
  await drawMapSection(ctx, plan, M, 152, W, 620, map);

  // 2. KPI-Reihe (4 Boxen)
  const kpiY = 796;
  const kpiH = 104;
  const gap = 16;
  const kpiW = (W - 3 * gap) / 4;
  const sign = s.netElevationChangeM > 0 ? '+' : '';
  const kpis = [
    { label: 'Strecke', val: `${s.totalDistanceM} m`, sub: `Richtung ${plan.direction.compassDe}` },
    { label: 'Höhenprofil', val: `${sign}${s.netElevationChangeM} Hm`, sub: `Anstieg ${s.totalAscentM} m · max. ${s.maxElevationM} m` },
    { label: 'B-Schläuche (20 m)', val: `${s.hosesWithReserve} Stk.`, sub: `exakt ${s.hosesExact} (+10 % Reserve)` },
    { label: 'Pumpen', val: `${s.pumpCount} gesamt`, sub: `1× Entnahme + ${s.boosterCount}× Verstärker` }
  ];

  kpis.forEach((k, i) => {
    const bx = M + i * (kpiW + gap);
    roundRect(ctx, bx, kpiY, kpiW, kpiH, 10);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#475569';
    ctx.font = '600 15px system-ui, -apple-system, sans-serif';
    ctx.fillText(k.label, bx + 16, kpiY + 26);

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 28px system-ui, -apple-system, sans-serif';
    ctx.fillText(k.val, bx + 16, kpiY + 62);

    ctx.fillStyle = '#475569';
    ctx.font = '14px system-ui, -apple-system, sans-serif';
    ctx.fillText(k.sub, bx + 16, kpiY + 88);
  });

  // 3. Höhenprofil
  let cursorY = 928;
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 20px system-ui, -apple-system, sans-serif';
  ctx.fillText('Höhenprofil & Verstärkerpumpen', M, cursorY);
  cursorY += 14;
  drawElevationSection(ctx, plan, M, cursorY, W, 200);
  cursorY += 232;

  // 4. Pumpenstandorte
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 20px system-ui, -apple-system, sans-serif';
  ctx.fillText(`Pumpenstandorte (Zieldruck ca. ${s.endPressureBar} bar)`, M, cursorY);
  cursorY += 28;

  ctx.font = '16px system-ui, -apple-system, sans-serif';
  for (const p of plan.pumps.slice(0, 10)) {
    const line =
      p.role === 'source'
        ? `${p.label} · Start (0 m · ${p.elevationM} m ü. NN · Ausgang ${p.outletBar} bar): ${plan.from.label}`
        : `${p.label} · bei ${p.distanceM} m (${p.hosesFromStart} B-Schläuche · ${p.elevationM} m ü. NN · Eingang ${p.inletBar} bar → ${p.outletBar} bar)`;
    ctx.fillStyle = p.role === 'source' ? '#1d4ed8' : '#b91c1c';
    ctx.beginPath();
    ctx.arc(M + 8, cursorY - 5, 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#0f172a';
    ctx.fillText(line, M + 24, cursorY);
    cursorY += 28;
  }

  // 5. Doppel-B-Tipp & Warnungen
  if (plan.alternativeDoubleB) {
    cursorY += 8;
    const alt = plan.alternativeDoubleB;
    roundRect(ctx, M, cursorY, W, 44, 8);
    ctx.fillStyle = '#eff6ff';
    ctx.fill();
    ctx.fillStyle = '#1e40af';
    ctx.font = '600 15px system-ui, -apple-system, sans-serif';
    ctx.fillText(
      `Tipp Doppel-B: Spart ${alt.pumpsSaved} Verstärkerpumpe(n) (${alt.pumpCount} statt ${s.pumpCount} Pumpen, ${alt.hosesWithReserve} B-Schläuche inkl. Reserve).`,
      M + 16,
      cursorY + 27
    );
    cursorY += 56;
  }

  for (const w of plan.warnings.slice(0, 2)) {
    roundRect(ctx, M, cursorY, W, 40, 8);
    ctx.fillStyle = '#fef3c7';
    ctx.fill();
    ctx.fillStyle = '#92400e';
    ctx.font = '14px system-ui, -apple-system, sans-serif';
    ctx.fillText(`Hinweis: ${w.message}`, M + 16, cursorY + 25);
    cursorY += 48;
  }

  // Fußzeile / Disclaimer
  ctx.fillStyle = '#64748b';
  ctx.font = '13px system-ui, -apple-system, sans-serif';
  ctx.fillText(plan.disclaimer, M, A4_H - 42);
  ctx.fillText('Erzeugt mit OpenFireMap Schlauchleitungsrechner · Routing: OSRM/OSM · Höhen: Terrarium DEM', M, A4_H - 22);

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG-Export fehlgeschlagen.'))), 'image/png');
  });
}
