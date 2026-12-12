/**
 * Where the review of a plan change stands for its merge, in words. The
 * Desk's server reads it with the rule `atelier merge` applies
 * (`PlanStanding`): a proposed plan needs two independent verdicts on its
 * first round, an amendment of an agreed plan one, and each needs its
 * planner's answer to every fix-now finding of that round. A later round
 * advises, and holds nothing.
 */
import type { MissionPage } from "../api/MissionPage";
import type { ProposedRepo } from "../api/ProposedRepo";
import type { ServedPlanStanding as PlanStanding } from "../served";
import { plural, shortDate } from "./words";

/**
 * What a proposed plan's page says of its merge, after "This plan is
 * proposed.": the standing of the branch the page is read from. A plan
 * `merge` refuses on that branch is told so, and never that reviews or
 * answers would merge it.
 */
export function proposalWords(page: MissionPage): string {
  const standing: PlanStanding | undefined = page.plan_changes.find((s) => s.branch === page.mission.branch) ?? page.plan_changes.find((s) => !s.amendment);
  if (standing?.refused) return standing.refused;
  // The TypeScript service serves the go-ahead; without it, as from the Rust service, the merge needs none (fallback until atelier-k2if).
  if (standing?.go_ahead) {
    if (standing.ready) return "Its reviews, its planner's answers and your go-ahead are complete, so it can merge now, and its items start after that.";
    return `It merges once two reviewers have given a verdict on its first round, its planner has answered each finding they asked to fix, and you have given your go-ahead on the plan as it stands, and its items start after that. ${goAheadWords(standing)}`;
  }
  if (standing?.ready) return "Its reviews and its planner's answers are complete, so it can merge now, and its items start after that.";
  return "It merges once two reviewers have given a verdict on its first round and its planner has answered each finding they asked to fix, and its items start after that.";
}

/** `Why, Outcome and Scope`. */
function andList(parts: string[]): string {
  return parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

/**
 * Where the human's go-ahead on a plan change stands, and what it covers, as
 * a sentence; null where the standing carries none, as from the Rust
 * service.
 */
export function goAheadWords(s: PlanStanding): string | null {
  const g = s.go_ahead;
  if (!g) return null;
  const covers = andList(g.covers);
  switch (g.state) {
    case "covered":
      return `Your go-ahead${g.covering ? ` of ${shortDate(g.covering.at)}` : ""} covers its ${covers} as they stand.`;
    case "missing":
      return `It has no go-ahead from you yet, which must cover its ${covers}.`;
    case "stale":
      return `Your go-ahead covers an earlier version of its ${covers}, so it needs a new one.`;
    case "unchecked":
      return "Whether your go-ahead covers it was not checked.";
    case "not needed":
      return "It changes nothing a go-ahead covers, so it needs none.";
    case "earlier rule":
      return "It was agreed before go-aheads were recorded.";
  }
}

/** The requirements the review counts, the answers and the go-ahead already say. */
const SUMMARISED = new Set(["too few plan reviews", "plan finding unanswered", "no go-ahead", "stale go-ahead"]);

/**
 * Each requirement still owed that the counts, answers and go-ahead do not
 * already say, in core's words: an unreadable go-ahead line, a planner's own
 * review. None where the standing carries no requirements, as from the Rust
 * service.
 */
export function otherRequirements(s: PlanStanding): string[] {
  return (s.requirements ?? []).filter((c) => !SUMMARISED.has(c.reason ?? "")).map((c) => c.message);
}

/** Whether the merge waits on the human's go-ahead: a requirement the human resolves. Never, where the standing carries no requirements. */
export function waitsForGoAhead(s: PlanStanding): boolean {
  return (s.requirements ?? []).some((c) => c.resolver === "human");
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
  if (waitsForGoAhead(s)) waits.push("your go-ahead");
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

/**
 * What a plan change needs to merge, for the Proposed page. Where the
 * service reads the human's go-ahead (the TypeScript service's `go_ahead`),
 * that is part of it; the Rust service sends none, and its merge needs none
 * (fallback until atelier-k2if).
 */
export function mergeRule(repos: ProposedRepo[]): string {
  const served = (s: PlanStanding | null) => s;
  const goAhead = repos.some((r) => r.plans.some((p) => served(p.standing)?.go_ahead !== undefined));
  if (goAhead)
    return "A plan merges once two reviewers have given a verdict on its first round, its planner has answered each finding they asked to fix, and you have given your go-ahead on the plan as it stands; an amendment of an agreed plan needs one review, and your go-ahead when it changes what a go-ahead covers.";
  return "A plan merges once two reviewers have given a verdict on its first round and its planner has answered each finding they asked to fix; an amendment of an agreed plan needs one review.";
}
