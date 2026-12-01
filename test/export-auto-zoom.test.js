import { describe, it, expect } from 'vitest';
import { largestFittingExportZoom, maxExportSideKm, exportCanvasLayout, fitsExportCanvas } from '../src/js/export.js';

// Rechteck um einen Mittelpunkt mit Breite/Höhe in km (grob, für die Größenordnung)
function box(lat, lng, wKm, hKm) {
    const dLat = hKm / 111.32 / 2;
    const dLng = wKm / (111.32 * Math.cos((lat * Math.PI) / 180)) / 2;
    return { nw: { lat: lat + dLat, lng: lng - dLng }, se: { lat: lat - dLat, lng: lng + dLng } };
}

describe('Export: höchste passende Zoomstufe', () => {
    it('kleiner Ausschnitt behält Zoom 18', () => {
        const { nw, se } = box(49.54, 11.33, 1, 0.7);
        expect(largestFittingExportZoom(nw, se, 18, 'free')).toBe(18);
    });

    it('2 × 1 km in A4 quer passt bei Zoom 18 nicht, wohl aber bei 17', () => {
        const { nw, se } = box(49.54, 11.33, 2, 1);
        expect(largestFittingExportZoom(nw, se, 18, 'a4l')).toBe(17);
    });

    it('das Ergebnis passt wirklich in die Canvas-Grenze, die Stufe darüber nicht', () => {
        const { nw, se } = box(52.5, 13.4, 4, 3);
        const z = largestFittingExportZoom(nw, se, 18, 'a4p');
        const size = (zz) => {
            const t = (lng) => ((lng + 180) / 360) * 2 ** zz;
            const r = (lat) => ((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** zz;
            const l = exportCanvasLayout((t(se.lng) - t(nw.lng)) * 256, (r(se.lat) - r(nw.lat)) * 256, 'a4p');
            return fitsExportCanvas(l.totalWidth, l.totalHeight);
        };
        expect(z).toBeLessThan(18);
        expect(size(z)).toBe(true);
        expect(size(z + 1)).toBe(false);
    });

    it('liefert null, wenn auch die unterste Stufe nicht passt', () => {
        const { nw, se } = box(49.5, 11, 9, 9);
        expect(largestFittingExportZoom(nw, se, 18, 'free', 17)).toBeNull();
    });

    it('nennt die größte quadratische Fläche je Zoomstufe (Zoom 18 bei 49,5° etwa 1,5 km)', () => {
        expect(maxExportSideKm(18, 49.54)).toBeGreaterThan(1.4);
        expect(maxExportSideKm(18, 49.54)).toBeLessThan(1.7);
        expect(maxExportSideKm(17, 49.54)).toBeCloseTo(2 * maxExportSideKm(18, 49.54), 0);
    });
});
