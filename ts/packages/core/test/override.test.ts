// The lead's recorded override and the round cap (atelier-6tem), run as
// separate threads would run them in disposable repositories. Each refusal
// is asserted by its reason, so removing its guard makes the operation
// succeed and the test fail. Every branch written is read by the Rust
// `atelier check` where ATELIER_BASELINE names one.
import { afterEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import {
  type SessionOptions,
  claim,
  close,
  drop,
  history,
  logLine,
  mergeGate,
  namedChecks,
  override,
  parseItem,
  passChecks,
  refusal,
  rule,
  submit,
} from "../src/index.ts"
import { Fixture } from "./fixture.ts"
import { type Op, commitOn, ok, run, rustCheck, work, writeFile } from "./harness.ts"

const fixtures: Fixture[] = []
afterEach(() => {
  for (const f of fixtures.splice(0)) f.dispose()
})

const PLANNER = "planner"
const LEAD = "lead-thread"
const IMPL = "impl-thread"
const OTHER = "other-thread"
const HUMAN = "human"
const PLAN = "## Why\n\nAsked for.\n\n## Outcome\n\nIt works.\n\n## Success criteria\n\n- Tested.\n\n## Scope\n\nThis.\n\n## Authority\n\nThe lead.\n\n## Result\n"

/** The reasons an operation was refused, as `kind:reason` strings, with session `options` (an override's reason). */
async function refusedWith(dir: string, caller: string, op: Op<unknown>, options: SessionOptions = {}): Promise<string[]> {
  const r = await run(dir, caller, op, options)
  if (r.ok) throw new Error("expected a refusal, but the operation succeeded")
  const e = r.error as { _tag?: string; conditions?: readonly { kind: string; reason?: string }[]; reason?: string }
  if (e._tag === "WriteRefused") return [`write:${e.reason}`]
  expect(e._tag).toBe("Refused")
  return kinds(e.conditions ?? [])
}

/** Conditions as `kind`, or `refused:<reason>` for a plain refusal. */
const kinds = (cs: readonly { kind: string; reason?: string }[]) => cs.map((c) => (c.kind === "refused" ? `refused:${c.reason}` : c.kind))
const gateKinds = (g: { conditions: readonly { kind: string; reason?: string }[] }) => kinds(g.conditions)
const message = (f: Fixture, rev: string) => f.git("log", "-1", "--format=%B", rev)
const branches = (f: Fixture) => f.git("branch", "--format=%(refname:short)").split("\n").filter(Boolean)

describe("the lead's override", () => {
  /** A mission t-m1 led by LEAD with t-a blocked by the open t-b, a standalone t-s blocked by t-b, and an unled mission t-m2. */
  function setup() {
    const f = new Fixture()
    fixtures.push(f)
    f.mission("t-m1", { lead: LEAD, planners: [PLANNER], body: PLAN.replace("## Result\n", "## Result\n\nIt works.\n") })
    f.item("t-a", { mission: "t-m1", blocked_by: ["t-b"] })
    f.item("t-b", { mission: "t-m1" })
    f.item("t-s", { blocked_by: ["t-b"] })
    f.commit("Plan")
    return f
  }

  test("passes a refused start with the reason as Atelier-Skip trailers, which log prints", async () => {
    const f = setup()
    expect(await refusedWith(f.dir, LEAD, (s) => claim(s, "t-a"))).toEqual(["blocked"])
    // Someone who does not lead the mission, or an empty reason, is refused.
    expect(await refusedWith(f.dir, IMPL, (s) => claim(s, "t-a"), { skip: "t-b lands after" })).toEqual(["blocked", "refused:not lead"])
    expect(await refusedWith(f.dir, PLANNER, (s) => claim(s, "t-a"), { skip: "t-b lands after" })).toEqual(["blocked", "refused:not lead"])
    expect(await refusedWith(f.dir, LEAD, (s) => claim(s, "t-a"), { skip: "  \n " })).toEqual(["blocked", "refused:invalid input"])
    expect(branches(f)).toEqual(["master"])

    const done = await ok(f.dir, LEAD, (s) => claim(s, "t-a"), { skip: "t-b lands\n after" })
    expect(done.overridden).toEqual({ rules: ["blocked by t-b, which is open"], reason: "t-b lands after", by: LEAD })
    expect(message(f, "t-a")).toBe(`Start t-a\n\nAtelier-Skip: blocked by t-b, which is open: t-b lands after\nAtelier-Skip-By: ${LEAD}`)
    // Git reads them as trailers, as the current tool's `log` does.
    expect(f.git("log", "-1", "--format=%(trailers:key=Atelier-Skip,valueonly)", "t-a")).toBe("blocked by t-b, which is open: t-b lands after")

    const logged = await ok(f.dir, OTHER, (s) => history(s, "t-a"))
    expect(logged.map((l) => [l.subject, l.skips, l.by])).toEqual([
      ["Start t-a", ["blocked by t-b, which is open: t-b lands after"], LEAD],
      ["Plan", [], null],
    ])
    expect(logLine(logged[0]!)).toEndWith(" Start t-a; skip blocked by t-b, which is open: t-b lands after (by lead-thread)")
    // A start that nothing refused records no override.
    const plain = await ok(f.dir, IMPL, (s) => claim(s, "t-b"), { skip: "not needed" })
    expect(plain.overridden).toBeUndefined()
    expect(message(f, "t-b")).toBe("Start t-b")
    await rustCheck(f, ["t-a", "t-b"])
    // A merge is listed when it records an override, as atelier-2463's merge past the gate will.
    f.git("merge", "-q", "--no-ff", "-m", `Merge t-a\n\nAtelier-Skip: no approval: ruled to merge\nAtelier-Skip-By: ${LEAD}`, "t-a")
    f.merge("t-b")
    const all = await ok(f.dir, OTHER, (s) => history(s))
    // The plain merge of t-b only brings in its start, which is listed where it was made.
    expect(all.map((l) => l.subject).sort()).toEqual(["Merge t-a", "Plan", "Set up Atelier", "Start t-a", "Start t-b"])
    expect(all.find((l) => l.subject === "Merge t-a")!.skips).toEqual(["no approval: ruled to merge"])
    // The current tool's history view reads the same trailers.
    const baseline = process.env.ATELIER_BASELINE
    if (baseline) {
      const p = Bun.spawnSync([baseline, "log", "t-a", "--all"], { cwd: f.dir, stdout: "pipe", stderr: "pipe", env: { ...process.env, T3CODE_THREAD_ID: "checker" } })
      expect(p.stdout.toString() + p.stderr.toString()).toContain("skip blocked by t-b, which is open: t-b lands after (by lead-thread)")
    }
  })

  test("on work with no mission the thread starting a blocked item passes the blocker with a reason, and is recorded", async () => {
    const f = setup()
    expect(await refusedWith(f.dir, IMPL, (s) => claim(s, "t-s"))).toEqual(["blocked"])
    expect(await refusedWith(f.dir, IMPL, (s) => claim(s, "t-s"), { skip: " " })).toEqual(["blocked", "refused:invalid input"])
    const done = await ok(f.dir, IMPL, (s) => claim(s, "t-s"), { skip: "the human wants it now" })
    expect(done.overridden?.by).toBe(IMPL)
    expect(message(f, "t-s")).toBe(`Start t-s\n\nAtelier-Skip: blocked by t-b, which is open: the human wants it now\nAtelier-Skip-By: ${IMPL}`)
    // The human still can.
    const g = setup()
    expect((await ok(g.dir, HUMAN, (s) => claim(s, "t-s"), { skip: "I want it now" })).overridden?.by).toBe(HUMAN)
  })

  test("nothing waits for the human alone: whoever answers for the work passes a rule, its lead, else its holder", () => {
    const rule = refusal("item open", "human", "a decision is owed", true)
    const by = (caller: string, scope: { mission: string | null; lead: string | null; holder: string | null }) => {
      const r = override({ caller, ...scope, reason: "easy to revert" }, [rule])
      return "refused" in r ? kinds(r.refused).at(-1) : r.passed!.by
    }
    expect(by(IMPL, { mission: null, lead: null, holder: IMPL })).toBe(IMPL)
    expect(by(IMPL, { mission: "t-m", lead: null, holder: IMPL })).toBe(IMPL)
    expect(by(LEAD, { mission: "t-m", lead: LEAD, holder: IMPL })).toBe(LEAD)
    expect(by(IMPL, { mission: "t-m", lead: LEAD, holder: IMPL })).toBe("refused:not lead")
    expect(by(OTHER, { mission: "t-m", lead: null, holder: IMPL })).toBe("refused:not holder")
  })

  test("passes a mission's close past an open item, and never a refusal that is no rule", async () => {
    const f = setup()
    expect(await refusedWith(f.dir, LEAD, (s) => close(s, "t-m1"))).toEqual(["refused:item open", "refused:item open"])
    expect(await refusedWith(f.dir, PLANNER, (s) => close(s, "t-m1"), { skip: "covered elsewhere" })).toEqual(["refused:item open", "refused:item open", "refused:not lead"])
    const closed = await ok(f.dir, LEAD, (s) => close(s, "t-m1"), { skip: "covered elsewhere" })
    expect(message(f, closed.written!.branch)).toBe(
      `Close t-m1\n\nAtelier-Skip: t-a is open: covered elsewhere\nAtelier-Skip: t-b is open: covered elsewhere\nAtelier-Skip-By: ${LEAD}`,
    )
    // The human closes it past the open items too (review 1-52eg.1), and not without a reason.
    const g2 = setup()
    expect(await refusedWith(g2.dir, HUMAN, (s) => close(s, "t-m1"))).toEqual(["refused:item open", "refused:item open"])
    expect(await refusedWith(g2.dir, HUMAN, (s) => close(s, "t-m1"), { skip: " " })).toEqual(["refused:item open", "refused:item open", "refused:invalid input"])
    const byHuman = await ok(g2.dir, HUMAN, (s) => close(s, "t-m1"), { skip: "The open items are superseded" })
    expect(message(g2, byHuman.written!.branch)).toBe(
      `Close t-m1\n\nAtelier-Skip: t-a is open: The open items are superseded\nAtelier-Skip: t-b is open: The open items are superseded\nAtelier-Skip-By: ${HUMAN}`,
    )
    // The merge gate of an item with no branch: no branch is not a rule, so nothing passes it.
    const g = await ok(f.dir, LEAD, (s) => Effect.succeed(mergeGate(s, "t-b")), { skip: "merge it" })
    expect([g.ok, gateKinds(g)]).toEqual([false, ["refused:wrong status", "refused:branch", "no approval", "refused:not a rule"]])
    await rustCheck(f, [closed.written!.branch])
  })
})

describe("a failed merge check", () => {
  const lead = { caller: LEAD, mission: "t-m1", lead: LEAD, holder: IMPL }
  const checks = ["npm test", "make desk", "desk", "cargo fmt -- --check"]

  test("passes only when the lead's reason names its command", () => {
    expect(passChecks({ ...lead, reason: "npm test: flaky on CI" }, checks, ["npm test"])).toEqual({
      ok: true,
      passed: { rules: ["merge check `npm test` failed"], reason: "npm test: flaky on CI", by: LEAD },
    })
    // A reason for another rule, or another check, does not carry the merge past it.
    const kinds = (r: ReturnType<typeof passChecks>) => (r.ok ? [] : r.conditions.map((c) => (c.kind === "refused" ? c.reason : c.kind)))
    expect(kinds(passChecks({ ...lead, reason: "round cap: ruled to merge" }, checks, ["npm test"]))).toEqual(["check failed", "not a rule"])
    expect(kinds(passChecks({ ...lead, reason: "make desk: flaky" }, checks, ["desk"]))).toEqual(["check failed", "not a rule"])
    expect(kinds(passChecks({ ...lead, reason: "desk: flaky" }, checks, ["desk", "npm test"]))).toEqual(["check failed", "check failed", "not a rule"])
    expect(passChecks({ ...lead, reason: "desk: flaky; npm test: offline" }, checks, ["desk", "npm test"]).ok).toBe(true)
    // Not the lead, no reason, an empty one.
    expect(kinds(passChecks({ ...lead, caller: OTHER, reason: "npm test: flaky" }, checks, ["npm test"]))).toEqual(["check failed", "not lead"])
    expect(kinds(passChecks({ ...lead, reason: undefined }, checks, ["npm test"]))).toEqual(["check failed"])
    expect(kinds(passChecks({ ...lead, reason: " " }, checks, ["npm test"]))).toEqual(["check failed", "invalid input", "not a rule"])
    expect(passChecks({ ...lead, reason: undefined }, checks, [])).toEqual({ ok: true, passed: null })
  })

  // Ported from crates/atelier-core/src/skip.rs's tests of `named`.
  test("is named only by its whole identity, written at a boundary with its colon", () => {
    const names = (reason: string, all: string[]) => [...namedChecks(reason, all)].sort()
    expect(names("npm test: flaky", ["npm test"])).toEqual(["npm test"])
    expect(names("lead ruled 'npm test: flaky'", ["npm test"])).toEqual(["npm test"])
    expect(names("construe: x", ["true"])).toEqual([])
    expect(names("true:flaky", ["true"])).toEqual([])
    expect(names("it broke desk:", ["desk"])).toEqual(["desk"])
    const desk = ["desk", "desk:tests", "tests", "setup", "desk:setup"]
    expect(names("desk:tests: flaky", desk)).toEqual(["desk:tests"])
    expect(names("desk: flaky", desk)).toEqual(["desk"])
    expect(names("desk:setup: offline", desk)).toEqual(["desk:setup"])
    expect(names("setup: offline", desk)).toEqual(["setup"])
    expect(names("desk:tests:flaky", desk)).toEqual([])
    expect(names("printf  x;\nfalse: x", ["printf x; false"])).toEqual(["printf x; false"])
    expect(names("desk:printf x; false: flaky", ["false", "desk:printf x; false"])).toEqual(["desk:printf x; false"])
    expect(names("make desk: flaky", ["make desk", "desk"])).toEqual(["make desk"])
    const tails = ["false tail", "tail: flaky"]
    expect(names("false tail: flaky: expected", tails)).toEqual(["false tail"])
    expect(names("tail: flaky", tails)).toEqual([])
    expect(names("tail: flaky: why", tails)).toEqual(["tail: flaky"])
    expect(names("false tail: flaky; tail: flaky: why", tails)).toEqual(["false tail", "tail: flaky"])
    for (const [short, long] of [["false # gate", "false # gate:"], ["false", "false:"]] as const) {
      expect(names(`${short}: why`, [short, long])).toEqual([short])
      expect(names(`${long}: why`, [short, long])).toEqual([long])
      expect(names(`${short}: why; ${long}: why`, [short, long])).toEqual([short, long].sort())
    }
    expect(names("failed: flaky; api:setup: registry down", ["failed", "api:setup", "api"])).toEqual(["api:setup", "failed"])
    expect(names("desk: flaky; make desk: flaky", ["make desk", "desk"])).toEqual(["desk", "make desk"])
  })
})

// ------------------------------------------------------------- round cap

const ITEM = "t-a"
const IPATH = `.atelier/items/${ITEM}/item.md`

function reviewAt(round: number, suffix: string, commit: string, verdict = "changes") {
  return `---
schema: atelier.review
schema_version: 3
round: ${round}
commit: ${commit}
reviewers:
- "reviewer-${round}"
model: null
verdict: ${verdict}
created_at: 2026-12-01T00:00:00Z
---

## Summary

Read round ${round}.

## Finding 1: A is still wrong in round ${round}
Recommendation: fix now

Fix it.
`
}

/**
 * An item t-a (in mission t-m1 led by LEAD, or standalone) held by IMPL
 * whose third round asked for changes, every finding answered, so the cap
 * is all that stands before its next submit. Returns the fixture and a
 * checkout of the item's branch, as its implementer works in.
 */
function atCap(mission: string | null = "t-m1") {
  const f = new Fixture()
  fixtures.push(f)
  f.mission("t-m1", { lead: LEAD, planners: [PLANNER], body: PLAN })
  f.item(ITEM, { mission })
  f.commit("Plan")
  const body = (fixed: string) =>
    `## Goal\n\nDo A.\n\n## Ready for review\n\n- [x] A works.\n\n## Scope\n\nA only.\n\n## Report\n\nA works.\n\n### Responses\n\n${[1, 2, 3].map((r) => `- ${r}-${"abc"[r - 1]!.repeat(4)}.1: fixed in ${fixed}`).join("\n")}\n`
  const built = f.onBranch(ITEM, (x) => x.item(ITEM, { mission, status: "building", implementers: [IMPL], body: "## Goal\n\nDo A.\n\n## Ready for review\n\n- [x] A works.\n\n## Scope\n\nA only.\n" }).write("a.txt", "A\n"))
  f.git("checkout", "-q", ITEM)
  for (const r of [1, 2, 3]) f.write(`.atelier/items/${ITEM}/reviews/${r}-${"abc"[r - 1]!.repeat(4)}.md`, reviewAt(r, "abc"[r - 1]!.repeat(4), built))
  f.item(ITEM, { mission, status: "changes_requested", implementers: [IMPL], body: body(built) })
  f.commit("Three rounds asked for changes, each answered")
  f.git("checkout", "-q", "master")
  const wt = `${f.dir}-wt-impl`
  f.git("worktree", "add", "-q", wt, ITEM)
  return { f, wt, built }
}

/**
 * What the model recommends to the item's holder, and what `submit` then
 * does, which must agree: `submit` is recommended with nothing unmet
 * exactly when it goes ahead (atelier-6tem; the lead's checkpoint).
 */
async function recommendation(f: Fixture, wt: string) {
  const entry = (await work(f.dir)).entry(ITEM, IMPL)!
  const said = entry.next ? { action: entry.next.action, unmet: kinds(entry.next.unmet) } : null
  const r = await run(wt, IMPL, (s) => submit(s))
  const refusedFor = r.ok ? null : kinds((r.error as { conditions?: readonly { kind: string; reason?: string }[] }).conditions ?? [])
  if (said?.action === "submit") expect(refusedFor ?? []).toEqual(said.unmet)
  else expect(r.ok).toBe(false)
  return { said, submitted: r.ok, refusedFor }
}

describe("the round cap", () => {
  test("waits on the lead's ruling: before it, submit is recommended with the cap unmet and refused for it", async () => {
    const { f, wt } = atCap()
    const before = await recommendation(f, wt)
    expect(before).toEqual({ said: { action: "submit", unmet: ["round cap"] }, submitted: false, refusedFor: ["round cap"] })
    const w = await work(f.dir)
    const cap = w.entry(ITEM, IMPL)!.next!.unmet[0]!
    expect([cap.resolver, cap.decision]).toEqual(["lead", true])
    expect(w.entry(ITEM, LEAD)!.decisions.map((d) => [d.by, d.kind])).toEqual([["lead", "round cap"]])
    expect(w.entry(ITEM, LEAD)!.needs.map((c) => c.kind)).toEqual(["round cap"])

    // Only the lead or the human rules, with a reason, once per round, and only at the cap.
    expect(await refusedWith(f.dir, IMPL, (s) => rule(s, ITEM, "fix", "I fixed it"))).toEqual(["refused:not lead"])
    expect(await refusedWith(f.dir, PLANNER, (s) => rule(s, ITEM, "fix", "fix it"))).toEqual(["refused:not lead"])
    expect(await refusedWith(f.dir, LEAD, (s) => rule(s, ITEM, "fix", " "))).toEqual(["refused:invalid input"])
    // The implementer cannot write the ruling into its draft and submit it.
    const forged = (f.git("show", `${ITEM}:${IPATH}`) + "\n") + `\n## Rulings\n\n- Round 3: fix, by ${LEAD}, 2026-12-02T00:00:00Z: fix it\n`
    writeFile(wt, IPATH, forged)
    expect(await refusedWith(wt, IMPL, (s) => submit(s))).toEqual(["refused:invalid input"])
    Bun.spawnSync(["git", "checkout", "--", IPATH], { cwd: wt })
  })

  test("a ruling to fix lets the next round be submitted, and round 4 asking for changes waits again", async () => {
    const { f, wt, built } = atCap()
    const ruled = await ok(f.dir, LEAD, (s) => rule(s, ITEM, "fix", "the last finding is small"), { now: () => "2026-12-03T00:00:00Z" })
    expect(ruled.written!.branch).toBe(ITEM)
    expect(parseItem(IPATH, f.git("show", `${ITEM}:${IPATH}`) + "\n").body).toContain(`## Rulings\n\n- Round 3: fix, by ${LEAD}, 2026-12-03T00:00:00Z: the last finding is small\n`)
    expect(await refusedWith(f.dir, LEAD, (s) => rule(s, ITEM, "reshape", "again"))).toEqual(["refused:invalid input"])
    expect((await work(f.dir)).entry(ITEM, LEAD)!.decisions).toEqual([])
    await rustCheck(f, [ITEM])
    // The holder's checkout got the ruling; submit is recommended and goes ahead.
    expect(await recommendation(f, wt)).toEqual({ said: { action: "submit", unmet: [] }, submitted: true, refusedFor: null })
    expect((await work(f.dir)).item(ITEM)!.dir.item.status).toBe("in_review")

    // Round 4 asks for changes: the ruling on round 3 does not cover it.
    const now = f.git("show", `${ITEM}:${IPATH}`) + "\n"
    commitOn(
      f,
      ITEM,
      {
        [`.atelier/items/${ITEM}/reviews/4-dddd.md`]: reviewAt(4, "dddd", built),
        [IPATH]: now.replace("status: in_review", "status: changes_requested").replace("### Responses\n\n", `### Responses\n\n- 4-dddd.1: fixed in ${built}\n`),
      },
      "Round 4 asks for changes",
    )
    expect(await recommendation(f, wt)).toEqual({ said: { action: "submit", unmet: ["round cap"] }, submitted: false, refusedFor: ["round cap"] })
    await ok(f.dir, LEAD, (s) => rule(s, ITEM, "fix", "one more"))
    expect(await recommendation(f, wt)).toEqual({ said: { action: "submit", unmet: [] }, submitted: true, refusedFor: null })
    await rustCheck(f, [ITEM])
  }, 30_000)

  test("a ruling to reshape is refused until the shape changed, then lets the next round be submitted", async () => {
    const { f, wt } = atCap()
    expect(await refusedWith(f.dir, LEAD, (s) => rule(s, ITEM, "reshape", "narrow it"))).toEqual(["refused:not reshaped"])
    expect(await recommendation(f, wt)).toEqual({ said: { action: "submit", unmet: ["round cap"] }, submitted: false, refusedFor: ["round cap"] })
    // The lead narrows the Scope on the item's branch, then rules.
    commitOn(f, ITEM, { [IPATH]: (f.git("show", `${ITEM}:${IPATH}`) + "\n").replace("A only.", "A, without the edge cases.") }, "Narrow t-a's Scope")
    await ok(f.dir, LEAD, (s) => rule(s, ITEM, "reshape", "narrow it to the main path"))
    expect(await recommendation(f, wt)).toEqual({ said: { action: "submit", unmet: [] }, submitted: true, refusedFor: null })
    await rustCheck(f, [ITEM])
  })

  test("merging past it is the lead's override of the merge gate, and the submit stays refused", async () => {
    const { f, wt } = atCap()
    const plain = await ok(f.dir, LEAD, (s) => Effect.succeed(mergeGate(s, ITEM)))
    expect([plain.ok, gateKinds(plain)]).toEqual([false, ["refused:wrong status", "no approval"]])
    const byImpl = await ok(f.dir, IMPL, (s) => Effect.succeed(mergeGate(s, ITEM)), { skip: "merge it" })
    expect([byImpl.ok, gateKinds(byImpl)]).toEqual([false, ["refused:wrong status", "no approval", "refused:not lead"]])
    const past = await ok(f.dir, LEAD, (s) => Effect.succeed(mergeGate(s, ITEM)), { skip: "good enough; the rest is atelier-zzzz" })
    expect(past.ok).toBe(true)
    expect(past.overridden!.rules).toEqual(["t-a is changes requested, and only an approved item merges", "no review of the latest round approves it"])
    expect(past.overridden!.by).toBe(LEAD)
    expect(await recommendation(f, wt)).toEqual({ said: { action: "submit", unmet: ["round cap"] }, submitted: false, refusedFor: ["round cap"] })
  })

  test("dropping it ends it: nothing recommends a submit, and submit is refused", async () => {
    const { f, wt } = atCap()
    const dropped = await ok(f.dir, LEAD, (s) => drop(s, ITEM, "not worth another round"))
    f.merge(dropped.written!.branch)
    expect(await recommendation(f, wt)).toEqual({ said: null, submitted: false, refusedFor: ["refused:wrong status"] })
  })

  test("with no mission, the thread holding the item or the human rules, and no other thread", async () => {
    for (const who of [IMPL, HUMAN]) {
      const { f, wt } = atCap(null)
      const cap = (await work(f.dir)).entry(ITEM, IMPL)!.next!.unmet[0]!
      expect([cap.kind, cap.resolver]).toEqual(["round cap", "lead"])
      expect(cap.message).toContain("its holder rules before another round")
      expect(await refusedWith(f.dir, LEAD, (s) => rule(s, ITEM, "fix", "fix it"))).toEqual(["refused:not holder"])
      expect(await refusedWith(f.dir, who, (s) => rule(s, ITEM, "fix", " "))).toEqual(["refused:invalid input"])
      await ok(f.dir, who, (s) => rule(s, ITEM, "fix", "fix it"))
      expect(f.git("show", `${ITEM}:${IPATH}`)).toContain(`- Round 3: fix, by ${who}, `)
      expect(await recommendation(f, wt)).toEqual({ said: { action: "submit", unmet: [] }, submitted: true, refusedFor: null })
    }
  }, 30_000)

  test("with no mission, the holder merges past the cap with a reason, and no other thread does", async () => {
    const { f } = atCap(null)
    const other = await ok(f.dir, OTHER, (s) => Effect.succeed(mergeGate(s, ITEM)), { skip: "merge it" })
    expect([other.ok, gateKinds(other).at(-1)]).toEqual([false, "refused:not holder"])
    expect(other.conditions.at(-1)!.message).toContain(`the thread holding this work, ${IMPL}, answers for it`)
    const past = await ok(f.dir, IMPL, (s) => Effect.succeed(mergeGate(s, ITEM)), { skip: "the human said to land it" })
    expect([past.ok, past.overridden?.by]).toEqual([true, IMPL])
  })

  test("a holder does not get the rules by taking its item out of the mission", async () => {
    const { f } = atCap()
    commitOn(f, ITEM, { [IPATH]: (f.git("show", `${ITEM}:${IPATH}`) + "\n").replace("mission: t-m1", "mission: null") }, "Leave t-m1")
    expect((await work(f.dir)).item(ITEM)!.dir.item.mission).toBeNull()
    const gate = await ok(f.dir, IMPL, (s) => Effect.succeed(mergeGate(s, ITEM)), { skip: "merge it" })
    expect([gate.ok, gateKinds(gate).at(-1)]).toEqual([false, "refused:not lead"])
    expect(await refusedWith(f.dir, IMPL, (s) => rule(s, ITEM, "fix", "fix it"))).toEqual(["refused:not lead"])
    expect((await ok(f.dir, LEAD, (s) => Effect.succeed(mergeGate(s, ITEM)), { skip: "merge it" })).ok).toBe(true)
  })

  test("a ruling is owed only at the cap", async () => {
    const f = new Fixture()
    fixtures.push(f)
    f.mission("t-m1", { lead: LEAD, planners: [PLANNER], body: PLAN })
    f.item(ITEM, { mission: "t-m1" })
    f.commit("Plan")
    expect(await refusedWith(f.dir, LEAD, (s) => rule(s, ITEM, "fix", "fix it"))).toEqual(["refused:wrong status"])
    expect(await refusedWith(f.dir, LEAD, (s) => rule(s, "t-zz", "fix", "fix it"))).toEqual(["refused:not found"])
  })
})
