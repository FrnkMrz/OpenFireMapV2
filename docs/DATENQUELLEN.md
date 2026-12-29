# Datenquellen

## OpenStreetMap

Die fachlichen Objekte der Karte stammen aus [OpenStreetMap (OSM)](https://www.openstreetmap.org/). Dazu gehören unter anderem Feuerwehrstandorte, Hydranten, Wasserentnahmestellen und Defibrillatoren. OpenFireMap kann nur anzeigen, was in OSM erfasst und mit passenden Tags versehen ist.

Fehlen Objekte oder sind Angaben falsch, sollte die Korrektur direkt in OpenStreetMap vorgenommen werden. Siehe dazu auch die [FAQ](FAQ.md).

## Verwendete OSM-Tags

Die maschinenlesbare Liste aller ausgewerteten Tags liegt unter [`openfiremap.org/taginfo.json`](https://openfiremap.org/taginfo.json) (Quelle: `public/taginfo.json`) und wird von [Taginfo](https://taginfo.openstreetmap.org/projects) eingelesen. Kurzfassung:

| Objekt | Tags | Darstellung |
| --- | --- | --- |
| Feuerwache | `amenity=fire_station`, `building=fire_station` | ab Zoom 12, zusammengehörige Objekte werden zu einem Marker gebündelt |
| Hydrant | `emergency=fire_hydrant` | ab Zoom 15, Symbol nach `fire_hydrant:type` (`pillar`, `underground`, `wall`, `pipe`, `dry_barrel`) |
| Württembergischer Schachthydrant | `fire_hydrant:type=underground` + `fire_hydrant:style=wsh` | eigenes Symbol mit Hinweis |
| Löschwasserentnahme | `emergency=water_tank`, `suction_point`, `fire_water_pond`, `cistern` | ab Zoom 15, blaues Symbol |
| Defibrillator | `emergency=defibrillator` | ab Zoom 15 |
| Gemeindegrenze | Relationen `boundary=administrative` + `admin_level=8` (inkl. Mitglieds-Wege) | Overlay ab Zoom 14 |
| Weg nach Zustand | `highway=track` mit `tracktype`, ersatzweise `surface`; `path`, `footway`, `cycleway`, `bridleway`, `steps` mit `surface` und `trail_visibility` | nur Grundkarte OpenFireMap in DACHLiLu, Breite und Strichelung nach Zustand |
| Bahnübergang | `railway=level_crossing`, `railway=crossing` (Fußgänger) mit `crossing:barrier` und `crossing:light` | nur Grundkarte OpenFireMap in DACHLiLu, ab Zoom 15 (Fußgänger ab 17), die Sicherung ab Zoom 17 (Ortsplan 16): Andreaskreuz, bei `full`, `double_half`, `half`, `gate` und `yes` mit eigener Schranke darunter, bei `crossing:light` mit Lampe darüber. `no` und „nicht eingetragen“ zeigen beide das Kreuz allein. In Österreich, der Schweiz, Liechtenstein und Luxemburg hat das Kreuz einen roten Rand statt roter Enden |
| Durchfahrtshöhe | `maxheight`, `maxheight:physical` (die kleinere zählt) | nur Grundkarte OpenFireMap in DACHLiLu, rotes Schild bis 4,5 m, je nach Straße ab Zoom 15 bis 17; `maxheight=below_default` als „? m“; abschaltbar |
| Gewichtsgrenze | `maxweight` | nur Grundkarte OpenFireMap in DACHLiLu, bis 40 t: auf Brücken rotes Schild ab Zoom 16, auf Straßen kleiner Text ab Zoom 17; abschaltbar |

Wege, Bahnübergänge, Höhen und Gewichte kommen aus den [Extensions](ARCHITEKTUR.md#extensions-zusatzangaben-für-die-grundkarte), einer eigenen Datei der Pipeline. `gates` zählt als `gate`, andere Werte wie `lift_gate` als `yes` (Schranke unbekannter Art). Ein Gewichtsschild bekommt eine Grenze nur auf einer Brücke (`bridge` in der Datei). Nicht ausgewertet werden Grenzen nur für bestimmte Zeiten oder Fahrzeuge (`maxweight:conditional`, `maxweight:hgv`). Die Bedeutung aller Zeichen steht in der Hilfe: [Bahnübergänge](https://openfiremap.org/help/basemap/#bahnuebergaenge), [Höhen und Gewichte](https://openfiremap.org/help/basemap/#limits).

Im Tooltip werden alle Tags eines Objekts angezeigt. Der CSV-Export übernimmt zusätzlich `name`, `ref`, `operator`, `addr:*` sowie `fire_hydrant:diameter`, `fire_hydrant:pressure` und `fire_hydrant:flow` (ersatzweise `diameter`, `pressure`, `flow`).

Wer neue Tags auswertet, ergänzt sie in `public/taginfo.json` und passt `data_updated` an. `test/taginfo.test.js` schlägt fehl, wenn ein in Overpass-Abfragen oder Pipeline-Filtern verwendeter Tag dort fehlt.

## Geofabrik

Für die vorberechnete Pipeline werden regionale OSM-PBF-Extrakte von [Geofabrik](https://download.geofabrik.de/) verarbeitet. Die Extrakte werden gefiltert, zu relevanten Objektarten verarbeitet und als PMTiles veröffentlicht.

Die fünf DACHLiLu-Auszüge hält die Pipeline seit November 2026 mit [pyosmium](https://osmcode.org/pyosmium/) über die täglichen Änderungsdateien (Replikations-Diffs) von Geofabrik aktuell, statt sie jedes Mal komplett neu zu laden. Komplett geladen wird ein Auszug nur noch, wenn er fehlt, beschädigt ist oder keine Änderungsdateien mehr kommen. Die Auszüge der 40 Europa-Länder werden weiterhin komplett geladen.

Geofabrik ist damit eine Quelle für den Pipeline-Build, nicht eine zweite unabhängige Kartendatenbank. Die zugrunde liegenden Daten bleiben OpenStreetMap-Daten.

## Overpass

[Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API) beantwortet gezielte Abfragen gegen die OSM-Datenbank. OpenFireMap nutzt Overpass weltweit und als Fallback, wenn PMTiles für einen Ausschnitt nicht verwendet werden können.

Overpass ist ein gemeinsamer öffentlicher Dienst. Große oder sehr häufige Abfragen können gedrosselt werden. Die Anwendung verwendet mehrere Endpunkte, Wiederholungen und Abbruchlogik, um damit möglichst schonend umzugehen.

## Nominatim

[Nominatim](https://nominatim.openstreetmap.org/) wird für die Orts- und Adresssuche verwendet. Die Suchergebnisse stammen aus OSM. Nominatim hat Rate-Limits und Nutzungsregeln; die Anwendung sollte nicht automatisiert oder in hoher Frequenz abgefragt werden.

## Datenaktualität

Overpass-Abfragen greifen auf den aktuellen Stand zu, den der jeweilige Overpass-Dienst bereitstellt. PMTiles sind vorberechnete Stände: Sie werden mit einem Pipeline-Build erzeugt; `metadata.json` nennt den Build-Zeitpunkt (`generated_at`) und den OSM-Datenstand der Quellauszüge (`osm_data_until`). Nach dem Laden der PMTiles fragt die Anwendung Overpass nach Objekten, die seit diesem Datenstand neu angelegt oder geändert wurden (`newer:`), und ergänzt bzw. ersetzt die Kachel-Objekte anhand ihrer OSM-ID. Gelöschte oder umgetaggte Objekte erfasst diese Abfrage nicht; sie bleiben bis zum nächsten Build sichtbar.

Die Pipeline prüft ihre Versionskennung und erkennt widersprüchliche oder veraltete Abdeckung. In solchen Fällen fällt die Anwendung auf Overpass zurück, statt eine nicht passende PMTiles-Datei als aktuell auszugeben.

## Auslieferung über Cloudflare

Die vorberechneten PMTiles und `metadata.json` liegen in Cloudflare R2 und werden über `pipeline.openfiremap.org` (Cloudflare CDN) ausgeliefert. Der Browser lädt sie direkt; Cloudflare verarbeitet dabei technisch bedingt IP-Adresse und Anfragedaten. Es werden keine Cookies gesetzt. Die Webseite selbst wird über GitHub Pages ausgeliefert.

Wer Cloudflare-Funktionen wie Bot Fight Mode, Web Analytics oder Zaraz aktiviert, muss vorher die Datenschutzerklärung in `index.html` prüfen, da diese Funktionen Cookies oder Skripte einbringen können.

Der XYZ-Kachelserver für Einbindungen (`tiles.openfiremap.org`, Betrieb im privaten Pipeline-Repository) ist ein eigener Cloudflare-Dienst und wird von der Karte dieser Seite nicht genutzt. Seine Betriebsstatistik (ohne Koordinaten, Pfade und IP-Adressen, mit täglich wechselnder pseudonymer Kennung, etwa drei Monate gespeichert) ist in der Datenschutzerklärung in `index.html` unter „Kachelserver für Einbindungen“ beschrieben. Wer die Statistik ändert, muss diesen Text mitprüfen.

## Lizenzen und Quellenhinweise

- OSM-Daten: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), verfügbar unter der [Open Database License (ODbL)](https://opendatacommons.org/licenses/odbl/). Die OSM-Daten stehen **nicht** unter CC BY-SA.
- Geofabrik-Extrakte: [Geofabrik Download Server](https://download.geofabrik.de/), auf Basis von OSM-Daten.
- Nominatim und Overpass: Dienste der OSM-Community; bitte die jeweiligen Nutzungsregeln beachten.
- Optionales Luftbild auf OpenFireMap (Tag und Nacht), nur interaktiv, ohne PNG/PDF-Export. Die Kartenmitte entscheidet über die Quelle. In Bayern gilt [© Datenquellen: Bayerische Vermessungsverwaltung](https://geodaten.bayern.de/opengeodata/), Europäische Union, enthält Copernicus Sentinel-2 Daten 2018, verarbeitet durch das Bundesamt für Kartographie und Geodäsie (BKG), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), Farben verändert. Weitere Anbieter stehen unten.
- Basiskarten können zusätzliche Quellen wie CARTO, Esri, OpenTopoMap oder amtliche regionale Dienste enthalten. Die ausgewählte Basiskarte wird zusätzlich zur OSM-Datenquelle attribuiert. Bei OpenTopoMap gilt CC BY-SA 3.0 für deren Kartendarstellung; diese Lizenz ist nicht die Lizenz der OSM-Daten.
- CARTO (Voyager, Druck, Nacht): seit 10.12.2026 Vektorkarten aus den von CARTO gehosteten Stilen (`basemaps.cartocdn.com`, Kacheln, Schriften und Symbole von `tiles.basemaps.cartocdn.com`), Rasterkacheln nur noch als Rückfall. Quellenangabe „© CARTO“ mit Link auf [carto.com/attribution](https://carto.com/attribution/). Wo eine CARTO-Vektorkarte zu sehen ist (Karte, PNG/PDF-Export, Positions-Kartenbild, Bild des Schlauchleitungsrechners), steht zusätzlich das offizielle CARTO-Logo mit Link auf carto.com; das ist eine Bedingung des CARTO Vector Grant. Die Logo-Datei `public/carto/CARTO-logo-positive.svg` stammt unverändert von [carto.com/brand](https://carto.com/brand/) und ist eine Marke von CARTO, sie fällt nicht unter die MIT-Lizenz dieses Projekts.
- Geländeschummerung der Grundkarte OpenFireMap (seit 10.12.2026, auch im Export) und Höhenprofil des Schlauchleitungsrechners: [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) im Terrarium-Format (`s3.amazonaws.com/elevation-tiles-prod/`). Die Quellen verlangen Namensnennung ([Liste](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)); für DACHLiLu sind das:
  - „Produced using Copernicus data and information funded by the European Union - EU-DEM layers.“
  - „© offene Daten Österreichs – Digitales Geländemodell (DGM) Österreich.“ (CC BY 3.0 AT)
  - „SRTM and GMTED2010 data courtesy of the U.S. Geological Survey.“ (gemeinfrei, Nennung erbeten)

  Karte und Export nennen die Kurzform „Relief: Mapzen Terrain Tiles (Copernicus EU-DEM, © offene Daten Österreichs DGM, USGS SRTM)“ (`ELEVATION_ATTRIBUTION` in `src/js/config.js`), den Volltext zeigt der Dialog „Info & Recht“.

### Hinweise auf der Karte und in Exporten

- Die interaktive Karte zeigt die OSM-Attribution mit einem Link auf die Copyright- und Lizenzseite von OpenStreetMap.
- PNG- und PDF-Karten enthalten direkt am Kartenbild die OSM-Attribution, den Hinweis auf die ODbL samt ausgeschriebener URL sowie die Attribution der gewählten Basiskarte (bei den OpenFireMap-Ebenen einschließlich der Höhendaten, bei CARTO-Vektorkarten mit CARTO-Logo).
- Ortsplan-PDFs und -PNGs führen die OSM-Attribution und den Datenstand der Grundkarte und Feuerwehrdaten auf dem Blatt.
- GPX-Dateien führen OpenStreetMap als Copyright-Inhaber in den Metadaten und verlinken die Lizenzseite. CSV-Dateien weisen Quelle und Lizenz in eigenen Spalten aus.
- Beim Weitergeben oder Veröffentlichen eines Exports müssen diese Quellenhinweise erhalten bleiben.

Das optionale Feuerwehr-Raster-Overlay ist eine abgeleitete Darstellung von OSM-Feuerwehrdaten. Sein ZIP-Archiv enthält `ATTRIBUTION.txt` mit OSM- und OpenFireMap-Quellenhinweisen sowie `selection.json` mit Metadaten zur Auswahl. Beim Einbinden der Kacheln müssen die Hinweise aus `ATTRIBUTION.txt` erhalten bleiben, da die transparenten PNG-Kacheln selbst keine Attributionsfläche haben.

Die Ortsplan-Grundkarte stammt aus vorbereiteten Protomaps-Kacheln. Ortsplan-Ausgaben nennen OpenStreetMap mit ODbL sowie „Karte: Protomaps · Daten: OpenFireMap.org“ direkt auf dem Blatt; diese Angaben müssen bei einer Weitergabe erhalten bleiben.

OpenFireMapV2 selbst ist als Software unter der [MIT-Lizenz](../LICENSE) veröffentlicht. Die Softwarelizenz ändert nichts an den Lizenzbedingungen der Kartendaten und Basiskarten.

## Regionale Luftbilder

Die Kartenmitte bestimmt den Dienst für den gesamten Ausschnitt. Bei einem Wechsel des Gebiets ändert sich auch der Quellenhinweis. Die Karte hellt die Bilder auf und reduziert die Farbsättigung. Das angezeigte Jahr bei Quellen mit Jahresangabe bezeichnet das Abrufjahr.

| Gebiet | Dienst | Quelle und Lizenz |
| --- | --- | --- |
| Baden-Württemberg | DOP20 | [LGL-BW](https://www.lgl-bw.de/), [dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0) |
| Berlin und Brandenburg | bebb_dop20c | © Geoportal Berlin, [dl-de/zero-2-0](https://www.govdata.de/dl-de/zero-2-0) und © GeoBasis-DE/LGB, [dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0) |
| Bremen | [dop10_2025_HB](https://geodienste.bremen.de/wms_dop_lb?SERVICE=WMS&REQUEST=GetCapabilities) | Landesamt GeoInformation Bremen, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Bremerhaven | [dop10_2025_BHV](https://geodienste.bremen.de/wms_dop_lb?SERVICE=WMS&REQUEST=GetCapabilities) | Landesamt GeoInformation Bremen, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Hamburg | [dop_zeitreihe_unbelaubt](https://geodienste.hamburg.de/wms_dop_zeitreihe_unbelaubt?SERVICE=WMS&REQUEST=GetCapabilities) (2026) | Freie und Hansestadt Hamburg, Landesbetrieb Geoinformation und Vermessung (LGV), [dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0) |
| Niedersachsen | [ni_dop20](https://opendata.lgln.niedersachsen.de/doorman/noauth/dop_wms?SERVICE=WMS&REQUEST=GetCapabilities) | LGLN (Abrufjahr), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Saarland | [sl_dop20_rgb](https://geoportal.saarland.de/freewms/truedop?SERVICE=WMS&REQUEST=GetCapabilities) | © GeoBasis DE/LVGL-SL (Abrufjahr), [dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0) |
| Sachsen-Anhalt | [lsa_lvermgeo_dop20_2](https://www.geodatenportal.sachsen-anhalt.de/wss/service/ST_LVermGeo_DOP_WMS_OpenData/guest?SERVICE=WMS&REQUEST=GetCapabilities) | © GeoBasis-DE / LVermGeo ST, [dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0) |
| Schleswig-Holstein | [sh_dop20_rgb](https://dienste.gdi-sh.de/WMS_SH_DOP20col_OpenGBD?SERVICE=WMS&REQUEST=GetCapabilities) | © GeoBasis-DE/LVermGeo SH/[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Mecklenburg-Vorpommern | mv_dop | © GeoBasis-DE/M-V, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Nordrhein-Westfalen | nw_dop_rgb | © Geobasis NRW, [dl-de/zero-2-0](https://www.govdata.de/dl-de/zero-2-0) |
| Rheinland-Pfalz | rp_dop20 | © GeoBasis-DE / [LVermGeoRP](https://lvermgeo.rlp.de/), [dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0) |
| Sachsen | sn_dop_020 | © GeoSN, [dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0) |
| Thüringen | th_dop | © GDI-Th, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Österreich | bmaporthofoto30cm | Datenquelle [basemap.at](https://basemap.at/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Schweiz | SWISSIMAGE | © swisstopo, [Nutzungsbedingungen der Bundesgeodaten-Infrastruktur](https://www.geo.admin.ch/en/general-terms-of-use-fsdi) |

### Gebietsgrenzen für die Auswahl

Die Datei `src/js/coverage/aerial.json` enthält Auszüge aus [geoBoundaries gbOpen](https://www.geoboundaries.org/). Die Ringe wurden mit Douglas-Peucker auf rund 90 Meter vereinfacht und als Breite und Länge auf fünf Nachkommastellen gerundet. An Grenzen kann die Zuordnung deshalb kleinräumig abweichen. Für die jeweiligen Auszüge gelten die folgenden Lizenzen.

- [DEU-ADM1-10402087](https://github.com/wmgeolab/geoBoundaries/tree/main/releaseData/gbOpen/DEU/ADM1), Bundesamt für Kartographie und Geodäsie, [dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0).
- [AUT-ADM0-79767133](https://github.com/wmgeolab/geoBoundaries/tree/main/releaseData/gbOpen/AUT/ADM0), Bundesamt für Eich- und Vermessungswesen, aus ADM4 abgeleitet. Auch der vereinfachte österreichische Umriss steht unter [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/).
- [CHE-ADM0-87024499](https://github.com/wmgeolab/geoBoundaries/tree/main/releaseData/gbOpen/CHE/ADM0), © Bundesamt für Landestopografie [swisstopo](https://www.swisstopo.admin.ch/).
