// A plan's standing: how many independent verdicts it has of those it
// needs, each requirement still outstanding, and the human's go-ahead with
// what it must cover. One typed value that `authorizePlan`, the
// orientation, an amendment's gate and the clients that read them share.
// It is computed from records alone; what needs Git (whether a go-ahead
// still covers the plan, whether a reviewed commit is in the branch's
// history) is checked by the caller and passed in.
import { type Condition, refusal } from "./actions.ts"
import { type MissionDir, type ReviewFile, allFindings } from "./findings.ts"
import type { GoAhead } from "./lifecycle.ts"
import { type Finding, type Verdict, findingKey, parsePlanResponses, reviewKey, sameFinding } from "./records.ts"

/** What a plan's go-ahead lines say against the plan as it stands; checked against Git by `checkGoAhead`. */
export interface GoAheadCheck {
  /** The latest go-ahead given at a commit whose plan sections read as they do now. */
  readonly covering: GoAhead | null
  /** How many go-ahead lines read. */
  readonly given: number
  /** Each line that does not read. */
  readonly invalid: readonly string[]
}

/**
 * Where the human's go-ahead stands: `covered` by one, `missing` with none
 * given, `stale` when every one given covers an earlier version of the
 * sections, `unchecked` where it was not read against Git, `not needed`
 * where the change touches no section one covers, and `earlier rule` for a
 * plan merged before go-aheads were recorded.
 */
export type GoAheadState = "covered" | "missing" | "stale" | "unchecked" | "not needed" | "earlier rule"

export interface StandingReview {
  readonly review: string
  readonly round: number
  readonly reviewer: string | null
  readonly commit: string
  readonly verdict: Verdict | null
  /** Why it does not count as an independent verdict; null when it counts. */
  readonly notCounted: string | null
}

export interface PlanStanding {
  readonly mission: string
  /** A proposed plan, an amendment of an agreed one on a backlog branch, or an agreed plan as merged. */
  readonly kind: "proposal" | "amendment" | "agreed"
  /** Where it was read: the plan's or amendment's branch, or null for the base. */
  readonly branch: string | null
  /** Independent verdicts it needs: two for a proposal, one for an amendment. */
  readonly required: number
  /** Independent verdicts it has, in the round that counts. */
  readonly independent: number
  /** The round whose verdicts count. */
  readonly round: number
  /** The round a new review opens: the needed one until it has its verdicts, then a later optional one. */
  readonly nextRound: number
  readonly reviews: readonly StandingReview[]
  /** Reviews opened with no verdict yet. */
  readonly pending: readonly { readonly review: string; readonly reviewer: string | null }[]
  /** Fix-now findings that need a planner's answer, with the answer given, if any. */
  readonly findings: readonly { readonly finding: string; readonly title: string; readonly answer: string | null }[]
  /** The human's go-ahead: where it stands, the sections it must cover, and the one that covers them. */
  readonly goAhead: { readonly state: GoAheadState; readonly covers: readonly string[]; readonly covering: GoAhead | null }
  /** Each requirement still outstanding, in order, each naming who resolves it; the go-ahead's is the human's decision. */
  readonly requirements: readonly Condition[]
  /** Whether nothing is outstanding and the go-ahead is known to cover it. */
  readonly ready: boolean
}

export interface StandingInput {
  readonly kind: "proposal" | "amendment"
  /** The mission as the plan's or amendment's branch holds it. */
  readonly dir: MissionDir
  readonly branch: string | null
  /** The reviews of this proposal or amendment: for an amendment, only those its branch adds. */
  readonly reviews: readonly ReviewFile[]
  /** Threads whose verdict is not independent: a proposal's planners; for an amendment also its lead and the human, who may amend it. */
  readonly notIndependent: ReadonlySet<string>
  /** Reasons a review does not count that only Git can tell, by review name. */
  readonly checked?: ReadonlyMap<string, string>
  /** The plan sections the go-ahead must cover; none where the change touches none. */
  readonly covers: readonly string[]
  /** The go-ahead lines read against Git; null where they were not. */
  readonly goAhead: GoAheadCheck | null
  /** The commands a requirement points at. */
  readonly commands: { readonly review: string; readonly authorize: string }
}

/** The sections of a plan a go-ahead covers: a change to one needs another. */
export const PLAN_SECTIONS = ["Why", "Outcome", "Success criteria", "Scope", "Authority"] as const

const fixNowUnsettled = (f: Finding) => f.recommendation === "fix now" && f.now !== "fixed" && f.now !== "withdrawn" && f.decided === null

/**
 * The standing of a proposed plan or an amendment, as Rust's
 * `PlanChange::standing` counts it. A proposal's round 1 counts; an
 * amendment's first round with an independent verdict. A review counts with
 * a verdict (never conditional: the reader refuses one), by a thread outside `notIndependent`
 * who gave no other counted verdict. A proposal's fix-now findings of its
 * counted round need answers, never a later round's; an amendment's those of
 * its counted reviews.
 */
export function planStanding(o: StandingInput): PlanStanding {
  const id = o.dir.mission.id
  const amendment = o.kind === "amendment"
  const required = amendment ? 1 : 2
  const own = [...o.reviews].sort((a, b) => a.name.round - b.name.round || (a.name.suffix < b.name.suffix ? -1 : a.name.suffix > b.name.suffix ? 1 : 0))
  let round = amendment ? (own[0]?.name.round ?? 1) : 1
  let reviews: StandingReview[] = []
  for (const file of own) {
    if (file.name.round !== round) {
      if (!amendment || reviews.some((r) => r.notCounted === null)) break
      round = file.name.round
      reviews = []
    }
    reviews.push({
      review: reviewKey(file.name),
      round: file.name.round,
      reviewer: file.review.reviewers.at(-1) ?? null,
      commit: file.review.commit,
      verdict: file.review.verdict,
      notCounted: notCounted(file, o.notIndependent, reviews) ?? o.checked?.get(reviewKey(file.name)) ?? null,
    })
  }
  const counted = reviews.filter((r) => r.notCounted === null)
  const independent = counted.length

  let nextRound = round
  if (independent >= required) {
    const latest = Math.max(round, ...own.map((r) => r.name.round))
    const unfinished = latest > round && own.some((r) => r.name.round === latest && r.review.verdict === null)
    nextRound = unfinished ? latest : latest + 1
  }

  const responses = parsePlanResponses(o.dir.mission.body).flatMap((l) => (l.ok ? [l.value] : []))
  // Only the counted round's findings need answers, as in Rust: a later plan
  // round is advisory, so its findings, and a finding it carries again, ask
  // the planner nothing more (docs/product.md, "A later plan round is advisory").
  const asked = own.filter((f) => f.name.round === round && (!amendment || counted.some((r) => r.review === reviewKey(f.name))))
  const findings = allFindings(asked)
    .filter(fixNowUnsettled)
    .map((f) => {
      const r = responses.find((x) => sameFinding(x.finding, f.name))
      return { finding: findingKey(f.name), title: f.title, answer: r ? (r.kind === "fixed" ? `fixed in ${r.commit}` : `declined: ${r.reason}`) : null }
    })

  const requirements: Condition[] = []
  if (!amendment)
    for (const r of own.filter((r) => r.name.round === 1)) {
      const planner = r.review.reviewers.find((x) => o.notIndependent.has(x))
      if (planner) requirements.push(refusal("planner reviews", "reviewer", `plan review ${reviewKey(r.name)} is by ${planner}, who planned ${id}, so it does not count`))
    }
  if (independent < required) {
    const why = reviews.filter((r) => r.notCounted).map((r) => `${r.review} ${r.notCounted}`)
    requirements.push(
      amendment
        ? refusal("too few plan reviews", "reviewer", `the amendment of ${id}'s plan${o.branch ? ` on ${o.branch}` : ""} has no independent verdict${why.length ? ` (${why.join("; ")})` : ""}: a thread that is not its lead, a planner or the human runs ${o.commands.review}`)
        : refusal("too few plan reviews", "reviewer", `round 1 has ${independent} independent verdict${independent === 1 ? "" : "s"} and needs two, by threads that did not plan ${id}: run ${o.commands.review} in two such threads`),
    )
  }
  for (const f of findings) if (f.answer === null) requirements.push(refusal("plan finding unanswered", "planner", `${amendment ? "amendment" : "plan"} finding ${f.finding} has no answer: ${f.title}`))

  let state: GoAheadState
  if (!o.covers.length) state = "not needed"
  else if (!o.goAhead) state = "unchecked"
  else {
    for (const m of o.goAhead.invalid) requirements.push(refusal("invalid input", "planner", m))
    state = o.goAhead.covering ? "covered" : o.goAhead.given ? "stale" : "missing"
  }
  const sections = o.covers.join(", ")
  if (state === "stale")
    requirements.push(refusal("stale go-ahead", "human", `the human's go-ahead covers ${id}'s plan as it was before ${sections} changed: ask the human again, then record it with ${o.commands.authorize}`, true))
  if (state === "missing")
    requirements.push(refusal("no go-ahead", "human", `the human has not given a go-ahead for ${id}'s plan as it stands, which covers ${sections}: once they direct it, record it with ${o.commands.authorize}`, true))

  return {
    mission: id,
    kind: o.kind,
    branch: o.branch,
    required,
    independent,
    round,
    nextRound,
    reviews,
    pending: own.filter((r) => r.review.verdict === null).map((r) => ({ review: reviewKey(r.name), reviewer: r.review.reviewers.at(-1) ?? null })),
    findings,
    goAhead: { state, covers: o.covers, covering: o.goAhead?.covering ?? null },
    requirements,
    ready: requirements.length === 0 && state !== "unchecked",
  }
}

function notCounted(file: ReviewFile, notIndependent: ReadonlySet<string>, prior: readonly StandingReview[]): string | null {
  const v = file.review.verdict
  if (v === null) return "has no verdict"
  const by = file.review.reviewers.at(-1)
  if (!by?.trim()) return "names no reviewer"
  const not = file.review.reviewers.find((r) => notIndependent.has(r))
  if (not) return `is by ${not}, who is not independent of the plan`
  if (prior.some((r) => r.notCounted === null && r.reviewer === by)) return `is by ${by}, whose verdict already counts`
  return null
}

/** The standing of an agreed plan as merged: nothing outstanding, with the go-ahead it merged under, if any. */
export function agreedStanding(dir: MissionDir, covering: GoAhead | null): PlanStanding {
  return {
    mission: dir.mission.id,
    kind: "agreed",
    branch: null,
    required: 0,
    independent: 0,
    round: 0,
    nextRound: 0,
    reviews: [],
    pending: [],
    findings: [],
    goAhead: { state: covering ? "covered" : "earlier rule", covers: [], covering },
    requirements: [],
    ready: true,
  }
}


/** The standing of proposed plan `dir`, read from `branch`, with its go-ahead lines as `goAhead` read them (null: not read). */
export function proposalStanding(dir: MissionDir, branch: string | null, goAhead: GoAheadCheck | null): PlanStanding {
  const id = dir.mission.id
  return planStanding({
    kind: "proposal",
    dir,
    branch,
    reviews: dir.reviews,
    notIndependent: new Set(dir.mission.planners),
    covers: PLAN_SECTIONS,
    goAhead,
    commands: { review: `atelier review ${id}`, authorize: `atelier authorize ${id} --from <whom> --direction '<their words>'` },
  })
}
