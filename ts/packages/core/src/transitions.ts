// The status changes an action of the lifecycle makes, which is what the
// pre-commit hook allows a commit made by hand to make. The Rust tool's
// table (crates/atelier-core/src/actions.rs, `changes` and
// `changes_mission`), kept as it is: a branch made by either tool commits
// the same changes.
import type { ItemStatus, MissionStatus } from "./records.ts"

const ITEM: Readonly<Record<ItemStatus, readonly ItemStatus[]>> = {
  // start; close; drop
  open: ["building", "done", "dropped"],
  // submit; the Rust tool's merge --trivial; drop
  building: ["in_review", "done", "dropped"],
  // a verdict; drop
  in_review: ["changes_requested", "approved", "dropped"],
  // submit again; drop
  changes_requested: ["in_review", "dropped"],
  // submit again; merge; drop
  approved: ["in_review", "done", "dropped"],
  done: [],
  dropped: [],
}

const MISSION: Readonly<Record<MissionStatus, readonly MissionStatus[]>> = {
  // the Rust tool's plan submit; drop
  draft: ["open", "dropped"],
  // close; drop
  open: ["open", "done", "dropped"],
  done: [],
  dropped: [],
}

/** Whether an action of the lifecycle changes an item's status `from` to `to`. */
export const itemStatusChanges = (from: ItemStatus, to: ItemStatus): boolean => ITEM[from].includes(to)

/** Whether an action of the lifecycle changes a mission's status `from` to `to`. */
export const missionStatusChanges = (from: MissionStatus, to: MissionStatus): boolean => MISSION[from].includes(to)
