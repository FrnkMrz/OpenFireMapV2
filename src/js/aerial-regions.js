// Vereinfacht aus geoBoundaries gbOpen. Herkunft und Lizenzen je Gebiet in docs/DATENQUELLEN.md.
// Die Kartenmitte bestimmt den Anbieter. Auch Inseln und ausgesparte Enklaven berücksichtigen.
import regions from './coverage/aerial.json';
import { isPointInPolygon } from './geometry.js';

export function aerialProvider({ lat, lng }) {
    for (const [region, polygons] of Object.entries(regions)) {
        for (const [outer, ...holes] of polygons) {
            if (isPointInPolygon(lat, lng, outer) && !holes.some(h => isPointInPolygon(lat, lng, h))) {
                // Die LGB liefert Berlin und Brandenburg in einer gemeinsamen Ebene.
                return region === 'BE' ? 'BB' : region;
            }
        }
    }
    return null;
}
