// Nur für die interaktive OFM-Grundkarte. Der Export baut seinen unveränderten Stil separat auf.
import { Config } from './config.js';
import { expandRasterTiles, HILLSHADE_LAYER_ID } from './basemap-ofm.js';
import { WAYS_SRC, hasOwnEdge } from './basemap-ways-style.js';
import { t } from './i18n.js';

const ID = 'ofm-aerial';
const settings = Config.aerial;

// MapLibre erlaubt zoom nur in einem äußersten interpolate/step. Nur die Ausgabewerte ändern.
export function transformStops(value, transform) {
    if (!Array.isArray(value)) return transform(value);
    const start = value[0] === 'step' ? 2 : 4;
    return value.map((v, i) => i >= start && i % 2 === 0 ? transform(v) : v);
}

export function pathBorder(layer, night) {
    return {
        ...layer,
        id: ID + '-' + layer.id,
        paint: {
            'line-color': night ? '#10171c' : '#fffdf5',
            'line-width': transformStops(layer.paint['line-width'], w => w + 2 * settings.pathBorderPx),
            'line-opacity': 0.9,
        },
    };
}

function rasterSource(provider) {
    const { url, attr } = settings.providers[provider];
    const dop = Config.layers.bayern_dop;
    return {
        type: 'raster', tileSize: 256,
        tiles: provider === 'BY' ? expandRasterTiles(dop) : [url],
        maxzoom: provider === 'BY' ? dop.maxZoom : settings.maxZoom,
        attribution: attr + ', ' + t('aerial_colors'),
    };
}

export function createAerialControl(map, getLayerKey, notify) {
    const panel = document.getElementById('aerial-controls');
    if (!panel) return null;
    const toggle = panel.querySelector('#aerial-toggle');
    const slider = panel.querySelector('#aerial-level');
    const notices = document.querySelectorAll('[data-i18n="aerial_export"]');
    const gl = map.getNativeMap();
    let current = null;
    // Grenzdaten getrennt vom Startpaket laden. Bis dahin bleibt die normale Karte bedienbar.
    let aerialProvider;
    import('./aerial-regions.js').then(module => {
        aerialProvider = module.aerialProvider;
        sync();
    }).catch(() => display(null));

    const credits = document.querySelector('#map .maplibregl-ctrl-attrib summary');

    function display(provider) {
        panel.hidden = !provider;
        panel.querySelector('#aerial-provider').textContent = settings.providers[provider]?.name ?? '';
        panel.querySelector('#aerial-settings').hidden = !toggle.checked;
        notices.forEach(el => { el.hidden = !provider || !toggle.checked; });
    }

    function syncTerrain() {
        if (current?.ready && gl.getLayer(HILLSHADE_LAYER_ID)) {
            gl.setLayoutProperty(HILLSHADE_LAYER_ID, 'visibility', 'none');
        }
    }

    function updateLevel() {
        const value = Number(slider.value);
        slider.setAttribute('aria-valuetext', value + ' %');
        panel.querySelector('output').textContent = value + ' %';
        if (!current?.ready) return;
        for (const { id, property, original } of current.fills) {
            // Der überall vorhandene Boden liegt zusätzlich unter Wald, Wiesen und Gebäuden.
            const factor = (1 - value / 100) * (id === 'earth' ? 0.5 : 1);
            gl.setPaintProperty(id, property, transformStops(original ?? 1, n => n * factor));
        }
    }

    function detach() {
        display(null);
        const old = current;
        current = null;
        if (!old) return;
        if (credits) delete credits.dataset.source;
        clearTimeout(old.timeout);
        gl.off('error', old.error);
        gl.off('sourcedata', old.data);
        gl.off('idle', old.idle);
        gl.off('sourcedataloading', old.loading);
        if (!gl.getLayer(ID)) return;
        for (const { id, property, original } of old.fills) {
            gl.setPaintProperty(id, property, original ?? null);
        }
        for (const id of old.borders) gl.removeLayer(id);
        if (old.ready) {
            for (const id of ['terrain-hillshade', HILLSHADE_LAYER_ID]) {
                if (gl.getLayer(id)) gl.setLayoutProperty(id, 'visibility', 'visible');
            }
        }
        gl.removeLayer(ID);
        gl.removeSource(ID);
    }

    function addBorder(layer, session, night) {
        const border = pathBorder(layer, night);
        gl.addLayer(border, layer.id);
        session.borders.push(border.id);
    }

    function reveal(session, night) {
        session.ready = true;
        for (const layer of gl.getStyle().layers) {
            // Wege nach Zustand (basemap-ways.js) bekommen denselben hellen Rand wie die Wege der Grundkarte; asphaltierte
            // Feldwege, Brückenbelag und Tunnelwände haben wie die Straßen schon eine Kontur
            if (layer.source === WAYS_SRC && layer.type === 'line' && !hasOwnEdge(layer.id)) addBorder(layer, session, night);
            if (layer.source !== 'protomaps') continue;
            if (layer.type === 'fill' || layer.type === 'fill-extrusion') {
                const property = layer.type + '-opacity';
                session.fills.push({ id: layer.id, property, original: layer.paint?.[property] });
            }
            if (layer.type === 'line' && /^(bridge-|tunnel-)?(paths|tracks)$/.test(layer.id)) {
                addBorder(layer, session, night);
            }
        }
        if (gl.getLayer('terrain-hillshade')) gl.setLayoutProperty('terrain-hillshade', 'visibility', 'none');
        syncTerrain();
        updateLevel();
    }

    function attach(provider, night) {
        const session = { provider, ready: false, fills: [], borders: [] };
        current = session;
        // Bayerische Vermessungsverwaltung auch bei eingeklapptem Nachweis nennen.
        if (credits && provider === 'BY') credits.dataset.source = '© Bayerische Vermessungsverwaltung';
        function fail() {
            if (current !== session) return;
            toggle.checked = false;
            detach();
            display(provider);
            notify(t('aerial_error'), 6000, 'warning');
        }
        session.error = e => { if (e.sourceId === ID) fail(); };
        session.loading = e => {
            if (e.sourceId === ID && !session.timeout) session.timeout = setTimeout(fail, settings.timeoutMs);
        };
        // Bei schnellem Schwenken kann die letzte ausstehende Kachel abgebrochen werden.
        // Dann gibt es kein weiteres sourcedata mit isSourceLoaded, aber die Karte erreicht idle.
        session.idle = () => {
            if (current !== session || !session.loadedTile) return;
            clearTimeout(session.timeout);
            session.timeout = null;
            if (!session.ready) reveal(session, night);
        };
        session.data = e => {
            if (current !== session || e.sourceId !== ID || !e.tile) return;
            // HTTP 404 meldet MapLibre als sourcedata statt als error.
            if (e.tile.state === 'errored') return fail();
            if (e.tile.state === 'loaded') session.loadedTile = true;
            if (e.isSourceLoaded) session.idle();
        };
        gl.on('error', session.error);
        gl.on('sourcedataloading', session.loading);
        gl.on('sourcedata', session.data);
        gl.on('idle', session.idle);
        session.loading({ sourceId: ID });
        gl.addSource(ID, rasterSource(provider));
        // Über CARTO, unter allen OFM-Flächen, Linien und Beschriftungen.
        gl.addLayer({ id: ID, source: ID, type: 'raster', paint: night ? settings.night : settings.day }, 'earth');
    }

    function sync() {
        const conf = Config.layers[getLayerKey()];
        const provider = conf?.vector === true && map.isStyleReady() && gl.getLayer('earth')
            ? aerialProvider?.(map.getCenter()) : null;
        if (current && (!toggle.checked || current.provider !== provider || !gl.getLayer(ID))) detach();
        display(provider);
        if (provider && toggle.checked && !current) attach(provider, Boolean(conf.night));
    }

    toggle.addEventListener('change', sync);
    slider.addEventListener('input', updateLevel);
    window.addEventListener('ofm:langchange', () => {
        if (current) { detach(); sync(); }
    });
    toggle.checked = false;
    slider.value = slider.min;
    updateLevel();
    return { sync, detach, syncTerrain };
}
