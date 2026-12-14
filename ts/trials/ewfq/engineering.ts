// Reusable engineering state machine and default operation set.
// Enforces authority, dependency gating, independent review, checks, and state-refined
// data invariants even when used with zero operations installed.
import { Schema as S } from "effect"
import {
  defineModel,
  NonBlankString,
  onlyChanges,
  operation,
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

export const BuildingCodeData = S.Struct({ ...CodeData.fields, implementer: NonBlankString })
export const ApprovedCodeData = S.Struct({
  ...BuildingCodeData.fields,
  reviewer: NonBlankString,
  reviewNote: NonBlankString,
})
export const DoneCodeData = S.Struct({ ...ApprovedCodeData.fields, outcome: NonBlankString })

export const SubmitInput = S.Struct({
  checks: S.Array(CheckResult).annotate({
    description: "Check results accompanying this submission for review.",
  }),
})
export const ReviewNoteInput = S.Struct({
  note: NonBlankString.annotate({ description: "Reviewer note explaining the verdict." }),
})
export const CompleteInput = S.Struct({
  outcome: NonBlankString.annotate({ description: "Final outcome recorded when completing the item." }),
})

export function unfinishedBlockers({
  item,
  work,
}: {
  readonly item: WorkItem<CodeData, string>
  readonly work: WorkView
}): readonly string[] {
  return [...new Set(item.data.blockedBy.filter((depId) => work.get(depId)?.status !== "done"))].sort()
}

/** Unfinished or missing items that block this code item: explicit blockers + unfinished children. */
export function unfinishedDependencies({
  item,
  work,
}: {
  readonly item: WorkItem<CodeData, string>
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

export function noUnfinishedBlockers({ item, work }: ReadContext<CodeData, string>): boolean {
  return unfinishedBlockers({ item, work }).length === 0
}

export function noUnfinishedDependencies({ item, work }: ReadContext<CodeData, string>): boolean {
  return unfinishedDependencies({ item, work }).length === 0
}

export function onlyImplementer({ item, actor }: ReadContext<CodeData, string>): boolean {
  return item.data.implementer !== null && item.data.implementer === actor
}

export function independentReviewer({ item, actor }: ReadContext<CodeData, string>): boolean {
  return item.data.implementer !== actor
}

export function allChecksPassed({ item }: ReadContext<CodeData, string>): boolean {
  return item.data.checks.length > 0 && item.data.checks.every((c) => c.passed)
}

export function reviewerDistinctFromImplementer({ item }: ReadContext<CodeData, string>): boolean {
  return item.data.reviewer !== null && item.data.reviewer !== item.data.implementer
}

const codeModel = defineModel({
  id: "code",
  description: "Engineering work item lifecycle with dependency gating and independent review.",
  schema: CodeData,
  states: {
    open: { description: "Work item is ready to be claimed once its blockers are done." },
    building: {
      description: "Assigned implementer is building and verifying the change.",
      schema: BuildingCodeData,
    },
    in_review: {
      description: "Submitted change awaits an independent reviewer verdict.",
      schema: BuildingCodeData,
    },
    approved: {
      description: "Change is approved and waiting for checks and dependencies to complete.",
      schema: ApprovedCodeData,
      invariants: reviewerDistinctFromImplementer,
    },
    done: {
      description: "Work item is completed with its recorded outcome.",
      complete: true,
      schema: DoneCodeData,
      invariants: [reviewerDistinctFromImplementer, allChecksPassed],
    },
  },
  roles: {
    agent: { description: "Engineering agent or contributor who starts and completes work items." },
    reviewer: { description: "Independent reviewer who approves or requests changes on submitted work." },
  },
})

export type CodeStatus = keyof typeof codeModel.states

const { open, building, in_review, approved, done } = codeModel.states
const { agent, reviewer } = codeModel.roles

export const engineering = codeModel.workflow({
  initial: open,
  dependencies: unfinishedDependencies,
  updates: [
    {
      state: building,
      description: "Assigned implementer updates verification checks while building.",
      by: onlyImplementer,
      check: onlyChanges<CodeData>("checks"),
    },
  ],
  transitions: [
    {
      from: open,
      to: building,
      description: "Claim open work once all explicit blockers exist and are done.",
      by: agent,
      requires: noUnfinishedBlockers,
      check: [onlyChanges<CodeData>("implementer"), ({ next, actor }) => next.data.implementer === actor],
    },
    {
      from: building,
      to: in_review,
      description: "Submit built work and check results for independent review.",
      by: onlyImplementer,
      check: onlyChanges<CodeData>("checks"),
    },
    {
      from: in_review,
      to: approved,
      description: "Approve submitted work as an independent reviewer.",
      by: reviewer,
      requires: independentReviewer,
      check: [onlyChanges<CodeData>("reviewer", "reviewNote"), ({ next, actor }) => next.data.reviewer === actor],
    },
    {
      from: in_review,
      to: building,
      description: "Send submitted work back to building for revisions.",
      by: reviewer,
      requires: independentReviewer,
      check: [
        onlyChanges<CodeData>("reviewer", "reviewNote"),
        ({ next, actor }) => next.data.reviewer === actor && next.data.reviewNote !== null,
      ],
    },
    {
      from: approved,
      to: done,
      description: "Complete approved work once checks pass and all dependencies and children are done.",
      by: agent,
      requires: [noUnfinishedDependencies, allChecksPassed],
      check: onlyChanges<CodeData>("outcome"),
    },
  ],
})

// Default operations layered on top of engineering's public item.update / item.transition API.

export const start = operation({
  description: "Claim open work once all explicit blockers exist and are done.",
  state: open,
  by: agent,
  run: ({ item, actor }) => item.transition(building, { implementer: actor }),
})

export const submit = operation({
  description: "Submit built work and check results for independent review.",
  state: building,
  by: onlyImplementer,
  input: SubmitInput,
  run: ({ item, input }) => {
    // State-specific refinement: item.data.implementer is guaranteed string in `building`.
    const _assignedImplementer: string = item.data.implementer
    void _assignedImplementer
    return item.transition(in_review, { checks: [...input.checks] })
  },
})

export const approve = operation({
  description: "Approve submitted work as an independent reviewer.",
  state: in_review,
  by: reviewer,
  input: ReviewNoteInput,
  run: ({ item, actor, input }) =>
    item.transition(approved, { reviewer: actor, reviewNote: input.note }),
})

export const requestChanges = operation({
  description: "Send submitted work back to building for revisions.",
  state: in_review,
  by: reviewer,
  input: ReviewNoteInput,
  run: ({ item, actor, input }) =>
    item.transition(building, { reviewer: actor, reviewNote: input.note }),
})

export const complete = operation({
  description: "Complete approved work once checks pass and all dependencies and children are done.",
  state: approved,
  by: agent,
  input: CompleteInput,
  run: ({ item, input }) => {
    // State-specific refinement: item.data.reviewer is guaranteed string in `approved`.
    const _approvedBy: string = item.data.reviewer
    void _approvedBy
    return item.transition(done, { outcome: input.outcome })
  },
})

export const engineeringOperations = { start, submit, approve, requestChanges, complete } as const
