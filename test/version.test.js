import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { APP_VERSION } from '../src/js/version.js';

// Stellt sicher, dass APP_VERSION und package.json synchron bleiben und dem CalVer-Schema YY.M.MICRO folgen.
describe('App-Version (CalVer YY.M.MICRO)', () => {
    const pkg = JSON.parse(readFileSync(resolve(__dirname, '../package.json'), 'utf8'));

    it('stimmt zwischen src/js/version.js und package.json überein', () => {
        expect(APP_VERSION).toBe(pkg.version);
    });

    it('entspricht dem SemVer-kompatiblen CalVer-Format YY.M.MICRO ohne führende Nullen', () => {
        const match = /^([1-9]\d)\.([1-9]|1[0-2])\.([1-9]\d*)$/.exec(APP_VERSION);
        expect(match).not.toBeNull();
        const year = Number(match[1]);
        const month = Number(match[2]);
        const micro = Number(match[3]);
        expect(year).toBeGreaterThanOrEqual(26);
        expect(month).toBeGreaterThanOrEqual(1);
        expect(month).toBeLessThanOrEqual(12);
        expect(micro).toBeGreaterThanOrEqual(1);
    });
});
