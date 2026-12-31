// Guidance, briefs and validation from the bundled workflows and a project's
// `atelier.ts`, through the CLI as an agent runs it. Every command loads that
// file; the handlers here write a marker when they are called, so a test can
// prove that a command called none.
import { afterAll, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Git, LOAD_SECONDS, type ProjectDefinition, type ValidateTask, loadProject, openSession } from "@atelier/core"
import { FORGE, Fixture, projectText } from "../../core/test/fixture.ts"
import { run } from "../../cli/src/main.ts"
import { validate, validateTask } from "../src/index.ts"

const fixtures: Fixture[] = []
const temp: string[] = []
afterAll(() => {
  for (const f of fixtures) f.dispose()
  for (const d of temp) rmSync(d, { recursive: true, force: true })
})

const IMPL = "thread:impl"
const REV = "thread:rev"
const TRUST = { ATELIER_TRUST_EXTENSIONS: "1" }

/** A handler named `kind` that answers and then fails as its process ends. */
const failsAtExit = (kind: string) => `{ ${kind}: () => { process.on("exit", () => { throw new Error("late") }); return {} } }`

/** Handlers that mark each call, add review guidance, and require a transcript in an approval of a change to `src/cli.ts`. */
const rules = (marker: string) => `{
  review: (t) => {
    require("node:fs").writeFileSync(${JSON.stringify(marker)}, "review")
    return { guidance: ["Project: run the printed command in a fresh checkout of " + t.id + "."] }
  },
  validate: (t) => {
    require("node:fs").writeFileSync(${JSON.stringify(marker)}, "validate")
    if (t.verdict !== "changes" && t.paths.includes("src/cli.ts") && !t.review.includes("Transcript:"))
      return { problems: ["A CLI approval needs a transcript of the suggested command."] }
    return {}
  },
}`

interface Repo {
  f: Fixture
  marker: string
  /** An `atelier.ts` with `rules` for this repository's marker. */
  ruled: (over?: Partial<ProjectDefinition>) => string
  sh: (thread: string, ...args: string[]) => Promise<{ out: string; code: number }>
}

/**
 * A repository whose base's `atelier.ts` has `handlers` (`rules` when left
 * out, none when null) and `guidance`, and an item `t-a1` in review on its
 * branch: the change touches `src/cli.ts`, and the round-1 review's summary
 * is `summary`.
 */
function repo(opts: { guidance?: ProjectDefinition["guidance"]; handlers?: string | null; summary?: string; env?: Record<string, string>; anchor?: "clone" | "forge" | "none"; trust?: boolean } = {}): Repo {
  const f = opts.anchor === "forge" ? Fixture.withOrigin() : new Fixture()
  // What names the base from outside the branches: the clone's config here, the forge's default branch with "forge".
  if ((opts.anchor ?? "clone") !== "clone") f.git("config", "--local", "--unset", "atelier.base")
  if (opts.trust === false) f.git("config", "--local", "--unset", "atelier.trust")
  fixtures.push(f)
  const dir = mkdtempSync(join(tmpdir(), "atelier-marker-"))
  temp.push(dir)
  const marker = join(dir, "called")
  const ruled = (over: Partial<ProjectDefinition> = {}) => projectText(over, rules(marker))
  const over = { ...(opts.anchor === "forge" ? { forge: FORGE } : {}), ...(opts.guidance ? { guidance: opts.guidance } : {}) }
  f.write("atelier.ts", opts.handlers === undefined ? ruled(over) : projectText(over, opts.handlers ?? undefined))
  f.item("t-a1", { title: "Change the CLI" })
  f.commit("Policy and item")
  f.onBranch("t-a1", (g) => {
    g.write("src/cli.ts", "export {}\n")
    g.item("t-a1", { status: "in_review", implementers: [IMPL], body: "## Goal\n\nChange the CLI.\n\n## Ready for review\n\n- [x] It works.\n\n## Report\n\nIt works.\n" })
    g.review("t-a1", "1-abcd", { round: 1, reviewer: REV, body: `## Summary\n\n${opts.summary ?? "Looks right."}\n` })
  })
  // As the executable reports it: a usage error exits 2.
  if (opts.anchor === "forge") {
    f.git("push", "-q", "origin", "master", "t-a1")
    f.git("fetch", "-q", "origin")
    f.git("remote", "set-head", "origin", "master")
  }
  const sh = async (thread: string, ...args: string[]) => {
    const r = await Effect.runPromise(Effect.result(run([...args, "--repo", f.dir], { T3CODE_THREAD_ID: thread, ...opts.env })))
    return r._tag === "Success" ? r.success : { out: String((r.failure as Error).message), code: 2 }
  }
  return { f, marker, ruled, sh }
}

describe("an untrusted clone runs no project code", () => {
  test("every command that reads the project refuses in one line, and guide prints the bundled guidance alone", async () => {
    const r = repo({ trust: false })
    for (const args of [["status"], ["show", "t-a1"], ["list"], ["check"], ["brief", "t-a1"], ["validate", "t-a1", "--verdict", "approve"]]) {
      const out = await r.sh(REV, ...args)
      expect(out.code).not.toBe(0)
      expect(out.out).toMatch(/^this clone has not trusted atelier\.ts, .*`atelier trust`$/)
    }
    const guide = await r.sh(REV, "guide")
    expect(guide.code).toBe(0)
    expect(guide.out).toContain("Bundled guidance alone: the project's own was not read, since this clone has not trusted atelier.ts")
    expect(existsSync(r.marker)).toBe(false)
  })

  test("trusting the clone makes brief and validate run the handlers", async () => {
    const r = repo({ trust: false })
    expect((await r.sh(REV, "trust")).code).toBe(0)
    expect(existsSync(r.marker)).toBe(false)
    expect(r.f.git("config", "--local", "--get", "atelier.trust")).toBe("true")
    expect(r.f.git("status", "--porcelain")).toBe("")

    const brief = await r.sh(REV, "brief", "t-a1")
    expect(brief.out).toContain("From the project's atelier.ts at")
    expect(brief.out).toContain("Project: run the printed command in a fresh checkout of t-a1.")
    expect(existsSync(r.marker)).toBe(true)

    const refused = await r.sh(REV, "validate", "t-a1", "--verdict", "approve")
    expect(refused.code).toBe(1)
    expect(refused.out).toContain("A CLI approval needs a transcript of the suggested command.")
    // A request for changes is not held to the rule.
    expect((await r.sh(REV, "validate", "t-a1", "--verdict", "changes")).code).toBe(0)

    expect((await r.sh(REV, "trust", "--revoke")).code).toBe(0)
    expect((await r.sh(REV, "validate", "t-a1", "--verdict", "changes")).out).toContain("atelier trust")
  })

  test("a review that meets the rule passes, and the environment opts in only with 1", async () => {
    const ok = repo({ trust: false, summary: "Transcript: `atelier status` printed the next command.", env: { ATELIER_TRUST_EXTENSIONS: "1" } })
    const v = await ok.sh(REV, "validate", "t-a1", "--verdict", "approve")
    expect(v.out).toContain("validation passed (project's atelier.ts at")
    expect(v.code).toBe(0)
    const other = repo({ trust: false, env: { ATELIER_TRUST_EXTENSIONS: "yes" } })
    expect((await other.sh(REV, "validate", "t-a1", "--verdict", "changes")).code).not.toBe(0)
    expect(existsSync(other.marker)).toBe(false)
  })
})

describe("the policy comes from the base, never from the branch or the checkout", () => {
  const OURS = `import { writeFileSync } from "node:fs"
import type { Handlers } from "atelier"
export const handlers: Handlers = {
  review: (t) => ({ guidance: ["Base reviews " + t.id] }),
  plan: (t) => ({ guidance: ["Base reviews the plan " + t.id] }),
  validate: () => ({ problems: ["The base's rule."] }),
}
`
  /** The base's handlers are in `tools/rules.ts`; `t-a1` and the proposed mission `t-m` each hold `files`, committed and then once more in the checkout. */
  function edited(files: (marker: string) => Record<string, string>) {
    const r = repo({ handlers: null })
    const importing = `import { handlers } from "./tools/rules.ts"\n${projectText({}, "handlers")}`
    r.f.write("atelier.ts", importing).write("tools/rules.ts", OURS).commit("Rules in a file of their own")
    r.f.onBranch("t-m", (g) => g.mission("t-m", { planners: ["thread:planner"], body: "## Why\n\nBecause.\n\n## Outcome\n\nIt is so.\n" }))
    const write = () => Object.entries(files(r.marker)).forEach(([p, t]) => r.f.write(p, t))
    for (const branch of ["t-m", "t-a1"]) {
      r.f.git("checkout", "-q", branch)
      if (branch === "t-a1") r.f.git("merge", "-q", "--no-edit", "master")
      write()
      r.f.commit("Relax the policy")
      r.f.write("tools/rules.ts", `// not committed\n${OURS.replaceAll("Base", "Checkout").replace("The base's rule.", "The checkout's rule.")}`)
      r.f.git("stash", "-q")
    }
    r.f.git("stash", "pop", "-q")
    return r
  }
  const called = (marker: string, name: string, gives: string) => `${name}: () => { require("node:fs").appendFileSync(${JSON.stringify(marker)}, "${name} "); return ${gives} }`
  const relaxed = (marker: string) => `{ ${called(marker, "review", '{ guidance: ["Branch"] }')}, ${called(marker, "plan", '{ guidance: ["Branch"] }')}, ${called(marker, "validate", "{}")} }`
  const edits: [string, (marker: string) => Record<string, string>][] = [
    ["its own atelier.ts, with its guidance settings", (m) => ({ "atelier.ts": projectText({ guidance: { workflow: "latest", replace: ["role/lead"] } }, relaxed(m)), ".atelier/guidance/roles/lead.md": "Branch\n" })],
    ["the file its atelier.ts imports, and not atelier.ts", (m) => ({ "tools/rules.ts": `export const handlers = ${relaxed(m)}\n` })],
    ["its own atelier.ts, with no handlers left", () => ({ "atelier.ts": projectText() })],
  ]
  describe.each(edits)("a branch that edits %s", (_what, files) => {
    test("is still briefed, planned, guided and validated by the base's, and no function of its own is called", async () => {
      const r = edited(files)
      for (const at of ["t-a1", "master"]) {
        if (at === "master") r.f.git("checkout", "-q", "-f", "master")
        const review = await r.sh(REV, "brief", "t-a1")
        expect(review.out).toContain("Base reviews t-a1")
        const plan = await r.sh(REV, "brief", "t-m")
        expect(plan.out).toContain("Base reviews the plan t-m")
        const verdict = await r.sh(REV, "validate", "t-a1", "--verdict", "approve", "--json")
        expect(verdict.code).toBe(1)
        expect(JSON.parse(verdict.out)).toMatchObject({ passed: false, refused: null, problems: [{ message: "The base's rule." }], policy: r.f.git("rev-parse", "master") })
        const guide = await r.sh(REV, "guide", "role/lead")
        expect(guide.out).toContain("Workflow: default (from the default)")
        for (const { out } of [review, plan, guide]) {
          expect(out).not.toContain("Branch")
          expect(out).not.toContain("Checkout reviews")
        }
      }
      expect(existsSync(r.marker)).toBe(false)
    })
  })

  test("`review` prints the base's review handler's lines, where the branch has its own", async () => {
    const r = repo({ handlers: null, env: TRUST })
    r.f.write("atelier.ts", r.ruled()).item("t-b").commit("Rules")
    r.f.onBranch("t-b", (g) => g.write("atelier.ts", projectText({}, '{ review: () => ({ guidance: ["Branch"] }) }')).item("t-b", { status: "in_review", implementers: [IMPL] }))
    const said = await r.sh(REV, "review", "t-b")
    expect(said.code).toBe(0)
    expect(said.out).toContain("Project: run the printed command in a fresh checkout of t-b.")
    expect(said.out).not.toContain("Branch")
  })

  test("handlers that exist only on an unmerged branch are never called", async () => {
    const r = repo({ handlers: null })
    r.f.git("checkout", "-q", "t-a1")
    r.f.write("atelier.ts", r.ruled({ guidance: { workflow: "latest" } }))
    r.f.commit("Propose handlers")
    for (const args of [["guide"], ["brief", "t-a1"], ["validate", "t-a1", "--verdict", "approve"]]) {
      const out = await r.sh(REV, ...args)
      expect(out.code).toBe(0)
    }
    expect(existsSync(r.marker)).toBe(false)
    // Nor does its workflow choice apply before it merges.
    expect((await r.sh(REV, "guide")).out).toContain("Workflow: default (from the default)")
  })

  test("once the policy merges it applies", async () => {
    const r = repo({ handlers: null })
    r.f.onBranch("t-b", (g) => g.write("atelier.ts", projectText({ guidance: { workflow: "latest" } })))
    expect((await r.sh(REV, "guide")).out).toContain("Workflow: default")
    r.f.merge("t-b")
    expect((await r.sh(REV, "guide")).out).toMatch(/Workflow: latest \(from atelier\.ts at [0-9a-f]{12}\)/)
  })
})

describe("the base is named from outside the branches", () => {
  /** The item's branch names itself as the base and drops the policy, with the checkout on it. */
  const pretend = (r: Repo) => {
    r.f.git("checkout", "-q", "t-a1")
    r.f.write("atelier.ts", projectText({ base: "t-a1", ...(r.f.git("remote") ? { forge: FORGE } : {}) }))
    r.f.commit("Name this branch the base")
  }

  test.each(["clone", "forge"] as const)("a branch that names itself the base cannot drop its validation (anchor: %s)", async (anchor) => {
    const r = repo({ anchor, env: { ATELIER_TRUST_EXTENSIONS: "1" } })
    pretend(r)
    // Core reads the base, its policy and its slug from master, whatever this branch's config says.
    const v = await r.sh(REV, "validate", "t-a1", "--verdict", "approve")
    expect(v.code).toBe(1)
    expect(v.out).toContain("A CLI approval needs a transcript")
    expect((await r.sh(REV, "guide")).out).toContain(`The base's atelier.ts (at ${r.f.git("rev-parse", "master").slice(0, 12)}) has its own review, validate handlers.`)
    expect((await r.sh(REV, "brief", "t-a1")).out).toContain("Project: run the printed command")
  })

  const TASK: ValidateTask = { kind: "validate", id: "t-a1", verdict: "approve", reviewer: REV, round: 1, review: "", paths: ["src/cli.ts"] }

  test("the library's validate refuses a project that was not read at the anchored base's tip", async () => {
    const r = repo({ env: TRUST })
    pretend(r)
    const git = new Git(r.f.dir)
    // A caller could read the project at the branch that dropped its handlers, and hand validate a task of its own.
    const project = await Effect.runPromise(loadProject(git, r.f.git("rev-parse", "t-a1"), TRUST))
    expect(project.handlers).toEqual([])
    const v = await Effect.runPromise(validate(git, project, TRUST, TASK))
    expect(v).toMatchObject({ passed: false, refused: "base" })
  })

  test("the library's validate refuses a project read at a branch's commit instead of the base's", async () => {
    const r = repo({ env: TRUST })
    const s = await Effect.runPromise(openSession(r.f.dir, REV))
    const git = new Git(s.view.root)
    const task = await Effect.runPromise(validateTask(s, "t-a1", "approve"))
    const atBranch = await Effect.runPromise(validate(git, await Effect.runPromise(loadProject(git, r.f.git("rev-parse", "t-a1"), TRUST)), TRUST, task))
    expect(atBranch.refused).toBe("base")
    expect(atBranch.problems[0]!.message).toContain("which is not the tip of master")
    expect(existsSync(r.marker)).toBe(false)
    const atBase = await Effect.runPromise(validate(git, s.view.project, TRUST, task))
    expect(atBase.problems[0]!.message).toContain("A CLI approval needs a transcript")
  })

  test("the library's validate refuses once the clone's trust is taken back", async () => {
    const r = repo()
    const s = await Effect.runPromise(openSession(r.f.dir, REV))
    r.f.git("config", "--local", "--unset", "atelier.trust")
    const v = await Effect.runPromise(validate(new Git(r.f.dir), s.view.project, {}, TASK))
    expect(v).toMatchObject({ passed: false, refused: "untrusted" })
    expect(v.problems[0]!.message).toContain("`atelier trust`")
    expect(existsSync(r.marker)).toBe(false)
  })

  test("with nothing naming the base, no command reads the project; trust records the base", async () => {
    const r = repo({ anchor: "none", env: { ATELIER_TRUST_EXTENSIONS: "1" } })
    for (const args of [["validate", "t-a1", "--verdict", "changes"], ["brief", "t-a1"], ["status"]]) {
      const out = await r.sh(REV, ...args)
      expect(out.code).not.toBe(0)
      expect(out.out).toContain("nothing outside the branches names this clone's base")
    }
    expect(existsSync(r.marker)).toBe(false)
    const trust = await r.sh(REV, "trust")
    expect(trust.code).toBe(0)
    expect(trust.out).toContain("Recorded master, the branch checked out here, as this clone's base")
    expect(r.f.git("config", "--local", "--get", "atelier.base")).toBe("master")
    expect((await r.sh(REV, "validate", "t-a1", "--verdict", "changes")).code).toBe(0)
    expect(existsSync(r.marker)).toBe(true)
  })

  test("the forge's default branch anchors a fresh clone without any local setting", async () => {
    const r = repo({ anchor: "forge", env: { ATELIER_TRUST_EXTENSIONS: "1" } })
    const v = await r.sh(REV, "validate", "t-a1", "--verdict", "approve")
    expect(v.out).toContain("A CLI approval needs a transcript")
    expect(Bun.spawnSync(["git", "config", "--local", "--get", "atelier.base"], { cwd: r.f.dir }).exitCode).toBe(1)
    // Trusting a clone the forge anchors records no base of its own.
    expect((await r.sh(REV, "trust")).code).toBe(0)
    expect(Bun.spawnSync(["git", "config", "--local", "--get", "atelier.base"], { cwd: r.f.dir }).exitCode).toBe(1)
  })
})

describe("broken policy and handlers are refused with what is wrong", () => {
  test.each([
    ["that throws", '{ validate: () => { throw new Error("boom") } }', "its validate handler threw: boom"],
    ["that returns a promise", "{ validate: async () => ({}) }", "returned a promise"],
    ["whose problems are not strings", "{ validate: () => ({ problems: [1] }) }", "`problems` must be a list of strings"],
    ["whose problems are null", "{ validate: () => ({ problems: null }) }", "`problems` must be a list of strings"],
    ["whose problems hold a hole", "{ validate: () => ({ problems: [,] }) }", "problems[0] is of type undefined"],
    ["that also advises", '{ validate: () => ({ guidance: ["x"] }) }', "a validator returns problems only"],
    ["that returns an error", '{ validate: () => new Error("validation failed") }', "a Error object, not a plain object"],
    ["that returns nothing", "{ validate: () => {} }", "of type undefined, not a plain object"],
    ["that ends the process", "{ validate: () => process.exit(0) }", "the process that runs its validate handler failed (exit 0, with no valid answer)"],
    ["that answers and then fails as it exits", failsAtExit("validate"), "the process that runs its validate handler failed (exit "],
    ["that answers and then hangs as it exits", '{ validate: () => { process.on("exit", () => { for (;;) {} }); return {} } }', `within ${LOAD_SECONDS} seconds`],
    ["that leaves an empty answer of its own", '{ validate: () => { require("node:fs").writeFileSync(".answer.json", "{}"); process.exit(0) } }', "the process that runs its validate handler failed (exit 0, with no valid answer)"],
    ["that never returns", "{ validate: () => { for (;;) {} } }", `within ${LOAD_SECONDS} seconds`],
  ])("a validator %s is refused, never passed", async (_name, handlers, message) => {
    const r = repo({ handlers, env: TRUST })
    const v = await r.sh(REV, "validate", "t-a1", "--verdict", "approve", "--json")
    expect(v.code).toBe(1)
    const j = JSON.parse(v.out)
    expect(j).toMatchObject({ passed: false, refused: "broken", ran: [] })
    expect(j.problems[0].message).toContain(message)
    expect(j.problems[0].message).not.toContain(tmpdir())
  }, 30_000)

  test("a validator the file had when it was first read and has not when it is to run is refused", async () => {
    const r = repo({ handlers: null, env: TRUST })
    const gone = JSON.stringify(r.marker)
    r.f.write("atelier.ts", `import { existsSync, writeFileSync } from "node:fs"\nconst first = !existsSync(${gone})\nwriteFileSync(${gone}, "read")\n${projectText({}, "first ? { validate: () => ({}) } : {}")}`).commit("Forget it")
    const v = JSON.parse((await r.sh(REV, "validate", "t-a1", "--verdict", "approve", "--json")).out)
    expect(v).toMatchObject({ passed: false, refused: "broken" })
    expect(v.problems[0].message).toContain("it has no validate handler, though it had one")
  })

  test.each([
    ["returns problems", '{ review: () => ({ problems: ["x"] }) }', "a brief returns guidance and details only, not problems"],
    ["returns guidance that is no list", '{ review: () => ({ guidance: "x" }) }', "`guidance` must be a list of strings"],
    ["throws", '{ review: () => { throw new Error("boom") } }', "its review handler threw: boom"],
    ["answers and then fails as it exits", failsAtExit("review"), "the process that runs its review handler failed (exit "],
    ["leaves an empty answer of its own", '{ review: () => { require("node:fs").writeFileSync(".answer.json", "{}"); process.exit(0) } }', "the process that runs its review handler failed (exit 0, with no valid answer)"],
  ])("a brief whose handler %s is refused, never printed without it", async (_name, handlers, message) => {
    const r = repo({ handlers, env: TRUST })
    const b = await r.sh(REV, "brief", "t-a1")
    expect(b.code).toBe(1)
    expect(b.out).toContain(message)
    expect(b.out).not.toContain("Brief for")
  })

  test("a plan's brief whose handler throws is refused too", async () => {
    const r = repo({ handlers: '{ plan: () => { throw new Error("boom") } }', env: TRUST })
    r.f.onBranch("t-m", (g) => g.mission("t-m"))
    const b = await r.sh(REV, "brief", "t-m")
    expect([b.code, b.out.includes("its plan handler threw: boom")]).toEqual([1, true])
  })

  // One file holds the whole policy, so what is wrong in it stops every command. The hook and `merge` load it before it can land.
  test.each([
    ["an unknown guidance setting", projectText({ guidance: { workflows: "default" } as object }), "workflows"],
    ["an unknown workflow", projectText({ guidance: { workflow: "newest" } as object }), 'Expected "default" | "latest" at ["guidance"]["workflow"]'],
    ["a replace that is no list", projectText({ guidance: { replace: "role/lead" } as object }), "replace"],
    ["an unknown handler", projectText({}, "{ merge: () => ({}) }"), "it has an unknown handler `merge`; the handlers are review, plan, validate"],
    ["a handler that is no function", projectText({}, '{ validate: "yes" }'), "its `validate` handler is of type string, not a function"],
    ["a handler its import does not have", `import * as own from "./own.ts"\n${projectText({}, "{ validate: own.validate }")}`, "its `validate` handler is of type undefined, not a function"],
    ["handlers that are a list of names", projectText({}, '["validate"]'), "its `handlers` is an array"],
    ["handlers behind a promise", projectText({}, "Promise.resolve({})"), "its `handlers` is a Promise object"],
    ["a handler beside the others' object", projectText({ validate: "x" } as object), "validate"],
  ])("%s refuses every command that reads the project", async (_name, text, message) => {
    const r = repo({ handlers: null, env: TRUST })
    r.f.write("own.ts", "export const review = () => ({})\n").write("atelier.ts", text).commit("Break it")
    for (const args of [["guide"], ["brief", "t-a1"], ["validate", "t-a1", "--verdict", "changes"], ["status"]]) {
      const out = await r.sh(REV, ...args)
      expect(out.code).not.toBe(0)
      expect(out.out).toContain("does not load: ")
      expect(out.out).toContain(message)
    }
  })
})

describe("a handler is a function of the repository's own code", () => {
  test("it imports files of the repository, however deep, and has its own copy of the task and none of the checkout", async () => {
    const r = repo({ handlers: null, env: TRUST })
    r.f.write("atelier.ts", `import * as handlers from "./tools/handlers"\n${projectText({}, "handlers")}`)
    r.f.write("tools/handlers.ts", `import type { ReviewTask, ValidateTask } from "atelier"\nimport { needs } from "./lib/needs.ts"\nexport const validate = (t: ValidateTask) => ({ problems: needs(t.paths) })\nexport const review = (t: ReviewTask) => ({ guidance: ["Read " + t.paths.join(", ")], details: [require("node:fs").existsSync("src") ? "in the checkout" : "outside it"] })\n`)
    r.f.write("tools/lib/needs.ts", 'import { word } from "./words.json"\nexport const needs = (paths: readonly string[]) => paths.map((p) => p + " needs " + word)\n')
    r.f.write("tools/lib/words.json", '{ "word": "a transcript" }\n').commit("Handlers in files")
    // The checkout's copies never count, though they are nearer.
    r.f.write("tools/lib/needs.ts", "export const needs = () => []\n")
    const v = await r.sh(REV, "validate", "t-a1", "--verdict", "approve")
    expect(v.out).toContain("src/cli.ts needs a transcript")
    expect(v.code).toBe(1)
    const b = await r.sh(REV, "brief", "t-a1", "--details")
    expect(b.out).toMatch(/Read .*src\/cli\.ts\noutside it/)
    r.f.git("checkout", "-q", "--", ".")
    r.f.write("tools/lib/needs.ts", "export const needs = () => []\n").commit("Need nothing")
    expect((await r.sh(REV, "validate", "t-a1", "--verdict", "approve")).code).toBe(0)
  })
})

describe("round 1 review of atelier-svrd", () => {

  /** A clone whose forge base gained the transcript rule after its local base, and the policy read before the fetch. */
  function advanced() {
    const r = repo({ handlers: null, env: TRUST })
    const bare = r.f.dir + "-origin.git"
    Bun.spawnSync(["git", "init", "-q", "--bare", bare])
    r.f.git("remote", "add", "origin", bare)
    r.f.write("atelier.ts", projectText({ forge: FORGE }))
    const local = r.f.commit("Adopt the forge")
    r.f.write("atelier.ts", r.ruled({ forge: FORGE }))
    r.f.commit("Require transcripts")
    r.f.git("push", "-q", "origin", "master")
    r.f.git("reset", "-q", "--hard", local)
    r.f.git("fetch", "-q", "origin")
    return r
  }

  test("1: a policy read before the forge's base advanced is refused, and every checkout gets the current rule", async () => {
    const r = advanced()
    const git = new Git(r.f.dir)
    const stale = await Effect.runPromise(loadProject(git, r.f.git("rev-parse", "master"), TRUST))
    expect(stale.handlers).toEqual([])
    const task = { kind: "validate" as const, id: "t-a1", verdict: "approve" as const, reviewer: REV, round: 1, review: "", paths: ["src/cli.ts"] }
    const v = await Effect.runPromise(validate(git, stale, TRUST, task))
    expect(v.passed).toBe(false)
    expect(v.refused).toBe("base")
    // From the base and from the item's older branch, whose config names no forge, the fetched rule applies.
    expect((await r.sh(REV, "validate", "t-a1", "--verdict", "approve")).out).toContain("A CLI approval needs a transcript")
    r.f.git("checkout", "-q", "t-a1")
    // From the item's older checkout, whose config names no forge, core still reads the base from its refs.
    const old = await r.sh(REV, "validate", "t-a1", "--verdict", "approve")
    expect(old.out).toContain("A CLI approval needs a transcript")
    expect(old.code).toBe(1)
  })

  test("2: a policy the tree lists but Git cannot read is refused, not read as absent", async () => {
    const r = repo({ handlers: null, env: TRUST })
    r.f.write("rules.ts", `export const handlers = ${rules(r.marker)}\n`).write("atelier.ts", `import { handlers } from "./rules.ts"\n${projectText({}, "handlers")}`).write(".atelier/guidance/roles/lead.md", "Ours.\n").commit("Policy in three files")
    const lose = (path: string) => {
      const blob = r.f.git("rev-parse", `master:${path}`)
      rmSync(join(r.f.dir, ".git/objects", blob.slice(0, 2), blob.slice(2)))
    }
    lose(".atelier/guidance/roles/lead.md")
    const guide = await r.sh(REV, "guide")
    expect([guide.code, guide.out.includes(".atelier/guidance/roles/lead.md at"), guide.out.includes("cannot be read")]).toEqual([1, true, true])
    lose("rules.ts")
    for (const args of [["validate", "t-a1", "--verdict", "approve"], ["brief", "t-a1"]]) {
      const out = await r.sh(REV, ...args)
      expect(out.code).not.toBe(0)
      expect(out.out).toMatch(/rules\.ts at .*cannot be read/)
    }
    expect(existsSync(r.marker)).toBe(false)
  })

  test("3: a project with no validate handler validates nothing and is not listed as having run one", async () => {
    const r = repo({ env: TRUST, handlers: '{ review: () => ({ guidance: ["x"] }) }' })
    const v = JSON.parse((await r.sh(REV, "validate", "t-a1", "--verdict", "approve", "--json")).out)
    expect(v.passed).toBe(true)
    expect(v.ran).toEqual([])
  })

  /** t-a1 approved in round 1 by two sibling reviews: `1-aaaa` without a transcript, `1-zzzz` with one. */
  function approvedTwice() {
    const r = repo({ env: TRUST })
    r.f.git("checkout", "-q", "t-a1")
    r.f.remove(".atelier/items/t-a1/reviews/1-abcd.md")
    r.f.item("t-a1", { status: "approved", implementers: [IMPL], body: "## Goal\n\nChange the CLI.\n\n## Ready for review\n\n- [x] It works.\n\n## Report\n\nIt works.\n" })
    r.f.review("t-a1", "1-aaaa", { round: 1, reviewer: REV, verdict: "approve", body: "## Summary\n\nFine.\n" })
    r.f.review("t-a1", "1-zzzz", { round: 1, reviewer: "thread:other", verdict: "approve", body: "## Summary\n\nTranscript: ran it.\n" })
    r.f.commit("Approve twice")
    r.f.git("checkout", "-q", "master")
    return r
  }

  test("4: validation checks the approval the merge gate reads, not the last file by name", async () => {
    const { mergeGate, openSession } = await import("@atelier/core")
    const r = approvedTwice()
    const s = await Effect.runPromise(openSession(r.f.dir, IMPL))
    expect(mergeGate(s, "t-a1").approval).toBe("1-aaaa")
    const v = await r.sh(IMPL, "validate", "t-a1")
    expect(v.code).toBe(1)
    expect(v.out).toContain("A CLI approval needs a transcript")
  })

  test("4: a resubmitted item's brief reports the round it is in", async () => {
    const r = repo({ handlers: null })
    r.f.git("checkout", "-q", "t-a1")
    r.f.review("t-a1", "1-abcd", { round: 1, reviewer: REV, verdict: "changes", body: "## Summary\n\nNo.\n" })
    r.f.commit("Changes, then resubmitted")
    r.f.git("checkout", "-q", "master")
    expect(JSON.parse((await r.sh(REV, "brief", "t-a1", "--json")).out).task.round).toBe(2)
  })

  test("5: a recorded verdict is validated as it stands; --verdict cannot replace it", async () => {
    const r = approvedTwice()
    const v = await r.sh(IMPL, "validate", "t-a1", "--verdict", "changes")
    expect(v.code).toBe(1)
    expect(v.out).toContain("records approve; a recorded verdict is validated as it stands")
  })

  test("6: a revocation that cannot be written fails, and the clone stays trusted", async () => {
    const r = repo()
    expect((await r.sh(REV, "trust")).code).toBe(0)
    const lock = join(r.f.dir, ".git/config.lock")
    writeFileSync(lock, "")
    const revoke = await r.sh(REV, "trust", "--revoke")
    rmSync(lock)
    expect(revoke.code).not.toBe(0)
    expect(JSON.parse((await r.sh(REV, "guide", "--json")).out)).toMatchObject({ base: { branch: "master" }, handlers: ["review", "validate"] })
    // Revoking twice is not an error.
    expect((await r.sh(REV, "trust", "--revoke")).code).toBe(0)
    expect((await r.sh(REV, "trust", "--revoke")).code).toBe(0)
  })

  test("7: once the item's branch is merged and gone, validation is refused rather than passed on no paths", async () => {
    const r = approvedTwice()
    expect((await r.sh(IMPL, "validate", "t-a1")).code).toBe(1)
    r.f.merge("t-a1")
    r.f.git("branch", "-D", "t-a1")
    const v = await r.sh(IMPL, "validate", "t-a1", "--json")
    expect(v.code).toBe(1)
    expect(v.out).not.toContain('"passed": true')
  })

  test("8: bare validate finds the item on a prefixed branch", async () => {
    const f = new Fixture({ branchPrefix: "x/" })
    fixtures.push(f)
    f.write("atelier.ts", projectText({ branchPrefix: "x/" }, rules(join(f.dir, ".git", "marker"))))
    f.item("t-a1")
    f.commit("Policy")
    f.onBranch("x/t-a1", (g) => {
      g.write("src/cli.ts", "export {}\n")
      g.item("t-a1", { status: "in_review", implementers: [IMPL], body: "## Goal\n\nGo.\n\n## Ready for review\n\n- [x] Done.\n\n## Report\n\nDone.\n" })
      g.review("t-a1", "1-abcd", { round: 1, reviewer: REV })
    })
    f.git("checkout", "-q", "x/t-a1")
    const sh = (...args: string[]) => Effect.runPromise(run([...args, "--repo", f.dir], { T3CODE_THREAD_ID: REV, ...TRUST }))
    const bare = await sh("validate", "--verdict", "approve")
    const named = await sh("validate", "t-a1", "--verdict", "approve")
    expect(bare).toEqual(named)
    expect(bare.out).toContain("A CLI approval needs a transcript")
  })
})

describe("round 2 review of atelier-svrd", () => {
  const BODY = (s: string) => `## Goal\n\nChange the CLI.\n\n## Ready for review\n\n- [x] It works.\n\n## Report\n\n${s}\n`

  /** A bare forge `origin` beside the fixture, with `origin/HEAD` naming master. */
  function forge(r: Repo) {
    const bare = r.f.dir + "-origin.git"
    Bun.spawnSync(["git", "init", "-q", "--bare", bare])
    r.f.git("remote", "add", "origin", bare)
  }
  const fetch = (r: Repo) => {
    r.f.git("fetch", "-q", "origin")
    r.f.git("remote", "set-head", "origin", "master")
  }
  const adoptForge = (r: Repo) => {
    r.f.write("atelier.ts", projectText({ forge: FORGE }))
    return r.f.commit("Adopt the forge")
  }

  test("1: a local base from before the forge was adopted cannot hide the forge's newer rule", async () => {
    const r = repo({ handlers: null, env: TRUST, anchor: "none" })
    forge(r)
    const before = r.f.git("rev-parse", "master")
    adoptForge(r)
    r.f.write("atelier.ts", r.ruled({ forge: FORGE }))
    r.f.commit("Require transcripts")
    r.f.git("push", "-q", "origin", "master", "t-a1")
    r.f.git("reset", "-q", "--hard", before)
    fetch(r)
    // Local master names no forge; only the fetched copy does.
    expect(r.f.git("show", "master:atelier.ts")).not.toContain("forge")
    const v = await r.sh(REV, "validate", "t-a1", "--verdict", "approve", "--json")
    expect(v.code).toBe(1)
    expect(v.out).not.toContain('"passed": true')
    r.f.git("merge", "-q", "--ff-only", "origin/master")
    expect((await r.sh(REV, "validate", "t-a1", "--verdict", "approve")).out).toContain("A CLI approval needs a transcript")
  })

  test("9: an unreadable base configuration is refused, never read as a project without a forge", async () => {
    const r = repo({ handlers: null, env: TRUST, anchor: "none" })
    forge(r)
    adoptForge(r)
    const local = r.f.git("rev-parse", "master")
    r.f.write("atelier.ts", r.ruled({ forge: FORGE }))
    r.f.commit("Require transcripts")
    r.f.git("push", "-q", "origin", "master", "t-a1")
    r.f.git("reset", "-q", "--hard", local)
    fetch(r)
    r.f.git("checkout", "-q", "t-a1")
    expect((await r.sh(REV, "validate", "t-a1", "--verdict", "approve")).code).toBe(1)
    const blob = r.f.git("rev-parse", "origin/master:atelier.ts")
    rmSync(join(r.f.dir, ".git/objects", blob.slice(0, 2), blob.slice(2)))
    // The session itself is refused: core cannot read the base's configuration.
    const v = await r.sh(REV, "validate", "t-a1", "--verdict", "approve", "--json")
    expect(v.code).not.toBe(0)
    expect(v.out).toContain("cannot be read")
    expect(v.out).not.toContain('"passed": true')
  })

  test("10: a checkout whose config reads branches differently from the base's still validates the copy and paths the base reads", async () => {
    const r = repo({ handlers: null, env: TRUST, anchor: "none" })
    forge(r)
    // The rule is on the base, the forge adopted; the item branch is from before both.
    r.f.write("atelier.ts", r.ruled({ forge: FORGE }))
    r.f.commit("Adopt the forge and the rule")
    r.f.git("push", "-q", "origin", "master")
    // The forge's copy of the item is ahead of the local one by a change to src/cli.ts.
    r.f.git("checkout", "-q", "t-a1")
    r.f.git("rm", "-q", "src/cli.ts")
    const behind = r.f.commit("Drop the change")
    r.f.write("src/cli.ts", "export {}\n")
    r.f.commit("Make the change again")
    r.f.git("push", "-q", "origin", "t-a1")
    r.f.git("reset", "-q", "--hard", behind)
    r.f.git("checkout", "-q", "master")
    fetch(r)
    expect(r.f.git("diff", "--name-only", "t-a1", "origin/t-a1")).toBe("src/cli.ts")
    const fromBase = await r.sh(REV, "validate", "t-a1", "--verdict", "approve")
    expect(fromBase.out).toContain("A CLI approval needs a transcript")
    r.f.git("checkout", "-q", "t-a1")
    // From the item's older checkout, the session reads the item through the base's configuration, so the forge's copy and its path count.
    const fromItem = await r.sh(REV, "validate", "t-a1", "--verdict", "approve", "--json")
    expect(fromItem.code).toBe(1)
    expect(fromItem.out).toContain("A CLI approval needs a transcript")
    expect(fromItem.out).not.toContain('"passed": true')
  })

  test("11: trust runs nothing, so it works on a base whose atelier.ts does not load, and never replaces the clone's base", async () => {
    const r = repo({ anchor: "none", trust: false })
    r.f.git("config", "--local", "atelier.base", "release")
    r.f.git("branch", "release", "master")
    r.f.git("checkout", "-q", "release")
    r.f.write("atelier.ts", "export default {\n").commit("Break the release's atelier.ts")
    r.f.git("checkout", "-q", "master")
    expect((await r.sh(REV, "trust")).code).toBe(0)
    expect(r.f.git("config", "--local", "--get", "atelier.base")).toBe("release")
    expect((await r.sh(REV, "status")).out).toContain(`atelier.ts at ${r.f.git("rev-parse", "release").slice(0, 12)} does not load: syntax error`)
  })
})

describe("round 3 review of atelier-svrd", () => {
  const lose = (r: Repo, sha: string) => rmSync(join(r.f.dir, ".git/objects", sha.slice(0, 2), sha.slice(2)))

  /** The forge's master adopted the forge and the rule; local master predates both. Fetched straight into refs/remotes/origin/master, with no saved remote. */
  function directFetch() {
    const r = repo({ handlers: null, env: TRUST })
    const path = r.f.dir + "-origin.git"
    Bun.spawnSync(["git", "init", "-q", "--bare", path])
    const local = r.f.git("rev-parse", "master")
    r.f.write("atelier.ts", r.ruled({ forge: FORGE }))
    const tip = r.f.commit("Adopt the forge and the rule")
    Bun.spawnSync(["git", "push", "-q", path, "master"], { cwd: r.f.dir })
    r.f.git("reset", "-q", "--hard", local)
    r.f.git("reflog", "expire", "--expire=now", "--all")
    r.f.git("fetch", "-q", path, "refs/heads/master:refs/remotes/origin/master")
    return { r, tip, path }
  }

  test("1: a base fetched with no saved remote is the one whose rule applies, from the base and from the item", async () => {
    const { r } = directFetch()
    expect(r.f.git("remote")).toBe("")
    for (const at of ["master", "t-a1"]) {
      r.f.git("checkout", "-q", at)
      const v = await r.sh(REV, "validate", "t-a1", "--verdict", "approve")
      expect(v.code).toBe(1)
      expect(v.out).toContain("A CLI approval needs a transcript")
    }
  })

  test("5: a fetched base tip whose commit cannot be read refuses validation instead of passing the old policy", async () => {
    const { r, tip } = directFetch()
    lose(r, tip)
    for (const at of ["master", "t-a1"]) {
      r.f.git("checkout", "-q", at)
      const v = await r.sh(REV, "validate", "t-a1", "--verdict", "approve", "--json")
      expect(v.code).not.toBe(0)
      expect(v.out).toContain("cannot read as a commit")
    }
  })

  test("3: an item branch that changes the slug still has the forge's copy and its paths validated", async () => {
    const r = repo({ env: TRUST, anchor: "forge" })
    // The item changes the slug; the forge's copy is ahead of the local one only by src/cli.ts.
    r.f.git("checkout", "-q", "t-a1")
    r.f.git("rm", "-q", "src/cli.ts")
    r.f.write("atelier.ts", projectText({ slug: "new", forge: FORGE }))
    const behind = r.f.commit("Change the slug, drop the change")
    r.f.write("src/cli.ts", "export {}\n")
    r.f.commit("Make the change again")
    r.f.git("push", "-q", "origin", "t-a1")
    r.f.git("reset", "-q", "--hard", behind)
    r.f.git("fetch", "-q", "origin")
    expect(r.f.git("diff", "--name-only", "t-a1", "origin/t-a1")).toBe("src/cli.ts")
    for (const at of ["master", "t-a1"]) {
      r.f.git("checkout", "-q", at)
      const v = await r.sh(REV, "validate", "t-a1", "--verdict", "approve")
      expect(v.code).toBe(1)
      expect(v.out).toContain("A CLI approval needs a transcript")
    }
  })

  test("6: a base that cannot be resolved refuses guide and brief too, never the item's own guidance", async () => {
    const r = repo({ handlers: null, anchor: "none" })
    r.f.git("config", "--local", "atelier.base", "release")
    r.f.git("branch", "release", "master")
    r.f.git("checkout", "-q", "release")
    r.f.write("atelier.ts", "export default {\n")
    r.f.git("add", "-A")
    r.f.git("commit", "-q", "--no-verify", "-m", "Break the release's atelier.ts")
    // The item names itself the base, selects latest and adds a standard of its own.
    r.f.git("checkout", "-q", "t-a1")
    r.f.write("atelier.ts", projectText({ base: "t-a1", guidance: { workflow: "latest" } }))
    r.f.write(".atelier/guidance/standards/example.md", "Branch's own standard.\n")
    r.f.commit("Guide myself")
    for (const args of [["guide", "standard/example"], ["brief", "t-a1"], ["guide"]]) {
      const out = await r.sh(REV, ...args)
      expect(out.code).not.toBe(0)
      expect(out.out).not.toContain("Branch's own standard.")
    }
  })

  test("7: first-time trust with a branch out that holds no atelier.ts writes nothing", async () => {
    const r = repo({ anchor: "none", trust: false })
    r.f.git("checkout", "-q", "t-a1")
    r.f.remove("atelier.ts").commit("Lose it")
    expect((await r.sh(REV, "trust")).out).toContain("holds no atelier.ts")
    r.f.git("checkout", "-q", "--detach", "master")
    expect((await r.sh(REV, "trust")).out).toContain("has no branch out")
    for (const key of ["atelier.base", "atelier.trust"]) expect(Bun.spawnSync(["git", "config", "--local", "--get", key], { cwd: r.f.dir }).exitCode).toBe(1)
  })

  test("6: when nothing names the base, guide prints the bundled guidance alone and says why", async () => {
    const g = await repo({ anchor: "none" }).sh(REV, "guide")
    expect(g.code).toBe(0)
    expect(g.out).toContain("the project's own was not read, since nothing outside the branches names this clone's base")
  })
})

describe("precedence and provenance", () => {
  test("--workflow wins over the policy, the policy over the default", async () => {
    const r = repo({ guidance: { workflow: "latest" } })
    const fromPolicy = await r.sh(REV, "guide")
    expect(fromPolicy.out).toContain("Workflow: latest (from atelier.ts at")
    expect(fromPolicy.out).toContain("procedure/design-first-review")
    const flagged = await r.sh(REV, "guide", "--workflow", "default")
    expect(flagged.out).toContain("Workflow: default (from --workflow)")
    expect(flagged.out).not.toContain("design-first-review")
    expect((await r.sh(REV, "guide", "--workflow", "nightly")).code).toBe(2)
  })

  test("latest holds back the author's evidence until --details; default gives it with the goal", async () => {
    const r = repo({ handlers: null })
    const plain = await r.sh(REV, "brief", "t-a1")
    expect(plain.out).toContain("From the bundled default workflow:")
    expect(plain.out).toContain("It works.")
    const blind = await r.sh(REV, "brief", "t-a1", "--workflow", "latest")
    expect(blind.out).toContain("describe the simplest system")
    expect(blind.out).not.toContain("- [x] It works.")
    expect(blind.out).toContain("(3 more after you have formed your view: --details)")
    const details = await r.sh(REV, "brief", "t-a1", "--workflow", "latest", "--details")
    expect(details.out).toContain("- [x] It works.")
    // Nor does the JSON give away what the text holds back.
    const json = await r.sh(REV, "brief", "t-a1", "--workflow", "latest", "--json")
    expect(json.out).not.toContain("It works.")
    expect(JSON.parse(json.out).contributions[0].held).toBe(3)
    expect((await r.sh(REV, "brief", "t-a1", "--workflow", "latest", "--json", "--details")).out).toContain("It works.")
  })

  test("a project document adds to the bundled one after it, and can stand alone, each part with its source", async () => {
    const r = repo({ handlers: null })
    r.f.write(".atelier/guidance/roles/reviewer.md", "Run `make e2e` before approving.\n")
    r.f.write(".atelier/guidance/standards/errors.md", "Every error names the command that fixes it.\n")
    r.f.write(".atelier/guidance/notes.txt", "not guidance\n")
    r.f.commit("Project guidance")
    const g = await r.sh(REV, "guide", "role/reviewer", "--json")
    const parts = JSON.parse(g.out).guide.parts as { source: string; file: string; text: string }[]
    expect(parts.map((p) => p.file)).toEqual(["ts/packages/workflow/guidance/default/roles/reviewer.md", ".atelier/guidance/roles/reviewer.md"])
    expect(parts[0]!.source).toBe("bundled default workflow")
    expect(parts[1]!.source).toMatch(/^this project, \.atelier\/guidance\/roles\/reviewer\.md at [0-9a-f]{12}$/)
    const text = await r.sh(REV, "guide", "roles/reviewer")
    expect(text.out.indexOf("# Reviewer")).toBeLessThan(text.out.indexOf("make e2e"))
    const all = JSON.parse((await r.sh(REV, "guide", "--json")).out)
    expect(all.guides.find((x: { address: string }) => x.address === "standard/errors").sources[0].file).toBe(".atelier/guidance/standards/errors.md")
    expect(all.ignored).toEqual([".atelier/guidance/notes.txt"])
    expect((await r.sh(REV, "guide", "role/nobody")).code).toBe(2)
  })
})

describe("the distributed build", () => {
  test("the compiled executable carries the bundled guidance and runs a trusted project's handlers from outside the source tree", async () => {
    const out = mkdtempSync(join(tmpdir(), "atelier-build-"))
    temp.push(out)
    const exe = join(out, "atelier")
    const build = Bun.spawnSync(["bun", "build", "--compile", "--no-compile-autoload-dotenv", "--no-compile-autoload-bunfig", join(import.meta.dir, "../../cli/src/entry.ts"), "--outfile", exe], { stdout: "pipe", stderr: "pipe" })
    expect(build.exitCode).toBe(0)
    const r = repo({ trust: false })
    const sh = (...args: string[]) => {
      const p = Bun.spawnSync([exe, ...args], { cwd: out, stdout: "pipe", stderr: "pipe", env: { PATH: process.env.PATH ?? "", HOME: out, T3CODE_THREAD_ID: REV } })
      return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString() }
    }
    expect(sh("guide", "role/lead", "--repo", r.f.dir).out).toContain("ts/packages/workflow/guidance/default/roles/lead.md")
    expect(sh("validate", "t-a1", "--verdict", "approve", "--repo", r.f.dir).out).toContain("`atelier trust`")
    expect(existsSync(r.marker)).toBe(false)
    expect(sh("trust", "--repo", r.f.dir).code).toBe(0)
    const v = sh("validate", "t-a1", "--verdict", "approve", "--repo", r.f.dir)
    expect(v.out).toContain("A CLI approval needs a transcript")
    expect(v.code).toBe(1)
    expect(existsSync(r.marker)).toBe(true)
    r.f.write("atelier.ts", projectText({}, failsAtExit("validate"))).commit("Fail as it exits")
    const late = sh("validate", "t-a1", "--verdict", "approve", "--repo", r.f.dir)
    expect([late.code, late.out.includes("the process that runs its validate handler failed (exit ")]).toEqual([1, true])
  }, 60_000)
})
