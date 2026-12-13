---
title: Sprachbedienung & Assistent
description: OpenFireMap per Sprache oder Text steuern – Hydranten suchen, Kartenebenen wechseln, Wasserstellen vergleichen und Schlauchleitungen planen.
eyebrow: Sprachbedienung
lead: Mit der optionalen Sprachbedienung steuerst du OpenFireMap freihändig per Sprache oder Kurzbefehl – von der Hydrantensuche bis zur Schlauchleitungsplanung.
order: 6.8
languages: de, en
---

:::note Aktueller Stand: Testphase
Die Sprachbedienung befindet sich in der Praxis-Testphase. Der Mikrofon-Knopf ist standardmäßig auf der Karte sichtbar; das Mikrofon wird erst nach deinem Klick darauf angesprochen. Wer ihn nicht braucht, schaltet ihn unter **Info & Recht → Sprachbedienung** aus. Die Karte merkt sich das in diesem Browser, bis du sie dort wieder einschaltest.
:::

## Was du per Sprache steuern kannst {#befehle}

Der Assistent übersetzt kurze, natürliche Sprachbefehle direkt in Kartenaktionen – ohne verschachtelte Menüs. Typische Beispiele:

| Bereich | Beispiel-Sprachbefehl | Wirkung auf der Karte |
|---|---|---|
| **Hydranten & Objekte** | *„Wo ist der nächste Unterflurhydrant ab DN 100?“* | Markiert und listet passende Hydranten im Umfeld |
| **Fehlende Daten / Fotos** | *„Zeig mir Hydranten ohne Foto im Ausschnitt“* | Filtert Objekte ohne hinterlegtes Objektfoto |
| **Kartenebenen & Zoom** | *„Mach Satellit an“* / *„BayernAtlas“* / *„Nachtmodus“* | Wechselt sofort die Hintergrundkarte |
| **Orts-Sprung** | *„Springe nach Weißenbach“* | Zentriert die Karte direkt auf den gesuchten Ort |
| **Wasserstellen vergleichen** | *„Vergleiche die nächsten Wasserstellen am Sportplatz“* | Berechnet Pumpenbedarf, Schlauchlänge und Höhenmeter im Vergleich |
| **Schlauchleitung planen** | *„Plane eine Schlauchleitung vom nächsten Hydranten hierher“* | Öffnet das [Schlauchleitungs-Panel](../relay/) mit Route, Höhenprofil und Pumpen |
| **OSM-Tag-Helfer** | *„Wie tagge ich einen Unterflurhydranten DN 100 auf dem Gehweg?“* | Zeigt die passenden OpenStreetMap-Tags zum Kopieren |
| **Position teilen** | *„Teile meine aktuelle Position als Karte“* | Erstellt eine kompakte Positionskarte zum Teilen |

Du kannst auch **kombinierte Befehle** in einem Satz sprechen, zum Beispiel: *„Springe nach Kersbach, mach Satellit an und zeig alle Hydranten ab DN 100“*. Falls die Spracherkennung ein Wort falsch versteht, lässt sich das Transkript direkt als Text korrigieren und erneut ausführen.

## So funktioniert die Bedienung {#bedienung}

:::steps
1. Auf den **Mikrofon-Knopf** tippen (am Computer unten mittig, am Smartphone unten rechts).
2. Beim ersten Aufruf in der Sitzung einmalig der kurzen Audio-Übertragung zustimmen.
3. Kurzen Befehl sprechen (maximal 15 Sekunden) und erneut tippen bzw. loslassen.
4. OpenFireMap führt die passende Kartenaktion direkt aus und zeigt das Ergebnis als kompakte Karte mit Aktions-Knöpfen an.
:::

## Datenschutz und was lokal bleibt {#datenschutz}

Die Sprachbedienung ist konsequent auf Datensparsamkeit ausgelegt:

- **Keine GPS-Übertragung an das Sprachmodell:** Begriffe wie *„hier“* oder *„nächster Hydrant“* werden als Platzhalter (`user_location`, `map_center`) übermittelt und **ausschließlich lokal im Browser** mit deiner Position bzw. den geladenen Kartendaten aufgelöst.
- **Keine Rückübertragung von Treffern:** Hydranten-Treffer, Routen und Rechenergebnisse werden deterministisch im Browser gerendert und fließen nicht an das Sprachmodell zurück.
- **Kein Logging:** Der Sprach-Proxy unter `voice.openfiremap.org` (Cloudflare Workers AI) protokolliert weder Audioaufnahmen noch Transkripte oder Nutzereingaben.
- **Schutzgrenzen:** Maximal 15 Sekunden / 1 MB je Aufnahme, Minutenlimit je Anschluss sowie ein verbindliches weltweites Tagesbudget schützen den Dienst vor Missbrauch.

Weitere Details stehen in der [Datenschutzerklärung](/datenschutz/).

:::warn Bedien- und Orientierungshilfe
Die Sprachbedienung ist eine Bedien- und Orientierungshilfe für Planung, Übung und Alltag – kein amtliches Einsatzleitsystem. Prüfe angezeigte Objekte, Routen und Werte im Einsatz immer direkt auf der Karte und vor Ort.
:::
