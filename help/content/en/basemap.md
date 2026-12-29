---
title: The OpenFireMap basemap
description: What the colours, lines and signs of our own basemap mean, in light and night mode, why they look the way they do and where their limits are.
eyebrow: Basemap
lead: In Germany, Austria, Switzerland, Liechtenstein and Luxembourg, the fire service objects sit on our own basemap. It is drawn for emergency use, calm in the background but clear about access, addresses and water.
order: 3.5
---

## At a glance {#ueberblick}

:::figure basemap-overview-day pair=basemap-overview-night labels=OpenFireMap,OpenFireMap_·_Night
Nuremberg at zoom level 14: roads by importance, railway lines, the river Pegnitz, hospitals and schools.
:::

The map comes in two versions: **OpenFireMap** (light) and **OpenFireMap · Night** (dark). Both show the same content in different colours. You choose them in the [Map layers](../layers/#hintergrund) menu. The [export](../export/) always draws the light style, because it prints better.

The map follows a few fixed rules:

- **Almost no red.** Red belongs to hydrants and fire stations. The only exception are [clearance heights and weight limits](#limits), in a darker red and with square instead of round shapes.
- **Roads wider than usual.** As on a town plan, roads have strong outlines and early labels, so access routes are quick to read.
- **Addresses early.** House numbers appear from zoom level 17, bold and easy to read.
- **Clear grade separation.** Bridges and underpasses are easy to spot, including footpaths and farm tracks.
- **Water by importance.** Rivers, streams and ditches are clearly distinguished.
- **Few distractions.** Shops, restaurants and the like are left out. Signs only mark places that matter in an emergency.

## Roads and paths {#strassen}

:::legend OpenFireMap | Night | Meaning
highway | **Motorway** and expressway
primary | **Federal and main road**
tertiary | **Regional, district and connecting road**
minor | **Residential and minor road**, traffic-calmed street
pedestrian | **Pedestrian zone**
service | **Access road**, yard and car park lane
restricted | **Restricted access** (for example private or residents only), dashed on top, from zoom level 16
sealed | **Track with a sealed surface** (asphalt, concrete, paving): like a service road, from zoom level 13
track1 | **Track grade 1**: solid, but with no information about a sealed surface, from zoom level 13
track2 | **Track grade 2**: mostly solid, for example gravel
track3 | **Track grade 3**: partly solid, partly soft, **or condition unknown**
track4 | **Track grade 4**: mostly soft
track5 | **Track grade 5**: soft, hardly any surfacing
firm | **Footpath or cycleway with a sealed surface**, pavement along a road, from zoom level 15
fine | **Cycleway with no surface recorded** or footpath with fine gravel, from zoom level 15
path | **Path**, or a way with no information on its surface, from zoom level 15
faint | **Barely visible path**, from zoom level 15
steps | **Steps**, from zoom level 15
oneway | **One-way street**, arrow in the direction of travel, from zoom level 17
rail | **Railway**
tram | **Tram**
:::

Farm and forest tracks are deliberately stronger than footpaths: in forest and wildland fires they are often the only access. **The thinner and more broken the line, the worse the way.** This also works without colour, for example in a black-and-white print.

:::warn No promise that a vehicle can pass
The grade only describes the ground as someone entered it in OpenStreetMap. It says nothing about width, load capacity, gates, weather or places to turn. If nobody has entered the condition, the map draws the track like grade 3. That is an assumption, not information.
:::

The condition is available in Germany, Austria, Switzerland, Liechtenstein and Luxembourg. Elsewhere, or when the data cannot be reached, the map draws all tracks alike (dashed brown) and all footpaths alike (thin dashes).

## Level crossings {#bahnuebergaenge}

:::figure basemap-level-day pair=basemap-level-night labels=OpenFireMap,OpenFireMap_·_Night
Zoom level 17 in Dortmund: half barriers with warning lights at the top right, full barriers at the bottom left.
:::

:::legend OpenFireMap | Night | Meaning
level-crossing | **Level crossing**, zoom levels 15 and 16, says nothing about barriers
crossing-none | **No barrier, or not known**
crossing-none-edge | The same in **Austria, Switzerland, Liechtenstein and Luxembourg**: cross with a red border
crossing-none-light | **With warning lights** (flashing or steady), no barrier or not known
crossing-half | **Half barriers**, closing only half the road
crossing-double-half | **Double half barriers**, from both sides, closing the whole road
crossing-full | **Full barriers**, closing the whole road
crossing-full-light | **Barrier with warning lights**, here full barriers
crossing-gate | **Gate**
crossing-yes | **Barrier**, type not recorded
:::

Level crossings appear from zoom level 15, the type of protection from 17. The St Andrew's cross looks the way it does in each country: with red ends in Germany, with a red border in Austria, Switzerland, Liechtenstein and Luxembourg. Barriers and lamps are drawn the same everywhere. **The St Andrew's cross on its own does not mean "definitely no barrier":** it also appears where nothing is recorded in OpenStreetMap. The lamp is only shown where warning lights are recorded; if it is missing, there may still be lights on site. Where the map data does not list double half barriers and gates separately, the symbol for a full barrier or for a barrier of unknown type is shown. Protection details are available for Germany, Austria, Switzerland, Liechtenstein and Luxembourg. Outside that area, or if they fail to load, every level crossing shows the St Andrew's cross on its own.

## Bridges and underpasses {#kreuzungen}

:::figure basemap-crossing-day pair=basemap-crossing-night labels=OpenFireMap,OpenFireMap_·_Night
Zoom level 19: a footpath passes under the main road. The dashed tunnel walls show the passage while the road above stays visible.
:::

:::legend OpenFireMap | Night | Meaning
bridge | **Road bridge**: dark, wide outline
path-bridge | **Footpath or track bridge**, from zoom level 15
tunnel | **Road tunnel**: pale with a dashed outline
underpass | **Underpass** of a path below a road or railway, from zoom level 15
:::

Getting under a road or railway is often the quickest way to the other side. The map only shows whether a vehicle fits through an underpass if someone has entered the height.

## Clearance heights and weight limits {#limits}

:::figure basemap-limits-day pair=basemap-limits-night labels=OpenFireMap,OpenFireMap_·_Night
Zoom level 17 in Berlin: clearance heights, one spot of unknown height ("? m"), a bridge limited to 16 t and, small at the top left, a road limited to 16 t.
:::

:::legend OpenFireMap | Night | Meaning
height | **Clearance height** up to 4.5 m, on main roads from zoom level 15, on other roads from 16, on driveways from 17
height-unknown | **Lower than usual**, height not signposted, from zoom level 17
weight | **Weight limit of a bridge** up to 40 t, from zoom level 16
weight-road | **Weight limit of a road** up to 40 t, small beside the road, from zoom level 17
:::

You can switch each of them off and on separately in the [map layers](../layers/#hintergrund) menu. The map remembers your choice, and it also applies to the [export](../export/) and the [hose line calculator](../relay/). Numbers use a decimal comma, as on the road signs in these countries.

:::warn No sign does not mean free passage
The map only shows what has been entered in OpenStreetMap. Many bridges and underpasses have a limit that is missing there. Limits that only apply at certain times or only to lorries are not shown. Where there is not enough room, for example on short stretches of road, the number is missing as well. The sign on site always applies.
:::

## Water {#gewaesser}

:::figure basemap-water-day pair=basemap-water-night labels=OpenFireMap,OpenFireMap_·_Night
Lauf an der Pegnitz at zoom level 15: the Pegnitz as a river, smaller streams narrower, plus signs for schools, nurseries, the town hall and a petrol station.
:::

:::legend OpenFireMap | Night | Meaning
river | **River** and canal: strong and wide
stream | **Stream**: clear but narrower, from zoom level 13
ditch | **Ditch** and drain: pale and dashed, from zoom level 15
water | **Water area**: lake, pond, wide river
pool | **Swimming pool**, from zoom level 16
:::

The levels follow the classification in OpenStreetMap. A stream there is usually a natural watercourse that often still allows drafting. Ditches and drains are artificial and usually too small, so they step back.

:::warn Not a water supply point
The map shows where water is, not how much. Whether you can draft from a stream depends on flow, season and access. Checked water supply points are the blue fire service symbols, see [Colours and symbols](../layers/#symbole). Swimming pools are not water supply points either.
:::

## Buildings, house numbers and areas {#flaechen}

:::figure basemap-town-day pair=basemap-town-night labels=OpenFireMap,OpenFireMap_·_Night
Nuremberg old town at zoom level 18: buildings with house numbers, a one-way street, footpaths and bridges over the Pegnitz.
:::

:::legend OpenFireMap | Night | Meaning
building | **Building**, from zoom level 15
housenumber | **House number**, from zoom level 17
residential | **Residential area**
industrial | **Commercial and industrial area**, railway land
hospital | **Hospital grounds**, outlined
school | **School and nursery grounds**, outlined
forest | **Forest**
green | **Meadow, park**, sports ground and playground
farmland | **Farmland**, orchard and vineyard
cemetery | **Cemetery**
boundary-state | **State and national border**
:::

The grey dashed **municipal boundaries** are not part of the basemap. OpenFireMap draws them on top from zoom level 14, the same on every background map.

Uninhabited **forest, field and hill names** as well as isolated farms are intentionally shown smaller, italic and dimmed from zoom level 14 so they cannot be mistaken for populated villages or towns.

Subtle **terrain hillshading** (relief) shows slopes and valleys, darker at night. It lies under water, roads and labels and also appears in exports.

## 3D terrain and 3D buildings {#3d}

In the **Map layers** menu, two optional 3D views can be switched on for the main map (off by default):

- **3D terrain (`Off / 1× / 1.5× / 2×`):** loads the open Terrarium elevation tiles and renders hills, valleys and slopes in 3D — works with every background map. Hold the right mouse button (or `Ctrl` + drag, or use two fingers on a touchscreen) to tilt and rotate the map. The exaggeration factor sets the height scale: **`1×`** realistic for high mountains/Alps, **`1.5×`** for uplands and **`2×`** for gentle terrain. Whenever the map is rotated or tilted, a **compass button** appears at the top right to reset north and return to the flat view in one click.
- **3D buildings:** on the OpenFireMap vector layers (light and night), buildings are extruded using their height or level data from OpenStreetMap. This helps with orientation around large halls, tower blocks and hospital complexes when the map is tilted.

:::tip 3D and exports
Exports (PNG/PDF) always use the flat 2D top-down view with hillshading so scale and legibility stay clean on paper.
:::

## Signs {#schilder}

Square signs with letters mark places that matter in an emergency: many people, people who need help, or orientation. They are never red and have a different shape from the round fire service symbols.

:::legend OpenFireMap | Night | Meaning
poi-hospital | **Hospital**, from zoom level 12 (not doctors' surgeries or medical centres)
poi-care | **Care home** and facility for people with disabilities, from zoom level 15
poi-school | **School** and university, from zoom level 14
poi-kita | **Nursery** (day care centre), from zoom level 15
poi-station | **Railway station** and halt, from zoom level 13
poi-townhall | **Town hall**, from zoom level 13
poi-police | **Police**, from zoom level 15
poi-fuel | **Petrol station**, from zoom level 15
poi-church | **Church** and other places of worship, from zoom level 15
:::

The letters on the signs come from German (H for Krankenhaus, Pf for Pflege, S for Schule, K for Kita, R for Rathaus, Pol for Polizei, T for Tankstelle). Names appear one or two zoom levels after the sign. Where signs are too close together, the map hides some until you zoom in.

## At night {#nacht}

**OpenFireMap · Night** is meant for dark surroundings, for example a tablet in a vehicle. Areas are dark, roads muted, labels light. Red stays reserved for the fire service symbols here too, and municipal boundaries are drawn lighter so they remain visible on the dark background.

:::tip Dim the screen
At night even a dark map dazzles if the screen is bright. Turn down the device's brightness as well.
:::

Outside the map area, the night map is replaced by CARTO's **Night (Dark)** map, and the light version by **Voyager**.

## Limits of the map {#grenzen}

- **Area:** The map covers a rectangle around Germany, Austria, Switzerland, Liechtenstein and Luxembourg. At the edges and outside it, a CARTO map lies underneath.
- **Data:** The basemap is rebuilt from OpenStreetMap from time to time, not continuously like the fire service objects. A new road may therefore be missing for a while.
- **Relief is approximate:** The hillshading is based on open elevation data with a grid of about 30 m (Mapzen Terrain Tiles: Copernicus EU-DEM, Austrian DGM, USGS SRTM), which is no longer updated.
- **Not a satnav:** The map does not show turn restrictions or road closures, and [clearance heights and weight limits](#limits) only where they have been entered.
- **As good as OpenStreetMap:** If something is missing or wrongly classified, it is usually the data. How to improve it yourself is explained under [Contribute](../contribute/).

## Suggestions welcome {#vorschlaege}

The map is new and grows with experience from the field. What is missing, what gets in the way, what is hard to read? Write to [info@openfiremap.org](mailto:info@openfiremap.org) or open an [issue on GitHub](https://github.com/FrnkMrz/OpenFireMapV2/issues). A map link to the spot and one sentence on what you expected there help most.

Already on the list:

- **Hazard sites** such as biogas plants, chemical works and substations.
