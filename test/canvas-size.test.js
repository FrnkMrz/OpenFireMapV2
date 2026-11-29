import { describe, expect, it } from "vitest";
import { Config } from "../src/js/config.js";
import { fitsExportCanvas } from "../src/js/export.js";
import { rasterSize } from "../src/js/ortsplan/raster-size.js";

describe("Canvas-Grenzen", () => {
  it("lehnt eine zu große Exportfläche auch bei einfacher Pixeldichte ab", () => {
    expect(fitsExportCanvas(4096, 4096)).toBe(true);
    expect(fitsExportCanvas(4097, 4096)).toBe(false);
  });

  it("verkleinert ein A1-Blatt bei 300 dpi proportional", () => {
    const size = rasterSize(841, 594, 300);
    expect(size.width * size.height).toBeLessThanOrEqual(Config.exportCanvasMaxAreaPx);
    expect(size.width / size.height).toBeCloseTo(841 / 594);
    expect(rasterSize(210, 297, 96).width).toBe(793);
  });
});
