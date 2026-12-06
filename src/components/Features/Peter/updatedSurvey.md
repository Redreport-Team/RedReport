# Updated Survey

## Author: Peter Ryan

### Reviewer: Gaspar Larrain

- email: glarrain@nd.edu
- phone: (574) 222 8485

---

## Feature Description

A condensed, single-page version of the report form for spur-of-the-moment reports. It **replaces the original form** at **`/report`** (and `/client/report`), so the navigation bar's Report button opens it. The old multi-step form (`pages/Report.tsx`) is still in the codebase but is no longer routed. To roll back, point those two routes in `main.tsx` at `<Report />` again.

1. **Fewer inputs.** Only two choices are required: _where_ and _what_. People involved and free-text details are tucked behind an optional "Add details" section.
2. **Map instead of names.** The campus → building type → building name boxes are replaced by a map. The reporter taps **Use my location** or taps the map to drop a pin, then can drag it to adjust.
3. **Reorganised for speed.** The five incident categories now fit on one screen as compact chips, and the timeframe question is gone because a quick report is made as the event happens. Errors appear inline next to the field, with no `alert()` pop-ups.

## How it works

| File | Role |
| --- | --- |
| `updatedSurvey.tsx` | The page: form state, validation display, reCAPTCHA, and the Firestore write. |
| `LocationPicker.tsx` | MapTiler map with the device-location button, a draggable pin, and a heatmap of where reports have been made. |
| `surveyLogic.ts` | Pure logic: building snapping, campus detection, validation, payload building, heatmap points. |
| `updatedSurvey.css` | Styles, all prefixed `qs-` so they don't leak into other pages. |
| `*.test.ts(x)` | Unit tests for the logic and component tests for the form (`npm test`). |

### Location

- **Device location.** If location permission was already granted, the map centres on the reporter automatically. Otherwise it waits for the button, so the browser's permission prompt only appears when the reporter asks for it. Positions outside the tri-campus area are rejected with a message, and low-accuracy fixes (±100 m or worse) ask the reporter to check the pin.
- **Snapping.** A pin within 120 m of a building in `types/locations.ts` snaps to that building. A "Not quite?" row lists the three nearest buildings, plus **Outdoors**, so the reporter can correct it.
- **Heatmap.** Existing reports are drawn as a heatmap so reporters can see the general areas where reports have been made. Reports from this survey use their stored coordinates. Older reports use the coordinates of the building they named.
- **No-map fallback.** "Can't use the map? Choose a building" gives a grouped dropdown for keyboard and screen-reader users, or when the map fails to load.

### Data stored (`reports` collection)

Every report still carries all the original fields, so `/map` and the other features keep working without changes. These fields are added:

| Field | Value |
| --- | --- |
| `latitude`, `longitude` | Pin position **rounded to 4 decimals (~11 m)**. That's enough to place the report on a building without recording exactly where the reporter stood. |
| `locationSource` | `"gps"`, `"pin"` or `"list"`: how the location was chosen. |
| `surveyVersion` | `"quick-v1"`, so quick reports can be told apart from the original survey. |

The legacy fields are filled from the snapped building: `campus` (e.g. `Notre-Dame`), `location` (building type, or `Outdoor Area`) and `specificLocation` (building name, or empty). `time` is always `within-24-hours`, so the recency-weighted risk score in `mapLogic.ts` still works.

## Notes for the team

- **MapTiler, not Leaflet.** The proposal named Leaflet, but `/map` had already moved to `@maptiler/sdk`. Reusing it means no new dependency and both maps look the same. It uses the existing `VITE_MAP_KEY`.
- **Firestore rules.** If the security rules whitelist report fields, they need to allow `latitude`, `longitude`, `locationSource` and `surveyVersion`. The page also reads `reports` to draw the heatmap, which `/map` already does. If that read fails, the map simply shows no shading.
- **Building coordinates.** Several entries in `types/locations.ts` share placeholder coordinates. For example, Joyce Center, the Stadium and the Grotto all sit at LaFortune's point, and Alumni, Dillon, Duncan and Fisher share one point. Pins near those spots snap to the first entry until the data is corrected.
- **Next step.** `/map` could plot quick reports at their own `latitude`/`longitude` instead of the building's.

## Skills used

- React + TypeScript for the form and the map component
- MapTiler SDK (MapLibre) for the map, marker and heatmap layer
- Browser Geolocation and Permissions APIs
- Firestore reads and writes with a typed converter
- Vitest + Testing Library for tests

### Video and Article Tutorials

- [Firestore Guide](https://firebase.google.com/docs/firestore/quickstart)
- [Leaflet Map Tool](https://leafletjs.com/)
- [MapTiler SDK JS](https://docs.maptiler.com/sdk-js/)
- [Webapp design examples](https://mobbin.com/)
- [React Guide](https://developer.mozilla.org/en-US/docs/Learn_web_development/Core/Frameworks_libraries/React_getting_started)

---
