// Amendments to an agreed plan. A change to an agreed mission's plan goes
// on a backlog branch, where one independent reviewer judges it, a planner
// or the lead answers its fix-now findings, and, where it changes Why,
// Outcome, Success criteria, Scope or Authority, the human gives a new
// go-ahead. `planGate` says whether a branch's plan changes may merge.
// Ported from crates/atelier-core/src/plan.rs (`PlanChange` with
// `amendment`, `plan_diff`, `plan_delta`) and the plan side of
// crates/atelier-cli/src/review.rs and merge.rs.
//
// Who may amend a plan is who may change a mission: its lead, a planner or
// the human. None of them reviews an amendment, so the amender's own
// verdict is refused whoever of them wrote it, without a record of who did.
import { Effect } from "effect"
import { type Condition, refusal, verdictConditions } from "./actions.ts"
import * as edit from "./edit.ts"
import { type MissionDir, allFindings } from "./findings.ts"
import type { GitError } from "./git.ts"
import {
  type Answer,
  type Done,
  type OnBranch,
  type OperationError,
  type Session,
  checkGoAhead,
  goAheadLine,
  merging,
  missionPath,
  place,
  readDraft,
  refuse,
  template,
  write,
} from "./lifecycle.ts"
import * as md from "./markdown.ts"
import { type FindingName, type ReviewName, type Verdict, findingKey, parseMission, reviewKey } from "./records.ts"
import { PLAN_SECTIONS, type PlanStanding, planStanding } from "./standing.ts"
import { named, readAt } from "./repository.ts"

const HUMAN = "human"
const missionDir = (id: string) => `.atelier/missions/${id}`

// ------------------------------------------------------------ the change

/** What a branch changes of mission `id`'s plan since `from`: the plan sections of mission.md, and its other plan files. */
export interface PlanDiff {
  readonly sections: readonly string[]
  readonly files: readonly string[]
}

/**
 * A file of a mission's plan beside mission.md: anything in its directory
 * but notes.md, architecture.md, decisions.md and its reviews, which are
 * the lead's to keep and need no review.
 */
export function isPlanFile(id: string, path: string): boolean {
  const prefix = missionDir(id) + "/"
  if (!path.startsWith(prefix)) return false
  const rest = path.slice(prefix.length)
  return !["mission.md", "notes.md", "architecture.md", "decisions.md"].includes(rest) && !rest.startsWith("reviews/")
}

const sectionsOf = (body: string | undefined) => PLAN_SECTIONS.map((h) => (body === undefined ? null : md.normalizeMarkdown(md.section(body, 2, h) ?? "")))

function bodyAt(s: Session, commit: string, id: string) {
  return s.git.show(commit, missionPath(id)).pipe(
    Effect.map((text) => {
      if (text === undefined) return undefined
      try {
        return edit.bodyOf(text)
      } catch {
        return undefined
      }
    }),
  )
}

/** What of mission `id`'s plan differs between commits `from` and `to`. An edit to its Result, notes or front matter is not a plan change. */
export function planDiff(s: Session, id: string, from: string, to: string): Effect.Effect<PlanDiff, GitError> {
  return Effect.gen(function* () {
    const before = sectionsOf(yield* bodyAt(s, from, id))
    const after = sectionsOf(yield* bodyAt(s, to, id))
    const sections = PLAN_SECTIONS.filter((_, k) => before[k] !== after[k])
    const out = yield* s.git.text(["diff", "--name-only", "-z", "--no-renames", from, to, "--", missionDir(id) + "/"])
    const files = out.split("\0").filter((p) => p && isPlanFile(id, p))
    return { sections, files }
  })
}

const changes = (d: PlanDiff) => d.sections.length > 0 || d.files.length > 0
const describe = (d: PlanDiff) => [...d.sections.map((h) => `its ${h}`), ...d.files].join(", ")

/** The threads that may amend mission `m`'s plan, as the base or the branch names them: none of them reviews an amendment. */
function amenders(...dirs: (MissionDir | undefined)[]): Set<string> {
  const out = new Set<string>([HUMAN])
  for (const d of dirs) {
    if (!d) continue
    for (const p of d.mission.planners) out.add(p)
    if (d.mission.lead) out.add(d.mission.lead)
  }
  return out
}

// --------------------------------------------------------- its standing

/** One amendment of an agreed plan, as its branch holds it, and what it still needs before it merges. */
export interface Amendment {
  readonly mission: string
  readonly branch: string
  readonly tip: string
  /** Where the branch left the base: what the amendment is diffed from. */
  readonly fork: string
  readonly diff: PlanDiff
  readonly standing: PlanStanding
  /** The mission as the branch holds it, with only the amendment's own reviews. */
  readonly dir: MissionDir
}

/**
 * The amendment of agreed mission `id` that branch `on` holds, or null when
 * the branch does not change its plan. Reviews on the base belong to
 * earlier changes and count for nothing here. A review counts, beside what
 * `planStanding` asks, when it reviewed a commit of the branch that already
 * held the amendment. A later edit to the plan needs no new review, but a
 * change to a section the go-ahead covers needs the human's go-ahead for
 * the plan as the branch now holds it.
 */
export function amendment(s: Session, id: string, on: { branch: string; tip: string }): Effect.Effect<Amendment | null, GitError> {
  return Effect.gen(function* () {
    const fork = (yield* s.git.text(["merge-base", s.view.baseTip, on.tip])).trim()
    const diff = yield* planDiff(s, id, fork, on.tip)
    if (!changes(diff)) return null
    const snap = yield* readAt(s.git, on.tip, { kind: "missions", id })
    const there = snap.missions.get(id)
    const base = s.work.mission(id)?.located.base
    const commands = { review: `atelier-next review ${id} --branch ${on.branch}`, authorize: `atelier-next authorize ${id} --branch ${on.branch} --from <whom> --direction '<their words>'` }
    if (!there) {
      const dir: MissionDir = base ?? { path: missionPath(id), mission: { id, title: id, planners: [], lead: null, body: "" } as never, reviews: [] }
      const standing = planStanding({ kind: "amendment", dir: { ...dir, reviews: [] }, branch: on.branch, reviews: [], notIndependent: new Set([HUMAN]), covers: [], goAhead: null, commands })
      const unread = refusal("invalid input", "planner", `${missionPath(id)} does not read on ${on.branch}: ${snap.problems[0]?.message ?? "it is missing"}`)
      return { mission: id, branch: on.branch, tip: on.tip, fork, diff, standing: { ...standing, requirements: [unread, ...standing.requirements], ready: false }, dir }
    }
    const onBase = new Set((base?.reviews ?? []).map((r) => reviewKey(r.name)))
    const own = there.reviews.filter((r) => !onBase.has(reviewKey(r.name)))
    const dir: MissionDir = { ...there, reviews: own }
    // What only Git can tell of each review: whether it reviewed the amendment.
    const checked = new Map<string, string>()
    for (const file of own) {
      const commit = file.review.commit
      if (!(yield* s.git.commit(commit))) checked.set(reviewKey(file.name), `reviewed ${commit.slice(0, 12)}, which this clone does not have`)
      else if (!(yield* s.git.isAncestor(commit, on.tip))) checked.set(reviewKey(file.name), `reviewed ${commit.slice(0, 12)}, which is not in the branch's history`)
      else {
        const from = (yield* s.git.text(["merge-base", s.view.baseTip, commit])).trim()
        if (!changes(yield* planDiff(s, id, from, commit))) checked.set(reviewKey(file.name), `reviewed ${commit.slice(0, 12)}, which does not hold the amendment`)
      }
    }
    // With no review of its own, the amendment's first round follows the base's last.
    const first = own.length ? undefined : Math.max(0, ...(base?.reviews ?? []).map((r) => r.name.round)) + 1
    const goAhead = diff.sections.length ? yield* checkGoAhead(s.git, missionPath(id), there.mission.body) : null
    const standing = planStanding({ kind: "amendment", dir, branch: on.branch, reviews: own, notIndependent: amenders(base, there), checked, covers: diff.sections, goAhead, commands })
    const fixed = first === undefined ? standing : { ...standing, round: first, nextRound: first }
    return { mission: id, branch: on.branch, tip: on.tip, fork, diff, standing: fixed, dir }
  })
}

// -------------------------------------------------- the branch it is on

/**
 * The backlog branch that amends agreed mission `id`'s plan: `onto` when
 * given, else the caller's checkout's backlog branch, else the one local
 * backlog branch that changes the mission. It must exist, will merge, and
 * hold an amendment.
 */
export function amendmentOn(s: Session, action: string, id: string, onto?: string): Effect.Effect<{ on: OnBranch; amendment: Amendment }, OperationError> {
  return Effect.gen(function* () {
    const config = s.view.config
    const m = s.work.mission(id)!
    if (m.dir.mission.status !== "open") return yield* refuse(action, refusal("wrong status", "planner", `mission ${id} is ${m.dir.mission.status}, so its plan is not amended`))
    let branch = onto
    if (branch === undefined && s.checkout.branch && named(config, s.checkout.branch)?.kind === "backlog") branch = s.checkout.branch
    if (branch === undefined) {
      const remote = config.forgeRemote ? config.forgeRemote + "/" : null
      const candidates = [...new Set(m.located.elsewhere.map((c) => (remote && c.name.startsWith(remote) ? c.name.slice(remote.length) : c.name)).filter((n) => named(config, n)?.kind === "backlog"))]
      if (candidates.length !== 1)
        return yield* refuse(
          action,
          refusal(
            "branch",
            "planner",
            candidates.length
              ? `${candidates.join(", ")} each change mission ${id}: name the amendment's branch with --branch`
              : `no backlog branch changes mission ${id}'s agreed plan: an amendment goes on one (${config.branchPrefix}backlog/<slug>); name it with --branch`,
          ),
        )
      branch = candidates[0]!
    }
    if (named(config, branch)?.kind !== "backlog")
      return yield* refuse(action, refusal("branch", "planner", `mission ${id} is agreed: an amendment of its plan goes on a backlog branch, ${config.branchPrefix}backlog/<slug>, not ${branch}`))
    const on = yield* merging(s, action, branch)
    if (on.expected === null) return yield* refuse(action, refusal("branch", "planner", `there is no branch ${branch} in this clone`))
    const a = yield* amendment(s, id, on)
    if (!a) return yield* refuse(action, refusal("no amendment", "planner", `${branch} does not change mission ${id}'s plan (${PLAN_SECTIONS.join(", ")} or a plan file of its directory) since it left the base`))
    return { on, amendment: a }
  })
}

// ----------------------------------------------------------- operations

/**
 * `review` of an amendment: the caller opens the round its branch needs, or
 * a later optional one, on that branch. A thread that may amend the plan
 * does not review an amendment of it.
 */
export function openAmendmentReview(s: Session, id: string, onto?: string): Effect.Effect<Done, OperationError> {
  return Effect.gen(function* () {
    const action = "review"
    const { on, amendment: a } = yield* amendmentOn(s, action, id, onto)
    // As the base or the branch names them: a branch that adds a planner cannot have it review.
    if (amenders(s.work.mission(id)!.located.base, a.dir).has(s.caller))
      return yield* refuse(action, refusal("planner reviews", "reviewer", `you may amend ${id}'s plan (its lead, a planner or the human), so you cannot review an amendment of it: a thread that is none of them does`))
    const n = a.standing.nextRound
    const path = (name: ReviewName) => `${missionDir(id)}/reviews/${reviewKey(name)}.md`
    const mine = a.dir.reviews.find((r) => r.name.round === n && r.review.verdict === null && r.review.reviewers.at(-1) === s.caller)
    if (mine) return { action, id, written: null, said: amendmentBrief(a, mine.path, mine.review.commit) }
    // A later round carries the needed round's findings that still have no answer.
    const open = new Set(a.standing.findings.filter((x) => x.answer === null).map((x) => x.finding))
    const body =
      n === a.standing.round
        ? "\n## Summary\n\n<!-- What you checked and how, and what you could not check. -->\n"
        : template(allFindings(a.dir.reviews), (f) => open.has(findingKey(f.name)), () => undefined, () => false)
    let suffix = s.suffix()
    for (let k = 0; k < 128 && a.dir.reviews.some((r) => r.name.round === n && r.name.suffix === suffix); k++) suffix = s.suffix()
    const name: ReviewName = { round: n, suffix }
    const text = edit.newReviewText({ round: n, commit: on.tip, reviewer: s.caller, createdAt: s.now(), body })
    const written = yield* write(s, on, [{ path: path(name), text }], `Review the amendment of ${id}'s plan, round ${n}`)
    place(s, path(name), text)
    return { action, id, written, said: amendmentBrief(a, path(name), on.tip) }
  })
}

function amendmentBrief(a: Amendment, path: string, commit: string): string {
  const id = a.mission
  return [
    `You review an amendment of mission ${id}'s agreed plan, on ${a.branch}: ${a.dir.mission.title}`,
    `It changes ${describe(a.diff)}. Read the change with git diff ${a.fork} ${commit} -- ${missionDir(id)}, and the plan as it stands with git show ${commit}:${missionPath(id)}.`,
    "This review judges that change, as a thread that did not write it. A finding in a part of the agreed plan that did not change blocks only if it is a serious defect: record that one as `fix now`, and any other as `defer`.",
    `Write your review in ${path} on ${a.branch}: a Summary and a \`## Finding <n>: <title>\` with \`Recommendation:\` for each problem. Then run atelier-next verdict approve|changes ${id} --branch ${a.branch}.`,
  ].join("\n\n")
}

/** `verdict` on the amendment review the caller holds, committed on its branch. */
export function amendmentVerdict(s: Session, id: string, v: Verdict, model?: string, onto?: string): Effect.Effect<Done, OperationError> {
  return Effect.gen(function* () {
    const action = `verdict ${v}`
    if (v === "conditional") return yield* refuse(action, refusal("invalid input", "reviewer", "a plan is approved or sent back for changes; it has no conditional approval"))
    const { on, amendment: a } = yield* amendmentOn(s, action, id, onto)
    const held = a.dir.reviews.find((r) => r.review.verdict === null && r.review.reviewers.at(-1) === s.caller)
    if (!held) return yield* refuse(action, refusal("not holder", "reviewer", `you hold no open review of the amendment of ${id}'s plan on ${on.branch}: run atelier-next review ${id} --branch ${on.branch} first`))
    const may = amenders(s.work.mission(id)!.located.base, a.dir)
    const amender = held.review.reviewers.find((r) => may.has(r))
    if (amender) return yield* refuse(action, refusal("self review", "reviewer", `${amender} may amend ${id}'s plan (its lead, a planner or the human), so its verdict on an amendment of it is its own`))
    const drafted = yield* readDraft(s, action, on, held)
    const out: Condition[] = []
    const x = held.review
    const y = drafted.review
    if (x.round !== y.round || x.commit !== y.commit || JSON.stringify(x.reviewers) !== JSON.stringify(y.reviewers) || x.createdAt !== y.createdAt)
      out.push(refusal("invalid review", "reviewer", `the front matter of ${held.path} changed since review opened it: write only its body`))
    if (x.verdict !== null) out.push(refusal("invalid review", "reviewer", `${reviewKey(held.name)} already has a verdict`))
    if (!md.written(y.body.replace(/<!--[\s\S]*?-->/g, ""), "Summary")) out.push(refusal("no writeup", "reviewer", `${held.path} has no Summary of what you checked and how`))
    const reviews = a.dir.reviews.map((r) => (r.path === held.path ? drafted : r))
    out.push(...verdictConditions(v === "approve" ? "verdict approve" : "verdict changes", drafted, allFindings(reviews), [], []))
    if (out.length) return yield* refuse(action, ...out)
    const text = edit.setFront(drafted.text, { verdict: v, ...(model?.trim() ? { model: model.trim() } : {}) })
    const written = yield* write(s, on, [{ path: held.path, text, drafted: drafted.text }], `Review the amendment of ${id}'s plan, round ${held.name.round}: ${v}`)
    return { action, id, written, said: `Recorded your ${v} verdict on the amendment of ${id}'s plan on ${on.branch}, round ${held.name.round}. Your review is done: say so to whoever started you, and stop.` }
  })
}

/** `respond` to a fix-now finding of an amendment, by a planner or the lead, under `## Plan responses` on its branch. */
export function respondAmendment(s: Session, id: string, name: FindingName, answer: Answer, onto?: string): Effect.Effect<Done, OperationError> {
  return Effect.gen(function* () {
    const action = "respond"
    if (answer.kind === "rebutted" || answer.kind === "not built") return yield* refuse(action, refusal("invalid input", "planner", "a plan finding is answered fixed or declined"))
    const { on, amendment: a } = yield* amendmentOn(s, action, id, onto)
    const base = s.work.mission(id)!.located.base
    const answerers = new Set([...(base?.mission.planners ?? []), ...a.dir.mission.planners, base?.mission.lead, a.dir.mission.lead].filter((x): x is string => !!x))
    if (!answerers.has(s.caller)) return yield* refuse(action, refusal("not holder", "planner", `only a planner of ${id} or its lead answers the findings of an amendment of its plan`))
    if (!a.standing.findings.some((x) => x.answer === null && x.finding === findingKey(name)))
      return yield* refuse(action, refusal("invalid input", "planner", `${findingKey(name)} is not an unanswered fix-now finding of the amendment of ${id}'s plan on ${on.branch}`))
    let reply: string
    if (answer.kind === "fixed") {
      const named = answer.commit ?? on.tip
      const commit = yield* s.git.commit(named)
      if (!commit || !(yield* s.git.isAncestor(commit, on.tip)) || (yield* s.git.isAncestor(commit, s.view.baseTip)))
        return yield* refuse(action, refusal("invalid input", "planner", `${named} is not a commit of ${on.branch} since it left the base`))
      reply = `fixed in ${commit}`
    } else reply = `declined: ${answer.reason.trim()}`
    const text = (yield* s.git.show(on.tip, missionPath(id)))!
    const updated = edit.editBody(text, (b) => edit.withPlanResponse(b, name, reply))
    const written = yield* write(s, on, [{ path: missionPath(id), text: updated }], `Answer ${findingKey(name)} of the amendment of ${id}'s plan`)
    return { action, id, written, said: `Answered ${findingKey(name)}: ${reply}.` }
  })
}

/**
 * `authorize` of an amendment: records the human's go-ahead for the plan as
 * its branch holds it, where the amendment changes a section one covers.
 * A thread that reviewed the amendment does not record it.
 */
export function recordAmendmentGoAhead(s: Session, o: { mission: string; from: string; direction: string; branch?: string }): Effect.Effect<Done, OperationError> {
  return Effect.gen(function* () {
    const action = "authorize"
    const id = o.mission
    const { on, amendment: a } = yield* amendmentOn(s, action, id, o.branch)
    if (!a.diff.sections.length)
      return yield* refuse(action, refusal("invalid input", "planner", `the amendment on ${on.branch} changes none of ${PLAN_SECTIONS.join(", ")}, so it needs no go-ahead`))
    const from = o.from.trim()
    const direction = o.direction.trim()
    if (!from || from.includes(" for the plan at ") || /[\n\r]/.test(from) || !direction || /[\n\r]/.test(direction))
      return yield* refuse(action, refusal("invalid input", "planner", "a go-ahead names whose direction it records (`--from`) and gives their words on one line (`--direction`)"))
    const human = s.caller === HUMAN
    if (!human && from === s.caller)
      return yield* refuse(action, refusal("invalid input", "human", `${s.caller} is a thread, and a thread does not authorize a plan: record the human's direction, naming them with --from`, true))
    if (a.dir.reviews.some((r) => r.review.reviewers.includes(s.caller)))
      return yield* refuse(action, refusal("self review", "human", `${s.caller} reviewed the amendment of ${id}'s plan, so it cannot also record the human's go-ahead`, true))
    const text = (yield* s.git.show(on.tip, missionPath(id)))!
    const line = goAheadLine({ from, commit: on.tip, relayedBy: human ? null : s.caller, at: s.now(), direction })
    const kept = md.fields(md.section(edit.bodyOf(text), 2, "Authorization") ?? "")
    const updated = edit.editBody(text, (b) => edit.setSection(b, "Authorization", [...kept, line].join("\n")))
    const written = yield* write(s, on, [{ path: missionPath(id), text: updated }], `Record the go-ahead for the amendment of ${id}'s plan`)
    return { action, id, written, said: `Recorded ${from}'s go-ahead for the amendment of ${id}'s plan at ${on.tip.slice(0, 12)}${human ? "" : `, relayed by ${s.caller}`}. A change to ${PLAN_SECTIONS.join(", ")} after it needs another.` }
  })
}

// ------------------------------------------------------------- the gate

export interface PlanGate {
  readonly ok: boolean
  readonly branch: string
  readonly tip: string | null
  readonly amendments: readonly Amendment[]
  readonly conditions: readonly Condition[]
}

/**
 * Whether the plan changes `branch` holds may merge: what the delivery
 * item asks of every branch beside `mergeGate` (an item's) and
 * `authorizePlan` (a proposed plan's). An agreed mission's plan changes
 * only on a backlog branch, with its amendment's independent verdict, an
 * answer to each of its fix-now findings, and, where it changes a section
 * the go-ahead covers, the human's go-ahead for the plan as it stands. A
 * proposed plan's own branch is `authorizePlan`'s. Edits to a mission's
 * Result, notes or front matter are no plan change.
 */
export function planGate(s: Session, branch: string): Effect.Effect<PlanGate, GitError> {
  return Effect.gen(function* () {
    const config = s.view.config
    const tip = yield* s.git.commit(`refs/heads/${branch}`)
    if (!tip) return { ok: false, branch, tip: null, amendments: [], conditions: [refusal("branch", "planner", `there is no branch ${branch} in this clone`)] }
    const fork = (yield* s.git.text(["merge-base", s.view.baseTip, tip])).trim()
    const out = yield* s.git.text(["diff", "--name-only", "-z", "--no-renames", fork, tip, "--", ".atelier/missions/"])
    const ids = [...new Set(out.split("\0").flatMap((p) => /^\.atelier\/missions\/([^/]+)\//.exec(p)?.[1] ?? []))].sort()
    const n = named(config, branch)
    const amendments: Amendment[] = []
    const conditions: Condition[] = []
    for (const id of ids) {
      // Agreed where the branch left the base, as Rust's merge reads it.
      const atFork = yield* s.git.show(fork, missionPath(id))
      let agreed = false
      if (atFork !== undefined) {
        try {
          agreed = parseMission(missionPath(id), atFork).status !== "draft"
        } catch {
          agreed = false
        }
      }
      if (!agreed) continue
      if (n?.kind !== "backlog") {
        const d = yield* planDiff(s, id, fork, tip)
        if (changes(d))
          conditions.push(refusal("branch", "planner", `${branch} changes ${describe(d)} of mission ${id}'s agreed plan: an amendment goes on a backlog branch, where one independent reviewer reviews it; take it off this branch`))
        continue
      }
      const a = yield* amendment(s, id, { branch, tip })
      if (!a) continue
      amendments.push(a)
      conditions.push(...a.standing.requirements)
    }
    return { ok: conditions.length === 0, branch, tip, amendments, conditions }
  })
}

/** Whether `id` names an agreed mission whose plan changes go through an amendment. */
export function isAgreedMission(s: Session, id: string): boolean {
  const m = s.work.mission(id)
  if (!m || s.work.item(id)) return false
  if (m.proposed) return false
  const base = m.located.base?.mission.status
  return base !== undefined && base !== "draft"
}
