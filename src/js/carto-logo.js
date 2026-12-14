// CARTO-Logo auf der Karte (Leaflet-Steuerelement) und in gezeichneten Bildern (PNG/PDF-Export, Teilen-Karte,
// Schlauchleitung). Bedingung des CARTO Vector Grant: Wo eine CARTO-Vektorkarte zu sehen ist, steht auch das Logo.
import { Config } from "./config.js";

/**
 * Leaflet-Steuerelement unten rechts: Logo mit Link auf carto.com (Hauptkarte: map.js setCartoLogo, Overlay-Seite).
 * @returns {L.Control}
 */
export function createCartoLogoControl() {
  const L = window.L;
  const CartoLogo = L.Control.extend({
    options: { position: "bottomright" },
    onAdd() {
      const link = L.DomUtil.create("a", "carto-logo");
      link.href = Config.cartoLogo.href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.title = "CARTO";
      if (Config.cartoLogo.src) {
        const img = L.DomUtil.create("img", "", link);
        img.src = Config.cartoLogo.src;
        img.alt = "CARTO";
        img.width = Config.cartoLogo.width;
        img.height = Config.cartoLogo.height;
      } else {
        link.textContent = "CARTO";
      }
      L.DomEvent.disableClickPropagation(link);
      return link;
    },
  });
  return new CartoLogo();
}

/**
 * Lädt das CARTO-Logo (Config.cartoLogo.src, offizielle Datei von carto.com/brand) für Bilder (Export, Teilen-Karte). null, wenn es
 * fehlt oder nicht lädt: dann zeichnet drawCartoLogo den Schriftzug „CARTO“.
 */
export async function loadCartoLogoImage() {
  const src = Config.cartoLogo?.src;
  if (!src) return null;
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    return img.naturalWidth > 0 ? img : null;
  } catch (err) {
    console.warn("CARTO-Logo nicht geladen, nutze Schriftzug", err);
    return null;
  }
}

/**
 * Zeichnet das CARTO-Logo auf weißem Feld (wie auf der Karte, map.js setCartoLogo). Bedingung des CARTO Vector Grant,
 * darum bei jeder gezeichneten CARTO-Vektorkarte, auch im Export.
 * @param {CanvasRenderingContext2D} ctx
 * @param {HTMLImageElement|null} img
 * @param {{x:number, bottom:number, height:number, align:"left"|"right"}} o x = linke bzw. rechte Kante, bottom = Unterkante des Felds
 * @returns {{x:number, y:number, w:number, h:number}} Feld
 */
export function drawCartoLogo(ctx, img, { x, bottom, height, align }) {
  const pad = Math.round(height * 0.25);
  let w;
  ctx.save();
  if (img) {
    w = Math.round(height * (img.naturalWidth / img.naturalHeight));
  } else {
    ctx.font = `bold ${Math.round(height * 0.7)}px Arial, sans-serif`;
    w = Math.ceil(ctx.measureText("CARTO").width);
  }
  const boxW = w + 2 * pad;
  const boxH = height + 2 * pad;
  const boxX = align === "right" ? x - boxW : x;
  const boxY = bottom - boxH;
  ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
  ctx.fillRect(boxX, boxY, boxW, boxH);
  if (img) {
    ctx.drawImage(img, boxX + pad, boxY + pad, w, height);
  } else {
    ctx.fillStyle = "#162945";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("CARTO", boxX + pad, boxY + boxH / 2);
  }
  ctx.restore();
  return { x: boxX, y: boxY, w: boxW, h: boxH };
}
