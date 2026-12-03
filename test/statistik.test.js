import { describe, it, expect, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { Config } from '../src/js/config.js';
import {
  DACHLILU, DACHLILU_ID, buildModel, chronologyGaps, countryDataRange, cumulative, isMonthComplete, latest, monthAdd,
  monthlyBars, shareOfWorld, validateChronology, yearEnd
} from '../src/js/statistik/model.js';
import { CHRONOLOGY_PATH, loadChronology } from '../src/js/statistik/load.js';
import { LANGS, TEXTS, fill, formatMonth } from '../src/js/statistik/texts.js';
import { logTicks, niceTicks } from '../src/js/statistik/charts.js';

const html = readFileSync(resolve(__dirname, '../statistik/index.html'), 'utf8');

/** Kleine Datei im Aufbau von stats/chronology.json: Start 2024-11, Welt bis 2026-02, Länder bis 2026-01. */
function makeDoc(over = {}) {
  const regions = [
    { id: 'world', name_de: 'Weltweit', name_en: 'Worldwide', group: 'world', data_until: '2026-02-02T01:00:00Z' },
    ...DACHLILU.map((id) => ({ id, name_de: id.toUpperCase(), name_en: id.toUpperCase(), group: 'dachlilu', data_until: id === 'li' ? '2026-01-30T12:45:00Z' : '2026-01-31T21:26:00Z' })),
    { id: 'fr', name_de: 'Frankreich', name_en: 'France', group: 'compare', data_until: '2026-01-31T21:26:00Z' }
  ];
  const len = (r) => (r.id === 'world' ? 16 : 15); // 2024-11 .. 2026-02 bzw. .. 2026-01
  const series = {};
  for (const tag of ['hydrant', 'station', 'aed']) {
    series[tag] = {};
    for (const r of regions) {
      const added = Array.from({ length: len(r) }, (_, i) => (r.id === 'world' ? 100 : 10) + i);
      const total = added.reduce((a, b) => a + b, 0);
      series[tag][r.id] = { added, total, stats_total: total };
    }
  }
  return {
    schema: 1, generated_at: '2026-02-02T04:30:01Z', start_month: '2024-11',
    tags: [{ id: 'hydrant', key: 'emergency', value: 'fire_hydrant' }, { id: 'station', key: 'amenity', value: 'fire_station' }, { id: 'aed', key: 'emergency', value: 'defibrillator' }],
    regions, series, ...over
  };
}

describe('Statistik: Prüfung der Datei', () => {
  it('nimmt eine vollständige Datei an', () => {
    expect(validateChronology(makeDoc())).toBeNull();
  });

  it('lehnt falsches Schema, fehlende Reihen und unpassende Längen ab', () => {
    expect(validateChronology(makeDoc({ schema: 2 }))).toMatch(/schema/);
    const missing = makeDoc();
    delete missing.series.aed.lu;
    expect(validateChronology(missing)).toMatch(/aed\/lu/);
    const short = makeDoc();
    short.series.hydrant.de.added.pop();
    expect(validateChronology(short)).toMatch(/Länge/);
    const frac = makeDoc();
    frac.series.station.fr.added[0] = 1.5;
    expect(validateChronology(frac)).toMatch(/added/);
    expect(validateChronology(null)).toBeTruthy();
    expect(validateChronology([])).toBeTruthy();
  });

  it('nimmt eine Reihe an, die einen Monat über data_until der Region hinausreicht (Monatswechsel zwischen Abrufen)', () => {
    const doc = makeDoc();
    doc.series.station.fr.added.push(3); // fr steht auf 31.1., Datei vom 2.2.: Februar zulässig
    expect(validateChronology(doc)).toBeNull();
    const s = buildModel(doc).series.station.fr;
    expect(s.endMonth).toBe('2026-02');
    expect(s.lastComplete).toBe(false);
    doc.series.station.fr.added.push(3); // März liegt nach der Erstellung der Datei
    expect(validateChronology(doc)).toMatch(/Länge/);
  });

  it('reserviert die Kennung der Summe DACHLiLu', () => {
    const doc = makeDoc();
    doc.regions[6] = { ...doc.regions[6], id: DACHLILU_ID };
    doc.series.hydrant[DACHLILU_ID] = doc.series.hydrant.fr;
    expect(validateChronology(doc)).toMatch(/reserviert/);
  });
});

describe('Statistik: Modell', () => {
  it('monthAdd und cumulative', () => {
    expect(monthAdd('2007-10', 3)).toBe('2008-01');
    expect(monthAdd('2008-01', -1)).toBe('2007-12');
    expect(cumulative([3, -1, 0, 2])).toEqual([3, 2, 2, 4]);
  });

  it('isMonthComplete: nur am letzten Tag des Monats', () => {
    expect(isMonthComplete('2026-11-30T21:26:16Z')).toBe(true);
    expect(isMonthComplete('2026-12-02T00:59:36Z')).toBe(false);
    expect(isMonthComplete('2024-02-29T10:00:00Z')).toBe(true);
  });

  it('fügt die Summe DACHLiLu nach den fünf Ländern ein, mit dem ältesten Stand', () => {
    const m = buildModel(makeDoc());
    expect(m.regions.map((r) => r.id)).toEqual(['world', ...DACHLILU, DACHLILU_ID, 'fr']);
    const sum = m.series.hydrant[DACHLILU_ID];
    expect(sum.added[0]).toBe(5 * 10);
    expect(sum.total).toBe(DACHLILU.reduce((a, id) => a + m.series.hydrant[id].total, 0));
    expect(m.regions.find((r) => r.id === DACHLILU_ID).dataUntil).toBe('2026-01-30T12:45:00Z');
  });

  it('ohne alle fünf Länder keine Summe', () => {
    const doc = makeDoc();
    doc.regions = doc.regions.filter((r) => r.id !== 'li');
    expect(buildModel(doc).regions.some((r) => r.id === DACHLILU_ID)).toBe(false);
  });

  it('latest: Zuwachs der letzten zwölf Monatswerte', () => {
    const s = buildModel(makeDoc()).series.hydrant.fr; // 15 Monate: 10..24
    const l = latest(s);
    expect(l.total).toBe(s.totals[14]);
    expect(l.change12).toBe(s.totals[14] - s.totals[2]);
    expect(l.change12Pct).toBeCloseTo((100 * l.change12) / s.totals[2]);
    expect(l.since).toBe('2025-02');
  });

  it('latest: Bestand heute ist die Taginfo-Zählung, der Zuwachs kommt aus der Chronologie', () => {
    const doc = makeDoc();
    doc.series.station.li = { ...doc.series.station.li, added: doc.series.station.li.added.map(() => 0), total: 0, stats_total: 12 };
    doc.series.hydrant.fr.stats_total += 700;
    const m = buildModel(doc);
    const li = latest(m.series.station.li);
    expect(li).toMatchObject({ total: 12, chronologyTotal: 0, change12: 0 });
    const fr = latest(m.series.hydrant.fr);
    expect(fr.total - fr.chronologyTotal).toBe(700);
    // Die Summe DACHLiLu nimmt die Zählungen der fünf Länder
    expect(latest(m.series.station[DACHLILU_ID]).total).toBe(DACHLILU.reduce((a, id) => a + m.series.station[id].statsTotal, 0));
    expect(shareOfWorld(m, 'hydrant', 'fr')).toBeCloseTo((100 * fr.total) / latest(m.series.hydrant.world).total);
  });

  it('shareOfWorld', () => {
    const m = buildModel(makeDoc());
    expect(shareOfWorld(m, 'hydrant', 'world')).toBe(100);
    expect(shareOfWorld(m, 'hydrant', 'fr')).toBeCloseTo((100 * m.series.hydrant.fr.total) / m.series.hydrant.world.total);
  });

  it('monthlyBars: laufender Monat blass, Schnitt nur aus vollständigen Monaten', () => {
    const m = buildModel(makeDoc());
    const world = monthlyBars(m.series.hydrant.world, 24); // Stand 2.2.: Februar läuft noch
    expect(world.bars).toHaveLength(16);
    expect(world.bars.at(-1)).toMatchObject({ month: '2026-02', partial: true });
    const full = m.series.hydrant.world.added.slice(-13, -1);
    expect(world.average).toBeCloseTo(full.reduce((a, b) => a + b, 0) / 12);
    const fr = monthlyBars(m.series.hydrant.fr, 6); // Stand 31.1.: Januar ist vollständig
    expect(fr.bars).toHaveLength(6);
    expect(fr.bars.at(-1).partial).toBe(false);
  });

  it('yearEnd: Dezember bzw. neuester Monat, neueste Jahre zuerst', () => {
    const m = buildModel(makeDoc());
    const rows = yearEnd(m, 'hydrant', ['de', 'world']);
    expect(rows.map((r) => r.year)).toEqual([2026, 2025, 2024]);
    expect(rows[1].values.de).toBe(m.series.hydrant.de.totals[13]); // 2025-12
    expect(rows[0].months.world).toBe('2026-02');
  });

  it('chronologyGaps nennt deutliche Abweichungen zur Taginfo-Zählung', () => {
    const doc = makeDoc();
    doc.series.station.li = { ...doc.series.station.li, added: doc.series.station.li.added.map(() => 0), total: 0, stats_total: 12 };
    doc.series.station.fr.stats_total += 3; // klein: nicht nennen
    const gaps = chronologyGaps(buildModel(doc), 'station');
    expect(gaps).toEqual([{ id: 'li', chronology: 0, stats: 12 }]);
  });

  it('countryDataRange ohne Welt und Summe', () => {
    expect(countryDataRange(buildModel(makeDoc()))).toEqual({ oldest: '2026-01-30T12:45:00Z', newest: '2026-01-31T21:26:00Z' });
  });
});

describe('Statistik: Laden', () => {
  it('lädt die Datei von der Pipeline-Adresse der Karte', async () => {
    const fetcher = vi.fn(async () => makeDoc());
    const m = await loadChronology(fetcher);
    expect(fetcher.mock.calls[0][0]).toBe(`${Config.pipeline.url}/${CHRONOLOGY_PATH}`);
    expect(m.regions).toHaveLength(8);
  });

  it('wirft bei ungültiger Datei', async () => {
    await expect(loadChronology(async () => ({ schema: 1 }))).rejects.toThrow(/ungültig/);
  });
});

describe('Statistik: Diagramm-Achsen', () => {
  it('niceTicks und logTicks', () => {
    expect(niceTicks(0, 920798, 5)).toEqual([0, 200000, 400000, 600000, 800000]);
    expect(niceTicks(-2500, 10000, 4)).toEqual([-5000, 0, 5000, 10000]);
    expect(Object.is(niceTicks(-1, 4, 4)[1], 0)).toBe(true);
    expect(logTicks(85, 2587292)).toEqual([10, 100, 1000, 10000, 100000, 1000000]);
  });
});

describe('Statistik: keine Betriebsdetails der Pipeline im öffentlichen Repo (AGENTS.md)', () => {
  it('nennt weder Jobnamen noch Uhrzeit des Laufs', () => {
    const dir = resolve(__dirname, '../src/js/statistik');
    const files = [...readdirSync(dir).map((f) => resolve(dir, f)), resolve(__dirname, '../statistik/index.html'), resolve(__dirname, '../CLAUDE.md')];
    for (const f of files) {
      const text = readFileSync(f, 'utf8');
      expect(text, f).not.toMatch(/update-stats/);
    }
    for (const lang of LANGS) for (const [k, v] of Object.entries(TEXTS[lang])) expect(v, `${lang}:${k}`).not.toMatch(/\d{1,2}:\d{2}\s*UTC/);
  });
});

describe('Statistik: HTML, CSP und Texte', () => {
  const csp = {};
  for (const part of html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]*)"/i)[1].split(';')) {
    const [name, ...values] = part.trim().split(/\s+/);
    if (name) csp[name] = values;
  }

  it('lädt nur eigene Skripte und Daten nur von der Pipeline', () => {
    expect(csp['script-src']).toEqual(["'self'"]);
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>\s*\S/);
    expect(csp['connect-src'].filter((s) => s.startsWith('https://'))).toEqual([Config.pipeline.url]);
  });

  it('hat für jeden data-i18n-Schlüssel einen Text in beiden Sprachen', () => {
    const keys = [...html.matchAll(/data-i18n(?:-aria)?="([^"]+)"/g)].map((m) => m[1]);
    expect(keys.length).toBeGreaterThan(20);
    for (const lang of LANGS) for (const k of keys) expect(TEXTS[lang][k], `${lang}:${k}`).toBeTruthy();
  });

  it('Deutsch und Englisch haben dieselben Schlüssel und dieselben Platzhalter', () => {
    expect(Object.keys(TEXTS.en).sort()).toEqual(Object.keys(TEXTS.de).sort());
    const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const k of Object.keys(TEXTS.de)) expect(holes(TEXTS.en[k]), k).toEqual(holes(TEXTS.de[k]));
  });

  it('fill und formatMonth', () => {
    expect(fill('{a} und {b}', { a: 1 })).toBe('1 und {b}');
    expect(formatMonth('2026-03', 'de')).toBe('März 2026');
    expect(formatMonth('2026-03', 'en')).toBe('Mar 2026');
  });

  it('die Statusseite verlinkt die Statistik und umgekehrt', () => {
    const status = readFileSync(resolve(__dirname, '../status/index.html'), 'utf8');
    expect(status).toContain('href="/statistik/"');
    expect(html).toContain('href="/status/"');
  });

  it('ist ein Einstieg im Vite-Build', () => {
    const vite = readFileSync(resolve(__dirname, '../vite.config.mjs'), 'utf8');
    expect(vite).toContain("'./statistik/index.html'");
  });
});
