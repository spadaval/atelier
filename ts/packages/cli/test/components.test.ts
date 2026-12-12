// `check`'s and `check --staged`'s component descriptors, `status`'s
// forecast on an approved item and `affected`, through the CLI. Ported from
// crates/atelier-cli/tests/affected.rs and the forecast cases of
// crates/atelier-cli/tests/scoped_checks.rs, with `check`'s descriptor cases
// from crates/atelier-cli/tests (check and pre-commit). Each forecast is
// compared with what `merge` then runs.
import { afterEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { claim, itemPath, openReview, submit, verdict } from "@atelier/core"
import { merge } from "@atelier/delivery"
import { Fixture } from "../../core/test/fixture.ts"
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
const descriptor = (name: string, more = "") => `schema_version = 3\nname = "${name}"\n${more}`
const check = (name: string, run: string, more = "") => `\n[[merge_check]]\nname = "${name}"\nrun = ${JSON.stringify(run)}\n${more}`

/** A base with `components = true` (unless off) and components `api` and `ui`, each with a check `tests`, and shared.txt. */
function base(opts: { components?: boolean; config?: string } = {}) {
  const f = new Fixture(`schema_version = 3\nslug = "t"\nbase_branch = "master"\n${opts.components === false ? "" : "components = true\n"}${opts.config ?? ""}`)
  fixtures.push(f)
  f.git("config", "atelier.base", "master")
  f.mission("t-m", { lead: "lead-thread" })
  if (opts.components !== false) for (const name of ["api", "ui"]) f.write(`${name}/atelier-component.toml`, descriptor(name) + check("tests", "true"))
  f.write("shared.txt", "one\n")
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

describe("check reads the checkout's descriptors, check --staged the index's, check --at a revision's", () => {
  test("a descriptor that does not validate fails check by its path, tracked or not yet added", async () => {
    const f = base()
    expect(await cli(f, "check")).toEqual({ out: "Every record reads.\nEvery component descriptor in the checkout validates (2 components).", code: 0 })
    // Not yet added: the checkout's copy counts, the index's does not hold it.
    f.write("web/atelier-component.toml", descriptor("ui"))
    const c = await cli(f, "check")
    expect(c.code).toBe(1)
    expect(c.out).toContain("Component descriptors in the checkout that are not valid:\n  ui/atelier-component.toml: name: `ui` names the components in ui and web; each component's name is unique")
    expect(await cli(f, "check", "--staged")).toEqual({ out: "Every component descriptor in the index validates (2 components).", code: 0 })
    // Staged, the index fails too; fixed in the checkout alone, only the index does.
    f.git("add", "web")
    expect((await cli(f, "check", "--staged")).code).toBe(1)
    f.write("web/atelier-component.toml", descriptor("web"))
    expect((await cli(f, "check")).code).toBe(0)
    const staged = await cli(f, "check", "--staged", "--json")
    expect(staged.code).toBe(1)
    expect(JSON.parse(staged.out).descriptors.problems.map((p: { file: string }) => p.file)).toEqual(["ui/atelier-component.toml", "web/atelier-component.toml"])
    // A revision's descriptors are read from its commit, whatever the checkout holds.
    expect((await cli(f, "check", "--at", "master")).code).toBe(0)
    f.git("add", "web")
    f.commit("Add web")
    f.write("web/atelier-component.toml", descriptor("ui"))
    expect((await cli(f, "check", "--at", "master")).code).toBe(0)
    expect((await cli(f, "check")).code).toBe(1)
  })

  test("a descriptor that is a symbolic link, or whose document is missing, is named and never skipped", async () => {
    const f = base()
    mkdirSync(join(f.dir, "link"))
    symlinkSync("../api/atelier-component.toml", join(f.dir, "link/atelier-component.toml"))
    f.write("docs/atelier-component.toml", descriptor("docs", '[review]\ndocs = ["REVIEW.md"]\n'))
    const c = await cli(f, "check", "--json")
    expect(c.code).toBe(1)
    const problems: { file: string; message: string }[] = JSON.parse(c.out).descriptors.problems
    expect(problems.map((p) => p.file)).toEqual(["docs/atelier-component.toml", "link/atelier-component.toml"])
    expect(problems[1]!.message).toBe("the descriptor is not a regular file")
  })

  test("check --staged reads the index a relative GIT_INDEX_FILE names as Git itself resolves it, from the root or a subdirectory (1-9rjb.1)", async () => {
    const f = base()
    f.write("api/atelier-component.toml", descriptor("Bad"))
    f.git("add", "api")
    const saved = process.env.GIT_INDEX_FILE
    const gitLists = (dir: string) => Bun.spawnSync(["git", "ls-files", "--full-name", "--", ":/api"], { cwd: dir, env: { ...process.env } }).stdout.toString().trim()
    try {
      // Git resolves a relative GIT_INDEX_FILE from the checkout's root, wherever it runs, so `.git/index` names the index from api/ too.
      for (const [dir, index] of [[f.dir, ".git/index"], [join(f.dir, "api"), ".git/index"], [join(f.dir, "api"), "../.git/index"]] as const) {
        process.env.GIT_INDEX_FILE = index
        const c = await cliIn(dir, "check", "--staged")
        const listed = gitLists(dir).includes("api/atelier-component.toml")
        // Whatever index Git reads there is the one validated: the broken descriptor fails exactly where Git lists it.
        expect([dir, index, c.code]).toEqual([dir, index, listed ? 1 : 0])
        if (listed) expect(c.out).toContain("api/atelier-component.toml: name:")
      }
      process.env.GIT_INDEX_FILE = ".git/index"
      expect((await cliIn(join(f.dir, "api"), "check", "--staged")).code).toBe(1)
    } finally {
      if (saved === undefined) delete process.env.GIT_INDEX_FILE
      else process.env.GIT_INDEX_FILE = saved
    }
  })

  test("a deleted path whose name reads like a non-UTF-8 one hides no descriptor (1-9rjb.2)", async () => {
    const f = base()
    // Literal backslash, x, f, f: the escaped display of the byte 0xff.
    f.write("bad-\\xff/atelier-component.toml", descriptor("bad"))
    f.commit("Add bad")
    rmSync(join(f.dir, "bad-\\xff"), { recursive: true })
    const odd = Buffer.concat([Buffer.from(f.dir + "/bad-"), Buffer.from([0xff])])
    mkdirSync(odd)
    writeFileSync(Buffer.concat([odd, Buffer.from("/atelier-component.toml")]), "not toml")
    const c = await cli(f, "check")
    expect(c.code).toBe(1)
    expect(c.out).toContain("bad-\\xff/atelier-component.toml: the descriptor's path is not UTF-8, so no component can be read from it: rename its directory")
  })

  test("the caller's literal pathspec mode hides no descriptor from check or check --staged (2-wafc.3)", async () => {
    const f = base()
    f.write("api/atelier-component.toml", descriptor("Bad"))
    f.git("add", "api")
    const saved = process.env.GIT_LITERAL_PATHSPECS
    process.env.GIT_LITERAL_PATHSPECS = "1"
    try {
      for (const dir of [f.dir, join(f.dir, "api")])
        for (const args of [["check"], ["check", "--staged"]]) {
          const c = await cliIn(dir, ...args)
          expect([dir, ...args, c.code]).toEqual([dir, ...args, 1])
          expect(c.out).toContain("api/atelier-component.toml: name:")
        }
    } finally {
      if (saved === undefined) delete process.env.GIT_LITERAL_PATHSPECS
      else process.env.GIT_LITERAL_PATHSPECS = saved
    }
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

  test("root check paths select with components off", async () => {
    const f = base({ components: false, config: check("rust", "true", 'paths = ["crates/**"]\n') + check("docs", "true", 'cwd = "docs"\npaths = ["docs/**"]\n') })
    onBase(f, { "docs/index.md": "docs\n" })
    await approved(f, "t-a", { "docs/index.md": "more docs\n" })
    expect(await forecast(f, "t-a")).toEqual(["`atelier merge` runs these merge checks on the tree merging makes:", "  docs", "It skips 1 merge check, since the branch changes no file it watches: `rust`."])
    expect(await merged(f, "t-a")).toEqual(["docs"])
  })

  test("a moved component runs from its new place and a deleted one is said not to run", async () => {
    const f = base()
    await approved(f, "t-a", {})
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
      "It does not run component `api`'s 1 merge check: the merged tree no longer holds component `api` at api/atelier-component.toml.",
    ])
    expect(await merged(f, "t-a")).toEqual(["ui:tests"])
  })

  test("descriptors the merge would refuse are said, and merge refuses them", async () => {
    const f = base()
    await approved(f, "t-a", { "web/atelier-component.toml": descriptor("ui") })
    const said = await forecast(f, "t-a")
    expect(said[0]).toBe("`atelier merge` refuses as things stand: merged into master, the branch leaves component descriptors or merge checks that are not valid:")
    expect(said.slice(1)).toEqual([
      "  ui/atelier-component.toml: name: `ui` names the components in ui and web; each component's name is unique",
      "  web/atelier-component.toml: name: `ui` names the components in ui and web; each component's name is unique",
    ])
    const r = await Effect.runPromise(Effect.result(merge(f.dir, IMPL, { branch: "t-a" })))
    expect(r._tag).toBe("Failure")
  })

  test("the base's policy judges the forecast, so a branch cannot turn its checks off", async () => {
    const f = base()
    await approved(f, "t-a", { ".atelier/config.toml": 'schema_version = 3\nslug = "t"\nbase_branch = "master"\n', "ui/atelier-component.toml": descriptor("ui") })
    // The configuration changed, so every check runs, and ui's is the base's, which the branch dropped.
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
      out: [`Range: master (${tip}) to t-a (${head}), with the config and components of master, and components t-a adds.`, "Changed paths: 4", "Components: api, ui", "Runs: api:tests", "Runs: ui:tests", "Merge checks: 2 run, 0 skipped, of 2 configured"].join("\n"),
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
    await started(f, "t-a", { "ui/file": "ui\n", "api2/atelier-component.toml": descriptor("api") + check("tests", "true") })
    expect(await cli(f, "affected", "nowhere")).toEqual({ out: "`atelier affected` refused: `nowhere` names no commit in this clone.", code: 1 })
    // A revision is never read as an option.
    expect(await Effect.runPromise(run(["affected", "--repo", f.dir, "--", "--output=x"], { T3CODE_THREAD_ID: IMPL }))).toEqual({ out: "`atelier affected` refused: `--output=x` names no commit in this clone.", code: 1 })
    const invalid = await cli(f, "affected", "master", "t-a")
    expect(invalid.code).toBe(1)
    expect(invalid.out).toStartWith("`atelier affected` refused: merged into master, the branch leaves component descriptors or merge checks that are not valid:\n")
    expect(invalid.out).toContain("api2/atelier-component.toml")
    // The forecast refuses on the same descriptors.
    f.git("switch", "-q", "t-a")
    const forecast = await cli(f, "affected")
    expect(forecast.code).toBe(1)
    expect(forecast.out).toContain("api2/atelier-component.toml")
    // A diff that fails is an error, never an empty answer.
    f.git("config", "diff.orderFile", "/nonexistent/order")
    const failed = await Effect.runPromise(Effect.result(run(["affected", "master~1", "master", "--repo", f.dir], { T3CODE_THREAD_ID: IMPL })))
    expect(failed._tag).toBe("Failure")
    expect(String((failed as { failure: { message: string } }).failure.message)).toContain("orderfile")
  })

  test("affected without components answers for root checks", async () => {
    const f = base({ components: false, config: check("rust", "true", 'paths = ["crates/**"]\n') + check("docs", "true", 'paths = ["docs/**"]\n') })
    await started(f, "t-a", { "docs/index.md": "docs\n" })
    f.git("switch", "-q", "t-a")
    expect((await cli(f, "affected")).out.split("\n").slice(1)).toEqual([
      "Changed paths: 2",
      "Components: not enabled, since master's .atelier/config.toml does not set components = true",
      "Runs: docs",
      "Skips: rust",
      "Merge checks: 1 run, 1 skipped, of 2 configured",
    ])
  })

  test("affected names the checks of a component the branch removes", async () => {
    const f = base()
    await started(f, "t-a", {})
    const wt = detached(f, "t-a")
    Bun.spawnSync(["git", "switch", "-q", "t-a"], { cwd: wt })
    Bun.spawnSync(["git", "rm", "-q", "api/atelier-component.toml"], { cwd: wt })
    Bun.spawnSync(["git", "commit", "-qm", "Remove api"], { cwd: wt })
    f.git("worktree", "remove", "--force", wt)
    f.git("switch", "-q", "t-a")
    expect((await cli(f, "affected")).out.split("\n").slice(1)).toEqual([
      "Changed paths: 2",
      "Components: api",
      "Skips: ui:tests",
      "Not run: component api's 1 merge check, since the merged tree no longer holds component api at api/atelier-component.toml",
      "Merge checks: 0 run, 1 skipped, of 1 configured",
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
  const api = descriptor("api", 'lifecycle = "experimental"\n') + check("tests", "true") + '\n[review]\nguidance = "Ask for a threat model on auth changes."\ndocs = ["REVIEW.md"]\n'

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
    const f = base()
    onBase(f, { "api/atelier-component.toml": api, "api/REVIEW.md": "Read the auth paths.\n" })
    const { out, head } = await reviewed(f, "t-a", {
      "api/handler.txt": "changed\n",
      "ui/atelier-component.toml": descriptor("ui", 'lifecycle = "deprecated"\n') + check("tests", "true"),
      "web/atelier-component.toml": descriptor("web", '\n[review]\ndocs = ["NOTES.md"]\n'),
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
    // The base's ui has no lifecycle; the branch's edit to it does not count yet.
    expect(out).toContain("- ui, in ui/.\n")
    expect(out).toContain(`- web, in web/.\n  This branch adds it, so its documents are the branch's, at the commit under review:\n    git show ${head}:web/NOTES.md`)
    expect(out).toContain("This branch edits review policy: ui/atelier-component.toml.")
  })

  test("nothing without components = true, or for a change that touches no component", async () => {
    const off = base({ components: false })
    onBase(off, { "api/atelier-component.toml": api, "api/REVIEW.md": "x\n" })
    expect((await reviewed(off, "t-a", { "api/handler.txt": "changed\n" })).out).not.toContain("Component standards")
    const on = base()
    expect((await reviewed(on, "t-b", { "shared.txt": "two\n" })).out).not.toContain("Component standards")
  })
})
