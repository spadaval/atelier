// Runs the extension against a stand-in for Pi: no model, no Pi install.
// `node --test test.mjs` (Node 22.18 or later, which runs TypeScript directly).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  groundTruth,
  guardEvent,
  HANDOFF_TOOL,
  readVerdict,
  section,
  sessionName,
  standingFromOrientation,
  unticked,
} from "./lib.ts";

// Every test logs somewhere disposable, never to the real ~/.local/state/atelier-pi.
const SCRATCH_LOGS = mkdtempSync(join(tmpdir(), "pi-ext-logs-"));
process.env.ATELIER_PI_LOG_DIR = SCRATCH_LOGS;

const ITEM = `---
id: demo-1
title: Print the merge line
status: building
---

## Goal

Show the merge line of the first item.

## Done when

- [x] The line prints for a later item.
- [ ] The line prints for the first item.
- [ ] A test covers a repository with one merge.

## Report
`;

const MISSION = `---
id: demo-m
title: "Edit home from the web"
---

## Outcome

Home is edited on a big screen.

## Success criteria

- round-trip: one save shows on the phone.

## Scope

Not this.
`;

/** A checkout with one item and one mission, on the branch given. */
function checkout(branch) {
  const dir = mkdtempSync(join(tmpdir(), "pi-ext-"));
  mkdirSync(join(dir, ".atelier/items/demo-1"), { recursive: true });
  mkdirSync(join(dir, ".atelier/missions/demo-m"), { recursive: true });
  writeFileSync(join(dir, ".atelier/items/demo-1/item.md"), ITEM);
  writeFileSync(join(dir, ".atelier/missions/demo-m/mission.md"), MISSION);
  const git = (...args) => execFileSync("git", args, { cwd: dir, stdio: "ignore" });
  git("init", "-q", "-b", branch);
  return dir;
}

/** t1 implements demo-1, in its checkout on branch demo-1. */
const IMPLEMENTER = { branch: "demo-1", record: { kind: "item", id: "demo-1" }, held: ["demo-1"] };
/** t1 reviews demo-1, in its checkout on branch demo-1. */
const REVIEWER = { branch: "demo-1", record: { kind: "item", id: "demo-1" }, reviewing: ["demo-1"] };

/**
 * Executables named `atelier` and a guard, first on PATH for the extension
 * under test. The `atelier` answers `status --json` with the orientation of
 * `standing` (or refuses the flag when it is null, as an `atelier` without it
 * does) and prints `status` otherwise.
 */
function fakeBin({ status, guard = "{}", standing = IMPLEMENTER }) {
  const bin = mkdtempSync(join(tmpdir(), "pi-ext-bin-"));
  tracker(bin, { status, standing });
  writeFileSync(join(bin, "guard"), `#!/bin/sh\ncat > "${bin}/seen"\nprintf '%s' '${guard}'\n`);
  chmodSync(join(bin, "guard"), 0o755);
  return bin;
}

/** Writes `bin/atelier` as `fakeBin` describes, replacing any there. */
function tracker(bin, { status, standing }) {
  writeFileSync(join(bin, "status.txt"), `${status}\n`);
  if (standing) writeFileSync(join(bin, "status.json"), JSON.stringify(orientation(standing)));
  const json = standing ? `cat "${bin}/status.json"` : `echo "error: unexpected argument '--json' found" >&2; exit 2`;
  writeFileSync(join(bin, "atelier"), `#!/bin/sh\ncase " $* " in *" --json "*) ${json} ;; *) cat "${bin}/status.txt" ;; esac\n`);
  chmodSync(join(bin, "atelier"), 0o755);
}

/** An orientation as `atelier status --json` prints it, version 6, with only the fields the extension reads. */
function orientation({ caller = "t1", branch, record, held = [], reviewing = [], reviewingPlans = [], led = [], version = 6 }) {
  return {
    schema: "atelier.orientation",
    version,
    caller,
    checkout: { branch, record },
    held: held.map((id) => ({ id })),
    reviewing: reviewing.map((id) => ({ id })),
    reviewingPlans: reviewingPlans.map((id) => ({ mission: { id } })),
    led: led.map((id) => ({ mission: { id } })),
  };
}

/** Load the extension into a stand-in for Pi and return its handlers and what it sent. */
async function load() {
  const handlers = {};
  const sent = [];
  const tools = {};
  const pi = {
    on: (name, handler) => ((handlers[name] ??= []).push(handler)),
    sendMessage: (message, options) => sent.push({ message, options }),
    appendEntry: () => {},
    registerTool: (tool) => (tools[tool.name] = tool),
  };
  const { default: factory } = await import(`./index.ts?${Math.random()}`);
  factory(pi);
  const fire = async (name, event, ctx) => {
    let last;
    for (const handler of handlers[name] ?? []) last = (await handler(event, ctx)) ?? last;
    return last;
  };
  return { fire, sent, tools };
}

test("a handoff tool is matched by suffix, as Codex's hook matches it", () => {
  for (const name of ["mcp__t3-code__delegate_task", "mcp__t3_code__t3_thread_send", "spawn_agent"]) {
    assert.ok(HANDOFF_TOOL.test(name), name);
  }
  for (const name of ["bash", "edit", "mcp__t3-code__t3_thread_read", "background_start"]) {
    assert.ok(!HANDOFF_TOOL.test(name), name);
  }
});

test("the guard is sent Codex's hook event and only an explicit deny blocks", () => {
  assert.deepEqual(JSON.parse(guardEvent("delegate_task", { task: "hi" })), {
    hook_event_name: "PreToolUse",
    tool_name: "delegate_task",
    tool_input: { task: "hi" },
  });
  assert.deepEqual(readVerdict("{}"), { deny: false });
  assert.deepEqual(readVerdict("not json"), { deny: false });
  assert.deepEqual(
    readVerdict('{"hookSpecificOutput":{"permissionDecision":"deny","permissionDecisionReason":"fused"}}'),
    { deny: true, reason: "fused" },
  );
});

test("structured status gives identity, role and the checkout's record; anything else is not read as one", () => {
  const item = { kind: "item", id: "demo-1" };
  // The role is the caller's on the checkout's record, whatever order the text would name roles in.
  assert.deepEqual(standingFromOrientation(JSON.stringify(orientation({ branch: "x/demo-1", record: item, held: ["demo-2"], reviewing: ["demo-1"] }))), {
    caller: "t1",
    role: "reviewer",
    item: "demo-1",
    mission: null,
    ledMission: null,
  });
  const of = (o) => standingFromOrientation(JSON.stringify(orientation(o)));
  assert.equal(of({ branch: "demo-2", record: { kind: "item", id: "demo-2" }, held: ["demo-2"], reviewing: ["demo-1"] }).role, "implementer");
  // Off its records' branches, a thread that only reviews is a reviewer, of an item or a plan, and one that holds an item implements.
  assert.equal(of({ branch: "master", record: null, reviewing: ["demo-1"] }).role, "reviewer");
  assert.equal(of({ branch: null, record: null, reviewingPlans: ["demo-m"] }).role, "reviewer");
  assert.equal(of({ branch: "master", record: null, held: ["demo-2"], reviewing: ["demo-1"] }).role, "implementer");
  assert.equal(of({ branch: "master", record: null }).role, null);
  const lead = of({ branch: "x/backlog/notes", record: { kind: "backlog", slug: "notes" }, led: ["demo-m"], caller: "t9" });
  assert.deepEqual([lead.caller, lead.item, lead.mission, lead.ledMission], ["t9", null, null, "demo-m"]);
  assert.equal(of({ branch: "x/demo-m", record: { kind: "mission", id: "demo-m" } }).mission, "demo-m");
  // Text, another schema, or an orientation from before `checkout` gives no standing.
  assert.equal(standingFromOrientation("You are the implementer of demo-1 (thread t1)."), null);
  assert.equal(standingFromOrientation('{"schema":"other","version":6,"checkout":null}'), null);
  assert.equal(of({ branch: "demo-1", record: item, version: 5 }), null);
});

test("a record's section ends at the next heading, and only unticked lines are left", () => {
  assert.equal(section(ITEM, "Goal"), "Show the merge line of the first item.");
  assert.equal(section(ITEM, "Missing"), "");
  assert.deepEqual(unticked(section(ITEM, "Done when")), [
    "- [ ] The line prints for the first item.",
    "- [ ] A test covers a repository with one merge.",
  ]);
});

test("ground truth is the branch's item, or the led mission, or nothing", () => {
  const dir = checkout("demo-1");
  const item = groundTruth(dir, { item: "demo-1", mission: null }, null);
  assert.match(item, /You hold item demo-1: Print the merge line/);
  assert.match(item, /first item\./);
  assert.doesNotMatch(item, /later item/);
  const mission = groundTruth(dir, { item: null, mission: null }, "demo-m", "demo-1 building");
  assert.match(mission, /You lead mission demo-m: Edit home from the web/);
  assert.match(mission, /round-trip/);
  assert.match(mission, /demo-1 building/);
  assert.doesNotMatch(mission, /Not this/);
  assert.equal(groundTruth(dir, { item: "backlog/x", mission: "backlog/x" }, null), "");
  // On its mission's branch, a planner is shown the mission.
  assert.match(groundTruth(dir, { item: null, mission: "demo-m" }, null), /Outcome:\nHome is edited/);
});

test("background jobs are named per checkout", () => {
  assert.notEqual(sessionName("/a", "dev"), sessionName("/b", "dev"));
  assert.match(sessionName("/a", "dev server!"), /^atl-[0-9a-f]{6}-dev-server-$/);
});

test("the first run of a session gets atelier status and the item's unticked lines", async () => {
  const dir = checkout("demo-1");
  const bin = fakeBin({ status: "You are the implementer of demo-1 (thread t1).", guard: "{}" });
  process.env.PATH = `${bin}:${process.env.PATH}`;
  const pi = await load();
  const ctx = { cwd: dir };
  await pi.fire("session_start", { reason: "startup" }, ctx);
  const first = await pi.fire("before_agent_start", {}, ctx);
  assert.match(first.message.content, /You are the implementer of demo-1/);
  assert.match(first.message.content, /A test covers a repository with one merge/);
  assert.equal(await pi.fire("before_agent_start", {}, ctx), undefined);
});

test("nothing is said in a checkout atelier does not track", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pi-ext-plain-"));
  const pi = await load();
  assert.equal(await pi.fire("before_agent_start", {}, { cwd: dir }), undefined);
  await pi.fire("turn_end", {}, { cwd: dir });
  assert.equal(pi.sent.length, 0);
});

test("a denied handoff is blocked with the guard's reason, also from inside a script", async () => {
  const dir = checkout("demo-1");
  const deny = '{"hookSpecificOutput":{"permissionDecision":"deny","permissionDecisionReason":"fused words"}}';
  const bin = fakeBin({ status: "You are the implementer of demo-1 (thread t1).", guard: deny });
  process.env.PATH = `${bin}:${process.env.PATH}`;
  process.env.ATELIER_PI_GUARD = join(bin, "guard");
  const pi = await load();
  const ctx = { cwd: dir };
  const blocked = await pi.fire(
    "tool_call",
    { toolName: "mcp__t3-code__delegate_task", input: { task: "x" }, parentToolCallId: "codemode-1" },
    ctx,
  );
  assert.deepEqual(blocked, { block: true, reason: "fused words" });
  assert.equal(await pi.fire("tool_call", { toolName: "bash", input: { command: "ls" } }, ctx), undefined);
  process.env.ATELIER_PI_GUARD = "off";
  assert.equal(await pi.fire("tool_call", { toolName: "delegate_task", input: { task: "x" } }, ctx), undefined);
  delete process.env.ATELIER_PI_GUARD;
});

test("a reviewer cannot edit, an implementer can, and the role follows atelier commands", async () => {
  const dir = checkout("demo-1");
  const bin = fakeBin({ status: "You are the implementer of demo-1 (thread t1).", guard: "{}" });
  process.env.PATH = `${bin}:${process.env.PATH}`;
  const pi = await load();
  const ctx = { cwd: dir };
  await pi.fire("before_agent_start", {}, ctx);
  assert.equal(await pi.fire("tool_call", { toolName: "edit", input: {} }, ctx), undefined);
  tracker(bin, { status: "You are the reviewer of demo-1 (thread t1), round 1.", standing: REVIEWER });
  await pi.fire("tool_result", { toolName: "bash", input: { command: "atelier review demo-1" } }, ctx);
  const blocked = await pi.fire("tool_call", { toolName: "edit", input: {} }, ctx);
  assert.equal(blocked.block, true);
  assert.equal(await pi.fire("tool_call", { toolName: "read", input: {} }, ctx), undefined);
});

test("the records are sent again every 25 turns and after a compaction", async () => {
  const dir = checkout("demo-1");
  const bin = fakeBin({ status: "You are the implementer of demo-1 (thread t1).", guard: "{}" });
  process.env.PATH = `${bin}:${process.env.PATH}`;
  const pi = await load();
  const ctx = { cwd: dir };
  for (let turn = 0; turn < 24; turn++) await pi.fire("turn_end", {}, ctx);
  assert.equal(pi.sent.length, 0);
  await pi.fire("turn_end", {}, ctx);
  assert.equal(pi.sent.length, 1);
  assert.deepEqual(pi.sent[0].options, { triggerTurn: false });
  assert.match(pi.sent[0].message.content, /The line prints for the first item/);
  await pi.fire("session_compact", { reason: "threshold" }, ctx);
  assert.equal(pi.sent.length, 2);
  assert.match(pi.sent[1].message.content, /the records are right/);
});

test("the session log records tools, context, compaction, diagnostics and stops, and sends nothing", async () => {
  const dir = checkout("demo-1");
  const logs = mkdtempSync(join(tmpdir(), "pi-ext-log-"));
  process.env.ATELIER_PI_LOG_DIR = logs;
  try {
  const bin = fakeBin({ status: "You are the implementer of demo-1 (thread t1).", guard: "{}" });
  process.env.PATH = `${bin}:${process.env.PATH}`;
  const pi = await load();
  const ctx = {
    cwd: dir,
    sessionManager: { getSessionFile: () => "/x/sessions/2026_abc.jsonl" },
    getContextUsage: () => ({ tokens: 1234, contextWindow: 272000 }),
    hasPendingMessages: () => false,
  };
  const returned = [];
  const fire = async (name, event) => returned.push(await pi.fire(name, event, ctx));
  await fire("session_start", { reason: "startup" });
  // The first run reads status; what it read is what a stop is logged with.
  await pi.fire("before_agent_start", {}, ctx);
  await fire("tool_execution_start", { toolCallId: "a", toolName: "bash", args: { command: "ls" } });
  await fire("tool_execution_end", { toolCallId: "a", toolName: "bash", result: { content: [] }, isError: false, durationMs: 7 });
  await fire("tool_execution_start", { toolCallId: "b", toolName: "read", args: { path: "x" }, parentToolCallId: "a" });
  await fire("tool_execution_end", { toolCallId: "b", toolName: "read", result: {}, isError: true, parentToolCallId: "a" });
  await fire("turn_end", {});
  await fire("message_end", { message: { role: "assistant", diagnostics: [{ type: "openai_reasoning_dropped", details: { reason: "prefix_mismatch" } }] } });
  await fire("message_end", { message: { role: "assistant" } });
  await fire("session_compact_failed", { reason: "overflow", errorMessage: "boom" });
  await fire("agent_settled", { aborted: false });
  const sentBeforeCompact = pi.sent.length;
  const rows = readFileSync(join(logs, "2026_abc.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
  assert.deepEqual(rows.map((row) => row.event), ["session_start", "tool", "tool", "turn", "diagnostics", "compact_failed", "settled"]);
  assert.deepEqual(
    { tool: rows[1].tool, parent: rows[1].parent, argBytes: rows[1].argBytes, durationMs: rows[1].durationMs, isError: rows[1].isError },
    { tool: "bash", parent: null, argBytes: 16, durationMs: 7, isError: false },
  );
  assert.deepEqual({ parent: rows[2].parent, isError: rows[2].isError, durationMs: rows[2].durationMs }, { parent: "a", isError: true, durationMs: null });
  assert.equal(rows[3].context.tokens, 1234);
  assert.equal(rows[4].diagnostics[0].details.reason, "prefix_mismatch");
  assert.deepEqual(
    { branch: rows[6].branch, item: rows[6].item, itemStatus: rows[6].itemStatus, role: rows[6].role, pendingMessages: rows[6].pendingMessages },
    { branch: "demo-1", item: "demo-1", itemStatus: "building", role: "implementer", pendingMessages: false },
  );
  // The logging handlers return nothing and send nothing: a log cannot steer the run.
  assert.ok(returned.every((value) => value === undefined));
  assert.equal(sentBeforeCompact, 0);
  await pi.fire("session_compact", { reason: "threshold", fromExtension: false, willRetry: false }, ctx);
  const compact = JSON.parse(readFileSync(join(logs, "2026_abc.jsonl"), "utf8").trim().split("\n").at(-1));
  assert.equal(compact.event, "compact");
  assert.equal(compact.reason, "threshold");
  assert.equal(rows[1].toolCallId, "a");
  assert.equal(rows[2].toolCallId, "b");
  assert.ok(rows[1].wallMs >= 0);
  assert.equal(rows[1].resultBytes, Buffer.byteLength(JSON.stringify({ content: [] })));
  assert.ok(!("args" in rows[1]) && !("result" in rows[1]));
  const { size } = await import("./log.ts");
  assert.equal(size("é"), 4);
  // A log directory that cannot be written loses the lines and nothing else.
  writeFileSync(join(logs, "a-file"), "");
  process.env.ATELIER_PI_LOG_DIR = join(logs, "a-file", "logs");
  await pi.fire("turn_end", {}, ctx);
  await pi.fire("agent_settled", { aborted: true }, ctx);
  // Diagnostics that cannot be serialized still leave a row, without their content.
  process.env.ATELIER_PI_LOG_DIR = logs;
  const loop = {}; loop.self = loop;
  await pi.fire("message_end", { message: { role: "assistant", diagnostics: [loop] } }, ctx);
  const last = JSON.parse(readFileSync(join(logs, "2026_abc.jsonl"), "utf8").trim().split("\n").at(-1));
  assert.deepEqual({ event: last.event, count: last.count, bytes: last.bytes, diagnostics: last.diagnostics }, { event: "diagnostics", count: 1, bytes: -1, diagnostics: null });
  // A context that throws once the session is gone does not surface an error.
  const stale = { ...ctx, getContextUsage: () => { throw new Error("stale"); }, hasPendingMessages: () => { throw new Error("stale"); } };
  await pi.fire("turn_end", {}, stale);
  await pi.fire("agent_settled", { aborted: false }, stale);
  } finally {
    process.env.ATELIER_PI_LOG_DIR = SCRATCH_LOGS;
  }
});

test("with structured status, a prefixed branch finds its item and the reviewer's restriction follows the checkout's record", async () => {
  const dir = checkout("x/demo-1");
  // The text names the implementer role first: reading the first role word would wrongly allow edits.
  const text = "You are the implementer of demo-2 (thread t1).\nYou are the reviewer of demo-1 (thread t1), round 1.";
  const bin = fakeBin({ status: text, standing: { branch: "x/demo-1", record: { kind: "item", id: "demo-1" }, held: ["demo-2"], reviewing: ["demo-1"] } });
  process.env.PATH = `${bin}:${process.env.PATH}`;
  const pi = await load();
  const ctx = { cwd: dir };
  await pi.fire("session_start", { reason: "startup" }, ctx);
  const first = await pi.fire("before_agent_start", {}, ctx);
  // The model is shown the text, and the item the prefixed branch belongs to, from the checkout's own file.
  assert.match(first.message.content, /You are the implementer of demo-2/);
  assert.match(first.message.content, /You hold item demo-1: Print the merge line/);
  assert.match(first.message.content, /A test covers a repository with one merge/);
  const blocked = await pi.fire("tool_call", { toolName: "edit", input: {} }, ctx);
  assert.equal(blocked?.block, true);
  // A local draft that ticks a line is what the reminder shows: the checklist is read from the checkout.
  writeFileSync(join(dir, ".atelier/items/demo-1/item.md"), ITEM.replace("- [ ] A test covers", "- [x] A test covers"));
  await pi.fire("session_compact", { reason: "threshold" }, ctx);
  assert.doesNotMatch(pi.sent.at(-1).message.content, /A test covers/);
  assert.match(pi.sent.at(-1).message.content, /The line prints for the first item/);
});

test("a checkout switched outside any atelier command moves the reviewer's restriction with it", async () => {
  const dir = checkout("x/demo-2");
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t.invalid", ...args], { cwd: dir, stdio: "ignore" });
  git("add", "-A");
  git("commit", "-q", "-m", "records");
  git("branch", "x/demo-1");
  // A tracker whose orientation follows the real checkout: t1 implements demo-2 and reviews demo-1.
  const bin = mkdtempSync(join(tmpdir(), "pi-ext-bin-"));
  for (const id of ["demo-1", "demo-2"]) {
    const o = orientation({ branch: `x/${id}`, record: { kind: "item", id }, held: ["demo-2"], reviewing: ["demo-1"] });
    writeFileSync(join(bin, `x-${id}.json`), JSON.stringify(o));
  }
  writeFileSync(
    join(bin, "atelier"),
    `#!/bin/sh\nb=$(git branch --show-current | tr / -)\ncase " $* " in *" --json "*) cat "${bin}/$b.json" ;; *) echo "You are the implementer of demo-2 (thread t1)." ;; esac\n`,
  );
  chmodSync(join(bin, "atelier"), 0o755);
  process.env.PATH = `${bin}:${process.env.PATH}`;
  const pi = await load();
  const ctx = { cwd: dir };
  await pi.fire("session_start", { reason: "startup" }, ctx);
  await pi.fire("before_agent_start", {}, ctx);
  const blocked = async () => [
    (await pi.fire("tool_call", { toolName: "edit", input: {} }, ctx))?.block === true,
    (await pi.fire("tool_call", { toolName: "write", input: {} }, ctx))?.block === true,
  ];
  assert.deepEqual(await blocked(), [false, false]);
  // Switched behind the extension's back: no bash event, no atelier command, no reminder.
  git("switch", "-q", "x/demo-1");
  assert.deepEqual(await blocked(), [true, true]);
  git("switch", "-q", "x/demo-2");
  assert.deepEqual(await blocked(), [false, false]);
  assert.equal(pi.sent.length, 0);
});

test("where status --json gives no orientation, the text is shown and nothing is read from it", async () => {
  const dir = checkout("demo-1");
  const bin = fakeBin({ status: "You are the reviewer of demo-1 (thread t1), round 1.", standing: null });
  process.env.PATH = `${bin}:${process.env.PATH}`;
  const pi = await load();
  const ctx = { cwd: dir };
  await pi.fire("session_start", { reason: "startup" }, ctx);
  const first = await pi.fire("before_agent_start", {}, ctx);
  assert.equal(first.message.content, "You are the reviewer of demo-1 (thread t1), round 1.");
  // The text says reviewer and the branch names demo-1, but neither is guessed from: no edit is blocked.
  assert.equal(await pi.fire("tool_call", { toolName: "write", input: {} }, ctx), undefined);
});

/** The Bun `atelier` this checkout builds (`bun run build` in ts/), which CI's `ts` job builds before running these tests. */
const BUILT = process.env.ATELIER_BIN ?? join(dirname(fileURLToPath(import.meta.url)), "..", "ts", "dist", "atelier");

test("the Bun atelier's status --json is an orientation the extension reads", { skip: !existsSync(BUILT) && !process.env.CI && `no ${BUILT}; build it with bun run build in ts/` }, () => {
  assert.ok(existsSync(BUILT), `CI builds ${BUILT} before these tests`);
  const dir = mkdtempSync(join(tmpdir(), "pi-ext-real-"));
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t.invalid", ...args], { cwd: dir, stdio: "ignore" });
  git("init", "-q", "-b", "main");
  mkdirSync(join(dir, ".atelier/items/demo-1"), { recursive: true });
  writeFileSync(join(dir, "atelier.ts"), 'import { defineProject } from "atelier"\nexport default defineProject({ slug: "demo", base: "main" })\n');
  writeFileSync(
    join(dir, ".atelier/items/demo-1/item.md"),
    "---\nschema: atelier.item\nschema_version: 3\nid: demo-1\ntitle: Print the merge line\nstatus: open\nmission: null\nlabels: []\npriority: medium\nblocked_by: []\nimplementers: []\ncreated_at: 2026-12-12T00:00:00Z\n---\n\n## Goal\n\nShow it.\n",
  );
  git("add", "-A");
  git("commit", "-q", "-m", "records");
  execFileSync(BUILT, ["trust"], { cwd: dir, stdio: "ignore" });
  git("switch", "-q", "-c", "demo-1");
  const out = execFileSync(BUILT, ["status", "--json"], { cwd: dir, encoding: "utf8", env: { ...process.env, T3CODE_THREAD_ID: "t-pi" } });
  assert.deepEqual(standingFromOrientation(out), { caller: "t-pi", role: null, item: "demo-1", mission: null, ledMission: null });
});

test("a background command can be started, read and stopped", async () => {
  const dir = checkout("demo-1");
  const pi = await load();
  const ctx = { cwd: dir };
  const call = (name, params) => pi.tools[name].execute("id", params, undefined, undefined, ctx);
  const started = await call("background_start", { name: "echo", command: "echo hello-from-job; sleep 30" });
  assert.match(started.content[0].text, /Started echo/);
  await new Promise((resolve) => setTimeout(resolve, 500));
  const read = await call("background_read", { name: "echo" });
  assert.match(read.content[0].text, /still running/);
  assert.match(read.content[0].text, /hello-from-job/);
  assert.match((await call("background_stop", { name: "echo" })).content[0].text, /Stopped echo/);
  assert.equal((await call("background_read", { name: "echo" })).isError, true);
});
