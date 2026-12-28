/**
 * ==========================================================================================
 * DATEI: config.js
 * ZWECK: Zentrale Konfiguration (URLs, Layer, Farben, Zoom-Stufen, Export-Limits, Performance)
 *
 * WARUM:
 * - Vermeidet "Magic Numbers" und verstreute URLs im Code.
 * - Erleichtert Wartung und spätere Anpassungen (z.B. Mobile-Ansicht, neue Layer, andere Limits).
 *
 * HINWEIS:
 * - Diese Datei enthält nur Konfiguration, keine Logik.
 * - Änderungen hier wirken sich auf Karte UND Export aus, sofern die Werte dort genutzt werden.
 * ==========================================================================================
 */

import { DACHLILU_COVERAGE } from './coverage/dachlilu.js';

const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors';

// CARTO API-Keys für Raster-Basemaps (Voyager, Positron, Dark). Verhindert das Wasserzeichen "API KEY REQUIRED".
// Beide Keys gehören in den Client-Code und sind damit öffentlich; Schutz nur über die Referrer-Beschränkung im
// CARTO-Dashboard. CARTO erlaubt localhost nicht auf dem Produktions-Key, darum gibt es einen eigenen Entwicklungs-Key:
// - Produktion: nur openfiremap.org und *.openfiremap.org
// - Entwicklung: nur localhost:5173 (`npm run dev`, Vitest, Playwright); `npm run preview` nutzt den Produktions-Key
//   und zeigt die CARTO-Ebenen deshalb nicht an
// Als Konstante, weil ein Objektliteral sich nicht selbst referenzieren kann.
const CARTO_API_KEY_PROD = "cb1_3rhl_1_c46f6032a1460d7cdb99badc";
const CARTO_API_KEY_DEV = "cb1_3rhl_2_871839cfa0266fa0775520b8";
const CARTO_API_KEY = import.meta.env?.DEV === true ? CARTO_API_KEY_DEV : CARTO_API_KEY_PROD;

// CARTO-Vektorkarten: offizielle, von CARTO gehostete Style-URLs (CARTO empfiehlt sie statt eigener Kopien, weil sich die
// referenzierten Kacheln, Schriften und Symbole ändern können). Der Schlüssel steht in der Style-URL; CARTO setzt ihn dann
// selbst in alle URLs des Stils (Kacheln, Schriften, Symbole auf tiles.basemaps.cartocdn.com). Raster und Vektor teilen
// sich das Monatskontingent.
const cartoVectorStyleUrl = (name) => `https://basemaps.cartocdn.com/gl/${name}-gl-style/style.json?key=${CARTO_API_KEY}`;
// Link laut https://carto.com/attribution/ („The word CARTO links to this page“)
const CARTO_ATTRIBUTION = '&copy; <a href="https://carto.com/attribution/" target="_blank" rel="noopener noreferrer">CARTO</a>';

// Geländeschummerung der eigenen Grundkarte (basemap-style.js, Terrarium-Kacheln von s3.amazonaws.com/elevation-tiles-prod):
// Die Quellen der Mapzen Terrain Tiles verlangen Namensnennung (https://github.com/tilezen/joerd/blob/master/docs/attribution.md).
// Für DACHLiLu: EU-DEM (Copernicus), DGM Österreich (CC BY 3.0 AT) und SRTM (USGS). Volltext in docs/DATENQUELLEN.md und
// im Dialog „Info & Recht“; Karte und Export nennen die Kurzform mit Link.
export const ELEVATION_ATTRIBUTION =
  '| Relief: <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener noreferrer">Mapzen Terrain Tiles</a> ' +
  '(Copernicus EU-DEM, &copy; offene Daten Österreichs DGM, USGS SRTM)';
export const ELEVATION_TEXT_ATTRIBUTION = "Relief: Mapzen Terrain Tiles (Copernicus EU-DEM, © offene Daten Österreichs DGM, USGS SRTM)";

// Die Quellen nennen das Jahr des Abrufs. Die Befliegung kann länger zurückliegen.
const year = new Date().getFullYear();
const sourceLink = (href, label) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`;
const dlBy = sourceLink('https://www.govdata.de/dl-de/by-2-0', 'dl-de/by-2-0');
const dlZero = sourceLink('https://www.govdata.de/dl-de/zero-2-0', 'dl-de/zero-2-0');
const ccBy = sourceLink('https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0');
// MapLibre setzt für jede Kachel die projizierten Grenzen in Metern ein.
const aerialWms = (url, layer) => `${url}?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=${layer}&STYLES=&SRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=256&HEIGHT=256&FORMAT=image/jpeg`;

export const Config = {
  // ----------------------------------------------------------------------------------------
  // 1) Startverhalten der Karte
  // ----------------------------------------------------------------------------------------

  /**
   * Startposition beim Laden (Default-View).
   * Aktuell: Schnaittach.
   * Format: [lat, lon]
   */
  defaultCenter: [49.555, 11.35],
  // Hintergrund beim Start und für unbekannte Ebenen im Link (default-layer.js): Liegt der Startort in
  // defaultLayerArea (DACHLiLu), die eigene Feuerwehr-Grundkarte, sonst defaultLayerElsewhere. Ragt der Ausschnitt
  // über das Rechteck der Grundkarte hinaus, liegt CARTO darunter; ohne WebGL oder Basiskarte ersetzt CARTO sie ganz.
  defaultLayer: "ofm",
  // Frühere Ebenen-Kennungen in Links → heutige Ebene (Testphase der CARTO-Vektorkarten)
  layerAliases: { voyager_vector: "voyager", positron_vector: "positron", dark_vector: "dark" },
  defaultLayerElsewhere: "voyager",
  defaultLayerArea: DACHLILU_COVERAGE,

  /**
   * Zoomstufen:
   * - defaultZoom: beim Laden
   * - searchZoom: nach Suche (z.B. Nominatim)
   * - locateZoom: nach Standortbestimmung (GPS)
   */
  defaultZoom: 14,
  searchZoom: 16,
  locateZoom: 17,

  // ----------------------------------------------------------------------------------------
  // 2) Dienste / APIs
  // ----------------------------------------------------------------------------------------

  /**
   * Overpass-Endpunkte (Fallback-Liste).
   * Idee: Wenn ein Server langsam ist oder ausfällt, kann auf den nächsten gewechselt werden.
   */
  overpassEndpoints: [
    "https://overpass-api.de/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
    "https://z.overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
  ],

  /**
   * Nominatim Basis-URL (Geocoding / Suche).
   * Hinweis: Nominatim hat Nutzungsrichtlinien (Rate-Limits, User-Agent/Referer etc.).
   */
  nominatimUrl: "https://nominatim.openstreetmap.org",

  /**
   * Daten-Pipeline (PMTiles-Vektorkacheln über Cloudflare R2).
   * Wird bevorzugt, wenn das Kartenfenster im Abdeckungsbereich liegt.
   */
  pipeline: {
    enabled: true,
    url: "https://pipeline.openfiremap.org",
    usePmtiles: true,
    pmtilesFile: "openfiremap.pmtiles",
    maxVisibleTiles: 300, // oberhalb dieses Limits übernimmt Overpass auch für Gemeindegrenzen
    // Änderungen seit dem OSM-Datenstand der Pipeline (metadata.json: osm_data_until) per Overpass
    // `newer:` für den sichtbaren Ausschnitt nachladen. Findet neue und geänderte Objekte, keine gelöschten.
    liveDelta: true,
    // Cache-Dauer für das Delta je Ausschnitt (kurz, damit frisch gemappte Objekte bald erscheinen)
    liveDeltaCacheTtlMs: 10 * 60 * 1000,
    // Frische-Check: Jede Overpass-Antwort nennt ihren Datenstand (osm3s.timestamp_osm_base). Ein Delta gilt nur, wenn dieser
    // Stand neuer als der Pipeline-Stand ist und höchstens so weit zurückliegt. Sonst (z. B. ein Spiegel mit Tagesdaten)
    // hätte der Server nichts Neues und die Anzeige würde fälschlich „aktiv, 0 Änderungen“ melden.
    liveDeltaMaxLagMs: 6 * 60 * 60 * 1000,
    // Abdeckungsbereich DACHLiLu (Deutschland, Österreich, Schweiz, Luxemburg, Liechtenstein)
    // Äußere Bounding-Box für schnelle Vorfilterung (O(1))
    bounds: {
      south: 45.8, // Südspitze Schweiz (Chiasso/Tessin)
      west: 5.7,   // Westrand Luxemburg
      north: 55.1, // Nordschwelle Sylt / Flensburg
      east: 17.2   // Ostrand Burgenland (Österreich)
    },
    // Exaktes Grenzpolygon der DACHLiLu-Region (nach innen gepuffert, WGS84 [lat, lon]).
    // Verhindert zuverlässig, dass Grenzstädte in Nachbarländern außerhalb von DACHLiLu
    // (z. B. Frankreich, Italien, Tschechien, Polen, Dänemark) fälschlicherweise
    // über die Pipeline angefragt werden und leer bleiben.
    coveragePolygon: DACHLILU_COVERAGE,
    // Europa-Erweiterung: je Land eine PMTiles-Datei, verzeichnet im Manifest eu/regions.json (Pipeline-Repo).
    // pipeline.js nutzt europe.js für Eignung und Abfrage mehrerer Dateien (DACHLiLu plus Länder). Seit dem Ausrollen
    // aller 40 Länder an, seit 28.11.2026 mit Japan, Taiwan und Malaysia-Singapur-Brunei (gleiches Manifest, Präfix eu/).
    // Abschalten (Notbremse): enabled auf false, dann gilt wieder nur DACHLiLu, der Rest geht über Overpass.
    europe: {
      enabled: true,
      manifestPath: "eu/regions.json",
      manifestTimeoutMs: 3000,
      manifestTtlMs: 10 * 60 * 1000, // wie metadata.json: spätestens nach 10 Minuten neu prüfen
      manifestRetryMs: 30 * 1000,    // nach einem Fehler frühestens nach 30 s erneut versuchen (nicht bei jeder Kartenbewegung)
      minZoom: 12,                   // wie die DACHLiLu-Prüfung
      ringPlanTimeoutMs: 1500,       // so lange wartet der Pufferring nach dem Erst-Render auf die Header seiner Länder-Dateien
      // Grobe Umrandungen der Länder, je Rechteck [West, Süd, Ost, Nord]: Europa (Azoren bis Zypern, Madeira bis
      // Spitzbergen), Japan, Taiwan, Malaysia-Singapur-Brunei. Außerhalb aller Rechtecke wartet der erste Abruf nicht auf
      // das Manifest. Ein Test stellt sicher, dass jedes Länder-Rechteck in einem davon liegt.
      roughBounds: [
        [-32, 29, 36, 82],
        [122, 20, 155, 46],
        [118, 20.5, 123.5, 27],
        [99, 0.5, 120, 8]
      ]
    }
  },

  /**
   * Objektfotos (open-object-photos, Beta): Fotos von Hydranten, Ansaugpunkten, Zisternen, Defibrillatoren und Wachen aus den Verzeichnissen der Wehren.
   * - enabled: Notbremse (false = Schalter ausgeblendet, nichts wird geladen)
   * - registryUrl: Liste der Verzeichnisse; jedes Verzeichnis liegt auf GitHub Pages
   * - allowedHosts: Hosts, von denen Registry, Verzeichnisse und Bilder geladen werden dürfen. Muss exakt zu
   *   img-src/connect-src in index.html passen (test/photos.test.js prüft das). Neue Wehr in der Registry =
   *   Host hier und in der CSP ergänzen, sonst werden ihre Fotos nicht geladen.
   * - storageKey: Nutzereinstellung „Objektfotos“ (Standard aus, '1' = an)
   * - minZoom: erst ab dieser Zoomstufe werden Manifeste geladen
   * - radiusM: Suchradius je Art um den Marker (Wachen sind groß, der Marker sitzt in der Mitte)
   * - fetchRadiusM: Zellen in diesem Umkreis werden beim Öffnen des Dialogs geladen
   * - registryRetryMs: nach einem Fehler beim Laden der Liste frühestens so spät erneut versuchen
   * - refreshMs: Verzeichnisstand höchstens so lange behalten (neu veröffentlichte Fotos ändern Dateinamen)
   * - positionColor: Farbe von Aufnahmeort-Pfeil und Linie im Foto-Dialog
   * - helpPath: Hilfeseite hinter dem BETA-Zeichen am Schalter (Deutsch, sonst Englisch)
   * - gapsStorageKey: Nutzereinstellung „Fehlende Fotos zeigen“ (Standard aus, nur wirksam mit „Objektfotos“)
   * - gapsDebounceMs: so lange nach dem letzten Verschieben bzw. Zeichnen warten, bevor der Modus neu prüft
   */
  photos: {
    enabled: true,
    registryUrl: 'https://frnkmrz.github.io/open-object-photos/registry/publishers.json',
    allowedHosts: ['frnkmrz.github.io', 'ff-rollhofen.github.io'],
    storageKey: 'ofm_photos',
    minZoom: 15,
    radiusM: { fire_hydrant: 12, suction_point: 30, water_tank: 30, defibrillator: 30, fire_station: 60 },
    fetchRadiusM: 100,
    registryRetryMs: 60 * 1000,
    refreshMs: 5 * 60 * 1000, // Verzeichnisstand (Manifeste, Zellindizes) höchstens so lange behalten, dann neu laden
    positionColor: '#2563eb', // Aufnahmeort und Linie zum Objekt auf der Karte
    panPaddingPx: 40, // Abstand des Aufnahmeorts zum Kartenrand bzw. zum Dialog, wenn die Karte nachrückt
    helpPath: { de: '/help/object-photos/', en: '/help/en/object-photos/' },
    gapsStorageKey: 'ofm_photo_gaps',
    gapsDebounceMs: 300,
    // Foto-Link (?photo=…): so lange höchstens auf die Marker warten, damit der Dialog am Objekt hängt (20 × 500 ms)
    linkMarkerWaitSteps: 20,
    linkMarkerWaitMs: 500,
    // Roter Punkt „du“ im Foto-Kompass: Ring = compassRangeM, weiter weg sitzt der Punkt am Ring (nur Richtung).
    // Live per watchPosition, solange ein Foto groß offen ist, nur wenn die Person sich in der Sitzung geortet hat.
    compassRangeM: 50,
    // Foto ohne Blickrichtung: Der Kompass zeigt ersatzweise die Richtung Aufnahmeort → Objekt, aber nur ab diesem
    // Abstand (näher dran ist die GPS-Ungenauigkeit größer als der Abstand, die Richtung wäre Zufall).
    compassMinObjectDistanceM: 10,
    compassWatchMaxAgeMs: 5000,
  },

  /**
   * Ortsplan (/ortsplan/; /ortsplan/blatt/ leitet alte Links weiter): nur am Computer, Link in der Hilfe, kein Menüeintrag.
   * Alle Quellen liegen bei der Pipeline-Domain (pipeline.url): Basiskarte (DACHLiLu) laut Zeigerdatei, Feuerwehr-Ebenen
   * (pipeline.pmtilesFile) und metadata.json (Datenstand).
   */
  ortsplan: {
    // Größte Maßstabszahl (1:100.000): so weit lässt sich herauszoomen, um einen Ort zu finden
    maxScale: 100000,
    canvasMaxSidePx: 8192,
    // Eigenes Desktop-Flächenlimit für den Ortsplan: erlaubt echte 150 dpi auch auf A0 (7022 × 4967 px ≈ 34,9 MP)
    canvasMaxAreaPx: 7200 * 5200,

    // Notbremse: false -> die Seite zeigt nur den Hinweis "zurzeit nicht verfügbar"
    enabled: true,
    // Zeigerdatei der Basiskarte, relativ zu pipeline.url: { file, built_at, osm_data_until, size_bytes }. "file" ist der Pfad der
    // PMTiles-Datei (mit Datum im Namen) relativ zu pipeline.url. Fehlt die Zeigerdatei, ist die Basiskarte noch nicht veröffentlicht.
    basemapManifest: "basemap/de.json",
    manifestTimeoutMs: 8000,
    placeLookupTimeoutMs: 8000,
    // So lange darf die Karte in Druckauflösung laden, bevor der Export mit einer Meldung abbricht
    printTimeoutMs: 120000,
    // Einbahn-Ebene der Pipeline (GeoJSON, relativ zu pipeline.url). null: noch nicht vorhanden, dann zeichnet der Plan keine Einbahnpfeile.
    onewayFile: null,
    // Smartphones sind ausgeschlossen: Touch-Bedienung (pointer: coarse) und kurze Seite des Fensters unter diesem Wert in Pixeln
    phoneMaxShortSide: 600
  },

  /**
   * Wege nach Zustand auf der eigenen Grundkarte (basemap-ways.js): zweite Datei der Pipeline-Domain neben der Basiskarte.
   * Fehlt sie, fällt sie aus oder liegt der Ausschnitt außerhalb ihres Gebiets, zeichnet die Grundkarte ihre eigenen Wege.
   */
  basemapWays: {
    // Notbremse: false -> nichts laden, überall die bisherigen Wege
    enabled: true,
    // Zeigerdatei relativ zu pipeline.url: { file, osm_data_until, coverage (MultiPolygon) }
    manifest: "basemap/ways.json",
    // Zeigerdatei und Kopf der Datei
    timeoutMs: 8000,
    // So lange dürfen Kacheln ausstehen, bevor die bisherigen Wege zurückkommen; im Druck kürzer
    tileTimeoutMs: 20000,
    printTileTimeoutMs: 8000,
    // Nach einem Ausfall frühestens nach dieser Zeit beim nächsten Verschieben der Karte neu versuchen
    retryMs: 60000,
    // Schalter im Ebenenmenü, Standard an; gespeichert wird je Schalter '1' oder '0' (Datenschutzerklärung nennt beide)
    limits: {
      height: { storageKey: "ofm_limit_height" },
      weight: { storageKey: "ofm_limit_weight" }
    }
  },

  // ----------------------------------------------------------------------------------------
  // 3) Basemap-Layer
  // ----------------------------------------------------------------------------------------

  /**
   * CARTO API-Key für Raster-Basemaps (Voyager, Positron, Dark), siehe CARTO_API_KEY oben.
   */
  cartoApiKey: CARTO_API_KEY,

  /**
   * Höchstdauer für das Laden eines CARTO-Vektorstils (basemap-carto.js). Danach Rückfall auf den Raster-Zwilling
   * (Anzeige) bzw. die Rasterkacheln (Export); der nächste Versuch lädt neu.
   */
  cartoStyleTimeoutMs: 15000,

  /**
   * CARTO-Logo bei sichtbarer CARTO-Vektorkarte (Bedingung des CARTO Vector Grant: Logo mit Link auf carto.com neben
   * der Quellenangabe, siehe map.js setCartoLogo).
   * - src: offizielles Logo „Positive“ (für helle Hintergründe) von https://carto.com/brand/ (Paket
   *   CARTO-logo-positive.zip, SVG unverändert). Steht auf weißem Feld, passt darum auf jeder Karte; null = Schriftzug.
   * - width/height: Anzeigegröße in px (Seitenverhältnis der Datei 230 × 90)
   * Der Export zeichnet dasselbe Logo in PNG und PDF (carto-logo.js drawCartoLogo).
   */
  cartoLogo: {
    href: "https://carto.com/",
    src: "/carto/CARTO-logo-positive.svg",
    width: 56,
    height: 22,
  },

  // Einblenddauer der Quellen auf dem Handy gemäß OSM-Attributionsrichtlinie.
  mapCreditsMs: 5000,

  // Nur auf der interaktiven Grundkarte. Die eigenständigen Rasterkarten bleiben unabhängig.
  aerial: {
    timeoutMs: 15000,
    pathBorderPx: 1.2,
    day: { 'raster-saturation': -0.38, 'raster-brightness-min': 0.18 },
    night: { 'raster-saturation': -0.48, 'raster-brightness-min': 0.06, 'raster-brightness-max': 0.55 },
    maxZoom: 19,
    providers: {
      BY: {
        name: 'Bayern DOP',
        attr: '<a href="https://geodaten.bayern.de/opengeodata/" target="_blank" rel="noopener noreferrer">© Datenquellen: Bayerische Vermessungsverwaltung</a>, Europäische Union, enthält Copernicus Sentinel-2 Daten 2018, verarbeitet durch das Bundesamt für Kartographie und Geodäsie (BKG), <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>',
      },
      BW: {
        name: 'LGL-BW',
        url: aerialWms('https://owsproxy.lgl-bw.de/owsproxy/ows/WMS_LGL-BW_ATKIS_DOP_20_C', 'IMAGES_DOP_20_RGB'),
        attr: `${sourceLink('https://www.lgl-bw.de/', 'LGL-BW')} (${year}), ${dlBy}`,
      },
      BB: {
        name: 'Berlin / Brandenburg',
        url: aerialWms('https://isk.geobasis-bb.de/mapproxy/dop20c/service/wms', 'bebb_dop20c'),
        attr: `© GeoBasis-DE/LGB, ${dlBy} · © Geoportal Berlin, ${dlZero}`,
      },
      MV: {
        name: 'GeoBasis-DE/M-V',
        url: aerialWms('https://www.geodaten-mv.de/dienste/adv_dop', 'mv_dop'),
        attr: `© GeoBasis-DE/M-V ${year}, ${ccBy}`,
      },
      NW: {
        name: 'Geobasis NRW',
        url: aerialWms('https://www.wms.nrw.de/geobasis/wms_nw_dop', 'nw_dop_rgb'),
        attr: `© Geobasis NRW, ${dlZero}`,
      },
      RP: {
        name: 'LVermGeoRP',
        url: aerialWms('https://geo4.service24.rlp.de/wms/rp_dop20.fcgi', 'rp_dop20'),
        attr: `© GeoBasis-DE / ${sourceLink('https://lvermgeo.rlp.de/', 'LVermGeoRP')} (${year}), ${dlBy}`,
      },
      SN: {
        name: 'GeoSN',
        url: aerialWms('https://geodienste.sachsen.de/wms_geosn_dop-rgb/guest', 'sn_dop_020'),
        attr: `© GeoSN, ${dlBy}`,
      },
      TH: {
        name: 'GDI-Th',
        url: aerialWms('https://www.geoproxy.geoportal-th.de/geoproxy/services/DOP', 'th_dop'),
        attr: `© GDI-Th, ${ccBy}`,
      },
      HB: {
        name: 'Bremen',
        url: aerialWms('https://geodienste.bremen.de/wms_dop_lb', 'dop10_2025_HB'),
        attr: `Landesamt GeoInformation Bremen, ${ccBy}`,
      },
      BHV: {
        name: 'Bremerhaven',
        url: aerialWms('https://geodienste.bremen.de/wms_dop_lb', 'dop10_2025_BHV'),
        attr: `Landesamt GeoInformation Bremen, ${ccBy}`,
      },
      // Nur die offene Aufnahme 2026 verwenden. Für 2023 gelten gesonderte Rechte.
      HH: {
        name: 'Hamburg',
        url: aerialWms('https://geodienste.hamburg.de/wms_dop_zeitreihe_unbelaubt', 'dop_zeitreihe_unbelaubt') + '&TIME=2026',
        attr: `Freie und Hansestadt Hamburg, Landesbetrieb Geoinformation und Vermessung (LGV), ${dlBy}`,
      },
      NI: {
        name: 'LGLN',
        url: aerialWms('https://opendata.lgln.niedersachsen.de/doorman/noauth/dop_wms', 'ni_dop20'),
        attr: `LGLN (${year}), ${ccBy}`,
      },
      SL: {
        name: 'LVGL-SL',
        url: aerialWms('https://geoportal.saarland.de/freewms/truedop', 'sl_dop20_rgb'),
        attr: `© GeoBasis DE/LVGL-SL (${year}), ${dlBy}`,
      },
      ST: {
        name: 'LVermGeo ST',
        url: aerialWms('https://www.geodatenportal.sachsen-anhalt.de/wss/service/ST_LVermGeo_DOP_WMS_OpenData/guest', 'lsa_lvermgeo_dop20_2'),
        attr: `© GeoBasis-DE / LVermGeo ST, ${dlBy}`,
      },
      SH: {
        name: 'LVermGeo SH',
        url: aerialWms('https://dienste.gdi-sh.de/WMS_SH_DOP20col_OpenGBD', 'sh_dop20_rgb'),
        attr: `© GeoBasis-DE/LVermGeo SH/${ccBy}`,
      },
      AUT: {
        name: 'basemap.at',
        url: 'https://maps.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/{z}/{y}/{x}.jpeg',
        attr: `Datenquelle: ${sourceLink('https://basemap.at/', 'basemap.at')}, ${ccBy}`,
      },
      CHE: {
        name: 'swisstopo',
        url: 'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/{z}/{x}/{y}.jpeg',
        attr: sourceLink('https://www.swisstopo.admin.ch/', '© swisstopo (SWISSIMAGE)'),
      },
    },
  },

  /**
   * Karten-Hintergründe (Basemaps).
   * - url: Tile-URL-Template
   * - attr: Attribution für die Webseite (HTML erlaubt)
   * - textAttr: Attribution für Export (Plain Text)
   * - maxZoom: Maximaler Zoom der Basemap
   */
  layers: {
    // Eigene Basiskarte: Protomaps-Vektorkarte im Feuerwehr-Stil, Rechteck um DACHLiLu, siehe basemap-ofm.js.
    // "underlay": CARTO-Vektorkarte darunter (lädt nur, wenn der Ausschnitt über das Rechteck der Datei hinausragt;
    // scheitert sie, ihr Raster-Zwilling). Der Export zeichnet die Vektorkarte selbst (renderBasemapToCanvas), außerhalb
    // der Datei darunter "exportUnderlay" (CARTO-Vektor); "exportLayer" (Raster) ist Rückfall für beides.
    ofm: {
      vector: true,
      underlay: "voyager",
      // Quellenangabe der Fremdkarte, solange sie sichtbar ist (OSM steht schon in attr)
      underlayAttr: CARTO_ATTRIBUTION,
      exportUnderlay: "voyager",
      exportLayer: "voyager_raster",
      attr:
        OSM_ATTRIBUTION + ' ' +
        '&copy; <a href="https://protomaps.com" target="_blank" rel="noopener noreferrer">Protomaps</a> ' + ELEVATION_ATTRIBUTION,
      textAttr: "© Protomaps | " + ELEVATION_TEXT_ATTRIBUTION,
      maxZoom: 19,
    },
    ofm_night: {
      vector: true,
      night: true,
      underlay: "dark",
      underlayAttr: CARTO_ATTRIBUTION,
      // Export wie bei ofm hell (Papier)
      exportUnderlay: "voyager",
      exportLayer: "voyager_raster",
      attr: OSM_ATTRIBUTION + ' ' +
        '&copy; <a href="https://protomaps.com" target="_blank" rel="noopener noreferrer">Protomaps</a> ' + ELEVATION_ATTRIBUTION,
      textAttr: "© Protomaps | " + ELEVATION_TEXT_ATTRIBUTION,
      maxZoom: 19,
    },
    // CARTO-Rasterkarten: nur noch Rückfall der Vektorkarten (kein WebGL, Stil nicht ladbar) und Kachelquelle der
    // Rückfälle im Export. internal: nicht wählbar (kein Knopf, ein Link damit startet die Standard-Ebene).
    voyager_raster: {
      internal: true,
      url: `https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key=${CARTO_API_KEY}`,
      attr:
        OSM_ATTRIBUTION + ' ' + CARTO_ATTRIBUTION,
      textAttr: "© CARTO",
      maxZoom: 18,
    },
    positron_raster: {
      internal: true,
      url: `https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png?key=${CARTO_API_KEY}`,
      attr:
        OSM_ATTRIBUTION + ' ' + CARTO_ATTRIBUTION,
      textAttr: "© CARTO",
      maxZoom: 18,
    },
    dark_raster: {
      internal: true,
      url: `https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png?key=${CARTO_API_KEY}`,
      attr:
        OSM_ATTRIBUTION + ' ' + CARTO_ATTRIBUTION,
      textAttr: "© CARTO",
      maxZoom: 18,
    },
    // CARTO-Vektorkarten (siehe basemap-carto.js). Tragen seit der Ablösung der Rasterkarten deren Kennungen, damit
    // alte Links weiter passen; die Kennungen aus der Testphase (voyager_vector …) leiten layerAliases hierher.
    // - vector: "carto" (die eigene Grundkarte hat vector: true)
    // - styleUrl: gehosteter CARTO-Stil mit Schlüssel
    // - exportLayer: Raster-Zwilling; Rückfall, wenn WebGL oder der Stil fehlt (Anzeige und Export)
    // - cartoLogo: CARTO-Logo mit Link auf carto.com, solange die Ebene sichtbar ist (Bedingung des Vector Grant)
    voyager: {
      vector: "carto",
      styleUrl: cartoVectorStyleUrl("voyager"),
      exportLayer: "voyager_raster",
      cartoLogo: true,
      attr: OSM_ATTRIBUTION + ' ' + CARTO_ATTRIBUTION,
      textAttr: "© CARTO",
      maxZoom: 19,
    },
    positron: {
      vector: "carto",
      styleUrl: cartoVectorStyleUrl("positron"),
      exportLayer: "positron_raster",
      cartoLogo: true,
      attr: OSM_ATTRIBUTION + ' ' + CARTO_ATTRIBUTION,
      textAttr: "© CARTO",
      maxZoom: 19,
    },
    dark: {
      vector: "carto",
      styleUrl: cartoVectorStyleUrl("dark-matter"),
      exportLayer: "dark_raster",
      cartoLogo: true,
      night: true,
      attr: OSM_ATTRIBUTION + ' ' + CARTO_ATTRIBUTION,
      textAttr: "© CARTO",
      maxZoom: 19,
    },
    satellite: {
      url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      attr:
        OSM_ATTRIBUTION + ' | ' +
        "Tiles © Esri — Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, " +
        "Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community",
      textAttr: "Tiles © Esri — Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community",
      maxZoom: 18,
      maxNativeZoom: 17
    },
    topo: {
      url: "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png",
      attr:
        'Daten: &copy; <a href="https://openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>-Mitwirkende, SRTM | ' +
        'Darstellung: &copy; <a href="https://opentopomap.org" target="_blank" rel="noopener noreferrer">OpenTopoMap</a> ' +
        '(<a href="https://creativecommons.org/licenses/by-sa/3.0/">CC-BY-SA</a>)',
      textAttr: "© SRTM | Darstellung: © OpenTopoMap (CC BY-SA 3.0)",
      maxZoom: 17
    },
    osm: {
      url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
      attr: OSM_ATTRIBUTION,
      textAttr: "© OpenStreetMap contributors",
      maxZoom: 18,
    },
    osmde: {
      url: "https://tile.openstreetmap.de/{z}/{x}/{y}.png",
      attr: OSM_ATTRIBUTION,
      textAttr: "© OpenStreetMap contributors",
      maxZoom: 18,
    },
    bayern: {
      url: "https://wmtsod{s}.bayernwolke.de/wmts/by_webkarte/smerc/{z}/{x}/{y}",
      subdomains: ["1","2","3","4"],
      attr: OSM_ATTRIBUTION + " | Kartendaten: &copy; Bayerische Vermessungsverwaltung (OpenData)",
      textAttr: "© Bayerische Vermessungsverwaltung (OpenData)",
      maxZoom: 19
    },
    bayern_dop: {
      url: "https://wmtsod{s}.bayernwolke.de/wmts/by_dop/smerc/{z}/{x}/{y}",
      subdomains: ["1","2","3","4"],
      attr: OSM_ATTRIBUTION + " | Kartendaten: &copy; Bayerische Vermessungsverwaltung (DOP)",
      textAttr: "© Bayerische Vermessungsverwaltung (DOP)",
      maxZoom: 19
    }
  },

  // ----------------------------------------------------------------------------------------
  // 4) Export
  // ----------------------------------------------------------------------------------------

  // Export: Zeitlimits des Datenabrufs (Pipeline zuerst, danach alle Overpass-Server zusammen)
  exportPipelineTimeoutMs: 20 * 1000,
  exportFetchTimeoutMs: 75 * 1000,

  /**
   * Größte Seitenlänge einer Export-Fläche in km (10 × 10 km). Verhindert Browser-Abstürze und überlange Abrufe.
   * Gilt für Auswahl (Rechteck ziehen, Ausschnitt übernehmen) und beim Export selbst für alle Formate.
   */
  exportMaxSideKm: 10,
  exportCanvasMaxSidePx: 14000,
  // Sichere Bildgrenze für jeden Browser (Safari auf iPhone/iPad: 16,7 Mio. Pixel je Canvas). Bei Zoom 18 reicht das nur
  // für etwa 1,5 × 1,5 km.
  exportCanvasMaxAreaPx: 4096 * 4096,
  // Größere Grenze für Computer (Maus/Trackpad als Hauptzeiger), wenn der Browser einen Canvas dieser Größe tatsächlich
  // anlegt (einmal gemessen, exportCanvasAreaLimit in export.js): Zoom 18 dann bis etwa 3 × 3 km. null = immer die sichere.
  exportCanvasLargeAreaPx: 8192 * 8192,

  /**
   * Export „Nur Karte“ (ohne Rahmen, Kopf und Fußzeile; Quellenangabe klein im Bild, siehe drawPlainOverlay in export.js)
   * - pdfDpi: Auflösung, mit der ein freies Format die PDF-Seite bestimmt (Seite = Bildgröße statt A4 mit Rand)
   * - printSafeMm: Abstand von Quellenangabe und Maßstab zum Blattrand; Drucker lassen 4–5 mm unbedruckt
   * - fontMinPx/fontMaxPx/fontPerPx: Schriftgröße der Quellenangabe (logische Pixel) = längere Bildseite / fontPerPx
   * - attributionMaxShare: höchstens dieser Anteil der Bildbreite für den Kasten, sonst Zeilenumbruch
   * - scaleBarMinWidthPx: schmalere Bilder bekommen keinen Maßstab (die Quellenangabe hat Vorrang)
   */
  exportPlain: {
    pdfDpi: 150,
    printSafeMm: 6,
    fontMinPx: 12,
    fontMaxPx: 28,
    fontPerPx: 160,
    attributionMaxShare: 0.6,
    scaleBarMinWidthPx: 400,
  },

  /**
   * Druckkurve für PNG/PDF-Export je Hintergrundkarte (siehe print-tone.js). Die Bildschirmkarten sind für Papier zu blass.
   * - blackPoint: Tonwert, der schwarz wird (je höher, desto kräftiger)
   * - whitePoint: Hintergrundfarbe der Ebene je Kanal [r, g, b]; wird reines Papierweiß
   * - gamma: > 1 dunkelt helle Töne ab (Gebäude, Straßenränder)
   * Ebenen ohne Eintrag bleiben unverändert (Satellit/Luftbild, Dark, Topo und Bayern sind schon kontrastreich).
   * Abgestimmt am 23.11.2026 an Nürnberg Altstadt, Zoom 18.
   */
  exportPrintTone: {
    // CARTO-Vektor: Hintergrundfarbe aus dem Stil (background-color); Raster-Zwilling als Rückfall im Export
    voyager: { blackPoint: 100, whitePoint: [251, 248, 243], gamma: 1.9 },
    positron: { blackPoint: 100, whitePoint: [250, 250, 248], gamma: 1.9 },
    voyager_raster: { blackPoint: 100, whitePoint: [250, 246, 240], gamma: 1.9 },
    positron_raster: { blackPoint: 100, whitePoint: [246, 246, 245], gamma: 1.9 },
    osm: { blackPoint: 40, whitePoint: [255, 255, 255], gamma: 1.4 },
    osmde: { blackPoint: 40, whitePoint: [255, 255, 255], gamma: 1.4 },
  },

  /**
   * Schwarz-Weiß-Druck (Export-Schalter „S/W“, siehe print-tone.js): Kurve auf die Leuchtdichte nach der Farbkurve.
   * - blackPoint/whitePoint: Grauwerte, die schwarz bzw. Papierweiß werden (whitePoint < 255 spart Toner bei
   *   fast weißen Flächen)
   * - gamma: > 1 dunkelt mittlere Töne ab (Gebäude, Wasser, Grünflächen bleiben unterscheidbar)
   * - invertLayers: dunkle Ebenen, deren Helligkeit umgekehrt wird (heller Hintergrund statt schwarzer Fläche)
   * - layerOverrides: eigene Werte je Ebene. Luftbilder bleiben neutral (die Kurve würde sie fast schwarz machen).
   * Gilt für alle Ebenen. Symbole, Grenzen und Texte bleiben farbig.
   * Abgestimmt am 25.11.2026 an Nürnberg Altstadt, Zoom 17 (Voyager, OSM Deutschland, Dark, Satellit).
   */
  exportMonochrome: {
    blackPoint: 20,
    whitePoint: 250,
    gamma: 1.8,
    invertLayers: ["dark", "dark_raster"],
    layerOverrides: {
      satellite: { blackPoint: 0, whitePoint: 255, gamma: 1 },
      bayern_dop: { blackPoint: 0, whitePoint: 255, gamma: 1 },
    },
  },

  rasterExport: {
    manifestUrl: import.meta.env.VITE_RASTER_MANIFEST_URL?.trim() || 'https://raster-pilot.openfiremap.org/manifest.json',
    minZoom: 12,
    maxZoom: 18,
    maxTiles: 2000,
    maxPngBytes: 32 * 1024 * 1024,
    parallel: 4,
    timeoutMs: 90000,
  },

  // ----------------------------------------------------------------------------------------
  // 5) Farben
  // ----------------------------------------------------------------------------------------

  /**
   * Zentrale Farbpalette.
   * Änderung hier wirkt sich überall aus (Karte & Export), sofern die Werte dort genutzt werden.
   */
  colors: {
    // Marker-Füllungen tragen weiße Zeichen/Buchstaben: Kontrast zu Weiß mindestens 4,5:1 (WCAG 1.4.3, getestet in test/marker-colors.test.js)
    station: "#dc2626", // Rot (Feuerwachen)
    hydrant: "#dc2626", // Rot (Standard-Hydranten)
    water: "#2563eb", // Blau (Wasser/Zisternen/Teiche)
    defib: "#15803d", // Grün (Defibrillatoren)

    rangeCircle: "#f97316", // Orange (100 m Radius-Kreis)
    selection: "#3b82f6", // Blau (Auswahl-Rechteck Export)
    bounds: "#333333", // Dunkelgrau (Standard)
    boundsNight: "#b8c0bd", // Hellgrau auf der Nachtkarte
    boundsSatellite: "#ffff00", // Gelb (für Satellit)

    textMain: "#0f172a", // Dunkelblau (Titel im Export)
    textSub: "#334155", // Grau-Blau (Datum/Footer im Export)
    bgHeader: "rgba(255, 255, 255, 0.98)", // Hintergrund für Header-Box
  },

  // ----------------------------------------------------------------------------------------
  // 6) Technische Steuerung / Performance
  // ----------------------------------------------------------------------------------------

  /**
   * Performance-/Robustheits-Parameter.
   * - overpassTimeoutMs: Timeout pro Overpass-Request und Server (jeder Server wird höchstens einmal probiert)
   * - overpassDeltaTimeoutMs / overpassDeltaMaxEndpoints: das Live-Nachladen ist nur Zugabe zur Pipeline und soll bei Überlast
   *   schnell aufgeben: kürzeres Timeout, höchstens so viele Server, kein Warten auf abgelaufene Sperrzeiten
   * - endpointStaleMs: so lange wird ein Server, dessen Daten für das Live-Nachladen zu alt waren, dafür übersprungen
   *   (für normale Abfragen bleibt er nutzbar)
   * - endpointDemoteMs: so lange stehen Server nach einem Fehler hinten in der Reihenfolge, auch nach einem Neuladen der Seite
   * - moveDebounceMs: Entprellung bei Kartenbewegungen (verhindert Request-Stürme)
   * - cacheTtlMs: Cache-Gültigkeit (ms)
   */
  performance: {
    overpassTimeoutMs: 25000,
    overpassDeltaTimeoutMs: 8000,
    overpassDeltaMaxEndpoints: 2,
    endpointDemoteMs: 2 * 60 * 1000,
    endpointStaleMs: 15 * 60 * 1000,
   moveDebounceMs: 400,
    hydrantStatusShowDelayMs: 500,
    hydrantStatusSlowAfterMs: 6000,
    hydrantStatusSuccessDurationMs: 1600,
   cacheTtlMs: 5 * 60 * 1000, // 5 Minuten
  },

  /**
   * Sprachbedienung (Mikrofon-Knopf auf der Karte, assistant/voice-setting.js):
   * - enabled: Notbremse. false = nie laden, Schalter in „Info & Recht“ ausgeblendet (gilt auch für ?voice=1).
   * - storageKey: Nutzerschalter in „Info & Recht“ ('0' = aus, '1' = an; ohne Eintrag an).
   *   ?voice=1 lädt immer (Test, erlaubt voice_endpoint/voice_provider), ?voice=0 lässt sie für diesen Aufruf aus.
   * - allowedEndpoints: feste Allowlist erlaubter Proxy-Endpunkte (verhindert Datenabfluss über präparierte Links).
   *   http://localhost:8787 wird nur auf localhost/127.0.0.1 zugelassen.
   */
  voice: {
    enabled: true,
    storageKey: "ofm_voice",
    allowedEndpoints: [
      "https://voice.openfiremap.org",
    ],
    localDevEndpoint: "http://localhost:8787",
  },
};
