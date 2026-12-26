import type { SplitReview } from "./SplitReview";

/**
 * A round of a plan's review whose reviewers gave different verdicts.
 */
export type SplitRoundRow = { mission: string, round: number, reviews: Array<SplitReview>, };
