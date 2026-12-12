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
import { type CheckOutcome, ChecksUnreadable, parsePolicy, runSelection, commonDir } from "./checks.ts"
import { type Gone, problemLine, select } from "./components.ts"
import { afterMerge } from "./prune.ts"
import { sweep } from "./worktrees.ts"
import { Locked, withLock } from "./lock.ts"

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
  /** Base components the merged tree no longer holds by name, whose checks did not run. */
  readonly gone: readonly Gone[]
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
  if (gone.length) lines.push("These components left the merged tree, so their merge checks did not run:", ...gone.map((g) => `- ${g.name} (${g.descriptor})`))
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
    yield* sweep(g, yield* commonDir(g))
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
      const done = [...(yield* cleanup(g, branch, head, baseRef)), ...(yield* afterMerge(dir))]
      return { action, branch, kind: kind.kind, id: kind.id, commit: null, base, checks: [], skipped: [], gone: [], cleanup: done, said: `${branch} has already merged into ${base}.` } satisfies Merged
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
    const mergePolicy = yield* Effect.try({ try: () => parsePolicy(configText), catch: (e) => (e instanceof ChecksUnreadable ? new Refused(action, [refusal("invalid input", "human", `the base's merge checks cannot be read, so none is skipped and nothing merges: ${e.message}`)]) : e) })
    const changed = yield* g.changedPaths(s.view.baseTip, tree)
    // Every merge validates the merged tree's descriptors, and with components on reads the base tip's: what is not valid refuses, never selects nothing.
    const selection = yield* select(g, mergePolicy, s.view.baseTip, tree, changed)
    if ("invalid" in selection)
      return yield* no(
        ...selection.problems.map((p) =>
          selection.invalid === "merged"
            ? refusal("invalid input", "implementer", `merged into ${base}, ${branch} leaves component descriptors or merge checks that are not valid: ${problemLine(p)}`)
            : refusal("invalid input", "human", `${base}'s component descriptors are not valid, so which component checks run cannot be told: ${problemLine(p)}`),
        ),
      )
    // Only an item's branch brings code, so only it runs the checks; a records branch is judged by its records.
    const runs = changes.kind === "item"
    const skipped = runs ? selection.skipped : []
    const gone = runs ? selection.gone : []
    const parents = ["-p", s.view.baseTip, "-p", head]
    const trial = (yield* g.text(["commit-tree", tree, ...parents, "-m", `Merge ${branch} (checks)`])).trim()
    const outcomes = runs ? yield* runSelection(g, trial, selection) : []
    const failed = outcomes.filter((x) => !x.passed && !x.notRun)
    let passed = passedRules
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

    const commit = (yield* g.text(["commit-tree", tree, ...parents], message(changes, judged.title, base, outcomes, skipped, gone, passed))).trim()
    yield* move(g, base, s.view.baseTip, commit, options.beforeMove)
    const done = [...(yield* cleanup(g, branch, head, baseRef)), ...(yield* afterMerge(dir))]
    const notRun = outcomes.filter((x) => x.notRun)
    const ran = outcomes.length
      ? `${outcomes.filter((x) => x.passed).length} of ${outcomes.length} merge checks passed${failed.length ? `; ${failed.map((f) => f.id).join(", ")} failed and the override passed ${failed.length === 1 ? "it" : "them"}` : ""}${notRun.length ? `; ${notRun.map((x) => x.id).join(", ")} did not run, since a setup failed` : ""}.`
      : selection.skipped.length || selection.gone.length
        ? "No merge check watches what changed."
        : mergePolicy.components
          ? "No merge check is configured."
          : `${CONFIG_PATH} names no merge check.`
    const left = gone.map((x) => `\nIt did not run component \`${x.name}\`'s ${x.checks} merge ${x.checks === 1 ? "check" : "checks"}: the merged tree no longer holds component \`${x.name}\` at ${x.descriptor}.`).join("")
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
      said: `${ran}${left}\nMerged ${branch} into ${base} at ${commit.slice(0, 12)}.`,
    } satisfies Merged
  })
}
