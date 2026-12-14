/**
 * ==========================================================================================
 * DATEI: state.js
 * ZWECK: Zentraler Speicher ("Gedächtnis") der App
 * LERN-ZIEL: Verstehen von "Shared State" (Geteilter Zustand).
 * ==========================================================================================
 * * Problem: Datei A lädt Daten, Datei B muss sie anzeigen. Wo legen wir die Daten hin?
 * Lösung: Wir schaffen hier einen zentralen Ort (Objekt), den ALLE Dateien kennen.
 * Das ist wie ein schwarzes Brett, auf das jeder Zettel hängen oder lesen kann.
 */

export const State = {
    // Hier speichern wir die Map-Engine-Instanz (natives MapLibre GL via map-engine.js).
    // Das ist das Herzstück der Karte, über das wir zoomen, verschieben und kippen können.
    map: null,
    userMarker: null, // HIER NEU: Speichert den pulsierenden Punkt
    userLocationTimer: null,
    // Letzte eigene Position aus der Ortung ({ lat, lon, at }), nur im Speicher dieser Sitzung.
    // Gesetzt = die Person hat sich in dieser Sitzung geortet; dann läuft der rote Punkt im Foto-Kompass live mit.
    lastUserPosition: null,

    // --- LAYER GRUPPEN (Folien) ---
    // Wir nutzen Layer-Gruppen, um z. B. alle Hydranten, Grenzen oder den 100-m-Kreis
    // gemeinsam ein-, ausblenden oder neu zeichnen zu können.
    markerLayer: null,      // Hier kommen die Icons (Hydranten, Wachen) rein
    boundaryLayer: null,    // Hier kommen die Gemeindegrenzen rein
    rangeLayerGroup: null,  // Hier kommt der orangene 100m Kreis rein

    // --- DATEN CACHE ---
    // Wenn wir Daten vom Server holen, speichern wir sie hier zwischen.
    // Warum? Wenn der Nutzer auf "Export PNG" klickt, müssen wir nicht nochmal
    // den Server fragen, sondern nehmen einfach die Daten, die wir schon haben.
    cachedElements: [],
    cachedPoiElements: [],
    cachedBoundaryElements: [],
    loadedPoiBounds: null,
    loadedBoundaryBounds: null,
    loadedPoiMode: null,
    loadedPoiSource: null,  // Herkunft der geladenen POIs: 'pipeline' | 'overpass' | 'overpass-fallback' (Pipeline war zuständig, ist aber ausgefallen)

    // --- LADE-STATUS ---
    isFetchingData: false,        // Lädt die Map gerade im Hintergrund neue Hydranten/POIs?
    isFetchingBoundaries: false,  // Lädt die Map gerade im Hintergrund neue Gemeindegrenzen?
    pendingBufferFetches: new Set(), // Set laufender Promises des Hintergrund-Pufferrings
    get pendingBufferFetch() {
        return this.pendingBufferFetches && this.pendingBufferFetches.size > 0 ? this.pendingBufferFetches : null;
    },
    set pendingBufferFetch(val) {
        if (!val && this.pendingBufferFetches) {
            this.pendingBufferFetches.clear();
        }
    },
    activeFetchBounds: null, // BoundingBox der aktuellen Pipeline/OSM-Anfrage inkl. Pufferring
    queryBounds: null,      // Welche Query-Bounds für den nächsten/aktuellen Fetch berechnet wurden?

    // --- DATEN-STATUS & AKTUALITÄT (Desktop Info) ---
    dataStatus: {
        source: 'none',          // 'pipeline' | 'overpass' | 'cache' | 'none'
        sourceScope: 'dachlilu', // bei source 'pipeline': 'dachlilu' | 'europe' (Länder-Dateien beteiligt)
        baseTimestamp: null,     // ISO-String osm_data_until (z. B. '2026-10-08T20:20:21Z')
        generatedAt: null,       // Build-Zeitpunkt (z. B. '2026-10-09T06:10:08Z')
        deltaStatus: 'none',     // 'loading' | 'success' | 'failed' | 'disabled' | 'none'
        deltaReason: null,       // bei deltaStatus 'failed': 'stale' (Server hatte keine aktuellen Daten) oder null (nicht erreichbar)
        deltaTimestamp: null,    // Timestamp des letzten erfolgreichen Delta-Abrufs (Date.now())
        deltaCount: 0,           // Anzahl geladener Delta-Objekte
        cacheTimestamp: null,    // Alter des Cache-Eintrags bei Cache-Treffern
        loadPhase: 'idle'        // 'idle' | 'waiting' | 'loading' | 'standby' | 'ready'
    },

    // Welcher Hintergrund ist gerade an? (setBaseLayer setzt ihn beim Start nach Ort, default-layer.js)
    activeLayerKey: 'ofm',

    // --- 3D-GELÄNDE & 3D-GEBÄUDE ---
    // Überhöhungsfaktor für Terrarium-DEM: 0 = Aus (2D), 1 = 1×, 1.5 = 1,5×, 2 = 2×
    terrainExaggeration: 0,
    // Optionale 3D-Gebäude (fill-extrusion) auf OpenFireMap Tag/Nacht
    buildings3d: false,

    // --- EXPORT EINSTELLUNGEN ---
    // Hier merken wir uns, was der Nutzer im Export-Menü eingestellt hat.
    exportFormat: 'free',       // 'free' (Frei), 'a4l' (DIN A4 Quer), 'a4p' (DIN A4 Hoch)
    exportZoomLevel: 18,        // Wie scharf soll das Bild sein? (Zoom 18 = sehr scharf)
    exportColorMode: 'color',   // Grundkarte im PNG/PDF: 'color' (farbig) oder 'bw' (Graustufen für Laserdrucker)
    exportLayout: 'plan',       // PNG/PDF: 'plan' (Rahmen, Titel, Lizenzen) oder 'plain' (nur Karte, Quellenangabe im Bild)

    // --- AUSWAHL WERKZEUG ---
    // Alles was passiert, wenn man auf "Ausschnitt wählen" klickt.
    selection: {
        active: false,      // Ist der Modus gerade an?
        rect: null,         // Das blaue Rechteck auf der Karte
        startPoint: null,   // Wo hat die Maus angefangen zu ziehen?
        finalBounds: null   // Das fertige Ergebnis (Koordinaten Nord/Süd/Ost/West)
    },

    // --- NETZWERK KONTROLLE ---
    // "AbortController" ist wie eine Notbremse für Internet-Anfragen.
    // Wenn der Nutzer schnell zoomt, brechen wir die alte (langsame) Anfrage ab,
    // damit die neue (wichtige) Anfrage sofort starten kann.
    controllers: {
        fetch: null,    // Für das Laden der Hydranten / POIs
        boundaryFetch: null, // Für Gemeindegrenzen
        export: null    // Für den PNG Export Prozess
    }
};
