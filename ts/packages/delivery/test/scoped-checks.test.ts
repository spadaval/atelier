// Component-scoped merge checks through `merge`, in disposable repositories,
// ported from crates/atelier-cli/tests/scoped_checks.rs. The `components`
// setting, the root checks and the descriptors that judge a merge are the
// base tip's, as core resolves the base; the merged tree's descriptors are
// validated on every merge and run only for a component the branch adds,
// moves or renames. Every refusal leaves the base where it was.
import { afterEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { mkdirSync, symlinkSync } from "node:fs"
import { join } from "node:path"
import { claim, itemPath, openReview, submit, verdict } from "@atelier/core"
import { type Merged, merge } from "../src/index.ts"
import { Fixture, projectText } from "../../core/test/fixture.ts"
import type { ProjectDefinition } from "../../core/src/define.ts"
import { commitOn, detached, ok, withBody, writeFile } from "../../core/test/harness.ts"

const fixtures: Fixture[] = []
afterEach(() => {
  for (const f of fixtures.splice(0)) f.dispose()
})

const IMPL = "impl-thread"
const REVIEWER = "reviewer-thread"
const LEAD = "lead-thread"
const summary = "## Summary\n\nI read the change and ran its tests.\n"
const body = "## Goal\n\nDo it.\n\n## Ready for review\n\n- [x] It works.\n\n## Scope\n\nThis.\n\n## Report\n\nIt works.\n"

const descriptor = (name: string, more = "") => `schema_version = 3\nname = "${name}"\n${more}`
const check = (name: string, run: string, more = "") => `\n[[merge_check]]\nname = "${name}"\nrun = ${JSON.stringify(run)}\n${more}`

const policy = (over: Partial<ProjectDefinition> = {}): Partial<ProjectDefinition> => ({ components: true, checks: [ROOT], ...over })
const ROOT = { name: "root", run: "true" }

/**
 * A base with `components` set as given, the root check `root`, and three
 * components: `api` (a setup that leaves a marker its check reads), `ui`
 * (a check that needs ui/ui.txt) and `docs` (a check that only runs for
 * docs/**.md, and fails).
 */
function fixture(opts: { components?: boolean; base?: (f: Fixture) => void } = {}) {
  const f = new Fixture(policy({ components: opts.components !== false }))
  fixtures.push(f)
  f.mission("t-m", { lead: LEAD })
  f.write("api/atelier-component.toml", descriptor("api", 'setup = ["touch .setup-ran"]\n') + check("tests", "test -f .setup-ran"))
  f.write("api/main.rs", "fn main() {}\n")
  f.write("ui/atelier-component.toml", descriptor("ui") + check("tests", "test -f ui.txt"))
  f.write("docs/atelier-component.toml", descriptor("docs") + check("prose", "false", 'paths = ["docs/**/*.md"]\n'))
  opts.base?.(f)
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

  test("a change to the configuration runs every check, and one to a descriptor every check of its component", async () => {
    const f = fixture()
    await approved(f, "t-a", { "atelier.ts": f.config + "\n" })
    const all = await refused(f, IMPL, "t-a")
    // docs:prose fails, so it ran though no docs file changed.
    expect(all.message).toContain("merge check `docs:prose`")
    await approved(f, "t-b", { "docs/atelier-component.toml": descriptor("docs") + check("prose", "false", 'paths = ["docs/**/*.md"]\n') + "\n" })
    const own = await refused(f, IMPL, "t-b")
    expect(own.message).toContain("merge check `docs:prose`")
    expect(own.message).not.toContain("`ui:tests`")
  })

  test("with components off, root checks run and the descriptors stay dormant but are still validated", async () => {
    const f = fixture({ components: false })
    await approved(f, "t-a", { "docs/guide.md": "words\n" })
    const m = await landed(f, IMPL, "t-a")
    expect(outcomes(m)).toEqual([["root", "passed"]])
    expect(m.skipped).toEqual([])
    await approved(f, "t-b", { "ui/atelier-component.toml": descriptor("api") })
    const r = await refused(f, LEAD, "t-b", "everything: lead's call")
    expect(r.reasons).toEqual(["refused:invalid input:implementer", "refused:invalid input:implementer"])
    expect(r.message).toContain("api/atelier-component.toml: name: `api` names the components in api and ui; each component's name is unique")
  })

  test("with nothing selected no check runs and no checkout is made", async () => {
    const f = fixture({ base: (f) => f.write("atelier.ts", projectText(policy({ checks: [{ ...ROOT, paths: ["src/**"] }] }))) })
    await approved(f, "t-a", { "README.md": "hello\n" })
    const m = await landed(f, IMPL, "t-a")
    expect(m.checks).toEqual([])
    expect(m.skipped).toEqual(["root", "api:tests", "docs:prose", "ui:tests"])
    expect(m.said).toStartWith("No merge check watches what changed.")
  })
})

describe("the base's descriptors judge the merge", () => {
  test("a branch cannot loosen an existing component's checks, but a component it adds runs its own", async () => {
    const f = fixture({ base: (f) => f.write("ui/atelier-component.toml", descriptor("ui") + check("tests", "false")) })
    // The branch rewrites ui's check to pass and drops its paths; the base's still runs, and fails.
    await approved(f, "t-a", { "ui/atelier-component.toml": descriptor("ui") + check("tests", "true"), "web/atelier-component.toml": descriptor("web") + check("build", "test -f page.html"), "web/page.html": "<p>\n" })
    const r = await refused(f, IMPL, "t-a")
    expect(r.message).toContain("merge check `ui:tests` (false) failed on the merged tree")
    expect(r.message).not.toContain("web:build")
    // The lead passes it by name; the added component's check ran and passed.
    const m = await landed(f, LEAD, "t-a", "ui:tests: being rewritten in t-b")
    expect(outcomes(m)).toEqual([
      ["root", "passed"],
      ["ui:tests", "failed"],
      ["web:build", "passed"],
    ])
  })

  test("a component moved keeping its name runs from its new place, and a deleted one is said not to run", async () => {
    const f = fixture()
    await approved(f, "t-a", { "ui/ui.txt": "ui\n" })
    onBranch(f, "t-a", (git) => {
      git("mv", "ui", "front")
      git("rm", "-rq", "docs")
    })
    const m = await landed(f, IMPL, "t-a")
    // ui's check runs from front/, as the merged tree describes it, and finds front/ui.txt.
    expect(outcomes(m)).toEqual([
      ["root", "passed"],
      ["ui:tests", "passed"],
    ])
    expect(m.gone).toEqual([{ name: "docs", descriptor: "docs/atelier-component.toml", checks: 1 }])
    expect(m.said).toContain("It did not run component `docs`'s 1 merge check: the merged tree no longer holds component `docs` at docs/atelier-component.toml.")
    expect(lastMessage(f)).toContain("These components left the merged tree, so their merge checks did not run:\n- docs (docs/atelier-component.toml)")
  })

  test("a component renamed in place is said to leave, and runs under its new name", async () => {
    const f = fixture()
    await approved(f, "t-a", { "ui/atelier-component.toml": descriptor("front") + check("tests", "true") })
    const m = await landed(f, IMPL, "t-a")
    expect(outcomes(m)).toEqual([
      ["root", "passed"],
      ["front:tests", "passed"],
    ])
    expect(m.gone).toEqual([{ name: "ui", descriptor: "ui/atelier-component.toml", checks: 1 }])
  })

  test("two branches that each add a component of one name cannot both land", async () => {
    const f = fixture()
    await approved(f, "t-a", { "web/atelier-component.toml": descriptor("web") })
    await approved(f, "t-b", { "site/atelier-component.toml": descriptor("web") })
    await landed(f, IMPL, "t-a")
    const r = await refused(f, IMPL, "t-b")
    expect(r.message).toContain("merged into master, t-b leaves component descriptors or merge checks that are not valid: site/atelier-component.toml: name: `web` names the components in site and web")
  })

  test("base descriptors that do not validate refuse every merge, for the human, records branches included", async () => {
    const f = fixture({ base: (f) => f.write("ui/atelier-component.toml", descriptor("ui", "owner = 1\n")) })
    await approved(f, "t-a", { "api/lib.rs": "x\n" })
    const r = await refused(f, LEAD, "t-a", "everything: lead's call")
    expect(r.reasons).toContain("refused:invalid input:implementer")
    expect(r.message).toContain("ui/atelier-component.toml: unknown field `owner`")
    // A backlog branch only files a record, and is still refused: the merged tree holds the base's broken descriptor.
    f.git("branch", "backlog/notes")
    commitOn(f, "backlog/notes", { ".atelier/items/t-n/item.md": (await import("../../core/test/fixture.ts")).itemText("t-n") }, "File t-n")
    const b = await refused(f, IMPL, "backlog/notes")
    expect(b.message).toContain("unknown field `owner`")
  })

  test("with components on, base descriptors that do not read are the human's to fix", async () => {
    // Valid alone, but the merged tree drops ui, so only the base's catalog is wrong.
    const f = fixture({ base: (f) => f.write("ui/atelier-component.toml", descriptor("ui", 'watch = ["/abs"]\n')) })
    await approved(f, "t-a", { "api/lib.rs": "x\n" })
    onBranch(f, "t-a", (git) => git("rm", "-rq", "ui"))
    const r = await refused(f, LEAD, "t-a", "everything: lead's call")
    expect(r.reasons).toEqual(["refused:invalid input:human"])
    expect(r.message).toContain("master's component descriptors are not valid, so which component checks run cannot be told: ui/atelier-component.toml: watch: `/abs` is not a glob")
  })

  test("a branch that turns components off in its configuration is still judged by the base's components", async () => {
    const f = fixture({ base: (f) => f.write("ui/atelier-component.toml", descriptor("ui") + check("tests", "false")) })
    await approved(f, "t-a", { "atelier.ts": projectText(policy({ components: false })) })
    const r = await refused(f, IMPL, "t-a")
    expect(r.message).toContain("merge check `ui:tests` (false) failed")
  })

  test("a descriptor is code, so a records branch cannot change one", async () => {
    const f = fixture()
    f.git("branch", "backlog/loosen")
    commitOn(f, "backlog/loosen", { "ui/atelier-component.toml": descriptor("ui") }, "Drop ui's check")
    const r = await refused(f, "human", "backlog/loosen", "code: human's call")
    expect(r.reasons).toContain("refused:code:implementer")
  })

  test("identities two checks share are refused before any check runs", async () => {
    const f = fixture({ base: (f) => f.write("web/atelier-component.toml", descriptor("web") + check("x", "false")) })
    await approved(f, "t-a", { "api/atelier-component.toml": descriptor("api", 'setup = ["touch .setup-ran"]\n') + check("tests", "test -f .setup-ran") + '\n[[merge_check]]\nrun = "tests"\n' })
    const r = await refused(f, IMPL, "t-a")
    expect(r.message).toContain("`tests` names another check too")
    // web's failing check was selected by nothing, and no check ran.
    expect(r.message).not.toContain("failed on the merged tree")
    const f2 = fixture({ base: (f) => f.write("atelier.ts", projectText(policy({ checks: [ROOT, { run: "api:setup" }] }))) })
    await approved(f2, "t-a", { "api/lib.rs": "x\n" })
    const c = await refused(f2, IMPL, "t-a")
    expect(c.message).toContain("`api:setup` is also a component check's or setup's identity")
    expect(c.message).not.toContain("failed on the merged tree")
  })
})

describe("failures by name", () => {
  test("a failed setup stops its component's checks, and only a reason naming it passes it", async () => {
    const f = fixture({ base: (f) => f.write("api/atelier-component.toml", descriptor("api", 'setup = ["true", "false", "touch .setup-ran"]\n') + check("tests", "test -f .setup-ran")) })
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
    const f = fixture({ base: (f) => f.write("atelier.ts", projectText(policy({ checks: [ROOT, { run: "echo ui:tests" }] }))) })
    await approved(f, "t-a", { "ui/readme.md": "ui\n" })
    expect((await refused(f, LEAD, "t-a", "echo ui:tests: flaky")).reasons).toContain("refused:not a rule:lead")
    await landed(f, LEAD, "t-a", "ui:tests: ui.txt lands in t-b")
  })

  test("a check whose directory is missing or links out of the merged tree fails by name", async () => {
    const f = fixture({ base: (f) => f.write("ui/atelier-component.toml", descriptor("ui") + check("gone", "true", 'cwd = "missing"\n') + check("out", "true", 'cwd = "link"\n')) })
    await approved(f, "t-a", { "ui/ui.txt": "ui\n" })
    onBranch(f, "t-a", (_git, dir) => symlinkSync("../..", join(dir, "ui/link")))
    const r = await refused(f, IMPL, "t-a")
    expect(r.message).toContain("merge check `ui:gone` (true) failed on the merged tree: its directory ui/missing is not in the merged tree")
    expect(r.message).toContain("merge check `ui:out` (true) failed on the merged tree: its directory ui/link leads outside the merged tree")
  })

  test("a component whose directory starts with U+FEFF runs its checks there", async () => {
    const f = fixture({ base: (f) => f.write("\uFEFFweb/atelier-component.toml", descriptor("web") + check("t", "test -f page.html")) })
    await approved(f, "t-a", { "\uFEFFweb/page.html": "<p>\n" })
    const m = await landed(f, IMPL, "t-a")
    expect(outcomes(m)).toEqual([
      ["root", "passed"],
      ["web:t", "passed"],
    ])
  })

  test("a submodule pointer hidden by .gitmodules still selects its component", async () => {
    const f = fixture({
      base: (f) => {
        f.write("vendor/atelier-component.toml", descriptor("vendor") + check("pinned", "false"))
        f.write(".gitmodules", '[submodule "lib"]\n\tpath = vendor/lib\n\turl = ./lib\n\tignore = all\n')
      },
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
