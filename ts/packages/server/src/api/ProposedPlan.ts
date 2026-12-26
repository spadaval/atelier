import type { MissionRow } from "./MissionRow";
import type { PlanStanding } from "./PlanStanding";
import type { PrMark } from "./PrMark";
import type { RoundMark } from "./RoundMark";

/**
 * One change to a mission's plan on a branch not merged: the plan of a
 * mission not yet agreed, or an amendment of an agreed one.
 */
export type ProposedPlan = { mission: MissionRow,
/**
 * An unmerged branch changes the plan of an agreed mission, rather
 * than proposes one: `merge`'s rule, so a backlog branch amends as
 * the mission's own branch does, and a branch that changes none of
 * the plan does not.
 */
amends: boolean,
/**
 * The pull request of the branch the change is on.
 */
pull_request: PrMark | null,
/**
 * The verdicts of its latest round of plan review, as the branch
 * holds them.
 */
round: RoundMark | null,
/**
 * Where its review stands for the merge; `null` for an old `draft`
 * on the base, which no branch proposes.
 */
standing: PlanStanding | null, };
