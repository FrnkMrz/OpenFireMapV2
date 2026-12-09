# Zukunftsnotiz: OpenFireMap Sprach-, Karten- & Hilfe-Assistent (KI)

Stand: 2026-12-08 (v0.12.0) · Status: **Stufe 0, Stufe 1, Stufe 1b und Stufe-2-Prototyp (`?voice=1`) auf `main` umgesetzt**; als Nächstes folgen Praxistest, Ausbau der Eval-Suite (Stufe 3) und perspektivisch lokale Modelle (Stufe 4).

Verlauf: erste Fassung #326, nachgeschärft in #327 (Datenschutz-Grenzen, Einsatz-Abgrenzung, Reihenfolge „erst ohne KI“), aktualisiert nach #329–#335 auf **Voice-First & Simplicity**, und auf den finalen `v0.12.0`-Stand (#337–#346) nachgezogen.

> **Leitprinzip: Simplicity & Voice-First statt „AI-Slop“.**  
> Kein aufgeklebtes Chat-Fenster, kein Tippen auf der Karte, keine Textwände. Der eigentliche Mehrwert ist **Spracheingabe über einen einzigen schlichten Mikrofon-Knopf**: kurz sprechen, die Karte führt echte, deterministische Funktionen sofort aus — sauber, schnell, nachprüfbar, datenschutzfreundlich und per CI testbar.

> **Reihenfolge: erst deterministisch, dann KI.**  
> Fast alle Funktionen unten (Filter, „ohne Foto“, „ohne Durchmesser“, Tag-Helfer, Schlauchleitung aus dem Popup) brauchen **kein Sprachmodell**. Sie werden zuerst als normale Kartenfunktionen gebaut: billiger, offline nutzbar, testbar, ohne Datenschutz- und Haftungsfragen. Der Assistent kommt erst danach als **optionale Bedienschicht** über diese Funktionen — er ruft nur auf, was es ohne ihn schon gibt.

---

## 1. Abgrenzung: Durchdachte Anwendung statt AI-Slop

| AI-Slop (bewusst vermeiden) | OpenFireMap-Assistent |
|---|---|
| Lange Textwände im Chat-Fenster | **Voice-First & Map-First:** Ein schlichter Mikrofon-Knopf (plus 1-Zeilen-Transkript zum Korrigieren), kein Chat-Verlauf; die **Karte selbst** ist das Ergebnis (Zoom, Markierung, Route, Distanzlinie, Foto-Popup, 2–3 klickbare Aktions-Chips) |
| LLM „erinnert“ sich an Orte oder Hydranten | **Strikte Fakten-Trennung:** Das LLM darf **nie** Daten oder Zahlen erfinden — es ruft ausschließlich deterministische App-Tools auf |
| Schickt GPS-Standort & Chat-Verlauf ungefragt an fremde Server | **Datensparsamkeit:** Exakte GPS-Koordinaten gehen nicht ans Modell (Platzhalter `"user_location"`, `"current_bbox"`); was trotzdem den Browser verlässt, wird offen benannt (siehe Abschnitt 3 und 5) |
| Beantwortet alles (Einsatztaktik, Medizin, VS-NfD) | **Klare Grenzen:** Nur OpenFireMap, Wasserentnahmestellen, OSM-Tagging & `open-object-photos` — keine Einsatztaktik, keine medizinischen Tipps, **niemals VS-NfD-Daten** (z. B. keine BOS-Digitalfunk-Rufgruppen) |
| Ungetestete Prompts | **Automatisierte Eval-Suite:** 30–50 reale Feuerwehr-Testfragen (Tool-Wahl, Halluzinations-Check, Datenschutz-Check) |

---

## 2. Geplante Kernfunktionen (echter Feuerwehr-Mehrwert)

Spalte „ohne KI“: Was davon als normale Kartenfunktion zuerst gebaut wird.

### A. Mit der Karte reden (Sprache & Text – Übung, Planung, Vorbereitung)
- *„Wo ist der nächste Unterflurhydrant mit mindestens DN 100?“* → Karte zoomt hin, zeigt Entfernung + Richtung + ggf. direkt das `open-object-photos`-Foto. **Ohne KI:** Filter nach Art und Durchmesser.
- *„Zeig mir alle Saugstellen und Löschwasserteiche im Umkreis von 2 km.“* → Filtert und hebt Treffer hervor. **Ohne KI:** Ebenen-/Radius-Filter.
- *„Springe zu Musterstraße 1 in Musterdorf und schalte Satellit + 100-m-Radius an.“* → Steuert Geocoding & Layer in einem Schritt. **Ohne KI:** gibt es heute schon (Suche, Ebenenmenü).
- *„Teile meine aktuelle Position als Karte.“* → Erzeugt ein kompaktes Kartenbild (PNG) der aktuellen Position samt Link zur Geoposition zum direkten Verschicken über den Teilen-Dialog (z. B. WhatsApp). **Ohne KI:** bestehender Karten-Export + `navigator.share({ files, url, text })` (noch als 1-Klick-Aktion zu bauen).

Zielgruppe ist **Übung, Einsatzvorbereitung und Datenpflege**, nicht der laufende Einsatz (siehe Abschnitt 5).

### B. Wasserförderung über lange Wegstrecken (`plan_water_supply` – **Stufe 1 erledigt**)
- Rechenkern, BRouter-Feuerwehrprofile, Terrarium-Höhenprofil, Tool-Schema (`WATER_SUPPLY_TOOL_SCHEMA`), `SYSTEM_PROMPT_SNIPPET` und deterministischer Antwort-Formatierer (`formatPlanSummary`) liegen in **`src/js/water-supply/`** (Prototyp `/relay/`, siehe `docs/water-supply.md` und `planning/schlauchleitung-rechner-konzept.md`, #323).
- **Integration in die Hauptkarte (`index.html`):** erledigt (#334, `src/js/water-supply/map-relay.js`) als lazy-loaded Panel über Hydranten-/Saugstellen-Popups (*„Schlauchleitung von hier“*); das Sprachkommando ruft später genau diese Logik auf.

### C. Vergleich möglicher Wasserentnahmestellen (`compare_water_sources` – **Stufe 1 erledigt**)
- Nutzer nennt einen Zielort (Übungsobjekt, Einsatzplanung), z. B. *„Übung am Gasthaus in Weißenbach“*. OpenFireMap liest umliegende Hydranten, Saugstellen, Löschwasserteiche und Zisternen aus den Kartendaten (Pipeline / Overpass), lässt die nächsten 3–5 Kandidaten durch `planWaterSupply()` (BRouter + Höhenprofil + FwDV-Hydraulik) laufen und **stellt sie nebeneinander**:
  - Anzahl rechnerisch benötigter Pumpen, B-Schlauchbedarf, Höhenmeter
  - Durchmesser (DN) / Art der Entnahmestelle, **sofern in OSM eingetragen**
  - Link zum `open-object-photos`-Foto, falls vorhanden
- **Bewusst ein Vergleich, keine Empfehlung „der besten Stelle“:** Die Auswahl der Wasserentnahmestelle ist Einsatztaktik und bleibt beim Menschen. Sortiert wird nur nach nachvollziehbaren Rechengrößen (Pumpen, Schlauchlänge).
- **Datenlage ehrlich zeigen:** Durchmesser ist in OSM nur teilweise, Ergiebigkeit (`flow_rate`) nur selten eingetragen. Fehlende Angaben werden als „unbekannt“ angezeigt und nie geschätzt; nach Ergiebigkeit wird nicht gereiht.
- **Ohne KI:** erledigt (#335, `src/js/water-supply/compare.js` + `COMPARE_WATER_SOURCES_TOOL_SCHEMA` + Panel-UI).

### D. Datenpflege & Qualitätssicherung für Feuerwehren
- *„Welche Hydranten in meinem Kartenausschnitt haben noch **kein Foto**?“* → Kombiniert OSM-Hydranten mit `open-object-photos` und markiert genau die Lücken für die nächste Foto-Runde der Wehr / Jugendfeuerwehr. **Ohne KI:** erledigt (#329/#332, `src/js/photos/photo-gaps.js` und `photo-gaps-mode.js`).
- *„Welche Hydranten hier haben keine Durchmesser-Angabe (`diameter`)?“* → Sofortiges Datenqualitäts-Audit für OSM-Mapper. **Ohne KI:** Filter-Logik (`find_objects`) analog zu „ohne Foto“ (noch offen).

### E. Interaktive OSM- & OpenFireMap-Hilfe
- *„Was bedeutet der blaue Kreis mit H80?“* → Kurze Erklärung + Legenden-Symbol. **Ohne KI:** `/symbols/` und Hilfe-Suche.
- *„Ich habe einen roten Überflurhydranten mit 100er Leitung an der Hauptstraße – wie trage ich den in OSM ein?“* → Erzeugt die passenden, validierten OSM-Tags (`emergency=fire_hydrant`, `fire_hydrant:type=pillar`, `fire_hydrant:diameter=100`) zum Kopieren + Link zur Hilfe. **Ohne KI:** Tag-Helfer als kleines Formular (Art, Durchmesser, Lage → Tags).
- *„Wie laden wir als Feuerwehr Fotos hoch?“* → Verlinkt direkt auf `open-object-photos` + erklärt den Ablauf in 3 Sätzen.

---

## 3. Architektur: Deterministischer Kern + LLM nur als Übersetzer

```text
Nutzer (1 Mikrofon-Knopf, Push-to-Talk / Tipp-an-aus; 1-Zeilen-Text nur als Korrektur-Fallback)
   ↓  (kurzes WebM/Opus-Audio via MediaRecorder — oder Text bei Korrektur; kein exaktes GPS)
OpenFireMap Voice-UI (Browser, komplett optional / lazy-loaded, kein Chat-Fenster)
   ↓  (nur Audio/Frage + minimaler Kontext: Sprache, Zoom/Modus)
Schlanker Proxy (Cloudflare Worker: feste Prompts/Schemas serverseitig, austauschbarer Provider-Adapter, Rate-Limit + Tagesbudget, kein Audio-/Prompt-Logging, kein API-Key im Client)
   ↓
Spracherkennung + schnelles LLM mit Tool-Calling (im Worker umschaltbar: Option 1 Google Gemini Flash [natives Audio + Tool-Call in 1 Request] · Option 2 Cloudflare Workers AI [Whisper + LLM im bestehenden CF-Account, Zielkandidat] · optional EU-Anbieter wie Mistral; perspektivisch Whisper/WebLLM lokal)
   ↓  (Transkript + strukturierter JSON-Tool-Aufruf in einem Durchlauf)
Lokale Tool-Engine im Browser:
   ├── find_objects            (OSM-Daten aus OpenFireMap-Pipeline / Overpass)
   ├── get_photos              (open-object-photos Reader)
   ├── plan_water_supply       (vorhanden: src/js/water-supply/)
   ├── compare_water_sources   (vorhanden: src/js/water-supply/compare.js)
   ├── map_control             (Zoom, Layer, Highlight, Foto-Lücken-Modus)
   └── search_help / osm_tag_helper (statische Hilfe-Markdowns in help/)
   ↓  (echte Fakten + Aktionen)
Karte aktualisiert sich + 1-Zeilen-Transkript + kompakte deterministische Ergebniskarte (Fast-Path ohne 2. LLM-Runde)
```

### Zentrale Architektur-Details
1. **Standort-Platzhalter:** Sagt der Nutzer *„nächster Hydrant von hier“*, erzeugt das LLM `find_objects({ type: "fire_hydrant", anchor: "user_location" })`; erst der Browser löst `"user_location"` lokal auf. **Grenzen dieses Schutzes:**
   - Er hält nur, solange die **Tool-Ergebnisse nicht ans Modell zurückgehen**. Treffer mit Adressen, Koordinaten oder Entfernungen verraten den Standort ebenso. Darum ist der Fast-Path (Punkt 2) für Ortsabfragen **Pflicht**, nicht Optimierung: Ergebnisse werden im Browser gerendert, das Modell sieht sie nicht.
   - Nennt der Nutzer selbst eine Adresse oder einen Ort, geht dieser Text (bzw. das Audio) natürlich ans Modell.
2. **Fast-Path ohne zweite LLM-Runde:** Bei Kartenbefehlen, Ortsabfragen, `plan_water_supply` und `compare_water_sources` rendert der Browser das Ergebnis direkt deterministisch (z. B. über `formatPlanSummary`) + 2–3 klickbare Aktions-Chips (`[📍 Hinzoomen]`, `[📸 Foto]`, `[🔁 Doppel-B]`, `[📄 DIN-A4]`). Nebenbei: kürzere Reaktionszeit und halbe API-Kosten.
3. **Spracheingabe (Voice-First, Provider-Auswahl & Vergleich):**
   - **Standard (Stufe 2): Transkription + Tool-Calling über denselben Worker.** Der Browser nimmt per `MediaRecorder` ein kurzes WebM/Opus-Audio auf (wenige KB für 3–5 s, Safari-Fallback MP4/AAC) und sendet es an den Proxy. Der Worker kapselt den Anbieter über eine kleine Provider-Schnittstelle, sodass **beide Ziel-Optionen direkt im Vergleich getestet** werden können (Qualität bei deutschen Feuerwehrbegriffen wie *Unterflurhydrant, DN 100, Doppel-B, Saugstelle*, Latenz, Kosten):
     - **Option 1 — Google Gemini API (z. B. Gemini Flash):** Natives Audio-Input + Tool-Calling in **einem einzigen Request** (kein separates STT nötig), sehr schnell und günstig zum Testen/Vergleichen. *(Für öffentlichen Live-Betrieb Drittland-Hinweis beachten bzw. auf Option 2/EU wechseln.)*
     - **Option 2 — Cloudflare Workers AI (Zielkandidat für später):** Whisper + schnelles Tool-Calling-Modell direkt im bestehenden Cloudflare-Account (kein zusätzlicher Anbieter/Account, großzügiges tägliches Free-Tier, dieselbe Infrastruktur wie R2).
     - **Optional erweiterbar:** Weitere EU-Anbieter (z. B. Mistral) lassen sich über denselben Adapter ohne Frontend-Änderung ergänzen.
   - **Perspektive (Stufe 4): 100 % lokal im Browser** (Whisper via WebGPU/WASM). Audio verlässt das Gerät gar nicht; für den Start wegen 40–150 MB Modell-Download und Handy-Performance noch zu schwer. Durch eine saubere `speechInput`-Schnittstelle später 1:1 nachrüstbar.
   - **Bewusst nicht als Standard: Browser Web Speech API** — schickt Audio in Chrome an Google / in Safari an Apple, fehlt in Firefox und erkennt Fachbegriffe/Ortsnamen schlechter.
4. **Serverseitige Prompts & Kostenbremse im Worker:** System-Prompt und Tool-Definitionen liegen im Worker (nicht manipulierbar vom Client), ergänzt um Rate-Limit pro IP, globales Tagesbudget und niedriges `max_tokens`-Limit (~250–400 Tokens reichen für einen Tool-Call).
5. **Weitere externe Dienste:** `plan_water_supply` und `compare_water_sources` nutzen heute schon BRouter (`brouter.de`), Photon (`photon.komoot.io`), OSRM (`router.project-osrm.org`) und Terrarium-Höhenkacheln (AWS S3). Diese Anfragen enthalten Koordinaten bzw. Kachelnummern des Einsatzgebiets — unabhängig vom LLM. Sie gehören in dieselbe Datenschutz-Aufstellung.
6. **Wissensbasis ohne Overengineering:** Die Hilfe-Texte aus `help/` und OSM-Tagging-Regeln passen kompakt in eine lokale Suche bzw. gecachten System-Prompt — keine Vektor-Datenbank nötig.

---

## 4. Stufenmodell für die spätere Umsetzung

| Stufe | Inhalt | Stand / Aufwand |
|---|---|---|
| **Stufe 0 (erledigt)** | Deterministischer Schlauchleitungs-Kern (`src/js/water-supply/`), Tool-Schema (`tool-schema.js`) und Prototyp `/relay/` | erledigt (#323) |
| **Stufe 1: Deterministische Kartenfunktionen (ohne KI, erledigt)** | Schlauchleitung im Hydranten-/Wasserstellen-Tooltip (#334), direkter PNG-Teilen- & DIN-A4-PDF-Export im Hauptkarten-Panel (#345), URL-Fragment-Übergabe & Grundkarten-Wahl auf `/relay/` (#342), `compare_water_sources` (#335), Foto-Lücken-Modus „ohne Foto“ + Export + Hilfe (#329/#332/#338/#343), interaktiver `osm_tag_helper` auf `/symbols/` (#337), schlanke 1-Zeilen-Status-Pille (#341). *(Hinweis: Ein dauerhafter Filter-Button im Ebenen-Menü wurde nach Praxistest bewusst weggelassen; die reine Filter-/Suchlogik liegt in `src/js/assistant/find-objects.js` und `src/js/water-filter.js`.)* | erledigt (v0.12.0) |
| **Stufe 1b: KI-Vorbereitung im Repo (erledigt)** | Zentrale Tool-Registry (`src/js/assistant/registry.js`), `find-objects.js`, `osm-tags.js`, `speech.js`, Fast-Path-Vertrag und Unit-Tests | erledigt (#340) |
| **Stufe 2: Voice-First KI-Prototyp (erledigt, hinter `?voice=1`)** | 1 Mikrofon-Knopf (`src/js/assistant/voice-ui.js`, lazy-loaded, Auto-Hide-UI, Multi-Tool-Ketten, Folgekontext, Wasserstellen-Übersicht), Cloudflare-Worker-Proxy mit umschaltbarem Provider (**Gemini Flash** / **Cloudflare Workers AI**), `VOICE_TEST_TOKEN`-Schutz, serverseitige Prompts/Schemas, Rate-Limit, Fast-Path ohne 2. LLM-Runde, CSP & Datenschutzerklärung | erledigt (#340, #344) |
| **Stufe 3: Qualität & Evals (nächster Schritt)** | Eval-Suite mit 30–50 realen Feuerwehr-Fragen in der CI (deterministisch mit aufgezeichneten Modell-Antworten); echte Modell-Läufe manuell bzw. nächtlich mit Secret | offen |
| **Stufe 4: Zukunft (100 % lokal)** | Wechsel/Fallback auf **WebGPU / WebLLM** + lokales **Whisper (WebGPU/WASM)** → kein Proxy, 0 € Kosten, offlinefähig | offen (dank fester Schnittstellen 1:1 austauschbar) |

---

## 5. Sicherheits-, Datenschutz- & Rechts-Leitplanken

- **Kein Einsatzmittel:** Zielgruppe sind Übung, Einsatzvorbereitung, Ausbildung und Datenpflege. Der Assistent wird **nicht** für den laufenden Einsatz beworben („im Fahrzeug“), gibt keine taktischen Empfehlungen (welche Entnahmestelle, wie viele Pumpen einsetzen) und ersetzt keine Ortskenntnis, Hydrantenpläne oder das Einsatzleitsystem. Berechnungen werden als **Rechenhilfe mit Annahmen** angezeigt.
- **Datenschutzerklärung (`datenschutz/index.html`):** Bei Einführung des Proxys im selben PR dokumentieren: Anbieter und Hosting (EU bevorzugt; bei US-Anbietern Drittland-Hinweis), was genau übertragen wird (kurze Sprachaufnahme bzw. Fragetext inkl. selbst genannter Orte, Sprache/Zoom), keine Speicherung von Audio oder Prompts, Funktion erst nach aktivem Mikrofon-Klick und einmaliger Einwilligung. Dazu die externen Routing-/Höhendienste aus Abschnitt 3.
- **Keine VS-NfD-Daten:** Niemals BOS-Digitalfunk-Rufgruppen oder interne Dienstpläne in OpenFireMap oder in den Assistenten aufnehmen.
- **Klarer Hinweis & Quellenpflicht:** *„Bedien- und Orientierungshilfe (KI) – kein amtliches Einsatzleitsystem. Alle Objektangaben stammen aus OpenStreetMap / offenen Fotoverzeichnissen und können unvollständig oder veraltet sein.“* Jedes genannte Objekt zeigt seine Quelle; finden die Tools nichts, meldet der Assistent klar *„Keine passenden Einträge gefunden“*.
- **Kostenbremse:** Strikte Rate-Limits pro IP und kurze `max_tokens`-Grenzen im Proxy.
- **Progressive Enhancement:** Die Karte bleibt zu 100 % ohne KI und ohne Proxy benutzbar; jede Assistenten-Funktion hat ein Gegenstück ohne KI (Stufe 1).
- **Beispiele in Doku und Evals:** erfundene Adressen (Musterstraße/Musterdorf) oder öffentliche Orte (z. B. Gasthaus, Feuerwehrhaus), keine realen Privatanschriften im öffentlichen Repo.
