# Umsetzungsplan: Migration der Hauptkarte von Leaflet auf MapLibre GL nativ (inkl. 3D-Gelände & 3D-Gebäude)

> **Status: Umgesetzt & gemergt (PR #391, 14.12.2026).** Alle Schritte (Bounds-/Geometrie-Entkopplung, native MapLibre-GL-Hauptkarte, Export/Fotos/Relay/Voice-Anbindung, 3D-Gelände + 3D-Gebäude sowie native CARTO-Vektorkarten inkl. Logo & Sprachwechsel) sind auf `main`. Nebenseiten (`/overlay/`, `/symbols/`, `/ortsplan/`) blieben wie geplant unberührt.

## 1. Ziel & Scope

Die Standard-Hauptkarte von OpenFireMap (`index.html`, `src/js/map.js`) soll von **Leaflet (`L.map` + `@maplibre/maplibre-gl-leaflet`)** auf **MapLibre GL JS nativ (`maplibre-gl` v6)** umgestellt werden. Dadurch werden echtes **3D-Gelände** (Kippen/Neigen, Drehen, Geländehöhe über Terrarium-DEM mit Überhöhungsfaktor) sowie optional **3D-Gebäude (`fill-extrusion`)** aus den Protomaps-Höhendaten direkt auf der Hauptkarte möglich.

### Scope
- **Im Scope:** Ausschließlich die Hauptkarte (`index.html`) und ihre Module:
  - `src/js/app.js`, `src/js/state.js`, `src/js/config.js`, `src/js/map.js`, `src/js/basemap-ofm.js`, `src/js/basemap-style.js`
  - `src/js/pipeline.js`, `src/js/api.js`
  - `src/js/export.js`, `src/js/ui.js`, `src/js/mobile-ui.js`, `src/input.css`
  - `src/js/photos/photos.js`, `src/js/photos/photo-gaps-mode.js`
  - `src/js/water-supply/map-relay.js`
  - `src/js/assistant/voice-ui.js`
  - Zugehörige Unit-Tests (`test/`) und Playwright-E2E-Tests (`tests/`)
- **Explizit außerhalb des Scopes (bleiben vorerst auf Leaflet):**
  - `src/js/ortsplan/*` (Ortsplan-Assistent & Blatt)
  - `src/js/symbols-page.js` (`/symbols/`)
  - `src/js/overlay-page.js` (`/overlay/`)
  - `public/assets/vendor/leaflet/`, `src/js/leaflet-global.js` sowie der `leaflet`-Alias in `vite.config.mjs` bleiben bestehen, solange diese Nebenseiten Leaflet nutzen.

> **Hinweis zum Referenzstand (`relay/app.js`):** Auf dem aktuellen `main`-Stand nutzt `relay/app.js` bereits natives MapLibre GL für OFM-PMTiles (`buildFireStyle`), Raster-Basiskarten (inkl. CARTO Raster) und GeoJSON-/DOM-Marker. Der 3D-Gelände-Schalter (`setTerrain` mit Terrarium-DEM) und ggf. CARTO-Vektorkarten + Logo sind auf diesem Branch noch nicht in `relay/app.js` enthalten — die Terrarium-DEM-Quelle (`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png`) ist jedoch bereits in `src/js/water-supply/elevation.js` und in der CSP von `index.html` (`connect-src`) vorhanden. Die neue 3D-Terrain- und Basemap-Logik wird so modular gebaut (`src/js/basemap-ofm.js` / neuer Helfer), dass sie sich später leicht zwischen Hauptkarte und `/relay/` teilen lässt.

---

## 2. Bestandsaufnahme aller `L.`- und `State.map`-Abhängigkeiten

Die Analyse der Hauptkarten-Module ergibt folgende konkrete Kopplungen an Leaflet (`window.L` / `L.*`) und die Leaflet-Map-API (`State.map`):

| Datei | Leaflet-Abhängigkeiten (`L.*`) | `State.map`-Methoden / Events | Aufwands-Einschätzung |
| :--- | :--- | :--- | :--- |
| `index.html` | `<link leaflet.css>`, `<script leaflet.js>`, Footer-Hinweis | — | Niedrig |
| `src/js/app.js` | `waitForLeaflet()` (`window.L.map`) | Prüfung `if (State.map)` | Niedrig |
| `src/js/basemap-ofm.js` | `import "@maplibre/maplibre-gl-leaflet"`, `window.L.maplibreGL(...)` | — (`renderBasemapToCanvas` nutzt bereits natives `maplibregl.Map`) | Mittel |
| `src/js/pipeline.js` | `L.latLngBounds(...)` (6 Stellen als Fallback-Check `typeof L !== 'undefined'`) | Keine direkten `State.map`-Aufrufe; erwartet Bounds-Objekt mit `getSouth/North/West/East`, `contains` | Niedrig |
| `src/js/api.js` | `L.latLngBounds(...)` in `cloneBounds()` | `getBounds()`, `getZoom()` | Niedrig |
| `src/js/map.js` | `L.map`, `L.layerGroup` (4×), `L.latLngBounds` (2×), `L.tileLayer`, `L.TileLayer`, `L.Polyline`, `L.circle`, `L.polyline` (2×), `L.marker` (4×), `L.divIcon` (5×), `L.DomEvent` (9×) | `getCenter`, `getZoom`, `getBounds`, `setView`, `flyTo`, `panBy`, `getContainer`, `createPane`/`getPane`, `addLayer`/`removeLayer`/`hasLayer`/`eachLayer`, `attributionControl`, `dragging`, `on`/`off`/`fire` (`moveend`, `movestart`, `zoom`, `zoomstart`, `zoomend`, `click`) | **Hoch (Kernstück)** |
| `src/js/export.js` | `L.latLngBounds`, `L.latLng` (3×), `L.rectangle` (2×) | `getZoom`, `getBounds`, `dragging.disable/enable`, `getContainer`, `removeLayer`, `on` (`mousedown`, `mousemove`, `mouseup`, `moveend`) | Mittel |
| `src/js/ui.js` | `L.divIcon`, `L.marker` (Standort-Punkt `State.userMarker`) | `getZoom`, `getCenter`, `removeLayer` | Niedrig |
| `src/js/photos/photos.js` | `window.L`, `L.layerGroup`, `L.polyline`, `L.marker`, `L.divIcon`, `L.latLng` + `.distanceTo()` | `getZoom`, `getBounds`, `getCenter`, `getContainer`, `panInside`, `on('moveend')` | Mittel |
| `src/js/photos/photo-gaps-mode.js` | Keine `L.*`, aber erwartet `marker.getElement()` / CSS-Klassen `.ofm-gap-missing` & `.ofm-gap-present` | `getZoom`, `getBounds`, `on('moveend')` | Niedrig |
| `src/js/water-supply/map-relay.js` | `L.divIcon`, `L.marker` (4×), `L.polyline` (2×), `L.layerGroup`, `L.DomEvent.disableClick/ScrollPropagation`, Selektor `.leaflet-marker-icon` | `fitBounds`, `panTo`, `getCenter`, `getContainer`, `removeLayer`, `on/off('click')` | Mittel |
| `src/js/assistant/voice-ui.js` | `globalThis.L.layerGroup`, `globalThis.L.circleMarker` | `setView`, `setZoom`, `getZoom`, `getBounds`, `removeLayer` | Niedrig |
| `src/input.css` | `.leaflet-marker-icon`, `.leaflet-tooltip`, `.leaflet-container .leaflet-control-attribution` | — | Niedrig |
| `test/` (Unit-Tests) | `test/water-supply/map-relay.test.js`, `test/assistant/voice-ui.test.js`, `test/progressive-render-state.test.js`, `test/europe.test.js` | Mock-`State.map` (`setView`, `getBounds`, `getZoom`, `L.marker`, `L.layerGroup`) | Mittel |
| `tests/` (Playwright E2E) | 12 Specs nutzen `.leaflet-container`, `.leaflet-marker-icon`, `.leaflet-tooltip`, `.leaflet-control-attribution`, `.leaflet-map-pane`, `State.map._layers`, `L.latLngBounds` | `State.map.setView`, `setZoom`, `getBounds`, `dragging.enabled()` | **Mittel–Hoch** |

---

## 3. Zentrale Architektur-Entscheidungen

### 3.1 Zoomstufen-Konvention (kritisch!)
- **Unterschied:** Leaflet nutzt 256-px-Kacheln (`zoom = 17`), MapLibre GL nutzt 512-px-Kacheln (`zoom_maplibre = zoom_leaflet - 1`, wie bereits in `src/js/basemap-style.js` über `const Z = (leafletZoom) => leafletZoom - 1;` dokumentiert).
- **Lösung:** Die gesamte App-Logik behält ihre etablierte **App-Zoom-Skala (entspricht Leaflet-Zoom)** bei:
  - Alle fachlichen Schwellwerte bleiben unverändert (Wachen ab Z12, Grenzen ab Z14, Hydranten/Defis ab Z15, 100-m-Kreis ab Z16, SVG-Symbole ab Z17, Hover-Tooltips ab Z18, `photos.minZoom`, `computeQueryZoom`).
  - Permalinks (`#17/48.12345/9.56789/ofm`), `ofm_last_view` in `localStorage` und `#zoom-val` bleiben 100 % abwärtskompatibel.
  - Ein schlanker Helper / `MapFacade` rechnet an der Grenze zu MapLibre zentral um: `toGlZoom(appZ) = appZ - 1` und `toAppZoom(glZ) = glZ + 1`.

### 3.2 Leaflet-unabhängige Bounds-Abstraktion (`src/js/geo-bounds.js`)
- Neues, kleines Modul ohne externe Abhängigkeiten mit API-Kompatibilität zu Leaflet **und** MapLibre `LngLatBounds`:
  - `createGeoBounds(south, west, north, east)` / `normalizeBounds(bounds)`
  - Methoden: `getSouth()`, `getWest()`, `getNorth()`, `getEast()`, `getSouthWest()`, `getNorthEast()`, `getCenter()`, `contains(pointOrBounds)`, `extend(pointOrBounds)`, `toBBoxString()`.
  - `distanceMeters()` existiert bereits in `map.js`/`geometry.js` und ersetzt `L.latLng(...).distanceTo(...)` in `photos.js`.

### 3.3 Marker-Rendering-Strategie (Performance, A11y & 3D-Geländehaftung)
Wir wählen einen **Hybrid-Ansatz**, der WebGL-Geschwindigkeit bei niedrigen Zoomstufen mit voller Barrierefreiheit (WCAG 2.2 AA) und 3D-Geländehaftung bei hohen Zoomstufen verbindet:

1. **Dot-Modus (niedrige Zoomstufen: Wachen Z12–13, Hydranten/Wasser/Defis Z15–16):**
   - **MapLibre GeoJSON-Source (`ofm-poi-dots`) + WebGL `circle`-Layer** (farbcodiert nach Typ: Hydrant, Wasser, Defi, Wache).
   - *Vorteile:* Tausende Punkte ruckelfrei bei 60 fps, kein DOM-Overhead, haften automatisch an der 3D-Geländeoberfläche, sind per Design nicht fokussierbar (wie bisher `keyboard: false`).
2. **SVG-Symbol-Modus (hohe Zoomstufen: Wachen ab Z14, Hydranten/Wasser/Defis ab Z17):**
   - **Native `maplibregl.Marker` (DOM-Marker)** mit den bestehenden SVG-Strings aus `getMarkerSvg(...)` und bestehendem Diffing-Cache (`State.markerCache`).
   - *Vorteile:*
     - Volle **WCAG 2.2 AA Barrierefreiheit** bleibt erhalten (`tabindex="0"`, `role="button"`, `aria-label`, `Enter`/`Space`/`F`/`S`, Screenreader-Ansagen, bestehende `a11y-markers.spec.js`).
     - Bestehende Dynamik (`cluster_badge`-Zahlen, Foto-Lücken-Klassen `.ofm-gap-missing` / `.ofm-gap-present` aus `photo-gaps-mode.js`) funktioniert ohne Sprites-Umbau 1:1 weiter.
     - **3D-Geländehaftung:** MapLibre GL v6 positioniert `maplibregl.Marker` automatisch auf der Terrain-Höhe am jeweiligen `[lon, lat]`-Punkt (inkl. korrekter Projektion beim Kippen/Drehen).
     - Bei Zoom ≥ 17 liegen typischerweise nur ~10–150 Marker im Ausschnitt; optionales Viewport-Culling für DOM-Marker außerhalb des Puffers schützt bei extrem dichten Innenstädten.
3. **Smart-Tooltips / Detail-Popups:**
   - Eigener, klar gekapselter Tooltip-Controller auf Basis von `maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: ... })` mit eigener CSS-Klasse `.ofm-tooltip`:
     - Öffnet per Hover ab App-Zoom ≥ 18, per Touch-Tap oder Tastatur (`Enter`/`Space`) ab App-Zoom ≥ 17.
     - 3-Sekunden-Schließtimer mit Pause bei `mouseenter` auf den Popup-Container.
     - Strikt **maximal 1 Tooltip gleichzeitig** offen (`State.openTooltipMarker`).
     - `decorateMarkerTooltip()` (Objektfotos) und `[data-ofm-relay]` (Schnell-Schlauchleitung) werden beim Öffnen wie bisher eingebunden.
4. **Vektor-Overlays auf der Karte (GeoJSON-Sources & MapLibre-Layer):**
   - **Gemeindegrenzen:** GeoJSON-Source `ofm-boundaries` + `line`-Layer (Farbe/Stärke passen sich dynamisch an `satellite` / `ofm_night` / Standard an, gestrichelt via `line-dasharray`).
   - **100-m-Radiuskreis:** Geodätisches Polygon (64 Punkte, berechnet über `geometry.js`) in GeoJSON-Source `ofm-range-circle` (`fill` + gestrichelte `line`) + `symbol`-Layer oder nicht-interaktiver DOM-Marker für das `100 m`-Label auf 11-Uhr-Position — haftet sauber am 3D-Gelände!
   - **Blaue Entfernungslinie:** GeoJSON-Source `ofm-distance-line` (`line`-Layer gestrichelt) + Label-Marker in der Mitte.
   - **Export-Auswahlrechteck:** GeoJSON-Source `ofm-export-selection` (`fill` + `line`-Layer).
   - **Objektfoto-Aufnahmeort:** GeoJSON-Source `ofm-photo-line` + `maplibregl.Marker` (gedrehter Pfeil).
   - **Schnell-Schlauchleitung (`map-relay.js`):** GeoJSON-Source `ofm-relay-route` (Casing + rote Linie wie in `relay/app.js`) + ziehbare `maplibregl.Marker` (P1, P2…, Z).
   - **Sprachbedienung-Highlights (`voice-ui.js`):** GeoJSON-Source `ofm-voice-highlights` (`circle`-Layer).
   - **Standort-Punkt (`State.userMarker`):** `maplibregl.Marker` mit pulsierendem CSS-Dot.

### 3.4 Basiskarten & Style-Wechsel
- **Alle Basiskarten als MapLibre-Style:**
  - `ofm` / `ofm_night`: `buildFireStyle(...)` aus `src/js/basemap-style.js` + eingebettete `underlay`-Raster-Source (CARTO Voyager / Dark) ganz unten im Layer-Stack. `needsUnderlay()` schaltet nur noch `map.setLayoutProperty('ofm-underlay', 'visibility', need ? 'visible' : 'none')` um — kein doppeltes Map-Rendering, kein Z-Index-Flickern.
  - `voyager`, `positron`, `dark`: Bleiben in dieser Migration als Raster-Style mit `CARTO_API_KEY` (1:1 wie aktuell in `config.js` und `relay/app.js`). Die Umstellung auf CARTO-Vektorstyles inkl. CARTO-Logo und App-Sprache (`name:${lang}`) erfolgt in einem **separaten Merge Request** nach Abschluss der 3D-Migration.
  - `satellite`, `topo`, `osm`, `osmde`, `bayern`, `bayern_dop`: MapLibre `raster`-Source mit `tileSize: 256` und expandierten `{s}`-Subdomains (`expandRasterTiles`).
- **Zentrale Overlay-Wiederherstellung (`style.load`):** Da `map.setStyle(...)` alle dynamischen Sources/Layers entfernt, registriert ein zentraler Hook (`onStyleReady` / `restoreAllOverlays()`) nach jedem Style-Wechsel automatisch:
  1. OFM-Icons (`registerIcons`),
  2. Terrain & Hillshade (sofern aktiv),
  3. Alle GeoJSON-Overlay-Sources & -Layers (Grenzen, Dot-Marker, 100-m-Kreis, Entfernungslinie, Export-Rechteck, Relay-Route, Foto-Linie, Voice-Highlights) mit ihren aktuellen Daten.
- **Tile-Error-Monitoring:** `tile-error-monitor.js` wird um einen MapLibre-Adapter (`map.on('error', ...)` auf Basemap-Source-Fehler) ergänzt, sodass `#basemap-unavailable-alert` wie gewohnt greift.

### 3.5 WebGL-Hinweis & Fehlerbehandlung
Da MapLibre GL zwingend WebGL (1 oder 2) benötigt, gibt es keinen stillen Leaflet-Fallback mehr auf der Hauptkarte:
- **Vorab-Prüfung (`hasWebGLSupport()`):** Vor `new maplibregl.Map(...)` wird geprüft, ob ein WebGL-Kontext erstellt werden kann.
- **Bei fehlendem WebGL oder `webglcontextlost`:**
  - Anzeige eines gut lesbaren, barrierefreien Hinweises (`role="alert"`) im `#map`-Container (i18n-Schlüssel z. B. `webgl_unavailable_title`, `webgl_unavailable_hint` in allen Sprachdateien).
  - Hinweis auf Hardware-Beschleunigung im Browser + funktionierende Links zu Hilfe/Impressum/Datenschutz.
  - Kein Absturz in `app.js`, `export.js` oder `photos.js` (`State.map` bleibt sauber `null`).

### 3.6 Datenschutz & CSP
- **Schritte 1–3:** Keine neuen externen Hosts (alle Raster-Tiles, Protomaps-PMTiles, Overpass, Nominatim, Photos, Relay bleiben unverändert).
- **Schritt 4 (3D-Gelände / Hillshade / optional CARTO-Vektor):**
  - Terrarium-DEM (`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png`) ist in `index.html` bereits in `connect-src` erlaubt, wird aber bisher nur auf `/relay/` genutzt. Sobald die Hauptkarte Terrarium-DEM lädt (nur bei aktivem 3D-Gelände / Hillshade!), **muss `datenschutz/index.html` im selben PR aktualisiert werden** (sowohl im Kopfkommentar als auch im deutschen und englischen Text).
  - Neue `localStorage`-Schlüssel (z. B. `ofm_terrain_3d` oder `ofm_buildings_3d`, falls persistent gespeichert) müssen ebenfalls in `datenschutz/index.html` dokumentiert werden.
  - Falls CARTO-Vektorstyles genutzt werden, müssen eventuelle neue CARTO-Hosts (`tiles*.basemaps.cartocdn.com` / `basemaps.cartocdn.com`) in CSP und `datenschutz/index.html` geprüft und dokumentiert werden.

---

## 4. Schrittweiser Umsetzungsplan (4 mergebare PRs + separater CARTO-Vektor-MR)

Jeder Schritt ist eigenständig lauffähig, hält `npm run test:ci`, `npm run lint`, `npm run i18n:check` und Playwright-E2E-Tests grün und kann einzeln gereviewt und gemergt werden. CARTO-Vektorstyles (inkl. CARTO-Logo und App-Sprache) werden bewusst in einem **separaten, nachgelagerten MR** umgesetzt.

### PR 1: Leaflet-Entkopplung in Geometrie, Bounds & Datenlayer
**Ziel:** `pipeline.js`, `api.js` und Hilfsfunktionen arbeiten vollständig ohne `L.latLngBounds` und `L.latLng`.
- **Änderungen:**
  1. Neu: `src/js/geo-bounds.js` (`GeoBounds`, `normalizeBounds`, `createGeoBounds`) — kompatibel mit Leaflet `LatLngBounds` und MapLibre `LngLatBounds`.
  2. `src/js/pipeline.js`: Alle 6 `L.latLngBounds`-Stellen auf `createGeoBounds` umstellen.
  3. `src/js/api.js`: `cloneBounds()` auf `normalizeBounds()` umstellen.
  4. `src/js/photos/photos.js`: `L.latLng(...).distanceTo(...)` durch `distanceMeters()` aus `geometry.js` ersetzen.
  5. Unit-Tests für `src/js/geo-bounds.js` hinzufügen; bestehende Tests (`pipeline.test.js`, `pipeline-europe.test.js`, `progressive-render-state.test.js`, `europe.test.js`) verifizieren.
- **Akzeptanzkriterium:** Hauptkarte läuft unverändert auf Leaflet; `pipeline.js` und `api.js` haben null `L.`-Referenzen; alle Unit- & E2E-Tests grün.

### PR 2: Hauptkarte 1:1 in 2D auf MapLibre GL nativ
**Ziel:** Die Hauptkarte (`map.js`, `app.js`, `basemap-ofm.js`, `ui.js`, `input.css`) rendert komplett über natives MapLibre GL in 2D (`pitch: 0, bearing: 0, maxPitch: 0` zunächst als 2D-Baseline) mit allen bestehenden Kernfunktionen.
- **Änderungen:**
  1. `src/js/basemap-ofm.js`: Native Style-Builder-Funktionen (`buildOfmStyle`, `buildRasterStyle`, `expandRasterTiles`, `ensureProtocol`, `registerIcons`) bereitstellen; `createOfmBasemapLayer` (Leaflet) bleibt für ggf. andere Aufrufer oder wird entfernt, falls nur `map.js` sie nutzt.
  2. `src/js/map.js`:
     - MapLibre-Instanz initialisieren (`canvasContextAttributes: { preserveDrawingBuffer: false }` im Normalbetrieb für Performance; Export rendert wie bisher über eigenen Offscreen-Canvas in `renderBasemapToCanvas`).
     - Zoom-Konvention (`toAppZoom` / `toGlZoom`) und `prefersReducedMotion()` (duration `0` bei `jumpTo`/`easeTo`/`flyTo`, Tastatur-Panning ohne Animation).
     - `setBaseLayer()` für alle 11 Ebenen inkl. OFM Tag/Nacht + `ofm-underlay`-Sichtbarkeitssteuerung, `style.load`-Overlay-Wiederherstellung und `tile-error-monitor.js`-Anbindung.
     - Hybrid-Marker-Rendering: GeoJSON-`circle`-Layer für Dots + `maplibregl.Marker` für SVG-Symbole (mit bestehendem `State.markerCache`-Diffing und voller Tastatur-A11y).
     - Smart-Tooltip-Controller (Hover ≥ Z18, Touch/Keyboard ≥ Z17, 3s-Timer, Single-Open, `decorateMarkerTooltip`, `[data-ofm-relay]`).
     - GeoJSON-Layer für Gemeindegrenzen, 100-m-Kreis (+ `100 m`-Label) und blaue Entfernungslinie (+ Distanz-Label).
     - Permalink (`#zoom/lat/lon/layer`), `shareMap()`, `ofm_last_view`, WebGL-Prüfung & Fehlerhinweis.
  3. `src/js/ui.js`: `State.userMarker` auf `maplibregl.Marker` umstellen; Zoom-/Center-Aufrufe an App-Zoom anpassen.
  4. `src/js/app.js`: `waitForLeaflet()` entfernen (MapLibre wird direkt als ES-Modul geladen); WebGL-Check vor `initMapLogic()`.
  5. `src/input.css`: `.ofm-marker`, `.ofm-tooltip`, `.maplibregl-ctrl-attrib` (Kontrast WCAG AA) stylen; `.ofm-gap-missing` / `.ofm-gap-present` auf die neuen Marker-Klassen anpassen.
  6. **Übergang für PR 3:** Falls Export/Photos/Relay/Voice nicht im selben PR umgestellt werden, wird PR 2 direkt mit PR 3 zusammengelegt ODER ein kleiner, klar markierter Übergangs-Adapter genutzt. *Empfehlung:* PR 2 und PR 3 zwar logisch getrennt planen, aber auf `main` nur mergen, wenn alle Features der Hauptkarte (inkl. Export/Photos/Relay/Voice) funktionieren — daher entweder PR 2+3 als Feature-Branch mit zwei sauberen Commits oder PR 2 erst hinter Feature-Flag/ohne Entfernen von `leaflet.js` aus `index.html`.
- **Akzeptanzkriterium:** Alle Basiskarten, Marker, Tooltips, Grenzen, 100-m-Kreis, Entfernungslinie, Ortung, Permalink und Barrierefreiheit funktionieren 1:1 in 2D.

### PR 3: Export, Objektfotos, Schnell-Schlauchleitung, Sprachbedienung & Tests
**Ziel:** Alle restlichen Hauptkarten-Verbraucher nativ auf MapLibre umstellen, Leaflet komplett aus `index.html` entfernen und alle Unit- sowie Playwright-E2E-Tests grün ziehen.
- **Änderungen:**
  1. `src/js/export.js`:
     - Auswahlrechteck (`startSelection`, `useViewAsSelection`, `handleSelectionEvents`, `clearSelection`, `cancelSelectionMode`) über MapLibre GeoJSON-Source `ofm-export-selection` + `map.dragPan.disable()/enable()` und MapLibre `mousedown`/`mousemove`/`mouseup` (`e.lngLat`).
     - `renderBasemapToCanvas` und Raster-/GPX-/CSV-Export verifizieren (nutzt `GeoBounds` + App-Zoom).
  2. `src/js/photos/photos.js` & `photo-gaps-mode.js`:
     - `showPhotoPosition()` auf GeoJSON-Linie + `maplibregl.Marker` (Pfeil) umstellen.
     - `keepVisibleBesideDialog()` über `map.project()` / `map.easeTo({ padding })` umsetzen (Ersatz für `L.Map.panInside`).
  3. `src/js/water-supply/map-relay.js`:
     - Route als MapLibre GeoJSON-Source (`ofm-relay-route`), ziehbare Marker (P1, Z) und Pumpen-Badges als `maplibregl.Marker` (analog `relay/app.js`).
     - `L.DomEvent.disableClick/ScrollPropagation` durch native `stopPropagation()`-Listener auf `#ofm-relay-panel` ersetzen; Klick-Filter auf `.ofm-marker, .ofm-tooltip, .maplibregl-ctrl, #ofm-relay-panel`.
  4. `src/js/assistant/voice-ui.js`:
     - `showMapHighlights()` auf GeoJSON-`circle`-Layer (`ofm-voice-highlights`) umstellen; `setView`/`setZoom` auf Map-Helper umstellen.
  5. `index.html`: `<link leaflet.css>` und `<script leaflet.js>` entfernen; Software-Hinweis aktualisieren.
  6. **Tests anpassen:**
     - Unit-Tests: `test/water-supply/map-relay.test.js`, `test/assistant/voice-ui.test.js`, `test/progressive-render-state.test.js`.
     - Playwright-E2E-Tests (alle 12 betroffenen Specs): Selektoren `.leaflet-container` → `.maplibregl-map`, `.leaflet-marker-icon` → `.ofm-marker`, `.leaflet-tooltip` → `.ofm-tooltip`, `.leaflet-control-attribution` → `.maplibregl-ctrl-attrib`, Map-API-Aufrufe in `page.evaluate()` aktualisieren.
     - `tests/a11y-contrast.spec.js` & `tests/a11y-markers.spec.js` & `tests/a11y-export-selection.spec.js` vollständig grün prüfen.
- **Akzeptanzkriterium:** Kein einziges `L.` mehr auf der Hauptkarte; `index.html` lädt kein Leaflet mehr; `npm run build`, `npm run lint`, `npm run i18n:check`, `npm run test:ci` und `npx playwright test` sind komplett grün.

### PR 4: 3D-Gelände, Hillshade & optionale 3D-Gebäude
**Ziel:** Echtes 3D-Gelände (Kippen, Drehen, Überhöhung) und optional 3D-Gebäude (`fill-extrusion`) auf der Hauptkarte aktivieren.
- **Änderungen:**
  1. **3D-Gelände (Terrarium-DEM):**
     - `raster-dem`-Source (`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png`, `encoding: 'terrarium'`, `tileSize: 256`, `maxzoom: 15`) — wird erst bei Aktivierung von 3D-Gelände oder Hillshade hinzugefügt (kein unnötiger Datenverkehr im 2D-Standardbetrieb).
     - `map.setTerrain({ source: 'ofm-terrain-dem', exaggeration })` mit wählbarem Überhöhungsfaktor (`Aus / 1× / 1,5× / 2×`), `maxPitch: 70`, `pitchWithRotate: true`.
     - Sanftes Kippen auf z. B. `pitch: 50` beim Einschalten von 3D (bei `prefers-reduced-motion` ohne Animation via `jumpTo`), Rückkehr auf `pitch: 0, bearing: 0` beim Ausschalten.
     - Kompass- / Nord-Reset-Button & 3D-Steuerung für Desktop (`ui.js`) und Mobile (`mobile-ui.js`), vollständig tastaturbedienbar und WCAG-konform.
     - Optional: **Hillshade-Layer** auf `ofm` / `ofm_night` aus derselben DEM-Source.
  2. **Optionale 3D-Gebäude (`fill-extrusion`):**
     - Erweiterung in `src/js/basemap-style.js`: Bei aktivierten 3D-Gebäuden wird der `buildings`-Layer (ab App-Zoom 15/16) als `fill-extrusion` mit `fill-extrusion-height: ['coalesce', ['get', 'height'], 8]`, `fill-extrusion-base: ['coalesce', ['get', 'min_height'], 0]` und gedämpften Farben aus `COLORS`/`NIGHT_COLORS` (kein Rot) gerendert.
     - Eigener Schalter (z. B. im Ebenen-/3D-Menü, Standard aus oder gekoppelt an 3D-Modus — im UI klar getrennt schaltbar).
  3. **Daten-Abruf & Export im 3D-Modus:**
     - **Wichtiges Risiko abfangen:** Bei stark gekippter 3D-Ansicht (`pitch > 45°`) reicht `map.getBounds()` sehr weit bis zum Horizont → zu große Overpass-/Pipeline-BBox!
     - **Lösung:** BBox für POI-/Grenz-Abrufe bei `pitch > 0` auf einen sinnvollen Radius um das Kartenzentrum (bzw. äquivalente 2D-Ausschnittsgröße bei aktuellem Zoom) begrenzen.
     - Export-Auswahlrechteck: beim Starten der Rechteck-Auswahl optional vorübergehend auf `pitch: 0, bearing: 0` wechseln (oder Hinweis), damit DIN-A4-Seitenverhältnisse exakt bleiben.
  4. **i18n & Datenschutz:**
     - Neue UI-Texte für 3D-Gelände, Überhöhung, 3D-Gebäude, Kompass und WebGL-Hinweis in allen Sprachdateien (`src/js/lang/*.js`) pflegen (`npm run i18n:check`).
     - `datenschutz/index.html` (DE + EN + Kopfkommentar) aktualisieren: Terrarium-DEM (`s3.amazonaws.com/elevation-tiles-prod/`) nun auch auf der Hauptkarte bei aktiviertem 3D-Gelände/Hillshade, plus eventuelle neue `localStorage`-Schlüssel.
  5. **E2E-Tests:** Neuer Playwright-Test für 3D-Toggle (`Aus → 1× → 1,5× → 2× → Aus`), Pitch/Bearing-Änderung, Nord-Reset und 3D-Gebäude-Toggle.
- **Akzeptanzkriterium:** 3D-Gelände und 3D-Gebäude funktionieren auf Desktop & Mobile; Marker, Grenzen, 100-m-Kreis und Schlauchleitung haften sauber am Gelände; alle Tests, Linter und `i18n:check` grün.

---

## 5. Risiken & Gegenmaßnahmen

| Risiko | Auswirkung | Gegenmaßnahme |
| :--- | :--- | :--- |
| **Zoom-Offset (512 px vs. 256 px)** | Falsche POI-Schwellwerte, kaputte Permalinks, verschobene Zoom-Anzeige | Strikte Kapselung `toAppZoom`/`toGlZoom` an einer Stelle; Unit-Tests für Permalink und Schwellwerte |
| **Horizont-BBox bei 3D-Pitch (`getBounds()`)** | Riesige BBox bei `pitch = 60°` → Overpass-Timeouts, zu viele PMTiles-Kacheln | BBox-Clamping auf äquivalente 2D-Größe um `map.getCenter()` bei `pitch > 0` |
| **`setStyle()` löscht Overlays** | Grenzen, Dots, 100-m-Kreis, Relay-Route verschwinden nach Basiskarten-Wechsel | Zentraler `style.load`-Handler, der alle aktiven GeoJSON-Sources/Layers und Terrain deterministisch wiederherstellt |
| **WebGL-Verfügbarkeit / Context-Loss** | Leere Karte auf Geräten ohne WebGL oder in Headless-Browsern | Vorab-Check + `webglcontextlost`-Listener mit klarem, barrierefreiem Hinweis; Playwright-WebGL-Konfiguration prüfen |
| **DOM-Marker-Performance bei sehr vielen Markern** | Ruckeln bei Zoom 17 in Großstädten | Dots (Z12–16) komplett in WebGL; DOM-Marker erst ab Z17 (Wachen ab Z14) + bestehendes Diffing + optionales Viewport-Culling |
| **A11y-Regression (WCAG 2.2 AA)** | Tastaturfokus auf Markern, Screenreader-Ansagen, Kontrast der Attribution | DOM-Marker im Symbol-Modus behalten; bestehende `a11y-*.spec.js` als verbindliches Gate nutzen |
| **Bundle-Größe beim Erststart** | `maplibre-gl` wird nun beim Start statt lazy geladen | Bereits lokal gebündelt mit separatem Worker (`maplibre-gl-worker.mjs`) und Service-Worker-Caching; Leaflet entfällt komplett auf `index.html` (~150 KB gespart) |
| **Koordinatenreihenfolge `[lat, lon]` vs. `[lng, lat]`** | Marker/Polygone landen im Meer (vertauschte Koordinaten) | Klare Konvention: interne App-Strukturen bleiben `{ lat, lon }`, Umwandlung zu `[lon, lat]` ausschließlich an der MapLibre-Schnittstelle |

---

## 6. Test- & Verifikationsplan

Nach jedem PR verbindlich ausführen:
1. **Qualitäts-Checks:**
   - `npm run lint`
   - `npm run i18n:check`
   - `npm run build` (inkl. Prüfung, dass Nebenseiten `ortsplan/`, `symbols/`, `overlay/` weiterhin fehlerfrei bauen)
2. **Unit-Tests:**
   - `npm run test:ci` (insbesondere neue `geo-bounds.test.js`, `pipeline.test.js`, `pipeline-europe.test.js`, `progressive-render-state.test.js`, `basemap-style.test.js`, `map-relay.test.js`, `voice-ui.test.js`)
3. **Playwright-E2E-Tests:**
   - `npx playwright test` (alle Hauptkarten-Specs: `map.spec.js`, `progressive-render.spec.js`, `pipeline-performance.spec.js`, `export-*.spec.js`, `photos.spec.js`, `photo-gaps.spec.js`, `a11y*.spec.js`, `legal.spec.js`)
   - Sicherstellen, dass `ortsplan.spec.js` und `status.spec.js` unberührt grün bleiben.
4. **Manuelle Prüfung (Desktop + Mobile-Viewport):**
   - Alle 11 Basiskarten umschalten (inkl. OFM Tag/Nacht über DACHLiLu-Grenze hinaus → CARTO-Underlay).
   - Hydranten/Wachen/Defis: Dot → SVG Übergang, Hover-Tooltip, Touch-Tap, Tastatur (`Tab`, `Enter`, `F`, `S`, `Escape`), 100-m-Kreis, Ortung + blaue Linie.
   - Export: Rechteck ziehen, „Ausschnitt übernehmen“, PNG/PDF/GPX/CSV.
   - Objektfotos, Schnell-Schlauchleitung, `?voice=1`.
   - Ab PR 4: 3D-Gelände (`Aus / 1× / 1,5× / 2×`), Kippen/Drehen, Nord-Reset, 3D-Gebäude, Marker-Haftung am Hang, BBox-Verhalten bei gekippter Kamera.
