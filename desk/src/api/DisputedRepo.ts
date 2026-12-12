import type { DeclinedRow } from "./DeclinedRow";
import type { FetchMark } from "./FetchMark";
import type { RebuttalRow } from "./RebuttalRow";
import type { SplitRoundRow } from "./SplitRoundRow";

export type DisputedRepo = { repo: string, commit: string | null, error: string | null, fetched: FetchMark, rebuttals: Array<RebuttalRow>, plans: Array<SplitRoundRow>,
/**
 * Each plan-review finding its planner declined.
 */
declined: Array<DeclinedRow>, };
