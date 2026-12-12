// How each done item ended, where the base's history establishes it: its own
// merge, an explicit close, or carried to the base on another branch. Where
// history does not establish it, the ending is unknown. A done item records
// the result of its work; it does not say the work was accepted or still
// fits (architecture.md, "Choices, not laws").
import { Effect } from "effect"
import type { ItemDir } from "./findings.ts"
import { Git, GitError } from "./git.ts"
import type { Config } from "./records.ts"
import { type Located, named, recordBranch } from "./repository.ts"
import { parse as parseYaml } from "yaml"

export type Ending =
  /** Its own branch merged into the base, as the merge commit names it. */
  | { readonly how: "merged"; readonly commit: string; readonly branch: string }
  /** Closed while open: the base's record went from not started to `done` with no branch of its own. */
  | { readonly how: "closed"; readonly commit: string }
  /** Another named branch's merge brought it to the base. */
  | { readonly how: "carried"; readonly commit: string; readonly branch: string }
  | { readonly how: "unknown" }

export const UNKNOWN_ENDING: Ending = { how: "unknown" }

const STARTED = ["building", "in_review", "changes_requested", "approved"]
/** A stored status the base reads as done: `done`, or a started one that reached it through a merge. */
const readsDone = (s: string | undefined) => s === "done" || (s !== undefined && STARTED.includes(s))

/**
 * The `status` an item's front matter stores, read as YAML, so a comment or
 * quoting the record format allows does not change it. Only `status` is read,
 * so a record from before today's schema still says it.
 */
export function storedStatus(text: string): string | undefined {
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1]
  if (front === undefined) return undefined
  try {
    const status = (parseYaml(front) as { status?: unknown } | null)?.status
    return typeof status === "string" ? status : undefined
  } catch {
    return undefined
  }
}

/** The branch a merge commit's subject names: `Merge <branch>[: <title>]`, or the forge's `Merge pull request #N from <owner>/<branch>`. */
export function mergedBranch(subject: string): string | undefined {
  const pr = /^Merge pull request #\d+ from [^/\s]+\/(\S+)$/.exec(subject)
  if (pr) return pr[1]
  const plain = /^Merge (?:branch )?'?([^\s':]+)'?(?:: .*)?$/.exec(subject)
  return plain?.[1]
}

/**
 * The branch a merge commit says it merged: its `Atelier-Merge` trailer, else
 * the branch its subject names (`mergedBranch`). An item's
 * merge names the item's ID in both (`Atelier-Merge: <id>`, `Merge <id>:
 * <title>`), not its branch, so a name that is not itself an Atelier branch
 * but is an item's ID once the configured prefix is added is that item's
 * branch. A branch name (a backlog branch's, or a record branch's with its
 * prefix) is kept as it is.
 */
export function mergeBranchOf(config: Config, trailer: string, subject: string): string | undefined {
  const said = trailer.split("\x1f").map((x) => x.trim()).find(Boolean) ?? mergedBranch(subject)
  if (said === undefined || named(config, said)) return said
  const prefixed = recordBranch(config, said)
  return named(config, prefixed)?.kind === "record" ? prefixed : said
}

interface Change {
  readonly commit: string
  readonly parents: number
  readonly branch: string | undefined
  readonly old: string | undefined
  readonly new: string | undefined
}

const ZERO = /^0+$/

/**
 * How each item done on the base ended, from the base's first-parent history:
 * the newest change to its record that made it read as done. That change is
 * its own merge when it is a merge of the branch named for it; carried when it
 * is a merge of another named branch that brought a started record; closed
 * when the record went from not started to a stored `done` without its own
 * merge; and unknown otherwise, as for a record committed straight to the
 * base as started, a merge that names no branch, or history this clone lacks.
 */
export function endings(git: Git, config: Config, baseTip: string, items: readonly Located<ItemDir>[]): Effect.Effect<Map<string, Ending>, GitError> {
  return Effect.gen(function* () {
    const out = new Map<string, Ending>()
    const done = new Set(items.filter((l) => l.base?.item.status === "done").map((l) => l.id))
    if (!done.size) return out
    const log = yield* git.text([
      "log",
      "--first-parent",
      "--diff-merges=first-parent",
      "--no-renames",
      "--no-abbrev",
      "--raw",
      "-z",
      "--format=%x01%H%x02%P%x02%(trailers:key=Atelier-Merge,valueonly,separator=%x1f)%x02%s",
      baseTip,
      "--",
      ".atelier/items",
    ])
    // Each item's record changes, newest first.
    const changes = new Map<string, Change[]>()
    for (const chunk of log.split("\x01")) {
      if (!chunk) continue
      const end = chunk.indexOf("\0")
      const [commit = "", parents = "", trailer = "", subject = ""] = (end === -1 ? chunk : chunk.slice(0, end)).split("\x02")
      const parentCount = parents.split(" ").filter(Boolean).length
      const branch = parentCount > 1 ? mergeBranchOf(config, trailer, subject) : undefined
      const fields = end === -1 ? [] : chunk.slice(end + 1).split("\0")
      for (let k = 0; k + 1 < fields.length; k += 2) {
        const meta = fields[k]!.trim()
        const path = fields[k + 1]!
        const m = /^\.atelier\/items\/([^/]+)\/item\.md$/.exec(path)
        if (!m || !done.has(m[1]!)) continue
        const [, , oldOid, newOid] = meta.replace(/^:/, "").split(" ")
        const list = changes.get(m[1]!) ?? []
        list.push({ commit, parents: parentCount, branch, old: oldOid && !ZERO.test(oldOid) ? oldOid : undefined, new: newOid && !ZERO.test(newOid) ? newOid : undefined })
        changes.set(m[1]!, list)
      }
    }
    // The stored status of every blob the history names, read in one batch.
    const oids = [...new Set([...changes.values()].flat().flatMap((c) => [c.old, c.new]).filter((x): x is string => x !== undefined))]
    const statuses = new Map<string, string | undefined>()
    if (oids.length) {
      const data = yield* git.run(["cat-file", "--batch"], oids.map((o) => o + "\n").join(""))
      const decoder = new TextDecoder()
      let offset = 0
      for (const oid of oids) {
        const nl = data.indexOf(10, offset)
        const [id, kind, size] = decoder.decode(data.subarray(offset, nl)).split(" ")
        if (id !== oid || kind === "missing" || size === undefined) {
          offset = nl + 1
          continue
        }
        const start = nl + 1
        const stop = start + Number(size)
        if (kind === "blob") statuses.set(oid, storedStatus(decoder.decode(data.subarray(start, stop))))
        offset = stop + 1
      }
    }
    for (const id of done) {
      const own = recordBranch(config, id)
      let ending: Ending = UNKNOWN_ENDING
      for (const c of changes.get(id) ?? []) {
        const before = c.old ? statuses.get(c.old) : undefined
        const after = c.new ? statuses.get(c.new) : undefined
        if (!readsDone(after)) break
        if (readsDone(before)) continue
        // The change that made it read as done.
        if (c.parents > 1 && c.branch === own) ending = { how: "merged", commit: c.commit, branch: own }
        else if (after === "done" && before !== undefined) ending = { how: "closed", commit: c.commit }
        else if (c.parents > 1 && c.branch !== undefined && after !== "done") ending = { how: "carried", commit: c.commit, branch: c.branch }
        break
      }
      out.set(id, ending)
    }
    return out
  })
}
