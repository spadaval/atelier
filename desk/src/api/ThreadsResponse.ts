import type { LiveThread } from "./LiveThread";
import type { T3State } from "./T3State";

/**
 * `GET /api/threads`.
 */
export type ThreadsResponse = { t3: T3State, threads: Array<LiveThread>, };
