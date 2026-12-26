/**
 * ==========================================================================================
 * DATEI: photos/photos.js
 * ZWECK: Objektfotos (open-object-photos) an Hydranten, Defibrillatoren und Wachen anzeigen
 * ==========================================================================================
 * Ablauf:
 *  1. Nutzereinstellung „Objektfotos“ im Ebenenmenü (Standard aus, Config.photos.storageKey).
 *  2. Ist sie an, lädt die Karte ab Config.photos.minZoom die Liste der Verzeichnisse (Registry) und die
 *     Manifeste der Verzeichnisse, deren Gebiet den Ausschnitt berührt. Die Manifeste nennen nur Zellen
 *     (~100 m) mit Fotos, keine Bilder.
 *  3. Öffnet der Tooltip eines Markers und meldet ein Manifest dort Fotos, lädt photos.js den Zellindex
 *     (kleine JSON-Datei) und zeigt erst dann den Knopf „Fotos in der Nähe“, wenn wirklich ein Foto im
 *     Umkreis liegt.
 *  4. Erst der Knopf öffnet den Dialog; erst dann lädt der Browser Vorschaubilder, das große Bild erst
 *     nach einem weiteren Tipp.
 * Die Position des Markers verlässt nie den Browser: abgerufen werden nur feste Dateien der Verzeichnisse
 * (ohne Cookies, ohne Referrer, siehe vendor/reader).
 */
import { MAX_PHOTOS_SHOWN, PhotoReader } from './vendor/reader/index.js';
import { Config } from '../config.js';
import { State } from '../state.js';
import { haversineDistanceMeters } from '../geometry.js';
import { t, getLang } from '../i18n.js';
import { readLocalPreference, writeLocalPreference } from '../local-preferences.js';
import { showNotification, announceStatus, registerDialog } from '../ui.js';

let reader = null;
let readerCreatedAt = 0;
let registryFailedAt = 0;
let manifestRetryAt = 0;
let manifestAbort = null;
let photoLayer = null;
let dialogPhotos = [];
let dialogCtx = null;
// Über einen Foto-Link (?photo=…) für diesen Besuch eingeschaltet, ohne die Einstellung zu ändern
let sessionOn = false;
// Live-Position für den roten Punkt im Kompass (watchPosition-ID), nur solange ein Foto groß offen ist
let positionWatch = null;

/** Notbremse: Ist die Funktion überhaupt eingeschaltet? */
export function isPhotosAvailable() {
    return Config.photos?.enabled === true;
}

/** Hat die Person Objektfotos eingeschaltet? */
export function isPhotosOn() {
    return isPhotosAvailable() && (sessionOn || readLocalPreference(Config.photos.storageKey) === '1');
}

/**
 * Abruf der Verzeichnisse (Registry, Manifeste, Zellindizes) immer mit Rückfrage beim Server: GitHub Pages erlaubt
 * 10 min Zwischenspeichern, nach einem neuen Veröffentlichen zeigten Manifest und Zellindex sonst noch alte Fotos,
 * deren Dateien es nicht mehr gibt. Unverändert antwortet GitHub mit 304 (ohne Inhalt). Bilder heißen nach ihrer
 * Prüfsumme und dürfen weiter zwischengespeichert werden.
 */
const revalidatingFetch = (url, init = {}) => {
    if (!isAllowedPhotoUrl(url)) {
        return Promise.reject(new Error(`Objektfotos: Host nicht freigegeben (${safeHost(url)})`));
    }
    return fetch(url, { ...init, cache: 'no-cache' });
};

function safeHost(url) {
    try { return new URL(url).host; } catch { return 'ungültige URL'; }
}

/**
 * Nur https-Adressen auf den freigegebenen Hosts (Config.photos.allowedHosts, gleich der CSP) laden. Die Registry
 * darf beliebige Verzeichnisse nennen; ein noch nicht freigegebener Host gilt wie ein ausgefallenes Verzeichnis.
 */
export function isAllowedPhotoUrl(url) {
    let parsed;
    try { parsed = new URL(url); } catch { return false; }
    const hosts = Array.isArray(Config.photos?.allowedHosts) ? Config.photos.allowedHosts : [];
    return parsed.protocol === 'https:' && hosts.includes(parsed.hostname.toLowerCase());
}

/**
 * Leser der Fotoverzeichnisse. Er merkt sich Manifeste und Zellindizes; nach refreshMs (oder nach einem fehlenden
 * Bild, dropReader) wird er neu angelegt, damit eine lange offene Karte neue und geänderte Fotos sieht.
 */
function getReader() {
    if (reader && Date.now() - readerCreatedAt > Config.photos.refreshMs) reader = null;
    if (!reader) {
        reader = new PhotoReader({ registryUrl: Config.photos.registryUrl, fetch: revalidatingFetch });
        readerCreatedAt = Date.now();
    }
    return reader;
}

/**
 * Manifeste für ein Rechteck laden; liefert den Leser (derselbe Zwischenspeicher für Tooltip, Dialog und den Modus
 * „Fehlende Fotos“). Ein fehlgeschlagenes Verzeichnis merkt sich der Leser; erneut versucht wird es höchstens alle
 * registryRetryMs, damit ein totes Verzeichnis nicht bei jeder Kartenbewegung angefragt wird. force: sofort
 * (Export und Foto-Link, die Person wartet auf genau dieses Ergebnis). Wirft AbortError nach einem Abbruch.
 * @param {[number, number, number, number]} bounds
 * @param {AbortSignal} [signal]
 */
export async function loadPhotoManifests(bounds, signal, { force = false } = {}) {
    const r = getReader();
    const retryFailed = force || Date.now() - manifestRetryAt >= Config.photos.registryRetryMs;
    if (retryFailed) manifestRetryAt = Date.now();
    await r.loadManifestsFor(bounds, signal, { retryFailed });
    signal?.throwIfAborted();
    return r;
}

/** Verzeichnisstand verwerfen (z. B. Bild nicht mehr vorhanden: neu veröffentlicht) und für den Ausschnitt neu laden. */
function dropReader() {
    // Fehlen mehrere Bilder auf einmal, nur einmal neu laden (ein frischer Stand ist höchstens ein paar Sekunden alt)
    if (!reader || Date.now() - readerCreatedAt < 10 * 1000) return;
    reader = null;
    manifestAbort?.abort();
    loadPhotosForView();
}

/**
 * Art des Objekts im Sinne von open-object-photos (null = keine Fotos für dieses Objekt).
 * @param {{isStation?:boolean, isDefib?:boolean, tags?:object}} o
 */
export function photoKindFor({ isStation, isDefib, tags }) {
    if (isStation) return 'fire_station';
    if (isDefib) return 'defibrillator';
    if (tags?.emergency === 'fire_hydrant') return 'fire_hydrant';
    if (tags?.emergency === 'suction_point') return 'suction_point';
    if (tags?.emergency === 'water_tank') return 'water_tank'; // Zisterne/Löschwasserbehälter, auch geschlossen (man_made=storage_tank)
    return null;
}

function radiusFor(kind) {
    return Config.photos.radiusM?.[kind] ?? 30;
}

/** Ohne Netzabruf: Meldet ein geladenes Manifest Fotos dieser Art in der Nähe? */
export function hasPhotosNear(ctx) {
    if (!ctx?.kind || !reader || !isPhotosOn()) return false;
    // Abgelaufener Stand: neu laden lassen (der Knopf erscheint dann über decorateMarkerTooltip nachträglich)
    if (Date.now() - readerCreatedAt > Config.photos.refreshMs) {
        loadPhotosForView();
        if (!reader) return false;
    }
    return reader.hasPhotosNear({ lat: ctx.lat, lon: ctx.lon, kind: ctx.kind, radiusM: radiusFor(ctx.kind) });
}

/**
 * Fotos im Umkreis (lädt die Zellindizes, keine Bilder), aus allen Verzeichnissen zusammen: neueste zuerst,
 * höchstens MAX_PHOTOS_SHOWN (mehrere Wehren dürfen dasselbe Objekt fotografieren). all: ohne Grenze (Foto-Link
 * auf ein bestimmtes, vielleicht älteres Foto).
 */
export function findPhotos(ctx, signal, { all = false } = {}) {
    return getReader().photosNear({
        lat: ctx.lat,
        lon: ctx.lon,
        kind: ctx.kind,
        radiusM: radiusFor(ctx.kind),
        fetchRadiusM: Config.photos.fetchRadiusM,
        order: 'newest',
        ...(all ? {} : { limit: MAX_PHOTOS_SHOWN }),
        signal
    });
}

/**
 * Lädt die Manifeste für den aktuellen Kartenausschnitt (ab minZoom, nur wenn eingeschaltet).
 * Nach einem Fehler beim Laden der Registry frühestens nach registryRetryMs erneut.
 */
export async function loadPhotosForView() {
    if (!isPhotosOn() || !State.map) return;
    if (State.map.getZoom() < Config.photos.minZoom) return;
    if (registryFailedAt && Date.now() - registryFailedAt < Config.photos.registryRetryMs) return;
    manifestAbort?.abort();
    const ctrl = new AbortController();
    manifestAbort = ctrl;
    const b = State.map.getBounds();
    try {
        await loadPhotoManifests([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], ctrl.signal);
        registryFailedAt = 0;
    } catch (err) {
        if (err?.name === 'AbortError') return;
        registryFailedAt = Date.now();
        console.warn('[Objektfotos] Verzeichnisliste nicht geladen:', err?.message ?? err);
        return;
    } finally {
        if (manifestAbort === ctrl) manifestAbort = null;
    }
    // Ein schon offener Tooltip bekommt den Knopf nachträglich
    if (State.openTooltipMarker) decorateMarkerTooltip(State.openTooltipMarker);
}

/** HTML des Knopfs im Tooltip (Klick per Delegation am Tooltip-Container). */
export function photoButtonHtml(count) {
    return `<div class="ofm-photo-row px-2 pb-2"><button type="button" data-ofm-photos="1"`
        + ` class="w-full flex items-center justify-center gap-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold px-2 py-1.5 focus:outline-hidden focus:ring-2 focus:ring-blue-300">`
        + `<svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M3 9a2 2 0 012-2h.93a2 2 0 001.66-.9l.82-1.2A2 2 0 0110.07 4h3.86a2 2 0 011.66.9l.82 1.2a2 2 0 001.66.9H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"/><path stroke-linecap="round" stroke-linejoin="round" d="M15 13a3 3 0 11-6 0 3 3 0 016 0z"/></svg>`
        + `<span>${escapeHtml(t('photos_near_button'))} (${Number(count) || 0})</span></button></div>`;
}

/**
 * Ergänzt den offenen Tooltip eines Markers um den Knopf „Fotos in der Nähe“ (oder entfernt ihn).
 * Der Marker trägt seinen Kontext in marker.__ofmPhotoCtx ({ lat, lon, kind, title, baseHtml }).
 */
export function decorateMarkerTooltip(marker) {
    const ctx = marker?.__ofmPhotoCtx;
    const tooltip = marker?.getTooltip?.();
    if (!ctx || !tooltip) return;
    const reset = () => {
        ctx.photos = null;
        if (tooltip.getContent() !== ctx.baseHtml) marker.setTooltipContent(ctx.baseHtml);
    };
    const token = {};
    ctx.photoToken = token;
    if (!hasPhotosNear(ctx)) {
        reset();
        return;
    }
    findPhotos(ctx)
        .then((list) => {
            if (ctx.photoToken !== token || !marker.isTooltipOpen?.()) return;
            if (!list.length) {
                reset();
                return;
            }
            ctx.photos = list;
            const html = ctx.baseHtml + photoButtonHtml(list.length);
            // Gleichen Inhalt nicht neu setzen: das ersetzte den Knopf, ein laufender Klick ginge ins Leere
            if (tooltip.getContent() !== html) marker.setTooltipContent(html);
            bindTooltipButton(marker);
            if (State.keyboardTooltipMarker === marker) announceStatus(t('photos_keyboard_hint'));
        })
        .catch((err) => console.warn('[Objektfotos] Zellindex nicht geladen:', err?.message ?? err));
}

function bindTooltipButton(marker) {
    const node = marker.getTooltip()?.getElement?.();
    if (!node || node.__ofmPhotoBound) return;
    node.__ofmPhotoBound = true;
    // Der Tooltip schließt sich, wenn der Marker den Fokus verliert (per Tastatur oder Tipp geöffnet), und
    // ein Druck auf die Karte würde den Fokus verschieben. Beides nähme dem Marker den Fokus, der Knopf
    // verschwände vor dem Klick: Drücken am Knopf nicht an die Karte weitergeben und keinen Fokuswechsel zulassen.
    for (const type of ['pointerdown', 'mousedown', 'touchstart']) {
        node.addEventListener(type, (e) => {
            if (!e.target?.closest?.('[data-ofm-photos]')) return;
            e.stopPropagation();
            if (type === 'mousedown') e.preventDefault();
        }, { passive: type !== 'mousedown' });
    }
    node.addEventListener('click', (e) => {
        const btn = e.target?.closest?.('[data-ofm-photos]');
        if (!btn) return;
        // Nicht an die Karte weitergeben (Klick auf die Karte räumt Linie und Radius ab)
        e.stopPropagation();
        e.preventDefault();
        openPhotoDialogFor(marker);
    });
}

/**
 * Hinweis für die Ansage der Marker-Details per Tastatur ('' ohne Fotos). Der Tooltip öffnet schon beim
 * Fokussieren, der Knopf steht dann meist schon da; sonst sagt decorateMarkerTooltip() den Hinweis selbst an.
 */
export function photoKeyboardHint(marker) {
    return isPhotosOn() && marker?.__ofmPhotoCtx?.photos?.length ? t('photos_keyboard_hint') : '';
}

/** Öffnet den Dialog für einen Marker (Knopf im Tooltip oder Taste F am Marker). */
export async function openPhotoDialogFor(marker) {
    const ctx = marker?.__ofmPhotoCtx;
    if (!ctx?.kind || !isPhotosOn()) return false;
    let list = ctx.photos;
    if (!list) {
        if (!hasPhotosNear(ctx)) return false;
        try {
            list = await findPhotos(ctx);
        } catch {
            list = [];
        }
        if (!list.length) return false;
    }
    // Fokus auf den Marker, dann Tooltip zu: registerDialog merkt sich den Marker als Auslöser (der Knopf im
    // Tooltip verschwindet), und der Tooltip verdeckt den Aufnahmeort auf der Karte nicht
    marker.getElement?.()?.focus?.({ preventScroll: true });
    marker.closeTooltip?.();
    openPhotoDialog(ctx, list);
    return true;
}

// --- Formatierung (rein, getestet) ---------------------------------------------------------

/**
 * Eigene Position live verfolgen, solange ein Foto groß offen ist. Nur wenn die Person sich in dieser Sitzung
 * schon geortet hat (State.lastUserPosition): dann ist die Erlaubnis da und der Browser fragt nicht erneut.
 * Die Position bleibt im Browser.
 */
function startPositionWatch(onPosition) {
    if (!State.lastUserPosition || !navigator.geolocation?.watchPosition) return;
    positionWatch = navigator.geolocation.watchPosition(
        (pos) => {
            State.lastUserPosition = { lat: pos.coords.latitude, lon: pos.coords.longitude, at: Date.now() };
            onPosition(State.lastUserPosition);
        },
        () => stopPositionWatch(), // Fehler oder Erlaubnis entzogen: Punkt bleibt beim letzten Stand
        { enableHighAccuracy: true, maximumAge: Config.photos.compassWatchMaxAgeMs }
    );
}

function stopPositionWatch() {
    if (positionWatch !== null) navigator.geolocation?.clearWatch?.(positionWatch);
    positionWatch = null;
}

const EARTH_RADIUS_M = 6371008.8;
const rad = (d) => (d * Math.PI) / 180;

/** Abstand (m) und Richtung (Grad, 0 = Norden) von from nach to, beide { lat, lon }. */
export function relativePosition(from, to) {
    if (![from?.lat, from?.lon, to?.lat, to?.lon].every(Number.isFinite)) return null;
    const p1 = rad(from.lat);
    const p2 = rad(to.lat);
    const dp = p2 - p1;
    const dl = rad(to.lon - from.lon);
    const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
    const distanceM = 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
    const y = Math.sin(dl) * Math.cos(p2);
    const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
    const bearingDeg = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
    return { distanceM, bearingDeg };
}

/**
 * Lage des roten Punkts im Kompass (Mitte 24/24, Ring r = 21): Wurzel-Maßstab bis rangeM, damit 5 m und 15 m
 * unterscheidbar bleiben; weiter weg am Ring (outside = true, nur Richtung).
 */
export function compassDot({ distanceM, bearingDeg }, rangeM = 50) {
    const outside = distanceM > rangeM;
    const r = outside ? 21 : 18 * Math.sqrt(Math.max(0, distanceM) / rangeM);
    const a = rad(bearingDeg);
    return { x: Math.round((24 + r * Math.sin(a)) * 10) / 10, y: Math.round((24 - r * Math.cos(a)) * 10) / 10, outside };
}

/** Blickrichtung auf ganze Grad 0–359, sonst null. */
export function normalizeBearing(deg) {
    if (typeof deg !== 'number' || !Number.isFinite(deg)) return null;
    return ((Math.round(deg) % 360) + 360) % 360;
}

/**
 * Richtung für den Kompass: { deg, estimated }. Ohne gespeicherte Blickrichtung ersatzweise die Richtung vom
 * Aufnahmeort zum Objekt (estimated = true), wenn beide mindestens minDistanceM auseinanderliegen; sonst null.
 */
export function compassDirection(photo, object, minDistanceM = 10) {
    const deg = normalizeBearing(photo?.photoBearingDeg);
    if (deg !== null) return { deg, estimated: false };
    const rel = relativePosition(photo, object);
    if (!rel || rel.distanceM < minDistanceM) return null;
    return { deg: normalizeBearing(rel.bearingDeg), estimated: true };
}

/**
 * Kleiner Kompass als SVG, Blickrichtung oben: Der Blickkegel zeigt immer nach oben (wie man das Foto sieht),
 * die Rose mit Strichen und N dreht sich darunter um −Blickrichtung (0° = Norden, im Uhrzeigersinn).
 * Das N bleibt aufrecht lesbar. Der rote Punkt „du“ dreht mit der Rose.
 * estimated: Richtung zum Objekt statt gespeicherter Blickrichtung, darum Linie gestrichelt und ohne Blickkegel.
 * Nur Zahlen und eine geprüfte Farbe gehen ein (kein Nutzertext), gedreht per SVG-Attribut (kein style, CSP).
 */
export function bearingCompassSvg(deg, color = '#2563eb', me = null, rangeM = 50, estimated = false) {
    const d = normalizeBearing(deg) ?? 0;
    const c = /^#[0-9a-f]{3,8}$/i.test(color) ? color : '#2563eb';
    const rose = d ? 360 - d : 0;
    // Lage des N auf der gedrehten Rose (Radius 13), Schrift selbst ungedreht
    const nx = Math.round((24 + 13 * Math.sin(rad(rose))) * 10) / 10;
    const ny = Math.round((24 - 13 * Math.cos(rad(rose)) + 3.2) * 10) / 10;
    const meRel = me && Number.isFinite(me.distanceM) && Number.isFinite(me.bearingDeg) ? { ...me, bearingDeg: me.bearingDeg - d } : null;
    return `<svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">`
        + `<circle cx="24" cy="24" r="21" fill="none" stroke="#fff" stroke-opacity="0.85" stroke-width="1.5"/>`
        + `<g transform="rotate(${rose} 24 24)">`
        + `<path d="M45 24h-4M24 45v-4M3 24h4" stroke="#fff" stroke-opacity="0.6" stroke-width="1.5"/>`
        + `<path d="M24 2.5l2.6 5h-5.2z" fill="#fff"/>`
        + `</g>`
        + (estimated
            ? `<path d="M24 24 L24 5" stroke="#60a5fa" stroke-width="2.5" stroke-dasharray="3 2.5"/>`
            : `<path d="M24 24 L16 6 A20 20 0 0 1 32 6 Z" fill="${c}" fill-opacity="0.55"/>`
                + `<path d="M24 24 L24 5" stroke="${c}" stroke-width="2.5" stroke-linecap="round"/>`)
        + `<text x="${nx}" y="${ny}" text-anchor="middle" font-size="9" font-weight="700" fill="#fff">N</text>`
        + `<circle cx="24" cy="24" r="2.5" fill="#fff"/>`
        + (meRel ? meDotSvg(compassDot(meRel, rangeM)) : '')
        + `</svg>`;
}

/** Roter Punkt „du“: am Ring hohl mit rotem Rand (nur Richtung), innen gefüllt. */
function meDotSvg({ x, y, outside }) {
    return outside
        ? `<circle cx="${x}" cy="${y}" r="3.5" fill="#fff" stroke="#dc2626" stroke-width="2.5"/>`
        : `<circle cx="${x}" cy="${y}" r="3.5" fill="#dc2626" stroke="#fff" stroke-width="1.5"/>`;
}

export function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** "2026-12-06" → lokales Datum; anderes bleibt wie es ist, fehlend = ''. */
export function formatPhotoDate(date, lang = 'de') {
    if (typeof date !== 'string' || !date) return '';
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
    if (!m) return date;
    try {
        return new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])));
    } catch {
        return date;
    }
}

/** Kontakt aus dem Manifest → sicherer Link (mailto oder https), sonst null. */
export function contactHref(contact, photoId) {
    if (typeof contact !== 'string') return null;
    const c = contact.trim();
    if (/^https:\/\/[^\s"'<>]+$/.test(c)) return c;
    if (/^[^\s@"'<>?]+@[^\s@"'<>?]+\.[a-z]{2,}$/i.test(c)) {
        return `mailto:${c}?subject=${encodeURIComponent(`${t('photos_report_subject')} ${photoId}`)}`;
    }
    return null;
}

function fill(text, vars) {
    return Object.entries(vars).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, String(v)), text);
}

// --- Dialog ---------------------------------------------------------------------------------

function el(tag, className, text) {
    const n = document.createElement(tag);
    if (className) n.className = className;
    if (text !== undefined) n.textContent = text;
    return n;
}

/**
 * Abstand der Kamera vom Marker in ganzen Metern. Nicht p.distanceM: Das misst bis zum fotografierten Objekt, sobald
 * dessen Position bekannt ist, und wäre dann meist 0.
 */
export function cameraDistanceM(ctx, p) {
    return Math.round(relativePosition(ctx, p)?.distanceM ?? p.distanceM);
}

function metaLines(p, lang) {
    const box = el('div', 'text-xs text-slate-300 space-y-0.5');
    const parts = [fill(t('photos_distance'), { m: cameraDistanceM(dialogCtx, p) })];
    const date = formatPhotoDate(p.date, lang);
    if (date) parts.push(fill(t('photos_date'), { date }));
    box.append(el('div', '', parts.join(' · ')));

    const credit = el('div', 'text-slate-400');
    credit.append(document.createTextNode(`${p.publisher} · `));
    if (p.licenseUrl) {
        const a = el('a', 'underline hover:text-white', p.license);
        a.href = p.licenseUrl;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        credit.append(a);
    } else {
        credit.append(document.createTextNode(p.license));
    }
    box.append(credit);
    return box;
}

function renderList() {
    const body = document.getElementById('photo-body');
    if (!body) return;
    stopPositionWatch();
    clearPhotoPosition();
    body.replaceChildren();
    const lang = getLang();
    const grid = el('ul', 'grid grid-cols-2 gap-3');
    dialogPhotos.forEach((p, i) => {
        const li = el('li', 'flex flex-col gap-1');
        const btn = el('button', 'block w-full aspect-4/3 overflow-hidden rounded-xl bg-slate-800 focus:outline-hidden focus:ring-2 focus:ring-blue-500');
        btn.type = 'button';
        btn.dataset.photoIndex = String(i);
        btn.setAttribute('aria-label', fill(t('photos_show_photo'), { n: i + 1, total: dialogPhotos.length, m: cameraDistanceM(dialogCtx, p) }));
        const img = el('img', 'w-full h-full object-cover');
        img.src = p.thumbUrl;
        img.addEventListener('error', dropReader, { once: true }); // Datei weg: Verzeichnis wurde neu veröffentlicht
        img.alt = '';
        img.loading = 'lazy';
        img.decoding = 'async';
        img.referrerPolicy = 'no-referrer';
        btn.append(img);
        btn.addEventListener('click', () => renderDetail(i));
        li.append(btn, metaLines(p, lang));
        grid.append(li);
    });
    body.append(grid);
}

function renderDetail(i) {
    const p = dialogPhotos[i];
    const body = document.getElementById('photo-body');
    if (!p || !body) return;
    const lang = getLang();
    body.replaceChildren();

    const back = el('button', 'mb-3 text-sm text-blue-300 hover:text-white underline focus:outline-hidden focus:ring-2 focus:ring-blue-500 rounded-sm', t('photos_back'));
    back.type = 'button';
    back.addEventListener('click', () => {
        renderList();
        body.querySelector(`[data-photo-index="${i}"]`)?.focus();
    });

    const img = el('img', 'w-full h-auto rounded-xl bg-slate-800');
    img.src = p.imageUrl;
    img.addEventListener('error', dropReader, { once: true });
    img.alt = fill(t('photos_photo_alt'), { title: dialogCtx?.title ?? '', m: cameraDistanceM(dialogCtx, p) });
    img.width = p.width;
    img.height = p.height;
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';

    // Bild mit Kompass unten rechts: Blickrichtung des Fotos, ersatzweise die Richtung zum Objekt (mit „≈“ gekennzeichnet)
    const frame = el('div', 'relative');
    frame.append(img);
    stopPositionWatch();
    const direction = compassDirection(p, dialogCtx, Config.photos.compassMinObjectDistanceM);
    if (direction) {
        const { deg, estimated } = direction;
        const degText = estimated ? `≈ ${deg}°` : `${deg}°`;
        const compass = el('div', 'absolute bottom-2 right-2 flex flex-col items-center rounded-xl bg-slate-900/80 px-1.5 pt-1.5 pb-1 text-white pointer-events-none');
        compass.setAttribute('role', 'img');
        const dial = el('span', 'block');
        const caption = el('span', 'text-[11px] font-bold leading-tight tabular-nums whitespace-nowrap');
        compass.append(dial, caption);
        frame.append(compass);
        const draw = (me) => {
            const rel = me ? relativePosition(p, me) : null;
            dial.innerHTML = bearingCompassSvg(deg, Config.photos.positionColor, rel, Config.photos.compassRangeM, estimated);
            const you = rel ? fill(t('photos_you'), { m: Math.round(rel.distanceM) }) : '';
            caption.textContent = you ? `${degText} · ${you}` : degText;
            const label = (estimated ? `${degText}, ${t('photos_compass_to_object')}` : fill(t('photos_bearing'), { deg })) + (you ? `, ${you}` : '');
            compass.setAttribute('aria-label', label);
            compass.title = label;
        };
        draw(State.lastUserPosition);
        startPositionWatch(draw);
    }

    const links = el('div', 'mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs');
    const orig = el('a', 'text-blue-300 hover:text-white underline', t('photos_open_original'));
    orig.href = p.imageUrl;
    orig.target = '_blank';
    orig.rel = 'noopener noreferrer';
    links.append(orig);
    const href = contactHref(p.contact, p.id);
    if (href) {
        const report = el('a', 'text-blue-300 hover:text-white underline', t('photos_report'));
        report.href = href;
        if (href.startsWith('https://')) {
            report.target = '_blank';
            report.rel = 'noopener noreferrer';
        }
        links.append(report);
    }

    const hint = el('p', 'mt-2 text-xs text-slate-400', t(p.photoBearingDeg === null ? 'photos_map_hint_position' : 'photos_map_hint'));
    if (direction?.estimated) hint.append(` ${t('photos_compass_to_object')}`);
    const meta = metaLines(p, lang);
    meta.classList.add('mt-2');
    body.append(back, frame, meta, links, hint);
    back.focus();
    showPhotoPosition(p);
}

const EMPTY_PHOTO_LINE_FC = { type: 'FeatureCollection', features: [] };
let photoLineGeoJson = EMPTY_PHOTO_LINE_FC;
let photoMarker = null;

function ensurePhotoLineLayer(glMap) {
    if (!glMap) return;
    if (!glMap.getSource('ofm-photo-line')) {
        glMap.addSource('ofm-photo-line', { type: 'geojson', data: photoLineGeoJson });
    } else {
        glMap.getSource('ofm-photo-line').setData(photoLineGeoJson);
    }
    if (!glMap.getLayer('ofm-photo-line-layer')) {
        glMap.addLayer({
            id: 'ofm-photo-line-layer',
            type: 'line',
            source: 'ofm-photo-line',
            paint: {
                'line-color': Config.photos.positionColor,
                'line-width': 2,
                'line-dasharray': [2, 2],
            },
        });
    }
}

/** Aufnahmeort auf der Karte: Punkt, bei bekannter Blickrichtung ein Pfeil, gestrichelte Linie zum Objekt. */
function showPhotoPosition(p) {
    clearPhotoPosition();
    if (!State.map || !dialogCtx) return;

    photoLineGeoJson = {
        type: 'FeatureCollection',
        features: [{
            type: 'Feature',
            properties: {},
            geometry: {
                type: 'LineString',
                coordinates: [[dialogCtx.lon, dialogCtx.lat], [p.lon, p.lat]],
            },
        }],
    };
    State.map.registerStyleRestorer?.('ofm-photo-line', ensurePhotoLineLayer);
    const glMap = State.map.getNativeMap?.();
    if (glMap && State.map.isStyleReady?.()) {
        ensurePhotoLineLayer(glMap);
    }

    const fillColor = escapeHtml(Config.photos.positionColor);
    const arrow = p.photoBearingDeg === null
        ? `<circle cx="14" cy="14" r="6" fill="${fillColor}" stroke="#fff" stroke-width="2"/>`
        : `<g transform="rotate(${Number(p.photoBearingDeg)} 14 14)"><path d="M14 2 L21 20 L14 16 L7 20 Z" fill="${fillColor}" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></g>`;
    const markerEl = document.createElement('div');
    markerEl.className = 'ofm-photo-position';
    markerEl.style.width = '36px';
    markerEl.style.height = '36px';
    markerEl.style.pointerEvents = 'none';
    markerEl.innerHTML = `<svg aria-hidden="true" width="36" height="36" viewBox="0 0 28 28">${arrow}</svg>`;
    photoMarker = State.map.addMarker(p.lat, p.lon, { element: markerEl, anchor: 'center' });
    keepVisibleBesideDialog([p.lat, p.lon]);
}

/** Verschiebt die Karte so, dass der Punkt sichtbar ist und nicht hinter dem Dialog (unten links) liegt. */
function keepVisibleBesideDialog(latlng) {
    const pad = Config.photos.panPaddingPx;
    const mapRect = State.map.getContainer().getBoundingClientRect();
    const dialogRect = document.getElementById('photo-modal')?.getBoundingClientRect();
    let bottom = pad;
    if (dialogRect && dialogRect.height) {
        const below = mapRect.bottom - dialogRect.top + pad;
        // Nur wenn über dem Dialog noch Platz bleibt (hoher Dialog auf kleinen Bildschirmen: dann nur den Rand)
        if (mapRect.height - below > 3 * pad) bottom = below;
    }
    State.map.panInside(latlng, { paddingTopLeft: [pad, pad], paddingBottomRight: [pad, bottom] });
}

function clearPhotoPosition() {
    photoLineGeoJson = EMPTY_PHOTO_LINE_FC;
    const glMap = State.map?.getNativeMap?.();
    if (glMap?.getSource?.('ofm-photo-line')) {
        glMap.getSource('ofm-photo-line').setData(EMPTY_PHOTO_LINE_FC);
    }
    if (photoMarker) {
        try { photoMarker.remove(); } catch { /* ignore */ }
        photoMarker = null;
    }
    if (photoLayer) {
        try { photoLayer.remove(); } catch { /* ignore */ }
        photoLayer = null;
    }
}

export function openPhotoDialog(ctx, list) {
    const modal = document.getElementById('photo-modal');
    if (!modal) return;
    dialogCtx = ctx;
    dialogPhotos = list;
    const sub = document.getElementById('photo-subtitle');
    if (sub) sub.textContent = `${ctx.title ?? ''} · ${fill(t('photos_count'), { n: list.length })}`;
    renderList();
    modal.classList.remove('hidden');
}

export function closePhotoDialog() {
    const modal = document.getElementById('photo-modal');
    stopPositionWatch();
    clearPhotoPosition();
    if (modal && !modal.classList.contains('hidden')) {
        modal.classList.add('hidden');
        document.getElementById('photo-body')?.replaceChildren();
    }
    dialogPhotos = [];
    dialogCtx = null;
}

// --- Einstellung ------------------------------------------------------------------------------

/** BETA-Zeichen am Schalter: Hilfeseite in Deutsch, sonst Englisch (die Seite gibt es nur in diesen beiden Sprachen). */
function syncBetaLink() {
    const link = document.getElementById('photos-beta');
    if (link) link.href = getLang() === 'de' ? Config.photos.helpPath.de : Config.photos.helpPath.en;
}

function syncToggle() {
    const btn = document.getElementById('btn-photos');
    if (!btn) return;
    const on = isPhotosOn();
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.classList.toggle('active', on);
}

/** Andere Teile (Modus „Fehlende Fotos“) hören auf das Ein- und Ausschalten. */
function notifyPhotosChange() {
    window.dispatchEvent(new CustomEvent('ofm:photoschange', { detail: { on: isPhotosOn() } }));
}

function setPhotosOn(on) {
    sessionOn = false;
    writeLocalPreference(Config.photos.storageKey, on ? '1' : '0');
    syncToggle();
    notifyPhotosChange();
    if (on) {
        showNotification(fill(t('photos_enabled_notice'), { z: Config.photos.minZoom }), 6000, 'info');
        loadPhotosForView();
    } else {
        manifestAbort?.abort();
        closePhotoDialog();
        showNotification(t('photos_disabled_notice'), 2500, 'info');
    }
    if (State.openTooltipMarker) decorateMarkerTooltip(State.openTooltipMarker);
}

/** Startet die Objektfotos (nach initMapLogic). Bei Config.photos.enabled = false bleibt alles aus. */
export function initPhotos() {
    if (!isPhotosAvailable() || !State.map) return;
    const setting = document.getElementById('photos-setting');
    if (setting) setting.hidden = false;
    syncToggle();
    syncBetaLink();
    window.addEventListener('ofm:langchange', syncBetaLink);
    document.getElementById('btn-photos')?.addEventListener('click', () => setPhotosOn(!isPhotosOn()));
    document.getElementById('photo-close-btn')?.addEventListener('click', closePhotoDialog);
    registerDialog('#photo-modal', {
        keepActive: ['#map'], // Karte bleibt bedienbar: Aufnahmeort ansehen
        close: closePhotoDialog
    });
    State.map.on('moveend', loadPhotosForView);
    const link = parsePhotoLink(window.location.search);
    if (link) {
        // Parameter gleich entfernen: Neu laden oder Teilen öffnet das Foto nicht noch einmal
        window.history.replaceState(null, '', window.location.pathname + window.location.hash);
        sessionOn = true;
        syncToggle();
        notifyPhotosChange();
        openLinkedPhoto(link);
    } else {
        loadPhotosForView();
    }
}

// --- Foto-Link ------------------------------------------------------------------------------
// Die Seite „Meine Fotos“ (open-object-photos) verlinkt ein Foto so:
//   https://openfiremap.org/?photo=<art>.<id>#18/<lat>/<lon>
// Die Position steht wie beim Permalink im Hash (geht nicht an den Server), id ist die Foto-Kennung im Verzeichnis.

const PHOTO_LINK_RE = /^(fire_hydrant|suction_point|water_tank|defibrillator|fire_station)\.([0-9a-f]{16})$/;

/** ?photo=<art>.<id> → { kind, id } oder null (rein, getestet). */
export function parsePhotoLink(search) {
    const v = new URLSearchParams(search ?? '').get('photo');
    const m = PHOTO_LINK_RE.exec(v ?? '');
    return m ? { kind: m[1], id: m[2] } : null;
}

/** Nächster Marker dieser Art im Fotoradius um (lat, lon), sonst null. */
function nearestMarker(kind, lat, lon) {
    let best = null;
    let bestD = Infinity;
    State.markerLayer?.eachLayer?.((m) => {
        const ctx = m.__ofmPhotoCtx;
        if (ctx?.kind !== kind) return;
        const d = haversineDistanceMeters(lat, lon, ctx.lat, ctx.lon);
        if (d < bestD) {
            best = m;
            bestD = d;
        }
    });
    return bestD <= radiusFor(kind) ? best : null;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Das Foto mit dieser Kennung, dessen Kamera an (lat, lon) stand, egal wie weit das Objekt weg ist; sonst null. */
async function findPhotoAtCamera({ kind, id }, { lat, lon }) {
    const d = 0.0003; // gut 20 m: Der Link rundet die Position, sie kann knapp in der Nachbarzelle liegen
    const { photos } = await getReader().photosInBounds([lon - d, lat - d, lon + d, lat + d], { kinds: [kind] });
    return photos.find((p) => p.id === id) ?? null;
}

/**
 * Öffnet das verlinkte Foto: Kartenmitte = Aufnahmeort (aus dem Hash). Kennt das Foto sein Objekt, wird der Marker
 * dort gesucht, sonst am Aufnahmeort. Wartet kurz auf die Marker, damit der Dialog am echten Objekt hängt (Linie
 * Aufnahmeort → Objekt); gibt es keinen, hängt er an der Position des Objekts bzw. am Aufnahmeort selbst.
 */
async function openLinkedPhoto({ kind, id }) {
    const c = State.map.getCenter();
    const camera = { lat: c.lat, lon: c.lng };
    let linked = null;
    try {
        const b = State.map.getBounds();
        await loadPhotoManifests([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], undefined, { force: true });
        linked = await findPhotoAtCamera({ kind, id }, camera);
    } catch (err) {
        console.warn('[Objektfotos] Foto-Link:', err?.message ?? err);
    }
    const at = linked?.object ?? camera;
    let marker = null;
    for (let i = 0; i < Config.photos.linkMarkerWaitSteps && !marker; i++) {
        marker = nearestMarker(kind, at.lat, at.lon);
        if (!marker) await wait(Config.photos.linkMarkerWaitMs);
    }
    const ctx = marker?.__ofmPhotoCtx ?? { ...at, kind, title: t('photos_title') };
    let list = [];
    try {
        list = await findPhotos(ctx, undefined, { all: true });
    } catch (err) {
        console.warn('[Objektfotos] Foto-Link:', err?.message ?? err);
    }
    // Der Marker kann etwas neben der Objektposition des Fotos liegen: Das verlinkte Foto gehört immer dazu
    if (linked && !list.some((p) => p.id === id)) list = [linked, ...list];
    if (!list.length) {
        console.info('[Objektfotos] Foto-Link: kein veröffentlichtes Foto an dieser Stelle (noch nicht veröffentlicht oder gelöscht).');
        return;
    }
    if (marker) {
        marker.getElement?.()?.focus?.({ preventScroll: true });
        marker.closeTooltip?.();
    }
    openPhotoDialog(ctx, list);
    const i = list.findIndex((p) => p.id === id);
    if (i >= 0) renderDetail(i);
}

export const _testing = {
    reset() {
        reader = null;
        readerCreatedAt = 0;
        registryFailedAt = 0;
        manifestRetryAt = 0;
        manifestAbort = null;
        dialogPhotos = [];
        dialogCtx = null;
        photoLayer = null;
        sessionOn = false;
    },
    setReader(r, createdAt = Date.now()) {
        reader = r;
        readerCreatedAt = createdAt;
    },
    getReader,
    dropReader,
    revalidatingFetch
};
