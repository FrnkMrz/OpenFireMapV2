import { describe, expect, it } from 'vitest';
import { metersToTerrariumRgb, sampleElevationProfile, terrariumRgbToMeters } from '../../src/js/water-supply/elevation.js';

describe('elevation (Terrarium RGB)', () => {
  it('kodiert und dekodiert Höhenwerte exakt (0 m, Rollhofen ~385 m, Zugspitze 2962 m, unter NN)', () => {
    for (const h of [-10, 0, 385.5, 1234.25, 2962]) {
      const [r, g, b] = metersToTerrariumRgb(h);
      expect(terrariumRgbToMeters(r, g, b)).toBeCloseTo(h, 2);
    }
  });

  it('lädt jede benötigte Höhenkachel nur einmal und liefert exakte Höhen', async () => {
    let fetchCount = 0;
    const [r, g, b] = metersToTerrariumRgb(412.5);

    const tileProvider = async () => {
      fetchCount++;
      const data = new Uint8ClampedArray(256 * 256 * 4);
      for (let i = 0; i < data.length; i += 4) {
        data[i] = r;
        data[i + 1] = g;
        data[i + 2] = b;
        data[i + 3] = 255;
      }
      return { width: 256, height: 256, data };
    };

    const points = [
      { lat: 49.541, lon: 11.337, distanceM: 0 },
      { lat: 49.5415, lon: 11.337, distanceM: 55 },
      { lat: 49.542, lon: 11.337, distanceM: 111 }
    ];

    const res = await sampleElevationProfile(points, { zoom: 12, tileProvider });
    expect(fetchCount).toBe(1);
    expect(res.tilesLoaded).toBe(1);
    expect(res.samples).toHaveLength(3);
    for (const s of res.samples) {
      expect(s.elevationM).toBeCloseTo(412.5, 2);
    }
  });
});
