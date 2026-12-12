import type { CheckRun } from "./CheckRun";
import type { ChecksState } from "./ChecksState";

/**
 * `GET /api/checks?repo=&pr=`: CI on a pull request, as the forge gives it.
 */
export type ChecksResponse = { state: ChecksState, checks: Array<CheckRun>, };
