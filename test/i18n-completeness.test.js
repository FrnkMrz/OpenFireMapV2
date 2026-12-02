/**
 * Jede Sprachdatei enthält alle Schlüssel aus de.js, außer denen der Overlay-Seite (nur DE/EN,
 * scripts/i18n-scope.mjs). Fehlende Schlüssel zeigen sonst englischen Text, auch in den Hilfe-Bildern.
 */
import { describe, it, expect } from 'vitest';
import { isDeEnOnlyKey } from '../scripts/i18n-scope.mjs';

const modules = import.meta.glob('../src/js/lang/*.js', { eager: true });
const dictionaries = Object.fromEntries(
  Object.entries(modules).map(([path, mod]) => [path.match(/\/([a-z]+)\.js$/)[1], mod.default || Object.values(mod)[0]])
);
const masterKeys = Object.keys(dictionaries.de);
const others = Object.keys(dictionaries).filter((lang) => lang !== 'de');

// Texte der Hauptkarte, die früher in allen Sprachen englisch geblieben waren
const FORMERLY_ENGLISH = [
  'pdf_btn', 'share_map', 'help_page_link', 'cache_duration', 'settings', 'link_copied',
  'hydrant_load_started', 'hydrant_load_error', 'export_area_too_large',
];

describe('Vollständigkeit der Sprachdateien', () => {
  it('die Overlay-Regel greift nur für overlay_*/raster_zip_*, nicht für den Menülink', () => {
    expect(isDeEnOnlyKey('overlay_title')).toBe(true);
    expect(isDeEnOnlyKey('raster_zip_limit')).toBe(true);
    expect(isDeEnOnlyKey('overlay_page_link')).toBe(false);
    expect(isDeEnOnlyKey('help_page_link')).toBe(false);
  });

  it.each(others)('%s: alle Schlüssel der Hauptkarte sind vorhanden', (lang) => {
    const missing = masterKeys.filter((key) => !isDeEnOnlyKey(key) && !(key in dictionaries[lang]));
    expect(missing, lang).toEqual([]);
  });

  it.each(others.filter((lang) => lang !== 'en'))('%s: frühere englische Reste sind übersetzt', (lang) => {
    for (const key of FORMERLY_ENGLISH) {
      expect(dictionaries[lang][key], `${lang}.${key}`).not.toBe(dictionaries.en[key]);
    }
  });
});
