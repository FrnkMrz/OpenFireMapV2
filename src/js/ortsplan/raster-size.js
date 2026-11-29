import { Config } from "../config.js";
import { CSS_PX_PER_MM } from "./style.js";

// Die Auflösung proportional begrenzen, damit Papiergröße und Maßstab erhalten bleiben.
export function rasterSize(widthMm, heightMm, dpi) {
  const k = Math.min(
    dpi / 96 * CSS_PX_PER_MM,
    Config.ortsplan.canvasMaxSidePx / Math.max(widthMm, heightMm),
    Math.sqrt(Config.exportCanvasMaxAreaPx / (widthMm * heightMm)),
  );
  return { k, width: Math.floor(widthMm * k), height: Math.floor(heightMm * k) };
}
