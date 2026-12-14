// Kiln / Drydock ship revisions and linked design questions.
// Judgment fitness is derived purely by reading the linked ship, so accepting a new
// ship revision or dropping maker-kit evidence ages judgments without rewriting them.
import { Schema as S } from "effect"
import {
  appendsEntry,
  defineModel,
  NonBlankString,
  onlyChanges,
  operation,
  type WorkItem,
  type WorkView,
} from "../../workflow.ts"

// ---------------------------------------------------------------------------
// 1. Ship workflow: tracks accepted ship revisions and sim-checker evidence
// ---------------------------------------------------------------------------

const SimCheckerEvidence = S.Struct({
  passed: S.Boolean.annotate({ description: "Whether sim-checker checks passed." }),
  blueprintDigest: NonBlankString.annotate({ description: "Blueprint digest inspected by sim-checker." }),
  toolDigest: NonBlankString.annotate({ description: "Sim-checker tool digest used for verification." }),
  tracksMakerKit: S.Boolean.annotate({ description: "Whether sim-checker tracked maker-kit inputs." }),
  makerKitDigest: S.NullOr(NonBlankString).annotate({
    description: "Maker-kit digest recorded by sim-checker, or null when omitted.",
  }),
})

const ShipRevisionFields = {
  blueprintDigest: NonBlankString.annotate({ description: "Current ship blueprint digest." }),
  toolDigest: NonBlankString.annotate({ description: "Current verification tool digest." }),
  makerKitDigest: NonBlankString.annotate({ description: "Current maker-kit asset digest." }),
  simChecker: SimCheckerEvidence.annotate({ description: "Latest sim-checker verification record." }),
}

export const ShipData = S.Struct({
  name: NonBlankString.annotate({ description: "Display name of the ship." }),
  ...ShipRevisionFields,
})

const ShipRevisionInput = S.Struct(ShipRevisionFields)

const EditMakerKitInput = S.Struct({
  makerKitDigest: NonBlankString.annotate({ description: "New maker-kit digest after editing." }),
  tracksMakerKit: S.Boolean.annotate({ description: "Whether sim-checker tracks this maker-kit edit." }),
  recordedMakerKitDigest: S.NullOr(NonBlankString).annotate({
    description: "Maker-kit digest recorded by sim-checker, or null if omitted.",
  }),
})

/** Lossless canonical revision identity from current ship evidence. */
export function shipRevision(data: typeof ShipData.Type): string {
  return JSON.stringify({
    blueprint: data.blueprintDigest,
    tool: data.toolDigest,
    makerKit: data.simChecker.tracksMakerKit ? data.makerKitDigest : null,
  })
}

const shipModel = defineModel({
  id: "ship",
  description: "Tracks accepted Kiln ship revisions and sim-checker verification evidence.",
  schema: ShipData,
  states: {
    draft: { description: "Ship has not yet had an accepted revision." },
    accepted: {
      description: "Ship has an accepted revision; newer revisions and maker-kit edits remain allowed.",
      complete: true,
    },
  },
  roles: {
    shipwright: { description: "Shipwright authorized to accept ship revisions and record maker-kit edits." },
  },
})

const { draft, accepted } = shipModel.states
const { shipwright } = shipModel.roles

export const ship = shipModel.workflow({
  initial: draft,
  updates: [
    {
      state: accepted,
      description: "Advance an accepted ship to a newer revision or record a maker-kit edit without rewriting questions.",
      by: shipwright,
    },
  ],
  transitions: [
    {
      from: draft,
      to: accepted,
      description: "Accept the initial revision for a draft ship.",
      by: shipwright,
    },
  ],
})

export const acceptRevision = operation({
  description: "Accept a new ship revision with blueprint, tool, and sim-checker evidence.",
  states: [draft, accepted],
  by: shipwright,
  input: ShipRevisionInput,
  run: ({ item, input }) =>
    item.status === "draft" ? item.transition(accepted, input) : item.update(input),
})

export const editMakerKit = operation({
  description: "Record a maker-kit change on an accepted ship.",
  state: accepted,
  by: shipwright,
  input: EditMakerKitInput,
  run: ({ item, input }) =>
    item.update({
      makerKitDigest: input.makerKitDigest,
      simChecker: {
        ...item.data.simChecker,
        tracksMakerKit: input.tracksMakerKit,
        makerKitDigest: input.recordedMakerKitDigest,
      },
    }),
})

// ---------------------------------------------------------------------------
// 2. Design question workflow & derived fitness
// ---------------------------------------------------------------------------

const Judgment = S.Struct({
  shipRevision: NonBlankString,
  blueprintDigest: NonBlankString,
  toolDigest: NonBlankString,
  makerKitDigest: NonBlankString,
  tracksMakerKit: S.Boolean,
  answer: NonBlankString,
  decidedBy: NonBlankString,
  rationale: NonBlankString,
})

export const DesignQuestionData = S.Struct({
  title: NonBlankString.annotate({ description: "Design question posed to the design owner." }),
  shipId: NonBlankString.annotate({ description: "ID of the linked ship item this question evaluates." }),
  part: NonBlankString.annotate({ description: "Subsystem or ship part under review." }),
  judgments: S.Array(Judgment).annotate({
    description: "Recorded design judgments bound to exact accepted ship revisions.",
  }),
})

const DecidedQuestionData = S.Struct({
  ...DesignQuestionData.fields,
  judgments: S.NonEmptyArray(Judgment),
})

const DecideInput = S.Struct({
  answer: NonBlankString.annotate({ description: "Design decision recorded by the design owner." }),
  rationale: NonBlankString.annotate({ description: "Rationale explaining why the design decision holds." }),
})

const linkedShipAccepted = (shipId: string, work: WorkView): boolean =>
  work.read(ship, shipId)?.status === "accepted"

type DesignQuestion = typeof DesignQuestionData.Type

const appendedJudgmentChecks = [
  onlyChanges<DesignQuestion>("judgments"),
  appendsEntry<DesignQuestion, "judgments">("judgments", ({ item, actor, work, added }) => {
    const target = work.read(ship, item.data.shipId)
    return (
      target !== undefined &&
      target.status === "accepted" &&
      added.decidedBy === actor &&
      added.shipRevision === shipRevision(target.data) &&
      added.blueprintDigest === target.data.blueprintDigest &&
      added.toolDigest === target.data.toolDigest &&
      added.makerKitDigest === target.data.makerKitDigest &&
      added.tracksMakerKit === target.data.simChecker.tracksMakerKit
    )
  }),
]

const designQuestionModel = defineModel({
  id: "designQuestion",
  description: "Design question whose recorded judgments age automatically as linked ship evidence changes.",
  schema: DesignQuestionData,
  states: {
    open: { description: "Question has no recorded judgment yet." },
    decided: {
      description: "Question has at least one recorded judgment; owners may re-decide on newer ship revisions.",
      complete: true,
      schema: DecidedQuestionData,
    },
  },
  roles: {
    "design-owner": { description: "Design owner authorized to record judgments on design questions." },
  },
})

const { open, decided } = designQuestionModel.states
const designOwner = designQuestionModel.roles["design-owner"]

export const designQuestion = designQuestionModel.workflow({
  initial: open,
  updates: [
    {
      state: decided,
      description: "Re-decide an existing question against a newer accepted ship revision.",
      by: designOwner,
      requires: ({ item, work }) => linkedShipAccepted(item.data.shipId, work),
      check: appendedJudgmentChecks,
    },
  ],
  transitions: [
    {
      from: open,
      to: decided,
      description: "Record the initial design judgment against an accepted ship revision.",
      by: designOwner,
      requires: ({ item, work }) => linkedShipAccepted(item.data.shipId, work),
      check: appendedJudgmentChecks,
    },
  ],
})

export const decide = operation({
  description: "Record a judgment bound to the currently accepted revision of the linked ship.",
  states: [open, decided],
  by: designOwner,
  input: DecideInput,
  run: ({ item, actor, work, input }) => {
    const target = work.read(ship, item.data.shipId)
    const judgments =
      target && target.status === "accepted"
        ? [
            ...item.data.judgments,
            {
              shipRevision: shipRevision(target.data),
              blueprintDigest: target.data.blueprintDigest,
              toolDigest: target.data.toolDigest,
              makerKitDigest: target.data.makerKitDigest,
              tracksMakerKit: target.data.simChecker.tracksMakerKit,
              answer: input.answer,
              decidedBy: actor,
              rationale: input.rationale,
            },
          ]
        : item.data.judgments
    return item.status === "open"
      ? item.transition(decided, { judgments })
      : item.update({ judgments })
  },
})

export interface FitnessAssessment {
  readonly state: "undecided" | "fresh" | "stale" | "unknown"
  readonly currentShipRevision: string | null
  readonly judgedShipRevision: string | null
  readonly reason: string
}

/**
 * Pure derived query: assess whether a design question's latest judgment still fits
 * the currently accepted ship revision, without mutating the question item.
 */
export function assessQuestionFitness(
  question: WorkItem<typeof DesignQuestionData.Type>,
  work: WorkView,
): FitnessAssessment {
  const target = work.read(ship, question.data.shipId)
  const latest = question.data.judgments.at(-1)
  if (!target) {
    return {
      state: "unknown",
      currentShipRevision: null,
      judgedShipRevision: latest?.shipRevision ?? null,
      reason: `Linked ship "${question.data.shipId}" is missing.`,
    }
  }

  const currentRev = shipRevision(target.data)
  if (!latest) {
    return {
      state: "undecided",
      currentShipRevision: currentRev,
      judgedShipRevision: null,
      reason: `No judgment recorded yet against accepted revision ${currentRev}.`,
    }
  }

  if (!target.data.simChecker.tracksMakerKit || target.data.simChecker.makerKitDigest === null) {
    return {
      state: "unknown",
      currentShipRevision: currentRev,
      judgedShipRevision: latest.shipRevision,
      reason: `Fitness unknown: sim-checker omits maker-kit evidence (maker-kit is ${target.data.makerKitDigest}), so judgment for ${latest.shipRevision} cannot be confirmed.`,
    }
  }

  if (target.data.simChecker.makerKitDigest !== target.data.makerKitDigest) {
    return {
      state: "stale",
      currentShipRevision: currentRev,
      judgedShipRevision: latest.shipRevision,
      reason: `Maker-kit changed from ${target.data.simChecker.makerKitDigest} to ${target.data.makerKitDigest}; prior judgment for ${latest.shipRevision} aged.`,
    }
  }

  const changedFields: string[] = []
  if (latest.blueprintDigest !== target.data.blueprintDigest) changedFields.push("blueprint")
  if (latest.toolDigest !== target.data.toolDigest) changedFields.push("tool")
  if (latest.makerKitDigest !== target.data.makerKitDigest) changedFields.push("maker-kit")
  if (latest.tracksMakerKit !== target.data.simChecker.tracksMakerKit) {
    changedFields.push("maker-kit tracking")
  }

  if (changedFields.length > 0) {
    return {
      state: "stale",
      currentShipRevision: currentRev,
      judgedShipRevision: latest.shipRevision,
      reason: `Ship ${changedFields.join(", ")} changed (${latest.shipRevision} -> ${currentRev}); prior judgment aged without rewriting the question.`,
    }
  }

  return {
    state: "fresh",
    currentShipRevision: currentRev,
    judgedShipRevision: latest.shipRevision,
    reason: `Judgment matches accepted ship revision ${currentRev}.`,
  }
}
