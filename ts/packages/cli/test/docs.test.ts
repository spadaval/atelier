// `atelier docs`, through the CLI: what it counts, which paths and links it
// lists, and that nothing it finds is a failure.
import { afterEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { LinkFixture } from "../../../examples/project-links/fixture.ts"
import { readDocumentText, verifiedAt } from "@atelier/core"
import type { ComponentSpec } from "../../core/src/define.ts"
import { Fixture, projectText } from "../../core/test/fixture.ts"
import type { DocsReport, DocumentReport } from "../src/docs.ts"
import { UsageError, run } from "../src/main.ts"

const disposed: { dispose(): void }[] = []
afterEach(() => {
  for (const f of disposed.splice(0)) f.dispose()
})

const API: ComponentSpec = { name: "api", dir: "api", watch: ["shared/**", "!api/fixtures/**"], docs: [{ kind: "design", path: "DESIGN.md" }] }

/** A base whose component `api` declares api/DESIGN.md, holding `design`. */
function base(design = "# Design\n", component: ComponentSpec = API) {
  const f = new Fixture()
  disposed.push(f)
  f.write("atelier.ts", projectText({ components: [component] })).write("api/DESIGN.md", design).write("api/main.ts", "0\n")
  f.commit("Declare api")
  return f
}

const docs = (f: Fixture, ...args: string[]) => Effect.runPromise(run(["docs", ...args, "--repo", f.dir], {}))
async function report(f: Fixture, ...args: string[]): Promise<DocsReport> {
  const r = await docs(f, "--json", ...args)
  expect(r.code).toBe(0)
  return JSON.parse(r.out)
}
const only = async (f: Fixture, ...args: string[]): Promise<DocumentReport> => {
  const { documents } = await report(f, ...args)
  expect(documents).toHaveLength(1)
  return documents[0]!
}
const subjects = (d: DocumentReport) => d.components[0]!.changes.map((c) => c.subject)

/** Commits everything, as of `at`. */
function commitAt(f: Fixture, at: string, message: string) {
  f.git("add", "-A")
  const p = Bun.spawnSync(["git", "commit", "-q", "-m", message], { cwd: f.dir, env: { ...process.env, GIT_COMMITTER_DATE: at }, stderr: "pipe" })
  if (!p.success) throw new Error(p.stderr.toString())
}

describe("what has changed since a document did", () => {
  test("is counted, with the newest three named", async () => {
    const f = base()
    expect(subjects(await only(f))).toEqual([])
    expect((await docs(f)).out).toContain("Nothing in api/ has changed since.")
    for (const n of [1, 2, 3, 4]) f.write("api/main.ts", `${n}\n`).commit(`Change ${n}`)
    expect(subjects(await only(f))).toEqual(["Change 4", "Change 3", "Change 2", "Change 1"])
    const { out, code } = await docs(f)
    expect(code).toBe(0)
    expect(out).toContain("api/DESIGN.md\n  Declared by api (design).")
    expect(out).toContain("4 changes to api/ since, the newest 3:")
    expect(out).toMatch(/ Change 2$/)
  })

  test("leaves out a change to the component's documents alone, one elsewhere and one the component excludes", async () => {
    const f = base("# Design\n", { ...API, review: { docs: ["README.md", "DESIGN.md"] } })
    f.write("api/README.md", "one\n").write("atelier.ts", projectText({ components: [{ ...API, review: { docs: ["README.md", "DESIGN.md"] } }] })).commit("Add a second document")
    f.write("api/README.md", "two\n").commit("Edit the other document")
    f.write("web/main.ts", "1\n").commit("Change web")
    f.write("api/fixtures/a", "1\n").commit("Change a fixture")
    const design = (await report(f)).documents.find((d) => d.path === "api/DESIGN.md")!
    expect(design.components).toMatchObject([{ as: ["design", "review.docs"], changes: [], watched: 0 }])
    f.write("api/main.ts", "1\n").write("api/README.md", "three\n").commit("Change both")
    expect(subjects((await report(f)).documents.find((d) => d.path === "api/DESIGN.md")!)).toEqual(["Change both"])
  })

  test("says apart what touched only paths the component watches", async () => {
    const f = base()
    f.write("shared/types.ts", "1\n").commit("Change a shared type")
    expect((await only(f)).components).toMatchObject([{ changes: [], watched: 1 }])
    expect((await docs(f)).out).toContain("Nothing in api/ has changed since. 1 change touched only paths api watches.")
  })

  test("counts a merge once, and not where it changed the document too", async () => {
    const f = base()
    f.git("checkout", "-q", "-b", "t-a")
    f.write("api/main.ts", "1\n").commit("First")
    f.write("api/main.ts", "2\n").commit("Second")
    f.git("checkout", "-q", "master")
    f.merge("t-a")
    expect(subjects(await only(f))).toEqual(["Merge t-a"])
    f.git("checkout", "-q", "-b", "t-b")
    f.write("api/DESIGN.md", "# New design\n").commit("Document it")
    f.write("api/main.ts", "3\n").commit("Then change it")
    expect(subjects(await only(f))).toEqual(["Then change it"])
    f.git("checkout", "-q", "master")
    f.merge("t-b")
    expect(subjects(await only(f))).toEqual([])
  })

  test("is cleared by a later verified_at, up to the day it names, and by no date that is wrong", async () => {
    const f = base().write("api/DESIGN.md", "# Edited\n")
    commitAt(f, "2026-01-02T12:00:00Z", "On the 2nd")
    commitAt(f.write("api/main.ts", "1\n"), "2026-01-04T12:00:00Z", "On the 4th")
    commitAt(f.write("api/main.ts", "2\n"), "2026-01-05T12:00:00Z", "On the 5th")
    // The stamp is not committed: once it is, its own commit is the document's last change.
    const stamped = (on: string) => f.write("api/DESIGN.md", `---\nverified_at: ${on}\n---\n# Design\n`)
    stamped("2026-01-06")
    expect(subjects(await only(f))).toEqual([])
    expect((await docs(f)).out).toContain("Verified on 2026-01-06, by its `verified_at`")
    stamped("2026-01-05")
    expect(subjects(await only(f))).toEqual(["On the 5th"])
    stamped("2026-01-01")
    expect(subjects(await only(f))).toEqual(["On the 5th", "On the 4th"])
    expect((await docs(f)).out).toContain("Its `verified_at`, 2026-01-01, is no later")
    for (const wrong of ["9999-01-01", "2026-02-30", "yesterday", "2026-1-9", "", "[1, 2"]) {
      stamped(wrong)
      expect(subjects(await only(f))).toEqual(["On the 5th", "On the 4th"])
      expect((await docs(f)).out).toMatch(/Note: its .* ignored\./)
    }
    f.git("checkout", "-q", "--", ".")
    stamped("2026-01-06").commit("Stamp it")
    expect(subjects(await only(f))).toEqual([])
  })

  test("a document no commit holds has nothing to count from", async () => {
    const f = base()
    f.write("atelier.ts", projectText({ components: [{ ...API, docs: [{ kind: "design", path: "NEW.md" }] }] })).write("api/NEW.md", "# New\n")
    expect(await only(f)).toMatchObject({ path: "api/NEW.md", changed: null, components: [{ changes: [] }] })
    expect((await docs(f)).out).toContain("No commit here has it yet")
  })
})

test("a branch sees the documents it declares itself", async () => {
  const f = new Fixture()
  disposed.push(f)
  expect((await docs(f)).out).toContain("declares a document, so there is nothing to report")
  f.git("checkout", "-q", "-b", "t-a")
  f.write("atelier.ts", projectText({ components: [API] })).write("api/DESIGN.md", "# Design\n").commit("Declare api")
  expect((await only(f)).path).toBe("api/DESIGN.md")
})

describe("a verified_at date", () => {
  const now = new Date("2026-12-31T12:00:00Z")
  const read = (text: string) => verifiedAt(readDocumentText(text).frontMatter, now)
  test("counts as written YYYY-MM-DD, today at the latest", () => {
    expect(read("---\nverified_at: 2026-12-31\n---\n")).toEqual({ on: "2026-12-31" })
    expect(read("---\r\ntitle: x\r\nverified_at: '2026-12-30' # by hand\r\n---\r\nBody\r\n")).toEqual({ on: "2026-12-30" })
    for (const [value, why] of [["2027-01-01", "in the future"], ["2026-02-30", "not a date"], ["2026-12-30T10:00:00Z", "not a date"], ["", "not a date"], ["{", "not valid YAML"]])
      expect(read(`---\nverified_at: ${value}\n---\n`)).toEqual({ ignored: expect.stringContaining(why!) })
  })
  test("is read from the front matter alone", () => {
    expect(read("# Title\n\nverified_at: 2026-12-30\n")).toBeUndefined()
    expect(read("---\ntitle: x\n---\nverified_at: 2026-12-30\n")).toBeUndefined()
  })
})

describe("paths that are gone", () => {
  const dead = async (f: Fixture) => (await only(f)).dead.map((d) => [d.path, d.lines, d.deleted?.subject ?? null] as const)

  test("are listed with their lines and the commit that deleted them", async () => {
    const f = base("---\ntitle: Design\n---\n# Design\n\nSee `api/old.ts`, `old.ts/`, `lib/gone/`\nand `api/old.ts:12`. [The guide](guide.md#top) and `api/never.ts`.\n")
    f.write("api/old.ts", "1\n").write("api/lib/gone/a.ts", "1\n").write("api/guide.md", "x\n").commit("Add")
    expect(await dead(f)).toEqual([["api/never.ts", [7], null]])
    f.remove("api/old.ts").remove("api/lib/gone").remove("api/guide.md").commit("Delete them")
    expect(await dead(f)).toEqual([
      ["api/old.ts", [6, 7], "Delete them"],
      ["old.ts/", [6], "Delete them"],
      ["lib/gone/", [6], "Delete them"],
      ["api/never.ts", [7], null],
      ["guide.md#top", [7], "Delete them"],
    ])
    expect((await docs(f)).out).toMatch(/lines 6, 7: api\/old\.ts \(deleted \d{4}-\d\d-\d\d, in [0-9a-f]{9}\)/)
  })

  test("are not an example, a shorthand, history, a build's output or two words with a slash", async () => {
    const f = base(
      [
        "# Design",
        "```sh\ncat api/old.ts\n```",
        "`src/main.ts` is short for a package's, `role/lead` and `3/4` are no paths, `api/<name>.ts` and `api/*.ts` are patterns.",
        "`api/dist/out.js` is built, `.atelier/work/` is made when it is needed, and `cat api/old.ts` is a command.",
        "[A site](https://example.invalid/api/old.ts), [here](#design), [outside](../../elsewhere.md) and `[no link](old.md)`.",
        "`a span that wraps\nto` a second line, then `api/main.ts`.",
        "## Removed in 2.0",
        "`api/old.ts` and [the guide](guide.md).",
        "### Why",
        "`api/old.ts`",
        "## Now",
        "`api/main.ts`",
      ].join("\n\n"),
    )
    f.write("api/old.ts", "1\n").write("api/src/other.ts", "1\n").write("api/pkg/src/main.ts", "1\n").write(".gitignore", "dist/\n").commit("Add")
    f.remove("api/old.ts").commit("Delete")
    expect(await dead(f)).toEqual([])
    f.write("api/DESIGN.md", "## Removed\n\n`api/old.ts`\n\n## Now\n\n`api/old.ts`\n")
    expect(await dead(f)).toEqual([["api/old.ts", [7], "Delete"]])
  })
})

describe("links to other repositories", () => {
  const LINKS = [
    "[Opens](atelier://kite/docs/Power%20plan.md#dusk) and [the mission](atelier://kite/@mission/kite-q123).",
    "[Gone](atelier://kite/docs/Gone.md), [no heading](atelier://kite/docs/Power%20plan.md#dawn).",
    "[Unbound](atelier://lake/docs/Power.md) and <atelier://kite/Lost.md>.",
    "`atelier://kite/span.md`",
    "```\n[x](atelier://kite/fence.md)\n```",
  ].join("\n\n")

  test("are read from the checkouts the reader grants, and an unbound key is not checked, never broken", async () => {
    const l = new LinkFixture()
    const f = base(LINKS)
    disposed.push(l)
    const { links } = await only(f, "--links", "--sources", l.sources)
    expect(links!.count).toBe(6)
    expect(links!.broken.map((b) => [b.address, b.line])).toEqual([["atelier://kite/docs/Gone.md", 3], ["atelier://kite/docs/Power%20plan.md#dawn", 3], ["atelier://kite/Lost.md", 5]])
    expect(links!.unchecked.map((b) => [b.address, b.line])).toEqual([["atelier://lake/docs/Power.md", 5]])
    const text = (await docs(f, "--links", "--sources", l.sources)).out
    expect(text).toContain("3 atelier:// links that lead nowhere:")
    expect(text).toContain("1 atelier:// link not checked:")
    // With no grant at all, or a file that cannot be read, nothing is broken.
    l.bind([])
    expect(await only(f, "--links", "--sources", l.sources)).toMatchObject({ links: { broken: [], unchecked: { length: 6 } } })
    expect(await only(f, "--links", "--sources", `${l.sources}.none`)).toMatchObject({ links: { broken: [], unchecked: { length: 6 } } })
  })

  test("are not mentioned without --links", async () => {
    const f = base(LINKS)
    expect(await only(f)).not.toHaveProperty("links")
    expect((await docs(f)).out).not.toContain("atelier://")
  })
})

test("only a wrong command or a project that cannot be read is an error", async () => {
  const f = base()
  for (const args of [["extra"], ["--at", "HEAD"], ["--links"], ["--sources", "x"]]) {
    const r = await Effect.runPromise(Effect.result(run(["docs", ...args, "--repo", f.dir], {})))
    expect(r._tag === "Failure" && r.failure).toBeInstanceOf(UsageError)
  }
  f.remove("api/DESIGN.md")
  const r = await docs(f)
  expect(r.code).toBe(1)
  expect(r.out).toContain("api/DESIGN.md, which is not a file in the tree")
  f.git("config", "--unset", "atelier.trust")
  expect((await Effect.runPromise(Effect.result(run(["docs", "--repo", f.dir], {}))))._tag).toBe("Failure")
})

test("it reads the whole checkout from a directory inside it", async () => {
  const f = base()
  f.write("api/main.ts", "1\n").commit("Change")
  const r = await Effect.runPromise(run(["docs", "--json", "--repo", `${f.dir}/api`], {}))
  expect((JSON.parse(r.out) as DocsReport).documents[0]).toMatchObject({ path: "api/DESIGN.md", components: [{ changes: [{ subject: "Change" }] }] })
})
