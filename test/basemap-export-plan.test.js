import { describe, it, expect } from 'vitest';
import { planVectorBlocks, blockCamera, tileToLng, tileToLat, tileRectToBounds } from '../src/js/basemap-export-plan.js';
import { lon2tile, lat2tile } from '../src/js/pipeline.js';

// Bruchteil-Kachel (ohne Abrunden), Gegenstück zu tileToLng/tileToLat
const lonTile = (lon, z) => ((lon + 180) / 360) * 2 ** z;
const latTile = (lat, z) => { const r = (lat * Math.PI) / 180; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z; };

describe('Export mit Vektor-Grundkarte: Rechenhilfen', () => {
    it('Kachel-Koordinaten und Grad passen zu lon2tile/lat2tile der App', () => {
        for (const [lat, lon] of [[49.4521, 11.0767], [47.2, 8.525], [54.9, 8.3]]) {
            for (const z of [15, 17, 18]) {
                expect(Math.floor(lonTile(tileToLng(lonTile(lon, z), z), z))).toBe(lon2tile(lon, z));
                expect(Math.floor(latTile(tileToLat(latTile(lat, z), z), z))).toBe(lat2tile(lat, z));
                expect(tileToLng(lonTile(lon, z), z)).toBeCloseTo(lon, 9);
                expect(tileToLat(latTile(lat, z), z)).toBeCloseTo(lat, 9);
            }
        }
    });

    it('Blöcke decken die Karte lückenlos und ohne Überlappung ab', () => {
        for (const [width, height, pixelRatio] of [[2475, 1570, 1], [4480, 2340, 1], [1800, 1200, 2], [9000, 300, 1]]) {
            const { pad, blocks } = planVectorBlocks({ width, height, pixelRatio });
            let area = 0;
            for (const b of blocks) {
                area += b.w * b.h;
                expect(b.x + b.w).toBeLessThanOrEqual(width);
                expect(b.y + b.h).toBeLessThanOrEqual(height);
                // samt Rand passt jeder Block in einen WebGL-Canvas von 2048 Geräte-Pixeln (Safari-Speichergrenze)
                expect((b.w + 2 * pad) * pixelRatio).toBeLessThanOrEqual(2048);
                expect((b.h + 2 * pad) * pixelRatio).toBeLessThanOrEqual(2048);
            }
            expect(area).toBe(width * height);
        }
    });

    it('kleine Karten brauchen einen Block, große mehrere gleich breite', () => {
        expect(planVectorBlocks({ width: 1600, height: 1200, pixelRatio: 1 }).blocks).toHaveLength(1);
        const a4 = planVectorBlocks({ width: 2475, height: 1570, pixelRatio: 1 }).blocks;
        expect(a4).toHaveLength(2);
        expect(Math.abs(a4[0].w - a4[1].w)).toBeLessThanOrEqual(1); // gleichmäßig, Rest höchstens 1 px
        expect(planVectorBlocks({ width: 0, height: 100, pixelRatio: 1 }).blocks).toEqual([]);
    });

    it('Kamera eines Blocks: Blockmitte in Grad, MapLibre eine Zoomstufe tiefer', () => {
        const origin = { startTileX: lonTile(11.07, 17), startTileY: latTile(49.46, 17), zoom: 17 };
        const cam = blockCamera(origin, { x: 0, y: 0, w: 512, h: 256 });
        expect(cam.zoom).toBe(16);
        expect(cam.center[0]).toBeCloseTo(tileToLng(origin.startTileX + 1, 17), 12);
        expect(cam.center[1]).toBeCloseTo(tileToLat(origin.startTileY + 0.5, 17), 12);
        // zwei Blöcke nebeneinander: Mitten liegen genau eine Blockbreite auseinander
        const right = blockCamera(origin, { x: 512, y: 0, w: 512, h: 256 });
        expect(lonTile(right.center[0], 17) - lonTile(cam.center[0], 17)).toBeCloseTo(2, 9);
    });

    it('Rechteck eines Kachelbereichs in Grad (für die Frage nach dem Untergrund)', () => {
        const z = 16;
        const r = tileRectToBounds({ startTileX: lonTile(8.5, z), startTileY: latTile(47.21, z), width: 512, height: 512, zoom: z });
        expect(r.west).toBeCloseTo(8.5, 9);
        expect(r.north).toBeCloseTo(47.21, 9);
        expect(r.east).toBeGreaterThan(r.west);
        expect(r.south).toBeLessThan(r.north);
    });
});
