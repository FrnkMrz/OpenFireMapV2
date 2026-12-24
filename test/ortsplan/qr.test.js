import { test } from "vitest";
import assert from "node:assert/strict";
import { openFireMapUrl, encodeQrMatrix, QR_BLOCK_W, QR_BLOCK_H } from "../../src/js/ortsplan/qr.js";
import { parsePos, formatPos, defaultPos, estimateSizes, blockRect, rectsOverlap, qrSize } from "../../src/js/ortsplan/freelayout.js";
import { planHorizontal } from "../../src/js/ortsplan/panelplan.js";
import { PAPER_MM, computeLayout } from "../../src/js/ortsplan/layout.js";
import { rasterSize } from "../../src/js/ortsplan/raster-size.js";
import { buildPdf } from "../../src/js/ortsplan/pdfout.js";
import { CSS_PX_PER_MM } from "../../src/js/ortsplan/style.js";

test("openFireMapUrl: baut kurzen Permalink mit passendem Zoom", () => {
  const url = openFireMapUrl({ lat: 49.5234567, lon: 11.3189012, scale: 4000 });
  assert.match(url, /^https:\/\/openfiremap\.org\/#1[5-8]\/49\.52346\/11\.31890$/);
  const wide = openFireMapUrl({ lat: 49.5, lon: 11.3, scale: 20000 });
  const zoomWide = Number(wide.split("#")[1].split("/")[0]);
  const close = openFireMapUrl({ lat: 49.5, lon: 11.3, scale: 1500 });
  const zoomClose = Number(close.split("#")[1].split("/")[0]);
  assert.ok(zoomWide >= 13 && zoomClose <= 18 && zoomClose >= zoomWide);
});

test("encodeQrMatrix: liefert quadratische Matrix mit Ruhezone", () => {
  const url = openFireMapUrl({ lat: 49.52345, lon: 11.3189, scale: 5000 });
  const m = encodeQrMatrix(url);
  assert.ok(m.size >= 25);
  assert.equal(m.data.length, m.size);
  assert.equal(m.data[0].length, m.size);
  // Ruhezone (2 Module) am Rand ist weiss (false)
  assert.equal(m.data[0][0], false);
  assert.equal(m.data[1][1], false);
  // Finder-Pattern startet bei [2][2]
  assert.equal(m.data[2][2], true);
});

test("freelayout: QR-Block r ist serialisierbar, verankerbar und abschaltbar", () => {
  const pos = { qr: { x: 0.12, y: 0.78, ab: true } };
  const s = formatPos(pos);
  assert.equal(s, "r:0.12,0.78,b");
  assert.deepEqual(parsePos(s), pos);

  assert.equal(estimateSizes({ qr: false }).qr, null);
  assert.deepEqual(estimateSizes({ qr: true }).qr, { w: QR_BLOCK_W, h: QR_BLOCK_H });

  const withoutQr = defaultPos({ paper: "a3l", side: "right", qr: false });
  assert.equal(withoutQr.qr, undefined);

  // Bei side="none" liegt der QR-Block sauber im Kartenfenster
  const [W, H] = PAPER_MM.a2l;
  const { ui, frame } = computeLayout({ wMm: W, hMm: H, side: "none", fmt: "fill" });
  const p = defaultPos({ paper: "a2l", side: "none", qr: true });
  const r = blockRect("qr", p, { ui, W, H, frame });
  assert.ok(r.x >= frame.x / W - 1e-9 && r.y >= frame.y / H - 1e-9);
  assert.ok(r.x + r.w <= (frame.x + frame.w) / W + 1e-9);
});

test("freelayout: QR-Block und Strassenverzeichnis ueberlappen sich bei keiner Seitenleiste (inkl. A4 quer)", () => {
  for (const paper of Object.keys(PAPER_MM)) {
    const [W, H] = PAPER_MM[paper];
    for (const side of ["left", "right"]) {
      const { ui, frame } = computeLayout({ wMm: W, hMm: H, side, fmt: "fill" });
      const p = defaultPos({ paper, side, qr: true, lsym: true, lroad: true });
      const qrRect = blockRect("qr", p, { ui, W, H, frame });
      const idxRect = blockRect("index", p, { ui, W, H, frame });
      assert.equal(rectsOverlap(qrRect, idxRect), false, `${paper} ${side}: QR und Verzeichnis ueberlappen`);
    }
  }
});

test("freelayout: QR-Groesse k ist serialisierbar, proportional und geklemmt", () => {
  const s = formatPos({ qr: { x: 0.1, y: 0.8 }, qrsize: { w: 0.08 } });
  assert.equal(s, "r:0.1,0.8;k:0.08");
  assert.deepEqual(parsePos(s), { qr: { x: 0.1, y: 0.8 }, qrsize: { w: 0.08 } });
  const base = qrSize({ ui: 1, W: 420, H: 297 });
  const big = qrSize({ qrsize: 0.12, ui: 1, W: 420, H: 297 });
  assert.ok(big.scale > base.scale && big.scale <= 2.4);
  assert.ok(Math.abs((big.w * 420) / (big.h * 297) - QR_BLOCK_W / QR_BLOCK_H) < 1e-6);
});

test("A0 quer und hoch: Geometrie, 150 dpi Raster und PDF-Ausgabe", async () => {
  assert.deepEqual(PAPER_MM.a0l, [1189, 841]);
  assert.deepEqual(PAPER_MM.a0p, [841, 1189]);
  const r150 = rasterSize(1189, 841, 150);
  const actualDpi = Math.round((r150.k / CSS_PX_PER_MM) * 96);
  assert.equal(actualDpi, 150, `A0 soll echte 150 dpi erreichen, war ${actualDpi}`);
  assert.ok(r150.width <= 8192 && r150.height <= 8192);

  const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const blob = await buildPdf({ pages: [PNG], paperMm: PAPER_MM.a0l, title: "A0 Test" });
  const text = Buffer.from(await blob.arrayBuffer()).toString("latin1");
  const box = text.match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/);
  assert.ok(box);
  // A0 quer = 1189 x 841 mm = 3370.39 x 2383.94 pt
  assert.ok(Math.abs(+box[1] - 3370.39) < 1 && Math.abs(+box[2] - 2383.94) < 1, `A0 MediaBox war ${box[1]} x ${box[2]}`);
});

test("panelplan: reserviert Platz fuer den QR-Block in der waagerechten Leiste", () => {
  const withoutQr = planHorizontal({ panelW: 392, legendCols: 1, legColW: 74, scaleW: 70, minIndexW: 55, gap: 6, showIndex: true });
  const withQr = planHorizontal({ panelW: 392, legendCols: 1, legColW: 74, scaleW: 70, qrW: QR_BLOCK_W, minIndexW: 55, gap: 6, showIndex: true });
  assert.equal(withQr.mode, "row");
  assert.equal(withQr.indexW, withoutQr.indexW - QR_BLOCK_W - 6);
});
