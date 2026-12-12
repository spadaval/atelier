/**
 * Where a mission stands, for mission control and the project home: an
 * item's stage, what it waits on and how long it has been in it, and the progress log, read
 * from the records' history (`GET /api/history`, from commit subjects, so
 * approximate); and whether a mission is under way.
 */
import { statusName } from "./words";
import type { HistoryEvent } from "../api/HistoryEvent";
import type { ItemPage } from "../api/ItemPage";
import type { ServedItemRow as ItemRow, ServedMissionRow as MissionRow } from "../served";

/**
 * What an open item waits for before it can start, each as what has to hold:
 * `start`'s unmet conditions, and, for one the base does not hold yet, the
 * merge of the branch that adds it (an unmerged branch not named for it).
 */
export function cannotStartUntil(row: ItemRow): string[] {
  if (row.status !== "open" || row.startable) return [];
  // Served by the TypeScript service: the human's decisions, then what `start` lacks, a proposal's branch among them.
  if (row.next !== undefined && row.decisions !== undefined) {
    const said = [...row.decisions.filter((d) => d.by === "human").map((d) => d.message), ...(row.proposal ? [row.proposal.reason] : []), ...(row.next?.unmet ?? []).map((c) => c.message)];
    return [...new Set(said)];
  }
  // Fallback for the Rust service until atelier-k2if: its conditions, and a branch that adds the item, guessed from its name.
  const on = row.branch;
  const added = on && !on.merged && !on.name.endsWith(row.id) ? [`${on.name} merges`] : [];
  return [...row.cannot_start, ...added];
}

const STARTED = new Set<string>(["building", "in_review", "changes_requested", "approved"]);

/** Whether someone holds the item and has not finished: served by the TypeScript service, else read from its status (fallback until atelier-k2if). */
export function isStarted(row: Pick<ItemRow, "status" | "started">): boolean {
  return row.started ?? STARTED.has(row.status);
}

/** An item's stage in a word or two, with its review round; an open one's is whether it can start. */
export function stage(row: ItemRow, events: HistoryEvent[]): string {
  const submits = events.filter((e) => e.id === row.id && e.kind === "submitted").length;
  switch (row.status) {
    case "open":
      return row.startable ? "can start" : "waits";
    case "in_review":
      return `in review ${Math.max(1, submits)}`;
    case "changes_requested":
      return "changes req";
    case "done":
      // Merged only where the service establishes the merge (`ended`); the Rust service sends none, so it is guessed from commit subjects until atelier-k2if.
      if (row.ended !== undefined) return row.ended?.how === "merged" ? "merged" : "done";
      return events.some((e) => e.id === row.id && e.kind === "merged") ? "merged" : "done";
    default:
      return statusName(row.status, row.approval_note);
  }
}

/** When an item entered its stage: its latest recorded step, else when it was readied. */
export function stageAt(id: string, events: HistoryEvent[], page: ItemPage | null | undefined): string | null {
  return events.find((e) => e.id === id)?.at ?? page?.ready?.at ?? null;
}

/** `2h 14m`, `36m`, `48s`: a duration, short. */
export function span(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${m % 60}m`;
  return `${Math.round(h / 24)}d`;
}

/** One line of the progress log. `waited` marks a step the human took or an item that needs a human. */
export type Entry = { at: string; text: string; id: string; waited: boolean; tone: string };

function reviewTone(verdict: HistoryEvent["verdict"]): string {
  if (verdict === "conditionally approved") return "review";
  return verdict === "approved" ? "ok" : "bad";
}

/**
 * The progress log of mission `missionId`, newest first: a line for each
 * step its commit subjects record, and one for each batch of items the
 * human readied, read from the items' ready marks, whose `by` starts with
 * `caller`. A step on an item that needs a human, and every step the human
 * took, waited on the human.
 */
export function logEntries(missionId: string, items: ItemRow[], events: HistoryEvent[], pages: Map<string, ItemPage>, caller: string): Entry[] {
  // With no caller known yet, no ready mark is the human's.
  const mine = (page: ItemPage) => caller !== "" && !!page.ready?.by.toLowerCase().startsWith(caller.toLowerCase());
  const needsYou = new Set(items.filter((i) => i.needs_human).map((i) => i.id));
  const recorded = new Set([...pages].filter(([, p]) => mine(p)).map(([id]) => id));
  const entries: Entry[] = [];
  for (const e of events) {
    if (e.kind === "readied" && recorded.has(e.id)) continue;
    const plan = e.id === missionId;
    const waited = needsYou.has(e.id);
    const one = (text: string, tone: string) => entries.push({ at: e.at, text, id: e.id, waited, tone });
    switch (e.kind) {
      case "planned":
        one("Mission planned", "plain");
        break;
      case "plan_review":
        one(`Plan review ${e.round}: ${e.verdict}`, reviewTone(e.verdict));
        break;
      case "started":
        one(`Started ${e.id}`, "run");
        break;
      case "submitted":
        one(`Submitted ${e.id} for review`, "review");
        break;
      case "review":
        one(`Review ${e.round} of ${e.id}: ${e.verdict}`, reviewTone(e.verdict));
        break;
      case "merged":
        one(plan ? "Plan merged: mission agreed" : `Merged ${e.id}`, "ok");
        break;
      case "closed":
        one(plan ? "Mission closed with its result" : `Closed ${e.id}`, "ok");
        break;
      case "dropped":
        one(plan ? "Mission dropped" : `Dropped ${e.id}`, "dim");
        break;
      case "readied":
        one(`Readied ${plan ? "the plan" : e.id}`, "plain");
        break;
      case "led":
        one("Lead took the mission", "plain");
        break;
    }
  }
  const readied = new Map<string, { by: string; at: string; ids: string[] }>();
  for (const [id, page] of pages) {
    if (!page.ready || !mine(page)) continue;
    const key = `${page.ready.by}\n${page.ready.at.slice(0, 16)}`;
    const group = readied.get(key) ?? { by: page.ready.by, at: page.ready.at, ids: [] };
    group.ids.push(id);
    readied.set(key, group);
  }
  for (const g of readied.values()) {
    const said = g.by.includes(":") ? `: "${g.by.split(":").slice(1).join(":").trim()}"` : "";
    entries.push({ at: g.at, text: `${named(caller)} readied ${g.ids.length === 1 ? g.ids[0] : `${g.ids.length} items`}${said}`, id: g.ids[0], waited: true, tone: "you" });
  }
  return entries.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

/** A caller's name as a person's: `ada` is `Ada`. */
const named = (caller: string) => caller.charAt(0).toUpperCase() + caller.slice(1);

/** Whether a mission is under way, for the project home's Now: an item of it is started or done. */
export function begun(m: Pick<MissionRow, "in_progress" | "counts" | "begun">): boolean {
  // Served by the TypeScript service; the fallback, for the Rust service until atelier-k2if, counts every item, a proposed one too.
  if (m.begun !== undefined) return m.begun;
  return m.in_progress || m.counts.some((c) => c.status !== "open" && c.status !== "dropped" && c.count > 0);
}
