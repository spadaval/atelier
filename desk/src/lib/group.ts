import type { ItemRow } from "@atelier/api/ItemRow";
import type { Priority } from "@atelier/api/Priority";
import type { Status } from "@atelier/api/Status";
import { LIFECYCLE } from "./words";

export type StatusGroup = { status: Status; items: ItemRow[] };

/** Items under each status that has any, in lifecycle order, keeping their order within a status. */
export function groupByStatus(items: ItemRow[]): StatusGroup[] {
  return LIFECYCLE.map((status) => ({ status, items: items.filter((i) => i.status === status) })).filter((g) => g.items.length > 0);
}

/** What waits on the human in a mission: its items with a person's decision open, as the service reads them. */
export function waitingOnYou(items: ItemRow[]): ItemRow[] {
  return items.filter((i) => i.waits_on_human);
}

const URGENCY: Priority[] = ["critical", "high", "medium", "low"];

/** The open items among those in no mission, as the project home lists them: the most urgent first, then by ID. */
export function openByPriority(items: ItemRow[]): ItemRow[] {
  return items.filter((i) => i.status === "open").sort((a, b) => URGENCY.indexOf(a.priority) - URGENCY.indexOf(b.priority) || (a.id < b.id ? -1 : 1));
}
