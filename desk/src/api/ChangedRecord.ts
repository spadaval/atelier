import type { Change } from "./Change";
import type { HoldKind } from "./HoldKind";

export type ChangedRecord = { kind: HoldKind, id: string, title: string, change: Change, };
