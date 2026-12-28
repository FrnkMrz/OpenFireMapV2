import { Config } from "../../src/js/config.js";
import { describe, expect, it } from "vitest";
import { PAPER_MM } from "../../src/js/ortsplan/layout.js";
import {
  OBJECTS, OPTIONAL, TEMPLATES, MAX_SCALE, MIN_SCALE, applyTemplate, createDesign, fillMissing, formatDesign, formatObjects, isVisible, moveObject, paperOf,
  parseObjects, prettyScale, readDesign, rectOf, rectsOf, resizeBox, reviveDesign, scaleObject,
} from "../../src/js/ortsplan/design.js";
import { uiFor } from "../../src/js/ortsplan/layout.js";

// Größen in „virtuellen mm“ wie vom Zeichner gemessen (lange Legende)
const BASE = { title: [70, 17.6], legend: [54, 73], scale: [40, 18.4], north: [11.2, 18.4], qr: [27, 31], note: [50, 13], source: [160, 5] };
const measureFor = (design) => (name, o = {}) => {
  const [w, h] = BASE[name], k = uiFor(...paperOf(design)) * (o.s || 1), c = name === "legend" ? o.c || 1 : 1;
  return { w: w * k * c, h: (h * k) / c };
};
const laid = (over) => { const d = createDesign(over); return applyTemplate(d, measureFor(d)); };
const overlaps = (a, b) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.3 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.3;

describe("Vorlagen", () => {
  const cases = Object.keys(PAPER_MM).flatMap((paper) => TEMPLATES.map((template) => [paper, template]));
  it.each(cases)("%s %s: nichts überlappt, alles liegt auf dem Papier", (paper, template) => {
    const d = laid({ paper, template, note: "Feuerwehr", show: { ...createDesign().show, note: true } });
    const [W, H] = PAPER_MM[paper], r = rectsOf(d, measureFor(d)), names = Object.keys(r);
    for (const n of names) {
      expect(r[n].x, n).toBeGreaterThanOrEqual(0); expect(r[n].y, n).toBeGreaterThanOrEqual(0);
      expect(r[n].x + r[n].w, n).toBeLessThanOrEqual(W + 0.01); expect(r[n].y + r[n].h, n).toBeLessThanOrEqual(H + 0.01);
    }
    for (const a of names) for (const b of names) if (a < b && a !== "map" && b !== "map") expect(overlaps(r[a], r[b]), `${a}/${b}`).toBe(false);
    expect(d.custom).toBe(false);
  });

  it("ohne Straßenverzeichnis nutzt die klassische Karte die ganze Breite", () => {
    const show = { ...createDesign().show, index: false };
    expect(rectOf(laid({ show }), "map").w).toBeGreaterThan(rectOf(laid(), "map").w + 50);
  });
});

describe("Legende in der Seitenleiste", () => {
  // Leiste rechts auf A3 quer; die Legende ist überall zu hoch, es zählt also nur noch die Breite
  const legendIn = (sizeOf) => {
    const d = createDesign({ paper: "a3l", template: "rechts" }), m = measureFor(d);
    applyTemplate(d, (name, o = {}) => (name === "legend" ? sizeOf(o.s || 1, o.c || 1) : m(name, o)));
    return d.o.legend;
  };
  it("nimmt lieber eine schmale, höhere Legende als eine zu breite", () => {
    // Verkleinert bricht der Text anders um: schmal genug, aber höher als die zu breite in voller Größe
    expect(legendIn((s, c) => (c === 1 && s === 0.7 ? { w: 60, h: 320 } : { w: 400, h: 300 }))).toMatchObject({ s: 0.7, c: 1 });
  });
  it("passt gar keine in die Breite, gewinnt die schmalste", () => {
    expect(legendIn((s, c) => ({ w: 500 * s * c, h: 300 / c }))).toMatchObject({ s: 0.7, c: 1 });
  });
});

describe("Objekte bewegen und vergrößern", () => {
  it("bleibt nach dem Verschieben an der nächsten Ecke verankert und auf dem Papier", () => {
    const d = laid(), m = measureFor(d);
    moveObject(d, "qr", { x: 500, y: 400, w: 27, h: 31 });
    expect(d.o.qr).toMatchObject({ ax: 1, ay: 1, x: 1, y: 1 });
    expect(rectOf(d, "qr", m)).toMatchObject({ x: 393, y: 266 });
    expect(d.custom).toBe(true);
  });

  it("neben der Karte bleibt Platz für die Planquadrate", () => {
    const d = laid();
    moveObject(d, "map", { x: -20, y: -20, w: 200, h: 100 });
    const r = rectOf(d, "map");
    expect(r.x).toBeCloseTo(6); expect(r.y).toBeCloseTo(6);
  });

  it("Ziehen an einer Kante lässt die Gegenseite stehen und hält die Mindestgröße", () => {
    const d = laid(), start = rectOf(d, "map");
    expect(resizeBox(d, "map", start, "e", -20, 99)).toMatchObject({ x: start.x, y: start.y, w: start.w - 20, h: start.h });
    const tiny = resizeBox(d, "map", start, "nw", 999, 999);
    expect(tiny.w).toBeCloseTo(40); expect(tiny.h).toBeCloseTo(40);
    expect(tiny.x + tiny.w).toBeCloseTo(start.x + start.w);
  });

  it("Ziehen an einer Ecke ändert die Größe in festem Verhältnis, die Gegenecke bleibt", () => {
    const d = laid(), m = measureFor(d), start = rectOf(d, "qr", m);
    scaleObject(d, "qr", start, "ne", 27, 0, 1);
    const r = rectOf(d, "qr", m);
    expect(d.o.qr.s).toBe(2);
    expect(r.x).toBeCloseTo(start.x); expect(r.y + r.h).toBeCloseTo(start.y + start.h);
    scaleObject(d, "qr", start, "ne", 900, 0, 1);
    expect(d.o.qr.s).toBe(3);
  });

  it("Karte und Quellenangabe lassen sich nicht ausblenden", () => {
    const d = laid();
    for (const n of OBJECTS) d.show[n] = false;
    expect(OBJECTS.filter((n) => isVisible(d, n))).toEqual(["map", "source"]);
    expect(OPTIONAL).not.toContain("source");
  });

  it("fillMissing ergänzt nur, was noch keine Lage hat", () => {
    const d = laid(), m = measureFor(d);
    moveObject(d, "legend", { x: 100, y: 100, w: 54, h: 73 });
    const legend = { ...d.o.legend };
    delete d.o.qr;
    fillMissing(d, m);
    expect(d.o.qr).toBeTruthy(); expect(d.o.legend).toEqual(legend); expect(d.custom).toBe(true);
  });
});

describe("Adresse und Speicher", () => {
  it("ein eigener Entwurf übersteht Schreiben und Lesen", () => {
    const d = laid({ paper: "a2p", scale: 3300, lat: 49.52591, lon: 11.32032, place: "Rollhofen & Umland", title: "Löschwasserplan", note: "Zeile 1\nZeile 2", dpi: 300, lsym: false, show: { ...createDesign().show, note: true, north: false } });
    moveObject(d, "qr", { x: 100, y: 200, w: 27, h: 31 });
    d.o.legend.clear = true; d.o.index.c = 3; d.o.source.w = 0.4;
    const back = reviveDesign(formatDesign(d));
    for (const k of ["paper", "scale", "lat", "lon", "place", "title", "note", "dpi", "lsym", "lroad", "show", "custom", "template", "mapStyle"]) expect(back[k], k).toEqual(d[k]);
    expect(formatObjects(back.o)).toBe(formatObjects(d.o));
    expect(reviveDesign(formatDesign(createDesign({ mapStyle: "plan" }))).mapStyle).toBe("plan");
    expect(readDesign(new URLSearchParams(formatDesign(createDesign({ mapStyle: "ofm" }))), createDesign({ mapStyle: "plan" })).mapStyle).toBe("ofm");
    expect(readDesign(new URLSearchParams("st=unknown")).mapStyle).toBe("ofm");
  });

  it("Höhen und Gewichte: am Anfang an, die Wahl steht im Link, alte Links zeigen beide", () => {
    expect(createDesign().limits).toEqual(Object.keys(Config.basemapWays.limits));
    for (const limits of [["height", "weight"], ["height"], ["weight"], []]) expect(reviveDesign(formatDesign(createDesign({ limits }))).limits).toEqual(limits);
    expect(readDesign(new URLSearchParams("p=a4l&aus=note")).limits).toEqual(["height", "weight"]);
    expect(readDesign(new URLSearchParams("p=a4l&aus=note,gewichte")).limits).toEqual(["height"]);
  });

  it("unbrauchbare Angaben werden übergangen", () => {
    expect(parseObjects("m:1,2;zz:1,1,lo;q:,,;__proto__:1,1,lo;l:0.5,0.5,xx;r:9,-3,ru,s99,c0")).toEqual({ qr: { x: 1, y: 0, ax: 1, ay: 1, s: 3 } });
    const d = readDesign(new URLSearchParams("p=a9x&m=abc&c=999,5&v=quer&dpi=7"));
    expect(d).toMatchObject({ paper: "a3l", scale: 4000, lat: 49.45, template: "klassisch", dpi: 150 }); // nächstgelegene Stufe
    expect(readDesign(new URLSearchParams("m=5")).scale).toBe(MIN_SCALE);
  });

  it("Links des früheren Assistenten funktionieren weiter", () => {
    const d = readDesign(new URLSearchParams("paper=a2p&scale=5000&lat=49.5&lon=11.3&side=bottom&place=Schnaittach"));
    expect(d).toMatchObject({ paper: "a2p", scale: 5000, lat: 49.5, lon: 11.3, place: "Schnaittach", template: "unten" });
  });

  it("prettyScale rundet glatt und bleibt in den Grenzen", () => {
    expect(prettyScale(3874)).toBe(3900); expect(prettyScale(12340)).toBe(12500);
    expect(prettyScale(5)).toBe(MIN_SCALE); expect(prettyScale(1e9)).toBe(MAX_SCALE);
  });
});
