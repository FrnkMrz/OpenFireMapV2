import { expect, test } from "vitest";
import { snapLines, snapMove, snapResize } from "../../src/js/ortsplan/snap.js";

const rects = { map: { x: 20, y: 30, w: 200, h: 150 }, qr: { x: 240, y: 40, w: 30, h: 30 } };
const lines = snapLines({ rects, moving: "qr", paper: [297, 210], margin: 8, inset: 4 });

test("Linien: Blattrand, Blattmitte, Karte mit Innenabstand, nie das bewegte Objekt", () => {
  expect(lines.x).toEqual(expect.arrayContaining([8, 148.5, 289, 20, 120, 220, 24, 216]));
  expect(lines.x).not.toContain(240);
});

test("snapMove: die nächste Linie gewinnt, jede Achse für sich", () => {
  const s = snapMove({ x: 22.5, y: 100, w: 30, h: 7 }, lines, 2);
  expect(s.x).toBe(24);
  expect(s.guides.x).toBe(24);
  expect(s.y).toBeCloseTo(101.5); // Mitte an Mitte des Blatts bzw. der Karte (105)
  expect(snapMove({ x: 50, y: 60, w: 11, h: 11 }, { x: [100], y: [100] }, 2)).toEqual({ x: 50, y: 60, guides: { x: null, y: null } });
});

test("snapResize: nur die gezogenen Kanten rasten ein", () => {
  const r = snapResize({ x: 240, y: 40, w: 30, h: 30 }, "e", 18, 5, lines, 2);
  expect(r.dx).toBe(19); // rechte Kante auf 289
  expect(r.dy).toBe(5);
  expect(r.guides).toEqual({ x: 289, y: null });
});
