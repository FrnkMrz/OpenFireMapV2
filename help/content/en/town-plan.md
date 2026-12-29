---
title: Create a town plan
description: A print-ready town and hydrant plan in a few minutes: search for your town, move everything directly on the sheet, save as PDF or PNG.
eyebrow: Town plan
lead: The town plan turns OpenFireMap into a print-ready sheet from A4 to A0. You design it directly on the sheet: what you see is what gets printed.
order: 6
---

## What the town plan is for {#wofuer}

A printed plan works without network, without battery and with gloves on. Typical uses:

- **Wall plan** at the fire station with all hydrants in your response area
- **Vehicle folder** with plans of individual districts
- **Training** and briefing new members
- **Pre-planning** for sites with high fire water demand

Unlike the [export](../export/), the town plan has a fixed scale, a grid with squares (A1, B2 …) and a street index that lists the squares for every street.

## What you need {#voraussetzungen}

- **A computer** with a current browser. The town plan is blocked on smartphones because the sheet needs a large screen.
- **An area in Germany, Austria, Switzerland, Liechtenstein or Luxembourg.** The base map of the town plan covers these five countries plus a strip of the neighbouring countries. A notice appears outside this area.

Open **[openfiremap.org/ortsplan](/ortsplan/)**, type your town and press <kbd>Enter</kbd>. A few seconds later the finished sheet is in front of you.

:::note Interface in German
The town plan is currently available in German only. The labels below are given in German with a translation. Your plan stays saved in the browser so you can continue later. Use the address from the address bar to open it on another computer.
:::

## Step 1: Place and paper {#schritt-1}

:::figure plan-1 frame=browser
The sheet on the left, the settings on the right. After the search the plan is already ready to print.
:::

- **Map area:** drag the map on the sheet into place. The mouse wheel changes the scale.
- **Papier (paper):** A4, A3, A2, A1 or A0, plus **Quer** (landscape) or **Hoch** (portrait).
- **Maßstab (scale):** use minus and plus or the list. Next to it you see how many kilometres fit on the sheet.
- **Vorlage (template):** five ready-made layouts, from the classic arrangement to a map that fills the whole sheet.

:::tip Which scale?
For a town centre with many hydrants, 1:2,000 to 1:4,000 is easy to read. For a whole village with its surroundings, 1:7,500 to 1:10,000 is often enough. If it gets crowded, choose larger paper rather than a smaller scale.
:::

## Step 2: Design freely {#schritt-2}

:::figure plan-2 frame=browser
Clicking the legend shows the frame for moving and resizing, and the toolbar.
:::

You can grab everything on the sheet: title, legend, street index, scale, north arrow, QR code and your own text.

- **Move:** drag the object with the mouse. Red lines show when it lines up with another object or the margin. Hold <kbd>Alt</kbd> to switch snapping off.
- **Size:** drag a corner, or use minus and plus in the black toolbar.
- **Map:** click the map once. Handles appear on its edges, and a blue button at the top moves the whole map field. **Sperren** (lock) protects the map area from accidental moves.
- **Untergrund (background):** an object that sits on the map gets a white background. Switch it off in the toolbar.
- **Keyboard:** select with <kbd>Tab</kbd>, move with the arrow keys (<kbd>Shift</kbd> for larger steps), hide with <kbd>Delete</kbd>.

The arrow at the top left takes back every step. **Neu ausrichten** (realign) restores the template.

## Step 3: Content and QR code {#schritt-3}

:::figure plan-3 frame=browser
Under “Auf dem Blatt” (on the sheet) you switch objects on and off.
:::

- **Auf dem Blatt (on the sheet):** every object can be switched on and off. The source credit always stays, it is mandatory.
- **QR code:** anyone who scans it with a phone sees exactly this area in OpenFireMap, with the current hydrants. **Testen** (test) in the toolbar opens the link.
- **Straßenverzeichnis (street index):** **Eigene Seite** (own page) in the toolbar puts it on a second sheet and gives the map more room.
- **Durchfahrtshöhen (clearance heights) and Gewichtsgrenzen (weight limits):** small red signs show low underpasses and weak bridges, the legend explains them. Each can be switched off separately. Weight limits of roads appear as small text beside the road, only down to about 1:5,000. If a hydrant is in the way, the sign moves up a little. Where it is very crowded a sign can be missing, and not every limit is entered in OpenStreetMap. More under [The OpenFireMap map](../basemap/#limits).
- **Eigener Text (your own text):** for example the name of the fire service, the date or a contact.
- **Bahnübergänge (level crossings):** down to about 1:5,000 a St Andrew's cross shows the type of barrier and any warning lights; at smaller scales there is only a cross in a circle. The St Andrew's cross has the shape used in each country. If a hydrant is in the way, the symbol moves up. Where it is very crowded, only the cross in a circle remains. More under [The OpenFireMap map](../basemap/#bahnuebergaenge).
- **Legende (legend):** it only explains what appears on the sheet, including the [level crossing](../basemap/#bahnuebergaenge) symbols.
- **Mehr Optionen (more options):** print quality (150, 200 or 300 dpi) and what the legend contains.

## The finished sheet {#blatt}

:::figure plan-sheet frame=browser
The template “Leiste rechts” (sidebar right) with legend, scale, street index and QR code next to the map.
:::

- **PDF speichern** (save PDF): the sheet at paper size, ready to print.
- **PNG:** the sheet as an image, for example for a presentation.

If the street index does not fit on the sheet, it continues on a second page. You see it below the sheet.

## Printing correctly {#drucken}

:::steps
1. Open the PDF and choose **Print**.
2. Set scaling to **Actual size** or **100%**, not “Fit to page”. Only then is the scale correct.
3. Choose the paper size you set (A2 and larger usually at a print shop).
4. After printing, check the scale bar with a ruler.
:::

## Good to know {#wissen}

- The data is as current as OpenStreetMap; the date is printed on the sheet. Print new plans after larger changes in your town.
- The town plan prints the credit “© OpenStreetMap contributors” automatically. It must stay on the plan.
- If a hydrant is missing from the plan, it is missing from OpenStreetMap. [Add it](../contribute/) and it will be on your next plan.

:::warn Not an official document
The town plan does not replace plans from the water utility or the municipality. Check important details on site.
:::
