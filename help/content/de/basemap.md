---
title: Die OpenFireMap-Karte
description: Was Farben, Linien und Schilder der eigenen Grundkarte bedeuten, hell und bei Nacht, warum sie so aussehen und wo ihre Grenzen liegen.
eyebrow: Grundkarte
lead: In Deutschland, Österreich, der Schweiz, Liechtenstein und Luxemburg liegt unter den Feuerwehr-Objekten eine eigene Grundkarte. Sie ist für den Einsatz gezeichnet, ruhig im Hintergrund, aber deutlich bei Zufahrt, Adresse und Wasser.
order: 3.5
languages: de, en
---

## Auf einen Blick {#ueberblick}

:::figure basemap-overview-day pair=basemap-overview-night labels=OpenFireMap,OpenFireMap_·_Nacht
Nürnberg bei Zoomstufe 14: Straßen nach Bedeutung, Bahnstrecken, Pegnitz, Kliniken und Schulen.
:::

Die Karte gibt es in zwei Fassungen: **OpenFireMap** (hell) und **OpenFireMap · Nacht** (dunkel). Beide zeigen denselben Inhalt in anderen Farben. Du wählst sie im Menü [Kartenebenen](../layers/#hintergrund). Beim [Export](../export/) zeichnen beide den hellen Stil, weil er sich besser drucken lässt.

Die Karte folgt ein paar festen Regeln:

- **Fast kein Rot.** Rot gehört den Hydranten und Feuerwachen. Einzige Ausnahme sind [Durchfahrtshöhen und Gewichtsgrenzen](#limits), in dunklerem Rot und eckig statt rund.
- **Straßen breiter als üblich.** Wie in einem Ortsplan sind Straßen kräftig umrandet und früh beschriftet, damit die Zufahrt schnell zu lesen ist.
- **Adressen früh.** Hausnummern erscheinen ab Zoomstufe 17, kräftig und gut lesbar.
- **Kreuzungen in der Höhe deutlich.** Brücken und Unterführungen sind klar zu erkennen, auch bei Fuß- und Feldwegen.
- **Wasser nach Bedeutung.** Flüsse, Bäche und Gräben sind deutlich unterschieden.
- **Wenig Ablenkung.** Läden, Gastronomie und Ähnliches fehlen. Schilder gibt es nur für Orte, die im Einsatz zählen.

## Straßen und Wege {#strassen}

:::legend OpenFireMap | Nacht | Bedeutung
highway | **Autobahn** und Kraftfahrstraße
primary | **Bundes- und Hauptstraße**
tertiary | **Landes-, Kreis- und Verbindungsstraße**
minor | **Wohn- und Nebenstraße**, verkehrsberuhigter Bereich
pedestrian | **Fußgängerzone**
service | **Zufahrt**, Hof- und Parkplatzweg
restricted | **Eingeschränkte Zufahrt** (zum Beispiel privat oder nur für Anlieger), gestrichelt darüber, ab Zoomstufe 16
sealed | **Feldweg mit geschlossener Decke** (Asphalt, Beton, Pflaster): wie eine Zufahrt, ab Zoomstufe 13
track1 | **Feldweg Grad 1**: fest, aber ohne Angabe zu einer geschlossenen Decke, ab Zoomstufe 13
track2 | **Feldweg Grad 2**: meist fest, zum Beispiel Schotter
track3 | **Feldweg Grad 3**: teils fest, teils weich, **oder Zustand unbekannt**
track4 | **Feldweg Grad 4**: überwiegend weich
track5 | **Feldweg Grad 5**: weich, kaum befestigt
firm | **Fuß- oder Radweg mit geschlossener Decke**, Gehweg an der Straße, ab Zoomstufe 15
fine | **Radweg ohne eingetragene Decke** oder Fußweg mit feinem Schotter, ab Zoomstufe 15
path | **Pfad** oder Weg ohne Angabe zur Befestigung, ab Zoomstufe 15
faint | **Kaum sichtbarer Pfad**, ab Zoomstufe 15
steps | **Treppe**, ab Zoomstufe 15
oneway | **Einbahnstraße**, Pfeil in Fahrtrichtung, ab Zoomstufe 17
rail | **Eisenbahn**
tram | **Straßenbahn**
:::

Feld- und Waldwege sind bewusst kräftiger als Fußwege: Bei Wald- und Flächenbränden sind sie oft die einzige Zufahrt. **Je dünner und lückenhafter die Linie, desto schlechter der Weg.** Das gilt auch ohne Farben, etwa im Schwarz-Weiß-Druck.

:::warn Kein Versprechen zur Befahrbarkeit
Der Grad beschreibt nur den Untergrund, so wie ihn jemand in OpenStreetMap eingetragen hat. Breite, Tragfähigkeit, Schranken, Wetter und Wendemöglichkeiten stehen nicht darin. Hat niemand den Zustand eingetragen, zeichnet die Karte den Feldweg wie Grad 3. Das ist eine Annahme, keine Auskunft.
:::

Den Zustand gibt es in Deutschland, Österreich, der Schweiz, Liechtenstein und Luxemburg. Außerhalb davon, oder wenn die Daten gerade nicht erreichbar sind, zeichnet die Karte alle Feldwege gleich (braun gestrichelt) und alle Fußwege gleich (dünn gestrichelt).

## Bahnübergänge {#bahnuebergaenge}

:::figure basemap-level-day pair=basemap-level-night labels=OpenFireMap,OpenFireMap_·_Nacht
Zoomstufe 17 in Dortmund: rechts oben eine Halbschranke mit Lichtzeichen, links unten eine Vollschranke.
:::

:::legend OpenFireMap | Nacht | Bedeutung
level-crossing | **Bahnübergang**, Zoomstufe 15 und 16, sagt nichts über Schranken
crossing-none | **Ohne Schranke oder nicht bekannt**
crossing-none-edge | Dasselbe in **Österreich, der Schweiz, Liechtenstein und Luxemburg**: Kreuz mit rotem Rand
crossing-none-light | **Mit Lichtzeichen** (Blinklicht oder Ampel), ohne Schranke oder nicht bekannt
crossing-half | **Halbschranke**, sperrt nur die halbe Straße
crossing-double-half | **Doppelte Halbschranke**, von beiden Seiten, sperrt die ganze Straße
crossing-full | **Vollschranke**, sperrt die ganze Straße
crossing-full-light | **Schranke mit Lichtzeichen**, hier eine Vollschranke
crossing-gate | **Tor**
crossing-yes | **Schranke**, Art nicht eingetragen
:::

Bahnübergänge erscheinen ab Zoomstufe 15, die Art der Sicherung ab 17. Das Andreaskreuz sieht aus wie im jeweiligen Land: in Deutschland mit roten Enden, in Österreich, der Schweiz, Liechtenstein und Luxemburg mit rotem Rand. Schranke und Lampe sind überall gleich gezeichnet. **Das Andreaskreuz allein heißt nicht „sicher ohne Schranke“:** Es steht auch dort, wo in OpenStreetMap nichts eingetragen ist. Die Lampe steht nur, wo ein Lichtzeichen eingetragen ist; fehlt sie, kann es vor Ort trotzdem eines geben. Wo die Kartendaten doppelte Halbschranken und Tore nicht einzeln ausweisen, steht das Zeichen der Vollschranke oder der Schranke unbekannter Art. Die Angaben zur Sicherung gibt es für Deutschland, Österreich, die Schweiz, Liechtenstein und Luxemburg. Außerhalb davon, oder wenn sie einmal nicht laden, steht an jedem Bahnübergang das Andreaskreuz allein.

## Brücken und Unterführungen {#kreuzungen}

:::figure basemap-crossing-day pair=basemap-crossing-night labels=OpenFireMap,OpenFireMap_·_Nacht
Zoomstufe 19: Ein Fußweg unterquert die Hauptstraße. Die gestrichelten Tunnelwände zeigen den Durchgang, die Straße darüber bleibt sichtbar.
:::

:::legend OpenFireMap | Nacht | Bedeutung
bridge | **Straßenbrücke**: dunkler, breiter Rand
path-bridge | **Weg- oder Feldwegbrücke**, ab Zoomstufe 15
tunnel | **Straßentunnel**: blass mit gestricheltem Rand
underpass | **Unterführung** eines Weges unter Straße oder Bahn, ab Zoomstufe 15
:::

Wer unter einer Straße oder Bahn durchkommt, kommt oft schneller auf die andere Seite. Ob ein Fahrzeug durch eine Unterführung passt, zeigt die Karte nur, wenn jemand die Höhe eingetragen hat.

## Durchfahrtshöhen und Gewichtsgrenzen {#limits}

:::figure basemap-limits-day pair=basemap-limits-night labels=OpenFireMap,OpenFireMap_·_Nacht
Zoomstufe 17 in Berlin: Durchfahrtshöhen, eine Stelle mit unbekannter Höhe („? m“), eine Brücke mit 16 t und oben links klein eine Straße mit 16 t.
:::

:::legend OpenFireMap | Nacht | Bedeutung
height | **Durchfahrtshöhe** bis 4,5 m, an Hauptstraßen ab Zoomstufe 15, an anderen Straßen ab 16, an Zufahrten ab 17
height-unknown | **Niedriger als üblich**, Höhe nicht ausgeschildert, ab Zoomstufe 17
weight | **Gewichtsgrenze einer Brücke** bis 40 t, ab Zoomstufe 16
weight-road | **Gewichtsgrenze einer Straße** bis 40 t, klein neben der Fahrbahn, ab Zoomstufe 17
:::

Beides lässt sich im Menü [Kartenebenen](../layers/#hintergrund) getrennt aus- und einschalten. Die Karte merkt sich die Wahl, sie gilt auch für den [Export](../export/) und den [Schlauchleitungsrechner](../relay/).

:::warn Kein Schild heißt nicht freie Fahrt
Die Karte zeigt nur, was in OpenStreetMap eingetragen ist. Viele Brücken und Unterführungen haben eine Grenze, die dort fehlt. Grenzen, die nur zu bestimmten Zeiten oder nur für Lkw gelten, zeigt die Karte nicht. Reicht der Platz nicht, etwa an kurzen Straßenstücken, fehlt die Zahl ebenfalls. Es gilt immer das Schild vor Ort.
:::

## Gewässer {#gewaesser}

:::figure basemap-water-day pair=basemap-water-night labels=OpenFireMap,OpenFireMap_·_Nacht
Lauf an der Pegnitz bei Zoomstufe 15: die Pegnitz als Fluss, kleinere Bäche schmaler, dazu Schilder für Schulen, Kitas, Rathaus und Tankstelle.
:::

:::legend OpenFireMap | Nacht | Bedeutung
river | **Fluss** und Kanal: kräftig und breit
stream | **Bach**: deutlich, aber schmaler, ab Zoomstufe 13
ditch | **Graben** und Drainage: blass und gestrichelt, ab Zoomstufe 15
water | **Wasserfläche**: See, Teich, breiter Fluss
pool | **Schwimmbecken**, ab Zoomstufe 16
:::

Die Stufen folgen der Einordnung in OpenStreetMap. Ein Bach ist dort meist ein natürliches Gewässer, das oft noch zum Ansaugen taugt. Gräben und Drainagen sind künstlich und meist zu klein, darum treten sie zurück.

:::warn Keine Löschwasserstelle
Die Karte zeigt, wo Wasser ist, nicht wie viel. Ob du an einem Bach ansaugen kannst, hängt von Wassermenge, Jahreszeit und Zugang ab. Geprüfte Löschwasserstellen erkennst du an den blauen Feuerwehr-Symbolen, siehe [Farben und Symbole](../layers/#symbole). Auch Schwimmbecken sind keine Löschwasserstellen.
:::

## Gebäude, Hausnummern und Flächen {#flaechen}

:::figure basemap-town-day pair=basemap-town-night labels=OpenFireMap,OpenFireMap_·_Nacht
Nürnberger Altstadt bei Zoomstufe 18: Gebäude mit Hausnummern, eine Einbahnstraße, Fußwege und Brücken über die Pegnitz.
:::

:::legend OpenFireMap | Nacht | Bedeutung
building | **Gebäude**, ab Zoomstufe 15
housenumber | **Hausnummer**, ab Zoomstufe 17
residential | **Wohngebiet**
industrial | **Gewerbe- und Industriegebiet**, Bahngelände
hospital | **Krankenhausgelände**, umrandet
school | **Schul- und Kitagelände**, umrandet
forest | **Wald**
green | **Wiese, Park**, Sport- und Spielplatz
farmland | **Acker**, Obst- und Weinbau
cemetery | **Friedhof**
boundary-state | **Landes- und Staatsgrenze**
:::

Die grau gestrichelten **Gemeindegrenzen** gehören nicht zur Grundkarte. OpenFireMap zeichnet sie selbst ab Zoomstufe 14 darüber, auf jeder Hintergrundkarte gleich.

Unbewohnte **Flur-, Wald- und Hügelnamen** sowie Einzelhöfe erscheinen bewusst kleiner, kursiv, gedimmt und erst ab Zoomstufe 14, damit sie sich klar von echten Ortschaften unterscheiden.

Eine leichte **Geländeschummerung** (Relief) zeigt Hänge und Täler, nachts dunkler. Sie liegt unter Gewässern, Straßen und Beschriftungen und erscheint auch im Export.

## 3D-Gelände und 3D-Gebäude {#3d}

Im Menü **Kartenebenen** lassen sich auf der Hauptkarte zwei optionale 3D-Ansichten zuschalten (standardmäßig aus):

- **3D-Gelände (`Aus / 1× / 1,5× / 2×`):** Lädt die offenen Terrarium-Höhendaten und hebt Berge, Täler und Hanglagen plastisch an – funktioniert mit jeder Hintergrundkarte. Mit gedrückter rechter Maustaste (oder `Strg` + Ziehen, am Touchscreen mit zwei Fingern) lässt sich die Karte kippen und drehen. Der Überhöhungsfaktor steuert die Stärke: **`1×`** realistisch für Hochgebirge/Alpen, **`1,5×`** für Mittelgebirge und **`2×`** für sanfte Hügel. Sobald die Karte gedreht oder gekippt ist, erscheint oben rechts ein **Kompass-Knopf**, der mit einem Klick wieder nach Norden und in die Draufsicht zurücksetzt.
- **3D-Gebäude:** Auf den OpenFireMap-Vektorebenen (hell und Nacht) werden Gebäude anhand ihrer Höhen- bzw. Geschossangaben aus OpenStreetMap räumlich dargestellt. Das erleichtert in engen oder gekippten Ansichten die Orientierung an größeren Hallen, Hochhäusern und Klinikkomplexen.

:::tip 3D und Export
Exporte (PNG/PDF) nutzen immer die flache Draufsicht (2D) mit Geländeschummerung, damit Maßstab und Lesbarkeit auf Papier sauber bleiben.
:::

## Schilder {#schilder}

Eckige Schilder mit Buchstaben markieren Orte, die im Einsatz wichtig sind: viele Menschen, Menschen, die Hilfe brauchen, oder Orientierung. Sie sind nie rot und anders geformt als die runden Feuerwehr-Symbole.

:::legend OpenFireMap | Nacht | Bedeutung
poi-hospital | **Krankenhaus**, ab Zoomstufe 12 (Arztpraxen und Ärztehäuser nicht)
poi-care | **Pflegeheim** und Einrichtung für Menschen mit Behinderung, ab Zoomstufe 15
poi-school | **Schule** und Hochschule, ab Zoomstufe 14
poi-kita | **Kindertagesstätte**, ab Zoomstufe 15
poi-station | **Bahnhof** und Haltepunkt, ab Zoomstufe 13
poi-townhall | **Rathaus**, ab Zoomstufe 13
poi-police | **Polizei**, ab Zoomstufe 15
poi-fuel | **Tankstelle**, ab Zoomstufe 15
poi-church | **Kirche** und andere Gotteshäuser, ab Zoomstufe 15
:::

Die Namen erscheinen ein bis zwei Zoomstufen nach dem Schild. Liegen Schilder zu dicht, blendet die Karte einzelne aus, bis du näher heranzoomst.

## Bei Nacht {#nacht}

**OpenFireMap · Nacht** ist für dunkle Umgebungen gedacht, etwa für ein Tablet im Fahrzeug. Flächen sind dunkel, Straßen gedämpft, Beschriftungen hell. Rot bleibt auch hier den Feuerwehr-Symbolen und den Durchfahrtsgrenzen vorbehalten, und die Gemeindegrenzen werden heller gezeichnet, damit sie auf dem dunklen Grund sichtbar bleiben.

:::tip Bildschirm dimmen
Nachts blendet auch eine dunkle Karte, wenn der Bildschirm hell eingestellt ist. Stelle die Helligkeit des Geräts zusätzlich herunter.
:::

Außerhalb des Kartengebiets erscheint statt der Nachtkarte die Karte **Nacht (Dunkel)** von CARTO, bei der hellen Fassung **Voyager**.

## Grenzen der Karte {#grenzen}

- **Gebiet:** Die Karte reicht über ein Rechteck um Deutschland, Österreich, die Schweiz, Liechtenstein und Luxemburg. Am Rand und außerhalb davon liegt eine Karte von CARTO darunter.
- **Datenstand:** Die Grundkarte wird in Abständen neu aus OpenStreetMap gebaut, nicht laufend wie die Feuerwehr-Objekte. Eine neue Straße kann darum eine Weile fehlen.
- **Relief nur grob:** Die Schummerung beruht auf offenen Höhendaten mit etwa 30 m Raster (Mapzen Terrain Tiles: Copernicus EU-DEM, DGM Österreich, USGS SRTM), die nicht mehr aktualisiert werden.
- **Kein Navigationsgerät:** Abbiegeverbote und Straßensperrungen zeigt die Karte nicht, [Durchfahrtshöhen und Gewichtsgrenzen](#limits) nur, soweit sie eingetragen sind.
- **So gut wie OpenStreetMap:** Fehlt etwas oder ist es falsch eingeordnet, liegt es meist an den Daten. Wie du das selbst verbesserst, steht unter [Mitmachen](../contribute/).

## Vorschläge willkommen {#vorschlaege}

Die Karte ist neu und wächst mit den Erfahrungen aus der Praxis. Was fehlt dir, was stört, was ist schlecht zu lesen? Schreib an [info@openfiremap.org](mailto:info@openfiremap.org) oder lege ein [Issue auf GitHub](https://github.com/FrnkMrz/OpenFireMapV2/issues) an. Am meisten hilft ein Kartenlink zur Stelle und ein Satz, was du dort erwartet hättest.

Schon vorgemerkt:

- **Gefahrenorte** wie Biogasanlagen, Chemiebetriebe und Umspannwerke.
