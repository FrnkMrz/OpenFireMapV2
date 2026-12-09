# Vendor: open-object-photos Reader

Unveränderte Kopie aus https://github.com/FrnkMrz/open-object-photos (MIT), Stand main 75a9c6a (inkl. #48, gemergt 08.12.2026; Dateien unverändert gegenüber der vorigen Kopie). Neu seit der letzten Kopie: `photosInBounds` (#47, #48) für die Karte „Fehlende Fotos“ und `sourceRepo` im Register (#30-Nachfolger, hier ungenutzt). Davor: #37 neue Art `water_tank`, #30 Gebiet im Register freiwillig, `order`/`limit` in `photosNear`, `MAX_PHOTOS_SHOWN`:

- `reader/index.js` ← `packages/reader/index.js`
- `core/constants.js` ← `packages/core/constants.js`
- `core/geo.js` ← `packages/core/geo.js`

Kopiert statt als npm-Abhängigkeit, weil das Paket für den Builder `sharp` mitbringt.
Nicht hier ändern: Änderungen im Projekt open-object-photos machen und die Dateien neu kopieren.
