// Rechenhilfen für den Export mit der Vektor-Grundkarte (rein, ohne Browser; Tests in test/basemap-export-plan.test.js).
//
// Der Export rechnet in Leaflet-Kacheln (256 px) bei Zoom z. MapLibre nutzt 512-px-Kacheln eine Stufe tiefer: dieselbe
// Weltpixel-Lage, also zeigt MapLibre bei Zoom z-1 genau den Maßstab des Exports. Ein Block wird in einer unsichtbaren
// MapLibre-Karte mit Rand (pad) gezeichnet und nur der innere Teil übernommen, damit Beschriftungen an den Nähten nicht
// abgeschnitten werden.

/** Längengrad der linken Kante von Kachel x (Bruchteile erlaubt) bei Zoom z (256-px-Kacheln). */
export function tileToLng(x, z) {
  return (x / 2 ** z) * 360 - 180;
}

/** Breitengrad der oberen Kante von Kachel y (Bruchteile erlaubt) bei Zoom z. */
export function tileToLat(y, z) {
  const n = Math.PI - (2 * Math.PI * y) / 2 ** z;
  return (180 / Math.PI) * Math.atan(Math.sinh(n));
}

/** Rechteck (Grad) eines Kachelbereichs, z. B. für die Frage, ob CARTO darunter nötig ist. */
export function tileRectToBounds({ startTileX, startTileY, width, height, zoom }) {
  return {
    west: tileToLng(startTileX, zoom),
    east: tileToLng(startTileX + width / 256, zoom),
    north: tileToLat(startTileY, zoom),
    south: tileToLat(startTileY + height / 256, zoom),
  };
}

// 2048 Geräte-Pixel je Block (statt 4096): Safari begrenzt den Canvas-Speicher strenger als Chrome; ein Block von 4096²
// lag genau an seiner Grenze je Canvas und kam zum Export-Bild und zur Bildschirmkarte noch hinzu.
export const MAX_BLOCK_DEVICE_PX = 2048;

/**
 * Teilt die Karte (logische Pixel) in Blöcke, die samt Rand in einen WebGL-Canvas passen.
 * @param {{width:number, height:number, pixelRatio:number, maxDevicePx?:number, pad?:number}} o
 * @returns {{pad:number, blocks:Array<{x:number, y:number, w:number, h:number}>}}
 */
export function planVectorBlocks({ width, height, pixelRatio, maxDevicePx = MAX_BLOCK_DEVICE_PX, pad = 128 }) {
  if (!(width > 0 && height > 0 && pixelRatio > 0)) return { pad, blocks: [] };
  const core = Math.floor(maxDevicePx / pixelRatio) - 2 * pad;
  if (core < 256) throw new Error("planVectorBlocks: Block zu klein");
  const cols = Math.ceil(width / core);
  const rows = Math.ceil(height / core);
  // gleichmäßig aufteilen (keine schmalen Restblöcke)
  const bw = Math.ceil(width / cols);
  const bh = Math.ceil(height / rows);
  const blocks = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * bw;
      const y = r * bh;
      blocks.push({ x, y, w: Math.min(bw, width - x), h: Math.min(bh, height - y) });
    }
  }
  return { pad, blocks };
}

/**
 * Mitte eines Blocks als Längen-/Breitengrad und MapLibre-Zoom.
 * @param {{startTileX:number, startTileY:number, zoom:number}} origin Ursprung der Karte (Leaflet-Kacheln, Zoom z)
 * @param {{x:number, y:number, w:number, h:number}} block logische Pixel relativ zur linken oberen Kartenecke
 */
export function blockCamera({ startTileX, startTileY, zoom }, block) {
  const cx = startTileX + (block.x + block.w / 2) / 256;
  const cy = startTileY + (block.y + block.h / 2) / 256;
  return { center: [tileToLng(cx, zoom), tileToLat(cy, zoom)], zoom: zoom - 1 };
}
