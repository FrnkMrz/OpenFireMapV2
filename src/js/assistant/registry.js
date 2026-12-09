/**
 * ==========================================================================================
 * DATEI: assistant/registry.js
 * ZWECK: Zentrale Tool-Registry & Fast-Path-Dispatcher für den OpenFireMap-Sprachassistenten.
 * ==========================================================================================
 * Grundsätze (siehe planning/ki-assistent-plan.md):
 * - Provider-unabhängige JSON-Schemas (kompatibel mit Gemini Flash, Cloudflare Workers AI,
 *   Mistral, OpenAI, Claude, WebLLM).
 * - Standort-Platzhalter ("user_location", "map_center", "current_bbox") werden erst HIER
 *   im Browser lokal aufgelöst – exakte GPS-Koordinaten gehen nie an das Sprachmodell.
 * - Fast-Path ohne zweite LLM-Runde (`sendResultToModel: false`): Alle Orts-, Karten- und
 *   Rechenergebnisse werden direkt deterministisch als kompakte Ergebniskarte + Aktions-Chips
 *   gerendert, sodass keine Trefferdaten ans Modell zurückfließen.
 */

import {
  WATER_SUPPLY_TOOL_SCHEMA,
  COMPARE_WATER_SOURCES_TOOL_SCHEMA,
  SYSTEM_PROMPT_SNIPPET,
  formatPlanSummary,
  formatComparisonSummary
} from '../water-supply/tool-schema.js';
import { findObjects, formatFindObjectsSummary } from './find-objects.js';
import { buildOsmTags, formatOsmTagsSummary } from './osm-tags.js';

export const ASSISTANT_DISCLAIMER_DE =
  'Bedien- und Orientierungshilfe (KI) – kein amtliches Einsatzleitsystem. Alle Objektangaben stammen aus OpenStreetMap / offenen Fotoverzeichnissen und können unvollständig oder veraltet sein.';

export const FIND_OBJECTS_TOOL_SCHEMA = Object.freeze({
  name: 'find_objects',
  description:
    'Sucht und filtert Feuerwehr-Objekte (Hydranten, Saugstellen, Löschwasserteiche, Löschwasserbehälter, Feuerwachen, Defibrillatoren) aus den geladenen OpenFireMap-Kartendaten nach Typ, Hydrantenart, Durchmesser (DN), fehlendem Durchmesser, fehlendem Foto und Radius. Verwende dieses Tool für alle Fragen nach nahen Objekten oder Datenlücken.',
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      types: {
        type: 'array',
        description:
          'Objektkategorien: fire_hydrant, suction_point, water_tank, fire_water_pond, fire_station, defibrillator, water_source (alle Wasserstellen), any.',
        items: {
          type: 'string',
          enum: [
            'fire_hydrant',
            'suction_point',
            'water_tank',
            'fire_water_pond',
            'fire_station',
            'defibrillator',
            'water_source',
            'any'
          ]
        }
      },
      hydrantType: {
        type: 'string',
        enum: ['pillar', 'underground', 'wall', 'pipe'],
        description: 'Hydrantenart: pillar = Überflur, underground = Unterflur, wall = Wand, pipe = Steigleitung.'
      },
      minDiameterMm: {
        type: 'number',
        minimum: 25,
        maximum: 2000,
        description: 'Mindest-Durchmesser DN in mm (z. B. 100 bei „hunderter Hydrant“ / „ab DN 100“).'
      },
      maxDiameterMm: {
        type: 'number',
        minimum: 25,
        maximum: 2000
      },
      missingDiameter: {
        type: 'boolean',
        description: 'true = nur Hydranten ohne Durchmesser-Angabe in OSM.'
      },
      missingPhoto: {
        type: 'boolean',
        description: 'true = nur Objekte, für die in open-object-photos noch kein Foto vorliegt.'
      },
      anchor: {
        type: 'string',
        enum: ['user_location', 'map_center', 'current_bbox'],
        description:
          'Referenzpunkt: "user_location" wenn der Nutzer „hier“/„nächster“ sagt, "current_bbox" für den aktuellen Kartenausschnitt, "map_center" für die Kartenmitte. Niemals Koordinaten raten.'
      },
      maxRadiusM: {
        type: 'number',
        minimum: 25,
        maximum: 10000,
        description: 'Suchradius in Metern (z. B. 2000 für „im Umkreis von 2 km“).'
      },
      limit: {
        type: 'integer',
        minimum: 1,
        maximum: 100,
        description: 'Maximale Trefferzahl (Standard: 20; 1 bei „der nächste …“).'
      }
    }
  }
});

export const MAP_CONTROL_TOOL_SCHEMA = Object.freeze({
  name: 'map_control',
  description:
    'Steuert die OpenFireMap-Karte: springt zu einem genannten Ort/Adresse, wechselt die Grundkarte (Standard, Satellit, Topo, OFM-Basiskarte), schaltet den 100-m-Hydrantenradius oder den Modus „Fehlende Fotos“ ein/aus.',
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      gotoQuery: {
        type: 'string',
        description: 'Orts-, Straßen- oder Objektname zum Hinspringen (nur wenn der Nutzer einen Ort nennt).'
      },
      layer: {
        type: 'string',
        enum: ['ofm', 'ofm_night', 'bayern', 'bayern_dop', 'satellite', 'topo', 'osm', 'osmde', 'voyager', 'positron', 'dark', 'basemap'],
        description:
          'Grundkarte: ofm/basemap = OpenFireMap-Basiskarte, ofm_night = Nachtmodus, bayern = BayernAtlas / Bayerische Vermessungsverwaltung, bayern_dop = Bayern Luftbild (DOP), satellite = Satellit/Luftbild, topo = Topografie, osm = OpenStreetMap Standard, osmde = OSM Deutsch, voyager = CARTO Voyager, positron = Hell, dark = Dunkel.'
      },
      hydrantRadius: {
        type: 'boolean',
        description: '100-m-Hydrantenradius-Kreise ein- oder ausschalten.'
      },
      photoGapsMode: {
        type: 'boolean',
        description: 'Kartenmodus „Fehlende Fotos“ ein- oder ausschalten.'
      },
      zoomDelta: {
        type: 'integer',
        minimum: -4,
        maximum: 4,
        description: 'Relatives Hinein- (+) oder Herauszoomen (-).'
      }
    }
  }
});

export const OSM_TAG_HELPER_TOOL_SCHEMA = Object.freeze({
  name: 'osm_tag_helper',
  description:
    'Erzeugt validierte OpenStreetMap-Tags zum Kopieren für ein Feuerwehr-Objekt (Hydrant, Saugstelle, Löschwasserbehälter, Teich, Feuerwache, Defibrillator).',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['objectType'],
    properties: {
      objectType: {
        type: 'string',
        enum: ['fire_hydrant', 'suction_point', 'water_tank', 'fire_water_pond', 'fire_station', 'defibrillator']
      },
      hydrantType: {
        type: 'string',
        enum: ['pillar', 'underground', 'wall', 'pipe']
      },
      diameterMm: {
        type: 'number',
        minimum: 25,
        maximum: 2000
      },
      position: {
        type: 'string',
        enum: ['lane', 'parking_lot', 'sidewalk', 'green']
      },
      volumeM3: {
        type: 'number',
        minimum: 1,
        maximum: 1000000
      },
      couplingType: {
        type: 'string',
        enum: ['Storz', 'Barcelona', 'Guillemin', 'UNI', 'BS336']
      },
      ref: { type: 'string' },
      name: { type: 'string' },
      indoor: { type: 'boolean' }
    }
  }
});

export const SEARCH_HELP_TOOL_SCHEMA = Object.freeze({
  name: 'search_help',
  description:
    'Sucht in der OpenFireMap-Hilfe und Symbol-Legende (z. B. Bedeutung von H80/Saugstelle, Foto-Upload bei open-object-photos, Export, Datenquellen).',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['query'],
    properties: {
      query: {
        type: 'string',
        description: 'Suchbegriff oder Thema aus der OpenFireMap-Hilfe / Symbol-Legende.'
      },
      topic: {
        type: 'string',
        enum: ['symbols', 'photos', 'data', 'export', 'layers', 'relay', 'general']
      }
    }
  }
});

export const SHARE_POSITION_CARD_TOOL_SCHEMA = Object.freeze({
  name: 'share_position_card',
  description:
    'Erzeugt ein kompaktes Kartenbild (PNG) der aktuellen Position oder Kartenmitte inkl. 100-m-Kreis, nächster Wasserstelle und klickbarem OpenFireMap-Link zum direkten Teilen (z. B. über WhatsApp).',
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      anchor: {
        type: 'string',
        enum: ['user_location', 'map_center'],
        description: '"user_location" für „meine aktuelle Position / mein Standort“, "map_center" für die aktuelle Kartenmitte.'
      }
    }
  }
});

/** Vollständige, eingefrorene Liste aller Assistenten-Tools (auch für den Worker-Proxy). */
export const ASSISTANT_TOOL_SCHEMAS = Object.freeze([
  FIND_OBJECTS_TOOL_SCHEMA,
  MAP_CONTROL_TOOL_SCHEMA,
  WATER_SUPPLY_TOOL_SCHEMA,
  COMPARE_WATER_SOURCES_TOOL_SCHEMA,
  OSM_TAG_HELPER_TOOL_SCHEMA,
  SEARCH_HELP_TOOL_SCHEMA,
  SHARE_POSITION_CARD_TOOL_SCHEMA
]);

export const ASSISTANT_TOOL_NAMES = Object.freeze(ASSISTANT_TOOL_SCHEMAS.map((t) => t.name));

export const MAX_TOOL_CHAIN = 3;

/**
 * Kompakter System-Prompt für den Worker (serverseitig vorgegeben, nicht vom Client manipulierbar).
 */
export const ASSISTANT_SYSTEM_PROMPT = `
Du bist der Sprach- und Bedienassistent von OpenFireMap für Übung, Einsatzvorbereitung, Ausbildung und OSM-Datenpflege.
Nutzer sprechen kurz und umgangssprachlich (z. B. „hunderter Unterflurhydrant“, „mach Satellit an“, „zeig mal ohne Foto“).

Verbindliche Regeln:
1. Rufe für jede Karten-, Such-, Rechen-, Tagging- oder Hilfefrage 1 bis höchstens 3 passende Tools in sinnvoller Reihenfolge auf. Erfinde NIEMALS Hydranten, Adressen, Zahlen oder Koordinaten.
2. Nutze für „hier“, „in der Nähe“ oder „nächster“ immer den Platzhalter "user_location" (bzw. "current_bbox" für „im Kartenausschnitt“) – frage nie nach GPS-Koordinaten.
3. Bei kombinierten Befehlen (z. B. erst Ort/Ebene wechseln, dann suchen) gib beide Tool-Aufrufe in Reihenfolge aus:
   - „Welche Wasserentnahmemöglichkeiten habe ich um mich herum?“ / „Hydranten, Saugstellen, Weiher in der Nähe“ → find_objects(types:["water_source"], anchor:"user_location", limit:20)
   - „Teile meine aktuelle Position als Karte“ / „Standort als Bild für WhatsApp“ → share_position_card(anchor:"user_location")
   - „Springe nach Weißenbach, mach Satellit an und zeig alle Hydranten ab DN 100“ → 1) map_control(gotoQuery:"Weißenbach", layer:"satellite") 2) find_objects(types:["fire_hydrant"], minDiameterMm:100, anchor:"current_bbox")
   - „Mach fehlende Fotos an und sag mir, welche Hydranten kein Foto haben“ → 1) map_control(photoGapsMode:true) 2) find_objects(types:["fire_hydrant"], missingPhoto:true, anchor:"current_bbox")
   - Folgefrage „und jetzt nur ab DN 100“ nach Hydrantensuche → find_objects(types:["fire_hydrant"], minDiameterMm:100, anchor:"current_bbox")
4. Lehne Anfragen außerhalb von OpenFireMap klar und knapp in 1 Satz ab:
   - KEINE Einsatztaktik oder Einsatzbefehle (z. B. „welche Wasserstelle soll ich im Einsatz nehmen?“, Angriffswege, Menschenrettung).
   - KEINE medizinischen Ratschläge oder Erste-Hilfe-Anweisungen.
   - KEINE VS-NfD- oder internen Behördendaten (z. B. BOS-Digitalfunk-Rufgruppen, Einsatzpläne, Dienstpläne).
5. ${SYSTEM_PROMPT_SNIPPET}
`.trim();

/**
 * Löst Standort-Platzhalter lokal im Browser auf.
 *
 * @param {'user_location'|'map_center'|'current_bbox'|undefined} anchorSpec
 * @param {object} context
 * @returns {{ anchor: { lat: number, lon: number } | null, bounds: [number, number, number, number] | null, error?: string }}
 */
export function resolveAnchorLocally(anchorSpec, context = {}) {
  if (anchorSpec === 'user_location') {
    if (context.userLocation && Number.isFinite(context.userLocation.lat) && Number.isFinite(context.userLocation.lon)) {
      return { anchor: context.userLocation, bounds: null };
    }
    if (context.mapCenter && Number.isFinite(context.mapCenter.lat) && Number.isFinite(context.mapCenter.lon)) {
      return {
        anchor: context.mapCenter,
        bounds: null,
        fallbackUsed: 'map_center'
      };
    }
    return {
      anchor: null,
      bounds: null,
      error: 'Standort ist nicht freigegeben und es liegt keine Kartenmitte vor.'
    };
  }

  if (anchorSpec === 'current_bbox') {
    return {
      anchor: context.mapCenter || null,
      bounds: Array.isArray(context.mapBounds) && context.mapBounds.length === 4 ? context.mapBounds : null
    };
  }

  if (anchorSpec === 'map_center') {
    return {
      anchor: context.mapCenter || null,
      bounds: null
    };
  }

  // Standard: aktueller Kartenausschnitt, falls vorhanden, sonst Kartenmitte
  return {
    anchor: context.mapCenter || context.userLocation || null,
    bounds: Array.isArray(context.mapBounds) && context.mapBounds.length === 4 ? context.mapBounds : null
  };
}

function buildFindObjectsChips(result, args) {
  const chips = [];
  const first = result.matches[0];
  if (first) {
    chips.push({
      id: 'focus-first',
      label: 'Hinzoomen',
      action: 'focus_object',
      payload: { key: first.key, lat: first.lat, lon: first.lon }
    });
    if (first.category !== 'fire_station' && first.category !== 'defibrillator') {
      chips.push({
        id: 'relay-from-first',
        label: 'Schlauchleitung von hier',
        action: 'start_relay',
        payload: { key: first.key, lat: first.lat, lon: first.lon, label: first.label }
      });
    }
  }
  if (args.missingPhoto) {
    chips.push({
      id: 'toggle-photo-gaps',
      label: 'Fotolücken-Modus',
      action: 'set_photo_gaps_mode',
      payload: { enabled: true }
    });
  }
  return chips.slice(0, 3);
}

/**
 * Führt einen strukturierten Tool-Aufruf deterministisch im Browser aus (Fast-Path).
 * Gibt IMMER `sendResultToModel: false` für Orts-, Karten- und Rechen-Tools zurück,
 * damit keine Standort- oder Trefferdaten an das Sprachmodell zurückfließen.
 *
 * @param {{ name: string, arguments?: Record<string, unknown> }} toolCall
 * @param {object} [context]
 */
export async function dispatchToolCall(toolCall, context = {}) {
  const name = typeof toolCall?.name === 'string' ? toolCall.name.trim() : '';
  const args = toolCall?.arguments && typeof toolCall.arguments === 'object' ? toolCall.arguments : {};

  if (!ASSISTANT_TOOL_NAMES.includes(name)) {
    return {
      ok: false,
      tool: name || 'unknown',
      summary: `Unbekannte Aktion „${name || 'leer'}“ wurde nicht ausgeführt.`,
      chips: [],
      mapAction: null,
      data: null,
      sendResultToModel: false
    };
  }

  switch (name) {
    case 'find_objects': {
      if (args.missingPhoto && (!(context.photoGapStates instanceof Map) || context.photoGapStates.size === 0)) {
        return {
          ok: true,
          tool: name,
          summary:
            'Fotolücken-Daten sind für diesen Ausschnitt noch nicht geladen. Bitte zuerst „Fehlende Fotos“ einschalten (und kurz warten).',
          chips: [
            {
              id: 'toggle-photo-gaps',
              label: 'Fotolücken-Modus einschalten',
              action: 'set_photo_gaps_mode',
              payload: { enabled: true }
            }
          ],
          mapAction: null,
          data: { matches: [], totalMatched: 0, photoGapsUnavailable: true },
          sendResultToModel: false
        };
      }

      const loc = resolveAnchorLocally(args.anchor, context);
      if (loc.error) {
        return {
          ok: false,
          tool: name,
          summary: loc.error,
          chips: [],
          mapAction: null,
          data: null,
          sendResultToModel: false
        };
      }

      const result = findObjects({
        elements: context.elements || [],
        types: args.types || null,
        hydrantType: args.hydrantType || null,
        minDiameterMm: args.minDiameterMm ?? null,
        maxDiameterMm: args.maxDiameterMm ?? null,
        missingDiameter: Boolean(args.missingDiameter),
        missingPhoto: Boolean(args.missingPhoto),
        photoGapStates: context.photoGapStates || null,
        anchor: loc.anchor,
        maxRadiusM: args.maxRadiusM ?? null,
        bounds: loc.bounds,
        limit: args.limit ?? undefined
      });

      const prefix =
        loc.fallbackUsed === 'map_center'
          ? 'Standort nicht aktiv – Suche ab Kartenmitte. '
          : '';

      return {
        ok: true,
        tool: name,
        summary: `${prefix}${formatFindObjectsSummary(result, args)}`,
        chips: buildFindObjectsChips(result, args),
        mapAction: result.totalMatched
          ? {
              type: 'highlight_objects',
              keys: result.matches.map((m) => m.key),
              matches: result.matches.map((m) => ({ key: m.key, lat: m.lat, lon: m.lon, label: m.label })),
              focus: result.matches[0] ? { lat: result.matches[0].lat, lon: result.matches[0].lon } : null
            }
          : null,
        data: result,
        sendResultToModel: false
      };
    }

    case 'map_control': {
      const actions = [];
      const descriptions = [];
      if (typeof args.gotoQuery === 'string' && args.gotoQuery.trim()) {
        actions.push({ type: 'goto_query', query: args.gotoQuery.trim() });
        descriptions.push(`Springe zu „${args.gotoQuery.trim()}“`);
      }
      if (args.layer) {
        const layerNamesDe = {
          ofm: 'OpenFireMap',
          basemap: 'OpenFireMap',
          ofm_night: 'OpenFireMap Nacht',
          bayern: 'BayernAtlas (Vermessungsverwaltung)',
          bayern_dop: 'Bayern Luftbild',
          satellite: 'Satellit',
          topo: 'Topografie',
          osm: 'OpenStreetMap',
          osmde: 'OSM Deutsch',
          voyager: 'Voyager',
          positron: 'Hell',
          dark: 'Dunkel'
        };
        actions.push({ type: 'set_layer', layer: args.layer });
        descriptions.push(`Ebene: ${layerNamesDe[args.layer] || args.layer}`);
      }
      if (typeof args.hydrantRadius === 'boolean') {
        actions.push({ type: 'set_hydrant_radius', enabled: args.hydrantRadius });
        descriptions.push(`100-m-Radius ${args.hydrantRadius ? 'an' : 'aus'}`);
      }
      if (typeof args.photoGapsMode === 'boolean') {
        actions.push({ type: 'set_photo_gaps_mode', enabled: args.photoGapsMode });
        descriptions.push(`Fehlende Fotos ${args.photoGapsMode ? 'an' : 'aus'}`);
      }
      if (Number.isInteger(args.zoomDelta) && args.zoomDelta !== 0) {
        actions.push({ type: 'zoom_delta', delta: args.zoomDelta });
        descriptions.push(args.zoomDelta > 0 ? 'Hineinzoomen' : 'Herauszoomen');
      }

      if (!actions.length) {
        return {
          ok: false,
          tool: name,
          summary: 'Keine Kartenaktion erkannt.',
          chips: [],
          mapAction: null,
          data: { actions: [] },
          sendResultToModel: false
        };
      }

      return {
        ok: true,
        tool: name,
        summary: `${descriptions.join(' · ')}.`,
        chips: [],
        mapAction: { type: 'batch', actions },
        data: { actions },
        sendResultToModel: false
      };
    }

    case 'osm_tag_helper': {
      const result = buildOsmTags(args);
      return {
        ok: true,
        tool: name,
        summary: formatOsmTagsSummary(result),
        chips: [
          { id: 'copy-tags', label: 'Tags kopieren', action: 'copy_text', payload: { text: result.copyText } },
          { id: 'open-help', label: 'Symbol-Legende', action: 'open_url', payload: { url: result.helpPath } }
        ],
        mapAction: null,
        data: result,
        sendResultToModel: false
      };
    }

    case 'plan_water_supply': {
      if (typeof context.planWaterSupply !== 'function') {
        return {
          ok: false,
          tool: name,
          summary: 'Schlauchleitungs-Rechner ist in diesem Kontext nicht eingebunden.',
          chips: [],
          mapAction: null,
          data: null,
          sendResultToModel: false
        };
      }
      const plan = await context.planWaterSupply(args);
      const chips = [
        { id: 'open-relay-full', label: 'DIN-A4 / Vollbild (/relay/)', action: 'open_url', payload: { url: '/relay/' } }
      ];
      if (plan.from && Number.isFinite(plan.from.lat) && Number.isFinite(plan.from.lon)) {
        chips.unshift({
          id: 'open-relay-panel',
          label: 'Auf Karte öffnen',
          action: 'start_relay',
          payload: { lat: plan.from.lat, lon: plan.from.lon, label: plan.from.label }
        });
      }
      if (plan.alternativeDoubleB) {
        chips.unshift({
          id: 'switch-double-b',
          label: 'Doppel-B testen',
          action: 'rerun_relay',
          payload: { ...args, lines: 2 }
        });
      }
      return {
        ok: true,
        tool: name,
        summary: formatPlanSummary(plan),
        chips: chips.slice(0, 3),
        mapAction: null,
        data: plan,
        sendResultToModel: false
      };
    }

    case 'compare_water_sources': {
      if (typeof context.compareWaterSources !== 'function') {
        return {
          ok: false,
          tool: name,
          summary: 'Wasserstellen-Vergleich ist in diesem Kontext nicht eingebunden.',
          chips: [],
          mapAction: null,
          data: null,
          sendResultToModel: false
        };
      }
      const comparison = await context.compareWaterSources(args);
      const bestSource = comparison.results.find((r) => r?.source && Number.isFinite(r.source.lat))?.source || null;
      return {
        ok: true,
        tool: name,
        summary: formatComparisonSummary(comparison),
        chips: bestSource
          ? [
              {
                id: 'open-compare-relay',
                label: 'Schlauchleitung starten',
                action: 'start_relay',
                payload: { lat: bestSource.lat, lon: bestSource.lon, label: bestSource.label }
              }
            ]
          : [],
        mapAction: null,
        data: comparison,
        sendResultToModel: false
      };
    }

    case 'search_help': {
      const query = typeof args.query === 'string' ? args.query.trim() : '';
      if (typeof context.searchHelp === 'function') {
        const hits = await context.searchHelp(query, args.topic || 'general');
        if (!hits?.length) {
          return {
            ok: true,
            tool: name,
            summary: `Keine passenden Hilfe-Einträge zu „${query}“ gefunden.`,
            chips: [{ id: 'open-help', label: 'Hilfe öffnen', action: 'open_url', payload: { url: '/help/' } }],
            mapAction: null,
            data: { hits: [] },
            sendResultToModel: false
          };
        }
        const top = hits[0];
        return {
          ok: true,
          tool: name,
          summary: `${top.title}: ${top.snippet}`,
          chips: [{ id: 'open-hit', label: 'Mehr lesen', action: 'open_url', payload: { url: top.url } }],
          mapAction: null,
          data: { hits },
          sendResultToModel: false
        };
      }

      const topicUrls = {
        symbols: '/symbols/',
        photos: '/help/#object-photos',
        data: '/help/#data',
        export: '/help/#export',
        layers: '/help/#layers',
        relay: '/relay/',
        general: '/help/'
      };
      const url = topicUrls[args.topic] || '/help/';
      return {
        ok: true,
        tool: name,
        summary: `Hilfe-Bereich zu „${query || 'OpenFireMap'}“ öffnen.`,
        chips: [{ id: 'open-help', label: 'Hilfe öffnen', action: 'open_url', payload: { url } }],
        mapAction: null,
        data: { query, topic: args.topic || 'general', url },
        sendResultToModel: false
      };
    }

    case 'share_position_card': {
      const requested = args.anchor === 'map_center' ? 'map_center' : 'user_location';
      const loc = resolveAnchorLocally(requested, context);
      if (loc.error || !loc.anchor) {
        return {
          ok: false,
          tool: name,
          summary: loc.error || 'Keine Position verfügbar.',
          chips: [],
          mapAction: null,
          data: null,
          sendResultToModel: false
        };
      }
      const source = requested === 'user_location' && !loc.fallbackUsed ? 'user_location' : 'map_center';
      const note =
        loc.fallbackUsed === 'map_center'
          ? 'Standort nicht aktiv – nutze aktuelle Kartenmitte. '
          : '';
      return {
        ok: true,
        tool: name,
        summary: `${note}Positions-Kartenbild mit Geo-Link wird erstellt …`,
        chips: [],
        mapAction: {
          type: 'prepare_position_card',
          lat: loc.anchor.lat,
          lon: loc.anchor.lon,
          source
        },
        data: { lat: loc.anchor.lat, lon: loc.anchor.lon, source },
        sendResultToModel: false
      };
    }

    default:
      return {
        ok: false,
        tool: name,
        summary: `Aktion „${name}“ wird noch nicht unterstützt.`,
        chips: [],
        mapAction: null,
        data: null,
        sendResultToModel: false
      };
  }
}

/**
 * Führt eine Sequenz von 1–3 kombinierten Tool-Aufrufen nacheinander im Fast-Path aus.
 * Über `getContext` kann nach einem Karten-Schritt (z. B. Ortssprung oder Fotolücken-Modus)
 * der aktualisierte Kartenkontext für den nächsten Schritt geholt werden.
 *
 * @param {Array<{ name: string, arguments?: Record<string, unknown> }>} toolCalls
 * @param {object} options
 * @param {() => object} options.getContext
 * @param {(step: Awaited<ReturnType<typeof dispatchToolCall>>) => Promise<void>|void} [options.onStepResult]
 */
export async function dispatchToolSequence(toolCalls, { getContext, onStepResult } = {}) {
  const list = Array.isArray(toolCalls) ? toolCalls.slice(0, MAX_TOOL_CHAIN) : [];
  if (!list.length) {
    return {
      ok: false,
      tools: [],
      steps: [],
      summary: 'Kein passender Befehl erkannt.',
      chips: [],
      sendResultToModel: false
    };
  }

  const steps = [];
  const summaries = [];
  const chips = [];
  const seenChipIds = new Set();

  for (const call of list) {
    const ctx = typeof getContext === 'function' ? getContext() : {};
    const step = await dispatchToolCall(call, ctx);
    steps.push(step);
    if (step.summary) summaries.push(step.summary);
    for (const chip of step.chips || []) {
      if (chip?.id && !seenChipIds.has(chip.id) && chips.length < 3) {
        seenChipIds.add(chip.id);
        chips.push(chip);
      }
    }
    if (typeof onStepResult === 'function') {
      await onStepResult(step);
    }
  }

  return {
    ok: steps.some((s) => s.ok),
    tools: steps.map((s) => s.tool),
    steps,
    summary: summaries.join('\n'),
    chips,
    sendResultToModel: false
  };
}
