# Bahnübergänge auf der OpenFireMap-Karte

Welche Zeichen die Karte zeichnet, warum das Andreaskreuz je nach Land anders aussieht und was an der Grenze passiert. Für Nutzer steht das Wichtigste in der [Hilfe](https://openfiremap.org/help/basemap/#bahnuebergaenge).

## Das Beispiel: Grenze Konstanz und Kreuzlingen

![Kartenausschnitt an der Grenze zwischen Konstanz und Kreuzlingen: oben ein Andreaskreuz mit roten Enden, darunter zwei mit rotem Rand](../public/help/img/crossing-border.jpg)

*Zoomstufe 18, Stand 29.12.2026. Die blaue Linie (Landesgrenze) und die Ländernamen sind nur für dieses Bild eingezeichnet. [Stelle auf der Karte öffnen](https://openfiremap.org/#18/47.65425/9.17685/ofm)*

Drei Bahnübergänge liegen hier dicht beieinander:

| Übergang | Land | Kreuz | Sicherung laut OpenStreetMap |
| --- | --- | --- | --- |
| Hafenstraße | Deutschland | rote Enden | Halbschranke |
| an der Grenze, südlich davon | Schweiz | roter Rand | doppelte Halbschranke mit Lichtzeichen |
| weiter südlich | Schweiz | roter Rand | Vollschranke |

Die Karte entscheidet für jeden Übergang einzeln nach seiner Lage, nicht nach dem Ausschnitt. Darum stehen beide Formen nebeneinander.

Zwischen der Schweiz, Liechtenstein und Österreich ändert sich an der Grenze nichts: Dort hat das Kreuz überall einen roten Rand.

## Die Zeichen

![Alle Zeichen in zwei Reihen: Deutschland mit roten Enden, die anderen vier Länder mit rotem Rand](../public/help/img/crossing-signs.png)

- **Nur das Kreuz unterscheidet sich.** Schranke und Lampe sind überall gleich gezeichnet.
- **Das Kreuz allein heißt „ohne Schranke oder nicht bekannt“.** Es sagt nicht, dass es dort sicher keine Schranke gibt.
- **Die Lampe steht nur, wo ein Lichtzeichen eingetragen ist.** Fehlt sie, kann es vor Ort trotzdem eines geben.
- **Ab Zoomstufe 17**, im Ortsplan eine Stufe früher. Auf Zoomstufe 15 und 16 steht überall ein dunkles Kreuz im Kreis.

## So sieht es an der Straße aus

| Land | Andreaskreuz | Lage |
| --- | --- | --- |
| Deutschland | weiß mit roten Enden (Zeichen 201) | stehend oder liegend |
| Österreich | weiß mit rotem Rand, bei mehreren Gleisen doppelt | ohne Lichtzeichen in der Regel liegend, am Lichtmast stehend, über der Fahrbahn immer liegend |
| Schweiz | weiß mit rotem Rand, das doppelte Kreuz ist gestrichen | liegend (3.22) oder stehend (3.24) |
| Liechtenstein | wie in der Schweiz | wie in der Schweiz |
| Luxemburg | weiß mit rotem Rand | liegend |

**Vereinfacht auf der Karte:**

- Das Kreuz steht immer, damit Schranke und Lampe Platz haben.
- Das doppelte Kreuz in Österreich zeichnet die Karte nicht. Die Daten sagen nichts über die Zahl der Gleise.
- In Luxemburg steht an Übergängen mit Schranke laut Wikipedia kein Andreaskreuz. Die Karte zeichnet es trotzdem, damit das Zeichen überall gleich aufgebaut ist. Für Luxemburg ist Wikipedia bisher die einzige Quelle.

**Nicht geklärt:** wann in der Schweiz das liegende und wann das stehende Kreuz gilt, und warum Deutschland eine andere Form hat. Das Wiener Übereinkommen über Straßenverkehrszeichen beschreibt ein weißes oder gelbes Kreuz mit rotem oder schwarzem Rand.

## So erkennt die Karte das Land

Das Land steht nicht in den Kartendaten. Die Karte prüft, ob der Übergang in einem gespeicherten Gebiet liegt (Österreich, Schweiz, Liechtenstein und Luxemburg zusammen). Überall sonst gilt die deutsche Form, auch in anderen Nachbarländern, soweit die Grundkarte dort Übergänge zeigt.

- **Gebiet:** `src/js/coverage/crossing-edge.js`, erzeugt aus den Landesgrenzen von OpenStreetMap. Nahe an Bahnübergängen weicht die Grenze höchstens etwa 5 m ab, sonst bis 2 km. Für andere Zwecke ist die Datei darum nicht geeignet.
- **Neu erzeugen:** nur nötig, wenn direkt an der Grenze ein Übergang dazukommt.

  ```bash
  node scripts/build-crossing-edge-area.mjs
  ```

  Das Skript prüft jeden Übergang bis 2,5 km neben der Grenze (3.032 am 29.12.2026) und bricht ab, wenn einer im falschen Land läge.
- **Zeichen:** `CROSSING_SIGNS` in `src/js/basemap-icons.js`, die Fassung mit rotem Rand endet auf `-edge`. Auswahl je Übergang: `IN_EDGE_AREA` in `src/js/basemap-style.js` und `crossingLayers` in `src/js/basemap-ways-style.js`.

Welche OSM-Tags eingehen, steht in [DATENQUELLEN.md](DATENQUELLEN.md#verwendete-osm-tags), die Zusatzdatei „Extensions“ in [ARCHITEKTUR.md](ARCHITEKTUR.md#extensions-zusatzangaben-für-die-grundkarte).

## Quellen

- Österreich: [Eisenbahnkreuzungsverordnung 2012](https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=Bundesnormen&Gesetzesnummer=20007888), [Verkehrszeichen (Wikipedia)](https://de.wikipedia.org/wiki/Bildtafel_der_Verkehrszeichen_in_%C3%96sterreich)
- Schweiz: [Signalisationsverordnung, Art. 93](https://www.fedlex.admin.ch/eli/cc/1979/1961_1961_1961/de#art_93), [Eisenbahnverordnung, Art. 37c](https://www.fedlex.admin.ch/eli/cc/1983/1902_1902_1902/de#art_37_c)
- Schweiz und Liechtenstein: [Strassensignale seit 2023 (Wikipedia)](https://de.wikipedia.org/wiki/Bildtafel_der_Strassensignale_in_der_Schweiz_und_in_Liechtenstein_seit_2023)
- Luxemburg: [Bahnübergang (Wikipedia)](https://de.wikipedia.org/wiki/Bahn%C3%BCbergang)
- International: [Wiener Übereinkommen über Straßenverkehrszeichen, Anhang 1, Nr. 28](https://likumi.lv/ta/en/starptautiskie-ligumi/id/718-convention-on-road-signs-and-signals)
