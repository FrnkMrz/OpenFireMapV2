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
- **Pumpenstandorte (P1 … Pn):** berechnet Entnahme- und Verstärkerpumpen nach FwDV-Richtwerten und prüft automatisch, ob eine **Doppel-B-Leitung** Pumpen spart.
- **Hindernis-Prüfung:** meidet Autobahnen und Bahnübergänge und warnt sichtbar, wenn ein Hindernis nicht umgangen werden kann.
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

:::tip Tipp: Doppel-B-Leitung
Braucht eine Einfach-B-Leitung mindestens zwei Pumpen und spart eine parallele zweite B-Leitung mindestens eine Verstärkerpumpe ein, zeigt das Panel automatisch einen Hinweis mit einem direkten Umschalt-Knopf an.
:::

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

:::note Hinweis zur Luftlinie
Im Modus **Luftlinie (Querfeldein)** erfolgt kein Wege-Routing und damit keine automatische Prüfung auf Bahnlinien, Autobahnen oder Gewässer. Das Panel zeigt dafür einen eigenen Hinweis an – prüfe den Verlauf in diesem Modus immer direkt auf der Karte.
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
Eigenständige Vollbild-Ansicht unter /relay/ mit eigener Hintergrundkarten-Auswahl, Höhenprofil, Pumpenliste und Export.
:::

Direkt unter den Kennzahlen im Panel stehen drei Wege zur Weitergabe bereit:

- **Bild teilen / PNG:** erzeugt ein fertiges DIN-A4-Datenblatt als PNG-Bild mit aktiver Hintergrundkarte, Route, Pumpen- und Hindernis-Markern, Höhenprofil, Pumpen-Tabelle und Rechengrundlage. Auf Smartphones öffnet sich direkt das Teilen-Menü (z. B. für WhatsApp oder Messenger), am Computer startet der Download.
- **PDF (DIN A4):** speichert dasselbe Datenblatt als druckfertige PDF-Datei.
- **Im Vollbild öffnen (`/relay/`):** öffnet die eigenständige Seite **[openfiremap.org/relay](/relay/)** für große Bildschirme oder die Vorplanung. Start, Ziel, Hydraulik-Parameter und aktive Hintergrundkarte werden dabei über das URL-Fragment (`#…`) lokal im Browser übergeben und nicht an den Server übertragen.

## Rechengrundlage und Grenzen {#grenzen}

- **Schlauchmaterial:** B-Schlauch 75 mm, Standardlänge 20 m zuzüglich 10 % Reserve.
- **Reibungsverlust:** berechnet nach FwDV-Richtwert (`0,01875 · (Q / 100)²` bar je 100 m, z. B. ca. 1,2 bar / 100 m bei 800 l/min).
- **Geodätische Höhe:** 0,1 bar je Höhenmeter (1 bar je 10 m Steigung bzw. Gefälle), alle 20 m entlang der Strecke ausgewertet.
- **Betriebsgrenzen:** Standardmäßig 8 bar Ausgangsdruck, mindestens 1,5 bar Pumpeneingangsdruck und mindestens 5 bar Übergabedruck am Ziel (Warnung bei Überschreitung von 10 bar, z. B. im starken Gefälle).
- **Karten- und Routingdaten:** Wege und Hindernisse stammen aus OpenStreetMap (BRouter). Fehlt ein Weg, ein Bahnübergang oder ein Hydrant, kannst du ihn in OpenStreetMap ergänzen – siehe [Hydranten eintragen](../contribute/).

:::warn Richtwerte für Planung und Übung
Alle Ergebnisse sind rechnerische Abschätzungen auf Basis von FwDV-Richtwerten und OpenStreetMap-Daten. Im Einsatz zählen immer der tatsächliche Manometerdruck, Schlauchzustand, Armaturen, die reale Ergiebigkeit der Wasserentnahmestelle und die Erkundung vor Ort.
:::
