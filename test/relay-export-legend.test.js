import { describe, it, expect } from 'vitest';
import { computeP1CalloutPosition, measureMetersPerPx, pickScaleBar } from '../relay/export-legend.js';

describe('DIN-A4-Export-Legende, P1-Callout und Maßstabsbalken', () => {
  it('setzt P1 entgegen der abgehenden Schlauchrichtung versetzt neben den Entnahmepunkt', () => {
    // Schlauch geht nach Osten (+x) → P1 landet westlich (-x)
    const pos = computeP1CalloutPosition({ x: 200, y: 200 }, { x: 260, y: 200 }, { distPx: 28 });
    expect(pos.x).toBeCloseTo(172, 4);
    expect(pos.y).toBeCloseTo(200, 4);

    // Schlauch geht nach Süden (+y) → P1 landet nördlich (-y)
    const posN = computeP1CalloutPosition({ x: 200, y: 200 }, { x: 200, y: 280 }, { distPx: 28 });
    expect(posN.x).toBeCloseTo(200, 4);
    expect(posN.y).toBeCloseTo(172, 4);
  });

  it('klemmt den P1-Callout sauber innerhalb der Kartengrenzen', () => {
    const pos = computeP1CalloutPosition(
      { x: 15, y: 20 },
      { x: 80, y: 20 },
      { distPx: 28, bounds: { x: 0, y: 0, w: 500, h: 300, pad: 24 } }
    );
    expect(pos.x).toBe(24);
    expect(pos.y).toBe(24);
  });

  it('wählt runde Maßstabsstufen innerhalb der maximalen Pixelbreite', () => {
    const sb1 = pickScaleBar(2.0, 120); // max 240 m → 200 m (100 px)
    expect(sb1).toMatchObject({ meters: 200, label: '200 m', halfLabel: '100 m' });
    expect(sb1.widthPx).toBeCloseTo(100, 4);

    const sb2 = pickScaleBar(12.0, 120); // max 1440 m → 1 km (83.3 px)
    expect(sb2).toMatchObject({ meters: 1000, label: '1 km', halfLabel: '500 m' });
    expect(sb2.widthPx).toBeCloseTo(1000 / 12, 4);

    expect(pickScaleBar(0, 120)).toBeNull();
  });

  it('misst Meter je Pixel zuverlässig über die Projektionsfunktion', () => {
    // Lineare Test-Projektion: 100 m Ost entsprechen exakt 50 px → 2 m/px
    const lat = 49.54;
    const cosLat = Math.cos((lat * Math.PI) / 180);
    const project = ({ lon }) => ({ cx: lon * 111320 * cosLat * 0.5, cy: 0 });
    expect(measureMetersPerPx(lat, 11.36, project)).toBeCloseTo(2.0, 3);
  });
});
