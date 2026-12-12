// One account of the work, for a thread and for a mission: what each item is,
// who it waits on, what the caller holds and does next, and which decisions
// are unresolved. Every client renders this; none reinterprets the records.
import {
  type Action,
  COMMAND,
  type Condition,
  type Facts,
  type MissionFact,
  NEEDS_HUMAN,
  STARTED,
  isFinished,
  missionBegun,
  roundCap,
  holder,
  holds,
  needs,
  next,
  pendingReview,
  reviewing,
  round,
  unmet,
  waitsOnHuman,
} from "./actions.ts"
import type { Ending } from "./endings.ts"
import { ItemFacts, MissionFacts, type ItemDir, type MissionDir } from "./findings.ts"
import * as md from "./markdown.ts"
import { type ItemStatus, type MissionStatus, type Priority, PRIORITY_ORDER, type Problem, findingKey, reviewKey } from "./records.ts"
import { type Located, type Named, type RepositoryView, counted, countedMission, itemProposed, missionProposed, named, unagreed } from "./repository.ts"
import { type GoAheadCheck, type PlanStanding, proposalStanding } from "./standing.ts"

export const ORIENTATION_SCHEMA = "atelier.orientation"
/** Bumped on any change a client could notice. */
export const ORIENTATION_VERSION = 6

/** Why an open item can or cannot start, in the order they are checked. */
export type Readiness = "startable" | "needs human" | "blocked" | "mission inactive" | "proposed" | "branch exists"

/** A decision someone owes before the item can move, as opposed to work. */
export interface OpenDecision {
  readonly by: "human" | "lead" | "reviewer"
  readonly kind: "needs-human label" | "not built" | "round cap" | "condition rebutted" | "rebuttal"
  readonly finding?: string
  readonly message: string
}

export interface Entry {
  readonly id: string
  readonly title: string
  readonly priority: Priority
  readonly status: ItemStatus
  readonly mission: string | null
  readonly labels: readonly string[]
  /** Where its record was read from: `base`, or the branch shown. */
  readonly source: string
  readonly proposed: boolean
  readonly blockers: readonly { readonly id: string; readonly status: ItemStatus | null }[]
  readonly holder: string | null
  /** Whether the caller holds it as implementer. */
  readonly holds: boolean
  /** The caller's role on it, if any. */
  readonly role: "implementer" | "reviewer" | "lead" | null
  /** For an open item: whether it can start, else the first reason it cannot. */
  readonly readiness: Readiness | null
  /** This round of review and its reviewer, while in review. */
  readonly round: number | null
  readonly reviewer: string | null
  /** The caller's next action and command, and what stands in its way. */
  readonly next: { readonly action: Action; readonly command: string; readonly unmet: readonly Condition[] } | null
  /** For a started item another thread holds: what its holder's next action needs. */
  readonly needs: readonly Condition[]
  /** Once approved on conditions, each open condition. While any is open the item is not plainly approved. */
  readonly fixes: readonly Condition[]
  /** Decisions owed before it can move: separate from whether the work is ready. */
  readonly decisions: readonly OpenDecision[]
  /** Lines of Responses that do not read. */
  readonly malformed: readonly string[]
  /** For a done item: its deferred findings nobody has taken into an item or dropped, named `<item>/<finding>`. */
  readonly deferred: readonly { readonly finding: string; readonly title: string }[]
  /** Labelled needs-human and not finished: a person's decision is open, so implementation is not recommended (`waitsOnHuman`). */
  readonly waitsOnHuman: boolean
  /**
   * For a done item: how it ended, where the base's history establishes it
   * (`endings`), else `unknown`, as where the history was not read. Done is
   * the recorded result, not acceptance. Null for any other status.
   */
  readonly ended: Ending | null
}

/** What a checkout's branch belongs to (`Work.ofBranch`). */
export type BranchRecord = { readonly kind: "item"; readonly id: string } | { readonly kind: "mission"; readonly id: string } | { readonly kind: "backlog"; readonly slug: string }

export interface MissionSummary {
  readonly id: string
  readonly title: string
  readonly status: MissionStatus
  /** `proposed` on an unmerged branch, `agreed` open on the base, `in progress` with a started item. */
  readonly state: "proposed" | "agreed" | "in progress" | "done" | "dropped"
  readonly source: string
  readonly lead: string | null
  readonly planners: readonly string[]
  readonly labels: readonly string[]
  /** Whether its work has begun: an item of it, not proposed elsewhere, is started or done (`missionBegun`). */
  readonly begun: boolean
}

export interface Disputes {
  readonly rebuttals: readonly { item: string; finding: string; title: string; fact: string; judged: readonly { by: string; judged: string }[] }[]
  readonly splitPlanRounds: readonly { mission: string; round: number; reviews: readonly { review: string; reviewer: string | null; model: string | null; verdict: string }[] }[]
  readonly declined: readonly { mission: string; finding: string; reason: string }[]
  readonly notBuilt: readonly { item: string; finding: string; title: string; reason: string }[]
}

export interface MissionView {
  readonly mission: MissionSummary
  readonly items: readonly Entry[]
  readonly disputes: Disputes
  /** Plan reviews by round, and fix-now plan findings no planner answered. */
  readonly planReviews: readonly { review: string; round: number; reviewer: string | null; verdict: string | null }[]
  readonly unanswered: readonly { finding: string; title: string }[]
  readonly resultWritten: boolean
  /** Whether `close` would accept it: every item finished and the Result written. */
  readonly closable: boolean
}

export interface PlanReviewHeld {
  readonly mission: MissionSummary
  readonly round: number
  readonly review: string
  /** The review file, relative to the repository root. */
  readonly path: string
  /** The commit of the plan it reviews. */
  readonly commit: string
  readonly command: string
}

export interface Planned {
  readonly mission: MissionSummary
  /** Independent round 1 verdicts given, of the two a plan needs. */
  readonly firstRoundVerdicts: number
  /** Plan reviews opened and not finished, with their holders. */
  readonly pending: readonly { review: string; reviewer: string | null }[]
  /** Fix-now plan findings no planner answered. */
  readonly unanswered: readonly { finding: string; title: string }[]
  /** What the plan waits on next, as a command where there is one. */
  readonly next: { readonly message: string; readonly command: string | null }
  /** The plan's standing, as `authorizePlan` reads it; its go-ahead is `unchecked` where the Work was read without Git checks. */
  readonly standing: PlanStanding
}

/**
 * Where the guidance for each role the caller holds is, as commands to run as
 * printed; `seat` is `unassigned` for a caller that holds nothing. The model
 * does not read the workflow, so `Work.orient` leaves it null and the client
 * that reads the policy (`atelier-next status`) fills it in. A policy that
 * cannot be read is an `error`, never a failed orientation.
 */
export type OrientationGuidance =
  | { readonly workflow: string; readonly from: string; readonly seats: readonly { readonly seat: string; readonly id: string | null; readonly commands: readonly string[] }[] }
  | { readonly error: string }

export interface Orientation {
  readonly schema: typeof ORIENTATION_SCHEMA
  readonly version: typeof ORIENTATION_VERSION
  readonly caller: string
  readonly repository: { readonly root: string; readonly slug: string; readonly base: string; readonly baseTip: string; readonly branches: boolean }
  /**
   * The checkout the caller runs in: its branch, and the record that branch
   * belongs to by the configured prefix (`Work.ofBranch`). Null where no
   * checkout was read (`--at`, a Work without a session).
   */
  readonly checkout: { readonly branch: string | null; readonly record: BranchRecord | null } | null
  /** Guidance pointers for the caller's roles; null where no client filled them in. */
  readonly guidance: OrientationGuidance | null
  /** Items the caller holds as implementer. */
  readonly held: readonly Entry[]
  /** Items in review whose round's review file the caller holds. */
  readonly reviewing: readonly Entry[]
  /** Plan reviews the caller holds with no verdict yet. */
  readonly reviewingPlans: readonly PlanReviewHeld[]
  /** Proposed missions the caller planned, with what each plan waits on. */
  readonly planning: readonly Planned[]
  /** Missions the caller leads, with their items and disputes. */
  readonly led: readonly MissionView[]
  /** What a thread could start now, most urgent first. */
  readonly startable: readonly Entry[]
  /** Other open items, with the reason each cannot start. */
  readonly cannotStart: readonly Entry[]
  /** Open items labelled needs-human. */
  readonly waitingOnHuman: readonly Entry[]
  /** Started items other threads hold. */
  readonly started: readonly Entry[]
  readonly proposed: { readonly items: readonly Entry[]; readonly missions: readonly MissionSummary[] }
  readonly missionsInProgress: readonly MissionSummary[]
  /** Deferred findings of done items nobody has taken into an item or dropped, named `<item>/<finding>` (`new --from`, `drop`). */
  readonly deferred: readonly { readonly item: string; readonly finding: string; readonly title: string }[]
  /** Items dropped on the base while their branch is still there: nothing is left to do on them. */
  readonly droppedWhileStarted: readonly { id: string; title: string; reason: string | null }[]
  /** Items dropped on their unmerged branch that the base still has open. */
  readonly droppedOnBranch: readonly { id: string; title: string; reason: string | null }[]
  /** Records that do not read. They are left out of everything else. */
  readonly problems: readonly Problem[]
}

// ---------------------------------------------------------------- model

/** The repository's items and missions, as counted, with their facts read once. */
export class Work {
  readonly items!: readonly { located: Located<ItemDir>; dir: ItemDir; facts: ItemFacts; source: string; proposed: boolean }[]
  readonly missions: readonly { located: Located<MissionDir>; dir: MissionDir; facts: MissionFacts; source: string; proposed: boolean }[]
  readonly problems: Problem[]
  /** Items proposed by a plan that was dropped on its branch: shown nowhere. */
  readonly withdrawn: readonly string[]
  private readonly statuses: ReadonlyMap<string, ItemStatus>

  /**
   * `head` holds, for an item, the conditions its branch head adds to its
   * approval (`approvalChecks`), where they were read.
   */
  constructor(
    readonly view: RepositoryView,
    readonly head: ReadonlyMap<string, readonly Condition[]> = new Map(),
    /** For a proposed plan, its go-ahead lines read against Git (`checkGoAhead`), where they were. */
    readonly goAheads: ReadonlyMap<string, GoAheadCheck> = new Map(),
    /** For a done item, how its history says it ended (`endings`), where it was read. */
    readonly endings: ReadonlyMap<string, Ending> = new Map(),
  ) {
    this.problems = [...view.problems]
    const all = view.items.flatMap((located) => {
      const c = counted(located)
      if (!c) return []
      try {
        return [{ located, dir: c.record, facts: new ItemFacts(c.record), source: c.from?.name ?? "base", proposed: itemProposed(located) }]
      } catch (e) {
        this.problems.push(problem(e, c.record.path))
        return []
      }
    })
    this.missions = view.missions.flatMap((located) => {
      const c = countedMission(located)
      if (!c) return []
      try {
        return [{ located, dir: c.record, facts: new MissionFacts(c.record), source: c.from?.name ?? "base", proposed: missionProposed(located) }]
      } catch (e) {
        this.problems.push(problem(e, c.record.path))
        return []
      }
    })
    // A plan dropped on its branch proposes nothing, its items included, as
    // the Rust `list` reads it. Their statuses still answer a blocker lookup.
    const stopped = (i: (typeof all)[number]) =>
      i.proposed && i.dir.item.mission !== null && this.mission(i.dir.item.mission)?.dir.mission.status === "dropped"
    this.items = all.filter((i) => !stopped(i))
    this.withdrawn = all.filter(stopped).map((i) => i.dir.item.id)
    this.statuses = new Map(all.map((i) => [i.dir.item.id, i.dir.item.status]))
  }

  item(id: string) {
    return this.items.find((i) => i.dir.item.id === id)
  }

  mission(id: string) {
    return this.missions.find((m) => m.dir.mission.id === id)
  }

  /**
   * A mission as an item's actions read it: its status as counted (null when
   * no record is found, as `mission_of` reads it), and whether it is agreed
   * on the base (`unagreed`).
   */
  missionFact(id: string): MissionFact {
    const m = this.mission(id)
    return { id, status: m?.dir.mission.status ?? null, agreed: m ? !unagreed(m) : false }
  }

  /**
   * The record a checkout's branch belongs to, by the branch convention and
   * its prefix (`named`): an item or mission this repository has, or a
   * backlog branch. Undefined for the base, another branch, or a record
   * branch whose record is not found.
   */
  ofBranch(branch: string | null | undefined): BranchRecord | undefined {
    if (!branch || branch === this.view.config.baseBranch) return undefined
    const n: Named | undefined = named(this.view.config, branch)
    if (!n) return undefined
    if (n.kind === "backlog") return n
    if (this.item(n.id)) return { kind: "item", id: n.id }
    if (this.mission(n.id)) return { kind: "mission", id: n.id }
    return undefined
  }

  /** The items and missions whose open review `caller` holds. */
  reviewsHeld(caller: string): string[] {
    return [
      ...this.items.filter((i) => i.dir.item.status === "in_review" && i.dir.reviews.some((r) => r.review.verdict === null && r.review.reviewers.at(-1) === caller)).map((i) => i.dir.item.id),
      ...this.missions.filter((m) => m.dir.reviews.some((r) => r.review.verdict === null && r.review.reviewers.at(-1) === caller)).map((m) => m.dir.mission.id),
    ]
  }

  facts(id: string, caller: string): Facts | undefined {
    const i = this.item(id)
    if (!i) return undefined
    const item = i.dir.item
    const mission = item.mission ? this.mission(item.mission) : undefined
    return {
      item: i.facts,
      branch: i.located.branch !== undefined,
      blockers: item.blockedBy.map((b) => ({ id: b, status: this.statuses.get(b) ?? null })),
      mission: item.mission ? this.missionFact(item.mission) : null,
      ...(i.proposed ? { proposed: { on: i.source } } : {}),
      lead: mission?.dir.mission.lead ?? null,
      caller,
      ...(this.head.has(id) ? { head: this.head.get(id)! } : {}),
    }
  }

  entry(id: string, caller: string): Entry | undefined {
    const i = this.item(id)
    const f = this.facts(id, caller)
    if (!i || !f) return undefined
    const item = i.dir.item
    const action = next(f)
    const isHolder = holds(f)
    const file = reviewing(f)
    const missionLead = f.lead
    const role = isHolder ? "implementer" : file ? "reviewer" : missionLead === caller ? "lead" : null
    const fixes = item.status === "approved" ? needsOfApproval(f) : []
    const asked = item.status === "changes_requested" ? Math.max(0, ...i.dir.reviews.map((r) => r.name.round)) : null
    const pending = pendingReview(f)
    return {
      id,
      title: item.title,
      priority: item.priority,
      status: item.status,
      mission: item.mission,
      labels: item.labels,
      source: i.source,
      proposed: i.proposed,
      blockers: f.blockers,
      holder: holder(f),
      holds: isHolder,
      role,
      readiness: item.status === "open" ? readiness(i.proposed, item.labels, unmet("start", f)) : null,
      round: pending?.round ?? asked,
      reviewer: pending?.reviewer ?? null,
      next: action ? { action, command: command(action, id), unmet: unmet(action, f) } : null,
      needs: needs(f),
      fixes,
      decisions: decisions(i.facts, f, asked),
      malformed: STARTED.includes(item.status) ? i.facts.malformedResponses() : [],
      deferred: i.facts.unsettled().map((x) => ({ finding: `${item.id}/${findingKey(x.name)}`, title: x.title })),
      waitsOnHuman: waitsOnHuman(item),
      ended: item.status === "done" ? (this.endings.get(id) ?? { how: "unknown" }) : null,
    }
  }

  summary(id: string): MissionSummary | undefined {
    const m = this.mission(id)
    if (!m) return undefined
    const mission = m.dir.mission
    const own = this.items.filter((i) => i.dir.item.mission === id && !i.proposed)
    const started = own.some((i) => STARTED.includes(i.dir.item.status))
    const state =
      mission.status === "done" || mission.status === "dropped"
        ? mission.status
        : m.proposed || mission.status === "draft"
          ? "proposed"
          : started
            ? "in progress"
            : "agreed"
    return {
      id,
      title: mission.title,
      status: mission.status,
      state,
      source: m.source,
      lead: mission.lead,
      planners: mission.planners,
      labels: mission.labels,
      begun: missionBegun(own.map((i) => i.dir.item.status)),
    }
  }

  disputes(missionId?: string): Disputes {
    const items = this.items.filter((i) => !i.proposed && (missionId === undefined || i.dir.item.mission === missionId))
    const missions = this.missions.filter((m) => missionId === undefined || m.dir.mission.id === missionId)
    return {
      rebuttals: items
        .filter((i) => i.dir.item.status !== "dropped")
        .flatMap((i) =>
          i.facts.rebuttals().map((r) => ({
            item: i.dir.item.id,
            finding: findingKey(r.finding),
            title: r.title,
            fact: r.fact,
            judged: r.judged.map((j) => ({ by: findingKey(j.by), judged: j.judged })),
          })),
        ),
      splitPlanRounds: missions.flatMap((m) =>
        m.facts.splitRounds().map((s) => ({
          mission: m.dir.mission.id,
          round: s.round,
          reviews: s.reviews.map((r) => ({
            review: reviewKey(r.name),
            reviewer: r.review.reviewers.at(-1) ?? null,
            model: r.review.model,
            verdict: r.review.verdict ?? "",
          })),
        })),
      ),
      declined: missions.flatMap((m) => m.facts.declined().map((d) => ({ mission: m.dir.mission.id, finding: findingKey(d.finding), reason: d.reason }))),
      notBuilt: items
        .filter((i) => STARTED.includes(i.dir.item.status))
        .flatMap((i) => i.facts.notBuilt().map((n) => ({ item: i.dir.item.id, finding: findingKey(n.finding.name), title: n.finding.title, reason: n.reason }))),
    }
  }

  private planned(id: string): Planned {
    const m = this.mission(id)!
    const standing = proposalStanding(m.dir, m.source === "base" ? null : m.source, this.goAheads.get(id) ?? null)
    const firstRoundVerdicts = standing.independent
    const pending = standing.pending
    const unanswered = standing.findings.filter((f) => f.answer === null).map((f) => ({ finding: f.finding, title: f.title }))
    const wanted = standing.required - firstRoundVerdicts - m.dir.reviews.filter((r) => r.name.round === 1 && r.review.verdict === null).length
    const human = standing.requirements.find((c) => c.resolver === "human")
    const next = unanswered.length
      ? { message: `answer each fix-now plan finding: ${unanswered.map((u) => u.finding).join(", ")}`, command: `${CLI} respond <finding> --fixed [COMMIT] | --declined '<reason>'` }
      : wanted > 0
        ? { message: `round 1 needs ${wanted === 1 ? "one more independent reviewer" : "two independent reviewers"}: start a thread that did not plan it for each, with this task and nothing else`, command: `In ${this.view.root}, run ${CLI} review ${id} and follow what it prints.` }
        : pending.length
          ? { message: `waiting on its plan review${pending.length > 1 ? "s" : ""} by ${pending.map((p) => p.reviewer ?? "?").join(", ")}`, command: null }
          : human
            ? { message: `waiting on the human: ${human.message}`, command: null }
            : standing.ready
              ? { message: "its reviews are in and the human's go-ahead covers it: it is agreed once its branch merges", command: null }
              : { message: "its reviews are in: authorization shows whether the human's go-ahead covers the plan as it stands", command: `${CLI} authorize ${id}` }
    return { mission: this.summary(id)!, firstRoundVerdicts, pending, unanswered, next, standing }
  }

  missionView(id: string, caller: string): MissionView | undefined {
    const m = this.mission(id)
    const mission = this.summary(id)
    if (!m || !mission) return undefined
    const items = this.items
      .filter((i) => i.dir.item.mission === id)
      .map((i) => this.entry(i.dir.item.id, caller)!)
      .sort(byLifecycle)
    return {
      mission,
      items,
      disputes: this.disputes(id),
      planReviews: m.dir.reviews.map((r) => ({ review: reviewKey(r.name), round: r.name.round, reviewer: r.review.reviewers.at(-1) ?? null, verdict: r.review.verdict })),
      unanswered: m.facts.unanswered().map((f) => ({ finding: findingKey(f.name), title: f.title })),
      resultWritten: m.facts.resultWritten(),
      closable: m.dir.mission.status === "open" && !m.proposed && items.every((i) => isFinished(i.status)) && m.facts.resultWritten(),
    }
  }

  /** What `caller` holds and can do, read from `checkout` when the caller's checkout is known. */
  orient(caller: string, checkout?: { readonly branch: string | null }): Orientation {
    const entries = this.items.map((i) => this.entry(i.dir.item.id, caller)!)
    const base = entries.filter((e) => !e.proposed)
    const open = base.filter((e) => e.status === "open")
    const urgent = (a: Entry, b: Entry) => PRIORITY_ORDER.indexOf(a.priority) - PRIORITY_ORDER.indexOf(b.priority) || cmp(a.id, b.id)
    const summaries = this.missions.map((m) => this.summary(m.dir.mission.id)!)
    return {
      schema: ORIENTATION_SCHEMA,
      version: ORIENTATION_VERSION,
      caller,
      repository: {
        root: this.view.root,
        slug: this.view.config.slug,
        base: this.view.config.baseBranch,
        baseTip: this.view.baseTip,
        branches: this.view.branches,
      },
      checkout: checkout ? { branch: checkout.branch, record: this.ofBranch(checkout.branch) ?? null } : null,
      guidance: null,
      held: base.filter((e) => e.holds && STARTED.includes(e.status)).sort((a, b) => cmp(a.id, b.id)),
      reviewing: base.filter((e) => e.role === "reviewer"),
      reviewingPlans: this.missions
        .filter((m) => m.proposed)
        .flatMap((m) =>
          m.dir.reviews
            .filter((r) => r.review.verdict === null && r.review.reviewers.at(-1) === caller)
            .map((r) => ({
              mission: this.summary(m.dir.mission.id)!,
              round: r.name.round,
              review: reviewKey(r.name),
              path: r.path,
              commit: r.review.commit,
              command: `${CLI} verdict approve|changes ${m.dir.mission.id}`,
            })),
        ),
      planning: this.missions.filter((m) => m.proposed && m.dir.mission.planners.includes(caller)).map((m) => this.planned(m.dir.mission.id)),
      led: summaries
        .filter((m) => m.lead === caller && (m.status === "open"))
        .map((m) => this.missionView(m.id, caller)!),
      startable: open.filter((e) => e.readiness === "startable").sort(urgent),
      cannotStart: open.filter((e) => e.readiness !== "startable" && e.readiness !== "needs human").sort(urgent),
      waitingOnHuman: open.filter((e) => e.readiness === "needs human"),
      started: base.filter((e) => STARTED.includes(e.status) && !e.holds).sort((a, b) => cmp(a.id, b.id)),
      proposed: { items: entries.filter((e) => e.proposed), missions: summaries.filter((m) => m.state === "proposed") },
      missionsInProgress: summaries.filter((m) => m.state === "in progress"),
      deferred: this.items.flatMap((i) => i.facts.unsettled().map((x) => ({ item: i.dir.item.id, finding: `${i.dir.item.id}/${findingKey(x.name)}`, title: x.title }))),
      // Dropped on the base: a drop only on the item's branch is in droppedOnBranch alone.
      droppedWhileStarted: this.items
        .filter((i) => i.dir.item.status === "dropped" && i.located.base?.item.status === "dropped" && i.located.branch !== undefined)
        .map((i) => ({ id: i.dir.item.id, title: i.dir.item.title, reason: i.facts.dropped() ?? null })),
      droppedOnBranch: this.view.items.flatMap((l) => {
        const b = l.branch
        if (!b || b.merged || !b.record || b.record.item.status !== "dropped" || l.base?.item.status === "dropped") return []
        // Only its Report is read: its reviews may not parse, and a record
        // that does not read is a problem, never a failed orientation.
        return [{ id: l.id, title: b.record.item.title, reason: md.dropped(b.record.item.body, "Report") ?? null }]
      }),
      problems: this.problems,
    }
  }
}

/** The executable that runs the lifecycle commands until the cutover renames it. */
export const CLI = "atelier-next"

/**
 * The command for `action`. `start`, `review` and the verdicts name the
 * record; `submit` acts on the checkout's branch. `merge` is still the
 * installed tracker's until the delivery item (atelier-2463) ports it.
 */
export function command(action: Action, id: string): string {
  if (action === "merge") return "atelier merge"
  if (action === "submit") return `${CLI} submit`
  if (action.startsWith("verdict")) return `${CLI} ${COMMAND[action]} ${id}`
  return `${CLI} ${COMMAND[action]} ${id}`
}

function problem(e: unknown, file: string): Problem {
  const p = (e as { problem?: Problem }).problem
  return p ?? { file, field: "record", message: e instanceof Error ? e.message : String(e) }
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const LIFECYCLE: readonly ItemStatus[] = ["open", "building", "in_review", "changes_requested", "approved", "done", "dropped"]
function byLifecycle(a: Entry, b: Entry) {
  return LIFECYCLE.indexOf(a.status) - LIFECYCLE.indexOf(b.status) || PRIORITY_ORDER.indexOf(a.priority) - PRIORITY_ORDER.indexOf(b.priority) || cmp(a.id, b.id)
}

function readiness(proposed: boolean, labels: readonly string[], unmetStart: readonly Condition[]): Readiness {
  if (proposed) return "proposed"
  if (labels.includes(NEEDS_HUMAN)) return "needs human"
  if (unmetStart.some((x) => x.kind === "blocked")) return "blocked"
  if (unmetStart.some((x) => x.kind === "mission not open")) return "mission inactive"
  if (unmetStart.some((x) => x.kind === "branch exists")) return "branch exists"
  return "startable"
}

function needsOfApproval(f: Facts): Condition[] {
  return needs({ ...f, caller: holder(f) ?? f.caller }).filter((x) => x.kind === "unfixed" || x.kind === "condition rebutted" || x.kind === "waits on lead")
}

/** The decisions owed on an item, by whom: kept apart from the work it needs. */
function decisions(item: ItemFacts, f: Facts, asked: number | null): OpenDecision[] {
  const out: OpenDecision[] = []
  const status = item.item.status
  if (waitsOnHuman(item.item))
    out.push({ by: "human", kind: "needs-human label", message: "labelled needs-human: it waits on a human's answer" })
  if (STARTED.includes(status)) {
    for (const n of item.notBuilt())
      out.push({ by: "lead", kind: "not built", finding: findingKey(n.finding.name), message: `${findingKey(n.finding.name)} was not built: ${n.reason}` })
    for (const t of item.terms())
      if (t.answer.kind === "rebutted")
        out.push({ by: "reviewer", kind: "condition rebutted", finding: findingKey(t.finding.name), message: `condition ${findingKey(t.finding.name)} was rebutted; the next round judges it` })
    const capped = roundCap(f)
    if (capped) out.push({ by: capped.resolver === "human" ? "human" : "lead", kind: "round cap", message: `round ${asked} asked for changes; ${capped.resolver === "human" ? "the human" : "the mission's lead"} rules before another round` })
    if (status === "in_review") {
      const r = round(f)
      for (const reb of item.rebuttals())
        if (!reb.judged.length && reb.finding.review.round < r.number)
          out.push({ by: "reviewer", kind: "rebuttal", finding: findingKey(reb.finding), message: `${findingKey(reb.finding)} was rebutted; this round's reviewer keeps or withdraws it` })
    }
  }
  return out
}
