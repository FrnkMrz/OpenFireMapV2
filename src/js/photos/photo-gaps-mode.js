/**
 * ==========================================================================================
 * DATEI: photos/photo-gaps-mode.js
 * ZWECK: Modus „Fehlende Fotos zeigen“ (Checkliste zum Abgehen, Beta)
 * ==========================================================================================
 * Schalter im Ebenenmenü unter „Objektfotos“, nur sichtbar und wirksam, wenn „Objektfotos“ an ist.
 * Ist er an, lädt die Karte ab Config.photos.minZoom für den Ausschnitt (plus größter Radius als Rand) alle
 * Zellindizes der Fotoverzeichnisse (kleine JSON-Dateien, keine Bilder) und gibt jedem fotografierbaren Marker
 * einen Zustand (photo-gaps.js):
 *  - fehlt:      Ring um den Marker, aria-label „…, Foto fehlt“
 *  - vorhanden:  blass mit Haken, aria-label „…, Foto vorhanden“
 *  - unbekannt:  unverändert (Zelle nicht geladen o. Ä.; ein Fehler darf nie als Lücke erscheinen)
 * Die Zeile #photo-gap-counter zählt die Lücken im sichtbaren Ausschnitt (aufklappbar nach Art).
 * Kein Abhaken (Entscheidung 08.12.2026): Ein Objekt wird erst blass, wenn die Wehr ein Foto veröffentlicht hat.
 */
import { Config } from '../config.js';
import { State } from '../state.js';
import { t } from '../i18n.js';
import { readLocalPreference, writeLocalPreference } from '../local-preferences.js';
import { announceStatus } from '../ui.js';
import { getElementLatLon } from '../geometry.js';
import { TooManyCellsError } from './vendor/reader/index.js';
import { isPhotosOn, photoKindFor, getPhotoReader } from './photos.js';
import {
    GAP_MISSING,
    GAP_PRESENT,
    computePhotoGaps,
    countPhotoGaps,
    loadManifestsForBounds,
    markerGapState,
    maxRadius,
    photoCoverage,
    photoFetchBounds
} from './photo-gaps.js';

const KIND_ORDER = ['fire_hydrant', 'suction_point', 'water_tank', 'defibrillator', 'fire_station'];

let states = new Map();
// off | zoom | loading | ready | none (keine Feuerwehr hier) | too_many | error
let status = 'off';
let counts = null;
let abort = null;
let timer = null;
let lastAnnounced = '';
let expanded = false;

/** Ist der Modus wirksam? (Objektfotos an und Schalter an) */
export function isPhotoGapsOn() {
    return isPhotosOn() && readLocalPreference(Config.photos.gapsStorageKey) === '1';
}

/** Aktuelle Fotolücken-Zustände (Map<key, 'present'|'missing'|'unknown'>) für deterministische Suche/Filter. */
export function getPhotoGapStates() {
    return states;
}

function fill(text, vars) {
    return Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, String(v)), text);
}

/** Schlüssel eines OSM-Elements wie in den Zuständen (type:id). */
export function photoGapKey(el) {
    return `${el?.type || 'node'}:${el?.id}`;
}

/** Fotografierbare Objekte aus OSM-Elementen ({ key, kind, lat, lon }). */
function toObjects(elements) {
    const out = [];
    for (const el of elements || []) {
        const tags = el?.tags || {};
        const kind = photoKindFor({
            isStation: tags.amenity === 'fire_station' || tags.building === 'fire_station',
            isDefib: tags.emergency === 'defibrillator',
            tags
        });
        if (!kind) continue;
        const pos = getElementLatLon(el);
        if (!pos) continue;
        out.push({ key: photoGapKey(el), kind, lat: pos.lat, lon: pos.lon });
    }
    return out;
}

/** Fotografierbare Objekte aus den geladenen Daten. */
function collectObjects() {
    return toObjects(State.cachedPoiElements);
}

function viewBox() {
    const b = State.map.getBounds();
    return [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
}

// --- Marker -----------------------------------------------------------------------------------

/** Zustände an die Marker schreiben (DOM-Klassen/aria-label und WebGL-Dot-Layer); ohne Modus alles zurücksetzen. */
function applyMarkers() {
    const on = isPhotoGapsOn() && status === 'ready';
    const dotGapMap = new Map();
    for (const [id, entry] of State.markerCache || []) {
        const state = on ? markerGapState(id, entry, states) : null;
        const el = entry?.marker?.getElement?.();
        if (!el) {
            // WebGL-Dots (Zoom 15–16) haben kein DOM-Element: Zustand über GeoJSON-Property steuern
            dotGapMap.set(id, state === GAP_MISSING ? 'missing' : state === GAP_PRESENT ? 'present' : '');
            continue;
        }
        el.classList.toggle('ofm-gap-missing', state === GAP_MISSING);
        el.classList.toggle('ofm-gap-present', state === GAP_PRESENT);
        // Nur Symbole tragen ein aria-label (Punkte sind kein Tab-Stopp)
        if (!el.hasAttribute('aria-label')) continue;
        if (el.dataset.ofmBaseLabel === undefined) el.dataset.ofmBaseLabel = el.getAttribute('aria-label');
        const base = el.dataset.ofmBaseLabel;
        const suffix = state === GAP_MISSING ? t('marker_photo_missing') : state === GAP_PRESENT ? t('marker_photo_present') : '';
        el.setAttribute('aria-label', suffix ? `${base}, ${suffix}` : base);
    }
    State.markerLayer?.setDotGapStates?.(dotGapMap);
}

// --- Zähler -----------------------------------------------------------------------------------

function summaryText() {
    if (status === 'zoom') return fill(t('photo_gaps_zoom_hint'), { z: Config.photos.minZoom });
    if (status === 'loading') return t('photo_gaps_loading');
    if (status === 'none') return t('photo_gaps_no_publisher');
    if (status === 'too_many') return t('photo_gaps_too_many');
    if (status === 'error') return t('photo_gaps_error');
    if (status !== 'ready' || !counts) return '';
    let text = fill(t('photo_gaps_counter'), { missing: counts.missing, total: counts.total });
    if (counts.unknown) text += ` · ${fill(t('photo_gaps_unknown'), { n: counts.unknown })}`;
    return text;
}

function renderCounter() {
    const box = document.getElementById('photo-gap-counter');
    if (!box) return;
    const on = isPhotoGapsOn();
    box.hidden = !on;
    if (!on) return;
    const summary = document.getElementById('photo-gap-summary');
    const toggle = document.getElementById('photo-gap-expand');
    const list = document.getElementById('photo-gap-details');
    const text = summaryText();
    if (summary) summary.textContent = text;
    const kinds = status === 'ready' && counts ? KIND_ORDER.filter((k) => counts.byKind[k]?.total) : [];
    const canExpand = kinds.length > 1;
    if (toggle) {
        toggle.hidden = !canExpand;
        toggle.setAttribute('aria-expanded', canExpand && expanded ? 'true' : 'false');
    }
    if (list) {
        list.hidden = !(canExpand && expanded);
        list.replaceChildren(...kinds.map((k) => {
            const li = document.createElement('li');
            const c = counts.byKind[k];
            li.textContent = fill(t('photo_gaps_counter_kind'), { kind: t(`photo_gaps_kind_${k}`), missing: c.missing, total: c.total });
            return li;
        }));
    }
    // Ansage nur bei geändertem Ergebnis (Laden wird nicht angesagt)
    if (status !== 'loading' && text && text !== lastAnnounced) {
        lastAnnounced = text;
        announceStatus(text);
    }
}

// --- Laden ------------------------------------------------------------------------------------

function schedule() {
    clearTimeout(timer);
    if (!isPhotoGapsOn()) return;
    timer = setTimeout(refresh, Config.photos.gapsDebounceMs);
}

function setStatus(next, nextStates = new Map(), nextCounts = null) {
    status = next;
    states = nextStates;
    counts = nextCounts;
    applyMarkers();
    renderCounter();
}

/** Prüft den aktuellen Ausschnitt (bricht eine laufende Prüfung ab). */
export async function refresh() {
    clearTimeout(timer);
    abort?.abort();
    abort = null;
    if (!isPhotoGapsOn() || !State.map) {
        setStatus('off');
        return;
    }
    if (State.map.getZoom() < Config.photos.minZoom) {
        setStatus('zoom');
        return;
    }
    const ctrl = new AbortController();
    abort = ctrl;
    const view = viewBox();
    const bounds = photoFetchBounds(view, maxRadius(Config.photos.radiusM) + 1);
    // Beim ersten Laden „prüfe …“ zeigen; danach bleibt das alte Ergebnis stehen, bis das neue da ist (kein Flackern)
    if (status !== 'ready') {
        status = 'loading';
        renderCounter();
    }
    try {
        const reader = getPhotoReader();
        await loadManifestsForBounds(reader, bounds, ctrl.signal);
        if (!photoCoverage(reader.publishers, reader.manifests, bounds)) {
            setStatus('none');
            return;
        }
        const res = await reader.photosInBounds(bounds, { signal: ctrl.signal });
        const objects = collectObjects();
        const next = computePhotoGaps({
            objects,
            photos: res.photos,
            bounds,
            failedCells: res.failedCells,
            failedPublishers: res.failedPublishers,
            radiusM: Config.photos.radiusM
        });
        setStatus('ready', next, countPhotoGaps(objects, next, view));
    } catch (err) {
        if (ctrl.signal.aborted || err?.name === 'AbortError') return;
        if (err instanceof TooManyCellsError || err?.name === 'TooManyCellsError') {
            setStatus('too_many');
            return;
        }
        console.warn('[Fehlende Fotos] Prüfung fehlgeschlagen:', err?.message ?? err);
        setStatus('error');
    } finally {
        if (abort === ctrl) abort = null;
    }
}

// --- Export (GPX/CSV) ------------------------------------------------------------------------

/** Kann der Export den Fotostand mitliefern? Nur im Modus und ab Config.photos.minZoom (darunter ist nichts geprüft). */
export function photoGapsExportAvailable() {
    return isPhotoGapsOn() && !!State.map && State.map.getZoom() >= Config.photos.minZoom;
}

/**
 * Zustand je Objekt für einen Export-Bereich (eigene Prüfung, die Auswahl kann vom Ausschnitt abweichen).
 * Wirft einen Fehler mit übersetztem Text, wenn keine Feuerwehr dort Fotos sammelt, der Bereich zu viele Zellen hat
 * oder das Laden scheitert: Der Export soll dann abbrechen statt alles als „ohne Foto“ auszugeben.
 * @param {object[]} elements  OSM-Elemente des Exports
 * @param {[number, number, number, number]} box  Export-Bereich [west, süd, ost, nord]
 * @returns {Promise<Map<string, 'present'|'missing'|'unknown'>>}  Schlüssel photoGapKey()
 */
export async function photoStatesForExport(elements, box, signal) {
    const bounds = photoFetchBounds(box, maxRadius(Config.photos.radiusM) + 1);
    const reader = getPhotoReader();
    const fail = (key, err) => {
        if (err?.name === 'AbortError') throw err;
        throw new Error(t(key), { cause: err });
    };
    try {
        await loadManifestsForBounds(reader, bounds, signal);
    } catch (err) {
        fail('photo_gaps_error', err);
    }
    if (!photoCoverage(reader.publishers, reader.manifests, bounds)) fail('photo_gaps_no_publisher');
    let res;
    try {
        res = await reader.photosInBounds(bounds, { signal });
    } catch (err) {
        fail(err instanceof TooManyCellsError || err?.name === 'TooManyCellsError' ? 'photo_gaps_too_many' : 'photo_gaps_error', err);
    }
    return computePhotoGaps({
        objects: toObjects(elements),
        photos: res.photos,
        bounds,
        failedCells: res.failedCells,
        failedPublishers: res.failedPublishers,
        radiusM: Config.photos.radiusM
    });
}

// --- Schalter ---------------------------------------------------------------------------------

function syncToggle() {
    const setting = document.getElementById('photo-gaps-setting');
    if (setting) setting.hidden = !isPhotosOn();
    const btn = document.getElementById('btn-photo-gaps');
    if (!btn) return;
    const on = isPhotoGapsOn();
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.classList.toggle('active', on);
}

function onSettingChange() {
    syncToggle();
    lastAnnounced = '';
    if (isPhotoGapsOn()) {
        refresh();
    } else {
        abort?.abort();
        clearTimeout(timer);
        setStatus('off');
    }
}

/** Startet den Modus (nach initPhotos). Ohne Objektfotos (Notbremse) bleibt alles aus. */
export function initPhotoGaps() {
    if (Config.photos?.enabled !== true || !State.map) return;
    document.getElementById('btn-photo-gaps')?.addEventListener('click', () => {
        writeLocalPreference(Config.photos.gapsStorageKey, isPhotoGapsOn() ? '0' : '1');
        onSettingChange();
    });
    document.getElementById('photo-gap-expand')?.addEventListener('click', () => {
        expanded = !expanded;
        renderCounter();
    });
    window.addEventListener('ofm:photoschange', onSettingChange);
    window.addEventListener('ofm:langchange', () => {
        lastAnnounced = '';
        applyMarkers();
        renderCounter();
    });
    // Neu gezeichnete Marker sofort einfärben (Zustände sind schon bekannt), dann den Ausschnitt neu prüfen
    window.addEventListener('ofm:markersrendered', () => {
        if (!isPhotoGapsOn()) return;
        applyMarkers();
        schedule();
    });
    State.map.on('moveend', schedule);
    // Neu veröffentlichte Fotos auch ohne Kartenbewegung zeigen: Der Leser verwirft seinen Stand nach refreshMs
    setInterval(() => {
        if (isPhotoGapsOn() && document.visibilityState === 'visible') schedule();
    }, Config.photos.refreshMs);
    syncToggle();
    if (isPhotoGapsOn()) refresh();
}

export const _testing = {
    reset() {
        abort?.abort();
        clearTimeout(timer);
        states = new Map();
        status = 'off';
        counts = null;
        abort = null;
        timer = null;
        lastAnnounced = '';
        expanded = false;
    },
    getStatus: () => status,
    getStates: () => states,
    collectObjects
};
