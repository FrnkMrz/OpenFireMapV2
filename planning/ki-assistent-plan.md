# Zukunftsnotiz: OpenFireMap Sprach-, Karten- & Hilfe-Assistent (KI)

Stand: 2026-12-08 · Status: **Zukunftsnotiz / Konzept** (noch nicht umgesetzt; Vorarbeiten für das erste Tool `plan_water_supply` existieren bereits in `src/js/water-supply/` und `/relay/`).

Verlauf: erste Fassung #326, nachgeschärft in #327 (Datenschutz-Grenzen, Einsatz-Abgrenzung, Reihenfolge „erst ohne KI“).

> **Leitprinzip: Kein „AI-Slop“.**  
> Kein aufgeklebtes Chat-Fenster, das Textwände ausspuckt oder Hydranten rät. Der Assistent ist eine **präzise Sprach- und Hilfeschnittstelle für echte, deterministische Kartendaten**: kurz, schnell, nachprüfbar, datenschutzfreundlich und komplett per CI testbar.

> **Reihenfolge: erst deterministisch, dann KI.**  
> Fast alle Funktionen unten (Filter, „ohne Foto“, „ohne Durchmesser“, Tag-Helfer, Schlauchleitung aus dem Popup) brauchen **kein Sprachmodell**. Sie werden zuerst als normale Kartenfunktionen gebaut: billiger, offline nutzbar, testbar, ohne Datenschutz- und Haftungsfragen. Der Assistent kommt erst danach als **optionale Bedienschicht** über diese Funktionen — er ruft nur auf, was es ohne ihn schon gibt.

---

## 1. Abgrenzung: Durchdachte Anwendung statt AI-Slop

| AI-Slop (bewusst vermeiden) | OpenFireMap-Assistent |
|---|---|
| Lange Textwände im Chat-Fenster | **Map-First:** Antwort hat max. 1–3 Sätze; die **Karte selbst** ist das Ergebnis (Zoom, Markierung, Route, Distanzlinie, Foto-Popup, klickbare Aktions-Chips) |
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

Zielgruppe ist **Übung, Einsatzvorbereitung und Datenpflege**, nicht der laufende Einsatz (siehe Abschnitt 5).

### B. Wasserförderung über lange Wegstrecken (`plan_water_supply` – **Vorarbeit bereits im Repo**)
- Rechenkern, BRouter-Feuerwehrprofile, Terrarium-Höhenprofil, Tool-Schema (`WATER_SUPPLY_TOOL_SCHEMA`), `SYSTEM_PROMPT_SNIPPET` und deterministischer Antwort-Formatierer (`formatPlanSummary`) liegen bereits fertig in **`src/js/water-supply/`** (Prototyp unter `/relay/`, siehe auch `docs/water-supply.md` und `planning/schlauchleitung-rechner-konzept.md`).
- **Spätere Integration in die Hauptkarte (`index.html`):** zuerst **ohne KI** als lazy-loaded Panel, aufrufbar über Hydranten-/Saugstellen-Popups (*„Schlauchleitung von hier“*); das Sprach-/Chat-Kommando kommt erst danach dazu.

### C. Vergleich möglicher Wasserentnahmestellen (`compare_water_sources`)
- Nutzer nennt einen Zielort (Übungsobjekt, Einsatzplanung), z. B. *„Übung am Gasthaus in Weißenbach“*. OpenFireMap liest umliegende Hydranten, Saugstellen, Löschwasserteiche und Zisternen aus den Kartendaten (Pipeline / Overpass), lässt die nächsten 3–5 Kandidaten durch `planWaterSupply()` (BRouter + Höhenprofil + FwDV-Hydraulik) laufen und **stellt sie nebeneinander**:
  - Anzahl rechnerisch benötigter Pumpen, B-Schlauchbedarf, Höhenmeter
  - Durchmesser (DN) / Art der Entnahmestelle, **sofern in OSM eingetragen**
  - Link zum `open-object-photos`-Foto, falls vorhanden
- **Bewusst ein Vergleich, keine Empfehlung „der besten Stelle“:** Die Auswahl der Wasserentnahmestelle ist Einsatztaktik und bleibt beim Menschen. Sortiert wird nur nach nachvollziehbaren Rechengrößen (Pumpen, Schlauchlänge).
- **Datenlage ehrlich zeigen:** Durchmesser ist in OSM nur teilweise, Ergiebigkeit (`flow_rate`) nur selten eingetragen. Fehlende Angaben werden als „unbekannt“ angezeigt und nie geschätzt; nach Ergiebigkeit wird nicht gereiht.
- **Ohne KI:** als Knopf „Wasserentnahmestellen vergleichen“ im Schlauchleitungs-Panel.

### D. Datenpflege & Qualitätssicherung für Feuerwehren
- *„Welche Hydranten in meinem Kartenausschnitt haben noch **kein Foto**?“* → Kombiniert OSM-Hydranten mit `open-object-photos` und markiert genau die Lücken für die nächste Foto-Runde der Wehr / Jugendfeuerwehr. **Ohne KI:** Checkliste „ohne Foto“ als Kartenansicht (eigener Plan in Arbeit).
- *„Welche Hydranten hier haben keine Durchmesser-Angabe (`diameter`)?“* → Sofortiges Datenqualitäts-Audit für OSM-Mapper. **Ohne KI:** gleicher Filter wie „ohne Foto“.

### E. Interaktive OSM- & OpenFireMap-Hilfe
- *„Was bedeutet der blaue Kreis mit H80?“* → Kurze Erklärung + Legenden-Symbol. **Ohne KI:** `/symbols/` und Hilfe-Suche.
- *„Ich habe einen roten Überflurhydranten mit 100er Leitung an der Hauptstraße – wie trage ich den in OSM ein?“* → Erzeugt die passenden, validierten OSM-Tags (`emergency=fire_hydrant`, `fire_hydrant:type=pillar`, `fire_hydrant:diameter=100`) zum Kopieren + Link zur Hilfe. **Ohne KI:** Tag-Helfer als kleines Formular (Art, Durchmesser, Lage → Tags).
- *„Wie laden wir als Feuerwehr Fotos hoch?“* → Verlinkt direkt auf `open-object-photos` + erklärt den Ablauf in 3 Sätzen.

---

## 3. Architektur: Deterministischer Kern + LLM nur als Übersetzer

```text
Nutzer (Texteingabe; Sprache nur mit lokaler Erkennung, siehe unten)
   ↓
OpenFireMap Chat-UI (Browser, komplett optional / lazy-loaded)
   ↓  (nur Frage + grober Kontext — kein exaktes GPS)
Schlanker Proxy (z. B. Cloudflare Worker: Rate-Limit, kein Prompt-Logging, kein API-Key im Client)
   ↓
Schnelles LLM mit Tool-Calling (bevorzugt EU-Anbieter, z. B. Mistral; perspektivisch WebLLM lokal)
   ↓  (strukturierter JSON-Tool-Aufruf)
Lokale Tool-Engine im Browser:
   ├── find_objects            (OSM-Daten aus OpenFireMap-Pipeline / Overpass)
   ├── get_photos              (open-object-photos Reader)
   ├── plan_water_supply       (bereits vorhanden: src/js/water-supply/)
   ├── compare_water_sources   (Kombination aus find_objects + plan_water_supply)
   ├── map_control             (Zoom, Layer, Highlight)
   └── search_help / osm_tag_helper (statische Hilfe-Markdowns in help/)
   ↓  (echte Fakten + Aktionen)
Karte aktualisiert sich + kurze deterministische Ergebniskarte (Fast-Path ohne 2. LLM-Runde)
```

### Zentrale Architektur-Details
1. **Standort-Platzhalter:** Sagt der Nutzer *„nächster Hydrant von hier“*, erzeugt das LLM `find_objects({ type: "fire_hydrant", anchor: "user_location" })`; erst der Browser löst `"user_location"` lokal auf. **Grenzen dieses Schutzes:**
   - Er hält nur, solange die **Tool-Ergebnisse nicht ans Modell zurückgehen**. Treffer mit Adressen, Koordinaten oder Entfernungen verraten den Standort ebenso. Darum ist der Fast-Path (Punkt 2) für Ortsabfragen **Pflicht**, nicht Optimierung: Ergebnisse werden im Browser gerendert, das Modell sieht sie nicht.
   - Nennt der Nutzer selbst eine Adresse oder einen Ort, geht dieser Text natürlich ans Modell.
2. **Fast-Path ohne zweite LLM-Runde:** Bei Kartenbefehlen, Ortsabfragen und `plan_water_supply` rendert der Browser das Ergebnis direkt deterministisch (z. B. über `formatPlanSummary`) + klickbare Aktions-Chips (`[📍 Hinzoomen]`, `[📸 Foto]`, `[🔁 Doppel-B]`, `[📄 DIN-A4]`). Nebenbei: kürzere Reaktionszeit und halbe API-Kosten.
3. **Spracheingabe:** Die Web Speech API schickt die Aufnahme in Chrome an Google-Server (in Safari an Apple). Das passt nicht zum Datenschutz-Ziel. Darum: zuerst **nur Texteingabe**; Sprache erst mit lokaler Erkennung (z. B. Whisper per WebGPU/WASM) oder klar gekennzeichnet als „Spracherkennung durch Browser-Anbieter“ mit eigener Einwilligung.
4. **Weitere externe Dienste:** `plan_water_supply` nutzt heute schon BRouter (`brouter.de`), Photon (`photon.komoot.io`), OSRM (`router.project-osrm.org`) und Terrarium-Höhenkacheln (AWS S3). Diese Anfragen enthalten Koordinaten bzw. Kachelnummern des Einsatzgebiets — unabhängig vom LLM. Sie gehören in dieselbe Datenschutz-Aufstellung.
5. **Wissensbasis ohne Overengineering:** Die Hilfe-Texte aus `help/` und OSM-Tagging-Regeln passen kompakt in eine lokale Suche bzw. gecachten System-Prompt — keine Vektor-Datenbank nötig.

---

## 4. Stufenmodell für die spätere Umsetzung

| Stufe | Inhalt | Betrieb / Aufwand |
|---|---|---|
| **Stufe 0 (erledigt)** | Deterministischer Schlauchleitungs-Kern (`src/js/water-supply/`), Tool-Schema (`tool-schema.js`) und Prototyp `/relay/` | bereits auf `main` |
| **Stufe 1: Deterministische Kartenfunktionen (ohne KI)** | Filter (Art, Durchmesser, Radius), Checkliste „ohne Foto“ / „ohne Durchmesser“, Tag-Helfer-Formular, Schlauchleitung aus dem Popup, Vergleich von Wasserentnahmestellen | normaler Ausbau, keine laufenden Kosten, keine neuen Datenflüsse außer den bekannten Routing-/Höhendiensten |
| **Stufe 2: KI-Prototyp (Text)** | Assistent als Bedienschicht über Stufe 1: feste Tools, Cloudflare-Worker-Proxy mit Rate-Limit, EU-Modell, nur Texteingabe, Fast-Path für alle Ortsabfragen; Datenschutzerklärung und CSP im selben PR | eher mehrere Wochenenden als eines (Worker, CSP, Datenschutz, Evals); wenige €/Monat |
| **Stufe 3: Qualität** | Eval-Suite mit 30–50 Fragen: **in der CI mit aufgezeichneten Modell-Antworten** (deterministisch, ohne Schlüssel und Kosten), echte Modell-Läufe nur manuell bzw. nächtlich mit Secret | ~1–2 Wochenenden |
| **Stufe 4: Zukunft (100 % lokal)** | Wechsel/Fallback auf **WebGPU / WebLLM** oder **Chrome Built-in AI (Prompt API)**, lokale Spracherkennung → kein Proxy, 0 € Kosten, offlinefähig | dank fester Tool-Schnittstelle 1:1 austauschbar |

---

## 5. Sicherheits-, Datenschutz- & Rechts-Leitplanken

- **Kein Einsatzmittel:** Zielgruppe sind Übung, Einsatzvorbereitung, Ausbildung und Datenpflege. Der Assistent wird **nicht** für den laufenden Einsatz beworben („im Fahrzeug“), gibt keine taktischen Empfehlungen (welche Entnahmestelle, wie viele Pumpen einsetzen) und ersetzt keine Ortskenntnis, Hydrantenpläne oder das Einsatzleitsystem. Berechnungen werden als **Rechenhilfe mit Annahmen** angezeigt.
- **Datenschutzerklärung (`datenschutz/index.html`):** Bei Einführung eines LLM-Proxys im selben PR dokumentieren: Anbieter und Hosting (EU bevorzugt; bei US-Anbietern Drittland-Hinweis), was genau übertragen wird (Fragetext inkl. selbst genannter Orte, grober Kartenausschnitt), keine Speicherung von Prompts, Funktion nur nach aktivem Öffnen/Einwilligung. Dazu die externen Routing-/Höhendienste aus Abschnitt 3.
- **Keine VS-NfD-Daten:** Niemals BOS-Digitalfunk-Rufgruppen oder interne Dienstpläne in OpenFireMap oder in den Assistenten aufnehmen.
- **Klarer Hinweis & Quellenpflicht:** *„Bedien- und Orientierungshilfe (KI) – kein amtliches Einsatzleitsystem. Alle Objektangaben stammen aus OpenStreetMap / offenen Fotoverzeichnissen und können unvollständig oder veraltet sein.“* Jedes genannte Objekt zeigt seine Quelle; finden die Tools nichts, meldet der Assistent klar *„Keine passenden Einträge gefunden“*.
- **Kostenbremse:** Strikte Rate-Limits pro IP und kurze `max_tokens`-Grenzen im Proxy.
- **Progressive Enhancement:** Die Karte bleibt zu 100 % ohne KI und ohne Proxy benutzbar; jede Assistenten-Funktion hat ein Gegenstück ohne KI (Stufe 1).
- **Beispiele in Doku und Evals:** erfundene Adressen (Musterstraße/Musterdorf) oder öffentliche Orte (z. B. Gasthaus, Feuerwehrhaus), keine realen Privatanschriften im öffentlichen Repo.
