# Vendor: open-object-photos Reader

Unveränderte Kopie aus https://github.com/FrnkMrz/open-object-photos (MIT), Stand main 9d28715 (inkl. #81, gemergt 26.12.2026). Neu seit der letzten Kopie (75a9c6a):

- Abgebrochene Abfragen reißen andere nicht mehr mit, die dieselbe Zelle oder dasselbe Manifest laden (#81).
- `loadManifestsFor(…, { retryFailed: true })` versucht ein fehlgeschlagenes Verzeichnis erneut (#81).
- Fotos können die Position des fotografierten Objekts tragen (`object`, #79). `photosNear` misst dann bis zum Objekt, `lat`/`lon` bleibt die Kamera.
- Allgemeine Art `photo` und eigene Arten der Herausgeber (#79). Ohne Angabe von `kind`/`kinds` kommen weiter nur die fünf Feuerwehr-Arten.

Dateien:

- `reader/index.js` ← `packages/reader/index.js`
- `core/constants.js` ← `packages/core/constants.js`
- `core/geo.js` ← `packages/core/geo.js`

Kopiert statt als npm-Abhängigkeit, weil das Paket für den Builder `sharp` mitbringt.
Nicht hier ändern: Änderungen im Projekt open-object-photos machen und die Dateien neu kopieren.
