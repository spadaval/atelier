import type { FetchMark } from "./FetchMark";
import type { ProposedPlan } from "./ProposedPlan";
import type { RecordChanges } from "./RecordChanges";

export type ProposedRepo = { repo: string, commit: string | null, error: string | null, fetched: FetchMark,
/**
 * Missions proposed, each read from its branch.
 */
plans: Array<ProposedPlan>,
/**
 * Record changes on branches not merged, by branch, other than a
 * proposed plan's own branch and a started item's.
 */
changes: Array<RecordChanges>, };
