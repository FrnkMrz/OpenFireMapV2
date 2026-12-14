---
title: Technik & Aufbau
description: Wie OpenFireMap technisch funktioniert: Web-App im Browser, eigene Grundkarte und Kartendienste, Datenpipeline mit PMTiles bei Cloudflare, Overpass und Nominatim, Barrierefreiheit, Sicherheit und Datenschutz.
eyebrow: Für Technik-Interessierte
lead: Ein Blick unter die Haube. Diese Seite beschreibt, aus welchen Bausteinen OpenFireMap besteht, welche Dienste beteiligt sind und was beim Laden eines Kartenausschnitts passiert. Für die Bedienung brauchst du nichts davon.
order: 11
languages: de, en
---

## Auf einen Blick {#ueberblick}

OpenFireMap ist eine reine Web-App. Es gibt **keinen eigenen Anwendungsserver**, keine Datenbank mit Nutzerdaten und keine Konten. Dein Browser lädt die App von GitHub Pages und holt sich alles Weitere direkt bei den beteiligten Diensten: die eigene Grundkarte und die Feuerwehr-Objekte als vorbereitete Kacheln von Cloudflare, andere Hintergrundkarten bei den Kartenanbietern, Änderungen und die übrige Welt live von Overpass, Suchergebnisse von Nominatim.

:::diagram architecture
Aufbau von OpenFireMap: Die Web-App läuft im Browser und spricht Kartenanbieter, Overpass, Nominatim und den Cloudflare-Speicher direkt an. Die Datenpipeline baut aus OpenStreetMap die Kacheln für Cloudflare.
:::

| Baustein | Technik | Aufgabe |
|---|---|---|
| Web-App | JavaScript (ES-Module, ohne Framework), [Vite](https://vite.dev/), [MapLibre GL JS](https://maplibre.org/), [Tailwind CSS](https://tailwindcss.com/) | Karte, 3D-Gelände, Symbole, Bedienung, Export |
| Grundkarte OpenFireMap | [MapLibre GL JS](https://maplibre.org/) nativ, Vektorkacheln als [PMTiles](https://docs.protomaps.com/pmtiles/), eigener Stil | Hintergrundkarte für DACHLiLu, hell und nachts, inkl. 3D-Gebäude |
| Hosting | [GitHub Pages](https://pages.github.com/) | liefert HTML, JavaScript und CSS aus |
| Feuerwehr-Daten | [OpenStreetMap](https://www.openstreetmap.org/), aufbereitet als [PMTiles](https://docs.protomaps.com/pmtiles/) | Hydranten, Wasserstellen, Wachen, Defibrillatoren, Gemeindegrenzen |
| Datenauslieferung | [Cloudflare R2](https://www.cloudflare.com/developer-platform/products/r2/) mit Edge-Cache | vorbereitete Kacheln für 48 Länder und Gebiete, Grundkarte |
| Live-Daten | [Overpass API](https://wiki.openstreetmap.org/wiki/DE:Overpass_API) | Änderungen seit dem Datenstand, übrige Welt |
| Suche | [Nominatim](https://nominatim.org/) | Orte und Adressen finden |
| Ortsplan | [MapLibre GL JS](https://maplibre.org/), dieselbe Grundkarte mit Druckstil | druckfertiger Plan im Browser |

Der Quellcode der Web-App liegt öffentlich auf GitHub: [FrnkMrz/OpenFireMapV2](https://github.com/FrnkMrz/OpenFireMapV2), unter MIT-Lizenz. Eine ausführliche Architektur-Beschreibung für Entwickler steht in [docs/ARCHITEKTUR.md](https://github.com/FrnkMrz/OpenFireMapV2/blob/main/docs/ARCHITEKTUR.md).

## Die Web-App im Browser {#web-app}

Die App besteht aus JavaScript-Modulen ohne Framework. [Vite](https://vite.dev/) bündelt sie beim Bauen, [MapLibre GL JS](https://maplibre.org/) zeichnet die Hauptkarte nativ per WebGL (inkl. 3D-Gelände, Übersichtspunkten und barrierefreien DOM-Symbolen; [Leaflet](https://leafletjs.com/) wird nur noch auf der Overlay-Seite `/overlay/` verwendet). Die Startreihenfolge:

:::steps
1. **Sprache:** Die Oberfläche lädt ihre Texte (30 Sprachen, Deutsch und Englisch als Rückfall).
2. **Oberfläche:** Knöpfe, Menüs und Dialoge werden verdrahtet. Am Smartphone legt sich eine eigene Bedienschicht darüber, die die Knöpfe der Desktop-Fassung auslöst, statt Logik doppelt zu haben.
3. **Karte:** MapLibre GL startet am Ausschnitt aus der Adresszeile (`#zoom/breite/länge/ebene`) oder am zuletzt gesehenen Ort. Steht keine Ebene im Link, wählt die App sie nach dem Startort: in DACHLiLu die OpenFireMap-Karte, sonst Voyager.
4. **Nachladen:** Der Export-Teil (PDF, PNG, GPX, CSV), der Schlauchleitungsrechner und optionale Zusatzmodule laden erst bei Bedarf bzw. nach dem Kartenstart nach. So erscheint die Karte schneller.
:::

Alle festen Werte wie Adressen, Zeitgrenzen und Farben stehen zentral in [`src/js/config.js`](https://github.com/FrnkMrz/OpenFireMapV2/blob/main/src/js/config.js). Der Kartenausschnitt steht immer in der Adresszeile, darum kann man jeden Ausschnitt als Link teilen.

## Kartenhintergründe {#karten}

OpenFireMap hat eine eigene Grundkarte und bindet daneben fremde Kartendienste ein. Die CARTO-Karten sind Vektorkarten, die der Browser selbst zeichnet; die übrigen fremden Karten sind Rasterkacheln (256 × 256 Pixel). Beides ruft der Browser direkt beim jeweiligen Anbieter ab. OpenFireMap speichert die Karten nicht.

| Ebene | Herkunft |
|---|---|
| OpenFireMap, OpenFireMap · Nacht | eigene Vektorkarte aus [OpenStreetMap](https://www.openstreetmap.org/), Kachelschema von [Protomaps](https://protomaps.com/), siehe [unten](#grundkarte) |
| Voyager, Druck (Hell), Nacht (Dunkel) | [CARTO](https://carto.com/attribution/) Basemaps auf Basis von OpenStreetMap, als Vektorkarte mit Stil von CARTO, Beschriftung in der eingestellten Sprache und CARTO-Logo; ohne WebGL als Rasterkarte |
| OSM (Intl), OSM (DE Style) | [OpenStreetMap](https://www.openstreetmap.org/) und [OpenStreetMap Deutschland](https://www.openstreetmap.de/) |
| Topographisch | [OpenTopoMap](https://opentopomap.org/) (OSM und SRTM-Höhendaten) |
| Satellit | [Esri World Imagery](https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9) |
| BayernAtlas, Bayern Luftbild | [Bayerische Vermessungsverwaltung](https://geodaten.bayern.de/) (Open Data) |

Die Quellenangaben stehen unten rechts in der Karte und in jedem Export.

### Die eigene Grundkarte {#grundkarte}

Die Ebenen **OpenFireMap** und **OpenFireMap · Nacht** sind keine Bilder, sondern Vektorkacheln: Straßen, Gebäude, Gewässer und Beschriftungen kommen als Geometrie und Merkmale, gezeichnet wird erst im Browser. Was die Farben und Zeichen bedeuten, steht auf der Seite [Die OpenFireMap-Karte](../basemap/).

:::steps
1. **Bauen:** Die Pipeline baut aus OpenStreetMap-Auszügen mit [Planetiler](https://github.com/onthegomap/planetiler) Vektorkacheln im Schema von [Protomaps](https://protomaps.com/). Das Gebiet ist ein Rechteck um Deutschland, Österreich, die Schweiz, Liechtenstein und Luxemburg mit etwas Rand. Die Karte wird in Abständen neu gebaut, nicht täglich wie die Feuerwehr-Objekte.
2. **Ausliefern:** Das Ergebnis ist eine einzige PMTiles-Datei bei Cloudflare. Eine kleine Zeigerdatei nennt die aktuelle Fassung, so wechseln alle Browser gleichzeitig auf einen Neubau. Wie bei den Feuerwehr-Objekten liest der Browser mit HTTP-Range-Anfragen nur die Kacheln des Ausschnitts.
3. **Zeichnen:** [MapLibre GL JS](https://maplibre.org/) zeichnet die gesamte Hauptkarte nativ per WebGL: Grundkarte, Gemeindegrenzen, 100-m-Kreis und Übersichtspunkte laufen direkt im WebGL-Canvas, detaillierte Feuerwehr-Symbole ab Zoom 17 als barrierefreie DOM-Marker darüber.
4. **Stil & 3D-Gebäude:** Der Feuerwehr-Stil ist im Projekt selbst geschrieben, ohne Rot, mit kräftigen Straßen, frühen Hausnummern und eckigen Schildern für Kliniken, Schulen und Ähnliches. Die Schilder erzeugt der Browser selbst, die Schrift (Noto Sans) liegt auf openfiremap.org. Die Nachtfassung nutzt dieselben Kacheln mit anderen Farben. Auf Wunsch extrudiert der Browser Gebäude anhand ihrer Höhenangaben in 3D.
5. **Relief & 3D-Gelände:** Eine Geländeschummerung zeigt Hänge und Täler. Auf Wunsch lässt sich im Ebenenmenü zusätzlich echtes 3D-Gelände (`1× / 1,5× / 2×`) zuschalten. Die Höhen kommen aus den offenen [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (Copernicus EU-DEM, DGM Österreich, USGS SRTM), die der Browser von Amazon S3 lädt.
:::

Ragt der Ausschnitt über das Rechteck hinaus, legt die App eine CARTO-Karte darunter (Voyager, nachts Nacht (Dunkel)), die nur dort durchscheint, wo die eigene Karte keine Kacheln hat. Innerhalb des Rechtecks fragt sie CARTO gar nicht. Ist die Grundkarte nicht erreichbar oder fehlt WebGL, bleibt nur die CARTO-Karte.

## Die Feuerwehr-Objekte {#objekte}

Alle Feuerwehr-Objekte stammen aus [OpenStreetMap](https://www.openstreetmap.org/). OpenFireMap liest diese Merkmale (Tags):

| Ebene | OSM-Merkmale | ab Zoom |
|---|---|---|
| Feuerwachen | `amenity=fire_station`, `building=fire_station` | 12 |
| Hydranten und Löschwasser | `emergency=fire_hydrant`, `water_tank`, `suction_point`, `fire_water_pond`, `cistern` | 15 |
| Defibrillatoren | `emergency=defibrillator` | 15 |
| Gemeindegrenzen | `boundary=administrative` mit `admin_level=8` | 14 |

Die vollständige Liste der genutzten Merkmale steht maschinenlesbar in [taginfo.json](/taginfo.json) und auf [Taginfo](https://taginfo.openstreetmap.org/projects/openfiremap).

## Ein Kartenausschnitt Schritt für Schritt {#ladeweg}

Bei jeder Kartenbewegung wartet OpenFireMap kurz, bis die Karte ruht, bricht eine noch laufende Anfrage per `AbortController` ab und lädt dann neu.

:::diagram loading
Ladeweg eines Kartenausschnitts: Liegt er im Pipeline-Gebiet, liest die App die vorbereiteten Kacheln, zeichnet sofort und holt Änderungen per Overpass nach. Sonst, oder wenn die Kacheln nicht passen, fragt sie Overpass direkt.
:::

:::steps
1. **Gebiet prüfen:** Liegt der Ausschnitt in Deutschland, Österreich, der Schweiz, Liechtenstein oder Luxemburg (DACHLiLu) oder in einem der 40 Europa-Länder oder in Japan, Taiwan oder Malaysia-Singapur-Brunei, deren Datei im Manifest steht? Grobe Rechtecke filtern vor, vereinfachte Länderumrisse entscheiden.
2. **Kacheln lesen:** Eine PMTiles-Datei ist ein einziges großes Archiv aus Vektorkacheln. Der Browser liest zuerst das Verzeichnis und dann mit **HTTP-Range-Anfragen** nur die Bytes der 2 bis 6 Kacheln, die der Ausschnitt braucht. Die Kacheln sind bis Zoom 14 gebaut, darüber werden sie vergrößert.
3. **Sofort zeichnen:** Der sichtbare Ausschnitt erscheint, sobald seine Kacheln da sind. Ein Rand drumherum lädt im Hintergrund nach, damit kleine Verschiebungen keine neue Anfrage brauchen.
4. **Live-Delta:** Die Kacheln haben einen Datenstand (`osm_data_until`). Für alles, was danach in OpenStreetMap geändert wurde, fragt die App Overpass mit `newer:` und ersetzt oder ergänzt Objekte per OSM-Typ und -ID.
5. **Ausweichweg:** Außerhalb des Pipeline-Gebiets, bei Fehlern oder wenn die Dateien den Ausschnitt nicht vollständig abdecken, fragt die App Overpass direkt.
:::

So sieht die Live-Abfrage für Hydranten aus (gekürzt):

```
[out:json][timeout:10][bbox:49.54,11.33,49.57,11.38];
(
  nwr["emergency"~"fire_hydrant|water_tank|suction_point|fire_water_pond|cistern"]
     (newer:"2026-11-20T21:21:21Z");
  node["emergency"="defibrillator"](newer:"2026-11-20T21:21:21Z");
)->.pois;
.pois out center;
```

### Overpass-Server {#overpass}

OpenFireMap kennt vier öffentliche Overpass-Server und probiert sie in zufälliger Reihenfolge, jeden höchstens einmal. Antwortet einer mit 429 (zu viele Anfragen), einem 5xx-Fehler oder gar nicht, setzt die App ihn für einige Minuten aus und geht zum nächsten. Eine Antwort mit zu altem Datenstand (`timestamp_osm_base`) verwirft sie für das Live-Delta, damit nicht fälschlich „aktuell“ angezeigt wird.

:::note Was das Live-Delta nicht kann
`newer:` findet neue und geänderte Objekte, aber keine gelöschten. Ein gelöschter Hydrant verschwindet erst mit dem nächsten Datenstand der Kacheln.
:::

## Die Datenpipeline {#pipeline}

Die vorbereiteten Kacheln entstehen in einer automatischen Pipeline des Projekts. Ihr Code liegt in einem eigenen, nicht öffentlichen Repository. Der Ablauf:

:::steps
1. **Aktualisieren:** Die Länderauszüge von [Geofabrik](https://download.geofabrik.de/) im Format `.osm.pbf`. Die Pipeline lädt sie nicht jedes Mal neu (zusammen viele Gigabyte), sondern spielt für alle Gebiete, DACHLiLu wie die übrigen Länder, mit [pyosmium](https://osmcode.org/pyosmium/) nur die täglichen Änderungsdateien von Geofabrik ein. Fehlt eine Datei, ist sie beschädigt oder kommen keine Änderungsdateien mehr, lädt sie den Auszug einmal komplett. So entsteht jeden Tag ein neuer Stand, bei Geofabrik fallen nur wenige Megabyte an.
2. **Filtern:** [Osmium](https://osmcode.org/osmium-tool/) zieht nur die Feuerwehr-Objekte und Gemeindegrenzen heraus.
3. **Aufbereiten:** Ein Python-Programm macht daraus je Ebene GeoJSON, mit OSM-Typ und -ID an jedem Objekt (für das Live-Delta) und dem Datenstand aus dem PBF-Kopf.
4. **Kacheln bauen:** [Tippecanoe](https://github.com/felt/tippecanoe) erzeugt daraus Vektorkacheln bis Zoom 14 und schreibt sie als eine PMTiles-Datei.
5. **Nur fertige Ergebnisse:** Schlägt ein Schritt fehl, wird nichts veröffentlicht, der bisherige Stand bleibt online.
6. **Veröffentlichen:** Upload nach Cloudflare R2, danach die Beschreibungsdateien und zuletzt ein gezieltes Leeren des Cloudflare-Caches.
:::

| Gebiet | Datei |
|---|---|
| DACHLiLu | eine gemeinsame Datei |
| 40 Länder Europas, Japan, Taiwan, Malaysia-Singapur-Brunei | eine Datei je Land, mit Zeitstempel im Namen |
| Grundkarte OpenFireMap und Ortsplan (Rechteck um DACHLiLu) | eigene Datei, mit [Planetiler](https://github.com/onthegomap/planetiler) gebaut, in Abständen neu |

Wie aktuell die Daten in welchem Gebiet sind, steht unter [Daten & Aktualität](../data/#aktualitaet).

### Öffentliche Beschreibungsdateien {#metadaten}

Zwei Dateien kann jeder lesen, sie steuern die App:

- [`metadata.json`](https://pipeline.openfiremap.org/metadata.json): Datenstand (`osm_data_until`), Bauzeit (`generated_at`), Objektzahlen und Alter der Auszüge für DACHLiLu. Die App hängt den Bauzeitpunkt an die Kachel-Adresse (`?v=…`), so lädt nach einem neuen Bau niemand alte Kacheln aus einem Zwischenspeicher.
- [`eu/regions.json`](https://pipeline.openfiremap.org/eu/regions.json): das Manifest der Länder außerhalb von DACHLiLu (Europa und Asien, Name aus der Anfangszeit) mit Dateiname, Rechteck, Datenstand und Objektzahlen je Land. Die App liest es streng: Ein Dateiname muss genau zum Land passen, sonst wird der Eintrag ignoriert.

### Mehrere Länder in einem Ausschnitt {#europa}

Ein Ausschnitt an der Grenze braucht mehrere Dateien. Die App öffnet sie parallel, führt Objekte per OSM-Typ und -ID zusammen und zeichnet Grenzlinien, die in beiden Auszügen stecken, nur einmal. Als Datenstand zeigt sie den ältesten der beteiligten Dateien. Ist der für ein Live-Delta zu alt (mehr als 10 Tage), lässt sie das Delta weg, statt eine riesige Abfrage zu stellen.

:::tip Nachbauen oder mehr wissen?
Die Pipeline ist hier bewusst nur im Prinzip beschrieben. Wer Einzelheiten wissen oder etwas Ähnliches aufbauen möchte, schreibt bitte an [info@openfiremap.org](mailto:info@openfiremap.org).
:::

## Ortssuche {#suche}

Die Suche nutzt den öffentlichen Dienst [Nominatim](https://nominatim.org/) der OpenStreetMap Foundation. OpenFireMap hält sich an dessen [Nutzungsregeln](https://operations.osmfoundation.org/policies/nominatim/): Eine Anfrage geht erst raus, wenn du die Suche mit Enter oder dem Knopf abschickst, nicht schon beim Tippen.

## Zwischenspeicher und Offline {#cache}

- **Geladene Daten** liegen im Browser in IndexedDB. Wie lange, stellst du selbst ein (Aus, 1 Stunde, 1 Tag, 3 Tage, 7 Tage oder 30 Tage, Standard 7 Tage).
- **Einstellungen** wie Sprache und letzter Ausschnitt liegen in `localStorage`.
- **Ein Service Worker** speichert nur die App-Hülle, damit die App schnell startet und sich installieren lässt. Daten und Kartenbilder speichert er bewusst nicht. Eine Offline-Karte würde veraltete Wasserentnahmestellen als gültig anzeigen.

## Export und Ortsplan {#export}

Auch der Export läuft vollständig im Browser. Die App setzt den Plan in einem Canvas zusammen:

- **Grundkarte:** Rasterkarten setzt sie aus den Kacheln des Anbieters zusammen. Bei den Vektorebenen (OpenFireMap und CARTO) zeichnet eine unsichtbare MapLibre-Karte die ganze Exportfläche in Blöcken von höchstens 2048 Pixeln Kantenlänge, weil Safari größere WebGL-Flächen ablehnt; die OpenFireMap-Ebenen immer im hellen Stil mit Relief. Scheitert das oder fehlt eine Kachel, nimmt der Export die Rasterkarte von CARTO (bei OpenFireMap Voyager) und meldet den Grund. Bei den CARTO- und OSM-Karten hebt der Export den Kontrast an (Druckkurve), weil diese hellen Karten auf Papier sonst blass wirken. Bei CARTO-Karten steht das CARTO-Logo mit im Bild.
- **Schwarz-Weiß:** Bei **S/W** rechnet eine Tonwertkurve nur die Grundkarte in kräftige Graustufen um, bevor Grenzen und Symbole darüber kommen. Darum bleiben die Symbole farbig.
- **Gestaltung:** **Plan** legt Rahmen, Kopf und Fußzeile um die Karte, **Nur Karte** schreibt nur Maßstab und Quellenangabe ins Bild.
- **Dateien:** [jsPDF](https://github.com/parallax/jsPDF) erzeugt die PDF-Datei, GPX und CSV schreibt die App selbst.

Die Fläche ist auf **10 km je Seite** begrenzt. Dazu kommt die Bildgröße, die der Browser verkraftet: sicher sind 4096 × 4096 Pixel (Safari auf iPhone und iPad), am Computer bis 8192 × 8192 Pixel, wenn der Browser ein so großes Bild tatsächlich anlegen kann. Passt der Ausschnitt bei der gewählten Zoomstufe nicht hinein, nimmt der Export die größte Stufe, die passt. Unter Zoom 15 lädt er die Hydranten selbst nach, weil die Karte sie dort noch nicht geladen hat. Was das für die Bedienung heißt, steht unter [Export](../export/).

Der [Ortsplan](../town-plan/) nutzt [MapLibre GL JS](https://maplibre.org/) mit derselben Grundkarte wie die Hauptkarte, aber einem eigenen Druckstil für 300 dpi.

## Datenstand und Statusseite {#status}

Das Fenster „Datenstand & Herkunft“ in der Karte zeigt, woher die Daten im Ausschnitt kommen (Kacheln, Overpass oder Cache) und wie alt der Basis-Stand ist. Die [Statusseite](/status/) liest live `metadata.json` und `eu/regions.json` und zeigt je Land Datenstand, Objektzahlen und Dichte je Einwohner (Einwohnerzahlen von Eurostat, Weltbank und NISRA).

## Barrierefreiheit {#barrierefreiheit}

Barrierefreiheit ist in der Technik verankert, nicht nur im Design. Was es für dich bedeutet, steht auf der Seite [Barrierefreiheit](../accessibility/). Technisch:

- **Dialoge:** Ein gemeinsamer Helfer steuert alle Fenster. Er setzt den Fokus hinein, hält die Tab-Taste im Dialog, sperrt den Rest per `inert`, schließt mit Escape und gibt den Fokus an den Auslöser zurück.
- **Marker:** Ab Zoom 17 sind die Symbole Tab-Stopps mit sprechendem `aria-label`. Enter öffnet die Details und sagt sie über eine Live-Region an.
- **Meldungen:** Zwei feste Live-Regionen, `role="alert"` nur für Fehler und `role="status"` für alles andere, damit Screenreader nichts doppelt oder gar nicht vorlesen.
- **Kontraste:** Text auf den halbtransparenten Panels muss 4,5:1 erreichen, Symbole 3:1, auf hellem und dunklem Kartenhintergrund. Weil Prüfwerkzeuge Panels über Kartenkacheln nicht bewerten können, misst ein eigener Test das nach.
- **Automatische Prüfung:** [axe-core](https://github.com/dequelabs/axe-core) prüft Karte, Dialoge, alle Sprachen und die Hilfeseiten bei jeder Änderung.

## Sicherheit {#sicherheit}

Ohne Server und Konten gibt es wenig, was man angreifen kann. Was bleibt, ist abgesichert:

### Im Browser {#sicherheit-browser}

- **Content Security Policy:** Skripte kommen nur von openfiremap.org selbst, ohne Inline-Skripte. Verbindungen und Bilder sind nur zu den oben genannten Diensten erlaubt. Ein Test stellt sicher, dass jeder Dienst aus der Konfiguration in der Richtlinie steht, und nur dieser. Die Hilfeseiten erlauben auch keine Inline-Stile.
- **Gerätezugriff nur auf Knopfdruck:** Den Standort fragt die Karte nur ab, wenn du **Mein Standort** drückst. Kamera, Zahlungen, USB und Bewegungssensoren nutzt sie nicht. Das Mikrofon spricht nur der Sprach-Prototyp an, und nur mit `?voice=1` in der Adresse, nach einem Klick auf den Mikrofon-Knopf und deiner Einwilligung. Jeden Zugriff erlaubt außerdem dein Browser erst nach seiner eigenen Rückfrage.
- **Fremde Daten maskiert:** Alles aus OpenStreetMap ist Eingabe von Dritten. Namen und Merkmale werden vor der Anzeige maskiert, damit kein eingeschleustes HTML ausgeführt wird. Der GPX-Export maskiert XML-Sonderzeichen.
- **Strenge Prüfung der Pipeline-Dateien:** Manifest, Dateinamen und Abdeckung werden geprüft, bevor die App ihnen vertraut.
- **Nur HTTPS:** Die Seite und alle Dienste laufen verschlüsselt. Externe Links öffnen mit `rel="noopener"`.

### Im Code und bei der Auslieferung {#sicherheit-code}

- **Wenige Abhängigkeiten:** Die App braucht zur Laufzeit nur wenige Bibliotheken, ihre Versionen sind in `package-lock.json` festgeschrieben.
- **Automatische Prüfung bei jeder Änderung:** GitHub Actions führt `npm audit` aus (hohe Risiken in Laufzeit-Abhängigkeiten stoppen den Bau), dazu Linter, Unit- und Browser-Tests. Nur ein grüner Lauf wird ausgeliefert.
- **Updates:** Dependabot schlägt wöchentlich Updates vor, Sicherheitsupdates sofort.
- **Geheimnisse:** GitHub Secret Scanning mit Push-Schutz verhindert, dass Schlüssel ins Repository gelangen. Jeder Job im Workflow hat nur die Rechte, die er braucht.
- **Pipeline:** Schreibrechte für den Speicher gibt es nur auf dem Build-Rechner, jeder Zugang ist auf seine Aufgabe beschränkt. Der Speicher ist von außen nur lesbar, Abrufe aus dem Browser (CORS) erlaubt er nur für openfiremap.org und die lokale Entwicklung.

:::note Sicherheitslücke gefunden?
Bitte nicht öffentlich melden. Schreib an [info@openfiremap.org](mailto:info@openfiremap.org) oder nutze eine private Sicherheitsmeldung auf GitHub. Einzelheiten stehen in der [Sicherheitsrichtlinie](https://github.com/FrnkMrz/OpenFireMapV2/blob/main/SECURITY.md).
:::

## Datenschutz technisch {#datenschutz}

OpenFireMap setzt keine Cookies und nutzt kein Tracking und keine Statistikdienste. Weil die App im Browser läuft, sieht jeder angefragte Dienst deine IP-Adresse und den angefragten Ausschnitt:

| Dienst | Wann | Was übertragen wird |
|---|---|---|
| GitHub Pages | beim Öffnen | Abruf der App |
| Kartenanbieter | beim Anzeigen | Kachel-Koordinaten der gewählten Ebene |
| Cloudflare | im Pipeline-Gebiet, mit der OpenFireMap-Karte, im Ortsplan | Kachel-Bereiche der PMTiles-Dateien |
| Overpass | Live-Delta, übrige Welt, Export | Rechteck des Ausschnitts |
| Nominatim | beim Suchen, beim Titelvorschlag für Export und Ortsplan | dein Suchbegriff bzw. die Mitte des Ausschnitts |

Die rechtlichen Einzelheiten stehen in der [Datenschutzerklärung](/datenschutz/).

## Qualität und Auslieferung {#qualitaet}

- **Unit-Tests** mit [Vitest](https://vitest.dev/) für Datenaufbereitung, Pipeline-Logik, Geometrie, Export und die Hilfeseiten.
- **Browser-Tests** mit [Playwright](https://playwright.dev/) in Chromium: Karte, Laden mit echten Daten, Export, Ortsplan, Barrierefreiheit und Kontraste.
- **Übersetzungen:** Ein Skript prüft, ob alle 30 Sprachen jeden Text haben.
- **Auslieferung:** Jede Änderung kommt über einen Pull Request mit Prüfung. Nach dem Zusammenführen in `main` baut GitHub Actions die Seite neu und veröffentlicht sie auf GitHub Pages, ohne Handarbeit.

## Links und Quellen {#links}

- Quellcode: [github.com/FrnkMrz/OpenFireMapV2](https://github.com/FrnkMrz/OpenFireMapV2), Fehler und Wünsche als [Issue](https://github.com/FrnkMrz/OpenFireMapV2/issues)
- Versionsverlauf: [CHANGELOG](https://github.com/FrnkMrz/OpenFireMapV2/blob/main/CHANGELOG.md)
- Daten: [OpenStreetMap](https://www.openstreetmap.org/copyright) (ODbL), Auszüge von [Geofabrik](https://download.geofabrik.de/)
- Formate und Werkzeuge: [PMTiles](https://github.com/protomaps/PMTiles), [Tippecanoe](https://github.com/felt/tippecanoe), [Osmium](https://osmcode.org/osmium-tool/), [pyosmium](https://osmcode.org/pyosmium/), [Planetiler](https://github.com/onthegomap/planetiler)
- Dienste: [Overpass API](https://wiki.openstreetmap.org/wiki/DE:Overpass_API), [Nominatim](https://nominatim.org/), [Cloudflare R2](https://www.cloudflare.com/developer-platform/products/r2/), [GitHub Pages](https://pages.github.com/)
- Bibliotheken: [MapLibre GL JS](https://maplibre.org/), [Leaflet](https://leafletjs.com/) (Overlay-Seite), [jsPDF](https://github.com/parallax/jsPDF), [Vite](https://vite.dev/), [Tailwind CSS](https://tailwindcss.com/)
- Status der Daten: [Statusseite](/status/)
