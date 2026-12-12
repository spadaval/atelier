// `publish`: lands backlog records in one command, through the same merge
// as every other branch (`merge`, with the forge where there is one). Ported
// from crates/atelier-cli/src/publish.rs.
//
// Two forms:
// - A record command (`lead`, `set`, `drop`, `close`) makes a backlog branch
//   `backlog/publish-<command>-<nonce>` at the base, in a private checkout
//   under the Git directory every worktree shares, writes the record change
//   there with core's operation, and merges the branch.
// - Bare `publish` commits the record files a backlog branch's checkout
//   holds, trimmed, and merges the branch.
//
// A private checkout carries an ownership record, `atelier-publish.json` in
// its own Git administration directory, naming only the branch it was made
// for, and a lock, `atelier-publish.lock` beside it, which a publish holds
// while it acts. Nothing records what a run intended or how far it got: a
// resume (`publish --resume <branch>`) reads Git and the forge again and
// acts on what is there. A branch with nothing beyond the base was never
// written (the command must be run again) or has landed; a branch with its
// record commit is merged, after taking in the base when it is behind; a
// checkout detached at a commit the base holds was cleaned up by its merge.
// One function, `finalRead`, makes the last read of a private checkout before
// anything removes it.
import { Effect } from "effect"
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmdirSync, writeFileSync } from "node:fs"
import { closeSync } from "node:fs"
import { join } from "node:path"
import {
  type Condition,
  type Done,
  type Fields,
  Git,
  GitError,
  Refused,
  WriteRefused,
  checklistSection,
  close,
  drop,
  lead,
  named,
  normalizeMarkdown,
  openSession,
  parseItem,
  refusal,
  set,
  written,
} from "@atelier/core"
import { commonDir } from "./checks.ts"
import { fetchBranch, NotYet } from "./forge.ts"
import { type Merged, type MergeError, type MergeOptions, merge } from "./merge.ts"
import { Locked, tryLock } from "./lock.ts"

/** A record command `publish` runs on a branch of its own. */
export type PublishCommand =
  | { readonly kind: "lead"; readonly id: string }
  | { readonly kind: "set"; readonly id: string; readonly fields: Fields }
  | { readonly kind: "drop"; readonly id: string; readonly reason: string }
  | { readonly kind: "close"; readonly id: string; readonly result?: string }

export interface PublishOptions extends Omit<MergeOptions, "branch"> {
  /** The record command to publish; absent for bare publish of a backlog branch. */
  readonly command?: PublishCommand
  /** The backlog branch to publish or resume; the checkout's when absent. */
  readonly resume?: string
  /** For tests: run after the record commit, before the merge, as a kill there would leave it. */
  readonly afterWrite?: () => void | Promise<void>
}

/** What a publish did. */
export interface Published {
  readonly action: "publish"
  readonly branch: string
  /** The record command's account, when this run wrote one. */
  readonly written: Done | null
  /** The merge, when this run merged (or found the branch landed). */
  readonly merged: Merged | null
  /** What happened to the private checkout, and anything else cleaned up. */
  readonly cleanup: readonly string[]
  readonly said: string
}

/** A publish that stopped with a branch to resume: the cause, and the command that resumes it. */
export class Unfinished extends Error {
  readonly _tag = "Unfinished"
  constructor(
    readonly stopped: Refused | NotYet | Locked | WriteRefused | GitError,
    readonly branch: string,
    readonly checkout: string | null,
  ) {
    super(`${stopped.message}${checkout ? `\nPrivate publish checkout: ${checkout}` : ""}\nResume with \`atelier-next publish --resume ${branch}\`.`)
  }
}

export type PublishError = MergeError | WriteRefused | Unfinished

export const OWNERSHIP_FILE = "atelier-publish.json"
export const PUBLISH_LOCK = "atelier-publish.lock"
const SCHEMA = "atelier.publish"
const action = "publish"
const no = (...conditions: Condition[]) => Effect.fail(new Refused(action, conditions))

/** The slug prefix of a branch only publish makes. */
const PRIVATE = "publish-"

/** Where publish keeps the private checkout of `branch`, or null when `branch` is not one of its own. */
export function privatePath(common: string, prefix: string, branch: string): string | null {
  const head = `${prefix}backlog/`
  if (!branch.startsWith(head)) return null
  const slug = branch.slice(head.length)
  if (!slug.startsWith(PRIVATE) || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return null
  return join(common, `atelier-${slug}`)
}

/** The Git administration directory of the checkout at `path`. */
function adminOf(path: string) {
  return new Git(path).text(["rev-parse", "--absolute-git-dir"]).pipe(Effect.map((s) => s.trim()))
}

/** Takes the publish lock of the checkout whose administration directory is `admin`, or fails while another publish holds it. */
function lockAdmin(admin: string): Effect.Effect<number, Locked> {
  const fd = tryLock(join(admin, PUBLISH_LOCK))
  return fd === undefined ? Effect.fail(new Locked(`another publish holds ${join(admin, PUBLISH_LOCK)}; run it again once that ends`)) : Effect.succeed(fd)
}

/** The branch the ownership record in `admin` names, or why it names none. */
function owner(admin: string): { branch: string } | { problem: string } {
  let text: string
  try {
    text = readFileSync(join(admin, OWNERSHIP_FILE), "utf8")
  } catch {
    return { problem: "it has no publish ownership record" }
  }
  try {
    const v = JSON.parse(text) as { schema?: unknown; branch?: unknown }
    if (v.schema !== SCHEMA || typeof v.branch !== "string") return { problem: "its publish ownership record does not read" }
    return { branch: v.branch }
  } catch {
    return { problem: "its publish ownership record does not read" }
  }
}

/**
 * Whether the private checkout at `path`, registered in the repository of
 * `git`, belongs to publish for `branch`: Git lists it as a worktree of this
 * repository at that path, its ownership record names `branch`, and it is
 * where publish would put `branch`. The ownership is read in the checkout's
 * own administration directory, never from its name.
 */
export function ownedCheckout(git: Git, path: string, branch: string): Effect.Effect<{ owned: true; admin: string } | { owned: false; why: string }, GitError> {
  return Effect.gen(function* () {
    const common = yield* commonDir(git)
    const listed = (yield* git.worktrees()).find((w) => w.path === path)
    if (!listed) return { owned: false as const, why: `${path} is not a checkout of this repository` }
    const admin = yield* adminOf(path)
    const theirCommon = yield* commonDir(new Git(path))
    if (theirCommon !== common) return { owned: false as const, why: `${path} belongs to another repository` }
    const o = owner(admin)
    if ("problem" in o) return { owned: false as const, why: `${path} is not publish's: ${o.problem}` }
    if (o.branch !== branch) return { owned: false as const, why: `${path} belongs to publish of ${o.branch}, not ${branch}` }
    return { owned: true as const, admin }
  })
}

/** Uncommitted changes in the checkout at `path`, tracked or not, ignored files aside. */
function changes(path: string) {
  return new Git(path).text(["status", "--porcelain=v1", "-z", "--untracked-files=all"]).pipe(Effect.map((out) => out.split("\0").filter(Boolean)))
}

/** Whether a merge commit on `base`'s history since `head` has `head` as a later parent: the branch landed. */
function landedAt(git: Git, head: string, baseTip: string) {
  return git.text(["rev-list", "--merges", "--parents", `${head}..${baseTip}`]).pipe(Effect.map((out) => out.split("\n").some((l) => l.split(" ").slice(2).includes(head))))
}

/** Git's markers of an operation in progress, in a checkout's administration directory. */
const OPERATIONS = ["MERGE_HEAD", "REBASE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "BISECT_LOG", "rebase-merge", "rebase-apply", "sequencer"]

/** The first operation in progress in the checkout whose administration directory is `admin`, if any. */
const operationIn = (admin: string) => OPERATIONS.find((m) => existsSync(join(admin, m)))

/**
 * Why publish may not write in the checkout at `path` on `branch`: it must
 * have `branch` itself out, and no merge, rebase, cherry-pick, revert or
 * bisect in progress, whose ending would otherwise be publish's. Read before
 * every commit or merge publish makes in a checkout.
 */
function unwritable(path: string, branch: string) {
  return Effect.gen(function* () {
    const g = new Git(path)
    const head = yield* g.exec(["symbolic-ref", "-q", "HEAD"])
    const out = head.code === 0 ? new TextDecoder().decode(head.stdout).trim() : ""
    if (out !== `refs/heads/${branch}`)
      return [refusal("moved", "implementer", `${path} has ${out ? out.slice("refs/heads/".length) : "a detached HEAD"} out, not ${branch}, so publish wrote nothing there: switch it back to ${branch}, then publish again`)]
    const op = operationIn(yield* adminOf(path))
    if (op) return [refusal("unfinished", "implementer", `${path} is in the middle of a Git operation (${op}), so publish wrote nothing there: finish it or abort it yourself, then publish again`)]
    return [] as Condition[]
  })
}

/** Each of `paths` in the checkout at `path` that exists and is not a regular file, such as a symbolic link, which publish never reads or writes through. */
function irregular(path: string, paths: readonly string[]): Condition[] {
  const out: Condition[] = []
  for (const p of paths) {
    let st
    try {
      st = lstatSync(join(path, p))
    } catch {
      continue
    }
    if (!st.isFile()) out.push(refusal("invalid records", "planner", `${p} is not a regular file (${st.isSymbolicLink() ? "a symbolic link" : "not a file"}): a record is a plain file, so publish wrote nothing`))
  }
  return out
}

type Final = { keep: string } | { remove: { path: string; branch: string | null; head: string } }

/**
 * The last read of the private checkout of `branch` at `path` before it is
 * removed, made while holding its publish lock: the reason to keep it, or
 * the whole removal instruction. It is removed only when it is publish's
 * own, holds no change at all, is not in the middle of a Git operation, and
 * is either on `branch` with nothing beyond the base (`empty`), or detached,
 * or on `branch`, at a commit the base holds through a merge (`landed`). A
 * branch it is on is deleted only at that head.
 */
export function finalRead(git: Git, path: string, branch: string, baseTip: string): Effect.Effect<Final & { landed?: boolean }, GitError> {
  return Effect.gen(function* () {
    const own = yield* ownedCheckout(git, path, branch)
    if (!own.owned) return { keep: own.why }
    const w = (yield* git.worktrees()).find((x) => x.path === path)
    if (!w || !w.head) return { keep: `${path} has no commit out` }
    const dirt = yield* changes(path)
    if (dirt.length) return { keep: `${path} holds uncommitted ${dirt.map((r) => r.slice(3)).join(", ")}` }
    const op = operationIn(own.admin)
    if (op) return { keep: `${path} is in the middle of a Git operation (${op})` }
    if (w.branch !== null && w.branch !== branch) return { keep: `${path} has ${w.branch} out, not ${branch}` }
    if (!(yield* git.isAncestor(w.head, baseTip))) return { keep: `${path} holds ${w.head.slice(0, 12)}, which the base does not` }
    const landed = w.head !== baseTip && (yield* landedAt(git, w.head, baseTip))
    if (w.branch === branch) {
      const tip = yield* git.ref(`refs/heads/${branch}`)
      if (tip !== w.head) return { keep: `${branch} is at ${tip?.slice(0, 12) ?? "nothing"}, not ${path}'s ${w.head.slice(0, 12)}` }
    }
    return { remove: { path, branch: w.branch, head: w.head }, landed }
  })
}

/** Carries out `finalRead`'s instruction: the checkout, then its branch at the head read. */
function remove(git: Git, r: { path: string; branch: string | null; head: string }) {
  return Effect.gen(function* () {
    yield* git.run(["worktree", "remove", "--", r.path])
    if (r.branch) yield* git.run(["update-ref", "-d", `refs/heads/${r.branch}`, r.head])
    return `Removed the private checkout ${r.path}${r.branch ? ` and ${r.branch}` : ""}.`
  })
}

/** Runs the record command in the session of the checkout at `path`, writing on `branch`. */
function apply(path: string, caller: string, skip: string | undefined, branch: string, c: PublishCommand) {
  return Effect.gen(function* () {
    const s = yield* openSession(path, caller, { skip })
    switch (c.kind) {
      case "lead":
        return yield* lead(s, c.id, branch)
      case "set":
        return yield* set(s, c.id, c.fields, branch)
      case "drop":
        return yield* drop(s, c.id, c.reason, branch)
      case "close":
        return yield* close(s, c.id, c.result, branch)
    }
  })
}

/** Fetches the forge's base where there is a forge; the base's tip as this clone now reads it. */
function freshBase(dir: string, caller: string, skip: string | undefined) {
  return Effect.gen(function* () {
    const first = yield* openSession(dir, caller, { skip })
    const config = first.view.config
    if (config.forgeRemote !== null && first.view.base?.anchored) {
      const failed = yield* fetchBranch(first.git, config.forgeRemote, config.baseBranch)
      if (failed) return yield* no(refusal("forge", "implementer", `${config.baseBranch} could not be fetched from ${config.forgeRemote} (${failed}): nothing was published; run it again`))
    }
    return yield* openSession(dir, caller, { skip })
  })
}

/** Publishes a record command, or a backlog branch's records, as `caller` from the checkout at `dir`. */
export function publish(dir: string, caller: string, options: PublishOptions = {}): Effect.Effect<Published, PublishError | unknown> {
  return options.command ? oneShot(dir, caller, options.command, options) : batch(dir, caller, options)
}

function oneShot(dir: string, caller: string, c: PublishCommand, options: PublishOptions) {
  return Effect.gen(function* () {
    if (options.resume) return yield* no(refusal("invalid input", "implementer", "a record command makes its own branch: give the command, or --resume <branch>, not both"))
    const s = yield* freshBase(dir, caller, options.skip)
    const config = s.view.config
    if (c.kind === "close" && s.work.mission(c.id) && !s.work.item(c.id))
      return yield* no(refusal("invalid input", "lead", `a mission closes with its ## Result: write it on a backlog branch, run \`atelier-next close ${c.id} --branch <that branch>\` there, then \`atelier-next publish\` from its checkout`))
    if (!s.view.base?.anchored)
      return yield* no(refusal("branch", "human", `nothing outside the branches names ${config.baseBranch} as the base, so its policy cannot be trusted: set it with git config atelier.base ${config.baseBranch}`))
    // The branch starts where the forge's merge will judge it, so a clone ahead of the forge is refused before anything is made.
    if (config.forgeRemote !== null) {
      const theirs = yield* s.git.ref(`refs/remotes/${config.forgeRemote}/${config.baseBranch}`)
      if (theirs !== s.view.baseTip)
        return yield* no(refusal("moved", "implementer", `this clone's ${config.baseBranch} is at ${s.view.baseTip.slice(0, 12)}, which ${config.forgeRemote}/${config.baseBranch} (${theirs?.slice(0, 12) ?? "missing"}) does not hold: bring it back to the forge's, and publish again`))
    }
    const common = yield* commonDir(s.git)
    let branch = ""
    let path = ""
    for (let n = 0; ; n++) {
      const nonce = (BigInt(Date.now()) * 1000n + BigInt(n) + BigInt(Math.floor(Math.random() * 1000))).toString(16)
      branch = `${config.branchPrefix}backlog/${PRIVATE}${c.kind}-${nonce}`
      path = privatePath(common, config.branchPrefix, branch)!
      if (!existsSync(path) && !(yield* s.git.ref(`refs/heads/${branch}`))) break
    }
    // The checkout is made in a directory only this user can enter, under the
    // Git directory, outside the caller's checkout and index; -b refuses a
    // branch that exists. No hook runs.
    mkdirSync(path, { mode: 0o700 })
    const added = yield* s.git.exec(["-c", "core.hooksPath=/dev/null", "worktree", "add", "--quiet", "-b", branch, "--", path, s.view.baseTip])
    if (added.code !== 0) {
      try {
        rmdirSync(path)
      } catch {}
      return yield* Effect.fail(new GitError({ args: ["worktree", "add", path], message: added.stderr.trim() }))
    }
    const admin = yield* adminOf(path)
    const fd = yield* lockAdmin(admin)
    return yield* Effect.gen(function* () {
      const tmp = join(admin, `${OWNERSHIP_FILE}.tmp`)
      writeFileSync(tmp, JSON.stringify({ schema: SCHEMA, branch }) + "\n", { mode: 0o600 })
      renameSync(tmp, join(admin, OWNERSHIP_FILE))
      const r = yield* Effect.result(apply(path, caller, options.skip, branch, c))
      if (r._tag === "Failure") {
        // Nothing was written: the checkout and its branch go, by the same final read as every removal.
        const f = yield* finalRead(s.git, path, branch, s.view.baseTip)
        if ("remove" in f) yield* remove(s.git, f.remove)
        return yield* Effect.fail(r.failure)
      }
      const done = r.success
      const tip = yield* s.git.ref(`refs/heads/${branch}`)
      if (!done.written || tip === s.view.baseTip) {
        const f = yield* finalRead(s.git, path, branch, s.view.baseTip)
        const said = "remove" in f ? [yield* remove(s.git, f.remove)] : [`Kept the private checkout ${path}: ${f.keep}.`]
        return { action, branch, written: done, merged: null, cleanup: said, said: `${done.said}\nNothing changed, so nothing was published.` } satisfies Published
      }
      if (options.afterWrite) yield* Effect.promise(async () => options.afterWrite!())
      return yield* land(dir, caller, branch, path, done, options)
    }).pipe(Effect.ensuring(Effect.sync(() => closeSync(fd))))
  })
}

/**
 * Merges the private branch `branch` from its checkout at `path`, holding
 * its publish lock, and removes the checkout once the branch has landed.
 * What it does is read from Git and the forge each time, never from what an
 * earlier run meant to do.
 */
function land(dir: string, caller: string, branch: string, path: string, done: Done | null, options: PublishOptions) {
  return Effect.gen(function* () {
    const git = new Git(dir)
    const keep = (cause: Refused | NotYet | Locked | WriteRefused | GitError) => Effect.fail(new Unfinished(cause, branch, existsSync(path) ? path : null))
    const fresh = yield* Effect.result(freshBase(dir, caller, options.skip))
    if (fresh._tag === "Failure") return yield* keep(fresh.failure as Refused)
    const s = fresh.success
    const baseTip = s.view.baseTip
    const w = (yield* git.worktrees()).find((x) => x.path === path)
    const tip = yield* git.ref(`refs/heads/${branch}`)
    // Detached, or its branch gone: a merge already cleaned up after landing it, and only the checkout is left.
    if (!w?.branch || !tip) {
      const f = yield* finalRead(git, path, branch, baseTip)
      if ("keep" in f) return yield* keep(new Refused(action, [refusal("dirty", "implementer", `the private checkout of ${branch} is kept, since ${f.keep}: settle it there, then resume`)]))
      const said = yield* remove(git, f.remove)
      return { action, branch, written: done, merged: null, cleanup: [said], said: `${branch} has already landed on ${s.view.config.baseBranch}.` } satisfies Published
    }
    // On another branch: nothing is written there, whatever it holds.
    if (w.branch !== branch)
      return yield* keep(new Refused(action, [refusal("moved", "implementer", `the private checkout ${path} has ${w.branch} out, not ${branch}, so publish wrote nothing: switch it back to ${branch}, then resume`)]))
    // Nothing beyond the base and no merge of it: the command it was made for never wrote.
    if ((yield* git.isAncestor(tip, baseTip)) && !(yield* landedAt(git, tip, baseTip))) {
      const f = yield* finalRead(git, path, branch, baseTip)
      if ("keep" in f) return yield* keep(new Refused(action, [refusal("dirty", "implementer", `the private checkout of ${branch} is kept, since ${f.keep}: settle it there, then resume`)]))
      const said = yield* remove(git, f.remove)
      return yield* no(refusal("not found", "implementer", `${branch} holds nothing beyond ${s.view.config.baseBranch}, so the command it was made for never wrote: ${said} Run the command again.`))
    }
    // Behind the base, as the forge's base moved while it waited: take the base in, in the private checkout.
    if (!(yield* git.isAncestor(tip, baseTip)) && !(yield* git.isAncestor(baseTip, tip))) {
      const held = yield* unwritable(path, branch)
      if (held.length) return yield* keep(new Refused(action, held))
      const dirt = yield* changes(path)
      if (dirt.length) return yield* keep(new Refused(action, [refusal("dirty", "implementer", `the private checkout ${path} holds ${dirt.map((r) => r.slice(3)).join(", ")}: finish or abort what is there, commit, then resume`)]))
      const m = yield* new Git(path).exec(["-c", "core.hooksPath=/dev/null", "merge", "--quiet", "--no-edit", "--no-overwrite-ignore", baseTip])
      if (m.code !== 0)
        return yield* keep(new Refused(action, [refusal("conflict", "implementer", `${branch} conflicts with ${s.view.config.baseBranch}: resolve the merge in ${path} and commit it there, then resume (${m.stderr.trim() || new TextDecoder().decode(m.stdout).trim()})`)]))
    }
    const r = yield* Effect.result(merge(path, caller, { ...options, branch }))
    if (r._tag === "Failure") {
      const e = r.failure
      if (e instanceof Refused || e instanceof NotYet || e instanceof Locked || e instanceof GitError) return yield* keep(e)
      return yield* Effect.fail(e)
    }
    const merged = r.success
    // The base as this clone reads it now: the newer of its own and the forge's as fetched.
    const after = (yield* openSession(dir, caller, { skip: options.skip })).view.baseTip
    const f = yield* finalRead(git, path, branch, after)
    const cleanup = [...merged.cleanup, "remove" in f ? yield* remove(git, f.remove) : `Kept the private checkout ${path}: ${f.keep}. Resume cleanup with \`atelier-next publish --resume ${branch}\`.`]
    return { action, branch, written: done, merged, cleanup, said: [done?.said, merged.said].filter(Boolean).join("\n") } satisfies Published
  })
}

/** An item's record file. */
const isItemPath = (p: string) => /^\.atelier\/items\/[^/]+\/item\.md$/.test(p)

/** Paths under the record directories. */
const planning = (p: string) => p.startsWith(".atelier/items/") || p.startsWith(".atelier/missions/")

/**
 * The record files a backlog checkout holds uncommitted, as a batch: each
 * under `.atelier/items/` or `.atelier/missions/`, none both staged and
 * unstaged, and when any is staged, all of them. Anything else is the
 * author's to settle first.
 */
function batchPaths(path: string) {
  return Effect.gen(function* () {
    const rows = (yield* new Git(path).text(["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"])).split("\0").filter(Boolean)
    const staged = (row: string) => row[0] !== " " && row[0] !== "?"
    const anyStaged = rows.some(staged)
    const out: string[] = []
    const problems: Condition[] = []
    for (const row of rows) {
      const xy = row.slice(0, 2)
      const file = row.slice(3)
      if (!planning(file)) problems.push(refusal("dirty", "planner", `commit, stage on another branch, or move ${file}: publish takes only records`))
      else if (xy !== "??" && xy[0] !== " " && xy[1] !== " ") problems.push(refusal("dirty", "planner", `${file} has both staged and unstaged changes`))
      else if (anyStaged && !staged(row)) problems.push(refusal("dirty", "planner", `stage ${file} or put it aside before publishing the staged batch`))
      else out.push(file)
    }
    return { paths: out, problems }
  })
}

/** An item the branch adds, here or uncommitted, whose checklist or Scope is not written yet. */
function unfinishedItems(path: string, fork: string, dirty: readonly string[]) {
  return Effect.gen(function* () {
    const g = new Git(path)
    const changed = (yield* g.text(["diff", "--name-only", "--no-renames", "-z", fork, "HEAD"])).split("\0").filter(Boolean)
    const out: Condition[] = []
    for (const p of [...new Set([...changed, ...dirty])].sort()) {
      if (!isItemPath(p) || !existsSync(join(path, p))) continue
      if ((yield* g.show(fork, p)) !== undefined) continue
      let body: string
      try {
        body = parseItem(p, readFileSync(join(path, p), "utf8")).body
      } catch (e) {
        out.push(refusal("invalid records", "planner", `${p} does not read: ${(e as Error).message}`))
        continue
      }
      const checklist = checklistSection(body)
      if (!checklist || !checklist.content.trim()) out.push(refusal("invalid records", "planner", `write the Ready for review section in ${p} before publishing the new item`))
      if (!written(body, "Scope")) out.push(refusal("invalid records", "planner", `write the Scope section in ${p} before publishing the new item`))
    }
    return out
  })
}

/** Commits `paths`, each Markdown record trimmed, in the checkout at `path`; whether anything was committed. */
function commitTrimmed(path: string, paths: readonly string[], message: string) {
  return Effect.gen(function* () {
    const g = new Git(path)
    for (const p of paths) {
      if (!p.endsWith(".md") || !existsSync(join(path, p)) || !lstatSync(join(path, p)).isFile()) continue
      const text = readFileSync(join(path, p), "utf8")
      const trimmed = normalizeMarkdown(text)
      if (trimmed !== text) writeFileSync(join(path, p), trimmed)
    }
    if (paths.length) yield* g.run(["--literal-pathspecs", "add", "-A", "--", ...paths])
    const staged = yield* g.exec(["diff", "--cached", "--quiet"])
    if (staged.code === 0) return false
    yield* g.run(["commit", "--quiet", "-m", message])
    return true
  })
}

/**
 * Bare publish: the backlog branch `options.resume` or the checkout's. A
 * branch publish made goes back to its private checkout. Any other is
 * published from its own checkout: its record files committed, the records
 * it changes trimmed, then merged.
 */
function batch(dir: string, caller: string, options: PublishOptions) {
  return Effect.gen(function* () {
    const s = yield* freshBase(dir, caller, options.skip)
    const config = s.view.config
    const branch = options.resume ?? s.checkout.branch
    const n = branch ? named(config, branch) : undefined
    if (!branch || branch === config.baseBranch || n?.kind !== "backlog")
      return yield* no(refusal("branch", "planner", `publish needs a record command (lead, set, drop or close) or a backlog branch, ${config.branchPrefix}backlog/<slug>; ${branch ?? "a detached HEAD"} is not one`))
    const common = yield* commonDir(s.git)
    const own = privatePath(common, config.branchPrefix, branch)
    if (own && existsSync(own)) {
      const o = yield* ownedCheckout(s.git, own, branch)
      if (!o.owned) return yield* no(refusal("branch", "human", `${o.why}, so publish will not act on it: look at it, and remove it with git worktree remove if it holds nothing you need`))
      const fd = yield* lockAdmin(o.admin)
      return yield* land(dir, caller, branch, own, null, options).pipe(Effect.ensuring(Effect.sync(() => closeSync(fd))))
    }
    const keep = (cause: Refused | NotYet | Locked | WriteRefused | GitError, at: string | null) => Effect.fail(new Unfinished(cause, branch, at))
    const tip = yield* s.git.ref(`refs/heads/${branch}`)
    if (!tip) return yield* no(refusal("branch", "planner", own ? `${branch} is gone, and so is its private checkout: it has landed, or was cleaned up` : `this clone has no branch ${branch}`))
    const w = (yield* s.git.worktrees()).find((x) => x.branch === branch)
    if (w && w.path.startsWith(common + "/")) return yield* no(refusal("branch", "human", `${w.path} is a private checkout with no publish ownership of ${branch}, so publish will not act on it`))
    let fd: number | undefined
    if (w) fd = yield* lockAdmin(yield* adminOf(w.path))
    return yield* Effect.gen(function* () {
      if (w) {
        // Nothing is written in a checkout on another branch or in the middle of a Git operation: its ending is the author's.
        const held = yield* unwritable(w.path, branch)
        if (held.length) return yield* keep(new Refused(action, held), null)
        const { paths, problems } = yield* batchPaths(w.path)
        if (problems.length) return yield* keep(new Refused(action, problems), null)
        const fork = (yield* s.git.text(["merge-base", tip, s.view.baseTip])).trim()
        // Records the branch changed before are trimmed too, as submit trims an item's.
        const committed = (yield* new Git(w.path).text(["diff", "--name-only", "--no-renames", "-z", fork, "HEAD"])).split("\0").filter((p) => p && planning(p) && p.endsWith(".md"))
        const odd = irregular(w.path, [...new Set([...paths, ...committed])])
        if (odd.length) return yield* keep(new Refused(action, odd), null)
        const unfinished = yield* unfinishedItems(w.path, fork, paths)
        if (unfinished.length) return yield* keep(new Refused(action, unfinished), null)
        yield* commitTrimmed(w.path, paths, `Publish records on ${branch}`)
        // Read again after that commit: a record the batch deleted is no longer the branch's to trim. Every path left was checked above.
        const now = (yield* new Git(w.path).text(["diff", "--name-only", "--no-renames", "-z", fork, "HEAD"])).split("\0").filter((p) => p && planning(p) && p.endsWith(".md"))
        yield* commitTrimmed(w.path, now, "Trim published records")
      }
      const head = (yield* s.git.ref(`refs/heads/${branch}`))!
      if ((yield* s.git.isAncestor(head, s.view.baseTip)) && !(yield* landedAt(s.git, head, s.view.baseTip)))
        return yield* no(refusal("not found", "planner", `${branch} has no changes to publish`))
      const r = yield* Effect.result(merge(w?.path ?? dir, caller, { ...options, branch }))
      if (r._tag === "Failure") {
        const e = r.failure
        if (e instanceof Refused || e instanceof NotYet || e instanceof Locked || e instanceof GitError) return yield* keep(e, null)
        return yield* Effect.fail(e)
      }
      return { action, branch, written: null, merged: r.success, cleanup: r.success.cleanup, said: r.success.said } satisfies Published
    }).pipe(Effect.ensuring(Effect.sync(() => fd !== undefined && closeSync(fd))))
  })
}
