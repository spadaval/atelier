// `next` and `unmet` against what the operations refuse, how a done item
// ended, the drop lists and the exported stage predicates (atelier-vl73).
// Each negative case reads the entry the model recommends and then runs the
// operation: a recommendation with nothing unmet must succeed, and a refused
// operation must have no recommendation or one with a condition unmet.
import { afterEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import {
  Git,
  type Ending,
  type ItemStatus,
  Work,
  blockerSatisfied,
  claim,
  claimNew,
  endings,
  isFinished,
  isStarted,
  missionBegun,
  mergeBranchOf,
  openRepository,
  openSession,
  patterns,
  storedStatus,
  submit,
  waitsOnHuman,
} from "../src/index.ts"
import { Fixture } from "./fixture.ts"
import { type Op, checkAndDispose, run, work } from "./harness.ts"

const fixtures: Fixture[] = []
afterEach(() => checkAndDispose(fixtures))

const IMPL = "impl-thread"
const OTHER = "other-thread"
const LEAD = "lead-thread"
const PLAN = "## Why\n\nAsked.\n\n## Outcome\n\nWorks.\n\n## Success criteria\n\n- Tested.\n\n## Scope\n\nThis.\n\n## Authority\n\nThe lead.\n"

function setup() {
  const f = new Fixture()
  fixtures.push(f)
  return f
}

/** The kinds of the conditions a refused operation gave. */
const kinds = (r: { ok: boolean }) => ((r as unknown as { error?: { conditions?: readonly { kind: string }[] } }).error?.conditions ?? []).map((c) => c.kind)

/** What the model recommends `caller` do with `id`, with what stands in its way. */
async function recommended(dir: string, caller: string, id: string) {
  const s = await Effect.runPromise(openSession(dir, caller))
  const e = s.work.entry(id, caller)!
  return { next: e.next?.action ?? null, unmet: (e.next?.unmet ?? []).map((c) => (c.kind === "refused" ? `refused:${c.reason}` : c.kind)), entry: e }
}

/**
 * Asserts that the model and the operation agree for `caller` on `id`: the
 * operation is refused with the conditions the recommendation lists unmet
 * (or with no recommendation), or succeeds where nothing is unmet.
 */
async function agree(dir: string, caller: string, id: string, op: Op<unknown>) {
  const r = await recommended(dir, caller, id)
  const refs = new Git(dir)
  const before = await Effect.runPromise(refs.text(["for-each-ref"]))
  const done = await run(dir, caller, op)
  // A claim the model does not recommend (a person's decision is open) may still succeed; a recommendation never lists unmet what went ahead.
  if (done.ok) expect(r.unmet).toEqual([])
  else {
    const conditions = (done.error as { conditions?: readonly { kind: string; reason?: string }[] }).conditions ?? []
    const kinds = conditions.map((c) => (c.kind === "refused" ? `refused:${c.reason}` : c.kind))
    if (r.next !== null) expect(r.unmet).toEqual(kinds)
    // Nothing moved.
    expect(await Effect.runPromise(refs.text(["for-each-ref"]))).toBe(before)
  }
  return { ...r, ok: done.ok }
}

describe("next agrees with what the operations refuse", () => {
  test("an item proposed on another branch is recommended to start only with the proposal unmet, and start refuses it", async () => {
    const f = setup()
    f.item("t-a").commit()
    f.onBranch("backlog/ideas", (x) => x.item("t-new"))
    const r = await agree(f.dir, IMPL, "t-new", (s) => claim(s, "t-new"))
    expect(r.ok).toBe(false)
    expect(r.next).toBe("start")
    expect(r.unmet).toEqual(["refused:proposed"])
    expect(r.entry.readiness).toBe("proposed")
  })

  test("an item of a mission that is a draft on the base and open on its branch (atelier-uct9) is not startable, and neither start nor start --new goes ahead", async () => {
    const f = setup()
    f.mission("t-old", { status: "draft", planners: ["planner"], body: PLAN }).item("t-d", { mission: "t-old" }).commit()
    // As the Rust `submit` leaves it: open on its plan branch, draft on the base.
    f.onBranch("t-old", (x) => x.mission("t-old", { status: "open", planners: ["planner"], body: PLAN }))
    const r = await agree(f.dir, IMPL, "t-d", (s) => claim(s, "t-d"))
    expect([r.ok, r.next, r.unmet, r.entry.readiness]).toEqual([false, "start", ["mission not open"], "mission inactive"])
    const before = f.git("for-each-ref")
    const n = await run(f.dir, IMPL, (s) => claimNew(s, "New work", "t-old"))
    expect(n.ok).toBe(false)
    expect(kinds(n)).toEqual(["mission not open"])
    expect(f.git("for-each-ref")).toBe(before)
  })

  test("start --new refuses a proposed, missing, done or dropped mission, and starts in an agreed one or none", async () => {
    const f = setup()
    f.mission("t-m", { lead: LEAD, body: PLAN }).mission("t-gone", { status: "dropped", body: PLAN }).mission("t-fin", { status: "done", body: PLAN }).commit()
    f.onBranch("t-prop", (x) => x.mission("t-prop", { body: PLAN }))
    for (const m of ["t-prop", "t-none", "t-gone", "t-fin"]) {
      const before = f.git("for-each-ref")
      const n = await run(f.dir, IMPL, (s) => claimNew(s, "New work", m))
      expect([m, n.ok]).toEqual([m, false])
      expect(f.git("for-each-ref")).toBe(before)
    }
    expect((await run(f.dir, IMPL, (s) => claimNew(s, "Agreed work", "t-m"))).ok).toBe(true)
    expect((await run(f.dir, OTHER, (s) => claimNew(s, "Loose work"))).ok).toBe(true)
  })

  test("a building item with a Report and no checklist line is recommended to submit only with the checklist unmet, and submit refuses it", async () => {
    const f = setup()
    f.item("t-a").commit()
    f.onBranch("t-a", (x) => x.item("t-a", { status: "building", implementers: [IMPL], body: "## Goal\n\nDo it.\n\n## Ready for review\n\n## Report\n\nDone.\n" }))
    const r = await agree(f.dir, IMPL, "t-a", (s) => submit(s, "t-a"))
    expect([r.ok, r.next, r.unmet]).toEqual([false, "submit", ["refused:no checklist"]])
    // Another thread sees what the holder's submit needs.
    expect((await recommended(f.dir, OTHER, "t-a")).entry.needs.map((c) => (c.kind === "refused" ? c.reason : c.kind))).toEqual(["no checklist"])
  })

  test("an item labelled needs-human is not recommended for implementation, waits on the human, and can still be claimed (atelier-w3cd's and atelier-yy4j's shape)", async () => {
    const f = setup()
    f.mission("t-osel", { lead: LEAD, body: PLAN })
      .item("t-dep", { status: "done" })
      // atelier-w3cd: open, in no mission, labelled needs-human.
      .item("t-w3cd", { labels: ["needs-human"] })
      // atelier-yy4j: legacy `ready`, in an agreed mission, its blockers done, labelled needs-human.
      .item("t-yy4j", { status: "ready", mission: "t-osel", labels: ["needs-human"], blocked_by: ["t-dep"] })
      .commit()
    for (const id of ["t-w3cd", "t-yy4j"]) {
      const r = await recommended(f.dir, IMPL, id)
      expect([id, r.next, r.entry.readiness, r.entry.waitsOnHuman, r.entry.decisions.map((d) => `${d.by}:${d.kind}`)]).toEqual([id, null, "needs human", true, ["human:needs-human label"]])
      const o = (await work(f.dir)).orient(IMPL)
      expect(o.startable.map((e) => e.id)).not.toContain(id)
      expect(o.waitingOnHuman.map((e) => e.id)).toContain(id)
      // Claiming it is allowed, as today.
      expect((await run(f.dir, IMPL, (s) => claim(s, id))).ok).toBe(true)
      // Started and still labelled: the decision stays open, and nobody else is told to take it over.
      const after = await recommended(f.dir, OTHER, id)
      expect([after.next, after.entry.waitsOnHuman, after.entry.decisions.map((d) => d.by)]).toEqual([null, true, ["human"]])
    }
  })

  test("the lead's override passes a blocker but never a proposal or an unagreed mission", async () => {
    const f = setup()
    f.mission("t-old", { status: "draft", lead: LEAD, body: PLAN }).item("t-b").item("t-d", { mission: "t-old", blocked_by: ["t-b"] }).commit()
    const r = await run(f.dir, LEAD, (s) => claim(s, "t-d"), { skip: "the lead says go" })
    expect(r.ok).toBe(false)
    expect(kinds(r)).toEqual(["mission not open"])
  })
})

describe("how a done item ended", () => {
  const ended = async (dir: string, id: string): Promise<Ending | null> => (await Effect.runPromise(openSession(dir, "reader"))).work.entry(id, "reader")!.ended

  test("its own merge, an explicit close, a merge of another branch that carried it, and unknown", async () => {
    const f = setup()
    f.item("t-own").item("t-closed").item("t-carried").item("t-direct").item("t-open").commit()
    // Its own merge, as `atelier merge` writes it: the trailer names the branch.
    f.onBranch("t-own", (x) => x.item("t-own", { status: "approved", implementers: [IMPL] }))
    f.git("merge", "-q", "--no-ff", "-m", "Merge t-own: Own\n\nAtelier-Merge: t-own", "t-own")
    const own = f.git("rev-parse", "HEAD")
    // Closed on a backlog branch while open.
    f.onBranch("backlog/close-t-closed", (x) => x.item("t-closed", { status: "done", body: "## Goal\n\nDo it.\n\n## Ready for review\n\n- [ ] It works.\n\n## Report\n\nDone elsewhere.\n" }))
    const closed = f.merge("backlog/close-t-closed")
    // A started copy carried to the base by another item's branch.
    f.onBranch("t-own2", (x) => x.item("t-carried", { status: "building", implementers: [IMPL] }))
    const carried = f.merge("t-own2")
    // A started record committed straight to the base: history names no branch.
    f.item("t-direct", { status: "approved", implementers: [IMPL] }).commit("Approve by hand")
    expect(await ended(f.dir, "t-own")).toEqual({ how: "merged", commit: own, branch: "t-own" })
    expect(await ended(f.dir, "t-closed")).toEqual({ how: "closed", commit: closed })
    expect(await ended(f.dir, "t-carried")).toEqual({ how: "carried", commit: carried, branch: "t-own2" })
    expect(await ended(f.dir, "t-direct")).toEqual({ how: "unknown" })
    expect(await ended(f.dir, "t-open")).toBeNull()
    // A later edit of a done record does not move where it ended.
    f.item("t-own", { status: "approved", implementers: [IMPL], title: "Retitled" }).commit("Retitle")
    expect((await ended(f.dir, "t-own"))?.how).toBe("merged")
    // A Work read without history cannot say.
    expect((await work(f.dir)).entry("t-own", "reader")!.ended).toEqual({ how: "unknown" })
  })

  test("the trailer, or the merge subjects Git and the forge write, name the branch, and a merge that names none is unknown", async () => {
    const plain = (await Effect.runPromise(openRepository(setup().dir))).config
    expect(mergeBranchOf(plain, "t-b", "Merge t-a: Do it")).toBe("t-b")
    expect(mergeBranchOf(plain, "", "Merge t-a: Do it")).toBe("t-a")
    expect(mergeBranchOf(plain, "", "Merge pull request #12 from owner/t-a")).toBe("t-a")
    expect(mergeBranchOf(plain, "", "Integrate reviewed work")).toBeUndefined()
    // An item's merge names its ID, which the configured prefix makes its branch; a branch name stays as it is (review 1-msxj.1).
    const prefixed = { ...plain, branchPrefix: "x/" }
    expect(mergeBranchOf(prefixed, "t-a", "Merge t-a: Do it")).toBe("x/t-a")
    expect(mergeBranchOf(prefixed, "", "Merge t-a: Do it")).toBe("x/t-a")
    expect(mergeBranchOf(prefixed, "x/t-a", "Merge t-a: Do it")).toBe("x/t-a")
    expect(mergeBranchOf(prefixed, "x/backlog/tidy", "Merge x/backlog/tidy")).toBe("x/backlog/tidy")
    expect(mergeBranchOf(prefixed, "", "Merge branch 'x/t-a'")).toBe("x/t-a")
    expect(mergeBranchOf(prefixed, "", "Merge master into t-b")).toBeUndefined()
    expect(storedStatus("---\nid: x\nstatus: approved\n---\n\nstatus: done\n")).toBe("approved")
    // The status as YAML reads it (review 1-msxj.2).
    expect(storedStatus("---\nid: x\nstatus: approved # a comment\n---\n")).toBe("approved")
    expect(storedStatus("---\nid: x\nstatus: 'done'\n---\n")).toBe("done")
    expect(storedStatus("---\nid: x\nstatus: [unclosed\n---\n")).toBeUndefined()
    const f = setup()
    f.item("t-a").commit()
    f.onBranch("t-a", (x) => x.item("t-a", { status: "approved", implementers: [IMPL] }))
    f.git("merge", "-q", "--no-ff", "-m", "Integrate reviewed work", "t-a")
    expect(await ended(f.dir, "t-a")).toEqual({ how: "unknown" })
  })

  test("a branch prefix is honoured: x/t-a is t-a's own branch", async () => {
    const f = new Fixture('schema_version = 3\nslug = "t"\nbase_branch = "master"\nbranch_prefix = "x/"\n')
    fixtures.push(f)
    f.item("t-a").commit()
    f.onBranch("x/t-a", (x) => x.item("t-a", { status: "approved", implementers: [IMPL] }))
    const at = f.merge("x/t-a")
    const view = await Effect.runPromise(openRepository(f.dir))
    const e = await Effect.runPromise(endings(new Git(f.dir), view.config, view.baseTip, view.items))
    expect(e.get("t-a")).toEqual({ how: "merged", commit: at, branch: "x/t-a" })
  })

  test("with a branch prefix, Atelier's own item merge message, which names the ID, is the item's own merge, and what it carried names its branch (review 1-msxj.1)", async () => {
    const f = new Fixture('schema_version = 3\nslug = "t"\nbase_branch = "master"\nbranch_prefix = "x/"\n')
    fixtures.push(f)
    f.item("t-a").item("t-c").commit()
    f.onBranch("x/t-a", (x) => x.item("t-a", { status: "approved", implementers: [IMPL] }).item("t-c", { status: "building", implementers: [IMPL] }))
    // As crates/atelier-cli/src/output.rs writes an item's merge.
    f.git("merge", "-q", "--no-ff", "-m", "Merge t-a: Item t-a\n\nMerges branch x/t-a into master, where its record reads as done.\n\nAtelier-Merge: t-a", "x/t-a")
    const at = f.git("rev-parse", "HEAD")
    expect(await ended(f.dir, "t-a")).toEqual({ how: "merged", commit: at, branch: "x/t-a" })
    expect(await ended(f.dir, "t-c")).toEqual({ how: "carried", commit: at, branch: "x/t-a" })
  })

  test("with a branch prefix, the history analysis attributes an item merge that names the ID to the item (review 1-msxj.1's sibling)", async () => {
    const f = new Fixture('schema_version = 3\nslug = "t"\nbase_branch = "master"\nbranch_prefix = "x/"\n')
    fixtures.push(f)
    f.item("t-a").commit()
    f.onBranch("x/t-a", (x) => x.item("t-a", { status: "approved", implementers: [IMPL] }).write("src/a.ts", "export {}\n"))
    f.git("merge", "-q", "--no-ff", "-m", "Merge t-a: Item t-a\n\nAtelier-Merge: t-a", "x/t-a")
    const view = await Effect.runPromise(openRepository(f.dir))
    const p = await Effect.runPromise(patterns(new Git(f.dir), view))
    expect(p.delivered.map((d) => d.id)).toEqual(["t-a"])
  })

  test("adding and removing a comment on the status line, even through another branch's merge, keeps the original ending (review 1-msxj.2)", async () => {
    const f = setup()
    f.item("t-a").commit()
    f.onBranch("t-a", (x) => x.item("t-a", { status: "approved", implementers: [IMPL] }))
    const at = f.merge("t-a")
    const own: Ending = { how: "merged", commit: at, branch: "t-a" }
    expect(await ended(f.dir, "t-a")).toEqual(own)
    const path = ".atelier/items/t-a/item.md"
    const plainText = f.git("show", `HEAD:${path}`) + "\n"
    f.write(path, plainText.replace("status: approved", "status: approved # landed")).commit("Comment the status")
    expect(await ended(f.dir, "t-a")).toEqual(own)
    f.onBranch("backlog/tidy", (x) => x.write(path, plainText))
    f.merge("backlog/tidy")
    expect(await ended(f.dir, "t-a")).toEqual(own)
  })
})

describe("the drop lists", () => {
  test("a drop only on the item's branch is listed once, as dropped on its branch; one on the base once, as dropped while started", async () => {
    const f = setup()
    f.item("t-a").item("t-b").commit()
    f.onBranch("t-a", (x) => x.item("t-a", { status: "dropped", implementers: [IMPL], body: "## Goal\n\nDo it.\n\n## Ready for review\n\n- [ ] It works.\n\n## Report\n\nDropped: not needed.\n" }))
    f.onBranch("t-b", (x) => x.item("t-b", { status: "building", implementers: [IMPL] }))
    f.item("t-b", { status: "dropped", body: "## Goal\n\nDo it.\n\n## Ready for review\n\n- [ ] It works.\n\n## Report\n\nDropped: superseded.\n" }).commit("Drop t-b")
    const o = (await work(f.dir)).orient("reader")
    expect(o.droppedOnBranch.map((d) => d.id)).toEqual(["t-a"])
    expect(o.droppedWhileStarted.map((d) => d.id)).toEqual(["t-b"])
  })
})

describe("the exported predicates", () => {
  test("stages, blockers, begun and waiting on a person", () => {
    const all: ItemStatus[] = ["open", "building", "in_review", "changes_requested", "approved", "done", "dropped"]
    expect(all.filter(isStarted)).toEqual(["building", "in_review", "changes_requested", "approved"])
    expect(all.filter(isFinished)).toEqual(["done", "dropped"])
    // Only done satisfies a blocker: a dropped or missing blocker does not.
    expect([...all, null].filter(blockerSatisfied)).toEqual(["done"])
    expect(missionBegun(["open", "dropped"])).toBe(false)
    expect(missionBegun(["open", "done"])).toBe(true)
    expect(missionBegun(["building"])).toBe(true)
    expect(waitsOnHuman({ labels: ["needs-human"], status: "approved" })).toBe(true)
    expect(waitsOnHuman({ labels: ["needs-human"], status: "done" })).toBe(false)
    expect(waitsOnHuman({ labels: [], status: "open" })).toBe(false)
  })

  test("a dropped blocker leaves its item blocked", async () => {
    const f = setup()
    f.item("t-gone", { status: "dropped" }).item("t-a", { blocked_by: ["t-gone"] }).commit()
    const r = await recommended(f.dir, IMPL, "t-a")
    expect([r.next, r.unmet, r.entry.readiness]).toEqual(["start", ["blocked"], "blocked"])
  })

  test("a mission summary says whether its work has begun", async () => {
    const f = setup()
    f.mission("t-m", { body: PLAN }).mission("t-n", { body: PLAN }).item("t-a", { mission: "t-m", status: "done" }).item("t-b", { mission: "t-n" }).commit()
    const w = await work(f.dir)
    expect([w.summary("t-m")!.begun, w.summary("t-n")!.begun]).toEqual([true, false])
  })

  test("the round in review and its pending reviewer", async () => {
    const f = setup()
    f.item("t-a").commit()
    const body = "## Goal\n\nDo it.\n\n## Ready for review\n\n- [x] It works.\n\n## Report\n\nDone.\n"
    f.onBranch("t-a", (x) => x.item("t-a", { status: "in_review", implementers: [IMPL], body }))
    expect([(await work(f.dir)).entry("t-a", "x")!.round, (await work(f.dir)).entry("t-a", "x")!.reviewer]).toEqual([1, null])
    f.git("checkout", "-q", "t-a")
    f.review("t-a", "1-abcd", { round: 1, reviewer: OTHER }).commit("Review")
    f.git("checkout", "-q", "master")
    const w = await work(f.dir)
    expect([w.entry("t-a", "x")!.round, w.entry("t-a", "x")!.reviewer]).toEqual([1, OTHER])
    expect(w.reviewsHeld(OTHER)).toEqual(["t-a"])
    expect(w.reviewsHeld(IMPL)).toEqual([])
  })

  test("a checkout's branch names its record through the branch prefix", async () => {
    const f = new Fixture('schema_version = 3\nslug = "t"\nbase_branch = "master"\nbranch_prefix = "x/"\n')
    fixtures.push(f)
    f.mission("t-m", { body: PLAN }).item("t-a").commit()
    const w = new Work(await Effect.runPromise(openRepository(f.dir)))
    expect(w.ofBranch("x/t-a")).toEqual({ kind: "item", id: "t-a" })
    expect(w.ofBranch("x/t-m")).toEqual({ kind: "mission", id: "t-m" })
    expect(w.ofBranch("x/backlog/tidy")).toEqual({ kind: "backlog", slug: "tidy" })
    // Without its prefix, or for a record this repository does not have, it names nothing.
    expect(w.ofBranch("t-a")).toBeUndefined()
    expect(w.ofBranch("x/t-zz")).toBeUndefined()
    expect(w.ofBranch("master")).toBeUndefined()
    expect(w.ofBranch(null)).toBeUndefined()
  })
})
