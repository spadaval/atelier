// Trusted project loader for `atelier eval`.
// - Uses core's `resolveBase` and workflow's `unanchored`/`trusted` boundary so
//   untrusted or unanchored clones fail closed before reading or executing any
//   project module.
// - Materializes `atelier.ts` and all transitive relative imports verbatim from
//   the accepted base commit into a private temporary directory, refusing
//   symlinks, path escapes, absolute paths, and unsupported external packages.
// - Registers native `Bun.plugin` modules for `@atelier/workflows` and the
//   genuine full `effect` namespace, plus private `atelier-eval` context
//   modules and per-file `onLoad` overrides so accepted project files and
//   caller `--file` modules load at their real paths without source rewriting.
import * as effectSdk from "effect"
import { Effect } from "effect"
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { createRequire, isBuiltin } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join, posix } from "node:path"
import { pathToFileURL } from "node:url"
import { type Base, ConfigError, Git, GitError, resolveBase } from "@atelier/core"
import { TRUST_ENV, trusted, unanchored } from "@atelier/workflow"
import * as workflowsSdk from "@atelier/workflows"
import { isWorkflowValue, validateProjectDefinition, type WorkflowsMap } from "@atelier/workflows"

export const PROJECT_ENTRY = "atelier.ts"

export interface LoadedProjectSource {
  readonly entry: string
  readonly branch: string
  readonly commit: string
  readonly files: readonly string[]
}

export interface LoadedProject {
  readonly source: LoadedProjectSource
  readonly workflows: WorkflowsMap
  /** All own exports of `atelier.ts` (including `workflows` and `default`, when present). */
  readonly exports: Readonly<Record<string, unknown>>
  /** Named exports (excluding `default` and `__esModule`) eligible for top-level eval bindings. */
  readonly namedExports: Readonly<Record<string, unknown>>
  /** Private temp directory holding materialized base modules (for stack cleanup). */
  readonly tempDir: string
  readonly cleanup: () => void
}

export type EvalLoadFailure =
  | {
      readonly kind: "unanchored"
      readonly message: string
      readonly branch: string
      readonly commit: string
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
      readonly slug: string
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

/**
 * Registers `@atelier/workflows` and the genuine full `effect` namespace via
 * `Bun.plugin`, plus the private `atelier-eval` namespace for per-invocation
 * lexical context modules. Enables standalone binaries and out-of-tree projects
 * or caller helpers to import the SDK natively without rewriting source files.
 */
export async function ensureEvalSdkPlugin(): Promise<void> {
  if (sdkPluginRegistered) return
  sdkPluginRegistered = true
  const workflowsExports: Record<string, unknown> = { ...workflowsSdk }
  const effectExports: Record<string, unknown> = { ...effectSdk }
  await Bun.plugin({
    name: EVAL_VIRTUAL_NAMESPACE,
    setup(build) {
      build.module("@atelier/workflows", () => ({ exports: workflowsExports, loader: "object" }))
      build.module("effect", () => ({ exports: effectExports, loader: "object" }))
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

type BlobRead =
  | { readonly kind: "missing" }
  | { readonly kind: "symlink"; readonly path: string }
  | { readonly kind: "non-file"; readonly path: string; readonly mode: string; readonly type: string }
  | { readonly kind: "blob"; readonly path: string; readonly text: string }

function readRegularBlob(git: Git, commit: string, repoPath: string): Effect.Effect<BlobRead, GitError> {
  return Effect.gen(function* () {
    const listing = yield* git.text(["ls-tree", "-z", "--full-tree", commit, "--", repoPath])
    const rows = listing.split("\0").filter(Boolean)
    let found: { mode: string; type: string; oid: string } | undefined
    for (const row of rows) {
      const tab = row.indexOf("\t")
      if (tab === -1) continue
      const path = row.slice(tab + 1)
      if (path !== repoPath) continue
      const [mode = "", type = "", oid = ""] = row.slice(0, tab).split(" ")
      found = { mode, type, oid }
      break
    }
    if (!found) return { kind: "missing" }
    if (found.mode === "120000") return { kind: "symlink", path: repoPath }
    if (found.type !== "blob" || (found.mode !== "100644" && found.mode !== "100755")) {
      return { kind: "non-file", path: repoPath, mode: found.mode, type: found.type }
    }
    const r = yield* git.exec(["cat-file", "blob", found.oid])
    if (r.code !== 0) {
      return yield* Effect.fail(
        new GitError({
          args: ["cat-file", "blob", found.oid],
          message: `${repoPath} at ${commit.slice(0, 12)} cannot be read: ${r.stderr.trim() || `git cat-file exited ${r.code}`}`,
        }),
      )
    }
    return { kind: "blob", path: repoPath, text: new TextDecoder().decode(r.stdout) }
  })
}

const tsTranspiler = new Bun.Transpiler({ loader: "ts" })
const tsxTranspiler = new Bun.Transpiler({ loader: "tsx" })
const jsTranspiler = new Bun.Transpiler({ loader: "js" })
const jsxTranspiler = new Bun.Transpiler({ loader: "jsx" })

function transpilerFor(repoPath: string): Bun.Transpiler | undefined {
  if (repoPath.endsWith(".json")) return undefined
  if (repoPath.endsWith(".tsx")) return tsxTranspiler
  if (repoPath.endsWith(".jsx")) return jsxTranspiler
  if (repoPath.endsWith(".js") || repoPath.endsWith(".mjs") || repoPath.endsWith(".cjs")) return jsTranspiler
  return tsTranspiler
}

function candidateRepoPaths(fromRepoPath: string, specifier: string): string[] {
  if (specifier.includes("\0") || specifier.includes("\\")) {
    throw new Error(`local import ${JSON.stringify(specifier)} from ${fromRepoPath} uses an invalid path`)
  }
  const fromDir = posix.dirname(fromRepoPath)
  const joined = posix.normalize(fromDir === "." ? specifier : posix.join(fromDir, specifier))
  if (joined === "" || joined === "." || joined === ".." || joined.startsWith("../") || posix.isAbsolute(joined)) {
    throw new Error(`local import ${JSON.stringify(specifier)} from ${fromRepoPath} escapes the repository root`)
  }

  const out: string[] = [joined]
  if (joined.endsWith(".js")) {
    out.push(`${joined.slice(0, -3)}.ts`, `${joined.slice(0, -3)}.tsx`)
  } else if (joined.endsWith(".jsx")) {
    out.push(`${joined.slice(0, -4)}.tsx`)
  } else if (joined.endsWith(".mjs")) {
    out.push(`${joined.slice(0, -4)}.mts`)
  } else if (joined.endsWith(".cjs")) {
    out.push(`${joined.slice(0, -4)}.cts`)
  }
  for (const ext of [".ts", ".tsx", ".mts", ".js", ".jsx", ".mjs", ".json"]) {
    out.push(`${joined}${ext}`)
  }
  for (const idx of ["/index.ts", "/index.tsx", "/index.mts", "/index.js", "/index.jsx", "/index.mjs"]) {
    out.push(`${joined}${idx}`)
  }
  return [...new Set(out)]
}

function isAllowedExternalSpecifier(specifier: string): boolean {
  return (
    specifier === "@atelier/workflows" ||
    specifier === "effect" ||
    specifier === "bun" ||
    specifier.startsWith("bun:") ||
    specifier.startsWith("node:") ||
    isBuiltin(specifier)
  )
}

function isAbsoluteImportSpecifier(specifier: string): boolean {
  return specifier.startsWith("/") || specifier.startsWith("file:") || /^[A-Za-z]:[\\/]/.test(specifier)
}

function materializeGraph(
  git: Git,
  commit: string,
  entryPath: string,
  tempDir: string,
): Effect.Effect<readonly string[], GitError | Error> {
  return Effect.gen(function* () {
    const cache = new Map<string, BlobRead>()
    const readCached = (repoPath: string): Effect.Effect<BlobRead, GitError> =>
      Effect.gen(function* () {
        const hit = cache.get(repoPath)
        if (hit) return hit
        const res = yield* readRegularBlob(git, commit, repoPath)
        cache.set(repoPath, res)
        return res
      })

    const visited = new Set<string>()
    const ordered: string[] = []
    const queue: string[] = [entryPath]

    while (queue.length > 0) {
      const current = queue.shift()!
      if (visited.has(current)) continue
      const read = yield* readCached(current)
      if (read.kind === "symlink") {
        return yield* Effect.fail(new Error(`project module ${current} is a symbolic link at ${commit.slice(0, 12)}, which is refused`))
      }
      if (read.kind !== "blob") {
        return yield* Effect.fail(new Error(`project module ${current} does not exist as a regular file at ${commit.slice(0, 12)}`))
      }
      visited.add(current)
      ordered.push(current)

      const scanner = transpilerFor(current)
      let scanned: ReturnType<Bun.Transpiler["scan"]> | undefined
      if (scanner) {
        try {
          scanned = scanner.scan(read.text)
        } catch (e) {
          return yield* Effect.fail(new Error(`syntax error while scanning ${current}: ${e instanceof Error ? e.message : String(e)}`))
        }
      }

      const dest = join(tempDir, current)
      mkdirSync(dirname(dest), { recursive: true })
      writeFileSync(dest, read.text, { mode: 0o600 })

      if (!scanned) continue
      for (const imp of scanned.imports) {
        const spec = imp.path
        if (spec.startsWith("./") || spec.startsWith("../")) {
          let candidates: string[]
          try {
            candidates = candidateRepoPaths(current, spec)
          } catch (e) {
            return yield* Effect.fail(e instanceof Error ? e : new Error(String(e)))
          }
          let resolved: string | undefined
          for (const candidate of candidates) {
            const probe = yield* readCached(candidate)
            if (probe.kind === "symlink") {
              return yield* Effect.fail(
                new Error(`local import ${JSON.stringify(spec)} from ${current} resolves to symbolic link ${candidate} at ${commit.slice(0, 12)}, which is refused`),
              )
            }
            if (probe.kind === "blob") {
              resolved = candidate
              break
            }
          }
          if (!resolved) {
            return yield* Effect.fail(
              new Error(`local import ${JSON.stringify(spec)} from ${current} does not exist at accepted base ${commit.slice(0, 12)}`),
            )
          }
          if (!visited.has(resolved)) queue.push(resolved)
          continue
        }
        if (isAllowedExternalSpecifier(spec)) continue
        if (isAbsoluteImportSpecifier(spec)) {
          return yield* Effect.fail(
            new Error(`project module ${current} imports absolute path ${JSON.stringify(spec)}, which is refused when loading from the accepted base`),
          )
        }
        return yield* Effect.fail(
          new Error(
            `project module ${current} imports unsupported package ${JSON.stringify(spec)}; accepted project modules may import "@atelier/workflows", "effect", Node/Bun built-ins, and relative local project files`,
          ),
        )
      }
    }
    return ordered
  })
}

export function cleanTempPaths(text: string, tempDir: string): string {
  const fileUrlPrefix = `${pathToFileURL(tempDir).href}/`
  const dirPrefix = `${tempDir}/`
  return text.split(fileUrlPrefix).join("").split(dirPrefix).join("")
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (typeof v !== "object" || v === null) return false
  const proto = Object.getPrototypeOf(v)
  return proto === Object.prototype || proto === null
}

function extractProjectExports(mod: Record<string, unknown>): {
  readonly workflows: WorkflowsMap
  readonly exports: Readonly<Record<string, unknown>>
  readonly namedExports: Readonly<Record<string, unknown>>
} {
  const hasNamedWorkflows = Object.hasOwn(mod, "workflows") && mod.workflows !== undefined
  const def = Object.hasOwn(mod, "default") ? mod.default : undefined
  const hasDefaultWorkflows = isPlainObject(def) && Object.hasOwn(def, "workflows") && def.workflows !== undefined

  if (hasNamedWorkflows && hasDefaultWorkflows && mod.workflows !== def.workflows) {
    throw new Error(
      `${PROJECT_ENTRY} exports two different \`workflows\` objects (named export \`workflows\` and \`default.workflows\`); export one`,
    )
  }

  let workflows: unknown
  if (hasNamedWorkflows) {
    workflows = mod.workflows
  } else if (hasDefaultWorkflows) {
    workflows = def.workflows
  } else if (isWorkflowValue(def)) {
    throw new Error(
      `${PROJECT_ENTRY} must export a \`workflows\` map keyed by item type (\`export const workflows = { ... }\` or \`export default { workflows: { ... } }\`); got a single workflow as default export`,
    )
  } else {
    throw new Error(
      `${PROJECT_ENTRY} must export a \`workflows\` map keyed by item type (\`export const workflows = { ... }\` or \`export default { workflows: { ... } }\`)`,
    )
  }

  validateProjectDefinition({ workflows: workflows as WorkflowsMap })

  const allExports: Record<string, unknown> = {}
  const namedExports: Record<string, unknown> = {}
  for (const key of Object.keys(mod)) {
    if (key === "__esModule") continue
    const value = mod[key]
    Object.defineProperty(allExports, key, { value, enumerable: true, configurable: false, writable: false })
    if (key !== "default") {
      Object.defineProperty(namedExports, key, { value, enumerable: true, configurable: false, writable: false })
    }
  }
  if (!Object.hasOwn(allExports, "workflows")) {
    Object.defineProperty(allExports, "workflows", { value: workflows, enumerable: true, configurable: false, writable: false })
  }

  return {
    workflows: workflows as WorkflowsMap,
    exports: Object.freeze(allExports),
    namedExports: Object.freeze(namedExports),
  }
}

/**
 * Loads `atelier.ts` and its transitive local imports strictly from the
 * repository's anchored accepted base commit, gated by the existing clone
 * trust boundary (`atelier.trust` / `ATELIER_TRUST_EXTENSIONS=1`).
 */
export function loadTrustedProject(
  git: Git,
  env: Readonly<Record<string, string | undefined>>,
): Effect.Effect<LoadProjectResult, GitError | ConfigError> {
  return Effect.gen(function* () {
    const base: Base = yield* resolveBase(git)
    const shortCommit = base.tip.slice(0, 12)

    const anchorProblem = unanchored(base)
    if (anchorProblem) {
      return {
        ok: false,
        failure: {
          kind: "unanchored",
          branch: base.branch,
          commit: base.tip,
          message: `base \`${base.branch}\` is not trusted policy: ${anchorProblem}`,
        },
      }
    }

    // Pure Git tree check: never executes any project code.
    const entryProbe = yield* readRegularBlob(git, base.tip, PROJECT_ENTRY)
    if (entryProbe.kind === "missing") {
      return {
        ok: false,
        failure: {
          kind: "missing_project",
          branch: base.branch,
          commit: base.tip,
          message: `\`${PROJECT_ENTRY}\` does not exist at accepted base \`${base.branch}\` (${shortCommit}). Commit \`${PROJECT_ENTRY}\` on \`${base.branch}\` to opt in to \`atelier eval\`.`,
        },
      }
    }
    if (entryProbe.kind === "symlink") {
      return {
        ok: false,
        failure: {
          kind: "load_error",
          branch: base.branch,
          commit: base.tip,
          message: `\`${PROJECT_ENTRY}\` at accepted base \`${base.branch}\` (${shortCommit}) is a symbolic link, which is refused`,
        },
      }
    }
    if (entryProbe.kind !== "blob") {
      return {
        ok: false,
        failure: {
          kind: "load_error",
          branch: base.branch,
          commit: base.tip,
          message: `\`${PROJECT_ENTRY}\` at accepted base \`${base.branch}\` (${shortCommit}) is not a regular file`,
        },
      }
    }

    // Fail closed on trust BEFORE registering plugins, creating temp files, or importing anything.
    const trust = yield* trusted(git, base.config, env)
    if (!trust.trusted) {
      return {
        ok: false,
        failure: {
          kind: "untrusted",
          slug: base.config.slug,
          branch: base.branch,
          commit: base.tip,
          message: `this clone has not trusted \`${base.config.slug}\`'s project code (\`${PROJECT_ENTRY}\` at ${shortCommit}). Review \`${PROJECT_ENTRY}\` on \`${base.branch}\`, then run \`atelier trust\` (or set \`${TRUST_ENV}=1\` in CI).`,
        },
      }
    }

    const tempDir = mkdtempSync(join(tmpdir(), "atelier-eval-"))
    let cleaned = false
    const cleanup = () => {
      if (cleaned) return
      cleaned = true
      rmSync(tempDir, { recursive: true, force: true })
    }

    let files: readonly string[] = []
    const mat = yield* Effect.result(materializeGraph(git, base.tip, PROJECT_ENTRY, tempDir))
    if (mat._tag === "Failure") {
      cleanup()
      if (mat.failure instanceof GitError) return yield* Effect.fail(mat.failure)
      return {
        ok: false,
        failure: {
          kind: "load_error",
          branch: base.branch,
          commit: base.tip,
          message: cleanTempPaths(mat.failure.message, tempDir),
        },
      }
    }
    files = mat.success

    const imported = yield* Effect.tryPromise({
      try: async () => {
        await ensureEvalSdkPlugin()
        const entryUrl = pathToFileURL(join(tempDir, PROJECT_ENTRY)).href
        const mod = (await import(entryUrl)) as Record<string, unknown>
        return extractProjectExports(mod)
      },
      catch: (e) => {
        const raw = e instanceof Error ? e.message : String(e)
        return new Error(cleanTempPaths(raw, tempDir))
      },
    }).pipe(Effect.result)

    if (imported._tag === "Failure") {
      cleanup()
      return {
        ok: false,
        failure: {
          kind: "load_error",
          branch: base.branch,
          commit: base.tip,
          files,
          message: imported.failure.message,
        },
      }
    }

    return {
      ok: true,
      project: {
        source: {
          entry: PROJECT_ENTRY,
          branch: base.branch,
          commit: base.tip,
          files,
        },
        workflows: imported.success.workflows,
        exports: imported.success.exports,
        namedExports: imported.success.namedExports,
        tempDir,
        cleanup,
      },
    }
  })
}
