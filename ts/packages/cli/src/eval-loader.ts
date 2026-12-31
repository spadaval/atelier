// The project for `atelier eval`: the same `atelier.ts`, at the same commit
// and behind the same trust as every command reads it (@atelier/core), but
// imported into this process, since `eval` calls the functions its kinds
// hold. Beside it, private `atelier-eval` context modules and per-file
// `onLoad` overrides, so accepted project files and caller `--file` modules
// load at their real paths without source rewriting.
import { Effect } from "effect"
import { readFileSync, realpathSync } from "node:fs"
import { createRequire } from "node:module"
import { pathToFileURL } from "node:url"
import { type Base, ConfigError, DoesNotLoad, type Env, type Git, GitError, PROJECT_FILE, Untrusted, decodeProject, disagreements, mayRun, readModules, repositoryPaths, resolveBase, treeFiles, writeModules } from "@atelier/core"
import { validateProjectDefinition, type WorkflowsMap } from "@atelier/workflows"
import { projectData } from "@atelier/workflows/evaluate"
import { registerSdk } from "@atelier/workflows/sdk"

export interface LoadedProjectSource {
  readonly entry: string
  readonly branch: string
  readonly commit: string
  readonly files: readonly string[]
}

export interface LoadedProject {
  readonly source: LoadedProjectSource
  readonly workflows: WorkflowsMap
  /** The exports of `atelier.ts`, and its record kinds as `workflows`. */
  readonly exports: Readonly<Record<string, unknown>>
  /** The named exports eligible for top-level eval bindings: every one but `workflows`. */
  readonly namedExports: Readonly<Record<string, unknown>>
  /** Private temp directory holding materialized base modules (for stack cleanup). */
  readonly tempDir: string
  readonly cleanup: () => void
}

export type EvalLoadFailure =
  | {
      /** Nothing outside the branches names the base, so no commit's code may run. */
      readonly kind: "unanchored"
      readonly message: string
    }
  | {
      readonly kind: "missing_project"
      readonly message: string
      readonly branch: string
      readonly commit: string
    }
  | {
      readonly kind: "untrusted"
      readonly message: string
      readonly branch: string
      readonly commit: string
    }
  | {
      readonly kind: "load_error"
      readonly message: string
      readonly branch: string
      readonly commit: string
      readonly files?: readonly string[]
    }

export type LoadProjectResult =
  | { readonly ok: true; readonly project: LoadedProject }
  | { readonly ok: false; readonly failure: EvalLoadFailure }

export const EVAL_VIRTUAL_NAMESPACE = "atelier-eval"

export type EvalVirtualModule =
  | { readonly exports: Record<string, unknown>; readonly loader: "object" }
  | { readonly contents: string; readonly loader: "js" | "ts" | "jsx" | "tsx" }

const virtualModules = new Map<string, EvalVirtualModule>()
const activeFileOverrides = new Map<string, EvalVirtualModule>()
const hookedFilePaths = new Set<string>()
const moduleCache = createRequire(import.meta.url).cache
let sdkPluginRegistered = false
let fileHookSeq = 0

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function fileLoaderFor(filePath: string): "js" | "ts" | "jsx" | "tsx" {
  if (filePath.endsWith(".tsx")) return "tsx"
  if (filePath.endsWith(".jsx")) return "jsx"
  if (filePath.endsWith(".js") || filePath.endsWith(".mjs") || filePath.endsWith(".cjs")) return "js"
  return "ts"
}

function clearModuleCache(filePath: string): void {
  if (moduleCache) {
    delete moduleCache[filePath]
  }
}

export function registerEvalVirtualModule(path: string, mod: EvalVirtualModule): () => void {
  virtualModules.set(path, mod)
  return () => {
    virtualModules.delete(path)
  }
}

/**
 * Registers a temporary native `onLoad` override for a real caller file path
 * (and its resolved symlink target, when different) so `import(fileURL)` loads
 * the file at its genuine location—preserving `import.meta.url`, `import.meta.dir`,
 * sibling assets, computed dynamic relative imports, and local `node_modules`
 * resolution—without modifying any file on disk.
 */
export async function registerEvalFileOverride(absPath: string, mod: EvalVirtualModule): Promise<() => void> {
  const targets = new Set<string>([absPath])
  try {
    targets.add(realpathSync(absPath))
  } catch {
    // Keep absPath if realpath is unavailable.
  }

  for (const target of targets) {
    if (!hookedFilePaths.has(target)) {
      hookedFilePaths.add(target)
      const filter = new RegExp(`^${escapeRegExp(target)}$`)
      await Bun.plugin({
        name: `${EVAL_VIRTUAL_NAMESPACE}-file-${++fileHookSeq}`,
        setup(build) {
          build.onLoad({ filter }, (args) => {
            const override = activeFileOverrides.get(args.path)
            if (override) return override
            return {
              contents: readFileSync(args.path, "utf8"),
              loader: fileLoaderFor(args.path),
            }
          })
        },
      })
    }
  }

  const previous = new Map<string, EvalVirtualModule | undefined>()
  for (const target of targets) {
    previous.set(target, activeFileOverrides.get(target))
    activeFileOverrides.set(target, mod)
    clearModuleCache(target)
  }

  return () => {
    for (const target of targets) {
      const prev = previous.get(target)
      if (prev === undefined) activeFileOverrides.delete(target)
      else activeFileOverrides.set(target, prev)
      clearModuleCache(target)
    }
  }
}

/** Registers the modules a project may import (`registerSdk`), and the private `atelier-eval` namespace for per-invocation lexical context modules. */
export async function ensureEvalSdkPlugin(): Promise<void> {
  await registerSdk(true)
  if (sdkPluginRegistered) return
  sdkPluginRegistered = true
  await Bun.plugin({
    name: EVAL_VIRTUAL_NAMESPACE,
    setup(build) {
      build.onLoad({ filter: /.*/, namespace: EVAL_VIRTUAL_NAMESPACE }, (args) => {
        const mod = virtualModules.get(args.path)
        if (!mod) {
          throw new Error(`internal atelier-eval module not found: ${args.path}`)
        }
        return mod
      })
    },
  })
}

/** The record kinds of the project `mod` exports, which must be the project every command reads, and the module's exports. */
function extractProjectExports(mod: Readonly<Record<string, unknown>>, base: Base): Pick<LoadedProject, "workflows" | "exports" | "namedExports"> {
  const [d] = disagreements(decodeProject(projectData(mod)).config, base)
  if (d) throw new Error(`it names ${d.names} as ${d.what}, and ${d.by} is ${d.git}`)
  const { workflows } = mod.default as { readonly workflows?: WorkflowsMap }
  if (workflows === undefined) throw new Error("its default export has no `workflows`, the record kinds by item type: write `export default defineProject({ …, workflows: { … } })`")
  validateProjectDefinition({ workflows })
  const { default: _, workflows: _named, ...namedExports } = mod
  return { workflows, exports: Object.freeze({ ...mod, workflows }), namedExports: Object.freeze(namedExports) }
}

/** Imports `atelier.ts` at the base's tip into this process, once Git alone has chosen that commit and `mayRun` allows it. */
export function loadTrustedProject(git: Git, env: Env): Effect.Effect<LoadProjectResult, GitError | ConfigError> {
  return Effect.gen(function* () {
    const resolved = yield* Effect.result(resolveBase(git))
    if (resolved._tag === "Failure") {
      if (resolved.failure instanceof Untrusted) return { ok: false, failure: { kind: "unanchored", message: resolved.failure.message } }
      return yield* Effect.fail(resolved.failure)
    }
    const base = resolved.success
    const at = { branch: base.branch, commit: base.tip }
    const missing: LoadProjectResult = {
      ok: false,
      failure: { kind: "missing_project", ...at, message: `\`${PROJECT_FILE}\` does not exist at accepted base \`${base.branch}\` (${base.tip.slice(0, 12)}). Commit \`${PROJECT_FILE}\` on \`${base.branch}\` to opt in to \`atelier eval\`.` },
    }

    const may = yield* Effect.result(mayRun(git, base.tip, env))
    if (may._tag === "Failure") {
      if (may.failure instanceof Untrusted) return { ok: false, failure: { kind: "untrusted", ...at, message: may.failure.message } }
      return may.failure instanceof ConfigError ? missing : yield* Effect.fail(may.failure)
    }

    const read = yield* Effect.result(readModules(treeFiles(git, base.tip)))
    if (read._tag === "Failure") {
      if (read.failure instanceof GitError) return yield* Effect.fail(read.failure)
      return { ok: false, failure: { kind: "load_error", ...at, message: read.failure.message } }
    }
    if (!read.success) return missing
    const files = [...read.success.keys()]
    const { dir: tempDir, entry, remove: cleanup } = writeModules(read.success)

    const imported = yield* Effect.tryPromise({
      try: async () => {
        await ensureEvalSdkPlugin()
        const mod = (await import(pathToFileURL(entry).href)) as Record<string, unknown>
        try {
          return extractProjectExports(mod, base)
        } catch (e) {
          throw new DoesNotLoad(`at ${base.tip.slice(0, 12)}`, (e as Error).message)
        }
      },
      catch: (e) => new Error(repositoryPaths(e instanceof Error ? e.message : String(e), tempDir)),
    }).pipe(Effect.result)
    if (imported._tag === "Failure") {
      cleanup()
      return { ok: false, failure: { kind: "load_error", ...at, files, message: imported.failure.message } }
    }
    return { ok: true, project: { source: { entry: PROJECT_FILE, ...at, files }, ...imported.success, tempDir, cleanup } }
  })
}
