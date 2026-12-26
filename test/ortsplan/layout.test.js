import { expect, test } from "vitest";
import { NICE_SCALES, PAPER_MM, boundsAround, groundSizeM, uiFor } from "../../src/js/ortsplan/layout.js";

test("Papierformate: A4 bis A0, Hochformat ist das gedrehte Querformat", () => {
  for (const s of ["a4", "a3", "a2", "a1", "a0"]) expect(PAPER_MM[`${s}p`]).toEqual([...PAPER_MM[`${s}l`]].reverse());
  expect(uiFor(...PAPER_MM.a4l)).toBe(1);
  expect(uiFor(...PAPER_MM.a3p)).toBe(1);
  expect(uiFor(...PAPER_MM.a1l)).toBeCloseTo(2, 1);
});

test("Bodenmaße und Rechteck um die Mitte", () => {
  expect(groundSizeM({ w: 300, h: 256 }, 4000)).toEqual({ w: 1200, h: 1024 });
  const [w, s, e, n] = boundsAround(49.5, 11.3, 1000, 600);
  expect((e - w) * 111320 * Math.cos((49.5 * Math.PI) / 180)).toBeCloseTo(1000, 0);
  expect((n - s) * 110540).toBeCloseTo(600, 0);
  expect([...NICE_SCALES].sort((a, b) => a - b)).toEqual(NICE_SCALES);
});
