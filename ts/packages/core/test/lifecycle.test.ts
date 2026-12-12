// The lifecycle operations, run as separate threads would run them, in
// disposable repositories: a mission from plan to close and a standalone
// item, each with the refusals that keep roles apart. Merges are made with
// plain Git here, as the forge makes them; `atelier merge` is atelier-2463's.
import { afterEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import {
  authorizePlan,
  claim,
  claimNew,
  close,
  file,
  lead,
  mergeGate,
  openReview,
  plan,
  recordGoAhead,
  respond,
  submit,
  verdict,
} from "../src/index.ts"
import { replay } from "../../../scripts/replay.ts"
import { Fixture } from "./fixture.ts"
import { commitOn, detached, ok, refused, run, withBody, work, writeFile } from "./harness.ts"

const fixtures: Fixture[] = []
afterEach(() => {
  for (const f of fixtures.splice(0)) f.dispose()
})
function fixture() {
  const f = new Fixture()
  fixtures.push(f)
  return f
}

const PLANNER = "planner-thread"
const REVIEWER1 = "plan-reviewer-1"
const REVIEWER2 = "plan-reviewer-2"
const LEAD = "lead-thread"
const IMPL = "impl-thread"
const IMPL2 = "impl-thread-2"
const REVIEWER = "item-reviewer"
const REVIEWER_B = "item-reviewer-2"

const PLAN = `
## Why

The human asked for X on 2026-12-11.

## Outcome

X works.

## Success criteria

- X is tested.

## Scope

Only X.

## Authority

The lead decides the order.

## Result
`

/** The path of the review file a `review` just committed. */
function reviewFile(f: Fixture, kind: "items" | "missions", id: string, branch: string, round: number): string {
  const out = f.git("log", "-1", "--format=", "--name-only", "--diff-filter=A", branch, "--", `.atelier/${kind}/${id}/reviews/`)
  const added = out.split("\n").filter((p) => p.includes(`/reviews/${round}-`))
  return added[0]!
}

/** Writes a reviewer's draft in its checkout: the committed file with `body`. */
function draftReview(f: Fixture, checkout: string, branch: string, path: string, body: string) {
  writeFile(checkout, path, withBody(f, branch, path, body))
}

const summary = "## Summary\n\nI read the change and ran its tests.\n"

describe("a mission from plan to close", () => {
  test("plan, review, authorize, lead, implement, review twice, merge and close, each by its own thread", async () => {
    const f = fixture()
    const root = f.dir

    // Planning: the planner proposes a mission on its branch and files its items there.
    const planned = await ok(root, PLANNER, (s) => plan(s, "Ship X"))
    const M = planned.id
    expect(f.git("branch", "--list", M)).toContain(M)
    await ok(root, PLANNER, (s) => file(s, { title: "Build A", mission: M, branch: M }))
    const v1 = await work(root)
    const A = v1.items.find((i) => i.dir.item.title === "Build A")!.dir.item.id
    const filedB = await ok(root, PLANNER, (s) => file(s, { title: "Build B", mission: M, branch: M, blockedBy: [A] }))
    const B = filedB.id
    // The plan and the items' requirements are written on the branch.
    commitOn(f, M, {
      [`.atelier/missions/${M}/mission.md`]: withBody(f, M, `.atelier/missions/${M}/mission.md`, PLAN),
      [`.atelier/items/${A}/item.md`]: withBody(f, M, `.atelier/items/${A}/item.md`, "## Goal\n\nBuild A.\n\n## Ready for review\n\n- [ ] A works.\n\n## Scope\n\nA only.\n"),
      [`.atelier/items/${B}/item.md`]: withBody(f, M, `.atelier/items/${B}/item.md`, "## Goal\n\nBuild B.\n\n## Ready for review\n\n- [ ] B works.\n"),
    }, "Write the plan")

    // A planner never reviews its own plan.
    expect(await refused(root, PLANNER, (s) => openReview(s, M))).toEqual(["refused:planner reviews"])

    // Two independent reviewers, each blind in a detached checkout.
    const wt1 = detached(f, M)
    await ok(wt1, REVIEWER1, (s) => openReview(s, M))
    const r1 = reviewFile(f, "missions", M, M, 1)
    // A fresh read tells the plan's reviewer and its planner what each holds and does next.
    const asReviewer = (await work2(wt1, REVIEWER1)).orient(REVIEWER1)
    expect(asReviewer.reviewingPlans.map((r) => [r.mission.id, r.round, r.path, r.command])).toEqual([[M, 1, r1, `atelier-next verdict approve|changes ${M}`]])
    const asPlanner = (await work2(root, PLANNER)).orient(PLANNER).planning
    expect(asPlanner.map((p) => [p.mission.id, p.firstRoundVerdicts, p.pending.length, p.next.command])).toEqual([[M, 0, 1, `In ${root}, run atelier-next review ${M} and follow what it prints.`]])
    draftReview(f, wt1, M, r1, summary + "\n## Finding 1: Scope leaves out Y\nRecommendation: fix now\n\nSay why Y is left out.\n")
    // The plan has no conditional approval, and approve disagrees with an open finding.
    expect(await refused(wt1, REVIEWER1, (s) => verdict(s, M, "conditional"))).toEqual(["refused:invalid input"])
    expect(await refused(wt1, REVIEWER1, (s) => verdict(s, M, "approve"))).toEqual(["open finding"])
    await ok(wt1, REVIEWER1, (s) => verdict(s, M, "changes", "model-a"))
    // The first reviewer cannot give round 1's second verdict as well.
    expect(await refused(wt1, REVIEWER1, (s) => openReview(s, M))).toEqual(["refused:self review"])

    const wt2 = detached(f, M)
    await ok(wt2, REVIEWER2, (s) => openReview(s, M))
    const r2 = reviewFile(f, "missions", M, M, 1)
    expect(r2).not.toBe(r1)
    draftReview(f, wt2, M, r2, summary)
    await ok(wt2, REVIEWER2, (s) => verdict(s, M, "approve", "model-b"))

    // Unanswered finding and no go-ahead: two conditions for two decision makers.
    let auth = await ok(root, PLANNER, (s) => authorizePlan(s, M))
    expect(auth.authorized).toBe(false)
    expect(auth.conditions.map((c) => [c.kind === "refused" ? c.reason : c.kind, c.resolver, c.decision])).toEqual([
      ["plan finding unanswered", "planner", false],
      ["no go-ahead", "human", true],
    ])

    // The planner fixes the plan and answers the finding.
    const fix = commitOn(f, M, { [`.atelier/missions/${M}/mission.md`]: withBody(f, M, `.atelier/missions/${M}/mission.md`, PLAN.replace("Only X.", "Only X. Y waits for a later mission because it needs X.")) }, "Say why Y waits")
    const finding = r1.replace(/^.*\/reviews\//, "").replace(/\.md$/, "") + ".1"
    expect(await refused(root, REVIEWER1, (s) => respond(s, finding, { kind: "fixed", commit: fix }, M))).toEqual(["refused:not holder"])
    await ok(root, PLANNER, (s) => respond(s, finding, { kind: "fixed", commit: fix }, M))

    auth = await ok(root, PLANNER, (s) => authorizePlan(s, M))
    expect(auth.conditions.map((c) => (c.kind === "refused" ? c.reason : c.kind))).toEqual(["no go-ahead"])

    // Two approvals do not authorize. A reviewer cannot mint a go-ahead, nor a thread name itself.
    expect(await refused(root, REVIEWER2, (s) => recordGoAhead(s, { mission: M, from: "human", direction: "Go ahead." }))).toEqual(["refused:self review"])
    expect(await refused(root, PLANNER, (s) => recordGoAhead(s, { mission: M, from: PLANNER, direction: "Go ahead." }))).toEqual(["refused:invalid input"])
    await ok(root, PLANNER, (s) => recordGoAhead(s, { mission: M, from: "human", direction: "Go ahead with X as planned." }))
    auth = await ok(root, LEAD, (s) => authorizePlan(s, M))
    expect([auth.authorized, auth.source, auth.goAhead?.relayedBy]).toEqual([true, "go-ahead", PLANNER])

    // A later change to the Outcome makes the go-ahead stale.
    const mpath = `.atelier/missions/${M}/mission.md`
    const now = f.git("show", `${M}:${mpath}`) + "\n"
    commitOn(f, M, { [mpath]: now.replace("X works.", "X and Z work.") }, "Widen the outcome")
    auth = await ok(root, LEAD, (s) => authorizePlan(s, M))
    expect(auth.conditions.map((c) => (c.kind === "refused" ? c.reason : c.kind))).toEqual(["stale go-ahead"])
    commitOn(f, M, { [mpath]: now }, "Narrow it again")
    auth = await ok(root, LEAD, (s) => authorizePlan(s, M))
    expect(auth.authorized).toBe(true)

    // The plan lands (as atelier-2463's merge will land it).
    f.merge(M)
    auth = await ok(root, LEAD, (s) => authorizePlan(s, M))
    expect([auth.authorized, auth.source]).toEqual([true, "go-ahead"])

    // The lead takes the mission on a backlog branch.
    const led = await ok(root, LEAD, (s) => lead(s, M))
    f.merge(led.written!.branch)
    expect((await work(root)).mission(M)!.dir.mission.lead).toBe(LEAD)

    // Implementation: two threads race for A; the second loses and nothing of it is kept.
    expect(await refused(root, IMPL, (s) => claim(s, B))).toEqual(["blocked"])
    // Both read A as open; IMPL's claim lands between IMPL2's read and its write.
    const race = await refused(root, IMPL2, (s) => Effect.flatMap(Effect.promise(() => ok(root, IMPL, (t) => claim(t, A))), () => claim(s, A)))
    expect(race).toEqual(["refused:branch"])
    expect((await work(root)).item(A)!.dir.item.implementers).toEqual([IMPL])

    const wtI = f.dir + "-wt-impl"
    f.git("worktree", "add", "-q", wtI, A)
    const ipath = `.atelier/items/${A}/item.md`
    writeFile(wtI, "a.txt", "A\n")
    Bun.spawnSync(["git", "add", "a.txt"], { cwd: wtI })
    Bun.spawnSync(["git", "commit", "-q", "-m", "Build A"], { cwd: wtI })
    // Unfinished: an unticked line and no Report.
    expect(await refused(wtI, IMPL, (s) => submit(s))).toEqual(["unticked", "no report"])
    // The Report is written in the checkout and not committed: submit takes it.
    writeFile(wtI, ipath, withBody(f, A, ipath, "## Goal\n\nBuild A.\n\n## Ready for review\n\n- [x] A works.\n\n## Scope\n\nA only.\n\n## Report\n\nA works: a.txt exists.\n"))
    expect(await refused(root, IMPL2, (s) => submit(s, A))).toEqual(["refused:not holder"])
    const submitted = await ok(wtI, IMPL, (s) => submit(s))
    expect(submitted.task).toBe(`In ${wtI}, run atelier-next review ${A} and follow what it prints.`)
    expect(Bun.spawnSync(["git", "status", "--porcelain"], { cwd: wtI }).stdout.toString()).toBe("")

    // Review: the implementer cannot review its own item.
    expect(await refused(wtI, IMPL, (s) => openReview(s, A))).toEqual(["refused:self review"])
    const wtR = detached(f, A)
    await ok(wtR, REVIEWER, (s) => openReview(s, A))
    const ra = reviewFile(f, "items", A, A, 1)
    // A verdict needs a writeup.
    expect(await refused(wtR, REVIEWER, (s) => verdict(s, A, "approve"))).toEqual(["refused:no writeup"])
    draftReview(f, wtR, A, ra, summary + "\n## Finding 1: a.txt has no newline test\nRecommendation: fix now\n\nTest it.\n")
    // A commit to the code after the review opened makes the verdict stale.
    const late = commitOn(f, A, { "a.txt": "A!\n" }, "Change A during review")
    expect(await refused(wtR, REVIEWER, (s) => verdict(s, A, "changes"))).toEqual(["refused:stale"])
    // `review` again moves the review to the new code and keeps the writeup so far.
    const moved = await ok(wtR, REVIEWER, (s) => openReview(s, A))
    expect(moved.said).toContain(`so this review now covers ${late.slice(0, 12)}`)
    expect(f.git("show", `${A}:${ra}`)).toContain(`commit: ${late}`)
    expect(await Bun.file(`${wtR}/${ra}`).text()).toContain("a.txt has no newline test")
    expect(await refused(wtR, REVIEWER, (s) => verdict(s, A, "approve"))).toEqual(["open finding"])
    expect(await refused(root, REVIEWER_B, (s) => verdict(s, A, "changes"))).toEqual(["refused:not holder"])
    await ok(wtR, REVIEWER, (s) => verdict(s, A, "changes", "model-c"))
    expect((await work(root)).item(A)!.dir.item.status).toBe("changes_requested")

    // The implementer fixes and answers, then submits again.
    Bun.spawnSync(["git", "pull", "-q", "--ff-only", ".", A], { cwd: wtI })
    expect(Bun.spawnSync(["git", "status", "--porcelain"], { cwd: wtI }).stdout.toString()).toBe("")
    const afinding = ra.replace(/^.*\/reviews\//, "").replace(/\.md$/, "") + ".1"
    expect(await refused(wtI, IMPL, (s) => submit(s))).toEqual(["no response"])
    const fixA = commitOn(f, A, { "a.test": "newline\n" }, "Test the newline")
    Bun.spawnSync(["git", "merge", "-q", "--ff-only", A], { cwd: wtI })
    expect(await refused(wtI, IMPL, (s) => respond(s, "9-zzzz.1", { kind: "fixed" }))).toEqual(["refused:invalid input"])
    await ok(wtI, IMPL, (s) => respond(s, afinding, { kind: "fixed", commit: fixA }))
    await ok(wtI, IMPL, (s) => submit(s))

    // Round 2: another reviewer carries the finding and judges the fix.
    const wtR2 = detached(f, A)
    await ok(wtR2, REVIEWER_B, (s) => openReview(s, A))
    const rb = reviewFile(f, "items", A, A, 2)
    const carried = f.git("show", `${A}:${rb}`)
    expect(carried).toContain(`Was: ${afinding}`)
    expect(carried).toContain(`Response: fixed in ${fixA}`)
    expect(await refused(wtR2, REVIEWER_B, (s) => verdict(s, A, "approve"))).toEqual(["refused:no writeup", "open finding"])
    draftReview(f, wtR2, A, rb, summary + `\n## Finding 1: a.txt has no newline test\nRecommendation: fix now\nWas: ${afinding}\nNow: fixed\n`)
    await ok(wtR2, REVIEWER_B, (s) => verdict(s, A, "approve", "model-d"))

    // The merge gate, for atelier-2463: the holder or the lead may merge; another thread may not.
    expect(mergeGateOf(await ok(root, IMPL, (s) => Effect.succeed(mergeGate(s, A))))).toEqual([])
    expect(mergeGateOf(await ok(root, LEAD, (s) => Effect.succeed(mergeGate(s, A))))).toEqual([])
    expect(mergeGateOf(await ok(root, REVIEWER, (s) => Effect.succeed(mergeGate(s, A))))).toEqual(["refused:not holder"])
    f.merge(A)
    expect((await work(root)).item(A)!.dir.item.status).toBe("done")

    // Closing: an open item and no Result hold it; a thread that neither leads nor planned it cannot.
    expect(await refused(root, IMPL, (s) => close(s, M))).toEqual(["refused:not lead"])
    expect(await refused(root, LEAD, (s) => close(s, M))).toEqual(["refused:item open", "refused:no result"])
    const closedB = await ok(root, LEAD, (s) => close(s, B, "B is covered by A's change."))
    f.merge(closedB.written!.branch)
    f.git("checkout", "-q", "-b", "backlog/result-x")
    f.git("checkout", "-q", "master")
    commitOn(f, "backlog/result-x", { [mpath]: (f.git("show", `master:${mpath}`) + "\n").replace("## Result\n", "## Result\n\nX works; A landed and B was covered by it.\n") }, "Write the Result")
    const closedM = await ok(root, LEAD, (s) => close(s, M, undefined, "backlog/result-x"))
    f.merge(closedM.written!.branch)
    const end = await work(root)
    expect(end.mission(M)!.dir.mission.status).toBe("done")
    expect(end.problems).toEqual([])
    // The verdicts recorded here replay through the same rule, and each control is refused.
    const replayed = await Effect.runPromise(replay(root))
    expect([replayed.verdicts, replayed.accepted, replayed.refused]).toEqual([2, { changes: 1, approve: 1 }, {}])
    for (const c of Object.values(replayed.controls)) expect(c.refusedAsIntended).toBe(c.run)
    await rustCheck(f, f.git("branch", "--format=%(refname:short)").split("\n"))
  }, 60_000)
})

function mergeGateOf(g: { conditions: readonly { kind: string; reason?: string }[] }) {
  return g.conditions.map((c) => (c.kind === "refused" ? `refused:${c.reason}` : c.kind))
}

/** Where ATELIER_BASELINE names a Rust `atelier`, its `check` accepts every record written here. */
async function rustCheck(f: Fixture, branches: string[]) {
  const baseline = process.env.ATELIER_BASELINE
  if (!baseline) return
  for (const b of branches) {
    const wt = detached(f, b)
    const p = Bun.spawnSync([baseline, "check"], { cwd: wt, stdout: "pipe", stderr: "pipe", env: { ...process.env, T3CODE_THREAD_ID: "checker" } })
    if (p.exitCode) console.log(p.stdout.toString(), p.stderr.toString())
    expect(`${b}: ${p.exitCode}\n${p.stdout.toString()}${p.stderr.toString()}`).toBe(`${b}: 0\n${p.stdout.toString()}${p.stderr.toString()}`)
  }
}

describe("a standalone item", () => {
  test("start --new, conditional approval, fixes after the verdict, take-over and a changed requirement", async () => {
    const f = fixture()
    const root = f.dir
    const started = await ok(root, IMPL, (s) => claimNew(s, "Fix Y"))
    const S = started.id
    const p = `.atelier/items/${S}/item.md`
    commitOn(f, S, { "y.txt": "Y\n", [p]: withBody(f, S, p, "## Goal\n\nFix Y.\n\n## Ready for review\n\n- [x] Y is fixed.\n\n## Scope\n\nY.\n\n## Report\n\nFixed Y.\n") })
    await ok(root, IMPL, (s) => submit(s, S))

    // Two reviewers: the second takes over the open review, and the first can no longer give its verdict.
    const wtR = detached(f, S)
    await ok(wtR, REVIEWER, (s) => openReview(s, S))
    const wtR2 = detached(f, S)
    const taken = await ok(wtR2, REVIEWER_B, (s) => openReview(s, S))
    expect(taken.said).toContain(`from ${REVIEWER}`)
    const r = reviewFile(f, "items", S, S, 1)
    draftReview(f, wtR, S, r, summary)
    expect(await refused(wtR, REVIEWER, (s) => verdict(s, S, "approve"))).toEqual(["refused:not holder"])
    draftReview(f, wtR2, S, r, summary + "\n## Finding 1: Name the constant\nRecommendation: fix now\n\nCall it Y.\n")
    // A conditional approval needs a finding of its own; with none it is refused.
    await ok(wtR2, REVIEWER_B, (s) => verdict(s, S, "conditional"))
    expect((await work(root)).item(S)!.dir.item.status).toBe("approved")
    const finding = r.replace(/^.*\/reviews\//, "").replace(/\.md$/, "") + ".1"

    // Approved on a condition: the merge waits for its fix.
    expect(mergeGateOf(await ok(root, IMPL, (s) => Effect.succeed(mergeGate(s, S))))).toEqual(["unfixed"])
    // A commit from before the verdict is not the fix.
    const before = f.git("rev-parse", `${S}~1`)
    expect(await refused(root, IMPL, (s) => respond(s, finding, { kind: "fixed", commit: before }, S))).toEqual(["fix before verdict"])
    const fix = commitOn(f, S, { "y.txt": "const Y\n" }, "Name the constant")
    await ok(root, IMPL, (s) => respond(s, finding, { kind: "fixed", commit: fix }, S))
    expect(mergeGateOf(await ok(root, IMPL, (s) => Effect.succeed(mergeGate(s, S))))).toEqual([])

    // A recorded fix that no longer follows the verdict, written by hand, is caught at the head too.
    const handPath = p
    const now = f.git("show", `${S}:${handPath}`) + "\n"
    commitOn(f, S, { [handPath]: now.replace(`fixed in ${fix}`, `fixed in ${before}`) }, "Rewrite the response by hand")
    expect(mergeGateOf(await ok(root, IMPL, (s) => Effect.succeed(mergeGate(s, S))))).toEqual(["fix before verdict"])
    commitOn(f, S, { [handPath]: now }, "Restore it")

    // Changing an approved requirement needs another review.
    commitOn(f, S, { [handPath]: now.replace("Fix Y.", "Fix Y and W.") }, "Widen the goal")
    expect(mergeGateOf(await ok(root, IMPL, (s) => Effect.succeed(mergeGate(s, S))))).toEqual(["requirements changed"])
    expect((await work2(root, IMPL)).entry(S, IMPL)!.next!.action).toBe("submit")

    // A take-over keeps the record: the new holder submits; the old one cannot.
    await ok(root, IMPL2, (s) => claim(s, S))
    expect((await work(root)).item(S)!.dir.item.implementers).toEqual([IMPL, IMPL2])
    expect(await refused(root, IMPL, (s) => submit(s, S))).toEqual(["refused:not holder"])
    await ok(root, IMPL2, (s) => submit(s, S))
    // Both implementers are barred from reviewing it.
    expect(await refused(root, IMPL, (s) => openReview(s, S))).toEqual(["refused:self review"])
    await rustCheck(f, [S])
  }, 60_000)
})

async function work2(dir: string, caller: string) {
  return (await ok(dir, caller, (s) => Effect.succeed(s))).work
}

describe("writes", () => {
  test("a write built on a tip that moved is refused, and nothing is lost", async () => {
    const f = fixture()
    const started = await ok(f.dir, IMPL, (s) => claimNew(s, "Race"))
    const id = started.id
    // Read, then let another thread move the branch before the write.
    const r = await run(f.dir, IMPL2, (s) =>
      Effect.gen(function* () {
        commitOn(f, id, { "other.txt": "x\n" }, "Another thread's commit")
        return yield* claim(s, id)
      }),
    )
    expect(r.ok).toBe(false)
    expect((r as { error: { _tag: string; reason: string } }).error.reason).toBe("moved")
    expect(f.git("log", "-1", "--format=%s", id)).toBe("Another thread's commit")
  })

  test("a change that a checkout of the branch has not committed is never overwritten", async () => {
    const f = fixture()
    const id = (await ok(f.dir, IMPL, (s) => claimNew(s, "Dirty"))).id
    const wt = f.dir + "-wt-dirty"
    f.git("worktree", "add", "-q", wt, id)
    const p = `.atelier/items/${id}/item.md`
    writeFile(wt, p, withBody(f, id, p, "## Goal\n\nMine, not committed.\n"))
    // Another thread takes it over; the implementer's uncommitted edit is in the way.
    expect(await refused(f.dir, IMPL2, (s) => claim(s, id))).toEqual(["write:dirty"])
    expect(Bun.file(`${wt}/${p}`).size).toBeGreaterThan(0)
  })

  test("a record the reader would refuse is not written", async () => {
    const f = fixture()
    expect(await refused(f.dir, IMPL, (s) => claimNew(s, "two\nlines"))).toEqual(["refused:invalid input"])
    const bad = "x: y"
    expect(await refused(f.dir, bad, (s) => claimNew(s, "ok"))).toEqual(["refused:invalid input"])
    expect(f.git("branch", "--format=%(refname:short)")).toBe("master")
  })
})

describe("round 1 review of atelier-8ich", () => {
  test("a staged change in a checkout of the branch is never overwritten", async () => {
    const f = fixture()
    const id = (await ok(f.dir, IMPL, (s) => claimNew(s, "Staged"))).id
    const wt = f.dir + "-wt-staged"
    f.git("worktree", "add", "-q", wt, id)
    const p = `.atelier/items/${id}/item.md`
    writeFile(wt, p, withBody(f, id, p, "## Scope\n\nStaged and not committed.\n"))
    Bun.spawnSync(["git", "add", p], { cwd: wt })
    writeFile(wt, p, f.git("show", `${id}:${p}`) + "\n")
    expect(await refused(f.dir, IMPL2, (s) => claim(s, id))).toEqual(["write:dirty"])
    expect(Bun.spawnSync(["git", "show", `:${p}`], { cwd: wt }).stdout.toString()).toContain("Staged and not committed.")
  })

  test("submit judges its caller by the committed record, and a draft cannot rewrite who held the item", async () => {
    const f = fixture()
    const id = (await ok(f.dir, IMPL, (s) => claimNew(s, "Owned"))).id
    const p = `.atelier/items/${id}/item.md`
    commitOn(f, id, { "o.txt": "O\n", [p]: withBody(f, id, p, "## Goal\n\nO.\n\n## Ready for review\n\n- [x] O.\n\n## Report\n\nO.\n") })
    const wt = f.dir + "-wt-owned"
    f.git("worktree", "add", "-q", wt, id)
    const committed = f.git("show", `${id}:${p}`) + "\n"
    writeFile(wt, p, committed.replace(`- ${IMPL}`, `- ${IMPL2}`))
    const before = f.git("rev-parse", id)
    expect(await refused(wt, IMPL2, (s) => submit(s, id))).toEqual(["refused:not holder"])
    expect(await refused(wt, IMPL, (s) => submit(s, id))).toEqual(["refused:invalid input"])
    expect(f.git("rev-parse", id)).toBe(before)
    writeFile(wt, p, committed)
    await ok(wt, IMPL, (s) => submit(s, id))
    expect((await work(f.dir)).item(id)!.dir.item.implementers).toEqual([IMPL])
    expect(await refused(f.dir, IMPL, (s) => openReview(s, id))).toEqual(["refused:self review"])
  })

  test("a mission is not closed on a branch that also files an open item in it", async () => {
    const f = fixture()
    f.mission("t-m", { planners: [PLANNER], lead: LEAD, body: PLAN.replace("## Result\n", "## Result\n\nX works.\n") }).commit()
    f.git("checkout", "-q", "-b", "backlog/close-new")
    f.git("checkout", "-q", "master")
    const filed = await ok(f.dir, PLANNER, (s) => file(s, { title: "Late work", mission: "t-m", branch: "backlog/close-new" }))
    const before = f.git("rev-parse", "backlog/close-new")
    const why = await run(f.dir, PLANNER, (s) => close(s, "t-m", undefined, "backlog/close-new"))
    expect(why.ok).toBe(false)
    const conditions = (why as unknown as { error: { conditions: readonly { message: string }[] } }).error.conditions
    expect(conditions.map((c) => c.message)).toEqual([`${filed.id} is open, proposed on backlog/close-new`])
    expect(f.git("rev-parse", "backlog/close-new")).toBe(before)
  })
})

describe("round 2 review of atelier-8ich", () => {
  test("a replacement reviewer in a fresh checkout takes over a stale review and reaches a verdict by editing only the body", async () => {
    const f = fixture()
    const root = f.dir
    const S = (await ok(root, IMPL, (s) => claimNew(s, "Replace"))).id
    const p = `.atelier/items/${S}/item.md`
    commitOn(f, S, { "r.txt": "R\n", [p]: withBody(f, S, p, "## Goal\n\nR.\n\n## Ready for review\n\n- [x] R.\n\n## Report\n\nR.\n") })
    await ok(root, IMPL, (s) => submit(s, S))
    await ok(detached(f, S), REVIEWER, (s) => openReview(s, S))
    const late = commitOn(f, S, { "r.txt": "R2\n" }, "Change R during review")
    const r = reviewFile(f, "items", S, S, 1)
    // The checkout is made after the first review exists, so it holds that file naming the first reviewer.
    const wt = detached(f, S)
    const taken = await ok(wt, REVIEWER_B, (s) => openReview(s, S))
    expect(taken.said).not.toContain("left as it is")
    const mine = await Bun.file(`${wt}/${r}`).text()
    expect(mine).toContain(`- ${REVIEWER_B}`)
    expect(mine).toContain(`commit: ${late}`)
    writeFile(wt, r, mine.replace("<!-- What you checked and how, and what you could not check. -->", "I read the change and ran its tests."))
    await ok(wt, REVIEWER_B, (s) => verdict(s, S, "approve"))
    expect((await work(root)).item(S)!.dir.item.status).toBe("approved")
  })

  test("a finished copy of an item on another branch does not stand in for the open copy the closing branch lands", async () => {
    const f = fixture()
    f.mission("t-m", { planners: [PLANNER], lead: LEAD, body: PLAN.replace("## Result\n", "## Result\n\nX works.\n") }).commit()
    f.git("branch", "backlog/a-proposal")
    const I = (await ok(f.dir, PLANNER, (s) => file(s, { title: "Maybe", mission: "t-m", branch: "backlog/a-proposal" }))).id
    f.git("branch", "backlog/z-close", "backlog/a-proposal")
    await ok(f.dir, PLANNER, (s) => close(s, I, "No work required.", "backlog/a-proposal"))
    const before = f.git("rev-parse", "backlog/z-close")
    const why = await run(f.dir, PLANNER, (s) => close(s, "t-m", undefined, "backlog/z-close"))
    expect(why.ok).toBe(false)
    expect((why as unknown as { error: { conditions: readonly { message: string }[] } }).error.conditions.map((c) => c.message)).toEqual([`${I} is open, proposed on backlog/z-close`])
    expect(f.git("rev-parse", "backlog/z-close")).toBe(before)
    // Closed on the branch that finishes it, the mission closes.
    await ok(f.dir, PLANNER, (s) => close(s, "t-m", undefined, "backlog/a-proposal"))
  })
})

describe("round 3 review of atelier-8ich", () => {
  const goal = (f: Fixture, branch: string, id: string) =>
    commitOn(f, branch, { [`.atelier/items/${id}/item.md`]: withBody(f, branch, `.atelier/items/${id}/item.md`, "## Goal\n\nSaid more clearly.\n") }, "Clarify the goal")
  const closing = (f: Fixture) => f.mission("t-m", { planners: [PLANNER], lead: LEAD, body: PLAN.replace("## Result\n", "## Result\n\nX works.\n") })

  test("a branch that edits only an item's Goal does not undo the base's newer assignment of it to the mission", async () => {
    const f = fixture()
    closing(f).item("t-i").commit()
    f.git("branch", "backlog/close-m")
    goal(f, "backlog/close-m", "t-i")
    // The base assigns the item to the mission after the branch forked.
    f.item("t-i", { mission: "t-m" }).commit("Put t-i in t-m")
    const before = f.git("rev-parse", "backlog/close-m")
    const why = await run(f.dir, PLANNER, (s) => close(s, "t-m", undefined, "backlog/close-m"))
    expect(why.ok).toBe(false)
    expect((why as unknown as { error: { conditions: readonly { message: string }[] } }).error.conditions.map((c) => c.message)).toEqual(["t-i is open"])
    expect(f.git("rev-parse", "backlog/close-m")).toBe(before)
  })

  test("a branch that edits only an item's Goal does not undo the base's newer completion of it", async () => {
    const f = fixture()
    closing(f).item("t-i", { mission: "t-m" }).commit()
    f.git("branch", "backlog/close-m")
    goal(f, "backlog/close-m", "t-i")
    f.git("branch", "backlog/finish-i")
    f.merge((await ok(f.dir, PLANNER, (s) => close(s, "t-i", "Covered elsewhere.", "backlog/finish-i"))).written!.branch)
    expect((await work(f.dir)).item("t-i")!.dir.item.status).toBe("done")
    await ok(f.dir, PLANNER, (s) => close(s, "t-m", undefined, "backlog/close-m"))
  })
})

describe("round 4 review of atelier-8ich", () => {
  test("an item merged approved counts as done for a close whose branch also clarifies its Goal", async () => {
    const f = fixture()
    f.mission("t-m", { planners: [PLANNER], lead: LEAD, body: PLAN.replace("## Result\n", "## Result\n\nX works.\n") }).item("t-i", { mission: "t-m" }).commit()
    f.git("branch", "backlog/close-m")
    const p = ".atelier/items/t-i/item.md"
    commitOn(f, "backlog/close-m", { [p]: withBody(f, "backlog/close-m", p, "## Goal\n\nSaid more clearly.\n") }, "Clarify the goal")
    // The item goes through its whole lifecycle and merges with Git, approved.
    await ok(f.dir, IMPL, (s) => claim(s, "t-i"))
    commitOn(f, "t-i", { "i.txt": "I\n", [p]: withBody(f, "t-i", p, "## Goal\n\nI.\n\n## Ready for review\n\n- [x] I.\n\n## Report\n\nI.\n") })
    await ok(f.dir, IMPL, (s) => submit(s, "t-i"))
    const wt = detached(f, "t-i")
    await ok(wt, REVIEWER, (s) => openReview(s, "t-i"))
    draftReview(f, wt, "t-i", reviewFile(f, "items", "t-i", "t-i", 1), summary)
    await ok(wt, REVIEWER, (s) => verdict(s, "t-i", "approve"))
    f.merge("t-i")
    expect(f.git("show", `master:${p}`)).toContain("status: approved")
    expect((await work(f.dir)).item("t-i")!.dir.item.status).toBe("done")
    await ok(f.dir, PLANNER, (s) => close(s, "t-m", undefined, "backlog/close-m"))
  })
})

describe("allocation", () => {
  test("a new ID is never one an unmerged branch adds, local or fetched (atelier-jk0s)", async () => {
    const f = Fixture.withOrigin()
    fixtures.push(f)
    f.onBranch("backlog/one", (x) => x.item("t-aaaa"))
    f.onBranch("backlog/two", (x) => x.item("t-bbbb"))
    f.git("push", "-q", "origin", "backlog/two")
    f.git("branch", "-D", "backlog/two")
    f.git("fetch", "-q", "origin")
    f.git("checkout", "-q", "-b", "backlog/three")
    const tries = ["aaaa", "bbbb", "cccc"]
    const made = await ok(f.dir, PLANNER, (s) => file(s, { title: "New" }), { suffix: () => tries.shift()! })
    expect(made.id).toBe("t-cccc")
  })
})

describe("plan authorization controls", () => {
  test("a planner's own review does not count, and a mission merged by the earlier rule reads as authorized", async () => {
    const f = fixture()
    f.mission("t-old", { planners: [PLANNER] }).commit()
    const old = await ok(f.dir, LEAD, (s) => authorizePlan(s, "t-old"))
    expect([old.authorized, old.source]).toEqual([true, "merged under the earlier rule"])

    f.onBranch("t-new", (x) =>
      x
        .mission("t-new", { planners: [PLANNER], body: PLAN + "\n## Authorization\n\n- Go-ahead from human for the plan at " + "0".repeat(40) + ", 2026-12-11T00:00:00Z: yes\n" })
        .planReview("t-new", "1-aaaa", { round: 1, reviewer: PLANNER, verdict: "approve", body: summary })
        .planReview("t-new", "1-bbbb", { round: 1, reviewer: REVIEWER1, verdict: "approve", body: summary }),
    )
    const a = await ok(f.dir, LEAD, (s) => authorizePlan(s, "t-new"))
    expect(a.authorized).toBe(false)
    // A self-review and a go-ahead for a commit this clone lacks: neither counts.
    expect(a.conditions.map((c) => (c.kind === "refused" ? c.reason : c.kind))).toEqual(["planner reviews", "too few plan reviews", "stale go-ahead"])
  })
})

describe("the historical replay", () => {
  test("flags a verdict whose recorded status the rule would not set", async () => {
    const f = fixture()
    f.item("t-a").commit()
    const reviewed = f.onBranch("t-a", (x) => x.item("t-a", { status: "in_review", implementers: [IMPL], body: "## Goal\n\nA.\n\n## Ready for review\n\n- [x] A.\n\n## Report\n\nA.\n" }))
    f.git("checkout", "-q", "t-a")
    // An approval recorded with the status of a request for changes.
    f.review("t-a", "1-abcd", { round: 1, reviewer: REVIEWER, verdict: "approve", body: summary })
    f.item("t-a", { status: "changes_requested", implementers: [IMPL], body: "## Goal\n\nA.\n\n## Ready for review\n\n- [x] A.\n\n## Report\n\nA.\n" })
    f.commit("Review t-a, round 1: approve")
    f.git("checkout", "-q", "master")
    f.merge("t-a")
    void reviewed
    const r = await Effect.runPromise(replay(f.dir))
    expect([r.verdicts, r.accepted, r.refused]).toEqual([1, {}, { "status approved where the record shows changes_requested": 1 }])
  })
})

describe("malformed inputs", () => {
  test("each is refused with a reason and nothing is written", async () => {
    const f = fixture()
    const root = f.dir
    const S = (await ok(root, IMPL, (s) => claimNew(s, "Malformed"))).id
    const p = `.atelier/items/${S}/item.md`
    commitOn(f, S, { [p]: withBody(f, S, p, "## Goal\n\nM.\n\n## Ready for review\n\n- [x] M.\n\n## Report\n\nM.\n") })
    await ok(root, IMPL, (s) => submit(s, S))
    const wt = detached(f, S)
    await ok(wt, REVIEWER, (s) => openReview(s, S))
    const r = reviewFile(f, "items", S, S, 1)
    const before = f.git("rev-parse", S)

    // A finding heading the reader refuses.
    draftReview(f, wt, S, r, summary + "\n## Finding one: Broken\nRecommendation: fix now\n")
    expect(await refused(wt, REVIEWER, (s) => verdict(s, S, "changes"))).toEqual(["refused:invalid review"])
    // A recommendation that is not one of the three.
    draftReview(f, wt, S, r, summary + "\n## Finding 1: Broken\nRecommendation: urgent\n")
    expect(await refused(wt, REVIEWER, (s) => verdict(s, S, "changes"))).toEqual(["refused:invalid review"])
    // Front matter the reviewer re-pointed at another commit.
    const committed = f.git("show", `${S}:${r}`) + "\n"
    writeFile(wt, r, committed.replace(/^commit: .*$/m, `commit: ${"b".repeat(40)}`).replace("<!-- What you checked and how, and what you could not check. -->", "Read it."))
    expect(await refused(wt, REVIEWER, (s) => verdict(s, S, "approve"))).toEqual(["refused:invalid review"])
    // Front matter that does not parse.
    writeFile(wt, r, "---\nschema: atelier.review\n---\n")
    expect(await refused(wt, REVIEWER, (s) => verdict(s, S, "approve"))).toEqual(["refused:invalid review"])

    expect(await refused(root, IMPL, (s) => respond(s, "not-a-finding", { kind: "fixed" }, S))).toEqual(["refused:invalid input"])
    expect(await refused(root, IMPL, (s) => respond(s, "1-abcd.1", { kind: "rebutted", fact: "  " }, S))).toEqual(["refused:invalid input"])
    expect(await refused(root, IMPL, (s) => claim(s, "t-nope"))).toEqual(["refused:not found"])
    expect(await refused(root, IMPL, (s) => openReview(s, "t-nope"))).toEqual(["refused:not found"])
    expect(await refused(root, PLANNER, (s) => file(s, { title: "On the base", branch: "master" }))).toEqual(["refused:branch"])
    expect(await refused(root, PLANNER, (s) => file(s, { title: "Bad mission", branch: "backlog/x", mission: "t-none" }))).toEqual(["refused:not found"])
    expect(await refused(root, PLANNER, (s) => file(s, { title: "Bad backlog", branch: "backlog/Not A Slug" }))).toEqual(["refused:invalid input"])
    expect(await refused(root, PLANNER, (s) => close(s, S, "not open"))).toEqual(["refused:wrong status"])
    const M = (await ok(root, PLANNER, (s) => plan(s, "M"))).id
    expect(await refused(root, PLANNER, (s) => recordGoAhead(s, { mission: M, from: "human", direction: "" }))).toEqual(["refused:invalid input"])
    expect(await refused(root, PLANNER, (s) => recordGoAhead(s, { mission: M, from: "human", direction: "two\nlines" }))).toEqual(["refused:invalid input"])
    expect(await refused(root, PLANNER, (s) => lead(s, M))).toEqual(["refused:proposed"])
    expect(f.git("rev-parse", S)).toBe(before)
  }, 30_000)
})
