# Plan: Intelligente Querfeldein-/Durchlass-Logik & Objektfotos im DIN-A4-Export

Stand: 2026-12-15 · Status: Konzept / Folge-Ausbaustufen für den Schlauchleitungsrechner (`src/js/water-supply/`, `relay/`).

---

## Teil 1: Intelligente Querfeldein-, Durchlass- & Unterführungs-Logik

### Ausgangslage (Praxis-Feedback)
- Klassisches Straßen-/Wege-Routing (BRouter) führt bei kurzen und mittleren Schlauchleitungen oft zu großen Umwegen (mehrere hundert Meter bis Kilometer), weil es streng an kartierten Straßen/Wegen klebt.
- Im Feuerwehr-Alltag werden kürzere bis mittlere Strecken im Regelfall **von Hand (Trupp / Schlauchtragekörbe)** gelegt, nicht mit einem Schlauchwagen abgefahren – ein paar Dutzend oder hundert Meter über Wiese, Feld oder Grünstreifen sind oft deutlich schneller und sparen sogar eine Verstärkerpumpe.
- Besonders wirkungsvoll sind **Brücken, Unterführungen und Durchlässe** an echten Barrieren (Bahnlinien, Autobahnen, Kanälen): Eine kleine Fußgänger-Unterführung oder ein Wirtschaftswege-Durchlass unter der Bahn/Autobahn spart oft 500–1500 m Straßenumweg.

### Zielbild
Ein **Handverlegungs- / Hybrid-Modus**, der automatisch prüft, ob sich ein Wege-Umweg durch eine sichere Abkürzung über offenes Gelände oder durch eine nahegelegene Unterführung/Brücke deutlich verkürzen lässt – und diese Option transparent neben der reinen Wege-Route anbietet.

### Konkrete Ausbaustufen

1. **Stufe 1 – Barriere- vs. Gelände-Prüfung (clientseitig auf Vektordaten / Overpass):**
   - Unterscheidung zwischen:
     - **Harten Barrieren** (nicht querbar ohne Bauwerk): `railway=*` (ohne `bridge`/`tunnel`), `highway=motorway|trunk`, breite `waterway=river|canal`, dichte Wohnbebauung/Eingezäuntes (`barrier=fence|wall`, `landuse=industrial`).
     - **Begehbarem Querfeldein-Gelände** (Handverlegung grundsätzlich denkbar): `landuse=meadow|farmland|grass|orchard|forest`, `natural=grassland|wood|heath`.
   - Bei jedem Vergleichstreffer (und bei berechneten Strecken mit Umwegfaktor `Weg / Luftlinie ≥ 1,35`):
     - Prüfen, ob die direkte Luftlinie eine **harte Barriere** schneidet.
     - **Keine harte Barriere:** Direkte Handverlegung (Querfeldein) als konkrete Alternative vorschlagen (inkl. Pumpen-/Schlauchersparnis und Hinweis *„Handverlegung · Gelände & Begehbarkeit vor Ort prüfen“*).

2. **Stufe 2 – Automatische Durchlass-, Brücken- & Unterführungs-Suche:**
   - Schneidet die Luftlinie eine **Bahnlinie** oder **Autobahn/Kraftfahrstraße**, sucht der Planer in einem Korridor um den Schnittpunkt (z. B. ±400 m entlang der Barriere) gezielt nach OSM-Querungsbauwerken:
     - `tunnel=yes|culvert|building_passage`
     - `bridge=yes|viaduct`
     - `highway=footway|path|track|cycleway|service|unclassified` mit `layer=-1` oder `layer=1` am Kreuzungspunkt.
   - Die nächstgelegenen gefundenen Querungspunkte werden als **automatische Stützpunkte (Waypoints)** getestet (`P1 → Querung (querfeldein/Weg) → Z`).
   - Spart der Weg über die Unterführung/Brücke spürbar Strecke oder Pumpen gegenüber dem normalen Routing, wird er direkt als Vorschlag angeboten (z. B. *„Abkürzung über Bahn-Unterführung: 480 m statt 1.150 m“*) und lässt sich per 1-Klick übernehmen und im Bearbeiten-Modus feinjustieren.

3. **Stufe 3 – BRouter-Profil „Handverlegung“:**
   - Eigenes BRouter-Feuerwehrprofil, das Fußwege, Treppen, schmale Durchgänge, Unterführungen und Feldwege sehr günstig bewertet (im Gegensatz zum Profil *Schlauchwagen*, das Poller, Stufen und schmale Wege meidet) und nur echte Barrieren (Bahngleise ohne Bauwerk, Autobahnen) sperrt.

### Grenzen & Sicherheit
- Querfeldein-Abschnitte werden im UI und im DIN-A4-Export **immer** gestrichelt gezeichnet und mit einem klaren Prüfhinweis (*„Handverlegung / Gelände, Zäune und Durchlasshöhe vor Ort prüfen“*) versehen.
- Fehlende OSM-Zäune, Gräben oder Privatgrundstücke kann keine Software garantieren – der Vorschlag bleibt eine taktische Entscheidungshilfe.

---

## Teil 2: Hinterlegtes Objektfoto von Hydrant / Saugstelle im DIN-A4-Export

### Zielbild
Wenn für die gewählte Wasserentnahmestelle (`P1`, z. B. Unterflurhydrant oder Saugstelle) ein Foto im OpenFireMap-Objektfoto-Katalog (`src/js/photos/`) hinterlegt ist, erscheint dieses Foto automatisch mit auf dem DIN-A4-Datenblatt (PNG und PDF).

### Technisches Konzept

1. **OSM-ID durchreichen:**
   - Beim Start aus dem Hydranten-/Wasserstellen-Popup auf der Hauptkarte (`src/js/map.js`) und beim Klick auf eine Wasserstelle in `/relay/` (`relay/app.js`) ist die OSM-ID (`node:123456` bzw. `way:…`) bereits bekannt.
   - `plan.from.osmId` speichert diese ID optional mit (und übergibt sie bei „Im Vollbild öffnen“ lokal im `#…`-Fragment als `fromId=node:123456`).
2. **Foto-Abruf für den Export:**
   - Über den bestehenden Foto-Katalog (`src/js/photos/`) wird zur `osmId` das hinterlegte Foto samt Metadaten (Autor/Feuerwehr, Lizenz, Aufnahmedatum) abgefragt.
   - Bild wird per `new Image()` mit `crossOrigin = 'anonymous'` und kurzem Timeout (z. B. 4 s) geladen.
   - Schlägt das Laden fehl oder existiert kein Foto, fällt das Blatt lautlos auf das Standard-Layout ohne Foto zurück (nie ein leerer Platzhalter oder Export-Abbruch).
3. **Layout auf dem DIN-A4-Blatt (PNG & PDF):**
   - Kompakter Block **„Wasserentnahme (P1)“** (z. B. neben der Pumpen-Tabelle oder als Kachel rechts neben den KPIs):
     - **Foto** (4:3, sauber zugeschnitten `object-fit: cover`, dünner Rahmen).
     - **Text daneben:** Konkreter Typ (`Unterflurhydrant DN 100` / `Saugstelle`), OSM-Lagehinweis (`fire_hydrant:position` / `description`, falls vorhanden), Höhe, GPS-Koordinate und kleine Bildquelle/Lizenz.
4. **Datenschutz / CSP:**
   - Nur Fotos aus den bereits im Objektfoto-System freigegebenen Quellen (GitHub Pages / erlaubte `img-src`-Domains); keine neuen Drittanbieter.
