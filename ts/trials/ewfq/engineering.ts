// Reusable engineering workflow built from ordinary schemas, objects, and functions.
// Projects import `engineering` directly and edit policy with plain object/array spread.
import { Schema as S } from "effect"
import {
  type ApplyContext,
  NonBlankString,
  type ReadContext,
  role,
  type Workflow,
  type WorkItem,
  type WorkView,
} from "./workflow.ts"

export const CheckResult = S.Struct({
  name: NonBlankString,
  passed: S.Boolean,
})
export type CheckResult = typeof CheckResult.Type

export const CodeData = S.Struct({
  title: NonBlankString,
  parentId: S.NullOr(NonBlankString),
  blockedBy: S.Array(NonBlankString),
  implementer: S.NullOr(NonBlankString),
  reviewer: S.NullOr(NonBlankString),
  reviewNote: S.NullOr(NonBlankString),
  checks: S.Array(CheckResult),
  outcome: S.NullOr(NonBlankString),
})
export type CodeData = typeof CodeData.Type

export const CODE_STATUSES = ["open", "building", "in_review", "approved", "done"] as const
export type CodeStatus = (typeof CODE_STATUSES)[number]

export const SubmitInput = S.Struct({
  checks: S.Array(CheckResult),
})
export type SubmitInput = typeof SubmitInput.Type

export const ReviewNoteInput = S.Struct({
  note: NonBlankString,
})
export type ReviewNoteInput = typeof ReviewNoteInput.Type

export const CompleteInput = S.Struct({
  outcome: NonBlankString,
})
export type CompleteInput = typeof CompleteInput.Type

/** Unfinished or missing items that block this code item: explicit blockers + unfinished children. */
export function unfinishedDependencies({
  item,
  work,
}: {
  readonly item: WorkItem<CodeData, CodeStatus>
  readonly work: WorkView
}): readonly string[] {
  if (item.status === "done") return []
  const blockers = new Set<string>()
  for (const depId of item.data.blockedBy) {
    const dep = work.get(depId)
    if (!dep || dep.status !== "done") blockers.add(depId)
  }
  for (const other of work.list(CodeData)) {
    if (other.id !== item.id && other.data.parentId === item.id && other.status !== "done") {
      blockers.add(other.id)
    }
  }
  return [...blockers].sort()
}

export function noUnfinishedBlockers({ item, work }: ReadContext<CodeData, CodeStatus>) {
  const missing = new Set<string>()
  const unfinished = new Set<string>()
  for (const depId of item.data.blockedBy) {
    const dep = work.get(depId)
    if (!dep) {
      missing.add(depId)
    } else if (dep.status !== "done") {
      unfinished.add(depId)
    }
  }
  const reasons: string[] = []
  if (missing.size > 0) {
    reasons.push(`Cannot start "${item.id}" while blocker(s) are missing: ${[...missing].sort().join(", ")}.`)
  }
  if (unfinished.size > 0) {
    reasons.push(`Cannot start "${item.id}" while blocker(s) remain unfinished: ${[...unfinished].sort().join(", ")}.`)
  }
  return reasons
}

export function noUnfinishedDependencies({ item, work }: ReadContext<CodeData, CodeStatus>) {
  const deps = unfinishedDependencies({ item, work })
  if (deps.length === 0) return undefined
  const missing: string[] = []
  const unfinished: string[] = []
  for (const depId of deps) {
    if (!work.get(depId)) {
      missing.push(depId)
    } else {
      unfinished.push(depId)
    }
  }
  const reasons: string[] = []
  if (missing.length > 0) {
    reasons.push(`Cannot complete "${item.id}" while dependency/dependencies are missing: ${missing.join(", ")}.`)
  }
  if (unfinished.length > 0) {
    reasons.push(`Cannot complete "${item.id}" while dependent work remains unfinished: ${unfinished.join(", ")}.`)
  }
  return reasons
}

export function onlyImplementer({ item, actor }: ReadContext<CodeData, CodeStatus>) {
  if (!item.data.implementer) {
    return `Item "${item.id}" has no assigned implementer.`
  }
  if (item.data.implementer !== actor) {
    return `Actor "${actor}" is not the implementer "${item.data.implementer}".`
  }
}

export function independentReviewer({ item, actor }: ReadContext<CodeData, CodeStatus>) {
  if (item.data.implementer === actor) {
    return `Implementer "${actor}" cannot review their own work on "${item.id}".`
  }
}

export function allChecksPassed({ item }: ReadContext<CodeData, CodeStatus>) {
  if (item.data.checks.length === 0) {
    return `Item "${item.id}" has no recorded check results.`
  }
  const failed = item.data.checks.filter((c) => !c.passed).map((c) => c.name)
  if (failed.length > 0) {
    return `Failing check(s) on "${item.id}": ${failed.join(", ")}.`
  }
}

export function assignImplementer({ item, actor }: ApplyContext<CodeData, CodeStatus, undefined>): CodeData {
  return { ...item.data, implementer: actor }
}

export function recordSubmission({ item, input }: ApplyContext<CodeData, CodeStatus, SubmitInput>): CodeData {
  return { ...item.data, checks: [...input.checks] }
}

export function recordReview({ item, actor, input }: ApplyContext<CodeData, CodeStatus, ReviewNoteInput>): CodeData {
  return { ...item.data, reviewer: actor, reviewNote: input.note }
}

export function recordCompletion({ item, input }: ApplyContext<CodeData, CodeStatus, CompleteInput>): CodeData {
  return { ...item.data, outcome: input.outcome }
}

export const engineering = {
  schema: CodeData,
  statuses: CODE_STATUSES,
  initial: "open" as const,
  dependencies: unfinishedDependencies,
  transitions: {
    start: {
      description: "Claim open work when no explicit blockers are missing or unfinished.",
      from: ["open"] as const,
      to: "building" as const,
      by: role("agent"),
      requires: [noUnfinishedBlockers],
      apply: assignImplementer,
    },
    submit: {
      description: "Submit work with check results for independent review.",
      from: ["building"] as const,
      to: "in_review" as const,
      by: onlyImplementer,
      input: SubmitInput,
      requires: [],
      apply: recordSubmission,
    },
    approve: {
      description: "Independent reviewer approves submitted work.",
      from: ["in_review"] as const,
      to: "approved" as const,
      by: role("reviewer"),
      input: ReviewNoteInput,
      requires: [independentReviewer],
      apply: recordReview,
    },
    requestChanges: {
      description: "Independent reviewer sends work back for changes.",
      from: ["in_review"] as const,
      to: "building" as const,
      by: role("reviewer"),
      input: ReviewNoteInput,
      requires: [independentReviewer],
      apply: recordReview,
    },
    complete: {
      description: "Complete approved work once all checks pass and dependencies/children are done.",
      from: ["approved"] as const,
      to: "done" as const,
      by: role("agent"),
      input: CompleteInput,
      requires: [noUnfinishedDependencies, allChecksPassed],
      apply: recordCompletion,
    },
  },
} satisfies Workflow<CodeData, CodeStatus>
