---
title: Objektfotos (Beta)
description: Objektfotos in OpenFireMap: Fotos von Hydranten, Ansaugpunkten, Defibrillatoren und Feuerwachen, die eine Feuerwehr veröffentlicht. Noch im Test, bisher nur in Rollhofen.
eyebrow: Beta
lead: Ein Foto zeigt, wo der Hydrant steht, auch wenn Schnee, Laub oder ein parkendes Auto ihn verdecken. Die Funktion ist neu, noch fehlerhaft und nicht fertig.
order: 12
languages: de, en
---

:::warn Noch im Test
Objektfotos sind eine Beta-Funktion. Sie ist noch ziemlich fehlerhaft und nicht fertig. Fotos gibt es bisher **nur in Rollhofen** (Neunkirchen am Sand, Landkreis Nürnberger Land), aufgenommen von der Freiwilligen Feuerwehr Rollhofen. Überall sonst zeigt die Karte keine Fotos, auch wenn der Schalter an ist.
:::

## Was du siehst {#was}

Ist der Schalter an, zeigen Hydranten, Ansaugpunkte, Defibrillatoren und Feuerwachen in ihrem Infofenster den Knopf **„Fotos in der Nähe“**, wenn es dort Fotos gibt. Ein Klick oder Tipp darauf öffnet die Fotos mit Aufnahmedatum und Feuerwehr. In der Großansicht zeigt ein blauer Pfeil auf der Karte, wo das Foto aufgenommen wurde und in welche Richtung die Kamera zeigte.

## Einschalten {#einschalten}

:::steps
1. Das Menü der Kartenebenen öffnen.
2. Ganz unten **„Objektfotos“** antippen. Das gelbe **BETA** daneben führt hierher.
3. Bis Zoomstufe 18 an ein Objekt heranzoomen und das Symbol antippen oder mit der Maus darauf zeigen.
4. Im Infofenster **„Fotos in der Nähe“** wählen. Mit der Tastatur: Symbol mit Tab ansteuern, dann Taste F.
:::

Der Schalter ist ab Werk aus. Die Einstellung merkt sich der Browser.

## Wie die Fotos entstehen {#ablauf}

- Eine Feuerwehr fotografiert ihre Hydranten und Wachen vor Ort, meist mit dem Handy.
- Auf einer eigenen Bearbeiten-Seite schwärzt sie Hausnummern, Kennzeichen, Namen und Personen. Die Seite entfernt Kameradaten und Uhrzeit, behalten werden nur Position, Blickrichtung und Datum.
- Eine zweite Person der Feuerwehr prüft jedes Foto und gibt es frei. Erst dann wird es veröffentlicht, im eigenen Fotoverzeichnis der Feuerwehr auf GitHub Pages.
- Die Zuordnung läuft **nur über die GPS-Position**, nicht über OpenStreetMap. Gezeigt werden Fotos derselben Art im Umkreis von 30 m (Feuerwachen 60 m). Je Objekt gibt es höchstens 3 Fotos (Feuerwache 5).

Die Werkzeuge dafür sind offen: [open-object-photos auf GitHub](https://github.com/FrnkMrz/open-object-photos).

## Bekannte Probleme {#probleme}

- Stehen zwei Objekte dicht beieinander, kann ein Foto beim falschen Objekt erscheinen. Das GPS im Handy ist oft nur auf 5 bis 10 m genau.
- Ein freigegebenes Foto erscheint erst nach ein bis zwei Minuten, manchmal erst nach einem Neuladen der Seite.
- Am iPhone öffnete ein Tipp auf „Fotos in der Nähe“ anfangs nichts. Das ist behoben. Klappt es bei dir trotzdem nicht, bitte melden.
- Die Bearbeiten-Seite für Feuerwehren gibt es nur auf Deutsch.

Fehler bitte über die Kontaktdaten unter „Info & Recht“ in der Karte melden.

## Datenschutz {#datenschutz}

Solange der Schalter aus ist, lädt die Karte nichts von den Fotoverzeichnissen. Ist er an, holt sie ab Zoomstufe 15 die Übersicht der Verzeichnisse und die Liste der Fotos rund um den Kartenausschnitt, Bilder erst beim Öffnen. Deine Position wird dabei nicht übertragen. Mehr dazu in der [Datenschutzerklärung](/datenschutz/).

## Als Feuerwehr mitmachen {#mitmachen}

Noch ist das ein Versuch mit einer Feuerwehr. Wer als Feuerwehr Interesse hat, findet die [Anleitung für Wehren](https://github.com/FrnkMrz/open-object-photos/blob/main/docs/anleitung.md) im Projekt. Vor dem Mitmachen bitte melden: Ablauf und Werkzeuge ändern sich noch.
