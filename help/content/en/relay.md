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
- **Pump placements (P1 … Pn):** calculates source and booster pumps using German fire-service hydraulic guidelines (FwDV) and automatically checks whether a **double-B line** saves pumps.
- **Obstacle detection:** avoids motorways and railway level crossings and warns clearly whenever an obstacle cannot be bypassed.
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

:::tip Tip: Double-B line
When a single-B line requires at least two pumps and laying two parallel B lines saves at least one booster pump, the panel automatically shows a hint with a one-click switch button.
:::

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

:::note Note on straight-line mode
In **Straight line (cross-country)** mode, no road routing takes place and railway lines, motorways, or waterways are not checked automatically. The panel displays a reminder – always inspect the straight-line path directly on the map.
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
Standalone full-screen calculator at /relay/ with basemap selector, elevation profile, pump table, and export controls.
:::

Right below the summary figures in the panel, three handoff options are available:

- **Share image / PNG:** generates a complete A4 data sheet as a PNG image including the active basemap, hose route, pump and obstacle markers, elevation chart, pump table, and hydraulic basis. On mobile devices it opens the native share sheet (e.g. WhatsApp); on desktop it downloads the file.
- **PDF (A4):** saves the same data sheet as a ready-to-print PDF file.
- **Open full screen (`/relay/`):** opens the standalone page **[openfiremap.org/relay](/relay/)** (interface in German) for large screens or pre-planning. Start, target, hydraulic settings, and the active basemap are passed locally via the URL fragment (`#…`) and are never sent to the server.

## Calculation basis and limits {#grenzen}

- **Hose specification:** 75 mm B-hose, 20 m per length plus 10 % reserve.
- **Friction loss:** calculated using FwDV reference values (`0.01875 × (Q / 100)²` bar per 100 m, e.g. approx. 1.2 bar / 100 m at 800 l/min).
- **Elevation head:** 0.1 bar per metre of elevation change (1 bar per 10 m climb or drop), evaluated every 20 m along the route.
- **Operating limits:** default 8 bar pump outlet pressure, minimum 1.5 bar pump inlet pressure, and minimum 5 bar delivery pressure at the target (with a warning above 10 bar, e.g. on steep descents).
- **Map and routing data:** paths and obstacles come from OpenStreetMap (BRouter). If a track, crossing, or hydrant is missing, you can add it to OpenStreetMap – see [Add hydrants](../contribute/).

:::warn Reference values for planning and training
All results are calculated estimates based on FwDV reference values and OpenStreetMap data. During an incident, actual gauge pressure, hose condition, fittings, real water source yield, and on-site reconnaissance always take precedence.
:::
