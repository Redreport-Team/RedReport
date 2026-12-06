import type {
  FirestoreDataConverter,
  WithFieldValue,
} from "firebase/firestore";
import { allBuildings } from "../../../types/locations.ts";
import type { ReportDoc, StoredReport } from "../../../types/report.ts";
import { OFFENSE_TYPES } from "../../pages/mapLogic.ts";

/**
 * Pure logic behind the Updated (quick) Survey. Nothing here touches React,
 * MapTiler, or a live Firestore connection, so all of it is unit tested in
 * surveyLogic.test.ts.
 *
 * The survey replaces the campus → building type → building name dropdowns
 * with a single map pin. To stay compatible with the existing /map page —
 * which places a report by matching `specificLocation` against building names
 * in locations.ts — every pin is snapped to the nearest known building and the
 * legacy `campus` / `location` / `specificLocation` fields are filled from it.
 * The raw (rounded) coordinates are stored alongside for future map work.
 */

// ---------------------------------------------------------------------------
// Geography
// ---------------------------------------------------------------------------

export interface LatLng {
  latitude: number;
  longitude: number;
}

/** How the reporter chose the location. Stored for data-quality analysis. */
export type LocationSource = "gps" | "pin" | "list";

/**
 * Tri-campus area the map is locked to, in MapTiler's [lng, lat] order.
 * Matches TRI_CAMPUS_BOUNDS in pages/Map.tsx.
 */
export const SERVICE_AREA_BOUNDS: [[number, number], [number, number]] = [
  [-86.2879, 41.5852], // south-west
  [-86.1779, 41.7852], // north-east
];

/** Rough campus centres, used when a pin is not near any known building. */
export const CAMPUS_CENTERS: Record<string, LatLng> = {
  "Notre-Dame": { latitude: 41.7002, longitude: -86.2379 },
  "Holy-Cross": { latitude: 41.7001, longitude: -86.2537 },
  "Saint-Marys": { latitude: 41.7063, longitude: -86.2619 },
};

/** A pin further than this from every building is treated as "outdoors". */
export const SNAP_RADIUS_METERS = 120;

/** Radius for the "Not quite right?" building suggestions. */
export const NEARBY_RADIUS_METERS = 300;

/**
 * Decimal places kept for stored coordinates. 4 places ≈ 11 m: precise enough
 * to place a report on the right building, coarse enough that the exact spot a
 * reporter stood is not recorded. Reports are anonymous; keep it that way.
 */
export const COORDINATE_PRECISION = 4;

/** `location` value used for pins that are not at a known building. */
export const OUTDOOR_LOCATION = "Outdoor Area";

const EARTH_RADIUS_METERS = 6_371_000;

/** Great-circle (haversine) distance between two points, in metres. */
export function distanceMeters(a: LatLng, b: LatLng): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) *
      Math.cos(toRad(b.latitude)) *
      Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function isWithinServiceArea(point: LatLng): boolean {
  const [[west, south], [east, north]] = SERVICE_AREA_BOUNDS;
  return (
    Number.isFinite(point.latitude) &&
    Number.isFinite(point.longitude) &&
    point.latitude >= south &&
    point.latitude <= north &&
    point.longitude >= west &&
    point.longitude <= east
  );
}

export function roundCoordinate(
  value: number,
  places: number = COORDINATE_PRECISION
): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

// ---------------------------------------------------------------------------
// Buildings
// ---------------------------------------------------------------------------

/**
 * A building entry as it appears in locations.ts. That file is inconsistent:
 * some entries use `type`, others `buildingType`, and a few have no `id`.
 */
interface RawBuilding {
  name: string;
  latitude: number;
  longitude: number;
  id?: string;
  type?: string;
  buildingType?: string;
  location: string;
}

/** A building normalised for the survey. */
export interface SurveyBuilding extends LatLng {
  id: string;
  name: string;
  /** Building type, e.g. "Residence Halls" — stored as the report's `location`. */
  type: string;
  /** Hyphenated campus key, e.g. "Notre-Dame" — stored as the report's `campus`. */
  campus: string;
}

/** "Notre Dame" → "Notre-Dame", "Saint Mary's" → "Saint-Marys". */
export function toCampusKey(location: string): string {
  return location.trim().replace(/'/g, "").replace(/\s+/g, "-");
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function normaliseBuildings(raw: RawBuilding[]): SurveyBuilding[] {
  return raw
    .filter(
      (b) =>
        typeof b?.name === "string" &&
        b.name.length > 0 &&
        Number.isFinite(b.latitude) &&
        Number.isFinite(b.longitude)
    )
    .map((b) => ({
      id: b.id ?? slugify(b.name),
      name: b.name,
      latitude: b.latitude,
      longitude: b.longitude,
      type: b.type ?? b.buildingType ?? OUTDOOR_LOCATION,
      campus: toCampusKey(b.location ?? ""),
    }));
}

export const SURVEY_BUILDINGS: SurveyBuilding[] = normaliseBuildings(
  allBuildings as unknown as RawBuilding[]
);

export interface NearbyBuilding {
  building: SurveyBuilding;
  distance: number;
}

/**
 * Buildings within `maxMeters` of `point`, nearest first. Several entries in
 * locations.ts share placeholder coordinates, so ties keep directory order.
 */
export function nearestBuildings(
  point: LatLng,
  buildings: SurveyBuilding[] = SURVEY_BUILDINGS,
  limit: number = 3,
  maxMeters: number = NEARBY_RADIUS_METERS
): NearbyBuilding[] {
  const seen = new Set<string>();
  return buildings
    .map((building, index) => ({
      building,
      index,
      distance: distanceMeters(point, building),
    }))
    .filter(({ distance }) => distance <= maxMeters)
    .sort((a, b) => a.distance - b.distance || a.index - b.index)
    .filter(({ building }) => {
      if (seen.has(building.name)) return false;
      seen.add(building.name);
      return true;
    })
    .slice(0, limit)
    .map(({ building, distance }) => ({ building, distance }));
}

/** The building a pin snaps to automatically, or null if none is close. */
export function autoBuilding(
  point: LatLng,
  buildings: SurveyBuilding[] = SURVEY_BUILDINGS
): SurveyBuilding | null {
  return (
    nearestBuildings(point, buildings, 1, SNAP_RADIUS_METERS)[0]?.building ??
    null
  );
}

/** Campus whose centre is closest to `point`. */
export function nearestCampus(point: LatLng): string {
  let best = "Notre-Dame";
  let bestDistance = Infinity;
  for (const [campus, center] of Object.entries(CAMPUS_CENTERS)) {
    const d = distanceMeters(point, center);
    if (d < bestDistance) {
      best = campus;
      bestDistance = d;
    }
  }
  return best;
}

/** The legacy location fields the rest of the app reads. */
export interface ResolvedLocation {
  campus: string;
  location: string;
  specificLocation: string;
}

export function describeLocation(
  point: LatLng,
  building: SurveyBuilding | null
): ResolvedLocation {
  if (building) {
    return {
      campus: building.campus || nearestCampus(point),
      location: building.type,
      specificLocation: building.name,
    };
  }
  return {
    campus: nearestCampus(point),
    location: OUTDOOR_LOCATION,
    specificLocation: "",
  };
}

export function formatCampus(campus: string): string {
  return campus === "Saint-Marys" ? "Saint Mary's" : campus.replace(/-/g, " ");
}

// ---------------------------------------------------------------------------
// Incident categories
// ---------------------------------------------------------------------------

export type OffenseType = (typeof OFFENSE_TYPES)[number];

/**
 * Condensed category list. Values are identical to the original survey and to
 * OFFENSE_TYPES in mapLogic, so /map keeps counting and colouring them.
 */
export const INCIDENT_OPTIONS: ReadonlyArray<{
  value: OffenseType;
  label: string;
  hint: string;
}> = [
  {
    value: "uncomfortable-situation",
    label: "Uncomfortable",
    hint: "Made you feel uneasy",
  },
  {
    value: "verbal-aggression",
    label: "Verbal",
    hint: "Threats or abusive language",
  },
  {
    value: "physical-aggression",
    label: "Physical",
    hint: "Violence or threat of it",
  },
  {
    value: "sexual-misconduct",
    label: "Sexual misconduct",
    hint: "Contact without permission",
  },
  {
    value: "discrimination",
    label: "Discrimination",
    hint: "Based on identity",
  },
];

// ---------------------------------------------------------------------------
// Form validation and payload
// ---------------------------------------------------------------------------

/**
 * The quick survey has no timeframe question: it is designed to be filled out
 * as the event happens. Reports are stored with the original survey's most
 * recent bucket so mapLogic's recency-weighted risk score keeps working.
 */
export const QUICK_REPORT_TIMEFRAME = "within-24-hours";

/** Lets the team tell quick-survey reports apart from the original survey. */
export const SURVEY_VERSION = "quick-v1";

export const MAX_DETAILS_LENGTH = 1000;
export const MAX_INDIVIDUALS = 50;

export interface QuickSurveyForm {
  point: LatLng | null;
  locationSource: LocationSource | null;
  building: SurveyBuilding | null;
  offenseType: string;
  individualsInvolved: number | null;
  additionalInfo: string;
}

export type SurveyField = "location" | "offenseType" | "individualsInvolved" | "additionalInfo";
export type SurveyErrors = Partial<Record<SurveyField, string>>;

export function validateSurvey(form: QuickSurveyForm): SurveyErrors {
  const errors: SurveyErrors = {};

  if (!form.point || !form.locationSource) {
    errors.location = "Tap the map or use your location to mark where it happened.";
  } else if (!isWithinServiceArea(form.point)) {
    errors.location = "That spot is outside the campus area. Please pick a point on the map.";
  }

  if (!INCIDENT_OPTIONS.some((o) => o.value === form.offenseType)) {
    errors.offenseType = "Choose what kind of incident it was.";
  }

  const n = form.individualsInvolved;
  if (n !== null && (!Number.isInteger(n) || n < 0 || n > MAX_INDIVIDUALS)) {
    errors.individualsInvolved = `Enter a whole number from 0 to ${MAX_INDIVIDUALS}.`;
  }

  if (form.additionalInfo.length > MAX_DETAILS_LENGTH) {
    errors.additionalInfo = `Please keep details under ${MAX_DETAILS_LENGTH} characters.`;
  }

  return errors;
}

/** A report written by the quick survey: the shared schema plus coordinates. */
export interface QuickReportDoc extends ReportDoc {
  latitude: number;
  longitude: number;
  locationSource: LocationSource;
  surveyVersion: typeof SURVEY_VERSION;
}

/**
 * Turn a validated form into the Firestore document. Throws on an invalid
 * form so a caller that skipped validation fails loudly instead of writing a
 * half-empty report.
 */
export function buildQuickReport(
  form: QuickSurveyForm,
  recaptchaToken: string,
  createdAt: WithFieldValue<QuickReportDoc>["createdAt"]
): WithFieldValue<QuickReportDoc> {
  const errors = validateSurvey(form);
  if (Object.keys(errors).length > 0 || !form.point || !form.locationSource) {
    throw new Error(Object.values(errors)[0] ?? "Report is incomplete.");
  }

  return {
    userID: "",
    ...describeLocation(form.point, form.building),
    offenseTypes: [form.offenseType],
    individualsInvolved: form.individualsInvolved ?? 0,
    time: QUICK_REPORT_TIMEFRAME,
    additionalInfo: form.additionalInfo.trim(),
    latitude: roundCoordinate(form.point.latitude),
    longitude: roundCoordinate(form.point.longitude),
    locationSource: form.locationSource,
    surveyVersion: SURVEY_VERSION,
    recaptchaToken,
    createdAt,
  };
}

export const quickReportConverter: FirestoreDataConverter<QuickReportDoc> = {
  toFirestore: (report) => report,
  fromFirestore: (snapshot, options) =>
    snapshot.data(options) as QuickReportDoc,
};

// ---------------------------------------------------------------------------
// "Where have reports been made?" heatmap
// ---------------------------------------------------------------------------

/** A stored report that may or may not carry quick-survey coordinates. */
export type AreaSourceReport = Partial<StoredReport> & Partial<LatLng>;

/**
 * Locate each existing report for the context heatmap. Quick-survey reports
 * use their stored coordinates; older reports fall back to the coordinates of
 * the building they named. Reports with neither are skipped.
 */
export function reportsToAreaPoints(
  reports: AreaSourceReport[],
  buildings: SurveyBuilding[] = SURVEY_BUILDINGS
): LatLng[] {
  const byName = new Map(buildings.map((b) => [b.name, b]));
  const points: LatLng[] = [];

  for (const report of reports) {
    if (
      typeof report.latitude === "number" &&
      typeof report.longitude === "number" &&
      isWithinServiceArea({ latitude: report.latitude, longitude: report.longitude })
    ) {
      points.push({ latitude: report.latitude, longitude: report.longitude });
      continue;
    }
    const building = report.specificLocation
      ? byName.get(report.specificLocation)
      : undefined;
    if (building) {
      points.push({ latitude: building.latitude, longitude: building.longitude });
    }
  }

  return points;
}
