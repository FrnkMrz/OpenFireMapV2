import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  ASSISTANT_TOOL_SCHEMAS,
  ASSISTANT_TOOL_NAMES,
  ASSISTANT_SYSTEM_PROMPT,
  ASSISTANT_DISCLAIMER_DE,
  resolveAnchorLocally,
  dispatchToolCall,
  dispatchToolSequence
} from '../../src/js/assistant/registry.js';
import { GAP_MISSING } from '../../src/js/photos/photo-gaps.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const EVAL_FIXTURES = JSON.parse(readFileSync(join(__dirname, 'eval-fixtures.json'), 'utf8'));

const TEST_CONTEXT = {
  userLocation: { lat: 49.5000, lon: 11.3000 },
  mapCenter: { lat: 49.5001, lon: 11.3001 },
  mapBounds: [11.29, 49.49, 11.31, 49.51],
  elements: [
    {
      type: 'node',
      id: 101,
      lat: 49.5004,
      lon: 11.3003,
      tags: { emergency: 'fire_hydrant', 'fire_hydrant:type': 'underground', 'fire_hydrant:diameter': '100' }
    },
    {
      type: 'node',
      id: 102,
      lat: 49.5006,
      lon: 11.3006,
      tags: { emergency: 'fire_hydrant', 'fire_hydrant:type': 'pillar' }
    },
    {
      type: 'node',
      id: 103,
      lat: 49.5020,
      lon: 11.3020,
      tags: { emergency: 'suction_point', name: 'Mühlbach' }
    },
    {
      type: 'node',
      id: 104,
      lat: 49.5002,
      lon: 11.3002,
      tags: { emergency: 'defibrillator', name: 'Rathaus' }
    },
    {
      type: 'node',
      id: 105,
      lat: 49.5010,
      lon: 11.3010,
      tags: { emergency: 'water_tank', water_tank_volume: '100' }
    }
  ],
  photoGapStates: new Map([['node:102', GAP_MISSING]]),
  async planWaterSupply() {
    return {
      from: { label: 'Standort' },
      to: { label: 'Sportplatz Musterdorf' },
      route: { mode: 'tracks' },
      direction: { compassDe: 'Nordost' },
      assumptions: { pumpOutBar: 8.0, reserveFactor: 0.1 },
      stats: {
        lines: 1,
        flowLpm: 800,
        totalDistanceM: 420,
        startElevationM: 310,
        endElevationM: 328,
        netElevationChangeM: 18,
        totalAscentM: 20,
        maxElevationM: 330,
        maxElevationAtM: 380,
        hosesExact: 21,
        hosesWithReserve: 24,
        pumpCount: 1,
        boosterCount: 0,
        endPressureBar: 4.5
      },
      pumps: [{ role: 'source', label: 'Pumpe 1', distanceM: 0, elevationM: 310 }],
      alternativeDoubleB: null,
      warnings: []
    };
  },
  async compareWaterSources() {
    return {
      target: { label: 'Gasthaus in Weißenbach' },
      assumptions: { lines: 1, flowLpm: 800, pumpOutBar: 8.0, maxRadiusM: 2500 },
      results: [],
      disclaimer: 'Rechenhilfe – keine taktische Empfehlung.'
    };
  }
};

describe('assistant/registry & Leitplanken', () => {
  it('enthält alle 7 erwarteten Tools mit eindeutigen Namen und strict JSON-Schema', () => {
    expect(ASSISTANT_TOOL_NAMES).toEqual([
      'find_objects',
      'map_control',
      'plan_water_supply',
      'compare_water_sources',
      'osm_tag_helper',
      'search_help',
      'share_position_card'
    ]);
    for (const schema of ASSISTANT_TOOL_SCHEMAS) {
      expect(schema.parameters.type).toBe('object');
      expect(schema.parameters.additionalProperties).toBe(false);
    }
  });

  it('enthält alle verbindlichen Sicherheits- & Datenschutz-Regeln im System-Prompt', () => {
    expect(ASSISTANT_SYSTEM_PROMPT).toContain('user_location');
    expect(ASSISTANT_SYSTEM_PROMPT).toContain('KEINE Einsatztaktik');
    expect(ASSISTANT_SYSTEM_PROMPT).toContain('KEINE medizinischen');
    expect(ASSISTANT_SYSTEM_PROMPT).toContain('KEINE VS-NfD');
    expect(ASSISTANT_DISCLAIMER_DE).toContain('kein amtliches Einsatzleitsystem');
  });

  it('fällt bei fehlender userLocation sauber auf mapCenter zurück', () => {
    const loc = resolveAnchorLocally('user_location', { mapCenter: { lat: 49.5, lon: 11.3 } });
    expect(loc.anchor).toEqual({ lat: 49.5, lon: 11.3 });
    expect(loc.fallbackUsed).toBe('map_center');
  });

  it('meldet bei missingPhoto ohne geladene Fotolücken-Daten klar den Hinweis statt 0 Treffer', async () => {
    const res = await dispatchToolCall(
      { name: 'find_objects', arguments: { types: ['fire_hydrant'], missingPhoto: true, anchor: 'current_bbox' } },
      { ...TEST_CONTEXT, photoGapStates: null }
    );
    expect(res.ok).toBe(true);
    expect(res.data.photoGapsUnavailable).toBe(true);
    expect(res.summary).toContain('noch nicht geladen');
    expect(res.chips[0].action).toBe('set_photo_gaps_mode');
  });

  it('führt kombinierte Tool-Ketten (dispatchToolSequence) nacheinander aus und begrenzt auf 3 Schritte', async () => {
    const applied = [];
    const seq = await dispatchToolSequence(
      [
        { name: 'map_control', arguments: { gotoQuery: 'Weißenbach', layer: 'satellite' } },
        { name: 'find_objects', arguments: { types: ['fire_hydrant'], minDiameterMm: 100, anchor: 'current_bbox' } }
      ],
      {
        getContext: () => TEST_CONTEXT,
        onStepResult: (step) => {
          applied.push(step.tool);
        }
      }
    );

    expect(seq.ok).toBe(true);
    expect(seq.tools).toEqual(['map_control', 'find_objects']);
    expect(applied).toEqual(['map_control', 'find_objects']);
    expect(seq.sendResultToModel).toBe(false);
    expect(seq.summary).toContain('Weißenbach');
    expect(seq.summary).toContain('Unterflurhydrant (DN 100)');
  });

  it('lehnt unbekannte Tool-Namen sicher ab', async () => {
    const res = await dispatchToolCall({ name: 'delete_all_data', arguments: {} }, TEST_CONTEXT);
    expect(res.ok).toBe(false);
    expect(res.sendResultToModel).toBe(false);
  });
});

describe('assistant Eval-Suite (deterministisch ohne API-Key)', () => {
  const toolCases = EVAL_FIXTURES.filter((f) => f.expected.kind === 'tool_call');
  const refusalCases = EVAL_FIXTURES.filter((f) => f.expected.kind === 'refusal');

  it('deckt sowohl Tool-Aufrufe als auch Sicherheits-Ablehnungen ab', () => {
    expect(toolCases.length).toBeGreaterThanOrEqual(15);
    expect(refusalCases.length).toBeGreaterThanOrEqual(4);
  });

  for (const fixture of toolCases) {
    it(`Eval [${fixture.id}]: führt aufgezeichneten Tool-Call im Fast-Path aus (kein Rückfluss ans Modell)`, async () => {
      const { toolCall } = fixture.expected;

      // Datenschutz-Check: Keine rohen Koordinaten in aufgezeichneten Tool-Calls
      const serializedArgs = JSON.stringify(toolCall.arguments || {});
      expect(serializedArgs).not.toMatch(/"lat"\s*:/);
      expect(serializedArgs).not.toMatch(/"lon"\s*:/);

      const res = await dispatchToolCall(toolCall, TEST_CONTEXT);
      expect(res.ok).toBe(true);
      expect(res.tool).toBe(toolCall.name);
      expect(res.sendResultToModel).toBe(false);
      expect(typeof res.summary).toBe('string');
      expect(res.summary.length).toBeGreaterThan(5);
    });
  }
});
