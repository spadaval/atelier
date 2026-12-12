// The human's go-ahead on a proposed plan from the Desk (atelier-c63p).
// Where the go-ahead stands and what the plan still owes come from the
// plan's standing (atelier-uzmq): one source, core's plan standing.
import type { ActionResponse } from "../api/ActionResponse";
import type { MissionPage } from "../api/MissionPage";
import type { PlanStanding } from "../api/PlanStanding";
import { waitsForGoAhead } from "./plan";

export type { AuthorizeAction } from "../api/AuthorizeAction";

/** The standing of the proposed plan the page is read from. */
export function planStanding(page: MissionPage): PlanStanding | null {
  if (page.mission.state !== "proposed") return null;
  return page.plan_changes.find((x) => !x.amendment && x.branch === page.mission.branch) ?? null;
}

/** Whether the page offers the go-ahead: the service can record one, and the plan's merge waits on it. */
export function offersGoAhead(page: MissionPage, s: PlanStanding | null): boolean {
  return !!s && page.can_authorize && waitsForGoAhead(s);
}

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

/** What the control shows for `form` while the page reads the plan at `commit`, the go-ahead being offered or not. */
export function goAheadView(form: GoAheadForm, commit: string, offered: boolean): { offer: boolean; open: boolean; moved: boolean; result: boolean } {
  const pending = form.state === "confirming" || form.state === "sending";
  // An unsent form opened for another commit: the plan moved while it was open, so it is not sent.
  // A form already sent stays pending, disabled, until its request settles.
  const moved = form.state === "confirming" && form.for !== commit;
  // A result describes the plan it was sent for, or the commit the go-ahead made, which the page reads next.
  const result =
    (form.state === "answered" || form.state === "failed") &&
    (form.for === commit || (form.state === "answered" && form.response.result === "done" && form.response.commit === commit));
  return { offer: offered && (!pending || moved), open: pending && !moved, moved, result };
}
