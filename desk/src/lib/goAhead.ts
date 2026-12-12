// Types for the human's go-ahead on a proposed plan, which only the
// TypeScript Desk service gives and takes (atelier-c63p). They are written
// here by hand, not generated into src/api/, because the Rust service has no
// such action: a page read from it has no `authorization`, and the app then
// offers no go-ahead.
import type { ActionResponse } from "../api/ActionResponse";
import type { MissionPage } from "../api/MissionPage";

/** `POST /api/action` with `action: "authorize"`: the human's go-ahead for the plan at `commit`, the commit the page showed them. */
export type AuthorizeAction = { repo: string; id: string; commit: string; direction: string };

/** A requirement a plan still owes before it can merge, and who resolves it. */
export type Owed = { message: string; resolver: string; decision: boolean };

/** A proposed plan's go-ahead as the TypeScript service reads it from `authorizePlan`. */
export type Authorization = {
  /** Whether the Desk can record a go-ahead from the page. */
  can_record: boolean;
  /** The plan commit the page shows, which a go-ahead from it covers. */
  commit: string;
  /** Where the go-ahead stands: covered, missing, stale, unchecked, not needed or earlier rule. */
  go_ahead: string;
  /** The go-ahead that covers the plan as it stands, if one does. */
  covering: { from: string; commit: string; at: string; direction: string } | null;
  /** Each requirement still outstanding before the plan can merge. */
  owed: Owed[];
};

/** A mission page as the TypeScript service gives it: with `authorization` for a proposed plan. */
export type MissionPageNext = MissionPage & { authorization?: Authorization | null };

const STATE: Record<string, string> = {
  covered: "Your go-ahead covers the plan as it stands.",
  missing: "It has no go-ahead from you yet.",
  stale: "Your go-ahead was for an earlier version: the plan changed since.",
  unchecked: "Whether a go-ahead covers it was not checked.",
  "not needed": "It needs no go-ahead.",
  "earlier rule": "It merged before go-aheads were recorded.",
};

/** One sentence on where a plan's go-ahead stands. */
export function goAheadWords(a: Authorization): string {
  return STATE[a.go_ahead] ?? `Its go-ahead is ${a.go_ahead}.`;
}

/** What the plan still owes, the human's own first, each with who resolves it. */
export function owedLines(a: Authorization): { text: string; yours: boolean }[] {
  const yours = (o: Owed) => o.resolver === "human";
  return [...a.owed].sort((x, y) => Number(yours(y)) - Number(yours(x))).map((o) => ({ text: o.message, yours: yours(o) }));
}

/** Whether the page offers the go-ahead: the service can record one and the plan does not already have one that covers it. */
export const offersGoAhead = (a: Authorization | null | undefined): a is Authorization => !!a && a.can_record && a.go_ahead !== "covered";

/**
 * The go-ahead form's state, each step bound to the plan commit it was
 * opened for (`for`), so a page that reads a newer plan while the human is
 * writing never sends their words for a plan they did not read.
 */
export type GoAheadForm =
  | { state: "idle" }
  | { state: "confirming"; for: string }
  | { state: "sending"; for: string }
  | { state: "answered"; for: string; response: ActionResponse }
  | { state: "failed"; for: string; error: string };

/** What the control shows for `form` while the page reads `a`. */
export function goAheadView(form: GoAheadForm, a: Authorization): { offer: boolean; open: boolean; moved: boolean; result: boolean } {
  const pending = form.state === "confirming" || form.state === "sending";
  // An unsent form opened for another commit: the plan moved while it was open, so it is not sent.
  // A form already sent stays pending, disabled, until its request settles.
  const moved = form.state === "confirming" && form.for !== a.commit;
  // A result describes the plan it was sent for, or the commit the go-ahead made, which the page reads next.
  const result =
    (form.state === "answered" || form.state === "failed") &&
    (form.for === a.commit || (form.state === "answered" && form.response.result === "done" && form.response.commit === a.commit));
  return { offer: offersGoAhead(a) && (!pending || moved), open: pending && !moved, moved, result };
}
