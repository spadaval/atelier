import { describe, expect, it } from "vitest";
import type { PlanStanding } from "@atelier/api/PlanStanding";
import type { MissionPage } from "@atelier/api/MissionPage";
import { MERGE_RULE, otherRequirements, proposalWords, standingCounts, standingWords } from "./plan";

/** A standing on which only what `more` sets is owed. */
function standing(more: Partial<PlanStanding> = {}): PlanStanding {
  return {
    branch: "demo-pppp",
    amendment: false,
    round: 1,
    reviews: [],
    counted: 0,
    required: 2,
    fixed: 0,
    declined: [],
    unanswered: [],
    changed: [],
    ready: false,
    head: "a".repeat(40),
    requirements: [],
    ...more,
  };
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

describe("what a plan still owes", () => {
  it("is ready on its reviews and answers alone, and never waits for the human", () => {
    expect(standingWords(standing({ counted: 2, ready: true }))).toBe("ready to merge");
    expect(`${MERGE_RULE} ${proposalWords({ mission: { branch: "demo-pppp" }, plan_changes: [] } as unknown as MissionPage)}`).not.toMatch(/\byour?\b/i);
  });

  it("names a requirement the counts and answers do not already say, in the model's words", () => {
    const own = { kind: "refused", reason: "planner reviews", resolver: "reviewer" as const, decision: false, message: "plan review 1-aaaa is by its planner" };
    const s = standing({ counted: 2, requirements: [own] });
    expect(standingWords(s)).toBe("waits for 1 other requirement");
    expect(otherRequirements(s)).toEqual([own.message]);
    expect(otherRequirements(standing({ counted: 1, requirements: [{ ...own, reason: "too few plan reviews" }] }))).toEqual([]);
  });
});
