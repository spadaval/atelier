// Standalone executable tests for `atelier eval`: compiles `atelier` with
// `bun scripts/build.ts atelier` into a temporary directory outside the source
// tree, then exercises it in a disposable Git repository outside the source
// tree with no Bun on PATH and no ambient workspace `node_modules`.
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative } from "node:path"
import { pathToFileURL } from "node:url"

const tsDir = join(import.meta.dir, "../../..")
const sourceRoot = realpathSync(join(tsDir, ".."))

let workRoot = ""
let binDir = ""
let repoDir = ""
let scriptsDir = ""
let homeDir = ""
let markerFile = ""
let env: Record<string, string> = {}

const isOutsideSource = (p: string) => relative(sourceRoot, realpathSync(p)).startsWith("..")

function writeRel(root: string, rel: string, content: string): void {
  const abs = join(root, rel)
  mkdirSync(dirname(abs), { recursive: true })
  writeFileSync(abs, content, "utf8")
}

function sh(command: readonly string[], cwd = repoDir, extraEnv: Record<string, string> = {}) {
  const r = Bun.spawnSync([...command], {
    cwd,
    env: { ...env, ...extraEnv },
    stdout: "pipe",
    stderr: "pipe",
  })
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() }
}

function git(cwd: string, ...args: string[]): string {
  const r = sh(["git", ...args], cwd)
  if (r.code !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.err}${r.out}`)
  return r.out.trim()
}

beforeAll(() => {
  workRoot = mkdtempSync(join(tmpdir(), "atelier-eval-standalone-"))
  expect(isOutsideSource(workRoot)).toBe(true)

  binDir = join(workRoot, "bin")
  repoDir = join(workRoot, "project")
  scriptsDir = join(workRoot, "scripts")
  homeDir = join(workRoot, "home")
  markerFile = join(workRoot, "project-code-marker.txt")
  mkdirSync(binDir, { recursive: true })
  mkdirSync(repoDir, { recursive: true })
  mkdirSync(scriptsDir, { recursive: true })
  mkdirSync(homeDir, { recursive: true })

  // Build standalone `atelier` into binDir outside the source tree.
  const built = Bun.spawnSync([process.execPath, join(tsDir, "scripts/build.ts"), "atelier", "--outdir", binDir], {
    cwd: tsDir,
    stdout: "pipe",
    stderr: "pipe",
  })
  if (built.exitCode !== 0) {
    throw new Error(`standalone build failed: ${built.stderr.toString()}${built.stdout.toString()}`)
  }

  const gitBin = Bun.which("git")!
  env = {
    PATH: [binDir, dirname(gitBin), "/usr/bin", "/bin"].join(":"),
    HOME: homeDir,
    T3CODE_THREAD_ID: "dev:alice",
    LC_ALL: "C",
  }

  // Create a clean disposable Atelier repository outside the source tree with
  // `atelier.ts` importing `@atelier/workflows`, `effect`, and transitive local modules.
  git(repoDir, "init", "-q", "-b", "master")
  git(repoDir, "config", "user.name", "Standalone Test")
  git(repoDir, "config", "user.email", "standalone@atelier.invalid")
  git(repoDir, "config", "commit.gpgsign", "false")

  writeRel(
    repoDir,
    "lib/shared/format.ts",
    `export const EDITION = "accepted-v1"\nexport const badge = (label: string) => \`\${EDITION}:\${label.trim()}\`\n`,
  )
  writeRel(
    repoDir,
    "lib/rules.ts",
    `import { EDITION, badge } from "./shared/format"\nexport const edition = () => EDITION\nexport const makeBadge = (label: string) => badge(label)\n`,
  )
  writeRel(
    repoDir,
    "lib/badge.tsx",
    `/** @jsxRuntime classic */
/** @jsx h */
import { Schema } from "effect"
import { EDITION } from "./shared/format"
export function h(tag: string, _props: Record<string, unknown> | null, ...children: unknown[]): string {
  return \`<\${tag}>\${children.join("")}</\${tag}>\`
}
export const renderTag = (label: string) => (Schema ? <tag>{EDITION}:{label}</tag> : "")
export const literalSdkText = () => <tag>from "effect" and from "@atelier/workflows"</tag>
`,
  )
  writeRel(
    repoDir,
    "atelier.ts",
    `import { writeFileSync } from "node:fs"
import { defineProject } from "atelier"
import { Schema, SchemaTransformation } from "effect"
import { defineModel, type ProjectStore } from "@atelier/workflows"
import { edition, makeBadge } from "./lib/rules"
import { renderTag, literalSdkText } from "./lib/badge.tsx"

writeFileSync(${JSON.stringify(markerFile)}, "loaded:" + edition())

const TicketSchema = Schema.Struct({
  title: Schema.String,
  owner: Schema.optional(Schema.String),
  badge: Schema.optional(Schema.String),
})

const ticketModel = defineModel({
  id: "ticket",
  description: "Standalone project tickets.",
  schema: TicketSchema,
  roles: {
    dev: { description: "Developer" },
    lead: { description: "Lead approving completion" },
  },
  states: {
    open: { description: "Open ticket" },
    triage: { description: "Triaged ticket" },
    active: {
      description: "Active ticket",
      schema: Schema.Struct({
        title: Schema.String,
        owner: Schema.String,
        badge: Schema.optional(Schema.String),
      }),
    },
    done: { description: "Finished ticket", complete: true },
  },
})

export const ticket = ticketModel.workflow({
  initial: ticketModel.states.open,
  transitions: [
    { from: ticketModel.states.open, to: ticketModel.states.triage, description: "Triage ticket" },
    { from: ticketModel.states.triage, to: ticketModel.states.active, description: "Activate after triage", by: ticketModel.roles.dev },
    { from: ticketModel.states.open, to: ticketModel.states.active, description: "Claim ticket", by: ticketModel.roles.dev },
    { from: ticketModel.states.active, to: ticketModel.states.done, description: "Finish ticket", by: ticketModel.roles.lead },
  ],
})

export const workflows = { ticket }
export default defineProject({ slug: "demo", base: "master" })
export const currentEdition = () => edition()
export const hasFullEffect = () => typeof SchemaTransformation === "object" && SchemaTransformation !== null
export { renderTag, literalSdkText }
export function claimWithBadge(store: ProjectStore<any>, id: string, label: string) {
  return store.transition(id, ticket.states.active, {
    owner: store.actor,
    badge: makeBadge(label),
  })
}
`,
  )
  git(repoDir, "add", ".")
  git(repoDir, "commit", "-q", "-m", "Initial standalone project")
}, 180_000)

afterAll(() => {
  if (workRoot) rmSync(workRoot, { recursive: true, force: true })
})

describe("standalone atelier eval outside source tree", () => {
  test("enforces trust with marker, isolates v3 commands, resolves API + transitive imports, persists across processes, and handles definition repair", () => {
    // 1. Untrusted (and unanchored) clone refuses eval BEFORE any module runs (marker absent)
    const unanchored = sh(["atelier", "eval", "currentEdition()", "--json"])
    expect(unanchored.code).toBe(1)
    expect(JSON.parse(unanchored.out).kind).toBe("unanchored")
    expect(existsSync(markerFile)).toBe(false)

    git(repoDir, "config", "--local", "atelier.base", "master")
    const untrusted = sh(["atelier", "eval", "currentEdition()", "--json"])
    expect(untrusted.code).toBe(1)
    expect(JSON.parse(untrusted.out).kind).toBe("untrusted")
    expect(existsSync(markerFile)).toBe(false)

    // 2. Trust the clone, which runs nothing, then prove the commands that track work run the base's atelier.ts
    expect(sh(["atelier", "trust"]).code).toBe(0)
    expect(existsSync(markerFile)).toBe(false)
    for (const command of ["status", "check"]) {
      expect(sh(["atelier", command]).code).toBe(0)
      expect(readFileSync(markerFile, "utf8")).toBe("loaded:accepted-v1")
      rmSync(markerFile)
    }

    // 3. Read-only eval runs trusted accepted base and resolves `@atelier/workflows`, full `effect`, TSX, and transitive imports
    const ro = sh([
      "atelier",
      "eval",
      '({ edition: currentEdition(), items: store.list().length, fullEffect: hasFullEffect(), tsx: renderTag("ok"), jsxLiteral: literalSdkText() })',
    ])
    expect(ro.code).toBe(0)
    expect(JSON.parse(ro.out)).toEqual({
      edition: "accepted-v1",
      items: 0,
      fullEffect: true,
      tsx: "<tag>accepted-v1:ok</tag>",
      jsxLiteral: '<tag>from "effect" and from "@atelier/workflows"</tag>',
    })
    expect(readFileSync(markerFile, "utf8")).toBe("loaded:accepted-v1")
    expect(existsSync(join(repoDir, ".atelier/work"))).toBe(false)
    rmSync(markerFile)

    // 4. Branch and dirty edits to helpers and atelier.ts do NOT override accepted base
    git(repoDir, "checkout", "-q", "-b", "feat/dirty-helpers")
    writeRel(
      repoDir,
      "lib/shared/format.ts",
      `export const EDITION = "branch-v2"\nexport const badge = (l: string) => "branch:" + l\n`,
    )
    git(repoDir, "add", "lib/shared/format.ts")
    git(repoDir, "commit", "-q", "-m", "Diverge helper on branch")
    writeRel(
      repoDir,
      "lib/shared/format.ts",
      `export const EDITION = "dirty-v3"\nexport const badge = (l: string) => "dirty:" + l\n`,
    )
    writeRel(repoDir, "atelier.ts", `throw new Error("dirty atelier.ts must never execute")\n`)

    const branchHead = git(repoDir, "rev-parse", "HEAD")

    const onDirtyBranch = sh(["atelier", "eval", "currentEdition()"])
    expect(onDirtyBranch.code).toBe(0)
    expect(onDirtyBranch.out.trim()).toBe("accepted-v1")
    expect(readFileSync(markerFile, "utf8")).toBe("loaded:accepted-v1")

    // 5. Multi-item `--file` ES module importing `@atelier/workflows` creates two tickets
    const setupScript = join(scriptsDir, "setup-tickets.ts")
    writeFileSync(
      setupScript,
      `import { isWorkflowRefusalError } from "@atelier/workflows"

export default ({ collections, store, claimWithBadge, ticket }: any) => {
  const t1 = collections.ticket.create({ id: "t-1", data: { title: "First ticket" } })
  const t2 = collections.ticket.create({ id: "t-2", data: { title: "Second ticket" } })
  const claimed = claimWithBadge(store, t1.id, "P1")
  let caughtRefusal = false
  try {
    // dev:alice lacks lead role for active -> done
    store.transition(t1.id, ticket.states.done)
  } catch (e) {
    if (isWorkflowRefusalError(e)) caughtRefusal = true
    else throw e
  }
  return { claimedStatus: claimed.status, badge: claimed.data.badge, t2Status: t2.status, caughtRefusal }
}
`,
    )
    const runFile = sh(["atelier", "eval", "--file", setupScript])
    expect(runFile.code).toBe(0)
    expect(JSON.parse(runFile.out)).toEqual({
      claimedStatus: "active",
      badge: "accepted-v1:P1",
      t2Status: "open",
      caughtRefusal: true,
    })

    // 5b. Caller `--file` ES module & SDK-using helper keep real paths, import.meta, sibling assets, dynamic imports, and local packages
    writeFileSync(join(scriptsDir, "value.json"), JSON.stringify({ answer: 42 }), "utf8")
    writeFileSync(join(scriptsDir, "neighbor.ts"), `export const answer = 42\n`, "utf8")
    writeRel(scriptsDir, "node_modules/standalone-local-pkg/package.json", JSON.stringify({ name: "standalone-local-pkg", main: "index.js" }))
    writeRel(scriptsDir, "node_modules/standalone-local-pkg/index.js", `export const answer = 42\n`)
    const sdkHelper = join(scriptsDir, "sdk-helper.ts")
    writeFileSync(
      sdkHelper,
      `import { Schema } from "@atelier/workflows"
export const readFromHelper = async () => ({
  hasSchema: Boolean(Schema),
  url: import.meta.url,
  asset: await Bun.file(new URL("./value.json", import.meta.url)).json(),
})
`,
      "utf8",
    )
    const realPathScript = join(scriptsDir, "real-paths.ts")
    writeFileSync(
      realPathScript,
      `import { answer as pkgAnswer } from "standalone-local-pkg"
import { readFromHelper } from "./sdk-helper"
const dynPath = "./neighbor.ts"
export default {
  url: import.meta.url,
  dir: import.meta.dir,
  asset: await Bun.file(new URL("./value.json", import.meta.url)).json(),
  dynAnswer: (await import(dynPath)).answer,
  pkgAnswer,
  helper: await readFromHelper(),
  actor,
}
`,
      "utf8",
    )
    const realPathRes = sh(["atelier", "eval", "--file", realPathScript, "--json"])
    expect(realPathRes.code).toBe(0)
    expect(JSON.parse(realPathRes.out).result).toEqual({
      url: pathToFileURL(realpathSync(realPathScript)).href,
      dir: realpathSync(scriptsDir),
      asset: { answer: 42 },
      dynAnswer: 42,
      pkgAnswer: 42,
      helper: {
        hasSchema: true,
        url: pathToFileURL(realpathSync(sdkHelper)).href,
        asset: { answer: 42 },
      },
      actor: "dev:alice",
    })

    // 6. Live `item` handle writes + partial failure across separate OS processes:
    // Direct `item.update` + `store.update` stay live in-script and persist cleanly.
    const liveItem = sh([
      "atelier",
      "eval",
      "t-2",
      `item.update({ title: "Direct item update" });
       const afterDirect = item.data.title;
       store.update(itemId, { title: "Synced after store update" });
       ({ afterDirect, afterStore: item.data.title, snapshot: item })`,
      "--json",
    ])
    expect(liveItem.code).toBe(0)
    const liveJson = JSON.parse(liveItem.out)
    expect(liveJson.result.afterDirect).toBe("Direct item update")
    expect(liveJson.result.afterStore).toBe("Synced after store update")
    expect(liveJson.result.snapshot.data.title).toBe("Synced after store update")
    expect("update" in liveJson.result.snapshot).toBe(false)
    expect(liveJson.completedWrites).toHaveLength(2)

    // Process 1 updates t-2 (succeeds) then tries illegal open -> done via `item.transition` (uncaught refusal, exit 1)
    const partial = sh([
      "atelier",
      "eval",
      "t-2",
      `item.update({ title: "Updated before refusal" });
       item.transition(ticket.states.done);`,
      "--json",
    ])
    expect(partial.code).toBe(1)
    const partialJson = JSON.parse(partial.out)
    expect(partialJson.kind).toBe("refusal")
    expect(partialJson.completedWrites).toEqual([
      { action: "update", id: "t-2", type: "ticket", status: "open", actor: "dev:alice" },
    ])

    // Process 2 (fresh OS process) sees the persisted write on t-2 while t-2 stayed open
    const verifyNewProc = sh(["atelier", "eval", "t-2", "({ title: item.data.title, status: item.status })"])
    expect(verifyNewProc.code).toBe(0)
    expect(JSON.parse(verifyNewProc.out)).toEqual({
      title: "Updated before refusal",
      status: "open",
    })

    // Module script throwing runtime SyntaxError after write reports completedWrites in text output.
    const runtimeSynScript = join(scriptsDir, "runtime-syntax.ts")
    writeFileSync(
      runtimeSynScript,
      `import "node:fs"\nstore.update("t-2", { title: "Before JSON.parse error" })\nJSON.parse("{")\n`,
    )
    const runtimeSyn = sh(["atelier", "eval", "--file", runtimeSynScript])
    expect(runtimeSyn.code).toBe(1)
    expect(runtimeSyn.err).toBe("")
    expect(runtimeSyn.out).toContain("runtime error")
    expect(runtimeSyn.out).toContain("update t-2")
    expect(sh(["atelier", "eval", "t-2", "item.data.title"]).out.trim()).toBe("Before JSON.parse error")

    // 7. No automatic Git commits or staging on the branch
    expect(git(repoDir, "rev-parse", "HEAD")).toBe(branchHead)
    expect(git(repoDir, "diff", "--cached", "--name-only")).toBe("")

    // 8. Invalid item after accepted base definition change stays inspectable & recovers on manual repair
    // Move t-2 to triage first, then switch back to master and remove `triage` on master.
    expect(sh(["atelier", "eval", "t-2", "store.transition(item.id, ticket.states.triage)"]).code).toBe(0)
    git(repoDir, "checkout", "-q", "--", "atelier.ts", "lib/shared/format.ts")
    git(repoDir, "checkout", "-q", "master")
    const v2Atelier = readFileSync(join(repoDir, "atelier.ts"), "utf8")
      .replace('    triage: { description: "Triaged ticket" },\n', "")
      .replace('    { from: ticketModel.states.open, to: ticketModel.states.triage, description: "Triage ticket" },\n', "")
      .replace('    { from: ticketModel.states.triage, to: ticketModel.states.active, description: "Activate after triage", by: ticketModel.roles.dev },\n', "")
    writeRel(repoDir, "atelier.ts", v2Atelier)
    git(repoDir, "add", "atelier.ts")
    git(repoDir, "commit", "-q", "-m", "Remove triage state")

    const brokenInspect = sh(["atelier", "eval", "t-2", "inspect()"])
    expect(brokenInspect.code).toBe(0)
    expect(JSON.parse(brokenInspect.out).valid).toBe(false)
    expect(JSON.parse(brokenInspect.out).problems[0].kind).toBe("unknown_state")

    const brokenWrite = sh(["atelier", "eval", "t-2", 'store.update(itemId, { title: "Blocked" })'])
    expect(brokenWrite.code).toBe(1)

    const yamlPath = join(repoDir, ".atelier/work/t-2/item.yaml")
    writeFileSync(yamlPath, readFileSync(yamlPath, "utf8").replace("status: triage", "status: open"), "utf8")

    const repaired = sh(["atelier", "eval", "t-2", 'claimWithBadge(store, item.id, "Repaired")'])
    expect(repaired.code).toBe(0)
    expect(JSON.parse(repaired.out).status).toBe("active")
  }, 60_000)
})
