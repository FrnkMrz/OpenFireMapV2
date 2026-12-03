/**
 * ==========================================================================================
 * DATEI: statistik/charts.js
 * ZWECK: SVG-Diagramme der Statistikseite: Bestand im Verlauf (Linien, linear oder logarithmisch) und Zuwachs je
 *        Monat (Säulen, auch negativ). Ohne Diagramm-Bibliothek, Farben aus CSS-Variablen (hell/dunkel).
 * ==========================================================================================
 */

const NS = 'http://www.w3.org/2000/svg';

function el(tag, attrs = {}, text) {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text != null) node.textContent = text;
  return node;
}

function makeTip(box) {
  const tip = document.createElement('div');
  tip.className = 'st-tip';
  tip.hidden = true;
  box.appendChild(tip);
  return {
    show(head, lines, clientX, clientY) {
      const rows = [head, ...lines].map((line, i) => {
        const d = document.createElement('div');
        if (i === 0) { d.className = 'st-tip-h'; d.textContent = line; return d; }
        if (line.color) {
          const sw = document.createElement('i');
          sw.className = 'sx-tip-sw';
          sw.style.background = line.color;
          d.append(sw);
        }
        d.append(line.text ?? line);
        return d;
      });
      tip.replaceChildren(...rows);
      tip.hidden = false;
      const b = box.getBoundingClientRect();
      let x = clientX - b.left + 14;
      let y = clientY - b.top + 14;
      if (x + tip.offsetWidth > b.width) x = clientX - b.left - tip.offsetWidth - 14;
      if (y + tip.offsetHeight > b.height) y = Math.max(0, b.height - tip.offsetHeight);
      tip.style.left = `${Math.max(0, x)}px`;
      tip.style.top = `${Math.max(0, y)}px`;
    },
    hide() { tip.hidden = true; }
  };
}

/** Runde Achsenwerte zwischen 0 und max (etwa `count` Stück). */
export function niceTicks(min, max, count = 5) {
  if (!(max > min)) return [min];
  const raw = (max - min) / Math.max(1, count);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || 10 * mag;
  // Erste Marke auf oder unter min, damit auch negative Werte (Löschungen) eine Marke haben; -0 wird 0
  const out = [];
  for (let v = Math.floor(min / step) * step; v <= max + 1e-9; v += step) out.push(Math.round(v / step) * step + 0);
  return out;
}

/** Zehnerpotenzen für die logarithmische Achse. */
export function logTicks(min, max) {
  const out = [];
  for (let p = Math.floor(Math.log10(Math.max(1, min))); 10 ** p <= max * 1.0001; p++) out.push(10 ** p);
  return out;
}

/**
 * Liniendiagramm. lines: [{id, label, color, values: number[]}] (alle ab demselben Startmonat, unterschiedlich lang).
 * ctx: {months: string[] (Monat je Index, längste Reihe), from: Index des ersten gezeigten Monats, log, width,
 *       monthLabel(m), num(v), aria, empty}
 */
export function renderLines(box, lines, ctx) {
  const W = Math.max(ctx.width || box.clientWidth, 320);
  const H = Math.round(Math.min(380, Math.max(240, W * 0.42)));
  const svg = el('svg', { role: 'img', 'aria-label': ctx.aria, width: '100%', viewBox: `0 0 ${W} ${H}` });
  box.replaceChildren(svg);
  if (!lines.length) {
    svg.appendChild(el('text', { x: W / 2, y: H / 2, 'text-anchor': 'middle', class: 'st-axis' }, ctx.empty));
    return;
  }
  const from = ctx.from;
  const to = ctx.months.length - 1;
  const shown = lines.flatMap((l) => l.values.slice(from));
  const maxV = Math.max(1, ...shown);
  const positive = shown.filter((v) => v > 0);
  const minLog = positive.length ? Math.min(...positive) : 1;
  const yTicks = ctx.log ? logTicks(minLog, maxV) : niceTicks(0, maxV, 5);
  const yTop = ctx.log ? Math.max(maxV, yTicks[yTicks.length - 1]) : Math.max(maxV, yTicks[yTicks.length - 1]);
  const yBottom = ctx.log ? Math.min(yTicks[0], minLog) : 0;
  const labels = yTicks.map(ctx.num);
  const left = Math.max(...labels.map((s) => s.length)) * 6.6 + 12;
  const right = 14, top = 12, bottom = 26;
  const x = (i) => left + ((i - from) / Math.max(1, to - from)) * (W - left - right);
  const y = ctx.log
    ? (v) => top + (1 - (Math.log10(Math.max(v, yBottom)) - Math.log10(yBottom)) / (Math.log10(yTop) - Math.log10(yBottom) || 1)) * (H - top - bottom)
    : (v) => top + (1 - v / yTop) * (H - top - bottom);

  yTicks.forEach((v, i) => {
    svg.appendChild(el('line', { x1: left, x2: W - right, y1: y(v), y2: y(v), class: 'st-gridline' }));
    svg.appendChild(el('text', { x: left - 8, y: y(v) + 4, 'text-anchor': 'end', class: 'st-axis' }, labels[i]));
  });
  // Jahresmarken auf der x-Achse: jedes n-te Jahr, je nach Breite
  const firstYear = Number(ctx.months[from].slice(0, 4)) + (ctx.months[from].endsWith('-01') ? 0 : 1);
  const lastYear = Number(ctx.months[to].slice(0, 4));
  const yearStep = Math.max(1, Math.ceil((lastYear - firstYear + 1) / Math.max(1, Math.floor((W - left - right) / 56))));
  for (let yr = firstYear; yr <= lastYear; yr += yearStep) {
    const i = ctx.months.indexOf(`${yr}-01`);
    if (i < from) continue;
    svg.appendChild(el('line', { x1: x(i), x2: x(i), y1: H - bottom, y2: H - bottom + 4, class: 'st-gridline' }));
    svg.appendChild(el('text', { x: x(i), y: H - 8, 'text-anchor': 'middle', class: 'st-axis' }, String(yr)));
  }
  svg.appendChild(el('line', { x1: left, x2: W - right, y1: H - bottom, y2: H - bottom, class: 'sx-baseline' }));

  for (const l of lines) {
    const pts = [];
    for (let i = from; i < l.values.length; i++) {
      if (ctx.log && l.values[i] <= 0) { pts.push(null); continue; }
      pts.push(`${x(i).toFixed(1)},${y(l.values[i]).toFixed(1)}`);
    }
    // Lücken (Null auf der log-Achse) trennen die Linie in Stücke
    const d = pts.reduce((acc, p, i) => (p == null ? acc : `${acc}${i === 0 || pts[i - 1] == null ? 'M' : 'L'}${p}`), '');
    if (d) svg.appendChild(el('path', { d, fill: 'none', stroke: l.color, 'stroke-width': 2, 'stroke-linejoin': 'round' }));
  }

  // Fadenkreuz mit Tooltip (Maus und Finger)
  const cross = el('line', { y1: top, y2: H - bottom, class: 'sx-cross', visibility: 'hidden' });
  svg.appendChild(cross);
  const tip = makeTip(box);
  const hit = el('rect', { x: left, y: top, width: W - left - right, height: H - top - bottom, fill: 'transparent' });
  const move = (clientX, clientY) => {
    const r = svg.getBoundingClientRect();
    const sx = ((clientX - r.left) / r.width) * W;
    const i = Math.max(from, Math.min(to, Math.round(from + ((sx - left) / (W - left - right)) * (to - from))));
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
    const rows = lines.filter((l) => i < l.values.length).sort((a, b) => b.values[i] - a.values[i])
      .map((l) => ({ color: l.color, text: `${l.label}: ${ctx.num(l.values[i], true)}` }));
    tip.show(ctx.monthLabel(ctx.months[i]), rows, clientX, clientY);
  };
  hit.addEventListener('pointermove', (ev) => move(ev.clientX, ev.clientY));
  hit.addEventListener('pointerleave', () => { tip.hide(); cross.setAttribute('visibility', 'hidden'); });
  svg.appendChild(hit);
}

/**
 * Säulen je Monat. bars: [{month, value, partial}], average: Zahl oder null.
 * ctx: {width, num(v, exact), monthLabel(m), aria, avgLabel, partialLabel}
 */
export function renderBars(box, bars, average, ctx) {
  const W = Math.max(ctx.width || box.clientWidth, 320);
  const H = Math.round(Math.min(300, Math.max(200, W * 0.32)));
  const svg = el('svg', { role: 'img', 'aria-label': ctx.aria, width: '100%', viewBox: `0 0 ${W} ${H}` });
  box.replaceChildren(svg);
  if (!bars.length) return;
  const vals = bars.map((b) => b.value);
  const maxV = Math.max(0, ...vals, average ?? 0);
  const minV = Math.min(0, ...vals);
  const ticks = niceTicks(minV, maxV || 1, 4);
  const lo = Math.min(minV, ticks[0]);
  const hi = Math.max(maxV, ticks[ticks.length - 1], 1);
  const labels = ticks.map((v) => ctx.num(v));
  const left = Math.max(...labels.map((s) => s.length)) * 6.6 + 12;
  const right = 10, top = 14, bottom = 26;
  const y = (v) => top + ((hi - v) / (hi - lo || 1)) * (H - top - bottom);
  const slot = (W - left - right) / bars.length;
  const bw = Math.max(1, slot * (bars.length > 60 ? 0.9 : 0.72));

  ticks.forEach((v, i) => {
    svg.appendChild(el('line', { x1: left, x2: W - right, y1: y(v), y2: y(v), class: v === 0 ? 'sx-baseline' : 'st-gridline' }));
    svg.appendChild(el('text', { x: left - 8, y: y(v) + 4, 'text-anchor': 'end', class: 'st-axis' }, labels[i]));
  });
  // Monats- bzw. Jahresmarken je nach Länge
  const byYear = bars.length > 36;
  const every = byYear ? Math.max(1, Math.ceil((bars.length / 12) / Math.max(1, Math.floor((W - left - right) / 56)))) : Math.max(1, Math.ceil(bars.length / Math.max(1, Math.floor((W - left - right) / 64))));
  let yearCount = 0;
  bars.forEach((b, i) => {
    const cx = left + slot * (i + 0.5);
    const isJan = b.month.endsWith('-01');
    if (byYear ? isJan && (yearCount++ % every === 0) : i % every === 0) {
      svg.appendChild(el('text', { x: cx, y: H - 8, 'text-anchor': 'middle', class: 'st-axis' }, byYear ? b.month.slice(0, 4) : ctx.monthLabel(b.month)));
    }
    const y0 = y(0), y1 = y(b.value);
    svg.appendChild(el('rect', {
      x: cx - bw / 2, y: Math.min(y0, y1), width: bw, height: Math.max(1, Math.abs(y1 - y0)), rx: bw > 6 ? 2 : 0,
      class: `sx-bar${b.value < 0 ? ' neg' : ''}${b.partial ? ' partial' : ''}`
    }));
  });
  if (average != null) {
    svg.appendChild(el('line', { x1: left, x2: W - right, y1: y(average), y2: y(average), class: 'st-ref' }));
    svg.appendChild(el('text', { x: W - right - 4, y: y(average) - 5, 'text-anchor': 'end', class: 'st-value' }, `${ctx.avgLabel} ${ctx.num(Math.round(average), true)}`));
  }

  const tip = makeTip(box);
  const hit = el('rect', { x: left, y: top, width: W - left - right, height: H - top - bottom, fill: 'transparent' });
  hit.addEventListener('pointermove', (ev) => {
    const r = svg.getBoundingClientRect();
    const sx = ((ev.clientX - r.left) / r.width) * W;
    const i = Math.max(0, Math.min(bars.length - 1, Math.floor((sx - left) / slot)));
    const b = bars[i];
    const sign = b.value > 0 ? '+' : '';
    tip.show(ctx.monthLabel(b.month) + (b.partial ? ` (${ctx.partialLabel})` : ''), [`${sign}${ctx.num(b.value, true)}`], ev.clientX, ev.clientY);
  });
  hit.addEventListener('pointerleave', () => tip.hide());
  svg.appendChild(hit);
}
