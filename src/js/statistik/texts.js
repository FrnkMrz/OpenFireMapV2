/**
 * ==========================================================================================
 * DATEI: statistik/texts.js
 * ZWECK: Texte (Deutsch/Englisch) und Monatsformate der Statistikseite (/statistik/).
 *
 * Sprache und Zahlen-/Datumsformate teilt sich die Seite mit der Statusseite (status/texts.js): dieselbe Wahl unter
 * `ofm_status_lang`, damit ein Wechsel zwischen den beiden Seiten die Sprache behält.
 * ==========================================================================================
 */

export { LANGS, LANG_KEY, detectLang, createFormatters } from '../status/texts.js';

const MON_DE = ['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sep.', 'Okt.', 'Nov.', 'Dez.'];
const MON_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "JJJJ-MM" lesbar: "Nov. 2026" bzw. "Nov 2026". */
export function formatMonth(month, lang) {
  const [y, m] = month.split('-').map(Number);
  return `${(lang === 'de' ? MON_DE : MON_EN)[m - 1]} ${y}`;
}

/** Name einer Region in der gewählten Sprache. */
export function regionName(region, lang) {
  return lang === 'en' ? region.nameEn : region.nameDe;
}

export const TEXTS = {
  de: {
    doc_title: 'Statistik – OpenFireMap',
    skip: 'Zum Inhalt springen',
    back: '← Zur Karte',
    to_status: 'Pipeline-Status',
    title: 'Feuerwehr-Objekte in OpenStreetMap',
    sub: 'Wie viele Hydranten, Feuerwachen und Defibrillatoren in OpenStreetMap erfasst sind und wie der Bestand seit 2007 gewachsen ist: weltweit, in Deutschland, Österreich, der Schweiz, Liechtenstein und Luxemburg sowie in einigen Vergleichsländern.',
    lang_label: 'Sprache',
    obj_label: 'Objektart',
    o_hydrant: 'Hydranten',
    o_station: 'Feuerwachen',
    o_aed: 'Defibrillatoren',
    l_hydrant: 'Hydranten',
    l_station: 'Feuerwachen',
    l_aed: 'Defibrillatoren',
    loading: 'Daten werden geladen …',
    error: 'Die Statistik konnte nicht geladen werden.',
    retry: 'Erneut versuchen',
    lede: 'Weltweit sind {world} {obj} in OpenStreetMap erfasst. {dach} davon liegen in Deutschland, Österreich, der Schweiz, Liechtenstein und Luxemburg ({dachShare} des Weltbestands), allein in Deutschland {de} ({deShare}). In den letzten zwölf Monaten kamen weltweit {worldChg} hinzu, in Deutschland {deChg}.',
    stand: 'Weltweit: Taginfo, Stand {world} UTC · Länder: Taginfo der Geofabrik, Stand {countries} UTC',
    k_in12: 'in 12 Monaten',
    k_since: 'seit {month}',
    tl_title: 'Bestand im Verlauf',
    tl_desc: 'Anzahl am Monatsende. Regionen an- und abwählen; die logarithmische Achse macht kleine Länder neben dem Weltbestand lesbar.',
    tl_regions: 'Regionen im Verlauf',
    tl_scale: 'Achse',
    tl_lin: 'Linear',
    tl_log: 'Logarithmisch',
    tl_aria: 'Liniendiagramm: Bestand am Monatsende je gewählter Region. Die Zahlen stehen auch in der Tabelle „Bestand zum Jahresende“.',
    tl_none: 'Keine Region gewählt.',
    bar_title: 'Zuwachs je Monat',
    bar_desc: 'Neu erfasste minus gelöschte Objekte im Monat. Die gestrichelte Linie ist der Schnitt der letzten zwölf vollständigen Monate; ein blasser letzter Balken ist ein laufender Monat.',
    bar_region: 'Region',
    bar_range: 'Zeitraum',
    r_24: '24 Monate',
    r_120: '10 Jahre',
    r_all: 'Gesamter Zeitraum',
    bar_aria: 'Säulendiagramm: Zuwachs je Monat für {region}.',
    bar_avg: 'Ø 12 Monate',
    bar_partial: 'laufender Monat',
    cmp_title: 'Regionen im Vergleich',
    cmp_desc: 'Bestand heute, Zuwachs in den letzten zwölf Monaten und Anteil am weltweiten Bestand. Spaltenköpfe sortieren.',
    cmp_caption: 'Regionen im Vergleich',
    c_region: 'Region',
    c_total: 'Bestand',
    c_chg: 'Zuwachs 12 Monate',
    c_pct: 'in %',
    c_share: 'Anteil weltweit',
    c_until: 'Stand (UTC)',
    yr_title: 'Bestand zum Jahresende',
    yr_desc: 'Werte aus dem Verlauf (Taginfo-Chronologie). Das laufende Jahr zeigt den neuesten Monatsstand. Anteil DE: Deutschland in Prozent des weltweiten Bestands im selben Jahr.',
    yr_caption: 'Bestand zum Jahresende',
    c_year: 'Jahr',
    c_deShare: 'Anteil DE',
    n_osm: 'Gezählt werden Objekte in OpenStreetMap, nicht die tatsächlich vorhandenen Hydranten, Wachen oder Geräte. Erfasst sind Punkte, Linien und Flächen mit dem jeweiligen Tag.',
    n_tags: 'Tags: Hydranten emergency=fire_hydrant, Feuerwachen amenity=fire_station, Defibrillatoren emergency=defibrillator.',
    n_chrono: 'Die Verläufe stammen aus der Taginfo-Chronologie (Zuwachs je Tag, zu Monaten zusammengefasst). Für die Länder nutzt die Seite die Taginfo-Instanz der Geofabrik, deren Gebiete den Geofabrik-Auszügen folgen.',
    n_gap: 'Hier liegen Verlauf und aktuelle Zählung spürbar auseinander: {list}.',
    n_gap_item: '{region} (Verlauf {chronology}, Zählung {stats})',
    n_count: 'Bestand heute (Kennzahlen, Einleitung, Vergleich) ist die aktuelle Zählung von Taginfo. Verlauf, Zuwachs und Jahresende stammen aus der Taginfo-Chronologie; sie liegt meist um wenige Promille darunter, weil sie nur Änderungen am Tag mitzählt.',
    n_status: 'Die Statusseite zählt die Objekte in den Kartendaten von OpenFireMap (Geofabrik-Auszüge mit eigenem Datenstand). Feuerwachen sind dort auch Gebäude mit building=fire_station, hier nur Objekte mit amenity=fire_station; darum nennt die Statusseite mehr Wachen. Hydranten und Defibrillatoren weichen nur wegen des anderen Datenstands leicht ab.',
    n_update: 'Die Zahlen werden täglich neu abgerufen. Taginfo selbst aktualisiert weltweit täglich, die Geofabrik-Instanz alle paar Tage.',
    src: 'Datenquellen: Taginfo (taginfo.openstreetmap.org, taginfo.geofabrik.de), © OpenStreetMap-Mitwirkende, ODbL. Abgerufen über pipeline.openfiremap.org.',
    built: 'Datei erstellt: ',
    tip_month: 'Monat',
    g_sum: 'Summe der fünf Länder'
  },
  en: {
    doc_title: 'Statistics – OpenFireMap',
    skip: 'Skip to content',
    back: '← Back to the map',
    to_status: 'Pipeline status',
    title: 'Fire service objects in OpenStreetMap',
    sub: 'How many fire hydrants, fire stations and defibrillators are mapped in OpenStreetMap and how the count has grown since 2007: worldwide, in Germany, Austria, Switzerland, Liechtenstein and Luxembourg and in a few countries for comparison.',
    lang_label: 'Language',
    obj_label: 'Object type',
    o_hydrant: 'Hydrants',
    o_station: 'Fire stations',
    o_aed: 'Defibrillators',
    l_hydrant: 'fire hydrants',
    l_station: 'fire stations',
    l_aed: 'defibrillators',
    loading: 'Loading data …',
    error: 'The statistics could not be loaded.',
    retry: 'Try again',
    lede: 'Worldwide, {world} {obj} are mapped in OpenStreetMap. {dach} of them are in Germany, Austria, Switzerland, Liechtenstein and Luxembourg ({dachShare} of the world total), {de} in Germany alone ({deShare}). In the last twelve months {worldChg} were added worldwide, {deChg} in Germany.',
    stand: 'Worldwide: Taginfo, data as of {world} UTC · Countries: Geofabrik Taginfo, data as of {countries} UTC',
    k_in12: 'in 12 months',
    k_since: 'since {month}',
    tl_title: 'Count over time',
    tl_desc: 'Count at the end of each month. Switch regions on and off; the logarithmic axis keeps small countries readable next to the world total.',
    tl_regions: 'Regions in the chart',
    tl_scale: 'Axis',
    tl_lin: 'Linear',
    tl_log: 'Logarithmic',
    tl_aria: 'Line chart: count at the end of each month for the selected regions. The numbers are also in the table "Count at year end".',
    tl_none: 'No region selected.',
    bar_title: 'Growth per month',
    bar_desc: 'Objects added minus objects deleted in the month. The dashed line is the average of the last twelve complete months; a pale last bar is the current month.',
    bar_region: 'Region',
    bar_range: 'Period',
    r_24: '24 months',
    r_120: '10 years',
    r_all: 'All time',
    bar_aria: 'Bar chart: growth per month for {region}.',
    bar_avg: 'Avg. 12 months',
    bar_partial: 'current month',
    cmp_title: 'Regions compared',
    cmp_desc: 'Count today, growth in the last twelve months and share of the world total. Column headers sort.',
    cmp_caption: 'Regions compared',
    c_region: 'Region',
    c_total: 'Count',
    c_chg: 'Growth 12 months',
    c_pct: 'in %',
    c_share: 'Share of world',
    c_until: 'Data as of (UTC)',
    yr_title: 'Count at year end',
    yr_desc: 'Values from the trend (Taginfo chronology). The current year shows the latest month. DE share: Germany as a percentage of the world total in the same year.',
    yr_caption: 'Count at year end',
    c_year: 'Year',
    c_deShare: 'DE share',
    n_osm: 'These are objects in OpenStreetMap, not the hydrants, stations or devices that actually exist. Points, lines and areas with the tag are counted.',
    n_tags: 'Tags: hydrants emergency=fire_hydrant, fire stations amenity=fire_station, defibrillators emergency=defibrillator.',
    n_chrono: 'The trends come from the Taginfo chronology (growth per day, summed per month). For countries the page uses the Geofabrik Taginfo instance, whose areas follow the Geofabrik extracts.',
    n_gap: 'Here the trend and the current count differ noticeably: {list}.',
    n_gap_item: '{region} (trend {chronology}, count {stats})',
    n_count: 'The count today (key figures, introduction, comparison) is the current Taginfo count. Trend, growth and year end come from the Taginfo chronology; it is usually a few per mille lower because it only counts changes to the tag.',
    n_status: 'The status page counts the objects in the OpenFireMap map data (Geofabrik extracts with their own data date). Fire stations there also include buildings with building=fire_station, here only objects with amenity=fire_station; that is why the status page shows more stations. Hydrants and defibrillators differ only slightly because of the different data date.',
    n_update: 'The numbers are fetched again every day. Taginfo itself updates daily worldwide, the Geofabrik instance every few days.',
    src: 'Data sources: Taginfo (taginfo.openstreetmap.org, taginfo.geofabrik.de), © OpenStreetMap contributors, ODbL. Fetched via pipeline.openfiremap.org.',
    built: 'File built: ',
    tip_month: 'Month',
    g_sum: 'Sum of the five countries'
  }
};

/** Platzhalter {name} ersetzen. */
export function fill(text, values) {
  return text.replace(/\{(\w+)\}/g, (m, k) => (k in values ? String(values[k]) : m));
}
