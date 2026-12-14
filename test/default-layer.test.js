import { describe, it, expect } from 'vitest';
import { defaultLayerFor, resolveLayer } from '../src/js/default-layer.js';
import { Config } from '../src/js/config.js';

describe('Start-Hintergrund nach Ort', () => {
    const inside = {
        Nürnberg: [49.4528, 11.077], Hamburg: [53.551, 9.993], Wien: [48.2082, 16.3738], Graz: [47.0707, 15.4395],
        Bern: [46.948, 7.4474], Lugano: [46.0037, 8.9511], Vaduz: [47.141, 9.5215], Luxemburg: [49.6116, 6.1319],
    };
    const outside = {
        Paris: [48.8566, 2.3522], Prag: [50.0755, 14.4378], Mailand: [45.4642, 9.19], Straßburg: [48.5734, 7.7521],
        Tokio: [35.6762, 139.6503],
    };

    it('nimmt in DACHLiLu die eigene Grundkarte', () => {
        for (const [name, [lat, lon]] of Object.entries(inside)) expect(defaultLayerFor(lat, lon), name).toBe('ofm');
    });

    it('nimmt außerhalb CARTO Voyager', () => {
        for (const [name, [lat, lon]] of Object.entries(outside)) expect(defaultLayerFor(lat, lon), name).toBe('voyager');
    });

    it('behält eine gewählte Ebene, ersetzt fehlende und unbekannte nach Ort', () => {
        expect(resolveLayer('topo', ...outside.Paris)).toBe('topo');
        expect(resolveLayer('ofm', ...outside.Paris)).toBe('ofm');
        expect(resolveLayer('voyager', ...inside.Nürnberg)).toBe('voyager');
        expect(resolveLayer(null, ...inside.Nürnberg)).toBe('ofm');
        expect(resolveLayer('unbekannt', ...outside.Paris)).toBe('voyager');
        expect(resolveLayer('__proto__', ...inside.Wien)).toBe('ofm');
    });

    it('verweist nur auf vorhandene Ebenen', () => {
        expect(Config.layers[Config.defaultLayer]?.vector).toBe(true);
        expect(Config.layers[Config.defaultLayerElsewhere]?.vector).toBe('carto');
        expect(Config.layers[Config.defaultLayerElsewhere].internal).toBeUndefined();
    });
});
