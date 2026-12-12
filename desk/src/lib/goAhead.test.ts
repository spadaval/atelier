import { describe, expect, it } from "vitest";
import { goAheadWords, offersGoAhead, owedLines, type Authorization } from "./goAhead";

const owed = [
  { message: "two independent round-1 verdicts; it has 0", resolver: "reviewer", decision: false },
  { message: "the human's go-ahead for the plan as it stands", resolver: "human", decision: true },
];
const missing: Authorization = { can_record: true, commit: "a".repeat(40), go_ahead: "missing", covering: null, owed };

describe("the go-ahead", () => {
  it("is offered where the service can record one and none covers the plan", () => {
    expect(offersGoAhead(missing)).toBe(true);
    expect(offersGoAhead({ ...missing, go_ahead: "stale" })).toBe(true);
    expect(offersGoAhead({ ...missing, go_ahead: "covered" })).toBe(false);
    expect(offersGoAhead({ ...missing, can_record: false })).toBe(false);
  });

  it("is not offered on a page from a service that gives no authorization", () => {
    expect(offersGoAhead(undefined)).toBe(false);
    expect(offersGoAhead(null)).toBe(false);
  });

  it("says where it stands in words, and lists what is owed with the human's own first", () => {
    expect(goAheadWords(missing)).toBe("It has no go-ahead from you yet.");
    expect(goAheadWords({ ...missing, go_ahead: "stale" })).toContain("earlier version");
    expect(owedLines(missing)).toEqual([
      { text: "the human's go-ahead for the plan as it stands", yours: true },
      { text: "two independent round-1 verdicts; it has 0", yours: false },
    ]);
  });
});
