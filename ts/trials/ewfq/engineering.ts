// Reusable engineering workflow built from ordinary schemas, typed states/actions/roles,
// boolean predicates, and pure domain functions.
import { Schema as S } from "effect"
import {
  type ApplyContext,
  defineModel,
  NonBlankString,
  type ReadContext,
  type WorkItem,
  type WorkView,
} from "./workflow.ts"

export const CheckResult = S.Struct({
  name: NonBlankString.annotate({ description: "Name of the verification check." }),
  passed: S.Boolean.annotate({ description: "Whether the verification check passed." }),
})
export type CheckResult = typeof CheckResult.Type

export const CodeData = S.Struct({
  title: NonBlankString.annotate({ description: "Short summary of the engineering work item." }),
  parentId: S.NullOr(NonBlankString).annotate({
    description: "Optional parent work item ID that waits for this child to finish.",
  }),
  blockedBy: S.Array(NonBlankString).annotate({
    description: "Work item IDs that must exist and be done before starting or completing.",
  }),
  implementer: S.NullOr(NonBlankString).annotate({
    description: "Actor currently assigned to implement this item.",
  }),
  reviewer: S.NullOr(NonBlankString).annotate({
    description: "Independent reviewer who recorded the latest review verdict.",
  }),
  reviewNote: S.NullOr(NonBlankString).annotate({
    description: "Summary note from the latest review verdict.",
  }),
  checks: S.Array(CheckResult).annotate({
    description: "Verification check results recorded with the latest submission.",
  }),
  outcome: S.NullOr(NonBlankString).annotate({
    description: "Recorded completion or delivery outcome.",
  }),
})
export type CodeData = typeof CodeData.Type

export const SubmitInput = S.Struct({
  checks: S.Array(CheckResult).annotate({
    description: "Check results accompanying this submission for review.",
  }),
})
export type SubmitInput = typeof SubmitInput.Type

export const ReviewNoteInput = S.Struct({
  note: NonBlankString.annotate({ description: "Reviewer note explaining the verdict." }),
})
export type ReviewNoteInput = typeof ReviewNoteInput.Type

export const CompleteInput = S.Struct({
  outcome: NonBlankString.annotate({ description: "Final outcome recorded when completing the item." }),
})
export type CompleteInput = typeof CompleteInput.Type

const codeModel = defineModel({
  id: "code",
  description: "Engineering work item lifecycle with dependency gating and independent review.",
  schema: CodeData,
  states: {
    open: { description: "Work item is ready to be claimed once its blockers are done." },
    building: { description: "Assigned implementer is building and verifying the change." },
    in_review: { description: "Submitted change awaits an independent reviewer verdict." },
    approved: { description: "Change is approved and waiting for checks and dependencies to complete." },
    done: { description: "Work item is completed with its recorded outcome.", complete: true },
  },
  roles: {
    agent: { description: "Engineering agent or contributor who starts and completes work items." },
    reviewer: { description: "Independent reviewer who approves or requests changes on submitted work." },
  },
  actions: {
    start: { description: "Claim open work once all explicit blockers exist and are done." },
    submit: { description: "Submit built work and check results for independent review.", input: SubmitInput },
    approve: { description: "Approve submitted work as an independent reviewer.", input: ReviewNoteInput },
    requestChanges: { description: "Send submitted work back to building for revisions.", input: ReviewNoteInput },
    complete: {
      description: "Complete approved work once checks pass and all dependencies and children are done.",
      input: CompleteInput,
    },
  },
})

export type CodeStatus = keyof typeof codeModel.states

export function unfinishedBlockers({
  item,
  work,
}: {
  readonly item: WorkItem<CodeData, CodeStatus>
  readonly work: WorkView
}): readonly string[] {
  return [...new Set(item.data.blockedBy.filter((depId) => work.get(depId)?.status !== "done"))].sort()
}

/** Unfinished or missing items that block this code item: explicit blockers + unfinished children. */
export function unfinishedDependencies({
  item,
  work,
}: {
  readonly item: WorkItem<CodeData, CodeStatus>
  readonly work: WorkView
}): readonly string[] {
  if (item.status === "done") return []
  const blockers = new Set<string>(unfinishedBlockers({ item, work }))
  for (const other of work.list(CodeData)) {
    if (other.id !== item.id && other.data.parentId === item.id && other.status !== "done") {
      blockers.add(other.id)
    }
  }
  return [...blockers].sort()
}

export function noUnfinishedBlockers({ item, work }: ReadContext<CodeData, CodeStatus>): boolean {
  return unfinishedBlockers({ item, work }).length === 0
}

export function noUnfinishedDependencies({ item, work }: ReadContext<CodeData, CodeStatus>): boolean {
  return unfinishedDependencies({ item, work }).length === 0
}

export function onlyImplementer({ item, actor }: ReadContext<CodeData, CodeStatus>): boolean {
  return item.data.implementer !== null && item.data.implementer === actor
}

export function independentReviewer({ item, actor }: ReadContext<CodeData, CodeStatus>): boolean {
  return item.data.implementer !== actor
}

export function allChecksPassed({ item }: ReadContext<CodeData, CodeStatus>): boolean {
  return item.data.checks.length > 0 && item.data.checks.every((c) => c.passed)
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

const { open, building, in_review, approved, done } = codeModel.states
const { agent, reviewer } = codeModel.roles
const { start, submit, approve, requestChanges, complete } = codeModel.actions

export const engineering = codeModel.workflow({
  initial: open,
  dependencies: unfinishedDependencies,
  transitions: [
    {
      from: open,
      on: start,
      to: building,
      by: agent,
      requires: noUnfinishedBlockers,
      apply: assignImplementer,
    },
    {
      from: building,
      on: submit,
      to: in_review,
      by: onlyImplementer,
      apply: recordSubmission,
    },
    {
      from: in_review,
      on: approve,
      to: approved,
      by: reviewer,
      requires: independentReviewer,
      apply: recordReview,
    },
    {
      from: in_review,
      on: requestChanges,
      to: building,
      by: reviewer,
      requires: independentReviewer,
      apply: recordReview,
    },
    {
      from: approved,
      on: complete,
      to: done,
      by: agent,
      requires: [noUnfinishedDependencies, allChecksPassed],
      apply: recordCompletion,
    },
  ],
})
