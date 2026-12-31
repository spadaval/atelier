// Component-scoped merge checks through `merge`, in disposable repositories.
// The root checks and the components that judge a merge are the base tip's, as
// core resolves the base; what the merged tree declares is validated on every
// merge and runs only for a component the branch adds, moves or renames. Every
// refusal leaves the base where it was.
import { afterEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { mkdirSync, symlinkSync } from "node:fs"
import { join } from "node:path"
import { LOAD_SECONDS, claim, itemPath, openReview, submit, verdict } from "@atelier/core"
import { type Merged, merge } from "../src/index.ts"
import { Fixture, itemText, projectText } from "../../core/test/fixture.ts"
import type { ComponentSpec, ProjectDefinition } from "../../core/src/define.ts"
import { commitOn, detached, ok, withBody, writeFile, work } from "../../core/test/harness.ts"

const fixtures: Fixture[] = []
afterEach(() => {
  for (const f of fixtures.splice(0)) f.dispose()
})

const IMPL = "impl-thread"
const REVIEWER = "reviewer-thread"
const LEAD = "lead-thread"
const summary = "## Summary\n\nI read the change and ran its tests.\n"
const body = "## Goal\n\nDo it.\n\n## Ready for review\n\n- [x] It works.\n\n## Scope\n\nThis.\n\n## Report\n\nIt works.\n"

const ROOT = { name: "root", run: "true" }
const API = { name: "api", dir: "api", setup: ["touch .setup-ran"], checks: [{ name: "tests", run: "test -f .setup-ran" }] }
const UI = { name: "ui", dir: "ui", checks: [{ name: "tests", run: "test -f ui.txt" }] }
const DOCS = { name: "docs", dir: "docs", checks: [{ name: "prose", run: "false", paths: ["docs/**/*.md"] }] }
type Parts = { readonly api?: ComponentSpec | null; readonly ui?: ComponentSpec | null; readonly docs?: ComponentSpec | null; readonly more?: readonly ComponentSpec[] }
const parts = ({ api = API, ui = UI, docs = DOCS, more = [] }: Parts = {}): ComponentSpec[] => [api, ui, docs, ...more].filter((c) => c !== null)
/** The `atelier.ts` with the root check `root` and those components. */
const declared = (p: Parts = {}, over: Partial<ProjectDefinition> = {}) => projectText({ checks: [ROOT], components: parts(p), ...over })

/**
 * A base with the root check `root` and three components: `api` (a setup that
 * leaves a marker its check reads), `ui` (a check that needs ui/ui.txt) and
 * `docs` (a check that only runs for docs/**.md, and fails); `p` and `over`
 * change what it declares, and `more` what it holds.
 */
function fixture(p: Parts = {}, over: Partial<ProjectDefinition> = {}, more?: (f: Fixture) => void) {
  const f = new Fixture(declared(p, over))
  fixtures.push(f)
  f.mission("t-m", { lead: LEAD })
  f.write("api/main.rs", "fn main() {}\n").write("ui/index", "ui\n").write("docs/index", "docs\n")
  more?.(f)
  f.commit("Agree t-m, with components")
  return f
}

function reviewPath(f: Fixture, id: string) {
  return f
    .git("log", "-1", "--format=", "--name-only", "--diff-filter=A", id, "--", `.atelier/items/${id}/reviews/`)
    .split("\n")
    .find((p) => p.includes("/reviews/1-"))!
}

/** Files, claims, builds, submits and approves item `id`, with `files` committed on its branch. */
async function approved(f: Fixture, id: string, files: Record<string, string>) {
  f.item(id, { mission: "t-m" })
  f.commit(`File ${id}`)
  await ok(f.dir, IMPL, (s) => claim(s, id))
  const p = itemPath(id)
  commitOn(f, id, { ...files, [p]: withBody(f, id, p, body) }, `Build ${id}`)
  await ok(f.dir, IMPL, (s) => submit(s, id))
  const wt = detached(f, id)
  await ok(wt, REVIEWER, (s) => openReview(s, id))
  const r = reviewPath(f, id)
  writeFile(wt, r, withBody(f, id, r, summary))
  await ok(wt, REVIEWER, (s) => verdict(s, id, "approve"))
}

/** Runs `git` commands in a worktree of `branch` and commits them there; code edits after approval need no new review. */
function onBranch(f: Fixture, branch: string, change: (git: (...args: string[]) => string, dir: string) => void) {
  const wt = `${f.dir}-wt-${Math.random().toString(36).slice(2, 8)}`
  f.git("worktree", "add", "-q", wt, branch)
  const git = (...args: string[]) => {
    const p = Bun.spawnSync(["git", ...args], { cwd: wt, stdout: "pipe", stderr: "pipe" })
    if (!p.success) throw new Error(p.stderr.toString())
    return p.stdout.toString().trim()
  }
  change(git, wt)
  git("add", "-A")
  git("commit", "-q", "-m", "Change components")
  f.git("worktree", "remove", "--force", wt)
}

type Result = { ok: true; value: Merged } | { ok: false; reasons: string[]; message: string }

async function attempt(f: Fixture, caller: string, branch: string, skip?: string): Promise<Result> {
  const r = await Effect.runPromise(Effect.result(merge(f.dir, caller, { branch, ...(skip ? { skip } : {}) })))
  if (r._tag === "Success") return { ok: true, value: r.success }
  const e = r.failure as { conditions?: readonly { kind: string; reason?: string; resolver?: string }[]; message: string }
  return { ok: false, reasons: (e.conditions ?? []).map((c) => (c.kind === "refused" ? `refused:${c.reason}:${c.resolver}` : c.kind)), message: e.message }
}

async function refused(f: Fixture, caller: string, branch: string, skip?: string) {
  const before = f.git("rev-parse", "master")
  const r = await attempt(f, caller, branch, skip)
  if (r.ok) throw new Error(`expected a refusal, but ${branch} merged`)
  expect(f.git("rev-parse", "master")).toBe(before)
  return r
}

async function landed(f: Fixture, caller: string, branch: string, skip?: string) {
  const r = await attempt(f, caller, branch, skip)
  if (!r.ok) throw new Error(`expected ${branch} to merge: ${r.message}`)
  return r.value
}

const outcomes = (m: Merged) => m.checks.map((c) => [c.id, c.notRun ? `not run (${c.notRun})` : c.passed ? "passed" : "failed"])
const lastMessage = (f: Fixture) => f.git("log", "-1", "--format=%B", "master")

describe("which checks a merge runs", () => {
  test("components run by name after the root checks, each setup once in its directory, and every outcome is reported apart", async () => {
    const f = fixture()
    await approved(f, "t-a", { "api/lib.rs": "pub fn f() {}\n", "ui/ui.txt": "ui\n" })
    const m = await landed(f, IMPL, "t-a")
    expect(outcomes(m)).toEqual([
      ["root", "passed"],
      ["api:tests", "passed"],
      ["ui:tests", "passed"],
    ])
    expect(m.skipped).toEqual(["docs:prose"])
    expect(m.gone).toEqual([])
    const msg = lastMessage(f)
    expect(msg).toContain("These merge checks passed on this tree:\n- root\n- api:tests\n- ui:tests")
    expect(msg).toContain("These merge checks were skipped, since no path they watch changed:\n- docs:prose")
  })

  test("a change to atelier.ts, or to a file it imports, runs every check, whatever their paths", async () => {
    const f = fixture()
    await approved(f, "t-a", { "atelier.ts": f.config + "\n" })
    // docs:prose fails, so it ran though no docs file changed.
    expect((await refused(f, IMPL, "t-a")).message).toContain("merge check `docs:prose`")
    // A file only the branch imports is policy too, and the base's copy of a kept component still runs.
    const importing = `import docs from "./docs/component"\n${declared({ docs: null }).replace('"components": [', '"components": [docs, ')}`
    const own = (docs: ComponentSpec) => `export default ${JSON.stringify(docs)}\n`
    await approved(f, "t-b", { "atelier.ts": importing, "docs/component.ts": own({ ...DOCS, checks: [] }) })
    expect((await refused(f, IMPL, "t-b")).message).toContain("merge check `docs:prose`")
    // With the import on the base, an edit to it alone runs everything, by the base's copy.
    const g = fixture({}, {}, (f) => f.write("atelier.ts", importing).write("docs/component.ts", own(DOCS)))
    await approved(g, "t-a", { "docs/component.ts": own({ ...DOCS, checks: [{ name: "prose", run: "true" }] }) })
    const r = await refused(g, IMPL, "t-a")
    expect(r.message).toContain("merge check `docs:prose` (false) failed")
    expect(r.message).toContain("merge check `ui:tests`")
  })

  test("a base that declares no component runs its root checks alone, and refuses what a branch declares wrong", async () => {
    const f = fixture({}, { components: [] })
    await approved(f, "t-a", { "docs/guide.md": "words\n" })
    const m = await landed(f, IMPL, "t-a")
    expect(outcomes(m)).toEqual([["root", "passed"]])
    expect(m.skipped).toEqual([])
    await approved(f, "t-b", { "atelier.ts": declared({ ui: { ...UI, name: "api" } }) })
    const r = await refused(f, LEAD, "t-b", "everything: lead's call")
    expect(r.reasons).toEqual(["refused:invalid input:implementer", "refused:invalid input:implementer"])
    expect(r.message).toContain("component `api` in api/: name: `api` names the components in api and ui; each component's name is unique")
  })

  test("with nothing selected no check runs and no checkout is made", async () => {
    const f = fixture({}, { checks: [{ ...ROOT, paths: ["src/**"] }] })
    await approved(f, "t-a", { "README.md": "hello\n" })
    const m = await landed(f, IMPL, "t-a")
    expect(m.checks).toEqual([])
    expect(m.skipped).toEqual(["root", "api:tests", "docs:prose", "ui:tests"])
    expect(m.said).toStartWith("No merge check watches what changed.")
  })
})

describe("the base's components judge the merge", () => {
  test("a branch cannot loosen an existing component's checks, but a component it adds runs its own", async () => {
    const failing = { ...UI, checks: [{ name: "tests", run: "false" }] }
    const f = fixture({ docs: null, ui: failing })
    // The branch rewrites ui's check to pass; the base's still runs, and fails.
    const web = { name: "web", dir: "web", checks: [{ name: "build", run: "test -f page.html" }] }
    await approved(f, "t-a", { "atelier.ts": declared({ docs: null, ui: { ...UI, checks: [{ name: "tests", run: "true" }] }, more: [web] }), "web/page.html": "<p>\n" })
    const r = await refused(f, IMPL, "t-a")
    expect(r.message).toContain("merge check `ui:tests` (false) failed on the merged tree")
    expect(r.message).not.toContain("web:build")
    // The lead passes it by name; the added component's check ran and passed.
    const m = await landed(f, LEAD, "t-a", "ui:tests: being rewritten in t-b")
    expect(outcomes(m)).toEqual([
      ["root", "passed"],
      ["api:tests", "passed"],
      ["ui:tests", "failed"],
      ["web:build", "passed"],
    ])
  })

  test("a component moved keeping its name runs from its new place, and a deleted one is said not to run", async () => {
    const f = fixture()
    await approved(f, "t-a", { "ui/ui.txt": "ui\n", "atelier.ts": declared({ docs: null, ui: { ...UI, dir: "front" } }) })
    onBranch(f, "t-a", (git) => {
      git("mv", "ui", "front")
      git("rm", "-rq", "docs")
    })
    const m = await landed(f, IMPL, "t-a")
    // ui's check runs from front/, as the merged tree declares it, and finds front/ui.txt.
    expect(outcomes(m)).toEqual([
      ["root", "passed"],
      ["api:tests", "passed"],
      ["ui:tests", "passed"],
    ])
    expect(m.gone).toEqual([{ name: "docs", dir: "docs", checks: 1 }])
    expect(m.said).toContain("It did not run component `docs`'s 1 merge check: the merged tree no longer declares component `docs`, which master has in docs/.")
    expect(m.said).not.toContain("component `ui`")
    expect(lastMessage(f)).toContain("These components left the merged tree, so their merge checks did not run:\n- docs (docs/)")
  })

  test("a directory moved or deleted with its declaration left behind is refused", async () => {
    const f = fixture()
    await approved(f, "t-a", { "ui/ui.txt": "ui\n" })
    onBranch(f, "t-a", (git) => git("mv", "ui", "front"))
    const r = await refused(f, LEAD, "t-a", "everything: lead's call")
    expect(r.reasons).toEqual(["refused:invalid input:implementer"])
    expect(r.message).toContain("merged into master, t-a leaves components or merge checks that are not valid: atelier.ts: component `ui` in ui/: dir: the tree has no directory ui/")
  })

  test("a component renamed in place is said to leave, and runs under its new name", async () => {
    const f = fixture({ docs: null })
    await approved(f, "t-a", { "atelier.ts": declared({ docs: null, ui: { name: "front", dir: "ui", checks: [{ name: "tests", run: "true" }] } }) })
    const m = await landed(f, IMPL, "t-a")
    expect(outcomes(m)).toEqual([
      ["root", "passed"],
      ["api:tests", "passed"],
      ["front:tests", "passed"],
    ])
    expect(m.gone).toEqual([{ name: "ui", dir: "ui", checks: 1 }])
  })

  test("two branches that each add a component of one name cannot both land", async () => {
    // Each declares it on lines of its own, so Git merges both.
    const spread = (first: string, last: string) => `import { defineProject } from "atelier"\n\nexport default defineProject({\n  slug: "t",\n  base: "master",\n  components: [\n${first}    { name: "api", dir: "api" },\n    // between\n    // the\n    // two\n    { name: "ui", dir: "ui" },\n${last}  ],\n})\n`
    const f = fixture({}, {}, (f) => f.write("atelier.ts", spread("", "")))
    await approved(f, "t-a", { "atelier.ts": spread('    { name: "web", dir: "web" },\n', ""), "web/x": "x\n" })
    await approved(f, "t-b", { "atelier.ts": spread("", '    { name: "web", dir: "site" },\n'), "site/x": "x\n" })
    await landed(f, IMPL, "t-a")
    const r = await refused(f, IMPL, "t-b")
    expect(r.message).toContain("merged into master, t-b leaves components or merge checks that are not valid: atelier.ts: component `web` in site/: name: `web` names the components in site and web")
  })

  test("base components that do not validate refuse every merge, records branches included", async () => {
    const f = fixture({ ui: { ...UI, watch: ["/abs"] } })
    await approved(f, "t-a", { "api/lib.rs": "x\n" })
    const r = await refused(f, LEAD, "t-a", "everything: lead's call")
    expect(r.reasons).toContain("refused:invalid input:implementer")
    expect(r.message).toContain("atelier.ts: component `ui` in ui/: watch: `/abs` is not a glob")
    // A backlog branch only files a record, and is still refused: the merged tree holds the base's broken declaration.
    f.git("branch", "backlog/notes")
    commitOn(f, "backlog/notes", { ".atelier/items/t-n/item.md": itemText("t-n") }, "File t-n")
    const b = await refused(f, IMPL, "backlog/notes")
    expect(b.message).toContain("`/abs` is not a glob")
    // The merged tree drops ui, so only the base's own is wrong, and that is the human's to fix.
    await approved(f, "t-b", { "atelier.ts": declared({ ui: null }) })
    const h = await refused(f, LEAD, "t-b", "everything: lead's call")
    expect(h.reasons).toEqual(["refused:invalid input:human"])
    expect(h.message).toContain("master's components are not valid, so which component checks run cannot be told: atelier.ts: component `ui` in ui/: watch: `/abs` is not a glob")
  })

  test("a branch that loosens the root checks and a component's guidance is still judged by the base's", async () => {
    const f = fixture({ docs: null }, { checks: [{ name: "root", run: "false" }] })
    await approved(f, "t-a", { "atelier.ts": declared({ docs: null }, { checks: [] }) })
    expect((await refused(f, IMPL, "t-a")).message).toContain("merge check `root` (false) failed")
  })

  test("a branch whose atelier.ts throws, never returns, or is gone does not merge, and no reason passes it", async () => {
    const f = fixture()
    for (const [id, text, said] of [
      ["t-a", 'throw new Error("broken on t-a")\n', "it does not load: broken on t-a"],
      ["t-b", "for (;;) {}\n", `it does not load: it did not finish loading within ${LOAD_SECONDS} seconds`],
      ["t-c", null, "it is gone, and every command reads the project from it"],
    ] as const) {
      await approved(f, id, text === null ? {} : { "atelier.ts": text })
      if (text === null) onBranch(f, id, (git) => git("rm", "-q", "atelier.ts"))
      const r = await refused(f, LEAD, id, "everything: lead's call")
      expect(r.reasons).toEqual(["refused:invalid input:implementer"])
      expect(r.message).toContain(`merged into master, ${id} leaves components or merge checks that are not valid: atelier.ts: ${said}`)
    }
  }, (LOAD_SECONDS + 20) * 1000)

  test("a branch whose atelier.ts names another base or forge remote than Git merges only with a reason, which the merge commit records", async () => {
    for (const [over, says, fix] of [
      [{ base: "trunk" }, "names trunk as the base, and this clone's atelier.base is master", "git config atelier.base trunk"],
      [{ forge: { provider: "github", remote: "up" } }, "names up as the forge's remote, and the remote this clone reads its base from is origin", "git config atelier.forge up"],
    ] as const) {
      const f = fixture({ docs: null })
      await approved(f, "t-a", { "atelier.ts": declared({ docs: null }, over), "ui/ui.txt": "ui\n" })
      const r = await refused(f, IMPL, "t-a")
      expect(r.reasons).toEqual(["refused:renames base:implementer"])
      expect(r.message).toContain(says)
      expect(r.message).toContain("a deliberate rename passes with a reason")
      // The mission's lead answers for the rule, as for any other.
      expect((await refused(f, IMPL, "t-a", "we rename it")).reasons).toContain("refused:not lead:lead")
      const m = await landed(f, LEAD, "t-a", "we rename it")
      expect(m.overridden?.rules).toEqual([expect.stringContaining(says)])
      expect(m.checks.every((c) => c.passed)).toBe(true)
      expect(lastMessage(f)).toMatch(/^Atelier-Skip: .*: we rename it$/m)
      // The merge says what every clone must now run, and running it is enough.
      expect(m.cleanup.join("\n")).toContain(fix)
      if ("base" in over) f.git("branch", "trunk", "master")
      f.git(...fix.split(" ").slice(1))
      await work(f.dir)
    }
  })

  test("the documents the merged tree declares are judged in that tree, under a rule a reason passes and the merge commit records", async () => {
    const design = { kind: "design", path: "DESIGN.md" } as const
    const f = fixture({ docs: null }, {}, (f) => f.write("ui/ui.txt", "ui\n"))
    const documented = declared({ docs: null, api: { ...API, docs: [design] } })
    // The branch is held to the declaration it adds, though the base has none.
    await approved(f, "t-a", { "atelier.ts": documented, "api/DESIGN.md": "# Design\n\n[x](new.md)\n" })
    const r = await refused(f, IMPL, "t-a")
    expect(r.reasons).toEqual(["refused:documents:implementer", "refused:documents:implementer"])
    expect(r.message).toContain("merged into master, t-a leaves a declared document that does not hold: api/DESIGN.md:1: it has no heading \"Decisions\"")
    expect(r.message).toContain("api/DESIGN.md:3: it links to `new.md`, and api/new.md is no file or directory on t-a merged into master")
    commitOn(f, "t-a", { "api/DESIGN.md": "# Decisions\n\n[x](new.md)\n", "api/new.md": "# New\n" }, "Head it, and add what it links to")
    await landed(f, IMPL, "t-a")
    // One that deletes what the base's document links to is held to the document as it stays.
    await approved(f, "t-b", {})
    onBranch(f, "t-b", (git) => git("rm", "-q", "api/new.md"))
    expect((await refused(f, IMPL, "t-b")).reasons).toEqual(["refused:documents:implementer"])
    expect((await refused(f, IMPL, "t-b", "it goes")).reasons).toContain("refused:not lead:lead")
    expect((await landed(f, LEAD, "t-b", "the link goes next")).overridden?.rules).toEqual([expect.stringContaining("api/DESIGN.md:3")])
    expect(lastMessage(f)).toMatch(/^Atelier-Skip: .*api\/new\.md.*: the link goes next$/m)
    // One that takes the document and its declaration away is held to neither.
    await approved(f, "t-c", { "atelier.ts": declared({ docs: null }) })
    onBranch(f, "t-c", (git) => git("rm", "-q", "api/DESIGN.md"))
    await landed(f, IMPL, "t-c")
  })

  test("atelier.ts and what it imports are code, so a records branch cannot change one", async () => {
    const f = fixture({}, {}, (f) => f.write("atelier.ts", `import ui from "./ui/component"\n${declared({ ui: null }).replace('"components": [', '"components": [ui, ')}`).write("ui/component.ts", `export default ${JSON.stringify(UI)}\n`))
    for (const [n, files] of [{ "atelier.ts": declared({ ui: null }) }, { "ui/component.ts": `export default ${JSON.stringify({ ...UI, checks: [] })}\n` }].entries()) {
      const branch = `backlog/loosen-${n}`
      f.git("branch", branch)
      commitOn(f, branch, files as unknown as Record<string, string>, "Drop ui's check")
      const r = await refused(f, "human", branch, "code: human's call")
      expect(r.reasons).toContain("refused:code:implementer")
    }
  })

  test("identities two checks share are refused before any check runs", async () => {
    const f = fixture({ more: [{ name: "web", dir: "web", checks: [{ name: "x", run: "false" }] }] }, {}, (f) => f.write("web/x", "x\n"))
    await approved(f, "t-a", { "atelier.ts": declared({ api: { ...API, checks: [...API.checks, { run: "tests" }] } }) })
    const r = await refused(f, IMPL, "t-a")
    expect(r.message).toContain("`tests` names another check too")
    // No check ran, or web's would have failed.
    expect(r.message).not.toContain("failed on the merged tree")
    const f2 = fixture({}, { checks: [ROOT, { run: "api:setup" }] })
    await approved(f2, "t-a", { "api/lib.rs": "x\n" })
    const c = await refused(f2, IMPL, "t-a")
    expect(c.message).toContain("`api:setup` is also a component check's or setup's identity")
    expect(c.message).not.toContain("failed on the merged tree")
  })
})

describe("failures by name", () => {
  test("a failed setup stops its component's checks, and only a reason naming it passes it", async () => {
    const f = fixture({ api: { ...API, setup: ["true", "false", "touch .setup-ran"] } })
    await approved(f, "t-a", { "api/lib.rs": "x\n" })
    const r = await refused(f, IMPL, "t-a")
    expect(r.message).toContain("merge check `api:setup` (false) failed on the merged tree: exit 1")
    expect(r.message).not.toContain("`api:tests`")
    // A reason naming the component's check does not name its setup.
    expect((await refused(f, LEAD, "t-a", "api:tests: flaky")).reasons).toContain("refused:not a rule:lead")
    const m = await landed(f, LEAD, "t-a", "api:setup: the registry is down")
    expect(outcomes(m)).toEqual([
      ["root", "passed"],
      ["api:setup", "failed"],
      ["api:tests", "not run (api:setup)"],
    ])
    expect(m.checks.find((c) => c.id === "api:setup")!.setup).toBe(true)
    expect(m.said).toContain("api:tests did not run, since a setup failed")
    const msg = lastMessage(f)
    expect(msg).toContain("These merge checks did not run, since their component's setup failed:\n- api:tests (api:setup failed)")
    expect(msg).toContain("Atelier-Skip: merge check `api:setup` failed: api:setup: the registry is down")
  })

  test("a reason naming a check whose identity ends with another's never passes that other one", async () => {
    // The root check `echo ui:tests` passes; ui:tests fails, as ui/ui.txt is missing.
    const f = fixture({}, { checks: [ROOT, { run: "echo ui:tests" }] })
    await approved(f, "t-a", { "ui/readme.md": "ui\n" })
    expect((await refused(f, LEAD, "t-a", "echo ui:tests: flaky")).reasons).toContain("refused:not a rule:lead")
    await landed(f, LEAD, "t-a", "ui:tests: ui.txt lands in t-b")
  })

  test("a check whose directory is missing or links out of the merged tree fails by name", async () => {
    const f = fixture({ ui: { ...UI, checks: [{ name: "gone", run: "true", cwd: "missing" }, { name: "out", run: "true", cwd: "link" }] } })
    await approved(f, "t-a", { "ui/ui.txt": "ui\n" })
    onBranch(f, "t-a", (_git, dir) => symlinkSync("../..", join(dir, "ui/link")))
    const r = await refused(f, IMPL, "t-a")
    expect(r.message).toContain("merge check `ui:gone` (true) failed on the merged tree: its directory ui/missing is not in the merged tree")
    expect(r.message).toContain("merge check `ui:out` (true) failed on the merged tree: its directory ui/link leads outside the merged tree")
  })

  test("a component whose directory starts with U+FEFF runs its checks there", async () => {
    const f = fixture({ more: [{ name: "web", dir: "\uFEFFweb", checks: [{ name: "t", run: "test -f page.html" }] }] }, {}, (f) => f.write("\uFEFFweb/index", "web\n"))
    await approved(f, "t-a", { "\uFEFFweb/page.html": "<p>\n" })
    const m = await landed(f, IMPL, "t-a")
    expect(outcomes(m)).toEqual([
      ["root", "passed"],
      ["web:t", "passed"],
    ])
  })

  test("a submodule pointer hidden by .gitmodules still selects its component", async () => {
    const f = fixture({ more: [{ name: "vendor", dir: "vendor", checks: [{ name: "pinned", run: "false" }] }] }, {}, (f) => {
      f.write("vendor/README", "Pinned.\n")
      f.write(".gitmodules", '[submodule "lib"]\n\tpath = vendor/lib\n\turl = ./lib\n\tignore = all\n')
    })
    const sha = (n: number) => String(n).repeat(40)
    f.git("update-index", "--add", "--cacheinfo", `160000,${sha(1)},vendor/lib`)
    f.git("commit", "-q", "-m", "Pin vendor/lib")
    // An empty directory where the submodule would be, so later commits keep the pointer.
    mkdirSync(join(f.dir, "vendor/lib"))
    await approved(f, "t-a", {})
    onBranch(f, "t-a", (git, dir) => {
      mkdirSync(join(dir, "vendor/lib"), { recursive: true })
      git("update-index", "--add", "--cacheinfo", `160000,${sha(2)},vendor/lib`)
    })
    expect(f.git("ls-tree", "t-a", "vendor/lib")).toContain(sha(2))
    f.git("config", "diff.ignoreSubmodules", "all")
    const r = await refused(f, IMPL, "t-a")
    expect(r.message).toContain("merge check `vendor:pinned` (false) failed")
  })
})
