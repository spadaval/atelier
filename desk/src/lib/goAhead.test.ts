import { describe, expect, it } from "vitest";
import { goAheadView, goAheadWords, offersGoAhead, owedLines, type Authorization } from "./goAhead";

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

describe("the go-ahead form across page updates", () => {
  const a1 = "a".repeat(40);
  const b1 = "b".repeat(40);
  const c1 = "c".repeat(40);
  const at = (commit: string, go_ahead = "missing"): Authorization => ({ ...missing, commit, go_ahead });

  it("is open for the plan it was opened for, and closes when the page reads a newer plan, offering the go-ahead afresh", () => {
    expect(goAheadView({ state: "confirming", for: a1 }, at(a1))).toEqual({ offer: false, open: true, moved: false, result: false });
    expect(goAheadView({ state: "confirming", for: a1 }, at(b1))).toEqual({ offer: true, open: false, moved: true, result: false });
  });

  it("keeps a go-ahead already sent pending, with no new offer, while the page reads a newer plan", () => {
    expect(goAheadView({ state: "sending", for: a1 }, at(b1))).toEqual({ offer: false, open: true, moved: false, result: false });
  });

  it("shows a done go-ahead while the page reads its commit, and offers another once the plan changes and it is stale", () => {
    const done = { state: "answered" as const, for: a1, response: { result: "done" as const, text: "Recorded.", paths: [], commit: b1 } };
    expect(goAheadView(done, at(b1, "covered"))).toEqual({ offer: false, open: false, moved: false, result: true });
    expect(goAheadView(done, at(c1, "stale"))).toEqual({ offer: true, open: false, moved: false, result: false });
  });

  it("shows a refusal only for the plan it was refused for", () => {
    const refused = { state: "answered" as const, for: a1, response: { result: "refused" as const, rules: [], text: "Moved.", next: null } };
    expect(goAheadView(refused, at(a1)).result).toBe(true);
    expect(goAheadView(refused, at(b1)).result).toBe(false);
    expect(goAheadView({ state: "failed", for: a1, error: "No." }, at(b1)).result).toBe(false);
  });
});
