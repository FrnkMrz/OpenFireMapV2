---
title: Objektfotos (Beta)
description: Objektfotos in OpenFireMap: Fotos von Hydranten, Ansaugpunkten, Zisternen, Defibrillatoren und Feuerwachen, die eine Feuerwehr veröffentlicht. Noch im Test, bisher nur in Rollhofen.
eyebrow: Beta
lead: Ein Foto zeigt, wo der Hydrant steht, auch wenn Schnee, Laub oder ein parkendes Auto ihn verdecken. Die Funktion ist neu, noch fehlerhaft und nicht fertig.
order: 12
languages: de, en
---

:::warn Noch im Test
Objektfotos sind eine Beta-Funktion. Sie ist noch ziemlich fehlerhaft und nicht fertig. Fotos gibt es bisher **nur in Rollhofen** (Neunkirchen am Sand, Landkreis Nürnberger Land), aufgenommen von der Freiwilligen Feuerwehr Rollhofen. Überall sonst zeigt die Karte keine Fotos, auch wenn der Schalter an ist.
:::

## Was du siehst {#was}

Ist der Schalter an, zeigen Hydranten, Ansaugpunkte, Zisternen (Löschwasserbehälter), Defibrillatoren und Feuerwachen in ihrem Infofenster den Knopf **„Fotos in der Nähe“**, wenn es dort Fotos gibt. Ein Klick oder Tipp darauf öffnet die Fotos mit Aufnahmedatum und Feuerwehr, **die neuesten zuerst, höchstens 6**. Haben mehrere Feuerwehren dasselbe Objekt fotografiert, stehen ihre Fotos zusammen in der Liste; jedes nennt seine Feuerwehr und deren Kontakt („Problem melden“).

Ein Tipp auf ein Foto zeigt es groß. Dann zeigt ein blauer Pfeil auf der Karte, wo das Foto aufgenommen wurde und in welche Richtung die Kamera zeigte. Eine Linie verbindet den Aufnahmeort mit dem Objekt.

## Kompass im Foto {#kompass}

Hat das Foto eine Blickrichtung, steht unten rechts im großen Foto ein kleiner Kompass mit Gradzahl, zum Beispiel „249°“. Fehlt sie, zeigt der Kompass ersatzweise die Richtung vom Aufnahmeort zum Objekt: mit „≈“ vor der Gradzahl und gestrichelter Linie. Das geht erst ab 10 m Abstand; näher dran wäre die Richtung zu ungenau, dann gibt es keinen Kompass.

- **Oben ist immer die Blickrichtung**, also so, wie du das Foto siehst. Die Kompassrose mit dem N dreht sich darunter. Steht das N links, schaut das Foto nach Osten.
- **Roter Punkt „du“:** Hast du dich vorher mit dem Standort-Knopf der Karte geortet, zeigt der Kompass deine Position als roten Punkt, von der Mitte (dem Aufnahmeort) aus gesehen. Darunter steht der Abstand, zum Beispiel „249° · du 20 m“. Steht der Punkt oben, gehst du in Blickrichtung des Fotos.
- Die Richtung ist genau, der Abstand nur grob. Der Ring entspricht etwa 50 m. Bist du weiter weg, sitzt der Punkt hohl am Ring und zeigt nur noch die Richtung.
- Der Punkt folgt dir, solange das Foto groß offen ist. Ohne vorherige Ortung gibt es keinen Punkt, und die Karte fragt auch nicht nach deinem Standort.

So findest du einen verdeckten Hydranten vor Ort: Foto öffnen, gehen, bis der rote Punkt in der Mitte steht, und in Richtung oben schauen.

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
- Die Zuordnung läuft **nur über die GPS-Position**, nicht über OpenStreetMap. Gezeigt werden Fotos derselben Art im Umkreis von 12 m bei Hydranten, 30 m bei Saugstellen, Behältern und Defibrillatoren sowie 60 m bei Feuerwachen, von allen Feuerwehren zusammen, die neuesten 6.
- Feuerwehren dürfen überall fotografieren, ihre Gebiete dürfen sich überschneiden.

Die Werkzeuge dafür sind offen: [open-object-photos auf GitHub](https://github.com/FrnkMrz/open-object-photos).

## Link auf ein Foto {#link}

Ein Link der Form `openfiremap.org/?photo=…#18/…` öffnet die Karte am Aufnahmeort und gleich dieses eine Foto groß, auch wenn es älter ist und sonst nicht unter den neuesten 6 stünde. Solche Links erzeugt zum Beispiel die Seite „Meine Fotos“ der Feuerwehren.

- Objektfotos sind dann nur für diesen Besuch an. Deine gespeicherte Einstellung bleibt, wie sie ist. Bedienst du den Schalter, gilt wieder deine Wahl.
- Der Link-Teil verschwindet sofort aus der Adresszeile. Neu laden oder Teilen öffnet das Foto nicht noch einmal.
- Ist das Foto nicht mehr veröffentlicht, zeigt die Karte nur die Stelle.

## Fehlende Fotos finden {#fehlende-fotos}

Für Feuerwehren, die ihr Gebiet fotografieren: Der Schalter **„Fehlende Fotos zeigen“** macht die Karte zur Checkliste. Er steht im Menü der Kartenebenen direkt unter „Objektfotos“ und erscheint nur, wenn Objektfotos an sind.

:::figure photo-gaps frame=browser spots=counter,missing,present
Rollhofen mit „Fehlende Fotos zeigen“: Zähler (1), Hydrant ohne Foto (2), Hydrant mit Foto (3).
:::

- **Foto fehlt:** Das Symbol bleibt kräftig und bekommt einen lila Ring.
- **Foto vorhanden:** Das Symbol wird blass und trägt einen grünen Haken. Es bleibt zur Orientierung sichtbar.
- **Nicht prüfbar:** Das Symbol bleibt unverändert. Das passiert, wenn ein Teil der Fotoliste nicht geladen werden konnte. Ein Ladefehler erscheint nie als „Foto fehlt“.
- **Zähler:** Unten rechts steht zum Beispiel „Fehlende Fotos: 24 von 55“, gezählt im sichtbaren Ausschnitt. **Nach Art** klappt ihn auf (Hydranten, Ansaugpunkte, Zisternen, Defibrillatoren, Wachen). Nicht prüfbare Objekte nennt er extra.
- Mit Screenreader hängt an jedem Symbol „Foto fehlt“ oder „Foto vorhanden“.

Geprüft wird ab Zoomstufe 15, darunter zeigt der Zähler nur einen Hinweis. Wo keine Feuerwehr Fotos sammelt, sagt er „Hier sammelt noch keine Feuerwehr Objektfotos“, und kein Symbol wird markiert.

**Wann gilt ein Objekt als fotografiert?** Nach derselben Regel wie „Fotos in der Nähe“: Ein Foto derselben Art liegt höchstens 12 m bei Hydranten, 30 m bei Saugstellen, Behältern und Defibrillatoren oder 60 m bei Feuerwachen entfernt. Checkliste und Infofenster sagen deshalb immer dasselbe. Stehen zwei Hydranten sehr dicht beieinander, kann ein einziges Foto beide als fotografiert zählen. Wer es genau wissen will, öffnet am Objekt „Fotos in der Nähe“.

**Abhaken gibt es nicht.** Ein Objekt wird erst blass, wenn die Feuerwehr das neue Foto geprüft und veröffentlicht hat. Bis dahin steht es weiter als „Foto fehlt“ auf der Karte.

### Liste zum Abgehen {#fehlende-fotos-export}

Ist der Schalter an, bietet der Export als **GPX** oder **CSV** ab Zoomstufe 15 den Haken **„Nur Objekte ohne Foto“** (vorgewählt). So kommt die Liste aufs Handy oder Navigationsgerät.

- **GPX** enthält dann nur Objekte, deren Foto sicher fehlt. Die Beschreibung jedes Wegpunkts beginnt mit „Foto fehlt“ und dem Link zu OpenStreetMap.
- **CSV** hat eine zusätzliche Spalte `Foto_Status` mit „fehlt“, „vorhanden“ oder „nicht prüfbar“. Ohne Haken stehen alle Objekte darin.
- Nicht prüfbare Objekte kommen nicht in die Liste; die Meldung nach dem Export nennt ihre Zahl.
- Klappt die Prüfung nicht (keine Feuerwehr im Gebiet, Ausschnitt zu groß, Ladefehler), bricht der Export mit einer Meldung ab, statt alles als „ohne Foto“ auszugeben. Fehlt im Bereich kein Foto, gibt es keine Datei, sondern die Meldung „Im Bereich fehlt kein Foto“.

## Bekannte Probleme {#probleme}

- Stehen zwei Objekte dicht beieinander, kann ein Foto beim falschen Objekt erscheinen. Das GPS im Handy ist oft nur auf 5 bis 10 m genau.
- Ein freigegebenes Foto erscheint nicht sofort: Die Feuerwehr braucht ein bis zwei Minuten zum Veröffentlichen, die Karte holt den neuen Stand spätestens nach 5 Minuten. Neu laden hilft, wenn es eilt.
- Am iPhone öffnete ein Tipp auf „Fotos in der Nähe“ anfangs nichts. Das ist behoben. Klappt es bei dir trotzdem nicht, bitte melden.
- Die Bearbeiten-Seite für Feuerwehren gibt es nur auf Deutsch.

Fehler bitte über die Kontaktdaten unter „Info & Recht“ in der Karte melden.

## Datenschutz {#datenschutz}

Solange der Schalter aus ist, lädt die Karte nichts von den Fotoverzeichnissen. Ist er an, holt sie ab Zoomstufe 15 die Übersicht der Verzeichnisse und die Liste der Fotos rund um den Kartenausschnitt, Bilder erst beim Öffnen. Deine Position wird dabei nicht übertragen. Der rote Punkt im Kompass entsteht nur in deinem Browser und geht nirgends hin. Mit „Fehlende Fotos zeigen“ holt sie die Fotolisten für den ganzen Ausschnitt, beim Export als GPX oder CSV für den Export-Bereich. Auch das sind nur Listen, keine Bilder, und ohne deine Position. Mehr dazu in der [Datenschutzerklärung](/datenschutz/).

## Als Feuerwehr mitmachen {#mitmachen}

Noch ist das ein Versuch mit einer Feuerwehr. Wer als Feuerwehr Interesse hat, findet die [Anleitung für Wehren](https://github.com/FrnkMrz/open-object-photos/blob/main/docs/anleitung.md) im Projekt. Vor dem Mitmachen bitte melden: Ablauf und Werkzeuge ändern sich noch.
