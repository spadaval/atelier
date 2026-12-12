// The forge's half of `merge` (atelier-00p7): the repository on the forge,
// CI on the branch's head, the forge's merge of the pull request and what
// its refusals mean, and bringing this clone up to date afterwards. Ported
// from crates/atelier-cli/src/merge.rs and cleanup.rs, and
// docs/design.md (The forge, After the merge).
//
// Nothing the forge says is trusted past what it answers: an answer that
// cannot be read, or a state this code does not know, is a refusal or a
// wait, never a pass.
import { Data, Effect } from "effect"
import {
  type CiRun,
  type Condition,
  type Config,
  type Forge,
  ForgeError,
  type ForgeRepository,
  Git,
  GitError,
  GitHubForge,
  type MergeState,
  type OverrideScope,
  type Overridden,
  type PullRequest,
  Refused,
  githubRepository,
  readAt,
  namedChecks,
  oneLine,
  override,
  refusal,
  runFinished,
  runPassed,
  runRunning,
} from "@atelier/core"
import { type Pushed, pushBranch } from "./push.ts"
import { inTheWay } from "./checkout.ts"

const action = "merge"

/**
 * The forge or CI is not ready yet: a run to finish, a review or check the
 * base's protection wants, a branch to bring up to date, or an answer the
 * forge has not given. Nothing was merged, and the same merge run again
 * later may land. The CLI exits 3.
 */
export class NotYet extends Data.TaggedError("NotYet")<{ readonly action: string; readonly conditions: readonly Condition[] }> {
  constructor(conditions: readonly Condition[]) {
    super({ action, conditions })
  }
  override get message() {
    return `\`${this.action}\` did not merge yet; nothing changed.\n${this.conditions.map((c) => `- ${c.message}`).join("\n")}`
  }
}

/** How long `merge` waits for CI before the lock: under the 10 minutes a harness such as Claude Code allows a command in the foreground. */
export const CI_WAIT = 9 * 60_000
/** How often it asks the forge while it waits. */
export const CI_POLL = 15_000
/** How long the forge has to answer under the lock, where it holds up every other merge. */
export const LOCKED_ANSWER = 60_000

/** How a merge reaches its forge: tests pass a forge over a controlled transport and short waits. */
export interface ForgeOptions {
  /** The forge; GitHub through `gh` when absent. */
  readonly forge?: Forge
  /** How long to wait for CI before the lock, in milliseconds. */
  readonly ciWait?: number
  /** How often to ask the forge while waiting, in milliseconds. */
  readonly ciPoll?: number
  /** How long one answer may take under the lock, in milliseconds. */
  readonly lockedAnswer?: number
  /** Where progress is told, such as the pull request found and the wait for CI. */
  readonly say?: (line: string) => void
}

/** The forge as one merge reaches it. */
export interface Forged {
  readonly forge: Forge
  readonly repo: ForgeRepository
  /** The Git remote the forge's branches are pushed to and fetched from. */
  readonly remote: string
  /** The CI workflow an item's merge waits for; none when the configuration names none. */
  readonly workflow: string | null
}

const fails = (...conditions: Condition[]) => Effect.fail(new Refused(action, conditions))
const waits = (...conditions: Condition[]) => Effect.fail(new NotYet(conditions))
const forgeSays = (e: unknown) => (e instanceof ForgeError ? e.message : e instanceof Error ? e.message : String(e))

/** Asks the forge, with its error as a value. */
export function ask<A>(f: () => Promise<A>): Effect.Effect<{ ok: true; value: A } | { ok: false; error: string; reason: ForgeError["reason"] | "unreachable" }> {
  return Effect.promise(() => f().then((value) => ({ ok: true as const, value }), (e) => ({ ok: false as const, error: forgeSays(e), reason: e instanceof ForgeError ? e.reason : ("unreachable" as const) })))
}

/**
 * The forge the base's configuration names: GitHub alone is known, and its
 * repository is the one the forge remote's URL names, as configured, before
 * `insteadOf` rewrites it for the transport.
 */
export function forgeOf(git: Git, config: Config, forge?: Forge): Effect.Effect<Forged, Refused | GitError> {
  return Effect.gen(function* () {
    const remote = config.forgeRemote!
    if (config.forgeProvider !== "github")
      return yield* fails(refusal("forge", "human", `${config.slug}'s forge is \`${config.forgeProvider}\`, which atelier-next does not know: only github is, so nothing was merged`))
    const configured = yield* git.exec(["config", "--get", `remote.${remote}.url`])
    let url = configured.code === 0 ? new TextDecoder().decode(configured.stdout).trim() : ""
    if (!url && (remote.includes(":") || remote.includes("/"))) url = remote
    if (!url) return yield* fails(refusal("forge", "human", `the forge remote ${remote} is not a Git remote here: add it with git remote add ${remote} <url>`))
    const named = githubRepository(url)
    if (!named) return yield* fails(refusal("forge", "human", `the forge remote ${remote} has URL ${url}, which names no GitHub repository`))
    return { forge: forge ?? new GitHubForge(), repo: named, remote, workflow: config.ciWorkflow }
  })
}

/** `repo` with every call on it ended `ms` from now. */
export const until = (repo: ForgeRepository, ms: number): ForgeRepository => ({ ...repo, deadline: Date.now() + ms })

/** Fetches `branch` from `remote` into its tracking ref; the error's text when it cannot. */
export function fetchBranch(git: Git, remote: string, branch: string): Effect.Effect<string | null, GitError> {
  return git.exec(["fetch", "--quiet", "--no-tags", remote, `+refs/heads/${branch}:refs/remotes/${remote}/${branch}`]).pipe(Effect.map((r) => (r.code === 0 ? null : r.stderr.trim() || `git fetch exited ${r.code}`)))
}

/**
 * Brings this clone's tracking copy of each named branch to what `remote`
 * holds now, by name and never by pattern: fetched where the remote has the
 * branch, and the tracking ref removed where it has none. Nothing on the
 * remote changes. The error's text when the remote cannot be read.
 */
export function fetchBranches(git: Git, remote: string, branches: readonly string[]): Effect.Effect<string | null, GitError> {
  return Effect.gen(function* () {
    if (!branches.length) return null
    const listed = yield* git.exec(["ls-remote", "--heads", remote, ...branches.map((b) => `refs/heads/${b}`)])
    if (listed.code !== 0) return listed.stderr.trim() || `git ls-remote exited ${listed.code}`
    const there = new Set(
      new TextDecoder()
        .decode(listed.stdout)
        .split("\n")
        .map((l) => l.split("\t")[1] ?? ""),
    )
    const present = branches.filter((b) => there.has(`refs/heads/${b}`))
    for (const b of branches) if (!present.includes(b)) yield* git.exec(["update-ref", "-d", `refs/remotes/${remote}/${b}`])
    if (!present.length) return null
    const r = yield* git.exec(["fetch", "--quiet", "--no-tags", remote, ...present.map((b) => `+refs/heads/${b}:refs/remotes/${remote}/${b}`)])
    return r.code === 0 ? null : r.stderr.trim() || `git fetch exited ${r.code}`
  })
}

// ------------------------------------------------------------------ CI

/** Where CI stands for one head. */
export type CiState =
  | { readonly kind: "passed"; readonly run: CiRun }
  | { readonly kind: "failed"; readonly run: CiRun }
  /** No counting run has finished, or a later one still runs; `run` is the latest that counts, if any. */
  | { readonly kind: "pending"; readonly run: CiRun | null }
  /** The forge's runs could not be read. */
  | { readonly kind: "unreadable"; readonly error: string }

const RECORD_DIRS = [".atelier/items/", ".atelier/missions/"]

/**
 * Whether a run on `commit` counts for `head` (atelier-hlvq): it ran on the
 * head itself, or on an earlier commit of it that differs from the head only
 * in item and mission records, which no CI job reads. A commit this clone
 * does not have never counts.
 */
export function countsFor(git: Git, head: string, commit: string, known: Map<string, boolean>): Effect.Effect<boolean, GitError> {
  return Effect.gen(function* () {
    const seen = known.get(commit)
    if (seen !== undefined) return seen
    let counts = commit === head
    if (!counts && /^[0-9a-f]{40,64}$/.test(commit) && (yield* git.commit(commit)) === commit && (yield* git.isAncestor(commit, head))) {
      const changed = yield* git.changedPaths(commit, head)
      counts = changed.every((p) => p.utf8 && RECORD_DIRS.some((d) => p.path.startsWith(d)))
    }
    known.set(commit, counts)
    return counts
  })
}

/**
 * Judges `runs` for `head`: of the runs that count, the latest to pass or
 * fail decides, unless a later one is still running after a failure; with
 * none finished, CI is pending.
 */
export function judgeCi(git: Git, runs: readonly CiRun[], head: string, known = new Map<string, boolean>()): Effect.Effect<CiState, GitError> {
  return Effect.gen(function* () {
    const counting: CiRun[] = []
    for (const run of runs) if (yield* countsFor(git, head, run.headSha, known)) counting.push(run)
    const timeless = counting.find((r) => Number.isNaN(Date.parse(r.createdAt)))
    if (timeless) return { kind: "unreadable", error: `run ${timeless.id} has no readable time, so the runs cannot be ordered` } as const
    counting.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id - b.id)
    let latest = -1
    for (let i = counting.length - 1; i >= 0; i--)
      if (runFinished(counting[i]!)) {
        latest = i
        break
      }
    if (latest >= 0 && runPassed(counting[latest]!)) return { kind: "passed", run: counting[latest]! } as const
    if (latest >= 0 && !counting.slice(latest + 1).some(runRunning)) return { kind: "failed", run: counting[latest]! } as const
    return { kind: "pending", run: counting.at(-1) ?? null } as const
  })
}

/** CI as the forge has it now for `branch` at `head`. */
export function ciNow(f: Forged, git: Git, branch: string, head: string, ms: number, known = new Map<string, boolean>()): Effect.Effect<CiState, GitError> {
  return Effect.gen(function* () {
    const runs = yield* ask(() => f.forge.branchRuns(until(f.repo, ms), f.workflow!, branch))
    if (!runs.ok) return { kind: "unreadable", error: runs.error } as const
    return yield* judgeCi(git, runs.value, head, known)
  })
}

const short = (sha: string) => sha.slice(0, 12)
const runWords = (run: CiRun) => `run ${run.id} on ${short(run.headSha)}${run.url ? ` (${run.url})` : ""}`

/**
 * What `state` means for the merge of `head`: null when CI passed, or when
 * the override's reason names the workflow (`<workflow>: <why>`) and its
 * caller may pass a rule, with what it passed; else a refusal for a failure
 * and a wait for a pending run. An unreadable forge is a wait no override
 * passes.
 */
export function ciStops(state: CiState, workflow: string, head: string, scope: OverrideScope): { stop: null; passed: Overridden | null } | { stop: Refused | NotYet } {
  if (state.kind === "passed") return { stop: null, passed: null }
  if (state.kind === "unreadable") return { stop: new NotYet([refusal("forge", "implementer", `the forge's CI runs of ${workflow} could not be read (${state.error}): run the merge again`)]) }
  const message =
    state.kind === "failed"
      ? `CI ${workflow} failed on ${short(head)}: ${runWords(state.run)} concluded ${state.run.conclusion}; fix the branch and push it, or name ${workflow} in the lead's ATELIER_SKIP reason`
      : state.run
        ? `CI ${workflow} has not finished on ${short(head)}: ${runWords(state.run)} is ${state.run.status}; run the merge again once it ends`
        : `CI ${workflow} has no run on ${short(head)} yet, nor on an earlier commit it differs from only in records; run the merge again once the forge starts one`
  const condition = refusal("ci", "lead", message, true)
  const id = oneLine(workflow)
  if (scope.reason !== undefined) {
    const o = override(scope, [condition])
    if ("passed" in o && namedChecks(scope.reason, [id]).has(id)) return { stop: null, passed: o.passed && { ...o.passed, rules: [`CI ${id} ${state.kind === "failed" ? "failed" : "had not passed"} on ${short(head)}`] } }
    if ("refused" in o) return { stop: new Refused(action, o.refused) }
    return { stop: new Refused(action, [condition, refusal("not a rule", "lead", `ATELIER_SKIP's reason does not name \`${id}\`, so it does not pass CI: write "${id}: <why>" in the reason`)]) }
  }
  return { stop: state.kind === "failed" ? new Refused(action, [condition]) : new NotYet([condition]) }
}

/**
 * Waits for CI on `branch` at `head`, asking every `poll` until `wait` has
 * passed. Ends at the first judgment that is not a wait, and in a wait once
 * the time is up.
 */
export function waitForCi(f: Forged, git: Git, branch: string, head: string, scope: OverrideScope, options: ForgeOptions): Effect.Effect<Overridden | null, Refused | NotYet | GitError> {
  return Effect.gen(function* () {
    const wait = options.ciWait ?? CI_WAIT
    const poll = options.ciPoll ?? CI_POLL
    const deadline = Date.now() + wait
    const known = new Map<string, boolean>()
    options.say?.(`Waiting up to ${Math.round(wait / 1000)} seconds for CI ${f.workflow} on ${short(head)}.`)
    for (;;) {
      const left = deadline - Date.now()
      const state = yield* ciNow(f, git, branch, head, Math.max(1, Math.min(left, LOCKED_ANSWER)), known)
      const judged = ciStops(state, f.workflow!, head, scope)
      if (judged.stop === null) return judged.passed
      if (judged.stop instanceof Refused) return yield* Effect.fail(judged.stop)
      const now = deadline - Date.now()
      if (now <= poll) return yield* Effect.fail(judged.stop)
      yield* Effect.sleep(poll)
    }
  })
}

// --------------------------------------------------- the pull request

/** The open pull request of `branch` into `base`, opened with `title` and `body` when there is none. */
export function pullRequest(f: Forged, branch: string, base: string, title: string, body: string, ms: number): Effect.Effect<PullRequest, Refused> {
  return Effect.gen(function* () {
    const repo = until(f.repo, ms)
    const found = yield* ask(() => f.forge.openPullRequest(repo, branch, base))
    if (!found.ok) return yield* fails(refusal("forge", "implementer", `the forge could not say whether ${branch} has a pull request: ${found.error}`))
    if (found.value) return found.value
    const made = yield* ask(() => f.forge.createPullRequest(repo, branch, base, title, body))
    if (!made.ok) return yield* fails(refusal("forge", "implementer", `the forge would not open a pull request for ${branch}: ${made.error}`))
    return made.value
  })
}

/** The pull request's title and body for `branch`. */
export function pullRequestText(branch: string, id: string | null, title: string, base: string, kind: "item" | "mission" | "backlog"): { title: string; body: string } {
  if (kind === "item") return { title: `${id}: ${title}`, body: `Item ${id}, on branch ${branch}. \`atelier merge\` merges it into ${base} once it is approved and its checks pass.` }
  return { title: `Records: ${branch}`, body: `Record changes on ${branch}. \`atelier merge\` merges them into ${base} once every record of the merged tree is valid.` }
}

/**
 * Has the forge merge pull request `pull` of `head` with `subject` and
 * `body`. When it will not, where the pull request stands says why: merged
 * after all (an answer that came too late), a head that moved, a conflict,
 * or something to wait for. Anything else refuses.
 */
export function forgeMerge(f: Forged, pull: PullRequest, head: string, base: string, branch: string, subject: string, body: string, ms: number): Effect.Effect<"merged" | "merged late", Refused | NotYet> {
  return Effect.gen(function* () {
    const asked = yield* ask(() => f.forge.mergePullRequest(until(f.repo, ms), pull.number, head, subject, body))
    // A command that succeeded may only have queued the merge or enabled auto-merge; only the forge saying it merged at the judged head counts.
    if (asked.ok) {
      const after = yield* ask(() => f.forge.mergeState(until(f.repo, ms), pull.number))
      if (!after.ok) return yield* waits(refusal("forge", "implementer", `the forge accepted the merge of pull request #${pull.number}, but where it stands could not be read (${after.error}): run the merge again, which reads the forge's ${base} first`))
      if (after.value.state === "MERGED" && after.value.head === head) return "merged" as const
      if (after.value.state === "OPEN" && after.value.head === head)
        return yield* waits(refusal("forge", "implementer", `the forge accepted pull request #${pull.number} but has not merged it yet, as with a merge queue or auto-merge: run the merge again once it lands, which then only cleans up`))
      return yield* why(after.value, "the forge accepted the merge")
    }
    const state = yield* ask(() => f.forge.mergeState(until(f.repo, ms), pull.number))
    if (!state.ok)
      return yield* fails(refusal("forge", "implementer", `the forge did not merge pull request #${pull.number} (${asked.error}), and where it stands could not be read (${state.error}): run the merge again, which reads the forge's ${base} first`))
    return yield* why(state.value, asked.error)
  })

  function why(s: MergeState, error: string): Effect.Effect<"merged late", Refused | NotYet> {
    const at = `pull request #${pull.number}${pull.url ? ` (${pull.url})` : ""}`
    if (s.state === "MERGED" && s.head === head) return Effect.succeed("merged late" as const)
    if (s.state === "MERGED")
      return fails(refusal("moved", "implementer", `the forge says ${at} merged with its head at ${short(s.head || "an unknown commit")}, not at ${short(head)}, which this merge judged, so it cannot tell what landed: run the merge again, which reads where the forge's ${base} is`))
    if (s.head !== head)
      return fails(refusal("moved", "implementer", `the forge's ${branch} is at ${short(s.head || "nothing")}, not ${short(head)}, which was judged: nothing was merged; push or fetch it and run the merge again`))
    if (s.state !== "OPEN") return fails(refusal("forge", "implementer", `${at} is ${s.state}, so the forge will not merge it: reopen it and run the merge again`))
    switch (s.mergeStateStatus) {
      case "DIRTY":
        return fails(refusal("conflict", "implementer", `${at} does not merge cleanly into ${f.remote}'s ${base}, which has moved since: merge ${f.remote}/${base} into ${branch}, resolve, push, and run the merge again`))
      case "BEHIND":
        return waits(refusal("behind", "implementer", `the forge will not merge ${at} until ${branch} is up to date with ${base}, as its protection requires: merge ${f.remote}/${base} into ${branch}, push, and run the merge again`))
      case "UNKNOWN":
        return waits(refusal("forge", "implementer", `the forge is still working out whether ${at} can merge: run the merge again`))
      case "BLOCKED":
        return waits(refusal("forge", "lead", `the forge will not merge ${at} yet: ${blocked(s.reviewDecision)} (${error})`))
    }
    if (s.reviewDecision === "REVIEW_REQUIRED" || s.reviewDecision === "CHANGES_REQUESTED") return waits(refusal("forge", "lead", `the forge will not merge ${at} yet: ${blocked(s.reviewDecision)} (${error})`))
    return fails(refusal("forge", "implementer", `the forge did not merge ${at} (mergeStateStatus ${s.mergeStateStatus || "missing"}): ${error}`))
  }
}

function blocked(review: string): string {
  if (review === "REVIEW_REQUIRED") return "a review the base's protection requires has not been given; run the merge again once it is"
  if (review === "CHANGES_REQUESTED") return "a reviewer on the forge requested changes; run the merge again once that reviewer approves"
  return "a check or review the base's protection requires has not passed; run the merge again once it does"
}

// ------------------------------------------------------- after the merge

/**
 * Brings this clone's `base` up to the forge's, once the forge has merged:
 * fetches it, then moves the local base only forward, by the same leased
 * push into this repository that a merge without a forge uses, so Git
 * updates a clean checkout of the base and refuses a changed one. Says what
 * it could not do; the merge is made either way.
 */
export function catchUp(git: Git, remote: string, base: string): Effect.Effect<{ tip: string | null; said: string[] }, GitError> {
  return Effect.gen(function* () {
    const failed = yield* fetchBranch(git, remote, base)
    if (failed) return { tip: null, said: [`Could not fetch ${base} from ${remote} (${failed}): run git fetch ${remote} ${base}, then bring ${base} up to date.`] }
    const merged = (yield* git.ref(`refs/remotes/${remote}/${base}`))!
    const local = yield* git.ref(`refs/heads/${base}`)
    if (local === merged) return { tip: merged, said: [] }
    if (local && !(yield* git.isAncestor(local, merged))) return { tip: merged, said: [`Left ${base} where it was: it has commits ${remote}/${base} lacks, so it cannot move forward to the merge.`] }
    const ref = `refs/heads/${base}`
    if (local) {
      const blocking = yield* inTheWay(git, base, local, merged)
      if (blocking.length) return { tip: merged, said: [`Left ${base} at ${short(local)}: its checkout holds ${blocking.join(", ")}, untracked or ignored, where ${remote}/${base} brings files, and catching up would overwrite them. Move them aside, then git merge --ff-only ${remote}/${base} there.`] }
    }
    const r = yield* git.exec([
      "-c",
      "core.hooksPath=/dev/null",
      "push",
      "--quiet",
      "--porcelain",
      "--no-verify",
      "--receive-pack=git -c receive.denyCurrentBranch=updateInstead -c core.hooksPath=/dev/null receive-pack",
      `--force-with-lease=${ref}:${local ?? ""}`,
      ".",
      `${merged}:${ref}`,
    ])
    if (r.code !== 0) return { tip: merged, said: [`Left ${base} at ${short(local ?? "nothing")}: Git would not bring it up to ${remote}/${base} (${r.stderr.trim() || "push refused"}). Commit or put away what its checkout holds, then git merge --ff-only ${remote}/${base} there.`] }
    return { tip: merged, said: [`Brought ${base} up to ${remote}/${base} at ${short(merged)}.`] }
  })
}

/**
 * Closes the open pull request of each item in `dropped`, which merged
 * branch `by` dropped. The forge is asked for each, whatever this clone has
 * of its branch, since another clone may have started it.
 */
export function closeDropped(f: Forged, dropped: readonly { id: string; branch: string }[], base: string, by: string, ms: number): Effect.Effect<string[]> {
  return Effect.gen(function* () {
    const said: string[] = []
    for (const d of dropped) {
      const repo = until(f.repo, ms)
      const found = yield* ask(() => f.forge.openPullRequest(repo, d.branch, base))
      if (!found.ok) {
        said.push(`Could not close the pull request of dropped ${d.id}: ${found.error}`)
        continue
      }
      if (!found.value) continue
      const pr = found.value
      const closed = yield* ask(() => f.forge.closePullRequest(repo, pr.number, `${d.id} was dropped on ${base} by the merge of ${by}.`))
      said.push(closed.ok ? `Closed pull request #${pr.number} of dropped ${d.id}.` : `Could not close pull request #${pr.number} of dropped ${d.id}: ${closed.error}`)
    }
    return said
  })
}

/**
 * Deletes `branch` on `remote`, merged at `head`, only while the remote's
 * copy is still `head` (a push lease), so a commit pushed after the merge
 * survives, and only once the forge's base, as fetched, holds `head`.
 */
export function deleteRemoteBranch(git: Git, remote: string, base: string, branch: string, head: string): Effect.Effect<string, GitError> {
  return Effect.gen(function* () {
    const forgeBase = yield* git.ref(`refs/remotes/${remote}/${base}`)
    if (!forgeBase || !(yield* git.isAncestor(head, forgeBase))) return `Kept ${branch} on ${remote}: ${remote}/${base} does not hold ${short(head)} yet.`
    const r = yield* git.exec(["-c", "core.hooksPath=/dev/null", "push", "--quiet", "--porcelain", "--no-verify", `--force-with-lease=refs/heads/${branch}:${head}`, remote, `:refs/heads/${branch}`])
    if (r.code === 0) {
      yield* git.exec(["update-ref", "-d", `refs/remotes/${remote}/${branch}`])
      return `Deleted ${branch} on ${remote}.`
    }
    const out = new TextDecoder().decode(r.stdout) + r.stderr
    if (/remote ref does not exist|unable to delete '[^']*': remote ref does not exist/.test(out)) return `${branch} was already deleted on ${remote}.`
    return `Kept ${branch} on ${remote}: it is no longer at ${short(head)}, or the remote refused (${r.stderr.trim() || "push refused"}).`
  })
}

// ------------------------------------------------------------- submit

/** What sharing a branch with the forge did. */
export interface Shared {
  readonly pushed: Pushed
  /** The branch's pull request, found or opened; null when there is none to show. */
  readonly pull: PullRequest | null
  /** Why there is no pull request, when one was wanted. */
  readonly problem: string | null
}

/**
 * `submit`'s half on the forge: pushes `branch` at `head` to the forge's
 * remote without forcing, then finds or opens its pull request, so review
 * and CI see the same commit. A failure is said, and leaves the submit
 * standing.
 */
export function share(git: Git, config: Config, branch: string, head: string, text: { title: string; body: string }, forge?: Forge): Effect.Effect<Shared, GitError> {
  return Effect.gen(function* () {
    const remote = config.forgeRemote!
    const pushed = yield* pushBranch(git, remote, branch, head)
    if (!pushed.pushed) return { pushed, pull: null, problem: null }
    const f = yield* Effect.result(forgeOf(git, config, forge))
    if (f._tag === "Failure") {
      if (f.failure instanceof GitError) return yield* Effect.fail(f.failure)
      return { pushed, pull: null, problem: f.failure.conditions.map((c) => c.message).join("; ") }
    }
    const pull = yield* Effect.result(pullRequest(f.success, branch, config.baseBranch, text.title, text.body, LOCKED_ANSWER))
    if (pull._tag === "Failure") return { pushed, pull: null, problem: pull.failure.conditions.map((c) => c.message).join("; ") }
    return { pushed, pull: pull.success, problem: null }
  })
}

/**
 * The items whose drop reached the forge's base with the merge of `head`,
 * read from that merge itself: the commit on `baseTip`'s history that has
 * `head` as a later parent, and each item it changes that is dropped there
 * and was not on its first parent. Read again on a rerun, so a merge killed
 * before closing their pull requests still closes them. Never `own`, the
 * branch's own record. Null when no such merge is found, as after a squash.
 */
export function droppedAtLanding(git: Git, head: string, baseTip: string, own: string | null, prefix: string): Effect.Effect<{ id: string; branch: string }[] | null, GitError> {
  return Effect.gen(function* () {
    const lines = (yield* git.text(["rev-list", "--ancestry-path", "--parents", `${head}..${baseTip}`])).split("\n").filter(Boolean)
    const landing = lines.map((l) => l.split(" ")).find((c) => c.slice(2).includes(head))
    if (!landing) return null
    const [merge, before] = landing as [string, string]
    const ids = new Set<string>()
    for (const p of yield* git.changedPaths(before, merge)) {
      const m = /^\.atelier\/items\/([^/]+)\//.exec(p.path)
      if (m && p.utf8 && m[1] !== own) ids.add(m[1]!)
    }
    const out: { id: string; branch: string }[] = []
    for (const id of [...ids].sort()) {
      const status = (at: string) => readAt(git, at, { kind: "items", id }).pipe(Effect.map((s) => s.items.get(id)?.item.status ?? null))
      if ((yield* status(merge)) === "dropped" && (yield* status(before)) !== "dropped") out.push({ id, branch: `${prefix}${id}` })
    }
    return out
  })
}
