import { describe, expect, it } from "vitest";
import type { PlanStanding } from "../api/PlanStanding";
import { standingCounts, standingWords } from "./plan";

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

  it("counts the verdicts, and the round's fix-now findings by what became of each", () => {
    expect(standingCounts(standing({ counted: 1 }))).toBe("1 of 2 verdicts counted");
    const answered = standing({ counted: 2, fixed: 2, declined: [{ ...finding("1-aaaa.3"), reason: "No" }], unanswered: [finding("1-aaaa.4")] });
    expect(standingCounts(answered)).toBe("2 of 2 verdicts counted, its 4 findings: 2 fixed, 1 declined, 1 unanswered");
    expect(standingCounts(standing({ counted: 2, fixed: 1 }))).toBe("2 of 2 verdicts counted, its finding: 1 fixed");
  });
});
