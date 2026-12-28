// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { createExpression, featureFilter, validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { buildFireStyle } from '../src/js/basemap-style.js';
import { buildStyle } from '../src/js/ortsplan/style.js';

const pmtilesUrl = 'https://example.org/de.pmtiles';
const fire = buildFireStyle({ pmtilesUrl, glyphsUrl: 'https://example.org/{fontstack}/{range}.pbf' });
const firePlan = buildStyle({ pmtilesUrl, scale: 5000, mapStyle: 'ofm' });
const plan = buildStyle({ pmtilesUrl, scale: 5000, mapStyle: 'plan' });
// Protomaps, Ebene roads (u. a. Nürnberg 14/8696/5595).
const residential = { kind: 'minor_road', kind_detail: 'residential' };
const living = { kind: 'other', kind_detail: 'living_street' };

// Dieselben Ebenen bedeuten dieselben Breiten, Farben und Zoomgrenzen, ohne zusätzliche Wegsignatur.
function matches(style, properties) {
    const feature = { type: 'LineString', properties };
    return style.layers.filter(l => l['source-layer'] === 'roads' &&
        featureFilter(l.filter, l.id).filter({ zoom: 17 }, feature)).map(l => l.id);
}

it.each([
    ['road', {}], ['bridge', { is_bridge: true }], ['tunnel', { is_tunnel: true }],
])('zeichnet living_street wie residential (%s)', (pass, flags) => {
    const props = { name: 'Birkenweg', oneway: 'yes', access: 'private', ...flags };
    for (const style of [fire, firePlan, plan]) {
        const expected = matches(style, { ...residential, ...props });
        if (style !== plan || pass !== 'tunnel') expect(expected).toContain(`${pass}-fill-minor`);
        for (const kind of ['other', 'minor_road', 'path']) {
            expect(matches(style, { ...living, kind, ...props })).toEqual(expected);
        }
    }
});

it('behält Wege, Fußgängerzonen und Zufahrten in ihren bisherigen Klassen', () => {
    expect(matches(fire, { kind: 'other', kind_detail: 'road' })).toEqual(['paths']);
    expect(matches(fire, { kind: 'path', kind_detail: 'pedestrian' })).toEqual(['paths']);
    for (const detail of ['pedestrian', 'service']) {
        expect(matches(fire, { kind: 'minor_road', kind_detail: detail }))
            .toEqual([`road-casing-${detail}`, `road-fill-${detail}`]);
    }
});

it('beschriftet living_street im Ortsplan in derselben Größe wie residential', () => {
    expect(validateStyleMin(plan).map(e => e.message)).toEqual([]);
    const labels = plan.layers.find(l => l.id === 'road-labels');
    const size = createExpression(labels.layout['text-size'], 'road-labels.layout.text-size').value;
    const fontSize = properties => size.evaluate({ zoom: 17 }, { type: 'LineString', properties });
    expect(fontSize(living)).toBe(fontSize(residential));
});
