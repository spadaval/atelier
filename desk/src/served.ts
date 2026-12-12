/**
 * Fields the TypeScript Desk service (`ts/packages/desk`, built as `ts/dist/atelier-desk`)
 * adds to its responses from `@atelier/core`'s model, so the Desk and the T3
 * extension show the model's facts instead of deriving their own
 * (atelier-uzmq). Every field is optional: the Rust `atelier-desk`, which
 * stays installed until the cutover (atelier-k2if), sends none of them, and
 * each client falls back to its own derivation when a field is absent.
 *
 * These are written by hand, not generated from Rust like `api/`. The
 * TypeScript service assigns core's values to them, so a shape that drifts
 * from core fails its type check. atelier-k2if folds them into the response
 * types and removes the fallbacks.
 */
import type { ItemRow } from "./api/ItemRow";
import type { MissionRow } from "./api/MissionRow";
import type { PlanStanding } from "./api/PlanStanding";

/** Who resolves a condition (core's `Resolver`). */
export type Resolver = "implementer" | "reviewer" | "lead" | "human" | "blocker" | "planner";

/** A condition that does not hold (core's `Condition`): its kind, who resolves it, whether it is a decision rather than work, and core's words. */
/** `reason` names why an operation refuses, for a `refused` condition (core's `Reason`). */
export type Condition = { kind: string; resolver: Resolver; decision: boolean; message: string; reason?: string };

/**
 * How a done item ended, where the base's history establishes it (core's
 * `Ending`): its own branch `merged`, `closed` while open, `carried` to the
 * base by another branch's merge, or `unknown`. Done is the recorded result
 * of the work, not a merge and not acceptance.
 */
export type Ended =
  | { how: "merged"; commit: string; branch: string }
  | { how: "closed"; commit: string }
  | { how: "carried"; commit: string; branch: string }
  | { how: "unknown" };

/** A decision someone owes before the item can move (core's `OpenDecision`). */
export type OpenDecision = { by: "human" | "lead" | "reviewer"; kind: string; finding?: string; message: string };

/** The served additions to an item's row. */
export type ItemRowServed = {
  /** Someone holds it and has not finished (core's `isStarted`). */
  started?: boolean;
  /** A person's decision is open on it: labelled needs-human and not finished (`Entry.waitsOnHuman`). */
  waits_on_human?: boolean;
  /** For a done item, how it ended (`Entry.ended`); null for any other status. */
  ended?: Ended | null;
  /** The Desk's caller's next action on it, with the conditions of that action that do not hold (`Entry.next`); null when none is recommended, as while a person's decision is open. */
  next?: { action: string; command: string; unmet: Condition[] } | null;
  /** The decisions owed on it, by whom (`Entry.decisions`). */
  decisions?: OpenDecision[];
  /** For an item the base does not hold yet: the branch that proposes it, and why it cannot start until that branch merges. */
  proposal?: { branch: string; reason: string } | null;
};

/** The served additions to a mission's row. */
export type MissionRowServed = {
  /** Its work has begun: an item of it, not proposed elsewhere, is started or done (`MissionSummary.begun`). */
  begun?: boolean;
};

/**
 * Where the human's go-ahead on a plan stands (core's `GoAheadState`):
 * `covered` by one, `missing`, `stale` when each one given covers an earlier
 * version of the plan, `unchecked` where it was not read against Git, `not
 * needed` where the change touches no section a go-ahead covers, and
 * `earlier rule` for a plan agreed before go-aheads were recorded.
 */
export type GoAheadState = "covered" | "missing" | "stale" | "unchecked" | "not needed" | "earlier rule";

/** The human's go-ahead on a plan change: where it stands, the plan sections it must cover, and the one that covers them. */
export type GoAheadMark = {
  state: GoAheadState;
  covers: string[];
  covering: { from: string; commit: string; relayed_by: string | null; at: string; direction: string } | null;
};

/** The served additions to a plan change's standing. */
export type PlanStandingServed = {
  /** The branch's tip the standing was read at: the plan commit a go-ahead given from the page covers (atelier-c63p). */
  head?: string;
  /** The human's go-ahead, which a plan needs before it merges. */
  go_ahead?: GoAheadMark;
  /** Each requirement still outstanding, each naming who resolves it; the go-ahead's is the human's decision. */
  requirements?: Condition[];
};

/** `POST /api/action` with `action: "authorize"`, which only this service takes: the human's go-ahead for the plan at `commit`, the commit the page showed them (atelier-c63p). */
export type AuthorizeAction = { repo: string; id: string; commit: string; direction: string };

/** The served additions to a mission's page. */
export type MissionPageServed = {
  /** Whether the Desk can record the human's go-ahead for this proposed plan from the page: it can publish to the forge, and the plan's branch is there (atelier-c63p). */
  can_authorize?: boolean;
};

/** `POST /api/action` with `action: "answer"`, which only this service takes: the human's answer to an item labelled needs-human, in one line (atelier-r56m). */
export type AnswerAction = { repo: string; id: string; words: string };

/** The served additions to an item's page. */
export type ItemPageServed = {
  /** Whether the Desk can record the human's answer from the page: the item waits on them and the Desk can publish to the forge (atelier-r56m). */
  can_answer?: boolean;
};

export type ServedItemRow = ItemRow & ItemRowServed;
export type ServedMissionRow = MissionRow & MissionRowServed;
export type ServedPlanStanding = PlanStanding & PlanStandingServed;
