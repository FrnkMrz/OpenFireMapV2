import { Config } from './config.js';
import { t } from './i18n.js';

// MapLibre liefert bereits ein natives details/summary mit allen aktuellen Quellen.
// Die vollständigen Links bleiben darin erhalten, auch wenn der Hinweis eingeklappt ist.
export function initMapCredits(gl) {
    const box = document.querySelector('#map details.maplibregl-ctrl-attrib');
    const button = box?.querySelector('summary');
    const content = box?.querySelector('.maplibregl-ctrl-attrib-inner');
    if (!button || !content) return;

    const phone = matchMedia('(max-width: 640px), (pointer: coarse) and (max-height: 540px)');
    let timer;
    let collapsed = false;

    function label() {
        button.title = t('map_credits');
        button.setAttribute('aria-label', button.title);
    }

    function showSources() {
        clearTimeout(timer);
        collapsed = false;
        box.open = true;
        box.classList.toggle('ofm-phone-credits', phone.matches);
        if (!phone.matches || !content.textContent.trim()) return;
        timer = setTimeout(() => {
            if (box.contains(document.activeElement)) return;
            collapsed = true;
            box.open = false;
        }, Config.mapCreditsMs);
    }

    // Nach bewusstem Öffnen oder beim Lesen mit der Tastatur nicht automatisch schließen.
    function stopTimer() { clearTimeout(timer); }
    button.addEventListener('click', () => {
        stopTimer();
        collapsed = box.open; // Die native Umschaltung erfolgt erst nach dem Klick.
    });
    box.addEventListener('focusin', stopTimer);
    box.addEventListener('pointerdown', stopTimer);

    // MapLibre setzt bei jeder Größenänderung open, auch beim Einfahren der Safari-Leiste.
    function resize() {
        if (collapsed && phone.matches) box.open = false;
    }
    gl.on('resize', resize);
    phone.addEventListener('change', showSources);
    window.addEventListener('ofm:langchange', label);
    const changes = new MutationObserver(showSources);
    changes.observe(content, { childList: true });
    const spacing = new ResizeObserver(() => {
        // Auch den Sicherheitsabstand zum Home-Indikator für die Kartenknöpfe freihalten.
        const height = box.offsetHeight + parseFloat(getComputedStyle(box).marginBottom);
        document.documentElement.style.setProperty('--map-credit-height', height + 'px');
    });
    spacing.observe(box);
    label();
    showSources();
    gl.once('remove', () => {
        stopTimer();
        changes.disconnect();
        spacing.disconnect();
        document.documentElement.style.removeProperty('--map-credit-height');
        phone.removeEventListener('change', showSources);
        window.removeEventListener('ofm:langchange', label);
    });
}
