import type { Condition } from "./Condition";

/**
 * What an action did, or why it was refused, as the core's function gave it.
 */
export type ActionResponse = { "result": "done", text: string, paths: Array<string>,
/**
 * The commit the action made.
 */
commit: string | null, } | { "result": "refused",
/**
 * The rules it broke, one line each; empty when no rule refused
 * it.
 */
rules: Array<string>,
/**
 * The conditions core's operation refused it for, whose messages are
 * `rules`; empty when the Desk refused it before core ran.
 */
conditions: Array<Condition>, text: string,
/**
 * The way out, where the function names one.
 */
next: string | null, };
