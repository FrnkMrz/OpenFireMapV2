/**
 * Beobachtet wiederholte Fehler verschiedener Kacheln eines Kartenhintergrunds.
 * Ein einzelner fehlgeschlagener Request reicht absichtlich nicht für einen Alarm.
 */
export const DEFAULT_BASEMAP_TILE_ERROR_CONFIG = Object.freeze({
    threshold: 3,
    windowMs: 15_000,
});

export function monitorTileErrors(layer, { threshold, windowMs, isActive, onUnavailable }) {
    if (typeof layer?.on !== 'function' || typeof layer?.off !== 'function') return () => {};

    const failedTiles = new Map();
    let notified = false;

    const onTileError = (event) => {
        if (notified || !isActive()) return;

        const coords = event?.coords;
        if (!coords || !Number.isFinite(coords.z) || !Number.isFinite(coords.x) || !Number.isFinite(coords.y)) return;

        const now = Date.now();
        for (const [key, timestamp] of failedTiles) {
            if (now - timestamp > windowMs) failedTiles.delete(key);
        }
        failedTiles.set(`${coords.z}/${coords.x}/${coords.y}`, now);

        if (failedTiles.size >= threshold) {
            notified = true;
            onUnavailable();
        }
    };

    layer.on('tileerror', onTileError);
    return () => {
        layer.off('tileerror', onTileError);
        failedTiles.clear();
    };
}

/**
 * MapLibre-Variante: beobachtet wiederholte Kachel-Fehler auf einer oder mehreren Basemap-Sources.
 */
export function monitorMapLibreTileErrors(glMap, { threshold, windowMs, isActive, onUnavailable, sourceIds }) {
    if (typeof glMap?.on !== 'function' || typeof glMap?.off !== 'function') return () => {};

    const allowedSources = Array.isArray(sourceIds) && sourceIds.length ? new Set(sourceIds) : null;
    const failedTiles = new Map();
    let notified = false;
    let fallbackSeq = 0;

    const onError = (event) => {
        if (notified || !isActive()) return;
        if (allowedSources && event?.sourceId && !allowedSources.has(event.sourceId)) return;

        // Kachel-Identifikation: bevorzugt kanonische Tile-ID oder URL, sonst fortlaufender Schlüssel pro Fehlerereignis
        const tileId = event?.tile?.tileID?.canonical;
        const key = tileId
            ? `${tileId.z}/${tileId.x}/${tileId.y}`
            : event?.error?.url || (event?.tile?.uid != null ? `uid:${event.tile.uid}` : event?.error?.message ? `err:${++fallbackSeq}` : null);
        if (!key) return;

        const now = Date.now();
        for (const [k, timestamp] of failedTiles) {
            if (now - timestamp > windowMs) failedTiles.delete(k);
        }
        failedTiles.set(String(key), now);

        if (failedTiles.size >= threshold) {
            notified = true;
            onUnavailable();
        }
    };

    glMap.on('error', onError);
    return () => {
        glMap.off('error', onError);
        failedTiles.clear();
    };
}
