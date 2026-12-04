/**
 * Where the review of a plan change stands for its merge, in words. The
 * Desk's server reads it with the rule `atelier merge` applies
 * (`PlanStanding`): a proposed plan needs two independent verdicts on its
 * first round, an amendment of an agreed plan one, and each needs its
 * planner's answer to every fix-now finding of that round. A later round
 * advises, and holds nothing.
 */
import type { PlanStanding } from "../api/PlanStanding";
import { plural } from "./words";

/**
 * `ready to merge`, or what the merge waits for: `waits for 1 more review
 * and 2 answers`. A change `merge` refuses where it is, on an item's
 * branch, waits for nothing: no review or answer makes it mergeable there.
 */
export function standingWords(s: PlanStanding): string {
  if (s.refused) return "cannot merge from this branch";
  const waits: string[] = [];
  if (s.required > s.counted) waits.push(plural(s.required - s.counted, "more review"));
  if (s.unanswered.length > 0) waits.push(plural(s.unanswered.length, "answer"));
  // `ready` is the server's word; the counts only say what is missing.
  if (s.ready) return "ready to merge";
  return waits.length > 0 ? `waits for ${waits.join(" and ")}` : "not ready to merge";
}

/** `2 of 2 verdicts counted, 1 finding fixed, 1 declined`: the round's verdicts, and what became of its fix-now findings. */
export function standingCounts(s: PlanStanding): string {
  const findings = [];
  if (s.fixed > 0) findings.push(`${s.fixed} fixed`);
  if (s.declined.length > 0) findings.push(`${s.declined.length} declined`);
  if (s.unanswered.length > 0) findings.push(`${s.unanswered.length} unanswered`);
  const verdicts = `${s.counted} of ${s.required} verdicts counted`;
  if (findings.length === 0) return verdicts;
  const all = s.fixed + s.declined.length + s.unanswered.length;
  return `${verdicts}, ${all === 1 ? "its finding" : `its ${all} findings`}: ${findings.join(", ")}`;
}
