// `atelier docs`, through the CLI: what it counts, which paths and links it
// lists, and that nothing it finds is a failure.
import { afterEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { LinkFixture } from "../../../examples/project-links/fixture.ts"
import { readDocumentText, verifiedAt } from "@atelier/core"
import type { ComponentSpec } from "../../core/src/define.ts"
import { Fixture, itemText, projectText } from "../../core/test/fixture.ts"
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
    for (const wrong of ["9999-01-01", "2026-02-30", "yesterday", "2026-1-9", "", "[1, 2", "[2026-01-06]", "{toString: x}"]) {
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
  const read = async (text: string) => verifiedAt((await readDocumentText(text)).frontMatter, now)
  test("counts as written YYYY-MM-DD, today at the latest", async () => {
    expect(await read("---\nverified_at: 2026-12-31\n---\n")).toEqual({ on: "2026-12-31" })
    expect(await read("---\r\ntitle: x\r\nverified_at: '2026-12-30' # by hand\r\n---\r\nBody\r\n")).toEqual({ on: "2026-12-30" })
    for (const [value, why] of [["2027-01-01", "in the future"], ["2026-02-30", "not a date"], ["2026-12-30T10:00:00Z", "not a date"], ["", "not a date"], ["{", "not valid YAML"]])
      expect(await read(`---\nverified_at: ${value}\n---\n`)).toEqual({ ignored: expect.stringContaining(why!) })
  })
  test("is a string: a list, a map or any other value is ignored with the reason, and never throws", async () => {
    for (const value of ["[2026-01-03]", "{toString: x}", "{2026-01-03: x}", "&a [*a]", "20260103", "true", "~"])
      expect(await read(`---\nverified_at: ${value}\n---\n`)).toEqual({ ignored: expect.stringContaining("not a date written YYYY-MM-DD") })
  })
  test("is read from the front matter alone", async () => {
    expect(await read("# Title\n\nverified_at: 2026-12-30\n")).toBeUndefined()
    expect(await read("---\ntitle: x\n---\nverified_at: 2026-12-30\n")).toBeUndefined()
    expect(await read("---\n---\nverified_at: 2026-12-30\n\n---\n")).toBeUndefined()
  })
})

describe("front matter", () => {
  const now = new Date("2026-12-31T12:00:00Z")
  const read = async (text: string) => {
    const { headings, frontMatter } = await readDocumentText(text)
    return { headings: headings.map((h) => `${h.line}: ${h.text}`), verified: verifiedAt(frontMatter, now) }
  }
  const DAY = "verified_at: 2026-12-30"
  const FORMS: [string, string][] = [
    ["a plain key", `title: x\n${DAY}`],
    ["a quoted key with a space", `"my title": x\n${DAY}`],
    ["a plain key with a space", `my title: x\n${DAY}`],
    ["a key that starts with a dot", `.title: x\n${DAY}`],
    ["a key that starts with a dash", `-title: x\n${DAY}`],
    ["an indented mapping", `  title: x\n  ${DAY}`],
    ["a flow mapping", `{title: x, ${DAY}}`],
    ["a blank first line", `\ntitle: x\n${DAY}`],
    ["leading comments", `# One\n# Two\ntitle: x\n${DAY}`],
    ["a block that holds a heading", `title: |\n  # Hidden\n${DAY}`],
  ]
  test.each(FORMS)("is a YAML mapping: %s", async (_, yaml) => {
    const body = yaml.split("\n").length + 3
    for (const end of ["---", "..."]) {
      const text = `---\n${yaml}\n${end}\n# Body\n`
      for (const as of [text, text.replaceAll("\n", "\r\n"), `\uFEFF${text}`]) expect(await read(as)).toEqual({ headings: [`${body}: Body`], verified: { on: "2026-12-30" } })
    }
  })

  test("is nothing else between two `---` lines, which are then thematic breaks", async () => {
    for (const [text, headings] of [
      ["---\n# Decisions\n---\n# Body\n", ["2: Decisions", "4: Body"]],
      ["---\n# Decisions\n\nProse.\n\n---\n# Body\n", ["2: Decisions", "7: Body"]],
      ["---\n- # Decisions\n\n---\n# Body\n", ["2: Decisions", "5: Body"]],
      ["---\n---\n# Body\n", ["3: Body"]],
      ["---\n# Decisions\n\n[a: b\n\n---\n# Body\n", ["2: Decisions", "7: Body"]],
      ["---\ntitle: x\n\n# Body\n", ["4: Body"]],
    ] as const)
      expect(await read(text)).toEqual({ headings: [...headings], verified: undefined })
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

  test("are found where a merge's own resolution deleted them, and name the merge that landed a deletion", async () => {
    const f = base("# Design\n\n`legacy/`, [a](../legacy/a.ts) and `api/old.ts`.\n")
    f.write("legacy/a.ts", "1\n").write("api/old.ts", "1\n").commit("Add")
    f.git("checkout", "-q", "-b", "t-a")
    f.write("web/a.ts", "1\n").remove("api/old.ts").commit("Work")
    f.git("checkout", "-q", "master")
    f.write("web/b.ts", "1\n").commit("Other work")
    f.git("merge", "-q", "--no-ff", "--no-commit", "t-a")
    f.git("rm", "-rq", "legacy")
    f.git("commit", "-q", "-m", "Merge t-a without legacy")
    expect(await dead(f)).toEqual([["legacy/", [3], "Merge t-a without legacy"], ["api/old.ts", [3], "Merge t-a without legacy"], ["../legacy/a.ts", [3], "Merge t-a without legacy"]])
  })

  test("are found where only a merged branch ever held them", async () => {
    const f = base("# Design\n\n`tmp/`\n")
    f.git("checkout", "-q", "-b", "t-a")
    f.write("tmp/a.ts", "1\n").commit("Add tmp")
    f.remove("tmp").write("web/a.ts", "1\n").commit("Drop tmp")
    f.git("checkout", "-q", "master")
    f.merge("t-a")
    expect(await dead(f)).toEqual([["tmp/", [3], "Drop tmp"]])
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

describe("what a document names is read as CommonMark", () => {
  const read = async (text: string) => {
    const { spans, links } = await readDocumentText(text)
    const texts = (all: typeof spans) => all.map((m) => `${m.line}${m.history ? " (history)" : ""}: ${m.text}`)
    return { spans: texts(spans), links: texts(links) }
  }

  test("a destination in angle brackets keeps its spaces and parentheses", async () => {
    const f = base("# Design\n\n[x](<deleted(v1).md>), [y](<guide(v2).md>) and [a] and [b].\n\n[a]: <Current guide.md>\n[b]: <Old guide.md>\n")
    f.write("api/deleted(v1).md", "x\n").write("api/guide(v2).md", "x\n").write("api/Current guide.md", "x\n").write("api/Old guide.md", "x\n").commit("Add")
    f.remove("api/deleted(v1).md").remove("api/Old guide.md").commit("Delete")
    expect((await only(f)).dead.map((d) => [d.path, d.lines, d.deleted?.subject])).toEqual([["deleted(v1).md", [3], "Delete"], ["Old guide.md", [6], "Delete"]])
  })

  test("each destination counts once, where it is written, with its character references read", async () => {
    expect((await read("[Plan](<atelier://kite/docs/Gone.md>)\n\n[plan]: <atelier://kite/docs/Gone.md>\n")).links).toEqual(["1: atelier://kite/docs/Gone.md", "3: atelier://kite/docs/Gone.md"])
    expect((await read("A [link\nthat wraps](a.md 'Title'), ![an image](b.png)\nand <atelier://kite/c.md>, [Live](atelier://kite/D.md#d&#117;sk).\n")).links).toEqual(["2: a.md", "2: b.png", "3: atelier://kite/c.md", "3: atelier://kite/D.md#dusk"])
  })

  test("a footnote is prose, whose own spans and links still count", async () => {
    expect(await read("A[^1] b[^2] c[^3].\n\n[^1]: See the design doc.\n[^2]: See\n\n> [^4]: See\n")).toEqual({ spans: [], links: [] })
    expect(await read("[^1]: `api/old.ts`\n\n[^2]: [Old](old.md)\n")).toEqual({ spans: ["1: api/old.ts"], links: ["3: old.md"] })
    // The same characters inside a destination are a file's name, and stay.
    expect(await read("[live](<api/[^1]:guide.md>)\n\n[gone](api/[^2]:old.md)\n")).toEqual({ spans: [], links: ["1: api/[^1]:guide.md", "3: api/[^2]:old.md"] })
  })

  test("a heading marks history however it is written, down to the next as high in the same quote or list", async () => {
    for (const heading of ["History\n-------", "##\tRemoved", "## Removed ##", "- one\n\n## [Removed](#x)"])
      expect((await read(`${heading}\n\n\`a/b\`\n\n### Why\n\n\`a/c\`\n\nNow\n---\n\n\`a/d\`\n`)).spans.map((s) => s.replace(/^\d+/, ""))).toEqual([" (history): a/b", " (history): a/c", ": a/d"])
    expect((await read("> # Removed\n>\n> `a/b`\n\n`a/c`\n\n## The `removed` flag\n\n`a/d`\n")).spans).toEqual(["3 (history): a/b", "5: a/c", "7: removed", "9: a/d"])
  })

  test("empty front matter ends at its own closing line, and line numbers are the file's", async () => {
    expect(await read("---\n---\n# Title\n\nSee `api/old.ts` and [gone](gone.md).\n\n---\n\nAfter.\n")).toEqual({ spans: ["5: api/old.ts"], links: ["5: gone.md"] })
    expect(await read("\uFEFF---\r\na: '`x/y`'\r\n---\r\n`api/old.ts`\r\n")).toEqual({ spans: ["4: api/old.ts"], links: [] })
  })
})

describe("links to other repositories", () => {
  const LINKS = [
    "[Opens](atelier://kite/docs/Power%20plan.md#dusk) and [the mission](atelier://kite/@mission/kite-q123).",
    "[Gone](atelier://kite/docs/Gone.md), [no heading](atelier://kite/docs/Power%20plan.md#dawn), [a reference](atelier://kite/docs/Power%20plan.md#d&#117;sk).",
    "[Unbound](atelier://lake/docs/Power.md) and <atelier://kite/Lost.md>.",
    "`atelier://kite/span.md`",
    "```\n[x](atelier://kite/fence.md)\n```",
  ].join("\n\n")

  test("are read from the checkouts the reader grants, and an unbound key is not checked, never broken", async () => {
    const l = new LinkFixture()
    const f = base(LINKS)
    disposed.push(l)
    const { links } = await only(f, "--links", "--sources", l.sources)
    expect(links!.count).toBe(7)
    expect(links!.broken.map((b) => [b.address, b.line])).toEqual([["atelier://kite/docs/Gone.md", 3], ["atelier://kite/docs/Power%20plan.md#dawn", 3], ["atelier://kite/Lost.md", 5]])
    expect(links!.unchecked.map((b) => [b.address, b.line])).toEqual([["atelier://lake/docs/Power.md", 5]])
    const text = (await docs(f, "--links", "--sources", l.sources)).out
    expect(text).toContain("3 atelier:// links that lead nowhere:")
    expect(text).toContain("1 atelier:// link not checked:")
    // With no grant at all, or a file that cannot be read, nothing is broken.
    l.bind([])
    expect(await only(f, "--links", "--sources", l.sources)).toMatchObject({ links: { broken: [], unchecked: { length: 7 } } })
    expect(await only(f, "--links", "--sources", `${l.sources}.none`)).toMatchObject({ links: { broken: [], unchecked: { length: 7 } } })
  })

  test("are not mentioned without --links", async () => {
    const f = base(LINKS)
    expect(await only(f)).not.toHaveProperty("links")
    expect((await docs(f)).out).not.toContain("atelier://")
  })
})

describe("merged items with no word on usability", () => {
  const WEB: ComponentSpec = { name: "web", dir: "web", watch: ["theme/**"], userFacing: { run: "the usability check" } }
  const QUIET = "The page is done."

  /** A base that declares `components` and holds one open item, so that it has records. */
  function shop(...components: ComponentSpec[]) {
    const f = new Fixture({ components: components.length ? components : [WEB] })
    disposed.push(f)
    f.write("web/page", "0\n").write("web/DESIGN.md", "# Design\n").item("t-open").commit("Set up the shop")
    return f
  }
  const body = (report: string) => `## Goal\n\nCheck usability.\n\n## Ready for review\n\n- [x] It works.\n\n## Report\n\n${report}\n\n## Notes\n\nusability\n`
  /** Merges item `id`, whose branch writes `files` and `report`, by its own merge. */
  function land(f: Fixture, id: string, report: string, files: Record<string, string> = { "web/page": `${id}\n` }) {
    f.item(id).commit(`File ${id}`)
    f.onBranch(id, (g) => {
      for (const [p, t] of Object.entries(files)) g.write(p, t)
      g.item(id, { status: "approved", title: `Change ${id}`, body: body(report) })
    })
    return f.merge(id)
  }
  const queue = async (f: Fixture) => (await report(f)).usability
  const listed = async (f: Fixture) => (await queue(f))?.items.map((i) => i.id)

  test("are listed by ID, newest first, and not one whose Report describes a run or says it does not apply", async () => {
    const f = shop()
    land(f, "t-ran", "Usability: two testers found the basket.")
    land(f, "t-na", "`usability: not applicable`, a refactor.")
    const merge = land(f, "t-one", QUIET)
    land(f, "t-api", QUIET, { "api/main": "1\n" })
    expect(await queue(f)).toMatchObject({ components: ["web"], unread: [], items: [{ id: "t-one", title: "Change t-one", merged: { commit: merge, subject: "Merge t-one" }, components: ["web"] }] })
    const one = await docs(f)
    expect(one.code).toBe(0)
    expect(one.out).toMatch(/^No component in this checkout's atelier\.ts declares a document\.\n\n1 merged item changed a user-facing component and has no word on usability in its Report:\n {2}\d{4}-\d\d-\d\d [0-9a-f]{9} t-one: Change t-one \(web\)\nSample them/)
    for (const id of ["t-two", "t-three", "t-four"]) land(f, id, QUIET)
    expect(await listed(f)).toEqual(["t-four", "t-three", "t-two", "t-one"])
    const { out } = await docs(f)
    expect(out).toContain("4 merged items changed a user-facing component and have no word on usability in their Report, the newest 3:")
    expect(out).toContain("t-two: Change t-two")
    expect(out).not.toContain("t-one")
  })

  test("follow the documents, and an empty queue says so", async () => {
    const f = shop({ ...WEB, docs: [{ kind: "design", path: "DESIGN.md" }] })
    expect((await docs(f)).out).toEndWith("\n\nNo merged item that changed web, user-facing in this checkout's atelier.ts, lacks the word `usability` in its Report.")
    land(f, "t-a", QUIET)
    const { out } = await docs(f)
    expect(out.indexOf("web/DESIGN.md")).toBeLessThan(out.indexOf("1 merged item changed"))
  })

  test("are judged by today's declaration: one merged before the component was marked counts, and one from before it moved does not", async () => {
    const f = shop({ name: "web", dir: "web" })
    land(f, "t-a", QUIET)
    expect(await queue(f)).toBeNull()
    expect((await docs(f)).out).toBe("No component in this checkout's atelier.ts declares a document, so there is nothing to report.")
    f.write("atelier.ts", projectText({ components: [WEB] })).commit("Mark web")
    land(f, "t-b", QUIET, { "theme/colours": "red\n" })
    expect(await listed(f)).toEqual(["t-b", "t-a"])
    f.git("mv", "web", "site")
    f.write("atelier.ts", projectText({ components: [{ ...WEB, dir: "site" }] })).commit("Move web")
    expect(await listed(f)).toEqual(["t-b"])
  })

  test("are those a merge landed: not one closed by hand, and one carried by another's merge", async () => {
    const f = shop()
    f.item("t-shut").commit("File t-shut")
    f.write("web/page", "by hand\n").item("t-shut", { status: "done", body: body(QUIET) }).commit("Close t-shut")
    f.item("t-under").commit("File t-under")
    land(f, "t-over", QUIET, { "web/page": "both\n", ".atelier/items/t-under/item.md": itemText("t-under", { status: "approved", body: body(QUIET) }) })
    expect((await listed(f))!.sort()).toEqual(["t-over", "t-under"])
  })

  test("are not read from a merge of the base into a branch, nor is the branch's own item", async () => {
    const f = shop()
    f.onBranch("t-mine", (g) => g.write("web/other", "1\n").item("t-mine", { status: "building" }))
    land(f, "t-a", QUIET, { "api/main": "1\n" })
    land(f, "t-b", QUIET)
    f.git("checkout", "-q", "t-mine")
    f.git("merge", "-q", "--no-ff", "-m", "Merge master", "master")
    expect(await listed(f)).toEqual([])
    f.git("checkout", "-q", "master")
    expect(await listed(f)).toEqual(["t-b"])
  })

  test("say how many records do not read, and need no record at all", async () => {
    const f = shop()
    f.write(".atelier/items/t-bad/item.md", "not a record\n").commit("Break one")
    expect((await queue(f))!.unread).toEqual([".atelier/items/t-bad/item.md"])
    expect((await docs(f)).out).toContain("1 item record could not be read and may belong here: `atelier check` names it.")
    const bare = new Fixture({ components: [WEB] })
    disposed.push(bare)
    bare.write("web/page", "1\n").commit("A page")
    expect(await docs(bare)).toEqual({ code: 0, out: "No component in this checkout's atelier.ts declares a document, so there is nothing to report." })
    expect(await queue(bare)).toBeNull()
  })
})

test("only a wrong command or a project that cannot be read is an error", async () => {
  const f = base()
  for (const args of [["extra"], ["--at", "HEAD"], ["--links"], ["--sources", "x"]]) {
    const r = await Effect.runPromise(Effect.result(run(["docs", ...args, "--repo", f.dir], {})))
    expect(r._tag === "Failure" && r.failure).toBeInstanceOf(UsageError)
  }
  f.remove("api/DESIGN.md")
  expect(await docs(f)).toEqual({ code: 0, out: "api/DESIGN.md, which api declares, is not a file in the checkout: `atelier check` refuses that." })
  expect(await report(f)).toMatchObject({ documents: [], missing: [{ path: "api/DESIGN.md", components: ["api"] }] })
  // Below a file there is no document either, whether it never was there or a file took its directory's place.
  const missing = (path: string) => ({ code: 0, out: `${path}, which api declares, is not a file in the checkout: \`atelier check\` refuses that.` })
  f.write("atelier.ts", projectText({ components: [{ name: "api", dir: "api", docs: [{ kind: "design", path: "main.ts/child.md" }] }] }))
  expect(await docs(f)).toEqual(missing("api/main.ts/child.md"))
  f.write("api/sub/D.md", "# D\n").write("api/LINKS.md", "[x](sub/D.md)\n").write("atelier.ts", projectText({ components: [{ name: "api", dir: "api", review: { docs: ["sub/D.md", "LINKS.md"] } }] })).commit("Add a directory")
  f.remove("api/sub/D.md").remove("api/sub").write("api/sub", "a file\n")
  expect((await docs(f)).code).toBe(0)
  expect(await report(f)).toMatchObject({ missing: [{ path: "api/sub/D.md" }] })
  const check = await Effect.runPromise(run(["check", "--repo", f.dir], {}))
  expect(check.out).toContain("api/LINKS.md:1: it links to `sub/D.md`, and api/sub/D.md is no file or directory")
  f.write("atelier.ts", projectText({ components: [{ ...API, dir: "gone" }] }))
  const r = await docs(f)
  expect(r.code).toBe(1)
  expect(r.out).toContain("the tree has no directory gone/")
  f.git("config", "--unset", "atelier.trust")
  expect((await Effect.runPromise(Effect.result(run(["docs", "--repo", f.dir], {}))))._tag).toBe("Failure")
})

test("it reads the whole checkout from a directory inside it", async () => {
  const f = base()
  f.write("api/main.ts", "1\n").commit("Change")
  const r = await Effect.runPromise(run(["docs", "--json", "--repo", `${f.dir}/api`], {}))
  expect((JSON.parse(r.out) as DocsReport).documents[0]).toMatchObject({ path: "api/DESIGN.md", components: [{ changes: [{ subject: "Change" }] }] })
})
