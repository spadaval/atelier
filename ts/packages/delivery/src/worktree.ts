// The components of a checkout and of its index, which `check` and the
// pre-commit path validate (`atelier-next check` and `check --staged`).
// Ported from crates/atelier-core/src/components/worktree.rs. Neither is
// cached: they change without a commit. Both read through `scan`, so a
// descriptor is judged by the same rules a merge judges it by, and a
// descriptor that cannot be read is a problem named by its path, never
// skipped. Nothing here runs a descriptor's commands.
import { Effect } from "effect"
import { lstatSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { Git, GitError, pathNames } from "@atelier/core"
import { Catalog, type Problem, type Read, byFile, isDescriptor, scan } from "./components.ts"

const NOT_A_FILE = "the descriptor is not a regular file"
const UNNAMED = "the descriptor's path is not UTF-8, so no component can be read from it: rename its directory"

/** The entries of a NUL-separated listing, each as its bytes, so two names are compared before either is decoded for display. */
function rawEntries(bytes: Uint8Array): Uint8Array[] {
  const out: Uint8Array[] = []
  let start = 0
  for (let i = 0; i <= bytes.length; i++) {
    if (i < bytes.length && bytes[i] !== 0) continue
    if (i > start) out.push(bytes.subarray(start, i))
    start = i + 1
  }
  return out
}

/** A lossless key for a path's bytes. */
const key = (name: Uint8Array) => Buffer.from(name).toString("latin1")

/** The paths among `names` that are UTF-8, and a problem for each descriptor among the rest. */
function listed(names: readonly Uint8Array[]): { files: Set<string>; unnamed: Problem[] } {
  const files = new Set<string>()
  const unnamed: Problem[] = []
  for (const raw of names) {
    const [name] = pathNames(raw)
    if (!name) continue
    if (name.utf8) files.add(name.path)
    else if (isDescriptor(name.path)) unnamed.push({ file: name.path, field: "", message: UNNAMED })
  }
  return { files, unnamed }
}

/** `scanned`, with the problems found before it among them. */
function together(scanned: Catalog | Problem[], unnamed: readonly Problem[]): Catalog | Problem[] {
  if (!unnamed.length) return scanned
  return byFile([...unnamed, ...(scanned instanceof Catalog ? [] : scanned)])
}

// Every listing runs where the caller runs, never from the root, so a
// relative `GIT_INDEX_FILE` names the index it named for the caller; the
// `:/` pathspec and `--full-name` list the whole checkout from its root.
const WHOLE = ["--full-name", "--", ":/"]
// The caller's pathspec modes never reach these listings: under GIT_LITERAL_PATHSPECS=1, which
// `git --literal-pathspecs commit` passes to its hooks, `:/` would name a file and list nothing.
const PATHSPECS = { GIT_LITERAL_PATHSPECS: "0", GIT_GLOB_PATHSPECS: "0", GIT_NOGLOB_PATHSPECS: "0", GIT_ICASE_PATHSPECS: "0" }

/** The root of the checkout `git` runs in, where `ls-files --full-name` names paths from. */
function toplevel(git: Git): Effect.Effect<string, GitError> {
  return git.text(["rev-parse", "--show-toplevel"]).pipe(Effect.map((t) => t.trim()))
}

/**
 * The components of the checkout `git` runs in, as it stands: its tracked
 * files that are still there and its untracked ones Git does not ignore. A
 * descriptor that is not a regular file there, such as a symbolic link, is
 * a problem, and so is one that cannot be read.
 */
export function catalogInCheckout(git: Git): Effect.Effect<Catalog | Problem[], GitError> {
  return Effect.gen(function* () {
    const root = yield* toplevel(git)
    // Tracked and deleted is subtracted by its bytes, before any name is decoded or escaped.
    const deleted = new Set(rawEntries(yield* git.run(["ls-files", "-z", "--deleted", ...WHOLE], undefined, PATHSPECS)).map(key))
    const present = rawEntries(yield* git.run(["ls-files", "-z", "--cached", "--others", "--exclude-standard", ...WHOLE], undefined, PATHSPECS)).filter((n) => !deleted.has(key(n)))
    const { files, unnamed } = listed(present)
    const read = (path: string): Read => {
      const full = join(root, path)
      try {
        if (!lstatSync(full).isFile()) return { problem: NOT_A_FILE }
        return { bytes: readFileSync(full) }
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code
        if (code === "ENOENT") return { problem: "the file is missing" }
        return { problem: `the descriptor cannot be read: ${code ?? (e as Error).message}` }
      }
    }
    return together(scan(files, read), unnamed)
  })
}

/**
 * The components of the index of the checkout `git` runs in, as staged:
 * the index Git names in `GIT_INDEX_FILE`, as for a hook, else the
 * checkout's. A descriptor staged as anything but a regular file is refused,
 * as in a commit, and so is one left unmerged by a conflict.
 */
export function catalogInIndex(git: Git): Effect.Effect<Catalog | Problem[], GitError> {
  return Effect.gen(function* () {
    const listing = yield* git.run(["ls-files", "-z", "--cached", "--stage", ...WHOLE], undefined, PATHSPECS)
    // Each entry is `<mode> <object> <stage>\t<path>`; an unmerged path has an entry for each stage.
    const entries = new Map<string, { mode: string; oid: string; stage: string }[]>()
    const unnamed: Problem[] = []
    let start = 0
    for (let i = 0; i <= listing.length; i++) {
      if (i < listing.length && listing[i] !== 0) continue
      const row = listing.subarray(start, i)
      start = i + 1
      if (!row.length) continue
      const tab = row.indexOf(9)
      if (tab < 0) return yield* Effect.fail(new GitError({ args: ["ls-files", "--stage"], message: "git ls-files --stage printed an entry with no path" }))
      const [mode = "", oid = "", stage = ""] = new TextDecoder().decode(row.subarray(0, tab)).split(" ")
      const [name] = pathNames(row.subarray(tab + 1))
      if (!name) continue
      if (!name.utf8) {
        if (isDescriptor(name.path) && !unnamed.some((p) => p.file === name.path)) unnamed.push({ file: name.path, field: "", message: UNNAMED })
        continue
      }
      entries.set(name.path, [...(entries.get(name.path) ?? []), { mode, oid, stage }])
    }
    const contents = new Map<string, Read>()
    for (const [path, staged] of entries) {
      if (!isDescriptor(path)) continue
      const [only] = staged
      if (staged.length !== 1 || only!.stage !== "0") contents.set(path, { problem: "the descriptor is unmerged in the index: resolve its conflict and stage it" })
      else if (only!.mode !== "100644" && only!.mode !== "100755") contents.set(path, { problem: NOT_A_FILE })
      else contents.set(path, { bytes: yield* git.run(["cat-file", "blob", only!.oid]) })
    }
    return together(
      scan(new Set(entries.keys()), (p) => contents.get(p)!),
      unnamed,
    )
  })
}
