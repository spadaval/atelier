// What the `atelier.ts` of a checkout and of its index declares, which `check`
// and `check --staged` validate, and the forecast `status` and `affected`
// give. The cases are those the descriptor files' tests had, against
// components declared in `atelier.ts` or a file it imports.
import { afterEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { Git, checkoutFiles, indexFiles, loadProject, treeFiles } from "@atelier/core"
import type { ProjectDefinition } from "../../core/src/define.ts"
import { ownText, projectText } from "../../core/test/fixture.ts"
import { type Declares, type Forecast, type Selection, catalogIn, forecast, problemLine, readablePolicy, select, selectedIds } from "../src/index.ts"

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const ENV = { ...process.env, GIT_AUTHOR_NAME: "b", GIT_AUTHOR_EMAIL: "b@b", GIT_COMMITTER_NAME: "b", GIT_COMMITTER_EMAIL: "b@b" }

function sh(repo: string, ...args: string[]): string {
  const p = Bun.spawnSync(["git", ...args], { cwd: repo, env: ENV, stdout: "pipe", stderr: "pipe" })
  if (!p.success) throw new Error(`git ${args.join(" ")}: ${p.stderr.toString()}`)
  return p.stdout.toString().trim()
}

function put(repo: string, path: string, text: string) {
  mkdirSync(dirname(join(repo, path)), { recursive: true })
  writeFileSync(join(repo, path), ownText(repo, path, text))
}

function commit(repo: string, message: string): string {
  sh(repo, "add", "-A")
  sh(repo, "commit", "-qm", message)
  return sh(repo, "rev-parse", "HEAD")
}

/** An `atelier.ts` that imports each component from a file in its directory. */
const importing = (...dirs: string[]) =>
  `import { defineProject } from "atelier"\n${dirs.map((d, i) => `import c${i} from "./${d}/component"\n`).join("")}\nexport default defineProject({ slug: "t", base: "main", components: [${dirs.map((_, i) => `c${i}`).join(", ")}] })\n`
const declaration = (name: string, dir: string, docs: string[] = []) => `import { component } from "atelier"\n\nexport default component(${JSON.stringify({ name, dir, review: { docs } })})\n`

/** A repository whose one commit declares the component `desk`, in a file of its own. */
function repository(): string {
  const repo = mkdtempSync(join(tmpdir(), "atelier-places-"))
  dirs.push(repo)
  sh(repo, "init", "-q", "-b", "main")
  put(repo, "atelier.ts", importing("desk"))
  put(repo, "desk/component.ts", declaration("desk", "desk", ["REVIEW.md"]))
  put(repo, "desk/REVIEW.md", "Review it.\n")
  commit(repo, "desk")
  return repo
}

const TRUSTED = { ATELIER_TRUST_EXTENSIONS: "1" }
const run = <A>(e: Effect.Effect<A, unknown>) => Effect.runPromise(e)
const inPlace = (repo: string, files: typeof checkoutFiles) => {
  const git = new Git(repo)
  return run(files(git).pipe(Effect.flatMap((f) => catalogIn(git, null, f, TRUSTED))))
}
const inCheckout = (repo: string) => inPlace(repo, checkoutFiles)
const inIndex = (repo: string) => inPlace(repo, (git) => indexFiles(git).pipe(Effect.map((f) => f!)))

function names(d: Declares | undefined): string[] {
  if (!d || !("catalog" in d)) throw new Error(`not valid: ${d?.problems.map(problemLine).join("\n") ?? "no atelier.ts"}`)
  return d.catalog.components.map((c) => c.name)
}

function said(d: Declares | undefined): string[] {
  if (!d || "catalog" in d) throw new Error("it is valid")
  return d.problems.map(problemLine)
}

const gone = (path: string) => [`atelier.ts: it does not load: local import "./${path}/component" from atelier.ts does not exist in the checkout`]

describe("a checkout's atelier.ts and its index's", () => {
  test("a checkout is read as it stands and its index as staged", async () => {
    const repo = repository()
    // Untracked and not ignored counts; ignored does not, since no commit would hold it.
    put(repo, "atelier.ts", importing("api"))
    put(repo, "api/component.ts", declaration("api", "api"))
    expect(names(await inCheckout(repo))).toEqual(["api"])
    put(repo, ".gitignore", "build/\n")
    put(repo, "build/component.ts", declaration("build", "build"))
    put(repo, "atelier.ts", importing("build"))
    expect(said(await inCheckout(repo))).toEqual(gone("build"))
    // The index still declares desk, and api only once staged.
    put(repo, "atelier.ts", importing("api", "desk"))
    expect(names(await inIndex(repo))).toEqual(["desk"])
    sh(repo, "add", "api", "atelier.ts")
    expect(names(await inIndex(repo))).toEqual(["api", "desk"])
    // Staged broken, the checkout fixed: each reads its own.
    put(repo, "api/component.ts", declaration("Bad", "api"))
    sh(repo, "add", "api")
    put(repo, "api/component.ts", declaration("api", "api"))
    expect(said(await inIndex(repo))[0]).toContain("`Bad` is not a slug")
    expect(names(await inCheckout(repo))).toEqual(["api", "desk"])
    // Tracked and deleted does not count, whether a review document or an import.
    unlinkSync(join(repo, "desk/REVIEW.md"))
    expect(said(await inCheckout(repo))[0]).toContain("desk/REVIEW.md, which is not a file")
    unlinkSync(join(repo, "desk/component.ts"))
    expect(said(await inCheckout(repo))).toEqual(gone("desk"))
    unlinkSync(join(repo, "atelier.ts"))
    expect(await inCheckout(repo)).toBeUndefined()
  })

  test("a directory whose files are all deleted from the checkout is no directory of it", async () => {
    const repo = repository()
    put(repo, "atelier.ts", projectText({ base: "main", components: [{ name: "desk", dir: "desk" }] }))
    unlinkSync(join(repo, "desk/REVIEW.md"))
    expect(names(await inCheckout(repo))).toEqual(["desk"])
    unlinkSync(join(repo, "desk/component.ts"))
    expect(said(await inCheckout(repo))).toEqual(["atelier.ts: component `desk` in desk/: dir: the tree has no directory desk/"])
  })

  test("a checkout is read from its root, wherever in it the reader starts", async () => {
    const repo = repository()
    expect(names(await inCheckout(join(repo, "desk")))).toEqual(["desk"])
    expect(names(await inIndex(join(repo, "desk")))).toEqual(["desk"])
  })

  test("a file that is a symbolic link is refused in the checkout, and staged though its target parses", async () => {
    const repo = repository()
    put(repo, "real.ts", declaration("desk", "desk"))
    unlinkSync(join(repo, "desk/component.ts"))
    symlinkSync("../real.ts", join(repo, "desk/component.ts"))
    const line = (where: string) => [`atelier.ts: it does not load: local import "./desk/component" from atelier.ts resolves to symbolic link desk/component.ts ${where}, which is refused`]
    expect(said(await inCheckout(repo))).toEqual(line("in the checkout"))
    sh(repo, "add", "-A")
    expect(said(await inIndex(repo))).toEqual(line("in the index"))
  })

  test("a path that is not UTF-8 is passed over", async () => {
    const repo = repository()
    writeFileSync(Buffer.concat([Buffer.from(join(repo, "notes-")), Buffer.from([0xff]), Buffer.from(".txt")]), "x")
    expect(names(await inCheckout(repo))).toEqual(["desk"])
    sh(repo, "add", "-A")
    expect(names(await inIndex(repo))).toEqual(["desk"])
  })

  test("a file that cannot be read is a problem by its name, never skipped", async () => {
    if (process.getuid?.() === 0) return // root reads any file
    const repo = repository()
    chmodSync(join(repo, "desk/component.ts"), 0o000)
    try {
      expect(said(await inCheckout(repo))).toEqual(["atelier.ts: it does not load: desk/component.ts cannot be read: EACCES"])
    } finally {
      chmodSync(join(repo, "desk/component.ts"), 0o644)
    }
  })

  test("an index a conflict left unmerged declares nothing that can be told", async () => {
    const repo = repository()
    sh(repo, "switch", "-qc", "other")
    put(repo, "desk/component.ts", declaration("desk-other", "desk"))
    commit(repo, "other")
    sh(repo, "switch", "-q", "main")
    put(repo, "desk/component.ts", declaration("desk-main", "desk"))
    commit(repo, "main")
    expect(Bun.spawnSync(["git", "merge", "-q", "other"], { cwd: repo, env: ENV, stdout: "pipe", stderr: "pipe" }).success).toBe(false)
    expect(await run(indexFiles(new Git(repo)))).toBeUndefined()
  })

  test("the index Git names in GIT_INDEX_FILE is the one read, as for a hook", async () => {
    const repo = repository()
    const other = join(repo, ".git", "other-index")
    sh(repo, "read-tree", `--index-output=${other}`, "HEAD")
    put(repo, "atelier.ts", importing("api", "desk"))
    put(repo, "api/component.ts", declaration("api", "api"))
    const p = Bun.spawnSync(["git", "add", "api", "atelier.ts"], { cwd: repo, env: { ...ENV, GIT_INDEX_FILE: other }, stdout: "pipe", stderr: "pipe" })
    expect(p.success).toBe(true)
    expect(names(await inIndex(repo))).toEqual(["desk"])
    const saved = process.env.GIT_INDEX_FILE
    process.env.GIT_INDEX_FILE = other
    try {
      expect(names(await inIndex(repo))).toEqual(["api", "desk"])
    } finally {
      if (saved === undefined) delete process.env.GIT_INDEX_FILE
      else process.env.GIT_INDEX_FILE = saved
    }
  })
})

// ------------------------------------------------------------ forecast

const TESTS = { name: "tests", run: "true" }
const RUST = { name: "rust", run: "true", paths: ["crates/**"] }
const API = { name: "api", dir: "api", checks: [TESTS] }
const UI = { name: "ui", dir: "ui", checks: [TESTS] }
const PROJECT = { base: "main", checks: [RUST], components: [API, UI] }

/** A repository whose base declares `project`, with a file in each of api/ and ui/. */
function components(project: Partial<ProjectDefinition> = PROJECT): { repo: string; base: string } {
  const repo = mkdtempSync(join(tmpdir(), "atelier-forecast-"))
  dirs.push(repo)
  sh(repo, "init", "-q", "-b", "main")
  put(repo, "atelier.ts", projectText(project))
  for (const name of ["api", "ui"]) put(repo, `${name}/main`, "one\n")
  put(repo, "shared.txt", "one\n")
  return { repo, base: commit(repo, "base") }
}

const policyAt = (git: Git, commit: string) =>
  loadProject(git, commit, TRUSTED).pipe(
    Effect.map((project) => {
      const policy = readablePolicy(project)
      if ("unreadable" in policy) throw new Error(policy.unreadable)
      return policy
    }),
  )

function forecastOf(repo: string, baseTip: string, head: string): Promise<Forecast> {
  const git = new Git(repo)
  return run(policyAt(git, baseTip).pipe(Effect.flatMap((policy) => forecast(git, policy, "branch", head, TRUSTED))))
}

const picked = (s: Forecast["selection"]) => {
  if ("invalid" in s) throw new Error(s.problems.map(problemLine).join("\n"))
  return [selectedIds(s), [...s.skipped]]
}

describe("the forecast of a merge", () => {
  test("a virtual merge's tree selects what its merge commit does", async () => {
    const { repo } = components()
    sh(repo, "switch", "-qc", "branch")
    put(repo, "ui/file", "ui\n")
    // A component the branch adds is read from the tree no commit holds.
    put(repo, "web/page", "web\n")
    put(repo, "atelier.ts", projectText({ ...PROJECT, components: [API, UI, { name: "web", dir: "web", checks: [{ run: "true" }] }] }))
    const head = commit(repo, "ui and web")
    sh(repo, "switch", "-q", "main")
    put(repo, "api/file", "api\n")
    const tip = commit(repo, "api")
    const f = await forecastOf(repo, tip, head)
    expect(f.conflicts).toBe(false)
    expect(picked(f.selection)).toEqual([["rust", "api:tests", "ui:tests", "web:true"], []])
    expect((f.selection as Selection).touched).toEqual(["ui", "web"])
    const tree = sh(repo, "merge-tree", "--write-tree", tip, head)
    const merged = sh(repo, "commit-tree", tree, "-p", tip, "-p", head, "-m", "merge")
    const git = new Git(repo)
    const selected = await run(Effect.gen(function* () {
      return yield* select(git, yield* policyAt(git, tip), treeFiles(git, merged), yield* git.changedPaths(tip, merged), TRUSTED)
    }))
    expect(selected).toEqual(f.selection as Selection)
  })

  test("a branch that conflicts with the base is forecast from its changes since it forked", async () => {
    const { repo } = components()
    sh(repo, "switch", "-qc", "branch")
    put(repo, "shared.txt", "branch\n")
    const head = commit(repo, "shared")
    sh(repo, "switch", "-q", "main")
    put(repo, "shared.txt", "base\n")
    put(repo, "api/file", "api\n")
    const tip = commit(repo, "shared and api")
    const f = await forecastOf(repo, tip, head)
    expect(f.conflicts).toBe(true)
    // The base's change to api counts for nothing: only shared.txt changed on the branch.
    expect(picked(f.selection)).toEqual([[], ["rust", "api:tests", "ui:tests"]])
    expect((f.selection as Selection).changed).toEqual(["shared.txt"])
  })

  test("a branch that conflicts and forked before the base had a project has taken none away", async () => {
    const { repo, base } = components()
    sh(repo, "switch", "-q", "--orphan", "old")
    put(repo, "shared.txt", "old\n")
    const fork = commit(repo, "before")
    sh(repo, "switch", "-qc", "branch")
    put(repo, "shared.txt", "branch\n")
    const head = commit(repo, "shared")
    // The base's history starts where the branch forked, and its tree is the project's.
    const tip = sh(repo, "commit-tree", `${base}^{tree}`, "-p", fork, "-m", "base")
    const f = await forecastOf(repo, tip, head)
    expect(f.conflicts).toBe(true)
    expect(picked(f.selection)).toEqual([[], ["rust"]])
    unlinkSync(join(repo, "shared.txt"))
  })

  test("the base's policy judges the forecast, never the branch's", async () => {
    const { repo, base } = components()
    sh(repo, "switch", "-qc", "branch")
    // The branch drops the root check and ui's; the base's still run.
    put(repo, "atelier.ts", projectText({ base: "main", components: [API, { name: "ui", dir: "ui" }] }))
    put(repo, "ui/file", "ui\n")
    const f = await forecastOf(repo, base, commit(repo, "loosen"))
    // The policy changed, so every check is selected, by the base's declarations.
    expect(picked(f.selection)).toEqual([["rust", "api:tests", "ui:tests"], []])
  })

  test("a branch that takes atelier.ts away, or whose own does not load, has no forecast but a refusal", async () => {
    const { repo, base } = components()
    const problems = async (head: string) => {
      const { selection } = await forecastOf(repo, base, head)
      return "invalid" in selection ? [selection.invalid, ...selection.problems.map(problemLine)] : []
    }
    put(repo, "atelier.ts", `throw new Error("broken on the branch")\n`)
    expect(await problems(commit(repo, "break"))).toEqual(["merged", "atelier.ts: it does not load: broken on the branch"])
    unlinkSync(join(repo, "atelier.ts"))
    expect(await problems(commit(repo, "remove"))).toEqual(["merged", "atelier.ts: it is gone, and every command reads the project from it"])
  })

  test("a diff that fails is an error, never an empty forecast", async () => {
    const { repo, base } = components()
    put(repo, "ui/file", "ui\n")
    const head = commit(repo, "ui")
    sh(repo, "config", "diff.orderFile", "/nonexistent/order")
    const git = new Git(repo)
    const r = await Effect.runPromise(Effect.result(policyAt(git, base).pipe(Effect.flatMap((policy) => forecast(git, policy, "branch", head, TRUSTED)))))
    expect(r._tag).toBe("Failure")
    expect(String((r as { failure: { message: string } }).failure.message)).toContain("orderfile")
  })

  test("a project whose checks do not read has no policy to forecast by", async () => {
    const { repo, base } = components({ ...PROJECT, checks: [{ run: "" }] })
    const p = readablePolicy(await run(loadProject(new Git(repo), base, TRUSTED)))
    expect("unreadable" in p && p.unreadable).toStartWith(`the merge checks at ${base.slice(0, 12)} cannot be read: atelier.ts: checks 1:`)
  })
})
