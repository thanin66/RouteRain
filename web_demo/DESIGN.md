---
version: alpha
name: RouteRain
description: Thai desktop route-and-weather planner with unified place inputs and named-or-coordinate locations.
colors:
  primary: "#0b57d0"
  ink: "#172b4d"
  muted: "#536477"
  background: "#f3f6fb"
  surface: "#ffffff"
  border: "#dce4ee"
  destination: "#7137c8"
  dry: "#1d7449"
  chance: "#8b6100"
  rain: "#b3261e"
  unknown: "#657383"
typography:
  body:
    fontFamily: '"Leelawadee UI", Tahoma, sans-serif'
    fontSize: "16px"
    lineHeight: "1.65"
  time:
    fontFamily: "ui-monospace, Consolas, monospace"
rounded:
  DEFAULT: "18px"
  control: "10px"
  input: "12px"
spacing:
  page-max: "1560px"
  panel: "22px"
components:
  button:
    minHeight: "44px"
  primaryAction:
    minHeight: "50px"
  map:
    height: "510px"
---

# RouteRain design

## Overview

Desktop Web App for planning while parked. Map-first workbench with a compact 350px planner and a wide map/results workspace. The current user explicitly requested familiar map selection, actual names for landmarks, coordinate fallbacks, clearer colors, and removal of redundant buttons. Mobile-platform work remains paused.

Signature: unified A/B place fields paired with draggable map pins. The input shows a confirmed name or the exact selected coordinate. A nearby named place is qualified with Thai "near" text; its coordinates never replace the selected pin.

## Colors

Runtime owner remains ui/style.css :root. primary -> --blue, ink -> --ink, muted -> --muted, background -> --bg, surface -> --paper, border -> --line, destination -> --purple, dry/chance/rain -> matching variables, unknown -> --gray. ui/core.js COLORS adapts the four weather roles for map and table. Blue is the single Start Route action and origin A, purple is destination B, red is reserved for rain/error meaning. Text labels always accompany color.

## Typography

Local Thai fonts only, with no downloaded font dependencies. Body line height 1.65. Secondary metadata stays compact, while endpoint input and route clocks remain prominent. Coordinates use five decimal places in latitude, longitude order. All times use Asia/Bangkok; dates retain Thai formatting and context.

## Layout

1560px maximum width, 350px sticky planner, flexible map-first workspace. Map 510px high on desktop. Search lists are anchored to each input, exact field width with bounded internal scrolling; planner overflow remains visible. The table owns its own bounded overflow. Existing narrow-screen fallback is retained without adding mobile-platform features.

## Elevation & Depth

White panels over pale blue-gray. Search popup and draggable pins receive restrained shadows; ordinary content uses borders. Primary action uses strong blue fill with white text. Ghost icons are reserved for swap and fit; clear actions belong to their specific input.

## Shapes

18px panels, 12px field shells, 10px buttons, 44px minimum actions and 50px Start Route. A/B pins use a conventional teardrop and visible letters.

## Components

PlacePicker in ui/app.js owns both endpoint inputs: IME-safe debounce, local suggestions, remote results, Arrow/Enter/Escape/Tab, aria-expanded/activedescendant, clearing and stale-response cancellation. Primary Start Route exists once in planForm. Pinning buttons and city dropdowns have been removed; focus a field and select on map, use map context choices, or drag the pins. Optional demo/weather source and simulation controls are in native details disclosures.

Status and errors remain inline. The global scrollbar baseline covers document, popup and timeline, with forced-color and reduced-motion variants. Color contrast is checked in core tests. Browser visual review is paused under the user's current restriction on opening machine applications; Node VM exercises the UI contract with a Leaflet stand-in.

## Do's and Don'ts

- Use names only from explicit selections or a nearby verified POI response.
- Use latitude/longitude for unnamed checkpoints; never substitute a whole route name as a checkpoint name.
- Preserve selected coordinates when naming a point and ignore late results for replaced points.
- Keep only one Start Route button and clear emphasis between primary, secondary and contextual actions.
- Do not claim real GPS, validated motorcycle restrictions, trained ML, radar nowcast or LLM.

Endpoint map labels use horizontal single-line rows with bounded ellipsis; the popup retains the full escaped name and coordinates. Weather-source references live next to the source selector, distinguishing Open-Meteo forecasts from project simulation fixtures.
