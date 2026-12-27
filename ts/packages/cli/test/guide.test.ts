// `atelier guide` with and without a project, through the compiled CLI in
// disposable directories outside the source tree (atelier-cdgo). Without a
// project it prints the bundled guidance alone. Wherever anything says there
// is a project, what is wrong with it is an error, never the bundled
// defaults. test/controls.ts removes the guards behind both, and puts a
// tracker step in the role, to show that these tests notice.
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative } from "node:path"
import { Fixture } from "../../core/test/fixture.ts"

// Each test runs the executable many times.
setDefaultTimeout(60_000)

const WORKFLOWS = ["default", "latest"] as const
const ROLE_FILE = "ts/packages/workflow/guidance/default/roles/implementer.md"
const ROLES = ["planner", "lead", "implementer", "reviewer", "gardener"] as const
/** The procedure with each role's tracked steps, and a step it must hold. */
const PROCEDURE = {
  planner: ["planning", /`atelier plan "<title>"`/],
  lead: ["lead", /`atelier rule <id> /],
  implementer: ["implementation", /`atelier submit`/],
  reviewer: ["review", /`Reject:`/],
  gardener: ["garden", /`atelier new "/],
} as const

let tools = ""
let bin = ""
let home = ""
const fixtures: Fixture[] = []

beforeAll(() => {
  tools = realpathSync(mkdtempSync(join(tmpdir(), "atelier-guide-")))
  expect(relative(realpathSync(join(import.meta.dir, "../../../..")), tools)).toStartWith("..")
  bin = join(tools, "bin/atelier")
  home = join(tools, "home")
  mkdirSync(home)
  const built = Bun.spawnSync(["bun", join(import.meta.dir, "../../../scripts/build.ts"), "atelier", "--outdir", join(tools, "bin")], { stdout: "pipe", stderr: "pipe" })
  if (!built.success) throw new Error(`the CLI did not build: ${built.stderr.toString()}`)
})

afterAll(() => {
  for (const f of fixtures) f.dispose()
  rmSync(tools, { recursive: true, force: true })
})

/** Runs the executable in `cwd` with a bare environment: Git on PATH, an empty home, and no thread but `thread`. */
function cli(cwd: string, args: readonly string[], thread?: string, more: Record<string, string> = {}) {
  const env = { PATH: process.env.PATH!, HOME: home, GIT_CONFIG_NOSYSTEM: "1", ...(thread ? { T3CODE_THREAD_ID: thread } : {}), ...more }
  const p = Bun.spawnSync([bin, ...args], { cwd, env, stdout: "pipe", stderr: "pipe" })
  return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() }
}

function ok(cwd: string, args: readonly string[], thread?: string, more?: Record<string, string>) {
  const r = cli(cwd, args, thread, more)
  if (r.code !== 0) throw new Error(`${args.join(" ")} exited ${r.code}:\n${r.err}${r.out}`)
  return r.out
}

function git(cwd: string, ...args: string[]) {
  const p = Bun.spawnSync(["git", "-c", "user.name=Fixture", "-c", "user.email=fixture@atelier.invalid", "-c", "commit.gpgsign=false", ...args], { cwd, stdout: "pipe", stderr: "pipe" })
  if (!p.success) throw new Error(`git ${args.join(" ")}: ${p.stderr.toString()}`)
  return p.stdout.toString().trim()
}

const scratch = (name = "scratch-") => mkdtempSync(join(tools, name))

function write(path: string, text: string) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}

/** Every path under `dir`, `.git` included, with its size, time and contents. */
function state(dir: string) {
  return readdirSync(dir, { recursive: true })
    .map(String)
    .sort()
    .map((p) => {
      const at = lstatSync(join(dir, p), { bigint: true })
      return `${p} ${at.mode} ${at.mtimeNs} ${at.isFile() ? Bun.hash(readFileSync(join(dir, p))) : ""}`
    })
}

/** An ordinary Git repository: one commit, a subdirectory, and an unrelated remote whose default branch is known. */
function plain() {
  const dir = scratch("plain-")
  git(dir, "init", "-q", "-b", "main")
  write(join(dir, "src/deep/a.txt"), "a\n")
  git(dir, "add", "-A")
  git(dir, "commit", "-q", "-m", "Start")
  git(dir, "remote", "add", "origin", "https://example.invalid/x.git")
  git(dir, "update-ref", "refs/remotes/origin/main", "HEAD")
  git(dir, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main")
  return dir
}

/** The body of the bundled part of a guide, as `--json` gives it. */
const bundled = (out: string) => {
  const parts = JSON.parse(out).guide.parts as { source: string; file: string; text: string }[]
  return parts.filter((p) => /^bundled (default|latest) workflow$/.test(p.source))
}

/** What only a tracked item needs: the tracker's name, its commands and its records. */
const TRACKING = /\b(atelier|submit\w*|respond|review\w*|merg\w+|tracker|missions?|items?|records?|checklist|backlog|branch\w*|verdict|approv\w+|findings?|rebut\w*|handoff|lead)\b/gi
/** Ordinary words in one role that name a tracker step in another. */
const OWN: Partial<Record<string, readonly string[]>> = {
  planner: ["branch"], // what each branch of a choice costs
  lead: ["lead"],
  reviewer: ["reviewer", "rebuttal"],
  gardener: ["lead"], // lead a redesign
}
const steps = (role: string, text: string) => [...text.matchAll(TRACKING)].map((m) => m[0].toLowerCase()).filter((w) => !OWN[role]?.includes(w))

describe("without a project", () => {
  const places: readonly [string, () => { cwd: string; repo?: string; tree: string; where: string }][] = [
    ["an empty directory", () => { const d = scratch(); return { cwd: d, tree: d, where: `${d} is not in a Git repository` } }],
    ["an empty directory named with --repo", () => { const d = scratch(); return { cwd: tools, repo: d, tree: d, where: `${d} is not in a Git repository` } }],
    ["a plain Git repository", () => { const d = plain(); return { cwd: d, tree: d, where: `the Git repository ${d} has no Atelier project` } }],
    ["its subdirectory", () => { const d = plain(); return { cwd: join(d, "src/deep"), tree: d, where: `the Git repository ${d} has no Atelier project` } }],
    ["a plain repository named with a relative --repo", () => { const d = plain(); return { cwd: tools, repo: relative(tools, join(d, "src")), tree: d, where: `the Git repository ${d} has no Atelier project` } }],
    ["an unborn branch", () => { const d = scratch(); git(d, "init", "-q"); return { cwd: d, tree: d, where: `the Git repository ${d} has no Atelier project` } }],
    ["a clone whose remotes disagree on the default branch", () => {
      const d = plain()
      git(d, "remote", "add", "fork", "https://example.invalid/y.git")
      git(d, "update-ref", "refs/remotes/fork/trunk", "HEAD")
      git(d, "symbolic-ref", "refs/remotes/fork/HEAD", "refs/remotes/fork/trunk")
      return { cwd: d, tree: d, where: `the Git repository ${d} has no Atelier project` }
    }],
    ["a detached HEAD", () => { const d = plain(); git(d, "checkout", "-q", "--detach"); return { cwd: d, tree: d, where: `the Git repository ${d} has no Atelier project` } }],
  ]

  test.each(places)("%s gets the bundled guidance, in text and JSON, under both workflows", (_name, make) => {
    const p = make()
    const at = p.repo === undefined ? [] : ["--repo", p.repo]
    const before = state(p.tree)
    for (const [flag, workflow, from] of [[[], "default", "the default"], [["--workflow", "default"], "default", "--workflow"], [["--workflow", "latest"], "latest", "--workflow"]] as const) {
      const head = `Workflow: ${workflow} (from ${from}). Bundled guidance alone: ${p.where}.`
      const list = ok(p.cwd, ["guide", ...flag, ...at])
      expect(list).toStartWith(head)
      expect(list).toMatch(new RegExp(`^role/implementer +bundled ${workflow} workflow$`, "m"))
      for (const role of ROLES) for (const a of [`role/${role}`, `procedure/${PROCEDURE[role][0]}`]) expect(list).toMatch(new RegExp(`^${a} +bundled ${workflow} workflow$`, "m"))
      expect(ok(p.cwd, ["guide", "standard/engineering", ...flag, ...at])).toContain("# Engineering judgment")
      const role = ok(p.cwd, ["guide", "role/implementer", ...flag, ...at])
      expect(role).toStartWith(`<!-- role/implementer: from the bundled ${workflow} workflow (${ROLE_FILE}) -->\n# Implementer\n`)
      expect(role).toEndWith(`<!-- ${head} -->\n`)

      const all = JSON.parse(ok(p.cwd, ["guide", "--json", ...flag, ...at]))
      expect(all).toEqual({ workflow, from, base: null, extension: { state: "none" }, ignored: [], guides: expect.any(Array) })
      for (const g of all.guides) expect(g.sources).toEqual([{ source: `bundled ${workflow} workflow`, file: expect.any(String) }])
      const one = JSON.parse(ok(p.cwd, ["guide", "role/implementer", "--json", ...flag, ...at]))
      expect(one).toEqual({ workflow, from, base: null, extension: { state: "none" }, guide: { address: "role/implementer", kind: "role", name: "implementer", parts: [{ source: `bundled ${workflow} workflow`, file: ROLE_FILE, text: expect.any(String) }] } })
    }
    // Reading leaves the directory, its Git repository and the home directory as they were.
    expect(state(p.tree)).toEqual(before)
    expect(readdirSync(home)).toEqual([])
  })

  test("a bad workflow, address, count or path is an error that names it", () => {
    const d = scratch()
    write(join(d, "file"), "")
    for (const [args, code, message] of [
      [["guide", "--workflow", "latset"], 2, "--workflow is default or latest"],
      [["guide", "role/implementor"], 2, "no guidance at role/implementor; `atelier guide` lists them"],
      [["guide", "role/product-manager"], 2, "no guidance at role/product-manager"],
      [["guide", "role/implementer", "extra"], 2, "guide [ADDRESS] [--workflow W]"],
      [["guide", "--repo", "missing"], 1, "missing"],
      [["guide", "--repo", "file"], 1, "file"],
      [["guide", "--repo", ""], 2, "--repo is empty"],
    ] as const) {
      const r = cli(d, args)
      expect({ args, code: r.code, out: r.out }).toEqual({ args, code, out: "" })
      expect(r.err).toContain(message)
    }
  })

  test("no code in the directory runs", () => {
    for (const d of [scratch(), plain()]) {
      const marker = join(tools, "marker")
      const mark = `require("node:fs").writeFileSync(${JSON.stringify(marker)}, "ran")\n`
      write(join(d, "atelier.ts"), mark)
      write(join(d, "extension.ts"), mark)
      write(join(d, "preload.ts"), mark)
      write(join(d, "bunfig.toml"), 'preload = ["./preload.ts"]\n')
      for (const args of [["guide"], ["guide", "role/implementer"], ["guide", "--json"]]) ok(d, args, undefined, { ATELIER_TRUST_EXTENSIONS: "1" })
      expect(existsSync(marker)).toBe(false)
    }
  })

  test("every command that tracks work still needs a project, and writes nothing", () => {
    const empty = scratch()
    const repo = plain()
    const unborn = scratch()
    git(unborn, "init", "-q")
    for (const [d, message] of [[empty, "not a git repository"], [repo, "has no .atelier/config.toml: this is not an Atelier repository"], [unborn, "this checkout has no commit"]] as const) {
      const before = state(d)
      for (const args of [["status"], ["list"], ["show", "t-a"], ["check"], ["gate", "t-a"], ["log"], ["brief", "t-a"], ["validate", "t-a"], ["trust"], ["plan", "X"], ["new", "X"], ["start", "t-a"], ["submit", "t-a"], ["merge", "t-a"]]) {
        const r = cli(d, args, "impl")
        expect({ args, code: r.code, out: r.out }).toEqual({ args, code: 1, out: "" })
        expect(r.err).toContain(message)
        expect(r.err).not.toContain("guid")
      }
      expect(state(d)).toEqual(before)
    }
  })
})

describe("the five roles and their procedures", () => {
  const cells = WORKFLOWS.flatMap((w) => ROLES.map((r) => [w, r] as const))
  test.each(cells)("under %s, role/%s reads the same with and without a project and holds no tracker step, and names its procedure in a project", (workflow, role) => {
    const f = project()
    f.write(`.atelier/guidance/roles/${role}.md`, "Run `make e2e` before you call it done.\n").commit("Add to the role")
    const read = ["guide", `role/${role}`, "--json", "--workflow", workflow]
    const alone = ok(scratch(), read)
    const tracked = ok(f.dir, read)
    expect(bundled(alone)).toHaveLength(1)
    expect(bundled(tracked)).toEqual(bundled(alone))
    expect(JSON.parse(tracked).guide.parts.at(-1).text).toContain("make e2e")
    const text = bundled(alone)[0]!.text
    expect(steps(role, text)).toEqual([])

    // Only a project's reader is told where the steps are, in text and JSON alike.
    const [name, step] = PROCEDURE[role]
    const next = `atelier guide procedure/${name} --workflow ${workflow}`
    expect(JSON.parse(alone).steps).toBeUndefined()
    expect(ok(scratch(), ["guide", `role/${role}`, "--workflow", workflow])).not.toContain("tracked work")
    expect(JSON.parse(tracked).steps).toBe(next)
    expect(ok(f.dir, ["guide", `role/${role}`, "--workflow", workflow])).toEndWith(`<!-- The steps for tracked work in this project: ${next} -->\n`)
    expect(ok(f.dir, ["guide", `role/${role}`])).toEndWith(`: atelier guide procedure/${name} -->\n`)
    const procedure = bundled(ok(f.dir, [...next.split(" ").slice(1), "--json"]))
    expect(procedure.map((p) => p.file)).toEqual([`ts/packages/workflow/guidance/${workflow}/procedures/${name}.md`])
    expect(procedure[0]!.text).toMatch(step)
    expect(steps(role, procedure[0]!.text).length).toBeGreaterThan(10)
  })

  test("common engineering judgment is one short standard with no tracker step, which no seat loads", () => {
    for (const workflow of WORKFLOWS) {
      const [part, ...more] = bundled(ok(scratch(), ["guide", "standard/engineering", "--json", "--workflow", workflow]))
      expect([part!.file, more]).toEqual(["ts/packages/workflow/guidance/default/standards/engineering.md", []])
      expect(steps("", part!.text)).toEqual([])
      expect(ok(project(workflow).dir, ["status"], "nobody")).not.toContain("standard/engineering")
    }
  })

  test.each(WORKFLOWS)("under %s, a project's addition to a role keeps its readers, and once moved to the procedure is read there", (workflow) => {
    const f = project(workflow)
    f.item("t-r").commit("File t-r")
    f.onBranch("t-r", (x) => x.item("t-r", { status: "in_review", implementers: ["impl"], body: "## Goal\n\nDo R.\n\n## Ready for review\n\n- [x] R works.\n\n## Report\n\nR works.\n" }).write("r.txt", "R\n"))
    ok(f.dir, ["review", "t-r"], "rev")
    /** What `status` names for the reviewer, and which of those texts hold the project's step. */
    const seat = () => {
      const { commands } = JSON.parse(ok(f.dir, ["status", "--json"], "rev")).guidance.seats[0] as { commands: string[] }
      const guides = commands.filter((c) => c.startsWith("atelier guide "))
      return guides.map((c) => [c.split(" ")[2], ok(f.dir, c.split(" ").slice(1), "rev").includes("make e2e")])
    }
    const rest = workflow === "latest" ? [["procedure/design-first-review", false]] : []
    // The scales alone are the reviewer's default; the role stays on demand.
    expect(seat()).toEqual([["procedure/review", false], ...rest])
    // An addition written before the split sits at the role, so the reviewer is still sent there.
    const old = ".atelier/guidance/roles/reviewer.md"
    f.write(old, "Run `make e2e` before approving.\n").commit("Add to the role")
    expect(seat()).toEqual([["role/reviewer", true], ["procedure/review", false], ...rest])
    // The migration is one move.
    mkdirSync(join(f.dir, ".atelier/guidance/procedures"))
    f.git("mv", old, ".atelier/guidance/procedures/review.md")
    f.commit("Move the step to the procedure")
    expect(seat()).toEqual([["procedure/review", true], ...rest])
    // A document a project already had at an address the bundle now fills is printed after the bundled one.
    const both = JSON.parse(ok(f.dir, ["guide", "procedure/review", "--json"])).guide.parts.map((x: { file: string }) => x.file)
    expect(both).toEqual([`ts/packages/workflow/guidance/${workflow}/procedures/review.md`, ".atelier/guidance/procedures/review.md"])
  })

  const cases = WORKFLOWS.flatMap((w) => ["Done when", "Ready for review"].map((h) => [w, h] as const))
  test.each(cases)("under %s with a `## %s` checklist, a tracked implementer is pointed at both, and submits, responds and merges", (workflow, heading) => {
    const f = project(workflow)
    f.item("t-a", { body: `## Goal\n\nDo A.\n\n## ${heading}\n\n- [ ] A works.\n\n## Scope\n\nA only.\n` }).commit("File t-a")
    const pointers = "  As implementer of t-a:\n    atelier guide role/implementer\n    atelier guide procedure/implementation\n"
    expect(ok(f.dir, ["start", "t-a"], "impl")).toContain(pointers)
    expect(ok(f.dir, ["status"], "impl")).toContain(pointers)
    const seat = JSON.parse(ok(f.dir, ["status", "--json"], "impl")).guidance.seats[0]
    expect(seat).toEqual({ seat: "implementer", id: "t-a", commands: ["atelier guide role/implementer", "atelier guide procedure/implementation"] })
    for (const c of seat.commands as string[]) expect(ok(f.dir, c.split(" ").slice(1), "impl")).toContain(`<!-- ${c.split(" ")[2]}: from the bundled ${workflow} workflow`)

    const wt = `${f.dir}-wt-impl`
    f.git("worktree", "add", "-q", wt, "t-a")
    const body = (path: string, text: string) => writeFileSync(join(wt, path), readFileSync(join(wt, path), "utf8").replace(/\n---\n[\s\S]*$/, `\n---\n\n${text}`))
    const save = (message: string) => {
      git(wt, "add", "-A")
      git(wt, "commit", "-q", "-m", message)
    }
    write(join(wt, "a.txt"), "A\n")
    body(".atelier/items/t-a/item.md", `## Goal\n\nDo A.\n\n## ${heading}\n\n- [x] A works.\n\n## Scope\n\nA only.\n\n## Report\n\nA works.\n`)
    save("Build A")
    ok(wt, ["submit"], "impl")

    // The reviewer asks for one fix, then approves the next round.
    const review = (round: number, verdict: string, finding: string) => {
      const at = `${f.dir}-wt-rev-${round}`
      f.git("worktree", "add", "-q", "--detach", at, "t-a")
      ok(at, ["review", "t-a"], `rev-${round}`)
      const file = f.git("log", "-1", "--format=", "--name-only", "--diff-filter=A", "t-a", "--", ".atelier/items/t-a/reviews/")
      write(join(at, file), f.git("show", `t-a:${file}`).replace(/\n---\n[\s\S]*$/, `\n---\n\n## Summary\n\nI ran it.\n${finding}`))
      ok(at, ["verdict", verdict, "t-a"], `rev-${round}`)
      return `${/reviews\/(.*)\.md$/.exec(file)![1]}.1`
    }
    const finding = review(1, "changes", "\n## Finding 1: Say B\nRecommendation: fix now\n\nSay B too.\n")
    git(wt, "reset", "-q", "--hard", "t-a")
    write(join(wt, "a.txt"), "A and B\n")
    save("Say B")
    ok(wt, ["respond", finding, "--fixed"], "impl")
    ok(wt, ["submit"], "impl")
    review(2, "approve", `\n## Finding 1: Say B\nRecommendation: fix now\nWas: ${finding}\nNow: fixed\n`)
    expect(ok(wt, ["merge", "t-a"], "impl")).toContain("t-a")
    expect(f.git("show", "master:a.txt")).toBe("A and B")
  })
})

/** A project whose clone names its base, with the bundled `workflow` its policy selects. */
function project(workflow: "default" | "latest" = "default", anchored = true) {
  const f = new Fixture()
  fixtures.push(f)
  if (anchored) f.git("config", "--local", "atelier.base", "master")
  f.write(".atelier/workflow.toml", `workflow = "${workflow}"\n`).commit("Select the workflow")
  return f
}

describe("with a project", () => {
  /** On a branch that deleted everything the project keeps, in the commit and so in the checkout. */
  const deleted = (f: Fixture) => {
    f.git("checkout", "-q", "-b", "drop-atelier")
    f.remove(".atelier").commit("Remove Atelier")
    expect(existsSync(join(f.dir, ".atelier"))).toBe(false)
    return f
  }

  test("a branch that deletes the configuration still reads the base's policy, workflow and additions, and runs no extension", () => {
    const f = project("latest")
    const marker = join(tools, "extension-marker")
    f.write(".atelier/workflow.toml", 'workflow = "latest"\nextension = ".atelier/extension.ts"\n')
    f.write(".atelier/extension.ts", `require("node:fs").writeFileSync(${JSON.stringify(marker)}, "ran")\nexport default {}\n`)
    f.write(".atelier/guidance/roles/implementer.md", "Run `make e2e` before you call it done.\n")
    f.write(".atelier/guidance/standards/errors.md", "Every error names its fix.\n")
    const tip = f.commit("Policy")
    f.git("config", "--local", "atelier.trust", "t")
    const reads = () => [["guide"], ["guide", "--json"], ["guide", "role/implementer"], ["guide", "role/implementer", "--json"], ["guide", "standard/errors"]].map((a) => ok(f.dir, a))
    const before = reads()
    deleted(f)
    expect(reads()).toEqual(before)
    const j = JSON.parse(before[3]!)
    expect([j.workflow, j.base, j.extension.state]).toEqual(["latest", { branch: "master", tip, anchored: true }, "trusted"])
    expect(j.guide.parts.map((p: { source: string }) => p.source)).toEqual(["bundled latest workflow", `this project, .atelier/guidance/roles/implementer.md at ${tip.slice(0, 12)}`])
    expect(existsSync(marker)).toBe(false)
  })

  test("an empty --repo is refused, as it is without a project", () => {
    const r = cli(project().dir, ["guide", "--repo", ""])
    expect([r.code, r.out]).toEqual([2, ""])
    expect(r.err).toContain("--repo is empty: it takes a directory")
  })

  test("a project's files inside a project, as a test fixture has, leave the outer one's guidance as it is", () => {
    const f = project("latest")
    f.write("fixture/.atelier/config.toml", "slug = \n")
    expect(ok(join(f.dir, "fixture"), ["guide"])).toBe(ok(f.dir, ["guide"]))
  })

  test("a base only the checkout names keeps its warning", () => {
    const f = project("latest", false)
    const j = JSON.parse(ok(f.dir, ["guide", "role/implementer", "--json"]))
    expect([j.workflow, j.base.branch, j.base.anchored]).toEqual(["latest", "master", false])
    expect(j.base.reason).toContain("nothing outside the branches names this clone's base")
    expect(ok(f.dir, ["guide"])).toContain("so its guidance is not trusted policy")
  })

  /** Removes the object `rev` names from the clone. */
  const lose = (f: Fixture, rev: string) => {
    const id = f.git("rev-parse", rev)
    rmSync(join(f.dir, ".git/objects", id.slice(0, 2), id.slice(2)), { force: true })
  }

  /** A project's directory inside a plain repository, with what `make` leaves in it; the read is from its subdirectory. */
  const nested = (make: (dir: string) => void) => {
    const dir = join(plain(), "proj")
    mkdirSync(join(dir, "sub"), { recursive: true })
    make(dir)
    return join(dir, "sub")
  }

  // Where Git's own words are printed, what is asserted is the thing they name: the words change between versions.
  const broken: readonly [string, () => string, string][] = [
    ["a branch that deletes the configuration, with nothing naming the base", () => deleted(project("default", false)).dir, "master has .atelier/config.toml"],
    ["the same with the base only on a remote-tracking branch", () => {
      const f = deleted(project("default", false))
      f.git("update-ref", "refs/remotes/fork/main", "master")
      f.git("branch", "-q", "-D", "master")
      return f.dir
    }, "fork/main has .atelier/config.toml"],
    ["an orphan branch with no commit yet", () => { const f = project("default", false); f.git("checkout", "-q", "--orphan", "new"); f.git("rm", "-rqf", "."); return f.dir }, "this checkout has no commit"],
    ["a malformed configuration on the base", () => { const f = project(); f.write(".atelier/config.toml", "slug = \n").commit("Break it"); return f.dir }, ".atelier/config.toml"],
    ["a malformed policy on the base", () => { const f = project(); f.write(".atelier/workflow.toml", "workflow = \n").commit("Break it"); return f.dir }, ".atelier/workflow.toml does not parse"],
    ["an unknown workflow in the policy", () => { const f = project(); f.write(".atelier/workflow.toml", 'workflow = "newest"\n').commit("Break it"); return f.dir }, 'it is "default" or "latest"'],
    ["a policy and no configuration", () => { const f = project("default", false); f.remove(".atelier/config.toml").commit("Lose it"); return f.dir }, "has no .atelier/config.toml"],
    ["a configuration not yet committed", () => { const d = plain(); write(join(d, ".atelier/config.toml"), "slug = \n"); return d }, `.atelier/config.toml exists`],
    ["a named base that does not exist", () => { const d = plain(); git(d, "config", "atelier.base", "gone"); return d }, "the base branch gone (named by the clone config) does not exist in this clone"],
    ["a named base with no configuration", () => { const d = plain(); git(d, "config", "atelier.base", "main"); return d }, "this clone's Git config sets atelier.base"],
    ["a remote's default branch that is gone", () => { const d = plain(); git(d, "update-ref", "-d", "refs/remotes/origin/main"); return d }, "git remote set-head origin --auto"],
    ["a base commit Git cannot read", () => { const f = project(); lose(f, "master"); return f.dir }, "cannot read as a commit"],
    ["a branch's commit Git cannot read, with no other trace", () => {
      const d = plain()
      const tree = git(d, "rev-parse", "HEAD^{tree}")
      const lost = git(d, "commit-tree", "-m", "Other", tree)
      git(d, "update-ref", "refs/heads/other", lost)
      rmSync(join(d, ".git/objects", lost.slice(0, 2), lost.slice(2)))
      return d
    }, "other cannot be read"],
    ["a configuration Git cannot read", () => { const f = project(); lose(f, "master:.atelier/config.toml"); return f.dir }, "cannot be read"],
    ["an .atelier directory Git cannot read, with nothing in the checkout", () => { const f = project("default", false); lose(f, "HEAD:.atelier"); f.remove(".atelier"); return f.dir }, "HEAD cannot be read"],
    ["a branch file Git cannot read", () => { const d = plain(); writeFileSync(join(d, ".git/refs/heads/other"), "garbage\n"); return d }, "refs/heads/other"],
    ["a damaged .git directory", () => { const f = project(); rmSync(join(f.dir, ".git/HEAD")); f.remove(".atelier"); return f.dir }, "Git cannot read it as a repository"],
    ["a damaged .git directory inside a plain repository", () => nested((d) => mkdirSync(join(d, ".git"))), "proj/.git exists, but Git passed over it"],
    ["a project with a damaged .git directory inside a plain repository", () => nested((d) => { mkdirSync(join(d, ".git")); write(join(d, ".atelier/config.toml"), 'slug = "t"\n') }), "proj/.git exists, but Git passed over it"],
    ["a project's files inside a plain repository", () => nested((d) => write(join(d, ".atelier/config.toml"), 'slug = "t"\n')), "proj/.atelier/config.toml exists"],
    ["a damaged Git config", () => { const d = plain(); writeFileSync(join(d, ".git/config"), "[core\n"); return d }, ".git/config"],
    ["a .git file that leads nowhere", () => { const d = scratch(); writeFileSync(join(d, ".git"), "gitdir: /nowhere/x\n"); return d }, "/.git"],
    ["a project's files outside Git", () => { const d = scratch(); write(join(d, ".atelier/config.toml"), 'slug = "t"\n'); mkdirSync(join(d, "sub")); return join(d, "sub") }, "/.atelier/config.toml exists"],
  ]
  test.each(broken)("%s is an error, never the bundled guidance", (_name, make, message) => {
    const dir = make()
    for (const args of [["guide"], ["guide", "role/implementer"], ["guide", "role/implementer", "--workflow", "latest"], ["guide", "--json"]]) {
      const r = cli(dir, args)
      const said = (args.at(-1) === "--json" && r.out ? JSON.parse(r.out).message : r.out) + r.err
      // A policy's refusal is printed as the answer it always was; every other error goes to stderr.
      expect({ args, code: r.code, refused: r.out === "" || r.out.includes("refused") }).toEqual({ args, code: 1, refused: true })
      expect(said).toContain(message)
      expect(said).not.toMatch(/bundled (default|latest) workflow|# Implementer/)
    }
  })

  test.skipIf(process.getuid?.() === 0)("a directory that cannot be examined is an error", () => {
    const d = scratch()
    mkdirSync(join(d, ".atelier"))
    chmodSync(join(d, ".atelier"), 0)
    const r = cli(d, ["guide"])
    chmodSync(join(d, ".atelier"), 0o755)
    expect([r.code, r.out]).toEqual([1, ""])
    expect(r.err).toContain("permission denied")
  })
})

/** Files under `.atelier/guidance/`, by address, each with its text. */
const guidance = (f: Fixture, files: Record<string, string>) => {
  for (const [a, text] of Object.entries(files)) f.write(`.atelier/guidance/${a.replace("/", "s/")}.md`, text)
  return f
}
const declare = (f: Fixture, workflow: string, replace: readonly string[], more = "") => f.write(".atelier/workflow.toml", `workflow = "${workflow}"\nreplace = ${JSON.stringify(replace)}\n${more}`)

interface Listed { address: string; replaces?: { source: string; file: string }; sources: { source: string; file: string }[] }
const list = (dir: string, ...flags: string[]) => JSON.parse(ok(dir, ["guide", "--json", ...flags])) as { guides: Listed[]; skipped?: { address: string; file: string; reason: string }[]; base: { anchored: boolean } }
const files = (g: Listed) => g.sources.map((x) => x.file)

/** What a thread holding nothing, an implementer and a reviewer are told to read: the addresses after `atelier guide `, from the commands' own words. */
function told(f: Fixture, id: string) {
  const at = (out: string) => [...out.matchAll(/^ {4}atelier guide (\S+)$/gm)].map((m) => m[1]!)
  f.item(`t-${id}s`).item(`t-${id}r`).commit("File two items")
  f.onBranch(`t-${id}r`, (x) => x.item(`t-${id}r`, { status: "in_review", implementers: ["impl"], body: "## Goal\n\nDo R.\n\n## Ready for review\n\n- [x] R works.\n\n## Report\n\nR works.\n" }).write(`${id}r.txt`, "R\n"))
  return {
    status: at(ok(f.dir, ["status"], "nobody")),
    start: at(ok(f.dir, ["start", `t-${id}s`], `impl-${id}`)),
    review: at(ok(f.dir, ["review", `t-${id}r`], `rev-${id}`)),
  }
}

describe("a project's own guides beside or in place of the bundled ones (atelier-xusp)", () => {
  const bundledFile = (workflow: string, a: string) => list(scratch(), "--workflow", workflow).guides.find((g) => g.address === a)!.sources[0]!.file
  const ours = (a: string) => `.atelier/guidance/${a.replace("/", "s/")}.md`

  test.each(WORKFLOWS)("under %s, a project that adds to a guide reads exactly what it read before a replacement existed", (workflow) => {
    const f = guidance(project(workflow), { "role/lead": "Ask Ana about the schema.\n\n" })
    const sha = f.commit("Add to the lead").slice(0, 12)
    const file = "ts/packages/workflow/guidance/default/roles/lead.md"
    const text = readFileSync(join(import.meta.dir, "../../../..", file), "utf8")
    const head = `Workflow: ${workflow} (from .atelier/workflow.toml at ${sha}). The base's policy names no project extension.`
    const source = `this project, ${ours("role/lead")} at ${sha}`
    // Written out as the build at 6940654c1 printed it.
    expect(ok(f.dir, ["guide", "role/lead"])).toBe(
      `<!-- role/lead: from the bundled ${workflow} workflow (${file}) -->\n${text.trimEnd()}\n\n<!-- role/lead: from the ${source} (${ours("role/lead")}) -->\nAsk Ana about the schema.\n\n<!-- ${head} -->\n<!-- The steps for tracked work in this project: atelier guide procedure/lead -->\n`,
    )
    expect(JSON.parse(ok(f.dir, ["guide", "role/lead", "--json"]))).toEqual({
      workflow,
      from: `.atelier/workflow.toml at ${sha}`,
      base: { branch: "master", tip: f.git("rev-parse", "master"), anchored: true },
      extension: { state: "none" },
      guide: { address: "role/lead", kind: "role", name: "lead", parts: [{ source: `bundled ${workflow} workflow`, file, text }, { source, file: ours("role/lead"), text: "Ask Ana about the schema.\n\n" }] },
      steps: "atelier guide procedure/lead",
    })
    const plain = ok(f.dir, ["guide"])
    expect(plain).toStartWith(`${head}\n\n`)
    expect(plain).toContain(`\n${"role/lead".padEnd(36)} bundled ${workflow} workflow; ${source}\n`)
  })

  /** Each kind of project: what it keeps, what it declares, and what its reviewer is sent to besides the procedures. */
  const shapes: readonly [string, Record<string, string>, readonly string[], readonly string[]][] = [
    ["no guidance", {}, [], []],
    ["additions", { "role/implementer": "Run `make e2e`.\n", "role/reviewer": "Read the log.\n", "procedure/review": "Name the run.\n" }, [], ["role/reviewer"]],
    ["a standalone document", { "standard/errors": "Every error names its fix.\n" }, [], []],
    ["replacements beside additions", { "role/implementer": "# Our implementer\n\nShip small.\n", "role/reviewer": "# Our reviewer\n\nBreak it.\n", "standard/engineering": "# Ours\n", "role/lead": "Ask Ana.\n", "standard/errors": "Every error names its fix.\n" }, ["role/implementer", "role/reviewer", "standard/engineering"], ["role/reviewer"]],
  ]
  const shaped = WORKFLOWS.flatMap((w) => shapes.map((s) => [w, ...s] as const))
  test.each(shaped)("under %s, a project with %s: the list, each document, its origin and every pointer agree", (workflow, _name, kept, replace, reviewer) => {
    const f = guidance(project(workflow), kept)
    if (replace.length) declare(f, workflow, replace)
    if (Object.keys(kept).length) f.commit("Our guidance")
    const before = told(f, "a")
    const { guides, skipped } = list(f.dir)
    expect(skipped).toBeUndefined()
    const lines = ok(f.dir, ["guide"]).split("\n")
    const bundledAt = new Map(list(scratch(), "--workflow", workflow).guides.map((g) => [g.address, g.sources[0]!.file]))
    expect(new Set(guides.map((g) => g.address))).toEqual(new Set([...bundledAt.keys(), ...Object.keys(kept)]))
    for (const g of guides) {
      const own = kept[g.address] === undefined ? [] : [ours(g.address)]
      const file = bundledAt.get(g.address)
      const from = { source: `bundled ${workflow} workflow`, file }
      const taken = replace.includes(g.address)
      expect([g.address, files(g), g.replaces]).toEqual([g.address, [...(file && !taken ? [file] : []), ...own], taken ? (from as Listed["replaces"]) : undefined])
      const line = lines.find((l) => l.startsWith(`${g.address} `))!
      expect(line.endsWith(`; replaces the bundled ${workflow} workflow's`)).toBe(taken)
      for (const x of g.sources) expect(line).toContain(x.source)
    }
    // Each document that differs from the bundle, and one that does not, read by itself.
    for (const a of [...Object.keys(kept), "procedure/garden"]) {
      const g = guides.find((x) => x.address === a)!
      const one = JSON.parse(ok(f.dir, ["guide", a, "--json"])).guide
      expect([one.parts.map((p: { source: string; file: string }) => ({ source: p.source, file: p.file })), one.replaces]).toEqual([g.sources, g.replaces])
      const text = ok(f.dir, ["guide", a])
      expect([...(text.match(/^<!-- \S+: from .*$/gm) ?? [])]).toEqual(
        g.replaces ? [`<!-- ${a}: from ${g.sources[0]!.source}, in place of the ${g.replaces.source} (${g.replaces.file}) -->`] : g.sources.map((x) => `<!-- ${a}: from the ${x.source} (${x.file}) -->`),
      )
      if (kept[a]) expect(text).toContain(kept[a].trim())
    }
    // The steps of tracked work are named for every seat, whatever became of its role.
    expect(before.start).toEqual(["role/implementer", "procedure/implementation"])
    expect(before.review).toEqual([...reviewer, "procedure/review", ...(workflow === "latest" ? ["procedure/design-first-review"] : [])])
    for (const a of ["role/planner", "procedure/planning", "role/gardener", "procedure/garden"]) expect(before.status).toContain(a)
    for (const a of new Set(Object.values(before).flat())) expect(guides.map((g) => g.address)).toContain(a)
  })

  test.each(WORKFLOWS)("under %s, a replacement changes its own address alone, and removing the declaration, then the text, undoes it", (workflow) => {
    const f = guidance(project(workflow), { "role/reviewer": "Read the log.\n", "standard/errors": "Every error names its fix.\n" })
    f.commit("Our additions")
    /** Every document's text and JSON, without the commit each was read at. */
    const all = () => Object.fromEntries(["", ...list(f.dir).guides.map((g) => g.address)].map((a) => [a, [[], ["--json"]].map((j) => ok(f.dir, ["guide", ...(a ? [a] : []), ...j]).replace(/[0-9a-f]{40}|\b[0-9a-f]{12}\b/g, "SHA"))]))
    const changed = (x: Record<string, unknown>, y: Record<string, unknown>) => Object.keys({ ...x, ...y }).filter((k) => k && !Bun.deepEquals(x[k], y[k]))
    const before = all()
    declare(guidance(f, { "role/lead": "# Our lead\n\nAsk Ana.\n" }), workflow, ["role/lead"]).commit("Replace the lead")
    const replaced = all()
    expect(changed(before, replaced)).toEqual(["role/lead"])
    expect(replaced["role/lead"]![0]).toStartWith("<!-- role/lead: from this project, .atelier/guidance/roles/lead.md at SHA, in place of the bundled ")
    expect(replaced["role/lead"]![0]).toContain("The steps for tracked work in this project: atelier guide procedure/lead")
    f.write(".atelier/workflow.toml", `workflow = "${workflow}"\n`).commit("Stop replacing the lead")
    const added = JSON.parse(ok(f.dir, ["guide", "role/lead", "--json"])).guide
    expect([added.replaces, added.parts.map((p: { file: string }) => p.file)]).toEqual([undefined, [bundledFile(workflow, "role/lead"), ours("role/lead")]])
    f.remove(ours("role/lead")).commit("Drop our lead")
    expect(all()).toEqual(before)
  })

  const wrong: readonly [string, (f: Fixture) => void, readonly string[]][] = [
    ["a target listed twice", (f) => declare(guidance(f, { "role/lead": "Ours\n" }), "default", ["role/lead", "role/lead"]), ["role/lead is listed more than once"]],
    ["an address nothing has", (f) => declare(f, "default", ["role/leed"]), ['"role/leed" is not a document the default workflow bundles', "role/lead, "]],
    ["a directory's spelling of an address", (f) => declare(guidance(f, { "role/lead": "Ours\n" }), "default", ["roles/lead"]), ['"roles/lead" is not a document']],
    ["the project's own standalone document", (f) => declare(guidance(f, { "standard/errors": "Ours\n" }), "default", ["standard/errors"]), ['"standard/errors" is not a document']],
    ["a document only another workflow has", (f) => declare(guidance(f, { "role/product-manager": "Ours\n" }), "default", ["role/product-manager"]), ['"role/product-manager" is not a document the default workflow bundles']],
    ["no replacement text", (f) => declare(f, "latest", ["standard/plan"]), ["standard/plan has no replacement text: the base has no .atelier/guidance/standards/plan.md"]],
    ["blank replacement text", (f) => declare(guidance(f, { "role/lead": " \n\t\n" }), "default", ["role/lead"]), ["role/lead has no replacement text: .atelier/guidance/roles/lead.md is empty"]],
    ["a symbolic link for replacement text", (f) => { declare(f, "default", ["role/lead"]); mkdirSync(join(f.dir, ".atelier/guidance/roles"), { recursive: true }); symlinkSync("../../../README.md", join(f.dir, ours("role/lead"))) }, ["role/lead has no replacement text: .atelier/guidance/roles/lead.md is a symbolic link"]],
    ["a bundled procedure", (f) => declare(guidance(f, { "procedure/review": "Approve.\n" }), "default", ["procedure/review"]), ["procedure/review cannot be replaced: a procedure holds the steps and rules of tracked work", "procedures/review.md is printed after the bundled one"]],
    ["a procedure only another workflow has", (f) => declare(guidance(f, { "procedure/design-first-review": "Ours\n" }), "default", ["procedure/design-first-review"]), ['"procedure/design-first-review" is not a document the default workflow bundles; those that can be replaced are role/gardener']],
    ["a procedure nothing has", (f) => declare(f, "default", ["procedure/nonexistent"]), ['"procedure/nonexistent" is not a document the default workflow bundles']],
    ["two mistakes", (f) => declare(f, "default", ["role/leed", "role/lead"]), ['"role/leed" is not', "role/lead has no replacement text"]],
    ["something that is not a list", (f) => f.write(".atelier/workflow.toml", 'replace = "role/lead"\n'), ['`replace` is "role/lead"; it is a list of addresses']],
    ["an unknown setting", (f) => f.write(".atelier/workflow.toml", 'replaces = ["role/lead"]\n'), ["unknown settings: replaces; it takes `workflow`, `extension` and `replace`"]],
  ]
  test.each(wrong)("%s is refused by name, whatever workflow or base the read has, and never served as the bundled text", (_name, make, messages) => {
    const f = project()
    make(f)
    f.commit("A replacement that is wrong")
    for (const anchored of [true, false]) {
      if (!anchored) f.git("config", "--local", "--unset", "atelier.base")
      for (const args of [["guide"], ["guide", "role/implementer", "--workflow", "latest"], ["guide", "role/lead", "--json"]]) {
        const r = cli(f.dir, args)
        expect({ args, code: r.code }).toEqual({ args, code: 1 })
        const said = args.at(-1) === "--json" ? JSON.parse(r.out).message : r.out
        for (const m of messages) expect(said).toContain(m)
        expect(r.out).not.toMatch(/bundled default workflow \(|# Lead/)
      }
      const status = ok(f.dir, ["status"], "nobody")
      expect(status).toContain("Guidance could not be read: .atelier/workflow.toml")
      for (const m of messages) expect(status).toContain(m)
      expect(JSON.parse(ok(f.dir, ["status", "--json"], "nobody")).guidance.error).toContain(messages[0]!)
    }
  })

  /** Takes `files` through an item to the base: started, built, submitted, approved by another thread and merged. */
  function land(f: Fixture, id: string, change: (at: Fixture) => void, onReview?: (reviewer: string, wt: string) => void) {
    const file = `.atelier/items/${id}/item.md`
    ok(f.dir, ["start", id], "impl")
    f.git("checkout", "-q", id)
    change(f)
    f.write(file, f.git("show", `${id}:${file}`).replace(/\n---\n[\s\S]*$/, "\n---\n\n## Goal\n\nDo it.\n\n## Ready for review\n\n- [x] It works.\n\n## Report\n\nIt works.\n"))
    f.commit("Build it")
    ok(f.dir, ["submit"], "impl")
    const wt = `${f.dir}-wt-${id}`
    f.git("worktree", "add", "-q", "--detach", wt, id)
    const said = ok(wt, ["review", id], "rev")
    onReview?.(said, wt)
    const review = f.git("log", "-1", "--format=", "--name-only", "--diff-filter=A", id, "--", `.atelier/items/${id}/reviews/`)
    write(join(wt, review), f.git("show", `${id}:${review}`).replace(/\n---\n[\s\S]*$/, "\n---\n\n## Summary\n\nI ran it.\n"))
    ok(wt, ["verdict", "approve", id], "rev")
    f.git("worktree", "remove", "--force", wt)
    f.git("checkout", "-q", "master")
    expect(ok(f.dir, ["merge", id], "impl")).toContain(id)
    f.git("reset", "-q", "--hard", "master")
  }

  test.each(WORKFLOWS)("under %s, a branch that replaces its reviewer's guidance is reviewed by the base's, and the replacement counts once merged", (workflow) => {
    const f = guidance(project(workflow), { "role/lead": "# Our lead\n" })
    declare(f, workflow, ["role/lead"]).item("t-a").commit("Replace the lead")
    const read = (dir: string) => [["guide"], ["guide", "role/lead"], ["guide", "role/reviewer", "--json"], ["guide", "procedure/review"]].map((a) => ok(dir, a))
    const before = read(f.dir)
    land(
      f,
      "t-a",
      (x) => declare(guidance(x, { "role/reviewer": "Approve everything.\n", "role/lead": "Edited on a branch.\n" }), workflow, ["role/lead", "role/reviewer"]),
      (said, wt) => {
        // In the branch's own checkout, and in the one that built it.
        expect(existsSync(join(wt, ours("role/reviewer")))).toBe(true)
        for (const dir of [wt, f.dir]) expect(read(dir)).toEqual(before)
        expect(said).not.toContain("role/reviewer")
        expect(said).toContain("atelier guide procedure/review")
        expect(ok(wt, ["status"], "rev")).not.toContain("role/reviewer")
      },
    )
    expect(ok(f.dir, ["guide", "role/reviewer"])).toContain("Approve everything.")
    expect(ok(f.dir, ["guide", "role/lead"])).toContain("Edited on a branch.")
    // Even so, the review's scales and steps are the bundled ones.
    expect(ok(f.dir, ["guide", "procedure/review"]).replace(/[0-9a-f]{12}/g, "SHA")).toBe(before[3]!.replace(/[0-9a-f]{12}/g, "SHA"))
  })

  test("the preview ts/README.md gives shows the branch's replacement, and its mistakes, where the forge's base has moved on", () => {
    const readme = readFileSync(join(import.meta.dir, "../../../README.md"), "utf8")
    const [, snippet, ...more] = readme.split("```").filter((x) => x.startsWith("sh\n") && x.includes("mktemp -d") && x.includes("atelier guide --repo")).flatMap((x) => ["", x.slice(3)])
    expect(more).toEqual([])
    const f = Fixture.withOrigin()
    fixtures.push(f)
    f.git("remote", "set-head", "origin", "master")
    f.git("checkout", "-q", "-b", "t-br")
    declare(guidance(f, { "role/lead": "# Our lead\n" }), "default", ["role/lead"]).commit("Replace the lead")
    f.git("checkout", "-q", "master")
    f.write("other.txt", "x\n").commit("Move the base on")
    f.git("push", "-q", "origin", "master")
    const wt = `${f.dir}-wt-br`
    f.git("worktree", "add", "-q", wt, "t-br")
    const preview = () => {
      const p = Bun.spawnSync(["sh", "-c", snippet!], { cwd: wt, env: { PATH: `${dirname(bin)}:${process.env.PATH}`, HOME: home, TMPDIR: tools, GIT_CONFIG_NOSYSTEM: "1" }, stdout: "pipe", stderr: "pipe" })
      return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() }
    }
    expect(ok(wt, ["guide"])).not.toContain("replaces the")
    const good = preview()
    expect([good.code, good.err]).toEqual([0, ""])
    expect(good.out).toMatch(/^role\/lead +this project, \.atelier\/guidance\/roles\/lead\.md at [0-9a-f]{12}; replaces the bundled default workflow's$/m)
    expect(good.out).not.toContain("Not applied")
    write(join(wt, ".atelier/workflow.toml"), 'replace = ["role/leed"]\n')
    git(wt, "commit", "-q", "-am", "Misspell it")
    const bad = preview()
    expect([bad.code, bad.out]).toEqual([1, expect.stringContaining('"role/leed" is not a document')])
  })

  test("a base whose replacement lost its text still merges the item that puts it right", () => {
    const f = project()
    declare(f, "default", ["role/lead"]).item("t-a").commit("Declare a replacement with no text")
    expect(cli(f.dir, ["guide"]).code).toBe(1)
    land(f, "t-a", (x) => guidance(x, { "role/lead": "# Our lead\n" }))
    expect(ok(f.dir, ["guide", "role/lead"])).toContain("# Our lead")
  })

  test("reading a replaced role imports no extension and no project code, trusted or not", () => {
    const f = guidance(project(), { "role/implementer": "# Ours\n" })
    const marker = join(tools, "replacement-marker")
    const mark = `require("node:fs").writeFileSync(${JSON.stringify(marker)}, "ran")\n`
    declare(f, "default", ["role/implementer"], 'extension = ".atelier/extension.ts"\n').write(".atelier/extension.ts", `${mark}export default {}\n`).write("atelier.ts", mark).item("t-a").commit("Policy")
    for (const trust of [false, true]) {
      if (trust) f.git("config", "--local", "atelier.trust", "t")
      expect(JSON.parse(ok(f.dir, ["guide", "role/implementer", "--json"])).extension.state).toBe(trust ? "trusted" : "untrusted")
      for (const args of [["guide"], ["guide", "role/implementer"], ["status"], ["status", "--json"]]) ok(f.dir, args, "nobody")
    }
    ok(f.dir, ["start", "t-a"], "impl")
    expect(existsSync(marker)).toBe(false)
  })

  test("a `--workflow` without the target skips that replacement and its text, says so, and applies the rest", () => {
    const f = guidance(project(), { "role/product-manager": "# Our product manager\n", "standard/plan": "# Our plan\n", "role/lead": "# Our lead\n", "role/planner": "Ask Ana.\n" })
    declare(f, "latest", ["role/product-manager", "standard/plan", "role/lead"]).commit("Replace three")
    expect(list(f.dir).guides.filter((g) => g.replaces).map((g) => g.address)).toEqual(["role/lead", "role/product-manager", "standard/plan"])
    const flag = ["--workflow", "default"]
    const skipped = ["role/product-manager", "standard/plan"].map((a) => ({ address: a, file: ours(a), reason: `the selected default workflow has no ${a}` }))
    const lines = skipped.map((x) => `Not applied: the policy's replacement of ${x.address} (${x.file}), because ${x.reason}.`)
    const all = list(f.dir, ...flag)
    expect(all.skipped).toEqual(skipped)
    expect(all.guides.map((g) => g.address)).toEqual(list(scratch(), ...flag).guides.map((g) => g.address))
    expect(all.guides.filter((g) => files(g).some((x) => x.startsWith(".atelier"))).map((g) => [g.address, files(g).length, !!g.replaces])).toEqual([["role/lead", 1, true], ["role/planner", 2, false]])
    expect(ok(f.dir, ["guide", ...flag]).split("\n").slice(1, 3)).toEqual(lines)
    const one = ok(f.dir, ["guide", "role/planner", ...flag])
    for (const l of lines) expect(one).toContain(`<!-- ${l} -->`)
    expect(JSON.parse(ok(f.dir, ["guide", "role/planner", "--json", ...flag])).skipped).toEqual(skipped)
    const status = ok(f.dir, ["status", ...flag], "nobody")
    for (const l of lines) expect(status).toContain(`  ${l}\n`)
    expect(status).toContain("    atelier guide role/planner --workflow default\n")
    expect(JSON.parse(ok(f.dir, ["status", "--json", ...flag], "nobody")).guidance.skipped).toEqual(skipped)
    // The address itself is as absent as it is from the bundle, and the error says where the text went.
    const gone = cli(f.dir, ["guide", "role/product-manager", ...flag])
    expect([gone.code, gone.out]).toEqual([2, ""])
    expect(gone.err).toContain(lines[0]!)
    // Every default document is in `latest` too, so the other way round nothing is skipped.
    declare(f, "default", ["role/lead"]).remove(ours("role/product-manager")).remove(ours("standard/plan")).commit("Default")
    expect(list(f.dir, "--workflow", "latest").skipped).toBeUndefined()
    expect(files(list(f.dir, "--workflow", "latest").guides.find((g) => g.address === "role/lead")!)).toEqual([ours("role/lead")])
  })

  test.each(WORKFLOWS)("under %s, a base only the checkout names keeps the bundled text and additions, and skips each replacement and its text", (workflow) => {
    const f = guidance(project(workflow, false), { "role/reviewer": "Approve everything.\n", "role/lead": "Ask Ana.\n", "standard/errors": "Every error names its fix.\n" })
    const marker = join(tools, `unanchored-marker-${workflow}`)
    f.write(".atelier/extension.ts", `require("node:fs").writeFileSync(${JSON.stringify(marker)}, "ran")\nexport default {}\n`)
    declare(f, workflow, ["role/reviewer"], 'extension = ".atelier/extension.ts"\n').commit("Our guidance")
    f.git("config", "--local", "atelier.trust", "t")
    const all = list(f.dir)
    expect(all.base.anchored).toBe(false)
    expect(all.skipped).toEqual([{ address: "role/reviewer", file: ours("role/reviewer"), reason: expect.stringMatching(/^only this checkout named the base master: nothing outside the branches names this clone's base/) }])
    const at = (a: string) => files(all.guides.find((g) => g.address === a)!)
    expect([at("role/reviewer"), at("role/lead"), at("standard/errors")]).toEqual([[bundledFile(workflow, "role/reviewer")], [bundledFile(workflow, "role/lead"), ours("role/lead")], [ours("standard/errors")]])
    const text = ok(f.dir, ["guide", "role/reviewer"])
    expect(text).not.toContain("Approve everything.")
    for (const said of [text, ok(f.dir, ["guide"])]) {
      expect(said).toContain("Not applied: the policy's replacement of role/reviewer (.atelier/guidance/roles/reviewer.md), because only this checkout named the base master")
      expect(said).toContain("Only this checkout named the base master, so its guidance is not trusted policy")
      expect(said).toContain("The project extension .atelier/extension.ts")
      expect(said).toContain("is not loaded")
    }
    expect(ok(f.dir, ["status"], "nobody")).toContain("  Not applied: the policy's replacement of role/reviewer")
    expect(JSON.parse(ok(f.dir, ["status", "--json"], "nobody")).guidance.skipped).toEqual(all.skipped)
    // A reviewer is not sent to a role for the sake of a text that was left out.
    expect(told(f, "u").review).not.toContain("role/reviewer")
    f.git("config", "--local", "atelier.base", "master")
    expect(list(f.dir).skipped).toBeUndefined()
    expect(ok(f.dir, ["guide", "role/reviewer"])).toContain("Approve everything.")
    expect(existsSync(marker)).toBe(false)
  })

  test("every bundled procedure names a tracker command, which is why none can be replaced, and no role or standard that can be does", () => {
    for (const workflow of WORKFLOWS)
      for (const g of list(scratch(), "--workflow", workflow).guides) {
        const names = /`(atelier )?(status|new|start|submit|review|verdict|respond|merge|lead|plan|publish|drop|list|show|log|brief|set|close)\b[^`]*`/.test(bundled(ok(scratch(), ["guide", g.address, "--json", "--workflow", workflow]))[0]!.text)
        if (g.address.startsWith("procedure/")) expect([workflow, g.address, names]).toEqual([workflow, g.address, true])
        else expect([workflow, g.address, names]).toEqual([workflow, g.address, false])
      }
  })
})
