import type { Side } from "./Side";

/**
 * A fix-now finding of a plan review that the planner answered
 * `declined`, with the reason: the plan merged, or will, without the
 * change the reviewer asked for.
 */
export type DeclinedRow = { mission: string, finding: string, title: string, reason: string,
/**
 * The reviewer who raised it.
 */
raised_by: Side | null,
/**
 * The planner who last planned the mission.
 */
planner: Side | null, };
