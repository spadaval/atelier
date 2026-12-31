// What `check` and `check --staged` say of the `atelier.ts` they read,
// `status`'s forecast on an approved item, `affected` and the review brief's
// standards, through the CLI. Each forecast is compared with what `merge`
// then runs. The cases are those the descriptor files' tests had.
import { afterEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { symlinkSync } from "node:fs"
import { join } from "node:path"
import { claim, itemPath, openReview, submit, verdict } from "@atelier/core"
import { merge } from "@atelier/delivery"
import { FORGE, Fixture, projectText } from "../../core/test/fixture.ts"
import { type ComponentSpec, type ProjectDefinition, design, threatModel } from "../../core/src/define.ts"
import { commitOn, detached, ok, withBody, writeFile } from "../../core/test/harness.ts"
import { run } from "../src/main.ts"

const fixtures: Fixture[] = []
afterEach(() => {
  for (const f of fixtures.splice(0)) f.dispose()
})

const IMPL = "impl-thread"
const REVIEWER = "reviewer-thread"
const summary = "## Summary\n\nI read the change and ran its tests.\n"
const body = "## Goal\n\nDo it.\n\n## Ready for review\n\n- [x] It works.\n\n## Scope\n\nThis.\n\n## Report\n\nIt works.\n"
const TESTS = { name: "tests", run: "true" }
const API: ComponentSpec = { name: "api", dir: "api", checks: [TESTS] }
const UI: ComponentSpec = { name: "ui", dir: "ui", checks: [TESTS] }
const WEB: ComponentSpec = { name: "web", dir: "web" }
const RUST = { name: "rust", run: "true", paths: ["crates/**"] }
const DOCS = { name: "docs", run: "true", paths: ["docs/**"] }
const declared = (...components: ComponentSpec[]) => projectText({ components })

/** A base that declares the components `api` and `ui`, each with a check `tests`, unless `over` says otherwise, and holds a file of each and shared.txt. */
function base(over: Partial<ProjectDefinition> = {}) {
  const f = new Fixture({ components: [API, UI], ...over })
  fixtures.push(f)
  f.mission("t-m", { lead: "lead-thread" })
  f.write("api/main", "one\n").write("ui/main", "one\n").write("shared.txt", "one\n")
  f.commit("Configure")
  return f
}

function reviewPath(f: Fixture, id: string) {
  return f
    .git("log", "-1", "--format=", "--name-only", "--diff-filter=A", id, "--", `.atelier/items/${id}/reviews/`)
    .split("\n")
    .find((p) => p.includes("/reviews/1-"))!
}

/** Files and claims item `id`, with `files` committed on its branch. */
async function started(f: Fixture, id: string, files: Record<string, string>) {
  f.item(id, { mission: "t-m" })
  f.commit(`File ${id}`)
  await ok(f.dir, IMPL, (s) => claim(s, id))
  const p = itemPath(id)
  commitOn(f, id, { ...files, [p]: withBody(f, id, p, body) }, `Build ${id}`)
}

/** As `started`, then submitted and approved. */
async function approved(f: Fixture, id: string, files: Record<string, string>) {
  await started(f, id, files)
  await ok(f.dir, IMPL, (s) => submit(s, id))
  const wt = detached(f, id)
  await ok(wt, REVIEWER, (s) => openReview(s, id))
  const r = reviewPath(f, id)
  writeFile(wt, r, withBody(f, id, r, summary))
  await ok(wt, REVIEWER, (s) => verdict(s, id, "approve"))
}

/** Commits `files` on the base, as another merge would. */
const onBase = (f: Fixture, files: Record<string, string>) => {
  for (const [p, t] of Object.entries(files)) f.write(p, t)
  f.commit("Move the base")
}

const cli = (f: Fixture, ...args: string[]) => Effect.runPromise(run([...args, "--repo", f.dir], { T3CODE_THREAD_ID: IMPL }))
const cliIn = (dir: string, ...args: string[]) => Effect.runPromise(run([...args, "--repo", dir], { T3CODE_THREAD_ID: IMPL }))
const short = (f: Fixture, rev: string) => f.git("rev-parse", "--short=7", rev)

/** The lines `status` prints of the item's forecast, after its header. */
async function forecast(f: Fixture, id: string): Promise<string[]> {
  const lines = (await cli(f, "status")).out.split("\n")
  const at = lines.findIndex((l) => l.startsWith(`Merge checks for ${id}`))
  if (at < 0) return []
  const out: string[] = []
  for (const l of lines.slice(at + 1)) {
    if (!l.startsWith("  ")) break
    out.push(l.slice(2))
  }
  return out
}

async function merged(f: Fixture, id: string): Promise<string[]> {
  const m = await Effect.runPromise(merge(f.dir, IMPL, { branch: id }))
  return m.checks.map((c) => c.id)
}

describe("check reads the checkout's atelier.ts, check --staged the index's, check --at a revision's", () => {
  const shared = (dir: string) => `  atelier.ts: component \`ui\` in ${dir}/: name: \`ui\` names the components in ui and web; each component's name is unique`

  test("a component that does not validate fails check by its name and directory, in the place it was read", async () => {
    const f = base()
    expect(await cli(f, "check")).toEqual({ out: "Every record reads.\nThe atelier.ts of the checkout is valid (2 components).", code: 0 })
    // Not staged: the checkout's copy counts, the index's does not hold it.
    f.write("web/main", "one\n").write("atelier.ts", declared(API, UI, { ...WEB, name: "ui" }))
    const c = await cli(f, "check")
    expect(c.code).toBe(1)
    expect(c.out).toContain(`The atelier.ts of the checkout is not valid:\n${shared("ui")}\n${shared("web")}`)
    expect(await cli(f, "check", "--staged")).toEqual({ out: "The atelier.ts of the index is valid (2 components).", code: 0 })
    // Staged, the index fails too; fixed in the checkout alone, only the index does.
    f.git("add", "-A")
    expect((await cli(f, "check", "--staged")).code).toBe(1)
    f.write("atelier.ts", declared(API, UI, WEB))
    expect((await cli(f, "check")).code).toBe(0)
    const staged = await cli(f, "check", "--staged", "--json")
    expect(staged.code).toBe(1)
    expect(JSON.parse(staged.out).project.problems.map((p: { field: string }) => p.field)).toEqual(["component `ui` in ui/: name", "component `ui` in web/: name"])
    // A revision's is read from its commit, whatever the checkout holds.
    f.git("add", "-A")
    f.commit("Add web")
    f.write("atelier.ts", declared(API, UI, { ...WEB, name: "ui" }))
    expect((await cli(f, "check", "--at", "master")).code).toBe(0)
    expect((await cli(f, "check")).code).toBe(1)
  })

  test("a file that is a symbolic link, and an atelier.ts taken away are named and never skipped", async () => {
    const f = base()
    const said = async () => {
      const c = await cli(f, "check", "--json")
      expect(c.code).toBe(1)
      return JSON.parse(c.out).project.problems.map((p: { message: string }) => p.message)
    }
    f.write("real.ts", f.config).remove("atelier.ts")
    expect(await said()).toEqual(["it is gone, and every command reads the project from it"])
    symlinkSync("real.ts", join(f.dir, "atelier.ts"))
    expect(await said()).toEqual(["it does not load: project module atelier.ts is a symbolic link in the checkout, which is refused"])
  })

  test("a branch that took atelier.ts away in an earlier commit fails check, check --staged and the hook", async () => {
    const f = base()
    f.git("switch", "-q", "-c", "t-a")
    f.remove("atelier.ts").commit("Take it away")
    const gone = "has no atelier.ts:\n  atelier.ts: it is gone, and every command reads the project from it"
    expect(await cli(f, "check")).toEqual({ out: `Every record reads.\nThe checkout ${gone}`, code: 1 })
    expect(await cli(f, "check", "--staged")).toEqual({ out: `The index ${gone}`, code: 1 })
    const hook = await cli(f, "check", "--hook", "pre-commit")
    expect(hook.code).toBe(1)
    expect(hook.out).toContain(`The index ${gone}`)
  })

  test("a branch older than the project's atelier.ts is told it has none, and still commits", async () => {
    const f = base()
    f.git("checkout", "-q", "--orphan", "old")
    f.git("rm", "-rqf", ".")
    f.write("notes.txt", "x\n").commit("Before Atelier")
    const none = "has no atelier.ts:\n  atelier.ts: it is missing: this branch forked before the base had one, so merge the base into it"
    expect(await cli(f, "check")).toEqual({ out: `Every record reads.\nThe checkout ${none}`, code: 1 })
    expect(await cli(f, "check", "--staged")).toEqual({ out: `The index ${none}`, code: 1 })
    expect(await cli(f, "check", "--hook", "pre-commit")).toEqual({ out: "", code: 0 })
  })

  test("check --staged reads the index a relative GIT_INDEX_FILE names as Git itself resolves it, from the root or a subdirectory (1-9rjb.1)", async () => {
    const f = base()
    f.write("atelier.ts", declared({ ...API, name: "Bad" }))
    f.git("add", "atelier.ts")
    const saved = process.env.GIT_INDEX_FILE
    const gitLists = (dir: string) => Bun.spawnSync(["git", "ls-files", "--full-name", "--", ":/atelier.ts"], { cwd: dir, env: { ...process.env } }).stdout.toString().trim()
    try {
      // Git resolves a relative GIT_INDEX_FILE from the checkout's root, wherever it runs, so `.git/index` names the index from api/ too.
      for (const [dir, index] of [[f.dir, ".git/index"], [join(f.dir, "api"), ".git/index"]] as const) {
        process.env.GIT_INDEX_FILE = index
        expect(gitLists(dir)).toBe("atelier.ts")
        const c = await cliIn(dir, "check", "--staged")
        expect([dir, index, c.code]).toEqual([dir, index, 1])
        expect(c.out).toContain("component `Bad` in api/: name:")
      }
      // One that names no index from the root is Git's error, never an empty index that passes.
      process.env.GIT_INDEX_FILE = "../.git/index"
      expect(gitLists(join(f.dir, "api"))).toBe("")
      const r = await Effect.runPromise(Effect.result(run(["check", "--staged", "--repo", join(f.dir, "api")], { T3CODE_THREAD_ID: IMPL })))
      expect(r._tag === "Failure" && String((r.failure as Error).message)).toContain("index.lock")
    } finally {
      if (saved === undefined) delete process.env.GIT_INDEX_FILE
      else process.env.GIT_INDEX_FILE = saved
    }
  })

  test("the caller's literal pathspec mode hides nothing from check or check --staged (2-wafc.3)", async () => {
    const f = base()
    f.write("atelier.ts", declared({ ...API, name: "Bad" }))
    f.git("add", "atelier.ts")
    const saved = process.env.GIT_LITERAL_PATHSPECS
    process.env.GIT_LITERAL_PATHSPECS = "1"
    try {
      for (const dir of [f.dir, join(f.dir, "api")])
        for (const args of [["check"], ["check", "--staged"]]) {
          const c = await cliIn(dir, ...args)
          expect([dir, ...args, c.code]).toEqual([dir, ...args, 1])
          expect(c.out).toContain("component `Bad` in api/: name:")
        }
    } finally {
      if (saved === undefined) delete process.env.GIT_LITERAL_PATHSPECS
      else process.env.GIT_LITERAL_PATHSPECS = saved
    }
  })

  test("an index a conflict left unmerged is a problem, never valid", async () => {
    const f = base()
    f.onBranch("other", (x) => x.write("shared.txt", "two\n"))
    f.write("shared.txt", "three\n").commit("Conflict")
    Bun.spawnSync(["git", "merge", "-q", "other"], { cwd: f.dir, stdout: "pipe", stderr: "pipe" })
    const c = await cli(f, "check", "--staged")
    expect(c.code).toBe(1)
    expect(c.out).toContain("the index holds unmerged paths, so what it declares cannot be told")
  })

  test("check --staged refuses --at, since it reads the index", async () => {
    const f = base()
    const r = await Effect.runPromise(Effect.result(run(["check", "--staged", "--at", "master", "--repo", f.dir], { T3CODE_THREAD_ID: IMPL })))
    expect(r._tag).toBe("Failure")
  })
})

describe("status forecasts what merge runs for an approved item", () => {
  test("status and merge agree on a branch the base moved past", async () => {
    const f = base()
    await approved(f, "t-a", { "ui/file": "ui\n" })
    onBase(f, { "api/file": "api\n" })
    expect(await forecast(f, "t-a")).toEqual(["`atelier merge` runs these merge checks on the tree merging makes:", "  ui:tests", "It skips 1 merge check, since the branch changes no file it watches: `api:tests`."])
    const json = JSON.parse((await cli(f, "status", "--json")).out)
    expect(json.forecasts.map((x: { id: string; head: string }) => [x.id, x.head])).toEqual([["t-a", f.git("rev-parse", "t-a")]])
    expect(await merged(f, "t-a")).toEqual(["ui:tests"])
  })

  test("where the branch conflicts with the base, the forecast is from its changes since it forked, and says so", async () => {
    const f = base()
    await approved(f, "t-a", { "shared.txt": "branch\n" })
    onBase(f, { "shared.txt": "base\n", "api/file": "api\n" })
    expect(await forecast(f, "t-a")).toEqual([
      "`atelier merge` runs none of the 2 merge checks configured, since the branch changes no file they watch: `api:tests`, `ui:tests`.",
      "The branch does not merge cleanly into master, so this forecast is from its changes since it forked.",
    ])
  })

  test("root check paths select where no component is declared", async () => {
    const f = base({ components: [], checks: [RUST, { ...DOCS, cwd: "docs" }] })
    onBase(f, { "docs/index.md": "docs\n" })
    await approved(f, "t-a", { "docs/index.md": "more docs\n" })
    expect(await forecast(f, "t-a")).toEqual(["`atelier merge` runs these merge checks on the tree merging makes:", "  docs", "It skips 1 merge check, since the branch changes no file it watches: `rust`."])
    expect(await merged(f, "t-a")).toEqual(["docs"])
  })

  test("a moved component runs from its new place and a deleted one is said not to run", async () => {
    const f = base()
    await approved(f, "t-a", { "atelier.ts": declared({ ...UI, dir: "front" }) })
    const wt = detached(f, "t-a")
    const g = (...a: string[]) => Bun.spawnSync(["git", ...a], { cwd: wt }).success || (() => { throw new Error(a.join(" ")) })()
    g("switch", "-q", "t-a")
    g("mv", "ui", "front")
    g("rm", "-rq", "api")
    g("commit", "-qm", "Move ui, delete api")
    f.git("worktree", "remove", "--force", wt)
    expect(await forecast(f, "t-a")).toEqual([
      "`atelier merge` runs these merge checks on the tree merging makes:",
      "  ui:tests",
      "It does not run component `api`'s 1 merge check: the merged tree no longer declares component `api`, which master has in api/.",
    ])
    expect(await merged(f, "t-a")).toEqual(["ui:tests"])
  })

  test("components the merge would refuse are said, and merge refuses them", async () => {
    const f = base()
    await approved(f, "t-a", { "atelier.ts": declared(API, UI, { ...WEB, name: "ui" }), "web/main": "one\n" })
    const said = await forecast(f, "t-a")
    expect(said[0]).toBe("`atelier merge` refuses as things stand: merged into master, t-a leaves components or merge checks that are not valid:")
    expect(said.slice(1)).toEqual([
      "  atelier.ts: component `ui` in ui/: name: `ui` names the components in ui and web; each component's name is unique",
      "  atelier.ts: component `ui` in web/: name: `ui` names the components in ui and web; each component's name is unique",
    ])
    const r = await Effect.runPromise(Effect.result(merge(f.dir, IMPL, { branch: "t-a" })))
    expect(r._tag).toBe("Failure")
  })

  test("the base's policy judges the forecast, so a branch cannot turn its checks off", async () => {
    const f = base()
    await approved(f, "t-a", { "atelier.ts": declared(API, { name: "ui", dir: "ui" }) })
    // The policy changed, so every check runs, and ui's is the base's, which the branch dropped.
    expect(await forecast(f, "t-a")).toEqual(["`atelier merge` runs these merge checks on the tree merging makes:", "  api:tests", "  ui:tests"])
    expect(await merged(f, "t-a")).toEqual(["api:tests", "ui:tests"])
  })

  test("only an item the caller may merge is forecast", async () => {
    const f = base()
    await started(f, "t-a", { "ui/file": "ui\n" })
    expect(await forecast(f, "t-a")).toEqual([])
    expect(JSON.parse((await cli(f, "status", "--json")).out).forecasts).toEqual([])
  })
})

describe("a change that touches a userFacing component says so", () => {
  const SHOP: ComponentSpec = { ...WEB, watch: ["shared.txt", "!web/fixtures/**"], userFacing: { run: "the usability check, at both sizes" } }
  const said = (name: string, run = "the usability check, at both sizes") =>
    `  ${name} is user-facing. The Report says what its usability run found, or \`usability: not applicable\`. Before a change to it lands, run: ${run}`

  /** What `status` tells the implementer of `id`, after its header. */
  async function told(f: Fixture, id: string): Promise<string[]> {
    const lines = (await cli(f, "status")).out.split("\n")
    const at = lines.findIndex((l) => l.startsWith(`What ${id} touches that people use`))
    const rest = lines.slice(at + 1)
    return at < 0 ? [] : rest.slice(0, rest.findIndex((l) => !l.startsWith("  ")))
  }

  /** What the brief tells its reviewer, by the commit under review. */
  async function briefed(f: Fixture, id: string): Promise<string[]> {
    if (!f.git("show", `${id}:${itemPath(id)}`).includes("status: in_review")) await ok(f.dir, IMPL, (s) => submit(s, id))
    const out = (await Effect.runPromise(run(["review", id, "--repo", detached(f, id)], { T3CODE_THREAD_ID: REVIEWER }))).out
    return out.split("\n").filter((l) => l.includes("is user-facing"))
  }

  function shop(...components: ComponentSpec[]) {
    const f = base({ components: components.length ? components : [API, SHOP] })
    f.write("web/page", "one\n").commit("Add the page")
    return f
  }

  test("in status from the first commit to the merge, and in the brief beside the component's standards", async () => {
    const f = shop()
    await started(f, "t-a", { "web/page": "two\n" })
    expect(await told(f, "t-a")).toEqual([said("web")])
    expect(await briefed(f, "t-a")).toEqual([said("web")])
    const brief = (await Effect.runPromise(run(["brief", "t-a", "--repo", detached(f, "t-a")], { T3CODE_THREAD_ID: REVIEWER }))).out
    expect(brief).toContain(`- web, in web/.\n${said("web")}`)
    const head = f.git("rev-parse", "t-a")
    expect(JSON.parse((await cli(f, "status", "--json")).out).userFacing).toEqual([{ id: "t-a", branch: "t-a", head, components: [{ name: "web", run: "the usability check, at both sizes" }], unknown: null }])
  })

  test("and an approved item that says nothing of usability merges as before", async () => {
    const f = shop({ ...SHOP, checks: [TESTS] })
    await approved(f, "t-a", { "web/page": "two\n" })
    expect(await told(f, "t-a")).toEqual([said("web")])
    expect(await forecast(f, "t-a")).toEqual(["`atelier merge` runs these merge checks on the tree merging makes:", "  web:tests"])
    expect(await cli(f, "gate", "t-a")).toMatchObject({ code: 0 })
    expect(await merged(f, "t-a")).toEqual(["web:tests"])
  })

  test("through a path it only watches, and not for one it excludes", async () => {
    const f = shop()
    await started(f, "t-a", { "shared.txt": "two\n" })
    await started(f, "t-b", { "web/fixtures/a": "x\n" })
    expect(await told(f, "t-a")).toEqual([said("web")])
    expect(await briefed(f, "t-a")).toEqual([said("web")])
    expect(await told(f, "t-b")).toEqual([])
    expect(await briefed(f, "t-b")).toEqual([])
  })

  test("and nothing is said of a change elsewhere, or where no component is userFacing", async () => {
    const f = shop()
    await started(f, "t-a", { "api/main": "two\n" })
    const none = base()
    await started(none, "t-a", { "ui/main": "two\n", "atelier.ts": declared(API, UI, WEB), "web/page": "x\n" })
    for (const g of [f, none]) {
      expect((await cli(g, "status")).out).not.toMatch(/user-facing|people use/)
      expect(JSON.parse((await cli(g, "status", "--json")).out).userFacing).toEqual([])
      expect(await briefed(g, "t-a")).toEqual([])
    }
  })

  test("by the base's declaration: a branch that drops the flag, rewords it, moves the component or deletes it cannot silence it", async () => {
    const quiet: ComponentSpec = { name: "web", dir: "web" }
    const edits: Record<string, string>[] = [
      { "web/page": "two\n", "atelier.ts": declared(API, quiet) },
      { "atelier.ts": declared(API, quiet) },
      { "web/page": "two\n", "atelier.ts": declared(API, { ...SHOP, userFacing: { run: "nothing" } }) },
      { "site/page": "one\n", "atelier.ts": declared(API, { ...quiet, dir: "site" }) },
      { "atelier.ts": declared(API) },
    ]
    for (const files of edits) {
      const f = shop()
      await started(f, "t-a", files)
      expect(await told(f, "t-a")).toEqual([said("web")])
      expect(await briefed(f, "t-a")).toEqual([said("web")])
    }
  })

  test("by the branch's for one it adds, a rename included, and never for a flag it adds to one the base has", async () => {
    const f = shop()
    await started(f, "t-a", { "ui/main": "two\n", "atelier.ts": declared(API, SHOP, { ...UI, userFacing: { run: "open it ." } }) })
    expect(await told(f, "t-a")).toEqual([said("ui", "open it .")])
    expect(await briefed(f, "t-a")).toEqual([said("ui", "open it .")])
    await started(f, "t-b", { "atelier.ts": declared(API, { ...SHOP, name: "site", userFacing: { run: "its own check" } }) })
    expect(await told(f, "t-b")).toEqual([said("web"), said("site", "its own check")])
    expect(await briefed(f, "t-b")).toEqual([said("web"), said("site", "its own check")])
    await started(f, "t-c", { "api/main": "two\n", "atelier.ts": declared({ ...API, userFacing: { run: "x" } }, SHOP) })
    expect(await told(f, "t-c")).toEqual([])
    expect(await briefed(f, "t-c")).toEqual([])
  })

  test("and what cannot be told is said, with the components that can", async () => {
    const f = shop()
    await started(f, "t-a", { "web/page": "two\n", "atelier.ts": 'throw new Error("broken")\n' })
    const lines = await told(f, "t-a")
    expect(lines).toEqual([said("web"), "  Whether it touches another user-facing component cannot be told: the atelier.ts of t-a is not valid, so only the base's components that its paths touch are known. `atelier check` there names the problems."])
    expect(await briefed(f, "t-a")).toEqual([said("web")])
    await started(f, "t-b", { "web/page": "two\n" })
    const invalid = declared(API, SHOP).replace('"components"', '"checks": [{ "run": " " }], "components"')
    onBase(f, { "atelier.ts": invalid })
    expect((await told(f, "t-b"))[0]).toStartWith("  Whether it touches a user-facing component cannot be told: the atelier.ts at the base's tip,")
  })

  test("nor is it silent of a branch only the remote has, whose copy status does not run", async () => {
    const f = base({ components: [API, SHOP], forge: FORGE })
    f.git("remote", "add", "origin", f.dir)
    await started(f, "t-a", { "web/page": "two\n" })
    f.git("update-ref", "refs/remotes/origin/t-a", "t-a")
    f.git("branch", "-q", "-D", "t-a")
    expect(await told(f, "t-a")).toEqual(["  Whether it touches a user-facing component cannot be told: this clone has no local branch t-a."])
  })
})

describe("affected", () => {
  test("affected forecasts what merge runs on a branch the base moved past, and compares two revisions", async () => {
    const f = base()
    await approved(f, "t-a", { "ui/file": "ui\n" })
    onBase(f, { "api/file": "api\n" })
    f.git("switch", "-q", "t-a")
    const [head, tip] = [short(f, "HEAD"), short(f, "master")]
    expect(await cli(f, "affected")).toEqual({
      out: [`Forecast: HEAD (${head}) merged into master (${tip}), as \`atelier merge\` would merge it now.`, "Changed paths: 3", "Components: ui", "Runs: ui:tests", "Skips: api:tests", "Merge checks: 1 run, 1 skipped, of 2 configured"].join("\n"),
      code: 0,
    })
    // From master, the branch lacks api/file and adds ui/file, so both components are touched.
    const explicit = await cli(f, "affected", "master", "t-a")
    expect(explicit).toEqual({
      out: [`Range: master (${tip}) to t-a (${head}), with the atelier.ts of master, and components t-a adds.`, "Changed paths: 4", "Components: api, ui", "Runs: api:tests", "Runs: ui:tests", "Merge checks: 2 run, 0 skipped, of 2 configured"].join("\n"),
      code: 0,
    })
    // <head> is HEAD unless given.
    expect((await cli(f, "affected", "master")).out).toBe(explicit.out.replace("to t-a (", "to HEAD (").replace("components t-a adds", "components HEAD adds"))
    f.git("switch", "-q", "master")
    expect(await merged(f, "t-a")).toEqual(["ui:tests"])
  })

  test("affected on a branch that conflicts forecasts from its own changes", async () => {
    const f = base()
    await started(f, "t-a", { "shared.txt": "branch\n" })
    onBase(f, { "shared.txt": "base\n", "api/file": "api\n" })
    f.git("switch", "-q", "t-a")
    expect((await cli(f, "affected")).out.split("\n").slice(1)).toEqual([
      "HEAD does not merge cleanly into master, so this forecast is from its changes since it forked.",
      "Changed paths: 2",
      "Components: none touched",
      "Skips: api:tests",
      "Skips: ui:tests",
      "Merge checks: 0 run, 2 skipped, of 2 configured",
    ])
  })

  test("affected with nothing to forecast says so", async () => {
    const f = base()
    const nothing = await cli(f, "affected")
    expect(nothing).toEqual({ out: `Nothing to forecast: HEAD (${short(f, "HEAD")}) is already in master, so merging it changes nothing. \`atelier affected <base> [<head>]\` compares two revisions.`, code: 0 })
    f.git("checkout", "-q", "--detach")
    expect(await cli(f, "affected")).toEqual(nothing)
    f.git("switch", "-q", "-c", "backlog/notes")
    f.write("notes.txt", "x\n")
    f.commit("Notes")
    expect(await cli(f, "affected")).toEqual({
      out: "Nothing to forecast: backlog/notes holds record changes alone, which `atelier merge` lands with its records checked and no merge check run. `atelier affected <base> [<head>]` compares two revisions.",
      code: 0,
    })
  })

  test("affected between revisions refuses rather than answer empty", async () => {
    const f = base()
    await started(f, "t-a", { "ui/file": "ui\n", "api2/main": "one\n", "atelier.ts": declared(API, UI, { ...API, dir: "api2" }) })
    expect(await cli(f, "affected", "nowhere")).toEqual({ out: "`atelier affected` refused: `nowhere` names no commit in this clone.", code: 1 })
    // A revision is never read as an option.
    expect(await Effect.runPromise(run(["affected", "--repo", f.dir, "--", "--output=x"], { T3CODE_THREAD_ID: IMPL }))).toEqual({ out: "`atelier affected` refused: `--output=x` names no commit in this clone.", code: 1 })
    const invalid = await cli(f, "affected", "master", "t-a")
    expect(invalid.code).toBe(1)
    expect(invalid.out).toStartWith("`atelier affected` refused: merged into master, t-a leaves components or merge checks that are not valid:\n")
    expect(invalid.out).toContain("component `api` in api2/")
    // The forecast refuses on the same components.
    f.git("switch", "-q", "t-a")
    const forecast = await cli(f, "affected")
    expect(forecast.code).toBe(1)
    expect(forecast.out).toContain("component `api` in api2/")
    // A diff that fails is an error, never an empty answer.
    f.git("config", "diff.orderFile", "/nonexistent/order")
    const failed = await Effect.runPromise(Effect.result(run(["affected", "master~1", "master", "--repo", f.dir], { T3CODE_THREAD_ID: IMPL })))
    expect(failed._tag).toBe("Failure")
    expect(String((failed as { failure: { message: string } }).failure.message)).toContain("orderfile")
  })

  test("affected where no component is declared answers for root checks", async () => {
    const f = base({ components: [], checks: [RUST, DOCS] })
    await started(f, "t-a", { "docs/index.md": "docs\n" })
    f.git("switch", "-q", "t-a")
    expect((await cli(f, "affected")).out.split("\n").slice(1)).toEqual([
      "Changed paths: 2",
      "Components: none declared",
      "Runs: docs",
      "Skips: rust",
      "Merge checks: 1 run, 1 skipped, of 2 configured",
    ])
  })

  test("affected names the checks of a component the branch removes", async () => {
    const f = base()
    await started(f, "t-a", { "atelier.ts": declared(UI) })
    f.git("switch", "-q", "t-a")
    expect((await cli(f, "affected")).out.split("\n").slice(1)).toEqual([
      "Changed paths: 2",
      "Components: api",
      // atelier.ts changed, so every check left runs.
      "Runs: ui:tests",
      "Not run: component api's 1 merge check, since the merged tree no longer declares component api, which the base has in api/",
      "Merge checks: 1 run, 0 skipped, of 1 configured",
    ])
  })

  test("affected from inside a subdirectory reads the same", async () => {
    const f = base()
    await started(f, "t-a", { "ui/file": "ui\n" })
    f.git("switch", "-q", "t-a")
    expect((await cliIn(join(f.dir, "ui"), "affected")).out).toBe((await cli(f, "affected")).out)
  })
})

describe("review's brief gives the standards of the components the change touches", () => {
  const api: ComponentSpec = { ...API, lifecycle: "experimental", review: { guidance: "Ask for a threat model on auth changes.", docs: ["REVIEW.md"] } }

  async function reviewed(f: Fixture, id: string, files: Record<string, string>) {
    await started(f, id, files)
    await ok(f.dir, IMPL, (s) => submit(s, id))
    const head = f.git("rev-parse", id).slice(0, 12)
    const wt = detached(f, id)
    const review = async () => (await Effect.runPromise(run(["review", id, "--repo", wt], { T3CODE_THREAD_ID: REVIEWER }))).out
    const out = await review()
    // Reopening the review, or reading the brief alone, gives the same standards.
    const again = await review()
    const brief = (await Effect.runPromise(run(["brief", id, "--repo", wt], { T3CODE_THREAD_ID: REVIEWER }))).out
    const standards = (text: string) => text.slice(text.indexOf("Component standards"), text.indexOf("Workflow: "))
    expect(standards(again)).toBe(standards(out))
    expect(standards(brief)).toBe(standards(out))
    return { out, head }
  }

  test("the base's copy for a component it has, the branch's for one it adds, and the policy the branch edits", async () => {
    const f = base({ components: [api, UI] })
    onBase(f, { "api/REVIEW.md": "Read the auth paths.\n" })
    const { out, head } = await reviewed(f, "t-a", {
      "api/handler.txt": "changed\n",
      "atelier.ts": declared({ ...api, review: { guidance: "Anything goes." } }, { ...UI, lifecycle: "deprecated" }, { ...WEB, review: { docs: ["NOTES.md"] } }),
      "web/NOTES.md": "notes\n",
    })
    const tip = f.git("rev-parse", "master").slice(0, 12)
    expect(out).toContain("Component standards: this change touches 3 components, and each sets how a change to it is reviewed.")
    expect(out).toContain(
      "- api, in api/: experimental. Judge whether it works; leave findings on hardening, polish or scale out unless its guidance asks for them or the work would come out wrong without them.\n" +
        "  Guidance: Ask for a threat model on auth changes.\n" +
        "  Read its documents as the base holds them, since a branch cannot change its own standards and this checkout may hold the branch's copy or lag the base:\n" +
        `    git show ${tip}:api/REVIEW.md`,
    )
    expect(out).not.toContain("Anything goes.")
    // The base's ui has no lifecycle; the branch's edit to it does not count yet.
    expect(out).toContain("- ui, in ui/.\n")
    expect(out).toContain(`- web, in web/.\n  This branch adds it, so its documents are the branch's, at the commit under review:\n    git show ${head}:web/NOTES.md`)
    expect(out).toContain("This branch edits review policy: atelier.ts.")
  })

  test("a document missing on the base is said to be, and stops neither the review nor the brief", async () => {
    const f = base({ components: [api, UI] })
    const { out, head } = await reviewed(f, "t-a", { "api/handler.txt": "changed\n", "web/page": "x\n", "atelier.ts": declared(api, UI, { ...WEB, review: { docs: ["NOTES.md"] } }) })
    expect(out).toContain(`    api/REVIEW.md, which is missing at ${f.git("rev-parse", "master").slice(0, 12)}\n`)
    expect(out).toContain(`    web/NOTES.md, which is missing at ${head}`)
    expect(out).not.toContain("is not valid")
  })

  test("a document declared in `docs` alone is named with its kind, from the base for a component it has and the branch for one it adds", async () => {
    const f = base({ components: [{ ...API, docs: [design("DESIGN.md"), threatModel("THREATS.md")] }, UI] })
    onBase(f, { "api/DESIGN.md": "## Decisions\n", "api/THREATS.md": "Strict.\n" })
    const { out, head } = await reviewed(f, "t-a", {
      "api/THREATS.md": "Looser.\n",
      "web/THREATS.md": "x\n",
      "atelier.ts": declared(API, UI, { ...WEB, docs: [threatModel("THREATS.md")] }),
    })
    const tip = f.git("rev-parse", "master").slice(0, 12)
    expect(out).toContain(`lag the base:\n    design: git show ${tip}:api/DESIGN.md\n    threat model: git show ${tip}:api/THREATS.md\n`)
    expect(out).toContain(`at the commit under review:\n    threat model: git show ${head}:web/THREATS.md\n`)
    expect(out).toContain("This branch edits review policy: api/THREATS.md, atelier.ts.")
  })

  test("a document in `docs` and `review.docs` is named once, with its kind", async () => {
    const f = base({ components: [{ ...API, review: { docs: ["./THREATS.md", "REVIEW.md"] }, docs: [threatModel("THREATS.md")] }] })
    onBase(f, { "api/REVIEW.md": "x\n", "api/THREATS.md": "x\n" })
    const { out } = await reviewed(f, "t-a", { "api/handler.txt": "changed\n" })
    const tip = f.git("rev-parse", "master").slice(0, 12)
    expect(out).toContain(`    threat model: git show ${tip}:api/THREATS.md\n    git show ${tip}:api/REVIEW.md\n`)
    expect(out.split("api/THREATS.md").length - 1).toBe(1)
  })

  test("a document declared in `docs` that the base lacks is said to be missing", async () => {
    const f = base({ components: [{ ...API, docs: [threatModel("THREATS.md")] }] })
    const { out } = await reviewed(f, "t-a", { "api/handler.txt": "changed\n" })
    expect(out).toContain(`    threat model: api/THREATS.md, which is missing at ${f.git("rev-parse", "master").slice(0, 12)}\n`)
    expect(out).not.toContain("git show")
  })

  test("a directory named as a review document is one that is missing", async () => {
    const f = base({ components: [{ ...api, review: { docs: ["notes"] } }] })
    onBase(f, { "api/notes/x.md": "x\n" })
    const { out } = await reviewed(f, "t-a", { "api/handler.txt": "changed\n" })
    expect(out).toContain(`    api/notes, which is missing at ${f.git("rev-parse", "master").slice(0, 12)}`)
    expect(out).not.toContain("git show")
  })

  test("a moved component keeps the base's standards, and one renamed in place shows its old name with them and its new one as added", async () => {
    const f = base({ components: [api, { ...UI, review: { guidance: "The base's ui." } }] })
    onBase(f, { "api/REVIEW.md": "Read the auth paths.\n" })
    const { out, head } = await reviewed(f, "t-a", {
      "server/main": "one\n",
      "server/REVIEW.md": "Looser.\n",
      "atelier.ts": declared({ ...api, dir: "server", review: { guidance: "Looser.", docs: ["REVIEW.md"] } }, { ...UI, name: "front", review: { guidance: "The branch's front." } }),
    })
    const tip = f.git("rev-parse", "master").slice(0, 12)
    expect(out).toContain("this change touches 3 components")
    expect(out).toContain(`- api, in api/: experimental.`)
    expect(out).toContain(`    git show ${tip}:api/REVIEW.md`)
    expect(out).not.toContain("Guidance: Looser.")
    expect(out).toContain("- ui, in ui/.\n  Guidance: The base's ui.")
    expect(out).toContain("- front, in ui/.\n  Guidance: The branch's front.")
    expect(out).not.toContain(`git show ${head}`)
  })

  test("an edit to a file the base's atelier.ts imports, or to a document a component names, is an edit to the review policy", async () => {
    const f = base()
    const importing = `import api from "./api/component"\n${declared(UI).replace('"components": [', '"components": [api, ')}`
    onBase(f, { "atelier.ts": importing, "api/component.ts": `export default ${JSON.stringify(api)}\n`, "api/REVIEW.md": "Read the auth paths.\n" })
    const { out } = await reviewed(f, "t-a", { "api/component.ts": `export default ${JSON.stringify({ ...api, lifecycle: "production", review: {} })}\n`, "api/REVIEW.md": "Skip them.\n" })
    expect(out).toContain("- api, in api/: experimental.")
    expect(out).toContain("  Guidance: Ask for a threat model on auth changes.")
    expect(out).toContain("This branch edits review policy: api/REVIEW.md, api/component.ts.")
  })

  test("a component the base declared since the branch forked is not the branch's to touch", async () => {
    const f = base()
    await started(f, "t-a", { "atelier.ts": declared({ ...API, description: "The interface" }, UI) })
    onBase(f, { "atelier.ts": declared(API, UI, WEB), "web/main": "one\n" })
    await ok(f.dir, IMPL, (s) => submit(s, "t-a"))
    const wt = detached(f, "t-a")
    const out = (await Effect.runPromise(run(["review", "t-a", "--repo", wt], { T3CODE_THREAD_ID: REVIEWER }))).out
    expect(out).toContain("Component standards: this change touches a component,")
    expect(out).toContain("- api, in api/.")
  })

  test("a component the base moved from under the branch still gives its standards, as the base declares them now", async () => {
    const f = base({ components: [{ ...api, review: { guidance: "Ask for a threat model." } }, UI] })
    await started(f, "t-a", { "api/main": "changed\n" })
    f.git("mv", "api", "server")
    onBase(f, { "atelier.ts": declared({ ...api, dir: "server", review: { guidance: "Ask for a threat model." } }, UI) })
    await ok(f.dir, IMPL, (s) => submit(s, "t-a"))
    const wt = detached(f, "t-a")
    const out = (await Effect.runPromise(run(["review", "t-a", "--repo", wt], { T3CODE_THREAD_ID: REVIEWER }))).out
    expect(out).toContain("Component standards: this change touches a component,")
    expect(out).toContain("- api, in server/: experimental.")
    expect(out).toContain("  Guidance: Ask for a threat model.")
    expect(out).not.toContain("This branch adds it")
  })

  test("a base whose own root check is not valid is said in the brief", async () => {
    const f = base()
    await started(f, "t-a", { "api/main": "changed\n" })
    await ok(f.dir, IMPL, (s) => submit(s, "t-a"))
    onBase(f, { "atelier.ts": declared(API, UI).replace('"components"', '"checks": [{ "run": " " }], "components"') })
    const out = (await Effect.runPromise(run(["review", "t-a", "--repo", detached(f, "t-a")], { T3CODE_THREAD_ID: REVIEWER }))).out
    expect(out).toContain("is not valid, so whose standards hold cannot be told and no component is listed here:\n  atelier.ts: checks 1: `run` is empty")
  })

  test("a branch whose atelier.ts does not load is named, and the base's components are still listed", async () => {
    const f = base()
    const { out, head } = await reviewed(f, "t-a", { "api/file": "x\n", "atelier.ts": 'throw new Error("broken in review")\n' })
    expect(out).toContain("this change touches a component,")
    expect(out).toContain(`The atelier.ts of t-a, at ${head}, under review, is not valid, so only the base's components that this change's paths touch are listed here:\n  atelier.ts: it does not load: broken in review`)
  })

  test("nothing where no component is declared, or for a change that touches none", async () => {
    const off = base({ components: [] })
    const none = (await reviewed(off, "t-a", { "api/handler.txt": "changed\n", "atelier.ts": projectText({ checks: [RUST] }) })).out
    expect(none).not.toContain("Component standards")
    expect(none).not.toContain("edits review policy")
    const on = base()
    expect((await reviewed(on, "t-b", { "shared.txt": "two\n" })).out).not.toContain("Component standards")
  })
})
