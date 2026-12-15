---
title: Export
description: Hydrantenplan als PNG oder PDF, Hydranten als GPX oder CSV exportieren – Ausschnitt, Detailgrad, Farbe oder Schwarz-Weiß, Plan oder nur Karte, Grenzen.
eyebrow: Export
lead: Aus jedem Kartenausschnitt wird mit wenigen Klicks ein Hydrantenplan zum Ausdrucken oder eine Punktliste für Navi und Tabelle.
order: 5
---

## Welches Format wofür? {#formate}

| Format | Ergebnis | Gut für |
|---|---|---|
| **PNG** | Bild des Ausschnitts mit Titel, Maßstab, Datum und Quellenangabe, wahlweise nur die Karte | Aushang, E-Mail, Präsentation, eigene Unterlagen |
| **PDF** | derselbe Plan als PDF | Drucken, Ablage |
| **GPX** | Hydranten und andere Objekte als Wegpunkte | Navigationsgeräte, Einsatz- und Wander-Apps |
| **CSV** | Tabelle mit allen Angaben je Objekt | Tabellenprogramme, Auswertungen, Abgleich mit eigenen Listen |

Der Export gibt es nur am Computer. Für einen gestalteten Plan mit Gitter, Straßenverzeichnis und festem Maßstab nimm den [Ortsplan](../town-plan/).

## Schritt für Schritt {#ablauf}

:::figure export frame=plain spots=format,select,view,png,gpx
Das Export-Menü.
:::

:::steps
1. **Export-Menü öffnen:** der Knopf mit dem Pfeil nach unten, oben links neben Kartenebenen. Das Menü heißt **Export & Werkzeuge**.
2. **Format-Vorlage wählen (1):** **Frei** für einen beliebigen Ausschnitt, **DIN quer** oder **DIN hoch** für das Seitenverhältnis eines DIN-Blatts.
3. **Ausschnitt festlegen:** mit **Ausschnitt auf Karte wählen (2)** ziehst du ein Rechteck auf der Karte. **Sichtbaren Ausschnitt übernehmen (3)** nimmt den aktuellen Ausschnitt (bei DIN im passenden Seitenverhältnis). Wählst du nichts, exportiert OpenFireMap den sichtbaren Ausschnitt.
4. **Format anklicken:** Hydrantenplan als **PNG (4)** oder **PDF**, Hydranten als **GPX (5)** oder **CSV**. Bei PNG und PDF öffnet sich der Dialog **Plan erstellen** mit den folgenden Einstellungen, bei GPX und CSV nur der Titel.
5. **Detailgrad wählen:** Zoomstufe 15 bis 18. Je höher, desto mehr Details und desto größer die Datei. Unter den Knöpfen steht, bis zu welcher Fläche die gewählte Stufe reicht: Zoom 18 reicht bis etwa 3 × 3 km. Kann der Browser so große Bilder nicht anlegen, sind es etwa 1,5 × 1,5 km; die Angabe unter den Knöpfen gilt immer für deinen Browser. Ist der Ausschnitt größer, nimmt der Export automatisch die nächstkleinere Stufe und sagt das vorher an.
6. **Grundkarte wählen:** **Farbe** zeichnet die Karte in ihren normalen Farben, **S/W** in kräftigen Grautönen für Schwarz-Weiß-Drucker (siehe [unten](#farbe)).
7. **Gestaltung wählen:** **Plan** liefert den fertigen Plan mit Rahmen, Kopf und Fußzeile, **Nur Karte** nur den Kartenausschnitt (siehe [unten](#nur-karte)).
8. **Titel prüfen:** OpenFireMap schlägt einen Titel mit dem Ortsnamen vor. Ändere ihn bei Bedarf und klicke auf **Erstellen**. Bei **Nur Karte** bestimmt der Titel nur den Dateinamen.
:::

:::figure title frame=plain
Der Dialog „Plan erstellen“: Titel, Detailgrad, Grundkarte und Gestaltung.
:::

Unter **Werkzeuge** im selben Menü startest du die [Schlauchleitungsplanung](../relay/). Sie ist kein Export, sondern ein eigenes Werkzeug.

Während der Plan entsteht, zeigt ein Fortschrittsfenster, was gerade passiert. **Vorgang abbrechen** stoppt den Export jederzeit.

## Was auf dem Plan steht {#plan}

PNG und PDF enthalten den gewählten Ausschnitt mit der Grundkarte, alle Feuerwehr-Objekte und die Gemeindegrenzen. Wie viel drumherum steht, entscheidet die **Gestaltung**:

| | **Plan** | **Nur Karte** |
|---|---|---|
| Rahmen, Kopf mit Titel, Fußzeile | ja | nein |
| Maßstab | unten rechts in der Karte | unten links im Bild |
| Datum und Detailgrad | im Kopf | nur im Dateinamen |
| Quellenangabe | im Kopf unter dem Titel | klein unten rechts im Bild |
| PDF-Seite | immer A4 | DIN quer/hoch: A4 randlos; Frei: so groß wie das Bild |
| Gut für | Aushang, Ablage, Weitergabe | eigene Unterlagen, Einsatzpläne, Präsentationen |

Der Dateiname enthält Datum, Uhrzeit, Detailgrad und Titel, zum Beispiel `2026-11-19_14-30_Z18_Nürnberg.png`.

**Welche Grundkarte im Export landet:** Der Export nimmt die Hintergrundkarte, die gerade eingestellt ist. Bei **OpenFireMap** und **OpenFireMap · Nacht** zeichnet er die [OpenFireMap-Karte](../basemap/) immer im hellen Stil, weil er sich besser drucken lässt, und mit kräftigeren, dunkel umrandeten Gebäuden als am Bildschirm. Außerhalb ihres Gebiets und wenn der Browser sie nicht zeichnen kann (etwa ohne WebGL), nimmt er Voyager und sagt das nach dem Download an. Die Rasterkarten Voyager, Druck (Hell) und die beiden OSM-Stile druckt er etwas kräftiger als am Bildschirm, damit Straßen und Gebäude auf Papier nicht verblassen.

## Farbe oder Schwarz-Weiß {#farbe}

Unter **Grundkarte** wählst du, wie die Karte unter den Symbolen aussieht:

- **Farbe:** die Grundkarte in ihren normalen Farben. Richtig für Farbdrucker und alles, was am Bildschirm angesehen wird.
- **S/W:** die Grundkarte in kräftigen Grautönen mit hohem Kontrast, gedacht für Laserdrucker und Kopierer. Gebäude, Straßenränder und Gewässer bleiben unterscheidbar, statt in hellem Grau zu verschwimmen.

Feuerwehr-Symbole und Gemeindegrenzen bleiben in beiden Fällen farbig. Druckt ein Schwarz-Weiß-Drucker sie grau, erkennst du Hydranten, Löschwasserstellen und Defibrillatoren weiter an Form und Buchstaben. Luftbilder (Satellit, Bayern Luftbild) werden bei **S/W** nur in Graustufen umgewandelt, ohne stärkeren Kontrast. **Nacht (Dunkel)** wird dabei umgekehrt, damit kein schwarzes Blatt herauskommt.

Die Einstellung gilt nur für PNG und PDF und wird nicht gespeichert. Beim nächsten Öffnen der Seite steht sie wieder auf **Farbe**.

## Nur die Karte {#nur-karte}

Mit **Gestaltung: Nur Karte** bekommst du nur den Kartenausschnitt, ohne Rahmen, Kopf und Fußzeile, etwa um ihn in eigene Unterlagen oder einen Einsatzplan einzubauen. Der Maßstab steht unten links. Unten rechts steht klein die Quellenangabe mit OpenFireMap, OpenStreetMap und der Grundkarte. Sie muss sichtbar bleiben.

Bei **DIN quer** und **DIN hoch** füllt die Karte im PDF die ganze A4-Seite. Maßstab und Quellenangabe halten dabei Abstand zum Blattrand, damit der Drucker sie nicht abschneidet. Bei **Frei** ist die PDF-Seite so groß wie das Bild. Auch diese Einstellung wird nicht gespeichert, beim nächsten Öffnen steht sie wieder auf **Plan**.

Einen gestalteten Ortsplan mit Gitter und Straßenverzeichnis ergibt das nicht. Dafür gibt es den [Ortsplan](../town-plan/).

:::tip Gut lesbare Pläne
In Deutschland, Österreich, der Schweiz, Liechtenstein und Luxemburg ist **OpenFireMap** meist die beste Wahl: Straßen, Hausnummern und Gewässer sind kräftig, und nichts in der Karte ist rot. Anderswo eignet sich **Druck (Hell)**, dort heben sich die Symbole am besten ab. **Topographisch** geht bis Detailgrad 17. Druckst du schwarz-weiß, stelle zusätzlich **S/W** ein.
:::

## GPX und CSV {#gpx-csv}

**GPX** enthält jedes Objekt als Wegpunkt mit Namen und einer Beschreibung der wichtigsten Angaben. Die Datei lässt sich in Navigationsgeräte, Einsatz-Apps oder Programme wie OsmAnd und Garmin BaseCamp laden.

**CSV** ist eine Tabelle mit Semikolon als Trennzeichen. Jede Zeile ist ein Objekt mit Typ, Subtyp, Name, Kennung, Koordinaten, Durchmesser, Druck, Durchfluss, Adresse, Betreiber, OSM-ID, Link zu OpenStreetMap, Datenquelle und Lizenz. Excel, LibreOffice und Numbers öffnen sie direkt.

Im Gebiet einer Feuerwehr mit Objektfotos lassen sich GPX und CSV auf Objekte ohne Foto beschränken, als Liste zum Fotografieren: siehe [Fehlende Fotos finden](../object-photos/#fehlende-fotos-export).

## Grenzen {#grenzen}

- **Höchstens 10 × 10 Kilometer.** Größere Flächen würden den Browser überfordern. Ziehst du ein größeres Rechteck, begrenzt OpenFireMap es und sagt Bescheid.
- **Unter Zoomstufe 15** zeigt die Karte noch keine Hydranten. Der Export lädt die Daten dann selbst nach, das dauert etwas länger.
- **Nur am Computer.** Auf Geräten mit Touchscreen (Smartphone, Tablet) und in Browserfenstern schmaler als 1370 Pixel zeigt OpenFireMap die [Handy-Ansicht](../phone/), dort fehlt das Export-Menü.
- Enthält der Ausschnitt keine Objekte, erscheint die Meldung „Keine Objekte im gewählten Bereich!“.

:::note Quellenangabe
Die Daten stehen unter der Open Database License. Wenn du einen Plan weitergibst oder aushängst, muss „© OpenStreetMap-Mitwirkende“ sichtbar bleiben. Schneide die Quellenangabe deshalb nicht ab, auch nicht den kleinen Kasten unten rechts bei **Nur Karte**.
:::
