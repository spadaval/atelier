import type { ChangedRecord } from "./ChangedRecord";
import type { PrMark } from "./PrMark";

export type RecordChanges = {
/**
 * The ref read: the branch, or `<remote>/<branch>`.
 */
branch: string, pull_request: PrMark | null, records: Array<ChangedRecord>, };
