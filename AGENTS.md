# AGENTS.md

This file provides guidance to Codex (Codex.ai/code) when working with code in this repository.

## Project Overview

OpenFireMapV2 is a client-side interactive web map for fire-service-related objects (fire stations, hydrants, water supply points, defibrillators) built on OpenStreetMap data. Non-commercial learning project. MIT licensed.

## Tech Stack

- **Vanilla JavaScript** (ES modules, no framework)
- **Vite** for bundling/dev server (builds to `docs/`)
- **MapLibre GL JS** for native map rendering on the main map (incl. optional 3D terrain & 3D buildings), `/relay/`, and `/ortsplan/` (**Leaflet** remains only on `/overlay/`)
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
    app.js      # Main entry: bootstraps i18n → UI → native MapLibre GL map → export (lazy)
    map-engine.js # Native MapLibre GL wrapper (App-Zoom-Konvention, 3D-Gelände, Style-Restore, Tastatur)
    geo-bounds.js # Renderer-unabhängige GeoBounds-Abstraktion (MapLibre & Leaflet kompatibel)
    map.js      # Map init, hybrid markers (WebGL dots + accessible DOM markers), permalink (#zoom/lat/lon/layer), share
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
    export.js   # Map export (PNG per Canvas, PDF per jsPDF, lazy-loaded)
    assistant/  # Voice-First KI-Assistent (Opt-in hinter ?voice=1, deterministische Tools & Fast-Path)
    version.js  # Version constant
  input.css     # Tailwind CSS source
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

## Deployment

GitHub Actions workflow (`.github/workflows/pages.yml`) runs on push to `main`:
1. `npm ci` + `npm run build`
2. Deploys `docs/` to GitHub Pages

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
- Versioning: CalVer `YY.M.MICRO` (two-digit year, month `1..12` without leading zero for SemVer/npm compatibility, sequential release number within the month starting at `1`, e.g. `26.12.1`, `27.1.1`); keep `package.json` and `src/js/version.js` in sync (checked by `test/version.test.js`)

## Key Architecture Notes

- **Bootstrap order** (`app.js`): i18n → UI → `initMapLogic()` (natives MapLibre GL inkl. WebGL-Prüfung, `map-engine.js`) → lazy-import `export.js` (nur die Overlay-Seite `/overlay/` nutzt noch Leaflet)
- **Ortsplan** (`/ortsplan/`, Code in `src/js/ortsplan/`): druckfertiger Orts- und Hydrantenplan (PDF/PNG) mit MapLibre aus PMTiles, ganz im Browser. **Ein Editor statt Assistent**: Das Blatt auf dem Bildschirm ist das Blatt im Druck, jedes Objekt (Karte, Titel, Legende, Straßenverzeichnis, Maßstab, Nordpfeil, QR-Code, eigener Text) lässt sich direkt darauf verschieben und in der Größe ändern. `design.js` ist der ganze Zustand (rein, getestet): Lage als Bruchteil des Papiers, verankert an der nächsten Ecke, dazu Vorlagen und das Lesen/Schreiben des Links; der Zustand steht hinter `#` in der Adresse und unter `ofm_ortsplan_wizard` im localStorage. `editor.js` ist die Bedienung (Ziehen, Tastatur, Rückgängig), `snap.js` das Einrasten, `sheet.js` zeichnet alles über der Karte, in Vorschau und Export mit demselben Code (nie getrennt ändern), `sheetmap.js` die Karte in Papiergröße (mm × 96/25,4 px, per CSS verkleinert), `sheet-source.js` holt PMTiles-Bereiche und versucht es nach einem Netzfehler mit Pause noch einmal (abgeschnittene Antworten fängt `range-source.js` ab), `qr.js` baut den QR-Link auf die Hauptkarte (`#zoom/lat/lon` des Ausschnitts). `/ortsplan/blatt/` leitet nur noch alte Links weiter (`redirect-blatt.js`). Kein Menüeintrag, `noindex`, Link nur in der Hilfe; nur am Computer: `gate.js` zeigt auf Smartphones (Touch als Hauptzeiger, kurze Fensterseite < `Config.ortsplan.phoneMaxShortSide`) oder bei `Config.ortsplan.enabled = false` (Notbremse) einen Hinweis und lädt MapLibre gar nicht (`start.js` importiert erst danach). Die Ortssuche fragt Nominatim nur auf Enter oder Klick, nie beim Tippen (Nutzungsregeln). `sources.js` bestimmt die Quellen: Basiskarte über die Zeigerdatei `basemap/de.json` der Pipeline-Domain (`file`, `built_at`, `osm_data_until`; fehlt sie, erscheint „Basiskarte noch nicht verfügbar“), Feuerwehr-Ebenen aus der Pipeline-PMTiles. Im Dev-Server liefert `?area=<name>` lokale Dateien aus `tools/ortsplan-spike/data` (`/ortsplan-data/`, Plugin in `vite.config.mjs`, im Build nicht enthalten). Schriften liegen selbst gehostet unter `public/ortsplan-fonts/` (Noto Sans, OFL), eigene CSP je Seite. Die Basiskarte (Protomaps, ODbL) wird im privaten Pipeline-Repo gebaut, Betriebsdetails gehören nicht hierher. Tests: `test/ortsplan/`, `tests/ortsplan.spec.js` (offline, `tests/helpers/ortsplan-stub.mjs`). Hilfe-Bilder: `HELP_SHOTS_ONLY=plan npm run help:shots`. Lokale Prüfdaten: `tools/ortsplan-spike/`.
- **Impressum & Datenschutz** (`impressum/index.html`, `datenschutz/index.html`, Stil `src/legal.css`): statische Seiten ohne Skript, Deutsch oben, Englisch unter `#en`, eigene CSP. Der Kopfkommentar der Datenschutzerklärung nennt die Code-Stellen jeder Aussage: Wer den Datenfluss ändert (neuer Host im Browser, neue Kartenebene, neuer Speicherschlüssel, andere Speicherdauer), passt die Seite im selben PR an. Links mit `data-legal-page="imprint|privacy"` bekommen ihr Ziel aus der festen Liste `LEGAL_PAGES` in `i18n.js` (außer bei Deutsch mit `#en`); aus der Karte und dem Ortsplan öffnen sie einen neuen Tab.
- **Mobile UI** (`mobile-ui.js`): loaded as an IIFE script tag, not imported. Detects mobile via `pointer: coarse` / touch / `window.innerWidth < 1370`, hides desktop controls, proxies actions by calling `.click()` on hidden desktop buttons — no logic is duplicated
- **State** (`state.js`): single mutable singleton; all modules share it via import. Key fields: `map`, `markerLayer`, `cachedElements`, `isFetchingData`, `isFetchingBoundaries`, `pendingBufferFetches`, `activeFetchBounds`, `activeLayerKey`, `exportFormat`, `selection`
- **Permalink**: URL hash format `#zoom/lat/lon/layer` (e.g. `#17/48.12345/9.56789/topo`), updated debounced on map move
- **Overpass requests**: debounced; endpoints tried once each in shuffled order — 429/5xx/timeout put an endpoint on cooldown and move on (timeouts are a `TimeoutError` from `net.js`, not an `AbortError`); background requests run `silent`; cancelled via `AbortController` on new request
- **Cache**: IndexedDB-backed (`OFM_DB`) with user-configurable TTL via `localStorage` (Off / 1h / 1d / 3d / 7d / 30d, default 7 days)
- **Export**: Canvas und jsPDF, lazy-loaded on startup; area limit `Config.exportMaxSideKm` (10 km per side, for drawn rectangle, view selection and every export format; `assertExportArea` in export.js) prevents browser OOM; wartet auf `pendingBufferFetches` ohne feste Timeouts
- **i18n**: `t('key')` function from `i18n.js`; run `npm run i18n:check` to verify all keys are present across language files
- **Pipeline / PMTiles**: Cloudflare R2 ist die primäre öffentliche Datenquelle hinter `pipeline.openfiremap.org`. Fachobjekte und Grenzen werden ausschließlich aus Vektor-PMTiles gelesen; bei einem Pipeline-Fehler folgt Overpass. Einzelne GeoJSON-Dateien werden nicht mehr veröffentlicht. Die Pipeline erzeugt sie weiterhin intern als Zwischenprodukt für tippecanoe und den AED-Snapshot. Automatisches Cache-Busting via `metadata.json` (`?v=<generated_at>`) und Abdeckungsprüfung (`PmtilesCoverageMismatch`) verhindern Stale-Cache-Ausfälle. R2-CORS erlaubt `https://openfiremap.org` und `http://localhost:5173` – lokal daher immer `npm run dev` auf Port 5173 nutzen, andere Ports werden blockiert.
- **Europa-Erweiterung (`europe.js`, in `pipeline.js` eingebunden)**: Je Land eine PMTiles-Datei im Manifest `eu/regions.json` (Pipeline-Repo, R2). `europe.js` liest das Manifest streng (Dateiname muss `eu/<land>-<Stempel>.pmtiles` zu genau diesem Land sein), bestimmt die nötigen Länder aus den Rechtecken (Vorfilter) und den groben Umrissen (Land vereinfacht, ca. 5 km nach außen gepuffert) in `coverage/europe.js` (generiert vom Pipeline-Repo, nicht von Hand ändern; Frankreichs Rechteck reicht z. B. bis Benelux und Rhein, sein Umriss nicht) und prüft die Eignung eines Ausschnitts (Abdeckung plus jedes nötige Land im Manifest, sonst Overpass). `pipeline.js` nutzt das: `isPipelineEligible` = DACHLiLu (wie bisher) oder Europa; `fetchPipelinePmtiles` und `fetchPipelineBoundaries` öffnen bei Bedarf mehrere Dateien (`planPipelineSources`), führen Punkte per `type:id` zusammen, geben Grenzstücken der Länder-Dateien die Kennung davor (`feat.id` zählt je Datei) und trennen den Kachel-Cache je Quelle. Datenstand (`getPipelineOsmDataUntil(ergebnis)`/`getPipelineGeneratedAt(ergebnis)`) = ältester Stand der beteiligten Dateien, am Ergebnis der Anfrage (`pipelineMeta`, nicht global: eine überholte Anfrage darf den Stand einer neueren nicht überschreiben), ohne Overpass-Delta über `liveDeltaMaxAgeDays` (10). Der Pufferring wird nur geladen und als abgedeckt gemeldet, wenn auch der Ring vollständig von veröffentlichten Ländern bedient wird (`planRingSources`), sonst gilt nur der Ausschnitt selbst (nicht die größere Kachel) als abgedeckt. Länder, die nur der Ring berührt, aber in eine sichtbare Kachel ragen, werden für diese Kachel nachgeladen. Gemeindegrenz-Wege auf einer Landesgrenze liegen in den Auszügen beider Länder (ohne gemeinsame ID, Geofabrik schneidet mit ganzen Wegen): `fetchPipelineBoundaries` zeichnet im Mehrquellen-Weg dieselbe Linie (Koordinaten auf 1e-5 Grad gerundet, richtungsunabhängig, `boundaryLineSignature`) je Kachel nur einmal; die erste Datei (DACHLiLu vor den Ländern) behält sie, innerhalb einer Datei wird nichts entfernt. Mit Europa an gilt dasselbe für einen DACHLiLu-Ausschnitt, dessen Ring über die DACHLiLu-Grenze ragt (kein Ring, nur der Ausschnitt als abgedeckt); mit Europa aus bleibt der Ring wie bisher. Die Header der gewählten Quellen müssen den Ausschnitt (bzw. den Ring) zusammen vollständig abdecken, sonst `PmtilesCoverageMismatch` (Overpass) bzw. kein Ring: eine teilweise veröffentlichte Datei darf nicht als geladen gelten. Die Ring-Planung läuft parallel zu den sichtbaren Kacheln und wird erst danach abgewartet (höchstens `ringPlanTimeoutMs`, 1500 ms): ein langsamer Länder-Header verzögert den Erst-Render nicht. Ausschnitt und Ring nutzen einen Manifest-Stand (eine Auffrischung mitten in der Abfrage ändert nichts). Bei PMTiles-Ausfall folgt direkt Overpass; Europa-Eignung braucht `usePmtiles`. `isPipelineEligible` stößt das (Neu-)Laden von Manifest und Abdeckung im Hintergrund an (nicht geladen, abgelaufen oder gescheitert; nach einem Fehler frühestens nach `manifestRetryMs`, 30 s), ein Fehler beim Start sperrt Europa also nicht für die Sitzung. `ensureEuropeReady()` wartet vor der Eignungsprüfung (`fetchOSMData`, `fetchBoundaryData`) höchstens `manifestTimeoutMs` auf die Europa-Daten, damit auch der erste Abruf an einem Start-Ort in Europa die Pipeline nimmt (kein Warten für DACHLiLu, grob außerhalb Europas laut `roughBounds`, bei Zoom unter 12 und nach einem Fehler innerhalb von `manifestRetryMs`). Liegt der Ausschnitt in DACHLiLu oder ist Europa aus/nicht bereit, bleibt es beim bisherigen Weg (eine Datei, Header-Prüfung). Hinter `Config.pipeline.europe.enabled` (seit dem Ausrollen aller 40 Länder an; `false` ist die Notbremse: dann gilt nur DACHLiLu). Geometrie-Hilfen liegen in `geometry.js`.
- **Schutzfilter Wachen-Ebene**: `LAYER_TAG_GUARDS` in `pipeline.js` lässt in der Ebene `fire_stations` nur Objekte mit `amenity=fire_station` oder `building=fire_station` durch. Die Pipeline lieferte bis 04.10.2026 auch Referenzobjekte (Tore, Eingänge, Türen; 11 %), die `renderMarkers` sonst ab Zoom 15 als Hydranten-Punkte zeichnet. Die Filter-Tabelle muss zu den Ebenen-Filtern im Builder passen (Pipeline-Repo).
- **Live-Delta (PMTiles + Overpass)**: `metadata.json` enthält `osm_data_until` (OSM-Datenstand aus dem PBF-Header, nicht `generated_at` = Build-Zeit); POI-Kacheln tragen `@type`/`@id`, die `geoJsonFeatureToElement()` als `type`/`id` übernimmt. Nach dem PMTiles-Laden holt `api.js` per Overpass `newer:` die Änderungen für den geladenen Bereich inkl. Pufferring und ersetzt/ergänzt per `type:id` (`mergePoiDelta`). Gelöschte Objekte erkennt `newer:` nicht. Schalter `Config.pipeline.liveDelta`.
- **Progressives Rendern & Pufferung**: Sichtbarer Kartenausschnitt wird mit `isPartial: true` sofort gezeichnet, der Pufferring asynchron im Hintergrund geladen. `pendingBufferFetches` (`Set`) sichert den Export, `activeFetchBounds` verhindert unnötiges Neu-Rendern und schützt aktive Pufferringe bei kleinen Kartenbewegungen.
- **Pipeline-Betrieb (privates Repo)**: Build, Upload und Monitoring der PMTiles-Pipeline (Builder, Hosting, Monitoring) liegen im privaten Repo `FrnkMrz/openfiremap-dach-pipeline`, nicht hier. Dieses Repo enthält nur die Client-Seite (`src/js/pipeline.js`, Abdeckungspolygone in `src/js/coverage/`). Keine Betriebsdetails (Hosts, Pfade, Zugänge) in dieses öffentliche Repo schreiben.
- **Datenprodukte nicht verwechseln**: (1) Die Hauptkarte lädt fachliche Vektordaten aus der DACHLiLu-Pipeline oder den einzelnen Europa-Länderdateien und kann bei Bedarf auf Overpass zurückfallen. (2) Das Raster-Overlay ist ein separates, vorgerendertes PMTiles-Archiv aus transparenten PNG-Kacheln; darin sind sichtbare OFM-Inhalte bereits gemeinsam gerendert und nicht einzeln schaltbar. (3) Der Ortsplan verwendet eine eigene Protomaps-Grundkarte und ergänzt die fachlichen Feuerwehrdaten separat. Die Grundkarte ist weder das Raster-Overlay noch ein weiterer Vektor-Build. Betrieb, Zeitpläne, VM-/Docker-Details und Zugangsdaten gehören ausschließlich in das private Pipeline-Repo. Details zu den öffentlichen Funktionen: `docs/OVERLAY.md` und `docs/ARCHITEKTUR.md`.
- **Status & Benachrichtigungen**: Klare Aufgabentrennung: Permanente Status-Box (`#status-box`) für Zoom/Datenzustand, `#hydrant-download-status` für asynchronen Hydranten-Ladefortschritt/Retry, `#notification-box` (`showNotification(msg, duration, type)`) ausschließlich für Nutzer-Aktionen und Warnungen/Fehler mit Farbcodierung (success, info, warning, error) und kollisionsfreier Platzierung auf Mobilgeräten.
- **Voice-First KI-Assistent (`src/js/assistant/`, Prototyp hinter `?voice=1`)**: Optionales, lazy-loaded Sprachmodul (Standard aus, 0 Bytes Overhead ohne `?voice=1`). Deterministische Tools (`find-objects.js`, `osm-tags.js`, `registry.js`, `speech.js`, `voice-ui.js`; dazu `src/js/share-position-card.js` außerhalb des Ordners), zentrale Tool-Registry mit Multi-Tool-Ketten (`toolCalls[]`, max. 3), 2-Schritt-Kurzzeitkontext (ohne GPS), lokale Auflösung von `user_location` (`State.lastUserPosition`) und `current_bbox` im Browser (`sendResultToModel: false`). Generischer Cloudflare-Worker-Prototyp in `tools/voice-worker/` (Standard-Endpunkt `https://voice.openfiremap.org`, umschaltbar zwischen `cloudflare` [Workers AI] und `gemini`, abgesichert über optionales Secret `VOICE_TEST_TOKEN` und `VOICE_RATE_LIMITER`; keine Secrets oder Account-IDs committen). Auf Desktop sitzt `#ofm-voice-root` unten mittig, im Mobile-UI unten rechts (`src/input.css`). Konzept in `planning/ki-assistent-plan.md`, Eval-Fixtures in `test/assistant/`.
