// `prune` and the cleanup after a merge: the local checkouts and branches of
// work that has landed, which pile up in a clone where every thread works in
// a checkout of its own. Ported from crates/atelier-cli/src/prune.rs and
// docs/design.md (`atelier prune`).
//
// `prune` only says what it would do. With `apply` it removes, under the
// merge lock, the clean checkouts of landed Atelier branches, the clean
// detached checkouts at commits the base holds, the checkouts killed merges
// left, and the landed local branches those removals free. It keeps the main
// and current checkouts, locked ones, those of the harness (T3 Code's) and
// caches, those a process is using or Git is in the middle of an operation
// in, and any holding work no commit has, ignored local files such as `.env`
// included. Build output Git ignores goes with its checkout.
//
// After a merge only branches go: a landed Atelier branch no checkout has out
// is deleted, and no user's checkout is touched.
import { Effect } from "effect"
import { ConfigError, Git, GitError, type RepositoryView, named, openRepository, statusOnBase } from "@atelier/core"
import { commonDir } from "./checks.ts"
import { Locked, withLock } from "./lock.ts"
import { type Checkout, type Final, checkouts, dirt, isDir, isMergeCheckout, leftovers, operationUnderWay, processesIn, real, removeCheckout, reservedBranches, sweep, within } from "./worktrees.ts"

export interface PruneOptions {
  /** Remove what the preview lists; otherwise change nothing. */
  readonly apply?: boolean
  /** The directory the command was run from, which is never removed (default: the process's). */
  readonly cwd?: string
  /** The home directory whose harness and cache checkouts are never removed (default: `HOME`); none protects every checkout. */
  readonly home?: string | undefined
  /** How long `apply` waits for a merge's lock, in milliseconds. */
  readonly lockWait?: number
  /** For tests: run just before a judged checkout is checked again and removed, as a thread acting meanwhile would. */
  readonly beforeRemove?: (path: string) => void
  /** For tests: run just before a judged branch is checked again and deleted. */
  readonly beforeDelete?: (branch: string) => void
}

/** One checkout: removed (or, in a preview, would be), or kept with why. */
export interface PrunedCheckout {
  readonly path: string
  readonly removed: boolean
  readonly kept?: string
}

/** One local branch: deleted (or, in a preview, would be), or kept with why. */
export interface PrunedBranch {
  readonly branch: string
  readonly deleted: boolean
  readonly kept?: string
}

export interface Pruned {
  readonly action: "prune"
  /** Whether anything was removed, or this is the preview. */
  readonly applied: boolean
  readonly worktrees: readonly PrunedCheckout[]
  readonly branches: readonly PrunedBranch[]
  readonly said: string
}

/** `prune --apply` was refused, and nothing changed. */
export class PruneRefused extends Error {
  readonly _tag = "PruneRefused"
}

export type PruneError = GitError | ConfigError | Locked | PruneRefused

/** The second parent of each merge on the base's first-parent line: the tips that landed by merge. */
function mergeParents(git: Git, tip: string): Effect.Effect<Set<string>, GitError> {
  return git.text(["log", "--first-parent", "--merges", "--format=%P", tip]).pipe(Effect.map((out) => new Set(out.split("\n").flatMap((l) => l.split(" ")[1] ?? []))))
}

/**
 * Whether `branch`, at `tip`, has landed: the base holds its tip, and its
 * name says whose it is and the base shows that work finished. An item's or
 * a mission's branch landed when the base's record is done or dropped (a
 * started item there reads as done); a backlog branch when its tip was a
 * merge's second parent. Any other branch, the base's (whatever its name), a
 * symbolic one and the harness's `t3/` branches never land here.
 */
function landed(view: RepositoryView, parents: Set<string>, branch: string, tip: string, merged: boolean): boolean {
  if (!merged || branch === view.config.baseBranch || branch.startsWith("t3/")) return false
  const n = named(view.config, branch)
  if (!n) return false
  if (n.kind === "backlog") return tip !== view.baseTip && parents.has(tip)
  const item = view.items.find((l) => l.id === n.id)?.base
  if (item) return ["done", "dropped"].includes(statusOnBase(item.item.status))
  const mission = view.missions.find((l) => l.id === n.id)?.base
  return mission !== undefined && ["done", "dropped"].includes(mission.mission.status)
}

interface Evidence {
  readonly view: RepositoryView
  readonly git: Git
  /** Whether the local base branch holds a commit, true when it has none or is the base read. */
  readonly held: (commit: string) => Effect.Effect<boolean, GitError>
  readonly common: string
  /** Each local branch with its tip and whether it landed. */
  readonly branches: Map<string, { tip: string; landed: boolean }>
  readonly root: string | undefined
  readonly invoking: string | undefined
  readonly home: string | undefined
  /** The processes working in each checkout, or undefined when the host cannot tell. */
  readonly using: Map<string, number[]> | undefined
}

function readEvidence(dir: string, cwd: string, home: string | undefined, paths: (git: Git) => Effect.Effect<string[], GitError>) {
  return Effect.gen(function* () {
    const view = yield* openRepository(dir)
    const git = new Git(dir)
    const common = yield* commonDir(git)
    const parents = yield* mergeParents(git, view.baseTip)
    // The base is read as every command reads it: the forge's copy when the local branch lags it. A
    // merge whose catch-up left the local base behind keeps its branch for the rerun that finishes
    // it, so work counts as landed only once the local base holds it too (atelier-00p7's catch-up).
    const local = yield* git.ref(`refs/heads/${view.config.baseBranch}`)
    const held = (commit: string) => (local && local !== view.baseTip ? git.isAncestor(commit, local) : Effect.succeed(true))
    const branches = new Map<string, { tip: string; landed: boolean }>()
    for (const r of yield* git.refs(null, view.baseTip)) {
      const branch = r.name.slice("refs/heads/".length)
      branches.set(branch, { tip: r.tip, landed: landed(view, parents, branch, r.tip, r.merged && (yield* held(r.tip))) })
    }
    const top = yield* git.text(["rev-parse", "--show-toplevel"]).pipe(Effect.orElseSucceed(() => ""))
    return {
      view,
      git,
      held,
      common,
      branches,
      root: real(top.trim()),
      invoking: real(cwd),
      home,
      using: processesIn(yield* paths(git)),
    } satisfies Evidence
  })
}

/** Whether `path` is where the harness or a cache keeps checkouts, which only their owner removes. */
function protectedPlace(path: string, home: string | undefined): boolean {
  if (!home) return true
  return [".t3/worktrees", ".cache"].some((d) => {
    const place = `${home.replace(/\/+$/, "")}/${d}`
    const resolved = real(place)
    return within(path, place) || (resolved !== undefined && within(path, resolved))
  })
}

/**
 * The final word on the user checkout `w`, from one read of it (`Final`):
 * why it stays, or the instruction to remove it, `--force` only for tracked
 * files that are missing when nothing else is unsaved. `using` is the
 * processes working in each checkout, read for this judgment.
 */
function judge(e: Evidence, w: Checkout, main: boolean, using: Map<string, number[]> | undefined): Effect.Effect<Final, GitError> {
  return Effect.gen(function* () {
    if (main) return { kept: "main checkout" }
    if ((e.root !== undefined && w.path === e.root) || (e.invoking !== undefined && within(e.invoking, w.path))) return { kept: "current checkout" }
    if (w.locked !== null) return { kept: `locked worktree${w.locked ? ` (${w.locked})` : ""}` }
    if (within(w.path, e.common)) return { kept: "a private checkout of another Atelier command" }
    if (protectedPlace(w.path, e.home)) return { kept: "protected checkout location" }
    if (!isDir(w.path)) return { kept: "unavailable checkout" }
    if (real(w.path) !== w.path) return { kept: "worktree path has moved" }
    const g = new Git(w.path)
    const top = yield* g.exec(["rev-parse", "--show-toplevel"])
    const itsCommon = yield* commonDir(g).pipe(Effect.orElseSucceed(() => ""))
    if (top.code !== 0 || real(new TextDecoder().decode(top.stdout).trim()) !== w.path || real(itsCommon) !== real(e.common)) return { kept: "registration does not match checkout" }
    if (w.branch !== null) {
      const b = e.branches.get(w.branch)
      if (!b?.landed || b.tip !== w.head) return { kept: `branch ${w.branch} has no landing evidence` }
    } else if (!w.detached || !w.head || !(yield* e.git.isAncestor(w.head, e.view.baseTip)) || !(yield* e.held(w.head))) return { kept: "HEAD is outside the base history" }
    if (!using) return { kept: "this host cannot tell whether a process is using it" }
    const pids = using.get(w.path)
    if (pids?.length) return { kept: `in use by process ${pids.slice(0, 3).join(", ")}${pids.length > 3 ? " and others" : ""}` }
    const op = yield* operationUnderWay(w.path)
    if (op) return { kept: `Git operation in progress (${op})` }
    const d = yield* dirt(w.path)
    if (d.unsaved.length) return { kept: d.unsaved.join(", ") }
    return { force: d.missing.length ? 1 : 0 }
  })
}

/**
 * Judges the checkout at `w.path` once more, from its registration, its
 * processes and its files as they are now, just before it is removed: the
 * last judgment, which alone says whether and how it goes. It must still be
 * at the commit and branch first judged. A window of a few Git commands
 * remains between this read and Git's removal.
 */
function last(e: Evidence, w: Checkout, main: boolean): Effect.Effect<Final, GitError> {
  return Effect.gen(function* () {
    const now = (yield* checkouts(e.git)).find((x) => x.path === w.path)
    if (!now) return { kept: "its registration changed during inspection" }
    if (now.head !== w.head || now.branch !== w.branch) return { kept: "checkout moved during inspection" }
    return yield* judge(e, now, main, processesIn([w.path]))
  })
}

const failure = (e: unknown) => (e instanceof GitError ? e.message : e instanceof Error ? e.message : String(e))

function inventory(dir: string, options: PruneOptions, apply: boolean) {
  return Effect.gen(function* () {
    const cwd = options.cwd ?? process.cwd()
    const home = "home" in options ? options.home : process.env.HOME
    const e = yield* readEvidence(dir, cwd, home, (git) => checkouts(git).pipe(Effect.map((ws) => ws.map((w) => w.path))))
    if (apply && !e.view.base?.anchored)
      return yield* Effect.fail(
        new PruneRefused(
          `\`prune --apply\` refused; nothing changed.\nNothing outside the branches names ${e.view.config.baseBranch} as the base, so whether a branch landed cannot be trusted: set it with git config atelier.base ${e.view.config.baseBranch}, or fetch a remote whose default branch names it.`,
        ),
      )
    const lines: string[] = []
    const worktrees: PrunedCheckout[] = []
    const held = reservedBranches(e.common)

    // The checkouts killed merges left, judged by what Git shows of them now.
    const trees = yield* checkouts(e.git)
    const protect = [e.invoking, e.root].filter((p): p is string => p !== undefined)
    if (apply) lines.push(...(yield* sweep(e.git, e.common, protect, options.beforeRemove)))
    else
      for (const l of yield* leftovers(e.git, e.common, protect)) {
        const kept = "kept" in l ? l.kept : undefined
        worktrees.push({ path: l.path, removed: !kept, ...(kept ? { kept } : {}) })
        lines.push(kept ? `Keep worktree ${l.path}, which a killed merge left: ${kept}.` : `Would remove worktree ${l.path}, which a killed merge left.`)
      }

    for (const [i, w] of trees.entries()) {
      if (isMergeCheckout(w, e.common)) continue
      const judged: Final = yield* judge(e, w, i === 0, e.using).pipe(Effect.catch((x) => Effect.succeed({ kept: failure(x) })))
      let kept = "kept" in judged ? judged.kept : undefined
      if (!kept && apply) {
        options.beforeRemove?.(w.path)
        const final: Final = yield* last(e, w, i === 0).pipe(Effect.catch((x) => Effect.succeed({ kept: failure(x) })))
        if ("kept" in final) kept = final.kept
        else kept = yield* removeCheckout(e.git, w.path, final.force).pipe(
          Effect.as(undefined),
          Effect.catch((x) => Effect.succeed(failure(x))),
        )
      }
      if (kept) {
        if (w.branch) held.add(w.branch)
        worktrees.push({ path: w.path, removed: false, kept })
        lines.push(`Keep worktree ${w.path}: ${kept}.`)
      } else {
        worktrees.push({ path: w.path, removed: true })
        lines.push(`${apply ? "Removed" : "Would remove"} worktree ${w.path}.`)
      }
    }

    const branches = yield* deleteLanded(e, held, apply, true, options.beforeDelete)
    for (const b of branches) lines.push(b.kept ? `Keep branch ${b.branch}: ${b.kept}.` : `${apply ? "Deleted" : "Would delete"} landed local branch ${b.branch}.`)
    if (!apply && (worktrees.some((w) => w.removed) || branches.some((b) => b.deleted))) lines.push("Run `atelier-next prune --apply` to remove them.")
    if (!lines.length) lines.push("Nothing to prune.")
    return { action: "prune", applied: apply, worktrees, branches, said: lines.join("\n") } satisfies Pruned
  })
}

/**
 * The local branches: each landed one that nothing holds is deleted (with
 * `apply`), and every other is kept with why. A branch is deleted only
 * while still at the tip judged, and only when no checkout has it out at
 * that moment, since `update-ref` does not ask.
 */
function deleteLanded(e: Evidence, held: Set<string>, apply: boolean, sayKept: boolean, before?: (branch: string) => void): Effect.Effect<PrunedBranch[], GitError> {
  return Effect.gen(function* () {
    const out: PrunedBranch[] = []
    for (const [branch, { tip, landed }] of e.branches) {
      let kept = held.has(branch) ? "checked out" : !landed ? "no evidence of a landed Atelier branch" : undefined
      if (!kept && apply) {
        before?.(branch)
        if ((yield* checkouts(e.git)).some((w) => w.branch === branch) || reservedBranches(e.common).has(branch)) kept = "checked out"
        else {
          const r = yield* e.git.exec(["update-ref", "--no-deref", "-d", `refs/heads/${branch}`, tip])
          if (r.code !== 0) kept = r.stderr.trim() || "Git would not delete it"
        }
      }
      if (kept && !sayKept) continue
      out.push({ branch, deleted: !kept, ...(kept ? { kept } : {}) })
    }
    return out
  })
}

/**
 * `prune`: what would be removed and what is kept, with why; with `apply`,
 * removes it under the merge lock, so no merge runs meanwhile.
 */
export function prune(dir: string, options: PruneOptions = {}): Effect.Effect<Pruned, PruneError> {
  if (!options.apply) return inventory(dir, options, false)
  return withLock(new Git(dir), inventory(dir, options, true), options.lockWait)
}

/**
 * The local cleanup after a merge, under its lock: deletes each landed
 * Atelier branch that no checkout has out, and says so. No checkout is
 * removed. It never fails the merge it follows: what it cannot do is said.
 */
export function afterMerge(dir: string): Effect.Effect<string[]> {
  return Effect.gen(function* () {
    const e = yield* readEvidence(dir, process.cwd(), undefined, () => Effect.succeed([]))
    // A branch a checkout has out, or a rebase or bisect holds, is found when each is deleted.
    const deleted = yield* deleteLanded(e, new Set(), true, false)
    return deleted.map((b) => `Deleted landed local branch ${b.branch}.`)
  }).pipe(Effect.catch((x) => Effect.succeed([`Could not finish the local cleanup: ${failure(x)}`])))
}
