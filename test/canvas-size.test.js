import { describe, expect, it } from "vitest";
import { Config } from "../src/js/config.js";
import { fitsExportCanvas } from "../src/js/export.js";
import { rasterSize } from "../src/js/ortsplan/raster-size.js";

describe("Canvas-Grenzen", () => {
  it("lehnt eine zu große Exportfläche auch bei einfacher Pixeldichte ab", () => {
    expect(fitsExportCanvas(4096, 4096)).toBe(true);
    expect(fitsExportCanvas(4097, 4096)).toBe(false);
  });

  it("verkleinert ein A1- oder A0-Blatt bei 300 dpi proportional auf das Ortsplan-Limit", () => {
    const a1 = rasterSize(841, 594, 300);
    expect(a1.width * a1.height).toBeLessThanOrEqual(Config.ortsplan.canvasMaxAreaPx);
    expect(a1.width).toBeLessThanOrEqual(Config.ortsplan.canvasMaxSidePx);
    expect(a1.width / a1.height).toBeCloseTo(841 / 594);

    const a0 = rasterSize(1189, 841, 300);
    expect(a0.width * a0.height).toBeLessThanOrEqual(Config.ortsplan.canvasMaxAreaPx);
    expect(a0.width).toBeLessThanOrEqual(Config.ortsplan.canvasMaxSidePx);
    expect(a0.width / a0.height).toBeCloseTo(1189 / 841);

    expect(rasterSize(210, 297, 96).width).toBe(793);
  });
});
