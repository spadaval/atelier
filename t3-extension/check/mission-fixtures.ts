// Fixture missions for test-mission.mjs, as the Desk's reads would give them: each scenario maps
// the paths the mission page reads to their answers. The clock is fixed at NOW.
import type { Agent } from "../../desk/src/api/Agent";
import type { HistoryEvent } from "../../desk/src/api/HistoryEvent";
import type { ItemPage } from "../../desk/src/api/ItemPage";
import type { ItemRow } from "../../desk/src/api/ItemRow";
import type { MissionPage } from "../../desk/src/api/MissionPage";
import type { PlanStanding } from "../../desk/src/api/PlanStanding";
import type { ThreadInfo } from "../../desk/src/api/ThreadInfo";
import { paths } from "../src/mission/model";

export const NOW = Date.parse("2026-11-17T12:00:00Z");
export const REPO = "atelier";
export const minutes = (n: number) => new Date(NOW - n * 60_000).toISOString();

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

export function item(id: string, title: string, status: ItemRow["status"], more: Partial<ItemRow> = {}): ItemRow {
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
export function agent(identity: string, role: Agent["role"], itemId: string | null, live: boolean): Agent {
  return { identity, role, item: itemId, thread: live ? { title: identity, status: "running", provider: "claudeAgent", model: "claude-opus-5-5", link: null } : null };
}
function thread(id: string, title: string, status: string, changedMinutesAgo: number, startedMinutesAgo: number, lastLine: string, pendingRequests = 0): ThreadInfo {
  return { id, title, status, updated_at: minutes(changedMinutesAgo), parent: null, model: "claude-opus-5-5", live: true, started_at: minutes(startedMinutesAgo), last_line: lastLine, pending_requests: pendingRequests };
}
const sections = [
  { heading: "Why", markdown: "The page wasted its space." },
  { heading: "Outcome", markdown: "The mission page says what needs you.\n\n- It has **no** progress log.\n- Its rows open `threads` and items." },
  { heading: "Success criteria", markdown: "- needs-you-first: the page lists what needs the human first." },
];
export function mission(id: string, title: string, status: MissionPage["mission"]["status"], items: ItemRow[], threads: Agent[], more: Partial<MissionPage> = {}): MissionPage {
  const counts = [...new Set(items.map((i) => i.status))].map((s) => ({ status: s, count: items.filter((i) => i.status === s).length }));
  return {
    commit: "0".repeat(40),
    mission: {
      id,
      title,
      status,
      state: status === "done" ? "done" : "open",
      labels: [],
      lead: threads.find((t) => t.role === "lead")?.identity ?? null,
      created_at: minutes(600),
      in_progress: status === "open",
      begun: items.some((i) => i.status !== "open" && i.status !== "dropped"),
      counts,
      waiting: items.filter((i) => i.needs_human).map((i) => i.id),
      branch: null,
    },
    sections,
    dropped: null,
    read_at: "0".repeat(40),
    pull_request: null,
    round: null,
    stop_on: null,
    can_stop: false,
    can_authorize: false,
    stop_commands: [],
    documents: [],
    items,
    plan_reviews: [],
    plan_changes: [],
    threads,
    t3: { reachable: true, age_seconds: 5, error: null },
    fetched: { at: minutes(1), error: null } as unknown as MissionPage["fetched"],
    ...more,
  };
}
const event = (id: string, kind: HistoryEvent["kind"], minutesAgo: number, more: Partial<HistoryEvent> = {}): HistoryEvent => ({
  commit: "0".repeat(40),
  at: minutes(minutesAgo),
  kind,
  id,
  record: null,
  title: null,
  round: null,
  verdict: null,
  subject: `${kind} ${id}`,
  ...more,
});
function itemPage(row: ItemRow, pr: ItemPage["pull_request"]): ItemPage {
  return { row, pull_request: pr } as unknown as ItemPage;
}

type Scenario = { id: string; answers: Record<string, unknown> };
/**
 * Where a change to a plan stands for its merge: `counted` verdicts of those it needs, and
 * `unanswered` findings, each owed as a requirement; the human's go-ahead covers it.
 */
export function standing(branch: string, amendment: boolean, counted: number, unanswered: number): PlanStanding {
  const required = amendment ? 1 : 2;
  const findings = Array.from({ length: unanswered }, (_, at) => ({ name: `1-pl4n.${at + 1}`, title: "Say who runs it" }));
  return {
    branch,
    amendment,
    round: 1,
    reviews: [],
    counted,
    required,
    fixed: 0,
    declined: [],
    unanswered: findings,
    changed: [],
    ready: counted >= required && unanswered === 0,
    head: "7".repeat(40),
    go_ahead: { state: "covered", covers: ["Why"], covering: { from: "human", commit: "7".repeat(40), relayed_by: null, at: minutes(60), direction: "go" } },
    requirements: [
      ...(counted < required ? [{ kind: "refused", reason: "too few plan reviews", resolver: "reviewer" as const, decision: false, message: `it needs ${required - counted} more independent review` }] : []),
      ...findings.map((f) => ({ kind: "refused", reason: "plan finding unanswered", resolver: "planner" as const, decision: false, message: `finding ${f.name} has no answer` })),
    ],
  };
}

function scenario(page: MissionPage, events: HistoryEvent[], threads: ThreadInfo[], pages: ItemPage[] = []): Scenario {
  const id = page.mission.id;
  const answers: Record<string, unknown> = {
    [paths.mission(REPO, id)]: page,
    [paths.history(REPO, [id, ...page.items.map((i) => i.id)])]: { repo: REPO, events },
  };
  for (const t of threads) answers[paths.thread(t.id)] = t;
  for (const p of pages) answers[paths.item(REPO, p.row.id)] = p;
  return { id, answers };
}

const runningItems = [
  item("atelier-r001", "Decide whether the page keeps a progress log", "building", { needs_human: true }),
  item("atelier-r002", "Draw the lanes from commit subjects", "in_review", { reviewer: "thread:quiet" }),
  item("atelier-r003", "Read every Desk through the loader's gate", "building", { holder: "thread:busy" }),
  item("atelier-r004", "Fold the merged items to one line", "approved", { holder: "thread:merging" }),
  item("atelier-r005", "Show the Result as written", "done"),
  item("atelier-r006", "Stack the page below 560 pixels", "open", { startable: true }),
  item("atelier-r007", "Name each key on its button", "open"),
  item("atelier-r008", "Wait for the decision", "open", { startable: false, waiting_on: ["atelier-r001"], cannot_start: ["atelier-r001 is done (it is building)"] }),
  // An amendment's: not on the base until its branch merges.
  item("atelier-r009", "Add what the amendment asks", "open", {
    startable: false,
    branch: { name: "origin/atelier-rm01", merged: false },
    proposal: { branch: "origin/atelier-rm01", reason: "atelier-r009 is proposed on origin/atelier-rm01: it starts once that branch merges" },
  }),
  item("atelier-r010", "Start over on a clean branch", "open", {
    startable: false,
    branch: { name: "atelier-r010", merged: false },
    cannot_start: ["No branch atelier-r010 exists yet (one does; if nothing on it is needed, delete it with `git branch -D atelier-r010`)"],
  }),
  item("atelier-r011", "Resolve the remaining condition", "approved", { approval_note: "1 condition waits on the lead" }),
];

/**
 * An item with model facts its other fields do not imply: how a done one ended, a proposal, a
 * decision owed with no needs-human label.
 */
function served(row: ItemRow, more: Partial<ItemRow> = {}): ItemRow {
  return { ...row, ...more };
}
const proposedReason = "atelier-s004 is proposed on origin/backlog/file-atelier-s004: it starts once that branch merges";
const servedItems = [
  served(item("atelier-s001", "Merge through its own branch", "done"), { ended: { how: "merged", commit: "1".repeat(40), branch: "atelier-s001" } }),
  // A commit subject names it merged, but the model says it was closed: it is done, not merged.
  served(item("atelier-s002", "Close what another item did", "done"), { ended: { how: "closed", commit: "2".repeat(40) } }),
  served(item("atelier-s003", "Ride along on a backlog branch", "done"), { ended: { how: "carried", commit: "3".repeat(40), branch: "backlog/tidy" } }),
  // Proposed on a backlog branch whose name ends with its ID, which the old reading took for its own branch.
  served(item("atelier-s004", "File what the review found", "open", { startable: false, branch: { name: "origin/backlog/file-atelier-s004", merged: false } }), {
    proposal: { branch: "origin/backlog/file-atelier-s004", reason: proposedReason },
    next: { action: "start", command: "atelier start atelier-s004", unmet: [{ kind: "refused", resolver: "planner", decision: false, message: proposedReason }] },
  }),
  // Round 3 asked for changes in an item of no mission's lead: the human rules. No needs-human label.
  served(item("atelier-s005", "Rule on the third round", "changes_requested", { holder: "thread:capped" }), {
    decisions: [{ by: "human", kind: "round cap", message: "round 3 asked for changes; the human rules before another round" }],
  }),
];

/** An amendment of the Scope with its review in, which waits for the human's go-ahead. */
const goAheadOwed: PlanStanding = {
  ...standing("origin/backlog/sm01-scope", true, 1, 0),
  ready: false,
  go_ahead: { state: "missing", covers: ["Scope"], covering: null },
  requirements: [{ kind: "refused", reason: "no go-ahead", resolver: "human", decision: true, message: "the human has not given a go-ahead" }],
};
/** An amendment reviewed and covered by a go-ahead, held by a go-ahead line that does not read. */
const lineOwed: PlanStanding = {
  ...standing("origin/backlog/sm01-why", true, 1, 0),
  ready: false,
  go_ahead: { state: "covered", covers: ["Why"], covering: { from: "human", commit: "6".repeat(40), relayed_by: null, at: minutes(30), direction: "go" } },
  requirements: [{ kind: "refused", reason: "invalid input", resolver: "planner", decision: false, message: "`- Broken authorization` is not a go-ahead line" }],
};

export const scenarios: Record<string, Scenario> = {
  // As the Desk's TypeScript service serves it: how each done item ended, a proposal on a backlog
  // branch with its reason, a decision the human owes with no needs-human label, and an amendment
  // that waits for the human's go-ahead.
  served: scenario(
    {
      ...mission("atelier-sm01", "Show the model's facts", "open", servedItems, [agent("thread:lead5", "lead", null, false)]),
      plan_changes: [goAheadOwed, lineOwed],
    },
    [event("atelier-sm01", "merged", 300), event("atelier-s001", "merged", 120), event("atelier-s002", "merged", 100)],
    [],
  ),
  // Done, as the TypeScript service serves it: one item merged, one closed without a merge.
  "served-done": scenario(
    mission("atelier-sm02", "Finish with what the model says", "done", [
      served(item("atelier-e001", "Merged at the end", "done"), { ended: { how: "merged", commit: "4".repeat(40), branch: "atelier-e001" } }),
      served(item("atelier-e002", "Closed by its lead", "done"), { ended: { how: "closed", commit: "5".repeat(40) } }),
    ], [], { sections: [...sections, { heading: "Result", markdown: "Finished." }] }),
    [event("atelier-sm02", "merged", 600), event("atelier-e001", "started", 500), event("atelier-e001", "merged", 400), event("atelier-sm02", "closed", 60)].reverse(),
    [],
  ),
  // An item labelled needs-human, a reviewer quiet for 47 minutes, and two live threads still changing.
  // Three branches amend its plan: one reviewed with a finding its planner has not answered, one
  // ready, and one an item's own, where merge refuses a plan change whatever its reviews.
  "needs-you": scenario(
    {
      ...mission("atelier-rm01", "Make the mission page say what needs you", "open", runningItems, [
        agent("thread:lead", "lead", null, true),
        agent("thread:quiet", "reviewer", "atelier-r002", true),
        agent("thread:busy", "implementer", "atelier-r003", true),
        agent("thread:merging", "implementer", "atelier-r004", true),
        agent("thread:ended", "implementer", "atelier-r005", false),
      ]),
      plan_changes: [
        standing("origin/atelier-rm01", true, 1, 1),
        standing("origin/backlog/rm01-scope", true, 1, 0),
        { ...standing("origin/atelier-r003", true, 1, 0), ready: false, refused: "It is on the branch of item atelier-r003, and an item's branch changes no plan." },
      ],
    },
    [event("atelier-rm01", "merged", 300), event("atelier-r005", "started", 240), event("atelier-r005", "merged", 120)],
    [
      thread("thread:lead", "Lead atelier-rm01", "running", 2, 280, "Waiting on r002's review"),
      thread("thread:quiet", "Review atelier-r002", "running", 47, 90, "$ cargo nextest run"),
      thread("thread:busy", "Implement atelier-r003", "running", 1, 38, "$ pnpm vitest run app/src/modules/route"),
      thread("thread:merging", "Merge atelier-r004", "running", 3, 12, "Waiting for CI on #214"),
    ],
  ),
  // No item labelled needs-human; one implementer began waiting on a person a minute ago.
  waiting: scenario(
    mission(
      "atelier-rm02",
      "Read the Desk through the gate",
      "open",
      [item("atelier-w001", "Ask which Desk to read", "building", { holder: "thread:asks" }), item("atelier-w002", "Count the merged items", "done")],
      [agent("thread:asks", "implementer", "atelier-w001", true), agent("thread:planner", "planner", null, false)],
    ),
    [event("atelier-rm02", "merged", 100)],
    [thread("thread:asks", "Implement atelier-w001", "waiting", 1, 20, "Which Desk should the page read?")],
  ),
  // An implementer stopped on a shell command's approval: T3 Code's list and its full read both say
  // `running`, and the full read says one request of the human is pending.
  approval: scenario(
    mission(
      "atelier-rm05",
      "Read the Desk through the gate",
      "open",
      [item("atelier-a001", "Run the Desk's tests", "building", { holder: "thread:approval" })],
      [agent("thread:approval", "implementer", "atelier-a001", true)],
    ),
    [event("atelier-rm05", "merged", 100)],
    [thread("thread:approval", "Implement atelier-a001", "running", 2, 20, "Bash: Run the Desk's tests", 1)],
  ),
  // Nothing needs the human: one thread at work, still changing.
  calm: scenario(
    mission(
      "atelier-rm03",
      "Keep the sidebar's count",
      "open",
      [item("atelier-c001", "Count waiting threads", "building", { holder: "thread:calm" }), item("atelier-c002", "Draft the next step", "open")],
      [agent("thread:lead3", "lead", null, false), agent("thread:calm", "implementer", "atelier-c001", true)],
    ),
    [event("atelier-rm03", "merged", 60)],
    [thread("thread:calm", "Implement atelier-c001", "running", 4, 25, "Reading src/sidebar.ts")],
  ),
  // A running thread that begins waiting: the mission's second read lists it as waiting, while its
  // full answer still says running (test-mission.mjs fails the full read after the first).
  "turns-waiting": (() => {
    const items = [item("atelier-t001", "Ask which Desk to read", "building", { holder: "thread:turns" })];
    const running = mission("atelier-rm04", "Read the Desk through the gate", "open", items, [agent("thread:turns", "implementer", "atelier-t001", true)]);
    const waiting = structuredClone(running);
    waiting.threads[0].thread!.status = "waiting";
    const made = scenario(running, [event("atelier-rm04", "merged", 100)], [thread("thread:turns", "Implement atelier-t001", "running", 1, 20, "Reading src/desk.ts")]);
    made.answers[paths.mission(REPO, "atelier-rm04")] = { sequence: [running, waiting] };
    return made;
  })(),
  // Done: two merged items, one with three review rounds and its pull request, one with one round
  // whose pull request the Desk does not know (pull_request null); and one built, reviewed and dropped.
  done: (() => {
    const d1 = item("atelier-d001", "Let a host theme the embedded Desk", "done");
    const d2 = item("atelier-d002", "Lay the Desk out for a panel", "done");
    const d3 = item("atelier-d003", "Theme the Desk from the host's palette", "dropped");
    return scenario(
      mission("atelier-dm01", "Make the Desk feel native inside T3 Code", "done", [d2, d1, d3], [agent("thread:lead4", "lead", null, true)], {
        sections: [...sections, { heading: "Result", markdown: "The Desk has an embedded mode under `/embed` and a host contract.\n\nAll 7 success criteria are checked by a test." }],
      }),
      [
        event("atelier-dm01", "merged", 600),
        event("atelier-d002", "started", 590),
        event("atelier-d002", "submitted", 560),
        event("atelier-d002", "review", 545, { round: 1, verdict: "approved" }),
        event("atelier-d002", "merged", 540),
        event("atelier-d001", "started", 500),
        event("atelier-d001", "submitted", 450),
        event("atelier-d001", "review", 420, { round: 1, verdict: "changes requested" }),
        event("atelier-d001", "submitted", 380),
        event("atelier-d001", "review", 360, { round: 2, verdict: "changes requested" }),
        event("atelier-d001", "submitted", 330),
        event("atelier-d001", "review", 300, { round: 3, verdict: "conditionally approved" }),
        event("atelier-d001", "merged", 290),
        // Built and reviewed once, then dropped two hours before the close.
        event("atelier-d003", "started", 480),
        event("atelier-d003", "submitted", 400),
        event("atelier-d003", "review", 390, { round: 1, verdict: "changes requested" }),
        event("atelier-d003", "dropped", 300),
        event("atelier-dm01", "closed", 180),
      ].reverse(),
      [],
      [itemPage(d1, { number: 172, url: "https://example.invalid/pull/172", state: "MERGED" }), itemPage(d2, null)],
    );
  })(),
};
