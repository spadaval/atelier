// The gardener's history and change analysis (atelier-kw1a), on a disposable
// repository whose answers are known. It holds a control where frequency
// alone would implicate the wrong file: CHANGELOG.md changes in the most
// items, but at less than the baseline share of repeated review, while
// lib/hot.rs changes less often and nearly always needed another round.
import { afterAll, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { Git, type Patterns, file, mergedBranch, openRepository, patterns } from "../src/index.ts"
import { Fixture } from "./fixture.ts"
import { commitOn, ok } from "./harness.ts"

const fixtures: Fixture[] = []
afterAll(() => {
  for (const f of fixtures.splice(0)) f.dispose()
})

type V = "approve" | "changes"

/** The item's approved record, its reviews by round, and a line in each file. */
function finish(f: Fixture, id: string, files: readonly string[], verdicts: readonly V[]) {
  f.item(id, { status: "approved", implementers: ["impl"] })
  verdicts.forEach((v, i) => f.review(id, `${i + 1}-r${i}`, { round: i + 1, reviewer: "rev", verdict: v }))
  for (const p of files) f.write(p, `${id}\n`)
}

let hour = 0
/** Each later commit an hour on, so which merge is nearest in time is known. */
function tick() {
  hour += 1
  process.env.GIT_AUTHOR_DATE = process.env.GIT_COMMITTER_DATE = `2026-12-01T${String(hour).padStart(2, "0")}:00:00Z`
}

/** Delivers `id` on its own branch and merges it as the forge does; returns the merge. */
function deliver(f: Fixture, id: string, files: readonly string[], verdicts: readonly V[]): string {
  tick()
  f.onBranch(id, (x) => finish(x, id, files, verdicts))
  return f.merge(id)
}

const merges: Record<string, string> = {}
let afterA = ""

function build(): Fixture {
  const f = new Fixture()
  fixtures.push(f)
  f.write("app/atelier-component.toml", 'schema_version = 3\nname = "app"\n')
  f.write("lib/atelier-component.toml", 'schema_version = 3\nname = "lib"\n')
  f.write("CHANGELOG.md", "# Changes\n").write("lib/hot.rs", "0\n")
  f.item("t-open", { body: "## Goal\n\nMake `lib/hot.rs` easier to change.\n" })
  // Names only a longer path: it bears on no path row.
  f.item("t-other", { body: "## Goal\n\nRewrite lib/hot.rs.bak and data-lib/hot.rs.\n" })
  f.commit("Set up")

  // t-b's branch starts before t-a lands and later merges the base in, so
  // its branch holds t-a's changes; only its own count for it.
  f.onBranch("t-b", (x) => x.write("lib/b.rs", "b\n"))
  merges["t-a"] = deliver(f, "t-a", ["CHANGELOG.md", "lib/hot.rs"], ["changes", "changes", "approve"])
  afterA = merges["t-a"]
  f.git("checkout", "-q", "t-b")
  f.git("merge", "-q", "--no-ff", "-m", "Merge master into t-b", "master")
  finish(f, "t-b", ["lib/hot.rs"], ["changes", "approve"])
  f.commit("Finish t-b")
  f.git("checkout", "-q", "master")
  merges["t-b"] = f.merge("t-b")

  merges["t-c"] = deliver(f, "t-c", ["CHANGELOG.md", "app/x.ts"], ["approve"])
  merges["t-d"] = deliver(f, "t-d", ["CHANGELOG.md", "lib/hot.rs", "app/y.ts"], ["approve"])
  merges["t-e"] = deliver(f, "t-e", ["CHANGELOG.md", "app/z.ts"], ["approve"])
  merges["t-f"] = deliver(f, "t-f", ["CHANGELOG.md"], ["approve"])
  // Done with no review recorded: its rounds are unknown, so it is in no share.
  merges["t-i"] = deliver(f, "t-i", ["docs/i.md"], [])

  // Closed with a result on the base: done, with no merge to attribute.
  f.item("t-g", { status: "done", body: "## Goal\n\nDo it.\n\n## Report\n\nNot needed.\n" })
  f.write("CHANGELOG.md", "closed t-g\n")
  f.commit("Close t-g")

  // Its branch merged twice: which changes are its is not established.
  f.onBranch("t-h", (x) => {
    x.item("t-h", { status: "in_review" })
    x.write("lib/hot.rs", "h1\n")
  })
  f.merge("t-h")
  f.git("checkout", "-q", "t-h")
  finish(f, "t-h", ["lib/hot.rs"], ["approve"])
  f.commit("Finish t-h")
  f.git("checkout", "-q", "master")
  f.merge("t-h")

  // A dropped item's merge and a backlog branch's merge count for no item.
  f.onBranch("t-drop", (x) => {
    x.item("t-drop", { status: "dropped" })
    x.write("CHANGELOG.md", "dropped\n")
  })
  f.merge("t-drop")
  f.onBranch("backlog/notes", (x) => x.write("CHANGELOG.md", "notes\n").write("lib/hot.rs", "notes\n"))
  f.merge("backlog/notes")

  // t-j reaches the base only inside t-k's merge: neither is attributed.
  tick()
  f.onBranch("t-j", (x) => finish(x, "t-j", ["lib/j.rs"], ["approve"]))
  f.git("checkout", "-q", "-b", "t-k", "master")
  f.git("merge", "-q", "--no-ff", "-m", "Merge t-j", "t-j")
  finish(f, "t-k", ["app/k.ts"], ["approve"])
  f.commit("Finish t-k")
  f.git("checkout", "-q", "master")
  f.merge("t-k")
  delete process.env.GIT_AUTHOR_DATE
  delete process.env.GIT_COMMITTER_DATE

  // A component described only at the tip still owns the paths older merges changed.
  f.write("docs/atelier-component.toml", 'schema_version = 3\nname = "docs"\n')
  f.commit("Describe docs")
  return f
}

async function read(dir: string, at?: string, top?: number): Promise<Patterns> {
  return Effect.runPromise(
    Effect.gen(function* () {
      const view = yield* openRepository(dir, at === undefined ? {} : { at })
      return yield* patterns(new Git(view.root), view, top === undefined ? {} : { top })
    }),
  )
}

describe("patterns in delivered work", () => {
  const f = build()

  test("attributes changes only to the one merge of an item's own branch, records left out", async () => {
    const p = await read(f.dir)
    expect(p.schema).toBe("atelier.patterns")
    expect(p.base.tip).toBe(f.git("rev-parse", "master"))
    expect(p.rerun).toBe(`atelier-next patterns --at ${p.base.tip}`)
    expect(p.done).toBe(11)
    expect(p.delivered.map((d) => d.id).sort()).toEqual(["t-a", "t-b", "t-c", "t-d", "t-e", "t-f", "t-i"])
    expect(p.unattributed.map((u) => [u.id, u.reason])).toEqual([
      ["t-g", "no merge of its branch on the base's first-parent history"],
      ["t-h", "2 merges of its branch on the base's first-parent history"],
      ["t-j", "no merge of its own branch: t-k's merge made it done"],
      ["t-k", "its merge also made t-j done, so its changes are not its alone"],
    ])
    expect(p.unattributed[1]!.merges.length).toBe(2)

    const by = Object.fromEntries(p.delivered.map((d) => [d.id, d]))
    // t-b merged the base in after t-a landed; t-a's CHANGELOG.md is not t-b's.
    expect(by["t-b"]!.paths).toEqual(["lib/b.rs", "lib/hot.rs"])
    expect(by["t-b"]!.merge).toBe(merges["t-b"]!)
    expect(by["t-b"]!.parent).toBe(f.git("rev-parse", `${merges["t-b"]}^1`))
    expect(by["t-a"]!.rounds).toBe(3)
    expect(by["t-a"]!.reviews).toEqual(["1-r0: changes", "2-r1: changes", "3-r2: approve"])
    expect(by["t-i"]!.rounds).toBeNull()
    expect(by["t-d"]!.components).toEqual(["(no component)", "app", "lib"])
    expect(by["t-i"]!.components).toEqual(["docs"])
    for (const d of p.delivered) expect(d.paths.filter((x) => x.startsWith(".atelier/"))).toEqual([])
    expect(p.baseline).toEqual({ known: 6, repeated: 2 })
  })

  test("the most frequent path is not flagged when its share of repeated review is at or below the baseline", async () => {
    const p = await read(f.dir)
    const row = (key: string) => p.paths.find((r) => r.key === key)!
    expect(p.paths.slice(0, 3).map((r) => r.key)).toEqual(["CHANGELOG.md", "lib/hot.rs", "lib/b.rs"])

    const changelog = row("CHANGELOG.md")
    expect(changelog.items.length).toBe(5)
    expect([changelog.known, changelog.repeated, changelog.aboveBaseline]).toEqual([5, 1, false])
    // t-c merged nearer t-a in time, but t-d shares two of its paths.
    expect([changelog.inspect?.id, changelog.compare?.id, changelog.compare?.shared]).toEqual(["t-a", "t-d", 2])

    const hot = row("lib/hot.rs")
    expect(hot.items.slice().sort()).toEqual(["t-a", "t-b", "t-d"])
    expect([hot.known, hot.repeated, hot.aboveBaseline]).toEqual([3, 2, true])
    expect(hot.inspect).toEqual({ id: "t-a", rounds: 3, merge: merges["t-a"]!, parent: f.git("rev-parse", `${merges["t-a"]}^1`), shared: 2 })
    // The one-round item sharing the most changed paths with t-a.
    expect([hot.compare?.id, hot.compare?.shared, hot.compare?.merge]).toEqual(["t-d", 2, merges["t-d"]])
    expect(hot.bearsOn.map((b) => b.id)).toEqual(["t-open"])
    expect(hot.evidence).toContain("Inspect t-a (3 rounds")
    expect(hot.evidence).toContain("compare t-d (1 round")
    expect(hot.evidence).toContain(`Re-run: \`${p.rerun}\``)

    // One known item is too few to stand above the baseline.
    expect(row("lib/b.rs").aboveBaseline).toBe(false)
    expect(row("docs/i.md").known).toBe(0)
  })

  test("components are read from the descriptors at the base tip", async () => {
    const p = await read(f.dir)
    const row = (key: string) => p.components.find((r) => r.key === key)!
    expect(p.components.map((r) => [r.key, r.items.length])).toEqual([["(no component)", 5], ["lib", 3], ["app", 3], ["docs", 1]])
    expect([row("lib").items.length, row("lib").repeated, row("lib").aboveBaseline]).toEqual([3, 2, true])
    expect([row("app").items.length, row("app").repeated, row("app").aboveBaseline, row("app").inspect, row("app").compare]).toEqual([3, 0, false, null, null])
    expect(row("app").evidence).toContain("None needed more than one round")
    expect(row("lib").bearsOn.map((b) => b.id)).toEqual(["t-open", "t-other"])
    expect(row("(no component)").bearsOn).toEqual([])
  })

  test("reading at an earlier revision sees only what had merged by then, and --top limits the paths", async () => {
    const p = await read(f.dir, afterA, 1)
    expect(p.base.tip).toBe(afterA)
    expect(p.rerun).toBe(`atelier-next patterns --at ${afterA} --top 1`)
    expect(p.delivered.map((d) => d.id)).toEqual(["t-a"])
    expect(p.paths.length).toBe(1)
    expect(p.baseline).toEqual({ known: 1, repeated: 1 })
  })

  test("a merge subject names its branch only in the shapes merges are written in", () => {
    expect(mergedBranch("Merge t-a")).toBe("t-a")
    expect(mergedBranch("Merge atelier-svrd: Deliver planning: and more")).toBe("atelier-svrd")
    expect(mergedBranch("Merge branch 'atelier-x1'")).toBe("atelier-x1")
    expect(mergedBranch("Merge pull request #12 from someone/atelier-x2")).toBe("atelier-x2")
    expect(mergedBranch("Squash merge bug/atelier-to59 into master")).toBeUndefined()
    expect(mergedBranch("Merge master into t-b")).toBeUndefined()
    expect(mergedBranch("Merged t-a")).toBeUndefined()
  })

  test("a finding becomes an ordinary item with its evidence, which the next run names as bearing on the path", async () => {
    const g = build()
    const before = await read(g.dir)
    const hot = before.paths.find((r) => r.key === "lib/hot.rs")!
    expect(hot.bearsOn.map((b) => b.id)).toEqual(["t-open"])
    const filed = await ok(g.dir, "gardener", (s) => file(s, { title: "Make lib/hot.rs cheaper to review", branch: "backlog/garden" }))
    const path = `.atelier/items/${filed.id}/item.md`
    const text = g.git("show", `backlog/garden:${path}`)
    commitOn(g, "backlog/garden", { [path]: text.replace("## Goal\n", `## Goal\n\n${hot.evidence}\n`) }, "Add the evidence")
    g.merge("backlog/garden")
    const after = await read(g.dir)
    expect(after.paths.find((r) => r.key === "lib/hot.rs")!.bearsOn.map((b) => b.id)).toEqual([filed.id, "t-open"].sort())
    // The follow-up is an open item like any other; the analysis of delivered work is unchanged.
    expect(after.delivered.map((d) => d.id)).toEqual(before.delivered.map((d) => d.id))
    expect(after.unattributed.length).toBe(before.unattributed.length)
  })
})
