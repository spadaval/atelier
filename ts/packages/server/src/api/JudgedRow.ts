import type { Side } from "./Side";

export type JudgedRow = { finding: string,
/**
 * `kept`, `withdrawn`, `fixed`, `lowered to defer`, `lowered to no
 * action`, or `decided: defer` or `decided: no action`.
 */
judged: string, reviewer: Side | null, };
