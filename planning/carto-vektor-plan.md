# CARTO-Vektorkarten: Arbeitsplan

## Ziel und Rahmen

CARTO Voyager, Positron und Dark Matter zunächst als zusätzliche Vektorebenen anbieten. Die bestehenden Rasterebenen bleiben in Schritt 1 erhalten. Erst nach fachlicher und technischer Abnahme erfolgt in Schritt 2 die Ablösung der Rasterebenen. Die bestehende eigene Feuerwehr-Grundkarte und ihre Funktion bleiben erhalten.

CARTO bestätigt per E-Mail: Die vorhandenen Schlüssel funktionieren für Vektorkarten, wenn der Schlüssel in der Style-URL steht. Raster und Vektor teilen sich das monatliche Kontingent. Für den angebotenen Vector Grant verlangt CARTO die Umstellung auf Vektorkarten und ein auf carto.com verlinktes CARTO-Logo neben der üblichen Quellenangabe. CARTO erhöht das Limit nach Benachrichtigung, sobald Vektorkarte und Logo live sind. Ob der Grant bei CARTO als Backup gilt und welche Bedingungen für Exporte gelten, ist mit CARTO zu klären.

Referenzen: [CARTO Basemaps und Style-URLs](https://carto.com/basemaps/) und [MapLibre GL Leaflet](https://github.com/maplibre/maplibre-gl-leaflet). CARTO empfiehlt die eigenen gehosteten Style-URLs, da sich referenzierte Ressourcen ändern können.

## Bestand zu Beginn prüfen

Den aktuellen Arbeitsstand und die geltenden AGENTS.md-Anweisungen lesen; andere Änderungen erhalten. Nach `carto`, `voyager`, `positron`, `dark` und den Raster-URLs suchen. Der bei Erstellung dieses Plans vorliegende Stand verwendet CARTO hier:

- `src/js/config.js`: Schlüssel, drei Rasterebenen sowie Voyager als Unterlage und Exportebene von `ofm`.
- `src/js/map.js` und `src/js/basemap-ofm.js`: Ebenenwechsel, vorhandene MapLibre-Integration, Voyager-Unterlage außerhalb der Abdeckung und Rückfälle.
- `src/js/export.js` und `src/js/print-tone.js`: PNG/PDF-Hintergrund und Druckaufbereitung; der `ofm`-Export verwendet derzeit Voyager.
- `src/js/overlay-page.js` und `overlay/index.html`: Voyager-Hintergrund und eigene CSP der Overlay-Seite.
- `index.html`, `datenschutz/index.html`, Hilfe und Übersetzungen: Auswahl, Quellenangaben, CSP und Beschreibung des Datenflusses.
- `tests/helpers/fixtures.mjs` und bestehende Unit- und E2E-Tests: CARTO-Netzwerkattrappen, Ebenenauswahl und Export.

Der Ortsplan verwendet laut Projektdokumentation eine eigene Protomaps-Grundkarte; auf indirekte CARTO-Nutzung prüfen. Der aktuelle Code ist maßgeblich, falls sich seit Erstellung des Plans etwas geändert hat.

## Schritt 1: Zusätzliche Vektoroptionen

1. Für Voyager, Positron und Dark Matter die offiziellen CARTO-Vektor-Style-URLs konfigurieren. Den vorhandenen Produktions- beziehungsweise Entwicklungsschlüssel verwenden; Style-URL mit Schlüssel laden. Neue, eindeutige Ebenenkennungen vergeben, damit Raster und Vektor parallel wählbar und über Permalinks unterscheidbar sind.
2. Die bestehende MapLibre-Leaflet-Anbindung möglichst wiederverwenden. Ebenenwechsel und asynchrones Laden so behandeln, dass schnelle Wechsel keine veralteten Ebenen, Listener oder WebGL-Kontexte hinterlassen. Zoom, Marker, Grenzen und mobile Bedienung berücksichtigen.
3. Für sichtbare CARTO-Vektorkarten das CARTO-Logo mit Link auf `https://carto.com/` neben der üblichen Quellenangabe darstellen. Darstellung, Zugänglichkeit und Platz auf Mobilgeräten prüfen. Die Nutzung eines geeigneten offiziellen Logos und seine Einbindung klären.
4. PNG- und PDF-Export für die neuen Ebenen ergänzen. Die gesamte gewählte Exportfläche in der vorgesehenen Zoomstufe rendern, auf erforderliche Ressourcen warten und Marker, Grenzen und Quellenangaben korrekt darüberlegen. Abbruch, Fehler, Größenlimit, Druckaufbereitung und Speicherverbrauch beachten. Ein Screenshot des sichtbaren Ausschnitts genügt für eine abweichende Exportfläche nicht. Falls der vollständige Export wesentlich aufwendiger ist, den offenen Stand dokumentieren und nicht als fertig ausgeben.
5. Styles auf die tatsächlich genutzten Hosts für Kacheln, Schriften und Symbole prüfen. CSP und Datenschutzerklärung bei verändertem Datenfluss passend aktualisieren. Die Quellenangaben im Export berücksichtigen; eine mögliche Logo-Pflicht für den Export ist bei CARTO noch zu klären.
6. Die bestehende Fehlerbehandlung an Vektorebenen anbinden. Einzelne fehlgeschlagene Anfragen dürfen keine dauerhafte Warnung auslösen; Ursachen wie ein ausgeschöpftes Kontingent nicht ohne Nachweis behaupten.

In Schritt 1 bestehende Rasterebenen, Standardverhalten und bestehende Permalinks erhalten. Voyager-Unterlage der eigenen Karte, Overlay-Seite und bisherige Exportwege bleiben bis Schritt 2 bestehen. Ein neuer Anbieter oder automatischer Anbieterwechsel gehört nicht zu diesem Auftrag.

## Prüfung und Abnahme von Schritt 1

- Playwright-Fixture so erweitern, dass sämtliche CARTO-Anfragen abgefangen werden, einschließlich Style-JSON, Vektorkacheln, Schriften und Symbolen. Antworten müssen für den jeweiligen Ressourcentyp geeignet sein. Reguläre Tests dürfen keine echten CARTO-Anfragen auslösen.
- Automatisiert Ebenenwechsel, schnelle Wechsel, Permalinks, Logo und Quellenangabe, Ladefehler und Export überprüfen. PNG und PDF mit allen drei Vektorstyles sowie mit einer vom sichtbaren Ausschnitt abweichenden Exportfläche prüfen.
- Im Browser auf Desktop und Mobilgeräten die drei Vektor- und Rastervarianten vergleichen: Lesbarkeit, Symbole, Darstellung bei verschiedenen Zoomstufen, Bedienung und Logo. PNG und PDF öffnen und Fläche, Hintergrund, Marker und Quellenangabe kontrollieren.
- Einen kleinen gezielten Live-Test mit Entwicklungsschlüssel durchführen und im Netzwerk Style und Vektordaten prüfen; die laufenden Tests bleiben gestubbt. `npm run test:ci`, relevante Playwright-Tests, `npm run lint`, `npm run i18n:check` und `npm run build` ausführen.
- Ergebnis, verbleibende Einschränkungen und Testergebnisse berichten. Schritt 2 erst nach gesonderter Entscheidung beginnen.

## Schritt 2: Raster ablösen

Nach Abnahme von Schritt 1 die drei bisherigen CARTO-Ebenen auf Vektor umstellen und die alten Kennungen `voyager`, `positron` und `dark` für vorhandene Permalinks erhalten. Übergang für die in Schritt 1 eingeführten Kennungen berücksichtigen.

Voyager als Unterlage der eigenen Karte, die Overlay-Seite und alle Exportwege ebenfalls umstellen. Unterlage innerhalb und außerhalb der eigenen Abdeckung, Quellenangaben, Logo, Ladefehler, Export sowie das Verhalten beim Ebenenwechsel prüfen. Überflüssige Rasterkonfiguration erst entfernen, wenn keine aktiven Aufrufer mehr davon abhängen. Tests, CSP, Datenschutzerklärung und Hilfe anhand des tatsächlichen Verhaltens aktualisieren und die relevanten Prüfungen wiederholen.

Nach Veröffentlichung kann Frank CARTO informieren und um die angekündigte Erhöhung bitten. Die Zusage nicht als bereits aktiviert darstellen.
