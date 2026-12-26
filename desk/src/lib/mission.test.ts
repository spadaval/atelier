import { describe, expect, it } from "vitest";
import type { HistoryEvent } from "@atelier/api/HistoryEvent";
import type { ItemPage } from "@atelier/api/ItemPage";
import type { ItemRow } from "@atelier/api/ItemRow";
import { cannotStartUntil, logEntries, span, stage, stageAt } from "./mission";

const row = (id: string, status: ItemRow["status"], needs_human = false, more: Partial<ItemRow> = {}) =>
  ({ id, status, needs_human, ended: null, decisions: [], next: null, proposal: null, ...more }) as ItemRow;
const event = (at: string, kind: HistoryEvent["kind"], id: string, more: Partial<HistoryEvent> = {}): HistoryEvent => ({
  commit: "c",
  at,
  kind,
  id,
  record: "item",
  title: null,
  round: null,
  verdict: null,
  subject: "",
  ...more,
});
const page = (ready: ItemPage["ready"]) => ({ ready }) as ItemPage;

describe("an item's stage", () => {
  const events = [event("2026-11-16T10:00:00Z", "submitted", "a-0001"), event("2026-11-16T08:00:00Z", "submitted", "a-0001"), event("2026-11-16T07:00:00Z", "merged", "a-0002")];

  it("counts its review round from its submits", () => {
    expect(stage(row("a-0001", "in_review"), events)).toBe("in review 2");
    expect(stage(row("a-0003", "in_review"), events)).toBe("in review 1");
    expect(stage(row("a-0002", "done", false, { ended: { how: "merged", commit: "c", branch: "a-0002" } }), events)).toBe("merged");
    expect(stage(row("a-0004", "done", false, { ended: { how: "unknown" } }), events)).toBe("done");
    expect(stage(row("a-0005", "changes_requested"), events)).toBe("changes req");
  });

  it("dates it from its latest step, else from when it was readied", () => {
    expect(stageAt("a-0001", events, null)).toBe("2026-11-16T10:00:00Z");
    expect(stageAt("a-0009", events, page({ by: "ada", at: "2026-11-15T00:00:00Z" }))).toBe("2026-11-15T00:00:00Z");
    expect(stageAt("a-0009", events, null)).toBeNull();
  });

  it("spells a duration short", () => {
    expect(span(48_000)).toBe("48s");
    expect(span(36 * 60_000)).toBe("36m");
    expect(span((2 * 60 + 14) * 60_000)).toBe("2h 14m");
    expect(span(72 * 3_600_000)).toBe("3d");
  });
});

describe("an item not started", () => {
  const blocked = { kind: "blocked", resolver: "blocker" as const, decision: false, message: "a-0002 is not done (it is building)" };
  const open = (more: Partial<ItemRow>) => row("a-0001", "open", false, { cannot_start: [], branch: null, startable: false, ...more });

  it("can start, or names each thing start lacks, once each", () => {
    expect(stage(open({ startable: true }), [])).toBe("can start");
    expect(cannotStartUntil(open({ startable: true, next: { action: "start", command: "atelier start a-0001", unmet: [] } }))).toEqual([]);
    const waits = open({ next: { action: "start", command: "atelier start a-0001", unmet: [blocked, blocked] } });
    expect(stage(waits, [])).toBe("waits");
    expect(cannotStartUntil(waits)).toEqual([blocked.message]);
  });

  it("shows why a proposal on a backlog branch named for its item cannot start", () => {
    const branch = { name: "backlog/file-a-0001", merged: false };
    const reason = "a-0001 is proposed on backlog/file-a-0001: it starts once that branch merges";
    const proposed = open({ branch, proposal: { branch: branch.name, reason }, next: { action: "start", command: "atelier start a-0001", unmet: [{ kind: "refused", resolver: "planner", decision: false, message: reason }] } });
    expect(cannotStartUntil(proposed)).toEqual([reason]);
  });

  it("names the human's decision first, and reads nothing from its branch's name or the cannot_start lines", () => {
    const decision = { by: "human" as const, kind: "needs-human label", message: "labelled needs-human: it waits on a human's answer" };
    const waits = open({ branch: { name: "backlog/ideas", merged: false }, decisions: [decision], next: null, cannot_start: ["ignored"] });
    expect(cannotStartUntil(waits)).toEqual([decision.message]);
    expect(cannotStartUntil(open({ branch: { name: "origin/backlog/filed", merged: false } }))).toEqual([]);
  });
});

describe("the progress log", () => {
  const items = [row("a-0001", "building"), row("a-0002", "open", true), row("a-0003", "open")];
  const events = [
    event("2026-11-16T10:00:00Z", "started", "a-0001"),
    event("2026-11-16T09:00:00Z", "readied", "a-0001"),
    event("2026-11-16T08:30:00Z", "review", "a-0002", { round: 1, verdict: "changes requested" }),
    event("2026-11-16T08:00:00Z", "merged", "m-0001", { record: "mission" }),
  ];
  const pages = new Map([
    ["a-0001", page({ by: "ada, in conversation on 2026-11-16: go", at: "2026-11-16T09:00:00Z" })],
    ["a-0003", page({ by: "ada, in conversation on 2026-11-16: go", at: "2026-11-16T09:00:20Z" })],
    ["a-0002", page({ by: "conversion", at: "2026-11-16T07:00:00Z" })],
  ]);

  it("shows a conditional verdict as a review and includes its outstanding work in the stage", () => {
    const approval = event("2026-11-16T10:00:00Z", "review", "a-0002", { round: 2, verdict: "conditionally approved" });
    expect(logEntries("m-0001", items, [approval], new Map(), "")[0]).toMatchObject({ text: "Review 2 of a-0002: conditionally approved", tone: "review" });
    expect(stage({ ...row("a-0002", "approved"), approval_note: "1 fix to make" }, [])).toBe("approved, 1 fix to make");
  });

  it("names the steps newest first, and marks what waited on the human", () => {
    const log = logEntries("m-0001", items, events, pages, "Ada");
    expect(log.map((e) => [e.text, e.waited])).toEqual([
      ["Started a-0001", false],
      ['Ada readied 2 items: "go"', true],
      ["Review 1 of a-0002: changes requested", true],
      ["Plan merged: mission agreed", false],
    ]);
  });

  it("counts no ready mark as the human's while the caller is not known", () => {
    const log = logEntries("m-0001", items, events, pages, "");
    expect(log.map((e) => e.text)).toEqual(["Started a-0001", "Readied a-0001", "Review 1 of a-0002: changes requested", "Plan merged: mission agreed"]);
  });
});

describe("a done item's stage", () => {
  it("says merged only where the service establishes the item's own merge, whatever the commit subjects say", () => {
    const merged = [event("2026-11-16T07:00:00Z", "merged", "a-0001")];
    const done = (ended: ItemRow["ended"]) => row("a-0001", "done", false, { ended });
    expect(stage(done({ how: "merged", commit: "c", branch: "a-0001" }), [])).toBe("merged");
    expect(stage(done({ how: "closed", commit: "c" }), merged)).toBe("done");
    expect(stage(done({ how: "carried", commit: "c", branch: "backlog/x" }), merged)).toBe("done");
    expect(stage(done({ how: "unknown" }), merged)).toBe("done");
  });
});
