/**
 * KI-Tool-Schema & deterministischer Antwort-Formatierer für die spätere
 * Integration in einen OpenFireMap-Sprach-/Chat-Assistenten.
 *
 * Provider-unabhängiges JSON-Schema (kompatibel mit Gemini, OpenAI, Claude, Mistral, WebLLM).
 */

/** JSON-Schema-Tool-Definition für LLM Tool-Calling. */
export const WATER_SUPPLY_TOOL_SCHEMA = Object.freeze({
  name: 'plan_water_supply',
  description:
    'Berechnet eine Feuerwehr-Schlauchleitung (Wasserförderung über lange Wegstrecken) mit echtem Wege-Routing, Geländehöhenprofil, B-Schlauchbedarf, Druckverlusten und Verstärkerpumpen-Standorten. Verwende dieses Tool IMMER, wenn nach einer Schlauchleitung, Pumpenanzahl oder Wasserförderung zwischen zwei Punkten gefragt wird – rechne niemals selbst im Kopf.',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['from', 'to'],
    properties: {
      from: {
        type: 'object',
        description: 'Startpunkt (Wasserentnahmestelle). Nutze `user_location`, wenn der Nutzer „hier“ sagt – keine GPS-Koordinaten raten.',
        required: ['type'],
        properties: {
          type: { type: 'string', enum: ['user_location', 'query', 'nearest_water_source', 'coordinates'] },
          query: { type: 'string', description: 'Orts-/Adressangabe bei type="query"' },
          lat: { type: 'number', description: 'Nur bei type="coordinates"' },
          lon: { type: 'number', description: 'Nur bei type="coordinates"' },
          label: { type: 'string' }
        }
      },
      to: {
        type: 'object',
        description: 'Zielpunkt (Einsatzstelle / Verteiler).',
        required: ['type'],
        properties: {
          type: { type: 'string', enum: ['user_location', 'query', 'coordinates'] },
          query: { type: 'string', description: 'Orts-/Adressangabe bei type="query"' },
          lat: { type: 'number', description: 'Nur bei type="coordinates"' },
          lon: { type: 'number', description: 'Nur bei type="coordinates"' },
          label: { type: 'string' }
        }
      },
      flowLpm: {
        type: 'number',
        description: 'Gewünschter Gesamtförderstrom in l/min (Standard: 800; typisch 400, 600, 800, 1000, 1200).',
        minimum: 100,
        maximum: 3200
      },
      lines: {
        type: 'integer',
        description: 'Anzahl paralleler B-Leitungen: 1 = Einfach-B (Standard), 2 = Doppel-B.',
        minimum: 1,
        maximum: 4
      },
      routeMode: {
        type: 'string',
        enum: ['tracks', 'sw', 'direct'],
        description: '"tracks" = Feld- & Waldwege + Pfade (Standard, BRouter), "sw" = befahrbare Straßen & Feldwege für Schlauchwagen, "direct" = Luftlinie / Querfeldein.'
      },
      pumpOutBar: {
        type: 'number',
        description: 'Pumpenausgangsdruck in bar (Standard: 8.0, typisch 8–10 bar).',
        minimum: 4,
        maximum: 15
      }
    }
  }
});

/** System-Prompt-Baustein für den späteren OpenFireMap-KI-Assistenten. */
export const SYSTEM_PROMPT_SNIPPET = `
Du bist der Bedien- und Planungsassistent von OpenFireMap.
Regeln für Schlauchleitungs-Berechnungen:
1. Rechne NIEMALS Entfernungen, Höhenmeter, Druckverluste, Schlauchzahlen oder Pumpenstandorte selbst aus. Rufe immer \`plan_water_supply\` auf.
2. Wenn der Nutzer „hier“ oder „von meinem Standort“ sagt, übergib \`{ "type": "user_location" }\` – frage nicht nach Koordinaten.
3. Antworte kurz (max. 3–5 Zeilen + Stichpunkte) ausschließlich auf Basis der zurückgegebenen Tool-Werte und weise auf Annahmen & Warnungen hin.
4. Wenn \`alternativeDoubleB\` vorhanden ist, erwähne kurz, wie viele Verstärkerpumpen eine Doppel-B-Leitung spart.
5. Gib keine einsatztaktischen Befehle oder medizinischen Ratschläge; die Berechnung ist eine Planungs- und Übungshilfe.
`.trim();

/**
 * Formatiert das Ergebnis von `planWaterSupply()` deterministisch als kompakten deutschen Text
 * (direkt nutzbar im Fast-Path ohne zweiten LLM-Aufruf oder als Vorlage für das Sprachmodell).
 *
 * @param {Awaited<ReturnType<import('./planner.js').planWaterSupply>>} plan
 * @returns {string}
 */
export function formatPlanSummary(plan) {
  const s = plan.stats;
  const lineLabel = s.lines === 1 ? 'Einfach-B' : s.lines === 2 ? 'Doppel-B' : `${s.lines}× B`;
  const sign = s.netElevationChangeM > 0 ? '+' : '';
  const routeLabel =
    plan.route.mode === 'direct' ? 'Luftlinie' : plan.route.mode === 'sw' ? 'Schlauchwagen-Wege' : 'Feld- & Waldwege';
  const lines = [
    `${lineLabel}-Leitung: ${plan.from.label} → ${plan.to.label} (${s.flowLpm} l/min, ${plan.assumptions.pumpOutBar} bar)`,
    `• Strecke: ${s.totalDistanceM} m (${routeLabel}, Richtung ${plan.direction.compassDe})`,
    `• Höhenprofil: ${s.startElevationM} m → ${s.endElevationM} m (${sign}${s.netElevationChangeM} Hm, Anstieg ${s.totalAscentM} m, Gipfel ${s.maxElevationM} m bei ${s.maxElevationAtM} m)`,
    `• B-Schläuche (20 m): ${s.hosesExact} Stück (mit ${Math.round(plan.assumptions.reserveFactor * 100)} % Reserve: ${s.hosesWithReserve} Stück)`,
    `• Pumpen: ${s.pumpCount} gesamt (1× Wasserentnahme + ${s.boosterCount}× Verstärkerpumpe), Zieldruck ca. ${s.endPressureBar} bar`
  ];

  for (const p of plan.pumps) {
    if (p.role === 'source') {
      lines.push(`  – ${p.label} (0 m · ${p.elevationM} m ü. NN): ${plan.from.label}`);
    } else {
      lines.push(`  – ${p.label} bei ${p.distanceM} m (${p.hosesFromStart} B-Schläuche · ${p.elevationM} m ü. NN · Eingang ${p.inletBar} bar): ${p.reason}`);
    }
  }

  if (plan.alternativeDoubleB) {
    const alt = plan.alternativeDoubleB;
    lines.push(
      `• Tipp Doppel-B: Spart ${alt.pumpsSaved} Verstärkerpumpe(n) (${alt.pumpCount} Pumpen statt ${s.pumpCount}, Reibung ${alt.frictionPer100mBar} bar/100 m, Bedarf ${alt.hosesWithReserve} B-Schläuche inkl. Reserve).`
    );
  }

  for (const w of plan.warnings) {
    lines.push(`• Hinweis: ${w.message}`);
  }

  return lines.join('\n');
}
