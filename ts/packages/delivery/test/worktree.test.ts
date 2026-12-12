// The descriptors of a checkout and of its index, which `check` and
// `check --staged` validate, and the forecast `status` and `affected` give.
// Ported from crates/atelier-core/tests/components.rs (the checkout and index
// tests) and crates/atelier-core/tests/selection.rs (the forecast tests),
// with cases for what the TypeScript port adds: an unreadable or unmerged
// descriptor is a problem by name, and the base's policy judges a forecast.
import { afterEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { Git } from "@atelier/core"
import { Catalog, type Forecast, type Problem, type Selection, basePolicy, catalogInCheckout, catalogInIndex, forecast, parsePolicy, problemLine, select, selectedIds } from "../src/index.ts"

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
  writeFileSync(join(repo, path), text)
}

function commit(repo: string, message: string): string {
  sh(repo, "add", "-A")
  sh(repo, "commit", "-qm", message)
  return sh(repo, "rev-parse", "HEAD")
}

const descriptor = (name: string) => `schema_version = 3\nname = "${name}"\n[review]\ndocs = ["REVIEW.md"]\n`

/** A repository whose one commit holds the component `desk`. */
function repository(): string {
  const repo = mkdtempSync(join(tmpdir(), "atelier-worktree-"))
  dirs.push(repo)
  sh(repo, "init", "-q", "-b", "main")
  put(repo, "desk/atelier-component.toml", descriptor("desk"))
  put(repo, "desk/REVIEW.md", "Review it.\n")
  commit(repo, "desk")
  return repo
}

const run = <A>(e: Effect.Effect<A, unknown>) => Effect.runPromise(e)
const inCheckout = (repo: string) => run(catalogInCheckout(new Git(repo)))
const inIndex = (repo: string) => run(catalogInIndex(new Git(repo)))

function names(c: Catalog | Problem[]): string[] {
  if (!(c instanceof Catalog)) throw new Error(`not valid: ${c.map(problemLine).join("\n")}`)
  return c.components.map((x) => x.descriptor.name)
}

function said(c: Catalog | Problem[]): string[] {
  if (c instanceof Catalog) throw new Error("the descriptors are valid")
  return c.map(problemLine)
}

const raw = (repo: string, name: number[] | string, ...rest: (number[] | string)[]) =>
  Buffer.concat([Buffer.from(repo + "/"), ...[name, ...rest].map((x) => (typeof x === "string" ? Buffer.from(x) : Buffer.from(x)))])

describe("a checkout's and an index's descriptors", () => {
  test("a checkout is read as it stands and its index as staged", async () => {
    const repo = repository()
    // Untracked and not ignored counts; ignored does not; tracked and deleted does not.
    put(repo, "api/atelier-component.toml", 'schema_version = 3\nname = "api"\n')
    put(repo, ".gitignore", "build/\n")
    put(repo, "build/atelier-component.toml", "not toml")
    unlinkSync(join(repo, "desk/atelier-component.toml"))
    expect(names(await inCheckout(repo))).toEqual(["api"])
    // The index still holds desk, and not api until it is staged.
    expect(names(await inIndex(repo))).toEqual(["desk"])
    sh(repo, "add", "api")
    expect(names(await inIndex(repo))).toEqual(["api", "desk"])
    // Staged broken, the checkout fixed: each reads its own.
    put(repo, "api/atelier-component.toml", 'schema_version = 3\nname = "Bad"\n')
    sh(repo, "add", "api")
    put(repo, "api/atelier-component.toml", 'schema_version = 3\nname = "api"\n')
    expect((await inIndex(repo)) instanceof Catalog).toBe(false)
    expect((await inCheckout(repo)) instanceof Catalog).toBe(true)
    // A review document deleted from the checkout breaks its descriptor there.
    sh(repo, "checkout", "--", "desk/atelier-component.toml")
    unlinkSync(join(repo, "desk/REVIEW.md"))
    expect(said(await inCheckout(repo))[0]).toContain("desk/REVIEW.md, which is not a file")
  })

  test("a checkout is read from its root, wherever in it the reader starts", async () => {
    const repo = repository()
    put(repo, "api/atelier-component.toml", 'schema_version = 3\nname = "api"\n')
    sh(repo, "add", "api")
    expect(names(await inCheckout(join(repo, "desk")))).toEqual(["api", "desk"])
    expect(names(await inIndex(join(repo, "desk")))).toEqual(["api", "desk"])
  })

  test("a descriptor that is a symbolic link is refused in the checkout", async () => {
    const repo = repository()
    mkdirSync(join(repo, "link"))
    symlinkSync("../desk/atelier-component.toml", join(repo, "link/atelier-component.toml"))
    expect(said(await inCheckout(repo))).toEqual(["link/atelier-component.toml: the descriptor is not a regular file"])
  })

  test("a descriptor staged as a symbolic link is refused though its target parses", async () => {
    const repo = repository()
    put(repo, "payload", 'schema_version = 3\nname = "linked"\n')
    const blob = sh(repo, "hash-object", "-w", "payload")
    unlinkSync(join(repo, "payload"))
    sh(repo, "update-index", "--add", "--cacheinfo", `120000,${blob},component/atelier-component.toml`)
    expect(said(await inIndex(repo))).toEqual(["component/atelier-component.toml: the descriptor is not a regular file"])
  })

  test("a path that is not UTF-8 is passed over unless it names a descriptor", async () => {
    const repo = repository()
    // Untracked and staged, an unrelated name changes nothing.
    writeFileSync(raw(repo, "notes-", [0xff], ".txt"), "x")
    expect(names(await inCheckout(repo))).toEqual(["desk"])
    sh(repo, "add", "-A")
    expect(names(await inIndex(repo))).toEqual(["desk"])
    // A descriptor whose own path is not UTF-8 is refused, by its path.
    mkdirSync(raw(repo, "web-", [0xff]))
    writeFileSync(raw(repo, "web-", [0xff], "/atelier-component.toml"), descriptor("web"))
    const line = "web-\\xff/atelier-component.toml: the descriptor's path is not UTF-8, so no component can be read from it: rename its directory"
    expect(said(await inCheckout(repo))).toEqual([line])
    sh(repo, "add", "-A")
    expect(said(await inIndex(repo))).toEqual([line])
  })

  test("a descriptor that cannot be read is a problem by its name, never skipped", async () => {
    if (process.getuid?.() === 0) return // root reads any file
    const repo = repository()
    put(repo, "api/atelier-component.toml", 'schema_version = 3\nname = "api"\n')
    chmodSync(join(repo, "api/atelier-component.toml"), 0o000)
    try {
      expect(said(await inCheckout(repo))).toEqual(["api/atelier-component.toml: the descriptor cannot be read: EACCES"])
    } finally {
      chmodSync(join(repo, "api/atelier-component.toml"), 0o644)
    }
  })

  test("a descriptor a conflict left unmerged in the index is a problem by its name", async () => {
    const repo = repository()
    sh(repo, "switch", "-qc", "other")
    put(repo, "desk/atelier-component.toml", descriptor("desk-other"))
    commit(repo, "other")
    sh(repo, "switch", "-q", "main")
    put(repo, "desk/atelier-component.toml", descriptor("desk-main"))
    commit(repo, "main")
    expect(Bun.spawnSync(["git", "merge", "-q", "other"], { cwd: repo, env: ENV, stdout: "pipe", stderr: "pipe" }).success).toBe(false)
    expect(said(await inIndex(repo))).toEqual(["desk/atelier-component.toml: the descriptor is unmerged in the index: resolve its conflict and stage it"])
  })

  test("the index Git names in GIT_INDEX_FILE is the one read, as for a hook", async () => {
    const repo = repository()
    const other = join(repo, ".git", "other-index")
    sh(repo, "read-tree", `--index-output=${other}`, "HEAD")
    put(repo, "api/atelier-component.toml", 'schema_version = 3\nname = "api"\n')
    const p = Bun.spawnSync(["git", "add", "api"], { cwd: repo, env: { ...ENV, GIT_INDEX_FILE: other }, stdout: "pipe", stderr: "pipe" })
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

const CONFIG = 'schema_version = 3\nslug = "demo"\nbase_branch = "main"\ncomponents = true\n\n[[merge_check]]\nname = "rust"\nrun = "true"\npaths = ["crates/**"]\n'

/** A repository whose base holds `config` and the components `api` and `ui`, each with a check `tests`. */
function components(config = CONFIG): { repo: string; base: string } {
  const repo = mkdtempSync(join(tmpdir(), "atelier-forecast-"))
  dirs.push(repo)
  sh(repo, "init", "-q", "-b", "main")
  put(repo, ".atelier/config.toml", config)
  for (const name of ["api", "ui"]) put(repo, `${name}/atelier-component.toml`, `schema_version = 3\nname = "${name}"\n\n[[merge_check]]\nname = "tests"\nrun = "true"\n`)
  put(repo, "shared.txt", "one\n")
  return { repo, base: commit(repo, "base") }
}

async function forecastOf(repo: string, baseTip: string, head: string): Promise<Forecast> {
  const git = new Git(repo)
  return run(
    Effect.gen(function* () {
      const policy = yield* basePolicy(git, baseTip)
      if ("unreadable" in policy) throw new Error(policy.unreadable)
      return yield* forecast(git, policy, baseTip, head)
    }),
  )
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
    put(repo, "web/atelier-component.toml", 'schema_version = 3\nname = "web"\n\n[[merge_check]]\nrun = "true"\n')
    const head = commit(repo, "ui and web")
    sh(repo, "switch", "-q", "main")
    put(repo, "api/file", "api\n")
    const tip = commit(repo, "api")
    const f = await forecastOf(repo, tip, head)
    expect(f.conflicts).toBe(false)
    expect(picked(f.selection)).toEqual([["ui:tests", "web:true"], ["rust", "api:tests"]])
    const tree = sh(repo, "merge-tree", "--write-tree", tip, head)
    const merged = sh(repo, "commit-tree", tree, "-p", tip, "-p", head, "-m", "merge")
    const git = new Git(repo)
    const selected = await run(Effect.gen(function* () {
      return yield* select(git, parsePolicy(CONFIG), tip, merged, yield* git.changedPaths(tip, merged))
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

  test("the base's policy judges the forecast, never the branch's", async () => {
    const { repo, base } = components()
    sh(repo, "switch", "-qc", "branch")
    // The branch turns components off and drops ui's check; the base's still run.
    put(repo, ".atelier/config.toml", CONFIG.replace("components = true\n", ""))
    put(repo, "ui/atelier-component.toml", 'schema_version = 3\nname = "ui"\n')
    put(repo, "ui/file", "ui\n")
    const head = commit(repo, "loosen")
    const f = await forecastOf(repo, base, head)
    // The configuration changed, so every check is selected, by the base's descriptors.
    expect(picked(f.selection)).toEqual([["rust", "api:tests", "ui:tests"], []])
  })

  test("a diff that fails is an error, never an empty forecast", async () => {
    const { repo, base } = components()
    put(repo, "ui/file", "ui\n")
    const head = commit(repo, "ui")
    sh(repo, "config", "diff.orderFile", "/nonexistent/order")
    const r = await Effect.runPromise(Effect.result(forecast(new Git(repo), parsePolicy(CONFIG), base, head)))
    expect(r._tag).toBe("Failure")
    expect(String((r as { failure: { message: string } }).failure.message)).toContain("orderfile")
  })

  test("a base with no configuration, or one whose checks do not read, has no policy to forecast by", async () => {
    const repo = repository()
    const tip = sh(repo, "rev-parse", "HEAD")
    expect(await run(basePolicy(new Git(repo), tip))).toEqual({ unreadable: `the base at ${tip.slice(0, 12)} has no .atelier/config.toml` })
    put(repo, ".atelier/config.toml", 'schema_version = 3\nslug = "d"\nbase_branch = "main"\n[[merge_check]]\nrun = ""\n')
    const broken = commit(repo, "broken")
    const p = await run(basePolicy(new Git(repo), broken))
    expect("unreadable" in p && p.unreadable.startsWith("the base's merge checks cannot be read:")).toBe(true)
  })
})
