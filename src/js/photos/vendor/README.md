# Vendor: open-object-photos Reader

Unveränderte Kopie aus https://github.com/FrnkMrz/open-object-photos (MIT), Stand Branch feature/water-tank-kind (PR #37: neue Art `water_tank`, Zisterne; davor #30: Gebiet im Register freiwillig, `order`/`limit` in `photosNear`, `MAX_PHOTOS_SHOWN`):

- `reader/index.js` ← `packages/reader/index.js`
- `core/constants.js` ← `packages/core/constants.js`
- `core/geo.js` ← `packages/core/geo.js`

Kopiert statt als npm-Abhängigkeit, weil das Paket für den Builder `sharp` mitbringt.
Nicht hier ändern: Änderungen im Projekt open-object-photos machen und die Dateien neu kopieren.
