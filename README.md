# OpenFireMapV2

[![Live](https://img.shields.io/badge/Live-openfiremap.org-2ea44f)](https://openfiremap.org)
[![Version](https://img.shields.io/badge/version-v26.12.2-1f6feb)](https://github.com/FrnkMrz/OpenFireMapV2/releases)
[![Build](https://github.com/FrnkMrz/OpenFireMapV2/actions/workflows/pages.yml/badge.svg)](https://github.com/FrnkMrz/OpenFireMapV2/actions/workflows/pages.yml)
[![License](https://img.shields.io/github/license/FrnkMrz/OpenFireMapV2)](./LICENSE)
[![OSM / ODbL](https://img.shields.io/badge/data-OpenStreetMap%20%2F%20ODbL-7a7a7a)](https://www.openstreetmap.org/copyright)
[![GitHub Pages](https://img.shields.io/badge/deployed%20with-GitHub%20Pages-222222)](https://github.com/FrnkMrz/OpenFireMapV2/actions/workflows/pages.yml)

**OpenFireMapV2** ist eine weltweit nutzbare, interaktive Karte für Feuerwehren, OSM-Mitwirkende und alle, die feuerwehrrelevante Objekte schnell auffinden möchten. Sie zeigt unter anderem Feuerwachen, Hydranten, Löschwasserstellen und Defibrillatoren auf Basis offener OpenStreetMap-Daten.

Die Live-Karte ist unter **[openfiremap.org](https://openfiremap.org)** erreichbar. Der Quellcode und die technische Dokumentation liegen im **[GitHub-Repository FrnkMrz/OpenFireMapV2](https://github.com/FrnkMrz/OpenFireMapV2)**.

OpenFireMapV2 ist aktuell **v26.12.2** (kalenderbasiertes Format `Jahr.Monat.Release`, z. B. `26.12.2` für das 2. Release im Dezember 2026). Die Hauptkarte läuft nativ auf **MapLibre GL JS** (inkl. optionalem 3D-Gelände, 3D-Gebäuden und Rechtsklick-/Long-Press-Kontextmenü für Einsatzstelle `Z` und freie Gewässer-Entnahmestellen) und ist weltweit nutzbar: Außerhalb der vorbereiteten Pipeline-Gebiete ruft sie Daten über Overpass ab. Für DACHLiLu sowie 40 weitere europäische Länder steht zusätzlich eine schnelle PMTiles-Versorgung über Cloudflare R2 bereit. Die Pipeline beschleunigt die Datenversorgung, erweitert aber nicht die weltweite Abdeckung. Zudem gehören der eigenständige **Ortsplan** unter `/ortsplan/` für druckfertige PDF- und PNG-Pläne, der **Schlauchleitungsrechner** unter `/relay/` (mit Bearbeiten-Modus, Querfeldein-Abschnitten, verschiebbaren Verstärkerpumpen, 3D-Gelände und 300-dpi-DIN-A4-Blatt mit kräftigen Gebäuden) sowie die **Overlay-Seite** unter `/overlay/` mit Rasterdemo, Kartenausschnitt- und DACHLiLu-Download und Einbindungsbeispielen zum Projekt. Die Ortsplan-Grundkarte, die OFM-Vektordaten und das fertig gerenderte Raster-Overlay sind getrennte Datenprodukte; Details stehen in der [FAQ](docs/FAQ.md), [Overlay-Dokumentation](docs/OVERLAY.md) und [Architektur](docs/ARCHITEKTUR.md).

> OpenFireMapV2 ist ein nichtkommerzielles Open-Source-Projekt, das moderne Webtechnik mit offenen OpenStreetMap-Daten verbindet.

## Warum OpenFireMap?

- weltweite Nutzung mit Overpass-Fallback
- schnelle PMTiles-Vektorkacheln für DACHLiLu und 40 weitere europäische Länder per HTTP-Range-Requests
- R2-optimierte Auslieferung mit abgestuften Cache-Zeiten, ETags und Upload-Verifikation
- automatische Erkennung veralteter Pipeline-Abdeckung und Rückfall auf Overpass
- eigene Feuerwehr-Grundkarte „OpenFireMap“ (hell und Nacht) für DACHLiLu mit Geländeschummerung sowie CARTO-Vektorkarten (Voyager, Druck, Nacht; außerhalb DACHLiLu Standard) mit Beschriftung in der eingestellten Sprache – nativ in MapLibre GL JS inklusive optionalem **3D-Gelände** (`1× / 1,5× / 2×`) und **3D-Gebäuden**
- Exporte als PNG, PDF, GPX und CSV
- **Schlauchleitungsrechner** (lange Wegstrecke): direkt auf der Hauptkarte (ab Hydrant/Wasserstelle oder per Rechtsklick/langes Drücken ab Einsatzstelle `Z` bzw. beliebigen Gewässern) und als eigene Vollbildansicht unter [openfiremap.org/relay](https://openfiremap.org/relay/) mit Bearbeiten-Modus, ziehbaren Stützpunkten, Querfeldein-Abschnitten, verschiebbaren Verstärkerpumpen, 3D-Gelände sowie 300-dpi-PNG-Teilen- und DIN-A4-PDF-Export (Rechenhilfe mit Annahmen, kein Einsatzleitsystem; Spezifikation in [docs/water-supply.md](docs/water-supply.md))
- optionale **Objektfotos** aus offenen Feuerwehr-Verzeichnissen (GitHub Pages) samt Modus **„Fehlende Fotos“** zur gezielten Datenpflege
- **Sprachbedienung** (Testfunktion, Mikrofon-Knopf standardmäßig an, abschaltbar unter „Info & Recht“, Notbremse `Config.voice.enabled`; das Modul lädt erst nach dem Kartenstart) über den schlanken Proxy `voice.openfiremap.org` ([tools/voice-worker/](tools/voice-worker/README.md)), inklusive deterministischem Positions-Kartenbild (PNG + Geo-Link)
- eigenständiger [Ortsplan](https://openfiremap.org/ortsplan/) für druckfertige PDF- und PNG-Pläne in Deutschland, Österreich, der Schweiz, Liechtenstein und Luxemburg: frei gestaltbar direkt auf dem Blatt, mit QR-Code zum Ausschnitt auf der Karte
- Raster-Overlay-Demo, transparente PNG-Kacheln als Ausschnitts-ZIP und DACHLiLu-PMTiles (Deutschland, Österreich, Schweiz, Luxemburg, Liechtenstein) unter [openfiremap.org/overlay](https://openfiremap.org/overlay/), mit Leaflet-/MapLibre-Beispielen
- eine mehrsprachige [Übersicht der Kartenzeichen](https://openfiremap.org/symbols/) für Hydranten, Löschwasserstellen, Feuerwachen und Defibrillatoren
- mehr als 30 Sprachen, IndexedDB-Cache sowie responsive Nutzung auf Desktop und Mobilgeräten
- Barrierefreiheit nach WCAG 2.2 (A/AA): Bedienung per Tastatur mit Skip-Link, sichtbarem Fokus und Marker-Details auf Enter, Screenreader-Beschriftungen, geprüfte Farbkontraste und Rücksicht auf „Bewegung reduzieren“ (siehe [Erste Schritte](docs/ERSTE_SCHRITTE.md#bedienung-per-tastatur-und-screenreader))
- eine öffentliche [Pipeline-Statusseite](https://openfiremap.org/status/) mit Datenstand, Upload und Objektdichte je Land
- eine [Statistik](https://openfiremap.org/statistik/) der Hydranten, Feuerwachen und Defibrillatoren in OpenStreetMap im Zeitverlauf seit 2007
- eine offene Grundlage, auf der OSM-Mitwirkende Daten verbessern und Feuerwehren regionale Informationen prüfen können

### Architektur in einem Satz

```text
Browser → PMTiles / Cloudflare R2 (DACHLiLu und 40 europäische Länder) → Overpass-Fallback
                         ↘ Overpass weltweit außerhalb dieser Gebiete
```

Der Browser lädt bei PMTiles nur die für den sichtbaren Kartenausschnitt benötigten Kachelbereiche. Wenn Pipeline-Daten fehlen, veraltet sind oder nicht erreichbar sind, wechselt die Anwendung automatisch zu Overpass. Nach einem Build werden PMTiles, GeoJSON und `metadata.json` in einer sicheren Reihenfolge nach R2 übertragen und der öffentliche Stand anschließend anhand von `generated_at` und Dateigröße geprüft.

## Dokumentation

- [Erste Schritte](docs/ERSTE_SCHRITTE.md) – Karte, Suche, Layer, Schlauchleitungsrechner, Export und mobile Nutzung
- [Hilfe & Anleitung](https://openfiremap.org/help/) – mehrsprachige Online-Hilfe direkt auf openfiremap.org
- [Architektur](docs/ARCHITEKTUR.md) – Frontend, PMTiles, R2, Cache, Schlauchleitung, Objektfotos und Fallback-Logik
- [Bahnübergänge](docs/BAHNUEBERGAENGE.md) – Zeichen je Land, Beispiel an der Grenze Konstanz und Kreuzlingen
- [Schlauchleitungsrechner (Spezifikation)](docs/water-supply.md) – Hydraulikmodell, Terrarium-Höhendaten und Tool-Schema
- [Voice-Worker-Prototyp](tools/voice-worker/README.md) – Einrichtung und Betrieb des Sprach-Proxys (Testparameter `?voice=1&voice_endpoint=…`)
- [Datenquellen](docs/DATENQUELLEN.md) – OSM, Geofabrik, Overpass, Nominatim und Lizenzen
- [FAQ](docs/FAQ.md) – häufige Fragen zu Ladezeiten, Aktualität, Offline-Nutzung und Barrierefreiheit
- [Kartenzeichen](https://openfiremap.org/symbols/) – Symbole und ihre Bedeutung in allen unterstützten Sprachen
- [Pipeline-Statusseite](https://openfiremap.org/status/) – Datenstand und Upload je Land (Deutsch und Englisch)
- [Statistik](https://openfiremap.org/statistik/) – Feuerwehr-Objekte in OpenStreetMap im Zeitverlauf (Deutsch und Englisch)
- [Ortsplan erstellen](https://openfiremap.org/ortsplan/) – druckfertige Pläne in A4 bis A0 für DACHLiLu (am Computer oder Tablet)
- [OpenFireMap-Overlay](https://openfiremap.org/overlay/) – Demo, DACHLiLu-Archiv, Ausschnitt-Download und Einbindungsbeispiele
- [Geschichte von OpenFireMap](docs/GESCHICHTE.md) – belegbare Meilensteine seit 2010
- [Projektvorstellung Deutsch](docs/PROJEKT_VORSTELLUNG_DE.md) / [English](docs/PROJECT_PRESENTATION_EN.md)
- [Mitmachen](CONTRIBUTING.md) und [Sicherheit](SECURITY.md)

## Entwicklung

Voraussetzung ist eine aktuelle Node.js-Version.

```bash
npm ci
npm run dev       # Vite-Entwicklungsserver
npm run build     # Produktions-Build nach docs/
npm run lint
npm run i18n:check
npm run test:ci
npx playwright test
```

Der GitHub-Actions-Workflow baut und veröffentlicht den Inhalt von `docs/` über GitHub Pages. Die Anwendung bleibt eine clientseitige Webanwendung ohne eigenes Backend.

## Lizenz und Daten

Der Quellcode steht unter der [MIT-Lizenz](LICENSE). Die Kartendaten stammen aus [OpenStreetMap](https://www.openstreetmap.org/) und stehen unter der [Open Data Commons Open Database License (ODbL)](https://www.openstreetmap.org/copyright). Hintergrundkarten und Höhendaten haben eigene Quellenangaben, die Karte und Exporte mitführen (u. a. CARTO mit Logo, Protomaps, Mapzen Terrain Tiles mit Copernicus EU-DEM, DGM Österreich und USGS SRTM). Das CARTO-Logo unter `public/carto/` ist eine Marke von CARTO und nicht Teil der MIT-Lizenz. Weitere Quellen und Hinweise sind in [Datenquellen](docs/DATENQUELLEN.md) dokumentiert.

## English summary

OpenFireMapV2 is a worldwide, client-side web map for fire stations, hydrants, water supply points and AEDs based on OpenStreetMap data. The live map is available at [openfiremap.org](https://openfiremap.org), and the source code is maintained in the [GitHub repository](https://github.com/FrnkMrz/OpenFireMapV2).

The [map symbols guide](https://openfiremap.org/symbols/) explains hydrant, water-source, fire-station and AED symbols in all supported languages.

Version **v26.12.2** (calendar-based `YY.M.MICRO` versioning, e.g. `26.12.2` = 2nd release in December 2026) refines the native **MapLibre GL JS** map and **hose relay calculator**: print exports and A4 hose relay sheets now render bolder, dark-outlined buildings on the OpenFireMap basemap at **300 dpi**, `/relay/` adds an explicit edit mode with per-leg cross-country routing, snap-to-roads, booster pumps draggable within their valid hydraulic corridor and improved 3D hydrant zoom, and the main map adds a right-click / long-press context menu to compare water sources directly from an incident site (`Z`) or start from any water body (`P1`). It builds on optional **3D terrain** (`1× / 1.5× / 2×`), **3D buildings**, CARTO vector basemaps in the app language, the standalone town-plan tool, the overlay page at [openfiremap.org/overlay](https://openfiremap.org/overlay/), opt-in **object photos** with a **missing-photos** curation mode, and the toggleable **voice-first assistant**. See the [FAQ](docs/FAQ.md), [overlay documentation](docs/OVERLAY.md) and [English project presentation](docs/PROJECT_PRESENTATION_EN.md).

The map is keyboard-accessible and checked against WCAG 2.2 (A/AA) with automated axe and contrast tests: skip link, visible focus, keyboard-operable markers and dialogs, labelled controls in all supported languages, and support for reduced motion. Testing with a real screen reader on a device is still pending. A public pipeline status page is available at [openfiremap.org/status](https://openfiremap.org/status/).
