/**
 * ==========================================================================================
 * DATEI: water-filter-ui.js
 * ZWECK: UI-Anbindung des Wasserstellen-Filters (Art, „Ohne Durchmesser“-Audit, Mindest-DN)
 *        im Ebenen-Menü (`#layer-menu`) der Hauptkarte.
 * ==========================================================================================
 */

import { State } from './state.js';
import { getLang } from './i18n.js';
import { getElementLatLon } from './geometry.js';
import { announceStatus } from './ui.js';
import {
  DEFAULT_WATER_FILTER,
  countFilteredWaterSources,
  isWaterFilterActive,
  normalizeWaterFilter
} from './water-filter.js';

const LABELS = {
  de: {
    heading: 'Wasserstellen-Filter',
    reset: 'Zurücksetzen',
    kindLabel: 'Art',
    dnLabel: 'Durchmesser (DN)',
    kinds: {
      all: 'Alle Wasserstellen',
      pillar: 'Überflurhydranten',
      underground: 'Unterflurhydranten',
      water_open: 'Saugstellen / Teiche / Behälter'
    },
    diameters: {
      all: 'Alle Durchmesser',
      missing: 'Ohne Durchmesser (Audit)',
      '80': 'Mindestens DN 80',
      '100': 'Mindestens DN 100',
      '150': 'Mindestens DN 150'
    },
    announced: (m, t) => `Filter aktiv: ${m} von ${t} Wasserstellen im Ausschnitt.`,
    cleared: 'Wasserstellen-Filter zurückgesetzt.'
  },
  en: {
    heading: 'Water source filter',
    reset: 'Reset',
    kindLabel: 'Type',
    dnLabel: 'Diameter (DN)',
    kinds: {
      all: 'All water sources',
      pillar: 'Pillar hydrants',
      underground: 'Underground hydrants',
      water_open: 'Suction / ponds / tanks'
    },
    diameters: {
      all: 'All diameters',
      missing: 'Missing diameter (audit)',
      '80': 'At least DN 80',
      '100': 'At least DN 100',
      '150': 'At least DN 150'
    },
    announced: (m, t) => `Filter active: ${m} of ${t} water sources in view.`,
    cleared: 'Water source filter cleared.'
  }
};

const txt = () => (getLang() === 'de' ? LABELS.de : LABELS.en);

let rerenderCallback = null;
let listenersBound = false;

function buildViewportPredicate() {
  const bounds = State.map?.getBounds?.();
  if (!bounds || typeof bounds.contains !== 'function') return undefined;
  return (el) => {
    const pos = getElementLatLon(el);
    return pos ? bounds.contains([pos.lat, pos.lon]) : false;
  };
}

function applyLabels() {
  const L = txt();
  const heading = document.getElementById('water-filter-heading');
  const resetBtn = document.getElementById('water-filter-reset');
  const kindLabel = document.getElementById('water-filter-kind-label');
  const dnLabel = document.getElementById('water-filter-dn-label');
  const kindSel = document.getElementById('water-filter-kind');
  const dnSel = document.getElementById('water-filter-diameter');

  if (heading) heading.textContent = L.heading;
  if (resetBtn) resetBtn.textContent = L.reset;
  if (kindLabel) kindLabel.textContent = L.kindLabel;
  if (dnLabel) dnLabel.textContent = L.dnLabel;

  if (kindSel) {
    for (const opt of kindSel.options) {
      if (L.kinds[opt.value]) opt.textContent = L.kinds[opt.value];
    }
  }
  if (dnSel) {
    for (const opt of dnSel.options) {
      if (L.diameters[opt.value]) opt.textContent = L.diameters[opt.value];
    }
  }
}

/** Aktualisiert Zähler und Zurücksetzen-Button im Ebenen-Menü (aufgerufen aus renderMarkers & bei Filterwechsel). */
export function updateWaterFilterCount(elements = State.cachedPoiElements) {
  const countEl = document.getElementById('water-filter-count');
  const resetBtn = document.getElementById('water-filter-reset');
  const active = isWaterFilterActive(State.waterFilter);

  if (resetBtn) resetBtn.hidden = !active;
  if (!countEl) return;

  if (!active) {
    countEl.hidden = true;
    countEl.textContent = '';
    return;
  }

  const { matching, total } = countFilteredWaterSources(elements || [], State.waterFilter, {
    inBounds: buildViewportPredicate()
  });
  countEl.hidden = false;
  countEl.textContent = `${matching} / ${total}`;
}

/** Setzt den Filter programmatisch (auch für Tests & künftige Tool-Aufrufe) und rendert die Karte neu. */
export function setWaterFilter(nextFilter, { announce = true } = {}) {
  const normalized = normalizeWaterFilter(nextFilter);
  State.waterFilter = normalized;

  const kindSel = document.getElementById('water-filter-kind');
  const dnSel = document.getElementById('water-filter-diameter');
  if (kindSel) kindSel.value = normalized.kind;
  if (dnSel) dnSel.value = normalized.diameter;

  if (typeof rerenderCallback === 'function') {
    rerenderCallback();
  }
  updateWaterFilterCount(State.cachedPoiElements);

  if (announce) {
    const L = txt();
    if (isWaterFilterActive(normalized)) {
      const { matching, total } = countFilteredWaterSources(State.cachedPoiElements || [], normalized, {
        inBounds: buildViewportPredicate()
      });
      announceStatus(L.announced(matching, total));
    } else {
      announceStatus(L.cleared);
    }
  }
}

/** Initialisiert die Filter-Steuerung im `#layer-menu`. */
export function initWaterFilterUi({ onFilterChange } = {}) {
  rerenderCallback = typeof onFilterChange === 'function' ? onFilterChange : null;
  if (!State.waterFilter) State.waterFilter = { ...DEFAULT_WATER_FILTER };

  const kindSel = document.getElementById('water-filter-kind');
  const dnSel = document.getElementById('water-filter-diameter');
  const resetBtn = document.getElementById('water-filter-reset');
  if (!kindSel || !dnSel) return;

  applyLabels();
  kindSel.value = State.waterFilter.kind;
  dnSel.value = State.waterFilter.diameter;
  updateWaterFilterCount(State.cachedPoiElements);

  if (!listenersBound) {
    listenersBound = true;
    const onChange = () => {
      setWaterFilter({ kind: kindSel.value, diameter: dnSel.value });
    };
    kindSel.addEventListener('change', onChange);
    dnSel.addEventListener('change', onChange);

    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        setWaterFilter({ ...DEFAULT_WATER_FILTER });
      });
    }

    window.addEventListener('ofm:langchange', () => {
      applyLabels();
      updateWaterFilterCount(State.cachedPoiElements);
    });

    State.map?.on?.('moveend', () => {
      if (isWaterFilterActive(State.waterFilter)) {
        updateWaterFilterCount(State.cachedPoiElements);
      }
    });
  }
}
