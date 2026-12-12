// `merge` without a forge: lands an item's, a mission's or a backlog branch
// on the local base once its gate holds and its checks pass on the merged
// tree. Ported from crates/atelier-cli/src/merge.rs and docs/design.md
// (Merge, After the merge), with the forge's half left to the forge item.
//
// Order, all under the merge lock:
// 1. Read the session; the base and its configuration come from core's one
//    base (`resolveBase`), which must be anchored outside the branches.
// 2. Describe what the branch changes (`branchChanges`) and gather every
//    condition: the change rules, the item's approval (`mergeGate`), a
//    proposed plan's standing (`authorizePlan`), an amendment's
//    (`planGate`), and checkouts with uncommitted work.
//    The lead's or the human's override passes rules only.
// 3. Build the merged tree with `git merge-tree`; a conflict refuses.
// 4. Read every record of the merged tree with the strict reader.
// 5. Run the base's root merge checks the changed paths select, on a
//    detached checkout of the merge commit; a failure passes only when the
//    override's reason names it (`passChecks`). Run the base's validators on
//    an item's approval (`validate`).
// 6. Read everything again on fresh refs: the branch, the base and the
//    checkouts must be what was judged, and the change rules hold again.
// 7. Write a journal, move the base ref by compare-and-swap against the
//    commit judged, and have a checkout that still has the base out take the
//    new files under its own index lock. Delete the merged branch where
//    nothing would be stranded. Only an Atelier branch is ever deleted.
//
// A refusal writes nothing, so the base is as it was and a later attempt
// starts from scratch. Run again after an interruption, it first finishes a
// move the journal records, then the cleanup of a branch that already landed.
import { Effect } from "effect"
import {
  type BranchChanges,
  CONFIG_PATH,
  type Condition,
  type Overridden,
  Refused,
  SKIP_BY_TRAILER,
  SKIP_TRAILER,
  type Session,
  authorizePlan,
  branchChanges,
  changeConditions,
  deliveryKind,
  isRule,
  mergeGate,
  oneLine,
  openSession,
  override,
  passChecks,
  planGate,
  readAt,
  refusal,
  refuseUnfinished,
} from "@atelier/core"
import { Git, GitError, pathNames } from "@atelier/core"
import { readPolicy, validate, validateTask } from "@atelier/workflow"
import { type CheckOutcome, ChecksUnreadable, type MergeCheck, parseMergeChecks, runChecks, selectChecks, sweep, commonDir } from "./checks.ts"
import { Locked, withLock } from "./lock.ts"
import { closeSync, copyFileSync, existsSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"

export interface MergeOptions {
  /** The branch to merge; the checkout's when absent. */
  readonly branch?: string
  /** `ATELIER_SKIP`'s reason, if any. */
  readonly skip?: string
  /** The environment the base's validators read (trust in CI). */
  readonly env?: Readonly<Record<string, string | undefined>>
  /** For tests: run between the checks and the reread, as a thread acting meanwhile would. */
  readonly afterChecks?: () => void | Promise<void>
  /** For tests: run after the final reread and the merge commit, just before the base moves. */
  readonly beforeMove?: () => void | Promise<void>
  /** For tests: run once the base ref moved, before its checkout takes the files; a throw here stands for a killed merge. */
  readonly afterBaseMoved?: () => void | Promise<void>
  /** For tests: run while the base's checkout is locked and checked, just before it takes the files. */
  readonly whileCheckoutLocked?: () => void | Promise<void>
  /** For tests: run once the checkout's new index is in place, before the journal goes; a throw here stands for a killed merge. */
  readonly afterIndexInstalled?: () => void | Promise<void>
  /** How long to wait for another merge's lock, in milliseconds. */
  readonly lockWait?: number
}

/** What a merge did. */
export interface Merged {
  readonly action: "merge"
  readonly branch: string
  readonly kind: BranchChanges["kind"]
  readonly id: string | null
  /** The merge commit the base now points at; null when the branch had already landed. */
  readonly commit: string | null
  readonly base: string
  readonly checks: readonly CheckOutcome[]
  readonly skipped: readonly string[]
  readonly overridden?: Overridden
  /** What the cleanup did and left. */
  readonly cleanup: readonly string[]
  readonly said: string
}

export type MergeError = Refused | GitError | Locked

const action = "merge"
const no = (...conditions: Condition[]) => Effect.fail(new Refused(action, conditions))

/** Uncommitted work in the checkout at `path`: changed tracked files, and new files under `.atelier/`. */
function dirt(path: string): Effect.Effect<string[], GitError> {
  return new Git(path).text(["status", "--porcelain=v1", "-z", "--untracked-files=all"]).pipe(
    Effect.map((out) =>
      out
        .split("\0")
        .filter(Boolean)
        .flatMap((row) => {
          const file = row.slice(3)
          if (row.startsWith("??")) return file.startsWith(".atelier/") ? [file] : []
          return [file]
        }),
    ),
  )
}

/**
 * Refusals for each checkout that has the base or `branch` in the middle of a
 * merge, rebase, cherry-pick, revert or bisect (core's `refuseUnfinished`):
 * moving the base or deleting the branch under it would be undone or
 * concluded wrongly when it finishes.
 */
function unfinished(git: Git, base: string, branch: string) {
  return Effect.gen(function* () {
    const trees = yield* git.worktrees()
    const out: Condition[] = []
    for (const b of [base, branch]) {
      const r = yield* Effect.result(refuseUnfinished(trees, b))
      if (r._tag === "Failure") {
        if (r.failure instanceof GitError) return yield* Effect.fail(r.failure)
        out.push(refusal("unfinished", "implementer", r.failure.message.replace("so nothing was written", "so nothing was merged")))
      }
    }
    return out
  })
}

/** The checkouts that have `branch` out. */
function checkoutsOf(git: Git, branch: string) {
  return git.worktrees().pipe(Effect.map((ws) => ws.filter((w) => w.branch === branch)))
}

/** The merge message: what merged, the checks, and the trailers, `Atelier-Merge:` first. */
function message(c: BranchChanges, title: string, base: string, outcomes: readonly CheckOutcome[], skipped: readonly MergeCheck[], passed: Overridden | null): string {
  const lines: string[] = []
  if (c.kind === "item") lines.push(`Merge ${c.id}: ${title}`, "", `Merges branch ${c.branch} into ${base}, where its record reads as done.`)
  else lines.push(`Merge ${c.branch}`, "", `Merges record changes on ${c.branch} into ${base}; every record of the merged tree is valid.`)
  const ok = outcomes.filter((o) => o.passed)
  const failed = outcomes.filter((o) => !o.passed)
  if (ok.length) lines.push("These merge checks passed on this tree:", ...ok.map((o) => `- ${o.id}`))
  if (failed.length) lines.push("These merge checks failed on this tree, and ATELIER_SKIP passed them (see Atelier-Skip):", ...failed.map((o) => `- ${o.id} (${o.how})`))
  if (skipped.length) lines.push("These merge checks were skipped, since no path they watch changed:", ...skipped.map((s) => `- ${s.id}`))
  const trailers = [`Atelier-Merge: ${c.branch}`]
  if (passed && passed.rules.length) trailers.push(...new Set(passed.rules.map((r) => `${SKIP_TRAILER}: ${oneLine(r)}: ${passed.reason}`)), `${SKIP_BY_TRAILER}: ${passed.by}`)
  return `${lines.join("\n")}\n\n${trailers.join("\n")}\n`
}

/** The conditions a branch meets before its tree is built, with the override's scope. */
function gate(s: Session, c: BranchChanges) {
  return Effect.gen(function* () {
    const config = s.view.config
    const conditions: Condition[] = [...changeConditions(c, config.baseBranch)]
    let mission: string | null = null
    let lead: string | null = null
    let title = ""
    if (c.kind === "item") {
      const id = c.id!
      // The gate's own override is not used: one override covers every rule of this merge.
      const g = mergeGate({ ...s, skip: undefined }, id)
      for (const x of g.conditions) if (!conditions.some((y) => y.message === x.message)) conditions.push(x)
      const i = s.work.item(id)
      mission = i?.dir.item.mission ?? null
      lead = s.work.facts(id, s.caller)?.lead ?? null
      title = i?.dir.item.title ?? ""
    } else if (c.kind === "mission") {
      const id = c.id!
      const m = s.work.mission(id)
      mission = id
      lead = m?.dir.mission.lead ?? null
      const planners = m?.dir.mission.planners ?? []
      if (s.caller !== "human" && !planners.includes(s.caller) && lead !== s.caller)
        conditions.push(refusal("not holder", "planner", `${c.branch} is mission ${id}'s branch: one of its planners${lead ? `, its lead` : ""} or the human merges it`))
      const a = yield* authorizePlan(s, id)
      for (const x of a.conditions) conditions.push(x)
    }
    // An agreed plan changes only by an amendment on a backlog branch, which needs its own review and, for a covered section, the human's go-ahead.
    const amended = yield* planGate(s, c.branch)
    if (amended.tip !== c.head) conditions.push(refusal("moved", "planner", `${c.branch} moved while its plan changes were read`))
    for (const x of amended.conditions) if (!conditions.some((y) => y.message === x.message)) conditions.push(x)
    if (lead === null && amended.amendments.length === 1) {
      mission = amended.amendments[0]!.mission
      lead = s.work.mission(mission)?.dir.mission.lead ?? null
    }
    conditions.push(...(yield* unfinished(s.git, config.baseBranch, c.branch)))
    for (const w of yield* checkoutsOf(s.git, c.branch)) {
      const d = yield* dirt(w.path)
      if (d.length) conditions.push(refusal("dirty", "implementer", `the checkout ${w.path} of ${c.branch} holds uncommitted work (${d.join(", ")}): commit it or put it away, since the merge takes only what is committed`))
    }
    return { conditions, mission, lead, title }
  })
}

/** The base's checkout, if one has it out, and whether it holds uncommitted work. */
function baseCheckout(git: Git, base: string) {
  return Effect.gen(function* () {
    const w = (yield* checkoutsOf(git, base))[0]
    if (!w) return undefined
    return { path: w.path, head: w.head, dirt: yield* dirt(w.path) }
  })
}

/**
 * Deletes the branch `branch`, merged at `head`, once the base holds it: from
 * no checkout, or from one at that head with nothing uncommitted, which is
 * left detached there. Says what it did and what it left.
 */
function cleanup(git: Git, branch: string, head: string, baseRef: string) {
  return Effect.gen(function* () {
    const said: string[] = []
    const base = yield* git.ref(baseRef)
    if (!base || !(yield* git.isAncestor(head, base))) return [`Kept ${branch}: the base does not hold ${head.slice(0, 12)} yet.`]
    const tip = yield* git.ref(`refs/heads/${branch}`)
    if (tip === undefined) return [`${branch} is already deleted.`]
    if (tip !== head) return [`Kept ${branch}: it moved to ${tip.slice(0, 12)} after the merge of ${head.slice(0, 12)}.`]
    for (const w of yield* checkoutsOf(git, branch)) {
      const d = yield* dirt(w.path)
      if (d.length || w.head !== head) return [`Kept ${branch}: its checkout ${w.path} holds work no commit of the merge has.`]
      yield* new Git(w.path).run(["-c", "core.hooksPath=/dev/null", "switch", "--quiet", "--detach", head])
      said.push(`Left ${w.path} detached at ${head.slice(0, 12)}.`)
    }
    yield* git.run(["update-ref", "-d", `refs/heads/${branch}`, head])
    said.push(`Deleted ${branch}.`)
    return said
  })
}

/**
 * What a move of the base writes before the ref moves, so the next merge can
 * tell what a merge killed part way left. `installing` is written just before
 * the checkout's new index replaces the old one.
 */
interface Journal {
  readonly base: string
  readonly from: string
  readonly to: string
  readonly checkout: string | null
  readonly phase: "moved" | "installing"
}

export const JOURNAL_FILE = "atelier-next-merge.journal"

function readJournal(path: string): Journal | undefined {
  if (!existsSync(path)) return undefined
  return JSON.parse(readFileSync(path, "utf8")) as Journal
}

function writeJournal(path: string, j: Journal) {
  writeFileSync(`${path}.new`, JSON.stringify(j))
  renameSync(`${path}.new`, path)
}

function dropJournal(path: string) {
  rmSync(path, { force: true })
}

/**
 * Runs `body` holding the checkout's own `index.lock`, the lock every Git
 * command there takes before it changes the index or switches branches, so
 * nothing in that checkout changes meanwhile. Gives "busy" while another Git
 * command holds it.
 */
function underIndexLock<A, E>(checkout: string, body: (wt: Git, index: string) => Effect.Effect<A, E>): Effect.Effect<A | "busy", E | GitError> {
  return Effect.gen(function* () {
    const wt = new Git(checkout)
    const index = (yield* wt.text(["rev-parse", "--path-format=absolute", "--git-path", "index"])).trim()
    const lock = `${index}.lock`
    try {
      closeSync(openSync(lock, "wx", 0o644))
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e
      return "busy" as const
    }
    return yield* body(wt, index).pipe(Effect.ensuring(Effect.sync(() => rmSync(lock, { force: true }))))
  })
}

/** What the checkout `wt` has out: its branch, HEAD commit, and the tree its index holds (null while a conflict is unresolved). */
function checkoutState(wt: Git, index: string) {
  return Effect.gen(function* () {
    const sym = yield* wt.exec(["symbolic-ref", "-q", "HEAD"])
    const branch = sym.code === 0 ? new TextDecoder().decode(sym.stdout).trim() : null
    const head = yield* wt.commit("HEAD")
    const copy = `${index}.atelier-next-inspect`
    rmSync(copy, { force: true })
    if (existsSync(index)) copyFileSync(index, copy)
    const w = yield* wt.exec(["write-tree"], undefined, { GIT_INDEX_FILE: copy })
    rmSync(copy, { force: true })
    const staged = w.code === 0 ? new TextDecoder().decode(w.stdout).trim() : null
    return { branch, head, staged }
  })
}

function treeOf(git: Git, commit: string) {
  return git.text(["rev-parse", `${commit}^{tree}`]).pipe(Effect.map((t) => t.trim()))
}

/**
 * Brings the index and files of the checkout at `wt` from `from` to `to`.
 * `git read-tree -m -u` writes to a copy of the index, which then replaces
 * it; it refuses to overwrite work, and then nothing in the checkout changes.
 * Run holding the checkout's index lock.
 */
function install(wt: Git, index: string, from: string, to: string, beforeSwap: () => void) {
  return Effect.gen(function* () {
    const next = `${index}.atelier-next`
    return yield* Effect.gen(function* () {
      rmSync(next, { force: true })
      if (existsSync(index)) copyFileSync(index, next)
      const r = yield* wt.exec(["read-tree", "-m", "-u", from, to], undefined, { GIT_INDEX_FILE: next })
      if (r.code !== 0) return r.stderr.trim() || `git read-tree exited ${r.code}`
      beforeSwap()
      renameSync(next, index)
      return null
    }).pipe(Effect.ensuring(Effect.sync(() => rmSync(next, { force: true }))))
  })
}

/**
 * Finishes or refuses what a killed merge left, judged by what the base's
 * checkout holds now, never by the journal alone:
 * - the base ref never moved, or the checkout is gone: nothing is left;
 * - the index holds exactly its HEAD's tree: nothing is staged, so nothing
 *   is missing or at stake, whatever moved since;
 * - the checkout has the base out at `to`, its index holds exactly `from`'s
 *   tree, and the journal says the new index was never being installed:
 *   that is the state the kill left, so the move is finished;
 * - anything else is staged work merge cannot tell from the interruption,
 *   so it refuses without touching it and keeps the journal.
 */
function recover(git: Git, common: string) {
  return Effect.gen(function* () {
    const path = join(common, JOURNAL_FILE)
    const j = readJournal(path)
    if (!j) return [] as string[]
    const tip = yield* git.ref(`refs/heads/${j.base}`)
    if (tip === j.from || !j.checkout || !existsSync(j.checkout)) {
      dropJournal(path)
      return []
    }
    const checkout = j.checkout
    const fromTree = yield* treeOf(git, j.from)
    const outcome = yield* underIndexLock(checkout, (wt, index) =>
      Effect.gen(function* () {
        const now = yield* checkoutState(wt, index)
        if (now.staged !== null && now.head && now.staged === (yield* treeOf(git, now.head))) return { ok: [] as string[] }
        if (now.branch === `refs/heads/${j.base}` && now.head === j.to && now.staged === fromTree && j.phase === "moved") {
          const failed = yield* install(wt, index, j.from, j.to, () => {})
          if (failed === null) return { ok: [`Finished an interrupted merge: ${checkout} now has the files of ${j.base} at ${j.to.slice(0, 12)}.`] }
          return { stuck: `it cannot take the merged files: ${failed}` }
        }
        return { stuck: `its index differs from its HEAD${now.head ? ` ${now.head.slice(0, 12)}` : ""}${now.staged === null ? " with a conflict unresolved" : ""}, and merge cannot tell that from what the interruption left` }
      }),
    )
    if (outcome === "busy" || "stuck" in outcome) {
      const paths = (yield* git.text(["diff", "--name-only", j.from, j.to])).split("\n").filter(Boolean)
      const named = paths.slice(0, 10).join(" ") + (paths.length > 10 ? " ..." : "")
      return yield* no(
        refusal(
          "dirty",
          "implementer",
          `an interrupted merge moved ${j.base} from ${j.from.slice(0, 12)} to ${j.to.slice(0, 12)}, and its checkout ${checkout} is not settled: ${outcome === "busy" ? "another Git command holds its index.lock (remove the file if no Git command is running)" : outcome.stuck}. If the staged changes are yours, commit or unstage them; if they are the interruption's, run \`git restore --source=HEAD --staged --worktree -- ${named}\` there. Merge goes on once nothing is staged against HEAD in that checkout`,
        ),
      )
    }
    dropJournal(path)
    return outcome.ok
  })
}

/**
 * Moves `base` from `from`, the commit every check judged, to `to`. The ref
 * moves by compare-and-swap against `from`, so a base that moved meanwhile
 * refuses instead of losing a commit. A checkout that still has the base out
 * at `to` then takes the files, under its own index lock, so none can switch
 * branches midway; one that switched away is left as it was. A journal
 * written first lets the next merge judge what a kill left (`recover`).
 * Returns what it said about the checkout.
 */
function move(git: Git, common: string, base: string, from: string, to: string, checkout: string | null, hooks: Pick<MergeOptions, "beforeMove" | "afterBaseMoved" | "whileCheckoutLocked" | "afterIndexInstalled">) {
  return Effect.gen(function* () {
    const ref = `refs/heads/${base}`
    // Files the move would overwrite refuse it before anything is written, as `git merge --ff-only` would.
    if (checkout) {
      const r = yield* new Git(checkout).exec(["read-tree", "-m", "-u", "-n", from, to])
      if (r.code !== 0) return yield* no(refusal("dirty", "implementer", `moving ${base} in its checkout ${checkout} would overwrite files there: ${r.stderr.trim()}`))
    }
    if (hooks.beforeMove) yield* Effect.promise(async () => hooks.beforeMove!())
    const journal = join(common, JOURNAL_FILE)
    const j: Journal = { base, from, to, checkout, phase: "moved" }
    writeJournal(journal, j)
    const r = yield* git.exec(["update-ref", "-m", `atelier merge`, ref, to, from])
    if (r.code !== 0) {
      dropJournal(journal)
      return yield* no(refusal("moved", "implementer", `${base} is no longer at ${from.slice(0, 12)}, where the merge was judged (${r.stderr.trim()}): nothing was merged; run the merge again`))
    }
    if (hooks.afterBaseMoved) yield* Effect.promise(async () => hooks.afterBaseMoved!())
    if (!checkout || !existsSync(checkout)) {
      dropJournal(journal)
      return []
    }
    const outcome = yield* underIndexLock(checkout, (wt, index) =>
      Effect.gen(function* () {
        const now = yield* checkoutState(wt, index)
        if (now.branch !== ref || now.head !== to) return { left: true }
        if (hooks.whileCheckoutLocked) yield* Effect.promise(async () => hooks.whileCheckoutLocked!())
        const failed = yield* install(wt, index, from, to, () => writeJournal(journal, { ...j, phase: "installing" }))
        if (failed !== null) return { failed }
        if (hooks.afterIndexInstalled) yield* Effect.promise(async () => hooks.afterIndexInstalled!())
        return { done: true }
      }),
    )
    if (outcome === "busy" || "failed" in outcome)
      return [`${base} moved, but its checkout ${checkout} has not taken the new files (${outcome === "busy" ? "another Git command holds its index.lock" : outcome.failed}); the next merge finishes or explains it.`]
    dropJournal(journal)
    return "left" in outcome ? [`${checkout} no longer has ${base} out at ${to.slice(0, 12)}, so it was left as it was.`] : []
  })
}

/** The merged tree of `head` into `base`, or the paths that conflict. */
function mergeTree(git: Git, base: string, head: string) {
  return Effect.gen(function* () {
    const r = yield* git.exec(["merge-tree", "--write-tree", "-z", "--name-only", "--no-messages", base, head])
    // The tree's ID, then each conflicting path; a path's bytes need not be UTF-8, so they are named losslessly.
    const end = r.stdout.indexOf(0)
    const tree = new TextDecoder().decode(end < 0 ? r.stdout : r.stdout.subarray(0, end)).trim()
    if (r.code === 0) return { tree, conflicts: [] as string[] }
    if (r.code === 1) return { tree: null, conflicts: [...new Set(pathNames(r.stdout.subarray(end + 1)).map((p) => p.path))] }
    return yield* Effect.fail(new GitError({ args: ["merge-tree", base, head], message: r.stderr.trim() || `git merge-tree exited ${r.code}` }))
  })
}

/** Merges the branch in the checkout at `dir` (or `options.branch`) into the base, as `caller`. */
export function merge(dir: string, caller: string, options: MergeOptions = {}): Effect.Effect<Merged, MergeError | unknown> {
  const git = new Git(dir)
  return withLock(git, land(dir, caller, options), options.lockWait)
}

function land(dir: string, caller: string, options: MergeOptions) {
  return Effect.gen(function* () {
    const s = yield* openSession(dir, caller, { skip: options.skip })
    const g = s.git
    const config = s.view.config
    const base = config.baseBranch
    const baseRef = `refs/heads/${base}`
    // Under the lock, what a killed merge left is removed or finished first.
    const common = yield* commonDir(g)
    yield* sweep(g, common)
    const recovered = yield* recover(g, common)
    if (!s.view.base?.anchored)
      return yield* no(
        refusal(
          "branch",
          "human",
          `nothing outside the branches names ${base} as the base, so its policy and checks cannot be trusted: set it with git config atelier.base ${base}, or fetch a remote whose default branch names it`,
        ),
      )
    if (config.forgeRemote !== null)
      return yield* no(refusal("branch", "human", `${config.slug} merges through its forge (${config.forgeRemote}), which atelier-next does not drive yet; run the installed \`atelier merge\``))
    const branch = options.branch ?? s.checkout.branch
    if (!branch || branch === base) return yield* no(refusal("branch", "implementer", `name an Atelier branch to merge; ${branch ?? "a detached HEAD"} is not one`))
    const head = yield* g.ref(`refs/heads/${branch}`)
    if (!head) return yield* no(refusal("branch", "implementer", `this clone has no local branch ${branch}`))
    // Only an Atelier branch is merged or cleaned up: any other branch is left as it is, even one the base holds.
    const kind = yield* deliveryKind(g, s.view, branch, head)
    if (!kind) return yield* no(refusal("branch", "implementer", `${branch} is not an Atelier branch: an item's or a mission's holding its record, or ${config.branchPrefix}backlog/<slug>`))
    // Landed already, as after an interruption between the move and the cleanup.
    if (yield* g.isAncestor(head, s.view.baseTip)) {
      const done = yield* cleanup(g, branch, head, baseRef)
      return { action, branch, kind: kind.kind, id: kind.id, commit: null, base, checks: [], skipped: [], cleanup: [...recovered, ...done], said: `${branch} has already merged into ${base}.` } satisfies Merged
    }
    const changes = yield* branchChanges(g, s.view, branch, head)
    const judged = yield* gate(s, changes)
    const bc = yield* baseCheckout(g, base)
    if (bc?.dirt.length) return yield* no(refusal("branch", "implementer", `the base's checkout ${bc.path} holds uncommitted work (${bc.dirt.join(", ")}), which moving ${base} there would disturb: commit or put it away`))
    const scope = { caller, mission: judged.mission, lead: judged.lead, reason: options.skip }
    const o = override(scope, judged.conditions)
    if ("refused" in o) return yield* no(...o.refused)
    const passedRules = o.passed

    const merged = yield* mergeTree(g, s.view.baseTip, head)
    if (merged.tree === null)
      return yield* no(refusal("conflict", "implementer", `${branch} conflicts with ${base} in ${merged.conflicts.join(", ")}: merge ${base} into it, resolve, commit, and merge again`))
    const tree = merged.tree
    const records = yield* readAt(g, tree)
    if (records.problems.length)
      return yield* no(
        ...records.problems.map((p) => refusal("invalid records", "implementer", `merged into ${base}, ${branch} leaves ${p.file} unreadable (${p.field}): ${p.message}`)),
      )

    // The checks are the base's, read at its tip: a branch that edits them changes what judges later work, never itself.
    const configText = yield* g.file(s.view.baseTip, CONFIG_PATH)
    if (configText === undefined) return yield* no(refusal("invalid input", "human", `${base} at ${s.view.baseTip.slice(0, 12)} has no ${CONFIG_PATH}`))
    const checks = yield* Effect.try({ try: () => parseMergeChecks(configText), catch: (e) => (e instanceof ChecksUnreadable ? new Refused(action, [refusal("invalid input", "human", `the base's merge checks cannot be read, so none is skipped and nothing merges: ${e.message}`)]) : e) })
    const changed = yield* g.changedPaths(s.view.baseTip, tree)
    // Only an item's branch brings code, so only it runs the checks; a records branch is judged by its records.
    const { selected, skipped } = changes.kind === "item" ? selectChecks(checks, changed) : { selected: [], skipped: [] }
    const parents = ["-p", s.view.baseTip, "-p", head]
    const trial = (yield* g.text(["commit-tree", tree, ...parents, "-m", `Merge ${branch} (checks)`])).trim()
    const outcomes = yield* runChecks(g, trial, selected)
    const failed = outcomes.filter((x) => !x.passed)
    let passed = passedRules
    if (failed.length) {
      const p = passChecks(scope, checks.map((c) => c.id), failed.map((f) => f.id))
      if (!p.ok)
        return yield* no(
          ...failed.map((f) => refusal("check failed", "implementer", `merge check \`${oneLine(f.id)}\`${f.id !== f.run ? ` (${f.run})` : ""} failed on the merged tree: ${f.how}${f.tail ? `\n${f.tail}` : ""}`)),
          ...p.conditions.filter((c) => !(c.kind === "refused" && c.reason === "check failed")),
        )
      if (p.passed) passed = { rules: [...(passed?.rules ?? []), ...p.passed.rules], reason: p.passed.reason, by: p.passed.by }
    }
    if (changes.kind === "item") {
      const policy = yield* readPolicy(g, s.view.baseTip).pipe(Effect.mapError((e) => (e instanceof GitError ? e : new Refused(action, [refusal("validator", "human", `the base's workflow policy cannot be read: ${e.message}`)]))))
      const task = yield* validateTask(s, changes.id!).pipe(Effect.mapError((e) => (e instanceof GitError ? e : new Refused(action, [refusal("validator", "implementer", e.message)]))))
      const v = yield* validate(g, config, policy, options.env ?? process.env, task)
      if (!v.passed)
        return yield* no(...v.problems.map((p) => refusal("validator", v.refused === "untrusted" || v.refused === "base" ? "human" : "implementer", `${p.source}: ${p.message}`)))
    }

    if (options.afterChecks) yield* Effect.promise(async () => options.afterChecks!())

    // Everything again, on fresh refs: nothing judged may have moved, and the
    // change rules hold on what other threads have done meanwhile.
    const again = yield* openSession(dir, caller, { skip: options.skip })
    const nowHead = yield* g.ref(`refs/heads/${branch}`)
    const moved: string[] = []
    if (nowHead !== head) moved.push(`${branch} moved to ${nowHead?.slice(0, 12) ?? "nothing"} after it was judged at ${head.slice(0, 12)}`)
    if (again.view.baseTip !== s.view.baseTip) moved.push(`${base} moved to ${again.view.baseTip.slice(0, 12)} after the merge was built on ${s.view.baseTip.slice(0, 12)}`)
    const bcNow = yield* baseCheckout(g, base)
    if ((bcNow?.path ?? null) !== (bc?.path ?? null) || (bcNow && (bcNow.head !== bc!.head || bcNow.dirt.length))) moved.push(`the base's checkout changed while the checks ran`)
    if (moved.length) return yield* no(...moved.map((m) => refusal("moved", "implementer", `${m}: nothing was merged; run the merge again`)))
    const fresh = changeConditions(yield* branchChanges(g, again.view, branch, head), base)
    fresh.push(...(yield* unfinished(g, base, branch)))
    for (const w of yield* checkoutsOf(g, branch)) {
      const d = yield* dirt(w.path)
      if (d.length) fresh.push(refusal("dirty", "implementer", `the checkout ${w.path} of ${branch} now holds uncommitted work (${d.join(", ")})`))
    }
    const stillPassed = new Set(passed?.rules ?? [])
    const standing = fresh.filter((c) => !(isRule(c) && stillPassed.has(oneLine(c.message))))
    if (standing.length) return yield* no(...standing)

    const commit = (yield* g.text(["commit-tree", tree, ...parents], message(changes, judged.title, base, outcomes, skipped, passed))).trim()
    const landed = yield* move(g, common, base, s.view.baseTip, commit, bc?.path ?? null, options)
    const done = [...recovered, ...landed, ...(yield* cleanup(g, branch, head, baseRef))]
    const ran = outcomes.length ? `${outcomes.filter((x) => x.passed).length} of ${outcomes.length} merge checks passed${failed.length ? `; ${failed.map((f) => f.id).join(", ")} failed and the override passed ${failed.length === 1 ? "it" : "them"}` : ""}.` : checks.length ? "No merge check watches what changed." : `${CONFIG_PATH} names no merge check.`
    return {
      action,
      branch,
      kind: changes.kind,
      id: changes.id,
      commit,
      base,
      checks: outcomes,
      skipped: skipped.map((x) => x.id),
      ...(passed ? { overridden: passed } : {}),
      cleanup: done,
      said: `${ran}\nMerged ${branch} into ${base} at ${commit.slice(0, 12)}.`,
    } satisfies Merged
  })
}
