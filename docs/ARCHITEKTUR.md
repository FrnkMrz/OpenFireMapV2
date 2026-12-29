# Architektur

OpenFireMapV2 ist eine clientseitige Webanwendung. Es gibt kein eigenes Backend, das Benutzerkonten oder Kartensuchen zentral verwaltet. Der Browser lädt die Anwendung, Kartenhintergründe und die jeweils benötigten Geodaten direkt aus den konfigurierten Diensten.

## Frontend

- Vanilla JavaScript als ES-Module
- Vite für Entwicklung und Produktions-Build
- MapLibre GL JS nativ für die interaktive Hauptkarte (inkl. optionalem 3D-Gelände und 3D-Gebäuden), den Schlauchleitungsrechner `/relay/` und den Ortsplan `/ortsplan/`; Leaflet wird nur noch auf der Overlay-Seite `/overlay/` genutzt
- Tailwind CSS für die Oberfläche
- IndexedDB und `localStorage` für lokalen Cache und Einstellungen
- lazy geladene Exportmodule für PNG und PDF sowie Datenexporte als GPX und CSV
- 30+ Sprachdateien mit Deutsch als Standardsprache und Englisch als Fallback

Die interaktive Hauptkarte nutzt **MapLibre GL JS nativ** (`src/js/map-engine.js`, `src/js/map.js`) mit hybrider Marker-Darstellung (WebGL-Punkte in den Übersichtszoomstufen, barrierefreie DOM-Marker für die Detail-Symbole), nativen Vektor- und Raster-Basiskarten sowie optionalem **3D-Gelände** (Terrarium-DEM mit wählbarer Überhöhung `1× / 1,5× / 2×`, Kippen/Drehen und Nord-Ausrichtung) und optionalen **3D-Gebäuden** (`fill-extrusion` auf den OFM-Vektorebenen). Der Ortsplan unter `/ortsplan/` und `/ortsplan/blatt/` ist ein separater, nicht in der Hauptnavigation verlinkter Druck-Workflow auf Basis von MapLibre GL JS. Er verwendet dieselben fachlichen Feuerwehrdaten, aber eine eigene Grundkarte und Druckdarstellung; er ist auf Computer und Tablets beschränkt und derzeit auf Deutschland begrenzt.

Der Build wird nach `docs/` geschrieben und über GitHub Pages veröffentlicht.

## Datenpfad

```text
Browser
  ├─ DACHLiLu: metadata.json → PMTiles-Header → benötigte Kacheln
  │             └─ Cloudflare R2 über pipeline.openfiremap.org
  ├─ Grundkarte in DACHLiLu: basemap/de.json → Kacheln, dazu die Extensions: basemap/ways.json → Kacheln
  ├─ Europa: eu/regions.json (Manifest) → je Land eine PMTiles-Datei (eu/<land>-<Stempel>.pmtiles)
  │             └─ an Landesgrenzen mehrere Dateien, zusammengeführt per type:id
  └─ weltweit oder bei Fehlern: Overpass-Abfrage
                         └─ Nominatim für Orts- und Adresssuche
```

Die geografische Nutzung bleibt weltweit möglich. Die PMTiles-Pipeline ist eine beschleunigte Datenversorgung für Deutschland, Österreich, die Schweiz, Luxemburg und Liechtenstein; sie ist keine Erweiterung der weltweiten Abdeckung.

## PMTiles und HTTP-Range-Requests

Die Pipeline stellt vorberechnete Vektorkacheln in einer PMTiles-Datei bereit. Der Browser lädt nicht die gesamte Datei, sondern fordert per HTTP-Range-Request nur die Bytebereiche an, die für die sichtbaren Kacheln benötigt werden. Das reduziert Datenmenge und Wartezeit besonders bei großen Gebieten.

Die aktuelle DACHLiLu-Datei ist ungefähr **182,4 MiB** groß (**191.243.978 Bytes**, inklusive OSM-Typ und -ID je POI) und enthält Daten für rund **1,2 Millionen feuerwehrrelevante Objekte**. Der Build verwendet für die relevanten Layer MaxZoom 14. Dadurch bleibt die Datei unter dem Cloudflare-Free-Cache-Limit von **512 MiB**, während der Browser weiterhin nur benötigte Bytebereiche abruft. Die exakten Build-Zeitpunkte, Dateigröße und Statistiken werden über `metadata.json` der Pipeline veröffentlicht.

### Europa-Erweiterung

Für 40 weitere Länder (ohne Russland, Ukraine, Belarus, Türkei) gibt es je Land eine eigene PMTiles-Datei, täglich aktualisiert und versioniert abgelegt (`eu/<land>-<UTC-Stempel>.pmtiles`, unveränderlich), dazu das Manifest `eu/regions.json` (nie gecacht), das erst nach der geprüften Veröffentlichung umgeschaltet wird. Der Client prüft für einen Ausschnitt, ob er vollständig in der Abdeckung liegt und jedes Land, das ihn berührt (Rechteck als Vorfilter, dann grober Umriss), im Manifest steht; sonst Overpass. Geöffnet werden nur die Dateien dieser Länder. An Landesgrenzen öffnet er mehrere Dateien, führt Punkte per `type:id` zusammen, zeichnet Gemeindegrenzen auf einer Landesgrenze nur einmal und zeigt als Datenstand den ältesten der beteiligten Länder. Das Live-Delta über Overpass entfällt, wenn dieser Stand älter als 10 Tage ist. Abschalten (Notbremse): `Config.pipeline.europe.enabled = false`, dann gilt wieder nur DACHLiLu.

### Extensions: Zusatzangaben für die Grundkarte

Die Grundkarte aus Protomaps-Kacheln kennt von einem Feldweg nur, dass er einer ist, und von einem Bahnübergang nur die Lage. Die **Extensions** erweitern sie um weitere Angaben aus OpenStreetMap. Sie sind eine eigene PMTiles-Datei der Pipeline für DACHLiLu; die Grundkarte selbst bleibt unverändert. Genutzt werden sie von OpenFireMap und [MissingMile](https://github.com/FrnkMrz/MissingMile). Beide laden sie unter den technischen Namen `basemap/ways.json` (Zeigerdatei) und `basemap/ways-*.pmtiles` (Kacheln), die deshalb so bleiben.

| Ebene | Inhalt | Merkmale |
| --- | --- | --- |
| `ways` | Feldwege, Pfade, Fuß-, Rad- und Reitwege, Treppen | Art, Grad 1 bis 5, geschlossene Decke, Sichtbarkeit, Zugang, Brücke, Tunnel |
| `crossings` | Bahnübergänge für Straßen und Fußgänger | Art der Schranke, Lichtzeichen |
| `limits` | Durchfahrtshöhen und Gewichtsgrenzen | Meter, Tonnen, Straßenart, Brücke; „niedriger als üblich“ ohne Zahl |

OpenFireMap zeichnet daraus Wege nach Zustand und Bahnübergänge nach Sicherung (`basemap-ways-style.js`, `basemap-ways.js`), auf Hauptkarte, Schlauchleitungsrechner, Ortsplan und im Export. Die Form des Andreaskreuzes richtet sich nach dem Land; das steht nicht in den Kacheln, die Karte prüft den Ort gegen die Landesgrenze (`coverage/crossing-edge.js`, erzeugt von `scripts/build-crossing-edge-area.mjs`, Beispiel und Hintergrund in [BAHNUEBERGAENGE.md](BAHNUEBERGAENGE.md)). Aus `limits` entstehen Schilder für Höhen und Gewichte (`limitLayers`, zwei Schalter in `basemap-limits.js`). Der Ortsplan hat eigene Schalter, die im Plan und in seinem Link stehen, und Einträge in der Legende. Gewichte stehen nur auf Brücken als Schild; ohne das Merkmal `bridge` ist es keine Brücke oder die Datei ist älter, dann steht dort nur der kleine Text.

Drei Regeln gelten für jeden, der die Datei liest:

- **Unbekannt ist nie „nein“.** Fehlt ein Merkmal, hat es niemand in OpenStreetMap eingetragen, oder die Datei ist älter als das Merkmal. Ein Bahnübergang ohne Angabe zur Schranke ist nicht unbeschrankt, eine Straße ohne Eintrag in `limits` nicht frei von Grenzen. Teilt sich „unbekannt“ auf der Karte ein Zeichen mit „ohne Schranke“ (Andreaskreuz allein), nennen Legende und Hilfe beides.
- **Zugabe, nie Voraussetzung.** Fehlt die Datei oder fällt sie aus, erscheinen ohne Meldung wieder die Wege und Kreuze der Grundkarte.
- **Nur innerhalb von `coverage`.** Die Zeigerdatei nennt neben Dateiname und Datenstand (`osm_data_until`) den Umriss der Daten. Jenseits davon zeichnet die Karte die Wege und Kreuze der Grundkarte.

Welche OSM-Tags eingehen, steht in [DATENQUELLEN.md](DATENQUELLEN.md#verwendete-osm-tags).

### Datenqualität und Veröffentlichung

- **Nur passende Objekte je Ebene.** Beim Filtern bringt osmium zu einer Feuerwache auch Referenzobjekte mit (Knoten und Mitgliedswege für die Geometrie, etwa Tore, Eingänge, Türen, Gebäudeteile). Der Builder entfernt deren Tags (`osmium tags-filter --remove-tags`), damit sie nicht als eigene Objekte exportiert werden. Am 04.10.2026 waren es 5.421 von 47.392 Einträgen der Wachen-Ebene (11,4 %), die als falsche Hydranten-Punkte gezeichnet wurden. Zusätzlich ignoriert der Client in der Wachen-Ebene Objekte ohne `amenity=fire_station` oder `building=fire_station` (`LAYER_TAG_GUARDS` in `pipeline.js`), auch mit noch gecachten älteren Kacheln.
- **Veröffentlichung nur vollständig.** Der Builder erzeugt GeoJSON als internes Zwischenprodukt für PMTiles, prüft die PMTiles-Datei und schaltet anschließend Archiv und `metadata.json` um. Einzelne GeoJSON-Dateien werden nicht veröffentlicht. Ein abgebrochener Build ändert den veröffentlichten Stand nicht. Ein Build wird nur übersprungen, wenn die veröffentlichten Dateien vollständig und stimmig sind.
- **Quellen.** DACHLiLu: Die Pipeline lädt die Auszüge nicht mehr jedes Mal komplett, sondern spielt mit `pyosmium-up-to-date` die täglichen Replikations-Diffs von Geofabrik ein; komplett geladen wird nur, wenn eine Datei fehlt oder beschädigt ist oder der Diff-Strom steht. Europa: Zeigt `-latest` bei Geofabrik auf einen hinterherhinkenden Spiegel, nutzt der Builder einen neueren datierten Tagesauszug. Heruntergeladene oder aktualisierte Auszüge werden vollständig auf Struktur geprüft, und ein älterer Quellstand überschreibt nie einen neueren lokalen.

## Cloudflare R2

Cloudflare R2 ist die primäre öffentliche Quelle für die vorbereiteten PMTiles-Daten. Die Auslieferung erfolgt über `https://pipeline.openfiremap.org`. CORS und Range-Requests ermöglichen den direkten Zugriff aus dem Browser. Der Pipeline-Betrieb liegt in einem privaten Repository; Netzwerkadressen, Zugangsdaten und interne Pfade gehören nicht zur öffentlichen Dokumentation.

### R2-Auslieferung und Synchronisation

Die Veröffentlichung ist auf die unterschiedlichen Datenrollen abgestimmt:

1. PMTiles werden zuerst mit einer Cache-Dauer von 24 Stunden übertragen.
2. AED-Snapshots werden vor ihrem Manifest veröffentlicht; `metadata.json` folgt als letzter Versionszeiger mit `no-cache`.
3. Anschließend prüft der Update-Lauf den öffentlichen `generated_at`-Wert und ermittelt die PMTiles-Gesamtgröße über einen HTTP-Range-Request. Erst nach erfolgreicher Prüfung löscht er die fünf bekannten Root-GeoJSON-Altdateien. Schlägt die Bereinigung fehl, versucht ein späterer Lauf sie erneut.

Für PMTiles ist die Nginx-Kompression deaktiviert, damit HTTP-206-Range-Responses und `Content-Range` zuverlässig funktionieren. ETags, CORS und die exponierten Range-Header unterstützen Browser- und R2-Kompatibilität. Der aktuelle MaxZoom-14-Build bleibt mit rund 182,4 MiB unter dem 512-MiB-Free-Cache-Limit.

Die lokale Umgebung stellt zusätzlich interne Statusdateien für Monitoring bereit. Sie sind nicht öffentlich erreichbar (nur Heimnetz); öffentliche Projektseiten dokumentieren nur den technischen Zweck, nicht private Netzwerkadressen oder Zugangsdaten.

## Cache und Cache-Busting

Es gibt mehrere Cache-Ebenen:

1. Der lokale IndexedDB-Cache kann vom Benutzer konfiguriert werden.
2. Bereits dekodierte PMTiles-Kacheln werden während der Sitzung im Speicher wiederverwendet.
3. Die Pipeline meldet ihre Build-Version über `metadata.json`.

Die PMTiles-URL erhält automatisch einen Versionsparameter (`?v=`). Ändert sich die Pipeline-Version, werden die PMTiles-Instanz, der Header und der Kachel-Cache verworfen. So wird verhindert, dass ein alter Browser- oder CDN-Cache eine neue Abdeckung verdeckt. Dank der Skip-if-unchanged-Logik der Pipeline (`built`, `upload_only`, `skipped_no_changes`) wird `generated_at` nur aktualisiert, wenn tatsächlich neue OSM-Daten vorliegen (DACHLiLu: neuer Tagesdiff, Europa: neuer Geofabrik-Auszug) oder der Builder-Code angepasst wurde. Unveränderte Quelldaten erzeugen keinen neuen Versionsparameter, sodass der Cloudflare Edge Cache Kacheln stabil mit Cache-Hits ausliefert.

`generated_at` ist der Build-Zeitpunkt, nicht der Datenstand. Den OSM-Datenstand liest der Builder aus dem PBF-Header jedes Auszugs (`extracts.<land>.osm_data_timestamp`, bei Geofabrik der Stand der letzten eingespielten Replikation); `osm_data_until` ist der älteste davon und bleibt leer, wenn er bei einem Land fehlt. Ab diesem Zeitpunkt können Änderungen per Overpass (`newer:`) nachgeladen werden. Damit Overpass-Treffer den Kachel-Objekten zugeordnet werden können, tragen Hydranten, Feuerwachen, Löschwasserstellen und Defibrillatoren in den PMTiles ihren OSM-Typ und ihre OSM-ID (`@type`, `@id`); das Frontend übernimmt sie als `type`/`id` und zeigt sie nicht als Tags an.

Nach dem Laden aus den PMTiles fragt das Frontend im Hintergrund Overpass nach Änderungen im sichtbaren Ausschnitt: dieselben POI-Filter wie bei der Vollabfrage, ergänzt um `(newer:"<osm_data_until>")`. Treffer ersetzen Kachel-Objekte mit gleichem `type:id` oder kommen hinzu; das gilt auch, wenn danach der Pufferring nachgeladen wird. Das Ergebnis wird je Ausschnitt 10 Minuten gecacht (`Config.pipeline.liveDeltaCacheTtlMs`), Fehler bleiben ohne Meldung. Gelöschte oder umgetaggte Objekte erkennt `newer:` nicht; sie verschwinden erst mit dem nächsten Build. Ohne `osm_data_until` (ältere Builds) oder mit `Config.pipeline.liveDelta = false` bleibt das Nachladen aus.

## Fallback-Logik

1. Liegt der sichtbare Ausschnitt in der validierten DACHLiLu-Abdeckung, versucht der Browser PMTiles über R2 zu laden. Liegt er in der Europa-Abdeckung (Manifest `eu/regions.json`, jedes nötige Land veröffentlicht), nutzt er die Länder-Dateien, an Landesgrenzen mehrere zugleich.
2. Ist die Datei nicht erreichbar, veraltet oder deckt der Header den Ausschnitt nicht ab, wird die Pipeline-Anfrage verworfen.
3. Die Anwendung fragt den Bereich über einen Overpass-Endpunkt ab und kann bei Überlastung auf weitere Endpunkte wechseln.
4. Liegt der Ausschnitt außerhalb von DACHLiLu und der Europa-Abdeckung (oder fehlt ein nötiges Land im Manifest), wird Overpass direkt als normale Datenquelle verwendet.

Die Abdeckung wird vor der Anfrage geprüft, damit ein veralteter PMTiles-Header nicht zu einer scheinbar leeren Karte führt.

## Ortsplan und Rasterexport

Der Ortsplan lädt seine versionierte Grundkarte, Feuerwehr-PMTiles und weitere Kartendaten über die Pipeline-Domain. Der Browser rendert die Grundkarte mit MapLibre, ergänzt Feuerwehrsymbole und Straßeninformationen und setzt daraus das gewählte Druckblatt zusammen. Der Assistent `/ortsplan/` führt durch Ausschnitt, Papierformat, Maßstab und Inhalte; `/ortsplan/blatt/` rendert das Blatt und unterstützt PNG- und PDF-Ausgabe. Schriftdateien werden vom Projekt selbst ausgeliefert. Ortsplan-Einstellungen bleiben im Browser gespeichert. Die Seiten sind am Computer oder Tablet verfügbar und nicht über einen Menüeintrag der Hauptkarte erreichbar.

Das Raster-Overlay (Deutschland, Österreich, Schweiz, Luxemburg, Liechtenstein) ist ein separates, bereits gerendertes Produkt aus transparenten PNG-Kacheln in einem PMTiles-Archiv. Alle darin sichtbaren OFM-Inhalte sind in den PNGs zusammengeführt. Die Overlay-Seite zeigt daneben eine unabhängige Vektordemo, deren Einzelschalter keine Wirkung auf die Rasterbilder haben. Das Raster-ZIP für Ausschnitte wird auf der Overlay-Seite angeboten, nicht im Exportdialog der Hauptkarte. Die Erzeugung und Veröffentlichung der Rasterdatei sowie der manuelle Extrakt der Ortsplan-Grundkarte sind getrennte Betriebsjobs; ihre Zeitpläne und Ressourcenregeln stehen nur im privaten Pipeline-Repository.

Der optionale Raster-Pilot stellt Feuerwehrsymbole als transparente Raster-PMTiles bereit. Die Overlay-Seite lädt daraus einzelne Kacheln per Range-Request und verpackt gewählte Ausschnitte als ZIP. Dieser Weg ist vom Vektor-PMTiles-Pfad getrennt; die veröffentlichte Manifestdatei steuert, ob der Pilot verfügbar ist.

## Schlauchleitungsrechner, Objektfotos und Voice-Prototyp

- **Schlauchleitungsrechner (`src/js/water-supply/`, `/relay/`):** Rechnet lange Wegstrecken (B-Schlauch, Einfach-/Doppel-B, Pumpenstandorte, Druck- und Höhenprofil) vollständig deterministisch im Browser (`hydraulics.js`, `planner.js`). Startbar direkt aus dem Hydranten- oder Wasserstellen-Tooltip der Hauptkarte („Schlauchleitung von hier“, lazy-loaded `map-relay.js`) inklusive direktem PNG-Teilen- und DIN-A4-PDF-Export oder in der Vollbildansicht `/relay/` (Übergabe über das lokale URL-Fragment `#…`, MapLibre GL JS mit gemeinsamer Manifest-Hilfe `basemap-manifest.js`). Routing über BRouter (Fallback OSRM), Ortssuche über Photon, Höhenkacheln über Mapzen Terrarium auf AWS S3 (strikte CSP-Pfadbindung). Details in [docs/water-supply.md](water-supply.md).
- **Objektfotos & Modus „Fehlende Fotos“ (`src/js/photos/`):** Optional im Ebenen-Menü aktivierbar (Standard aus). Lädt Verzeichnisse und Zellindizes ausschließlich von freigegebenen GitHub-Pages-Hosts (`Config.photos.allowedHosts`, strikt mit der CSP abgeglichen); Bilder werden erst im Detaildialog geladen. Der Modus „Fehlende Fotos zeigen“ markiert Hydranten, Ansaugpunkte, Zisternen, Defibrillatoren und Wachen ohne Foto und ergänzt GPX-/CSV-Exporte lokal im Browser.
- **Voice-First-Prototyp (`src/js/assistant/`, `src/js/share-position-card.js`, `tools/voice-worker/`):** Standardmäßig aus (0 Bytes Overhead ohne `?voice=1`). Erst mit `?voice=1`, aktivem Mikrofon-Klick und Sitzungs-Einwilligung sendet der Browser kurze Sprachaufnahmen oder korrigierte Kurzbefehle ohne GPS-Koordinaten an den festen Allowlist-Endpunkt `https://voice.openfiremap.org` (Cloudflare Worker, abgesichert per `VOICE_RATE_LIMITER` und optionalem `VOICE_TEST_TOKEN`). Alle Karten-, Such-, Tagging- und Positions-Kartenbild-Werkzeuge (`share_position_card`: lokales 1200×800-PNG mit 100-m-Ring, nahen Wasserstellen, Koordinaten und Permalink) laufen deterministisch im Browser ohne zweite Modell-Runde.
