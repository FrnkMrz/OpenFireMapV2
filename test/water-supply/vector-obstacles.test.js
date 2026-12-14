import { describe, expect, it } from 'vitest';
import {
  classifyVectorObstacleFeature,
  findVectorObstaclesInFeatures,
  mergeObstaclesIntoPlan
} from '../../src/js/water-supply/vector-obstacles.js';

describe('vector-obstacles (Schnittprüfung für Snapping-Anschlussstücke & Luftlinie)', () => {
  const railFeature = {
    type: 'Feature',
    properties: { kind: 'rail' },
    geometry: {
      type: 'LineString',
      coordinates: [
        [11.3400, 49.5510],
        [11.3400, 49.5535]
      ]
    }
  };

  const motorwayFeature = {
    type: 'Feature',
    properties: { class: 'motorway' },
    geometry: {
      type: 'LineString',
      coordinates: [
        [11.3390, 49.5510],
        [11.3390, 49.5535]
      ]
    }
  };

  it('klassifiziert oberirdische Bahnstrecken und Autobahnen, ignoriert Tunnel und stillgelegte Gleise', () => {
    expect(classifyVectorObstacleFeature(railFeature)).toBe('railway_crossing');
    expect(classifyVectorObstacleFeature(motorwayFeature)).toBe('motorway_crossing');
    expect(
      classifyVectorObstacleFeature({
        ...railFeature,
        properties: { kind: 'rail', is_tunnel: true }
      })
    ).toBeNull();
    expect(
      classifyVectorObstacleFeature({
        ...railFeature,
        properties: { kind: 'rail', kind_detail: 'disused' }
      })
    ).toBeNull();
  });

  it('erkennt eine Bahnstrecke im Ziel-Snapping-Anschlussstück (Praxisbeispiel Schnaittach)', () => {
    const plan = {
      route: {
        mode: 'tracks',
        obstaclesChecked: true,
        startSnapped: false,
        endSnapped: true,
        points: [
          { lat: 49.5525, lon: 11.3360 },
          { lat: 49.5523, lon: 11.3395 }, // geroutetes Wegende links der Bahnlinie
          { lat: 49.5522, lon: 11.3413 }  // gesnaptes Ziel rechts der Bahnlinie (lon 11.3400)
        ],
        obstacles: []
      },
      obstacles: [],
      warnings: []
    };

    const hits = findVectorObstaclesInFeatures(plan, [railFeature]);
    expect(hits).toHaveLength(1);
    expect(hits[0].type).toBe('railway_crossing');
    expect(hits[0].severity).toBe('critical');
    expect(hits[0].lon).toBeCloseTo(11.34, 4);
    expect(hits[0].message).toContain('Anschluss zum gewählten Punkt');

    expect(mergeObstaclesIntoPlan(plan, hits)).toHaveLength(1);
    expect(plan.obstacles).toHaveLength(1);
    expect(plan.warnings[0].type).toBe('railway_crossing');
    // Idempotent bei erneutem Aufruf
    expect(mergeObstaclesIntoPlan(plan, hits)).toHaveLength(0);
  });

  it('erzeugt keinen Fehlalarm bei höhenfreier Brücke im gerouteten Teil (ohne Snapping)', () => {
    const plan = {
      route: {
        mode: 'tracks',
        obstaclesChecked: true,
        startSnapped: false,
        endSnapped: false,
        points: [
          { lat: 49.5522, lon: 11.3390 },
          { lat: 49.5522, lon: 11.3410 }
        ],
        obstacles: []
      },
      obstacles: [],
      warnings: []
    };

    expect(findVectorObstaclesInFeatures(plan, [railFeature])).toEqual([]);
  });

  it('erkennt Bahnstrecke und Autobahn im Luftlinien-Modus', () => {
    const plan = {
      route: {
        mode: 'direct',
        obstaclesChecked: false,
        points: [
          { lat: 49.5522, lon: 11.3380 },
          { lat: 49.5522, lon: 11.3415 }
        ],
        obstacles: []
      },
      obstacles: [],
      warnings: []
    };

    const hits = findVectorObstaclesInFeatures(plan, [railFeature, motorwayFeature]);
    expect(hits.map((h) => h.type)).toEqual(['motorway_crossing', 'railway_crossing']);
  });

  it('stuft Bahn- oder Autobahnbrücken (is_bridge / brunnel=bridge) als Hinweis statt kritischen Blocker ein', () => {
    const plan = {
      route: {
        mode: 'direct',
        obstaclesChecked: false,
        points: [
          { lat: 49.5522, lon: 11.3380 },
          { lat: 49.5522, lon: 11.3415 }
        ],
        obstacles: []
      },
      obstacles: [],
      warnings: []
    };

    const railBridge = { ...railFeature, properties: { kind: 'rail', is_bridge: true } };
    const motorwayBridge = { ...motorwayFeature, properties: { class: 'motorway', brunnel: 'bridge' } };
    const hits = findVectorObstaclesInFeatures(plan, [railBridge, motorwayBridge]);

    expect(hits).toHaveLength(2);
    expect(hits.every((h) => h.severity === 'warning')).toBe(true);
    expect(hits[0].label).toBe('Autobahnbrücke');
    expect(hits[1].label).toBe('Bahnbrücke');
    expect(hits[1].message).toContain('Unterführung');
  });

  it('prüft Querfeldein-Abschnitte einer Hybrid-Route gegen Bahnlinien, ignoriert aber geprüfte BRouter-Abschnitte', () => {
    const p0 = { lat: 49.5522, lon: 11.3370 };
    const p1 = { lat: 49.5522, lon: 11.3395 }; // vor Bahnlinie (11.3400)
    const p2 = { lat: 49.5522, lon: 11.3405 }; // hinter Bahnlinie (Querfeldein kreuzt 11.3400)
    const p3 = { lat: 49.5522, lon: 11.3420 };
    const plan = {
      route: {
        mode: 'tracks',
        obstaclesChecked: true,
        startSnapped: false,
        endSnapped: false,
        points: [p0, p1, p2, p3],
        segments: [
          { type: 'routed', points: [p0, p1], obstaclesChecked: true, startSnapped: false, endSnapped: false },
          { type: 'direct', points: [p1, p2], obstaclesChecked: false, startSnapped: false, endSnapped: false },
          { type: 'routed', points: [p2, p3], obstaclesChecked: true, startSnapped: false, endSnapped: false }
        ],
        obstacles: []
      },
      obstacles: [],
      warnings: []
    };

    const hits = findVectorObstaclesInFeatures(plan, [railFeature]);
    expect(hits).toHaveLength(1);
    expect(hits[0].type).toBe('railway_crossing');
    expect(hits[0].severity).toBe('critical');
  });
});
