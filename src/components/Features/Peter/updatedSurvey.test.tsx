// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const addDoc = vi.hoisted(() =>
  vi.fn(async (_ref: unknown, _data: unknown) => ({ id: "quick-report-id" }))
);
const getDocs = vi.hoisted(() => vi.fn(async () => ({ docs: [] })));
const executeRecaptcha = vi.hoisted(() => vi.fn(async () => "test-recaptcha-token"));
const withConverter = vi.hoisted(() => vi.fn(() => ({ __ref: "reports" })));

vi.mock("firebase/firestore", () => ({
  collection: vi.fn(() => ({ withConverter })),
  addDoc,
  getDocs,
  serverTimestamp: vi.fn(() => ({ __serverTimestamp: true })),
}));

vi.mock("../../../config/firebase.ts", () => ({ db: {} }));

vi.mock("react-google-recaptcha-v3", () => ({
  useGoogleReCaptcha: () => ({ executeRecaptcha }),
}));

// MapTiler needs WebGL, which jsdom lacks. The stub exposes the same contract
// (value / onChange / areaPoints) so the form logic is still exercised.
vi.mock("./LocationPicker.tsx", () => ({
  default: ({ onChange }: { onChange: (p: unknown, s: string) => void }) => (
    <div>
      <button
        type="button"
        onClick={() => onChange({ latitude: 41.7023892, longitude: -86.2341526 }, "pin")}
      >
        Drop pin at library
      </button>
      <button
        type="button"
        onClick={() => onChange({ latitude: 41.66, longitude: -86.21 }, "gps")}
      >
        Drop pin in field
      </button>
    </div>
  ),
}));

import UpdatedSurvey from "./updatedSurvey.tsx";

const submitButton = () => screen.getByRole("button", { name: /send anonymous report/i });
const lastPayload = () => addDoc.mock.calls.at(-1)![1] as Record<string, unknown>;

describe("UpdatedSurvey", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  });

  it("has no timeframe question", () => {
    render(<UpdatedSurvey />);
    expect(screen.queryByText(/when did this occur/i)).toBeNull();
  });

  it("shows every incident type on one screen", () => {
    render(<UpdatedSurvey />);
    expect(screen.getAllByRole("radio")).toHaveLength(5);
  });

  it("asks for location and type before submitting", async () => {
    const user = userEvent.setup();
    render(<UpdatedSurvey />);

    await user.click(submitButton());

    expect(screen.getByText(/mark where it happened/i)).toBeInTheDocument();
    expect(screen.getByText(/what kind of incident/i)).toBeInTheDocument();
    expect(addDoc).not.toHaveBeenCalled();
  });

  it("submits a map-pinned report in two taps", async () => {
    const user = userEvent.setup();
    render(<UpdatedSurvey />);

    await user.click(screen.getByRole("button", { name: /drop pin at library/i }));
    expect(screen.getByText("Hesburgh Library", { selector: "strong" })).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: /verbal/i }));
    await user.click(submitButton());

    await screen.findByText(/report sent/i);
    expect(screen.getByText("quick-report-id")).toBeInTheDocument();
    expect(executeRecaptcha).toHaveBeenCalledWith("submit_report");
    expect(lastPayload()).toMatchObject({
      campus: "Notre-Dame",
      location: "Academic Buildings",
      specificLocation: "Hesburgh Library",
      offenseTypes: ["verbal-aggression"],
      time: "within-24-hours",
      latitude: 41.7024,
      longitude: -86.2342,
      locationSource: "pin",
      recaptchaToken: "test-recaptcha-token",
    });
  });

  it("lets the reporter correct the snapped building", async () => {
    const user = userEvent.setup();
    render(<UpdatedSurvey />);

    await user.click(screen.getByRole("button", { name: /drop pin at library/i }));
    await user.click(screen.getByRole("button", { name: /^outdoors$/i }));
    await user.click(screen.getByRole("radio", { name: /physical/i }));
    await user.click(submitButton());

    await screen.findByText(/report sent/i);
    expect(lastPayload()).toMatchObject({
      location: "Outdoor Area",
      specificLocation: "",
    });
  });

  it("records pins away from buildings as outdoor locations", async () => {
    const user = userEvent.setup();
    render(<UpdatedSurvey />);

    await user.click(screen.getByRole("button", { name: /drop pin in field/i }));
    expect(screen.getByText(/outdoors \/ not at a building/i)).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: /uncomfortable/i }));
    await user.click(submitButton());

    await screen.findByText(/report sent/i);
    expect(lastPayload()).toMatchObject({
      campus: "Notre-Dame",
      location: "Outdoor Area",
      locationSource: "gps",
    });
  });

  it("works without the map via the building list", async () => {
    const user = userEvent.setup();
    render(<UpdatedSurvey />);

    await user.selectOptions(screen.getByLabelText("Building"), "hesburgh-library");
    await user.click(screen.getByRole("radio", { name: /discrimination/i }));
    await user.click(submitButton());

    await screen.findByText(/report sent/i);
    expect(lastPayload()).toMatchObject({
      specificLocation: "Hesburgh Library",
      locationSource: "list",
    });
  });

  it("includes the optional details when given", async () => {
    const user = userEvent.setup();
    render(<UpdatedSurvey />);

    await user.click(screen.getByRole("button", { name: /drop pin at library/i }));
    await user.click(screen.getByRole("radio", { name: /verbal/i }));
    await user.click(screen.getByText(/add details/i));
    await user.click(screen.getByRole("button", { name: /more people/i }));
    await user.click(screen.getByRole("button", { name: /more people/i }));
    await user.type(screen.getByLabelText(/anything else/i), "Group yelling");
    await user.click(submitButton());

    await screen.findByText(/report sent/i);
    expect(lastPayload()).toMatchObject({
      individualsInvolved: 2,
      additionalInfo: "Group yelling",
    });
  });

  it("keeps the form and shows an error when the write fails", async () => {
    addDoc.mockRejectedValueOnce(new Error("offline"));
    const user = userEvent.setup();
    render(<UpdatedSurvey />);

    await user.click(screen.getByRole("button", { name: /drop pin at library/i }));
    await user.click(screen.getByRole("radio", { name: /verbal/i }));
    await user.click(submitButton());

    await waitFor(() =>
      expect(screen.getByText(/couldn't be sent/i)).toBeInTheDocument()
    );
    expect(screen.getByRole("radio", { name: /verbal/i })).toBeChecked();
  });

  it("starts a fresh report after success", async () => {
    const user = userEvent.setup();
    render(<UpdatedSurvey />);

    await user.click(screen.getByRole("button", { name: /drop pin at library/i }));
    await user.click(screen.getByRole("radio", { name: /verbal/i }));
    await user.click(submitButton());
    await user.click(await screen.findByRole("button", { name: /make another report/i }));

    expect(screen.getByRole("radio", { name: /verbal/i })).not.toBeChecked();
  });
});
