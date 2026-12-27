# TODO für weitere amtliche Luftbilder

Die Quellen und Lizenzen der eingebundenen Gebiete stehen in den [Datenquellen](../docs/DATENQUELLEN.md). Ein Häkchen bedeutet, dass der Dienst im Kartenclient eingebunden ist.

- [x] Bremen
- [x] Hamburg
- [ ] Hessen
- [x] Niedersachsen
- [x] Saarland
- [x] Sachsen-Anhalt
- [x] Schleswig-Holstein
- [ ] Liechtenstein
- [ ] Luxemburg

## Vorprüfung der neun Gebiete am 27.12.2026

Die Tests haben je Ort eine echte 256-Pixel-Kachel mit Zoom 17 und Origin `https://openfiremap.org` sowie eine zweite mit Zoom 19 und Origin `http://localhost:5173` abgerufen. Geprüft wurden HTTP-Antwort, Bildformat und CORS-Header.

Die Dienstadressen, Layer und Koordinaten stehen im [Prüfskript](../scripts/check-aerial-candidates.mjs). `node scripts/check-aerial-candidates.mjs HB` zeigt die beiden URLs an. Mit `--live` werden sie einzeln abgerufen. Das Kürzel durch den jeweiligen Tabelleneintrag ersetzen. Keine automatischen Serienabfragen.

### Besonderheiten der eingebundenen Dienste

- **Bremen und Bremerhaven** haben eigene Bildschichten. Die zwei nördlichen Teilpolygone des Bundeslandes wurden für die Auswahl der Bildschicht Bremerhaven (BHV) zugeordnet. Bei Aktualisierungen beide Städte und den Wechsel nach Niedersachsen prüfen.
- **Hamburg** nutzt ausdrücklich TIME=2026. Die [Zeitreihe](https://www.daten-hamburg.de/geographie_geologie_geobasisdaten/digitale_orthophotos/DOP-Zeitreihen_Beschreibung-FAQ.pdf) enthält 2023 gesondert lizenzierte Maxar-Bilder. Vor einem Wechsel das Aufnahmejahr und die Lizenz prüfen.
- **Schleswig-Holstein** erlaubt openfiremap.org in beiden Zoomstufen. Für localhost fehlt der CORS-Header. Der automatisierte Browser-Test verwendet simulierte Kacheln. Nach dem Deployment Kiel mit echten Bildern prüfen.

### Zurückgestellt

- **LI · Vaduz**. Orthophoto 2022 funktionierte mit beiden Origins. Die [WMS-Lizenz](https://www.llv.li/serviceportal2/amtsstellen/amt-fuer-tiefbau-und-geoinformation/wmslizenzenatg.pdf) verlangt sichtbar „Plangrundlage: © Liechtensteinische Landesverwaltung“. Bei sehr hoher Nutzung sind Sperre oder Entgelt möglich. Wegen des Kostenvorbehalts vorerst zurückstellen. Keine Massenabfragen oder Weiterlizenzierung.
- **HE · Frankfurt am Main**. Beim erneuten WMS-Test für he_dop20_rgb kam einmal eine JPEG-Antwort mit HTTP 200. Weitere Abrufe für beide Origins scheiterten auch mit 25 Sekunden Wartezeit. Zuverlässigkeit, CORS und Nutzungsbedingungen des [HVBG](https://hvbg.hessen.de/) vor einer Einbindung erneut prüfen.
- **LU · Luxemburg-Stadt**. Erneute Zeitüberschreitungen mit ortho_latest bei Zoom 17 und 19. Den [ACT-Dienst](https://data.public.lu/en/datasets/bd-l-ortho-webservices-wms-et-wmts/) aus einem weiteren Netz testen und Kachelmatrix, CORS und Lizenz prüfen.
