# RouteRain UX contract

Current scope: desktop Web App for planning while parked. Mobile-platform development is paused. This contract describes the implemented UI; APP.md is the user guide and DESIGN.md owns visual intent.

## Business and implementation sources

| Source | Responsibility |
| --- | --- |
| APP.md | Current product scope, user instructions, providers and limitations |
| Supplied RouteRain Concept v2 and Canva notes | Arrival-time weather, motorcycle/car advice and original 08:00 / 10:45 / 10:25 scenario |
| ui/core.js | Timezone, valid coordinates, route timing, labels, sampling and weather classification |
| ui/app.js | Committed endpoints, PlacePicker, map selection, request cancellation, plan state and speech |
| server.py and settings.json | Provider validation, lookup/cache limits and loopback-only access |
| data/route_osrm.json | Public six-stop example snapshot; not a motorcycle road-access contract |

## Canonical UI Map

| Capability | Canonical owner | Source of truth | Allowed variants | Verification |
| --- | --- | --- | --- | --- |
| Select/Listbox | PlacePicker in ui/app.js; native source select | This contract + ui/index.html | Authored endpoint combobox; platform-owned source dropdown | Manual browser check |
| Date | Native date/time inputs + ui/core.js | Asia/Bangkok departure model | Browser-owned calendar/time UI | Core date/midnight checks and offline UI validation |
| Form | planForm + RouteRainUI.plan | ui/app.js | Idle, incomplete, calculating, ready, invalid, failed | Offline UI tests |
| Scrollbar | Global ui/style.css baseline | DESIGN.md | Document, bounded results popup, bounded timeline | CSS rules; current browser computed-style review not performed |
| Toast | Persistent inline status regions | ui/app.js | Search/name/load/speech status and field errors | Offline UI failure and speech checks |

## Endpoint selection

There is one input per endpoint: A origin, B destination. Search names, select a local suggestion or remote result, type latitude/longitude and press Enter, focus a field then click map, use the map's contextual endpoint choices, or drag a marker. Typed coordinates/search provide a non-drag alternative.

A typed query is not a committed coordinate. Editing or clearing a field invalidates the old plan. Start is disabled while an endpoint is missing. A single Start Route action exists in the planner; the former duplicate map action, separate pin buttons and city dropdowns are absent. Swap and field-specific clear actions remain distinct.

PlacePicker owns aria-expanded, controls/active descendant, result highlighting, Arrow keys, Enter, Escape, Tab, mouse choice and Thai IME state. Enter selects an active/exact local result or searches/commits a coordinate; it does not accidentally submit the route form. Query clearing is immediate. Search popup width matches its field and has bounded scrolling.

## Request and state lifecycle

| Action | Immediate effect | Remote work | Completion/failure |
| --- | --- | --- | --- |
| Type endpoint text | Clear committed point, cancel old plan/search/name work | Photon after 800ms and at least 3 characters, outside IME composition | User explicitly chooses result; failed search leaves map/coordinate alternatives |
| Click, drag or type a coordinate | Commit exact coordinate; invalidate old plan | Endpoint reverse lookup when no known name exists | Name or coordinate fallback; never move the selected point |
| Swap endpoints | Exchange points and invalidate plan | None automatically | Start required to calculate new route |
| Change vehicle/date/time/source | Cancel pending plan and clear derived results | No routing or forecast until Start | Values remain available for correction |
| Start Route | Validate and disable duplicate activation | OSRM, followed by Open-Meteo in live mode | Only latest request may commit; route failure never substitutes another route |
| Resolve a name after plan completion | Update a matching endpoint label | No new route/forecast request | ETA and weather remain unchanged |

Only routing and forecast requests wait for Start. Place search and endpoint naming can run during selection. Every independent search, naming and plan request has cancellation/version guards. Old responses cannot overwrite newer text, coordinates or plans. Retries are explicit rather than an automatic loop.

## Naming rules

Explicit selected names and known local city points may be displayed as names. Otherwise display the selected latitude, longitude to five decimals. Reverse lookup accepts a named POI within 75m; beyond 15m the UI qualifies the label with Thai “ใกล้…”. Unnamed features, generic roads and distant POIs are not substituted as the point's name. The original coordinate is preserved.

Named stops use names in route data and the timeline. Unnamed intermediate weather checks use their own coordinates, not the names of both ends of the route. Spoken warnings use a short unnamed-checkpoint description while the screen retains coordinates. Provider strings are escaped before entering popup/result HTML.

## Route and timing behavior

Coordinates are bounded to latitude 5–22 and longitude 97–106, a prototype bounding box rather than an exact national border. Endpoints must be at least 50m apart. OSRM driving uses a 1000m maximum snap radius. Custom routes have two requested stops and no added via points.

Custom routes use driving geometry and timing, including leg turn costs, without live traffic or stop durations. Motorcycle mode on a custom route explicitly uses car-reference geometry/time; no confirmed motorcycle motorway avoidance is claimed.

The public six-stop example is separate. Only its documented demo mode uses the fixed 435-minute motorcycle and 330-minute car schedules. The example is loaded by “โหลดตัวอย่างกรุงเทพฯ–ขอนแก่น” inside “ข้อมูลฝนและตัวอย่างทดสอบ”, then started with the main action. Editing endpoints leaves that example. A failed custom route displays an error, not a dashed invented road route or a saved example route.

All clocks use Asia/Bangkok UTC+7 and show date context. Live departure must be future and within five days. Switching to live resets to tomorrow 08:00; test modes reset to 2026-11-26 08:00. Preserve the original example arrival at Pak Chong 10:45 and warning preview at 10:25 for 08:00 departure.

## Weather and warnings

Sample every 15 minutes plus stops/endpoints, increasing in multiples of 15 for long routes to stay within 64 locations. Match hourly precipitation to the interval ending at/after arrival; at 10:45 use the interval ending 11:00. Endpoint-of-segment color is a coarse forecast estimate, not a radar rain boundary.

Trial classification: at least 5mm in the hour -> strong rain; otherwise probability at least 40% or precipitation at least 0.1mm -> rain chance. Missing, invalid or out-of-range hourly values remain unknown. Never treat failed live retrieval as dry or silently substitute demo rain.

Warnings retain time + place + action. The 20-minute action is a desk simulation, not automatic background navigation. Unnamed spoken points use a concise checkpoint description. No actual nearby petrol station or safe-stop availability is invented.

## Data lifecycle and local boundary

| Data | Destination | Local retention |
| --- | --- | --- |
| Map tile requests | OpenStreetMap | Browser-managed cache; no tile prefetch/bulk downloader |
| Queries and endpoint naming coordinates | Photon | In-memory 30-minute cache, at most 128 entries; no query-history file |
| Selected route coordinates | OSRM | Browser plan/request memory; custom routes not saved to disk |
| Weather sample coordinates | Open-Meteo | In-memory 15-minute cache |
| Public example geometry | OSRM / local snapshot | data/route_osrm.json, normal route cache up to 24 hours |

Photon requests use one application-wide lock and at least 1.05s spacing. No reverse lookup of every route checkpoint or systematic map grid. settings.json can disable external lookup; provider URL is not accepted from request input. All API logs omit query parameters.

The server binds 127.0.0.1, checks Host/Origin/cross-site requests, rejects arbitrary provider URLs, and restricts GET/HEAD to approved public files. No GPS permission or personal-location tracking is requested. start-demo.ps1 runs in the foreground without opening a browser; its temporary environment settings are process-only and restored. Work files stay in the project.

## Feedback, presentation and accessibility

Validation is inline, associated with the field and focuses the first invalid input; native validation bubbles are disabled. Loading/error/empty results remain readable, controls have disabled/busy states, and exactly one primary Start action is present. Field clear controls, swap, fit and simulation controls retain distinct labels and purpose.

Origin is blue, destination purple, rain/error red. Weather includes text rather than color alone. Native details disclosures contain “ข้อมูลฝนและตัวอย่างทดสอบ”, “ทดลองเวลาและคำเตือน” and “ที่มาของข้อมูลและข้อจำกัด”. Native date/source popups remain platform-owned. Endpoint result popups are application-owned.

No real GPS navigation, safe-stop engine, guaranteed background speech, trained ML, radar nowcast or LLM is represented as implemented. Thai speech depends on an installed compatible voice and has a readable failure fallback.

## Verification evidence

Checked manually in a desktop browser against live OSRM, Open-Meteo and Photon, plus the bundled Bangkok–Khon Kaen example. Automated test suites are not included in this repository.
