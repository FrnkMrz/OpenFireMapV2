---
title: Export
description: Export a hydrant plan as PNG or PDF and hydrants as GPX or CSV – area, detail level, colour or black and white, plan or map only, limits.
eyebrow: Export
lead: A few clicks turn any map view into a hydrant plan for printing or a list of points for navigation devices and spreadsheets.
order: 5
---

## Which format for what? {#formate}

| Format | Result | Good for |
|---|---|---|
| **PNG** | image of the area with title, scale bar, date and credit, or the map only | notice boards, e-mail, presentations, your own documents |
| **PDF** | the same plan as PDF | printing, filing |
| **GPX** | hydrants and other objects as waypoints | navigation devices, operations and outdoor apps |
| **CSV** | table with all details per object | spreadsheets, analysis, comparing with your own lists |

Export is only available on a computer. For a designed plan with grid, street index and fixed scale, use the [town plan](../town-plan/).

## Step by step {#ablauf}

:::figure export frame=plain spots=format,select,view,png,gpx
The export menu.
:::

:::steps
1. **Open the export menu:** the button with the down arrow, at the top left next to map layers. The menu is called **Export & Tools**.
2. **Choose the aspect ratio (1):** **Free** for any area, **A4 landscape** or **A4 portrait** for the proportions of an A4 sheet.
3. **Set the area:** **Select Area on Map (2)** lets you drag a rectangle on the map. **Use visible area (3)** takes the current view (in A4 proportions if chosen). If you select nothing, OpenFireMap exports the visible view.
4. **Click a format:** hydrant map as **PNG (4)** or **PDF**, hydrants as **GPX (5)** or **CSV**. PNG and PDF open the **Create map** dialog with the following settings; GPX and CSV only ask for the title.
5. **Choose the detail level:** zoom 15 to 18. Higher means more detail and a larger file. Below the buttons you see how large an area the chosen level covers: zoom 18 reaches about 3 × 3 km. If the browser cannot create images that large, it is about 1.5 × 1.5 km; the note below the buttons always applies to your browser. If the area is larger, the export automatically uses the next lower level and tells you beforehand.
6. **Choose the base map:** **Colour** draws the map in its normal colours, **B/W** in strong greys for black-and-white printers (see [below](#farbe)).
7. **Choose the layout:** **Plan** gives the finished plan with frame, header and footer, **Map only** just the map area (see [below](#nur-karte)).
8. **Check the title:** OpenFireMap suggests a title with the place name. Change it if needed and click **Create**. With **Map only**, the title is only used for the file name.
:::

:::figure title frame=plain
The "Create map" dialog: title, detail level, base map and layout.
:::

Under **Tools** in the same menu you start [hose relay planning](../relay/). It is not an export but a tool of its own.

While the plan is being created, a progress window shows what is happening. **Cancel Process** stops the export at any time.

## What the plan contains {#plan}

PNG and PDF contain the selected area with the base map, all fire service objects and municipal borders. The **layout** decides what goes around it:

| | **Plan** | **Map only** |
|---|---|---|
| Frame, header with title, footer | yes | no |
| Scale bar | bottom right in the map | bottom left in the image |
| Date and detail level | in the header | only in the file name |
| Credit | in the header below the title | small, bottom right in the image |
| PDF page | always A4 | A4 landscape/portrait: borderless A4; Free: the size of the image |
| Good for | notice boards, filing, passing on | your own documents, operations plans, presentations |

The file name contains date, time, detail level and title, for example `2026-11-19_14-30_Z18_Nuremberg.png`.

**Which base map ends up in the export:** The export uses the background map currently selected. With **OpenFireMap** and **OpenFireMap · Night** it always draws the [OpenFireMap map](../basemap/) in the light style, because it prints better, and with bolder, dark-outlined buildings than on screen. Outside its coverage, and if the browser cannot draw it (for example without WebGL), it uses Voyager instead and tells you after the download. The raster maps Voyager, Print (Light) and the two OSM styles are printed somewhat stronger than on screen, so roads and buildings do not fade on paper.

## Colour or black and white {#farbe}

Under **Base map** you choose how the map under the symbols looks:

- **Colour:** the base map in its normal colours. Right for colour printers and anything viewed on screen.
- **B/W:** the base map in strong greys with high contrast, meant for laser printers and copiers. Buildings, road edges and water stay distinguishable instead of blurring into pale grey.

Fire service symbols and municipal borders stay in colour either way. If a black-and-white printer prints them grey, you still recognise hydrants, water sources and defibrillators by their shape and letters. Aerial imagery (Satellite, Bavaria Aerial) is only converted to greyscale with **B/W**, without extra contrast. **Night (Dark)** is inverted so you do not get a black sheet.

The setting applies only to PNG and PDF and is not saved. The next time you open the page it is back on **Colour**.

## Map only {#nur-karte}

With **Layout: Map only** you get just the map area, without frame, header and footer, for example to use it in your own documents or an operations plan. The scale bar is at the bottom left. The credit for OpenFireMap, OpenStreetMap and the base map is shown small at the bottom right. It must stay visible.

With **A4 landscape** and **A4 portrait**, the map fills the whole A4 page in the PDF. The scale bar and the credit keep a distance from the edge so the printer does not cut them off. With **Free**, the PDF page is the size of the image. This setting is not saved either; the next time you open the page it is back on **Plan**.

This does not give you a designed town plan with grid and street index. That is what the [town plan](../town-plan/) is for.

:::tip Readable plans
In Germany, Austria, Switzerland, Liechtenstein and Luxembourg, **OpenFireMap** is usually the best choice: roads, house numbers and water are strong, and nothing in the map is red. Elsewhere, **Print (Light)** works well, as the symbols stand out best. **Topographic** goes up to detail level 17. If you print in black and white, also select **B/W**.
:::

## GPX and CSV {#gpx-csv}

**GPX** contains every object as a waypoint with a name and a description of the key details. You can load the file into navigation devices, operations apps or programs such as OsmAnd and Garmin BaseCamp.

**CSV** is a table with semicolons as separators. Each row is one object with type, subtype, name, reference, coordinates, diameter, pressure, flow rate, address, operator, OSM ID, link to OpenStreetMap, data source and licence. The column headings are in German. Excel, LibreOffice and Numbers open it directly.

In the area of a fire brigade with object photos, GPX and CSV can be limited to objects without a photo, as a list for taking photos: see [Finding missing photos](../object-photos/#fehlende-fotos-export).

## Limits {#grenzen}

- **At most 10 × 10 kilometres.** Larger areas would overload the browser. If you drag a larger rectangle, OpenFireMap limits it and tells you.
- **Below zoom level 15** the map does not show hydrants yet. The export then loads the data itself, which takes a little longer.
- **Computer only.** On touchscreen devices (phones, tablets) and in browser windows narrower than 1370 pixels, OpenFireMap shows the [phone view](../phone/), which has no export menu.
- If the area contains no objects, you see the message “No objects in selected area!”.

:::note Credit
The data is licensed under the Open Database License. If you pass on or display a plan, “© OpenStreetMap contributors” must remain visible. So do not crop the credit, including the small box at the bottom right with **Map only**.
:::
