import { describe, expect, it } from 'vitest';
import { calculateWaterSupply, frictionLossPer100mBar } from '../../src/js/water-supply/hydraulics.js';

/** Erzeugt ein synthetisches 20-m-Höhenprofil anhand einer Funktion elevationFn(distanceM). */
function makeProfile(totalM, elevationFn, stepM = 20) {
  const out = [];
  for (let d = 0; d <= totalM; d += stepM) {
    out.push({
      lat: 49.54 + d * 0.000009,
      lon: 11.337,
      distanceM: d,
      elevationM: elevationFn(d)
    });
  }
  return out;
}

describe('hydraulics', () => {
  it('trifft Feuerwehr-Richtwerte für B-Schlauch-Reibungsverlust', () => {
    expect(frictionLossPer100mBar(400)).toBeCloseTo(0.3, 2);
    expect(frictionLossPer100mBar(600)).toBeCloseTo(0.675, 3);
    expect(frictionLossPer100mBar(800)).toBeCloseTo(1.2, 2);
    expect(frictionLossPer100mBar(1200)).toBeCloseTo(2.7, 2);
  });

  it('Ebene 200 m @ 800 l/min: 1 Pumpe (kein Verstärker), 10 B-Schläuche, ~5,6 bar Zieldruck', () => {
    const res = calculateWaterSupply(makeProfile(200, () => 380), { flowLpm: 800, lines: 1 });
    expect(res.stats.pumpCount).toBe(1);
    expect(res.stats.boosterCount).toBe(0);
    expect(res.stats.hosesExact).toBe(10);
    expect(res.stats.hosesWithReserve).toBe(11);
    expect(res.stats.endPressureBar).toBeCloseTo(5.6, 1);
    expect(res.warnings).toHaveLength(0);
  });

  it('Ebene 500 m @ 800 l/min: plant 1 Verstärkerpumpe für >= 5 bar Zieldruck', () => {
    const res = calculateWaterSupply(makeProfile(500, () => 380), { flowLpm: 800, lines: 1 });
    expect(res.stats.pumpCount).toBe(2);
    expect(res.stats.boosterCount).toBe(1);
    expect(res.stats.endPressureBar).toBeGreaterThanOrEqual(5.0);
    expect(res.pumps[1].inletBar).toBeGreaterThanOrEqual(1.5);
  });

  it('erkennt eine Zwischenkuppe (+60 Hm in der Mitte bei gleicher Start-/Zielhöhe) und setzt Verstärkerpumpe', () => {
    // Start 350 m, Kuppe 410 m bei 300 m, Ziel wieder 350 m bei 600 m
    const profile = makeProfile(600, (d) => (d <= 300 ? 350 + (d / 300) * 60 : 410 - ((d - 300) / 300) * 60));
    const res = calculateWaterSupply(profile, { flowLpm: 800, lines: 1 });

    expect(res.stats.netElevationChangeM).toBe(0);
    expect(res.stats.maxElevationM).toBe(410);
    expect(res.stats.maxElevationAtM).toBe(300);
    // Auf 300 m + 60 Hm fallen 3.6 + 6.0 = 9.6 bar an → ohne Verstärkerpumpe vor der Kuppe nicht machbar
    expect(res.stats.boosterCount).toBeGreaterThanOrEqual(1);
    expect(res.pumps[1].distanceM).toBeLessThan(300);
  });

  it('warnt bei starkem Gefälle vor Überdruck (> 12 bar)', () => {
    // 400 m mit -60 Hm Gefälle bei 400 l/min → Druck steigt von 8 bar um ~4,8 bar auf ~12,8 bar
    const profile = makeProfile(400, (d) => 450 - (d / 400) * 60);
    const res = calculateWaterSupply(profile, { flowLpm: 400, lines: 1 });

    expect(res.stats.maxPressureBar).toBeGreaterThan(12);
    expect(res.warnings.some((w) => w.type === 'overpressure')).toBe(true);
  });

  it('setzt bei knapp verfehltem Zieldruck keine zwei Verstärkerpumpen nur 20 m auseinander (Rebalancing)', () => {
    // 1900 m mit +122 Hm konstanter Steigung @ 800 l/min (wie Kersbach -> steiles Ziel)
    const profile = makeProfile(1900, (d) => 363 + (d / 1900) * 122);
    const res = calculateWaterSupply(profile, { flowLpm: 800, lines: 1 });

    expect(res.stats.endPressureBar).toBeGreaterThanOrEqual(5.0);
    for (let i = 1; i < res.pumps.length; i++) {
      const gapM = res.pumps[i].distanceM - res.pumps[i - 1].distanceM;
      expect(gapM).toBeGreaterThanOrEqual(100);
    }
  });

  it('platziert die abschließende Verstärkerpumpe symmetrisch im Abschnitt statt schon nach 100 m (405 m, -9 Hm)', () => {
    // Praxisbeispiel Schnaittach: 405 m mit -9 Hm Gefälle @ 800 l/min
    // P1 allein liefert ~4,0 bar (< 5 bar); P2 soll mittig (~200 m) stehen, nicht bei 100 m!
    const profile = makeProfile(400, (d) => 353 - (d / 405) * 9);
    profile.push({ lat: 49.54365, lon: 11.337, distanceM: 405, elevationM: 344 });
    const res = calculateWaterSupply(profile, { flowLpm: 800, lines: 1 });

    expect(res.stats.pumpCount).toBe(2);
    expect(res.pumps[1].distanceM).toBeGreaterThanOrEqual(180);
    expect(res.pumps[1].distanceM).toBeLessThanOrEqual(220);
    expect(res.stats.endPressureBar).toBeGreaterThanOrEqual(5.0);
  });

  it('Doppel-B spart bei 1.200 l/min über 1.000 m deutlich Pumpen ein und warnt bei Einfach-B', () => {
    const profile = makeProfile(1000, () => 380);
    const single = calculateWaterSupply(profile, { flowLpm: 1200, lines: 1 });
    const doubleB = calculateWaterSupply(profile, { flowLpm: 1200, lines: 2 });

    expect(single.warnings.some((w) => w.type === 'double_b_recommended')).toBe(true);
    expect(doubleB.stats.pumpCount).toBeLessThan(single.stats.pumpCount);
    expect(doubleB.stats.hosesExact).toBe(single.stats.hosesExact * 2);
    expect(doubleB.stats.endPressureBar).toBeGreaterThanOrEqual(5.0);
  });

  it('berechnet den zulässigen Verschiebebereich je Verstärkerpumpe und erlaubt manuelles Verschieben darin', () => {
    const profile = makeProfile(400, () => 350);
    const auto = calculateWaterSupply(profile, { flowLpm: 800, lines: 1 });
    expect(auto.pumps).toHaveLength(2); // P1 + P2
    const p2 = auto.pumps[1];
    expect(p2.minIndex).toBeGreaterThan(0);
    expect(p2.maxIndex).toBeGreaterThan(p2.minIndex);
    expect(p2.minDistanceM).toBeLessThan(p2.maxDistanceM);
    expect(p2.pinned).toBe(false);

    // P2 an die Untergrenze des zulässigen Bereichs schieben: Ziel muss weiter mit >= 5 bar erreicht werden
    const movedMin = calculateWaterSupply(profile, {
      flowLpm: 800,
      lines: 1,
      pinnedBoosterIndices: { 2: p2.minIndex }
    });
    expect(movedMin.pumps).toHaveLength(2);
    expect(movedMin.pumps[1].index).toBe(p2.minIndex);
    expect(movedMin.pumps[1].pinned).toBe(true);
    expect(movedMin.pumps[1].inletBar).toBeGreaterThanOrEqual(1.5);
    expect(movedMin.stats.endPressureBar).toBeGreaterThanOrEqual(5.0);

    // P2 an die Obergrenze des zulässigen Bereichs schieben
    const movedMax = calculateWaterSupply(profile, {
      flowLpm: 800,
      lines: 1,
      pinnedBoosterIndices: { 2: p2.maxIndex }
    });
    expect(movedMax.pumps).toHaveLength(2);
    expect(movedMax.pumps[1].index).toBe(p2.maxIndex);
    expect(movedMax.pumps[1].pinned).toBe(true);
    expect(movedMax.pumps[1].inletBar).toBeGreaterThanOrEqual(1.5);
    expect(movedMax.stats.endPressureBar).toBeGreaterThanOrEqual(5.0);
  });

  it('schließt ungültige Lücken auf welligem Gelände aus validIndices aus und wendet Pins direkt nach automatischer Pumpe an', () => {
    // 1. Welliges Gelände: jeder Index in validIndices muss Ziel mit >= 5 bar ohne Zusatzpumpe erreichen
    const wavy = makeProfile(800, (d) => 350 + 10 * Math.sin((d / 20) * (Math.PI / 4)));
    const autoWavy = calculateWaterSupply(wavy, { flowLpm: 800, lines: 1 });
    const lastPump = autoWavy.pumps[autoWavy.pumps.length - 1];
    expect(Array.isArray(lastPump.validIndices)).toBe(true);
    for (const idx of lastPump.validIndices) {
      const moved = calculateWaterSupply(wavy, {
        flowLpm: 800,
        lines: 1,
        pinnedBoosterIndices: { [autoWavy.pumps.length]: idx }
      });
      expect(moved.stats.endPressureBar).toBeGreaterThanOrEqual(5.0);
    }

    // 2. Flache 800 m: P3 direkt an Index 28 nach automatischer P2 (Index 27) pinnen
    const flat800 = makeProfile(800, () => 350);
    const autoFlat = calculateWaterSupply(flat800, { flowLpm: 800, lines: 1 });
    expect(autoFlat.pumps).toHaveLength(3);
    const p3 = autoFlat.pumps[2];
    const targetIdx = p3.validIndices[0];
    const movedP3 = calculateWaterSupply(flat800, {
      flowLpm: 800,
      lines: 1,
      pinnedBoosterIndices: { 3: targetIdx }
    });
    expect(movedP3.pumps[2].index).toBe(targetIdx);
    expect(movedP3.pumps[2].pinned).toBe(true);
  });
});
