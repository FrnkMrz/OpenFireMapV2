// Schalter "Durchfahrtshöhen" und "Gewichtsgrenzen" im Ebenenmenü: getrennt, am Anfang an, die Wahl bleibt gespeichert.
// Gezeichnet werden sie aus der Wege-Datei (basemap-ways-style.js, limitLayers), also nur auf der eigenen Grundkarte.
import { Config } from "./config.js";
import { readLocalPreference, writeLocalPreference } from "./local-preferences.js";

const chosen = new Map(); // gilt auch bei gesperrtem Speicher bis zum Neuladen
const keyOf = (limit) => Config.basemapWays.limits[limit].storageKey;

export const limitIsOn = (limit) => chosen.get(limit) ?? readLocalPreference(keyOf(limit)) !== "0";

const buttons = () => Object.keys(Config.basemapWays.limits).map((limit) => [limit, document.getElementById(`btn-limit-${limit}`)]).filter(([, btn]) => btn);

/** Zustand der Schalter zeigen. available: Ist gerade eine eigene Grundkarte gewählt? Sonst sind sie wie "3D-Gebäude" gesperrt. */
export function syncLimitSwitches(available) {
  for (const [limit, btn] of buttons()) {
    const active = available && limitIsOn(limit);
    btn.setAttribute("aria-pressed", String(active));
    btn.classList.toggle("active", active);
    btn.disabled = !available;
    btn.classList.toggle("opacity-50", !available);
    btn.classList.toggle("cursor-not-allowed", !available);
  }
}

/** @param {() => void} onChange zieht die Karte nach (waysControl.syncLimits) */
export function initLimitSwitches(onChange) {
  const section = document.getElementById("limits-setting");
  if (section) section.hidden = !Config.basemapWays.enabled;
  for (const [limit, btn] of buttons()) {
    btn.addEventListener("click", () => {
      const on = !limitIsOn(limit);
      chosen.set(limit, on);
      writeLocalPreference(keyOf(limit), on ? "1" : "0");
      syncLimitSwitches(true);
      onChange();
    });
  }
}
