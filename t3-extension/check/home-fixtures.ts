// Fixture repositories for test-home.mjs, as the Desk's reads would give them: each scenario maps
// the paths the project home reads to their answers. The clock is fixed at NOW, in UTC.
import type { Agent } from "../../desk/src/api/Agent";
import type { HistoryEvent } from "../../desk/src/api/HistoryEvent";
import type { ItemRow } from "../../desk/src/api/ItemRow";
import type { MissionPage } from "../../desk/src/api/MissionPage";
import type { MissionRow } from "../../desk/src/api/MissionRow";
import type { MissionsResponse } from "../../desk/src/api/MissionsResponse";
import type { Status } from "../../desk/src/api/Status";
import { paths } from "../src/home/model";

export const NOW = Date.parse("2026-11-17T12:00:00Z");
export const REPO = "atelier";
const minutes = (n: number) => new Date(NOW - n * 60_000).toISOString();

/**
 * The model's facts the Desk reads from core, as they follow from an item's other fields: started
 * from its status, a needs-human item that is not finished owes the human a decision, a done item
 * merged through its own branch, and an open one's `start` lacks its `cannot_start` lines.
 */
function modelFacts(id: string, status: ItemRow["status"], more: Partial<ItemRow>) {
  const needsHuman = more.needs_human ?? false;
  const finished = status === "done" || status === "dropped";
  const unmet = (more.cannot_start ?? []).map((message) => ({ kind: "blocked", resolver: "blocker" as const, decision: false, message }));
  return {
    started: ["building", "in_review", "changes_requested", "approved"].includes(status),
    waits_on_human: needsHuman && !finished,
    ended: status === "done" ? { how: "merged" as const, commit: "0".repeat(40), branch: id } : null,
    next: status === "open" && !needsHuman ? { action: "start", command: `atelier start ${id}`, unmet } : null,
    decisions: needsHuman && !finished ? [{ by: "human" as const, kind: "needs-human label", message: "labelled needs-human: it waits on a human's answer" }] : [],
    proposal: null,
  };
}

function item(id: string, title: string, status: Status, more: Partial<ItemRow> = {}): ItemRow {
  return {
    id,
    title,
    status,
    priority: "medium",
    labels: [],
    needs_human: false,
    startable: status === "open",
    blockers: [],
    waiting_on: [],
    holder: null,
    reviewer: null,
    cannot_start: [],
    needs: [],
    branch: null,
    report_written: false,
    dropped: null,
    approved_at: null,
    ...modelFacts(id, status, more),
    ...more,
  };
}
function row(id: string, title: string, state: MissionRow["state"], items: ItemRow[], inProgress = false): MissionRow {
  return {
    id,
    title,
    status: state === "proposed" ? "proposed" : "open",
    state,
    labels: [],
    lead: null,
    created_at: minutes(10_000),
    in_progress: inProgress,
    begun: inProgress || items.some((i) => i.status !== "open" && i.status !== "dropped"),
    counts: [...new Set(items.map((i) => i.status))].map((status) => ({ status, count: items.filter((i) => i.status === status).length })),
    waiting: items.filter((i) => i.needs_human).map((i) => i.id),
    branch: null,
  } as MissionRow;
}
function page(mission: MissionRow, items: ItemRow[], threads: Agent[] = []): MissionPage {
  return { mission, items, threads, sections: [], plan_reviews: [], documents: [], t3: { reachable: true, age_seconds: 5, error: null } } as unknown as MissionPage;
}
const event = (id: string, kind: HistoryEvent["kind"], record: HistoryEvent["record"], title: string, minutesAgo: number): HistoryEvent => ({
  commit: "0".repeat(40),
  at: minutes(minutesAgo),
  kind,
  id,
  record,
  title,
  round: null,
  verdict: null,
  subject: `${kind} ${id}`,
});
const missions = (rows: MissionRow[]): MissionsResponse => ({ commit: "0".repeat(40), missions: rows, loose: 0, fetched: { remote: "origin", at: minutes(3), error: null, every_seconds: 300 } });

type Scenario = Record<string, unknown>;

// A mission in each of Now, Next and Later, loose items started and open, and a week with steps on three days.
const nowItems = [
  item("atelier-n001", "Draw the lanes", "done"),
  item("atelier-n002", "Fold a mission open", "building", { holder: "thread:impl" }),
  item("atelier-n003", "Read the week", "in_review", { holder: "thread:impl", reviewer: "thread:gone%3Areviewer01" }),
  item("atelier-n004", "Wait for the lanes", "open", { blockers: [{ id: "atelier-n002", status: "building" }], waiting_on: ["atelier-n002"], startable: false }),
  item("atelier-n005", "Decide the colours", "open", { needs_human: true }),
];
const nowMission = row("atelier-nm01", "Draw the project home natively", "open", nowItems, true);
const nextItems = [item("atelier-x001", "Write the plan's first item", "open"), item("atelier-x002", "Then the second", "open")];
const nextMission = row("atelier-xm01", "Agreed, not started", "open", nextItems);
const laterMission = row("atelier-lm01", "A proposed plan", "proposed", []);
const loose = [
  item("atelier-l001", "A loose item awaiting its fix", "approved", { approval_note: "1 fix to make", holder: "thread:loose", priority: "critical" }),
  // Not in the order the home lists them: the Desk gives no order by priority.
  item("atelier-l003", "Another loose open item", "open", { priority: "low" }),
  item("atelier-l005", "A loose item as urgent as another", "open", { priority: "high" }),
  item("atelier-l002", "A loose open item", "open", { priority: "high" }),
  item("atelier-l004", "The most urgent loose item", "open", { priority: "critical" }),
];
const threads: Agent[] = [
  { identity: "thread:impl", role: "implementer", item: "atelier-n002", thread: { title: "Implement the fold", status: "running", provider: "claudeAgent", model: "claude-opus-5-5", link: null } },
  { identity: "thread:gone%3Areviewer01", role: "reviewer", item: "atelier-n003", thread: null },
];
const full: Scenario = {
  [paths.missions(REPO)]: missions([nowMission, nextMission, laterMission, row("atelier-dm01", "Done and gone", "done", [item("atelier-d001", "Old", "done")])]),
  [paths.roadmap(REPO)]: { repo: REPO, loose },
  [paths.week(REPO)]: {
    repo: REPO,
    // Newest first, as the Desk gives them.
    events: [
      event("atelier-n003", "submitted", "item", "Read the week", 20),
      event("atelier-n001", "merged", "item", "Draw the lanes", 60),
      event("atelier-n001", "started", "item", "Draw the lanes", 300),
      event("atelier-n002", "started", "item", "Fold a mission open", 26 * 60),
      event("atelier-xm01", "merged", "mission", "Agreed, not started", 3 * 24 * 60),
      event("atelier-old1", "merged", "item", "Older than a week", 9 * 24 * 60),
    ],
  },
  [paths.mission(REPO, nowMission.id)]: page(nowMission, nowItems, threads),
  [paths.mission(REPO, nextMission.id)]: page(nextMission, nextItems),
  [paths.mission(REPO, laterMission.id)]: page(laterMission, []),
};

// A repository with nothing open: no mission, no loose item, nothing this week.
const empty: Scenario = {
  [paths.missions(REPO)]: missions([]),
  [paths.roadmap(REPO)]: { repo: REPO, loose: [] },
  [paths.week(REPO)]: { repo: REPO, events: [] },
};

// Whether a mission has begun is the model's. atelier-pm01's only started item is proposed on
// another branch, so it has not begun, though its counts show one building.
const proposedOnly = [item("atelier-p001", "Proposed elsewhere and started there", "building"), item("atelier-p002", "Its first own item", "open")];
const servedNext = { ...row("atelier-pm01", "Agreed, its own items not started", "open", proposedOnly), begun: false } as MissionRow;
const servedNow = { ...row("atelier-qm01", "Agreed and under way", "open", [item("atelier-q001", "Under way", "done")]), begun: true } as MissionRow;
const served: Scenario = {
  [paths.missions(REPO)]: missions([servedNext, servedNow]),
  [paths.roadmap(REPO)]: { repo: REPO, loose: [{ ...item("atelier-l010", "A loose item under way", "building"), started: true }] },
  [paths.week(REPO)]: { repo: REPO, events: [] },
  [paths.mission(REPO, servedNext.id)]: page(servedNext, proposedOnly),
  [paths.mission(REPO, servedNow.id)]: page(servedNow, [item("atelier-q001", "Under way", "done")]),
};

export const scenarios: Record<string, Scenario> = { full, empty, served };
