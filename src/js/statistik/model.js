/**
 * ==========================================================================================
 * DATEI: statistik/model.js
 * ZWECK: Rechnungen der Statistikseite (/statistik/), ohne DOM: prüft stats/chronology.json der Pipeline
 *        (Taginfo-Chronologie, von der Pipeline täglich neu gebaut) und leitet daraus Bestand je Monat,
 *        Zuwachs, Jahresendstände, die Summe DACHLiLu und Abweichungen zur aktuellen Taginfo-Zählung ab.
 *
 * Aufbau der Datei (schema 1): start_month "JJJJ-MM", tags [{id,key,value}], regions [{id,name_de,name_en,group,
 * source,data_until}], series.<tag>.<region> {added: [Netto-Zuwachs je Monat ab start_month], total, stats_total}.
 * Die Reihen sind je Region unterschiedlich lang: sie enden im Monat ihres data_until.
 * ==========================================================================================
 */

export const SCHEMA = 1;
/** Länder der Summe DACHLiLu (Region-IDs der Datei). */
export const DACHLILU = ['de', 'at', 'ch', 'li', 'lu'];
export const DACHLILU_ID = 'dachlilu';
/** Abweichung Chronologie ↔ Taginfo-Zählung, ab der die Seite sie nennt (beides muss überschritten sein). */
export const GAP_MIN_ABS = 5;
export const GAP_MIN_SHARE = 0.02;

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** "JJJJ-MM" plus n Monate. */
export function monthAdd(month, n = 1) {
  const [y, m] = month.split('-').map(Number);
  const i = y * 12 + (m - 1) + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
}

const isInt = (v) => Number.isInteger(v);
const isDate = (v) => typeof v === 'string' && Number.isFinite(Date.parse(v));

/**
 * Prüft die Datei streng. Gibt eine Fehlerbeschreibung zurück oder null, wenn alles passt.
 * Jede Region braucht für jede Objektart eine Reihe; sonst zeigte die Seite still Lücken.
 */
export function validateChronology(doc) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return 'kein Objekt';
  if (doc.schema !== SCHEMA) return `schema ${doc.schema} statt ${SCHEMA}`;
  if (!MONTH_RE.test(doc.start_month || '')) return 'start_month fehlt';
  if (!isDate(doc.generated_at)) return 'generated_at fehlt';
  if (!Array.isArray(doc.tags) || !doc.tags.length) return 'tags fehlen';
  if (!Array.isArray(doc.regions) || !doc.regions.length) return 'regions fehlen';
  const ids = new Set();
  for (const r of doc.regions) {
    if (!r || typeof r.id !== 'string' || !r.id || ids.has(r.id)) return `Region ungültig: ${r && r.id}`;
    if (typeof r.name_de !== 'string' || typeof r.name_en !== 'string') return `Name fehlt: ${r.id}`;
    if (!isDate(r.data_until)) return `data_until fehlt: ${r.id}`;
    ids.add(r.id);
  }
  if (ids.has(DACHLILU_ID)) return `Region-ID ${DACHLILU_ID} ist reserviert`;
  if (!doc.series || typeof doc.series !== 'object') return 'series fehlen';
  for (const tag of doc.tags) {
    if (!tag || typeof tag.id !== 'string') return 'tag ohne id';
    const bucket = doc.series[tag.id];
    if (!bucket || typeof bucket !== 'object') return `series.${tag.id} fehlt`;
    for (const r of doc.regions) {
      const s = bucket[r.id];
      if (!s || !Array.isArray(s.added) || !s.added.length || !s.added.every(isInt)) return `${tag.id}/${r.id}: added fehlt`;
      if (!isInt(s.total) || !isInt(s.stats_total)) return `${tag.id}/${r.id}: total fehlt`;
      // Jede Reihe endet im Monat ihres eigenen Taginfo-Stands; data_until der Region ist der älteste ihrer Objektarten.
      // Liegt ein Monatswechsel zwischen zwei Abrufen, ist eine Reihe also einen Monat länger, nie aber kürzer als
      // data_until und nie länger als der Monat, in dem die Datei entstand.
      const end = monthAdd(doc.start_month, s.added.length - 1);
      if (end < r.data_until.slice(0, 7) || end > doc.generated_at.slice(0, 7)) return `${tag.id}/${r.id}: Länge passt nicht zu data_until`;
    }
  }
  return null;
}

/** Laufende Summe: Bestand am Ende jedes Monats. */
export function cumulative(added) {
  let sum = 0;
  return added.map((v) => (sum += v));
}

/** Liegt `iso` am letzten Tag seines Monats (UTC)? Dann ist der Monat vollständig erfasst. */
export function isMonthComplete(iso) {
  const d = new Date(iso);
  const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1));
  return next.getUTCMonth() !== d.getUTCMonth();
}

/**
 * Baut das Modell für die Seite: je Objektart und Region die Monatsreihe samt Bestand, dazu die Summe DACHLiLu
 * (nur wenn alle fünf Länder in der Datei stehen; sie endet beim ältesten Stand der fünf).
 * @returns {{generatedAt, startMonth, tags, regions: Array, series: Object}}
 */
export function buildModel(doc) {
  const regions = doc.regions.map((r) => ({ id: r.id, nameDe: r.name_de, nameEn: r.name_en, group: r.group || 'compare', source: r.source || '', dataUntil: r.data_until }));
  const byId = Object.fromEntries(regions.map((r) => [r.id, r]));
  const series = {};
  for (const tag of doc.tags) {
    const out = {};
    for (const r of regions) {
      const s = doc.series[tag.id][r.id];
      out[r.id] = makeSeries(doc.start_month, s.added, s.total, s.stats_total, r.dataUntil);
    }
    series[tag.id] = out;
  }
  const hasDach = DACHLILU.every((id) => byId[id]);
  if (hasDach) {
    const members = DACHLILU.map((id) => byId[id]);
    const until = members.map((r) => r.dataUntil).sort()[0];
    const insertAt = Math.max(...DACHLILU.map((id) => regions.indexOf(byId[id]))) + 1;
    regions.splice(insertAt, 0, { id: DACHLILU_ID, nameDe: 'DACHLiLu', nameEn: 'DACHLiLu', group: 'sum', source: '', dataUntil: until });
    for (const tag of doc.tags) {
      const n = Math.min(...DACHLILU.map((id) => series[tag.id][id].added.length));
      const added = Array.from({ length: n }, (_, i) => DACHLILU.reduce((a, id) => a + series[tag.id][id].added[i], 0));
      const statsTotal = DACHLILU.reduce((a, id) => a + series[tag.id][id].statsTotal, 0);
      series[tag.id][DACHLILU_ID] = makeSeries(doc.start_month, added, null, statsTotal, until);
    }
  }
  return {
    generatedAt: doc.generated_at,
    startMonth: doc.start_month,
    tags: doc.tags.map((t) => ({ id: t.id, key: t.key, value: t.value })),
    regions,
    series
  };
}

function makeSeries(startMonth, added, total, statsTotal, dataUntil) {
  const totals = cumulative(added);
  return {
    startMonth,
    added,
    totals,
    total: total ?? totals[totals.length - 1],
    statsTotal,
    endMonth: monthAdd(startMonth, added.length - 1),
    // Reicht die Reihe über den Monat des Regionsstands hinaus, läuft ihr letzter Monat noch
    lastComplete: monthAdd(startMonth, added.length - 1) === dataUntil.slice(0, 7) && isMonthComplete(dataUntil)
  };
}

/**
 * Bestand heute und Zuwachs der letzten zwölf Monatswerte (der letzte kann ein laufender Monat sein).
 * `total` ist die aktuelle Taginfo-Zählung (stats_total): sie passt zu Taginfo selbst und liegt näher an der Statusseite
 * als das Ende der Chronologie (die zählt nur Änderungen am Tag und liegt meist um wenige Promille darunter).
 * Der Zuwachs kommt aus der Chronologie, ab dem Monatsende vor den zwölf Werten: `since` ist der erste der zwölf Monate.
 */
export function latest(s) {
  const n = s.totals.length;
  const chronologyTotal = s.totals[n - 1];
  const before = n > 12 ? s.totals[n - 13] : 0;
  const change12 = chronologyTotal - before;
  return {
    total: Number.isInteger(s.statsTotal) ? s.statsTotal : chronologyTotal,
    chronologyTotal,
    change12,
    change12Pct: before > 0 ? (100 * change12) / before : null,
    since: monthAdd(s.startMonth, Math.max(0, n - 12))
  };
}

/** Anteil am weltweiten Bestand in Prozent (null ohne Weltwert). */
export function shareOfWorld(model, tagId, regionId) {
  const world = model.series[tagId].world;
  const worldTotal = world ? latest(world).total : 0;
  if (!worldTotal) return null;
  return (100 * latest(model.series[tagId][regionId]).total) / worldTotal;
}

/** Ab welchem Index die Reihe zum ersten Mal etwas enthält (für die Zeitachse). */
export function firstNonZero(s) {
  const i = s.totals.findIndex((v) => v !== 0);
  return i < 0 ? s.totals.length - 1 : i;
}

/**
 * Monatlicher Zuwachs der letzten `months` Monate (0 = alles) mit Mittel der letzten zwölf vollständigen Monate.
 * @returns {{bars: Array<{month, value, partial}>, average: number|null}}
 */
export function monthlyBars(s, months) {
  const all = s.added.map((value, i) => ({ month: monthAdd(s.startMonth, i), value, partial: i === s.added.length - 1 && !s.lastComplete }));
  const start = months > 0 ? Math.max(0, all.length - months) : firstNonZero(s);
  const full = all.filter((b) => !b.partial).slice(-12);
  return {
    bars: all.slice(start),
    average: full.length ? full.reduce((a, b) => a + b.value, 0) / full.length : null
  };
}

/** Bestand zum Jahresende je Region; das laufende Jahr mit dem neuesten Monat. Neueste Jahre zuerst. */
export function yearEnd(model, tagId, regionIds) {
  const years = new Map();
  for (const id of regionIds) {
    const s = model.series[tagId][id];
    if (!s) continue;
    s.totals.forEach((v, i) => {
      const month = monthAdd(s.startMonth, i);
      const y = Number(month.slice(0, 4));
      if (!years.has(y)) years.set(y, { year: y, values: {}, months: {} });
      const row = years.get(y);
      row.values[id] = v; // spätere Monate überschreiben frühere: am Ende steht Dezember bzw. der neueste Monat
      row.months[id] = month;
    });
  }
  return [...years.values()].sort((a, b) => b.year - a.year);
}

/**
 * Regionen, deren Chronologie spürbar von der aktuellen Taginfo-Zählung abweicht (z. B. Liechtenstein-Wachen: Geofabrik-
 * Chronologie 0, Zählung 12). Die Seite nennt sie, statt still einen der beiden Werte zu zeigen.
 */
export function chronologyGaps(model, tagId) {
  const out = [];
  for (const r of model.regions) {
    if (r.id === DACHLILU_ID) continue;
    const s = model.series[tagId][r.id];
    const diff = Math.abs(s.total - s.statsTotal);
    if (diff > GAP_MIN_ABS && diff > GAP_MIN_SHARE * Math.max(s.total, s.statsTotal)) {
      out.push({ id: r.id, chronology: s.total, stats: s.statsTotal });
    }
  }
  return out;
}

/** Ältester und neuester Stand der Länder (ohne „weltweit“ und die Summe). */
export function countryDataRange(model) {
  const dates = model.regions.filter((r) => r.group !== 'world' && r.group !== 'sum').map((r) => r.dataUntil).sort();
  return dates.length ? { oldest: dates[0], newest: dates[dates.length - 1] } : null;
}
