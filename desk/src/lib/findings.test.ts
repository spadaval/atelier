import { describe, expect, it } from "vitest";
import type { FindingRow } from "@atelier/api/FindingRow";
import type { Review } from "@atelier/api/Review";
import { findingFates, fixedInReview } from "./findings";

function finding(name: string, more: Partial<FindingRow> = {}): FindingRow {
  return { name, title: name, recommendation: "fix_now", was: null, now: null, decided: null, settlement: null, text: null, open: false, deferred: false, ...more };
}

function round(n: number, findings: FindingRow[]): Review {
  return { name: `r${n}`, round: n, commit: "abc", reviewers: [], model: null, verdict: "approve", created_at: "2026-11-11T00:00:00Z", findings, changed_since: null };
}

const fixed = (reviews: Review[]) => fixedInReview(reviews).map((f) => `${f.finding.name}@${f.fixedIn}`);
const fate = (reviews: Review[], name: string) => findingFates(reviews).get(name)?.words;
const planFate = (reviews: Review[], name: string) => findingFates(reviews, true).get(name)?.words;

describe("fixedInReview", () => {
  it("lists a fix-now finding a later round confirms fixed, once", () => {
    const reviews = [round(1, [finding("1-aaaa.1")]), round(2, [finding("2-bbbb.1", { was: "1-aaaa.1", now: "fixed" })])];
    expect(fixed(reviews)).toEqual(["1-aaaa.1@2"]);
    expect(fate(reviews, "1-aaaa.1")).toBe("Fixed, confirmed in round 2");
    expect(fate(reviews, "2-bbbb.1")).toBe("Confirms 1-aaaa.1 fixed");
  });

  it("leaves out a finding a later round withdraws, though the core no longer counts it open", () => {
    const reviews = [round(1, [finding("1-aaaa.1")]), round(2, [finding("2-bbbb.1", { was: "1-aaaa.1", now: "withdrawn" })])];
    expect(fixed(reviews)).toEqual([]);
    expect(fate(reviews, "1-aaaa.1")).toBe("Withdrawn in round 2");
  });

  it("follows a finding kept in round 2 to the round that confirms it fixed", () => {
    const reviews = [
      round(1, [finding("1-aaaa.1")]),
      round(2, [finding("2-bbbb.1", { was: "1-aaaa.1", now: "kept" })]),
      round(3, [finding("3-cccc.1", { was: "2-bbbb.1", now: "fixed" })]),
    ];
    expect(fixed(reviews)).toEqual(["1-aaaa.1@3"]);
    expect(fate(reviews, "2-bbbb.1")).toBe("Fixed, confirmed in round 3");
  });

  it("shows a kept finding nobody has carried since as open, and not fixed", () => {
    const reviews = [round(1, [finding("1-aaaa.1")]), round(2, [finding("2-bbbb.1", { was: "1-aaaa.1", now: "kept", open: true })])];
    expect(fixed(reviews)).toEqual([]);
    expect(fate(reviews, "1-aaaa.1")).toBe("Open, kept in round 2");
    expect(fate(reviews, "2-bbbb.1")).toBe("Open, kept from 1-aaaa.1");
  });

  it("shows a conditional fix on its kept finding and on the original without counting a reviewer confirmation", () => {
    const reviews = [round(1, [finding("1-aaaa.1")]), round(2, [finding("2-bbbb.1", { was: "1-aaaa.1", now: "kept", discharged_in: "ab1234567890abcdef" })])];
    expect(fixed(reviews)).toEqual([]);
    expect(fate(reviews, "1-aaaa.1")).toBe("Fixed in ab123456, no second review");
    expect(fate(reviews, "2-bbbb.1")).toBe("Fixed in ab123456, no second review");
  });

  it("closes a plan finding by its planner's answer, whatever a later, advising round says of it", () => {
    const fixedBy = { kind: "fixed", commit: "ab1234567890abcdef" } as const;
    const declined = { kind: "declined", reason: "Out of scope" } as const;
    const answered = [round(1, [finding("1-aaaa.1", { answer: fixedBy }), finding("1-aaaa.2", { answer: declined })])];
    expect(planFate(answered, "1-aaaa.1")).toBe("Fixed in ab123456, by the planner's answer");
    expect(planFate(answered, "1-aaaa.2")).toBe("Declined by the planner: Out of scope");
    expect(fixed(answered)).toEqual([]);
    // A later round that confirms the fix is named beside the answer.
    const confirmed = [...answered, round(2, [finding("2-bbbb.1", { was: "1-aaaa.1", now: "fixed" })])];
    expect(planFate(confirmed, "1-aaaa.1")).toBe("Fixed in ab123456, confirmed in round 2");
    expect(planFate(confirmed, "2-bbbb.1")).toBe("Confirms 1-aaaa.1 fixed");
    // A later round that keeps an answered finding advises: the answer stands on the finding it
    // addresses, declined or fixed, and the advice is open on its own row until it is answered.
    for (const [name, words] of [
      ["1-aaaa.1", "Fixed in ab123456, by the planner's answer"],
      ["1-aaaa.2", "Declined by the planner: Out of scope"],
    ]) {
      const kept = [...answered, round(2, [finding("2-bbbb.1", { was: name, now: "kept", open: true })])];
      expect(planFate(kept, name)).toBe(words);
      expect(planFate(kept, "2-bbbb.1")).toBe(`Open, kept from ${name}`);
      const answeredAgain = [...answered, round(2, [finding("2-bbbb.1", { was: name, now: "kept", answer: { kind: "declined", reason: "Still out of scope" } })])];
      expect(planFate(answeredAgain, name)).toBe(words);
      expect(planFate(answeredAgain, "2-bbbb.1")).toBe("Declined by the planner: Still out of scope");
    }
  });

  it("keeps a plan finding open until the planner answers it by name, whatever a later round or its answer says", () => {
    const advice = { kind: "declined", reason: "Advice only" } as const;
    // The planner owes 1-aaaa.1 an answer, which the server says with `open`. Round 2 kept it, and
    // the planner answered only that advice: the answer is the advice's, and the finding stays open.
    const adviceAnswered = [round(1, [finding("1-aaaa.1", { open: true })]), round(2, [finding("2-bbbb.1", { was: "1-aaaa.1", now: "kept", answer: advice })])];
    expect(planFate(adviceAnswered, "1-aaaa.1")).toBe("Open, no answer from the planner, and round 2 kept it");
    expect(findingFates(adviceAnswered, true).get("1-aaaa.1")?.tone).toBe("bad");
    expect(planFate(adviceAnswered, "2-bbbb.1")).toBe("Declined by the planner: Advice only");
    // A later round that found it fixed, or withdrew it, does not answer it either.
    const foundFixed = [round(1, [finding("1-aaaa.1", { open: true })]), round(2, [finding("2-bbbb.1", { was: "1-aaaa.1", now: "fixed" })])];
    expect(planFate(foundFixed, "1-aaaa.1")).toBe("Open, no answer from the planner, though round 2 found it fixed");
    const withdrawn = [round(1, [finding("1-aaaa.1", { open: true })]), round(2, [finding("2-bbbb.1", { was: "1-aaaa.1", now: "withdrawn" })])];
    expect(planFate(withdrawn, "1-aaaa.1")).toBe("Open, no answer from the planner, though round 2 withdrew it");
    expect(planFate([round(1, [finding("1-aaaa.1", { open: true })])], "1-aaaa.1")).toBe("Open, no answer from the planner");
    // Answered by name, it closes with its own answer, beside the advice's.
    const both = [round(1, [finding("1-aaaa.1", { answer: { kind: "declined", reason: "One change" } })]), round(2, [finding("2-bbbb.1", { was: "1-aaaa.1", now: "kept", answer: advice })])];
    expect(planFate(both, "1-aaaa.1")).toBe("Declined by the planner: One change");
    // Once nothing waits on it, as on an agreed plan, an answer to the advice is still not its own.
    const agreed = [round(1, [finding("1-aaaa.1")]), round(2, [finding("2-bbbb.1", { was: "1-aaaa.1", now: "kept", answer: advice })])];
    expect(planFate(agreed, "1-aaaa.1")).toBe("Kept in round 2 as 2-bbbb.1, answered there");
    // A plan agreed before planners answered findings keeps what its rounds said.
    const old = [round(1, [finding("1-aaaa.1")]), round(2, [finding("2-bbbb.1", { was: "1-aaaa.1", now: "fixed" })])];
    expect(planFate(old, "1-aaaa.1")).toBe("Fixed, confirmed in round 2");
  });

  it("reads an item's findings by the round that carries them, and never by a plan's rule", () => {
    // An item's kept finding stands in for the one it carries, open or closed.
    const kept = [round(1, [finding("1-aaaa.1")]), round(2, [finding("2-bbbb.1", { was: "1-aaaa.1", now: "kept", open: true })])];
    expect(fate(kept, "1-aaaa.1")).toBe("Open, kept in round 2");
    expect(planFate(kept, "1-aaaa.1")).toBe("Open, kept in round 2");
  });

  it("leaves out a finding a later round carries as decided", () => {
    const reviews = [round(1, [finding("1-aaaa.1")]), round(2, [finding("2-bbbb.1", { was: "1-aaaa.1", decided: "no_action" })])];
    expect(fixed(reviews)).toEqual([]);
    expect(fate(reviews, "1-aaaa.1")).toBe("No action, by decision in round 2");
  });

  it("does not take a closed finding nobody carried for a fixed one", () => {
    const reviews = [round(1, [finding("1-aaaa.1")])];
    expect(fixed(reviews)).toEqual([]);
    expect(fate(reviews, "1-aaaa.1")).toBe("Closed by a decision");
    expect(fate([round(1, [finding("1-aaaa.1", { open: true })])], "1-aaaa.1")).toBe("Open");
  });

  it("names a deferred finding's settlement", () => {
    const reviews = [round(1, [finding("1-aaaa.1", { recommendation: "defer", deferred: true, settlement: { kind: "taken", item: "atelier-e05n", by: "ada" } })])];
    expect(fate(reviews, "1-aaaa.1")).toBe("Deferred, taken as atelier-e05n");
    expect(fixed(reviews)).toEqual([]);
  });
});
