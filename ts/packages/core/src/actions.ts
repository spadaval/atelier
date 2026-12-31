// What a thread would do next on an item and what stands in its way. Ported
// from crates/atelier-core/src/actions.rs (`next`, `unmet`) and conditional.rs,
// for reading: the record alone, with no checkout.
import { type ItemFacts, waitsOnLead, answer, chain, isOpen } from "./findings.ts"
import { type Decision, type Finding, type FindingName, type ItemStatus, type MissionStatus, type Response, findingKey, sameFinding, sameReview } from "./records.ts"
import type { ReviewFile } from "./findings.ts"
import { rulingOn } from "./override.ts"
import { CHECKLIST_HEADING } from "./markdown.ts"

export type Action =
  | "start"
  | "take over"
  | "submit"
  | "review"
  | "verdict changes"
  | "verdict approve"
  | "verdict conditional"
  | "merge"

/** The command each action runs, after `atelier`. */
export const COMMAND: Record<Action, string> = {
  start: "start",
  "take over": "start",
  submit: "submit",
  review: "review",
  "verdict changes": "verdict changes",
  "verdict approve": "verdict approve",
  "verdict conditional": "verdict conditional",
  merge: "merge",
}

export const STARTED: readonly ItemStatus[] = ["building", "in_review", "changes_requested", "approved"]
/** The label of an item that waits on a person's decision. */
export const NEEDS_HUMAN = "needs-human"

// The stage predicates every client reads, so none keeps its own copy.

/** Someone holds it and has not finished: building, in review, changes requested or approved. */
export const isStarted = (status: ItemStatus) => STARTED.includes(status)
/** It ended: done or dropped. */
export const isFinished = (status: ItemStatus) => status === "done" || status === "dropped"
/** Whether a blocker in `status` (null when no record is found) lets the item it blocks start: only `done` does. */
export const blockerSatisfied = (status: ItemStatus | null) => status === "done"
/** Whether an item waits on a person's decision: labelled needs-human and not finished. */
export const waitsOnHuman = (item: { readonly labels: readonly string[]; readonly status: ItemStatus }) =>
  item.labels.includes(NEEDS_HUMAN) && !isFinished(item.status)
/** Whether a mission's work has begun, given its items' statuses (those proposed elsewhere left out): one is started or done. */
export const missionBegun = (statuses: Iterable<ItemStatus>) => [...statuses].some((s) => isStarted(s) || s === "done")
/** From this round, changes requested go to the mission's lead before another round. */
export const ROUND_CAP = 3

/** Who can resolve a condition: a role's next step, or a decision someone owes. */
export type Resolver = "implementer" | "reviewer" | "lead" | "human" | "blocker" | "planner"

/**
 * A condition of an action that does not hold. `decision` marks one that waits
 * on someone's judgment rather than on work: a question to the lead or the
 * human, or a rebuttal the next reviewer judges.
 */
export type Condition = { readonly resolver: Resolver; readonly decision: boolean; readonly message: string } & (
  | { readonly kind: "blocked"; readonly id: string; readonly status: ItemStatus | null }
  | { readonly kind: "mission not open"; readonly id: string; readonly status: MissionStatus | null; readonly agreed: boolean }
  | { readonly kind: "branch exists" }
  | { readonly kind: "no branch" }
  | { readonly kind: "unticked"; readonly text: string }
  | { readonly kind: "no report" }
  | { readonly kind: "no response"; readonly finding: string; readonly title: string; readonly rebutted: boolean }
  | { readonly kind: "former implementer" }
  | { readonly kind: "decided"; readonly finding: string }
  | { readonly kind: "no open finding" }
  | { readonly kind: "open finding"; readonly finding: string; readonly title: string }
  | { readonly kind: "unfixed"; readonly finding: string; readonly title: string; readonly why: "no response" | "conflicting" }
  | { readonly kind: "condition rebutted"; readonly finding: string; readonly title: string }
  | { readonly kind: "waits on lead"; readonly finding: string; readonly title: string; readonly reason: string }
  | { readonly kind: "no approval" }
  | { readonly kind: "malformed response"; readonly message: string }
  | { readonly kind: "uncarried"; readonly finding: string; readonly title: string }
  | { readonly kind: "requirements changed"; readonly sections: readonly string[]; readonly reviewed: string }
  | { readonly kind: "fix before verdict"; readonly finding: string; readonly commit: string; readonly verdict: string | null }
  | { readonly kind: "refused"; readonly reason: Reason }
  | { readonly kind: "round cap"; readonly round: number }
)

/**
 * Why a lifecycle operation is refused when no finer condition says it: the
 * caller is not the one who may act, the record is in the wrong state, or
 * what it was given does not hold.
 */
export type Reason =
  | "not found"
  | "wrong status"
  | "not holder"
  | "self review"
  | "planner reviews"
  | "proposed"
  | "agreed"
  | "behind"
  | "stale"
  | "invalid review"
  | "no writeup"
  | "no checklist"
  | "invalid input"
  | "not lead"
  | "item open"
  | "no result"
  | "too few plan reviews"
  | "plan finding unanswered"
  | "branch"
  | "no amendment"
  | "settled"
  | "not deferred"
  | "not a rule"
  | "check failed"
  | "not reshaped"
  // Delivery (atelier-2463): what a merge refuses.
  | "code"
  | "plan change"
  | "started elsewhere"
  | "finished on base"
  | "dirty"
  | "conflict"
  | "moved"
  | "invalid records"
  | "unfinished"
  // A merge whose `atelier.ts` names another base branch or forge remote than Git does.
  | "renames base"
  // A declared document of the merged tree that is missing, lacks a heading or has a broken link.
  | "documents"
  | "validator"
  // The forge's merge (atelier-00p7): the forge cannot be read or refused, and CI on the head.
  | "forge"
  | "ci"

export function refusal(reason: Reason, resolver: Resolver, message: string, decision = false): Condition {
  return { kind: "refused", reason, resolver, decision, message }
}

const c = {
  blocked: (id: string, status: ItemStatus | null): Condition => ({
    kind: "blocked",
    id,
    status,
    resolver: "blocker",
    decision: false,
    message: `blocked by ${id}, which is ${status === null ? "not found" : status.replace("_", " ")}`,
  }),
  missionNotOpen: (id: string, status: MissionStatus | null, agreed: boolean): Condition => ({
    kind: "mission not open",
    id,
    status,
    agreed,
    resolver: "planner",
    decision: false,
    message:
      status === null
        ? `its mission ${id} is not on the base`
        : status === "dropped" || status === "done"
          ? `its mission ${id} is ${status}`
          : status === "draft"
            ? `its mission ${id} is a draft, which is proposed: its plan merges before its items start`
            : `its mission ${id} is not agreed: its plan merges before its items start`,
  }),
  openFinding: (f: Finding, kind: "open finding" | "no response", rebutted = false): Condition =>
    kind === "open finding"
      ? { kind, finding: findingKey(f.name), title: f.title, resolver: "reviewer", decision: false, message: `fix-now finding ${findingKey(f.name)} is open: ${f.title}` }
      : {
          kind,
          finding: findingKey(f.name),
          title: f.title,
          rebutted,
          resolver: "implementer",
          decision: false,
          message: `finding ${findingKey(f.name)} has no response${rebutted ? " (a rebuttal of it was kept)" : ""}: ${f.title}`,
        },
  waitsOnLead: (f: Finding, reason: string): Condition => ({
    kind: "waits on lead",
    finding: findingKey(f.name),
    title: f.title,
    reason,
    resolver: "lead",
    decision: true,
    message: `finding ${findingKey(f.name)} was not built and waits on the lead: ${reason}`,
  }),
  malformed: (message: string): Condition => ({ kind: "malformed response", message, resolver: "implementer", decision: false }),
}

/** A mission as an item's actions read it. */
export interface MissionFact {
  readonly id: string
  readonly status: MissionStatus | null
  /** Agreed on the base: not proposed on a branch and not an old draft there. */
  readonly agreed: boolean
}

/**
 * What a mission needs before new work starts in it, for `start` of its item
 * and `start --new` alike: found, agreed, and neither done nor dropped.
 */
export function missionUnmet(m: MissionFact | null): Condition[] {
  if (!m) return []
  if (m.status === null || m.status === "dropped" || m.status === "done" || !m.agreed) return [c.missionNotOpen(m.id, m.status, m.agreed)]
  return []
}

/** What an action is checked against. */
export interface Facts {
  readonly item: ItemFacts
  /** Whether a branch named for the item exists, local or remote-tracking. */
  readonly branch: boolean
  readonly blockers: readonly { readonly id: string; readonly status: ItemStatus | null }[]
  /**
   * The item's mission, with its status as counted (null when not found) and
   * whether its plan is agreed on the base (`unagreed` in repository.ts).
   */
  readonly mission: MissionFact | null
  /** Whether the item is open only on an unmerged branch that adds it, which is named. */
  readonly proposed?: { readonly on: string } | undefined
  readonly lead: string | null
  readonly caller: string
  /**
   * What the item's branch head adds to an approval's conditions: approved
   * requirements changed since, or a condition's fix that does not follow
   * its verdict (`approvalChecks` in lifecycle.ts). Absent where nobody read
   * the branch's history.
   */
  readonly head?: readonly Condition[]
}

export const holder = (f: Facts) => f.item.item.implementers.at(-1) ?? null
export const holds = (f: Facts) => holder(f) === f.caller
const isLead = (f: Facts) => f.lead !== null && f.lead === f.caller

/** The round that asked for changes, when the item is at or past the cap: the round the lead rules on. */
export function cappedRound(f: Facts): number | null {
  const rounds = f.item.dir.reviews.map((r) => r.name.round)
  if (f.item.item.status !== "changes_requested" || !rounds.length) return null
  const asked = Math.max(...rounds)
  return asked >= ROUND_CAP ? asked : null
}

/** At the cap with no ruling on the round: the condition the next submit waits on. */
export function roundCap(f: Facts): Condition | null {
  const asked = cappedRound(f)
  if (asked === null || rulingOn(f.item.item.body, asked)) return null
  return {
    kind: "round cap",
    round: asked,
    resolver: "lead",
    decision: true,
    message: `review reached its ${ROUND_CAP}-round cap: round ${asked} asked for changes, so ${f.mission && f.lead ? `${f.mission.id}'s lead rules` : "its holder rules"} before another round: fix it or reshape it (atelier rule ${f.item.item.id} fix|reshape --reason "<why>"), merge past it with ATELIER_SKIP, or drop it`,
  }
}

/** The round an item is in, and its review file while no verdict ended it. */
export function round(f: Facts): { number: number; review: ReviewFile | undefined } {
  const reviews = f.item.dir.reviews
  const latest = reviews.length ? Math.max(...reviews.map((r) => r.name.round)) : 0
  const open = reviews.filter((r) => r.name.round === latest)
  const ended = open.some((r) => r.review.verdict !== null)
  if (!open.length || ended) return { number: latest + 1, review: undefined }
  return { number: latest, review: open.find((r) => r.review.reviewers.at(-1) === f.caller) ?? open[0] }
}

/** While in review: its round and the reviewer holding that round's review, null while nobody has opened it. */
export function pendingReview(f: Facts): { readonly round: number; readonly reviewer: string | null } | null {
  if (f.item.item.status !== "in_review") return null
  const r = round(f)
  return { round: r.number, reviewer: r.review?.review.reviewers.at(-1) ?? null }
}

/** The round's review file, while in review and the caller holds it. */
export function reviewing(f: Facts): ReviewFile | undefined {
  if (f.item.item.status !== "in_review") return undefined
  const r = round(f).review
  return r && r.review.reviewers.at(-1) === f.caller ? r : undefined
}

/** The last review of the item the caller held. */
export function reviewed(f: Facts): ReviewFile | undefined {
  const mine = f.item.dir.reviews.filter((r) => r.review.reviewers.includes(f.caller))
  return mine.sort((a, b) => a.name.round - b.name.round).at(-1)
}

/**
 * Whether `finding` is open and the reviewer's to judge, among `findings`:
 * the findings that reviewer can see. A sibling review of the same round is
 * another reviewer's, working blind, so what it carries closes nothing here.
 */
function blocksVerdict(f: Facts, finding: Finding, findings: readonly Finding[] = f.item.findings): boolean {
  return isOpen(finding, findings, f.item.decisions) && waitsOnLead(finding.name, findings, f.item.responses) === undefined
}

/** What an approved item still needs from its record: each open condition of a conditional approval. */
export function approvedRequirements(f: Facts): Condition[] {
  const late = (key: string) => (f.head ?? []).filter((x) => x.kind === "fix before verdict" && x.finding === key)
  const changed = (f.head ?? []).filter((x) => x.kind === "requirements changed")
  return [...changed, ...f.item.terms().flatMap(({ finding, answer }): Condition[] => {
    const key = findingKey(finding.name)
    switch (answer.kind) {
      case "fixed":
        return late(key)
      case "not built":
        return [c.waitsOnLead(finding, answer.reason)]
      case "none":
      case "conflicting":
        return [
          {
            kind: "unfixed",
            finding: key,
            title: finding.title,
            why: answer.kind === "none" ? "no response" : "conflicting",
            resolver: "implementer",
            decision: false,
            message:
              answer.kind === "none"
                ? `condition ${key} has no fix yet: ${finding.title}`
                : `condition ${key} has responses that disagree: ${finding.title}`,
          },
        ]
      case "rebutted":
        return [
          {
            kind: "condition rebutted",
            finding: key,
            title: finding.title,
            resolver: "reviewer",
            decision: true,
            message: `condition ${key} was rebutted, so another round judges it: ${finding.title}`,
          },
        ]
    }
  })]
}

const requiresResubmit = (x: Condition) => x.kind === "unticked" || x.kind === "condition rebutted" || x.kind === "requirements changed"

/** The action the caller would run next on the item, if any. */
export function next(f: Facts): Action | null {
  const status = f.item.item.status
  // Implementation is not recommended while a person's decision is open;
  // claiming it is still allowed, as `start` and `take over` do not refuse it.
  const human = waitsOnHuman(f.item.item)
  if (status === "open") return human ? null : "start"
  if (!STARTED.includes(status)) return null
  const file = reviewing(f)
  if (file) {
    const open = f.item.findings.some((x) => sameReview(x.name.review, file.name) && blocksVerdict(f, x))
    return open ? "verdict changes" : "verdict approve"
  }
  if (!holds(f)) {
    if (status === "approved" && isLead(f)) return "merge"
    const implemented = f.item.item.implementers.includes(f.caller)
    if (status === "in_review" && !implemented) return "review"
    return reviewed(f) || human ? null : "take over"
  }
  switch (status) {
    case "approved":
      return approvedRequirements(f).some(requiresResubmit) ? "submit" : "merge"
    case "in_review":
      return null
    default:
      return "submit"
  }
}

function missionDropped(f: Facts): Condition[] {
  return f.mission?.status === "dropped" ? [c.missionNotOpen(f.mission.id, "dropped", f.mission.agreed)] : []
}

function malformed(f: Facts): Condition[] {
  return f.item.malformedResponses().map(c.malformed)
}

/** The conditions of `action` that do not hold, as the record shows them. */
export function unmet(action: Action, f: Facts): Condition[] {
  const item = f.item
  const out: Condition[] = []
  switch (action) {
    case "start": {
      if (f.proposed)
        out.push(refusal("proposed", "planner", `${item.item.id} is proposed on ${f.proposed.on}: it starts once that branch merges`))
      for (const b of f.blockers) if (!blockerSatisfied(b.status)) out.push(c.blocked(b.id, b.status))
      out.push(...missionUnmet(f.mission))
      if (f.branch) out.push({ kind: "branch exists", resolver: "implementer", decision: false, message: "a branch named for it exists" })
      return out
    }
    case "take over":
      if (!f.branch) out.push({ kind: "no branch", resolver: "implementer", decision: false, message: "no branch named for it exists" })
      return [...out, ...missionDropped(f)]
    case "submit": {
      // A checklist with no line claims nothing a reviewer can check.
      if (!item.checklist().length)
        out.push(refusal("no checklist", "implementer", `${item.item.id}'s ${CHECKLIST_HEADING} has no line: write the claims a reviewer checks, and tick each one you verified`))
      for (const check of item.checklist())
        if (!check.ticked) out.push({ kind: "unticked", text: check.text, resolver: "implementer", decision: false, message: `unticked: ${check.text}` })
      if (!item.reportWritten()) out.push({ kind: "no report", resolver: "implementer", decision: false, message: "the Report is not written" })
      out.push(...malformed(f))
      const capped = roundCap(f)
      if (capped) out.push(capped)
      const rebutted = (name: FindingName) => item.responses.some((r) => r.kind === "rebutted" && sameFinding(r.finding, name))
      for (const finding of item.openFindings()) {
        if (answer(finding.name, item.findings, item.responses)) continue
        const carried = chain(finding.name, item.findings).slice(1)
        out.push(c.openFinding(finding, "no response", carried.some((x) => rebutted(x.name))))
      }
      return out
    }
    case "review":
      if (item.item.implementers.includes(f.caller))
        out.push({ kind: "former implementer", resolver: "reviewer", decision: false, message: "you have implemented it, so you cannot review it" })
      return out
    case "verdict changes":
    case "verdict approve":
    case "verdict conditional": {
      const file = reviewing(f)
      if (!file) return out
      out.push(...malformed(f))
      out.push(...verdictConditions(action, file, item.findings, item.decisions, item.responses))
      return out
    }
    case "merge": {
      out.push(...malformed(f), ...missionDropped(f))
      for (const { finding, reason } of item.notBuilt()) out.push(c.waitsOnLead(finding, reason))
      if (!item.approval()) out.push({ kind: "no approval", resolver: "reviewer", decision: false, message: "no review of the latest round approves it" })
      for (const x of approvedRequirements(f)) if (!out.some((y) => JSON.stringify(y) === JSON.stringify(x))) out.push(x)
      return out
    }
  }
}

/** For a started item another thread holds: what its holder's next action needs. */
export function needs(f: Facts): Condition[] {
  if (holds(f) && f.item.item.status === "approved") return approvedRequirements(f)
  const h = holder(f)
  if (!h || holds(f) || !STARTED.includes(f.item.item.status)) return []
  const theirs: Facts = { ...f, caller: h }
  const action = next(theirs)
  return action ? unmet(action, theirs) : malformed(f)
}

/**
 * What a verdict in `file` needs, given every finding, decision and response
 * of its item or mission, as Rust's `verdict` reads it: `changes` an open
 * fix-now finding of the file's own; `conditional` one of its own and none
 * open from earlier rounds that it does not carry; `approve` none open among
 * the file's and earlier rounds'. A finding answered `not built` waits on the
 * lead and counts for neither. Another file of the same round is another
 * reviewer's, working blind, so what it carries closes nothing here.
 */
export function verdictConditions(
  action: "verdict changes" | "verdict approve" | "verdict conditional",
  file: ReviewFile,
  findings: readonly Finding[],
  decisions: readonly Decision[],
  responses: readonly Response[],
): Condition[] {
  const out: Condition[] = []
  const seen = findings.filter((x) => sameReview(x.name.review, file.name) || x.name.review.round < file.name.round)
  for (const x of seen) {
    if (!sameReview(x.name.review, file.name)) continue
    const settled = (name: FindingName) =>
      decisions.some((d) => sameFinding(d.finding, name) && d.outcome !== null) || seen.some((y) => sameFinding(y.name, name) && y.decided !== null)
    if (x.decided !== null || (x.was && settled(x.was)))
      out.push({ kind: "decided", finding: findingKey(x.name), resolver: "reviewer", decision: false, message: `finding ${findingKey(x.name)} carries a legacy decision` })
  }
  const open = seen.filter((x) => isOpen(x, seen, decisions) && waitsOnLead(x.name, seen, responses) === undefined)
  const own = open.filter((x) => sameReview(x.name.review, file.name))
  const noOpen: Condition = { kind: "no open finding", resolver: "reviewer", decision: false, message: "your review has no open fix-now finding" }
  if (action === "verdict changes") {
    if (!own.length) out.push(noOpen)
  } else if (action === "verdict conditional") {
    if (!own.length) out.push(noOpen)
    for (const x of open.filter((y) => !sameReview(y.name.review, file.name)))
      out.push({ kind: "uncarried", finding: findingKey(x.name), title: x.title, resolver: "reviewer", decision: false, message: `fix-now finding ${findingKey(x.name)} of an earlier round is open and your review does not carry it: ${x.title}` })
  } else out.push(...open.map((x) => c.openFinding(x, "open finding")))
  return out
}
