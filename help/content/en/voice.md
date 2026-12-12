---
title: Voice control & assistant
description: Control OpenFireMap by voice or short text commands – search hydrants, switch basemaps, compare water sources, and plan hose relays.
eyebrow: Voice control
lead: With optional voice control, you can operate OpenFireMap hands-free by voice or short text commands – from hydrant search to hose relay planning.
order: 6.8
languages: de, en
---

:::note Current status: testing phase
Voice control is in field testing. The microphone button is shown on the map by default; the microphone is only accessed after you click it. If you don't need it, switch it off under **Info & Legal → Voice control**. The map remembers this in your browser until you switch it back on there.
:::

## What you can control by voice {#befehle}

The assistant translates short, natural spoken commands directly into map actions – without nested menus. Typical examples:

| Category | Example command | Effect on the map |
|---|---|---|
| **Hydrants & objects** | *"Find the nearest underground hydrant DN 100 or larger"* | Highlights and lists matching hydrants nearby |
| **Missing data / photos** | *"Show hydrants without a photo in this area"* | Filters objects that do not yet have a photo |
| **Basemaps & zoom** | *"Switch to satellite"* / *"Night mode"* / *"Zoom in"* | Immediately switches the active basemap or zoom |
| **Jump to a place** | *"Jump to Weißenbach"* | Centers the map directly on the requested place |
| **Compare water sources** | *"Compare nearby water sources around the sports ground"* | Calculates pump count, hose length, and elevation side by side |
| **Plan a hose relay** | *"Plan a hose relay from the nearest hydrant to here"* | Opens the [hose relay panel](../relay/) with route, elevation profile, and pumps |
| **OSM tag helper** | *"How do I tag an underground hydrant DN 100 on the sidewalk?"* | Displays ready-to-copy OpenStreetMap tags |
| **Share position** | *"Share my current position as a map"* | Creates a compact position card for sharing |

You can also combine actions in one sentence, for example: *"Jump to Kersbach, turn on satellite, and show all hydrants from DN 100"*. If speech recognition mishears a word, you can edit the transcript as text and run it again.

## How to use it {#bedienung}

:::steps
1. Tap the **microphone button** (bottom center on desktop, bottom right on mobile).
2. On first use in a session, confirm the one-time consent for short audio transmission.
3. Speak a short command (up to 15 seconds) and tap again or release.
4. OpenFireMap runs the matching map action immediately and shows a compact result card with action buttons.
:::

## Privacy and what stays local {#datenschutz}

Voice control is designed for strict data minimization:

- **No GPS coordinates sent to the model:** References such as *"here"* or *"nearest hydrant"* are passed as placeholders (`user_location`, `map_center`) and resolved **locally in your browser** against your position and loaded map data.
- **No result data sent back:** Hydrant matches, routes, and hydraulic calculations are rendered deterministically in the browser and never returned to the language model.
- **No logging:** The voice proxy at `voice.openfiremap.org` (Cloudflare Workers AI) does not log audio recordings, transcripts, or user inputs.
- **Safeguards:** Recordings are capped at 15 seconds / 1 MB, combined with per-IP minute rate limits and a strict global daily budget to protect the service against abuse.

See the [privacy policy](/datenschutz/#en) for full details.

:::warn Assistance and orientation aid
Voice control is an assistance and orientation aid for planning, training, and everyday use – not an official dispatch system. Always verify displayed objects, routes, and figures directly on the map and on site.
:::
