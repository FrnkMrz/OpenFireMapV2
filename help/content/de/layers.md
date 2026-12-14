---
title: Ebenen & Kartenzeichen
description: Welche Hintergrundkarte wofür taugt, was bei welcher Zoomstufe erscheint und was die Farben und Buchstaben der Symbole bedeuten.
eyebrow: Ebenen & Zeichen
lead: Unter den Feuerwehr-Objekten liegt eine Hintergrundkarte, die du frei wählst. Die Symbole darüber folgen festen Farben und Buchstaben.
order: 3
---

## Hintergrundkarten {#hintergrund}

:::figure layers frame=plain
Das Menü „Kartenebenen“ am Computer.
:::

| Hintergrund | Gut für |
|---|---|
| **OpenFireMap** | den Alltag (voreingestellt in Deutschland, Österreich, Schweiz, Liechtenstein und Luxemburg): eigene Feuerwehr-Grundkarte mit Hausnummern ab Zoomstufe 17, Einbahnstraßen, Brücken und Unterführungen, Gewässern nach Größe; für Deutschland und angrenzende Gebiete |
| **OpenFireMap · Nacht** | dieselbe Karte dunkel: nachts und im Fahrzeug |
| **Voyager (CARTO)** | klare Straßen, Hausnummern ab Zoomstufe 17; weltweit, außerhalb dieser Länder voreingestellt |
| **Druck (Hell)** | Ausdrucke und Export: sehr hell, Symbole stechen hervor |
| **Nacht (Dunkel)** | nachts und im Fahrzeug, blendet weniger |
| **Satellit (Esri)** | Orientierung vor Ort: Gebäude, Einfahrten, Bewuchs |
| **Topographisch (OSM)** | Gelände mit Höhenlinien, Wege und Gewässer außerhalb von Orten |
| **OSM (Intl)** | die bekannte OpenStreetMap-Darstellung |
| **OSM (DE Style)** | OpenStreetMap im deutschen Stil |
| **BayernAtlas** | amtliche Karte der Bayerischen Vermessungsverwaltung, nur in Bayern |
| **Bayern Luftbild** | amtliche Luftbilder, nur in Bayern |

Voyager, Druck und Nacht sind **Vektorkarten** von CARTO: Dein Browser zeichnet sie selbst, darum bleiben sie bei jeder Zoomstufe und im Export scharf. Wo eine CARTO-Karte zu sehen ist, steht das CARTO-Logo in der Karte (unten rechts), auch im exportierten Bild. Orts-, Länder- und Gewässernamen stehen in der eingestellten Sprache, soweit OpenStreetMap sie kennt (z. B. „Prag“ statt „Prague“), sonst im Namen vor Ort. Lässt sich eine Vektorkarte nicht laden (z. B. ohne WebGL), erscheint dieselbe Karte als Rasterkarte mit einem Hinweis.

Die gewählte Hintergrundkarte bleibt beim Teilen erhalten und auch dann, wenn du die Karte in ein anderes Land schiebst. Die OpenFireMap-Karte reicht über ein Rechteck um Deutschland, Österreich, die Schweiz, Liechtenstein und Luxemburg; außerhalb davon und wenn sie nicht geladen werden kann, erscheint bei OpenFireMap die Karte Voyager, bei OpenFireMap · Nacht die Karte Nacht (Dunkel). Beim [Export](../export/) zeichnen beide OpenFireMap-Ebenen den hellen Stil, außerhalb und als Ersatz dient Voyager.

Im selben Menü **Kartenebenen** lassen sich bei Bedarf auch **3D-Gelände** (`Aus / 1× / 1,5× / 2×`) und **3D-Gebäude** (auf den OpenFireMap-Ebenen) zuschalten – mehr dazu unter [3D-Gelände und 3D-Gebäude](../basemap/#3d).

:::tip Die OpenFireMap-Karte erklärt
Was Straßen, Brücken, Unterführungen, Gewässer und Schilder der OpenFireMap-Karte bedeuten, hell und bei Nacht, zeigt die Seite **[Die OpenFireMap-Karte](../basemap/)** mit Legende und Beispielbildern.
:::

:::tip Hausnummern finden
Bei Zoomstufe 17 und 18 zeigen OpenFireMap, Voyager und OSM die Hausnummern. So lässt sich ein Hydrant schnell einer Adresse zuordnen.
:::

## Zoomstufen {#zoom}

OpenFireMap lädt nur so viel, wie im Ausschnitt sinnvoll ist. Die aktuelle Zoomstufe steht in der Status-Box.

| Zoomstufe | Was erscheint |
|---|---|
| unter 12 | noch keine Objekte (Status „Standby“) |
| 12 bis 13 | Feuerwachen als Punkte |
| ab 14 | Wachen als Symbol, Gemeindegrenzen |
| 15 bis 16 | Hydranten, Löschwasserstellen und Defibrillatoren als farbige Punkte |
| ab 16 | 100-Meter-Kreis beim Antippen eines Hydranten |
| ab 17 | Symbole mit Buchstaben, mit der Tastatur erreichbar |
| 18 | Details schon beim Darüberfahren |

## Farben und Symbole {#symbole}

Die Farbe sagt, worum es geht, der Buchstabe im Symbol sagt, welcher Typ es ist:

- **Rot:** Hydranten. **U** steht für Unterflurhydrant, **O** für Oberflurhydrant, **Ø** für Trockenhydrant. Wandhydranten und weitere Bauarten haben eigene Zeichen.
- **Blau:** Löschwasserstellen, zum Beispiel Löschwasserteich, Zisterne, Löschwasserbrunnen oder Saugstelle.
- **Grün:** Defibrillatoren (AED).
- **Feuerwachen** haben ein eigenes Gebäudesymbol.

Liegen ab Zoomstufe 17 mehrere Objekte innerhalb von 5 Metern, fasst die Karte sie zusammen und zeigt ihre Anzahl.

Alle Symbole mit den passenden OpenStreetMap-Tags zeigt die Seite **[Kartenzeichen](/symbols/)**. Sie ist auch für Mapper nützlich, die wissen wollen, wie ein Symbol entsteht.

:::note Woher die Angaben kommen
Typ, Durchmesser, Nummer und alles andere stammen aus OpenStreetMap. Ist ein Hydrant ohne Typ eingetragen, zeigt die Karte einen roten Punkt ohne Buchstaben. Wie du das ergänzt, steht unter [Mitmachen](../contribute/).
:::
