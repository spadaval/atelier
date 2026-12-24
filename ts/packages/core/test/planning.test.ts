// `set`, `drop` and `close` of an open item, run as separate threads would
// run them in disposable repositories. Each refusal is asserted by its
// reason, so removing its guard makes the operation succeed and the test
// fail. Every branch written is read by the Rust `atelier check` where
// ATELIER_BASELINE names one.
import { afterEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { type Session, claim, claimNew, close, drop, file, mergeGate, openReview, parseItem, parseMission, plan, proposalGate, set, submit } from "../src/index.ts"
import { Fixture, missionText } from "./fixture.ts"
import { commitOn, ok, refused, run, rustCheck, withBody, work } from "./harness.ts"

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

/** A base with an agreed mission t-m1 led by LEAD, its open item t-a, and standalone open items t-b and t-c. */
function setup(f = new Fixture()) {
  fixtures.push(f)
  f.mission("t-m1", { lead: LEAD, planners: [PLANNER], body: PLAN })
  f.item("t-a", { mission: "t-m1" })
  f.item("t-b")
  f.item("t-c")
  f.item("t-done", { status: "done" })
  f.mission("t-mdone", { status: "done", planners: [PLANNER], body: PLAN.replace("## Result\n", "## Result\n\nDone.\n") })
  f.commit("Plan")
  return f
}

const itemOn = (f: Fixture, branch: string, id: string) => parseItem(`.atelier/items/${id}/item.md`, f.git("show", `${branch}:.atelier/items/${id}/item.md`) + "\n")
const missionOn = (f: Fixture, branch: string, id: string) => parseMission(`.atelier/missions/${id}/mission.md`, f.git("show", `${branch}:.atelier/missions/${id}/mission.md`) + "\n")
const branches = (f: Fixture) => f.git("branch", "--format=%(refname:short)").split("\n").filter(Boolean)

describe("set", () => {
  test("labelling an item needs-human says what the label is for, once", async () => {
    const f = setup()
    const first = await ok(f.dir, OTHER, (s) => set(s, "t-b", { labels: ["needs-human"] }, "backlog/label"))
    expect(first.said).toContain("needs-human is for a step a revert cannot undo")
    const again = await ok(f.dir, OTHER, (s) => set(s, "t-b", { labels: ["needs-human", "x"] }, "backlog/label"))
    expect(again.said).not.toContain("a revert cannot undo")
  })

  test("changes an open item's fields on a backlog branch, and an empty value clears one", async () => {
    const f = setup()
    const done = await ok(f.dir, OTHER, (s) => set(s, "t-b", { title: "Better B", priority: "high", labels: ["x", "y"], blockedBy: ["t-c"], causedBy: "t-c", mission: "t-m1" }))
    expect(done.written!.branch).toBe("backlog/set-t-b")
    const b = itemOn(f, "backlog/set-t-b", "t-b")
    expect([b.title, b.priority, b.labels, b.blockedBy, b.causedBy, b.mission, b.status]).toEqual(["Better B", "high", ["x", "y"], ["t-c"], "t-c", "t-m1", "open"])
    // The base is untouched until the branch lands.
    expect(itemOn(f, "master", "t-b").title).toBe("Item t-b")
    await ok(f.dir, OTHER, (s) => set(s, "t-b", { labels: [], causedBy: null, mission: null, blockedBy: [] }, "backlog/set-t-b"))
    const cleared = itemOn(f, "backlog/set-t-b", "t-b")
    expect([cleared.labels, cleared.causedBy, cleared.mission, cleared.blockedBy, cleared.title]).toEqual([[], null, null, [], "Better B"])
    await rustCheck(f, branches(f))
  })

  test("refuses bad fields, finished items and the wrong branches before writing", async () => {
    const f = setup()
    const before = f.git("for-each-ref")
    expect(await refused(f.dir, OTHER, (s) => set(s, "t-b", {}))).toEqual(["refused:invalid input"])
    expect(await refused(f.dir, OTHER, (s) => set(s, "t-b", { title: "two\nlines" }))).toEqual(["refused:invalid input"])
    expect(await refused(f.dir, OTHER, (s) => set(s, "t-b", { labels: ["a,b"] }))).toEqual(["refused:invalid input"])
    expect(await refused(f.dir, OTHER, (s) => set(s, "t-b", { priority: "urgent" }))).toEqual(["refused:invalid input"])
    expect(await refused(f.dir, OTHER, (s) => set(s, "t-b", { blockedBy: ["t-b"] }))).toEqual(["refused:invalid input"])
    expect(await refused(f.dir, OTHER, (s) => set(s, "t-b", { blockedBy: ["t-nope"] }))).toEqual(["refused:not found"])
    expect(await refused(f.dir, OTHER, (s) => set(s, "t-b", { mission: "t-nope" }))).toEqual(["refused:not found"])
    expect(await refused(f.dir, OTHER, (s) => set(s, "t-b", { mission: "t-mdone" }))).toEqual(["refused:wrong status"])
    expect(await refused(f.dir, OTHER, (s) => set(s, "t-nope", { title: "X" }))).toEqual(["refused:not found"])
    expect(await refused(f.dir, OTHER, (s) => set(s, "t-done", { title: "X" }))).toEqual(["refused:wrong status"])
    expect(await refused(f.dir, OTHER, (s) => set(s, "t-b", { title: "X" }, "master"))).toEqual(["refused:branch"])
    const onBase = await run(f.dir, OTHER, (s) => set(s, "t-b", { title: "X" }, "master"))
    expect(!onBase.ok && onBase.error.conditions![0]!.message).toContain("never on master")
    expect(await refused(f.dir, OTHER, (s) => set(s, "t-b", { title: "X" }, "feature-x"))).toEqual(["refused:branch"])
    expect(f.git("for-each-ref")).toBe(before)
  })

  test("on a started item: its holder edits the working copy, its lead the base copy, and nobody else", async () => {
    const f = setup()
    await ok(f.dir, IMPL, (s) => claim(s, "t-a"))
    expect(await refused(f.dir, OTHER, (s) => set(s, "t-a", { priority: "low" }))).toEqual(["refused:not holder"])
    await ok(f.dir, IMPL, (s) => set(s, "t-a", { priority: "low" }, "t-a"))
    const own = itemOn(f, "t-a", "t-a")
    expect([own.priority, own.status, own.implementers]).toEqual(["low", "building", [IMPL]])
    await ok(f.dir, LEAD, (s) => set(s, "t-a", { title: "A, retitled" }, "backlog/lead-notes"))
    expect(itemOn(f, "backlog/lead-notes", "t-a").title).toBe("A, retitled")
    expect(itemOn(f, "backlog/lead-notes", "t-a").status).toBe("open")
    expect(itemOn(f, "t-a", "t-a").title).toBe("Item t-a")
    await ok(f.dir, PLANNER, (s) => set(s, "t-a", { labels: ["p"] }, "backlog/lead-notes"))
    await ok(f.dir, HUMAN, (s) => set(s, "t-a", { labels: ["h"] }, "backlog/lead-notes"))
    // A standalone started item: only its holder or the human.
    await ok(f.dir, IMPL, (s) => claim(s, "t-b"))
    expect(await refused(f.dir, LEAD, (s) => set(s, "t-b", { priority: "low" }))).toEqual(["refused:not holder"])
    // An item only on its branch is changed there.
    const n = await ok(f.dir, IMPL, (s) => claimNew(s, "New"))
    expect(await refused(f.dir, IMPL, (s) => set(s, n.id, { priority: "low" }, "backlog/lead-notes"))).toEqual(["refused:branch"])
    await rustCheck(f, branches(f))
  })

  test("moving an item into or out of a proposed mission is that plan's change", async () => {
    const f = setup()
    const M = (await ok(f.dir, PLANNER, (s) => plan(s, "Proposed"))).id
    expect(await refused(f.dir, PLANNER, (s) => set(s, "t-b", { mission: M }))).toEqual(["refused:proposed"])
    await ok(f.dir, PLANNER, (s) => set(s, "t-b", { mission: M }, M))
    expect(itemOn(f, M, "t-b").mission).toBe(M)
    // Out of it, likewise, from an item the plan's branch files.
    const filed = (await ok(f.dir, PLANNER, (s) => file(s, { title: "In plan", mission: M, branch: M }))).id
    expect(await refused(f.dir, PLANNER, (s) => set(s, filed, { mission: "t-m1" }, "backlog/move"))).toEqual(["refused:proposed"])
    await rustCheck(f, branches(f))
  })

  test("a mission's title and labels, by its lead or a planner, on a backlog branch once agreed and on its own branch while proposed", async () => {
    const f = setup()
    expect(await refused(f.dir, OTHER, (s) => set(s, "t-m1", { title: "M" }))).toEqual(["refused:not lead"])
    expect(await refused(f.dir, LEAD, (s) => set(s, "t-m1", { priority: "high" }))).toEqual(["refused:invalid input"])
    expect(await refused(f.dir, LEAD, (s) => set(s, "t-mdone", { title: "M" }))).toEqual(["refused:wrong status"])
    await ok(f.dir, IMPL, (s) => claim(s, "t-a"))
    expect(await refused(f.dir, LEAD, (s) => set(s, "t-m1", { title: "M" }, "t-a"))).toEqual(["refused:branch"])
    const d = await ok(f.dir, LEAD, (s) => set(s, "t-m1", { title: "Mission one", labels: ["core"] }))
    expect(d.written!.branch).toBe("backlog/set-t-m1")
    const m = missionOn(f, "backlog/set-t-m1", "t-m1")
    expect([m.title, m.labels]).toEqual(["Mission one", ["core"]])
    const M = (await ok(f.dir, PLANNER, (s) => plan(s, "Proposed"))).id
    expect(await refused(f.dir, PLANNER, (s) => set(s, M, { title: "P" }, "backlog/elsewhere"))).toEqual(["refused:branch"])
    expect((await ok(f.dir, PLANNER, (s) => set(s, M, { title: "P" }))).written!.branch).toBe(M)
    await rustCheck(f, branches(f))
  })
})

describe("drop", () => {
  test("an open item, by anyone, with its reason first in the Report; once landed it cannot be dropped again", async () => {
    const f = setup()
    expect(await refused(f.dir, OTHER, (s) => drop(s, "t-c", " "))).toEqual(["refused:invalid input"])
    expect(await refused(f.dir, OTHER, (s) => drop(s, "t-c", "a\nb"))).toEqual(["refused:invalid input"])
    expect(await refused(f.dir, OTHER, (s) => drop(s, "t-done", "late"))).toEqual(["refused:wrong status"])
    // A finding's name settles a deferred finding (deferred.test.ts); t-done has none.
    expect(await refused(f.dir, OTHER, (s) => drop(s, "t-done/1-ab.1", "later"))).toEqual(["refused:not found"])
    f.write(".atelier/items/t-c/item.md", f.git("show", "master:.atelier/items/t-c/item.md") + "\n\n## Report\n\nNotes so far.\n").commit("Report")
    const d = await ok(f.dir, OTHER, (s) => drop(s, "t-c", "Superseded by t-b"))
    const c = itemOn(f, d.written!.branch, "t-c")
    expect(c.status).toBe("dropped")
    expect(c.body).toContain("## Report\n\nDropped: Superseded by t-b\n\nNotes so far.\n")
    expect(await refused(f.dir, OTHER, (s) => drop(s, "t-c", "again", d.written!.branch))).toEqual(["refused:wrong status"])
    f.merge(d.written!.branch)
    expect((await work(f.dir)).item("t-c")!.dir.item.status).toBe("dropped")
    expect(await refused(f.dir, OTHER, (s) => drop(s, "t-c", "again"))).toEqual(["refused:wrong status"])
    await rustCheck(f, branches(f))
  })

  test("a started item, on its own branch: names what its branch filed, then the drop is carried to the base, and submit stops", async () => {
    const f = setup()
    await ok(f.dir, IMPL, (s) => claim(s, "t-a"))
    const filed = (await ok(f.dir, IMPL, (s) => file(s, { title: "Found along the way", branch: "t-a" }))).id
    await ok(f.dir, IMPL, (s) => set(s, "t-b", { priority: "high" }, "t-a"))
    expect(await refused(f.dir, OTHER, (s) => drop(s, "t-a", "not needed", "t-a"))).toEqual(["refused:not holder"])
    const d = await ok(f.dir, IMPL, (s) => drop(s, "t-a", "Not needed after all", "t-a"))
    expect(d.leftBehind!.map((l) => [l.id, l.added])).toEqual(([[filed, true], ["t-b", false]] as (string | boolean)[][]).sort(([a], [b]) => (String(a) < String(b) ? -1 : 1)))
    expect(d.said).toContain(`git checkout t-a -- .atelier/items/${filed}/`)
    expect(itemOn(f, "t-a", "t-a").status).toBe("dropped")
    // The branch is no longer one that will merge.
    expect(await refused(f.dir, OTHER, (s) => set(s, "t-c", { priority: "low" }, "t-a"))).toEqual(["refused:branch"])
    expect(await refused(f.dir, IMPL, (s) => drop(s, "t-a", "again", "t-a"))).toEqual(["refused:wrong status"])
    // Dropped on its branch, it is finished for set, wherever its base copy is edited.
    expect(await refused(f.dir, IMPL, (s) => set(s, "t-a", { priority: "low" }, "backlog/late"))).toEqual(["refused:wrong status"])
    // Anyone carries the drop, with the reason written on the branch.
    const carried = await ok(f.dir, OTHER, (s) => drop(s, "t-a", "ignored"))
    const base = itemOn(f, carried.written!.branch, "t-a")
    expect([base.status, base.body.includes("Dropped: Not needed after all")]).toEqual(["dropped", true])
    f.merge(carried.written!.branch)
    expect(await refused(f.dir, OTHER, (s) => drop(s, "t-a", "again"))).toEqual(["refused:wrong status"])
    await rustCheck(f, branches(f))
  })

  test("a started item carried on another branch: the base copy is dropped, its branch left as it is, and its submit refused once that lands", async () => {
    const f = setup()
    await ok(f.dir, IMPL, (s) => claim(s, "t-a"))
    const tip = f.git("rev-parse", "t-a")
    expect(await refused(f.dir, OTHER, (s) => drop(s, "t-a", "stop"))).toEqual(["refused:not holder"])
    const d = await ok(f.dir, LEAD, (s) => drop(s, "t-a", "The mission no longer needs it"))
    expect(f.git("rev-parse", "t-a")).toBe(tip)
    expect(d.leftBehind).toEqual([])
    expect(await refused(f.dir, LEAD, (s) => drop(s, "t-a", "twice", d.written!.branch))).toEqual(["refused:wrong status"])
    const a = itemOn(f, d.written!.branch, "t-a")
    expect([a.status, a.implementers]).toEqual(["dropped", []])
    f.merge(d.written!.branch)
    const p = ".atelier/items/t-a/item.md"
    commitOn(f, "t-a", { [p]: withBody(f, "t-a", p, "## Goal\n\nDo it.\n\n## Done when\n\n- [x] It works.\n\n## Report\n\nDone.\n") })
    expect(await refused(f.dir, IMPL, (s) => submit(s, "t-a"))).toEqual(["refused:wrong status"])
    expect(await refused(f.dir, OTHER, (s) => claim(s, "t-a"))).toEqual(["refused:wrong status"])
    expect((await ok(f.dir, IMPL, (s) => Effect.succeed(mergeGate(s, "t-a")))).ok).toBe(false)
    await rustCheck(f, branches(f))
  })

  test("an item only on its branch is carried with just its requirements; a merged item is refused", async () => {
    const f = setup()
    const n = (await ok(f.dir, IMPL, (s) => claimNew(s, "Only here"))).id
    const p = `.atelier/items/${n}/item.md`
    commitOn(f, n, { [p]: withBody(f, n, p, "## Goal\n\nG.\n\n## Done when\n\n- [ ] C.\n\n## Scope\n\nS.\n\n## Report\n\nWork notes.\n") })
    const d = await ok(f.dir, IMPL, (s) => drop(s, n, "Duplicate"))
    const carried = itemOn(f, d.written!.branch, n)
    expect(carried.body).toBe("\n## Goal\n\nG.\n\n## Done when\n\n- [ ] C.\n\n## Scope\n\nS.\n\n## Report\n\nDropped: Duplicate\n")
    // Merged through its branch, an item is done and no longer dropped.
    await ok(f.dir, IMPL, (s) => claim(s, "t-b"))
    f.merge("t-b")
    expect(await refused(f.dir, IMPL, (s) => drop(s, "t-b", "late"))).toEqual(["refused:wrong status"])
    await rustCheck(f, branches(f))
  })

  test("a mission: agreed on a backlog branch by its lead, a proposed plan on its own branch, naming what that branch holds outside the plan", async () => {
    const f = setup()
    expect(await refused(f.dir, OTHER, (s) => drop(s, "t-m1", "no"))).toEqual(["refused:not lead"])
    expect(await refused(f.dir, LEAD, (s) => drop(s, "t-mdone", "no"))).toEqual(["refused:wrong status"])
    await ok(f.dir, IMPL, (s) => claim(s, "t-c"))
    expect(await refused(f.dir, LEAD, (s) => drop(s, "t-m1", "no", "t-c"))).toEqual(["refused:branch"])
    const d = await ok(f.dir, LEAD, (s) => drop(s, "t-m1", "The human stopped it"))
    const m = missionOn(f, d.written!.branch, "t-m1")
    expect([m.status, m.body.includes("## Result\n\nDropped: The human stopped it")]).toEqual(["dropped", true])
    f.merge(d.written!.branch)
    expect(await refused(f.dir, OTHER, (s) => claim(s, "t-a"))).toEqual(["mission not open"])

    const M = (await ok(f.dir, PLANNER, (s) => plan(s, "Proposed"))).id
    await ok(f.dir, PLANNER, (s) => file(s, { title: "Plan's own", mission: M, branch: M }))
    const stray = (await ok(f.dir, PLANNER, (s) => file(s, { title: "Unrelated", branch: M }))).id
    expect(await refused(f.dir, PLANNER, (s) => drop(s, M, "no", "backlog/x"))).toEqual(["refused:branch"])
    const p = await ok(f.dir, PLANNER, (s) => drop(s, M, "Not this way"))
    expect(p.written!.branch).toBe(M)
    expect(p.leftBehind!.map((l) => l.id)).toEqual([stray])
    expect(missionOn(f, M, M).status).toBe("dropped")
    // Its branch is no longer one to write on.
    expect(await refused(f.dir, PLANNER, (s) => file(s, { title: "More", branch: M }))).toEqual(["refused:branch"])
    await rustCheck(f, branches(f))
  })
})

describe("close of an open item", () => {
  test("works on any branch that will merge, and is refused for an item with a branch", async () => {
    const f = setup()
    await ok(f.dir, IMPL, (s) => claim(s, "t-a"))
    const d = await ok(f.dir, OTHER, (s) => close(s, "t-b", "Already works", "t-a"))
    expect(itemOn(f, d.written!.branch, "t-b").status).toBe("done")
    expect(await refused(f.dir, OTHER, (s) => close(s, "t-b", "again", "t-a"))).toEqual(["refused:wrong status"])
    f.onBranch("t-c", (x) => x.write("notes.txt", "x\n"))
    expect(await refused(f.dir, OTHER, (s) => close(s, "t-c", "Not needed"))).toEqual(["refused:branch"])
    await rustCheck(f, branches(f).filter((b) => b !== "t-c"))
  })
})

describe("stale tips", () => {
  test("a write built on a branch that moved after it was read is refused, and the other thread's commit stays", async () => {
    const f = setup()
    await ok(f.dir, IMPL, (s) => claim(s, "t-a"))
    for (const op of [(s: Session) => drop(s, "t-a", "race", "t-a"), (s: Session) => set(s, "t-a", { priority: "low" }, "t-a")]) {
      const r = await run(f.dir, IMPL, (s) =>
        Effect.gen(function* () {
          commitOn(f, "t-a", { "other.txt": `${Math.random()}\n` }, "Another thread's commit")
          return yield* op(s)
        }),
      )
      expect(r.ok).toBe(false)
      expect((r as { error: { _tag: string; reason: string } }).error.reason).toBe("moved")
      expect(f.git("log", "-1", "--format=%s", "t-a")).toBe("Another thread's commit")
    }
  })

  test("a local branch the forge's copy is ahead of is refused, for a carrier and for an item's own branch", async () => {
    const f = setup(Fixture.withOrigin())
    f.git("push", "-q", "origin", "master")
    await ok(f.dir, OTHER, (s) => set(s, "t-b", { priority: "low" }, "backlog/behind"))
    const old = f.git("rev-parse", "backlog/behind")
    await ok(f.dir, OTHER, (s) => set(s, "t-b", { priority: "high" }, "backlog/behind"))
    f.git("push", "-q", "origin", "backlog/behind")
    f.git("fetch", "-q", "origin")
    f.git("branch", "-f", "backlog/behind", old)
    expect(await refused(f.dir, OTHER, (s) => drop(s, "t-c", "stale", "backlog/behind"))).toEqual(["refused:behind"])
    await ok(f.dir, IMPL, (s) => claim(s, "t-a"))
    const claimed = f.git("rev-parse", "t-a")
    await ok(f.dir, IMPL, (s) => set(s, "t-a", { priority: "low" }, "t-a"))
    f.git("push", "-q", "origin", "t-a")
    f.git("fetch", "-q", "origin")
    f.git("branch", "-f", "t-a", claimed)
    expect(await refused(f.dir, IMPL, (s) => drop(s, "t-a", "stale", "t-a"))).toEqual(["refused:behind"])
  })
})

describe("round 1 review of atelier-gz5j", () => {
  test("once a carried drop lands, the dropped item's branch takes no more records", async () => {
    const f = setup()
    f.item("t-d").commit("Another")
    await ok(f.dir, IMPL, (s) => claim(s, "t-a"))
    const d = await ok(f.dir, LEAD, (s) => drop(s, "t-a", "Stopped"))
    f.merge(d.written!.branch)
    const before = f.git("for-each-ref")
    expect(await refused(f.dir, IMPL, (s) => set(s, "t-b", { priority: "low" }, "t-a"))).toEqual(["refused:branch"])
    expect(await refused(f.dir, IMPL, (s) => drop(s, "t-c", "no", "t-a"))).toEqual(["refused:branch"])
    expect(await refused(f.dir, IMPL, (s) => close(s, "t-d", "done", "t-a"))).toEqual(["refused:branch"])
    expect(await refused(f.dir, IMPL, (s) => file(s, { title: "Lost", branch: "t-a" }))).toEqual(["refused:branch"])
    expect(f.git("for-each-ref")).toBe(before)
  })

  test("a drop names an item from the forge's copy of the branch where it is ahead of the local one", async () => {
    const f = setup(Fixture.withOrigin())
    f.git("push", "-q", "origin", "master")
    await ok(f.dir, IMPL, (s) => claim(s, "t-a"))
    const filed = (await ok(f.dir, IMPL, (s) => file(s, { title: "Old title", branch: "t-a" }))).id
    const older = f.git("rev-parse", "t-a")
    await ok(f.dir, IMPL, (s) => set(s, filed, { title: "New fetched title" }, "t-a"))
    f.git("push", "-q", "origin", "t-a")
    f.git("fetch", "-q", "origin")
    f.git("branch", "-f", "t-a", older)
    const d = await ok(f.dir, LEAD, (s) => drop(s, "t-a", "Stopped"))
    expect(d.leftBehind!.map((l) => [l.id, l.title, l.on])).toEqual([[filed, "New fetched title", "origin/t-a"]])
    expect(d.said).toContain(`git checkout origin/t-a -- .atelier/items/${filed}/`)
    // Following the printed command brings the newer copy.
    expect(f.git("show", `origin/t-a:.atelier/items/${filed}/item.md`)).toContain("New fetched title")
  })

  for (const onBranch of ["draft", "open"] as const) {
    test(`a legacy draft mission on the base is unagreed, with ${onBranch} on its own branch: its changes go there`, async () => {
      const f = setup()
      f.mission("t-old", { status: "draft", planners: [PLANNER], body: PLAN })
      f.item("t-d", { mission: "t-old" })
      f.commit("An old draft")
      f.onBranch("t-old", (x) => x.write(".atelier/missions/t-old/mission.md", missionText("t-old", { status: onBranch, planners: [PLANNER], body: PLAN.replace("It works.", "It works well.") })))
      expect(await refused(f.dir, PLANNER, (s) => set(s, "t-old", { title: "Old" }, "backlog/edit-old"))).toEqual(["refused:branch"])
      expect((await ok(f.dir, PLANNER, (s) => set(s, "t-old", { title: "Old" }))).written!.branch).toBe("t-old")
      expect(await refused(f.dir, PLANNER, (s) => set(s, "t-d", { mission: null }, "backlog/move-old"))).toEqual(["refused:proposed"])
      expect(await refused(f.dir, IMPL, (s) => claim(s, "t-d"))).toEqual(["mission not open"])
      await ok(f.dir, PLANNER, (s) => set(s, "t-d", { mission: null }, "t-old"))
      expect(await refused(f.dir, PLANNER, (s) => set(s, "t-b", { mission: "t-old" }, "backlog/move-old"))).toEqual(["refused:proposed"])
      // Its plan is reviewed as a plan, and it does not read as agreed.
      await ok(f.dir, OTHER, (s) => openReview(s, "t-old"))
      const g = await ok(f.dir, LEAD, (s) => Effect.succeed(proposalGate(s, "t-old")))
      expect([g.ok, g.standing?.kind]).toEqual([false, "proposal"])
      expect(await refused(f.dir, PLANNER, (s) => drop(s, "t-old", "no", "backlog/drop-old"))).toEqual(["refused:branch"])
      expect((await ok(f.dir, PLANNER, (s) => drop(s, "t-old", "Superseded"))).written!.branch).toBe("t-old")
    })
  }

})
