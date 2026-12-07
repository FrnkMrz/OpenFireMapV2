# Architektur & Spezifikation: `openfiremap-water-supply`

Dieses Dokument richtet sich an Entwicklerinnen, Feuerwehr-Fachkundige **und andere KI-Agents**, die dieses Modul erweitern, prüfen oder später direkt in **OpenFireMap** (und einen OpenFireMap-KI-Assistenten) integrieren.

---

## 1. Designziele & Leitplanken

1. **Null Halluzinationen:** Keine Zahl (Länge, Höhenmeter, Druck, Schlauchbedarf, Pumpenanzahl) darf je von einem Sprachmodell geschätzt werden. Alle Werte stammen aus `src/hydraulics.js` und `src/geo.js`.
2. **Abhängigkeitsarm & portabel:** Reines ES-Modul-JavaScript (Node 20+ und moderne Browser, keine Build-Pflicht, keine Laufzeit-Dependencies). Lässt sich 1:1 als Ordner `packages/water-supply/` in OpenFireMap übernehmen.
3. **Datenschutz (Privacy-by-Design):**
   - Wenn eine KI das Tool `plan_water_supply` aufruft, darf die exakte GPS-Position der Nutzerin **nicht** ans Sprachmodell gesendet werden. Stattdessen verwendet das Schema Platzhalter (`{ type: "user_location" }`), die erst lokal im Browser aufgelöst werden.
   - Höhendaten werden über grobe **Terrarium-RGB-Kacheln** (`z=12` bzw. `z=13`) geladen – kein fremder Höhen-API-Server erhält die genauen Punktkoordinaten.
4. **Injektionsfähige Schnittstellen (Testbarkeit):** `elevation.js`, `routing.js` und `planner.js` akzeptieren `fetch` bzw. Decoder-Funktionen als Parameter, sodass alle Unit-Tests offline und deterministisch laufen.

---

## 2. Hydraulisches Rechenmodell (`src/hydraulics.js`)

Die Simulation orientiert sich an den üblichen Richtwerten der deutschen Feuerwehrausbildung (FwDV / Staatliche Feuerwehrschulen Bayern) für **B-Druckschläuche (75 mm, 20 m Nennlänge)**.

### 2.1 Standardparameter (`DEFAULT_HYDRAULICS`)

| Parameter | Schlüssel | Standardwert | Bedeutung |
|---|---|---|---|
| Förderstrom | `flowLpm` | `800` l/min | Gesamtförderstrom am Ziel |
| Parallele Leitungen | `lines` | `1` | `1` = Einfach-B, `2` = Doppel-B (halbiert Fluss je Leitung) |
| Schlauchlänge | `hoseLengthM` | `20` m | Standard-B-Schlauch |
| Reservezuschlag | `reserveFactor` | `0.10` (+10 %) | Zuschlag für Bögen/Gelände (separat ausgewiesen) |
| Pumpenausgangsdruck | `pumpOutBar` | `8.0` bar | Üblicher Betriebsdruck FPN / TS (konfigurierbar z. B. 8–10 bar) |
| Mindesteingangsdruck | `minInletBar` | `1.5` bar | Schutz gegen Kavitation / Zusammenfallen des Schlauchs vor Verstärkerpumpe |
| Zieldruck | `targetEndBar` | `5.0` bar | Gewünschter Druck am Verteiler / Übergabepunkt |
| Überdruck-Warnschwelle | `maxPressureBar` | `12.0` bar | Warnung bei starkem Gefälle (B-Schlauch-Prüfdruck 16 bar, Armaturen-Schutz) |

### 2.2 Reibungsverlust im B-Schlauch (75 mm)

Der Reibungsverlust $\Delta p_R$ je 100 m skaliert quadratisch mit dem Durchfluss pro Leitung $q = \text{flowLpm} / \text{lines}$:

$$\Delta p_{R,100\text{m}}(q) = k_B \cdot \left(\frac{q}{100}\right)^2 \quad \text{mit } k_B = 0{,}01875\,\frac{\text{bar}}{100\,\text{m}}$$

Das reproduziert die bekannten Feuerwehr-Richtwerte sehr präzise:

| Fluss je B-Leitung ($q$) | $\Delta p_R$ je 100 m | Praktische Einordnung |
|---:|---:|---|
| 400 l/min | 0,30 bar | sehr wirtschaftlich |
| 600 l/min | 0,68 bar | Doppel-B für 1.200 l/min |
| 800 l/min | 1,20 bar | Standard-Förderstrom |
| 1.000 l/min | 1,88 bar | hohe Reibung |
| 1.200 l/min | 2,70 bar | sehr hoch → Doppel-B empfohlen |

### 2.3 Geodätischer Druckverlust / -gewinn

Für jedes Streckensegment $i$ mit Länge $\Delta s_i$ (i. d. R. 20 m) und Höhenänderung $\Delta h_i = h_i - h_{i-1}$:

$$\Delta p_{\text{geo}, i} = 0{,}1\,\frac{\text{bar}}{\text{m}} \cdot \Delta h_i$$

### 2.4 Schrittweise Drucksimulation (Warum nicht einfach „Start- minus Zielhöhe“?)

Eine naive Rechnung nur mit Start- und Zielhöhe übersieht **Zwischenkuppen** (z. B. ein Hügel auf halber Strecke, über den die Pumpe drücken muss) und **tiefe Täler** (Überdruckgefahr).

Deshalb läuft `calculateWaterSupply(samples, options)` Punkt für Punkt entlang der gesampelten Strecke:

1. Start an Punkt 0 (`P1`, Wasserentnahmestelle) mit $p_0 = p_{\text{aus}}$.
2. Für jeden Schritt $i = 1 \dots N$:
   $$p_{\text{next}} = p_{i-1} - \Delta p_{R,100\text{m}}(q) \cdot \frac{\Delta s_i}{100} - 0{,}1 \cdot (h_i - h_{i-1})$$
3. **Verstärkerpumpe nötig?**  
   Fällt $p_{\text{next}} < p_{\text{min}}$ (Standard 1,5 bar), wird am **vorherigen Punkt** $i-1$ eine Verstärkerpumpe gesetzt (`P2`, `P3`, …). Ihr Eingangsdruck ist $p_{i-1}$, ihr Ausgangsdruck wieder $p_{\text{aus}}$, und Schritt $i$ wird neu berechnet.
   - *Sonderfall extrem steiler Hang:* Wenn selbst ein einzelner 20-m-Schritt von $p_{\text{aus}}$ unter $p_{\text{min}}$ fällt (> 65 m Höhenunterschied auf 20 m = Steilwand), wird eine Warnung protokolliert statt eine Endlosschleife zu erzeugen.
4. **Überdruck-Check im Gefälle:**  
   Überschreitet $p_{\text{next}} > p_{\text{max}}$ (Standard 12 bar), wird ein `overpressure`-Warnhinweis mit genauem Streckenmeter, Höhe und berechnetem Druck erzeugt.
5. **Zieldruck-Check am Ende:**  
   Kommt am Ziel $p_N < p_{\text{ziel}}$ (Standard 5 bar) an, wird – sofern sinnvoll – eine zusätzliche Verstärkerpumpe so weit vor dem Ziel eingeplant, dass am Ziel mindestens $p_{\text{ziel}}$ anliegt (oder eine klare Warnung ausgegeben, falls das letzte Teilstück zu steil ist).

### 2.5 Automatischer Doppel-B-Vergleich (`compareWithDoubleB`)

Bei Einfach-B-Leitungen (`lines === 1`) und mehr als 1 Pumpe (oder $q \ge 800\,\text{l/min}$) rechnet `planWaterSupply` automatisch eine Vergleichsvariante mit `lines = 2` durch und liefert `alternativeDoubleB` mit der konkret eingesparten Pumpenanzahl und dem Mehrbedarf an B-Schläuchen.

---

## 3. Höhendaten: Terrarium-RGB-Kacheln (`src/elevation.js`)

Die offenen Mapzen-Terrarium-Kacheln (`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png`) kodieren die Geländehöhe (in Metern ü. NN) direkt in den RGB-Kanälen eines 256×256-PNGs:

$$h = (R \cdot 256 + G + B / 256) - 32768$$

- **Zoomstufe `z = 12`** (ca. 25 m Pixelauflösung in Mitteleuropa) ist ein sehr guter Kompromiss: eine ganze 3-km-Schlauchstrecke liegt meist in 1–2 Kacheln (~30–60 KB total).
- Im Browser dekodiert `decodePngBrowser` über `createImageBitmap` + `OffscreenCanvas` (mit Fallback auf `<canvas>`).
- Für Tests oder Node.js kann jeder beliebige `tileProvider(z, x, y)` injiziert werden.
- **Spätere Erweiterung für Bayern:** Über denselben `tileProvider`-Vertrag lässt sich später optional ein lokales/bayerisches DGM1-Tile-Set einhängen, ohne `hydraulics.js` oder `planner.js` anzufassen.

---

## 4. Datenfluss & Integrationspunkte für OpenFireMap

### Direkter Aufruf (z. B. aus einer OpenFireMap-Karte)

```js
import { planWaterSupply } from './src/index.js';

const plan = await planWaterSupply({
  from: { lat: 49.5412, lon: 11.3375, label: 'Saugstelle Weiher' },
  to: { lat: 49.5489, lon: 11.3310, label: 'Hauptstraße 12' },
  flowLpm: 800,
  lines: 1,
  routeMode: 'road' // 'road' | 'direct'
});
```

### Aufruf über den späteren OpenFireMap-KI-Assistenten

1. Das Sprachmodell erhält die Tool-Definition `WATER_SUPPLY_TOOL_SCHEMA` aus `src/tool-schema.js` sowie die Regeln aus `SYSTEM_PROMPT_SNIPPET`.
2. Das Modell liefert einen strukturierten JSON-Aufruf, z. B.:
   ```json
   {
     "from": { "type": "user_location" },
     "to": { "type": "query", "query": "Am Schulhaus 1, Rollhofen" },
     "flowLpm": 800,
     "lines": 1,
     "routeMode": "road"
   }
   ```
3. Der Browser löst `"user_location"` lokal auf, ruft `planWaterSupply(...)` aus, zeichnet Strecke + Pumpen-Marker + Höhenprofil direkt auf die Karte und nutzt `formatPlanSummary(plan)` als kompakte, faktenbasierte Antwort (ohne weitere Halluzinationsgefahr).

---

## 5. Hinweise für andere Agents, die hier weiterarbeiten

- **Test-Befehl:** `npm test` (Vitest) — alle Tests müssen offline und ohne Netzwerkzugriff grün laufen.
- **Keine geheimen oder VS-NfD-Daten:** Dieses Modul arbeitet ausschließlich mit öffentlichen Geodaten (OSM-Wege, offene Höhendaten) und allgemeinen Feuerwehr-Hydraulik-Formeln.
- **Erweiterungsideen für später:**
  - Unterstützung für **F-Schläuche (150 mm)** (z. B. HFS / Hytrans Fire System) als weitere Option neben B-Schläuchen
  - Automatische Suche der nächstgelegenen Saugstelle / des nächsten Hydranten aus OpenFireMap-OSM-Daten
  - Einbindung von `open-object-photos`-Vorschaubildern direkt am Start-Marker (`P1`)
  - Export als PDF / Einsatz-Übungsblatt
