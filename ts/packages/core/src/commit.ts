// Committing a record change to a branch. The commit is built from the
// branch's tip in a private index, so the caller's checkout is never the
// source of truth, and the branch moves by compare-and-swap: from the tip the
// operation read, or from nothing when it creates the branch. A second
// thread that read the same tip, or claims the same branch, is refused and
// nothing it wrote is lost. Pushing the branch is not done here; the
// delivery layer (atelier-2463) does that with the commit this returns.
import { Data, Effect } from "effect"
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync, mkdirSync, unlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { Git, GitError } from "./git.ts"
import { parseFindings, parseItem, parseMission, parseResponses, parsePlanResponses, parseReview, parseReviewName, RecordProblem } from "./records.ts"

export interface FileChange {
  readonly path: string
  /** The new text, or null to delete the file. */
  readonly text: string | null
  /** The uncommitted text in a checkout this change was built from, such as a written Report: it is taken, not overwritten. */
  readonly drafted?: string
}

/**
 * A ref that names something only one thread may do, such as settling one
 * finding: it moves with the branch in one atomic update, from `expected` (or
 * from nothing), so of two threads that read the same state on different
 * branches, the second is refused as the second claim of a branch is.
 */
export interface Claim {
  readonly ref: string
  readonly expected: string | null
  /** What the refusal says when another thread moved the ref first. */
  readonly taken: string
}

export interface Change {
  readonly branch: string
  /** The tip the change was planned on; null to create the branch at `from`. */
  readonly expected: string | null
  /** Where a new branch starts: the base's tip. */
  readonly from?: string
  readonly files: readonly FileChange[]
  readonly message: string
  readonly claims?: readonly Claim[]
}

export interface Written {
  readonly branch: string
  readonly before: string | null
  readonly commit: string
  /** Worktrees that have the branch out, whose files for the change were brought up to date. */
  readonly synced: readonly string[]
}

/** Why a write was refused; nothing was changed. */
export class WriteRefused extends Data.TaggedError("WriteRefused")<{
  readonly reason: "moved" | "exists" | "dirty" | "invalid" | "claimed" | "unfinished"
  readonly message: string
}> {}

const ZERO = "0".repeat(40)
const RECORD = /^\.atelier\/(items|missions)\/([^/]+)\/(item\.md|mission\.md|reviews\/([^/]+)\.md)$/

/** Refuses a record text the strict reader would not read. */
export function validateRecord(path: string, text: string): void {
  const m = RECORD.exec(path)
  if (!m) return
  try {
    if (m[4] !== undefined) {
      const name = parseReviewName(m[4])
      const review = parseReview(path, text)
      parseFindings(path, name, review.body)
    } else if (m[3] === "item.md") {
      const item = parseItem(path, text)
      if (item.id !== m[2]) throw new Error(`\`${item.id}\` is not its directory's name, ${m[2]}`)
      const bad = parseResponses(item.body).find((r) => !r.ok)
      if (bad && !bad.ok) throw new Error(bad.message)
    } else {
      const mission = parseMission(path, text)
      if (mission.id !== m[2]) throw new Error(`\`${mission.id}\` is not its directory's name, ${m[2]}`)
      const bad = parsePlanResponses(mission.body).find((r) => !r.ok)
      if (bad && !bad.ok) throw new Error(bad.message)
    }
  } catch (e) {
    const message = e instanceof RecordProblem ? e.message : `${path}: ${e instanceof Error ? e.message : String(e)}`
    throw new WriteRefused({ reason: "invalid", message: `the record would not read, so nothing was written: ${message}` })
  }
}

/** Commits `change` and moves its branch, or refuses with nothing changed. */
export function commitChange(git: Git, change: Change): Effect.Effect<Written, GitError | WriteRefused> {
  return Effect.gen(function* () {
    for (const f of change.files) if (f.text !== null) yield* Effect.try({ try: () => validateRecord(f.path, f.text!), catch: (e) => e as WriteRefused })
    const parent = change.expected ?? change.from
    if (!parent) return yield* new WriteRefused({ reason: "invalid", message: "a new branch needs a commit to start from" })
    const ref = `refs/heads/${change.branch}`
    // Refuse early, with the reason, before anything is built.
    const now = yield* git.commit(ref)
    if (change.expected === null && now) return yield* new WriteRefused({ reason: "exists", message: `branch ${change.branch} already exists, at ${now.slice(0, 12)}` })
    if (change.expected !== null && now !== change.expected)
      return yield* new WriteRefused({ reason: "moved", message: `branch ${change.branch} moved from ${change.expected.slice(0, 12)} to ${now ? now.slice(0, 12) : "nothing"} after it was read; read it again and repeat the command` })

    const trees = yield* git.worktrees()
    yield* refuseUnfinished(trees, change.branch)
    const out = trees.filter((t) => t.branch === change.branch)
    for (const t of out) yield* refuseDirty(t.path, parent, change.files)

    const scratch = mkdtempSync(join(tmpdir(), "atelier-index-"))
    const env = { GIT_INDEX_FILE: join(scratch, "index") }
    const commit = yield* Effect.ensuring(
      Effect.gen(function* () {
        yield* git.run(["read-tree", parent], undefined, env)
        for (const f of change.files) {
          if (f.text === null) {
            yield* git.run(["update-index", "--force-remove", "--", f.path], undefined, env)
            continue
          }
          const oid = (yield* git.text(["hash-object", "-w", "--stdin"], f.text)).trim()
          yield* git.run(["update-index", "--add", "--cacheinfo", `100644,${oid},${f.path}`], undefined, env)
        }
        const tree = (yield* git.text(["write-tree"], undefined, env)).trim()
        return (yield* git.text(["commit-tree", tree, "-p", parent, "-F", "-"], change.message.endsWith("\n") ? change.message : change.message + "\n")).trim()
      }),
      Effect.sync(() => rmSync(scratch, { recursive: true, force: true })),
    )
    // The branch and its claims move together or not at all.
    const updates = [{ ref, expected: change.expected }, ...(change.claims ?? [])].map((u) => `update ${u.ref} ${commit} ${u.expected ?? ZERO}\n`).join("")
    const moved = yield* git.exec(["update-ref", "-m", change.message.split("\n")[0]!, "--stdin"], updates)
    if (moved.code !== 0) {
      for (const c of change.claims ?? [])
        if (((yield* git.commit(c.ref)) ?? null) !== c.expected) return yield* new WriteRefused({ reason: "claimed", message: c.taken })
      const at = yield* git.commit(ref)
      return yield* change.expected === null
        ? new WriteRefused({ reason: "exists", message: `branch ${change.branch} was made by another thread first, at ${at?.slice(0, 12) ?? "?"}` })
        : new WriteRefused({ reason: "moved", message: `branch ${change.branch} moved while this command ran; read it again and repeat the command` })
    }
    // A checkout of the branch now has the new commit as HEAD: bring the
    // changed files and their index entries to it, leaving every other file.
    for (const t of out) {
      const wt = new Git(t.path)
      for (const f of change.files) {
        if (f.text === null) {
          yield* wt.run(["rm", "-q", "--cached", "--ignore-unmatch", "--", f.path])
          const full = join(t.path, f.path)
          if (existsSync(full)) unlinkSync(full)
        } else {
          const full = join(t.path, f.path)
          mkdirSync(dirname(full), { recursive: true })
          writeFileSync(full, f.text)
          yield* wt.run(["add", "--", f.path])
        }
      }
    }
    return { branch: change.branch, before: change.expected, commit, synced: out.map((t) => t.path) }
  })
}

/**
 * Refuses when a checkout of the branch has a change of its own to a file
 * the commit writes, in its working tree or staged in its index: the sync
 * would overwrite both. A copy already holding what the commit writes, or
 * the draft the operation was built from (a verdict's review, a submitted
 * Report), is not a conflict, because the commit carries it.
 */
function refuseDirty(path: string, parent: string, files: readonly FileChange[]) {
  return Effect.gen(function* () {
    const wt = new Git(path)
    for (const f of files) {
      const full = join(path, f.path)
      const disk = existsSync(full) ? readFileSync(full, "utf8") : null
      const committed = (yield* wt.show(parent, f.path)) ?? null
      // `git show :<path>` reads the staged copy; a path in conflict has
      // none, and reads as a change of its own.
      const staged = (yield* wt.exec(["ls-files", "--error-unmatch", "--", f.path])).code === 0
        ? ((yield* wt.show("", f.path)) ?? "\0conflict")
        : null
      const carried = (copy: string | null) =>
        copy === committed || copy === f.text || (f.drafted !== undefined && copy === f.drafted)
      if (!carried(disk)) {
        return yield* new WriteRefused({ reason: "dirty", message: `${f.path} in ${path} has changes that are not committed, which this command would overwrite; commit or discard them and repeat the command` })
      }
      if (!carried(staged)) {
        return yield* new WriteRefused({ reason: "dirty", message: `${f.path} in ${path} has a staged change that is not committed, which this command would overwrite; commit or unstage it and repeat the command` })
      }
    }
  })
}

/**
 * Refuses when a checkout has the branch in the middle of a merge, rebase,
 * `git am`, cherry-pick or revert (of one commit or a sequence), or bisect.
 * Moving the branch then would put the record commit under the operation: a
 * merge would be concluded on top of it with a tree that may not hold it, and
 * a rebase or bisect would reset the branch over it when it finished. A rebase and a bisect detach HEAD, so
 * their branch is read from Git's state for them, not from the worktree list.
 */
export function refuseUnfinished(trees: readonly { path: string; branch: string | null }[], branch: string) {
  return Effect.gen(function* () {
    for (const t of trees) {
      if (t.branch !== null && t.branch !== branch) continue
      if (!existsSync(t.path)) continue
      const dir = (yield* new Git(t.path).text(["rev-parse", "--absolute-git-dir"])).trim()
      // Operations nest, as a cherry-pick inside a bisect: the first that
      // holds this branch, the one to end first, is named.
      const state = unfinishedIn(dir, t.branch).find((u) => u.branch === branch)
      if (!state) continue
      return yield* new WriteRefused({
        reason: "unfinished",
        message: `${t.path} has ${branch} in the middle of ${state.what}, so nothing was written; ${state.finish === state.abort ? `end it with \`${state.finish}\`` : `finish it with \`${state.finish}\` or abort it with \`${state.abort}\``}, then repeat the command`,
      })
    }
  })
}

/**
 * Every unfinished operation in the worktree whose Git directory is `dir`,
 * innermost first, each with the branch it holds. All are listed, because
 * one on a detached HEAD, such as a cherry-pick during a bisect, holds no
 * branch and must not hide the one that does.
 */
function unfinishedIn(dir: string, head: string | null): { what: string; branch: string | null; finish: string; abort: string }[] {
  const has = (name: string) => existsSync(join(dir, name))
  const read = (name: string) => (has(name) ? readFileSync(join(dir, name), "utf8").trim() : "")
  const named = (ref: string) => (ref.startsWith("refs/heads/") ? ref.slice("refs/heads/".length) : null)
  const found: { what: string; branch: string | null; finish: string; abort: string }[] = []
  for (const d of ["rebase-merge", "rebase-apply"]) {
    if (!has(d)) continue
    if (has(`${d}/applying`)) found.push({ what: "a `git am`", branch: head, finish: "git am --continue", abort: "git am --abort" })
    else found.push({ what: "a rebase", branch: named(read(`${d}/head-name`)), finish: "git rebase --continue", abort: "git rebase --abort" })
  }
  if (has("MERGE_HEAD")) found.push({ what: "a merge", branch: head, finish: "git commit", abort: "git merge --abort" })
  if (has("CHERRY_PICK_HEAD")) found.push({ what: "a cherry-pick", branch: head, finish: "git cherry-pick --continue", abort: "git cherry-pick --abort" })
  if (has("REVERT_HEAD")) found.push({ what: "a revert", branch: head, finish: "git revert --continue", abort: "git revert --abort" })
  // A cherry-pick or revert of several commits, or one with --no-commit,
  // may be held only in the sequencer's to-do list.
  if (has("sequencer/todo")) {
    const first = read("sequencer/todo").split("\n").find((l) => l.trim() && !l.startsWith("#")) ?? ""
    found.push(
      /^(revert|r)\s/.test(first)
        ? { what: "a revert", branch: head, finish: "git revert --continue", abort: "git revert --abort" }
        : { what: "a cherry-pick", branch: head, finish: "git cherry-pick --continue", abort: "git cherry-pick --abort" },
    )
  }
  if (has("BISECT_START")) {
    const start = read("BISECT_START")
    found.push({ what: "a bisect", branch: named(start) ?? (start || null), finish: "git bisect reset", abort: "git bisect reset" })
  }
  return found
}
