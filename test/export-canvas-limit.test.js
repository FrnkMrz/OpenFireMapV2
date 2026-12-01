import { afterEach, describe, expect, it, vi } from 'vitest';
import { Config } from '../src/js/config.js';
import {
    canvasWorks, exportCanvasAreaLimit, resetExportCanvasAreaLimit,
    largestFittingExportZoom, maxExportSideKm, fitsExportCanvas, getExportPixelRatio,
} from '../src/js/export.js';

// Rechteck um einen Mittelpunkt mit Breite/Höhe in km (grob)
function box(lat, lng, wKm, hKm) {
    const dLat = hKm / 111.32 / 2;
    const dLng = wKm / (111.32 * Math.cos((lat * Math.PI) / 180)) / 2;
    return { nw: { lat: lat + dLat, lng: lng - dLng }, se: { lat: lat - dLat, lng: lng + dLng } };
}

// Nachgebauter Canvas: funktioniert bis maxSide, darüber wie Safari ohne Kontext
function fakeDoc(maxSide, { blank = false, throws = false } = {}) {
    const made = [];
    return {
        made,
        createElement() {
            const c = {
                width: 0, height: 0, px: null,
                getContext() {
                    if (throws) throw new Error('zu groß');
                    if (c.width > maxSide || c.height > maxSide) return null;
                    return {
                        set fillStyle(v) { c.color = v; },
                        fillRect() { if (!blank) c.px = [10, 20, 30, 255]; },
                        getImageData() { return { data: c.px || [0, 0, 0, 0] }; },
                    };
                },
            };
            made.push(c);
            return c;
        },
    };
}

afterEach(() => {
    vi.unstubAllGlobals();
    resetExportCanvasAreaLimit();
});

describe('Export: Bildgrenze je Browser', () => {
    it('canvasWorks erkennt fehlenden Kontext, leere Pixel und Fehler und gibt den Speicher frei', () => {
        const ok = fakeDoc(8192);
        expect(canvasWorks(8192, ok)).toBe(true);
        expect(ok.made[0].width).toBe(0);
        expect(canvasWorks(8193, fakeDoc(8192))).toBe(false);
        expect(canvasWorks(8192, fakeDoc(8192, { blank: true }))).toBe(false);
        expect(canvasWorks(8192, fakeDoc(8192, { throws: true }))).toBe(false);
    });

    it('ohne Browser (und auf Touch-Geräten) gilt die sichere Grenze', () => {
        expect(exportCanvasAreaLimit()).toBe(Config.exportCanvasMaxAreaPx);
        resetExportCanvasAreaLimit();
        vi.stubGlobal('document', fakeDoc(16384));
        vi.stubGlobal('matchMedia', () => ({ matches: false }));
        expect(exportCanvasAreaLimit()).toBe(Config.exportCanvasMaxAreaPx);
    });

    it('am Computer die große Grenze, wenn der Canvas klappt, sonst die sichere', () => {
        vi.stubGlobal('matchMedia', (q) => ({ matches: q === '(pointer: fine)' }));
        vi.stubGlobal('document', fakeDoc(16384));
        expect(exportCanvasAreaLimit()).toBe(Config.exportCanvasLargeAreaPx);
        resetExportCanvasAreaLimit();
        vi.stubGlobal('document', fakeDoc(4096));
        expect(exportCanvasAreaLimit()).toBe(Config.exportCanvasMaxAreaPx);
    });

    it('misst nur einmal je Sitzung', () => {
        vi.stubGlobal('matchMedia', () => ({ matches: true }));
        const doc = fakeDoc(16384);
        vi.stubGlobal('document', doc);
        exportCanvasAreaLimit();
        exportCanvasAreaLimit();
        fitsExportCanvas(100, 100);
        expect(doc.made).toHaveLength(1);
    });
});

describe('Export: Zoom 18 mit großer Grenze', () => {
    const large = Config.exportCanvasLargeAreaPx;

    it('3 × 3 km bleibt als Plan bei Zoom 18 (mit sicherer Grenze nur 17)', () => {
        const { nw, se } = box(49.54, 11.33, 3, 3);
        expect(largestFittingExportZoom(nw, se, 18, 'free', 12, 'plan', large)).toBe(18);
        expect(largestFittingExportZoom(nw, se, 18, 'free', 12, 'plan', Config.exportCanvasMaxAreaPx)).toBe(17);
    });

    it('3 × 2,1 km in A4 quer passt bei Zoom 18', () => {
        const { nw, se } = box(49.54, 11.33, 3, 2.1);
        expect(largestFittingExportZoom(nw, se, 18, 'a4l', 12, 'plan', large)).toBe(18);
    });

    it('nennt bei Zoom 18 rund 3 km statt 1,5 km', () => {
        expect(maxExportSideKm(18, 49.54, 'plan', large)).toBeGreaterThan(3);
        expect(maxExportSideKm(18, 49.54, 'plan', large)).toBeLessThan(3.4);
        expect(maxExportSideKm(18, 54.3, 'plain', large)).toBeGreaterThanOrEqual(2.8); // Kiel
    });

    it('@2x-Kacheln bis zur halben Seitenlänge der großen Grenze', () => {
        expect(getExportPixelRatio(Config.layers.voyager, 4096, 4096, large)).toBe(2);
        expect(getExportPixelRatio(Config.layers.voyager, 4097, 4096, large)).toBe(1);
    });

    it('die Seitenlänge bleibt begrenzt', () => {
        expect(fitsExportCanvas(Config.exportCanvasMaxSidePx + 1, 100, large)).toBe(false);
    });
});
