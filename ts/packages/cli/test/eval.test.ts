// Tests for `atelier eval`: inline expressions, statement sequences, `--file`,
// trusted accepted-base module loading with transitive local imports,
// bindings and collisions, durability across partial failures, caught refusals,
// invalid-item manual repair, trust enforcement with side-effect markers, and
// isolation from existing v3 commands.
import { afterEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { pathToFileURL } from "node:url"
import { Fixture, ownText } from "../../core/test/fixture.ts"
import { ensureEvalSdkPlugin } from "../src/eval-loader.ts"
import { UsageError, run } from "../src/main.ts"

const cliEntry = join(import.meta.dir, "../src/main.ts")

function spawnCli(
  dir: string,
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>> = { T3CODE_THREAD_ID: "dev:alice" },
) {
  const r = Bun.spawnSync([process.execPath, cliEntry, ...args, "--repo", dir], {
    env: { ...process.env, ...env },
    stdout: "pipe",
    stderr: "pipe",
  })
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() }
}

const cleanupDirs: string[] = []
const fixtures: Fixture[] = []

afterEach(() => {
  for (const f of fixtures.splice(0)) f.dispose()
  for (const d of cleanupDirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  cleanupDirs.push(dir)
  return dir
}

function writeRel(root: string, rel: string, content: string): void {
  const abs = join(root, rel)
  mkdirSync(dirname(abs), { recursive: true })
  writeFileSync(abs, ownText(root, rel, content), "utf8")
}

interface ProjectRepoOptions {
  readonly trust?: boolean
  readonly anchor?: boolean
  readonly markerFile?: string
  readonly version?: string
  readonly includeTriage?: boolean
  readonly includeCollisions?: boolean
}

function makeProjectRepo(opts: ProjectRepoOptions = {}): Fixture {
  const f = new Fixture()
  fixtures.push(f)
  const version = opts.version ?? "base-v1"
  const includeTriage = opts.includeTriage ?? true

  writeRel(
    f.dir,
    "lib/shared/tag.ts",
    `export const POLICY_VERSION = ${JSON.stringify(version)}\nexport function formatTag(tag: string): string {\n  return \`[\${POLICY_VERSION}] \${tag.trim().toLowerCase()}\`\n}\n`,
  )
  writeRel(
    f.dir,
    "lib/config.json",
    JSON.stringify({ minReviewers: 1, policyVersion: version }, null, 2) + "\n",
  )
  writeRel(
    f.dir,
    "lib/rules/index.ts",
    `import cfg from "../config.json"\nimport { POLICY_VERSION, formatTag } from "../shared/tag"\n\nexport const ruleVersion = (): string => POLICY_VERSION\nexport const minReviewers = cfg.minReviewers\nexport const normalizeTag = (raw: string): string => formatTag(raw)\n`,
  )
  writeRel(
    f.dir,
    "lib/helpers.ts",
    `import type { ProjectStore } from "@atelier/workflows"\nimport { normalizeTag, ruleVersion } from "./rules"\n\nexport function helperVersion(): string {\n  return ruleVersion()\n}\n\nexport function claimAndTag(\n  store: ProjectStore<any>,\n  id: string,\n  targetState: any,\n  rawTag: string,\n) {\n  const normalized = normalizeTag(rawTag)\n  return store.transition(id, targetState, {\n    assignee: store.actor,\n    tag: normalized,\n  })\n}\n`,
  )

  const markerSnippet = opts.markerFile
    ? `import { writeFileSync } from "node:fs"\nwriteFileSync(${JSON.stringify(opts.markerFile)}, "ran:" + ${JSON.stringify(version)})\n`
    : ""

  const statesSnippet = includeTriage
    ? `    open: { description: "New task awaiting work." },
    triage: { description: "Task under triage." },
    inProgress: {
      description: "Actively being worked on.",
      schema: Schema.Struct({
        title: Schema.String,
        assignee: Schema.String,
        reviewer: Schema.optional(Schema.String),
        tag: Schema.optional(Schema.String),
      }),
    },
    done: { description: "Completed task.", complete: true },`
    : `    open: { description: "New task awaiting work." },
    inProgress: {
      description: "Actively being worked on.",
      schema: Schema.Struct({
        title: Schema.String,
        assignee: Schema.String,
        reviewer: Schema.optional(Schema.String),
        tag: Schema.optional(Schema.String),
      }),
    },
    done: { description: "Completed task.", complete: true },`

  const triageTransitions = includeTriage
    ? `    { from: taskModel.states.open, to: taskModel.states.triage, description: "Move to triage." },
    { from: taskModel.states.triage, to: taskModel.states.inProgress, description: "Start after triage." },`
    : ""

  const collisionExports = opts.includeCollisions
    ? `\nexport const workflow = task\nexport function inspect() { return "project-inspect-export" }\n`
    : ""

  writeRel(
    f.dir,
    "atelier.ts",
    `${markerSnippet}import { defineProject } from "atelier"
import { defineModel, defineRule, Schema } from "@atelier/workflows"
import { claimAndTag, helperVersion, minReviewers } from "./lib/helpers.js"

const TaskSchema = Schema.Struct({
  title: Schema.String,
  assignee: Schema.optional(Schema.String),
  reviewer: Schema.optional(Schema.String),
  tag: Schema.optional(Schema.String),
})

const taskModel = defineModel({
  id: "task",
  description: "Track project tasks.",
  schema: TaskSchema,
  roles: {
    dev: { description: "Developer implementing work." },
    reviewer: { description: "Independent reviewer approving completion." },
  },
  states: {
${statesSnippet}
  },
})

const hasReviewer = defineRule(function hasReviewer() {
  return ({ item }: { readonly item: { readonly data: { readonly reviewer?: string; readonly assignee?: string } } }) =>
    typeof item.data.reviewer === "string" &&
    item.data.reviewer.length > 0 &&
    item.data.reviewer !== item.data.assignee
})

export const task = taskModel.workflow({
  initial: taskModel.states.open,
  transitions: [
${triageTransitions}
    {
      from: taskModel.states.open,
      to: taskModel.states.inProgress,
      description: "Claim and start work.",
      by: taskModel.roles.dev,
    },
    {
      from: taskModel.states.inProgress,
      to: taskModel.states.done,
      description: "Complete after independent review.",
      by: taskModel.roles.reviewer,
      requires: [hasReviewer()],
    },
  ],
})

export default defineProject({ slug: "t", base: "master", workflows: { task } })
export { claimAndTag, helperVersion }
export const policySummary = () => ({ version: helperVersion(), minReviewers })
${collisionExports}`,
  )

  // Export minReviewers through lib/helpers.ts as well so atelier.ts can import it from there.
  writeRel(
    f.dir,
    "lib/helpers.ts",
    `import type { ProjectStore } from "@atelier/workflows"\nimport { minReviewers, normalizeTag, ruleVersion } from "./rules"\n\nexport { minReviewers }\n\nexport function helperVersion(): string {\n  return ruleVersion()\n}\n\nexport function claimAndTag(\n  store: ProjectStore<any>,\n  id: string,\n  targetState: any,\n  rawTag: string,\n) {\n  const normalized = normalizeTag(rawTag)\n  return store.transition(id, targetState, {\n    assignee: store.actor,\n    tag: normalized,\n  })\n}\n`,
  )

  f.commit("Add atelier.ts workflow and helpers")
  if (!(opts.anchor ?? true)) f.git("config", "--local", "--unset", "atelier.base")
  if (!(opts.trust ?? true)) f.git("config", "--local", "--unset", "atelier.trust")
  return f
}

const cli = (
  dir: string,
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>> = { T3CODE_THREAD_ID: "dev:alice" },
) => Effect.runPromise(run([...args, "--repo", dir], env))

describe("atelier eval", () => {
  test("help documents opt-in boundary, trust, privileges, bindings, collisions and exit statuses", async () => {
    const f = makeProjectRepo()
    const mainHelp = await cli(f.dir, ["--help"])
    expect(mainHelp.code).toBe(0)
    expect(mainHelp.out).toContain("eval [<ID>] '<code>'")
    expect(mainHelp.out).toContain("atelier trust")
    expect(mainHelp.out).toContain("process privileges")
    expect(mainHelp.out).toContain("separate from v3 records")

    for (const args of [["eval", "--help"], ["help", "eval"]]) {
      const detail = await cli(f.dir, args)
      expect(detail.code).toBe(0)
      expect(detail.out).toContain("Bindings in scope:")
      expect(detail.out).toContain("Collisions:")
      expect(detail.out).toContain("Exit statuses:")
      expect(detail.out).toContain("Caller-specified code")
      expect(detail.out).toContain("Accepted project code")
    }
  })

  test("inline expressions, statement sequences, bindings, helpers, item writes and collisions", async () => {
    const f = makeProjectRepo({ includeCollisions: true })

    // Inline expression returning scalar, string verbatim, object literal, undefined, Date, non-JSON, circular
    expect(await cli(f.dir, ["eval", "1 + 2"])).toEqual({ out: "3", code: 0 })
    expect(await cli(f.dir, ["eval", "1 + 2;"])).toEqual({ out: "3", code: 0 })
    expect(await cli(f.dir, ["eval", "actor"])).toEqual({ out: "dev:alice", code: 0 })
    expect(await cli(f.dir, ["eval", "actor", "--actor", "reviewer:bob"])).toEqual({ out: "reviewer:bob", code: 0 })
    expect(await cli(f.dir, ["eval", "undefined"])).toEqual({ out: "", code: 0 })
    expect(await cli(f.dir, ["eval", 'new Date("2026-12-14T00:00:00.000Z")'])).toEqual({
      out: "2026-12-14T00:00:00.000Z",
      code: 0,
    })
    const fnRes = await cli(f.dir, ["eval", "function sampleFn() { return 1 }; sampleFn", "--json"])
    expect(fnRes.code).toBe(0)
    expect(JSON.parse(fnRes.out).result).toBe("[Function: sampleFn]")
    const circText = await cli(f.dir, ["eval", "const c: any = { n: 1 }; c.self = c; c"])
    expect(circText.code).toBe(0)
    expect(circText.out).toContain("Circular")
    const circJson = await cli(f.dir, ["eval", "const c: any = { n: 1 }; c.self = c; c", "--json"])
    expect(circJson.code).toBe(0)
    expect(JSON.parse(circJson.out).result).toEqual({ n: 1, self: "[Circular]" })

    const objExpr = await cli(f.dir, ["eval", "{ actor, summary: policySummary() }"])
    expect(objExpr.code).toBe(0)
    expect(JSON.parse(objExpr.out)).toEqual({
      actor: "dev:alice",
      summary: { version: "base-v1", minReviewers: 1 },
    })

    // Statement sequence without `return` (completion value) and with TypeScript annotation
    const seqNoReturn = await cli(f.dir, ["eval", "const x: number = 40; const y = x + 2; y"])
    expect(seqNoReturn).toEqual({ out: "42", code: 0 })

    // Statement sequence with explicit `return` and local shadowing of a built-in binding
    const seqReturn = await cli(f.dir, ["eval", 'const actor = "local"; return `${actor}:${helperVersion()}`'])
    expect(seqReturn).toEqual({ out: "local:base-v1", code: 0 })

    // Collisions: built-in `inspect` and `workflow` win; project exports stay reachable on `project.*`
    const col = await cli(f.dir, ["eval", "{ builtIn: Object.keys(inspect().workflows), fromProject: project.inspect(), wfId: project.workflow.id }", "--json"])
    expect(col.code).toBe(0)
    const parsedCol = JSON.parse(col.out)
    expect(parsedCol.ok).toBe(true)
    expect(parsedCol.result).toEqual({
      builtIn: ["task"],
      fromProject: "project-inspect-export",
      wfId: "task",
    })
    expect(parsedCol.collisions.sort()).toEqual(["inspect", "workflow"])

    // Create item via typed collection, then run item-specific write & helper calling transitive local import
    const created = await cli(f.dir, [
      "eval",
      'collections.task.create({ id: "task-1", data: { title: "Ship eval" } })',
      "--json",
    ])
    expect(created.code).toBe(0)
    expect(JSON.parse(created.out).result.id).toBe("task-1")
    expect(JSON.parse(created.out).completedWrites).toEqual([
      { action: "create", id: "task-1", type: "task", status: "open", actor: "dev:alice" },
    ])

    // Item-specific expression, inspection, and write via exported helper calling imported project function
    expect((await cli(f.dir, ["eval", "task-1", "item.data.title"])).out).toBe("Ship eval")
    const inspected = await cli(f.dir, ["eval", "task-1", "inspect()"])
    expect(inspected.code).toBe(0)
    expect(JSON.parse(inspected.out).valid).toBe(true)
    expect(JSON.parse(inspected.out).transitions.some((t: { to: string; allowed: boolean }) => t.to === "inProgress" && t.allowed)).toBe(true)

    const claimed = await cli(f.dir, [
      "eval",
      "task-1",
      'claimAndTag(store, item.id, workflow.states.inProgress, "  Urgent  ")',
      "--json",
    ])
    expect(claimed.code).toBe(0)
    const claimedJson = JSON.parse(claimed.out)
    expect(claimedJson.result.status).toBe("inProgress")
    expect(claimedJson.result.data.assignee).toBe("dev:alice")
    expect(claimedJson.result.data.tag).toBe("[base-v1] urgent")
    expect(claimedJson.itemId).toBe("task-1")

    // Item-specific in-state update via `collection`
    const updated = await cli(f.dir, [
      "eval",
      "task-1",
      'collection.update(item.id, { title: "Ship eval CLI" })',
    ])
    expect(updated.code).toBe(0)
    expect(JSON.parse(updated.out).data.title).toBe("Ship eval CLI")

    // Complete as reviewer (record review in-state, then transition to done)
    const done = await cli(f.dir, [
      "eval",
      "task-1",
      'store.update(item.id, { reviewer: actor }); store.transition(item.id, task.states.done)',
      "--actor",
      "reviewer:bob",
    ])
    expect(done.code).toBe(0)
    expect(JSON.parse(done.out).status).toBe("done")

    // Verify no automatic Git staging or committing happened
    expect(f.git("diff", "--cached", "--name-only")).toBe("")
    expect(f.git("status", "--porcelain", "-uall")).toContain(".atelier/work/")
  })

  test("--file supports both plain scripts and ES modules importing @atelier/workflows across multiple items", async () => {
    const f = makeProjectRepo()
    const scriptsDir = tempDir("atelier-eval-scripts-")
    const plainScript = join(scriptsDir, "batch.ts")
    writeFileSync(
      plainScript,
      `const a = collections.task.create({ id: "task-a", data: { title: "First" } })
const b = collections.task.create({ id: "task-b", data: { title: "Second" } })
claimAndTag(store, a.id, task.states.inProgress, "Batch")
store.update(b.id, { title: "Second (edited)" })
return {
  actor,
  ids: store.list(task).map((x) => ({ id: x.id, status: x.status, title: x.data.title })),
}
`,
    )

    const r1 = await cli(f.dir, ["eval", "--file", plainScript, "--json"])
    expect(r1.code).toBe(0)
    const j1 = JSON.parse(r1.out)
    expect(j1.ok).toBe(true)
    expect(j1.result.ids).toEqual([
      { id: "task-a", status: "inProgress", title: "First" },
      { id: "task-b", status: "open", title: "Second (edited)" },
    ])
    expect(j1.completedWrites.length).toBe(4)

    // Module script with `import` from `@atelier/workflows` + relative sibling file + `export default` function, with item ID
    const sibling = join(scriptsDir, "format.ts")
    writeFileSync(sibling, `export const label = (id: string, status: string) => \`\${id}@\${status}\`\n`)
    const modScript = join(scriptsDir, "inspect-item.ts")
    writeFileSync(
      modScript,
      `import { isWorkflowRefusalError } from "@atelier/workflows"
import { label } from "./format.ts"

export default function ({ store, item, task }: any) {
  let caught = false
  try {
    // dev:alice cannot complete her own task (requires reviewer role & distinct reviewer)
    store.transition(item.id, task.states.done, { reviewer: "dev:alice" })
  } catch (e) {
    if (isWorkflowRefusalError(e)) caught = true
    else throw e
  }
  return { tag: label(item.id, item.status), caught }
}
`,
    )

    const r2 = await cli(f.dir, ["eval", "task-a", "--file", modScript])
    expect(r2.code).toBe(0)
    expect(JSON.parse(r2.out)).toEqual({ tag: "task-a@inProgress", caught: true })

    // Module script with top-level statements + `export default` value (not a function) + restores globalThis
    const topLevelMod = join(scriptsDir, "top-level-mod.ts")
    writeFileSync(
      topLevelMod,
      `import { inspectProject } from "@atelier/workflows"
const summary = {
  workflowIds: Object.keys(inspectProject({ workflows }).workflows),
  count: store.list().length,
}
export default summary
`,
    )
    const r3 = await cli(f.dir, ["eval", "--file", topLevelMod])
    expect(r3.code).toBe(0)
    expect(JSON.parse(r3.out)).toEqual({ workflowIds: ["task"], count: 2 })
    expect("store" in globalThis).toBe(false)
    expect("workflows" in globalThis).toBe(false)
  })

  test("trust boundary fails closed with markers; accepted base wins over branch and dirty helper edits", async () => {
    const markerDir = tempDir("atelier-eval-markers-")
    const untrustedMarker = join(markerDir, "untrusted-ran.txt")
    const f = makeProjectRepo({ trust: false, anchor: false, markerFile: untrustedMarker })

    // 1. Unanchored base refuses BEFORE executing any module
    const unanchored = await cli(f.dir, ["eval", "1 + 1", "--json"])
    expect(unanchored.code).toBe(1)
    expect(JSON.parse(unanchored.out).kind).toBe("unanchored")
    expect(existsSync(untrustedMarker)).toBe(false)

    // Anchor base, still untrusted -> refuses BEFORE executing any module
    f.git("config", "--local", "atelier.base", "master")
    const untrusted = await cli(f.dir, ["eval", "1 + 1", "--json"])
    expect(untrusted.code).toBe(1)
    expect(JSON.parse(untrusted.out).kind).toBe("untrusted")
    expect(existsSync(untrustedMarker)).toBe(false)

    // Env opt-in (`ATELIER_TRUST_EXTENSIONS=1`) allows one process
    const viaEnv = await cli(f.dir, ["eval", "helperVersion()"], {
      T3CODE_THREAD_ID: "dev:alice",
      ATELIER_TRUST_EXTENSIONS: "1",
    })
    expect(viaEnv).toEqual({ out: "base-v1", code: 0 })
    expect(readFileSync(untrustedMarker, "utf8")).toBe("ran:base-v1")
    rmSync(untrustedMarker)

    // Without env var, still untrusted -> marker does not run
    expect((await cli(f.dir, ["eval", "helperVersion()"])).code).toBe(1)
    expect(existsSync(untrustedMarker)).toBe(false)

    // `atelier trust` enables eval; `atelier trust --revoke` disables it again
    expect((await cli(f.dir, ["trust"])).code).toBe(0)
    expect(await cli(f.dir, ["eval", "helperVersion()"])).toEqual({ out: "base-v1", code: 0 })
    expect(existsSync(untrustedMarker)).toBe(true)
    rmSync(untrustedMarker)

    // The commands that track work run the same file at the same commit, for its default export
    expect((await cli(f.dir, ["status"])).code).toBe(0)
    expect(readFileSync(untrustedMarker, "utf8")).toBe("ran:base-v1")
    rmSync(untrustedMarker)

    // Branch edits AND dirty working-tree edits to atelier.ts and transitive helpers MUST NOT override accepted base
    f.git("checkout", "-q", "-b", "feat/diverge-helpers")
    writeRel(
      f.dir,
      "lib/shared/tag.ts",
      `export const POLICY_VERSION = "branch-v2"\nexport function formatTag(tag: string): string {\n  return \`[branch-v2] \${tag}\`\n}\n`,
    )
    f.commit("Edit helper on feature branch")
    writeRel(
      f.dir,
      "lib/shared/tag.ts",
      `export const POLICY_VERSION = "dirty-v3"\nexport function formatTag(tag: string): string {\n  return \`[dirty-v3] \${tag}\`\n}\n`,
    )
    writeRel(f.dir, "atelier.ts", `throw new Error("dirty atelier.ts must never run")\n`)

    const onBranch = await cli(f.dir, ["eval", "helperVersion()"])
    expect(onBranch).toEqual({ out: "base-v1", code: 0 })
    expect(readFileSync(untrustedMarker, "utf8")).toBe("ran:base-v1")
    rmSync(untrustedMarker)

    // Revoking trust stops execution again
    expect((await cli(f.dir, ["trust", "--revoke"])).code).toBe(0)
    expect((await cli(f.dir, ["eval", "helperVersion()"])).code).toBe(1)
    expect(existsSync(untrustedMarker)).toBe(false)
  })

  test("successful writes survive later uncaught refusal or exception; caught refusal and read-only scripts behave cleanly", async () => {
    const f = makeProjectRepo()
    const headBefore = f.git("rev-parse", "HEAD")

    // Read-only script creates no .atelier/work directory
    const readOnly = await cli(f.dir, ["eval", "store.list().length"])
    expect(readOnly).toEqual({ out: "0", code: 0 })
    expect(existsSync(join(f.dir, ".atelier/work"))).toBe(false)

    // Seed two items
    await cli(f.dir, ["eval", 'collections.task.create({ id: "task-1", data: { title: "One" } })'])
    await cli(f.dir, ["eval", 'collections.task.create({ id: "task-2", data: { title: "Two" } })'])

    // Write 1 succeeds, Write 2 hits uncaught refusal -> exit 1, Write 1 survives on disk, Write 2 unchanged
    const partialRefusal = await cli(f.dir, [
      "eval",
      `store.transition("task-1", task.states.inProgress, { assignee: actor });
       store.transition("task-2", task.states.done, { reviewer: "reviewer:bob" });`,
      "--json",
    ])
    expect(partialRefusal.code).toBe(1)
    const pr = JSON.parse(partialRefusal.out)
    expect(pr.ok).toBe(false)
    expect(pr.kind).toBe("refusal")
    expect(pr.completedWrites).toEqual([
      { action: "transition", id: "task-1", type: "task", status: "inProgress", actor: "dev:alice" },
    ])

    // Verify from fresh eval call: task-1 persisted as inProgress, task-2 still open
    expect((await cli(f.dir, ["eval", "task-1", "item.status"])).out).toBe("inProgress")
    expect((await cli(f.dir, ["eval", "task-2", "item.status"])).out).toBe("open")

    // Write succeeds, then uncaught runtime error -> exit 1, write survives on disk
    const partialCrash = await cli(f.dir, [
      "eval",
      `store.update("task-2", { title: "Two updated before crash" });
       throw new Error("boom after write");`,
      "--json",
    ])
    expect(partialCrash.code).toBe(1)
    const pc = JSON.parse(partialCrash.out)
    expect(pc.kind).toBe("runtime_error")
    expect(pc.message).toContain("boom after write")
    expect(pc.completedWrites).toEqual([
      { action: "update", id: "task-2", type: "task", status: "open", actor: "dev:alice" },
    ])
    expect((await cli(f.dir, ["eval", "task-2", "item.data.title"])).out).toBe("Two updated before crash")

    // Ordinary caught refusal returns exit 0 and leaves target unchanged
    const caught = await cli(f.dir, [
      "eval",
      "task-2",
      `try {
        store.transition(item.id, task.states.done)
        return { caught: false }
      } catch (e) {
        if (api.isWorkflowRefusalError(e)) {
          return { caught: true, mode: e.mode, kinds: e.failedConditions.map((c) => c.kind) }
        }
        throw e
      }`,
    ])
    expect(caught.code).toBe(0)
    expect(JSON.parse(caught.out)).toEqual({
      caught: true,
      mode: "transition",
      kinds: ["no_matching_transition"],
    })
    expect((await cli(f.dir, ["eval", "task-2", "item.status"])).out).toBe("open")

    // Never staged or committed
    expect(f.git("rev-parse", "HEAD")).toBe(headBefore)
    expect(f.git("diff", "--cached", "--name-only")).toBe("")
  })

  test("invalid items stay inspectable after accepted definition change and resume after manual repair", async () => {
    const f = makeProjectRepo({ includeTriage: true })

    await cli(f.dir, ["eval", 'collections.task.create({ id: "task-t", data: { title: "In triage" } })'])
    const moved = await cli(f.dir, ["eval", "task-t", "store.transition(item.id, task.states.triage)"])
    expect(moved.code).toBe(0)
    expect(JSON.parse(moved.out).status).toBe("triage")

    // Accepted definition change on master removes the `triage` state
    const updatedAtelier = readFileSync(join(f.dir, "atelier.ts"), "utf8")
      .replace('    triage: { description: "Task under triage." },\n', "")
      .replace('    { from: taskModel.states.open, to: taskModel.states.triage, description: "Move to triage." },\n', "")
      .replace('    { from: taskModel.states.triage, to: taskModel.states.inProgress, description: "Start after triage." },\n', "")
    writeRel(f.dir, "atelier.ts", updatedAtelier)
    f.commit("Remove triage state on accepted base")

    // Invalid item stays inspectable with `inspect()` and `store.problems()`
    const insp = await cli(f.dir, ["eval", "task-t", "inspect()"])
    expect(insp.code).toBe(0)
    const inspJson = JSON.parse(insp.out)
    expect(inspJson.valid).toBe(false)
    expect(inspJson.raw.status).toBe("triage")
    expect(inspJson.raw.data.title).toBe("In triage")
    expect(inspJson.problems[0].kind).toBe("unknown_state")

    const probs = await cli(f.dir, ["eval", "store.problems().map((p) => p.id)"])
    expect(probs.code).toBe(0)
    expect(JSON.parse(probs.out)).toEqual(["task-t"])

    // Writes to the invalid item are refused and leave the file unchanged
    const yamlPath = join(f.dir, ".atelier/work/task-t/item.yaml")
    const beforeYaml = readFileSync(yamlPath, "utf8")
    const refWrite = await cli(f.dir, ["eval", "task-t", 'store.update(itemId, { title: "Edit" })'])
    expect(refWrite.code).toBe(1)
    expect(refWrite.out).toContain("triage")
    expect(readFileSync(yamlPath, "utf8")).toBe(beforeYaml)

    // Manual repair on disk restores normal reads and writes
    writeFileSync(yamlPath, beforeYaml.replace("status: triage", "status: open"), "utf8")
    expect((await cli(f.dir, ["eval", "task-t", "item.status"])).out).toBe("open")
    const resumed = await cli(f.dir, [
      "eval",
      "task-t",
      "store.transition(item.id, task.states.inProgress, { assignee: actor })",
    ])
    expect(resumed.code).toBe(0)
    expect(JSON.parse(resumed.out).status).toBe("inProgress")
  })

  test("usable diagnostics for unknown IDs, syntax/runtime errors, missing files, loader security, and usage errors", async () => {
    const f = makeProjectRepo()

    // Unknown ID
    const unknown = await cli(f.dir, ["eval", "task-missing", "item", "--json"])
    expect(unknown.code).toBe(1)
    expect(JSON.parse(unknown.out).kind).toBe("unknown_item")

    // Invalid ID
    const badId = await cli(f.dir, ["eval", "../escape", "item", "--json"])
    expect(badId.code).toBe(1)
    expect(JSON.parse(badId.out).kind).toBe("unknown_item")

    // Syntax error inline
    const syn = await cli(f.dir, ["eval", "const x = (;", "--json"])
    expect(syn.code).toBe(1)
    expect(JSON.parse(syn.out).kind).toBe("syntax_error")

    // Inline import rejected clearly
    const inlineImp = await cli(f.dir, ["eval", 'import { Schema } from "@atelier/workflows"; Schema', "--json"])
    expect(inlineImp.code).toBe(1)
    expect(JSON.parse(inlineImp.out).kind).toBe("syntax_error")
    expect(JSON.parse(inlineImp.out).message).toContain("--file")

    // Missing --file
    const missingFile = await cli(f.dir, ["eval", "--file", "/nonexistent/script.ts", "--json"])
    expect(missingFile.code).toBe(1)
    expect(JSON.parse(missingFile.out).kind).toBe("file_error")

    // Usage errors (exit 2)
    await expect(cli(f.dir, ["eval"])).rejects.toBeInstanceOf(UsageError)
    await expect(cli(f.dir, ["eval", "   "])).rejects.toBeInstanceOf(UsageError)
    await expect(cli(f.dir, ["eval", "a", "b", "c"])).rejects.toBeInstanceOf(UsageError)
    await expect(cli(f.dir, ["eval", "1", "--at", "HEAD"])).rejects.toBeInstanceOf(UsageError)
    await expect(cli(f.dir, ["eval", "1", "--actor", "dev:a", "--thread", "dev:b"])).rejects.toBeInstanceOf(UsageError)
    await expect(cli(f.dir, ["status", "--actor", "dev:a"])).rejects.toBeInstanceOf(UsageError)
    await expect(cli(f.dir, ["status", "--file", "x.ts"])).rejects.toBeInstanceOf(UsageError)

    // A project that declares no workflows has nothing for eval to bind, and a base without the file has no project
    const plainV3 = new Fixture()
    fixtures.push(plainV3)
    plainV3.item("t-v3").commit()
    expect((await cli(plainV3.dir, ["status"])).code).toBe(0)
    expect((await cli(plainV3.dir, ["list"])).out).toContain("t-v3")
    const noProj = await cli(plainV3.dir, ["eval", "1", "--json"])
    expect(noProj.code).toBe(1)
    expect(JSON.parse(noProj.out).kind).toBe("load_error")
    plainV3.remove("atelier.ts").commit()
    expect(JSON.parse((await cli(plainV3.dir, ["eval", "1", "--json"])).out).kind).toBe("missing_project")

    // Loader refuses symlinked local import and unsupported external package
    const symRepo = makeProjectRepo()
    symlinkSync("lib/helpers.ts", join(symRepo.dir, "lib/link.ts"))
    writeRel(symRepo.dir, "atelier.ts", `import "./lib/link.ts"\nexport default {}\n`)
    symRepo.commit("Add symlink import")
    const symRes = await cli(symRepo.dir, ["eval", "1", "--json"])
    expect(symRes.code).toBe(1)
    expect(JSON.parse(symRes.out).kind).toBe("load_error")
    expect(JSON.parse(symRes.out).message).toContain("symbolic link")

    const extPkgRepo = makeProjectRepo()
    writeRel(extPkgRepo.dir, "atelier.ts", `import "not-a-supported-pkg"\nexport default {}\n`)
    extPkgRepo.commit("Import unsupported external package")
    const extRes = await cli(extPkgRepo.dir, ["eval", "1", "--json"])
    expect(extRes.code).toBe(1)
    expect(JSON.parse(extRes.out).kind).toBe("load_error")
    expect(JSON.parse(extRes.out).message).toContain("unsupported package")

    // A plain object works as `defineProject`'s does; everything else is refused, the old named export included
    const defaultExportRepo = new Fixture()
    fixtures.push(defaultExportRepo)
    writeRel(
      defaultExportRepo.dir,
      "atelier.ts",
      `import { defineModel, Schema } from "@atelier/workflows"
const m = defineModel({
  id: "note",
  description: "Notes",
  schema: Schema.Struct({ text: Schema.String }),
  states: { open: { description: "Open" }, closed: { description: "Closed", complete: true } },
})
export const note = m.workflow({
  initial: m.states.open,
  transitions: [{ from: m.states.open, to: m.states.closed }],
})
export default { slug: "t", base: "master", workflows: { note } }
`,
    )
    defaultExportRepo.commit("Add default-exported workflows")
    defaultExportRepo.git("config", "--local", "atelier.base", "master")
    defaultExportRepo.git("config", "--local", "atelier.trust", "t")
    const defOk = await cli(defaultExportRepo.dir, ["eval", "Object.keys(workflows)"])
    expect(defOk.code).toBe(0)
    expect(JSON.parse(defOk.out)).toEqual(["note"])

    const model = `import { defineModel, Schema } from "@atelier/workflows"
const m = defineModel({
  id: "note",
  description: "Notes",
  schema: Schema.Struct({ text: Schema.String }),
  states: { open: { description: "Open" } },
})
const note = m.workflow({ initial: m.states.open, transitions: [] })
`
    for (const [exported, message] of [
      ["export default note", "its default export"],
      ["export const workflows = { note }", "it has no default export"],
      ['export const workflows = { note }\nexport default { slug: "t", base: "master" }', "its default export has no `workflows`"],
      ["export default { workflows: { note } }", "its default export is not a project"],
      ['export default { slug: "t", base: "main", workflows: { note } }', "it names main as the base, and this clone's atelier.base is master"],
      ['export default { slug: "t", base: "master", handlers: { merge: () => ({}) }, workflows: { note } }', "unknown handler `merge`"],
    ]) {
      writeRel(defaultExportRepo.dir, "atelier.ts", `${model}${exported}\n`)
      defaultExportRepo.commit(exported)
      const refused = JSON.parse((await cli(defaultExportRepo.dir, ["eval", "1", "--json"])).out)
      expect(refused).toMatchObject({ ok: false, kind: "load_error" })
      expect(refused.message).toContain(message)
    }
  })

  test("scoped SDK plugin never shadows real effect or @atelier/workflows imports after eval", async () => {
    const f = makeProjectRepo()
    await ensureEvalSdkPlugin()

    // Use `SchemaTransformation` from `effect` inside both `atelier.ts` and a `--file` module helper.
    writeRel(
      f.dir,
      "lib/effect-check.ts",
      `import { SchemaTransformation } from "effect"\nexport const hasTransform = () => typeof SchemaTransformation === "object" && SchemaTransformation !== null\n`,
    )
    const orig = readFileSync(join(f.dir, "atelier.ts"), "utf8")
    writeRel(
      f.dir,
      "atelier.ts",
      `import { hasTransform } from "./lib/effect-check.ts"\n${orig}\nexport { hasTransform }\n`,
    )
    f.commit("Verify full effect exports inside project")

    const evalRes = await cli(f.dir, ["eval", "hasTransform()"])
    expect(evalRes).toEqual({ out: "true", code: 0 })

    // A `--file` module and a sibling helper it imports also resolve full `effect` via scoped rewrite.
    const scriptsDir = tempDir("atelier-eval-effect-mod-")
    writeFileSync(
      join(scriptsDir, "helper.ts"),
      `import { SchemaTransformation } from "effect"\nexport const check = () => typeof SchemaTransformation\n`,
    )
    const modFile = join(scriptsDir, "run.ts")
    writeFileSync(
      modFile,
      `import { SchemaTransformation } from "effect"\nimport { check } from "./helper.ts"\nexport default () => ({ direct: typeof SchemaTransformation, helper: check() })\n`,
    )
    const modRes = await cli(f.dir, ["eval", "--file", modFile])
    expect(modRes.code).toBe(0)
    expect(JSON.parse(modRes.out)).toEqual({ direct: "object", helper: "object" })

    // Later dynamic import of genuine `effect` in the same process stays completely intact (not truncated).
    const realEffect = await import("effect")
    expect(typeof realEffect.SchemaTransformation).toBe("object")
    expect(Object.keys(realEffect).length).toBeGreaterThan(10)
  })

  test("project exports named after JS globals stay scoped and never clobber host globals or statement bootstrap", async () => {
    const f = makeProjectRepo()
    const orig = readFileSync(join(f.dir, "atelier.ts"), "utf8")
    writeRel(
      f.dir,
      "atelier.ts",
      `${orig}
export const Date = Schema.String
export const Object = { marker: "project-object" }
export const Symbol = "project-symbol"
export const globalThis = { marker: "project-globalThis" }
`,
    )
    f.commit("Export JS global names from atelier.ts")

    await cli(f.dir, ["eval", 'collections.task.create({ id: "task-1", data: { title: "Initial" } })'])

    // Inline statement completion with `Symbol` and `globalThis` exports must not throw TDZ ReferenceError.
    const stmt = await cli(f.dir, ["eval", "const x = 2; x + 1"])
    expect(stmt).toEqual({ out: "3", code: 0 })

    // Caller code still sees the exported bindings locally while host globals remain intact.
    const localView = await cli(f.dir, ["eval", "const a = Symbol; ({ a, obj: Object.marker, gt: globalThis.marker })"])
    expect(localView.code).toBe(0)
    expect(JSON.parse(localView.out)).toEqual({
      a: "project-symbol",
      obj: "project-object",
      gt: "project-globalThis",
    })

    // Module script performing store.update (which calls `new Date().toISOString()` in core) succeeds without clobbering globals.
    const scriptsDir = tempDir("atelier-eval-globals-")
    const modDefault = join(scriptsDir, "update-default.ts")
    writeFileSync(
      modDefault,
      `import "node:fs"
export default ({ store }: any) => store.update("task-1", { title: "changed via default" })
`,
    )
    const rDefault = await cli(f.dir, ["eval", "--file", modDefault, "--json"])
    expect(rDefault.code).toBe(0)
    expect(JSON.parse(rDefault.out).result.data.title).toBe("changed via default")

    // Module script using top-level bindings + declaring its own top-level `const actor` also works cleanly.
    const modTop = join(scriptsDir, "update-top.ts")
    writeFileSync(
      modTop,
      `import "node:fs"
const actor = "local-override"
const updated = store.update("task-1", { title: "changed at top level" })
export default { actor, title: updated.data.title, exportedSymbol: Symbol }
`,
    )
    const rTop = await cli(f.dir, ["eval", "--file", modTop])
    expect(rTop.code).toBe(0)
    expect(JSON.parse(rTop.out)).toEqual({
      actor: "local-override",
      title: "changed at top level",
      exportedSymbol: "project-symbol",
    })

    // Separate CLI process confirms no hang or global breakage with Date/Object/Symbol/globalThis exports.
    const proc = spawnCli(f.dir, ["eval", "--file", modDefault])
    expect(proc.code).toBe(0)
    expect(proc.err).toBe("")
    expect(JSON.parse(proc.out).data.title).toBe("changed via default")

    // Host globals in this process remain genuine.
    expect(typeof globalThis.Date).toBe("function")
    expect(typeof globalThis.Object).toBe("function")
    expect(typeof globalThis.Symbol).toBe("function")
    expect(globalThis.globalThis).toBe(globalThis)
  })

  test("module runtime SyntaxError preserves runtime_error and reports completedWrites in text and JSON", async () => {
    const f = makeProjectRepo()
    await cli(f.dir, ["eval", 'collections.task.create({ id: "task-1", data: { title: "Before parse" } })'])

    const scriptsDir = tempDir("atelier-eval-runtime-syntax-")
    const topLevelScript = join(scriptsDir, "top-json-parse.ts")
    writeFileSync(
      topLevelScript,
      `import "node:fs"
store.update("task-1", { title: "changed before JSON parse" })
JSON.parse("{")
`,
    )

    // Separate-process text run: must NOT mislabel as syntax error and MUST show completedWrites.
    const textProc = spawnCli(f.dir, ["eval", "--file", topLevelScript])
    expect(textProc.code).toBe(1)
    expect(textProc.err).toBe("")
    expect(textProc.out).toContain("runtime error")
    expect(textProc.out).toContain("SyntaxError")
    expect(textProc.out).toContain("Completed store writes already persisted to disk")
    expect(textProc.out).toContain("update task-1")

    // Fresh process confirms write persisted on disk.
    const verifyProc = spawnCli(f.dir, ["eval", "task-1", "item.data.title"])
    expect(verifyProc.code).toBe(0)
    expect(verifyProc.out.trim()).toBe("changed before JSON parse")

    // JSON mode also reports runtime_error with completedWrites.
    const jsonRun = await cli(f.dir, ["eval", "--file", topLevelScript, "--json"])
    expect(jsonRun.code).toBe(1)
    const parsed = JSON.parse(jsonRun.out)
    expect(parsed.kind).toBe("runtime_error")
    expect(parsed.name).toBe("SyntaxError")
    expect(parsed.completedWrites).toEqual([
      { action: "update", id: "task-1", type: "task", status: "open", actor: "dev:alice" },
    ])

    // Default-exported function throwing runtime SyntaxError after write behaves identically.
    const defaultFnScript = join(scriptsDir, "default-json-parse.ts")
    writeFileSync(
      defaultFnScript,
      `import "node:fs"
export default ({ store }: any) => {
  store.update("task-1", { title: "changed in default fn" })
  JSON.parse("{")
}
`,
    )
    const defText = await cli(f.dir, ["eval", "--file", defaultFnScript])
    expect(defText.code).toBe(1)
    expect(defText.out).toContain("runtime error")
    expect(defText.out).toContain("SyntaxError")
    expect(defText.out).toContain("update task-1")

    const defJson = await cli(f.dir, ["eval", "--file", defaultFnScript, "--json"])
    expect(defJson.code).toBe(1)
    expect(JSON.parse(defJson.out).kind).toBe("runtime_error")
    expect(JSON.parse(defJson.out).completedWrites).toEqual([
      { action: "update", id: "task-1", type: "task", status: "open", actor: "dev:alice" },
    ])

    // Actual compilation errors in the entry module or an imported sibling still report `syntax_error`.
    const badEntry = join(scriptsDir, "bad-entry.ts")
    writeFileSync(badEntry, `import "node:fs"\nconst broken = (;\n`)
    const badEntryRes = await cli(f.dir, ["eval", "--file", badEntry, "--json"])
    expect(badEntryRes.code).toBe(1)
    expect(JSON.parse(badEntryRes.out).kind).toBe("syntax_error")

    writeFileSync(join(scriptsDir, "bad-sibling.ts"), `export const broken = (;\n`)
    const importsBad = join(scriptsDir, "imports-bad.ts")
    writeFileSync(importsBad, `import { broken } from "./bad-sibling.ts"\nexport default broken\n`)
    const badSibRes = await cli(f.dir, ["eval", "--file", importsBad, "--json"])
    expect(badSibRes.code).toBe(1)
    expect(JSON.parse(badSibRes.out).kind).toBe("syntax_error")
  })

  test("result conversion and display exceptions stay inside the eval diagnostic boundary with completedWrites", async () => {
    const f = makeProjectRepo()
    await cli(f.dir, ["eval", 'collections.task.create({ id: "task-1", data: { title: "Start" } })'])

    const getterCode = `store.update("task-1", { title: "saved before getter throw" }); ({ get title() { throw new Error("result getter") } })`

    // Separate-process text mode: no unhandled stack trace on stderr, clean runtime error + completedWrites.
    const textProc = spawnCli(f.dir, ["eval", getterCode])
    expect(textProc.code).toBe(1)
    expect(textProc.err).toBe("")
    expect(textProc.out).toContain("runtime error")
    expect(textProc.out).toContain("result getter")
    expect(textProc.out).toContain("Completed store writes already persisted to disk")
    expect(textProc.out).toContain("update task-1")

    // Separate-process JSON mode: valid JSON envelope with completedWrites and no unhandled stderr.
    const jsonProc = spawnCli(f.dir, ["eval", getterCode, "--json"])
    expect(jsonProc.code).toBe(1)
    expect(jsonProc.err).toBe("")
    const jsonErr = JSON.parse(jsonProc.out)
    expect(jsonErr.ok).toBe(false)
    expect(jsonErr.kind).toBe("runtime_error")
    expect(jsonErr.message).toContain("result getter")
    expect(jsonErr.completedWrites).toEqual([
      { action: "update", id: "task-1", type: "task", status: "open", actor: "dev:alice" },
    ])

    // Fresh process confirms the write survived.
    expect(spawnCli(f.dir, ["eval", "task-1", "item.data.title"]).out.trim()).toBe("saved before getter throw")

    // Throwing Proxy trap is also caught cleanly with completedWrites.
    const proxyRes = await cli(f.dir, [
      "eval",
      `store.update("task-1", { title: "saved before proxy" }); new Proxy({}, { ownKeys() { throw new Error("proxy ownKeys") } })`,
      "--json",
    ])
    expect(proxyRes.code).toBe(1)
    expect(JSON.parse(proxyRes.out).kind).toBe("runtime_error")
    expect(JSON.parse(proxyRes.out).message).toContain("proxy ownKeys")
    expect(JSON.parse(proxyRes.out).completedWrites[0].id).toBe("task-1")

    // Text mode avoids running `toJsonValue`: a Map with a throwing enumerable getter renders via Bun.inspect without invoking toJsonValue.
    const textOnly = await cli(f.dir, [
      "eval",
      `const m: any = new Map([["k", 1]]); Object.defineProperty(m, "extra", { enumerable: true, get() { throw new Error("unexpected getter") } }); m`,
    ])
    expect(textOnly.code).toBe(0)
    expect(textOnly.out).toContain("Map")
  })

  test("JSON and text display preserve own __proto__ result properties", async () => {
    const f = makeProjectRepo()

    const literalJson = await cli(f.dir, [
      "eval",
      '({ ["__proto__"]: { foo: 123 }, title: "retained" })',
      "--json",
    ])
    expect(literalJson.code).toBe(0)
    expect(literalJson.out).toContain('"__proto__"');
    const parsedLit = JSON.parse(literalJson.out)
    expect(Object.getOwnPropertyDescriptor(parsedLit.result, "__proto__")?.value).toEqual({ foo: 123 })
    expect(parsedLit.result.title).toBe("retained")

    const parsedJson = await cli(f.dir, [
      "eval",
      'JSON.parse(\'{"__proto__":{"foo":123},"title":"retained"}\')',
      "--json",
    ])
    expect(parsedJson.code).toBe(0)
    const parsedRes = JSON.parse(parsedJson.out)
    expect(Object.getOwnPropertyDescriptor(parsedRes.result, "__proto__")?.value).toEqual({ foo: 123 })
    expect(parsedRes.result.title).toBe("retained")

    const textProto = await cli(f.dir, [
      "eval",
      'JSON.parse(\'{"__proto__":{"foo":123},"title":"retained"}\')',
    ])
    expect(textProto.code).toBe(0)
    expect(textProto.out).toContain('"__proto__"');
  })

  test("JSX-bearing TSX project imports are scanned and loaded from accepted base; dynamic computed imports stay unmaterialized", async () => {
    const f = makeProjectRepo()
    writeRel(
      f.dir,
      "lib/badge.tsx",
      `/** @jsxRuntime classic */
/** @jsx h */
import { Schema } from "effect"
import { formatTag } from "./shared/tag"

export const BadgeSchema = Schema.String
export function h(tag: string, _props: Record<string, unknown> | null, ...children: unknown[]): string {
  return \`<\${tag}>\${children.join("")}</\${tag}>\`
}
export const renderBadge = (raw: string) => <badge>{formatTag(raw)}</badge>
`,
    )
    writeRel(f.dir, "lib/lazy.ts", `export const value = "lazy-from-base"\n`)
    const orig = readFileSync(join(f.dir, "atelier.ts"), "utf8")
    writeRel(
      f.dir,
      "atelier.ts",
      `import { BadgeSchema, renderBadge } from "./lib/badge.tsx"
${orig}
export { BadgeSchema, renderBadge }
export async function loadDynamic() {
  const path = "./lib/lazy.ts"
  return (await import(path)).value
}
`,
    )
    f.commit("Add TSX helper and dynamic import check")

    const tsxRes = await cli(f.dir, ["eval", '({ rendered: renderBadge("  Ship  "), hasSchema: Boolean(BadgeSchema) })'])
    expect(tsxRes.code).toBe(0)
    expect(JSON.parse(tsxRes.out)).toEqual({
      rendered: "<badge>[base-v1] ship</badge>",
      hasSchema: true,
    })

    // Computed dynamic relative import is not statically materialized and never falls back to working tree.
    const dynRes = await cli(f.dir, ["eval", "loadDynamic()", "--json"])
    expect(dynRes.code).toBe(1)
    expect(JSON.parse(dynRes.out).kind).toBe("runtime_error")
    expect(JSON.parse(dynRes.out).message).toContain("lazy.ts")
  })

  test("item binding supports direct update/transition via observed store, stays live after writes, and serializes cleanly", async () => {
    const f = makeProjectRepo()
    await cli(f.dir, ["eval", 'collections.task.create({ id: "task-1", data: { title: "Old title" } })'])

    // 1. Direct `item.update` and `item.transition` with options, updating `item` immediately and recording `completedWrites`.
    const directRes = await cli(f.dir, [
      "eval",
      "task-1",
      `item.update({ title: "New title" }, { body: "Updated body", note: "rename" });
       item.transition(task.states.inProgress, { assignee: actor }, { note: "claim" });
       ({ id: item.id, status: item.status, title: item.data.title, assignee: item.data.assignee, body: item.body })`,
      "--json",
    ])
    expect(directRes.code).toBe(0)
    const directJson = JSON.parse(directRes.out)
    expect(directJson.result).toEqual({
      id: "task-1",
      status: "inProgress",
      title: "New title",
      assignee: "dev:alice",
      body: "Updated body\n",
    })
    expect(directJson.completedWrites).toEqual([
      { action: "update", id: "task-1", type: "task", status: "open", actor: "dev:alice" },
      { action: "transition", id: "task-1", type: "task", status: "inProgress", actor: "dev:alice" },
    ])

    // 2. `store.update`, `collection.update`, and `store.as(...).update` keep `item` current in the same script.
    const storeSync = await cli(f.dir, [
      "eval",
      "task-1",
      `store.update(itemId, { title: "from-store" });
       const afterStore = item.data.title;
       collection.update(itemId, { title: "from-collection" });
       const afterCollection = item.data.title;
       store.as("reviewer:bob").update(itemId, { reviewer: "reviewer:bob" });
       ({ afterStore, afterCollection, reviewer: item.data.reviewer, currentTitle: item.data.title })`,
    ])
    expect(storeSync.code).toBe(0)
    expect(JSON.parse(storeSync.out)).toEqual({
      afterStore: "from-store",
      afterCollection: "from-collection",
      reviewer: "reviewer:bob",
      currentTitle: "from-collection",
    })

    // 3. Returning `item` directly displays/serializes as a clean WorkItem snapshot with current values and no function keys.
    const snapText = await cli(f.dir, [
      "eval",
      "task-1",
      `store.update(itemId, { title: "snapshot-check" }); item`,
    ])
    expect(snapText.code).toBe(0)
    const snapTextObj = JSON.parse(snapText.out)
    expect(snapTextObj.id).toBe("task-1")
    expect(snapTextObj.status).toBe("inProgress")
    expect(snapTextObj.data.title).toBe("snapshot-check")
    expect("update" in snapTextObj).toBe(false)
    expect("transition" in snapTextObj).toBe(false)

    const snapJson = await cli(f.dir, [
      "eval",
      "task-1",
      `item.update({ title: "snapshot-json" }); item`,
      "--json",
    ])
    expect(snapJson.code).toBe(0)
    const snapJsonObj = JSON.parse(snapJson.out)
    expect(snapJsonObj.result.data.title).toBe("snapshot-json")
    expect(Object.keys(snapJsonObj.result).sort()).toEqual([
      "body",
      "createdAt",
      "createdBy",
      "data",
      "history",
      "id",
      "status",
      "type",
      "updatedAt",
      "updatedBy",
    ])
    expect(snapJsonObj.completedWrites).toEqual([
      { action: "update", id: "task-1", type: "task", status: "inProgress", actor: "dev:alice" },
    ])

    // 4. Non-transactional partial failure through `item.update` + refused `item.transition` persists the first write across processes.
    const partialProc = spawnCli(f.dir, [
      "eval",
      "task-1",
      `item.update({ title: "persisted-before-refusal" }); item.transition(task.states.done)`,
      "--json",
    ])
    expect(partialProc.code).toBe(1)
    const partialJson = JSON.parse(partialProc.out)
    expect(partialJson.kind).toBe("refusal")
    expect(partialJson.completedWrites).toEqual([
      { action: "update", id: "task-1", type: "task", status: "inProgress", actor: "dev:alice" },
    ])

    const freshProc = spawnCli(f.dir, ["eval", "task-1", "({ title: item.data.title, status: item.status })"])
    expect(freshProc.code).toBe(0)
    expect(JSON.parse(freshProc.out)).toEqual({
      title: "persisted-before-refusal",
      status: "inProgress",
    })
  })

  test("--file ES modules and SDK-using helpers keep real paths, import.meta, sibling assets, dynamic imports, and local packages", async () => {
    const f = makeProjectRepo()
    const orig = readFileSync(join(f.dir, "atelier.ts"), "utf8")
    writeRel(
      f.dir,
      "atelier.ts",
      `${orig}
export const Date = Schema.String
export const Object = { marker: "project-object" }
export const Symbol = "project-symbol"
export const globalThis = { marker: "project-globalThis" }
`,
    )
    f.commit("Add global-named exports for caller path regression test")

    const toolsDir = realpathSync(tempDir("atelier-eval-real-paths-"))
    writeFileSync(join(toolsDir, "data.json"), JSON.stringify({ value: 42 }), "utf8")
    writeFileSync(join(toolsDir, "helper.ts"), `export const value = 42\n`, "utf8")

    const pkgDir = join(toolsDir, "node_modules", "review-local-package")
    mkdirSync(pkgDir, { recursive: true })
    writeFileSync(
      join(pkgDir, "package.json"),
      JSON.stringify({ name: "review-local-package", main: "index.js" }),
      "utf8",
    )
    writeFileSync(join(pkgDir, "index.js"), `export const value = 42\n`, "utf8")

    // SDK-using sibling helper that also reads a sibling asset via `import.meta.url`
    const sdkHelper = join(toolsDir, "sdk-helper.ts")
    writeFileSync(
      sdkHelper,
      `import { Schema } from "@atelier/workflows"
import { SchemaTransformation } from "effect"
import { readFileSync } from "node:fs"

export const readSiblingAsset = async () => ({
  hasSchema: Boolean(Schema),
  hasTransform: typeof SchemaTransformation === "object",
  url: import.meta.url,
  dir: import.meta.dir,
  fromFs: JSON.parse(readFileSync(new URL("./data.json", import.meta.url), "utf8")),
  fromBun: await Bun.file(new URL("./data.json", import.meta.url)).json(),
})
`,
      "utf8",
    )

    // 1. Metadata + sibling asset via readFileSync(new URL("./data.json", import.meta.url))
    const metaAssetFile = join(toolsDir, "meta-asset.ts")
    writeFileSync(
      metaAssetFile,
      `import { readFileSync } from "node:fs"
export default {
  url: import.meta.url,
  dir: import.meta.dir,
  path: import.meta.path,
  data: JSON.parse(readFileSync(new URL("./data.json", import.meta.url), "utf8")),
  actor,
  version: helperVersion(),
  exportedSymbol: Symbol,
}
`,
      "utf8",
    )
    const metaProc = spawnCli(f.dir, ["eval", "--file", metaAssetFile, "--json"])
    expect(metaProc.code).toBe(0)
    expect(metaProc.err).toBe("")
    expect(JSON.parse(metaProc.out).result).toEqual({
      url: pathToFileURL(metaAssetFile).href,
      dir: toolsDir,
      path: metaAssetFile,
      data: { value: 42 },
      actor: "dev:alice",
      version: "base-v1",
      exportedSymbol: "project-symbol",
    })

    // 2. Computed relative dynamic import
    const dynamicFile = join(toolsDir, "dynamic.ts")
    writeFileSync(
      dynamicFile,
      `const path = "./helper.ts"
export default (await import(path)).value
`,
      "utf8",
    )
    const dynProc = spawnCli(f.dir, ["eval", "--file", dynamicFile, "--json"])
    expect(dynProc.code).toBe(0)
    expect(dynProc.err).toBe("")
    expect(JSON.parse(dynProc.out).result).toBe(42)

    // 3. Local package from script directory's node_modules
    const pkgFile = join(toolsDir, "pkg.ts")
    writeFileSync(
      pkgFile,
      `import { value } from "review-local-package"
export default value
`,
      "utf8",
    )
    const pkgProc = spawnCli(f.dir, ["eval", "--file", pkgFile, "--json"])
    expect(pkgProc.code).toBe(0)
    expect(pkgProc.err).toBe("")
    expect(JSON.parse(pkgProc.out).result).toBe(42)

    // 4. Caller file importing an SDK-using helper that resolves sibling assets + writes to store
    const viaHelperFile = join(toolsDir, "via-helper.ts")
    writeFileSync(
      viaHelperFile,
      `import { readSiblingAsset } from "./sdk-helper"
const created = collections.task.create({ id: "task-real-path", data: { title: "From real path" } })
export default {
  entryUrl: import.meta.url,
  helper: await readSiblingAsset(),
  createdId: created.id,
  actor,
}
`,
      "utf8",
    )
    const helperProc = spawnCli(f.dir, ["eval", "--file", viaHelperFile, "--json"])
    expect(helperProc.code).toBe(0)
    expect(helperProc.err).toBe("")
    const helperJson = JSON.parse(helperProc.out)
    expect(helperJson.result).toEqual({
      entryUrl: pathToFileURL(viaHelperFile).href,
      helper: {
        hasSchema: true,
        hasTransform: true,
        url: pathToFileURL(sdkHelper).href,
        dir: toolsDir,
        fromFs: { value: 42 },
        fromBun: { value: 42 },
      },
      createdId: "task-real-path",
      actor: "dev:alice",
    })
    expect(helperJson.completedWrites).toHaveLength(1)

    // 5. Re-evaluating the same caller file in the same process receives fresh lexical bindings without stale cache
    const reuseFile = join(toolsDir, "reuse #1 (test) [x].ts")
    writeFileSync(
      reuseFile,
      `import { readFileSync } from "node:fs"
export default {
  actor,
  url: import.meta.url,
  val: JSON.parse(readFileSync(new URL("./data.json", import.meta.url), "utf8")).value,
}
`,
      "utf8",
    )
    const firstInProc = await cli(f.dir, ["eval", "--file", reuseFile, "--actor", "dev:first", "--json"])
    expect(firstInProc.code).toBe(0)
    expect(JSON.parse(firstInProc.out).result).toEqual({
      actor: "dev:first",
      url: pathToFileURL(reuseFile).href,
      val: 42,
    })
    const secondInProc = await cli(f.dir, ["eval", "--file", reuseFile, "--actor", "dev:second", "--json"])
    expect(secondInProc.code).toBe(0)
    expect(JSON.parse(secondInProc.out).result).toEqual({
      actor: "dev:second",
      url: pathToFileURL(reuseFile).href,
      val: 42,
    })

    // 6. Read-only caller directory and file work without creating or editing any files there
    const roDir = join(toolsDir, "readonly")
    mkdirSync(roDir)
    writeFileSync(join(roDir, "asset.json"), JSON.stringify({ ro: true }), "utf8")
    const roScript = join(roDir, "script.ts")
    writeFileSync(
      roScript,
      `import { readFileSync } from "node:fs"
export default {
  url: import.meta.url,
  asset: JSON.parse(readFileSync(new URL("./asset.json", import.meta.url), "utf8")),
  actor,
}
`,
      "utf8",
    )
    chmodSync(roScript, 0o444)
    chmodSync(roDir, 0o555)
    try {
      const roProc = spawnCli(f.dir, ["eval", "--file", roScript, "--json"])
      expect(roProc.code).toBe(0)
      expect(roProc.err).toBe("")
      expect(JSON.parse(roProc.out).result).toEqual({
        url: pathToFileURL(roScript).href,
        asset: { ro: true },
        actor: "dev:alice",
      })
    } finally {
      chmodSync(roDir, 0o755)
      chmodSync(roScript, 0o644)
    }

    // Host globals in this process remain clean
    expect(typeof globalThis.Date).toBe("function")
    expect(typeof globalThis.Object).toBe("function")
    expect(typeof globalThis.Symbol).toBe("function")
    expect(globalThis.globalThis).toBe(globalThis)
  })

  test("TSX and JSX files with SDK imports preserve literal JSX text without corruption", async () => {
    const f = makeProjectRepo()
    writeRel(
      f.dir,
      "lib/jsx-text.tsx",
      `/** @jsxRuntime classic */
/** @jsx h */
import { Schema } from "effect"
import { isWorkflowValue } from "@atelier/workflows"

export function h(tag: string, _props: Record<string, unknown> | null, ...children: unknown[]): string {
  return \`<\${tag}>\${children.join("")}</\${tag}>\`
}
export const label = () => <tag>from "effect"</tag>
export const workflowsLabel = () => <tag>from "@atelier/workflows" import "effect" require("effect")</tag>
export const sdkOk = () => Boolean(Schema) && typeof isWorkflowValue === "function"
`,
    )
    writeRel(
      f.dir,
      "lib/jsx-plain.jsx",
      `/** @jsxRuntime classic */
/** @jsx h */
import { Schema } from "effect"

export function h(tag, _props, ...children) {
  return \`<\${tag}>\${children.join("")}</\${tag}>\`
}
export const jsxLabel = () => (Schema ? <tag>from "effect"</tag> : "")
`,
    )
    const orig = readFileSync(join(f.dir, "atelier.ts"), "utf8")
    writeRel(
      f.dir,
      "atelier.ts",
      `import { label, sdkOk, workflowsLabel } from "./lib/jsx-text.tsx"
import { jsxLabel } from "./lib/jsx-plain.jsx"
${orig}
export { label, workflowsLabel, sdkOk, jsxLabel }
`,
    )
    f.commit("Add TSX and JSX helpers with quoted SDK names in JSX text")

    const projRes = await cli(
      f.dir,
      ["eval", "({ label: label(), workflowsLabel: workflowsLabel(), jsxLabel: jsxLabel(), sdkOk: sdkOk() })"],
    )
    expect(projRes.code).toBe(0)
    expect(JSON.parse(projRes.out)).toEqual({
      label: '<tag>from "effect"</tag>',
      workflowsLabel: '<tag>from "@atelier/workflows" import "effect" require("effect")</tag>',
      jsxLabel: '<tag>from "effect"</tag>',
      sdkOk: true,
    })

    // Also verify a caller `--file` `.tsx` script with SDK imports keeps literal JSX text and real `import.meta.url`
    const scriptsDir = realpathSync(tempDir("atelier-eval-caller-tsx-"))
    const callerTsx = join(scriptsDir, "render.tsx")
    writeFileSync(
      callerTsx,
      `/** @jsxRuntime classic */
/** @jsx h */
import { Schema } from "effect"
import { isWorkflowRefusalError } from "@atelier/workflows"

function h(tag: string, _props: Record<string, unknown> | null, ...children: unknown[]): string {
  return \`<\${tag}>\${children.join("")}</\${tag}>\`
}
export default {
  text: <tag>from "effect" and from "@atelier/workflows" ({actor})</tag>,
  hasSdk: Boolean(Schema) && typeof isWorkflowRefusalError === "function",
  url: import.meta.url,
}
`,
      "utf8",
    )
    const callerRes = spawnCli(f.dir, ["eval", "--file", callerTsx, "--json"])
    expect(callerRes.code).toBe(0)
    expect(callerRes.err).toBe("")
    expect(JSON.parse(callerRes.out).result).toEqual({
      text: '<tag>from "effect" and from "@atelier/workflows" (dev:alice)</tag>',
      hasSdk: true,
      url: pathToFileURL(callerTsx).href,
    })
  })
})
