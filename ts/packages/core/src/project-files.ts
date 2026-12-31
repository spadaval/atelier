// Reads `atelier.ts` and what it imports from one commit, as text, and writes
// them to a private directory to be run from. Neither the checkout's copy nor
// a branch's is ever what runs. Reading runs nothing: imports are found by
// scanning, and one that names anything but a file of the commit, a module
// the binary supplies or a built-in is refused.
import { Effect } from "effect"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { isBuiltin } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join, posix } from "node:path"
import { pathToFileURL } from "node:url"
import { PROJECT_FILE } from "./evaluation.ts"
import { Git, GitError } from "./git.ts"
import { isCode } from "./records.ts"

/** Each module's path in the repository and its text, `atelier.ts` first. */
export type Modules = ReadonlyMap<string, string>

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
    specifier === "atelier" ||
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

/** `atelier.ts` at `commit` and its relative imports, however deep; undefined when the commit has no such file. */
export function readModules(git: Git, commit: string): Effect.Effect<Modules | undefined, GitError | Error> {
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

    const modules = new Map<string, string>()
    const queue: string[] = [PROJECT_FILE]

    while (queue.length > 0) {
      const current = queue.shift()!
      if (modules.has(current)) continue
      const read = yield* readCached(current)
      if (read.kind === "missing" && current === PROJECT_FILE) return undefined
      if (read.kind === "symlink") {
        return yield* Effect.fail(new Error(`project module ${current} is a symbolic link at ${commit.slice(0, 12)}, which is refused`))
      }
      if (read.kind !== "blob") {
        return yield* Effect.fail(new Error(`project module ${current} does not exist as a regular file at ${commit.slice(0, 12)}`))
      }
      modules.set(current, read.text)

      const scanner = transpilerFor(current)
      let scanned: ReturnType<Bun.Transpiler["scan"]> | undefined
      if (scanner) {
        try {
          scanned = scanner.scan(read.text)
        } catch (e) {
          return yield* Effect.fail(new Error(`syntax error while scanning ${current}: ${e instanceof Error ? e.message : String(e)}`))
        }
      }

      if (!scanned) continue
      for (const imp of scanned.imports) {
        const spec = imp.path
        if (spec.startsWith("./") || spec.startsWith("../")) {
          let candidates: string[]
          try {
            candidates = candidateRepoPaths(current, spec)
          } catch (e) {
            return yield* Effect.fail(e as Error)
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
          if (!isCode(resolved)) {
            return yield* Effect.fail(
              new Error(`local import ${JSON.stringify(spec)} from ${current} is ${resolved}: policy modules live outside .atelier/, whose files merge without a code review`),
            )
          }
          if (!modules.has(resolved)) queue.push(resolved)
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
            `project module ${current} imports unsupported package ${JSON.stringify(spec)}; accepted project modules may import "atelier", "@atelier/workflows", "effect", Node/Bun built-ins, and relative local project files`,
          ),
        )
      }
    }
    return modules
  })
}

/** Writes `modules` to a new private directory, which `remove` deletes. */
export function writeModules(modules: Modules): { readonly dir: string; readonly entry: string; readonly remove: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "atelier-project-"))
  const remove = () => rmSync(dir, { recursive: true, force: true })
  try {
    for (const [path, text] of modules) {
      const to = join(dir, path)
      mkdirSync(dirname(to), { recursive: true })
      writeFileSync(to, text, { mode: 0o600 })
    }
  } catch (e) {
    remove()
    throw e
  }
  return { dir, entry: join(dir, PROJECT_FILE), remove }
}

/** `text` with the private directory's paths written as the repository's own. */
export function repositoryPaths(text: string, dir: string): string {
  const fileUrlPrefix = `${pathToFileURL(dir).href}/`
  const dirPrefix = `${dir}/`
  return text.split(fileUrlPrefix).join("").split(dirPrefix).join("")
}
