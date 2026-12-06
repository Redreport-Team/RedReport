// Updated Survey: Peter Ryan (reviewer: Gaspar Larrain)
//
// A condensed, single-page version of the report form for reports made in the
// moment. Compared with pages/Report.tsx it:
//   1. replaces the campus / building-type / building-name boxes with a map
//      pin (device location or tap), snapped to the nearest known building;
//   2. fits the incident categories onto one screen as compact chips;
//   3. drops the timeframe question (a quick report is made as it happens);
//   4. folds the optional fields away so only two choices are required.
//
// See updatedSurvey.md for the design notes.
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  addDoc,
  collection,
  getDocs,
  serverTimestamp,
} from "firebase/firestore";
import { useGoogleReCaptcha } from "react-google-recaptcha-v3";
import { db } from "../../../config/firebase.ts";
import { Recapctcha } from "../../../config/recaptcha.tsx";
import Navigation from "../../UI/Navigation.tsx";
import LocationPicker from "./LocationPicker.tsx";
import {
  INCIDENT_OPTIONS,
  MAX_DETAILS_LENGTH,
  MAX_INDIVIDUALS,
  SURVEY_BUILDINGS,
  autoBuilding,
  buildQuickReport,
  describeLocation,
  formatCampus,
  nearestBuildings,
  quickReportConverter,
  reportsToAreaPoints,
  validateSurvey,
  type AreaSourceReport,
  type LatLng,
  type LocationSource,
  type QuickSurveyForm,
  type SurveyBuilding,
} from "./surveyLogic.ts";
import "./updatedSurvey.css";

/** "auto" = nearest building, "none" = not at a building, else a building id. */
type BuildingChoice = "auto" | "none" | string;

/** Building list for the no-map fallback, grouped "Campus · Type". */
const BUILDING_GROUPS: [string, SurveyBuilding[]][] = Object.entries(
  SURVEY_BUILDINGS.reduce<Record<string, SurveyBuilding[]>>((groups, b) => {
    const key = `${formatCampus(b.campus)} · ${b.type}`;
    (groups[key] ??= []).push(b);
    return groups;
  }, {})
);

const findBuilding = (id: string) => SURVEY_BUILDINGS.find((b) => b.id === id) ?? null;

function UpdatedSurvey() {
  const [point, setPoint] = useState<LatLng | null>(null);
  const [locationSource, setLocationSource] = useState<LocationSource | null>(null);
  const [buildingChoice, setBuildingChoice] = useState<BuildingChoice>("auto");
  const [offenseType, setOffenseType] = useState("");
  const [individuals, setIndividuals] = useState<number | null>(null);
  const [additionalInfo, setAdditionalInfo] = useState("");

  const [attempted, setAttempted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [reportId, setReportId] = useState("");
  const [areaPoints, setAreaPoints] = useState<LatLng[]>([]);

  const locationRef = useRef<HTMLElement | null>(null);
  const typeRef = useRef<HTMLFieldSetElement | null>(null);
  const detailsRef = useRef<HTMLDetailsElement | null>(null);

  const { executeRecaptcha } = useGoogleReCaptcha();

  // Context heatmap: where have reports been made? Non-critical, so a failed
  // read just leaves the map without shading.
  useEffect(() => {
    let cancelled = false;
    getDocs(collection(db, "reports"))
      .then((snapshot) => {
        if (cancelled) return;
        const reports = snapshot.docs.map((d) => d.data() as AreaSourceReport);
        setAreaPoints(reportsToAreaPoints(reports));
      })
      .catch((error) => {
        console.warn("Could not load report areas for the map:", error);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const building = useMemo<SurveyBuilding | null>(() => {
    if (!point) return null;
    if (buildingChoice === "auto") return autoBuilding(point);
    if (buildingChoice === "none") return null;
    return findBuilding(buildingChoice);
  }, [point, buildingChoice]);

  const nearby = useMemo(() => (point ? nearestBuildings(point) : []), [point]);

  const form: QuickSurveyForm = {
    point,
    locationSource,
    building,
    offenseType,
    individualsInvolved: individuals,
    additionalInfo,
  };
  const errors = attempted ? validateSurvey(form) : {};
  const isComplete = Boolean(point && offenseType);

  const handlePointChange = (next: LatLng, source: LocationSource) => {
    setPoint(next);
    setLocationSource(source);
    setBuildingChoice("auto");
  };

  const handleListPick = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const picked = findBuilding(e.target.value);
    if (!picked) return;
    setPoint({ latitude: picked.latitude, longitude: picked.longitude });
    setLocationSource("list");
    setBuildingChoice(picked.id);
  };

  const handleIndividualsInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    if (raw === "") return setIndividuals(null);
    const n = Number(raw);
    setIndividuals(Number.isFinite(n) ? n : null);
  };

  const stepIndividuals = (delta: number) => {
    setIndividuals((prev) => {
      const next = (prev ?? 0) + delta;
      return Math.min(MAX_INDIVIDUALS, Math.max(0, next));
    });
  };

  const resetForm = () => {
    setPoint(null);
    setLocationSource(null);
    setBuildingChoice("auto");
    setOffenseType("");
    setIndividuals(null);
    setAdditionalInfo("");
    setAttempted(false);
    setSubmitError("");
    setReportId("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAttempted(true);
    setSubmitError("");

    const found = validateSurvey(form);
    if (found.location) return locationRef.current?.scrollIntoView({ behavior: "smooth" });
    if (found.offenseType) return typeRef.current?.scrollIntoView({ behavior: "smooth" });
    if (found.individualsInvolved || found.additionalInfo) {
      if (detailsRef.current) detailsRef.current.open = true;
      return;
    }

    if (!executeRecaptcha) {
      setSubmitError("Security check is still loading. Please try again in a moment.");
      return;
    }

    setIsSubmitting(true);
    try {
      const token = await executeRecaptcha("submit_report");
      if (!token) throw new Error("Failed to generate security token");

      const payload = buildQuickReport(form, token, serverTimestamp());
      const docRef = await addDoc(
        collection(db, "reports").withConverter(quickReportConverter),
        payload
      );
      setReportId(docRef.id);
      window.scrollTo?.({ top: 0, behavior: "smooth" });
    } catch (error) {
      console.error("Quick report submit failed:", error);
      setSubmitError(
        "Your report couldn't be sent. Check your connection and try again."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  if (reportId) {
    return (
      <>
        <Navigation />
        <main className="qs-page">
          <section className="qs-card qs-success" aria-live="polite">
            <div className="qs-success-icon" aria-hidden="true">✓</div>
            <h1>Report sent</h1>
            <p>
              Thank you. Your report is anonymous and helps make campus safer
              for everyone.
            </p>
            <p className="qs-report-id">
              Report ID: <code>{reportId}</code>
            </p>
            <div className="qs-success-actions">
              <a className="qs-btn qs-btn-secondary" href="/map">
                View the safety map
              </a>
              <button type="button" className="qs-btn qs-btn-primary" onClick={resetForm}>
                Make another report
              </button>
            </div>
            <p className="qs-help">
              In immediate danger? Call <strong>911</strong> or NDPD at{" "}
              <strong>574-631-5555</strong>.
            </p>
          </section>
        </main>
      </>
    );
  }

  const resolved = point ? describeLocation(point, building) : null;

  return (
    <>
      <Navigation />
      <main className="qs-page">
        <header className="qs-header">
          <h1>
            Quick <span className="qs-highlight">Report</span>
          </h1>
          <p>
            Two taps: where it happened and what happened. Anonymous, with no
            names and nothing that identifies you.
          </p>
        </header>

        <form className="qs-form" onSubmit={handleSubmit} noValidate>
          {/* 1. Where */}
          <section
            ref={locationRef}
            className={`qs-card${errors.location ? " qs-invalid" : ""}`}
            aria-labelledby="qs-where"
          >
            <h2 id="qs-where">
              <span className="qs-step">1</span> Where did it happen?
            </h2>

            <LocationPicker value={point} onChange={handlePointChange} areaPoints={areaPoints} />

            {resolved && (
              <div className="qs-place" aria-live="polite">
                <span className="qs-place-pin" aria-hidden="true">📍</span>
                <span>
                  <strong>{resolved.specificLocation || "Outdoors / not at a building"}</strong>
                  <span className="qs-place-campus"> · {formatCampus(resolved.campus)}</span>
                </span>
              </div>
            )}

            {nearby.length > 0 && (
              <div className="qs-nearby" role="group" aria-label="Nearby buildings">
                <span className="qs-nearby-label">Not quite?</span>
                {nearby.map(({ building: b }) => (
                  <button
                    key={b.id}
                    type="button"
                    className={`qs-chip-sm${building?.id === b.id ? " is-selected" : ""}`}
                    aria-pressed={building?.id === b.id}
                    onClick={() => setBuildingChoice(b.id)}
                  >
                    {b.name}
                  </button>
                ))}
                <button
                  type="button"
                  className={`qs-chip-sm${point && !building ? " is-selected" : ""}`}
                  aria-pressed={Boolean(point && !building)}
                  onClick={() => setBuildingChoice("none")}
                >
                  Outdoors
                </button>
              </div>
            )}

            <details className="qs-fallback">
              <summary>Can't use the map? Choose a building</summary>
              <label htmlFor="qs-building-list" className="qs-sr-only">
                Building
              </label>
              <select
                id="qs-building-list"
                value={locationSource === "list" && building ? building.id : ""}
                onChange={handleListPick}
              >
                <option value="">Select a building</option>
                {BUILDING_GROUPS.map(([group, list]) => (
                  <optgroup key={group} label={group}>
                    {list.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </details>

            {errors.location && <p className="qs-error" role="alert">{errors.location}</p>}
          </section>

          {/* 2. What */}
          <fieldset
            ref={typeRef}
            className={`qs-card${errors.offenseType ? " qs-invalid" : ""}`}
          >
            <legend>
              <span className="qs-step">2</span> What happened?
            </legend>
            <div className="qs-chips">
              {INCIDENT_OPTIONS.map((option) => (
                <label
                  key={option.value}
                  className={`qs-chip${offenseType === option.value ? " is-selected" : ""}`}
                >
                  <input
                    type="radio"
                    name="offenseType"
                    value={option.value}
                    checked={offenseType === option.value}
                    onChange={() => setOffenseType(option.value)}
                  />
                  <strong>{option.label}</strong>
                  <small>{option.hint}</small>
                </label>
              ))}
            </div>
            {errors.offenseType && <p className="qs-error" role="alert">{errors.offenseType}</p>}
          </fieldset>

          {/* 3. Optional */}
          <details ref={detailsRef} className="qs-card qs-optional">
            <summary>
              <span className="qs-step qs-step-muted">+</span> Add details{" "}
              <span className="qs-muted">(optional)</span>
            </summary>

            <div className="qs-field">
              <label htmlFor="qs-individuals">People involved</label>
              <div className="qs-stepper">
                <button
                  type="button"
                  aria-label="Fewer people"
                  onClick={() => stepIndividuals(-1)}
                >
                  −
                </button>
                <input
                  id="qs-individuals"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={MAX_INDIVIDUALS}
                  value={individuals ?? ""}
                  placeholder="–"
                  onChange={handleIndividualsInput}
                />
                <button
                  type="button"
                  aria-label="More people"
                  onClick={() => stepIndividuals(1)}
                >
                  +
                </button>
              </div>
              {errors.individualsInvolved && (
                <p className="qs-error" role="alert">{errors.individualsInvolved}</p>
              )}
            </div>

            <div className="qs-field">
              <label htmlFor="qs-info">Anything else?</label>
              <textarea
                id="qs-info"
                value={additionalInfo}
                maxLength={MAX_DETAILS_LENGTH}
                onChange={(e) => setAdditionalInfo(e.target.value)}
                placeholder="What you saw or heard. Please don't include names."
              />
              <span className="qs-count">
                {additionalInfo.length}/{MAX_DETAILS_LENGTH}
              </span>
              {errors.additionalInfo && (
                <p className="qs-error" role="alert">{errors.additionalInfo}</p>
              )}
            </div>
          </details>

          <div className="qs-submit-bar">
            {submitError && <p className="qs-error" role="alert">{submitError}</p>}
            <button
              type="submit"
              className="qs-btn qs-btn-primary qs-btn-block"
              disabled={isSubmitting}
              aria-disabled={!isComplete || isSubmitting}
            >
              {isSubmitting ? "Sending…" : "Send anonymous report"}
            </button>
            <p className="qs-help">
              In immediate danger? Call <strong>911</strong> or NDPD at{" "}
              <strong>574-631-5555</strong>.
            </p>
            <Recapctcha />
          </div>
        </form>
      </main>
    </>
  );
}

export default UpdatedSurvey;
