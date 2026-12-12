import { describe, expect, it } from "vitest";
import type { MissionPage } from "../api/MissionPage";
import type { ServedPlanStanding } from "../served";
import { goAheadView, offersGoAhead, planStanding, type GoAheadPage } from "./goAhead";

const human = { kind: "refused", reason: "no go-ahead", resolver: "human" as const, decision: true, message: "the human's go-ahead" };
const standing = (more: Partial<ServedPlanStanding> = {}): ServedPlanStanding =>
  ({ branch: "t-p9", amendment: false, round: 1, reviews: [], counted: 0, required: 2, fixed: 0, declined: [], unanswered: [], changed: [], ready: false, head: "a".repeat(40), go_ahead: { state: "missing", covers: ["Why"], covering: null }, requirements: [human], ...more }) as ServedPlanStanding;
const page = (s: ServedPlanStanding[], more: Partial<GoAheadPage> = {}): GoAheadPage =>
  ({ mission: { id: "t-p9", state: "proposed", branch: "t-p9" }, plan_changes: s, can_authorize: true, ...more }) as unknown as GoAheadPage;

describe("the go-ahead's source", () => {
  it("is the served standing of the plan's own branch, read at its head", () => {
    const own = standing();
    expect(planStanding(page([standing({ branch: "t-other" }), own]))).toBe(own);
  });

  it("is absent on a page from a service that serves no go-ahead or head, and on a plan that is not proposed", () => {
    expect(planStanding(page([standing({ go_ahead: undefined })]))).toBeNull();
    expect(planStanding(page([standing({ head: undefined })]))).toBeNull();
    expect(planStanding({ ...page([standing()]), mission: { id: "t-p9", state: "open", branch: null } } as unknown as MissionPage)).toBeNull();
  });

  it("is offered where the service can record one and the merge waits on the human", () => {
    const s = standing();
    expect(offersGoAhead(page([s]), s)).toBe(true);
    expect(offersGoAhead(page([s], { can_authorize: false }), s)).toBe(false);
    expect(offersGoAhead(page([s], { can_authorize: undefined }), s)).toBe(false);
    const covered = standing({ go_ahead: { state: "covered", covers: ["Why"], covering: null }, requirements: [] });
    expect(offersGoAhead(page([covered]), covered)).toBe(false);
  });
});

describe("the go-ahead form across page updates", () => {
  const a1 = "a".repeat(40);
  const b1 = "b".repeat(40);
  const c1 = "c".repeat(40);

  it("is open for the plan it was opened for, and closes when the page reads a newer plan, offering the go-ahead afresh", () => {
    expect(goAheadView({ state: "confirming", for: a1 }, a1, true)).toEqual({ offer: false, open: true, moved: false, result: false });
    expect(goAheadView({ state: "confirming", for: a1 }, b1, true)).toEqual({ offer: true, open: false, moved: true, result: false });
  });

  it("keeps a go-ahead already sent pending, with no new offer, while the page reads a newer plan", () => {
    expect(goAheadView({ state: "sending", for: a1 }, b1, true)).toEqual({ offer: false, open: true, moved: false, result: false });
  });

  it("shows a done go-ahead while the page reads its commit, and offers another once the plan changes and it is stale", () => {
    const done = { state: "answered" as const, for: a1, response: { result: "done" as const, text: "Recorded.", paths: [], commit: b1 } };
    expect(goAheadView(done, b1, false)).toEqual({ offer: false, open: false, moved: false, result: true });
    expect(goAheadView(done, c1, true)).toEqual({ offer: true, open: false, moved: false, result: false });
  });

  it("shows a refusal only for the plan it was refused for", () => {
    const refused = { state: "answered" as const, for: a1, response: { result: "refused" as const, rules: [], text: "Moved.", next: null } };
    expect(goAheadView(refused, a1, true).result).toBe(true);
    expect(goAheadView(refused, b1, true).result).toBe(false);
    expect(goAheadView({ state: "failed", for: a1, error: "No." }, b1, true).result).toBe(false);
  });
});
