# TODO für weitere amtliche Luftbilder

Für jedes Gebiet die öffentliche Nutzung und den Quellenhinweis prüfen. Anschließend echte Bildkacheln in Web Mercator von openfiremap.org und localhost testen, einschließlich CORS, Zoomstufen, Gebietswechsel und Ausfall. Beim Einbau die Gebietsgrenzen, die CSP, beide Sprachfassungen der Datenschutzerklärung und die Tests ergänzen.

- [ ] Bremen
- [ ] Hamburg
- [ ] Hessen
- [ ] Niedersachsen
- [ ] Saarland
- [ ] Sachsen-Anhalt
- [ ] Schleswig-Holstein
- [ ] Liechtenstein
- [ ] Luxemburg

## Vorprüfung der neun Gebiete am 27.12.2026

Die Kontrollkästchen bleiben bis zum Einbau offen. Die Tests haben je Ort eine echte 256-Pixel-Kachel mit Zoom 17 und Origin `https://openfiremap.org` sowie eine zweite mit Zoom 19 und Origin `http://localhost:5173` abgerufen. Geprüft wurden HTTP-Antwort, Bildformat und CORS-Header. Der Test in der laufenden Karte steht noch aus.

Die Dienstadressen, Layer und Koordinaten stehen im [Prüfskript](../scripts/check-aerial-candidates.mjs). `node scripts/check-aerial-candidates.mjs HB` zeigt die beiden URLs an. Mit `--live` werden sie einzeln abgerufen. Das Kürzel durch den jeweiligen Tabelleneintrag ersetzen. Keine automatischen Serienabfragen.

### Für die nächste Einbindung

Diese fünf Dienste lieferten JPEG mit HTTP 200 und CORS für beide Ursprünge. Bei allen Quellen die Farbänderung nennen und Lizenz verlinken.

| Gebiet und Testort | Quelle und Umsetzung |
| --- | --- |
| HB · Bremen | [Landesamt GeoInformation Bremen](https://geodienste.bremen.de/wms_dop_lb?SERVICE=WMS&REQUEST=GetCapabilities), CC BY 4.0. RGB 2025 fest auswählen. Bremerhaven (BHV) mit eigenem Layer dop10_2025_BHV ebenfalls erfolgreich geprüft. Beide Layer anhand der Stadtgrenzen auswählen. |
| HH · Hamburg | [Freie und Hansestadt Hamburg, Landesbetrieb Geoinformation und Vermessung (LGV)](https://geodienste.hamburg.de/wms_dop_zeitreihe_unbelaubt?SERVICE=WMS&REQUEST=GetCapabilities), dl-de/by-2-0. Nur die geprüfte Zeitstufe TIME=2026 verwenden. Die [Zeitreihe](https://www.daten-hamburg.de/geographie_geologie_geobasisdaten/digitale_orthophotos/DOP-Zeitreihen_Beschreibung-FAQ.pdf) enthält 2023 gesondert lizenzierte Maxar-Bilder. |
| NI · Hannover | [LGLN](https://opendata.lgln.niedersachsen.de/doorman/noauth/dop_wms?SERVICE=WMS&REQUEST=GetCapabilities) mit Jahr des Datenbezugs in Klammern, CC BY 4.0. Grenzwechsel rund um Bremen prüfen. |
| SL · Saarbrücken | [© GeoBasis DE/LVGL-SL](https://www.shop.lvgl.saarland.de/index.php?id=18&option=com_content&view=article) mit Bereitstellungsjahr in Klammern, dl-de/by-2-0. RGB verwenden. |
| ST · Magdeburg | [LVermGeo Sachsen-Anhalt](https://lvermgeo.sachsen-anhalt.de/de/gdp-open-data.html), dl-de/by-2-0. Genauen Quellenvermerk vor Freigabe bestätigen. DOP20 statt DOP100 verwenden. |

### Noch zu klären

- **SH · Kiel**. Der freie [OpenGBD-Dienst](https://dienste.gdi-sh.de/WMS_SH_DOP20col_OpenGBD?SERVICE=WMS&REQUEST=GetCapabilities) liefert JPEG und erlaubt openfiremap.org bei Zoom 17 und 19. Bei localhost fehlt für beide Zoomstufen die CORS-Freigabe. Lokal Testkacheln simulieren und den produktiven Origin gesondert prüfen. Quellenvermerk „© GeoBasis-DE/LVermGeo SH/CC BY 4.0“.
- **LI · Vaduz**. Orthophoto 2022 funktionierte mit beiden Origins. Die [WMS-Lizenz](https://www.llv.li/serviceportal2/amtsstellen/amt-fuer-tiefbau-und-geoinformation/wmslizenzenatg.pdf) verlangt sichtbar „Plangrundlage: © Liechtensteinische Landesverwaltung“. Bei sehr hoher Nutzung sind Sperre oder Entgelt möglich. Wegen des Kostenvorbehalts vorerst zurückstellen. Keine Massenabfragen oder Weiterlizenzierung.
- **HE · Frankfurt am Main**. Zeitüberschreitungen bei WMS und WMTS. [HVBG](https://hvbg.hessen.de/) und den WMS mit he_dop20_rgb aus einem weiteren Netz erneut prüfen. CORS und Nutzung des konkreten Dienstes offen.
- **LU · Luxemburg-Stadt**. Zeitüberschreitungen bei WMS und WMTS einschließlich wmts3. Den aktuellen [ACT-Dienst](https://data.public.lu/en/datasets/bd-l-ortho-webservices-wms-et-wmts/) mit ortho_latest erneut prüfen. Kachelmatrix, CORS und Lizenz vor Einbau bestätigen.

Bei neuen Grenzen bei Bedarf auch das bisherige Nachbargebiet prüfen. Besonders wichtig sind die Enklaven Bremen und Bremerhaven sowie der Wechsel zwischen Hamburg und Niedersachsen. Für nicht verfügbare Gebiete bleibt die normale Karte ohne Esri-Unterlage erhalten.
