// The lifecycle operations that write records: plan a mission, file an
// item, record the human's go-ahead and check a plan's authorization, lead,
// claim, submit, review, verdict, respond and close. Each reads the shared
// model, decides from it alone whether the caller may act, and commits the
// record change to the right branch by compare-and-swap (`commit.ts`). Each
// refusal is a typed list of conditions that names who resolves each one.
//
// Pushing, pull requests, merge checks and the merge itself belong to the
// delivery layer (atelier-2463). It calls `mergeGate` and `authorizePlan`,
// and pushes the `Written` commit each operation returns.
import { Data, Effect } from "effect"
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import {
  type Condition,
  type Facts,
  STARTED,
  holder,
  missionUnmet,
  refusal,
  round,
  reviewing,
  unmet,
  verdictConditions,
} from "./actions.ts"
import { type Change, type Claim, type FileChange, type Written, WriteRefused, commitChange } from "./commit.ts"
import * as edit from "./edit.ts"
import { ItemFacts, type ItemDir, type MissionDir, type ReviewFile, allFindings } from "./findings.ts"
import { Git, GitError } from "./git.ts"
import { readable } from "./identity.ts"
import { allocateId, randomSuffix, takenIds } from "./ids.ts"
import * as md from "./markdown.ts"
import { Work } from "./orientation.ts"
import { endings } from "./endings.ts"
import {
  type Finding,
  type FindingName,
  type Item,
  type Read,
  type ReviewName,
  type Verdict,
  findingKey,
  parseFindingName,
  parseFindings,
  parseItem,
  parseMission,
  parseReview,
  reviewKey,
  sameFinding,
  sameReview,
} from "./records.ts"
import { amendmentVerdict, openAmendmentReview, recordAmendmentGoAhead, respondAmendment } from "./amendment.ts"
import { type GoAheadCheck, PLAN_SECTIONS, type PlanStanding, agreedStanding, proposalStanding } from "./standing.ts"
import { HUMAN, type OverrideScope, type Overridden, RULINGS_HEADING, override, withTrailers } from "./override.ts"
import { ConfigError, type RepositoryView, countedMission, missionProposed, named, openRepository, recordBranch, statusOnBase, unagreed } from "./repository.ts"

// ------------------------------------------------------------ sessions

/** An operation refused: nothing was written. Each condition names who resolves it. */
export class Refused extends Data.TaggedError("Refused")<{ readonly action: string; readonly conditions: readonly Condition[] }> {
  constructor(action: string, conditions: readonly Condition[]) {
    super({ action, conditions })
  }
  override get message() {
    return `\`${this.action}\` refused; nothing changed.\n${this.conditions.map((c) => `- ${c.message}`).join("\n")}`
  }
}

export type OperationError = Refused | WriteRefused | GitError | ConfigError

/** What an operation did: the commit it made, and what to tell the caller. */
export interface Done {
  readonly action: string
  readonly id: string
  readonly written: Written | null
  readonly said: string
  /** A task line for another thread to run, given to it alone, such as a reviewer's. */
  readonly task?: string
  /** What a dropped branch holds of other items, which its drop leaves off the base (`drop`). */
  readonly leftBehind?: readonly LeftBehind[]
  /** The rules the lead's override passed, which the commit's `Atelier-Skip` trailers record. */
  readonly overridden?: Overridden
}

/** An item a dropped branch adds or changes, which will not reach the base with it. */
export interface LeftBehind {
  readonly id: string
  readonly title: string
  /** The branch that holds it, as shown: `<remote>/<name>` for the forge's copy. */
  readonly on: string
  /** Whether the base lacks the item: filed only there. */
  readonly added: boolean
  /** The commit the branch forked from, to diff the change against. */
  readonly fork: string
  readonly paths: readonly string[]
}

/** The caller, the repository as read, and the checkout the command runs in. */
export interface Session {
  readonly git: Git
  readonly view: RepositoryView
  readonly work: Work
  readonly caller: string
  readonly checkout: { readonly root: string; readonly branch: string | null }
  readonly now: () => string
  readonly suffix: () => string
  /** The reason the caller gave to pass the rules it meets (`ATELIER_SKIP`), if any: see `override.ts`. */
  readonly skip?: string | undefined
}

export interface SessionOptions {
  readonly now?: () => string
  readonly suffix?: () => string
  readonly skip?: string | undefined
}

/** Reads the repository at `dir` for `caller`, with what each started item's branch head adds to its approval. */
export function openSession(dir: string, caller: string, options: SessionOptions = {}): Effect.Effect<Session, GitError | ConfigError | Refused> {
  return Effect.gen(function* () {
    if (!readable(caller)) return yield* new Refused("open", [refusal("invalid input", "implementer", `the identity \`${caller}\` cannot be named in a record: one line with no \`: \``)])
    const view = yield* openRepository(dir)
    const git = new Git(view.root)
    const head = yield* headConditions(git, view)
    const work = new Work(view, head, yield* goAheadChecks(git, view), yield* endings(git, view.config, view.baseTip, view.items))
    const probe = new Git(dir)
    const branch = yield* probe.exec(["symbolic-ref", "-q", "--short", "HEAD"]).pipe(Effect.map((r) => (r.code === 0 ? new TextDecoder().decode(r.stdout).trim() : null)))
    const root = (yield* probe.text(["rev-parse", "--show-toplevel"])).trim()
    return {
      git,
      view,
      work,
      caller,
      checkout: { root, branch },
      now: options.now ?? (() => new Date().toISOString()),
      suffix: options.suffix ?? randomSuffix,
      skip: options.skip,
    }
  })
}

/** For each plan not yet agreed, its go-ahead lines read against Git, so the orientation shows where its go-ahead stands. */
function goAheadChecks(git: Git, view: RepositoryView): Effect.Effect<Map<string, GoAheadCheck>, GitError> {
  return Effect.gen(function* () {
    const out = new Map<string, GoAheadCheck>()
    for (const l of view.missions) {
      const c = countedMission(l)
      if (!c || !unagreed({ proposed: missionProposed(l), dir: c.record, located: l })) continue
      out.set(l.id, yield* checkGoAhead(git, c.record.path, c.record.mission.body))
    }
    return out
  })
}

export const refuse = (action: string, ...conditions: Condition[]) => Effect.fail(new Refused(action, conditions))

/**
 * Who may depart from the process on item `i`. An item its branch takes out
 * of the mission the base has it in still answers to that mission, so its
 * holder cannot leave the mission to pass its rules.
 */
export function itemScope(s: Session, i: NonNullable<ReturnType<Session["work"]["item"]>>): Omit<OverrideScope, "reason"> {
  const mission = i.dir.item.mission ?? i.located.base?.item.mission ?? null
  return { caller: s.caller, mission, lead: mission ? (s.work.mission(mission)?.dir.mission.lead ?? null) : null, holder: i.dir.item.implementers.at(-1) ?? null }
}

/**
 * `conditions` passed by the caller's override in `scope`: what the commit's trailers record, or null when nothing was in
 * the way. Refused when the session has no reason, or the override may not
 * pass them (`override` in override.ts).
 */
export function overridden(s: Session, action: string, scope: Omit<OverrideScope, "reason">, conditions: readonly Condition[]) {
  const r = override({ ...scope, reason: s.skip }, conditions)
  return "refused" in r ? refuse(action, ...r.refused) : Effect.succeed(r.passed)
}

const passedWith = (passed: Overridden | null) => (passed ? { overridden: passed } : {})

// ----------------------------------------------- approval and the head

/** The approved requirements: what a change to them needs a new review for. */
export const REQUIREMENTS = ["Goal", md.CHECKLIST_HEADING, "Scope"] as const

/** One approved requirement of an item body, normalized for comparison. */
export function requirement(body: string, name: string): string | undefined {
  const content = name === md.CHECKLIST_HEADING ? md.checklistSection(body)?.content : md.section(body, 2, name)
  return content === undefined ? undefined : md.normalizeMarkdown(content)
}

/** The commit that first gave review `path` a verdict in `tip`'s history. */
export function verdictCommit(git: Git, tip: string, path: string): Effect.Effect<string | null, GitError> {
  return Effect.gen(function* () {
    for (const c of yield* git.commitsTouching(null, tip, path)) {
      const text = yield* git.show(c, path)
      if (text && /^verdict: (approve|changes|conditional)\s*$/m.test(text.split("\n---\n")[0] ?? "")) return c
    }
    return null
  })
}

/**
 * What an approved item's branch head adds to its approval: each approved
 * requirement (Goal, checklist, Scope) changed since the reviewed commit,
 * and each condition answered fixed in a commit that does not follow the
 * conditional verdict on this branch.
 */
export function approvalChecks(git: Git, dir: ItemDir, tip: string): Effect.Effect<Condition[], GitError> {
  return Effect.gen(function* () {
    const facts = new ItemFacts(dir)
    const approval = facts.approval()
    if (!approval) return []
    const out: Condition[] = []
    const reviewed = approval.review.commit
    const then = (yield* git.commit(reviewed)) ? yield* git.show(reviewed, dir.path) : undefined
    const changed =
      then === undefined
        ? [...REQUIREMENTS]
        : REQUIREMENTS.filter((name) => requirement(edit.bodyOf(then), name) !== requirement(dir.item.body, name))
    if (changed.length)
      out.push({
        kind: "requirements changed",
        sections: changed,
        reviewed,
        resolver: "implementer",
        decision: false,
        message:
          then === undefined
            ? `the approved commit ${reviewed.slice(0, 12)} is not in this clone, so the approved Goal, checklist and Scope cannot be compared: submit again`
            : `${changed.join(", ")} changed since the approved commit ${reviewed.slice(0, 12)}: submit again for a review of the change`,
      })
    const terms = facts.terms().filter((t) => t.answer.kind === "fixed")
    if (!terms.length) return out
    const verdict = yield* verdictCommit(git, tip, approval.path)
    for (const t of terms) {
      const named = t.answer.kind === "fixed" ? t.answer.commit : ""
      const key = findingKey(t.finding.name)
      const commit = yield* git.commit(named)
      const follows = commit !== undefined && verdict !== null && commit !== verdict && (yield* git.isAncestor(verdict, commit)) && (yield* git.isAncestor(commit, tip))
      if (!follows)
        out.push({
          kind: "fix before verdict",
          finding: key,
          commit: named,
          verdict,
          resolver: "implementer",
          decision: false,
          message: `condition ${key} is answered fixed in ${named.slice(0, 12)}, which is not a commit of this branch after the conditional verdict${verdict ? ` (${verdict.slice(0, 12)})` : ""}: fix it in a later commit and answer again`,
        })
    }
    return out
  })
}

/** `approvalChecks` of every approved item read from its own unmerged branch. */
function headConditions(git: Git, view: RepositoryView): Effect.Effect<Map<string, Condition[]>, GitError> {
  return Effect.gen(function* () {
    const out = new Map<string, Condition[]>()
    for (const l of view.items) {
      const b = l.branch
      if (!b || b.merged || !b.record || b.record.item.status !== "approved") continue
      try {
        out.set(l.id, yield* approvalChecks(git, b.record, b.tip))
      } catch {
        // A record whose findings do not read is a problem the reader reports.
      }
    }
    return out
  })
}

/**
 * Whether the approved item `id` may merge, and the conditions in its way:
 * the gate `atelier merge` asks before it pushes, waits for CI and merges.
 * It reads the item's branch as this clone has it.
 */
export function mergeGate(s: Session, id: string): { readonly ok: boolean; readonly branch: string; readonly tip: string | null; readonly approval: string | null; readonly conditions: readonly Condition[]; readonly overridden?: Overridden } {
  const branch = recordBranch(s.view.config, id)
  const i = s.work.item(id)
  const f = s.work.facts(id, s.caller)
  if (!i || !f) return { ok: false, branch, tip: null, approval: null, conditions: [refusal("not found", "planner", `no item ${id} on the base or any branch this clone has`)] }
  const conditions: Condition[] = []
  if (i.dir.item.status !== "approved") conditions.push(refusal("wrong status", "implementer", `${id} is ${i.dir.item.status.replace("_", " ")}, and only an approved item merges`))
  if (!(holder(f) === s.caller || (f.lead !== null && f.lead === s.caller)))
    conditions.push(refusal("not holder", "implementer", `${id} is held by ${holder(f) ?? "nobody"}; its holder or its mission's lead merges it`))
  if (!i.located.branch || i.located.branch.merged) conditions.push(refusal("branch", "implementer", `no unmerged branch ${branch} holds ${id}`))
  for (const x of unmet("merge", f)) if (!conditions.some((y) => y.message === x.message)) conditions.push(x)
  const approval = i.facts.approval()
  const gate = { branch, tip: i.located.branch?.tip ?? null, approval: approval ? reviewKey(approval.name) : null }
  // The lead merges past what holds it, such as a round at the cap, only on
  // the record: the merge commit carries `overridden` as its trailers.
  if (conditions.length && s.skip !== undefined) {
    const r = override({ ...itemScope(s, i), reason: s.skip }, conditions)
    if ("passed" in r && r.passed) return { ok: true, ...gate, conditions: [], overridden: r.passed }
    if ("refused" in r) return { ok: false, ...gate, conditions: r.refused }
  }
  return { ok: conditions.length === 0, ...gate, conditions }
}

// ------------------------------------------------------- where to write

export interface OnBranch {
  readonly branch: string
  /** The local tip to build on; null where only the forge's copy exists. */
  readonly expected: string | null
  /** The tip whose record is read. */
  readonly tip: string
}

/** The item's or mission's own branch, as a write builds on it here: refused when the forge's copy is ahead. */
export function ownBranch(s: Session, action: string, id: string, located: { branch?: { name: string; tip: string; remote: boolean; merged: boolean } | undefined }, allowRemoteOnly = false) {
  return Effect.gen(function* () {
    const b = located.branch
    const name = recordBranch(s.view.config, id)
    if (!b || b.merged) return yield* refuse(action, refusal("branch", "implementer", `no unmerged branch ${name} holds ${id}`))
    const local = yield* s.git.commit(`refs/heads/${name}`)
    if (b.remote && local)
      return yield* refuse(action, refusal("behind", "implementer", `the forge's ${b.name} is ahead of this clone's ${name}: bring it up to date (git merge --ff-only ${b.name} on that branch) and repeat the command`))
    if (!local && !allowRemoteOnly) return yield* refuse(action, refusal("branch", "implementer", `this clone has no local branch ${name}; check it out first`))
    // Build on the tip that was read and judged: if the branch moved since,
    // the write is refused rather than built on what nobody checked.
    return { branch: name, expected: local ? b.tip : null, tip: b.tip } satisfies OnBranch
  })
}

/** A backlog branch to write a record change tied to no item, made at the base's tip when missing. */
export function backlogBranch(s: Session, action: string, name: string) {
  return Effect.gen(function* () {
    const prefix = s.view.config.branchPrefix + "backlog/"
    if (!name.startsWith(prefix) || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name.slice(prefix.length)))
      return yield* refuse(action, refusal("invalid input", "planner", `\`${name}\` is not a backlog branch, ${prefix}<slug>`))
    const tip = yield* s.git.commit(`refs/heads/${name}`)
    if (!tip) return { branch: name, expected: null, tip: s.view.baseTip } satisfies OnBranch
    if (tip !== s.view.baseTip && (yield* s.git.isAncestor(tip, s.view.baseTip))) return yield* refuse(action, refusal("branch", "planner", `${name} has already landed on the base; name a new backlog branch`))
    return { branch: name, expected: tip, tip } satisfies OnBranch
  })
}

/**
 * `start --backlog <slug>`, the installed Rust tool's form: makes the branch
 * `backlog/<slug>` at the base's tip, with no commit, for record changes tied
 * to no item or mission. It refuses a slug that is taken here or on the
 * forge's remote. Unlike the Rust tool it pushes nothing; the branch reaches
 * the forge with `publish` or `merge`. Every operation that writes on a
 * backlog branch also makes it when missing (`--branch backlog/<slug>`).
 */
export function startBacklog(s: Session, slug: string): Effect.Effect<Done, OperationError> {
  return Effect.gen(function* () {
    const action = "start --backlog"
    const config = s.view.config
    const branch = `${config.branchPrefix}backlog/${slug}`
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return yield* refuse(action, refusal("invalid input", "planner", `\`${slug}\` is not a slug: lowercase letters and digits in words joined by single hyphens`))
    const forge = config.forgeRemote ? yield* s.git.commit(`refs/remotes/${config.forgeRemote}/${branch}`) : undefined
    if ((yield* s.git.commit(`refs/heads/${branch}`)) || forge)
      return yield* refuse(action, refusal("branch", "planner", `branch ${branch} exists ${forge ? `on ${config.forgeRemote}` : "in this clone"}: pick another slug, or work on that branch`))
    // The empty old value makes Git refuse if another thread made it since.
    const made = yield* s.git.exec(["update-ref", "-m", `atelier start --backlog ${slug}`, `refs/heads/${branch}`, s.view.baseTip, ""])
    if (made.code !== 0) return yield* refuse(action, refusal("branch", "planner", `branch ${branch} was made by another thread first: pick another slug`))
    return {
      action,
      id: branch,
      written: null,
      said: [
        `Made branch ${branch} at ${config.baseBranch}'s tip ${s.view.baseTip.slice(0, 12)}, for record changes tied to no item or mission. Nothing was pushed.`,
        `Work there (git switch ${branch}, or git worktree add <dir> ${branch}). new, set, drop, close and lead commit their change on it themselves; then run \`atelier publish\` there to land it.`,
      ].join("\n"),
    }
  })
}

/** Where a branch is: what an Atelier branch name says it is for. */
export type BranchKind = "backlog" | "item" | "mission"

/**
 * A branch that will merge, to write a record change on: a backlog branch
 * (made at the base's tip when missing), a started item's branch or a
 * mission's branch that is not dropped. Never the base, a branch already
 * landed, an item's branch once the item is done or dropped there, or a
 * local branch the forge's copy is ahead of.
 */
export function merging(s: Session, action: string, branch: string) {
  return Effect.gen(function* () {
    const config = s.view.config
    if (branch === config.baseBranch)
      return yield* refuse(action, refusal("branch", "planner", `a record change is written on a branch that will merge, never on ${config.baseBranch}: a started item's, a mission's or a backlog branch (--branch ${config.branchPrefix}backlog/<slug>)`))
    const n = named(config, branch)
    if (!n && branch.startsWith(config.branchPrefix + "backlog/")) return yield* backlogBranch(s, action, branch).pipe(Effect.as(undefined as never))
    if (!n) return yield* refuse(action, refusal("branch", "planner", `${branch} is not an Atelier branch: a started item's, a mission's or ${config.branchPrefix}backlog/<slug>`))
    const local = yield* s.git.commit(`refs/heads/${branch}`)
    const forge = config.forgeRemote ? yield* s.git.commit(`refs/remotes/${config.forgeRemote}/${branch}`) : undefined
    if (forge && !local) return yield* refuse(action, refusal("behind", "planner", `the forge has ${branch} and this clone has no local branch of it: check it out (git switch ${branch}) and repeat the command`))
    if (forge && local && forge !== local && !(yield* s.git.isAncestor(forge, local)))
      return yield* refuse(action, refusal("behind", "planner", `the forge's ${config.forgeRemote}/${branch} has commits this clone's ${branch} lacks: bring it up to date (git merge --ff-only ${config.forgeRemote}/${branch} on that branch) and repeat the command`))
    if (n.kind === "backlog") return { ...(yield* backlogBranch(s, action, branch)), kind: "backlog" as BranchKind, id: null as string | null }
    if (!local) return yield* refuse(action, refusal("branch", "planner", `no local branch ${branch}`))
    if (local !== s.view.baseTip && (yield* s.git.isAncestor(local, s.view.baseTip))) return yield* refuse(action, refusal("branch", "planner", `${branch} has already landed on the base`))
    const itemText = yield* s.git.show(local, itemPath(n.id))
    const missionText = itemText === undefined ? yield* s.git.show(local, missionPath(n.id)) : undefined
    let kind: BranchKind
    if (itemText !== undefined) {
      const status = yield* Effect.try({ try: () => parseItem(itemPath(n.id), itemText).status, catch: () => new Refused(action, [refusal("branch", "planner", `${n.id}'s record on ${branch} does not read, so it is not known to merge`)]) })
      if (!STARTED.includes(status)) return yield* refuse(action, refusal("branch", "planner", `${branch} holds ${n.id}, which is ${status.replace("_", " ")} there, so that branch will not merge: write on another`))
      // A final copy on the base wins over the branch: once a drop carried
      // elsewhere lands, this branch never merges, whatever it holds.
      const counted = s.work.item(n.id)?.dir.item.status ?? (s.work.withdrawn.includes(n.id) ? "dropped" : status)
      if (!STARTED.includes(counted)) return yield* refuse(action, refusal("branch", "planner", `${n.id} is ${counted.replace("_", " ")}, so its branch ${branch} will not merge: write on another`))
      kind = "item"
    } else if (missionText !== undefined) {
      const status = yield* Effect.try({ try: () => parseMission(missionPath(n.id), missionText).status, catch: () => new Refused(action, [refusal("branch", "planner", `${n.id}'s record on ${branch} does not read, so it is not known to merge`)]) })
      if (status === "dropped") return yield* refuse(action, refusal("branch", "planner", `mission ${n.id} is dropped on ${branch}, so that branch will not merge: write on another`))
      const counted = s.work.mission(n.id)?.dir.mission.status
      if (counted === "dropped" || counted === "done") return yield* refuse(action, refusal("branch", "planner", `mission ${n.id} is ${counted}, so its branch ${branch} will not merge: write on another`))
      kind = "mission"
    } else return yield* refuse(action, refusal("branch", "planner", `${branch} holds no item or mission ${n.id}`))
    return { branch, expected: local, tip: local, kind, id: n.id as string | null }
  })
}

function readAt(s: Session, action: string, commit: string, path: string) {
  return Effect.gen(function* () {
    const text = yield* s.git.show(commit, path)
    if (text === undefined) return yield* refuse(action, refusal("not found", "planner", `${path} is not at ${commit.slice(0, 12)}`))
    return text
  })
}

export function write(s: Session, on: OnBranch, files: FileChange[], message: string, claims: readonly Claim[] = []): Effect.Effect<Written, GitError | WriteRefused> {
  const change: Change = on.expected === null ? { branch: on.branch, expected: null, from: on.tip, files, message, claims } : { branch: on.branch, expected: on.expected, files, message, claims }
  return commitChange(s.git, change)
}

/** The file at `path` in the caller's checkout, where it is checked out on `branch`. */
function draft(s: Session, branch: string, path: string): string | undefined {
  if (s.checkout.branch !== branch) return undefined
  const full = join(s.checkout.root, path)
  return existsSync(full) ? readFileSync(full, "utf8") : undefined
}

/**
 * Puts a review file the caller now holds in its checkout, where it writes
 * its review: a reviewer works in a detached checkout of its own, which a
 * commit to the branch does not update. A file already there is left alone.
 */
export function place(s: Session, path: string, text: string) {
  const full = join(s.checkout.root, path)
  if (existsSync(full)) return
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, text)
}

/**
 * After a write that changed a file the caller has open in a checkout the
 * write did not sync (a detached review checkout), the caller's copy
 * follows: it holds `expected` (what the caller had, now carried in the
 * commit) or nothing, so nothing of theirs is lost.
 */
function refresh(s: Session, written: Written, path: string, text: string, expected: string | undefined) {
  if (written.synced.includes(s.checkout.root)) return
  const now = onDisk(s, path)
  if (now !== undefined && now !== expected) return
  const full = join(s.checkout.root, path)
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, text)
}

/** `text` when it reads as a copy of review `file` (same round and opening), at any commit. */
function sameReviewFile(text: string | undefined, file: ReviewFile): string | undefined {
  if (text === undefined) return undefined
  try {
    const r = parseReview(file.path, text)
    return r.round === file.review.round && r.createdAt === file.review.createdAt ? text : undefined
  } catch {
    return undefined
  }
}

/** Whether `text` is the file at `path` as some commit of the branch up to `tip` had it. */
function committedVersion(s: Session, tip: string, path: string, text: string) {
  return Effect.gen(function* () {
    for (const c of yield* s.git.commitsTouching(s.view.baseTip, tip, path)) if ((yield* s.git.show(c, path)) === text) return true
    return false
  })
}

function bodyOrNothing(text: string): string | undefined {
  try {
    return edit.bodyOf(text)
  } catch {
    return undefined
  }
}

/**
 * The items a branch at `tip` adds or changes against the base, with the
 * `status` and `mission` its merge would leave: as Git merges, a field the
 * branch changed since it forked from the base takes the branch's value, and
 * one it left alone keeps the base's, however the base has moved since.
 * Both are read as the reader reads a base record, so an item merged with
 * `approved` is done. A copy
 * that does not read is left to `check`.
 */
function deliveredItems(s: Session, tip: string) {
  return Effect.gen(function* () {
    const fork = (yield* s.git.text(["merge-base", s.view.baseTip, tip])).trim()
    const changed = (yield* s.git.text(["diff", "--name-only", "-z", "--no-renames", fork, tip, "--", ".atelier/items/"]))
      .split("\0")
      .filter((p) => /^\.atelier\/items\/[^/]+\/item\.md$/.test(p))
    if (!changed.length) return [] as { id: string; status: string; mission: string | null; onBase: boolean }[]
    const read = (blobs: readonly { path: string; text: string }[]) =>
      new Map(
        blobs.flatMap((b) => {
          try {
            return [[b.path, parseItem(b.path, b.text)] as const]
          } catch {
            return []
          }
        }),
      )
    const theirs = read(yield* s.git.blobs(tip, changed, () => true))
    const before = read(yield* s.git.blobs(fork, changed, () => true))
    const base = read(yield* s.git.blobs(s.view.baseTip, changed, () => true))
    return changed.flatMap((path) => {
      const t = theirs.get(path)
      if (!t) return []
      const was = before.get(path)
      const now = base.get(path)
      const pick = <K extends "status" | "mission">(k: K): Item[K] => (now && was && t[k] === was[k] ? now[k] : t[k])
      // The merge lands the record on the base, where the reader's rule for
      // base records applies: a started status there reads as done.
      const baseStatus = now ? statusOnBase(now.status) : undefined
      const finished = baseStatus === "done" || baseStatus === "dropped"
      return [{ id: t.id, status: finished ? baseStatus : statusOnBase(pick("status")), mission: pick("mission"), onBase: now !== undefined }]
    })
  })
}

/** Paths outside `.atelier/` that differ between two commits. */
function codeChanged(s: Session, from: string, to: string) {
  return s.git.text(["diff", "--name-only", "-z", "--no-renames", from, to]).pipe(
    Effect.map((out) => out.split("\0").filter((p) => p && !p.startsWith(".atelier/"))),
  )
}

/** The file at `path` in the caller's checkout, whatever it has out. */
function onDisk(s: Session, path: string): string | undefined {
  const full = join(s.checkout.root, path)
  return existsSync(full) ? readFileSync(full, "utf8") : undefined
}

export const itemPath = (id: string) => `.atelier/items/${id}/item.md`
export const missionPath = (id: string) => `.atelier/missions/${id}/mission.md`

function branchNames(s: Session) {
  return s.git.text(["for-each-ref", "--format=%(refname:lstrip=2)", "refs/heads/", ...(s.view.config.forgeRemote ? [`refs/remotes/${s.view.config.forgeRemote}/`] : [])]).pipe(
    Effect.map((out) => out.split("\n").filter(Boolean).map((n) => (s.view.config.forgeRemote && n.startsWith(s.view.config.forgeRemote + "/") ? n.slice(s.view.config.forgeRemote.length + 1) : n))),
  )
}

/** A new ID no record or branch this clone can see holds, nor a record directory of the caller's checkout. */
export function newId(s: Session) {
  return Effect.gen(function* () {
    const local: string[] = []
    for (const kind of ["items", "missions"]) {
      const dir = join(s.checkout.root, ".atelier", kind)
      if (existsSync(dir)) local.push(...readdirSync(dir))
    }
    return allocateId(s.view.config.slug, takenIds(s.view, yield* branchNames(s), local), s.suffix)
  })
}

// ------------------------------------------------------------- planning

/** `plan`: a new mission, open and planned by the caller, on a new branch named for it, where it is proposed until that branch merges. */
export function plan(s: Session, title: string): Effect.Effect<Done, OperationError> {
  return Effect.gen(function* () {
    if (!title.trim() || /[\n\r]/.test(title)) return yield* refuse("plan", refusal("invalid input", "planner", "a mission's title is one line of text"))
    const id = yield* newId(s)
    const branch = recordBranch(s.view.config, id)
    const text = edit.newMissionText({ id, title: title.trim(), planner: s.caller, createdAt: s.now() })
    const written = yield* write(s, { branch, expected: null, tip: s.view.baseTip }, [{ path: missionPath(id), text }], `Plan mission ${id}`)
    return {
      action: "plan",
      id,
      written,
      said: `Planned mission ${id} on branch ${branch}. Write its Why, Outcome, Success criteria, Scope and Authority there, file its items with \`atelier new --in ${id}\`, and have two threads that did not plan it review it.`,
    }
  })
}

export interface NewItem {
  readonly title: string
  readonly mission?: string | null
  readonly blockedBy?: readonly string[]
  readonly priority?: string
  /** The branch it is filed on; the caller's checkout's branch when omitted. */
  readonly branch?: string
}

/** `new`: an open item, filed on a branch that will merge: a mission's, an item's or a backlog branch, never the base. */
export function file(s: Session, o: NewItem): Effect.Effect<Done, OperationError> {
  return Effect.gen(function* () {
    const action = "new"
    if (!o.title.trim() || /[\n\r]/.test(o.title)) return yield* refuse(action, refusal("invalid input", "planner", "an item's title is one line of text"))
    const branch = o.branch ?? s.checkout.branch
    if (!branch || branch === s.view.config.baseBranch)
      return yield* refuse(action, refusal("branch", "planner", `an item is filed on a branch that will merge, never on ${s.view.config.baseBranch}: a mission's, an item's or a backlog branch (\`--branch backlog/<slug>\`)`))
    const mission = o.mission ?? null
    if (mission && !s.work.mission(mission)) return yield* refuse(action, refusal("not found", "planner", `no mission ${mission} on the base or any branch this clone has`))
    for (const b of o.blockedBy ?? []) if (!s.work.item(b)) return yield* refuse(action, refusal("not found", "planner", `no item ${b}, which it would be blocked by`))
    const on = yield* merging(s, action, branch)
    const id = yield* newId(s)
    const text = edit.newItemText({ id, title: o.title.trim(), mission, status: "open", implementers: [], blockedBy: o.blockedBy, priority: o.priority, createdAt: s.now() })
    const written = yield* write(s, on, [{ path: itemPath(id), text }], `Plan ${id}`)
    return { action, id, written, said: `Filed ${id} on ${branch}. It reaches the base with that branch's merge.` }
  })
}


// ------------------------------------------------- plan authorization

/** The sections of a plan a go-ahead covers: a change to one needs another. */
export const AUTHORIZATION_HEADING = "Authorization"

/** The human's go-ahead for a plan, one line under `## Authorization` in mission.md. */
export interface GoAhead {
  /** Whose direction it records: the human, by name or as `human`. */
  readonly from: string
  /** The plan commit it covers: the mission branch's tip when it was given. */
  readonly commit: string
  /** The thread that wrote it on the human's explicit direction; null when the human ran the command. */
  readonly relayedBy: string | null
  readonly at: string
  /** The human's words. */
  readonly direction: string
}

const GO_AHEAD = /^- Go-ahead from (.+?) for the plan at ([0-9a-f]{40}), (?:relayed by (.+?), )?([0-9]{4}-[0-9]{2}-[0-9]{2}T[^ ]+): (.+)$/

export function goAheadLine(g: GoAhead): string {
  return `- Go-ahead from ${g.from} for the plan at ${g.commit}, ${g.relayedBy ? `relayed by ${g.relayedBy}, ` : ""}${g.at}: ${g.direction}`
}

export function parseGoAheads(body: string): Read<GoAhead>[] {
  return md.fields(md.section(body, 2, AUTHORIZATION_HEADING) ?? "").map((line): Read<GoAhead> => {
    const m = GO_AHEAD.exec(line)
    return m
      ? { ok: true, value: { from: m[1]!, commit: m[2]!, relayedBy: m[3] ?? null, at: m[4]!, direction: m[5]! } }
      : { ok: false, message: `\`${line}\` is not \`- Go-ahead from <whom> for the plan at <commit>, [relayed by <thread>, ]<time>: <direction>\`` }
  })
}

const planOf = (body: string) => PLAN_SECTIONS.map((h) => md.normalizeMarkdown(md.section(body, 2, h) ?? ""))

/**
 * The latest of `goAheads` that covers the plan `body` holds: given at a
 * commit whose Why, Outcome, Success criteria, Scope and Authority read as
 * `body`'s do. Null when an edit to one of them since leaves it open again.
 */
export function coveringGoAhead(git: Git, path: string, body: string, goAheads: readonly GoAhead[]): Effect.Effect<GoAhead | null, GitError> {
  return Effect.gen(function* () {
    const now = JSON.stringify(planOf(body))
    for (const g of goAheads.toReversed()) {
      const then = (yield* git.commit(g.commit)) ? yield* git.show(g.commit, path) : undefined
      if (then !== undefined && JSON.stringify(planOf(edit.bodyOf(then))) === now) return g
    }
    return null
  })
}

export interface PlanAuthorization {
  readonly mission: string
  readonly authorized: boolean
  /** How it is authorized: by a go-ahead that covers the plan as it stands, or merged to the base under the earlier rule. */
  readonly source: "go-ahead" | "merged under the earlier rule" | null
  readonly goAhead: GoAhead | null
  /** Independent round-1 plan reviews with a verdict, by reviewers who did not plan it. */
  readonly reviews: readonly { readonly review: string; readonly reviewer: string | null; readonly verdict: Verdict | null; readonly independent: boolean }[]
  readonly conditions: readonly Condition[]
  /** The plan's standing, which the orientation and the delivery item read too; null for an unknown mission. */
  readonly standing: PlanStanding | null
}

/**
 * Whether mission `id`'s plan is authorized: two independent round-1
 * verdicts, each fix-now plan finding answered, and the human's go-ahead
 * for the plan as it now stands. Agent review and the human's authority are
 * separate conditions: two approvals with no go-ahead do not authorize. A
 * mission already on the base reads as authorized; one merged without a
 * go-ahead is shown as merged under the earlier rule.
 */
export function authorizePlan(s: Session, id: string): Effect.Effect<PlanAuthorization, GitError> {
  return Effect.gen(function* () {
    const m = s.work.mission(id)
    const none = { mission: id, authorized: false, source: null, goAhead: null, reviews: [], standing: null }
    if (!m) return { ...none, conditions: [refusal("not found", "planner", `no mission ${id} on the base or any branch this clone has`)] }
    const mission = m.dir.mission
    const planners = mission.planners
    const reviews = m.dir.reviews.map((r) => {
      const reviewer = r.review.reviewers.at(-1) ?? null
      return { review: reviewKey(r.name), reviewer, verdict: r.review.verdict, independent: reviewer !== null && !planners.includes(reviewer) && !r.review.reviewers.some((x) => planners.includes(x)) }
    })
    if (!unagreed(m)) {
      if (mission.status === "dropped") return { ...none, reviews, conditions: [refusal("wrong status", "planner", `mission ${id} is dropped`)] }
      const g = parseGoAheads(mission.body).flatMap((x) => (x.ok ? [x.value] : [])).at(-1) ?? null
      return { mission: id, authorized: true, source: g ? "go-ahead" : "merged under the earlier rule", goAhead: g, reviews, conditions: [], standing: agreedStanding(m.dir, g) }
    }
    const check = yield* checkGoAhead(s.git, m.dir.path, mission.body)
    const standing = proposalStanding(m.dir, m.source === "base" ? null : m.source, check)
    const conditions: Condition[] = []
    if (mission.status === "dropped") conditions.push(refusal("wrong status", "planner", `mission ${id} is dropped on its branch`))
    conditions.push(...standing.requirements)
    const authorized = conditions.length === 0
    return { mission: id, authorized, source: authorized ? "go-ahead" : null, goAhead: standing.goAhead.covering, reviews, conditions, standing }
  })
}

/** The go-ahead lines of a plan, read against Git: whether one covers the plan `body` holds. */
export function checkGoAhead(git: Git, path: string, body: string): Effect.Effect<GoAheadCheck, GitError> {
  return Effect.gen(function* () {
    const lines = parseGoAheads(body)
    const valid = lines.flatMap((g) => (g.ok ? [g.value] : []))
    return { covering: yield* coveringGoAhead(git, path, body, valid), given: valid.length, invalid: lines.flatMap((g) => (g.ok ? [] : [g.message])) }
  })
}

export interface GoAheadInput {
  readonly mission: string
  /** For an agreed mission, the backlog branch whose amendment it covers. */
  readonly branch?: string
  /** Whose direction it records; `human` where they are not named. */
  readonly from: string
  /** The human's words. */
  readonly direction: string
}

/**
 * Records the human's go-ahead for a proposed plan as it stands at its
 * branch's tip. An agent records it only to relay the human's explicit
 * direction, and the line names it as the relay. A thread that reviewed the
 * plan cannot record one: a verdict is not authority.
 */
export function recordGoAhead(s: Session, o: GoAheadInput): Effect.Effect<Done, OperationError> {
  return Effect.gen(function* () {
    const action = "authorize"
    const m = s.work.mission(o.mission)
    if (!m) return yield* refuse(action, refusal("not found", "planner", `no mission ${o.mission} on the base or any branch this clone has`))
    if (!unagreed(m)) return yield* recordAmendmentGoAhead(s, o)
    if (m.dir.mission.status === "dropped") return yield* refuse(action, refusal("wrong status", "planner", `mission ${o.mission} is dropped`))
    const from = o.from.trim()
    const direction = o.direction.trim()
    if (!from || from.includes(" for the plan at ") || /[\n\r]/.test(from) || !direction || /[\n\r]/.test(direction))
      return yield* refuse(action, refusal("invalid input", "planner", "a go-ahead names whose direction it records (`--from`) and gives their words on one line (`--direction`)"))
    const human = s.caller === "human"
    if (!human && from === s.caller)
      return yield* refuse(action, refusal("invalid input", "human", `${s.caller} is a thread, and a thread does not authorize a plan: record the human's direction, naming them with --from`, true))
    if (m.dir.reviews.some((r) => r.review.reviewers.includes(s.caller)))
      return yield* refuse(action, refusal("self review", "human", `${s.caller} reviewed ${o.mission}'s plan, so it cannot also record the human's go-ahead`, true))
    const on = yield* ownBranch(s, action, o.mission, m.located)
    const text = yield* readAt(s, action, on.tip, missionPath(o.mission))
    const line = goAheadLine({ from, commit: on.tip, relayedBy: human ? null : s.caller, at: s.now(), direction })
    const kept = md.fields(md.section(edit.bodyOf(text), 2, AUTHORIZATION_HEADING) ?? "")
    const updated = edit.editBody(text, (b) => edit.setSection(b, AUTHORIZATION_HEADING, [...kept, line].join("\n")))
    const written = yield* write(s, on, [{ path: missionPath(o.mission), text: updated }], `Record the go-ahead for ${o.mission}'s plan`)
    return { action, id: o.mission, written, said: `Recorded ${from}'s go-ahead for ${o.mission}'s plan at ${on.tip.slice(0, 12)}${human ? "" : `, relayed by ${s.caller}`}. A change to ${PLAN_SECTIONS.join(", ")} after it needs another.` }
  })
}

// ---------------------------------------------------------------- lead

/** `lead`: the caller leads an agreed, open mission; written on a backlog branch. */
export function lead(s: Session, id: string, onto?: string): Effect.Effect<Done, OperationError> {
  return Effect.gen(function* () {
    const action = "lead"
    const m = s.work.mission(id)
    if (!m) return yield* refuse(action, refusal("not found", "planner", `no mission ${id} on the base or any branch this clone has`))
    if (m.proposed) return yield* refuse(action, refusal("proposed", "planner", `mission ${id} is proposed: its plan merges before anyone leads it`))
    if (m.dir.mission.status !== "open") return yield* refuse(action, refusal("wrong status", "planner", `mission ${id} is ${m.dir.mission.status}`))
    const before = m.dir.mission.lead
    if (before === s.caller) return yield* refuse(action, refusal("invalid input", "lead", `you already lead ${id}`))
    const on = yield* backlogBranch(s, action, onto ?? `${s.view.config.branchPrefix}backlog/lead-${id}`)
    const text = yield* readAt(s, action, on.tip, missionPath(id))
    const updated = edit.setFront(text, { lead: s.caller })
    const written = yield* write(s, on, [{ path: missionPath(id), text: updated }], before ? `Lead ${id}, taking over from ${before}` : `Lead ${id}`)
    return { action, id, written, said: `You lead ${id}${before ? `, taking over from ${before}` : ""}, once ${on.branch} lands.` }
  })
}

// ------------------------------------------------------- implementation

/**
 * `claim`: start an open item on a new branch named for it, or take over a
 * started one on its branch. A second claim of the same item loses: its
 * branch exists, and nothing it wrote is kept.
 */
export function claim(s: Session, id: string): Effect.Effect<Done, OperationError> {
  return Effect.gen(function* () {
    const i = s.work.item(id)
    const f = s.work.facts(id, s.caller)
    if (!i || !f) return yield* refuse("start", refusal("not found", "planner", `no item ${id} on the base or any branch this clone has`))
    const status = i.dir.item.status
    if (status === "open") {
      // What `start` needs of the records is `unmet("start")`, which `next`
      // reads too. Only a blocker not done is a rule, which the mission's lead,
      // or with no mission the thread starting it, may start past on the
      // record; the rest refuse outright: a proposed item,
      // a mission not found, unagreed (proposed on a branch, or an old draft
      // on the base even where its branch reads open), done or dropped.
      const blocking = unmet("start", f)
      const fixed = blocking.filter((x) => x.kind !== "blocked")
      if (fixed.some((x) => x.kind === "branch exists")) {
        const h = i.located.branch?.record?.item.implementers.at(-1)
        return yield* refuse("start", ...fixed.filter((x) => x.kind !== "branch exists"), refusal("branch", "implementer", `${id}'s branch already exists${h ? `, held by ${h}` : ""}: another thread claimed it first`))
      }
      if (fixed.length) return yield* refuse("start", ...fixed)
      const passed = yield* overridden(s, "start", { ...itemScope(s, i), holder: s.caller }, blocking)
      const text = yield* readAt(s, "start", s.view.baseTip, itemPath(id))
      const updated = edit.setFront(text, { status: "building", implementers: [...i.dir.item.implementers, s.caller] })
      const branch = recordBranch(s.view.config, id)
      const written = yield* write(s, { branch, expected: null, tip: s.view.baseTip }, [{ path: itemPath(id), text: updated }], withTrailers(`Start ${id}`, passed)).pipe(
        Effect.catchIf(
          (e): e is WriteRefused => e instanceof WriteRefused && e.reason === "exists",
          () => refuse("start", refusal("branch", "implementer", `${id}'s branch ${branch} was made by another thread first: it holds ${id}`)),
        ),
      )
      return { action: "start", id, written, said: `Started ${id} on branch ${branch}.`, ...passedWith(passed) }
    }
    if (!STARTED.includes(status)) return yield* refuse("start", refusal("wrong status", "planner", `${id} is ${status}`))
    // Take over.
    const before = holder(f)
    if (before === s.caller) return yield* refuse("take over", refusal("invalid input", "implementer", `you already hold ${id}`))
    const file = round(f).review
    if (status === "in_review" && file?.review.reviewers.at(-1) === s.caller)
      return yield* refuse("take over", refusal("self review", "reviewer", `you review ${id}'s round ${file.name.round}, so you cannot take over its implementation`))
    if (f.mission?.status === "dropped") return yield* refuse("take over", refusal("wrong status", "planner", `its mission ${f.mission.id} is dropped`))
    const on = yield* ownBranch(s, "take over", id, i.located, true)
    const text = yield* readAt(s, "take over", on.tip, itemPath(id))
    const updated = edit.setFront(text, { implementers: [...i.dir.item.implementers, s.caller] })
    const written = yield* write(s, on, [{ path: itemPath(id), text: updated }], before ? `Take over ${id} from ${before}` : `Take over ${id}`)
    return { action: "take over", id, written, said: `Took over ${id}${before ? ` from ${before}` : ""} on ${on.branch}. Its record and branch hold what was done so far.` }
  })
}

/** `start --new`: an item made already started, held by the caller, on a new branch named for it. */
export function claimNew(s: Session, title: string, mission: string | null = null): Effect.Effect<Done, OperationError> {
  return Effect.gen(function* () {
    if (!title.trim() || /[\n\r]/.test(title)) return yield* refuse("start --new", refusal("invalid input", "implementer", "an item's title is one line of text"))
    // The same rule as `start` of an item of the mission (`missionUnmet`):
    // an old draft on the base stays unagreed while its branch reads open.
    if (mission) {
      const unmetMission = missionUnmet(s.work.missionFact(mission))
      if (unmetMission.length) return yield* refuse("start --new", ...unmetMission)
    }
    const id = yield* newId(s)
    const branch = recordBranch(s.view.config, id)
    const text = edit.newItemText({ id, title: title.trim(), mission, status: "building", implementers: [s.caller], createdAt: s.now() })
    const written = yield* write(s, { branch, expected: null, tip: s.view.baseTip }, [{ path: itemPath(id), text }], `Start ${id}`)
    return { action: "start --new", id, written, said: `Started ${id} on branch ${branch}. Write its Goal and Ready for review lines before you build.` }
  })
}

/** The task given to a reviewer: the only words another thread needs to start. */
export function reviewerTask(id: string, root: string): string {
  return `In ${root}, run atelier review ${id} and follow what it prints.`
}

/**
 * `submit`: the caller's item goes to review. Its checklist is ticked, its
 * Report written and each open finding answered, read from the caller's
 * checkout where it has the branch out, so an uncommitted Report is taken.
 */
export function submit(s: Session, id?: string): Effect.Effect<Done, OperationError> {
  return Effect.gen(function* () {
    const action = "submit"
    const target = id ?? branchItem(s)
    if (!target) return yield* refuse(action, refusal("invalid input", "implementer", "name the item, or run it in a checkout of the item's branch"))
    const i = s.work.item(target)
    if (!i) return yield* refuse(action, refusal("not found", "planner", `no item ${target} on the base or any branch this clone has`))
    // A drop or merge that reached the base ends the item, whatever its branch still says.
    if (i.dir.item.status === "dropped" || i.dir.item.status === "done")
      return yield* refuse(action, refusal("wrong status", "implementer", `${target} is ${i.dir.item.status}${i.dir.item.status === "dropped" ? `: ${md.dropped(i.dir.item.body, "Report") ?? "no reason given"}` : ""}`))
    const on = yield* ownBranch(s, action, target, i.located)
    // Who may submit, and from what status, is the committed record's: a
    // draft never decides it.
    const committed = yield* readAt(s, action, on.tip, itemPath(target))
    const was = parseItem(itemPath(target), committed)
    const by = was.implementers.at(-1)
    if (by !== s.caller) return yield* refuse(action, refusal("not holder", "implementer", `${target} is held by ${by ?? "nobody"}, and only its holder submits it`))
    if (!["building", "changes_requested", "approved"].includes(was.status))
      return yield* refuse(action, refusal("wrong status", "implementer", `${target} is ${was.status.replace("_", " ")}`))
    const text = draft(s, on.branch, itemPath(target)) ?? committed
    // Judge the record as it will be committed.
    const dir: ItemDir = yield* Effect.try({
      try: () => ({ ...i.dir, item: parseItem(itemPath(target), text) }),
      catch: (e) => new Refused(action, [refusal("invalid input", "implementer", e instanceof Error ? e.message : String(e))]),
    })
    // The draft brings the body and the fields its author owns. The fields
    // the commands keep (who held it, its status, what it belongs to) stay
    // as committed.
    const kept = controlledChanges(was, dir.item)
    if (kept.length)
      return yield* refuse(action, refusal("invalid input", "implementer", `the uncommitted ${itemPath(target)} changes ${kept.join(", ")}, which only Atelier's commands set: restore ${kept.length > 1 ? "them" : "it"} and submit again`))
    // The lead's rulings are the lead's record: a draft cannot write one.
    if (md.normalizeMarkdown(md.section(was.body, 2, RULINGS_HEADING) ?? "") !== md.normalizeMarkdown(md.section(dir.item.body, 2, RULINGS_HEADING) ?? ""))
      return yield* refuse(action, refusal("invalid input", "implementer", `the uncommitted ${itemPath(target)} changes its ## ${RULINGS_HEADING}, which only the lead's \`atelier rule\` writes: restore it and submit again`))
    const f: Facts = { ...s.work.facts(target, s.caller)!, item: new ItemFacts(dir) }
    const blocking = unmet("submit", f)
    if (blocking.length) return yield* refuse(action, ...blocking)
    const files: FileChange[] = [{ path: itemPath(target), text: edit.setFront(text, { status: "in_review" }), drafted: text }]
    const left = uncommittedElsewhere(s, on.branch, `.atelier/items/${target}/`)
    const written = yield* write(s, on, files, `Submit ${target} for review`)
    return {
      action,
      id: target,
      written,
      said: `Submitted ${target} for review.${(yield* left).length ? ` These changes are not committed, so the reviewer will not see them: ${(yield* left).join(", ")}.` : ""} A thread that did not write it reviews it; give it this task and nothing else.`,
      task: reviewerTask(target, s.view.root),
    }
  })
}


/** The front-matter fields only commands set that differ between two copies of an item. */
function controlledChanges(a: Item, b: Item): string[] {
  const out: string[] = []
  if (a.id !== b.id) out.push("id")
  if (a.writtenStatus !== b.writtenStatus) out.push("status")
  if (a.mission !== b.mission) out.push("mission")
  if (JSON.stringify(a.implementers) !== JSON.stringify(b.implementers)) out.push("implementers")
  if (a.trivial !== b.trivial) out.push("trivial")
  if (a.createdAt !== b.createdAt) out.push("created_at")
  return out
}

function uncommittedElsewhere(s: Session, branch: string, own: string) {
  return Effect.gen(function* () {
    if (s.checkout.branch !== branch) return [] as string[]
    const out = yield* new Git(s.checkout.root).text(["status", "--porcelain", "-z", "--untracked-files=all"])
    return out
      .split("\0")
      .filter(Boolean)
      .map((l) => l.slice(3))
      .filter((p) => !p.startsWith(own))
  })
}

function branchItem(s: Session): string | undefined {
  const r = s.work.ofBranch(s.checkout.branch)
  return r?.kind === "item" ? r.id : undefined
}

// ----------------------------------------------------------------- review

/** The carried findings a new review of round `n` starts with: each open fix-now finding of earlier rounds. */
export function template(findings: readonly Finding[], open: (f: Finding) => boolean, answers: (f: Finding) => string | undefined, waitsOnLead: (f: Finding) => boolean): string {
  let text = "\n## Summary\n\n<!-- What you checked and how, and what you could not check. -->\n"
  let n = 0
  for (const f of findings.filter(open)) {
    n++
    const response = answers(f)
    const comment = waitsOnLead(f)
      ? "It waits on the mission's lead, who rules on it: leave it as it is."
      : "Set Now: to fixed, withdrawn or kept. To keep it for later work instead, set Recommendation: to defer or no action and add a line that says why."
    text += `\n## Finding ${n}: ${f.title}\nRecommendation: fix now\nWas: ${findingKey(f.name)}\n${response ? `Response: ${response}\n` : ""}Now: kept\n<!-- ${comment} -->\n`
  }
  return text
}

/** Planned reviews of a mission: round 1 until two verdicts are in, then one later round at a time. */
export function planRound(dir: MissionDir): number {
  const r1 = dir.reviews.filter((r) => r.name.round === 1 && r.review.verdict !== null)
  if (r1.length < 2) return 1
  const latest = Math.max(...dir.reviews.map((r) => r.name.round))
  return dir.reviews.some((r) => r.name.round === latest && r.review.verdict === null) ? latest : latest + 1
}

function suffixFor(s: Session, taken: readonly ReviewFile[], round: number): string {
  for (let i = 0; i < 128; i++) {
    const suffix = s.suffix()
    if (!taken.some((r) => r.name.round === round && r.name.suffix === suffix)) return suffix
  }
  throw new Error("no free review name")
}

/**
 * `review`: the caller opens this round's review of an item in review, or
 * of a proposed mission's plan, and the file is committed on the record's
 * branch, so a second reviewer sees it is held. A review held by another
 * thread with no verdict is taken over, as after an interruption, and the
 * file names every holder. An implementer never reviews its own item; a
 * planner never reviews its plan.
 */
export function openReview(s: Session, id: string, onto?: string): Effect.Effect<Done, OperationError> {
  return Effect.gen(function* () {
    const action = "review"
    const m = s.work.mission(id)
    if (m && !s.work.item(id)) return yield* unagreed(m) ? openPlanReview(s, id) : openAmendmentReview(s, id, onto)
    const i = s.work.item(id)
    const f = s.work.facts(id, s.caller)
    if (!i || !f) return yield* refuse(action, refusal("not found", "planner", `no item or mission ${id} on the base or any branch this clone has`))
    if (i.dir.item.implementers.includes(s.caller))
      return yield* refuse(action, refusal("self review", "reviewer", `you have implemented ${id}, so you cannot review it: a thread that did not write it does`))
    if (i.dir.item.status !== "in_review") return yield* refuse(action, refusal("wrong status", "implementer", `${id} is ${i.dir.item.status.replace("_", " ")}, not in review`))
    const on = yield* ownBranch(s, action, id, i.located, true)
    const r = round(f)
    const dirPath = `.atelier/items/${id}`
    if (r.review) {
      const held = r.review.review.reviewers.at(-1)
      const was = r.review.review.commit
      // Code committed since the review opened is not what it reviewed: the
      // review moves to the branch's tip, so the verdict judges the code
      // that would merge. The earlier commit stays in the file's history.
      const moved = yield* codeChanged(s, was, on.tip)
      const mine = held === s.caller
      if (mine && !moved.length) return { action, id, written: null, said: brief(s, i.dir, r.review, r.review.path, "") }
      const committed = yield* readAt(s, action, on.tip, r.review.path)
      // The caller's copy of this review file is brought to the new front
      // matter, keeping any writeup in it: the holder's draft so far, or a
      // replacement's copy from an earlier commit of the same file.
      const copy = sameReviewFile(onDisk(s, r.review.path), r.review)
      // A replacement adopts the committed writeup. Its copy is replaced
      // only when it holds nothing but a committed version of the file.
      const disk = mine || copy === undefined || (yield* committedVersion(s, on.tip, r.review.path, copy)) ? copy : undefined
      const body = disk === undefined || !mine ? undefined : bodyOrNothing(disk)
      const base = body !== undefined ? edit.editBody(committed, () => body) : committed
      const updated = edit.setFront(base, {
        ...(mine ? {} : { reviewers: [...r.review.review.reviewers, s.caller] }),
        ...(moved.length ? { commit: on.tip } : {}),
      })
      const what = mine ? `Move round ${r.number}'s review of ${id} to ${on.tip.slice(0, 12)}` : `Take over the review of ${id}, round ${r.number}, from ${held}`
      const written = yield* write(s, on, [{ path: r.review.path, text: updated, ...(disk !== undefined ? { drafted: disk } : {}) }], what)
      refresh(s, written, r.review.path, updated, disk)
      const left = onDisk(s, r.review.path) !== updated
        ? `Your copy of ${r.review.path} has changes the record does not, so it was left as it is: write your review in the committed file (git show ${written.commit.slice(0, 12)}:${r.review.path}) before your verdict.\n`
        : ""
      const file: ReviewFile = { ...r.review, review: parseReview(r.review.path, updated) }
      const since = moved.length
        ? `The branch changed ${moved.slice(0, 3).join(", ")}${moved.length > 3 ? " and more" : ""} since ${was.slice(0, 12)}, so this review now covers ${on.tip.slice(0, 12)}: read what changed with git diff ${was} ${on.tip}.\n`
        : ""
      return { action, id, written, said: (mine ? "" : `Took over round ${r.number}'s review of ${id} from ${held}.\n`) + since + left + brief(s, i.dir, file, r.review.path, "") }
    }
    const facts = i.facts
    const open = facts.openFindings()
    const reviewedCommit = on.tip
    const name: ReviewName = { round: r.number, suffix: suffixFor(s, i.dir.reviews, r.number) }
    const path = `${dirPath}/reviews/${reviewKey(name)}.md`
    const body = template(
      open,
      () => true,
      (x) => {
        const a = facts.responses.find((y) => sameFinding(y.finding, x.name))
        return a ? (a.kind === "fixed" ? `fixed in ${a.commit}` : a.kind === "rebutted" ? `rebutted: ${a.fact}` : `not built: ${a.reason}`) : undefined
      },
      (x) => facts.notBuilt().some((n) => sameFinding(n.finding.name, x.name)),
    )
    const text = edit.newReviewText({ round: r.number, commit: reviewedCommit, reviewer: s.caller, createdAt: s.now(), body })
    const written = yield* write(s, on, [{ path, text }], `Review ${id}, round ${r.number}`)
    place(s, path, text)
    const file: ReviewFile = { path, name, review: parseReview(path, text) }
    return { action, id, written, said: brief(s, i.dir, file, path, reviewedCommit) }
  })
}

function brief(s: Session, dir: ItemDir, file: ReviewFile, path: string, commit: string): string {
  const item = dir.item
  const parts = [
    `You review ${item.id}, round ${file.name.round}: ${item.title}`,
    `The change is ${s.view.config.baseBranch}...${(commit || file.review.commit).slice(0, 12)}: read it with git diff ${s.view.config.baseBranch}...${file.review.commit}.`,
  ]
  // What to read about the item, and in what order, is the workflow's brief
  // (`@atelier/workflow`), which the CLI prints after this.
  parts.push(
    `Write your review in ${path}: a Summary of what you checked and how, and a \`## Finding <n>: <title>\` with \`Recommendation: fix now | defer | no action\` for each problem. Then run atelier verdict approve|conditional|changes ${item.id}. It commits the file and the item's status together.`,
  )
  return parts.join("\n\n")
}

function openPlanReview(s: Session, id: string): Effect.Effect<Done, OperationError> {
  return Effect.gen(function* () {
    const action = "review"
    const m = s.work.mission(id)!
    if (m.dir.mission.planners.includes(s.caller))
      return yield* refuse(action, refusal("planner reviews", "reviewer", `you planned ${id}, so you cannot review its plan: two threads that did not plan it do`))
    if (!unagreed(m)) return yield* refuse(action, refusal("agreed", "planner", `mission ${id} is already agreed; its plan is reviewed before it merges`))
    const on = yield* ownBranch(s, action, id, m.located, true)
    const n = planRound(m.dir)
    const mine = m.dir.reviews.find((r) => r.name.round === n && r.review.verdict === null && r.review.reviewers.at(-1) === s.caller)
    const path = (name: ReviewName) => `.atelier/missions/${id}/reviews/${reviewKey(name)}.md`
    if (mine) return { action, id, written: null, said: planBrief(m.dir, mine.path, mine.review.commit) }
    if (n === 1 && m.dir.reviews.some((r) => r.name.round === 1 && r.review.verdict !== null && r.review.reviewers.includes(s.caller)))
      return yield* refuse(action, refusal("self review", "reviewer", `you gave one of round 1's verdicts on ${id}; the second is another thread's`))
    const findings = allFindings(m.dir.reviews)
    const body = template(
      findings,
      (f) => m.facts.unanswered().some((u) => sameFinding(u.name, f.name)) || (f.recommendation === "fix now" && f.now === null && f.name.review.round < n && !findings.some((l) => sameFinding(l.was, f.name))),
      (f) => {
        const r = m.facts.responses.find((x) => sameFinding(x.finding, f.name))
        return r ? (r.kind === "fixed" ? `fixed in ${r.commit}` : `declined: ${r.reason}`) : undefined
      },
      () => false,
    )
    const name: ReviewName = { round: n, suffix: suffixFor(s, m.dir.reviews, n) }
    const text = edit.newReviewText({ round: n, commit: on.tip, reviewer: s.caller, createdAt: s.now(), body: n === 1 ? "\n## Summary\n\n<!-- What you checked and how, and what you could not check. -->\n" : body })
    const written = yield* write(s, on, [{ path: path(name), text }], `Review the plan of ${id}, round ${n}`)
    place(s, path(name), text)
    return { action, id, written, said: planBrief(m.dir, path(name), on.tip) }
  })
}

function planBrief(dir: MissionDir, path: string, commit: string): string {
  const parts = [`You review the plan of mission ${dir.mission.id}: ${dir.mission.title}`, `Read it as it was at ${commit.slice(0, 12)}, not as later commits change it: git show ${commit}:${dir.path}, and the items it files there. Form your own view before you read other reviews.`]
  parts.push(`Write your review in ${path}: a Summary and a \`## Finding <n>: <title>\` with \`Recommendation:\` for each problem. Then run atelier verdict approve|changes ${dir.mission.id}.`)
  return parts.join("\n\n")
}

// ---------------------------------------------------------------- verdict

export interface VerdictJudgement {
  readonly status: "approved" | "changes_requested" | null
  readonly conditions: readonly Condition[]
}

export interface VerdictInput {
  readonly dir: ItemDir
  /** The review as the reviewer wrote it, its verdict not yet set. */
  readonly drafted: ReviewFile
  /** The review as `review` committed it, which a verdict may not re-point. */
  readonly committed: ReviewFile
  readonly caller: string
  readonly verdict: Verdict
  /** Paths outside `.atelier/` changed on the branch since the reviewed commit. */
  readonly moved: readonly string[]
}

/**
 * The rule a verdict on an item passes, from its records alone: the
 * decision `verdict` makes and the historical replay re-runs. A reviewer
 * who holds the round's review and never implemented the item gives a
 * verdict on the commit it reviewed, with a written Summary, and the
 * verdict agrees with its findings.
 */
export function judgeVerdict(o: VerdictInput): VerdictJudgement {
  const out: Condition[] = []
  const item = o.dir.item
  const file = o.drafted
  if (item.status !== "in_review") out.push(refusal("wrong status", "implementer", `${item.id} is ${item.status.replace("_", " ")}, not in review`))
  const reviewer = file.review.reviewers.at(-1)
  if (reviewer !== o.caller) out.push(refusal("not holder", "reviewer", `review ${reviewKey(file.name)} is held by ${reviewer ?? "nobody"}, and only its holder gives its verdict`))
  if (item.implementers.includes(o.caller) || file.review.reviewers.some((r) => item.implementers.includes(r)))
    out.push(refusal("self review", "reviewer", `a thread that implemented ${item.id} cannot review it`))
  const a = o.committed.review
  const b = file.review
  if (a.round !== b.round || a.commit !== b.commit || JSON.stringify(a.reviewers) !== JSON.stringify(b.reviewers) || a.createdAt !== b.createdAt)
    out.push(refusal("invalid review", "reviewer", `the front matter of ${file.path} changed since review opened it: write only its body`))
  if (a.verdict !== null) out.push(refusal("invalid review", "reviewer", `${reviewKey(file.name)} already has a verdict`))
  if (!md.written(stripComments(b.body), "Summary")) out.push(refusal("no writeup", "reviewer", `${file.path} has no Summary of what you checked and how`))
  if (o.moved.length)
    out.push(refusal("stale", "reviewer", `the branch changed ${o.moved.slice(0, 3).join(", ")}${o.moved.length > 3 ? " and more" : ""} since the commit you reviewed, ${b.commit.slice(0, 12)}: run atelier review ${item.id} again to review the change`))
  const facts = new ItemFacts(o.dir)
  const action = o.verdict === "approve" ? "verdict approve" : o.verdict === "conditional" ? "verdict conditional" : "verdict changes"
  const bad = facts.malformedResponses()
  for (const m of bad) out.push({ kind: "malformed response", message: m, resolver: "implementer", decision: false })
  out.push(...verdictConditions(action, file, facts.findings, facts.decisions, facts.responses))
  return { status: out.length ? null : o.verdict === "changes" ? "changes_requested" : "approved", conditions: out }
}

const stripComments = (body: string) => body.replace(/<!--[\s\S]*?-->/g, "")

/**
 * `verdict`: the caller records its verdict on the review it holds, of an
 * item or a plan. The writeup is read from the caller's checkout, where it
 * wrote it, checked as the reader reads a review, and committed with the
 * item's new status in one commit.
 */
export function verdict(s: Session, id: string, v: Verdict, model?: string, onto?: string): Effect.Effect<Done, OperationError> {
  return Effect.gen(function* () {
    const action = `verdict ${v}`
    const m = s.work.mission(id)
    if (m && !s.work.item(id)) return yield* unagreed(m) ? planVerdict(s, id, v, model) : amendmentVerdict(s, id, v, model, onto)
    const i = s.work.item(id)
    const f = s.work.facts(id, s.caller)
    if (!i || !f) return yield* refuse(action, refusal("not found", "planner", `no item or mission ${id} on the base or any branch this clone has`))
    const on = yield* ownBranch(s, action, id, i.located, true)
    const committed = round(f).review
    const held = reviewing(f)
    if (!committed) return yield* refuse(action, refusal("wrong status", "reviewer", `${id} has no review open: run atelier review ${id} first`))
    if (!held) return yield* refuse(action, refusal("not holder", "reviewer", `round ${committed.name.round}'s review of ${id} is held by ${committed.review.reviewers.at(-1) ?? "nobody"}, not you`))
    const drafted = yield* readDraft(s, action, on, held)
    const moved = yield* codeChanged(s, held.review.commit, on.tip)
    const dir: ItemDir = { ...i.dir, reviews: i.dir.reviews.map((r) => (r.path === held.path ? drafted : r)) }
    const judged = judgeVerdict({ dir, drafted, committed: held, caller: s.caller, verdict: v, moved })
    if (!judged.status) return yield* refuse(action, ...judged.conditions)
    const reviewText = edit.setFront(drafted.text, { verdict: v, ...(model?.trim() ? { model: model.trim() } : {}) })
    const itemText = edit.setFront(yield* readAt(s, action, on.tip, itemPath(id)), { status: judged.status })
    const written = yield* write(s, on, [{ path: held.path, text: reviewText, drafted: drafted.text }, { path: itemPath(id), text: itemText }], `Review ${id}, round ${held.name.round}: ${v}`)
    const who = holder(f) ?? "nobody yet"
    const then =
      v === "approve"
        ? "to merge"
        : v === "conditional"
          ? "to make each fix your review holds open in a later commit and answer it with atelier respond, with no second round"
          : "to answer your open findings and submit again"
    return { action, id, written, said: `Recorded your ${v} verdict on ${id}, round ${held.name.round}. It is back with its implementer, ${who}, ${then}. Your review is done: say so to whoever started you, and stop.` }
  })
}

export function readDraft(s: Session, action: string, on: OnBranch, held: ReviewFile) {
  return Effect.gen(function* () {
    const text = onDisk(s, held.path) ?? (yield* readAt(s, action, on.tip, held.path))
    return yield* Effect.try({
      try: () => {
        const review = parseReview(held.path, text)
        parseFindings(held.path, held.name, review.body)
        return { path: held.path, name: held.name, review, text }
      },
      catch: (e) => new Refused(action, [refusal("invalid review", "reviewer", e instanceof Error ? e.message : String(e))]),
    })
  })
}

function planVerdict(s: Session, id: string, v: Verdict, model?: string): Effect.Effect<Done, OperationError> {
  return Effect.gen(function* () {
    const action = `verdict ${v}`
    const m = s.work.mission(id)!
    if (v === "conditional") return yield* refuse(action, refusal("invalid input", "reviewer", "a plan is approved or sent back for changes; it has no conditional approval"))
    const held = m.dir.reviews.find((r) => r.review.verdict === null && r.review.reviewers.at(-1) === s.caller)
    if (!held) return yield* refuse(action, refusal("not holder", "reviewer", `you hold no open review of ${id}'s plan: run atelier review ${id} first`))
    if (m.dir.mission.planners.includes(s.caller) || held.review.reviewers.some((r) => m.dir.mission.planners.includes(r)))
      return yield* refuse(action, refusal("planner reviews", "reviewer", `a thread that planned ${id} cannot review its plan`))
    const on = yield* ownBranch(s, action, id, m.located, true)
    const drafted = yield* readDraft(s, action, on, held)
    const out: Condition[] = []
    const a = held.review
    const b = drafted.review
    if (a.round !== b.round || a.commit !== b.commit || JSON.stringify(a.reviewers) !== JSON.stringify(b.reviewers))
      out.push(refusal("invalid review", "reviewer", `the front matter of ${held.path} changed since review opened it: write only its body`))
    if (!md.written(stripComments(b.body), "Summary")) out.push(refusal("no writeup", "reviewer", `${held.path} has no Summary of what you checked and how`))
    const reviews = m.dir.reviews.map((r) => (r.path === held.path ? drafted : r))
    out.push(...verdictConditions(v === "approve" ? "verdict approve" : "verdict changes", drafted, allFindings(reviews), [], []))
    if (out.length) return yield* refuse(action, ...out)
    const text = edit.setFront(drafted.text, { verdict: v, ...(model?.trim() ? { model: model.trim() } : {}) })
    const written = yield* write(s, on, [{ path: held.path, text, drafted: drafted.text }], `Review the plan of ${id}, round ${held.name.round}: ${v}`)
    return { action, id, written, said: `Recorded your ${v} verdict on ${id}'s plan, round ${held.name.round}. Your review is done: say so to whoever started you, and stop.` }
  })
}

// ---------------------------------------------------------------- respond

export type Answer =
  | { readonly kind: "fixed"; readonly commit?: string }
  | { readonly kind: "rebutted"; readonly fact: string }
  | { readonly kind: "not built"; readonly reason: string }
  | { readonly kind: "declined"; readonly reason: string }

/**
 * `respond`: answers one open finding. On an item, its holder writes the
 * line under `### Responses` in the Report; a fix names a commit of the
 * item's branch, and a condition of a conditional approval a commit after
 * the verdict. On a proposed plan, a planner or its lead answers a plan
 * finding under `## Plan responses`.
 */
export function respond(s: Session, findingName: string, answer: Answer, on?: string, onto?: string): Effect.Effect<Done, OperationError> {
  return Effect.gen(function* () {
    const action = "respond"
    const name = yield* Effect.try({ try: () => parseFindingName(findingName), catch: (e) => new Refused(action, [refusal("invalid input", "implementer", (e as Error).message)]) })
    const of = s.work.ofBranch(s.checkout.branch)
    const id = on ?? (of && of.kind !== "backlog" ? of.id : undefined)
    if (!id) return yield* refuse(action, refusal("invalid input", "implementer", "name the item or mission with --on, or run it in a checkout of its branch"))
    const text = (x: string) => x.trim()
    if (answer.kind !== "fixed" && (!text(answer.kind === "rebutted" ? answer.fact : answer.reason) || /[\n\r]/.test(answer.kind === "rebutted" ? answer.fact : answer.reason)))
      return yield* refuse(action, refusal("invalid input", "implementer", "an answer's reason or fact is one line of text"))
    const m = s.work.mission(id)
    if (m && !s.work.item(id)) return yield* unagreed(m) ? respondPlan(s, id, name, answer) : respondAmendment(s, id, name, answer, onto)
    const i = s.work.item(id)
    const f = s.work.facts(id, s.caller)
    if (!i || !f) return yield* refuse(action, refusal("not found", "planner", `no item ${id}`))
    if (answer.kind === "declined") return yield* refuse(action, refusal("invalid input", "implementer", "`declined` answers a plan finding; an item's is fixed, rebutted or not built"))
    if (holder(f) !== s.caller) return yield* refuse(action, refusal("not holder", "implementer", `${id} is held by ${holder(f) ?? "nobody"}, and only its holder answers its findings`))
    if (!STARTED.includes(i.dir.item.status)) return yield* refuse(action, refusal("wrong status", "implementer", `${id} is ${i.dir.item.status}`))
    const finding = i.facts.openFindings().find((x) => sameFinding(x.name, name))
    if (!finding) return yield* refuse(action, refusal("invalid input", "implementer", `${findingKey(name)} is not an open fix-now finding of ${id}`))
    const branch = yield* ownBranch(s, action, id, i.located)
    let reply: string
    if (answer.kind === "fixed") {
      const named = answer.commit ?? (s.checkout.branch === branch.branch ? "HEAD" : branch.tip)
      const commit = yield* (named === "HEAD" ? new Git(s.checkout.root).commit("HEAD") : s.git.commit(named))
      if (!commit || !(yield* s.git.isAncestor(commit, branch.tip)) || (yield* s.git.isAncestor(commit, s.view.baseTip)))
        return yield* refuse(action, refusal("invalid input", "implementer", `${named} is not a commit of ${branch.branch} since it left the base`))
      const condition = i.facts.terms().some((t) => sameFinding(t.finding.name, name))
      if (condition) {
        const approval = i.facts.approval()!
        const v = yield* verdictCommit(s.git, branch.tip, approval.path)
        if (!v || commit === v || !(yield* s.git.isAncestor(v, commit)))
          return yield* refuse(action, { kind: "fix before verdict", finding: findingKey(name), commit, verdict: v, resolver: "implementer", decision: false, message: `${findingKey(name)} is a condition of the conditional approval, so its fix is a commit after the verdict${v ? ` (${v.slice(0, 12)})` : ""}; ${commit.slice(0, 12)} is not` })
      }
      reply = `fixed in ${commit}`
    } else reply = answer.kind === "rebutted" ? `rebutted: ${answer.fact.trim()}` : `not built: ${answer.reason.trim()}`
    const textNow = yield* readAt(s, action, branch.tip, itemPath(id))
    const updated = edit.editBody(textNow, (b) => edit.withResponse(b, name, reply))
    const written = yield* write(s, branch, [{ path: itemPath(id), text: updated }], `Answer ${findingKey(name)} of ${id}`)
    return { action, id, written, said: `Answered ${findingKey(name)}: ${reply}.` }
  })
}

function respondPlan(s: Session, id: string, name: FindingName, answer: Answer): Effect.Effect<Done, OperationError> {
  return Effect.gen(function* () {
    const action = "respond"
    const m = s.work.mission(id)!
    if (!m.dir.mission.planners.includes(s.caller) && m.dir.mission.lead !== s.caller)
      return yield* refuse(action, refusal("not holder", "planner", `only a planner of ${id} or its lead answers its plan findings`))
    if (answer.kind === "rebutted" || answer.kind === "not built") return yield* refuse(action, refusal("invalid input", "planner", "a plan finding is answered fixed or declined"))
    if (!m.facts.unanswered().some((f) => sameFinding(f.name, name)))
      return yield* refuse(action, refusal("invalid input", "planner", `${findingKey(name)} is not an unanswered fix-now finding of ${id}'s plan`))
    const on = yield* ownBranch(s, action, id, m.located)
    let reply: string
    if (answer.kind === "fixed") {
      const commit = yield* s.git.commit(answer.commit ?? on.tip)
      if (!commit || !(yield* s.git.isAncestor(commit, on.tip))) return yield* refuse(action, refusal("invalid input", "planner", `${answer.commit ?? on.tip} is not a commit of ${on.branch}`))
      reply = `fixed in ${commit}`
    } else reply = `declined: ${answer.reason.trim()}`
    const text = yield* readAt(s, action, on.tip, missionPath(id))
    const updated = edit.editBody(text, (b) => edit.withPlanResponse(b, name, reply))
    const written = yield* write(s, on, [{ path: missionPath(id), text: updated }], `Answer ${findingKey(name)} of ${id}'s plan`)
    return { action, id, written, said: `Answered ${findingKey(name)}: ${reply}.` }
  })
}

// ------------------------------------------------------------------ close

/**
 * `close`: an agreed mission whose items are all done or dropped and whose
 * Result is written, by its lead or a planner, on a backlog branch; or an
 * open item with no branch that will not be built, with its result, on any
 * branch that will merge.
 */
export function close(s: Session, id: string, result?: string, onto?: string): Effect.Effect<Done, OperationError> {
  return Effect.gen(function* () {
    const action = "close"
    const m = s.work.mission(id)
    const branch = onto ?? `${s.view.config.branchPrefix}backlog/close-${id}`
    if (m && !s.work.item(id)) {
      if (result !== undefined) return yield* refuse(action, refusal("invalid input", "lead", `a mission's result is its ## Result section, not an argument`))
      if (m.proposed) return yield* refuse(action, refusal("proposed", "planner", `mission ${id} is proposed, not agreed`))
      if (m.dir.mission.status !== "open") return yield* refuse(action, refusal("wrong status", "lead", `mission ${id} is ${m.dir.mission.status}`))
      if (m.dir.mission.lead !== s.caller && !m.dir.mission.planners.includes(s.caller) && s.caller !== HUMAN)
        return yield* refuse(action, refusal("not lead", "lead", `only ${id}'s lead${m.dir.mission.lead ? `, ${m.dir.mission.lead},` : ""} a planner or the human closes it`))
      const on = yield* backlogBranch(s, action, branch)
      const text = yield* readAt(s, action, on.tip, missionPath(id))
      const out: Condition[] = []
      // Every item of the mission counts, as the mission view counts it:
      // one only proposed on a branch is agreed by the merge that lands it
      // and would leave a done mission with open work. Where the closing
      // branch itself adds or changes an item, what its merge leaves counts,
      // whatever copy another branch holds.
      const delivered = yield* deliveredItems(s, on.tip)
      const statuses = new Map<string, { status: string; where: string | null }>()
      for (const i of s.work.items.filter((x) => x.dir.item.mission === id))
        statuses.set(i.dir.item.id, { status: i.dir.item.status, where: i.proposed ? i.source : null })
      for (const it of delivered) {
        if (it.mission === id) statuses.set(it.id, { status: it.status, where: it.onBase ? null : on.branch })
        else statuses.delete(it.id)
      }
      for (const [item, x] of [...statuses].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
        if (x.status !== "done" && x.status !== "dropped")
          out.push(refusal("item open", "lead", `${item} is ${x.status.replace("_", " ")}${x.where ? `, proposed on ${x.where}` : ""}`))
      if (!md.written(edit.bodyOf(text), "Result")) out.push(refusal("no result", "lead", `${id}'s ## Result is not written on ${on.branch}: say what the assembled result shows against each success criterion`))
      const passed = yield* overridden(s, action, { caller: s.caller, mission: id, lead: m.dir.mission.lead, holder: null }, out)
      const written = yield* write(s, on, [{ path: missionPath(id), text: edit.setFront(text, { status: "done" }) }], withTrailers(`Close ${id}`, passed))
      return { action, id, written, said: `Closed mission ${id} on ${on.branch}: it is done once that lands.`, ...passedWith(passed) }
    }
    const i = s.work.item(id)
    if (!i) return yield* refuse(action, refusal("not found", "planner", `no item or mission ${id}`))
    if (i.dir.item.status !== "open") return yield* refuse(action, refusal("wrong status", "planner", `${id} is ${i.dir.item.status.replace("_", " ")}: a started item ends by its merge or a drop`))
    if (i.located.branch && !i.located.branch.merged)
      return yield* refuse(action, refusal("branch", "implementer", `${id} has a branch, ${i.located.branch.name}: a started item ends by its merge or a drop`))
    if (!result?.trim() || /[\n\r]/.test(result)) return yield* refuse(action, refusal("no result", "planner", `closing ${id} needs its result, one line: what makes it done without being built`))
    const on = yield* merging(s, action, branch)
    const copy = yield* s.git.show(on.tip, itemPath(id))
    if (copy === undefined) return yield* refuse(action, refusal("proposed", "planner", `${id} is not on ${on.branch}${i.proposed ? `: it is proposed on ${i.source}, so close it there` : ""}`))
    if (parseItem(itemPath(id), copy).status !== "open") return yield* refuse(action, refusal("wrong status", "planner", `${id} is already ${parseItem(itemPath(id), copy).status} on ${on.branch}`))
    const text = copy
    const updated = edit.editBody(edit.setFront(text, { status: "done" }), (b) => edit.setSection(b, "Report", result.trim()))
    const written = yield* write(s, on, [{ path: itemPath(id), text: updated }], `Close ${id}`)
    return { action, id, written, said: `Closed ${id} on ${on.branch}: it is done once that lands.` }
  })
}

