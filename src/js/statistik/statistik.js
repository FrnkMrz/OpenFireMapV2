/**
 * ==========================================================================================
 * DATEI: statistik/statistik.js
 * ZWECK: Einstieg der Statistikseite (/statistik/): lädt stats/chronology.json (load.js), rechnet (model.js) und
 *        zeichnet Einleitung, Kennzahlen, Verlauf, Zuwachs je Monat und zwei Tabellen in Deutsch oder Englisch.
 *        Die Datei ändert sich einmal am Tag; die Seite lädt sie darum nur beim Öffnen (und auf „Erneut versuchen“).
 * ==========================================================================================
 */

import { loadChronology } from './load.js';
import { DACHLILU, DACHLILU_ID, chronologyGaps, countryDataRange, latest, monthAdd, monthlyBars, shareOfWorld, yearEnd } from './model.js';
import { LANGS, LANG_KEY, TEXTS, createFormatters, detectLang, fill, formatMonth, regionName } from './texts.js';
import { renderBars, renderLines } from './charts.js';

const $ = (s) => document.querySelector(s);
const PALETTE = ['--c1', '--c2', '--c3', '--c4', '--c5', '--c6', '--c7', '--c8'].map((v) => `var(${v})`);
const KPI_REGIONS = ['world', DACHLILU_ID, 'de', 'at', 'ch'];
const YEAR_REGIONS = [...DACHLILU, DACHLILU_ID, 'world'];
const OBJECTS = ['hydrant', 'station', 'aed'];

function readStored() { try { return localStorage.getItem(LANG_KEY); } catch { return null; } }
function storeLang(lang) { try { localStorage.setItem(LANG_KEY, lang); } catch { /* Speicher gesperrt: Wahl gilt nur für diesen Besuch */ } }

const params = new URLSearchParams(location.search);
const S = {
  lang: detectLang({ search: location.search, stored: readStored(), browser: navigator.language }),
  obj: OBJECTS.includes(params.get('obj')) ? params.get('obj') : 'hydrant',
  model: null,
  selected: new Set(['de', 'at', 'ch', 'fr', 'pl', 'us']),
  log: false,
  barRegion: 'de',
  range: 24,
  sort: { k: 'total', dir: -1 }
};

const t = (k) => TEXTS[S.lang][k];
const fmt = () => createFormatters(S.lang);
const regionById = (id) => S.model.regions.find((r) => r.id === id);
const rname = (id) => regionName(regionById(id), S.lang);
const series = (id) => S.model.series[S.obj][id];
const pct = (v, digits = 1) => (v == null ? '—' : `${new Intl.NumberFormat(S.lang === 'de' ? 'de-DE' : 'en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v)} %`);
const signed = (v) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${fmt().int(Math.abs(v))}`;

function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (v != null) node.setAttribute(k, v);
  }
  node.append(...children.filter((c) => c != null));
  return node;
}

// -- Texte ---------------------------------------------------------------------------------

function applyTexts() {
  document.documentElement.lang = S.lang;
  document.title = t('doc_title');
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll('[data-i18n-aria]').forEach((el) => { el.setAttribute('aria-label', t(el.dataset.i18nAria)); });
  document.querySelectorAll('.st-lang button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === S.lang)));
  document.querySelectorAll('.sx-obj button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.obj === S.obj)));
  document.querySelectorAll('#sx-scale button').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.scale === 'log') === S.log)));
  document.querySelectorAll('#sx-range button').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.range) === S.range)));
}

// -- Abschnitte ----------------------------------------------------------------------------

/** Einleitender Satz mit den wichtigsten Zahlen; Teile, deren Region fehlt, entfallen nicht still, sondern zeigen „—“. */
function renderLede() {
  const f = fmt();
  const val = (id, fn) => (regionById(id) ? fn(id) : '—');
  const total = (id) => f.int(latest(series(id)).total);
  const share = (id) => pct(shareOfWorld(S.model, S.obj, id));
  const chg = (id) => f.int(latest(series(id)).change12);
  const parts = {
    world: val('world', total), obj: t(`l_${S.obj}`), dach: val(DACHLILU_ID, total), dachShare: val(DACHLILU_ID, share),
    de: val('de', total), deShare: val('de', share), worldChg: val('world', chg), deChg: val('de', chg)
  };
  // Zahlen fett, ohne innerHTML: Text an den Platzhaltern aufteilen
  const out = [];
  let rest = t('lede');
  for (const m of t('lede').matchAll(/\{(\w+)\}/g)) {
    const [before, after] = rest.split(m[0]);
    out.push(before, m[1] === 'obj' ? parts.obj : h('b', {}, parts[m[1]]));
    rest = after;
  }
  out.push(rest);
  $('#sx-lede').replaceChildren(...out);
  const world = regionById('world');
  const range = countryDataRange(S.model);
  $('#sx-stand').textContent = fill(t('stand'), {
    world: world ? f.dt(world.dataUntil) : '—',
    countries: range ? f.dt(range.oldest) : '—'
  });
}

function renderKpis() {
  const f = fmt();
  $('#sx-kpis').replaceChildren(...KPI_REGIONS.filter(regionById).map((id) => {
    const l = latest(series(id));
    return h('div', { class: 'st-card st-kpi' },
      h('div', { class: 'st-label' }, rname(id)),
      h('div', { class: 'st-big' }, f.int(l.total)),
      h('div', { class: 'st-label' }, `${signed(l.change12)} ${t('k_in12')}${l.change12Pct != null ? ` (${l.change12Pct >= 0 ? '+' : ''}${pct(l.change12Pct)})` : ''}`));
  }));
}

/** Farbe je gewählter Region: nach Reihenfolge der Regionen, damit sie beim Umschalten der Objektart gleich bleibt. */
function colorMap() {
  const ids = S.model.regions.map((r) => r.id).filter((id) => S.selected.has(id));
  return Object.fromEntries(ids.map((id, i) => [id, PALETTE[i % PALETTE.length]]));
}

function renderChips() {
  const colors = colorMap();
  $('#sx-regions').replaceChildren(...S.model.regions.map((r) => {
    const on = S.selected.has(r.id);
    const sw = h('i', { class: 'sw' });
    if (on) sw.style.background = colors[r.id];
    return h('button', { type: 'button', class: 'sx-chip', 'data-r': r.id, 'aria-pressed': String(on), title: r.id === DACHLILU_ID ? t('g_sum') : null }, sw, regionName(r, S.lang));
  }));
}

function renderLineChart() {
  const f = fmt();
  const colors = colorMap();
  const lines = S.model.regions.filter((r) => S.selected.has(r.id)).map((r) => ({ id: r.id, label: regionName(r, S.lang), color: colors[r.id], values: series(r.id).totals }));
  const longest = Math.max(...S.model.regions.map((r) => series(r.id).totals.length));
  const months = Array.from({ length: longest }, (_, i) => monthAdd(S.model.startMonth, i));
  // Zeitachse ab dem ersten Monat, in dem eine gewählte Region etwas enthält
  const firsts = lines.map((l) => l.values.findIndex((v) => v > 0)).filter((i) => i >= 0);
  const from = Math.min(months.length - 2, Math.max(0, firsts.length ? Math.min(...firsts) - 1 : 0));
  renderLines($('#sx-lines'), lines, {
    months, from, log: S.log, width: $('#sx-lines').clientWidth,
    monthLabel: (m) => formatMonth(m, S.lang),
    num: (v, exact) => (exact ? f.int(v) : f.compact(v)),
    aria: t('tl_aria'), empty: t('tl_none')
  });
}

function renderBarSelect() {
  const sel = $('#sx-bar-region');
  if (!regionById(S.barRegion)) S.barRegion = S.model.regions[0].id;
  sel.replaceChildren(...S.model.regions.map((r) => h('option', { value: r.id }, regionName(r, S.lang))));
  sel.value = S.barRegion;
}

function renderBarChart() {
  const f = fmt();
  const { bars, average } = monthlyBars(series(S.barRegion), S.range);
  renderBars($('#sx-bars'), bars, average, {
    width: $('#sx-bars').clientWidth,
    num: (v, exact) => (exact ? f.int(v) : f.compact(v)),
    monthLabel: (m) => formatMonth(m, S.lang),
    aria: fill(t('bar_aria'), { region: rname(S.barRegion) }),
    avgLabel: t('bar_avg'), partialLabel: t('bar_partial')
  });
}

const CMP_COLS = [
  { k: 'name', label: 'c_region', left: true },
  { k: 'total', label: 'c_total' },
  { k: 'change12', label: 'c_chg' },
  { k: 'change12Pct', label: 'c_pct' },
  { k: 'share', label: 'c_share' },
  { k: 'until', label: 'c_until' }
];

function renderCompare() {
  const f = fmt();
  const rows = S.model.regions.map((r) => {
    const l = latest(series(r.id));
    return { id: r.id, name: regionName(r, S.lang), total: l.total, change12: l.change12, change12Pct: l.change12Pct, share: shareOfWorld(S.model, S.obj, r.id), until: r.dataUntil, dach: r.id === DACHLILU_ID };
  });
  const { k, dir } = S.sort;
  rows.sort((a, b) => {
    const va = a[k], vb = b[k];
    if (va == null && vb == null) return 0;
    if (va == null) return 1;
    if (vb == null) return -1;
    return (typeof va === 'string' ? va.localeCompare(vb, S.lang) : va - vb) * dir;
  });
  const table = $('#sx-cmp');
  const thead = table.querySelector('thead');
  const focusedKey = thead.contains(document.activeElement) ? document.activeElement.dataset.k : null;
  thead.replaceChildren(h('tr', {}, ...CMP_COLS.map((c) => h('th', {
    scope: 'col', class: c.left ? 'l' : null, 'aria-sort': c.k === k ? (dir > 0 ? 'ascending' : 'descending') : 'none'
  }, h('button', { type: 'button', 'data-k': c.k }, t(c.label))))));
  if (focusedKey) thead.querySelector(`button[data-k="${focusedKey}"]`)?.focus();
  table.querySelector('tbody').replaceChildren(...rows.map((r) => h('tr', { 'data-key': r.id, class: r.dach ? 'sx-dach' : null },
    h('th', { scope: 'row', class: `l${r.dach ? ' sx-dach' : ''}`, title: r.dach ? t('g_sum') : null }, r.name),
    h('td', {}, f.int(r.total)),
    h('td', {}, signed(r.change12)),
    h('td', {}, r.change12Pct == null ? '—' : `${r.change12Pct >= 0 ? '+' : ''}${pct(r.change12Pct)}`),
    h('td', {}, pct(r.share, r.share != null && r.share < 1 ? 2 : 1)),
    h('td', {}, f.dt(r.until)))));
}

function renderYears() {
  const f = fmt();
  const ids = YEAR_REGIONS.filter(regionById);
  const hasShare = regionById('de') && regionById('world');
  const table = $('#sx-years');
  table.querySelector('thead').replaceChildren(h('tr', {},
    h('th', { scope: 'col', class: 'l' }, t('c_year')),
    ...ids.map((id) => h('th', { scope: 'col', class: id === DACHLILU_ID ? 'sx-dach' : null }, rname(id))),
    hasShare ? h('th', { scope: 'col' }, t('c_deShare')) : null));
  const years = yearEnd(S.model, S.obj, ids);
  table.querySelector('tbody').replaceChildren(...years.map((y) => h('tr', {},
    h('th', { scope: 'row', class: 'l' }, String(y.year)),
    ...ids.map((id) => h('td', { class: id === DACHLILU_ID ? 'sx-dach' : null }, y.values[id] == null ? '—' : f.int(y.values[id]))),
    hasShare ? h('td', {}, y.values.world > 0 && y.values.de != null ? pct((100 * y.values.de) / y.values.world) : '—') : null)));
}

function renderNotes() {
  const f = fmt();
  const gaps = chronologyGaps(S.model, S.obj);
  $('#sx-gap').textContent = gaps.length
    ? fill(t('n_gap'), { list: gaps.map((g) => fill(t('n_gap_item'), { region: rname(g.id), chronology: f.int(g.chronology), stats: f.int(g.stats) })).join(', ') })
    : '';
  $('#sx-built').textContent = `${t('built')}${f.dt(S.model.generatedAt)} UTC`;
}

function renderCharts() {
  renderLineChart();
  renderBarChart();
}

function renderAll() {
  applyTexts();
  if (!S.model) return;
  renderLede();
  renderKpis();
  renderChips();
  renderBarSelect();
  renderCharts();
  renderCompare();
  renderYears();
  renderNotes();
}

// -- Laden ---------------------------------------------------------------------------------

async function load() {
  try {
    S.model = await loadChronology();
    for (const id of [...S.selected]) if (!regionById(id)) S.selected.delete(id);
    $('#st-loading').hidden = true;
    $('#st-error').hidden = true;
    $('#st-content').hidden = false;
    renderAll();
  } catch (err) {
    console.warn('[Statistik] Laden fehlgeschlagen:', err);
    $('#st-loading').hidden = true;
    $('#st-error').hidden = false;
  }
}

function init() {
  applyTexts();
  document.querySelectorAll('.st-lang button').forEach((b) => b.addEventListener('click', () => {
    S.lang = LANGS.includes(b.dataset.lang) ? b.dataset.lang : S.lang;
    storeLang(S.lang);
    renderAll();
  }));
  document.querySelectorAll('.sx-obj button').forEach((b) => b.addEventListener('click', () => {
    S.obj = b.dataset.obj;
    // Objektart in die Adresse, damit ein Link auf Wachen oder Defibrillatoren zeigen kann
    const url = new URL(location.href);
    if (S.obj === 'hydrant') url.searchParams.delete('obj'); else url.searchParams.set('obj', S.obj);
    history.replaceState(null, '', url);
    renderAll();
  }));
  $('#sx-regions').addEventListener('click', (e) => {
    const id = e.target.closest('button[data-r]')?.dataset.r;
    if (!id || !S.model) return;
    if (S.selected.has(id)) S.selected.delete(id); else S.selected.add(id);
    renderChips();
    $(`#sx-regions button[data-r="${id}"]`)?.focus();
    renderLineChart();
  });
  document.querySelectorAll('#sx-scale button').forEach((b) => b.addEventListener('click', () => {
    S.log = b.dataset.scale === 'log';
    applyTexts();
    if (S.model) renderLineChart();
  }));
  document.querySelectorAll('#sx-range button').forEach((b) => b.addEventListener('click', () => {
    S.range = Number(b.dataset.range);
    applyTexts();
    if (S.model) renderBarChart();
  }));
  $('#sx-bar-region').addEventListener('change', (e) => { S.barRegion = e.target.value; if (S.model) renderBarChart(); });
  $('#sx-cmp').addEventListener('click', (e) => {
    const k = e.target.closest('button[data-k]')?.dataset.k;
    if (!k || !S.model) return;
    if (S.sort.k === k) S.sort.dir = -S.sort.dir;
    else S.sort = { k, dir: k === 'name' ? 1 : -1 };
    renderCompare();
  });
  $('#st-retry').addEventListener('click', () => {
    $('#st-error').hidden = true;
    $('#st-loading').hidden = false;
    load();
  });

  // Diagramme an die Breite anpassen (nur bei Breitenänderung neu zeichnen)
  let lastWidth = 0;
  new ResizeObserver(() => {
    const w = $('#st-content').clientWidth;
    if (!S.model || !w || w === lastWidth) return;
    lastWidth = w;
    renderCharts();
  }).observe($('#st-content'));

  load();
}

init();
