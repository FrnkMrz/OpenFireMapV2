# Konzept: KI-Schlauchleitungsrechner (Lange Wegstrecke) für OpenFireMap

Stand: 2026-12-07 · Status: Ausgearbeitete Idee für später

> [!IMPORTANT]
> **Grundidee:** Zero-Click per Sprache oder Text (*„Ich bin an der Saugstelle am Weiher, muss zur Hauptstraße 12, 800 l/min – rechne mir die Schlauchleitung“*).  
> Das Sprachmodell **versteht** die Aufgabe und **erklärt** das Ergebnis — die eigentliche Berechnung (Route, Höhenprofil, Druckverlauf, Verstärkerpumpen) läuft zu **100 % deterministisch nach Feuerwehr-Hydraulik-Formeln** im Browser.

---

## 1. Nutzererlebnis (ohne Klicken auf der Karte)

### Typische Sprach-/Text-Eingaben
- *„Ich bin hier und muss zum Bauernhof am Lindenberg – berechne mir eine B-Leitung für 800 l/min.“*
- *„Nimm die nächste Saugstelle bei Rollhofen und rechne eine Leitung bis Am Schulhaus 1.“*
- *„Was passiert, wenn wir eine Doppel-B-Leitung legen – sparen wir damit eine Verstärkerpumpe?“*
- *„Rechne das nochmal mit 10 bar Ausgangsdruck und 1.200 l/min.“*
- *„Geht das auch querfeldein statt über die Straße?“*

### Verhalten bei fehlenden Angaben
Wenn der Nutzer nicht alles nennt, fragt der Assistent nicht nervig fünf Dinge ab, sondern rechnet **sofort mit transparenten Feuerwehr-Standardwerten** (und nennt sie klar im Ergebnis):
- Schlauchtyp: **B-Schlauch (75 mm, 20 m)**, Einfachleitung
- Förderstrom: **800 l/min**
- Pumpenausgangsdruck: **8 bar**
- Mindesteingangsdruck an Verstärkerpumpen: **1,5–2,0 bar**
- Zieldruck am Verteiler/Einsatzstelle: **5 bar**
- Reservezuschlag Schlauchlänge: **+10 %** (für Kurven/Bögen/Gelände, separat ausgewiesen)

Nur wenn Start oder Ziel mehrdeutig sind (z. B. zwei Saugstellen im Ort), kommt eine kurze Rückfrage mit 2 Klick-Chips.

---

## 2. Architektur: 4 deterministische Bausteine hinter einem KI-Tool

```mermaid
flowchart LR
    Q["Nutzer: Sprache / Text"] --> LLM["LLM (nur Intent + Parameter-Extraktion)"]
    LLM -->|"plan_water_supply(...)"| R1["1. Start & Ziel auflösen (GPS lokal / OSM / Geocoder)"]
    R1 --> R2["2. Schlauch-Route (Wege-Routing oder Luftlinie)"]
    R2 --> R3["3. Höhenprofil alle 20 m (Terrarium-Kacheln / DEM)"]
    R3 --> R4["4. Hydraulik-Simulation (FwDV-Formeln)"]
    R4 --> OUT["Karte (Route + Pumpen-Marker + Höhenprofil) + Kurzantwort"]
```

### Baustein 1: Start & Ziel auflösen (ohne GPS-Leak)
- **„Ich bin hier“** → Browser löst `"user_location"` lokal über GPS auf (Koordinaten gehen nie ans LLM).
- **„nächste Saugstelle / nächster Hydrant“** → Abfrage direkt aus den OpenFireMap-/OSM-Objekten.
- **Adresse / Ortsname** → Geocoding (Photon / Nominatim) mit Fokus auf den aktuellen Kartenausschnitt.

### Baustein 2: Realistische Schlauch-Route
- Standardmäßig **Routing über Straßen, Feld- und Waldwege** (z. B. OSRM / Valhalla mit Fußgänger-/Wirtschaftswege-Profil), weil B-Leitungen entlang von Wegen verlegt werden und nicht quer durch Gebäude oder über Autobahnen.
- Optional per Rückfrage umschaltbar auf **Luftlinie / Querfeldein** (z. B. bei Wald-/Flächenbrand).

### Baustein 3: Höhenprofil (kostenlos, offen, unsichtbar im Hintergrund)
Die Strecke wird in **20-m-Schritte** (= 1 B-Schlauch) zerlegt und für jeden Punkt die Geländehöhe ermittelt:
- **Favorit (0 €, schnell, datenschutzfreundlich):** **Mapzen Terrarium RGB-Höhenkacheln** (AWS Open Data / Copernicus DEM). Der Browser lädt nur die groben Kacheln entlang der Strecke und liest die Höhe direkt aus den Pixel-RGB-Werten — kein fremder Höhen-API-Server erfährt Start/Ziel!
- **Alternative / hohe Präzision (Bayern):** Offenes **DGM1** (1-m-Auflösung vom LDBV Bayern) oder **Open-Meteo Elevation API**.

### Baustein 4: Deterministische Feuerwehr-Hydraulik-Engine
Kein „Pi-mal-Daumen“ nur aus Start- und Zielhöhe — die Engine simuliert den Druck **Schritt für Schritt alle 20 m** entlang des echten Höhenprofils. Dadurch werden **Kuppen (Zwischenhochs)** und **Senken (Überdruckgefahr)** automatisch erkannt!

#### Rechenmodell (Richtwerte nach Feuerwehr-Ausbildung / FwDV)
1. **Geodätischer Druckverlust / -gewinn** je 20-m-Segment:
   $$\Delta p_{\text{geo}, i} = 0{,}1\,\frac{\text{bar}}{\text{m}} \cdot (h_i - h_{i-1})$$
2. **Reibungsverlust im B-Schlauch (75 mm)** pro 100 m (Richtwerte):

   | Förderstrom (je B-Leitung) | Reibungsverlust / 100 m | Hinweis |
   |---|---|---|
   | 400 l/min | ~0,3 bar | sehr große Pumpenabstände |
   | 600 l/min | ~0,7 bar | ideal bei Doppel-B für 1.200 l/min |
   | 800 l/min | ~1,2 bar | Standard-Auslegung |
   | 1.000 l/min | ~1,9 bar | hohe Verluste |
   | 1.200 l/min | ~2,7 bar | **Engine empfiehlt Doppel-B!** |

   *(Bei **Doppel-B-Leitung** halbiert sich der Förderstrom pro Leitung → der Reibungsverlust sinkt auf ca. ein Viertel!)*

3. **Schrittweise Drucksimulation ($i = 1 \dots N$):**
   - Start an Pumpe 1 (Wasserentnahme) mit $p_0 = p_{\text{aus}}$ (Standard: 8 bar).
   - Je 20-m-Segment:
     $$p_i = p_{i-1} - \Delta p_{\text{Reibung}, 20\text{m}} - 0{,}1 \cdot (h_i - h_{i-1})$$
   - **Verstärkerpumpe setzen:** Fällt $p_i$ unter den Mindesteingangsdruck $p_{\text{min}}$ (1,5–2,0 bar), wird am Punkt $i-1$ eine Verstärkerpumpe eingeplant und der Druck wieder auf $p_{\text{aus}}$ (8 bar) gesetzt.
   - **Überdruck-Warnung (Gefälle):** Steigt $p_i$ in einem Tal über 10–12 bar, gibt die Engine eine klare Warnung aus (z. B. Druckbegrenzung / offenen Übergang / Pumpenstandort anpassen).
   - **Ziel-Druck-Prüfung:** Kommt am Ziel weniger als der gewünschte Übergabedruck (Standard: 5 bar) an, wird ggf. eine zusätzliche Verstärkerpumpe vor dem Ziel eingeplant.

---

## 3. Wie das Ergebnis präsentiert wird

### Auf der Karte
- Farbige Schlauchstrecke (optional farbcodiert nach Druckreserve: grün → gelb → rot)
- Nummerierte Marker: **`P1` Wasserentnahme**, **`P2` Verstärkerpumpe (460 m)**, **`P3` Verstärkerpumpe (920 m)**, **`Ziel`**
- Kompaktes **Höhenprofil (Mini-SVG)** am unteren Rand mit den eingezeichneten Pumpenpunkten

### Im Chat (kurz & konkret – Beispiel)
> **B-Leitung: Saugstelle Weiher → Hauptstraße 12** *(800 l/min, Einfach-B, 8 bar)*  
> - **Strecke:** 1.140 m (+28 Hm, Zwischenkuppe +36 Hm bei 620 m)  
> - **Schlauchbedarf:** 57 B-Schläuche (mit 10 % Reserve: **63 B-Schläuche**)  
> - **Pumpen:** **3 Pumpen** (1× Wasserentnahme + **2× Verstärkerpumpe**)  
>   - `P1` Start (0 m · 384 m ü. NN): Saugstelle Weiher  
>   - `P2` bei **440 m** (22 B · 402 m ü. NN): Abzweig Bergweg  
>   - `P3` bei **860 m** (43 B · 416 m ü. NN): Höhe Ortseingang  
> - **Tipp:** Mit einer **Doppel-B-Leitung** sinkt der Reibungsverlust auf ~0,3 bar/100 m – ihr spart **1 Verstärkerpumpe** (braucht aber ~114 B-Schläuche).
>
> `[🔁 Mit Doppel-B vergleichen]` `[💧 400 l/min]` `[💧 1.200 l/min]` `[🔀 Querfeldein]`

---

## 4. Transparenz & Einsatz-Hinweis (wichtig!)
- **Klare Kennzeichnung:** *„Rechnerische Abschätzung für Planung und Übung (Richtwerte nach FwDV). Im Einsatz zählen tatsächlicher Manometerdruck, Schlauchzustand, Armaturen und Gelände.“*
- **Testbarkeit:** Die komplette Hydraulik-Engine (`calculateWaterSupply`) ist ein reines, abhängigkeitsfreies JS-Modul — lässt sich mit Vitest auf den Meter und das Zehntel-Bar genau mit bekannten Feuerwehr-Schulbeispielen (Ebene, Steigung, Kuppe, Gefälle, Doppel-B) durchtesten.
