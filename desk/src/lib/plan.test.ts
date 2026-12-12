import { describe, expect, it } from "vitest";
import type { PlanStanding } from "../api/PlanStanding";
import type { MissionPage } from "../api/MissionPage";
import type { ProposedRepo } from "../api/ProposedRepo";
import type { ServedPlanStanding } from "../served";
import { goAheadWords, mergeRule, otherRequirements, proposalWords, standingCounts, standingWords } from "./plan";

function standing(more: Partial<PlanStanding> = {}): PlanStanding {
  return { branch: "demo-pppp", amendment: false, round: 1, reviews: [], counted: 0, required: 2, fixed: 0, declined: [], unanswered: [], changed: [], ready: false, ...more };
}
const finding = (name: string) => ({ name, title: name });

describe("a plan change's standing", () => {
  it("says what the merge waits for: reviews, answers, or both", () => {
    expect(standingWords(standing())).toBe("waits for 2 more reviews");
    expect(standingWords(standing({ counted: 1, unanswered: [finding("1-aaaa.1")] }))).toBe("waits for 1 more review and 1 answer");
    expect(standingWords(standing({ counted: 2, unanswered: [finding("1-aaaa.1"), finding("1-aaaa.2")] }))).toBe("waits for 2 answers");
  });

  it("is ready when the server says so, an amendment on its one review", () => {
    expect(standingWords(standing({ amendment: true, required: 1, counted: 1, ready: true }))).toBe("ready to merge");
  });

  it("says a change merge refuses on its branch cannot merge there, whatever its reviews", () => {
    expect(standingWords(standing({ amendment: true, required: 1, counted: 1, refused: "It is on the branch of item demo-aaaa." }))).toBe("cannot merge from this branch");
    expect(standingWords(standing({ counted: 2 }))).toBe("not ready to merge");
  });

  it("tells a proposed plan what its merge waits for by the branch its page is read from", () => {
    const page = (branch: string, changes: PlanStanding[]) => ({ mission: { branch }, plan_changes: changes }) as MissionPage;
    const waits = "It merges once two reviewers have given a verdict on its first round and its planner has answered each finding they asked to fix, and its items start after that.";
    expect(proposalWords(page("demo-pppp", []))).toBe(waits);
    expect(proposalWords(page("demo-pppp", [standing({ counted: 1 })]))).toBe(waits);
    expect(proposalWords(page("demo-pppp", [standing({ counted: 2, ready: true })]))).toBe("Its reviews and its planner's answers are complete, so it can merge now, and its items start after that.");
    // On an item's branch two verdicts count and merge refuses it all the same: no review merges it there.
    const refused = standing({ branch: "demo-i001", counted: 2, refused: "It is on the branch of item demo-i001." });
    expect(proposalWords(page("demo-i001", [refused]))).toBe("It is on the branch of item demo-i001.");
    // Another branch's standing, ready or refused, is not this page's.
    expect(proposalWords(page("demo-pppp", [refused, standing({ counted: 1 })]))).toBe(waits);
  });

  it("counts the verdicts, and the round's fix-now findings by what became of each", () => {
    expect(standingCounts(standing({ counted: 1 }))).toBe("1 of 2 verdicts counted");
    const answered = standing({ counted: 2, fixed: 2, declined: [{ ...finding("1-aaaa.3"), reason: "No" }], unanswered: [finding("1-aaaa.4")] });
    expect(standingCounts(answered)).toBe("2 of 2 verdicts counted, its 4 findings: 2 fixed, 1 declined, 1 unanswered");
    expect(standingCounts(standing({ counted: 2, fixed: 1 }))).toBe("2 of 2 verdicts counted, its finding: 1 fixed");
  });
});

// The TypeScript service serves the human's go-ahead and what is owed (desk/src/served.ts);
// the Rust service sends neither, and the words fall back to the rule without it (atelier-uzmq).
describe("a plan's go-ahead", () => {
  const covers = ["Why", "Outcome", "Success criteria", "Scope", "Authority"];
  const human = { kind: "refused", reason: "no go-ahead", resolver: "human" as const, decision: true, message: "the human has not given a go-ahead" };
  const served = (state: NonNullable<ServedPlanStanding["go_ahead"]>["state"], more: Partial<ServedPlanStanding> = {}): ServedPlanStanding =>
    standing({ counted: 2, go_ahead: { state, covers, covering: null }, requirements: state === "missing" || state === "stale" ? [human] : [], ...more } as Partial<PlanStanding>);
  const page = (s: ServedPlanStanding) => ({ mission: { branch: "demo-pppp" }, plan_changes: [s] }) as MissionPage;

  it("never says a plan merges without the human's go-ahead", () => {
    const words = proposalWords(page(served("missing")));
    expect(words).toContain("you have given your go-ahead on the plan as it stands");
    expect(words).toContain("It has no go-ahead from you yet, which must cover its Why, Outcome, Success criteria, Scope and Authority.");
    expect(words).not.toContain("can merge now");
    // Reviews and answers complete, go-ahead missing: the tag waits for it, where the old words said ready.
    expect(standingWords(served("missing"))).toBe("waits for your go-ahead");
    expect(standingWords(served("stale", { counted: 1 }))).toBe("waits for 1 more review and your go-ahead");
  });

  it("says what the go-ahead covers, and when it was given", () => {
    const given = served("covered", { ready: true, go_ahead: { state: "covered", covers, covering: { from: "human", commit: "c", relayed_by: null, at: "2026-11-11T10:00:00Z", direction: "go" } } });
    expect(goAheadWords(given)).toMatch(/^Your go-ahead of .+ covers its Why, Outcome, Success criteria, Scope and Authority as they stand\.$/);
    expect(proposalWords(page(given))).toBe("Its reviews, its planner's answers and your go-ahead are complete, so it can merge now, and its items start after that.");
    expect(standingWords(given)).toBe("ready to merge");
    expect(goAheadWords(served("stale"))).toBe("Your go-ahead covers an earlier version of its Why, Outcome, Success criteria, Scope and Authority, so it needs a new one.");
    expect(goAheadWords(served("not needed", { amendment: true, go_ahead: { state: "not needed", covers: [], covering: null } }))).toBe("It changes nothing a go-ahead covers, so it needs none.");
    expect(goAheadWords(standing())).toBeNull();
  });

  it("names what is still owed beyond reviews, answers and the go-ahead, in the model's words", () => {
    // Reviews in and the go-ahead covering it, but a go-ahead line does not read: the old words said only "not ready to merge".
    const broken = { kind: "refused", reason: "invalid input", resolver: "planner" as const, decision: false, message: "`- Broken authorization` is not a go-ahead line" };
    const s = served("covered", { requirements: [broken] });
    expect(standingWords(s)).toBe("waits for 1 other requirement");
    expect(otherRequirements(s)).toEqual([broken.message]);
    // What the counts and the go-ahead already say is not repeated.
    expect(otherRequirements(served("missing", { counted: 1, requirements: [human, { ...broken, reason: "too few plan reviews", resolver: "reviewer" }] }))).toEqual([]);
    expect(otherRequirements(standing())).toEqual([]);
  });

  it("states the merge rule with the go-ahead only where the service reads it", () => {
    const repo = (s: PlanStanding | null) => ({ plans: [{ standing: s }] }) as ProposedRepo;
    expect(mergeRule([repo(served("missing"))])).toContain("your go-ahead");
    expect(mergeRule([repo(standing()), repo(null)])).not.toContain("go-ahead");
  });
});
