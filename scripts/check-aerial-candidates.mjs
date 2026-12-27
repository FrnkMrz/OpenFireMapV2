// Manueller Einzeltest, keine automatischen Abrufe im Build oder in der Karte.
// Pro Aufruf nur ein Gebiet. Ohne --live werden lediglich die Test-URLs ausgegeben.
const sites = {
    HB: [53.076, 8.807, 'geodienste.bremen.de/wms_dop_lb', 'dop10_2025_HB'],
    BHV: [53.54, 8.58, 'geodienste.bremen.de/wms_dop_lb', 'dop10_2025_BHV'],
    HH: [53.55, 9.99, 'geodienste.hamburg.de/wms_dop_zeitreihe_unbelaubt', 'dop_zeitreihe_unbelaubt'],
    NI: [52.37, 9.74, 'opendata.lgln.niedersachsen.de/doorman/noauth/dop_wms', 'ni_dop20'],
    SL: [49.23, 7, 'geoportal.saarland.de/freewms/truedop', 'sl_dop20_rgb'],
    ST: [52.13, 11.63, 'www.geodatenportal.sachsen-anhalt.de/wss/service/ST_LVermGeo_DOP_WMS_OpenData/guest', 'lsa_lvermgeo_dop20_2'],
    SH: [54.32, 10.14, 'dienste.gdi-sh.de/WMS_SH_DOP20col_OpenGBD', 'sh_dop20_rgb'],
    LI: [47.14, 9.52, 'service.geo.llv.li/service/wms', 'li.abi.orthophoto2022'],
    HE: [50.11, 8.68, 'www.gds-srv.hessen.de/cgi-bin/lika-services/ogc-free-images.ows', 'he_dop20_rgb'],
    LU: [49.61, 6.13, 'wmts.geoportail.lu/opendata/wmts/ortho_latest/GLOBAL_WEBMERCATOR_4_V3'],
};

function tileUrl(code, z) {
    const [lat, lon, service, layer] = sites[code];
    const n = 2 ** z;
    const x = Math.floor((lon + 180) / 360 * n);
    const y = Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n);
    if (code === 'LU') return `https://${service}/${z}/${x}/${y}.jpeg`;
    const size = 2 * Math.PI * 6378137 / n;
    const bbox = [x - n / 2, n / 2 - y - 1, x + 1 - n / 2, n / 2 - y].map(v => v * size);
    const time = code === 'HH' ? '&TIME=2026' : '';
    return `https://${service}?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=${layer}${time}&STYLES=&SRS=EPSG:3857&BBOX=${bbox.join(',')}&WIDTH=256&HEIGHT=256&FORMAT=image/jpeg`;
}

const [, , code, mode] = process.argv;
if (!Object.hasOwn(sites, code) || (mode && mode !== '--live')) {
    console.error(`node scripts/check-aerial-candidates.mjs <${Object.keys(sites).join('|')}> [--live]`);
    process.exit(1);
}
for (const [zoom, origin] of [[17, 'https://openfiremap.org'], [19, 'http://localhost:5173']]) {
    const url = tileUrl(code, zoom);
    if (!mode) {
        console.log(origin, url);
        continue;
    }
    try {
        const response = await fetch(url, { headers: { Origin: origin }, signal: AbortSignal.timeout(15000) });
        const allow = response.headers.get('access-control-allow-origin');
        const image = new Uint8Array(await response.arrayBuffer());
        const jpeg = image[0] === 255 && image[1] === 216 && image[2] === 255;
        console.log(code, zoom, origin, response.status, jpeg ? 'JPEG' : 'kein JPEG', 'CORS', allow);
        if (!response.ok || !jpeg || !['*', origin].includes(allow)) process.exitCode = 1;
    } catch (error) {
        console.error(code, zoom, origin, error.message);
        process.exitCode = 1;
    }
}
