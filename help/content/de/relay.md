---
title: Schlauchleitung planen
description: Lange Wegstrecken mit Höhenprofil, Pumpenstandorten, Hindernis-Warnungen, Wasserstellen-Vergleich und DIN-A4-Export (PNG/PDF) planen.
eyebrow: Schlauchleitung
lead: Der Schlauchleitungsrechner berechnet Wasserförderungen über lange Wegstrecken direkt auf der Karte – mit Höhenprofil, Pumpenstandorten, Hindernis-Warnungen und druckfertigem DIN-A4-Datenblatt.
order: 6.5
languages: de, en
---

## Wofür der Schlauchleitungsrechner da ist {#wofuer}

Bei Bränden abseits des Hydrantennetzes, in Aussiedlerhöfen oder im Wald muss Löschwasser oft über mehrere hundert Meter und über Steigungen gefördert werden. Der Schlauchleitungsrechner hilft bei **Vorplanung, Übung und Lagebesprechung**:

- **Wege-Routing für die Feuerwehr:** bevorzugt Feld-, Wald- und Wirtschaftswege statt Hauptstraßen oder wahlweise befahrbare Wege für den Schlauchwagen (SW).
- **Höhenprofil alle 20 m:** berücksichtigt Steigungen, Gefälle und Kuppen auf Basis von Terrarium-Höhendaten.
- **Pumpenstandorte (P1 … Pn):** berechnet Entnahme- und Verstärkerpumpen nach FwDV-Richtwerten (für Einfach-B und wahlweise Doppel-B).
- **Hindernis-Prüfung:** meidet Autobahnen und Bahnübergänge und warnt sichtbar, wenn ein Hindernis nicht umgangen werden kann.
- **Leitung bearbeiten, freies Zeichnen & 3D-Gelände (`/relay/`):** ziehbare Stützpunkte, einzelne Querfeldein-Abschnitte, im Hydraulik-Korridor verschiebbare Verstärkerpumpen, Modus *Selbst zeichnen* (mit *Auf Wege einrasten*) und zuschaltbares 3D-Gelände.
- **Teilen & Drucken:** erzeugt mit einem Klick ein DIN-A4-Datenblatt als PNG-Bild oder PDF.

## Direkt auf der Hauptkarte starten {#hauptkarte}

:::figure relay-panel frame=browser
Schlauchleitungs-Panel direkt auf der Hauptkarte mit berechneter Route, Pumpen-Markern (P1, P2, Z), Höhenprofil und Export-Schaltflächen.
:::

Du kannst den Rechner direkt aus jeder Wasserentnahmestelle auf der Hauptkarte starten:

:::steps
1. Auf der Hauptkarte einen Hydranten, eine Saugstelle, einen Löschwasserbehälter oder Löschwasserteich anklicken.
2. Im Popup auf **Schlauchleitung von hier** klicken. Die gewählte Stelle wird automatisch als Start (**P1**) übernommen.
3. Das Ziel (**Z**, Einsatzstelle) per Klick auf die Karte setzen oder als Adresse bzw. Koordinate eingeben.
4. Förderstrom (400–1200 l/min), Leitung (Einfach-B oder Doppel-B), Wegeprofil und Ausgangsdruck (8 oder 10 bar) prüfen und **Berechnen** klicken.
:::

Sowohl **P1** als auch **Z** lassen sich anschließend direkt auf der Karte per Maus oder Finger verschieben; der Rechner berechnet Strecke, Höhenprofil und Pumpen automatisch neu. Ein Klick auf eine Pumpe in der Liste zentriert die Karte genau auf diesen Standort.

**Direkt von der Einsatzstelle (Z) oder einem Gewässer starten (Kontextmenü):** Ein **Rechtsklick** (Desktop, ohne Ziehen) bzw. **langes Drücken** (Smartphone/Tablet) auf einen beliebigen Punkt der Hauptkarte öffnet ein Kontextmenü mit zwei Direkteinstiegen:

- **Einsatzstelle (Z): Wasserstellen vergleichen:** setzt die angeklickte Stelle direkt als Ziel **Z** und vergleicht sofort die nächsten geladenen Hydranten und Saugstellen ringsum. Ein Klick auf eine Zeile – oder auf ein Gewässer auf der Karte – übernimmt **P1** und berechnet die Route.
- **Wasserentnahme (P1) ab hier / Ab Gewässer starten (P1):** startet an jedem beliebigen Kartenpunkt als freie Entnahmestelle – ideal für Bäche, Flüsse, Teiche oder unkartierte Saugstellen. Auf der OpenFireMap-Vektorkarte erkennt OpenFireMap Gewässer (Fluss, Bach, Teich, See) automatisch und benennt den Startpunkt passend.

Du kannst den Vollbild-Rechner außerdem direkt über das Menü **Export & Werkzeuge** (Desktop, Abschnitt **Werkzeuge**) bzw. das **Hauptmenü** (Mobil) unter **Schlauchleitung planen** öffnen.

## Hindernisse und Warnungen {#hindernisse}

:::figure relay-obstacle frame=browser
Erkanntes Hindernis entlang der Schlauchleitung: roter Ausrufezeichen-Marker direkt an der Problemstelle und hervorgehobene Warnung im Panel.
:::

Eine Schlauchleitung lässt sich im Einsatz nicht einfach über Gleise oder Autobahnen legen. Deshalb greifen zwei Schutzstufen:

1. **Automatisches Umfahren im Routing:** Autobahnen und Kraftfahrstraßen sind in beiden Wegeprofilen gesperrt. Bahnübergänge erhalten hohe Strafkosten, sodass der Router automatisch eine nahegelegene **Unter- oder Überführung** wählt, wenn eine vorhanden ist. Im Profil *Schlauchwagen* werden zudem Poller und schmale Sperren gemieden.
2. **Sichtbare Warnungen an Karte, Panel und Export:** Lässt sich ein Hindernis nicht sinnvoll umgehen, markiert der Rechner die genaue Position mit einem **`!`-Marker** auf der Karte, zeigt eine Warnzeile mit Meterangabe im Panel an (per Klick springt die Karte dorthin) und druckt die Warnung auch im DIN-A4-Export mit ab:

| Stufe | Hindernis | Hinweis |
|---|---|---|
| **Kritisch (rot)** | Bahnübergang | Gleise dürfen regulär nicht ohne Gleissperrung überquert werden – Unter-/Überführung oder andere Wasserstelle prüfen |
| **Kritisch (rot)** | Autobahn / Kraftfahrstraße | Nicht mit Schlauchleitung überquerbar |
| **Kritisch (rot)** | Furt / Gewässerquerung | Verlegung und Befahrbarkeit vor Ort prüfen |
| **Hinweis (gelb)** | Bundes- / Staatsstraße | Schlauchbrücken und Verkehrsabsicherung einplanen |
| **Hinweis (gelb)** | Schranke / Poller / Tor *(nur SW)* | Zufahrt für den Schlauchwagen prüfen |

:::note Hinweis zu Luftlinie & Selbst zeichnen
In den Modi **Luftlinie (Querfeldein)** und **Selbst zeichnen (Stützpunkte)** erfolgt kein Wege-Routing über BRouter. Bei aktiver Vektorkarte prüft der Rechner die gezeichneten Abschnitte zusätzlich auf sichtbare Bahn- und Autobahn-Kreuzungen (Brücken als gelber Hinweis, höhengleiche Gleise rot) – prüfe den Verlauf dennoch immer direkt auf der Karte und vor Ort.
:::

## Wasserstellen rund um das Ziel vergleichen {#vergleich}

:::figure relay-compare frame=browser
Vergleich der nächsten Wasserentnahmestellen rund um das Ziel mit Pumpenanzahl, Schlauchlänge, Höhenmetern und Nennweite (DN).
:::

Wenn rund um eine Einsatzstelle mehrere Hydranten oder Saugstellen infrage kommen, klicke im Panel auf **Wasserstellen vergleichen**:

- Der Rechner ermittelt für die nächsten geladenen Wasserentnahmestellen rund um das Ziel jeweils die komplette Schlauchleitung (Wege-Routing, Höhenprofil und Pumpenbedarf).
- Die Liste sortiert sachlich nach **Hindernisfreiheit** (nachweislich freie Strecken zuerst), **Pumpenanzahl**, **Schlauchlänge** und **Anstieg**.
- Fehlende OpenStreetMap-Angaben wie Durchmesser (`DN`) oder Ergiebigkeit werden ehrlich als **unbekannt** ausgewiesen und niemals geschätzt.
- Ein Klick auf eine Zeile übernimmt diese Wasserstelle direkt in die Karte und zeigt ihre Pumpenstandorte.

## Teilen, drucken und Vollbild (/relay/) {#export}

:::figure relay-full frame=browser
Eigenständige Vollbild-Ansicht unter /relay/ mit aktiviertem 3D-Gelände (3D & 1,5×), echten OpenFireMap-Wasserstellen-Symbolen, berechneter Route, Stützpunkt-Schaltfläche und Export.
:::

Direkt unter den Kennzahlen im Panel stehen drei Wege zur Weitergabe bereit:

- **Bild teilen / PNG:** erzeugt ein fertiges DIN-A4-Datenblatt als PNG-Bild mit aktiver Hintergrundkarte, Route, Pumpen- und Hindernis-Markern, Höhenprofil, Pumpen-Tabelle und Rechengrundlage. Auf Smartphones öffnet sich direkt das Teilen-Menü (z. B. für WhatsApp oder Messenger), am Computer startet der Download.
- **PDF (DIN A4):** speichert bzw. druckt dasselbe Datenblatt als druckfertige PDF-Datei (auf `/relay/` zusätzlich mit klickbaren GPS-Links).
- **Im Vollbild öffnen (`/relay/`):** öffnet die eigenständige Seite **[openfiremap.org/relay](/relay/)** für große Bildschirme oder die Vorplanung. Start, Ziel, Hydraulik-Parameter und aktive Hintergrundkarte werden dabei über das URL-Fragment (`#…`) lokal im Browser übergeben und nicht an den Server übertragen.

:::note Hinweis zum Ausdruck (300 dpi & kräftigere Gebäude)
Für PNG- und PDF-Ausdrucke wird die Karte mit **300 dpi** neu und scharf gezeichnet – in der 2D-Ansicht unabhängig vom Zoom am Bildschirm immer mit der gesamten Schlauchleitung. Auf der **OpenFireMap-Grundkarte** werden Gebäude im Ausdruck automatisch deckender und mit kräftiger, dunkler Umrandung dargestellt als am Bildschirm, damit sie auf Papier klar erkennbar bleiben.
:::

## 3D-Gelände, Symbole und Stützpunkte auf /relay/ {#vollbild}

Auf der eigenständigen Planungsseite **[openfiremap.org/relay](/relay/)** stehen zusätzliche Werkzeuge für die detaillierte Vorplanung bereit:

- **Echte Wasserstellen-Symbole & Direktklick:** Ab Zoomstufe 13 (Punkte; in der gekippten 3D-Ansicht ab 14, damit die Übersicht frei bleibt) bzw. 14,5 (Symbole) erscheinen Hydranten (`U`, `O`, Wandhydrant, Steigleitung) und Löschwasserstellen (Saugstelle, Behälter, Teich) mit den gewohnten OpenFireMap-Symbolen auf **allen** Hintergrundkarten (inkl. Satellit und BayernAtlas). Ein Hover zeigt Typ und Nennweite, ein Klick setzt die Stelle direkt als Start (**P1**).
- **Modus „✎ Leitung bearbeiten“:** Schaltet die Bearbeitung der berechneten Leitung gezielt frei, damit Pumpen und Punkte beim Betrachten oder Zoomen nicht versehentlich verschoben werden. Im Bearbeitungsmodus lassen sich **P1**, **Z**, Stützpunkte und Verstärkerpumpen verschieben sowie Querfeldein-Abschnitte umschalten; über **✓ Bearbeiten beenden** verlässt du den Modus wieder.
- **Ziehbare Stützpunkte & Querfeldein-Abschnitte:** Im Bearbeitungsmodus fügt ein **Klick direkt auf die rote Schlauchlinie** – oder auf **+ Stützpunkt setzen** – einen ziehbaren Zwischenpunkt (`1`, `2`, …) an der passenden Etappe ein (z. B. für eine bekannte Bahn-Unterführung oder Brücke). **Ziehen** verschiebt den Punkt, **Rechtsklick** (oder **Stützpunkt entfernen** im Popup) löscht ihn. Über **Ab hier querfeldein (Luftlinie)** im Stützpunkt-Popup schaltest du einzelne Teilstrecken gezielt auf eine gestrichelte Querfeldein-Linie um (und mit **✓ Querfeldein → zurück auf Wege** wieder zurück), während der Rest der Strecke weiter über Wege geroutet wird.
- **Verschiebbare Verstärkerpumpen (`P2`, `P3`, …):** Im Bearbeitungsmodus zeigt eine **grüne Markierung** entlang der Leitung den hydraulisch zulässigen Spielraum jeder Verstärkerpumpe (z. B. um eine Pumpe auf eine Einfahrt, Kreuzung oder einen befestigten Platz zu ziehen). Nachfolgende Pumpen und Drücke werden automatisch neu berechnet.
- **Modus „Selbst zeichnen (Stützpunkte)“ & „Auf Wege einrasten“:** Verbindet `P1 → 1 → 2 → … → Z` direkt Punkt-zu-Punkt – ideal für Strecken über Wiesen, Treppen, Fußgängerbrücken oder Durchlässe ohne kartierten OSM-Weg. Über **Auf Wege einrasten** kannst du eine frei gezeichnete Strecke anschließend über alle Stützpunkte wieder sauber auf Straßen und Wege einrasten lassen. Höhenprofil, Pumpenstandorte, Vektor-Hindernisprüfung und DIN-A4-Export aktualisieren sich automatisch.
- **3D-Gelände & Überhöhungsfaktor (`1× / 1,5× / 2×`):** Über den **3D**-Button oben rechts schaltest du echtes 3D-Gelände (Terrarium-Höhendaten) ein; die Karte lässt sich per rechter Maustaste oder Zwei-Finger-Geste drehen und kippen. Direkt unter dem 3D-Button wechselt der Faktor-Schalter live zwischen **`1×`** (realistisch – ideal für die Alpen / Hochgebirge), **`1,5×`** (Standard – ideal für Mittelgebirge) und **`2×`** (Flachland / sanfte Kuppen).

## Rechengrundlage und Grenzen {#grenzen}

- **Schlauchmaterial:** B-Schlauch 75 mm, Standardlänge 20 m zuzüglich 10 % Reserve.
- **Reibungsverlust:** berechnet nach FwDV-Richtwert (`0,01875 · (Q / 100)²` bar je 100 m, z. B. ca. 1,2 bar / 100 m bei 800 l/min).
- **Geodätische Höhe:** 0,1 bar je Höhenmeter (1 bar je 10 m Steigung bzw. Gefälle), alle 20 m entlang der Strecke ausgewertet.
- **Betriebsgrenzen:** Standardmäßig 8 bar Ausgangsdruck, mindestens 1,5 bar Pumpeneingangsdruck und mindestens 5 bar Übergabedruck am Ziel (Warnung bei Überschreitung von 10 bar, z. B. im starken Gefälle).
- **Karten- und Routingdaten:** Wege und Hindernisse stammen aus OpenStreetMap (BRouter). Fehlt ein Weg, ein Bahnübergang oder ein Hydrant, kannst du ihn in OpenStreetMap ergänzen – siehe [Hydranten eintragen](../contribute/).
- **Wenn der Routingdienst hängt:** Antwortet BRouter nicht innerhalb von 20 Sekunden, sucht der Rechner den Weg über einen Ersatzdienst (OSRM), notfalls rechnet er mit der Luftlinie. Dann sind Bahnübergänge und andere Hindernisse **nicht geprüft**; ein Hinweis im Ergebnis sagt dir das. Rechne in dem Fall später noch einmal.

:::warn Richtwerte für Planung und Übung
Alle Ergebnisse sind rechnerische Abschätzungen auf Basis von FwDV-Richtwerten und OpenStreetMap-Daten. Im Einsatz zählen immer der tatsächliche Manometerdruck, Schlauchzustand, Armaturen, die reale Ergiebigkeit der Wasserentnahmestelle und die Erkundung vor Ort.
:::
