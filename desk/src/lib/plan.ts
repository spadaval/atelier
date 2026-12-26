/**
 * Where the review of a plan change stands for its merge, in words. The
 * Desk's server reads it with the rule `atelier merge` applies
 * (`PlanStanding`): a proposed plan needs two independent verdicts on its
 * first round, an amendment of an agreed plan one, and each needs its
 * planner's answer to every fix-now finding of that round. A later round
 * advises, and holds nothing.
 */
import type { MissionPage } from "@atelier/api/MissionPage";
import type { PlanStanding } from "@atelier/api/PlanStanding";
import { plural } from "./words";

/**
 * What a proposed plan's page says of its merge, after "This plan is
 * proposed.": the standing of the branch the page is read from. A plan
 * `merge` refuses on that branch is told so, and never that reviews or
 * answers would merge it.
 */
export function proposalWords(page: MissionPage): string {
  const standing: PlanStanding | undefined = page.plan_changes.find((s) => s.branch === page.mission.branch) ?? page.plan_changes.find((s) => !s.amendment);
  if (standing?.refused) return standing.refused;
  if (standing?.ready) return "Its reviews and its planner's answers are complete, so it can merge now, and its items start after that.";
  return "It merges once two reviewers have given a verdict on its first round and its planner has answered each finding they asked to fix, and its items start after that.";
}

/** `Why, Outcome and Scope`. */
function andList(parts: string[]): string {
  return parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

/** The requirements the review counts, and the answers already say. */
const SUMMARISED = new Set(["too few plan reviews", "plan finding unanswered"]);

/**
 * Each requirement still owed that the counts and answers do not already say,
 * in core's words, such as a planner's own review.
 */
export function otherRequirements(s: PlanStanding): string[] {
  return s.requirements.filter((c) => !SUMMARISED.has(c.reason ?? "")).map((c) => c.message);
}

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
  const others = otherRequirements(s).length;
  if (others > 0) waits.push(plural(others, "other requirement"));
  // `ready` is the server's word; the counts only say what is missing.
  if (s.ready) return "ready to merge";
  return waits.length > 0 ? `waits for ${andList(waits)}` : "not ready to merge";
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

/** What a plan change needs to merge, for the Proposed page. */
export const MERGE_RULE =
  "A plan merges once two reviewers have given a verdict on its first round and its planner has answered each finding they asked to fix; an amendment of an agreed plan needs one review.";
