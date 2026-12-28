# Eigene Basiskarte für die Hauptkarte

Stand: 29.11.2026. Test-Ebene „OpenFireMap (Test)“ ist live (PR #263); nächster Schritt nach Gerätetests: Feuerwehr-Stil.

## Entscheidungen 29.11.2026

| Frage | Entscheidung |
| --- | --- |
| Ziel | beides: weg von der CARTO-Abhängigkeit und mittelfristig die bessere Feuerwehrkarte; Schwerpunkt Kartenqualität |
| Schritt 0 (CARTO in Tests stubben, CARTO antworten) | erledigt |
| Gebiet | Deutschland (vorhandene Karte), DACH später |
| Einführung | erst zusätzliche Ebene „OpenFireMap“, CARTO bleibt Standard |
| Monatsbetrag für Kachel-Worker (Weg B) | möglich, Entscheidung nach Messung |
| Export | vorerst mit Fremdkarte; später Option mit eigener Karte, dann eigene Karte als Vorgabe |
| Außerhalb Deutschlands | CARTO darunter |
| Stil | zum Start Protomaps-Standardstil, Feuerwehr-Optimierung später |

## Anlass

CARTO-Limit (5 Mio Abrufe/Monat, Free/Non-commercial) im November gerissen,
Keys bis 01.12. pausiert. CARTO bleibt als Option in der Ebenenauswahl, aber
die Standardkarte soll nicht mehr an einem fremden Kontingent hängen.

## Was schon da ist (wichtigster Punkt)

Die Basiskarte gibt es bereits: Für den Ortsplan liegt eine Protomaps-Vektorkarte
für Deutschland auf R2 (Zeiger `basemap/de.json`, Datei vom 10.11.2026,
rund 7,4 GB, wird regelmäßig erneuert). Gebaut, gehostet und mit Datenstand.
Die Hauptkarte nutzt sie nur noch nicht.

Damit ist die Frage nicht „eigene Karte rendern ja/nein“, sondern:
**Wie bringt man die vorhandene Vektorkarte in die Leaflet-Hauptkarte?**

## Grundsatzentscheidung: Vektor statt Raster

Rasterkacheln für Deutschland bis z18 selbst rendern (wie das Hydranten-Overlay)
lohnt nicht: Allein z18 sind grob 38 Mio Kacheln, zusammen geschätzt
mehrere hundert GB (das Overlay hat nur 3,1 Mio fast leere Kacheln, 5,3 GB).
Vektorkacheln werden im Browser gezeichnet (MapLibre, ist schon Abhängigkeit
für den Ortsplan). Vorteile:

- **Ein Datensatz, beliebig viele Stile**: hell, dunkel, „Einsatz“, Druck –
  ersetzt CARTO Voyager, Light und Dark auf einen Schlag.
- **Stil ist frei optimierbar** (siehe unten), Änderungen ohne Neubau der Daten.
- Gleicher Stil-Baukasten wie der Ortsplan: Karte am Schirm und Ortsplan sehen gleich aus.

## Gebiet und Umschalten an der Grenze

Die Datei `basemap/de.json` ist kein Deutschland-Umriss, sondern ein **Rechteck** (PMTiles-Kopf: 5,8–15,1° O,
47,2–55,1° N), rund 60 % größer als Deutschland; es reicht bis Utrecht, Basel, Zürich, Salzburg, Innsbruck, Prag,
Stettin. Außerhalb fehlen Kacheln, die Ebene ist dort durchsichtig.

Umgesetzt (Entscheidung 29.11.): Der Bereich kommt aus dem PMTiles-Kopf, kein eigener Umriss.

| Ausschnitt | Was gezeigt wird |
| --- | --- |
| ganz im Rechteck | nur eigene Karte (kein CARTO-Abruf) |
| ragt hinaus | CARTO Voyager darunter, eigene Karte darüber; Quellenangabe nennt dann auch CARTO |

- Der Rand der eigenen Karte ist eine gerade Linie mitten im Nachbarland. Ein Schnitt genau an der Grenze geht
  mit Kacheln ohnehin nicht (bei z15 bis ~1 km daneben); Feuerwehren arbeiten auch über die Grenze.
- Später, zusammen mit der DACH-Frage: Datei mit Deutschland-Umriss plus Puffer (10–20 km) neu schneiden
  (Pipeline, betrifft auch den Ortsplan). Die Client-Logik passt sich über den Kopf von selbst an.
- Soll die eigene Karte später Standard werden, braucht es keine weitere Umschaltung: dieselbe Regel gilt.

## Auslieferung: zwei Wege

**A. Direkt per PMTiles-Bereichsanfrage** (wie Ortsplan und Hydranten-Pipeline)
- Einfach, kein neuer Dienst.
- Haken: Datei > 512 MiB wird von Cloudflare nie zwischengespeichert (BYPASS, gemessen 09.11.):
  jede Kachel ~0,1 s direkt aus R2. Für den Ortsplan egal, für flüssiges Verschieben grenzwertig.
- Kosten: R2-Leseanfragen, grob 0,36 USD je Million über das Freikontingent (Preise prüfen).

**B. Über den vorhandenen Kachel-Worker** (`tiles.openfiremap.org`, heute Hydranten-Raster)
- Worker liest aus PMTiles und liefert `/basemap/{z}/{x}/{y}.mvt` mit Kachel-Cache am Rand.
- Schnell nach dem ersten Abruf, Dateigröße egal, Statistik gibt es schon.
- Haken: Workers-Freikontingent (100.000 Anfragen/Tag, ~3 Mio/Monat) reicht bei
  CARTO-ähnlicher Last nicht; Paid-Plan grob 5 USD/Monat (Preise prüfen).

Empfehlung: im Versuch mit A starten (null Aufwand), messen, bei spürbarer
Trägheit auf B gehen. Die Client-Seite bleibt dieselbe (nur die Quell-URL ändert sich).

## Einbau in Leaflet

- MapLibre als Leaflet-Ebene über `@maplibre/maplibre-gl-leaflet`, nur nachgeladen,
  wenn die eigene Karte aktiv ist (MapLibre ist groß, Hauptbundle bleibt schlank).
- Marker, Grenzen, Auswahlrechteck bleiben Leaflet, also kein Umbau der App.
- **Größter Risikopunkt: Export.** `export.js` holt heute die Raster-Kachel-URLs selbst
  und malt sie auf eine Canvas. Für Vektor braucht es einen eigenen Weg:
  MapLibre unsichtbar im Exportformat zeichnen lassen (der Ortsplan macht genau das schon)
  und als Hintergrund nehmen. Druckkurve/S-W-Variante (#246, #250) werden dann Stilvarianten statt Bildfilter.
- Prüfen: Mobilgeräte (WebGL, Speicher), Barrierefreiheit (Kontrasttests über der Karte), Attribution (ODbL + Protomaps).

## Was man an der eigenen Karte optimieren kann

Ziel: Karte als ruhiger Untergrund für Feuerwehr-Symbole.

- Zurückhaltende Farben, damit rote Wachen/Hydranten herausstechen (keine roten Flächen, keine roten Straßen).
- Hausnummern früh und gut lesbar, Straßennamen ab z16 konsequent.
- Gebäude mit klarer Kontur, Wasserflächen (Löschwasser!) deutlich.
- Weniger POI-Rauschen (Geschäfte, Gastronomie aus), dafür Krankenhäuser, Schulen, Kliniken.
- Gleiche Stilfamilie für Bildschirm hell/dunkel und Druck (Ortsplan).
- Später möglich: Zufahrten, Feuerwehrflächen, Durchfahrtshöhen, wenn im Schema enthalten
  (Protomaps-Schema ist schlank; was fehlt, ginge nur mit eigenem Planetiler-Profil).

## Ideenliste Feuerwehr-Stil (29.11.2026, Franks Ideen, ergänzt)

Grundlage: Protomaps-Schema der Datei `basemap/de.json`, ausgelesen an Kacheln um Nürnberg (z15).
Vorhanden sind u. a. POIs `hospital`, `clinic`, `school`, `kindergarten`, `townhall`, `place_of_worship`, `police`,
`fire_station`, `pharmacy`, `fuel`, `nursing_home`, `social_facility`, `courthouse`, `prison`, `station`; Flächen
`hospital`, `school`, `kindergarten`, `university`, `industrial`, `cemetery`; Straßen mit `oneway`, `is_bridge`,
`is_tunnel`, `access`, `kind_detail` (u. a. `track`); Gewässer `river`, `stream`, `canal`, `ditch`, `drain`, `lake`,
`basin`, `swimming_pool`; Gebäude mit `addr_housenumber`, `height`.

Legende: ✅ nur Stil · 🔶 braucht OFM-Pipeline-Daten · 🔴 braucht eigenen Basiskarten-Bau (Planetiler-Profil)

**Franks Ideen**
- Schulen, Kitas hervorheben (Fläche getönt, Symbol, Name) ✅
- Krankenhäuser, Kliniken hervorheben (Fläche, „H“) ✅
- Rathaus hervorheben ✅
- Kirchen hervorheben (Orientierungspunkte) ✅
- Straßen überzeichnet wie im Ortsplan (breiter, kräftige Ränder, Namen früh) ✅
- Gewässer hervorheben (Flüsse, Bäche, Kanäle, Teiche kräftig blau, mit Namen) ✅

**Orientierung und Anfahrt**
1. Hausnummern ab z16 groß und kontrastreich ✅
2. Einbahnstraßen mit Pfeilen ✅
3. Brücken und Tunnel deutlich ✅
4. Feld- und Waldwege sichtbar, unterscheidbar (Zufahrt Wald-/Flächenbrand) ✅
5. Gesperrte Wege (Poller, Anlieger) gestrichelt ✅ (Datenlage)
6. Durchfahrtshöhe/-gewicht ✅ (28.12.2026, Wege-Datei der Pipeline, `limitLayers` in `basemap-ways-style.js`)
7. Rettungspunkte im Wald 🔶
7a. Bahnhöfe und Haltepunkte hervorheben (Symbol und Name, Orientierung und Einsatzort) ✅ (POI `station` und `halt`)
7b. Bahnstrecken deutlich, auch Straßen-/S-/U-Bahn unterscheidbar (Oberleitung: Erdung vor Löscharbeiten) ✅
7c. Bahnübergänge markieren (Anfahrt, Zugverkehr) ✅ (POI `level_crossing`); nach Sicherung ✅ (Extensions der Pipeline, siehe 23)

**Gefahren und Schutzbedarf**
8. Pflegeheime, Behinderteneinrichtungen hervorheben ✅
9. Tankstellen ✅
10. Industrie-/Gewerbegebiete getönt ✅
11. Gefängnis, Gericht, Polizei dezent ✅
12. Hohe Gebäude dunkler (Drehleiter) ✅ (Höhe oft lückenhaft)
13. Biogas, Chemie, Umspannwerke 🔴

**Löschwasser und Umgebung**
14. Gewässer nach Art gestaffelt: Fluss/See kräftig, Graben/Drainage blass ✅
15. Schwimmbecken blau sichtbar (Hinweis, keine Löschwasserstelle) ✅
16. Kein Rot in der Grundkarte, Rot gehört den Feuerwehr-Symbolen ✅

**Ruhe und Lesbarkeit**
17. POI-Rauschen raus (Bänke, Mülleimer, Gastronomie, Läden) ✅
18. Gedeckte Grundfarben ✅
19. Eigener Nachtstil (Fahrzeug-Tablet) ✅
20. Druckstil = Ortsplan-Stil (Bildschirm und Ausdruck gleich, Grundlage für Vektor-Export) ✅

**Später**
21. Gemeindegrenzen kräftiger (Zuständigkeit) 🔶 (schon in der Pipeline)
22. Hubschrauberlandeplätze an Kliniken 🔴 (Schema prüfen)
23. Bahnübergänge beschrankt/unbeschrankt unterscheiden ✅ (28.12.2026, `crossingLayers` in `basemap-ways-style.js`). OSM kennt
    `crossing:barrier` (z. B. `full`, `half`, `no`) und `crossing:light`; die Protomaps-Datei liefert nur
    `level_crossing` ohne diese Angaben. Weg: Bahnübergänge mit diesen Tags als kleine eigene Ebene aus der
    OFM-Pipeline liefern (wie Hydranten) und im Stil darüberlegen, Symbol je Art (beschrankt, Halbschranke,
    nur Licht, ungesichert).

**Vorschlag erster Stil-Durchgang:** Franks sechs Punkte plus 1, 2, 3, 7a, 7b, 8, 14, 16, 17, 18 –
alles nur Stil, keine neuen Daten. Vorgehen: vom Protomaps-Stil „light“ aus, Vorher/Nachher-Bilder an festen Orten
(Innenstadt, Dorf, Klinik, Fluss, Wald), danach Kontrastprüfung gegen die Marker-Farben.

## Reihenfolge (Stand 29.11.2026)

0. ✅ CARTO-Kacheln in den Playwright-Tests gestubbt (PR #262), CARTO angeschrieben.
1. ✅ Spike und Test-Ebene „OpenFireMap (Test)“ live (PR #263), inkl. Umschaltung am Rechteck der Datei.
2. ⏳ Gerätetests (Frank) und R2-Abrufzahlen beobachten; danach **Entscheidung Auslieferung A oder B**.
3. **Feuerwehr-Stil „OpenFireMap hell“** nach der Ideenliste oben, danach Nachtstil; CARTO-Ebenen bleiben in der Auswahl.
4. **Export-Weg für Vektor** (aus dem Ortsplan übernehmen), Kontrast- und E2E-Tests.
5. **Standard werden lassen** hinter einem Schalter (Notbremse wie Europa), erst wenn Stil und Export tragen.
6. Später: Neuschnitt der Datei (Deutschland plus Puffer oder DACH). Anspruch an den Datenstand: Für den
   Untergrund genügt ein Stand von einigen Wochen; Hydranten und Wachen kommen ohnehin live.

## Spike 29.11.2026 (PR #263, live)

Ebene „OpenFireMap (Test)“ im Ebenenmenü: Protomaps-Standardstil (hell, deutsch beschriftet, ohne POI-Symbole)
aus `basemap/de.json`, MapLibre über `@maplibre/maplibre-gl-leaflet`, nur bei Wahl nachgeladen (eigenes Modul ~62 kB
plus MapLibre-Worker). CARTO darunter nur, wenn der Ausschnitt über das Rechteck der Datei hinausragt
(zuerst Deutschland-Umriss, am selben Tag auf den Bereich aus dem PMTiles-Kopf umgestellt). Export nimmt weiter Voyager.

Messung (Playwright, Software-WebGL, kalter Browser, 1280×800):

| Ort | Abrufe Basiskarte | Daten | bereit | CARTO-Kacheln |
| --- | --- | --- | --- | --- |
| Nürnberg z16 | 14 | 0,75 MB | 4,3 s | 0 |
| Nürnberg z13 | 14 | 0,6 MB | 2,6 s | 0 |
| Berlin z11 | 14 | 1,1 MB | 2,9 s | 0 |
| Lörrach/Basel z13 (Grenze) | 14 | 0,7 MB | 2,7 s | 24 |
| Wien z14 (außerhalb) | 1 (Kopf) | 16 kB | 0,9 s | 24 |

Beobachtungen:
- Die Datei ist ein **Rechteck** (PMTiles-Kopf: 5,8–15,1° O, 47,2–55,1° N), rund 60 % größer als Deutschland:
  reicht bis Utrecht, Basel, Zürich, Salzburg, Innsbruck, Prag, Stettin. Entscheidung 29.11.: so lassen,
  CARTO nur außerhalb des Rechtecks (Bereich aus dem Kopf, kein eigener Umriss). Basel/Salzburg: 0 CARTO-Kacheln.
  Neu schneiden mit Deutschland-Umriss plus Puffer später, zusammen mit der DACH-Frage (Pipeline, betrifft Ortsplan).
- Korrektur: Die Kante bei Lörrach in der ersten Messung war kein Datenende, sondern ungeladene Kacheln.
- „bereit“ enthält Software-Rendering; auf echter Hardware schneller. Ohne Edge-Cache (Datei > 512 MiB) kostet
  jede Ansicht rund 14 Bereichsanfragen an R2 – das ist der Wert für die Entscheidung Weg A/B.
- In Deutschland lädt keine einzige CARTO-Kachel.
- Offen: echte Geräte (Handy, älterer Laptop), Bedienung im ausgeblendeten Tab, POI-Symbole (Sprite), Export.

## Offene Fragen

- Weg A (direkt aus R2, ohne Edge-Cache) oder B (Kachel-Worker mit Cache): nach den R2-Abrufzahlen.
- Erfahrungen auf echten Geräten (Android, iPhone, älterer Laptop).
- [ ] **Kartenstile von OpenFireMap und Missing Mile in einem eigenen Schritt abgleichen.**
  - Gemeinsame Regeln festlegen. Wirtschaftswege (`highway=track`) sollen in beiden Karten gleich aussehen.
    Breite, Darstellung des Belags und Verwendung von Zusatzdaten sind noch zu klären.
  - Ausnahmen für Bahnübergänge, Höhenangaben und weitere Unterschiede je Projekt aufschlüsseln.
    Die Karte von Missing Mile bleibt ohne Höhenangaben.
  - Für jedes Projekt getrennt festlegen, wie bei künftigen Stiländerungen die gemeinsamen Regeln
    und die jeweiligen Ausnahmen geprüft werden.

## Standard-Ebene (02.12.2026)

Nach den Feldtests ist „OpenFireMap“ der Standard-Hintergrund, wenn die Karte in DACHLiLu aufgeht (`default-layer.js`, sonst Voyager), „OpenFireMap · Nacht“ steht direkt darunter, CARTO folgt als Auswahl. Folgen: Jeder Kartenaufruf ohne gewählte Ebene lädt MapLibre und Bereichsanfragen an die Basiskarte (rund 14 je Ansicht, ohne Edge-Cache) statt CARTO-Kacheln; CARTO nur noch außerhalb des Rechtecks oder als Ersatz. Der Export zeichnet standardmäßig die Vektorkarte. Offen bleiben die R2-Abrufzahlen (Weg A/B), neue Hilfe-Bildschirmfotos und die Erweiterung der Basiskarte auf ganz DACHLiLu (heute Rechteck um Deutschland, Teile von AT/CH fehlen; Arbeit im Pipeline-Repo).

## Nacht-Testebene (01.12.2026)

Die zusätzliche Ebene „OpenFireMap · Nacht (Test)“ verwendet denselben Karteninhalt und dieselben Zoomstufen wie der helle Feuerwehr-Stil. Die Farben, Beschriftungen und der Einbahnpfeil sind für dunkle Flächen abgestimmt; Gemeindegrenzen werden heller gezeichnet. Am Rand und bei Fehlern dient CARTO Dark als Unterlage. Beide Testebenen exportieren im hellen OpenFireMap-Stil; Voyager dient außerhalb der Abdeckung und bei Fehlern als Ersatz. Die Ebenenwahl erfolgt manuell und bleibt im Kartenlink erhalten. Vor einer endgültigen Farbentscheidung ist ein Test auf einem gedimmten Tablet im dunklen Fahrzeug nötig.
