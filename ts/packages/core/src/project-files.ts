// Reads `atelier.ts` and what it imports from one tree, or from the checkout,
// as text, and writes them to a private directory to be run from. Reading runs
// nothing: imports are found by scanning, and one that names anything but a
// file of that tree, a module the binary supplies or a built-in is refused.
import { Effect } from "effect"
import { createHash } from "node:crypto"
import { type Stats, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { isBuiltin } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join, posix } from "node:path"
import { pathToFileURL } from "node:url"
import { PROJECT_FILE } from "./evaluation.ts"
import { Git, GitError, pathNames } from "./git.ts"
import { isCode } from "./records.ts"

/** Each module's path in the repository and its text, `atelier.ts` first. */
export type Modules = ReadonlyMap<string, string>

/** What identifies `modules`: each path and its text. */
export const digestOf = (modules: Modules): string => createHash("sha256").update(JSON.stringify([...modules])).digest("hex")

export type BlobRead =
  | { readonly kind: "missing" }
  | { readonly kind: "symlink"; readonly path: string }
  | { readonly kind: "non-file"; readonly path: string; readonly mode: string; readonly type: string }
  | { readonly kind: "blob"; readonly path: string; readonly text: string }

/** Where a project is read from: one tree, or the checkout as it stands. Paths are from the repository's root. */
export interface SourceFiles {
  /** What a refusal calls it, after "atelier.ts": `at 1234abcd`, `in the index`. */
  readonly where: string
  readonly read: (path: string) => Effect.Effect<BlobRead, GitError | Error>
  /** Which of `paths` it holds, and as what. A symbolic link counts as a file; a submodule as neither. */
  readonly kinds: (paths: readonly string[]) => Effect.Effect<ReadonlyMap<string, "file" | "directory">, GitError>
}

/** The files of `treeish`, a commit or a tree. */
export function treeFiles(git: Git, treeish: string, where = `at ${treeish.slice(0, 12)}`): SourceFiles {
  // -t lists a directory asked for even where another path asked for lies in it. The pathspecs are literal, so a name that starts with a colon is a name.
  const list = (paths: readonly string[]) =>
    git.text(["--literal-pathspecs", "ls-tree", "-t", "-z", "--full-tree", treeish, "--", ...paths]).pipe(
      Effect.map((out) =>
        out.split("\0").filter(Boolean).map((row) => {
          const tab = row.indexOf("\t")
          const [mode = "", type = "", oid = ""] = row.slice(0, tab).split(" ")
          return { mode, type, oid, path: row.slice(tab + 1) }
        }),
      ),
    )
  return {
    where,
    read: (path) =>
      Effect.gen(function* () {
        const found = (yield* list([path])).find((e) => e.path === path)
        if (!found) return { kind: "missing" }
        if (found.mode === "120000") return { kind: "symlink", path }
        if (found.type !== "blob") return { kind: "non-file", path, mode: found.mode, type: found.type }
        const args = ["cat-file", "blob", found.oid]
        const r = yield* git.exec(args)
        if (r.code !== 0) return yield* Effect.fail(new GitError({ args, message: `${path} ${where} cannot be read: ${r.stderr.trim() || `git cat-file exited ${r.code}`}` }))
        return { kind: "blob", path, text: new TextDecoder().decode(r.stdout) }
      }),
    kinds: (paths) =>
      Effect.gen(function* () {
        const held = new Map<string, "file" | "directory">()
        if (!paths.length) return held
        const asked = new Set(paths)
        for (const e of yield* list([...asked])) if (asked.has(e.path) && e.type !== "commit") held.set(e.path, e.type === "tree" ? "directory" : "file")
        return held
      }),
  }
}

/**
 * The files of the index `git` reads, as a commit of it would hold them: the
 * one Git names in `GIT_INDEX_FILE`, as for a hook, else the checkout's.
 * Undefined while a conflict leaves paths unmerged, which no commit can hold.
 */
export function indexFiles(git: Git): Effect.Effect<SourceFiles | undefined, GitError> {
  return Effect.gen(function* () {
    const args = ["write-tree"]
    const tree = yield* git.exec(args)
    if (tree.code === 0) return treeFiles(git, new TextDecoder().decode(tree.stdout).trim(), "in the index")
    if ((yield* git.run(["ls-files", "-z", "--unmerged"])).length) return undefined
    return yield* Effect.fail(new GitError({ args, message: tree.stderr.trim() || `git write-tree exited ${tree.code}` }))
  })
}

// The caller's pathspec modes never reach this listing: under GIT_LITERAL_PATHSPECS=1, which
// `git --literal-pathspecs commit` passes to its hooks, `:/` would name a file and list nothing.
const PATHSPECS = { GIT_LITERAL_PATHSPECS: "0", GIT_GLOB_PATHSPECS: "0", GIT_NOGLOB_PATHSPECS: "0", GIT_ICASE_PATHSPECS: "0" }

/** The root of the checkout `git` runs in, and the paths Git knows there: tracked, whether or not the file is still there, and, unless `tracked`, untracked but not ignored. */
export function checkoutPaths(git: Git, tracked = false): Effect.Effect<{ readonly root: string; readonly paths: ReadonlySet<string> }, GitError> {
  return Effect.gen(function* () {
    const root = (yield* git.text(["rev-parse", "--show-toplevel"])).trimEnd()
    const listing = yield* git.run(["ls-files", "-z", "--cached", ...(tracked ? [] : ["--others", "--exclude-standard"]), "--full-name", "--", ":/"], undefined, PATHSPECS)
    return { root, paths: new Set(pathNames(listing).filter((n) => n.utf8).map((n) => n.path)) }
  })
}

/** What is at `path` on disk, a symbolic link as itself; undefined where nothing is, below a file included, for which `lstat` throws whatever it is told. */
export function entryAt(path: string): Stats | undefined {
  try {
    return lstatSync(path, { throwIfNoEntry: false })
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOTDIR") return undefined
    throw e
  }
}

/** The checkout `git` runs in, as it stands: its tracked files that are still there, and its untracked ones Git does not ignore, unless `tracked`. */
export function checkoutFiles(git: Git, tracked = false): Effect.Effect<SourceFiles, GitError> {
  return Effect.gen(function* () {
    const { root, paths: listed } = yield* checkoutPaths(git, tracked)
    const stat = (path: string) => entryAt(join(root, path))
    // A submodule whose directory is gone is still one: only the index says so.
    const gone = (path: string): Effect.Effect<BlobRead, GitError> =>
      git.text(["ls-files", "--stage", "-z", "--", `:(top,literal)${path}`], undefined, PATHSPECS).pipe(Effect.map((row) => (row.startsWith("160000 ") ? { kind: "non-file", path, mode: "160000", type: "commit" } : { kind: "missing" })))
    return {
      where: tracked ? "among the checkout's tracked files" : "in the checkout",
      read: (path) =>
        Effect.try({
          try: (): BlobRead => {
            const s = listed.has(path) ? stat(path) : undefined
            if (!s) return { kind: "missing" }
            if (s.isSymbolicLink()) return { kind: "symlink", path }
            if (!s.isFile()) return { kind: "non-file", path, mode: s.mode.toString(8), type: "other" }
            return { kind: "blob", path, text: new TextDecoder().decode(readFileSync(join(root, path))) }
          },
          catch: (e) => new Error(`${path} cannot be read: ${(e as NodeJS.ErrnoException).code ?? (e as Error).message}`),
        }).pipe(Effect.flatMap((found): Effect.Effect<BlobRead, GitError> => (found.kind === "missing" && listed.has(path) ? gone(path) : Effect.succeed(found)))),
      kinds: (paths) =>
        Effect.sync(() => {
          const held = new Map<string, "file" | "directory">()
          for (const path of paths) {
            if (listed.has(path)) {
              const s = stat(path)
              if (s?.isFile() || s?.isSymbolicLink()) held.set(path, "file")
            } else if ([...listed].some((p) => p.startsWith(`${path}/`) && existsSync(join(root, p)))) held.set(path, "directory")
          }
          return held
        }),
    }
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

/** `atelier.ts` among `files` and its relative imports, however deep; undefined when there is no such file. */
export function readModules(files: SourceFiles): Effect.Effect<Modules | undefined, GitError | Error> {
  return Effect.gen(function* () {
    const cache = new Map<string, BlobRead>()
    const readCached = (repoPath: string): Effect.Effect<BlobRead, GitError | Error> =>
      Effect.gen(function* () {
        const hit = cache.get(repoPath)
        if (hit) return hit
        const res = yield* files.read(repoPath)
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
        return yield* Effect.fail(new Error(`project module ${current} is a symbolic link ${files.where}, which is refused`))
      }
      if (read.kind !== "blob") {
        return yield* Effect.fail(new Error(`project module ${current} does not exist as a regular file ${files.where}`))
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
                new Error(`local import ${JSON.stringify(spec)} from ${current} resolves to symbolic link ${candidate} ${files.where}, which is refused`),
              )
            }
            if (probe.kind === "blob") {
              resolved = candidate
              break
            }
          }
          if (!resolved) {
            return yield* Effect.fail(
              new Error(`local import ${JSON.stringify(spec)} from ${current} does not exist ${files.where}`),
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
            new Error(`project module ${current} imports absolute path ${JSON.stringify(spec)}, which is refused`),
          )
        }
        return yield* Effect.fail(
          new Error(
            `project module ${current} imports unsupported package ${JSON.stringify(spec)}; project modules may import "atelier", "@atelier/workflows", "effect", Node/Bun built-ins, and relative local project files`,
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
