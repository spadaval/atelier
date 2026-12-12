import type { JudgedRow } from "./JudgedRow";
import type { Side } from "./Side";

/**
 * A finding its implementer rebutted, and what the next round made of it.
 */
export type RebuttalRow = { item: string, mission: string | null, finding: string, title: string, fact: string,
/**
 * The implementer who rebutted it.
 */
implementer: Side | null,
/**
 * The reviewer who raised it.
 */
raised_by: Side | null,
/**
 * Each later finding that carries it, judged; empty while none has.
 */
judged: Array<JudgedRow>, };
