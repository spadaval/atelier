import type { Side } from "./Side";
import type { Verdict } from "./Verdict";

export type SplitReview = { name: string, reviewer: Side | null, verdict: Verdict, };
