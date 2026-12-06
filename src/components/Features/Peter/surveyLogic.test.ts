import { describe, expect, it } from "vitest";
import { OFFENSE_TYPES } from "../../pages/mapLogic.ts";
import {
  CAMPUS_CENTERS,
  INCIDENT_OPTIONS,
  OUTDOOR_LOCATION,
  QUICK_REPORT_TIMEFRAME,
  SURVEY_BUILDINGS,
  SURVEY_VERSION,
  autoBuilding,
  buildQuickReport,
  describeLocation,
  distanceMeters,
  formatCampus,
  isWithinServiceArea,
  nearestBuildings,
  nearestCampus,
  normaliseBuildings,
  reportsToAreaPoints,
  roundCoordinate,
  toCampusKey,
  validateSurvey,
  type QuickSurveyForm,
} from "./surveyLogic.ts";

const HESBURGH = { latitude: 41.7023892, longitude: -86.2341526 };
const CHICAGO = { latitude: 41.8781, longitude: -87.6298 };
// Open field south of campus: inside the map bounds, far from any building.
const FIELD = { latitude: 41.66, longitude: -86.21 };

const hesburgh = SURVEY_BUILDINGS.find((b) => b.name === "Hesburgh Library")!;

function validForm(overrides: Partial<QuickSurveyForm> = {}): QuickSurveyForm {
  return {
    point: HESBURGH,
    locationSource: "pin",
    building: hesburgh,
    offenseType: "verbal-aggression",
    individualsInvolved: null,
    additionalInfo: "",
    ...overrides,
  };
}

describe("geometry", () => {
  it("measures zero between identical points and ~111 km per degree of latitude", () => {
    expect(distanceMeters(HESBURGH, HESBURGH)).toBe(0);
    const oneDegree = distanceMeters(
      { latitude: 41, longitude: -86 },
      { latitude: 42, longitude: -86 }
    );
    expect(oneDegree).toBeGreaterThan(110_000);
    expect(oneDegree).toBeLessThan(112_500);
  });

  it("knows the tri-campus service area", () => {
    expect(isWithinServiceArea(HESBURGH)).toBe(true);
    expect(isWithinServiceArea(CHICAGO)).toBe(false);
    expect(isWithinServiceArea({ latitude: NaN, longitude: -86.23 })).toBe(false);
  });

  it("rounds coordinates to ~11 m so the exact spot is not stored", () => {
    expect(roundCoordinate(41.70238921)).toBe(41.7024);
    expect(roundCoordinate(-86.23415261)).toBe(-86.2342);
  });

  it("picks the nearest campus", () => {
    expect(nearestCampus(HESBURGH)).toBe("Notre-Dame");
    expect(nearestCampus(CAMPUS_CENTERS["Saint-Marys"])).toBe("Saint-Marys");
  });
});

describe("buildings", () => {
  it("normalises the inconsistent type/buildingType/id fields", () => {
    const [b] = normaliseBuildings([
      { name: "Law School", latitude: 1, longitude: 2, buildingType: "Academic Buildings", location: "Notre Dame" },
    ]);
    expect(b).toEqual({
      id: "law-school",
      name: "Law School",
      latitude: 1,
      longitude: 2,
      type: "Academic Buildings",
      campus: "Notre-Dame",
    });
  });

  it("drops entries without usable coordinates", () => {
    expect(
      normaliseBuildings([
        { name: "Nowhere", latitude: NaN, longitude: 0, location: "Notre Dame" },
      ])
    ).toEqual([]);
  });

  it("maps building locations to the campus keys used across the app", () => {
    expect(toCampusKey("Notre Dame")).toBe("Notre-Dame");
    expect(toCampusKey("Holy Cross")).toBe("Holy-Cross");
    expect(toCampusKey("Saint Mary's")).toBe("Saint-Marys");
    expect(formatCampus("Saint-Marys")).toBe("Saint Mary's");
  });

  it("loads every building in locations.ts with a type and campus", () => {
    expect(SURVEY_BUILDINGS.length).toBeGreaterThan(30);
    for (const b of SURVEY_BUILDINGS) {
      expect(b.type).toBeTruthy();
      expect(Object.keys(CAMPUS_CENTERS)).toContain(b.campus);
    }
  });

  it("snaps a pin on a building to that building", () => {
    expect(autoBuilding(HESBURGH)?.name).toBe("Hesburgh Library");
  });

  it("does not snap a pin that is far from every building", () => {
    expect(autoBuilding(FIELD)).toBeNull();
  });

  it("lists nearby buildings nearest-first, de-duplicated and limited", () => {
    const nearby = nearestBuildings(HESBURGH, SURVEY_BUILDINGS, 3, 1000);
    expect(nearby).toHaveLength(3);
    expect(nearby[0].building.name).toBe("Hesburgh Library");
    const distances = nearby.map((n) => n.distance);
    expect([...distances].sort((a, b) => a - b)).toEqual(distances);
    expect(new Set(nearby.map((n) => n.building.name)).size).toBe(3);
  });
});

describe("describeLocation", () => {
  it("fills the legacy fields from a building so /map can place the report", () => {
    expect(describeLocation(HESBURGH, hesburgh)).toEqual({
      campus: "Notre-Dame",
      location: "Academic Buildings",
      specificLocation: "Hesburgh Library",
    });
  });

  it("falls back to the nearest campus and an outdoor location", () => {
    expect(describeLocation(FIELD, null)).toEqual({
      campus: "Notre-Dame",
      location: OUTDOOR_LOCATION,
      specificLocation: "",
    });
  });
});

describe("incident options", () => {
  it("uses exactly the offense types /map understands", () => {
    expect(INCIDENT_OPTIONS.map((o) => o.value).sort()).toEqual(
      [...OFFENSE_TYPES].sort()
    );
  });
});

describe("validateSurvey", () => {
  it("accepts a minimal report: a location and a type", () => {
    expect(validateSurvey(validForm())).toEqual({});
  });

  it("requires a location", () => {
    expect(validateSurvey(validForm({ point: null, locationSource: null })).location).toBeTruthy();
  });

  it("rejects a location outside the campus area", () => {
    expect(validateSurvey(validForm({ point: CHICAGO })).location).toMatch(/outside/);
  });

  it("requires a known incident type", () => {
    expect(validateSurvey(validForm({ offenseType: "" })).offenseType).toBeTruthy();
    expect(validateSurvey(validForm({ offenseType: "made-up" })).offenseType).toBeTruthy();
  });

  it("treats people involved as optional but checks it when given", () => {
    expect(validateSurvey(validForm({ individualsInvolved: 3 }))).toEqual({});
    expect(validateSurvey(validForm({ individualsInvolved: -1 })).individualsInvolved).toBeTruthy();
    expect(validateSurvey(validForm({ individualsInvolved: 2.5 })).individualsInvolved).toBeTruthy();
    expect(validateSurvey(validForm({ individualsInvolved: 500 })).individualsInvolved).toBeTruthy();
  });

  it("caps the details length", () => {
    expect(validateSurvey(validForm({ additionalInfo: "x".repeat(1001) })).additionalInfo).toBeTruthy();
  });
});

describe("buildQuickReport", () => {
  const createdAt = { __serverTimestamp: true } as never;

  it("produces a document compatible with the shared report schema", () => {
    const report = buildQuickReport(
      validForm({
        point: { latitude: 41.70238921, longitude: -86.23415261 },
        individualsInvolved: 2,
        additionalInfo: "  loud argument  ",
      }),
      "token",
      createdAt
    );

    expect(report).toEqual({
      userID: "",
      campus: "Notre-Dame",
      location: "Academic Buildings",
      specificLocation: "Hesburgh Library",
      offenseTypes: ["verbal-aggression"],
      individualsInvolved: 2,
      time: QUICK_REPORT_TIMEFRAME,
      additionalInfo: "loud argument",
      latitude: 41.7024,
      longitude: -86.2342,
      locationSource: "pin",
      surveyVersion: SURVEY_VERSION,
      recaptchaToken: "token",
      createdAt,
    });
  });

  it("defaults people involved to 0 like the original survey", () => {
    expect(buildQuickReport(validForm(), "t", createdAt).individualsInvolved).toBe(0);
  });

  it("refuses to build an invalid report", () => {
    expect(() => buildQuickReport(validForm({ offenseType: "" }), "t", createdAt)).toThrow();
  });
});

describe("reportsToAreaPoints", () => {
  it("uses stored coordinates, then the named building, and skips the rest", () => {
    const points = reportsToAreaPoints([
      { latitude: 41.7, longitude: -86.24 },
      { specificLocation: "Hesburgh Library" },
      { specificLocation: "Unknown Place" },
      { latitude: CHICAGO.latitude, longitude: CHICAGO.longitude },
      {},
    ]);
    expect(points).toEqual([
      { latitude: 41.7, longitude: -86.24 },
      { latitude: hesburgh.latitude, longitude: hesburgh.longitude },
    ]);
  });
});
