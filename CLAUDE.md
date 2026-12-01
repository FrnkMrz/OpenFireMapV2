# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

OpenFireMapV2 is a client-side interactive web map for fire-service-related objects (fire stations, hydrants, water supply points, defibrillators) built on OpenStreetMap data. Non-commercial learning project. MIT licensed.

## Tech Stack

- **Vanilla JavaScript** (ES modules, no framework)
- **Vite** for bundling/dev server (builds to `docs/`)
- **Leaflet** for map rendering (npm dependency)
- **Tailwind CSS** v4 (`@tailwindcss/vite`, configured in CSS: `src/input.css`, `src/tailwind-v3-theme.css`)
- **Vitest** for unit tests, **Playwright** for e2e tests
- **OpenStreetMap / Overpass API / Nominatim** for geodata
- No backend — fully client-side, deployed via GitHub Pages

## Project Structure

```
src/
  js/           # Application JavaScript (ES modules)
    lang/       # i18n translation files (30+ languages)
    config.js   # Central config (URLs, colors, zoom, performance) — no magic numbers in code
    app.js      # Main entry: bootstraps i18n → UI → Leaflet → map → export (lazy)
    map.js      # Map init, markers, permalink (#zoom/lat/lon/layer), share
    api.js      # Overpass/Nominatim API calls
    cache.js    # Client-side caching (localStorage, configurable TTL)
    state.js    # Shared mutable app state (singleton object)
    ui.js       # Desktop UI logic and event wiring
    mobile-ui.js # Additive mobile UI layer (IIFE, triggers desktop buttons via .click())
    i18n.js     # Internationalization (default: de, fallback: en)
    net.js      # Network utilities (fetch with AbortController/retry)
    pipeline.js # Local pipeline integration (PMTiles vector tiles & GeoJSON)
    geometry.js # Pure geometry helpers (point/rect in polygon), used by pipeline.js and europe.js
    europe.js   # Europe extension (manifest, required countries, eligibility), used by pipeline.js behind a flag (on; off = emergency brake)
    export.js   # Map export (PNG/PDF via jsPDF + html2canvas, lazy-loaded)
    version.js  # Version constant
    status/      # Pipeline-Statusseite /status/ (model, texts, charts, load, status)
    ortsplan/    # Ortsplan-Assistent /ortsplan/ und Blatt /ortsplan/blatt/ (MapLibre, lazy; gate, sources, wizard, blatt, Layout-Module)
  input.css     # Tailwind CSS source
status/index.html  # Pipeline-Statusseite (zweiter Vite-Einstieg → /status/)
help/           # Hilfe-Bereich /help/ (DE) und /help/en/: Layout, Seitenvorlagen, Texte, Bildschirmfotos-Skript
ortsplan/index.html, ortsplan/blatt/index.html  # Ortsplan-Seiten (weitere Vite-Einstiege, noindex, eigene CSP)
public/         # Static assets served as-is (sw.js, manifest.json, favicons, vendor assets)
index.html      # Single page entry point (Vite root)
scripts/
  i18n-check.mjs  # i18n completeness checker
docs/           # Build output → deployed to GitHub Pages
test/           # Vitest unit tests (*.test.js)
tests/          # Playwright e2e tests (*.spec.js)
```

## Build & Development

```bash
npm install           # Install dependencies
npm run dev           # Vite dev server at http://localhost:5173
npm run build         # Build to docs/ (Vite)
npm run preview       # Preview the production build
npm run lint          # ESLint on src/**/*.js
npm run i18n:check    # Check i18n translation completeness
```

### Testing

```bash
npm test                    # Vitest (watch mode) — unit tests in test/
npm run test:ci             # Vitest (run once, no watch)
npm run test:coverage       # Vitest with coverage report
npx playwright test         # Playwright e2e tests (requires dev server running or starts one)
npx playwright test tests/map.spec.js  # Run a single e2e spec
```

E2E specs import `test`/`expect` from `tests/helpers/fixtures.mjs`, not from `@playwright/test` (a unit test checks this): the fixture replaces all CARTO tiles with a grey placeholder, because real requests count against the account's monthly quota. Self-launched browsers additionally need `stubCartoTiles(page)`.

## Deployment

GitHub Actions workflow (`.github/workflows/pages.yml`) runs on push to `main`:
1. `npm ci` + `npm run build`
2. Deploys `docs/` to GitHub Pages

Der Deploy-Job hat ein Limit von 15 min. Scheitert er, zeigt der Schritt „Show Pages and deployment state“ den Zustand (Pages-Konfiguration, letzte Deployments, nur lesend). Bekannter Fehler: HTTP 400 „due to in progress deployment. Please cancel <sha> first“ bei einem längst stornierten Deployment (05.11.2026). Abbrechen per API half nicht, GitHub hob die Sperre nach gut einer Stunde selbst auf: warten, dann „Re-run failed jobs“.

## Code Conventions

- Comments and internal documentation are in **German**
- Code uses **ES module** syntax (`import`/`export`)
- Central configuration lives in `src/js/config.js`
- Translation files in `src/js/lang/` export a single object with translation keys
- Module type is `commonjs` in package.json but source uses ES modules (Vite handles this)

## Git Conventions

- Main branch: `main`
- Commit messages: short, descriptive (English)
- Branch naming: `feature/`, `fix/`, `perf/` prefixes

## Key Architecture Notes

- **Bootstrap order** (`app.js`): i18n → UI → wait for `window.L` (Leaflet via CDN/vendor) → `initMapLogic()` → lazy-import `export.js`
- **Ortsplan** (`/ortsplan/` Assistent, `/ortsplan/blatt/` Blatt; Code in `src/js/ortsplan/`): druckfertiger Orts- und Hydrantenplan (PDF/PNG) mit MapLibre aus PMTiles, ganz im Browser. Nur per Link erreichbar (kein Menüeintrag, `noindex`), nur am Computer: `gate.js` zeigt auf Smartphones (Touch als Hauptzeiger, kurze Fensterseite < `Config.ortsplan.phoneMaxShortSide`) oder bei `Config.ortsplan.enabled = false` (Notbremse) einen Hinweis und lädt MapLibre gar nicht (`start-*.js` importieren erst danach). `sources.js` bestimmt die Quellen: Basiskarte über die Zeigerdatei `basemap/de.json` der Pipeline-Domain (`file`, `built_at`, `osm_data_until`; fehlt sie, erscheint „Basiskarte noch nicht verfügbar“), Feuerwehr-Ebenen aus der Pipeline-PMTiles. Im Dev-Server liefert `?area=<name>` lokale Dateien aus `tools/ortsplan-spike/data` (`/ortsplan-data/`, Plugin in `vite.config.mjs`, im Build nicht enthalten). Schriften liegen selbst gehostet unter `public/ortsplan-fonts/` (Noto Sans, OFL), eigene CSP je Seite. Die Basiskarte (Protomaps, ODbL) wird im privaten Pipeline-Repo gebaut, Betriebsdetails gehören nicht hierher. Skripte zur Browserprüfung: `tools/ortsplan-spike/` (siehe dortige README).
- **Statusseite** (`status/index.html`, `src/js/status/`): eigene Seite ohne Karte, lädt `eu/regions.json` und `metadata.json` live aus `pipeline.openfiremap.org`, Deutsch/Englisch (Wahl unter `ofm_status_lang`, bewusst nicht `ofm_lang` der Karte: die Karte hat keinen Sprachschalter und bliebe sonst auf Englisch hängen). `model.js` ist rein und getestet; Einwohner (`src/data/status-population.json`) sind amtliche Werte mit Quelle je Land (Eurostat, Weltbank, NISRA), angepasst an den Zuschnitt der Auszüge; DACHLiLu-Länder einzeln stehen in `src/data/status-dach-snapshot.json`, bis der Builder `features.<ebene>.by_country` schreibt. Neues Land im Manifest braucht Einwohnerzahl und englischen Namen (`COUNTRY_EN`), ein Test prüft beides.
- **Hilfe** (`help/`, `scripts/build-help.mjs`, `src/help.css`, `src/js/help/help.js`): eigene helle Seite ohne Karte und ohne Tailwind, Deutsch unter `/help/`, Englisch unter `/help/en/`. `build-help.mjs` setzt Texte aus `help/text/<sprache>.json` in `help/layout.html` und `help/pages/*.html` ein (Startseite, fehlender Schlüssel bricht den Build ab) und rendert die Anleitungen aus `help/content/<sprache>/<seite>.md` (Markdown mit Frontmatter, `## Titel {#id}`, Blöcke `:::figure`/`:::tip`/`:::note`/`:::warn`/`:::steps`; gleiche Seiten, IDs und Bilder in allen Sprachen, ein Test prüft das; Ausnahme: `languages: de` im Frontmatter beschränkt eine Seite auf Deutsch, z. B. `fire-brigades` (gilt nur für Deutschland), Vorlagen-Abschnitte nur für Deutsch in `<!--only:de-->…<!--/only-->`, siehe `help/TRANSLATING.md`) in `help/article.html` und schreibt `help/[en/]index.html` (nicht versioniert); `vite.config.mjs` ruft es vor jedem Lauf auf, im Dev-Server baut ein Plugin bei Änderungen neu. Schriften (Barlow, OFL) liegen selbst gehostet unter `public/help/fonts/`, die CSP erlaubt nur `'self'` (auch kein `style`-Attribut: Hotspots kommen als `data-x/-y`, `help.js` setzt die Lage). Bildschirmfotos und Hotspot-Lagen erzeugt `npm run help:shots` von der Live-Karte (`public/help/img/`, `help/shots.json`). Der Link im Dialog „Info & Recht“ (`[data-help-link]`) zeigt je nach Sprache auf `/help/` oder `/help/en/` (`i18n.js`). Die Kartenzeichen-Seite `/symbols/` nutzt denselben Stil (`src/help.css`, Klassen `sym-*`), bleibt aber bei den App-Sprachdateien (30 Sprachen). Die Hilfe verwendet das App-Icon (`/favicons/`) als Logo; Nummern in Bildschirmfotos sind dunkel (aktiv gelb), nie rot, damit sie sich von den Kartensymbolen abheben.
- **Impressum & Datenschutz** (`impressum/index.html`, `datenschutz/index.html`, Stil `src/legal.css`): statische Seiten ohne Skript, Deutsch oben, Englisch unter `#en`, eigene CSP. Der Kopfkommentar der Datenschutzerklärung nennt die Code-Stellen jeder Aussage: Wer den Datenfluss ändert (neuer Host im Browser, neue Kartenebene, neuer Speicherschlüssel, andere Speicherdauer), passt die Seite im selben PR an. Links mit `data-legal-page="imprint|privacy"` bekommen ihr Ziel aus der festen Liste `LEGAL_PAGES` in `i18n.js` (außer bei Deutsch mit `#en`); aus der Karte und dem Ortsplan öffnen sie einen neuen Tab.
- **Mobile UI** (`mobile-ui.js`): loaded as an IIFE script tag, not imported. Detects mobile via `pointer: coarse` / touch / `window.innerWidth < 1370`, hides desktop controls, proxies actions by calling `.click()` on hidden desktop buttons — no logic is duplicated
- **State** (`state.js`): single mutable singleton; all modules share it via import. Key fields: `map`, `markerLayer`, `cachedElements`, `isFetchingData`, `isFetchingBoundaries`, `pendingBufferFetches`, `activeFetchBounds`, `activeLayerKey`, `exportFormat`, `selection`
- **Permalink**: URL hash format `#zoom/lat/lon/layer` (e.g. `#17/48.12345/9.56789/topo`), updated debounced on map move
- **Overpass requests**: debounced; endpoints tried once each in shuffled order — 429/5xx/timeout put an endpoint on cooldown and move on (timeouts are a `TimeoutError` from `net.js`, not an `AbortError`); background requests run `silent`; cancelled via `AbortController` on new request
- **Cache**: IndexedDB-backed (`OFM_DB`) with user-configurable TTL via `localStorage` (Off / 1h / 1d / 3d / 7d / 30d, default 7 days)
- **Export**: jsPDF + html2canvas, lazy-loaded on startup; area limit `Config.exportMaxSideKm` (10 km per side, for drawn rectangle, view selection and every export format; `assertExportArea` in export.js) prevents browser OOM; wartet auf `pendingBufferFetches` ohne feste Timeouts. Bei Kartenzoom < 15 (Cache ohne Hydranten) lädt `generateMapCanvas` die Daten selbst über `fetchDataForExport` (api.js): zuerst Pipeline (`standalone: true`, kein Pufferring, `activeFetchBounds` der Karte bleibt unberührt, Frist `exportPipelineTimeoutMs`), dann Overpass mit Gesamtfrist `exportFetchTimeoutMs` über alle Server (`TimeoutError`); dazu das Live-Delta (`applyExportPoiDelta`, ohne Karten-State); die Pipeline-Frist beendet auch hängende Schritte (`raceAbort`) und ein abgelaufenes Limit gilt nie als Erfolg; bei Fehler eine Meldung statt Cache-Ersatz ohne Hydranten. GPX/CSV laden unter Zoom 15 ebenso selbst (`loadElementsForListExport`, ohne Grenzen). Die Vorabprüfung „Keine Objekte“ in `openTitleConfirmation` (ui.js) entfällt für alle Formate unter Zoom 15. Gestaltung `State.exportLayout` (Schalter PLAN/NUR KARTE, nicht gespeichert): `'plain'` lässt in `exportCanvasLayout` Rand, Kopf und Fuß weg (DIN: die Karte selbst im A4-Verhältnis), `drawPlainOverlay` schreibt die Quellenangabe (`exportAttributionText`: OpenFireMap, OSM/ODbL, tatsächlich gezeichnete Grundkarte) umgebrochen unten rechts ins Bild und den Maßstab unten links, mit Druckrand `Config.exportPlain.printSafeMm`; das PDF ist dann A4 randlos (DIN) bzw. so groß wie das Bild (Frei)
- **Pipeline / PMTiles**: Cloudflare R2 ist die primäre Datenquelle hinter `pipeline.openfiremap.org` (DACHLiLu PMTiles Vektorkacheln via HTTP Range Requests). Dank z14-Optimierung (≈ 182 MiB inkl. OSM-IDs < 512 MiB Limit) liefert der Cloudflare Edge Cache zuverlässig mit `HIT` aus (2–6 Kacheln pro Viewport). Automatisches Cache-Busting via `metadata.json` (`?v=<generated_at>`) und Abdeckungsprüfung (`PmtilesCoverageMismatch`) verhindern Stale-Cache-Ausfälle. Fallback-Kaskade: PMTiles -> Overpass. R2-CORS erlaubt `https://openfiremap.org` und `http://localhost:5173` – lokal daher immer `npm run dev` auf Port 5173 nutzen, andere Ports werden blockiert.
- **Europa-Erweiterung (`europe.js`, in `pipeline.js` eingebunden)**: Je Land eine PMTiles-Datei im Manifest `eu/regions.json` (Pipeline-Repo, R2). `europe.js` liest das Manifest streng (Dateiname muss `eu/<land>-<Stempel>.pmtiles` zu genau diesem Land sein), bestimmt die nötigen Länder aus den Rechtecken (Vorfilter) und den groben Umrissen (Land vereinfacht, ca. 5 km nach außen gepuffert) in `coverage/europe.js` (generiert vom Pipeline-Repo, nicht von Hand ändern; Frankreichs Rechteck reicht z. B. bis Benelux und Rhein, sein Umriss nicht) und prüft die Eignung eines Ausschnitts (Abdeckung plus jedes nötige Land im Manifest, sonst Overpass). `pipeline.js` nutzt das: `isPipelineEligible` = DACHLiLu (wie bisher) oder Europa; `fetchPipelinePmtiles` und `fetchPipelineBoundaries` öffnen bei Bedarf mehrere Dateien (`planPipelineSources`), führen Punkte per `type:id` zusammen, geben Grenzstücken der Länder-Dateien die Kennung davor (`feat.id` zählt je Datei) und trennen den Kachel-Cache je Quelle. Datenstand (`getPipelineOsmDataUntil(ergebnis)`/`getPipelineGeneratedAt(ergebnis)`) = ältester Stand der beteiligten Dateien, am Ergebnis der Anfrage (`pipelineMeta`, nicht global: eine überholte Anfrage darf den Stand einer neueren nicht überschreiben), ohne Overpass-Delta über `liveDeltaMaxAgeDays` (10). Der Pufferring wird nur geladen und als abgedeckt gemeldet, wenn auch der Ring vollständig von veröffentlichten Ländern bedient wird (`planRingSources`), sonst gilt nur der Ausschnitt selbst (nicht die größere Kachel) als abgedeckt. Länder, die nur der Ring berührt, aber in eine sichtbare Kachel ragen, werden für diese Kachel nachgeladen. Gemeindegrenz-Wege auf einer Landesgrenze liegen in den Auszügen beider Länder (ohne gemeinsame ID, Geofabrik schneidet mit ganzen Wegen): `fetchPipelineBoundaries` zeichnet im Mehrquellen-Weg dieselbe Linie (Koordinaten auf 1e-5 Grad gerundet, richtungsunabhängig, `boundaryLineSignature`) je Kachel nur einmal; die erste Datei (DACHLiLu vor den Ländern) behält sie, innerhalb einer Datei wird nichts entfernt. Mit Europa an gilt dasselbe für einen DACHLiLu-Ausschnitt, dessen Ring über die DACHLiLu-Grenze ragt (kein Ring, nur der Ausschnitt als abgedeckt); mit Europa aus bleibt der Ring wie bisher. Die Header der gewählten Quellen müssen den Ausschnitt (bzw. den Ring) zusammen vollständig abdecken, sonst `PmtilesCoverageMismatch` (Overpass) bzw. kein Ring: eine teilweise veröffentlichte Datei darf nicht als geladen gelten. Die Ring-Planung läuft parallel zu den sichtbaren Kacheln und wird erst danach abgewartet (höchstens `ringPlanTimeoutMs`, 1500 ms): ein langsamer Länder-Header verzögert den Erst-Render nicht. Ausschnitt und Ring nutzen einen Manifest-Stand (eine Auffrischung mitten in der Abfrage ändert nichts). Ein Ausschnitt, der nur dank Europa in der Pipeline liegt, fällt bei PMTiles-Ausfall nie auf die DACHLiLu-GeoJSON-Dateien zurück (Fehler, dann Overpass); Europa-Eignung braucht `usePmtiles`. `isPipelineEligible` stößt das (Neu-)Laden von Manifest und Abdeckung im Hintergrund an (nicht geladen, abgelaufen oder gescheitert; nach einem Fehler frühestens nach `manifestRetryMs`, 30 s), ein Fehler beim Start sperrt Europa also nicht für die Sitzung. `ensureEuropeReady()` wartet vor der Eignungsprüfung (`fetchOSMData`, `fetchBoundaryData`) höchstens `manifestTimeoutMs` auf die Europa-Daten, damit auch der erste Abruf an einem Start-Ort in Europa die Pipeline nimmt (kein Warten für DACHLiLu, grob außerhalb aller Länder laut `roughBounds` (Liste von Rechtecken: Europa, Japan, Taiwan, Malaysia-Singapur-Brunei), bei Zoom unter 12 und nach einem Fehler innerhalb von `manifestRetryMs`). Liegt der Ausschnitt in DACHLiLu oder ist Europa aus/nicht bereit, bleibt es beim bisherigen Weg (eine Datei, Header-Prüfung). Hinter `Config.pipeline.europe.enabled` (seit dem Ausrollen aller 40 Länder an; `false` ist die Notbremse: dann gilt nur DACHLiLu). Geometrie-Hilfen liegen in `geometry.js`. Seit 28.11.2026 laufen Japan, Taiwan und Malaysia-Singapur-Brunei (Singapur hat keinen eigenen Geofabrik-Auszug) über denselben Weg: gleiches Manifest, Präfix `eu/`, Schlüssel `*_europe`; die Texte dazu sind neutral („Länder-Vektorkacheln“).
- **Schutzfilter Wachen-Ebene**: `LAYER_TAG_GUARDS` in `pipeline.js` lässt in der Ebene `fire_stations` nur Objekte mit `amenity=fire_station` oder `building=fire_station` durch. Die Pipeline lieferte bis 04.10.2026 auch Referenzobjekte (Tore, Eingänge, Türen; 11 %), die `renderMarkers` sonst ab Zoom 15 als Hydranten-Punkte zeichnet. Die Filter-Tabelle muss zu den Ebenen-Filtern im Builder passen (Pipeline-Repo).
- **Live-Delta (PMTiles + Overpass)**: `metadata.json` enthält `osm_data_until` (OSM-Datenstand aus dem PBF-Header, nicht `generated_at` = Build-Zeit); POI-Kacheln tragen `@type`/`@id`, die `geoJsonFeatureToElement()` als `type`/`id` übernimmt. Nach dem PMTiles-Laden holt `api.js` per Overpass `newer:` die Änderungen für den geladenen Bereich inkl. Pufferring und ersetzt/ergänzt per `type:id` (`mergePoiDelta`). Gelöschte Objekte erkennt `newer:` nicht. Schalter `Config.pipeline.liveDelta`. Frische-Check (`isDeltaResponseFresh` in api.js, `Config.pipeline.liveDeltaMaxLagMs` 6 h): Jede Overpass-Antwort nennt ihren Stand (`osm3s.timestamp_osm_base`); das Delta gilt nur, wenn der Stand neuer als der Pipeline-Stand ist und höchstens 6 h zurückliegt, sonst (z. B. Spiegel mit Tagesauszug, würde „aktiv, 0 Änderungen“ vortäuschen) ist der Server für Deltas `endpointStaleMs` (15 min) übersprungen (`staleUntil`, kein Cooldown für normale Abfragen), der Fehler heißt `err_stale` und `deltaReason: 'stale'` zeigt den passenden Text. Regionale Spiegel (z. B. nur Europa) brauchen vor der Aufnahme in `overpassEndpoints` eine Gebietsprüfung, sonst liefern sie außerhalb leere, gültige Antworten.
- **Progressives Rendern & Pufferung**: Sichtbarer Kartenausschnitt wird mit `isPartial: true` sofort gezeichnet, der Pufferring asynchron im Hintergrund geladen. `pendingBufferFetches` (`Set`) sichert den Export, `activeFetchBounds` verhindert unnötiges Neu-Rendern und schützt aktive Pufferringe bei kleinen Kartenbewegungen.
- **Pipeline-Betrieb (privates Repo)**: Build, Upload und Monitoring der PMTiles-Pipeline (Builder, Hosting, Monitoring) liegen im privaten Repo `FrnkMrz/openfiremap-dach-pipeline`, nicht hier. Dieses Repo enthält nur die Client-Seite (`src/js/pipeline.js`, Abdeckungspolygone in `src/js/coverage/`). Keine Betriebsdetails (Hosts, Pfade, Zugänge) in dieses öffentliche Repo schreiben.
- **Datenstand-Anzeige** (`data-status.js`): Zustand in `State.dataStatus` (`source`: pipeline/overpass/cache, `baseTimestamp` = `osm_data_until`, `deltaStatus`, `loadPhase`); alle Schreibzugriffe gehen über `updateDataStatus()`, nie direkt auf `#data-status`. Das Popover (`#data-info-popover`) gibt es auf allen Breiten. Ab 769 px öffnet die Zeile `#data-info-row` (Button `#data-info-btn`) es; auf Phones (≤ 768 px) liegt derselbe Button unsichtbar über der ganzen Status-Box (Beschriftung nur für Screenreader), ein Tipp auf die Box öffnet es, dort sind auch Pipeline-Status-Link und „Info & Recht“. `mobile-ui.js` setzt `html.ofm-mobile-ui` (Touch oder Fenster < 1370 px), dann hängt das Popover unter der nach oben rechts verschobenen Status-Box. Texte immer über i18n (auch `status_sync_done`/`status_sync_running`), Datum über `formatAbsoluteUtc()`. Beteiligte Länder-Dateien (Europa-Erweiterung): `State.dataStatus.sourceScope` (`dachlilu`|`europe`, nur bei `source: 'pipeline'`) schaltet Herkunftstext, Untertitel des Basis-Stands und Hinweis auf die `*_europe`-Schlüssel um; angezeigt wird der älteste Stand aller beteiligten Länder (`pipelineMeta.osmDataStand`, auch wenn er für ein Overpass-Delta zu alt ist).
- **Dialoge & Tastatur** (`registerDialog()` in `ui.js`): ein Helfer für Ebenenmenü, Export-Menü, Titel-Dialog, Info & Recht und Datenstand-Popover. Er beobachtet nur die Sichtbarkeit (`class`/`style`, MutationObserver), greift also auch, wenn `mobile-ui.js`, Auto-Close-Timer oder `export.js` ein Overlay öffnen/schließen. Er setzt den Fokus hinein, hält Tab im Dialog (nur `modal`), sperrt den Rest per `inert` (Export-Menü hält `#map` aktiv, sonst ginge „Ausschnitt wählen“ nicht), schließt per Escape und gibt den Fokus zurück (Auslöser, sonst `fallbacks`, z. B. `#mobile-burger-btn`, weil `mobile-ui.js` die Desktop-Buttons nur per `.click()` auslöst). Neue Overlays dort registrieren, keine eigenen Escape-Listener bauen. Keine `role="menu"`/`menuitem` ohne Pfeiltasten-Verhalten: Ebenenauswahl ist eine Gruppe aus Buttons mit `aria-pressed`.
- **Marker per Tastatur** (`createAndAddMarker()` in `map.js`): Symbole (Zoom ≥ 17) sind Tab-Stopps mit `aria-label` aus `getMarkerLabel()`; die Punkte darunter haben `keyboard: false` (namenlos, zu viele). Enter/Leertaste öffnet Details-Tooltip (auch unter Zoom 18, `State.keyboardTooltipMarker`), bei Hydranten Radius und Distanz-Linie, und sagt die Details über `announceStatus()` an. Escape in der Karte schließt Details und Radius (`closeMapOverlays()`, Dialoge haben Vorrang). Bewusst keine Objektliste „Objekte im Ausschnitt“: Barrierefreiheit darf die Bedienoberfläche nicht um neue Menüs/Buttons erweitern (Entscheidung 20.10.2026, Phase 2c wieder entfernt).
- **Export-Auswahl ohne Maus** (`export.js`/`map.js`): Ohne Auswahl exportiert der Export den sichtbaren Ausschnitt (`finalBounds || map.getBounds()`). `useViewAsSelection()` (Button `#select-view-btn`) übernimmt den sichtbaren Ausschnitt als fixierte Auswahl (80 %, bei DIN-Formaten im Seitenverhältnis). Escape bricht den Auswahlmodus „Rechteck ziehen“ ab (`cancelSelectionMode()` in `map.js`), sonst bliebe das Verschieben der Karte gesperrt.
- **Kontraste** (WCAG 1.4.3/1.4.11): axe wertet halbtransparente Panels über Kartenkacheln nicht aus, darum misst `tests/helpers/contrast.mjs` selbst (Karte als weißer/schwarzer Untergrund, Text 4,5:1, große Schrift und Symbole 3:1, inkl. Hover) und `tests/a11y-contrast.spec.js` prüft alle Overlays, Datenzustände und Meldungen. Für kleinen Text auf den dunklen Panels mindestens `text-slate-400`, auf Aktiv-Flächen `text-blue-300`, bei Button-Hover dunkler statt heller (`hover:bg-*-700/800`). Marker-Füllungen in `Config.colors` müssen zu weißen Zeichen ≥ 4,5:1 haben (`test/marker-colors.test.js`).
- **Tailwind CSS v4** (`src/input.css`, `src/tailwind-v3-theme.css`): Vite-Plugin `@tailwindcss/vite`, keine `tailwind.config.js`/`postcss.config.js` mehr. Gescannt werden nur die per `@source` genannten Dateien (`source(none)`: Karte, `/overlay/`, `/symbols/`, `src/`). `tailwind-v3-theme.css` hält Farbpalette (Hex statt OKLCH), Schriften und px-Breakpoints von v3, damit Aussehen und gemessene Kontraste gleich bleiben; neue Farben dort ergänzen statt v4-Standardfarben zu nutzen. Stolpersteine: Utilities liegen im Cascade-Layer `utilities`, ungelayertes eigenes CSS schlägt sie unabhängig von der Spezifität (Element-Regeln wie `body` darum in `@layer base`); `hidden` steht im CSS vor `inline-flex`/`inline-block`/`table` (nicht wie in v3 zuletzt), also nie mit diesen kombinieren; `space-y-*` setzt margin-bottom statt margin-top (wirkt nicht auf Inline-Elemente wie `<label>`); `hover:` greift nur auf Geräten mit Maus (`@media (hover:hover)`).
- **Status & Benachrichtigungen**: Klare Aufgabentrennung: Permanente Status-Box (`#status-box`) für Zoom/Datenzustand, `#hydrant-download-status` für asynchronen Hydranten-Ladefortschritt/Retry, `#notification-box` (`showNotification(msg, duration, type)`) ausschließlich für Nutzer-Aktionen und Warnungen/Fehler mit Farbcodierung (success, info, warning, error) und kollisionsfreier Platzierung auf Mobilgeräten. Die sichtbare Box ist `aria-hidden`; angesagt wird über zwei feste Live-Regionen (`#notification-live-alert` `role="alert"` nur für Fehler, `#notification-live-status` `role="status"` für den Rest), deren Rolle nie umgeschaltet wird. `#status-box` ist bewusst keine Live-Region.
