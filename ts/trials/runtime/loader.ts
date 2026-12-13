// Policy loader shared by both designs.
// - Registers virtual `@atelier/*` SDK modules via `Bun.plugin` so the compiled
//   standalone CLI runs external `atelier.ts` files outside the source tree
//   with zero ambient `node_modules`.
// - Materializes `atelier.ts` and all transitive local relative imports from
//   the anchored base Git commit (never the branch under review), except when
//   explicit `--preview` is requested for read-only inspection.
// - Enforces local clone trust and fails closed; never falls back to a parallel
//   evaluator.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, posix } from "node:path"
import { pathToFileURL } from "node:url"
import * as engineeringSdk from "../public/engineering.ts"
import * as fixedSdk from "../public/fixed.ts"
import * as githubSdk from "../public/github.ts"
import * as workflowSdk from "../public/workflow.ts"
import type { FixedEngineeringConfig } from "../public/fixed.ts"
import type { ProjectDefinition, WorkflowDefinition } from "../public/workflow.ts"
import { type BaseInfo, git, gitText, isAncestor, readFileAt, refCommit } from "./git.ts"

export const POLICY_ENTRY = "atelier.ts"
export const TRUST_KEY = "atelier.trust"
export const TRUST_ENV = "ATELIER_TRUST_WORKFLOW"

export type LoadedDefinition = WorkflowDefinition | ProjectDefinition | FixedEngineeringConfig

export type DesignKind = "programmable" | "fixed"

export type ProjectCodeState = "not-present" | "skipped" | "not-attempted" | "attempted-failed" | "executed"

export type ProjectCodeExecuted = boolean | "unknown"

export type PolicyLoadResult =
  | {
      readonly status: "default"
      readonly design: DesignKind
      readonly source: string
      readonly commit: string
      readonly preview: boolean
      readonly importedFiles: readonly string[]
      readonly projectCodeAttempted: false
      readonly projectCodeExecuted: false
      readonly projectCodeState: "not-present"
      readonly definition: LoadedDefinition
    }
  | {
      readonly status: "loaded"
      readonly design: DesignKind
      readonly source: string
      readonly commit: string
      readonly preview: boolean
      readonly importedFiles: readonly string[]
      readonly projectCodeAttempted: true
      readonly projectCodeExecuted: true
      readonly projectCodeState: "executed"
      readonly definition: LoadedDefinition
    }
  | {
      readonly status: "untrusted" | "unanchored" | "skipped"
      readonly source: string
      readonly commit: string
      readonly preview: boolean
      readonly reason: string
      readonly projectCodeAttempted: false
      readonly projectCodeExecuted: false
      readonly projectCodeState: "skipped"
      readonly unavailableJudgments: readonly string[]
    }
  | {
      readonly status: "load-error"
      readonly source: string
      readonly commit: string
      readonly preview: boolean
      readonly reason: string
      readonly projectCodeAttempted: boolean
      readonly projectCodeExecuted: ProjectCodeExecuted
      readonly projectCodeState: "not-attempted" | "attempted-failed"
      readonly unavailableJudgments: readonly string[]
    }

let pluginRegistered = false

export async function ensureSdkPlugin(): Promise<void> {
  if (pluginRegistered) return
  pluginRegistered = true
  await Bun.plugin({
    name: "atelier-trial-sdk",
    setup(build) {
      build.module("@atelier/workflow", () => ({
        exports: workflowSdk,
        loader: "object",
      }))
      build.module("@atelier/engineering", () => ({
        exports: engineeringSdk,
        loader: "object",
      }))
      build.module("@atelier/fixed", () => ({
        exports: fixedSdk,
        loader: "object",
      }))
      build.module("@atelier/github", () => ({
        exports: githubSdk,
        loader: "object",
      }))
    },
  })
}

export function trustState(
  dir: string,
  slug: string,
  env: Readonly<Record<string, string | undefined>>,
): { readonly trusted: boolean; readonly by: "config" | "env" | null } {
  if (env[TRUST_ENV] === "1") return { trusted: true, by: "env" }
  const r = git(dir, ["config", "--local", "--get", TRUST_KEY])
  const val = r.ok ? r.stdout.trim() : ""
  return val === slug ? { trusted: true, by: "config" } : { trusted: false, by: null }
}

export function setTrust(dir: string, slug: string, base: BaseInfo, on: boolean): void {
  if (!on) {
    const r = git(dir, ["config", "--local", "--unset-all", TRUST_KEY])
    if (!r.ok && r.code !== 5) {
      throw new Error(`failed to revoke trust: ${r.stderr.trim()}`)
    }
    return
  }
  if (!base.anchored && base.branch !== "HEAD") {
    gitText(dir, ["config", "--local", "atelier.base", base.branch])
  }
  gitText(dir, ["config", "--local", TRUST_KEY, slug])
}

const EXTENSIONS = [".ts", ".mts", ".js", ".mjs", ".json", "/index.ts", "/index.js"]
const transpiler = new Bun.Transpiler({ loader: "ts" })

function resolveRelativeRepoPath(
  fromRepoPath: string,
  specifier: string,
  exists: (repoPath: string) => boolean,
): string | undefined {
  const fromDir = posix.dirname(fromRepoPath)
  const joined = posix.normalize(fromDir === "." ? specifier : posix.join(fromDir, specifier))
  if (joined.startsWith("..") || posix.isAbsolute(joined)) {
    throw new Error(`import ${JSON.stringify(specifier)} from ${fromRepoPath} escapes the repository root`)
  }
  if (exists(joined)) return joined
  for (const ext of EXTENSIONS) {
    const candidate = `${joined}${ext}`
    if (exists(candidate)) return candidate
  }
  return undefined
}

function materializeGraph(
  entryPath: string,
  readText: (repoPath: string) => string | undefined,
  tempDir: string,
): readonly string[] {
  const visited = new Set<string>()
  const ordered: string[] = []
  const queue: string[] = [entryPath]

  while (queue.length > 0) {
    const current = queue.shift()!
    if (visited.has(current)) continue
    const text = readText(current)
    if (text === undefined) {
      throw new Error(`module ${current} does not exist at this revision`)
    }
    visited.add(current)
    ordered.push(current)

    const dest = join(tempDir, current)
    mkdirSync(dirname(dest), { recursive: true })
    writeFileSync(dest, text, { mode: 0o600 })

    if (!current.endsWith(".json")) {
      const scanned = transpiler.scan(text)
      for (const imp of scanned.imports) {
        if (!imp.path.startsWith("./") && !imp.path.startsWith("../")) continue
        const target = resolveRelativeRepoPath(current, imp.path, (p) => readText(p) !== undefined)
        if (!target) {
          throw new Error(`local import ${JSON.stringify(imp.path)} from ${current} does not exist at this revision`)
        }
        if (!visited.has(target)) queue.push(target)
      }
    }
  }
  return ordered
}

function validateDefinition(value: unknown, source: string): { readonly design: DesignKind; readonly definition: LoadedDefinition } {
  if (!value || typeof value !== "object") {
    throw new Error(`${source}: default export must be a workflow or fixed engineering definition`)
  }
  const tag = (value as { __design?: unknown }).__design
  if (tag === "programmable" || tag === "programmable-project") {
    return { design: "programmable", definition: value as WorkflowDefinition | ProjectDefinition }
  }
  if (tag === "fixed") {
    return { design: "fixed", definition: value as FixedEngineeringConfig }
  }
  throw new Error(
    `${source}: unsupported default export (expected engineering() or workflow() from @atelier/engineering, @atelier/workflow, or @atelier/fixed)`,
  )
}

export const UNAVAILABLE_JUDGMENTS_NO_CODE = [
  "allowed-actions",
  "project-review-rules",
  "project-merge-rules",
  "derived-blockers",
  "project-guidance",
] as const

export interface LoadPolicyOptions {
  readonly dir: string
  readonly base: BaseInfo
  readonly slug: string
  readonly env: Readonly<Record<string, string | undefined>>
  readonly defaultDesign: DesignKind
  readonly previewCommit?: string
  readonly previewWorktree?: boolean
  readonly atCommit?: string
  readonly noCode?: boolean
}

export async function loadPolicy(opts: LoadPolicyOptions): Promise<PolicyLoadResult> {
  const preview = Boolean(opts.previewCommit || opts.previewWorktree)
  const targetCommit = opts.previewWorktree
    ? (refCommit(opts.dir, "HEAD") ?? opts.base.tip)
    : (opts.previewCommit ?? opts.atCommit ?? opts.base.tip)
  const readSourceText = opts.previewWorktree
    ? (relPath: string): string | undefined => {
        const abs = join(opts.dir, relPath)
        return existsSync(abs) ? readFileSync(abs, "utf8") : undefined
      }
    : (relPath: string): string | undefined => readFileAt(opts.dir, targetCommit, relPath)

  const sourceLabel = opts.previewWorktree
    ? `preview worktree (${POLICY_ENTRY})`
    : opts.previewCommit
      ? `preview branch commit ${opts.previewCommit.slice(0, 12)} (${POLICY_ENTRY})`
      : opts.atCommit
        ? `historical commit ${opts.atCommit.slice(0, 12)} (${POLICY_ENTRY})`
        : `accepted base ${opts.base.branch} at ${opts.base.tip.slice(0, 12)} (${POLICY_ENTRY})`

  const entryText = readSourceText(POLICY_ENTRY)
  if (entryText === undefined) {
    const definition: LoadedDefinition =
      opts.defaultDesign === "fixed"
        ? fixedSdk.engineering({ preset: "default" })
        : engineeringSdk.engineering({ preset: "default" })
    const defaultSource = opts.previewWorktree
      ? `preview worktree: bundled ${opts.defaultDesign} default (no ${POLICY_ENTRY})`
      : opts.previewCommit
        ? `preview branch commit ${opts.previewCommit.slice(0, 12)}: bundled ${opts.defaultDesign} default (no ${POLICY_ENTRY})`
        : opts.atCommit
          ? `historical commit ${opts.atCommit.slice(0, 12)}: bundled ${opts.defaultDesign} default (no ${POLICY_ENTRY})`
          : `bundled ${opts.defaultDesign} default (no ${POLICY_ENTRY})`
    return {
      status: "default",
      design: opts.defaultDesign,
      source: defaultSource,
      commit: targetCommit,
      preview,
      importedFiles: [],
      projectCodeAttempted: false,
      projectCodeExecuted: false,
      projectCodeState: "not-present",
      definition,
    }
  }

  if (opts.noCode) {
    return {
      status: "skipped",
      source: sourceLabel,
      commit: targetCommit,
      preview,
      reason: "Historical inspection with --no-code: project TypeScript was not executed.",
      projectCodeAttempted: false,
      projectCodeExecuted: false,
      projectCodeState: "skipped",
      unavailableJudgments: UNAVAILABLE_JUDGMENTS_NO_CODE,
    }
  }

  if (!opts.base.anchored) {
    return {
      status: "unanchored",
      source: sourceLabel,
      commit: targetCommit,
      preview,
      reason: opts.base.anchorReason ?? "Base branch is not anchored outside the branches.",
      projectCodeAttempted: false,
      projectCodeExecuted: false,
      projectCodeState: "skipped",
      unavailableJudgments: UNAVAILABLE_JUDGMENTS_NO_CODE,
    }
  }

  if (opts.atCommit && !preview && !isAncestor(opts.dir, opts.atCommit, opts.base.tip)) {
    return {
      status: "unanchored",
      source: sourceLabel,
      commit: targetCommit,
      preview,
      reason: `Revision ${opts.atCommit.slice(0, 12)} is not an ancestor of accepted base ${opts.base.branch} (${opts.base.tip.slice(0, 12)}); refusing to execute unaccepted project code.`,
      projectCodeAttempted: false,
      projectCodeExecuted: false,
      projectCodeState: "skipped",
      unavailableJudgments: UNAVAILABLE_JUDGMENTS_NO_CODE,
    }
  }

  const trust = trustState(opts.dir, opts.slug, opts.env)
  if (!trust.trusted) {
    return {
      status: "untrusted",
      source: sourceLabel,
      commit: targetCommit,
      preview,
      reason: `Clone has not trusted ${opts.slug}'s project code (${POLICY_ENTRY}). Inspect it, then run \`atelier-trial trust\`.`,
      projectCodeAttempted: false,
      projectCodeExecuted: false,
      projectCodeState: "skipped",
      unavailableJudgments: UNAVAILABLE_JUDGMENTS_NO_CODE,
    }
  }

  await ensureSdkPlugin()

  const tempDir = mkdtempSync(join(tmpdir(), "atelier-trial-policy-"))
  let importAttempted = false
  let importCompleted = false
  try {
    const importedFiles = materializeGraph(POLICY_ENTRY, readSourceText, tempDir)
    const entryUrl = pathToFileURL(join(tempDir, POLICY_ENTRY)).href
    importAttempted = true
    const mod = (await import(entryUrl)) as { default?: unknown }
    importCompleted = true
    const validated = validateDefinition(mod.default, sourceLabel)
    return {
      status: "loaded",
      design: validated.design,
      source: sourceLabel,
      commit: targetCommit,
      preview,
      importedFiles,
      projectCodeAttempted: true,
      projectCodeExecuted: true,
      projectCodeState: "executed",
      definition: validated.definition,
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    const projectCodeState = importAttempted ? "attempted-failed" : "not-attempted"
    const projectCodeExecuted: ProjectCodeExecuted = importCompleted ? true : importAttempted ? "unknown" : false
    const reason = importCompleted
      ? `Failed validating ${sourceLabel} after importing project code: ${message}`
      : importAttempted
        ? `Failed while importing ${sourceLabel} (import attempted; project code may have run before failing): ${message}`
        : `Failed before importing ${sourceLabel}: ${message}`
    return {
      status: "load-error",
      source: sourceLabel,
      commit: targetCommit,
      preview,
      reason,
      projectCodeAttempted: importAttempted,
      projectCodeExecuted,
      projectCodeState,
      unavailableJudgments: UNAVAILABLE_JUDGMENTS_NO_CODE,
    }
  } finally {
    rmSync(tempDir, { recursive: true, force: true })
  }
}
