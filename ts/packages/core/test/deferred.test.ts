// Settling a deferred finding of a done item: taking it into a new item, or
// dropping it, once, on any branch that will merge. Each refusal is asserted
// by its reason, so removing its guard makes the test fail. Every branch
// written is read by the Rust `atelier check` where ATELIER_BASELINE names one.
import { afterEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { Git, commitChange, drop, openSession, parseItem, takeFinding } from "../src/index.ts"
import { Fixture } from "./fixture.ts"
import { checkAndDispose, commitOn, detached, localBranches as branches, ok, refused, rustCheck, work } from "./harness.ts"

const fixtures: Fixture[] = []
afterEach(() => checkAndDispose(fixtures))

const OTHER = "other-thread"
const THIRD = "third-thread"
const RV = ".atelier/items/t-d/reviews/1-rv.md"

const REVIEW = `## Summary

Looked.

## Finding 1: Cache the index
Recommendation: defer

It is slow on large repositories.

\`\`\`
Recommendation: not a field inside a fence
\`\`\`

## Finding 2: Name the flag
Recommendation: fix now

Fixed in the next commit.

## Finding 3: Document the limit
Recommendation: defer

Later.

## Finding 4: Style
Recommendation: no action

Fine as is.
`

/** A base with done item t-d whose first review defers findings 1 and 3 and whose second approves, and open item t-b. */
function setup(f = new Fixture()) {
  fixtures.push(f)
  f.item("t-d", { status: "done", implementers: ["impl"] })
  f.review("t-d", "1-rv", { round: 1, reviewer: "rev", verdict: "changes", body: REVIEW })
  f.review("t-d", "2-ok", { round: 2, reviewer: "rev", verdict: "approve", body: "## Summary\n\nFixed.\n\n## Finding 1: Name the flag\nRecommendation: fix now\nWas: 1-rv.2\nNow: fixed\n" })
  f.item("t-b")
  f.commit("Done work")
  return f
}

const deferred = async (f: Fixture) => (await work(f.dir)).orient(OTHER).deferred.map((d) => d.finding)

describe("a deferred finding of a done item", () => {
  test("is taken into a new item, with the finding quoted and marked taken in one commit, once", async () => {
    const f = setup()
    expect(await deferred(f)).toEqual(["t-d/1-rv.1", "t-d/1-rv.3"])
    expect((await work(f.dir)).entry("t-d", OTHER)!.deferred.map((d) => d.title)).toEqual(["Cache the index", "Document the limit"])

    const d = await ok(f.dir, OTHER, (s) => takeFinding(s, "t-d/1-rv.1", { title: "Cache the index", branch: "backlog/take", priority: "high" }))
    expect(d.written!.branch).toBe("backlog/take")
    expect(f.git("show", "--name-only", "--format=", d.written!.commit).split("\n").sort()).toEqual([`.atelier/items/${d.id}/item.md`, RV].sort())
    const item = parseItem(`.atelier/items/${d.id}/item.md`, f.git("show", `backlog/take:.atelier/items/${d.id}/item.md`) + "\n")
    expect([item.status, item.priority, item.mission]).toEqual(["open", "high", null])
    expect(item.body).toContain(`Taken from deferred finding t-d/1-rv.1, in ${RV}:\n\n> Finding 1: Cache the index\n> Recommendation: defer\n>\n> It is slow on large repositories.`)
    const review = f.git("show", `backlog/take:${RV}`)
    expect(review).toContain(`## Finding 1: Cache the index\nRecommendation: defer\nTaken: ${d.id} by ${OTHER}\n\nIt is slow`)
    // Nothing else of the review changed.
    expect(review.replace(`Taken: ${d.id} by ${OTHER}\n`, "")).toBe(f.git("show", `master:${RV}`))

    // Once: on the same branch, on another unmerged branch, and after it lands.
    expect(await refused(f.dir, THIRD, (s) => takeFinding(s, "t-d/1-rv.1", { title: "Again", branch: "backlog/take" }))).toEqual(["refused:settled"])
    expect(await refused(f.dir, THIRD, (s) => takeFinding(s, "t-d/1-rv.1", { title: "Again", branch: "backlog/other" }))).toEqual(["refused:settled"])
    expect(await refused(f.dir, THIRD, (s) => drop(s, "t-d/1-rv.1", "No", "backlog/other"))).toEqual(["refused:settled"])
    expect(await deferred(f)).toEqual(["t-d/1-rv.1", "t-d/1-rv.3"])
    f.git("branch", "backlog/stale", "master")
    commitOn(f, "backlog/stale", { "y.txt": "y\n" })
    f.merge("backlog/take")
    expect(await deferred(f)).toEqual(["t-d/1-rv.3"])
    // A branch that left the base before the settlement landed still sees it settled.
    expect(await refused(f.dir, THIRD, (s) => takeFinding(s, "t-d/1-rv.1", { title: "Again", branch: "backlog/stale" }))).toEqual(["refused:settled"])
    expect(await refused(f.dir, THIRD, (s) => takeFinding(s, "t-d/1-rv.1", { title: "Again", branch: "backlog/later" }))).toEqual(["refused:settled"])
  })

  test("is settled once when two threads read it unsettled and settle it on different branches", async () => {
    const f = setup()
    const outcome = async (op: Effect.Effect<unknown, unknown>) => {
      const r = await Effect.runPromise(Effect.result(op))
      const e = r._tag === "Failure" ? (r.failure as { _tag: string; reason?: string; conditions?: { reason?: string }[] }) : undefined
      return e ? `${e._tag}:${e.reason ?? e.conditions?.[0]?.reason}` : "ok"
    }
    // Every session reads the repository before any of them writes.
    const [a, b, c, d] = await Promise.all([OTHER, THIRD, OTHER, THIRD].map((who) => Effect.runPromise(openSession(f.dir, who))))
    expect(await outcome(takeFinding(a!, "t-d/1-rv.1", { title: "First", branch: "backlog/take-0" }))).toBe("ok")
    expect(await outcome(takeFinding(b!, "t-d/1-rv.1", { title: "Second", branch: "backlog/take-1" }))).toBe("Refused:settled")
    expect(await outcome(drop(c!, "t-d/1-rv.3", "Not needed", "backlog/drop-0"))).toBe("ok")
    expect(await outcome(takeFinding(d!, "t-d/1-rv.3", { title: "Second", branch: "backlog/take-1" }))).toBe("Refused:settled")
    // The loser wrote nothing: no branch, no item.
    expect(branches(f).sort()).toEqual(["backlog/drop-0", "backlog/take-0", "master"])

    // Where both pass that check before either writes, the claim moves with the branch in one update, and the second loses.
    // \`racing\` lets another thread move a ref in the window between those checks and the update.
    const racing = (move: string[]) =>
      new (class extends Git {
        override exec(args: readonly string[], input?: string, env?: Readonly<Record<string, string>>) {
          if (args[0] === "update-ref" && args.includes("--stdin")) f.git("update-ref", ...move)
          return super.exec(args, input, env)
        }
      })(f.dir)
    const tip = f.git("rev-parse", "master")
    const claim = (n: number) => ({ ref: `refs/atelier/settlements/t-d/1-rv.${n}-race`, expected: null, taken: "taken" })
    const change = (branch: string, n: number) => ({ branch, expected: null, from: tip, files: [{ path: "race.txt", text: branch }], message: "Race", claims: [claim(n)] })
    expect(await outcome(commitChange(racing([claim(1).ref, tip]), change("backlog/race-0", 1)))).toBe("WriteRefused:claimed")
    // Atomic: when the branch is the one that moved, the claim is not taken either.
    expect(await outcome(commitChange(racing(["refs/heads/backlog/race-1", tip]), change("backlog/race-1", 3)))).toBe("WriteRefused:exists")
    expect(f.git("for-each-ref", claim(3).ref)).toBe("")
    expect(branches(f).filter((x) => x.startsWith("backlog/race"))).toEqual(["backlog/race-1"])
    await rustCheck(f, ["backlog/race-1"])
    f.git("branch", "-D", "backlog/race-1")

    // A claim no branch holds any more, its branch deleted unmerged, is stale.
    await rustCheck(f, ["backlog/drop-0"])
    f.git("branch", "-D", "backlog/drop-0")
    await ok(f.dir, THIRD, (s) => drop(s, "t-d/1-rv.3", "Covered elsewhere", "backlog/drop-1"))
    // A claim some branch still holds is not, even outside the branches the convention names.
    f.git("branch", "keep", "backlog/drop-1")
    f.git("branch", "-D", "backlog/drop-1")
    expect(await refused(f.dir, OTHER, (s) => drop(s, "t-d/1-rv.3", "Again", "backlog/drop-2"))).toEqual(["refused:settled"])
  })

  for (const merged of [false, true])
    test(`stays settled when only the remote copy of a diverged branch holds it${merged ? ", its local copy merged" : ""}`, async () => {
      const f = setup(Fixture.withOrigin())
      f.git("push", "-q", "origin", "master")
      if (merged) await ok(f.dir, OTHER, (s) => drop(s, "t-d/1-rv.1", "Superseded", "backlog/settled"))
      else await ok(f.dir, OTHER, (s) => takeFinding(s, "t-d/1-rv.1", { title: "Cache the index", branch: "backlog/settled" }))
      await rustCheck(f, ["backlog/settled"])
      f.git("push", "-q", "origin", "backlog/settled")
      f.git("fetch", "-q", "origin")
      // As a settlement Rust made, or one fetched from another clone: no claim ref here.
      f.git("update-ref", "-d", "refs/atelier/settlements/t-d/1-rv.1")
      // The local copy restarts from the base with a change outside the records: only the remote copy holds the settlement.
      f.git("branch", "-f", "backlog/settled", "master")
      commitOn(f, "backlog/settled", { "y.txt": "y\n" })
      if (merged) f.merge("backlog/settled")
      expect(await refused(f.dir, THIRD, (s) => takeFinding(s, "t-d/1-rv.1", { title: "Again", branch: "backlog/again" }))).toEqual(["refused:settled"])
      expect(await refused(f.dir, THIRD, (s) => drop(s, "t-d/1-rv.1", "No", "backlog/again"))).toEqual(["refused:settled"])
    })

  test("is dropped with its reason, by anyone, on a branch that will merge", async () => {
    const f = setup()
    const d = await ok(f.dir, OTHER, (s) => drop(s, "t-d/1-rv.3", "The limit is documented in the README"))
    expect(d.written!.branch).toBe("backlog/drop-t-d")
    expect(f.git("show", `backlog/drop-t-d:${RV}`)).toContain(`## Finding 3: Document the limit\nRecommendation: defer\nDropped by ${OTHER}: The limit is documented in the README\n`)
    expect(await refused(f.dir, THIRD, (s) => drop(s, "t-d/1-rv.3", "Again"))).toEqual(["refused:settled"])
    expect(await refused(f.dir, THIRD, (s) => drop(s, "t-d/1-rv.3", "two\nlines", "backlog/x"))).toEqual(["refused:invalid input"])
    f.merge("backlog/drop-t-d")
    expect(await deferred(f)).toEqual(["t-d/1-rv.1"])
  })

  test("is refused when it is not a deferred finding of a done item, or the branch cannot carry it", async () => {
    const f = setup()
    const before = f.git("for-each-ref")
    const take = (name: string, branch = "backlog/t") => (s: Parameters<typeof takeFinding>[0]) => takeFinding(s, name, { title: "T", branch })
    expect(await refused(f.dir, OTHER, take("t-d/oops"))).toEqual(["refused:invalid input"])
    expect(await refused(f.dir, OTHER, take("nope"))).toEqual(["refused:invalid input"])
    expect(await refused(f.dir, OTHER, take("t-nope/1-rv.1"))).toEqual(["refused:not found"])
    expect(await refused(f.dir, OTHER, take("t-b/1-rv.1"))).toEqual(["refused:wrong status"])
    expect(await refused(f.dir, OTHER, take("t-d/1-rv.9"))).toEqual(["refused:not found"])
    expect(await refused(f.dir, OTHER, take("t-d/1-rv.2"))).toEqual(["refused:not deferred"])
    expect(await refused(f.dir, OTHER, take("t-d/1-rv.4"))).toEqual(["refused:not deferred"])
    expect(await refused(f.dir, OTHER, take("t-d/1-rv.1", "master"))).toEqual(["refused:branch"])
    expect(await refused(f.dir, OTHER, (s) => takeFinding(s, "t-d/1-rv.1", { title: "T", branch: "backlog/t", mission: "t-nope" }))).toEqual(["refused:not found"])
    expect(await refused(f.dir, OTHER, (s) => takeFinding(s, "t-d/1-rv.1", { title: "two\nlines", branch: "backlog/t" }))).toEqual(["refused:invalid input"])
    expect(await refused(f.dir, OTHER, (s) => takeFinding(s, "t-d/1-rv.1", { title: "T", branch: "backlog/t", blockedBy: ["t-nope"] }))).toEqual(["refused:not found"])
    // A branch that left the base before the review landed does not have it.
    const first = f.git("rev-list", "--max-parents=0", "HEAD")
    f.git("branch", "backlog/early", first)
    commitOn(f, "backlog/early", { "x.txt": "x\n" })
    const wt = detached(f, "master")
    expect(await refused(wt, OTHER, (s) => takeFinding(s, "t-d/1-rv.1", { title: "T" }))).toEqual(["refused:branch"])
    const early = await refused(f.dir, OTHER, take("t-d/1-rv.1", "backlog/early"))
    expect(early).toEqual(["refused:branch"])
    expect(f.git("for-each-ref").split("\n").filter((l) => !l.includes("backlog/early")).join("\n")).toBe(before)
  })
})
