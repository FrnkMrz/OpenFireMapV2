import { initI18n, updatePageLanguage, setLang, getLang } from './i18n.js';
// Kartenzeichen im Stil der Hilfe (symbols/index.html, Stile in src/help.css). Der Hilfe-Link ([data-help-link]) folgt der Sprache über i18n.js.
import { getHydrantMarkerType, getMarkerSvg } from './marker-symbols.js';
import { buildOsmTags, formatOsmTags } from './osm-tag-helper.js';

const TAG_HELPER_TEXTS = {
    de: {
        title: 'OSM-Tag-Helfer',
        intro: 'Objekt wählen, bekannte Angaben ergänzen und fertige OpenStreetMap-Tags für iD, JOSM oder StreetComplete kopieren. Nur abgelesene Werte eintragen – fehlende Angaben einfach leer lassen.',
        type: 'Objektart',
        types: {
            pillar: 'Überflurhydrant (pillar)',
            underground: 'Unterflurhydrant (underground)',
            wall: 'Wandhydrant (wall)',
            pipe: 'Steigleitung (pipe)',
            suction_point: 'Saugstelle (suction_point)',
            water_tank: 'Löschwasserbehälter / Zisterne (water_tank)',
            fire_water_pond: 'Löschwasserteich (fire_water_pond)',
            defibrillator: 'Defibrillator / AED (defibrillator)',
            fire_station: 'Feuerwehrhaus (fire_station)'
        },
        diameter: 'Durchmesser DN (mm, optional)',
        diameterPh: 'z. B. 80, 100, 150',
        position: 'Lage (optional)',
        positions: { '': '— nicht angegeben —', lane: 'Fahrbahn (lane)', sidewalk: 'Gehweg (sidewalk)', parking_lot: 'Parkplatz (parking_lot)', green: 'Grünfläche (green)' },
        style: 'Bauform (optional)',
        styles: { '': '— Standard —', wsh: 'Wasserschieber / WSH (wsh)', dry_barrel: 'Fallmantelhydrant (dry_barrel)' },
        couplings: 'Kupplungen (optional)',
        couplingsPh: 'z. B. 2xB;1xA',
        volume: 'Volumen in m³ (optional)',
        volumePh: 'z. B. 100',
        tankLocation: 'Einbauart (optional)',
        tankLocations: { '': '— nicht angegeben —', underground: 'Unterirdisch (underground)', surface: 'Oberirdisch (surface)' },
        indoor: 'Standort innen/außen (optional)',
        indoors: { '': '— nicht angegeben —', no: 'Außen (indoor=no)', yes: 'Im Gebäude (indoor=yes)' },
        defibLocation: 'Standort-Hinweis (optional)',
        defibLocationPh: 'z. B. Am Eingang des Feuerwehrhauses',
        openingHours: 'Öffnungszeiten (optional)',
        openingHoursPh: 'z. B. 24/7',
        access: 'Zugänglichkeit (optional)',
        accesses: { '': '— nicht angegeben —', yes: 'Öffentlich (yes)', permissive: 'Geduldet (permissive)', private: 'Privat (private)', customers: 'Kunden (customers)' },
        ref: 'Nummer / Kennung (ref, optional)',
        refPh: 'z. B. H12',
        name: 'Name (optional)',
        namePh: 'z. B. Dorfweiher / FF Musterdorf',
        operator: 'Betreiber (optional)',
        operatorPh: 'z. B. Gemeinde Musterdorf',
        preview: 'Live-Vorschau & OSM-Tags',
        copy: 'Tags kopieren',
        copied: 'OSM-Tags in die Zwischenablage kopiert.',
        copyFailed: 'Kopieren fehlgeschlagen – bitte Text manuell markieren.',
        reset: 'Zurücksetzen',
        helpLink: 'Anleitung: In OpenStreetMap mitmachen'
    },
    en: {
        title: 'OSM Tag Helper',
        intro: 'Pick an object type, add known attributes, and copy validated OpenStreetMap tags for iD, JOSM, or StreetComplete. Only enter observed values — leave unknown fields blank.',
        type: 'Object type',
        types: {
            pillar: 'Pillar hydrant (pillar)',
            underground: 'Underground hydrant (underground)',
            wall: 'Wall hydrant (wall)',
            pipe: 'Dry riser / standpipe (pipe)',
            suction_point: 'Suction point (suction_point)',
            water_tank: 'Water tank / cistern (water_tank)',
            fire_water_pond: 'Fire water pond (fire_water_pond)',
            defibrillator: 'Defibrillator / AED (defibrillator)',
            fire_station: 'Fire station (fire_station)'
        },
        diameter: 'Diameter DN (mm, optional)',
        diameterPh: 'e.g. 80, 100, 150',
        position: 'Position (optional)',
        positions: { '': '— not specified —', lane: 'Road lane (lane)', sidewalk: 'Sidewalk (sidewalk)', parking_lot: 'Parking lot (parking_lot)', green: 'Green area (green)' },
        style: 'Style (optional)',
        styles: { '': '— default —', wsh: 'WSH style (wsh)', dry_barrel: 'Dry barrel (dry_barrel)' },
        couplings: 'Couplings (optional)',
        couplingsPh: 'e.g. 2xB;1xA',
        volume: 'Volume in m³ (optional)',
        volumePh: 'e.g. 100',
        tankLocation: 'Placement (optional)',
        tankLocations: { '': '— not specified —', underground: 'Underground (underground)', surface: 'Above ground (surface)' },
        indoor: 'Indoor / outdoor (optional)',
        indoors: { '': '— not specified —', no: 'Outdoor (indoor=no)', yes: 'Indoor (indoor=yes)' },
        defibLocation: 'Location hint (optional)',
        defibLocationPh: 'e.g. At fire station entrance',
        openingHours: 'Opening hours (optional)',
        openingHoursPh: 'e.g. 24/7',
        access: 'Access (optional)',
        accesses: { '': '— not specified —', yes: 'Public (yes)', permissive: 'Permissive (permissive)', private: 'Private (private)', customers: 'Customers (customers)' },
        ref: 'Reference / ID (ref, optional)',
        refPh: 'e.g. H12',
        name: 'Name (optional)',
        namePh: 'e.g. Village pond / Musterdorf Fire Station',
        operator: 'Operator (optional)',
        operatorPh: 'e.g. Municipality of Musterdorf',
        preview: 'Live preview & OSM tags',
        copy: 'Copy tags',
        copied: 'OSM tags copied to clipboard.',
        copyFailed: 'Copy failed — please select and copy the text manually.',
        reset: 'Reset',
        helpLink: 'Guide: Contributing to OpenStreetMap'
    }
};

function thEl(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
        if (k === 'class') node.className = v;
        else if (v != null) node.setAttribute(k, v);
    }
    node.append(...children.filter((c) => c != null));
    return node;
}

function makeSelect(id, options, selectedValue = '') {
    const sel = thEl('select', { id });
    for (const [val, label] of Object.entries(options)) {
        const opt = thEl('option', { value: val }, label);
        if (val === selectedValue) opt.selected = true;
        sel.appendChild(opt);
    }
    return sel;
}

function readTagHelperState() {
    const val = (id) => document.getElementById(id)?.value ?? '';
    return {
        objectType: val('th-type') || 'pillar',
        diameterMm: val('th-dn'),
        position: val('th-pos'),
        style: val('th-style'),
        couplings: val('th-couplings'),
        volumeM3: val('th-vol'),
        tankLocation: val('th-tank-loc'),
        indoor: val('th-indoor'),
        defibLocation: val('th-defib-loc'),
        openingHours: val('th-hours'),
        access: val('th-access'),
        ref: val('th-ref'),
        name: val('th-name'),
        operator: val('th-operator')
    };
}

function renderTagHelper(initialState = {}) {
    const root = document.getElementById('tag-helper-root');
    if (!root) return;

    const lang = getLang() === 'de' ? 'de' : 'en';
    const L = TAG_HELPER_TEXTS[lang];

    const state = {
        objectType: initialState.objectType || 'pillar',
        diameterMm: initialState.diameterMm || '',
        position: initialState.position || '',
        style: initialState.style || '',
        couplings: initialState.couplings || '',
        volumeM3: initialState.volumeM3 || '',
        tankLocation: initialState.tankLocation || '',
        indoor: initialState.indoor || '',
        defibLocation: initialState.defibLocation || '',
        openingHours: initialState.openingHours || '',
        access: initialState.access || '',
        ref: initialState.ref || '',
        name: initialState.name || '',
        operator: initialState.operator || ''
    };

    const head = thEl('div', { class: 'sym-head' }, thEl('h2', { id: 'tag-helper-title' }, L.title), thEl('p', {}, L.intro));

    const typeSel = makeSelect('th-type', L.types, state.objectType);
    const dnInput = thEl('input', { id: 'th-dn', type: 'text', inputmode: 'numeric', placeholder: L.diameterPh, value: state.diameterMm });
    const posSel = makeSelect('th-pos', L.positions, state.position);
    const styleSel = makeSelect('th-style', L.styles, state.style);
    const couplingsInput = thEl('input', { id: 'th-couplings', type: 'text', placeholder: L.couplingsPh, value: state.couplings });

    const volInput = thEl('input', { id: 'th-vol', type: 'text', inputmode: 'numeric', placeholder: L.volumePh, value: state.volumeM3 });
    const tankLocSel = makeSelect('th-tank-loc', L.tankLocations, state.tankLocation);

    const indoorSel = makeSelect('th-indoor', L.indoors, state.indoor);
    const defibLocInput = thEl('input', { id: 'th-defib-loc', type: 'text', placeholder: L.defibLocationPh, value: state.defibLocation });
    const hoursInput = thEl('input', { id: 'th-hours', type: 'text', placeholder: L.openingHoursPh, value: state.openingHours });

    const accessSel = makeSelect('th-access', L.accesses, state.access);
    const refInput = thEl('input', { id: 'th-ref', type: 'text', placeholder: L.refPh, value: state.ref });
    const nameInput = thEl('input', { id: 'th-name', type: 'text', placeholder: L.namePh, value: state.name });
    const operatorInput = thEl('input', { id: 'th-operator', type: 'text', placeholder: L.operatorPh, value: state.operator });

    const field = (id, label, input, group = 'all') =>
        thEl('div', { class: 'th-field', 'data-th-group': group }, thEl('label', { for: id }, label), input);

    const form = thEl(
        'div',
        { class: 'th-form' },
        field('th-type', L.type, typeSel, 'all'),
        field('th-dn', L.diameter, dnInput, 'hydrant'),
        field('th-pos', L.position, posSel, 'hydrant'),
        field('th-style', L.style, styleSel, 'hydrant-style'),
        field('th-couplings', L.couplings, couplingsInput, 'hydrant'),
        field('th-vol', L.volume, volInput, 'water_tank'),
        field('th-tank-loc', L.tankLocation, tankLocSel, 'water_tank'),
        field('th-indoor', L.indoor, indoorSel, 'defibrillator'),
        field('th-defib-loc', L.defibLocation, defibLocInput, 'defibrillator'),
        field('th-hours', L.openingHours, hoursInput, 'defibrillator'),
        field('th-access', L.access, accessSel, 'non-station'),
        field('th-ref', L.ref, refInput, 'all'),
        field('th-name', L.name, nameInput, 'all'),
        field('th-operator', L.operator, operatorInput, 'all')
    );

    const previewIcon = thEl('div', { class: 'sym-icon', 'aria-hidden': 'true' });
    const outputCode = thEl('code', { id: 'th-output-code' });
    const outputPre = thEl('pre', { class: 'th-code' }, outputCode);
    const warningsList = thEl('ul', { class: 'th-warnings', hidden: '' });
    const statusMsg = thEl('p', { class: 'th-status', role: 'status', 'aria-live': 'polite' });
    const copyBtn = thEl('button', { type: 'button', class: 'btn btn-primary btn-small', id: 'th-copy-btn' }, L.copy);
    const resetBtn = thEl('button', { type: 'button', class: 'btn btn-ghost btn-small', id: 'th-reset-btn' }, L.reset);
    const helpHref = lang === 'de' ? '/help/contribute/' : '/help/en/contribute/';
    const helpAnchor = thEl('a', { class: 'th-help-link', href: helpHref }, L.helpLink);

    const previewBox = thEl(
        'div',
        { class: 'th-preview' },
        thEl('div', { class: 'th-preview-head' }, previewIcon, thEl('h3', {}, L.preview)),
        outputPre,
        warningsList,
        thEl('div', { class: 'th-actions' }, copyBtn, resetBtn),
        statusMsg,
        helpAnchor
    );

    const sync = () => {
        const objType = typeSel.value;
        const isHydrant = objType === 'pillar' || objType === 'underground' || objType === 'wall' || objType === 'pipe';
        for (const node of form.querySelectorAll('[data-th-group]')) {
            const g = node.getAttribute('data-th-group');
            const visible =
                g === 'all' ||
                (g === 'hydrant' && isHydrant) ||
                (g === 'hydrant-style' && (objType === 'pillar' || objType === 'underground')) ||
                (g === 'water_tank' && objType === 'water_tank') ||
                (g === 'defibrillator' && objType === 'defibrillator') ||
                (g === 'non-station' && objType !== 'fire_station');
            node.hidden = !visible;
        }

        const built = buildOsmTags({
            objectType: objType,
            diameterMm: dnInput.value,
            position: posSel.value,
            style: styleSel.value,
            couplings: couplingsInput.value,
            volumeM3: volInput.value,
            tankLocation: tankLocSel.value,
            indoor: indoorSel.value,
            defibLocation: defibLocInput.value,
            openingHours: hoursInput.value,
            access: accessSel.value,
            ref: refInput.value,
            name: nameInput.value,
            operator: operatorInput.value,
            lang
        });

        const markerType = getHydrantMarkerType(built.markerType, built.tags);
        previewIcon.innerHTML = getMarkerSvg(markerType, 64, 2, built.tags);
        outputCode.textContent = formatOsmTags(built);

        if (built.warnings.length) {
            warningsList.hidden = false;
            warningsList.replaceChildren(...built.warnings.map((w) => thEl('li', {}, w)));
        } else {
            warningsList.hidden = true;
            warningsList.replaceChildren();
        }
    };

    for (const control of form.querySelectorAll('input, select')) {
        control.addEventListener('input', () => {
            statusMsg.textContent = '';
            sync();
        });
        control.addEventListener('change', () => {
            statusMsg.textContent = '';
            sync();
        });
    }

    copyBtn.addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText(outputCode.textContent || '');
            statusMsg.textContent = L.copied;
        } catch {
            statusMsg.textContent = L.copyFailed;
        }
    });

    resetBtn.addEventListener('click', () => {
        renderTagHelper({ objectType: typeSel.value });
    });

    root.replaceChildren(head, thEl('div', { class: 'th-layout' }, form, previewBox));
    sync();
}

const hydrantSymbols = [
    { type: 'underground', label: 'symbol_underground_hydrant', tags: { emergency: 'fire_hydrant', 'fire_hydrant:type': 'underground' }, lines: ['emergency=fire_hydrant', 'fire_hydrant:type=underground'] },
    { type: 'underground', label: 'wsh_hint', tags: { emergency: 'fire_hydrant', 'fire_hydrant:type': 'underground', 'fire_hydrant:style': 'wsh' }, lines: ['emergency=fire_hydrant', 'fire_hydrant:type=underground', 'fire_hydrant:style=wsh'] },
    { type: 'pillar', label: 'symbol_pillar_hydrant', tags: { emergency: 'fire_hydrant', 'fire_hydrant:type': 'pillar' }, lines: ['emergency=fire_hydrant', 'fire_hydrant:type=pillar'] },
    { type: 'pillar', label: 'symbol_dry_barrel_hydrant', tags: { emergency: 'fire_hydrant', 'fire_hydrant:type': 'pillar', 'pillar:type': 'dry_barrel' }, lines: ['emergency=fire_hydrant', 'fire_hydrant:type=pillar', 'pillar:type=dry_barrel'] },
    { type: 'wall', label: 'symbol_wall_hydrant', tags: { emergency: 'fire_hydrant', 'fire_hydrant:type': 'wall' }, lines: ['emergency=fire_hydrant', 'fire_hydrant:type=wall'] },
    { type: 'pipe', label: 'symbol_pipe_hydrant', tags: { emergency: 'fire_hydrant', 'fire_hydrant:type': 'pipe' }, lines: ['emergency=fire_hydrant', 'fire_hydrant:type=pipe'] }
];

const waterSymbols = [
    { type: 'water_tank', label: 'marker_water', tags: { emergency: 'water_tank' }, lines: ['emergency=water_tank'], note: 'symbols_tank_unknown_note' },
    { type: 'water_tank', label: 'marker_water', tags: { emergency: 'water_tank', man_made: 'storage_tank' }, lines: ['emergency=water_tank', 'man_made=storage_tank'] },
    { type: 'water_tank', label: 'marker_water', tags: { emergency: 'water_tank', natural: 'water', water: 'basin' }, lines: ['emergency=water_tank', 'natural=water', 'water=basin'] },
    { type: 'fire_water_pond', label: 'marker_water', tags: { emergency: 'fire_water_pond', natural: 'water', water: 'pond' }, lines: ['emergency=fire_water_pond', 'natural=water', 'water=pond'] },
    { type: 'pipe', label: 'marker_water', tags: { emergency: 'fire_hydrant', 'fire_hydrant:type': 'pipe', 'fire_hydrant:pressure': 'suction', water_source: 'groundwater' }, lines: ['emergency=fire_hydrant', 'fire_hydrant:type=pipe', 'fire_hydrant:pressure=suction', 'water_source=groundwater'], note: 'symbols_groundwater_note' },
    { type: 'suction_point', label: 'marker_water', tags: { emergency: 'suction_point' }, lines: ['emergency=suction_point'], note: 'symbols_suction_note' }
];

const otherSymbols = [
    { type: 'station', label: 'station', tags: { amenity: 'fire_station' }, lines: ['amenity=fire_station'] },
    { type: 'defibrillator', label: 'defib', tags: { emergency: 'defibrillator' }, lines: ['emergency=defibrillator'] }
];

function renderCards(containerId, cards) {
    const container = document.getElementById(containerId);
    container.innerHTML = cards.map(({ type, label, tags, lines, note }) => {
        const markerType = getHydrantMarkerType(type, tags);
        const icon = getMarkerSvg(markerType, 64, 2, tags);
        // Umbruch nur nach „:“ und „=“, nicht mitten im Wort
        const tagMarkup = lines.map((line) => `<code class="sym-tag">${line.replace(/([:=])/g, '$1<wbr>')}</code>`).join('');
        const noteMarkup = note ? `<p class="sym-note" data-i18n="${note}"></p>` : '';
        return `<article class="sym-card">
            <div class="sym-icon" aria-hidden="true">${icon}</div>
            <div class="sym-text">
                <h3 data-i18n="${label}"></h3>
                <div class="sym-tags" aria-label="OSM-Tags">${tagMarkup}</div>
                ${noteMarkup}
            </div>
        </article>`;
    }).join('');
}

document.addEventListener('DOMContentLoaded', async () => {
    await initI18n();
    updatePageLanguage();
    renderCards('hydrant-symbols', hydrantSymbols);
    renderCards('water-symbols', waterSymbols);
    renderCards('other-symbols', otherSymbols);
    renderTagHelper();
    updatePageLanguage();

    const languageSelect = document.getElementById('symbols-language');
    languageSelect.value = getLang();
    languageSelect.addEventListener('change', async (event) => {
        const preservedState = readTagHelperState();
        await setLang(event.target.value);
        renderTagHelper(preservedState);
        document.title = `${document.querySelector('[data-i18n="symbols_title"]').textContent} · OpenFireMap.org`;
    });

    document.title = `${document.querySelector('[data-i18n="symbols_title"]').textContent} · OpenFireMap.org`;
});
