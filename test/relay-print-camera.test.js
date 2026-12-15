import { describe, it, expect } from 'vitest';
import { MAX_CANVAS_PX, MAX_PRINT_ZOOM, PRINT_CSS_WIDTH, printScale, routeBox } from '../relay/print-camera.js';

const RATIO = 1136 / 554;
const flat = (boxW, zoom) => printScale({ boxW, viewW: boxW, viewH: boxW / RATIO, zoom, targetPx: 2272 });

describe('Druckkarte des Schlauchleitungsblatts', () => {
    it('der Ausschnitt enthält die ganze Leitung samt Rand im Seitenverhältnis des Blatts', () => {
        for (const pts of [[{ x: 10, y: 20 }, { x: 600, y: 90 }], [{ x: -300, y: -900 }, { x: 40, y: 1500 }]]) {
            const b = routeBox(pts, RATIO, 0.045);
            expect(b.w / b.h).toBeCloseTo(RATIO, 6);
            const pad = 0.045 * b.w - 1e-6;
            for (const p of pts) {
                expect(p.x - b.x).toBeGreaterThanOrEqual(pad);
                expect(b.x + b.w - p.x).toBeGreaterThanOrEqual(pad);
                expect(p.y - b.y).toBeGreaterThanOrEqual(pad);
                expect(b.y + b.h - p.y).toBeGreaterThanOrEqual(pad);
            }
        }
    });

    it('Start = Ziel ergibt keinen leeren Ausschnitt', () => {
        expect(routeBox([{ x: 5, y: 5 }], RATIO, 0.045).w).toBe(1);
    });

    it('2D: gleiches Blatt, egal wie weit der Bildschirm gezoomt ist', () => {
        const out = flat(500, 14);
        const near = flat(4000, 17);
        expect(out.width).toBe(PRINT_CSS_WIDTH);
        expect(near.width).toBe(PRINT_CSS_WIDTH);
        expect(near.zoom).toBeCloseTo(out.zoom, 6);
        expect(out.width * out.pixelRatio).toBeCloseTo(2272, 0);
    });

    it('zoomt bei sehr kurzen Leitungen nicht über die Grenze hinaus', () => {
        expect(flat(40, 16).zoom).toBeCloseTo(MAX_PRINT_ZOOM, 6);
    });

    it('3D: ganze Ansicht, nie kleiner als am Bildschirm und nie über der WebGL-Grenze', () => {
        for (const [boxW, viewW, viewH] of [[300, 1400, 900], [1400, 1400, 900], [390, 390, 700], [2500, 2560, 1300]]) {
            const s = printScale({ boxW, viewW, viewH, zoom: 14, targetPx: 2272, minScale: 1 });
            expect(s.scale).toBeGreaterThanOrEqual(1);
            expect(Math.max(s.width, s.height) * s.pixelRatio).toBeLessThanOrEqual(MAX_CANVAS_PX + 2);
        }
    });
});
