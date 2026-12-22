---
title: Plan a hose relay
description: Plan long-distance water supply with elevation profiles, pump placements, obstacle warnings, water source comparison, and A4 PNG/PDF export.
eyebrow: Hose relay
lead: The hose relay calculator plans long-distance fire water supply directly on the map – with elevation profiles, pump locations, obstacle warnings, and a ready-to-print A4 data sheet.
order: 6.5
languages: de, en
---

## What the hose relay calculator is for {#wofuer}

For incidents away from the hydrant network, on remote farms, or in forests, firefighting water often has to be pumped over several hundred metres and uphill. The hose relay calculator supports **pre-planning, training, and briefings**:

- **Fire-service routing:** prefers farm tracks, forest roads, and paths over busy main roads, or drivable roads for hose-layer vehicles.
- **Elevation profile every 20 m:** accounts for climbs, descents, and crests using Terrarium elevation tiles.
- **Pump placements (P1 … Pn):** calculates source and booster pumps using German fire-service hydraulic guidelines (FwDV) for single-B and optional double-B lines.
- **Obstacle detection:** avoids motorways and railway level crossings and warns clearly whenever an obstacle cannot be bypassed.
- **Edit mode, freehand drawing & 3D terrain (`/relay/`):** draggable waypoints, per-leg cross-country segments, booster pumps draggable within their valid hydraulic corridor, *Draw manually* mode (with *Snap to roads*), and toggleable 3D terrain.
- **Share & print:** generates a ready-to-share A4 data sheet as PNG or PDF with one click.

## Starting directly on the main map {#hauptkarte}

:::figure relay-panel frame=browser
Hose relay panel directly on the main map showing the calculated route, pump markers (P1, P2, Z), elevation profile, and export buttons.
:::

You can launch the calculator straight from any water source on the main map:

:::steps
1. Click a hydrant, suction point, water tank, or fire water pond on the main map.
2. In the popup, click **Hose relay from here**. The selected water source is filled in as start (**P1**).
3. Click the incident location on the map to set the target (**Z**), or type an address or coordinates.
4. Choose flow rate (400–1200 l/min), hose setup (single-B or double-B), route profile, and pump outlet pressure (8 or 10 bar), then click **Calculate**.
:::

Both **P1** and **Z** can be dragged directly on the map to adjust the layout; the calculator immediately recomputes distance, elevation, and pumps. Clicking any pump in the list pans the map straight to its location.

**Start directly from an incident site (Z) or a water body (context menu):** **Right-clicking** (desktop, without dragging) or **long-pressing** (mobile/tablet) anywhere on the main map opens a context menu with two direct entry points:

- **Incident site (Z): compare water sources:** sets the clicked spot as target **Z** and immediately compares the nearest loaded hydrants and suction points around it. Clicking a comparison row – or clicking a water body on the map – sets **P1** and calculates the route.
- **Water source (P1) from here / Start from water body (P1):** starts from any point on the map as a custom suction point – ideal for streams, rivers, ponds, or unmapped suction points. On the OpenFireMap vector basemap, water bodies (river, stream, pond, lake) are detected automatically and named accordingly.

You can also open the full-screen planner directly from the **Export & Tools** menu (desktop, section **Tools**) or the **main menu** (mobile) via **Plan hose relay**.

## Obstacles and warnings {#hindernisse}

:::figure relay-obstacle frame=browser
Detected obstacle along the hose line: red exclamation marker right at the crossing and a highlighted warning inside the panel.
:::

In practice, a hose line cannot simply cross railway tracks or motorways. Two safeguards work together:

1. **Automatic avoidance during routing:** motorways and trunk roads are blocked in both road profiles. Railway level crossings carry a high penalty so the router automatically chooses a nearby **underpass or bridge** if one exists. The *hose-layer vehicle* profile also avoids bollards and narrow barriers.
2. **Visible warnings on map, panel, and export:** if an obstacle cannot be bypassed, the calculator marks the exact spot with a **`!` marker** on the map, lists the warning with its distance in the panel (click to pan there), and prints it on the A4 export:

| Severity | Obstacle | Guidance |
|---|---|---|
| **Critical (red)** | Railway level crossing | Tracks cannot normally be crossed without a rail closure – check for an underpass/bridge or another water source |
| **Critical (red)** | Motorway / trunk road | Cannot be crossed with a hose line |
| **Critical (red)** | Ford / water crossing | Verify hose routing and access on site |
| **Warning (amber)** | Primary / secondary road | Plan hose ramps and traffic protection |
| **Warning (amber)** | Gate / bollard / barrier *(vehicle mode)* | Verify vehicle access for the hose layer |

:::note Note on straight-line & manual-draw modes
In **Straight line (cross-country)** and **Draw manually (waypoints)** modes, no BRouter road routing takes place. When a vector basemap is active, the calculator still checks drawn segments for visible railway and motorway crossings (bridges as amber warnings, at-grade tracks in red) – always inspect the path directly on the map and on site.
:::

## Comparing water sources around the target {#vergleich}

:::figure relay-compare frame=browser
Comparison of nearby water sources around the target showing pump count, hose distance, elevation change, and nominal diameter (DN).
:::

When several hydrants or suction points could serve an incident, click **Compare water sources** in the panel:

- The calculator runs the full hose-line calculation (routing, elevation profile, and pumps) for the nearest loaded water sources around the target.
- Results are sorted objectively by **verified obstacle-free routes first**, then **pump count**, **hose length**, and **total ascent**.
- Missing OpenStreetMap attributes such as diameter (`DN`) or flow rate are shown honestly as **unknown** and are never guessed.
- Clicking any row loads that water source directly onto the map with its pump positions.

## Sharing, printing, and full-screen mode (/relay/) {#export}

:::figure relay-full frame=browser
Standalone full-screen calculator at /relay/ with 3D terrain enabled (3D & 1.5×), authentic OpenFireMap water-source symbols, calculated route, waypoint controls, and export buttons.
:::

Right below the summary figures in the panel, three handoff options are available:

- **Share image / PNG:** generates a complete A4 data sheet as a PNG image including the active basemap, hose route, pump and obstacle markers, elevation chart, pump table, and hydraulic basis. On mobile devices it opens the native share sheet (e.g. WhatsApp); on desktop it downloads the file.
- **PDF (A4):** saves or prints the same data sheet as a ready-to-print PDF file (on `/relay/` also including clickable GPS links).
- **Open full screen (`/relay/`):** opens the standalone page **[openfiremap.org/relay](/relay/)** (interface in German) for large screens or pre-planning. Start, target, hydraulic settings, and the active basemap are passed locally via the URL fragment (`#…`) and are never sent to the server.

:::note Note on printing (300 dpi & bolder buildings)
For both PNG and PDF exports, the map is freshly redrawn at **300 dpi** – in 2D always framing the entire hose line regardless of your current screen zoom. On the **OpenFireMap basemap**, buildings are automatically rendered more opaque and with a bolder dark outline than on screen so they remain crisp and legible on paper.
:::

## 3D terrain, symbols, and waypoints on /relay/ {#vollbild}

The standalone planner at **[openfiremap.org/relay](/relay/)** provides extra tools for detailed pre-planning:

- **Authentic water-source symbols & one-click start:** From zoom 13 (dots; from 14 when tilted in 3D so the overview stays uncluttered) and 14.5 (symbols), hydrants (`U`, `O`, wall hydrant, standpipe) and fire water sources (suction point, tank, pond) appear with the familiar OpenFireMap symbols on **every** basemap (including satellite and regional maps). Hovering shows type and nominal diameter; clicking sets the source directly as start (**P1**).
- **Explicit edit mode (`✎ Leitung bearbeiten`):** Unlocks route editing intentionally so pumps and waypoints are not moved by accident while panning or zooming. In edit mode you can drag **P1**, **Z**, waypoints, and booster pumps and toggle cross-country legs; click **✓ Bearbeiten beenden** to lock the route again.
- **Draggable waypoints & cross-country legs:** In edit mode, **clicking directly on the red hose line** – or using **+ Stützpunkt setzen** – inserts a draggable waypoint (`1`, `2`, …) in the matching leg (e.g. to guide the line through a known railway underpass or bridge). **Drag** to adjust, **right-click** (or use **Stützpunkt entfernen** in its popup) to delete. Via **Ab hier querfeldein (Luftlinie)** in a waypoint's popup you can switch an individual leg to a dashed cross-country straight line (and back to roads via **✓ Querfeldein → zurück auf Wege**) while the rest of the route stays road-routed.
- **Draggable booster pumps (`P2`, `P3`, …):** In edit mode, a **green highlight** along the hose line shows the hydraulically valid corridor for each booster pump (e.g. to move a pump onto a driveway, junction, or paved area). Downstream pumps and pressures recalculate automatically.
- **Draw manually (waypoints) & Snap to roads:** Connects `P1 → 1 → 2 → … → Z` straight point-to-point – ideal for routes across meadows, steps, footbridges, or culverts without a mapped OSM path. Click **Auf Wege einrasten** afterwards to snap a freehand route back onto streets and tracks via all its waypoints. Elevation profile, pump placements, vector obstacle checks, and A4 export update automatically.
- **3D terrain & exaggeration toggle (`1× / 1.5× / 2×`):** Click the **3D** button in the top-right map controls to enable real 3D terrain (Terrarium elevation tiles); rotate and tilt with the right mouse button or two-finger drag. Directly below the 3D button, the factor toggle switches live between **`1×`** (true scale – ideal for Alpine/high-mountain terrain), **`1.5×`** (default – ideal for rolling hills and low mountain ranges), and **`2×`** (flat terrain / gentle slopes).

## Calculation basis and limits {#grenzen}

- **Hose specification:** 75 mm B-hose, 20 m per length plus 10 % reserve.
- **Friction loss:** calculated using FwDV reference values (`0.01875 × (Q / 100)²` bar per 100 m, e.g. approx. 1.2 bar / 100 m at 800 l/min).
- **Elevation head:** 0.1 bar per metre of elevation change (1 bar per 10 m climb or drop), evaluated every 20 m along the route.
- **Operating limits:** default 8 bar pump outlet pressure, minimum 1.5 bar pump inlet pressure, and minimum 5 bar delivery pressure at the target (with a warning above 10 bar, e.g. on steep descents).
- **Map and routing data:** paths and obstacles come from OpenStreetMap (BRouter). If a track, crossing, or hydrant is missing, you can add it to OpenStreetMap – see [Add hydrants](../contribute/).
- **If the routing service hangs:** if BRouter does not answer within 20 seconds, the calculator finds the path via a fallback service (OSRM), or uses a straight line as a last resort. Railway crossings and other obstacles are then **not checked**; a note in the result tells you so. In that case, calculate again later.

:::warn Reference values for planning and training
All results are calculated estimates based on FwDV reference values and OpenStreetMap data. During an incident, actual gauge pressure, hose condition, fittings, real water source yield, and on-site reconnaissance always take precedence.
:::
