// Shared engineering workflow and plain TypeScript helpers reused across projects.
// No operations registry or mutation policy table: workflows declare typed states,
// schemas, invariants, roles, and transitions; helpers are ordinary functions over ProjectStore.
import {
  defineModel,
  NonBlankString,
  Schema as S,
  type ProjectStore,
  type ReadContext,
  type WorkItem,
  type WorkView,
} from "@atelier/workflows"

export const CheckResult = S.Struct({
  name: NonBlankString.annotate({ description: "Name of the verification check." }),
  passed: S.Boolean.annotate({ description: "Whether the verification check passed." }),
})
export type CheckResult = typeof CheckResult.Type

export const CodeData = S.Struct({
  title: NonBlankString.annotate({ description: "Short summary of the engineering work item." }),
  parentId: S.NullOr(NonBlankString).annotate({
    description: "Optional parent item ID that waits for this child to finish.",
  }),
  blockedBy: S.Array(NonBlankString).annotate({
    description: "Explicit work item IDs that must exist and be done first.",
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
    description: "Recorded completion or partial-delivery outcome.",
  }),
})
export type CodeData = typeof CodeData.Type

const BuildingCodeData = S.Struct({ ...CodeData.fields, implementer: NonBlankString })
const ApprovedCodeData = S.Struct({
  ...BuildingCodeData.fields,
  reviewer: NonBlankString,
  reviewNote: NonBlankString,
})
const DoneCodeData = S.Struct({ ...ApprovedCodeData.fields, outcome: NonBlankString })

/** Explicit blockers that are missing or not yet done. */
export function unfinishedBlockers({
  item,
  work,
}: {
  readonly item: WorkItem<CodeData, string>
  readonly work: WorkView
}): readonly string[] {
  return [
    ...new Set(item.data.blockedBy.filter((depId) => work.get(depId)?.status !== "done")),
  ].sort()
}

/** Explicit blockers plus unfinished child items declaring `parentId === item.id`. */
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
    open: {
      description: "Work item is ready to be claimed once its explicit blockers are done.",
    },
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
    agent: {
      description: "Engineering agent or contributor who claims, builds, and completes work.",
    },
    reviewer: {
      description: "Independent reviewer who approves or requests changes on submitted work.",
    },
  },
})

const { open, building, in_review, approved, done } = codeModel.states
const { agent, reviewer } = codeModel.roles

export const engineering = codeModel.workflow({
  initial: open,
  dependencies: unfinishedDependencies,
  transitions: [
    {
      from: open,
      to: building,
      description: "Claim open work once all explicit blockers exist and are done.",
      by: agent,
      requires: noUnfinishedBlockers,
    },
    {
      from: building,
      to: in_review,
      description: "Submit built work and check results for independent review.",
      by: onlyImplementer,
    },
    {
      from: in_review,
      to: approved,
      description: "Approve submitted work as an independent reviewer.",
      by: reviewer,
      requires: independentReviewer,
    },
    {
      from: in_review,
      to: building,
      description: "Send submitted work back to building for revisions.",
      by: reviewer,
      requires: independentReviewer,
    },
    {
      from: approved,
      to: done,
      description: "Complete approved work once checks pass and all dependencies and children are done.",
      by: agent,
      requires: [noUnfinishedDependencies, allChecksPassed],
    },
  ],
})

// Plain reusable TypeScript helper functions (work with `engineering` or any extension of it).

export function newCodeItem(
  title: string,
  extra: Partial<Omit<CodeData, "title">> = {},
): CodeData {
  return {
    title,
    parentId: null,
    blockedBy: [],
    implementer: null,
    reviewer: null,
    reviewNote: null,
    checks: [],
    outcome: null,
    ...extra,
  }
}

export function claim(store: ProjectStore<any>, id: string) {
  return store.transition(id, building, { implementer: store.actor })
}

export function recordChecks(
  store: ProjectStore<any>,
  id: string,
  checks: readonly CheckResult[],
) {
  return store.update(id, { checks: [...checks] })
}

export function submit(store: ProjectStore<any>, id: string, checks: readonly CheckResult[]) {
  return store.transition(id, in_review, { checks: [...checks] })
}

export function approve(store: ProjectStore<any>, id: string, note: string) {
  return store.transition(id, approved, { reviewer: store.actor, reviewNote: note })
}

export function requestChanges(store: ProjectStore<any>, id: string, note: string) {
  return store.transition(id, building, { reviewer: store.actor, reviewNote: note })
}

export function complete(store: ProjectStore<any>, id: string, outcome: string) {
  return store.transition(id, done, { outcome })
}
