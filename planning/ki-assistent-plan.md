# Zukunftsnotiz: OpenFireMap Sprach-, Karten- & Hilfe-Assistent (KI)

Stand: 2026-12-08 · Status: **Zukunftsnotiz / Konzept** (noch nicht umgesetzt; Vorarbeiten für das erste Tool `plan_water_supply` existieren bereits in `src/js/water-supply/` und `/relay/`).

> **Leitprinzip: Kein „AI-Slop“.**  
> Kein aufgeklebtes Chat-Fenster, das Textwände ausspuckt oder Hydranten rät. Der Assistent ist eine **präzise Sprach- und Hilfeschnittstelle für echte, deterministische Kartendaten**: kurz, schnell, nachprüfbar, datenschutzfreundlich und komplett per CI testbar.

---

## 1. Abgrenzung: Durchdachte Anwendung statt AI-Slop

| AI-Slop (bewusst vermeiden) | OpenFireMap-Assistent |
|---|---|
| Lange Textwände im Chat-Fenster | **Map-First:** Antwort hat max. 1–3 Sätze; die **Karte selbst** ist das Ergebnis (Zoom, Markierung, Route, Distanzlinie, Foto-Popup, klickbare Aktions-Chips) |
| LLM „erinnert“ sich an Orte oder Hydranten | **Strikte Fakten-Trennung:** Das LLM darf **nie** Daten oder Zahlen erfinden — es ruft ausschließlich deterministische App-Tools auf |
| Schickt GPS-Standort & Chat-Verlauf an fremde Server | **Privacy-by-Design:** GPS-Koordinaten bleiben im Browser; das Modell arbeitet nur mit Platzhaltern (`"user_location"`, `"current_bbox"`) |
| Beantwortet alles (Einsatztaktik, Medizin, VS-NfD) | **Klare Grenzen:** Nur OpenFireMap, Wasserentnahmestellen, OSM-Tagging & `open-object-photos` — keine Einsatztaktik, keine medizinischen Tipps, **niemals VS-NfD-Daten** (z. B. keine BOS-Digitalfunk-Rufgruppen) |
| Ungetestete Prompts | **Automatisierte Eval-Suite:** 30–50 reale Feuerwehr-Testfragen (Tool-Wahl, Halluzinations-Check, Datenschutz-Check) in der CI |

---

## 2. Geplante Kernfunktionen (echter Feuerwehr-Mehrwert)

### A. Mit der Karte reden (Sprache & Text – z. B. im Fahrzeug oder bei der Übung)
- *„Wo ist der nächste Unterflurhydrant mit mindestens DN 100?“* → Karte zoomt hin, zeigt Entfernung + Richtung + ggf. direkt das `open-object-photos`-Foto.
- *„Zeig mir alle Saugstellen und Löschwasserteiche im Umkreis von 2 km.“* → Filtert und hebt Treffer hervor.
- *„Springe zu Am Schulhaus 1 in Rollhofen und schalte Satellit + 100-m-Radius an.“* → Steuert Geocoding & Layer in einem Schritt.

### B. Wasserförderung über lange Wegstrecken (`plan_water_supply` – **Vorarbeit bereits im Repo**)
- Rechenkern, BRouter-Feuerwehrprofile, Terrarium-Höhenprofil, Tool-Schema (`WATER_SUPPLY_TOOL_SCHEMA`), `SYSTEM_PROMPT_SNIPPET` und deterministischer Antwort-Formatierer (`formatPlanSummary`) liegen bereits fertig in **`src/js/water-supply/`** (Prototyp unter `/relay/`, siehe auch `docs/water-supply.md` und `planning/schlauchleitung-rechner-konzept.md`).
- **Spätere Integration in die Hauptkarte (`index.html`):** Lazy-loaded Panel auf der bestehenden OpenFireMap-Karte (mit allen aktiven Layern & Hydranten-Markern), unauffällig aufrufbar über Hydranten-/Saugstellen-Popups (*„Schlauchleitung von hier“*) und/oder per Sprach-/Chat-Kommando.

### C. Automatische Empfehlung der besten Wasserentnahmestelle (`recommend_water_sources`)
- Nutzer nennt **nur den Zielort / die Einsatzstelle** (z. B. *„Waldbrand bei Kersbach / Am Berg“* oder *„Jurastraße 6, Weißenbach“*).
- OpenFireMap liest alle umliegenden Hydranten (inkl. DN), Saugstellen, Löschwasserteiche und Zisternen aus den vorhandenen Kartendaten (Pipeline / Overpass), lässt die Top-3-bis-5-Kandidaten automatisch durch `planWaterSupply()` (BRouter + Höhenprofil + FwDV-Hydraulik) laufen und empfiehlt die **wirklich beste Wasserentnahmestelle** nach echtem Aufwand:
  - Anzahl benötigter Pumpen (ein Hydrant 150 m weiter weg ohne Steigung kann eine komplette Verstärkerpumpe sparen!)
  - B-Schlauchbedarf & Höhenmeter
  - Ergiebigkeit / Durchmesser (DN) bzw. offenes Gewässer / Zisterne
  - Direktverknüpfung mit dem **`open-object-photos`-Foto** der Entnahmestelle, falls vorhanden

### D. Datenpflege & Qualitätssicherung für Feuerwehren
- *„Welche Hydranten in meinem Kartenausschnitt haben noch **kein Foto**?“* → Kombiniert OSM-Hydranten mit `open-object-photos` und markiert genau die Lücken für die nächste Foto-Runde der Wehr / Jugendfeuerwehr.
- *„Welche Hydranten hier haben keine Durchmesser-Angabe (`diameter`)?“* → Sofortiges Datenqualitäts-Audit für OSM-Mapper.

### E. Interaktive OSM- & OpenFireMap-Hilfe
- *„Was bedeutet der blaue Kreis mit H80?“* → Kurze Erklärung + Legenden-Symbol.
- *„Ich habe einen roten Überflurhydranten mit 100er Leitung an der Hauptstraße – wie trage ich den in OSM ein?“* → Erzeugt direkt die passenden, validierten OSM-Tags (`emergency=fire_hydrant`, `fire_hydrant:type=pillar`, `fire_hydrant:diameter=100`) zum Kopieren + Link zur Hilfe.
- *„Wie laden wir als Feuerwehr Fotos hoch?“* → Verlinkt direkt auf `open-object-photos` + erklärt den Ablauf in 3 Sätzen.

---

## 3. Architektur: Deterministischer Kern + LLM nur als Übersetzer

```text
Nutzer (Text oder Mikrofon / Web Speech API)
   ↓
OpenFireMap Chat-UI (Browser, komplett optional / lazy-loaded)
   ↓  (nur Frage + grober Kontext — KEIN exaktes GPS!)
Schlanker Proxy (z. B. Cloudflare Worker: Rate-Limit, kein Prompt-Logging, kein API-Key im Client)
   ↓
Schnelles LLM mit Tool-Calling (z. B. Gemini Flash-Lite / Mistral EU; perspektivisch WebLLM lokal)
   ↓  (strukturierter JSON-Tool-Aufruf)
Lokale Tool-Engine im Browser:
   ├── find_objects            (OSM-Daten aus OpenFireMap-Pipeline / Overpass)
   ├── get_photos              (open-object-photos Reader)
   ├── plan_water_supply       (bereits vorhanden: src/js/water-supply/)
   ├── recommend_water_sources (Kombination aus find_objects + plan_water_supply)
   ├── map_control             (Zoom, Layer, Highlight)
   └── search_help / osm_tag_helper (statische Hilfe-Markdowns in help/)
   ↓  (echte Fakten + Aktionen)
Karte aktualisiert sich + kurze deterministische Ergebniskarte (Fast-Path ohne 2. LLM-Runde wo möglich)
```

### Drei zentrale Architektur-Details
1. **Kein GPS-Leak:** Sagt der Nutzer *„nächster Hydrant von hier“*, schickt der Browser **nicht** die Koordinaten ans LLM. Das LLM erzeugt `find_objects({ type: "fire_hydrant", anchor: "user_location" })` — erst der Browser löst `"user_location"` lokal auf.
2. **Fast-Path ohne zweite LLM-Runde:** Bei klaren Kartenbefehlen oder `plan_water_supply` rendert der Browser das Ergebnis direkt deterministisch (z. B. über `formatPlanSummary`) + klickbare Aktions-Chips (`[📍 Hinzoomen]`, `[📸 Foto]`, `[🔁 Doppel-B]`, `[📄 DIN-A4]`) → Reaktionszeit < 500 ms und halbe API-Kosten.
3. **Wissensbasis ohne Overengineering:** Die Hilfe-Texte aus `help/` und OSM-Tagging-Regeln passen kompakt in eine lokale Suche bzw. gecachten System-Prompt — keine Vektor-Datenbank nötig.

---

## 4. Stufenmodell für die spätere Umsetzung

| Stufe | Inhalt | Betrieb / Aufwand |
|---|---|---|
| **Stufe 0 (erledigt)** | Deterministischer Schlauchleitungs-Kern (`src/js/water-supply/`), Tool-Schema (`tool-schema.js`) und Prototyp `/relay/` | bereits auf `main` |
| **Stufe 1: Prototyp** | 5–6 feste Tools (`search_place`, `find_objects`, `get_photos`, `plan_water_supply`, `set_layers`, `search_docs`), winziger Cloudflare-Worker-Proxy mit Rate-Limit, schnelles LLM, Browser-Spracheingabe (`Web Speech API`) | ~1 Wochenende · wenige €/Monat |
| **Stufe 2: Mehrwert & Qualität** | `recommend_water_sources`, „Hydranten ohne Foto“, OSM-Tag-Helfer, Hauptkarten-Integration, 30–50 automatisierte Eval-Tests in der CI | ~1–2 Wochenenden |
| **Stufe 3: Zukunft (100 % lokal)** | Optionaler Wechsel/Fallback auf **WebGPU / WebLLM** oder **Chrome Built-in AI (Prompt API)**, sobald Smartphones schnell genug sind → 0 € Kosten, offlinefähig | dank fester Tool-Schnittstelle 1:1 austauschbar |

---

## 5. Sicherheits-, Datenschutz- & Rechts-Leitplanken

- **Datenschutzerklärung (`datenschutz/index.html`):** Bei Einführung eines LLM-Proxys unbedingt im selben PR dokumentieren (Hosting/Anbieter, Drittland-Hinweis, keine Speicherung von Prompts, kein GPS-Versand; Funktion standardmäßig nur nach aktivem Öffnen/Einwilligung).
- **Keine VS-NfD-Daten:** Niemals BOS-Digitalfunk-Rufgruppen oder interne Dienstpläne in OpenFireMap oder in den Assistenten aufnehmen.
- **Klarer Hinweis & Quellenpflicht:** *„Bedien- und Orientierungshilfe (KI) – kein amtliches Einsatzleitsystem. Alle Objektangaben stammen aus OpenStreetMap / offenen Fotoverzeichnissen.“* Jedes genannte Objekt zeigt seine Quelle; finden die Tools nichts, meldet der Assistent klar *„Keine passenden Einträge gefunden“*.
- **Kostenbremse:** Strikte Rate-Limits pro IP und kurze `max_tokens`-Grenzen im Proxy.
- **Progressive Enhancement:** Die Karte bleibt zu 100 % ohne KI und ohne Proxy benutzbar.
