import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Config } from '../src/js/config.js';
import { stripDevOnlyCspSources } from '../scripts/strip-dev-csp.mjs';

// Prüft die Content Security Policy in index.html gegen die tatsächlich genutzten Dienste:
// Ein neuer Dienst ohne CSP-Eintrag würde im Browser still blockiert.
const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');

function readCsp(source) {
    const match = source.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"/i);
    if (!match) throw new Error('CSP-Meta-Tag fehlt');
    const directives = {};
    for (const part of match[1].split(';')) {
        const [name, ...values] = part.trim().split(/\s+/);
        if (name) directives[name] = values;
    }
    return directives;
}

// Vereinfachter CSP-Abgleich: exakter Host, Platzhalter "*.domain" und optionales Pfad-Präfix
function allowedBy(sources, url) {
    const { protocol, host, pathname } = new URL(url);
    return sources.some((src) => {
        const m = src.match(/^(https?:|wss?:)\/\/([^/]+)(\/.*)?$/);
        if (!m || m[1] !== protocol) return false;
        const hostOk = m[2].startsWith('*.') ? host.endsWith(m[2].slice(1)) : host === m[2];
        if (!hostOk) return false;
        if (m[3]) return pathname.startsWith(m[3]);
        return true;
    });
}

// Leaflet-Platzhalter ({s}, {z}, ...) durch Beispielwerte ersetzen
const sampleTileUrl = (template) => template.replace('{s}', 'a').replace(/\{[a-z]+\}/g, '1');

describe('Content Security Policy (index.html)', () => {
    const csp = readCsp(html);

    it('enthält keine Inline-Skripte (script-src ohne unsafe-inline)', () => {
        expect(csp['script-src']).toEqual(["'self'"]);
        const scriptTags = html.match(/<script\b[^>]*>/gi) || [];
        expect(scriptTags.length).toBeGreaterThan(0);
        for (const tag of scriptTags) expect(tag).toMatch(/\ssrc="/);
    });

    it('steht vor allen Skripten, damit sie auch für das erste Skript gilt', () => {
        expect(html.search(/http-equiv="Content-Security-Policy"/i)).toBeLessThan(html.search(/<script\b/i));
    });

    it('erlaubt alle Datendienste aus config.js in connect-src', () => {
        const urls = [...Config.overpassEndpoints, Config.nominatimUrl, Config.pipeline.url];
        for (const url of urls) expect(allowedBy(csp['connect-src'], url), url).toBe(true);
    });

    it('erlaubt alle Hintergrundkarten aus config.js in img-src', () => {
        for (const [key, layer] of Object.entries(Config.layers)) {
            if (layer.vector) continue; // Vektor-Ebenen laden über connect-src (Pipeline), nicht als Bild
            expect(allowedBy(csp['img-src'], sampleTileUrl(layer.url)), key).toBe(true);
        }
    });

    it('lässt den MapLibre-Worker der Vektor-Ebene zu (worker-src self)', () => {
        expect(csp['worker-src']).toContain("'self'");
    });
});

describe('Content Security Policy (relay/index.html)', () => {
    const relayHtml = readFileSync(resolve(__dirname, '../relay/index.html'), 'utf8');
    const relayCsp = readCsp(relayHtml);

    it('lädt keine Fremd-Skripte (script-src self, kein unpkg)', () => {
        expect(relayCsp['script-src']).toEqual(["'self'"]);
        expect(relayHtml).not.toContain('unpkg.com');
    });

    it('setzt noindex, nofollow (nur per Link)', () => {
        expect(relayHtml).toMatch(/<meta\s+name="robots"\s+content="noindex,\s*nofollow">/i);
    });

    it('erlaubt alle benötigten Relay-Dienste in connect-src und sperrt Objekte', () => {
        expect(relayCsp['base-uri']).toEqual(["'self'"]);
        expect(relayCsp['object-src']).toEqual(["'none'"]);
        expect(relayCsp['worker-src']).toContain("'self'");
        for (const url of [
            Config.pipeline.url,
            'https://brouter.de/brouter',
            'https://router.project-osrm.org/route/v1/foot/11,49;11,49',
            'https://photon.komoot.io/api/?q=test',
            'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/2177/1416.png'
        ]) {
            expect(allowedBy(relayCsp['connect-src'], url), url).toBe(true);
        }
    });
});

describe('Basis-URLs, Objekteinbettungen und Formulare', () => {
    it.each([
        'index.html', 'overlay/index.html', 'status/index.html', 'symbols/index.html',
        'ortsplan/index.html', 'ortsplan/blatt/index.html', 'relay/index.html', 'statistik/index.html',
        'impressum/index.html', 'datenschutz/index.html', 'help/layout.html',
    ])('%s beschränkt Basis-URLs, Objekte und Formularziele', (file) => {
        const csp = readCsp(readFileSync(resolve(__dirname, '..', file), 'utf8'));
        expect(csp['base-uri']).toEqual(["'self'"]);
        expect(csp['object-src']).toEqual(["'none'"]);
        expect(csp['form-action']).toEqual([file === 'ortsplan/blatt/index.html' ? "'self'" : "'none'"]);
    });
});

describe('stripDevOnlyCspSources (Produktions-Build)', () => {
    it('entfernt localhost-Quellen aus der CSP und lässt den Rest unverändert', () => {
        const built = stripDevOnlyCspSources(html);
        expect(html).toContain('http://localhost:*');
        expect(built).not.toContain('localhost');
        const before = readCsp(html);
        const after = readCsp(built);
        expect(after['connect-src']).toEqual(before['connect-src'].filter((s) => !s.includes('localhost')));
        expect(after['img-src']).toEqual(before['img-src']);
        expect(built.length).toBe(html.length - ' http://localhost:* ws://localhost:*'.length);
    });
});
