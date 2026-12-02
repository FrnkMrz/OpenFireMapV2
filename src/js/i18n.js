/**
 * ==========================================================================================
 * DATEI: i18n.js (Internationalisierung / Sprache)
 * ZWECK: Sprachauswahl + Textaustausch auf der Webseite.
 *
 * Regeln:
 * - Default: Deutsch (de)
 * - Fallback: Englisch (en)
 * - Weitere Sprachen: src/js/lang/<code>.js (optional, darf unvollständig sein)
 * ==========================================================================================
 */

import { readLocalPreference, writeLocalPreference } from './local-preferences.js';

// Rechtsseiten (statisch, impressum/ und datenschutz/), Ziel der Links mit data-legal-page
const LEGAL_PAGES = { imprint: '/impressum/', privacy: '/datenschutz/' };

const DEFAULT_LANG = 'de';
const FALLBACK_LANG = 'en';

let currentLang = DEFAULT_LANG;
// Gewünschte Sprache, auch wenn es dafür keine Übersetzung gibt (für Rechtstexte)
let requestedLang = DEFAULT_LANG;
let currentDict = null;
let fallbackDict = null;
let helpLanguagesPromise = null;

/**
 * Aus einer Browser-Sprache (z.B. "de-DE") den Code ableiten.
 * - Wir arbeiten intern nur mit Sprach-Shortcodes (z.B. "de", "en").
 * - Regionale Varianten wie "de-DE" werden auf "de" normalisiert.
 */
function detectLangCode() {
  const urlLang = new URLSearchParams(window.location.search).get('lang');
  if (urlLang) return normalizeLang(urlLang);

  const stored = readLocalPreference('ofm_lang');
  if (stored) return normalizeLang(stored);

  const full = (navigator.language || navigator.userLanguage || DEFAULT_LANG).toLowerCase();
  return normalizeLang(full);
}

/**
 * Normalisiert Sprachcodes.
 * - "de-DE" -> "de" (kein "de-de" Support mehr)
 * - "DE"    -> "de"
 */
function normalizeLang(code) {
  const clean = String(code || '').trim().toLowerCase();
  if (!clean) return DEFAULT_LANG;

  // explizit: regionale Varianten von Deutsch auf "de" mappen
  if (clean === 'de-de' || clean.startsWith('de-')) return 'de';

  // grundsätzlich: nur den Shortcode verwenden
  const shortCode = clean.split('-')[0] || DEFAULT_LANG;

  // Security: Nur a-z erlauben (Verhindert Path Traversal wie ../foo)
  if (!/^[a-z]+$/.test(shortCode)) return DEFAULT_LANG;

  return shortCode;
}

async function loadLangDict(code) {
  // unterstützt z.B. de, en, pt, pt-br
  const clean = normalizeLang(code);

  // Import (wir laden nur Shortcodes)
  try {
    const mod = await import(`./lang/${clean}.js`);
    return mod.strings || mod.default || null;
  } catch { /* Modul konnte nicht geladen werden */ }

  return null;
}

/**
 * Initialisiert i18n. Muss einmal beim App-Start laufen.
 * @param {{ only?: string[] }} [options] only: Seite gibt es nur in diesen Sprachen (z. B. /overlay/ nur
 *   Deutsch und Englisch); jede andere gewählte Sprache zeigt dort Englisch, ohne die Wahl zu überschreiben.
 */
export async function initI18n({ only } = {}) {
  // Fallback immer laden (damit t() immer etwas liefern kann)
  fallbackDict = await loadLangDict(FALLBACK_LANG);

  // Zielsprache bestimmen
  let detected = detectLangCode();
  if (Array.isArray(only) && !only.includes(normalizeLang(detected))) detected = FALLBACK_LANG;
  requestedLang = normalizeLang(detected);
  const detectedDict = await loadLangDict(detected);

  if (detectedDict) {
    currentLang = normalizeLang(detected);
    currentDict = detectedDict;
  } else {
    currentLang = DEFAULT_LANG;
    currentDict = await loadLangDict(DEFAULT_LANG);
  }

  // wenn de-Datei fehlt: hart auf fallback
  if (!currentDict) {
    currentLang = FALLBACK_LANG;
    currentDict = fallbackDict || {};
  }

  console.log(`Sprache: app='${currentLang}' (fallback='${FALLBACK_LANG}')`);
}

/**
 * Sprache wechseln (z.B. aus einem Dropdown).
 * Speichert die Wahl in localStorage.
 */
export async function setLang(code) {
  const dict = await loadLangDict(code);
  if (!dict) return false;

  currentLang = normalizeLang(code);
  requestedLang = currentLang;
  currentDict = dict;

  writeLocalPreference('ofm_lang', currentLang);
  updatePageLanguage();
  return true;
}

/**
 * Übersetzt einen Schlüssel in die aktuelle Sprache.
 * Fallback: Englisch -> Key selbst
 */
export function t(key) {
  if (!key) return '';
  return (currentDict?.[key] ?? fallbackDict?.[key] ?? key);
}

/**
 * Tauscht Texte im DOM aus.
 * - data-i18n="key"        -> innerText
 * - data-i18n-title="key"  -> title
 * - data-i18n-placeholder  -> placeholder
 * - data-i18n-aria-label   -> aria-label
 */
export function updatePageLanguage() {
  document.documentElement.lang = currentLang;

  // Asiatische Fonts (bleibt als Feature)
  if (['zh', 'ja', 'ko', 'th', 'tw', 'yue'].includes(currentLang)) {
    document.body.classList.add('asian-font');
  } else {
    document.body.classList.remove('asian-font');
  }

  document.querySelectorAll('[data-i18n]').forEach(el => {
    el.innerText = t(el.getAttribute('data-i18n'));
  });

  document.querySelectorAll('[data-i18n-title]').forEach(el => {
    el.title = t(el.getAttribute('data-i18n-title'));
  });

  document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
    el.placeholder = t(el.getAttribute('data-i18n-placeholder'));
  });

  document.querySelectorAll('[data-i18n-aria-label]').forEach(el => {
    el.setAttribute('aria-label', t(el.getAttribute('data-i18n-aria-label')));
  });

  // Rechtstexte: Deutsch ist verbindlich, alle anderen Sprachen sehen die englische Fassung
  const legalLang = (currentLang === 'de' && requestedLang === 'de') ? 'de' : 'en';
  document.querySelectorAll('[data-legal-lang]').forEach(el => {
    el.classList.toggle('hidden', el.getAttribute('data-legal-lang') !== legalLang);
  });
  // Impressum und Datenschutz: Deutsch oben, alle anderen Sprachen springen zur englischen Fassung (#en).
  // Ziele nur aus der festen Liste, nie aus dem Attributwert (data-legal-page="imprint" | "privacy").
  document.querySelectorAll('[data-legal-page]').forEach(el => {
    const page = el.getAttribute('data-legal-page');
    const path = Object.hasOwn(LEGAL_PAGES, page) ? LEGAL_PAGES[page] : null;
    if (path) el.setAttribute('href', path + (legalLang === 'en' ? '#en' : ''));
  });

  // Bei übersetzter Hilfe zur passenden Seite führen, sonst auf Deutsch bzw. Englisch zurückfallen.
  const helpLinks = [...document.querySelectorAll('[data-help-link]')];
  if (helpLinks.length) {
    const langAtUpdate = currentLang;
    if (!helpLanguagesPromise) {
      helpLanguagesPromise = fetch('/help/active-languages.json')
        .then((response) => response.ok ? response.json() : null)
        .then((config) => Array.isArray(config?.languages) ? config.languages : ['de', 'en'])
        .catch(() => ['de', 'en']);
    }
    helpLanguagesPromise.then((languages) => {
      if (langAtUpdate !== currentLang) return;
      const targetLang = languages.includes(langAtUpdate) ? langAtUpdate : (langAtUpdate === 'de' ? 'de' : 'en');
      const target = targetLang === 'de' ? '/help/' : `/help/${targetLang}/`;
      helpLinks.forEach((el) => el.setAttribute('href', target));
    });
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('ofm:langchange', { detail: { lang: currentLang } }));
  }
}

/**
 * Gibt den aktuellen Sprachcode zurück (z.B. 'de').
 */
export function getLang() {
  return currentLang;
}
