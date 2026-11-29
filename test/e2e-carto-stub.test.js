/**
 * Schützt das CARTO-Kontingent: Jede E2E-Spec muss `test` aus tests/helpers/fixtures.mjs nehmen,
 * sonst lädt sie echte Kacheln.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';

const specs = readdirSync('tests', { recursive: true }).filter((file) => /\.(spec|test)\.[cm]?[jt]s$/.test(file));

describe('E2E-Specs ersetzen CARTO-Kacheln', () => {
    it('findet die Specs', () => {
        expect(specs.length).toBeGreaterThan(0);
    });

    it.each(specs)('%s nimmt test aus helpers/fixtures.mjs', (file) => {
        const source = readFileSync(`tests/${file}`, 'utf8');
        expect(source).toMatch(/import\s*\{[^}]*\btest\b[^}]*\}\s*from\s*['"](\.\.?\/)+helpers\/fixtures\.mjs['"]/);
        const direct = [...source.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"]@playwright\/test['"]/g)]
            .flatMap((match) => match[1].split(',').map((name) => name.trim()));
        expect(direct.filter((name) => /^(test|expect)\b/.test(name))).toEqual([]);
    });
});
