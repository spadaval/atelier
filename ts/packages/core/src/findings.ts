// What the reviews and responses of one item or mission say together: which
// fix-now findings are open, who an open finding waits on, and the conditions
// of a conditional approval. Ported from crates/atelier-core/src/model/review.rs,
// review.rs, conditional.rs and disputed.rs.
import * as md from "./markdown.ts"
import {
  type Decision,
  type Finding,
  type FindingName,
  type Item,
  type Mission,
  type PlanResponse,
  type Read,
  type Response,
  type Review,
  type ReviewName,
  parseDecisions,
  parseFindings,
  parsePlanResponses,
  parseResponses,
  sameFinding,
  sameReview,
} from "./records.ts"

export interface ReviewFile {
  readonly path: string
  readonly name: ReviewName
  readonly review: Review
}

/** An item record and its reviews, oldest round first. */
export interface ItemDir {
  readonly path: string
  readonly item: Item
  readonly reviews: readonly ReviewFile[]
}

/** A mission record and its plan reviews, oldest round first. */
export interface MissionDir {
  readonly path: string
  readonly mission: Mission
  readonly reviews: readonly ReviewFile[]
}

export function allFindings(reviews: readonly ReviewFile[]): Finding[] {
  return reviews.flatMap((r) => parseFindings(r.path, r.name, r.review.body))
}

/** Whether `finding` is an open fix-now finding, given every finding of its item. */
export function isOpen(finding: Finding, findings: readonly Finding[], decisions: readonly Decision[]): boolean {
  const closesCarried = finding.now === "fixed" || finding.now === "withdrawn" || finding.decided !== null
  const carriedLater = findings.some(
    (later) => sameFinding(later.was, finding.name) && later.name.review.round > finding.name.review.round,
  )
  const decided = decisions.some((d) => sameFinding(d.finding, finding.name) && d.outcome !== null)
  return finding.recommendation === "fix now" && !closesCarried && !carriedLater && !decided
}

export function isDeferred(finding: Finding, findings: readonly Finding[], decisions: readonly Decision[]): boolean {
  const decided = decisions.some((d) => sameFinding(d.finding, finding.name) && d.outcome === "defer")
  const carriedLater = findings.some(
    (later) => sameFinding(later.was, finding.name) && later.name.review.round > finding.name.review.round,
  )
  return (finding.recommendation === "defer" || finding.decided === "defer" || decided) && !carriedLater
}

/** The finding named `name`, then each finding it carries, back to the first. */
export function chain(name: FindingName, findings: readonly Finding[]): Finding[] {
  const found = findings.find((f) => sameFinding(f.name, name))
  const out = found ? [found] : []
  for (;;) {
    const at = out[out.length - 1]
    const was = at?.was
    if (!at || !was || was.review.round >= at.name.review.round) break
    const next = findings.find((f) => sameFinding(f.name, was))
    if (!next) break
    out.push(next)
  }
  return out
}

/**
 * How the implementer answered open finding `name`: its own line, or where it
 * has none, a `not built` line on a finding it carries.
 */
export function answer(name: FindingName, findings: readonly Finding[], responses: readonly Response[]): Response | undefined {
  const links = chain(name, findings)
  for (let at = 0; at < links.length; at++) {
    const response = responses.find((r) => sameFinding(r.finding, links[at]!.name))
    if (!response) continue
    return at === 0 || response.kind === "not built" ? response : undefined
  }
  return undefined
}

export function waitsOnLead(name: FindingName, findings: readonly Finding[], responses: readonly Response[]): string | undefined {
  const a = answer(name, findings, responses)
  return a?.kind === "not built" ? a.reason : undefined
}

/** The facts one item's body and reviews give, read once. */
export class ItemFacts {
  readonly findings: readonly Finding[]
  readonly decisions: readonly Decision[]
  readonly responseLines: readonly Read<Response>[]
  readonly responses: readonly Response[]

  constructor(readonly dir: ItemDir) {
    this.findings = allFindings(dir.reviews)
    this.decisions = parseDecisions(dir.path, dir.item.body)
    this.responseLines = parseResponses(dir.item.body)
    this.responses = this.responseLines.flatMap((l) => (l.ok ? [l.value] : []))
  }

  get item() {
    return this.dir.item
  }

  malformedResponses(): string[] {
    return this.responseLines.flatMap((l) => (l.ok ? [] : [l.message]))
  }

  checklist() {
    return md.checklist(this.dir.item.body)
  }

  section(heading: string) {
    return md.section(this.dir.item.body, 2, heading)
  }

  reportWritten() {
    return md.written(this.dir.item.body, "Report")
  }

  dropped() {
    return md.dropped(this.dir.item.body, "Report")
  }

  isOpen(f: Finding) {
    return isOpen(f, this.findings, this.decisions)
  }

  /** The review whose verdict approved the item: one of the latest round's. */
  approval(): ReviewFile | undefined {
    const rounds = this.dir.reviews.map((r) => r.name.round)
    if (!rounds.length) return undefined
    const latest = Math.max(...rounds)
    return this.dir.reviews.find(
      (r) => r.name.round === latest && (r.review.verdict === "approve" || r.review.verdict === "conditional"),
    )
  }

  conditional(): ReviewFile | undefined {
    const a = this.approval()
    return a?.review.verdict === "conditional" ? a : undefined
  }

  /** Each condition of a conditional approval, with its answer. */
  terms(): Term[] {
    const file = this.conditional()
    if (!file) return []
    return this.findings
      .filter((f) => sameReview(f.name.review, file.name) && this.isOpen(f))
      .map((finding) => ({ finding, answer: termAnswer(finding.name, this.findings, this.responses) }))
  }

  /** Conditions of a done item's conditional approval it merged answered fixed. */
  discharged(): FindingName[] {
    if (this.item.status !== "done") return []
    return this.terms().flatMap((t) => (t.answer.kind === "fixed" ? [t.finding.name] : []))
  }

  /** Fix-now findings no later round, legacy decision or conditional merge closed. */
  openFindings(): Finding[] {
    const discharged = this.discharged()
    return this.findings.filter((f) => this.isOpen(f) && !discharged.some((d) => sameFinding(d, f.name)))
  }

  /** Open fix-now findings answered `not built`: questions for the mission's lead. */
  notBuilt(): { finding: Finding; reason: string }[] {
    return this.openFindings().flatMap((finding) => {
      const reason = waitsOnLead(finding.name, this.findings, this.responses)
      return reason === undefined ? [] : [{ finding, reason }]
    })
  }

  /** Each rebutted finding with what later rounds with a verdict made of it. */
  rebuttals(): Rebuttal[] {
    return this.responses.flatMap((r) => {
      if (r.kind !== "rebutted") return []
      const title = this.findings.find((f) => sameFinding(f.name, r.finding))?.title ?? ""
      const judged = this.findings
        .filter((later) => sameFinding(later.was, r.finding) && later.name.review.round > r.finding.review.round)
        .filter((later) => this.dir.reviews.some((v) => sameReview(v.name, later.name.review) && v.review.verdict !== null))
        .flatMap((later) => {
          const j: Judged | undefined =
            later.decided !== null
              ? `decided ${later.decided}`
              : later.now === "fixed"
                ? "fixed"
                : later.now === "withdrawn"
                  ? "withdrawn"
                  : later.now === "kept" && later.recommendation !== "fix now"
                    ? `lowered to ${later.recommendation}`
                    : later.now === "kept"
                      ? "kept"
                      : undefined
          return j ? [{ by: later.name, judged: j }] : []
        })
      return [{ finding: r.finding, title, fact: r.fact, judged }]
    })
  }

  /** Deferred findings of a done item nobody took into an item or dropped. */
  unsettled(): Finding[] {
    if (this.item.status !== "done") return []
    return this.findings.filter((f) => isDeferred(f, this.findings, this.decisions) && f.settlement === null)
  }
}

export type Judged = "kept" | "withdrawn" | "fixed" | `lowered to ${string}` | `decided ${string}`

export interface Rebuttal {
  readonly finding: FindingName
  readonly title: string
  readonly fact: string
  readonly judged: readonly { readonly by: FindingName; readonly judged: Judged }[]
}

export type TermAnswer =
  | { readonly kind: "none" }
  | { readonly kind: "fixed"; readonly commit: string }
  | { readonly kind: "rebutted" }
  | { readonly kind: "not built"; readonly reason: string }
  | { readonly kind: "conflicting" }

export interface Term {
  readonly finding: Finding
  readonly answer: TermAnswer
}

function termAnswer(name: FindingName, findings: readonly Finding[], responses: readonly Response[]): TermAnswer {
  const own = new Map<string, Response>()
  for (const r of responses) if (sameFinding(r.finding, name)) own.set(JSON.stringify(r), r)
  const lines = [...own.values()]
  if (lines.length === 0) {
    const reason = waitsOnLead(name, findings, responses)
    return reason === undefined ? { kind: "none" } : { kind: "not built", reason }
  }
  if (lines.length > 1) return { kind: "conflicting" }
  const r = lines[0]!
  switch (r.kind) {
    case "fixed":
      return { kind: "fixed", commit: r.commit }
    case "rebutted":
      return { kind: "rebutted" }
    case "not built":
      return { kind: "not built", reason: r.reason }
  }
}

/** The facts of one mission's body and plan reviews. */
export class MissionFacts {
  readonly findings: readonly Finding[]
  readonly responseLines: readonly Read<PlanResponse>[]

  constructor(readonly dir: MissionDir) {
    this.findings = allFindings(dir.reviews)
    this.responseLines = parsePlanResponses(dir.mission.body)
  }

  get responses(): PlanResponse[] {
    return this.responseLines.flatMap((l) => (l.ok ? [l.value] : []))
  }

  resultWritten() {
    return md.written(this.dir.mission.body, "Result")
  }

  /** Fix-now plan findings a planner still owes an answer. */
  unanswered(): Finding[] {
    return this.findings.filter(
      (f) =>
        f.recommendation === "fix now" &&
        f.now !== "fixed" &&
        f.now !== "withdrawn" &&
        f.decided === null &&
        !this.responses.some((r) => sameFinding(r.finding, f.name)),
    )
  }

  /** Rounds of the plan review whose reviewers gave different verdicts. */
  splitRounds(): { round: number; reviews: ReviewFile[] }[] {
    const rounds = [...new Set(this.dir.reviews.map((r) => r.name.round))].sort((a, b) => a - b)
    return rounds.flatMap((round) => {
      const reviews = this.dir.reviews.filter((r) => r.name.round === round && r.review.verdict !== null)
      const verdicts = new Set(reviews.map((r) => (r.review.verdict === "changes" ? "changes" : "approve")))
      return verdicts.size > 1 ? [{ round, reviews }] : []
    })
  }

  declined() {
    return this.responses.flatMap((r) => (r.kind === "declined" ? [r] : []))
  }
}
