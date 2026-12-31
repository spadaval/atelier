// `merge` without a forge: lands an item's, a mission's or a backlog branch
// on the local base once its gate holds and its checks pass on the merged
// tree. Ported from crates/atelier-cli/src/merge.rs and docs/design.md
// (Merge, After the merge), with the forge's half left to the forge item.
//
// Order, all under the merge lock:
// 1. Read the session; the base and its configuration come from core's one
//    base and the project at its tip (`projectAtBase`).
// 2. Describe what the branch changes (`branchChanges`) and gather every
//    condition: the change rules, the item's approval (`mergeGate`), a
//    proposed plan's standing (`proposalGate`), an amendment's
//    (`planGate`), and checkouts with uncommitted work.
//    The override passes rules only, for whom `gate` says may give it.
// 3. Build the merged tree with `git merge-tree`; a conflict refuses.
// 4. Read every record of the merged tree with the strict reader, what its
//    `atelier.ts` declares, and the documents that names (`documentProblems`).
// 5. Run the base's root merge checks the changed paths select, on a
//    detached checkout of the merge commit; a failure passes only when the
//    override's reason names it (`passChecks`). Run the base's validators on
//    an item's approval (`validate`).
// 6. Read everything again on fresh refs: the branch, the base and the
//    checkouts must be what was judged, and the change rules hold again.
// 7. Move the base with one Git push into this repository, leased on the
//    commit judged, which Git applies to a clean checkout of the base itself
//    (`move`). Delete the merged branch where nothing would be stranded, and
//    every other landed Atelier branch no checkout has out (`afterMerge`).
//    Only an Atelier branch is ever deleted.
//
// A refusal writes nothing, so the base is as it was and a later attempt
// starts from scratch. Run again after an interruption, it reads only where
// the base is: at the judged commit it merges again, holding the merged
// commit it cleans up, anywhere else its reread refuses.
import { Effect } from "effect"
import {
  type BranchChanges,
  type Condition,
  type Overridden,
  Refused,
  SKIP_BY_TRAILER,
  SKIP_TRAILER,
  type Session,
  type Settlement,
  branchChanges,
  changeConditions,
  deliveryKind,
  disagreements,
  isRule,
  itemScope,
  mergeGate,
  oneLine,
  openSession,
  override,
  parseFindings,
  parseReview,
  parseReviewName,
  passChecks,
  planGate,
  proposalGate,
  PROJECT_FILE,
  readAt,
  resolveBase,
  refusal,
  refuseUnfinished,
  takenFrom,
  validateRecord,
} from "@atelier/core"
import { Git, GitError, type PullRequest, pathNames, treeFiles } from "@atelier/core"
import { validate, validateTask } from "@atelier/workflow"
import { type CheckOutcome, runSelection, commonDir } from "./checks.ts"
import { readablePolicy } from "./forecast.ts"
import { type Gone, catalogIn, problemLine, selectFor } from "./components.ts"
import { documentLine, documentProblems } from "./documents.ts"
import { afterMerge } from "./prune.ts"
import { sweep } from "./worktrees.ts"
import { Locked, withLock } from "./lock.ts"
import { forgetLanded, recordLanded } from "./landed.ts"
import { type ForgeOptions, type Forged, LOCKED_ANSWER, NotYet, ask, catchUp, ciNow, ciStops, closeDropped, deleteRemoteBranch, droppedAtLanding, fetchBranch, fetchBranches, forgeMerge, forgeOf, pullRequest, pullRequestText, until, waitForCi } from "./forge.ts"
import { pushBranch } from "./push.ts"
import { inTheWay } from "./checkout.ts"

export interface MergeOptions extends ForgeOptions {
  /** The branch to merge; the checkout's when absent. */
  readonly branch?: string
  /** `ATELIER_SKIP`'s reason, if any. */
  readonly skip?: string
  /** The environment trust for one process is read from, as in CI. */
  readonly env?: Readonly<Record<string, string | undefined>>
  /** For tests: run between the checks and the reread, as a thread acting meanwhile would. */
  readonly afterChecks?: () => void | Promise<void>
  /** For tests: run after the final reread and the merge commit, just before the base moves. */
  readonly beforeMove?: () => void | Promise<void>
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
  /** Base components the merged tree no longer declares by name, whose checks did not run. */
  readonly gone: readonly Gone[]
  readonly overridden?: Overridden
  /** With a forge, the pull request it merged. */
  readonly pull?: PullRequest
  /** What the cleanup did and left. */
  readonly cleanup: readonly string[]
  readonly said: string
}

export type MergeError = Refused | NotYet | GitError | Locked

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
function message(c: BranchChanges, title: string, base: string, outcomes: readonly CheckOutcome[], skipped: readonly string[], gone: readonly Gone[], passed: Overridden | null): string {
  const lines: string[] = []
  if (c.kind === "item") lines.push(`Merge ${c.id}: ${title}`, "", `Merges branch ${c.branch} into ${base}, where its record reads as done.`)
  else lines.push(`Merge ${c.branch}`, "", `Merges record changes on ${c.branch} into ${base}; every record of the merged tree is valid.`)
  const ok = outcomes.filter((o) => o.passed)
  const failed = outcomes.filter((o) => !o.passed && !o.notRun)
  const notRun = outcomes.filter((o) => o.notRun)
  if (ok.length) lines.push("These merge checks passed on this tree:", ...ok.map((o) => `- ${o.id}`))
  if (failed.length) lines.push("These merge checks failed on this tree, and ATELIER_SKIP passed them (see Atelier-Skip):", ...failed.map((o) => `- ${o.id} (${o.how})`))
  if (notRun.length) lines.push("These merge checks did not run, since their component's setup failed:", ...notRun.map((o) => `- ${o.id} (${o.notRun} failed)`))
  if (skipped.length) lines.push("These merge checks were skipped, since no path they watch changed:", ...skipped.map((id) => `- ${id}`))
  if (gone.length) lines.push("These components left the merged tree, so their merge checks did not run:", ...gone.map((g) => `- ${g.name} (${g.dir}/)`))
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
    // Nobody holds a backlog branch, so the thread merging it answers for it.
    let holder: string | null = s.caller
    let title = ""
    if (c.kind === "item") {
      const id = c.id!
      // The gate's own override is not used: one override covers every rule of this merge.
      const g = mergeGate({ ...s, skip: undefined }, id)
      for (const x of g.conditions) if (!conditions.some((y) => y.message === x.message)) conditions.push(x)
      const i = s.work.item(id)
      if (i) ({ mission, lead, holder } = itemScope(s, i))
      title = i?.dir.item.title ?? ""
    } else if (c.kind === "mission") {
      const id = c.id!
      const m = s.work.mission(id)
      mission = id
      lead = m?.dir.mission.lead ?? null
      const planners = m?.dir.mission.planners ?? []
      // A plan with no lead yet is its planners' to answer for, not whichever thread merges it.
      holder = planners.includes(s.caller) ? s.caller : (planners.at(-1) ?? null)
      if (s.caller !== "human" && !planners.includes(s.caller) && lead !== s.caller)
        conditions.push(refusal("not holder", "planner", `${c.branch} is mission ${id}'s branch: one of its planners${lead ? `, its lead` : ""} or the human merges it`))
      conditions.push(...proposalGate(s, id).conditions)
    }
    // An agreed plan changes only by an amendment on a backlog branch, which needs its own review.
    const amended = yield* planGate(s, c.branch)
    if (amended.tip !== c.head) conditions.push(refusal("moved", "planner", `${c.branch} moved while its plan changes were read`))
    for (const x of amended.conditions) if (!conditions.some((y) => y.message === x.message)) conditions.push(x)
    // On a branch in no led mission, a rule about a mission's work, such as a plan it amends or a mission's item it closes after a claim, is that mission's lead's to pass, not the holder's. With two such leads neither answers for the other's: the branch is split.
    if (lead === null) {
      const touched = [
        ...amended.amendments.filter((a) => a.standing.requirements.length).map((a) => a.mission),
        ...c.records.filter((r) => r.missions.length && changeConditions({ ...c, code: [], records: [r] }, config.baseBranch).length).flatMap((r) => r.missions),
      ]
      const led = [...new Set(touched)].flatMap((id) => {
        const by = s.work.mission(id)?.dir.mission.lead
        return by ? [{ id, by }] : []
      })
      const answers = led.find((m) => m.by !== s.caller) ?? led[0]
      if (answers) ({ id: mission, by: lead } = answers)
    }
    conditions.push(...(yield* unfinished(s.git, config.baseBranch, c.branch)))
    for (const w of yield* checkoutsOf(s.git, c.branch)) {
      const d = yield* dirt(w.path)
      if (d.length) conditions.push(refusal("dirty", "implementer", `the checkout ${w.path} of ${c.branch} holds uncommitted work (${d.join(", ")}): commit it or put it away, since the merge takes only what is committed`))
    }
    return { conditions, title, scope: { caller: s.caller, mission, lead, holder } }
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
 * Moves `base` from `from`, the commit every check judged, to `to`, with
 * one Git command: a push into this repository of `to` to the base's ref,
 * leased on `from`, with `receive.denyCurrentBranch=updateInstead` given to
 * the receiving side only, so no stored setting changes. Git then does
 * what merge would otherwise have to: the lease is the compare-and-swap, so
 * a base that moved refuses; the push names the base's ref, so a checkout
 * that switched to another branch is never moved; and a checkout that has
 * the base out is updated by Git itself, only when it is clean, the push
 * being refused otherwise with the base unchanged. No hook runs.
 */
function move(git: Git, base: string, from: string, to: string, beforeMove?: () => void | Promise<void>) {
  return Effect.gen(function* () {
    const ref = `refs/heads/${base}`
    if (beforeMove) yield* Effect.promise(async () => beforeMove())
    const blocking = yield* inTheWay(git, base, from, to)
    if (blocking.length)
      return yield* no(refusal("dirty", "implementer", `the checkout that has ${base} out holds ${blocking.join(", ")}, untracked or ignored, where the merge brings files, and moving ${base} would overwrite them: move them aside, then run the merge again`))
    const r = yield* git.exec([
      "-c",
      "core.hooksPath=/dev/null",
      "push",
      "--quiet",
      "--porcelain",
      "--no-verify",
      "--receive-pack=git -c receive.denyCurrentBranch=updateInstead -c core.hooksPath=/dev/null receive-pack",
      `--force-with-lease=${ref}:${from}`,
      ".",
      `${to}:${ref}`,
    ])
    if (r.code === 0) return
    const why = (new TextDecoder().decode(r.stdout) + r.stderr)
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && l !== "Done" && !l.startsWith("To ") && !l.startsWith("remote:") && !l.startsWith("error: failed to push"))
      .join("; ")
    const now = yield* git.ref(ref)
    if (now !== from) return yield* no(refusal("moved", "implementer", `${base} is no longer at ${from.slice(0, 12)}, where the merge was judged (${why}): nothing was merged; run the merge again`))
    return yield* no(refusal("dirty", "implementer", `Git would not update the checkout that has ${base} out, so ${base} was left at ${from.slice(0, 12)} (${why}): commit or put away what is there, then run the merge again`))
  })
}

/** The merged tree of `head` into `base`, or the paths that conflict. */
export function mergeTree(git: Git, base: string, head: string) {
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

/**
 * Has the forge merge `pull`, the pull request of the judged head, with the
 * merge's message, then brings this clone up to date: the local base caught
 * up, the pull requests of items the branch dropped closed, and the merged
 * branch deleted on the forge's remote under a lease and here.
 */
function throughForge(
  g: Git,
  base: string,
  prefix: string,
  f: Forged,
  pull: PullRequest,
  changes: BranchChanges,
  text: string,
  outcomes: readonly CheckOutcome[],
  skipped: readonly string[],
  gone: readonly Gone[],
  passed: Overridden | null,
  ran: string,
  options: MergeOptions,
) {
  return Effect.gen(function* () {
    const ms = options.lockedAnswer ?? LOCKED_ANSWER
    const end = text.indexOf("\n\n")
    const subject = end < 0 ? text.trim() : text.slice(0, end).trim()
    const body = end < 0 ? "" : text.slice(end + 2).trim()
    if (options.beforeMove) yield* Effect.promise(async () => options.beforeMove!())
    const how = yield* forgeMerge(f, pull, changes.head, base, changes.branch, subject, body, ms)
    const after: string[] = []
    const caught = yield* catchUp(g, f.remote, base)
    after.push(...caught.said)
    after.push(...(yield* afterLanding(g, f, base, prefix, changes.branch, changes.head, changes.kind === "item" ? changes.id : null, ms)))
    after.push(yield* deleteRemoteBranch(g, f.remote, base, changes.branch, changes.head))
    after.push(...(yield* cleanup(g, changes.branch, changes.head, `refs/heads/${base}`)))
    return {
      action,
      branch: changes.branch,
      kind: changes.kind,
      id: changes.id,
      commit: caught.tip,
      base,
      checks: outcomes,
      skipped,
      gone,
      ...(passed ? { overridden: passed } : {}),
      pull,
      cleanup: after,
      said: `${ran}\nThe forge merged pull request #${pull.number}${pull.url ? ` (${pull.url})` : ""} of ${changes.branch} into ${base}${how === "merged late" ? ", as it said once asked again" : ""}.`,
    } satisfies Merged
  })
}

/** Merges the branch in the checkout at `dir` (or `options.branch`) into the base, as `caller`. */
export function merge(dir: string, caller: string, options: MergeOptions = {}): Effect.Effect<Merged, MergeError | unknown> {
  const git = new Git(dir)
  return Effect.gen(function* () {
    // With a forge, the branch is pushed, its pull request found or opened and CI waited for before the lock, which would otherwise hold up every other merge for minutes; everything is read again under it.
    const pre = yield* beforeLock(dir, caller, options)
    return yield* withLock(git, land(dir, caller, options, pre), options.lockWait)
  })
}

/**
 * Closes the pull requests of the items the merge of `head` dropped, as the
 * landing merge on the forge's fetched base shows them: the same on the first
 * attempt and on a rerun after a kill. Nothing is closed until a merge of
 * `head` is on the forge's base.
 */
function afterLanding(g: Git, f: Forged, base: string, prefix: string, branch: string, head: string, own: string | null, ms: number) {
  return Effect.gen(function* () {
    const forgeBase = yield* g.ref(`refs/remotes/${f.remote}/${base}`)
    if (!forgeBase) return [`Closed no dropped item's pull request: this clone has no ${f.remote}/${base}.`]
    // Only a merge commit on the forge's base with the head as a later parent says what landed; a base that does not hold the head has none.
    const dropped = yield* droppedAtLanding(g, head, forgeBase, own, prefix)
    if (dropped === null) return [`Closed no dropped item's pull request: no merge commit of ${head.slice(0, 12)} is on ${f.remote}/${base} to read the drops from.`]
    return yield* closeDropped(f, dropped, base, branch, ms)
  })
}

/** Whether two readings of the forge name the same repository, remote and CI workflow. */
/**
 * Fetches, by name, the owner branch of each item `c` closes, so the gate
 * sees one started in another clone; a refusal when the forge's remote
 * cannot be read, since an unread branch never passes the close.
 */
function fetchOwners(g: Git, remote: string, c: BranchChanges, prefix: string) {
  const owners = c.records.filter((r) => r.kind === "item" && r.owner.kind !== "this branch" && r.fork === "open" && r.raw === "done").map((r) => prefix + r.id)
  return fetchBranches(g, remote, owners).pipe(
    Effect.map((failed) =>
      failed ? refusal("forge", "implementer", `${c.branch} closes ${owners.join(", ")}, whose branches could not be read from ${remote} (${failed}), so whether another clone has started them cannot be told: nothing was merged; run the merge again`) : null,
    ),
  )
}

const ITEM_PATH = /^\.atelier\/items\/([^/]+)\/item\.md$/
const REVIEW_PATH = /^\.atelier\/(?:items|missions)\/[^/]+\/reviews\/([^/]+)\.md$/

/**
 * What the merged tree does to the records the merge changes: each is read
 * as pre-commit reads it, findings included, and each settlement of a
 * deferred finding that the base holds stays as it is. Two clones that
 * settle one finding conflict on its line (atelier-kv6l); resolving that by
 * keeping both lines, or by replacing the landed one, refuses here.
 */
function recordsKept(g: Git, baseTip: string, tree: string, changed: readonly { path: string; utf8: boolean }[], branch: string, base: string) {
  return Effect.gen(function* () {
    const out: Condition[] = []
    for (const { path, utf8 } of changed) {
      if (!utf8 || !path.startsWith(".atelier/")) continue
      const after = yield* g.file(tree, path)
      if (after !== undefined) {
        try {
          validateRecord(path, after)
        } catch (e) {
          out.push(refusal("invalid records", "implementer", `merged into ${base}, ${branch} leaves ${path} unreadable: ${(e as Error).message}`))
          continue
        }
      }
      // An item filed from a finding lands only with that finding taken into it: a take that lost a conflict leaves its item behind.
      const from = after !== undefined && ITEM_PATH.test(path) && (yield* g.file(baseTip, path)) === undefined ? takenFrom(after) : null
      if (from) {
        const { finding, review } = from
        const number = Number(finding!.slice(finding!.lastIndexOf(".") + 1))
        const text = yield* g.file(tree, review!)
        const rm = text === undefined ? null : REVIEW_PATH.exec(review!)
        let settlement: Settlement | null = null
        try {
          settlement = rm ? (parseFindings(review!, parseReviewName(rm[1]!), parseReview(review!, text!).body).find((x) => x.name.number === number)?.settlement ?? null) : null
        } catch {}
        const id = ITEM_PATH.exec(path)![1]!
        if (!(settlement?.kind === "taken" && settlement.item === id))
          out.push(refusal("settled", "implementer", `${branch} files ${id} from deferred finding ${finding}, which the merged ${review} does not mark taken into ${id}: the finding was settled elsewhere, so remove ${id} from ${branch}`))
      }
      const m = REVIEW_PATH.exec(path)
      const before = m ? yield* g.file(baseTip, path) : undefined
      if (!m || before === undefined) continue
      const read = (text: string) => {
        try {
          return parseFindings(path, parseReviewName(m[1]!), parseReview(path, text).body)
        } catch {
          return null
        }
      }
      const now = after === undefined ? [] : (read(after) ?? [])
      for (const f of read(before) ?? []) {
        if (!f.settlement) continue
        const same = now.find((x) => x.name.number === f.name.number)
        if (JSON.stringify(same?.settlement ?? null) !== JSON.stringify(f.settlement))
          out.push(refusal("settled", "implementer", `${branch} changes the settlement of finding ${f.name.number} in ${path}, which ${base} holds: a finding is settled once, so bring ${branch} up to date and keep ${base}'s line`))
      }
    }
    return out
  })
}

const sameForge = (a: Forged, b: Forged) => a.remote === b.remote && a.workflow === b.workflow && a.repo.host === b.repo.host && a.repo.slug === b.repo.slug

/** What a merge through a forge found before the lock: the forge, and for a branch not landed yet its head, pull request and what an override passed of CI. */
interface BeforeLock {
  readonly forged: Forged
  readonly head: string | null
  readonly pull: PullRequest | null
  readonly ciPassed: Overridden | null
}

/**
 * The forge's half before the lock: fetch the forge's base, judge the
 * branch's gate, push the branch without forcing, find or open its pull
 * request, and wait for CI on its head. Nothing in this clone but the
 * fetched refs changes, and a refusal here merges nothing. Null without a
 * forge.
 */
function beforeLock(dir: string, caller: string, options: MergeOptions) {
  return Effect.gen(function* () {
    const first = yield* openSession(dir, caller, { skip: options.skip, env: options.env })
    const config = first.view.config
    if (config.forgeRemote === null) return null
    const reach = yield* forgeOf(first.git, config, options.forge)
    const base = config.baseBranch
    const fetched = yield* fetchBranch(first.git, reach.remote, base)
    if (fetched) return yield* no(refusal("forge", "implementer", `${base} could not be fetched from ${reach.remote}, so where the forge's base is cannot be read (${fetched}): run the merge again`))
    const s = yield* openSession(dir, caller, { skip: options.skip, env: options.env })
    const g = s.git
    // The forge and its CI policy are the fetched base's, never the configuration read before the fetch.
    if (s.view.config.forgeRemote === null) return null
    const f = yield* forgeOf(g, s.view.config, options.forge)
    if (f.remote !== reach.remote || s.view.config.baseBranch !== base)
      return yield* no(refusal("moved", "implementer", `the forge's ${base} names another forge or base than this clone's did: nothing was merged; run the merge again`))
    const none: BeforeLock = { forged: f, head: null, pull: null, ciPassed: null }
    // Whatever is not an Atelier branch, or already landed, is said under the lock.
    const branch = options.branch ?? s.checkout.branch
    if (!branch || branch === base) return none
    const head = yield* g.ref(`refs/heads/${branch}`)
    if (!head || !(yield* deliveryKind(g, s.view, branch, head)) || (yield* g.isAncestor(head, s.view.baseTip))) return none
    if ((yield* g.ref(`refs/remotes/${f.remote}/${base}`)) !== s.view.baseTip)
      return yield* no(refusal("moved", "implementer", `this clone's ${base} has commits ${f.remote}/${base} does not hold, and the forge merges onto its own: bring ${base} back to ${f.remote}/${base}, landing those commits through their own branches, and merge again`))
    let changes = yield* branchChanges(g, s.view, branch, head)
    // An item this branch closes may have started in another clone: its branch is read from the forge before the gate judges the close.
    const failed = yield* fetchOwners(g, f.remote, changes, s.view.config.branchPrefix)
    if (failed) return yield* no(failed)
    const judgedOn = yield* openSession(dir, caller, { skip: options.skip, env: options.env })
    changes = yield* branchChanges(g, judgedOn.view, branch, head)
    const judged = yield* gate(judgedOn, changes)
    const scope = { ...judged.scope, reason: options.skip }
    const o = override(scope, judged.conditions)
    if ("refused" in o) return yield* no(...o.refused)
    const merged = yield* mergeTree(g, s.view.baseTip, head)
    if (merged.tree === null)
      return yield* no(refusal("conflict", "implementer", `${branch} conflicts with ${base} in ${merged.conflicts.join(", ")}: merge ${base} into it, resolve, commit, and merge again`))
    const signed = yield* ask(() => f.forge.signedIn(until(f.repo, LOCKED_ANSWER)))
    if (!signed.ok) return yield* no(refusal("forge", "human", `the forge cannot be reached as this thread: ${signed.error}`))
    const pushed = yield* pushBranch(g, f.remote, branch, head)
    if (!pushed.pushed)
      return yield* no(refusal("behind", "implementer", `${branch} could not be pushed to ${f.remote} without forcing (${pushed.reason}): bring in what the forge's copy holds (git merge ${f.remote}/${branch}), and merge again`))
    yield* g.exec(["update-ref", `refs/remotes/${f.remote}/${branch}`, head])
    const text = pullRequestText(branch, changes.id, judged.title, base, changes.kind)
    const pull = yield* pullRequest(f, branch, base, text.title, text.body, LOCKED_ANSWER)
    options.say?.(`Pushed ${branch} at ${head.slice(0, 12)} to ${f.remote}; its pull request is #${pull.number}${pull.url ? ` (${pull.url})` : ""}.`)
    // Only an item's branch brings code, so only it waits for CI; records are judged on the merged tree.
    const ciPassed = changes.kind === "item" && f.workflow ? yield* waitForCi(f, g, branch, head, scope, options) : null
    return { forged: f, head, pull, ciPassed } satisfies BeforeLock
  })
}

function land(dir: string, caller: string, options: MergeOptions, pre: BeforeLock | null) {
  return Effect.gen(function* () {
    // With a forge, its base is read as the forge has it now: one that merged meanwhile, by this merge killed after the forge's merge included, reads as landed.
    if (pre) {
      const fetched = yield* fetchBranch(new Git(dir), pre.forged.remote, (yield* resolveBase(new Git(dir))).branch)
      if (fetched) return yield* no(refusal("forge", "implementer", `the base could not be fetched from ${pre.forged.remote} (${fetched}): run the merge again`))
    }
    const s = yield* openSession(dir, caller, { skip: options.skip, env: options.env })
    const g = s.git
    const config = s.view.config
    const base = config.baseBranch
    const baseRef = `refs/heads/${base}`
    // Under the lock, what a killed merge left is removed or finished first.
    yield* sweep(g, yield* commonDir(g))
    if ((config.forgeRemote === null) !== (pre === null) || (pre && config.forgeRemote !== pre.forged.remote))
      return yield* no(refusal("moved", "implementer", `${base}'s configuration changed its forge while the merge waited: nothing was merged; run the merge again`))
    // The forge and its CI policy come from the base just fetched; one that changed since the wait refuses, so a new requirement is never judged by the old.
    const f = pre ? yield* forgeOf(g, config, options.forge) : null
    if (pre && f && !sameForge(pre.forged, f))
      return yield* no(refusal("moved", "implementer", `${base}'s forge configuration changed while the merge waited${pre.forged.workflow !== f.workflow ? ` (its CI workflow is now ${f.workflow ?? "none"}, not ${pre.forged.workflow ?? "none"})` : ""}: nothing was merged; run the merge again`))
    // With no forge the merge lands on the local base, which must then be the base judged: a remote's copy can be ahead of it.
    if (!f && (yield* g.ref(baseRef)) !== s.view.baseTip)
      return yield* no(refusal("moved", "implementer", `this clone's ${base} lacks commits ${s.view.base!.remote}/${base} holds at ${s.view.baseTip.slice(0, 12)}: bring ${base} up to date with it, and merge again`))
    const branch = options.branch ?? s.checkout.branch
    if (!branch || branch === base) return yield* no(refusal("branch", "implementer", `name an Atelier branch to merge; ${branch ?? "a detached HEAD"} is not one`))
    const head = yield* g.ref(`refs/heads/${branch}`)
    if (!head) return yield* no(refusal("branch", "implementer", `this clone has no local branch ${branch}`))
    // Only an Atelier branch is merged or cleaned up: any other branch is left as it is, even one the base holds.
    const kind = yield* deliveryKind(g, s.view, branch, head)
    if (!kind) return yield* no(refusal("branch", "implementer", `${branch} is not an Atelier branch: an item's or a mission's holding its record, or ${config.branchPrefix}backlog/<slug>`))
    // Landed already, as after an interruption between the move and the cleanup.
    if (yield* g.isAncestor(head, s.view.baseTip)) {
      const after: string[] = []
      if (f) {
        after.push(...(yield* catchUp(g, f.remote, base)).said)
        after.push(...(yield* afterLanding(g, f, base, config.branchPrefix, branch, head, kind.kind === "item" ? kind.id : null, options.lockedAnswer ?? LOCKED_ANSWER)))
        after.push(yield* deleteRemoteBranch(g, f.remote, base, branch, head))
      }
      const done = [...(yield* cleanup(g, branch, head, baseRef)), ...(yield* afterMerge(dir, options.env))]
      return { action, branch, kind: kind.kind, id: kind.id, commit: null, base, checks: [], skipped: [], gone: [], cleanup: [...after, ...done], said: `${branch} has already merged into ${base}.` } satisfies Merged
    }
    // The forge merges onto its own base, so that is the base judged: a local one ahead of it would be judged with commits the forge's merge lacks.
    if (f) {
      const theirs = yield* g.ref(`refs/remotes/${f.remote}/${base}`)
      if (theirs !== s.view.baseTip)
        return yield* no(refusal("moved", "implementer", `this clone's ${base} is at ${s.view.baseTip.slice(0, 12)}, which ${f.remote}/${base} (${theirs?.slice(0, 12) ?? "missing"}) does not hold, and the forge merges onto its own: bring ${base} back to ${f.remote}/${base}, landing those commits through their own branches, and merge again`))
    }
    // What waited for CI is what merges.
    if (pre && (pre.head !== head || !pre.pull))
      return yield* no(refusal("moved", "implementer", `${branch} moved to ${head.slice(0, 12)} while the merge waited for the forge${pre.head ? ` on ${pre.head.slice(0, 12)}` : ""}: nothing was merged; run the merge again`))
    const changes = yield* branchChanges(g, s.view, branch, head)
    const judged = yield* gate(s, changes)
    // With a forge the base's checkout is not merged into, only brought up to date afterwards where Git can.
    const bc = f ? undefined : yield* baseCheckout(g, base)
    if (bc?.dirt.length) return yield* no(refusal("branch", "implementer", `the base's checkout ${bc.path} holds uncommitted work (${bc.dirt.join(", ")}), which moving ${base} there would disturb: commit or put it away`))
    const scope = { ...judged.scope, reason: options.skip }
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
    const changed = yield* g.changedPaths(s.view.baseTip, tree)
    const kept = yield* recordsKept(g, s.view.baseTip, tree, changed, branch, base)
    if (kept.length) return yield* no(...kept)

    // The checks are the base's, read at its tip: a branch that edits them changes what judges later work, never itself.
    const mergePolicy = readablePolicy(s.view.project)
    if ("unreadable" in mergePolicy) return yield* no(refusal("invalid input", "human", `none of the base's checks is skipped and nothing merges: ${mergePolicy.unreadable}`))
    // Every merge validates what the merged tree and the base tip declare: what is not valid refuses, never selects nothing.
    const files = treeFiles(g, tree, `on ${branch} merged into ${base}`)
    const declares = yield* catalogIn(g, mergePolicy.project, files, options.env ?? process.env)
    const selection = yield* selectFor(g, mergePolicy, declares, changed)
    if ("invalid" in selection)
      return yield* no(
        ...selection.problems.map((p) =>
          selection.invalid === "merged"
            ? refusal("invalid input", "implementer", `merged into ${base}, ${branch} leaves components or merge checks that are not valid: ${problemLine(p)}`)
            : refusal("invalid input", "human", `${base}'s components are not valid, so which component checks run cannot be told: ${problemLine(p)}`),
        ),
      )
    // An `atelier.ts` Git contradicts would stop every command in every clone, this one's cleanup included. A deliberate rename is a rule to pass, before any check runs.
    const renames = disagreements(selection.config, s.view.base!).map((d) =>
      refusal("renames base", "implementer", `merged into ${base}, ${branch} leaves an ${PROJECT_FILE} that names ${d.names} as ${d.what}, and ${d.by} is ${d.git}, so every command would refuse until \`${d.fix}\` is run in each clone; a deliberate rename passes with a reason`),
    )
    // By what the merged tree itself declares, so a branch that adds a document is held to it, and one that takes a document and its declaration away is not.
    const documents = (declares && "catalog" in declares ? yield* documentProblems(files, declares) : []).map((p) =>
      refusal("documents", "implementer", `merged into ${base}, ${branch} leaves a declared document that does not hold: ${documentLine(p)}`),
    )
    const left = override(scope, [...renames, ...documents])
    if ("refused" in left) return yield* no(...left.refused)
    // Only an item's branch brings code, so only it runs the checks; a records branch is judged by its records.
    const runs = changes.kind === "item"
    const skipped = runs ? selection.skipped : []
    const gone = runs ? selection.gone : []
    const parents = ["-p", s.view.baseTip, "-p", head]
    const trial = (yield* g.text(["commit-tree", tree, ...parents, "-m", `Merge ${branch} (checks)`])).trim()
    const outcomes = runs ? yield* runSelection(g, trial, selection) : []
    const failed = outcomes.filter((x) => !x.passed && !x.notRun)
    let passed = left.passed ? { ...left.passed, rules: [...(passedRules?.rules ?? []), ...left.passed.rules] } : passedRules
    if (failed.length) {
      const p = passChecks(scope, selection.identities, failed.map((f) => f.id))
      if (!p.ok)
        return yield* no(
          ...failed.map((f) => refusal("check failed", "implementer", `merge check \`${oneLine(f.id)}\`${f.id !== f.run ? ` (${f.run})` : ""} failed on the merged tree: ${f.how}${f.tail ? `\n${f.tail}` : ""}`)),
          ...p.conditions.filter((c) => !(c.kind === "refused" && c.reason === "check failed")),
        )
      if (p.passed) passed = { rules: [...(passed?.rules ?? []), ...p.passed.rules], reason: p.passed.reason, by: p.passed.by }
    }
    if (changes.kind === "item") {
      const task = yield* Effect.result(validateTask(s, changes.id!))
      if (task._tag === "Failure") {
        if (task.failure instanceof GitError) return yield* Effect.fail(task.failure)
        // The lead or the human merged it past review, so no verdict exists for
        // a validator to judge. In a project with none nothing would run; a
        // project's validator still refuses it, since it is not a rule.
        if (!passedRules || s.view.project.handlers.includes("validate")) return yield* no(refusal("validator", "implementer", task.failure.message))
      } else {
        const v = yield* validate(g, s.view.project, options.env ?? process.env, task.success)
        if (!v.passed)
          return yield* no(...v.problems.map((p) => refusal("validator", v.refused === "untrusted" || v.refused === "base" ? "human" : "implementer", `${p.source}: ${p.message}`)))
      }
    }

    if (options.afterChecks) yield* Effect.promise(async () => options.afterChecks!())

    // Everything again, on fresh refs: nothing judged may have moved, and the
    // change rules hold on what other threads have done meanwhile.
    if (f) {
      const fetched = yield* fetchBranch(g, f.remote, base)
      if (fetched) return yield* no(refusal("forge", "implementer", `${base} could not be fetched again from ${f.remote} (${fetched}): nothing was merged; run the merge again`))
      const owners = yield* fetchOwners(g, f.remote, changes, config.branchPrefix)
      if (owners) return yield* no(owners)
    }
    const again = yield* openSession(dir, caller, { skip: options.skip, env: options.env })
    const nowHead = yield* g.ref(`refs/heads/${branch}`)
    const moved: string[] = []
    if (nowHead !== head) moved.push(`${branch} moved to ${nowHead?.slice(0, 12) ?? "nothing"} after it was judged at ${head.slice(0, 12)}`)
    if (again.view.baseTip !== s.view.baseTip) moved.push(`${base} moved to ${again.view.baseTip.slice(0, 12)} after the merge was built on ${s.view.baseTip.slice(0, 12)}`)
    const bcNow = f ? undefined : yield* baseCheckout(g, base)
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

    const notRun = outcomes.filter((x) => x.notRun)
    const ran = outcomes.length
      ? `${outcomes.filter((x) => x.passed).length} of ${outcomes.length} merge checks passed${failed.length ? `; ${failed.map((f) => f.id).join(", ")} failed and the override passed ${failed.length === 1 ? "it" : "them"}` : ""}${notRun.length ? `; ${notRun.map((x) => x.id).join(", ")} did not run, since a setup failed` : ""}.`
      : selection.skipped.length || selection.gone.length
        ? "No merge check watches what changed."
        : `${PROJECT_FILE} names no merge check.`
    const undeclared = gone.map((x) => `\nIt did not run component \`${x.name}\`'s ${x.checks} merge ${x.checks === 1 ? "check" : "checks"}: the merged tree no longer declares component \`${x.name}\`, which ${base} has in ${x.dir}/.`).join("")
    if (f && pre?.pull) {
      // CI must still count for the head as it is now, read once under the lock.
      if (changes.kind === "item" && f.workflow) {
        const state = yield* ciNow(f, g, branch, head, options.lockedAnswer ?? LOCKED_ANSWER)
        const ci = ciStops(state, f.workflow, head, scope)
        if (ci.stop !== null) return yield* Effect.fail(ci.stop)
        if (ci.passed) passed = { rules: [...(passed?.rules ?? []), ...ci.passed.rules], reason: ci.passed.reason, by: ci.passed.by }
      }
      const m = yield* throughForge(g, base, config.branchPrefix, f, pre.pull, changes, message(changes, judged.title, base, outcomes, skipped, gone, passed), outcomes, skipped, gone, passed, `${ran}${undeclared}`, options)
      // After the catch-up, so the base the landed branches are judged against holds this merge where Git could bring it in.
      return { ...m, cleanup: [...m.cleanup, ...(yield* afterMerge(dir, options.env))] } satisfies Merged
    }
    const commit = (yield* g.text(["commit-tree", tree, ...parents], message(changes, judged.title, base, outcomes, skipped, gone, passed))).trim()
    // Recorded before the base moves, so a merge that lands is always one the pre-push hook lets a base with no forge publish; one that does not land is taken back.
    yield* recordLanded(g, commit)
    const landing = yield* Effect.result(move(g, base, s.view.baseTip, commit, options.beforeMove))
    if (landing._tag === "Failure") {
      yield* forgetLanded(g, commit).pipe(Effect.ignore)
      return yield* Effect.fail(landing.failure)
    }
    const done = [...(yield* cleanup(g, branch, head, baseRef)), ...(yield* afterMerge(dir, options.env))]
    return {
      action,
      branch,
      kind: changes.kind,
      id: changes.id,
      commit,
      base,
      checks: outcomes,
      skipped,
      gone,
      ...(passed ? { overridden: passed } : {}),
      cleanup: done,
      said: `${ran}${undeclared}\nMerged ${branch} into ${base} at ${commit.slice(0, 12)}.`,
    } satisfies Merged
  })
}
