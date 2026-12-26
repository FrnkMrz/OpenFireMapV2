import { expect, test } from "vitest";
import { encodeQrMatrix, openFireMapUrl, QR_MAX_ZOOM, QR_MIN_ZOOM } from "../../src/js/ortsplan/qr.js";
import { buildPdf } from "../../src/js/ortsplan/pdfout.js";
import { PAPER_MM } from "../../src/js/ortsplan/layout.js";

const zoomOf = (url) => Number(url.split("#")[1].split("/")[0]);

test("Link: Mitte des Ausschnitts und eine Zoomstufe, die Hydranten zeigt", () => {
  expect(openFireMapUrl({ lat: 49.5234567, lon: 11.3189012, widthM: 1200 })).toMatch(/^https:\/\/openfiremap\.org\/#15\/49\.52346\/11\.31890$/);
  expect(zoomOf(openFireMapUrl({ lat: 49.5, lon: 11.3, widthM: 9000 }))).toBe(QR_MIN_ZOOM);
  expect(zoomOf(openFireMapUrl({ lat: 49.5, lon: 11.3, widthM: 20 }))).toBe(QR_MAX_ZOOM);
  expect(zoomOf(openFireMapUrl({ lat: 49.5, lon: 11.3, widthM: 300 }))).toBeGreaterThan(QR_MIN_ZOOM);
});

test("Matrix: quadratisch, mit Ruhezone und Suchmuster", () => {
  const m = encodeQrMatrix(openFireMapUrl({ lat: 49.52345, lon: 11.3189, widthM: 1200 }));
  expect(m.size).toBeGreaterThanOrEqual(25);
  expect(m.data).toHaveLength(m.size);
  expect(m.data[0].some(Boolean)).toBe(false);
  const quiet = m.data.findIndex((row) => row.some(Boolean));
  expect(m.data[quiet].slice(quiet, quiet + 7).every(Boolean)).toBe(true);
});

test("A0 quer: das PDF hat genau die Papiergröße", async () => {
  const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const blob = await buildPdf({ pages: [PNG], paperMm: PAPER_MM.a0l, title: "A0 Test" });
  const box = Buffer.from(await blob.arrayBuffer()).toString("latin1").match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/);
  expect(Number(box[1])).toBeCloseTo(3370.39, 0);
  expect(Number(box[2])).toBeCloseTo(2383.94, 0);
});
