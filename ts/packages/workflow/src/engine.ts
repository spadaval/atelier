// Runs the selected workflow and the project's extension on a task, and says
// where each line came from. The extension is imported only from the policy's
// base commit, only when this clone trusts it, and only by the two commands
// that need it (`brief` and `validate`). It runs with the user's full
// privileges: this checks its output's shape, and isolates nothing.
import { Effect } from "effect"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { pathToFileURL } from "node:url"
import { type Config, type Git, GitError } from "@atelier/core"
import type { Brief, Extension, Task, ValidateTask } from "./api.ts"
import { BUNDLED, type WorkflowName } from "./bundled.ts"
import { type Policy, POLICY_FILE, PolicyError, baseProblem, readFile, trusted } from "./policy.ts"

export class ExtensionError extends Error {
  readonly _tag = "ExtensionError"
  constructor(
    readonly source: string,
    message: string,
  ) {
    super(`${source}: ${message}`)
  }
}

export interface Source {
  /** Who wrote these lines, for the reader: `bundled default workflow`, or the extension's path and commit. */
  readonly source: string
  readonly run: Extension
}

/** Whether the base's extension runs here, and why not when it does not. */
export type ExtensionState =
  | { readonly state: "none" }
  | { readonly state: "untrusted"; readonly path: string; readonly commit: string }
  | { readonly state: "unanchored"; readonly path: string; readonly commit: string; readonly reason: string }
  | { readonly state: "trusted"; readonly path: string; readonly commit: string; readonly by: "config" | "environment" }

export function extensionState(git: Git, config: Config, policy: Policy, env: Readonly<Record<string, string | undefined>>): Effect.Effect<ExtensionState, GitError> {
  return Effect.gen(function* () {
    if (policy.extension === null) return { state: "none" as const }
    const t = yield* trusted(git, config, env)
    const problem = t.trusted ? yield* baseProblem(git, config, policy.commit) : null
    if (problem) return { state: "unanchored" as const, path: policy.extension, commit: policy.commit, reason: problem }
    return t.trusted
      ? { state: "trusted" as const, path: policy.extension, commit: policy.commit, by: t.by! }
      : { state: "untrusted" as const, path: policy.extension, commit: policy.commit }
  })
}

export const extensionSource = (path: string, commit: string) => `project extension ${path} at ${commit.slice(0, 12)}`
export const workflowSource = (w: WorkflowName) => `bundled ${w} workflow`

const HANDLERS = ["review", "plan", "validate"] as const

/**
 * Imports the extension the policy names, from the policy's commit: its text
 * is written to a new private directory and imported from there, so neither
 * the checkout's copy nor a branch's is ever what runs. It must be one module:
 * `import type` is erased and built-ins resolve, but a relative or package
 * import fails here.
 */
export function loadExtension(git: Git, policy: Policy): Effect.Effect<Source, ExtensionError | GitError | PolicyError> {
  return Effect.gen(function* () {
    const path = policy.extension
    if (path === null) return yield* Effect.fail(new PolicyError(`${POLICY_FILE} names no extension`))
    const source = extensionSource(path, policy.commit)
    const text = yield* readFile(git, policy.commit, path)
    if (text === undefined) return yield* Effect.fail(new ExtensionError(source, "the base does not have this file"))
    const mod = yield* Effect.tryPromise({
      try: async () => {
        const dir = mkdtempSync(join(tmpdir(), "atelier-extension-"))
        try {
          const file = join(dir, basename(path))
          writeFileSync(file, text, { mode: 0o600 })
          return (await import(pathToFileURL(file).href)) as { default?: unknown }
        } finally {
          rmSync(dir, { recursive: true, force: true })
        }
      },
      catch: (e) => new ExtensionError(source, `cannot be imported: ${e instanceof Error ? e.message : String(e)}`),
    })
    const ext = mod.default
    if (!plain(ext))
      return yield* Effect.fail(new ExtensionError(source, `its default export is ${describeValue(ext)}; export a plain object with any of ${HANDLERS.join(", ")}`))
    for (const [k, v] of Object.entries(ext)) {
      if (!(HANDLERS as readonly string[]).includes(k)) return yield* Effect.fail(new ExtensionError(source, `exports an unknown handler \`${k}\`; the handlers are ${HANDLERS.join(", ")}`))
      if (typeof v !== "function") return yield* Effect.fail(new ExtensionError(source, `\`${k}\` is ${typeof v}, not a function`))
    }
    return { source, run: ext as Extension }
  })
}

/** An object literal: not a promise, an error, an array or a class instance, any of which could hide what it holds. */
function plain(v: unknown): v is Record<string, unknown> {
  if (typeof v !== "object" || v === null) return false
  const proto = Object.getPrototypeOf(v)
  return proto === Object.prototype || proto === null
}

const describeValue = (v: unknown) => (v === null ? "null" : typeof v !== "object" ? typeof v : Array.isArray(v) ? "an array" : `a ${(Object.getPrototypeOf(v) as { constructor?: { name?: string } } | null)?.constructor?.name ?? "non-plain"} object`)

function strings(source: string, field: string, v: unknown): string[] {
  if (v === undefined) return []
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) throw new ExtensionError(source, `\`${field}\` must be a list of strings`)
  return v as string[]
}

/** The handler's answer, or undefined when the source has no handler for this task. */
function call(source: Source, task: Task): Record<string, unknown> | undefined {
  const handler = source.run[task.kind] as ((t: Task) => unknown) | undefined
  if (!handler) return undefined
  let out: unknown
  try {
    out = handler(structuredClone(task))
  } catch (e) {
    throw new ExtensionError(source.source, `its ${task.kind} handler threw: ${e instanceof Error ? e.message : String(e)}`)
  }
  if (out instanceof Promise) throw new ExtensionError(source.source, `its ${task.kind} handler returned a promise; handlers are synchronous`)
  if (!plain(out)) throw new ExtensionError(source.source, `its ${task.kind} handler returned ${describeValue(out)}, not a plain object`)
  return out
}

export interface Contribution {
  readonly source: string
  readonly guidance: readonly string[]
  readonly details: readonly string[]
}

/** Each source's brief for `task`, in order: the workflow first, then the extension. */
export function brief(sources: readonly Source[], task: Exclude<Task, ValidateTask>): Effect.Effect<Contribution[], ExtensionError> {
  return Effect.try({
    try: () =>
      sources.map((s) => {
        const out = (call(s, task) ?? {}) as Brief & Record<string, unknown>
        const extra = Object.keys(out).filter((k) => k !== "guidance" && k !== "details")
        if (extra.length) throw new ExtensionError(s.source, `a brief returns guidance and details only, not ${extra.join(", ")}`)
        return { source: s.source, guidance: strings(s.source, "guidance", out.guidance), details: strings(s.source, "details", out.details) }
      }),
    catch: (e) => (e instanceof ExtensionError ? e : new ExtensionError("workflow", String(e))),
  })
}

export interface Problem {
  readonly source: string
  readonly message: string
}

export interface Validation {
  /** True only when every validator the base names ran and found nothing. */
  readonly passed: boolean
  /** Why validation could not run, when it could not: it never passes then. */
  readonly refused: "base" | "untrusted" | "broken" | null
  readonly problems: readonly Problem[]
  /** The sources that ran. */
  readonly ran: readonly string[]
}

/**
 * Runs every validator the base's policy names on `task`. It fails closed: a
 * policy not read at the anchored base's tip (`baseProblem`), an extension this clone has not trusted, one that cannot be imported, or one
 * that throws or answers in the wrong shape gives a refusal, never a pass.
 */
export function validate(git: Git, config: Config, policy: Policy, env: Readonly<Record<string, string | undefined>>, task: ValidateTask): Effect.Effect<Validation, GitError> {
  return Effect.gen(function* () {
    // Which base the policy came from is checked first: with no extension
    // named there is nothing to run, but only the real base can say so.
    const base = yield* baseProblem(git, config, policy.commit)
    if (base) return { passed: false, refused: "base" as const, problems: [{ source: "policy", message: base }], ran: [] }
    const state = yield* extensionState(git, config, policy, env)
    if (state.state === "none") return { passed: true, refused: null, problems: [], ran: [] }
    if (state.state === "unanchored") return { passed: false, refused: "base" as const, problems: [{ source: "policy", message: state.reason }], ran: [] }
    const source = extensionSource(state.path, state.commit)
    if (state.state === "untrusted")
      return {
        passed: false,
        refused: "untrusted" as const,
        problems: [{ source, message: `the base's policy names this validator, and this clone has not trusted the project's extension; review it, then run \`atelier-next trust\` (or set ATELIER_TRUST_EXTENSIONS=1 in CI)` }],
        ran: [],
      }
    const r = yield* Effect.result(
      Effect.flatMap(loadExtension(git, policy), (ext) =>
        Effect.try({
          try: () => {
            const out = call(ext, task)
            if (out === undefined) return null
            const extra = Object.keys(out).filter((k) => k !== "problems")
            if (extra.length) throw new ExtensionError(ext.source, `a validator returns problems only, not ${extra.join(", ")}`)
            return strings(ext.source, "problems", out.problems)
          },
          catch: (e) => (e instanceof ExtensionError ? e : new ExtensionError(ext.source, String(e))),
        }),
      ),
    )
    if (r._tag === "Failure") {
      if (r.failure instanceof GitError) return yield* Effect.fail(r.failure)
      return { passed: false, refused: "broken" as const, problems: [{ source, message: r.failure.message }], ran: [] }
    }
    // An extension with no validate handler validates nothing, and is not listed as having run.
    if (r.success === null) return { passed: true, refused: null, problems: [], ran: [] }
    const problems = r.success.map((message) => ({ source, message }))
    return { passed: problems.length === 0, refused: null, problems, ran: [source] }
  })
}

/** The sources of a brief: the selected workflow, and the extension when this clone trusts it. */
export function sources(git: Git, config: Config, policy: Policy, workflow: WorkflowName, env: Readonly<Record<string, string | undefined>>): Effect.Effect<{ sources: Source[]; extension: ExtensionState }, ExtensionError | GitError | PolicyError> {
  return Effect.gen(function* () {
    const selected: Source[] = [{ source: workflowSource(workflow), run: BUNDLED[workflow] }]
    const extension = yield* extensionState(git, config, policy, env)
    if (extension.state === "trusted") selected.push(yield* loadExtension(git, policy))
    return { sources: selected, extension }
  })
}
