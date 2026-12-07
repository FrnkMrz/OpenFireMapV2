---
title: Object photos (beta)
description: Object photos in OpenFireMap: photos of hydrants, suction points, defibrillators and fire stations published by a fire brigade. Still being tested, so far only in Rollhofen.
eyebrow: Beta
lead: A photo shows where the hydrant is, even when snow, leaves or a parked car hide it. The feature is new, still buggy and not finished.
order: 12
---

:::warn Still being tested
Object photos are a beta feature. It is still quite buggy and not finished. So far there are photos **only in Rollhofen** (Neunkirchen am Sand, Nürnberger Land district, Germany), taken by the Rollhofen volunteer fire brigade. Everywhere else the map shows no photos, even with the switch on.
:::

## What you see {#was}

With the switch on, hydrants, suction points, defibrillators and fire stations show the button **“Photos nearby”** in their info window where photos exist. Clicking or tapping it opens the photos with date and fire brigade. In the large view, a blue arrow on the map shows where the photo was taken and which way the camera was pointing.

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
- Photos are matched **only by GPS position**, not via OpenStreetMap. Photos of the same kind within 30 m are shown (fire stations 60 m). Each object has at most 3 photos (fire station 5).

The tools are open: [open-object-photos on GitHub](https://github.com/FrnkMrz/open-object-photos).

## Known problems {#probleme}

- If two objects are close together, a photo can appear at the wrong one. Phone GPS is often only accurate to 5 to 10 m.
- An approved photo appears only after one or two minutes, sometimes only after reloading the page.
- On the iPhone, tapping “Photos nearby” did nothing at first. This is fixed. If it still does not work for you, please report it.
- The editing page for fire brigades is only available in German.

Please report errors using the contact details under “Info & Legal” in the map.

## Privacy {#datenschutz}

While the switch is off, the map loads nothing from the photo directories. When it is on, from zoom level 15 it fetches the list of directories and the list of photos around the map view; images only when you open them. Your position is not transmitted. More in the [privacy policy](/datenschutz/#en).

## Joining as a fire brigade {#mitmachen}

This is still a trial with one fire brigade. Fire brigades that are interested will find the [guide for brigades](https://github.com/FrnkMrz/open-object-photos/blob/main/docs/anleitung.md) (German) in the project. Please get in touch before joining: the process and tools are still changing.
