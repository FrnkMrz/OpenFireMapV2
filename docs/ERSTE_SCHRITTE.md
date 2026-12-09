# Erste Schritte

## Karte öffnen

Öffne [openfiremap.org](https://openfiremap.org). Die Karte kann ohne Konto genutzt werden und funktioniert weltweit, sofern eine Internetverbindung besteht.

Zoome in einen Bereich hinein, um feuerwehrrelevante Objekte zu laden. Bei ausreichender Zoomstufe werden unter anderem Feuerwachen, Hydranten, Löschwasserstellen und Defibrillatoren angezeigt. Die Darstellung und die verfügbaren Tags hängen von den Daten in OpenStreetMap ab.

## Suche verwenden

1. Gib einen Ortsnamen, eine Adresse oder einen bekannten Ort in das Suchfeld ein.
2. Starte die Suche mit Enter oder dem Suchsymbol.
3. Wähle das passende Ergebnis aus; die Karte springt zum gefundenen Bereich.

Die Suche verwendet Nominatim. Bitte vermeide viele automatisierte Suchanfragen und beachte die [Nutzungsregeln von Nominatim](https://operations.osmfoundation.org/policies/nominatim/).

## Hydranten und Wasserstellen anzeigen

Zoome in einen Bereich hinein und aktiviere die gewünschten Objektarten über die Kartensteuerung. Ein Klick auf ein Objekt öffnet die verfügbaren Details aus OSM. Je nach Eintrag können beispielsweise Typ, Durchmesser, Fördermenge, Adresse oder Hinweise angezeigt werden.

Eine bebilderte Übersicht der verwendeten Hydranten-, Löschwasser-, Wachen- und AED-Symbole findest du unter [Kartenzeichen](https://openfiremap.org/symbols/). Die Seite erklärt auch, welche OSM-Tags die jeweilige Darstellung bestimmen.

Die Karte lädt nur für den aktuellen Ausschnitt relevante Daten. In DACHLiLu und in 40 weiteren europäischen Ländern werden bevorzugt PMTiles-Kacheln verwendet (die Länder-Dateien werden täglich aktualisiert, der Datenstand steht im Datenstand-Popover). Außerhalb dieser Gebiete und bei Pipeline-Problemen kommt Overpass zum Einsatz.

### Objektfotos und Modus „Fehlende Fotos“

Im Ebenen-Menü lassen sich optionale **Objektfotos** aus offenen Feuerwehr-Verzeichnissen einschalten (Standard aus). Ist die Option aktiv, erscheint zusätzlich der Schalter **„Fehlende Fotos zeigen“**, der Hydranten, Ansaugpunkte, Zisternen, Defibrillatoren und Wachen ohne Foto gezielt hervorhebt – praktisch für Begehungen und die Datenpflege.

## Schlauchleitung berechnen

Im Detail-Tooltip jedes Hydranten und jeder Löschwasserstelle findest du den Knopf **„Schlauchleitung von hier“**:

1. Starte die Planung am gewünschten Hydranten oder an einer Saugstelle und wähle das Ziel auf der Karte.
2. OpenFireMap berechnet Strecke, Höhenprofil, benötigte B-Schläuche und Verstärkerpumpen (inklusive Vergleich Einfach-B / Doppel-B).
3. Über die Aktionen im Panel kannst du das Ergebnis direkt als **PNG teilen** (z. B. über den Teilen-Dialog am Smartphone), als **DIN-A4-PDF** exportieren oder in die Vollbildansicht unter [openfiremap.org/relay](https://openfiremap.org/relay/) wechseln.

Die Berechnung ist eine **Rechenhilfe mit Annahmen** für Übung und Einsatzvorbereitung und ersetzt kein Einsatzleitsystem und keine Ortskenntnis. Eine ausführliche mehrsprachige Anleitung zu allen Funktionen findest du außerdem direkt unter [openfiremap.org/help](https://openfiremap.org/help/).

## Export verwenden

Über das Export-Menü können sichtbare Kartendaten oder Kartenausschnitte exportiert werden:

- **PNG** für ein Bild des Kartenausschnitts
- **PDF** für einen druckbaren Plan
- **GPX** für sichtbare Punkte in GPS-Anwendungen
- **CSV** für weitere Auswertung, zum Beispiel in Tabellenprogrammen
- **Feuerwehr-Overlay als ZIP** für abgedeckte Gebiete in Deutschland, Österreich, der Schweiz, Luxemburg und Liechtenstein: transparente Rasterkacheln für die Einbindung in andere Kartenprogramme. Die verfügbare Zoomstufe wird vor dem Download gewählt.

Vor einem großen Export sollte der Ausschnitt sinnvoll eingegrenzt werden. Die Anwendung begrenzt große Bereiche, um Browser-Abstürze und unnötig große Dateien zu vermeiden.

### Druckfertigen Ortsplan erstellen

Unter [Ortsplan erstellen](https://openfiremap.org/ortsplan/) kannst du für unterstützte Gebiete in Deutschland einen druckfertigen Plan gestalten. Wähle Ausschnitt, Papierformat und Maßstab, bestimme die Inhalte und passe die Blattaufteilung an. Möglich sind PDF und PNG; bei langen Straßenverzeichnissen kann der Plan mehrere Seiten umfassen. Der Ortsplan läuft derzeit in einem Browser am Computer oder Tablet, nicht auf dem Smartphone. Er verwendet vorbereitete Kartendaten und ist kein amtlicher oder einsatzverbindlicher Feuerwehrplan.

Der Ortsplan ist eine eigenständige Seite und hat absichtlich keinen Menüeintrag in der Hauptkarte. Die Detailseite zum fertigen Blatt kann bei Bedarf über `/ortsplan/blatt/` geöffnet werden. Beide Seiten sind derzeit auf Deutschland begrenzt; wenn das gewählte Gebiet nicht in den veröffentlichten Daten liegt, wird eine Meldung angezeigt.

Wenn der Deutschland-Pilot aktiviert ist, gibt es **Feuerwehr-Overlay als
ZIP**. Wähle eine Fläche oder übernimm den sichtbaren Ausschnitt. Die
gewählte Zoomstufe ist die höchste Stufe im ZIP. Es enthält transparente
PNG-Kacheln als `z/x/y.png`, `ATTRIBUTION.txt` mit den Quellenhinweisen und
`selection.json` mit Ausschnitt und Zoomstufen.
Die vorhandenen Kacheln werden als Ganzes exportiert. An den Rändern kann eine
Kachel daher über das Rechteck hinausragen. Für größere Flächen wähle eine
niedrigere Zoomstufe oder exportiere mehrere kleinere Ausschnitte.

Unter [OpenFireMap-Overlay](https://openfiremap.org/overlay/) findest du zusätzlich eine interaktive Raster- und Vektordemo, den Download des DACHLiLu-Archivs und Beispiele zur Einbindung in Leaflet oder MapLibre. Das Rasterarchiv umfasst Deutschland, Österreich, die Schweiz, Luxemburg und Liechtenstein in den Zoomstufen 12–18; die Rasterdatei fasst die sichtbaren Feuerwehrinhalte zusammen und bietet keine einzelnen Ebenenschalter. Für fremde Websites kann eine eigene CORS-Freigabe nötig sein.

## Mobile Nutzung

Die Oberfläche ist für Smartphones und Tablets angepasst. Verschiebe die Karte mit einem Finger und zoome mit zwei Fingern. Suche, Layer, Standortbestimmung und Export sind auch mobil verfügbar.

Die Anwendung kann als PWA zum Startbildschirm hinzugefügt werden. Das bedeutet nicht, dass Live-Kartendaten vollständig offline verfügbar sind: Für neue Ausschnitte, Suche und aktuelle Daten ist weiterhin eine Internetverbindung nötig. Bereits geladene Daten können abhängig von der Cache-Einstellung lokal vorgehalten werden.

## Bedienung per Tastatur und Screenreader

OpenFireMap ist für die Bedienung ohne Maus ausgelegt und wird gegen WCAG 2.2 (A/AA) geprüft. Ein Test mit einem echten Screenreader am Gerät steht noch aus; Rückmeldungen dazu sind willkommen.

- **Zur Karte springen**: Der erste Tab-Stopp ist der Link „Zur Karte springen“. Er setzt den Fokus auf die Karte, ohne den Link zur aktuellen Ansicht (Permalink) zu ändern.
- **Karte**: Mit Fokus auf der Karte verschieben die Pfeiltasten den Ausschnitt, <kbd>+</kbd> und <kbd>−</kbd> zoomen. Die Seite selbst lässt sich im Browser vergrößern.
- **Marker**: Ab Zoomstufe 17 sind Symbole per <kbd>Tab</kbd> erreichbar und haben einen Namen (Typ und Name bzw. Nummer). <kbd>Enter</kbd> oder <kbd>Leertaste</kbd> öffnet die Details, <kbd>Escape</kbd> schließt sie.
- **Menüs und Dialoge**: Beim Öffnen springt der Fokus hinein, <kbd>Tab</kbd> bleibt im Dialog, <kbd>Escape</kbd> schließt ihn und der Fokus kehrt zum Auslöser zurück.
- **Export ohne Maus**: Im Export-Menü übernimmt „Sichtbaren Ausschnitt übernehmen“ den aktuellen Kartenausschnitt als Auswahl. <kbd>Escape</kbd> bricht den Auswahlmodus ab. Das Ziehen eines Rechtecks mit der Maus bleibt möglich.
- **Bewegung**: Ist im Betriebssystem „Bewegung reduzieren“ eingestellt, gibt es keine Animationen und die Karte springt statt zu fliegen.
- **Sprachen**: Beschriftungen für Screenreader sind in allen unterstützten Sprachen vorhanden. Die Rechtstexte stehen bewusst auf Deutsch verbindlich.

## Pipeline-Statusseite

Unter [openfiremap.org/status](https://openfiremap.org/status/) (Deutsch und Englisch) zeigt eine Statusseite je Land, wann der OSM-Datenstand war, wann die Karte hochgeladen wurde und wie viele Hydranten, Feuerwachen und Defibrillatoren es je Einwohner gibt. Der Link steht auch im Dialog „Info & Recht“ und im Popover „Datenstand & Herkunft“ der Karte.

## Cache

Der lokale IndexedDB-Cache kann in der Anwendung deaktiviert oder mit einer Dauer von 1 Stunde, 1 Tag, 3 Tagen, 7 Tagen oder 30 Tagen konfiguriert werden. Ein Cache verbessert die Wiederholung bereits geladener Ausschnitte, ersetzt aber keine Aktualisierung aus OpenStreetMap.
