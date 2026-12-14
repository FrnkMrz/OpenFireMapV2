# OpenFireMapV2 – Project presentation

OpenFireMap is a worldwide, interactive map for fire-service-related OpenStreetMap data. It is intended for OSM contributors, fire departments, mapping enthusiasts and anyone who wants to inspect fire stations, hydrants, water supply points or AEDs.

Live map: **[https://openfiremap.org](https://openfiremap.org)**  
Source code: **[github.com/FrnkMrz/OpenFireMapV2](https://github.com/FrnkMrz/OpenFireMapV2)**

## From a hydrant map to a modern web map

The first hydrant map was created in September 2010. The project was shaped by OSM contributors, a mapping party in Zurich and discussions at the Nuremberg OSM meetup. Since January 2012, `OpenFireMap.org` has pointed to the continued map. OpenFireMap was presented in the context of digital fire-service maps around the FOSSGIS conference in 2017.

In 2025/2026, OpenFireMapV2 rebuilt the application on a modern client-side architecture. In 2026, a pre-built PMTiles and Cloudflare R2 pipeline was added.

## The challenge of large Overpass queries

Overpass makes targeted OSM queries available worldwide. Large areas and many concurrent requests can, however, create waiting times or additional load on public Overpass infrastructure. For a well-defined region with recurring requests, pre-built data can be served more efficiently.

## The technical approach

For Germany, Austria, Switzerland, Luxembourg and Liechtenstein (DACHLiLu), relevant OSM objects are prepared as PMTiles vector tiles. An optimized MaxZoom 14 build currently keeps the archive at about **182.4 MiB (191,243,978 bytes)**. After the tiles are drawn, the app asks Overpass for objects created or changed since the tiles' OSM data timestamp and merges them by OSM id. Cloudflare R2 serves it, while the browser uses HTTP Range Requests to fetch only the byte ranges needed for visible tiles.

Since v0.9.0 the same applies to 40 more European countries (excluding Russia, Ukraine, Belarus and Turkey): each country has its own PMTiles file, rebuilt weekly (about 634 MB in total, roughly 1.0 million objects), a manifest lists the published countries, and at country borders the map opens several files at once. This pipeline is an acceleration layer, not a geographic expansion. OpenFireMap was worldwide from the beginning. Outside these regions, and whenever pipeline data is missing or unavailable (for DACHLiLu also when its coverage is stale), the application falls back to Overpass. A country file whose OSM data timestamp is older than 10 days is still served, but the Overpass live delta is skipped for it.

```text
Browser → PMTiles / Cloudflare R2 → Overpass fallback
```

Metadata-based cache busting and stale-coverage detection keep an old PMTiles version from being treated as current indefinitely.

The R2 publication flow uploads PMTiles first, GeoJSON with a shorter cache lifetime, and `metadata.json` last with no-cache headers. The public build is then verified using its `generated_at` value and the PMTiles size reported by `Content-Range`; an optional cache purge runs only after successful verification. The MaxZoom 14 archive remains below Cloudflare's 512 MiB free-cache limit.

## Current facts and features

- version **v26.12.1** (calendar-based `YY.M.MICRO` scheme: year.month.release)
- native **MapLibre GL JS** main map with optional 3D terrain, 3D buildings, custom fire-service basemap (day/night with hillshading) and localized CARTO vector basemaps
- approximately **1.2 million** fire-service-related objects in the DACHLiLu pipeline, plus roughly **1.0 million** in 40 European country files (about 634 MB)
- PMTiles archive of approximately **182.4 MiB** (**191,243,978 bytes**)
- Cloudflare R2 as the primary public pipeline source
- automated unit and end-to-end tests for the web app, plus separate tests for the pipeline builder
- PNG, PDF, GPX and CSV exports
- a standalone town-plan tool for printable PDF and PNG plans in supported areas of Germany, designed for desktop and tablet browsers
- optional ZIP export of transparent fire-service raster tiles where pilot coverage is published
- more than 30 languages
- accessibility against WCAG 2.2 (A/AA): keyboard operation, labelled controls for screen readers, checked contrast
- public pipeline status page at `/status/`
- IndexedDB caching and responsive desktop/mobile use

## Value for OSM and fire departments

OSM contributors get a practical view that can make missing or inconsistent entries easier to spot. Fire departments and interested organizations can inspect open data in a responsive map and export areas for further work.

OpenFireMap is not an official dispatch or operational map. OSM data can be incomplete or outdated and should be checked against trusted local sources before operational use.

The town-plan tool is not an official fire-service plan and does not replace required operational documents. It uses pre-built OpenStreetMap data, and its coverage and availability may be limited.

## Data and licensing

The map data comes from [OpenStreetMap](https://www.openstreetmap.org/) and is available under the [ODbL](https://www.openstreetmap.org/copyright). OpenFireMapV2 software is released under the [MIT license](../LICENSE). Pipeline builds use regional [Geofabrik extracts](https://download.geofabrik.de/); search and live queries use Nominatim and Overpass under their respective usage policies.

Feedback, corrections and code contributions are welcome in the [GitHub repository](https://github.com/FrnkMrz/OpenFireMapV2). Data errors should be corrected directly in OpenStreetMap.
