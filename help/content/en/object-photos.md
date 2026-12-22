---
title: Object photos (beta)
description: Object photos in OpenFireMap: photos of hydrants, suction points, water tanks, defibrillators and fire stations published by a fire brigade. Still being tested, so far only in Rollhofen.
eyebrow: Beta
lead: A photo shows where the hydrant is, even when snow, leaves or a parked car hide it. The feature is new, still buggy and not finished.
order: 12
---

:::warn Still being tested
Object photos are a beta feature. It is still quite buggy and not finished. So far there are photos **only in Rollhofen** (Neunkirchen am Sand, Nürnberger Land district, Germany), taken by the Rollhofen volunteer fire brigade. Everywhere else the map shows no photos, even with the switch on.
:::

## What you see {#was}

With the switch on, hydrants, suction points, water tanks (cisterns), defibrillators and fire stations show the button **“Photos nearby”** in their info window where photos exist. Clicking or tapping it opens the photos with date and fire brigade, **newest first, at most 6**. If several fire brigades photographed the same object, their photos appear together in the list; each names its fire brigade and its contact (“Report a problem”).

Tapping a photo shows it large. A blue arrow on the map then shows where the photo was taken and which way the camera was pointing. A line connects that spot with the object.

## Compass in the photo {#kompass}

If the photo has a viewing direction, a small compass with the angle, for example “249°”, sits at the bottom right of the large photo. If it is missing, the compass shows the direction from where the photo was taken to the object instead: with “≈” before the angle and a dashed line. This works only from a distance of 10 m; any closer, the direction would be too inaccurate, so there is no compass.

- **The viewing direction is always at the top**, the way you see the photo. The compass rose with the N turns underneath. If the N is on the left, the photo looks east.
- **Red dot “you”:** If you located yourself with the map's location button beforehand, the compass shows your position as a red dot, seen from the centre (where the photo was taken). The distance is shown below, for example “249° · you 20 m”. If the dot is at the top, you are standing in the photo's viewing direction.
- The direction is exact, the distance only rough. The ring is about 50 m. If you are further away, the dot sits hollow on the ring and only shows the direction.
- The dot follows you while the photo is open in large view. Without locating yourself first there is no dot, and the map does not ask for your location.

To find a hidden hydrant on site: open the photo, walk until the red dot is in the centre, and look towards the top.

## Turning it on {#einschalten}

:::steps
1. Open the map layers menu.
2. At the very bottom, tap **“Object photos”**. The yellow **BETA** next to it leads here.
3. Zoom in to level 18 on an object and tap the symbol or point at it with the mouse.
4. In the info window, choose **“Photos nearby”**. With the keyboard: move to the symbol with Tab, then press F.
:::

The switch is off by default. Your browser remembers the setting.

## How the photos are made {#ablauf}

- A fire brigade photographs its hydrants and stations on site, usually with a phone.
- On a separate editing page it blacks out house numbers, licence plates, names and people. The page removes camera data and the time of day; only position, viewing direction and date are kept.
- A second person from the fire brigade checks and approves every photo. Only then is it published, in the brigade's own photo directory on GitHub Pages.
- Photos are matched **only by GPS position**, not via OpenStreetMap. Photos of the same kind within 12 m for hydrants, 30 m for suction points, water tanks, and defibrillators, and 60 m for fire stations are shown, from all fire brigades together, the newest 6.
- Fire brigades may take photos anywhere; their areas may overlap.

The tools are open: [open-object-photos on GitHub](https://github.com/FrnkMrz/open-object-photos).

## Link to a photo {#link}

A link of the form `openfiremap.org/?photo=…#18/…` opens the map where the photo was taken and shows that one photo large right away, even if it is older and would not be among the newest 6. Such links come for example from the fire brigades' “My photos” page.

- Object photos are then on for this visit only. Your saved setting stays as it is. If you use the switch, your choice applies again.
- The link part disappears from the address bar at once. Reloading or sharing does not open the photo again.
- If the photo is no longer published, the map only shows the spot.

## Finding missing photos {#fehlende-fotos}

For fire brigades photographing their area: the switch **“Show missing photos”** turns the map into a checklist. It sits in the map layers menu right below “Object photos” and only appears when object photos are on.

:::figure photo-gaps frame=browser spots=counter,missing,present
Rollhofen with “Show missing photos”: counter (1), hydrant without a photo (2), hydrant with a photo (3).
:::

- **Photo missing:** the symbol stays bold and gets a purple ring.
- **Photo available:** the symbol fades and carries a green tick. It stays visible for orientation.
- **Not checkable:** the symbol stays unchanged. This happens when part of the photo list could not be loaded. A loading error never shows up as “photo missing”.
- **Counter:** at the bottom right it says, for example, “Missing photos: 24 of 55”, counted in the visible area. **By type** expands it (hydrants, suction points, water tanks, defibrillators, fire stations). Objects that could not be checked are listed separately.
- With a screen reader, each symbol ends with “photo missing” or “photo available”.

The check runs from zoom level 15; below that the counter only shows a hint. Where no fire brigade collects photos, it says “No fire brigade collects object photos here yet” and no symbol is marked.

**When does an object count as photographed?** By the same rule as “Photos nearby”: a photo of the same type lies at most 12 m away for hydrants, 30 m for suction points, water tanks, and defibrillators, or 60 m for fire stations. The checklist and the info window therefore always agree. If two hydrants stand very close together, a single photo can count for both. To be sure, open “Photos nearby” on the object.

**There is no ticking off.** An object only fades once the fire brigade has reviewed and published the new photo. Until then it stays on the map as “photo missing”.

### List for the walk {#fehlende-fotos-export}

With the switch on, exporting as **GPX** or **CSV** offers the option **“Only objects without a photo”** (preselected) from zoom level 15. That puts the list on your phone or navigation device.

- **GPX** then contains only objects whose photo is definitely missing. Each waypoint's description starts with “photo missing” and the link to OpenStreetMap.
- **CSV** gets an extra column `Foto_Status` with “fehlt” (missing), “vorhanden” (available) or “nicht prüfbar” (not checkable); like the other headings, it is in German. Without the option, all objects are included.
- Objects that could not be checked are left out; the message after the export gives their number.
- If the check fails (no fire brigade in the area, area too large, loading error), the export stops with a message instead of listing everything as “without a photo”. If no photo is missing in the area, there is no file, just the message “No photos are missing in this area”.

## Known problems {#probleme}

- If two objects are close together, a photo can appear at the wrong one. Phone GPS is often only accurate to 5 to 10 m.
- An approved photo does not appear at once: the fire brigade needs one or two minutes to publish it, and the map fetches the new state after 5 minutes at the latest. Reload the page if you are in a hurry.
- On the iPhone, tapping “Photos nearby” did nothing at first. This is fixed. If it still does not work for you, please report it.
- The editing page for fire brigades is only available in German.

Please report errors using the contact details under “Info & Legal” in the map.

## Privacy {#datenschutz}

While the switch is off, the map loads nothing from the photo directories. When it is on, from zoom level 15 it fetches the list of directories and the list of photos around the map view; images only when you open them. Your position is not transmitted. The red dot in the compass is created only in your browser and goes nowhere. With “Show missing photos” it fetches the photo lists for the whole view, and when exporting GPX or CSV for the export area. These are lists only, no images, and without your position. More in the [privacy policy](/datenschutz/#en).

## Joining as a fire brigade {#mitmachen}

This is still a trial with one fire brigade. Fire brigades that are interested will find the [guide for brigades](https://github.com/FrnkMrz/open-object-photos/blob/main/docs/anleitung.md) (German) in the project. Please get in touch before joining: the process and tools are still changing.
