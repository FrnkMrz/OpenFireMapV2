// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
// We need to mock the import of language files because they are dynamic in i18n.js
// Ideally i18n.js should be refactored to specific exports, but we can test the logic we can access.

// We will test the accessible functions based on viewing i18n.js. It exports `t`, `initI18n` (async), `normalizeLang` (not exported? let's check view_file output again).
// `normalizeLang` is NOT exported in the file content previously viewed. It is internal.
// We can test `t` and `getLang` and potentially `initI18n` with mocks.

// Re-reading i18n.js: `normalizeLang` is NOT exported.
// However, `detectLangCode` relies on `navigator` or `localStorage`.
// `t` relies on loaded dictionaries.

// Strategy:
// 1. We cannot easily test `normalizeLang` directly if it's not exported.
// 2. We can test `t` behavior when dictionaries are loaded (or not).
// 3. We can mock `fetch` or dynamic `import`? `i18n.js` uses `import(...)`.
// Vitest supports mocking dynamic imports?

import * as i18n from '../src/js/i18n.js';

describe('i18n.js', () => {

    // Since i18n state is module-level singleton, we need to be careful.
    // Ideally we'd reset it, but it's not exposed.

    it('t returns key if no dictionary loaded', () => {
        expect(i18n.t('hello')).toBe('hello');
    });

    it('getLang returns default or current lang', () => {
        // Default is 'de' in the file
        // But checking the file content again... yes `let currentLang = DEFAULT_LANG;` where DEFAULT_LANG='de'
        expect(i18n.getLang()).toMatch(/de|en/);
    });

    // To test more complex logic, we'd need to mock the environment (localStorage, navigator) BEFORE init is called, 
    // but init might have been called or we call it.

    // Let's settle for basic API surface testing to ensure no crashes.

    describe('legal text language switch', () => {
        beforeEach(() => {
            document.body.innerHTML = `
                <section data-legal-lang="de"></section>
                <section data-legal-lang="en" class="hidden"></section>`;
        });
        afterEach(() => {
            document.body.innerHTML = '';
        });

        const visible = () => [...document.querySelectorAll('[data-legal-lang]')]
            .filter(el => !el.classList.contains('hidden'))
            .map(el => el.getAttribute('data-legal-lang'));

        it('shows the German privacy text for German', async () => {
            await i18n.setLang('de');
            expect(visible()).toEqual(['de']);
        });

        it('shows the English privacy text for any other language', async () => {
            await i18n.setLang('fr');
            expect(visible()).toEqual(['en']);
        });

        it('shows the English privacy text for unsupported languages (UI falls back to German)', async () => {
            localStorage.removeItem('ofm_lang');
            window.history.replaceState(null, '', '/?lang=el');
            await i18n.initI18n();
            i18n.updatePageLanguage();
            window.history.replaceState(null, '', '/');
            expect(i18n.getLang()).toBe('de');
            expect(visible()).toEqual(['en']);
        });
    });

    describe('Seiten mit begrenzten Sprachen (initI18n({ only }))', () => {
        afterEach(() => {
            window.history.replaceState(null, '', '/');
        });

        it('zeigt eine nicht angebotene Sprache auf Englisch und behält die gespeicherte Wahl', async () => {
            localStorage.setItem('ofm_lang', 'ru');
            await i18n.initI18n({ only: ['de', 'en'] });
            expect(i18n.getLang()).toBe('en');
            expect(localStorage.getItem('ofm_lang')).toBe('ru');
        });

        it('lässt eine angebotene Sprache unverändert', async () => {
            window.history.replaceState(null, '', '/?lang=de');
            await i18n.initI18n({ only: ['de', 'en'] });
            expect(i18n.getLang()).toBe('de');
        });

        it('ohne Begrenzung gilt weiter die gespeicherte Sprache', async () => {
            localStorage.setItem('ofm_lang', 'ru');
            await i18n.initI18n();
            expect(i18n.getLang()).toBe('ru');
        });
    });

    it('wendet einen Sprachwechsel auch bei gesperrtem Speicher an', async () => {
        vi.stubGlobal('localStorage', {
            setItem() { throw new DOMException('Speicher gesperrt', 'SecurityError'); },
        });
        try {
            expect(await i18n.setLang('fr')).toBe(true);
            expect(document.documentElement.lang).toBe('fr');
        } finally {
            vi.unstubAllGlobals();
        }
    });

    describe('legal page links (data-legal-page)', () => {
        beforeEach(() => {
            document.body.innerHTML = `
                <a id="imp" data-legal-page="imprint" href="/impressum/">x</a>
                <a id="priv" data-legal-page="privacy" href="/datenschutz/">x</a>
                <a id="bad" data-legal-page="javascript:alert(1)//" href="/keep/">x</a>
                <a id="proto" data-legal-page="__proto__" href="/keep/">x</a>`;
        });
        afterEach(() => {
            document.body.innerHTML = '';
        });

        const href = (id) => document.getElementById(id).getAttribute('href');

        it('links German to the pages without anchor', async () => {
            await i18n.setLang('de');
            expect([href('imp'), href('priv')]).toEqual(['/impressum/', '/datenschutz/']);
        });

        it('links every other language to the English version (#en)', async () => {
            await i18n.setLang('pl');
            expect([href('imp'), href('priv')]).toEqual(['/impressum/#en', '/datenschutz/#en']);
        });

        it('takes targets only from the fixed list, never from the attribute value', async () => {
            await i18n.setLang('en');
            expect([href('bad'), href('proto')]).toEqual(['/keep/', '/keep/']);
        });
    });
});
