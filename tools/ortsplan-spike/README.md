# Ortsplan: lokale Prüfdaten

Der Ortsplan selbst liegt in der App (`src/js/ortsplan/`, Seite `/ortsplan/`). Hier bleiben die Skripte, die lokale Prüfdaten holen
(`extract-area.mjs`, `oneway-data.mjs`), und das Messprotokoll zur Grundkarte auf R2.

**Starten:** im Wurzelverzeichnis `npm install` und `npm run dev` (Port 5173). Mit `?area=<name>` liest der Editor die Dateien aus
`tools/ortsplan-spike/data/` über `/ortsplan-data/` (nur im Dev-Server), zum Beispiel `http://localhost:5173/ortsplan/?area=nuernberger-land`.
Ohne `area=` gelten die Quellen der Pipeline-Domain.

**Prüfen:** Vitest unter `test/ortsplan/`, Browser-Tests in `tests/ortsplan.spec.js` (laufen ohne Netz mit einer winzigen Basiskarte aus
`tests/helpers/ortsplan-stub.mjs`). Die früheren Browser-Skripte dieses Ordners gehörten zum alten Assistenten und sind entfallen.

## Bausteine

- Alle Maße des Stils (`style.js`) sind **Millimeter auf dem Papier**. Aus dem Druckmaßstab wird die Zoomstufe berechnet, bei der ein CSS-Pixel
  genau diese Größe hat. `sheetmap.js` benutzt denselben Baustein für die Vorschau und den Druck (dort nur mit höherer Pixeldichte).
- `design.js` ist der ganze Zustand eines Plans (Papier, Ausschnitt, Texte, Lage aller Objekte, Vorlagen) und schreibt und liest den Link.
- `sheet.js` zeichnet alles über der Karte, in der Vorschau und im PDF mit demselben Code. `editor.js` ist die Bedienung dazu.
- `snap.js` ist das Einrasten, `qr.js` der QR-Code samt Link, `indexblock.js` und `paginate.js` das Straßenverzeichnis.

## Daten holen (nach `data/`, wird nicht eingecheckt)

```bash
mkdir -p data && cd data
# Grundkarte (Protomaps-Build, Ausschnitt Neunkirchen am Sand); aktuelles Datum aus https://build-metadata.protomaps.dev/builds.json
pmtiles extract https://build.protomaps.com/<JJJJMMTT>.pmtiles nuernberger-land.pmtiles --bbox=11.28,49.49,11.41,49.58
# Feuerwehr-Objekte und Gemeindegrenzen aus der OpenFireMap-Pipeline
pmtiles extract https://pipeline.openfiremap.org/openfiremap.pmtiles ofm.pmtiles --bbox=11.28,49.49,11.41,49.58 --minzoom=12
```

Einbahn-Pfeile (Richtung aus OSM, nicht aus den Kacheln; die Pfeil-Punkte rechnet `oneway.js` aus den Linien, Abstand in Papier-Millimetern):

```bash
node oneway-data.mjs    # schreibt data/oneway.geojson (Overpass, gleicher Ausschnitt)
```

Die Richtung der Linien in den Protomaps-Kacheln ist nicht verlässlich: Beim Zusammenfassen kehrt der Kachelbau einzelne Linien um (Stichprobe: 2 von 472 Abschnitten verkehrt). Ein Pfeil gegen die Fahrtrichtung wäre auf einem Feuerwehrplan gefährlich, deshalb kommt die Richtung aus OSM (Knotenreihenfolge, bei `oneway=-1` umgekehrt, Kreisverkehr implizit). Für den Betrieb sollte der Builder der Pipeline eine eigene Einbahn-Ebene mit gesicherter Richtung liefern.

Weiterer Ort (Grundkarte und Feuerwehr-Ebenen für einen Kreis um einen Punkt, Standard 6 km):

```bash
node extract-area.mjs lauf 49.5120 11.2780 6 "Lauf an der Pegnitz"
# danach: /ortsplan/?area=lauf
```

## Messung: Grundkarte auf R2 (09.11.2026)

Frage: Wie schnell entsteht das Blatt, wenn die Grundkarte (Protomaps-PMTiles) aus R2 hinter der Pipeline-Domain kommt statt von der Platte, und was heißt die Grenze von 512 MiB des Cloudflare-Caches? Dazu ein Messskript `r2bench.mjs` (inzwischen entfallen) (Seite von `localhost:5173`, weil R2-CORS nur diese Herkunft erlaubt; `base=…` lädt die Karte aus einem Test-Pfad der Pipeline-Domain, andere Adressen lehnt `main.js` ab). Drei Testdateien aus dem Gebiet Franken: 58,6 MB (Nürnberger Land), 494,6 MB (471,7 MiB, knapp unter dem Limit) und 1,05 GB (1005 MiB, darüber), hochgeladen mit demselben `Cache-Control` wie die Pipeline-Dateien und nach der Messung wieder gelöscht. Blatt A3 quer, 1:5000, 96 dpi, headless Chromium im Heimnetz, je Lauf ein neuer Browser-Kontext (kein HTTP-Cache).

| Quelle | Cache der Kante | Antwortzeit je Bereichsanfrage (Median / 95 %) | Blatt fertig nach |
|---|---|---|---|
| Platte | – | 1 ms | 4,7–5,7 s |
| 58,6 MB | erster Abruf MISS, danach HIT | 18–55 ms / ~66 ms | 7,7 s (kalt), danach 4,8 s |
| 494,6 MB | erster Abruf MISS, danach HIT | 19–32 ms / ~50 ms | **24,5 s (kalt)**, danach 4,6–4,8 s |
| 1,05 GB | immer BYPASS (über 512 MiB nicht im Cache) | 103–154 ms / 147–249 ms | 4,9–6,0 s (kein Kaltstart) |

Befunde:
- **Ein Blatt braucht nur 10–11 Bereichsanfragen (zusammen etwa 0,1 MB)**, die Karte besteht aus wenigen Vektorkacheln. Auch ohne Cache (BYPASS, jede Anfrage geht an R2) kostet das nur etwa 0,1 s je Anfrage, im Ganzen 0,2–1,3 s mehr als von der Platte.
- **Cache-Treffer sind schnell (20–55 ms), aber der erste Abruf je Rechenzentrum füllt die ganze Datei in den Cache:** +3 s bei 58 MB, +20 s bei 495 MB. Je größer die Datei unter dem Limit, desto länger der Kaltstart (Grund für die kleinen Pipeline-Dateien).
- **Dateien über 512 MiB werden nie gecacht**, haben dafür keinen Kaltstart. Für ein Blatt reicht das; Cloudflare berechnet R2-Lesevorgänge (Klasse B) einzeln, bei 11 je Blatt vernachlässigbar.
- **Der Cache gilt nur für Pfade, die die Cloudflare-Regel der Domain erfasst:** gleiche Dateien unter einem frischen Pfad (`ortsplan-test/`) blieben auch klein BYPASS, unter `eu/` wurden sie gecacht. Eine Basiskarte braucht also einen Pfad mit Cache-Regel oder eine neue Regel.
- Einmal lieferte der erste Lauf der 1-GB-Datei eine Antwort ohne Bereich (rund 1 GB übertragen); in drei weiteren Läufen nicht mehr reproduzierbar, aber ein Grund, die Datei beim echten Betrieb im Auge zu behalten.

Schluss für die Entscheidung „eine Gesamtkarte auf R2 ja/nein“: Eine einzelne Multi-GB-Datei ohne Cache ist für den Ortsplan brauchbar (etwa 0,1 s je Anfrage mehr, kein Kaltstart) und die einfachste Lösung; Aufteilen auf Dateien bis etwa 200 MiB mit Cache-Treffern bringt 20–50 ms je Anfrage, kostet aber je Rechenzentrum einen Kaltstart von einigen Sekunden und mehr Pflege. Gemessen wurde von einem Ort, an einem Tag.
