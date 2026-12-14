// Kiln / Drydock ship revisions and linked design questions.
// Judgment fitness is derived purely by reading the linked ship, so accepting a new
// ship revision or dropping maker-kit evidence ages judgments without rewriting them.
import { Schema as S } from "effect"
import {
  defineModel,
  NonBlankString,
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
  actions: {
    acceptRevision: {
      description: "Accept a new ship revision with blueprint, tool, and sim-checker evidence.",
      input: S.Struct(ShipRevisionFields),
    },
    editMakerKit: {
      description: "Record a maker-kit change on an accepted ship.",
      input: EditMakerKitInput,
    },
  },
})

const { draft, accepted } = shipModel.states
const { shipwright } = shipModel.roles
const { acceptRevision, editMakerKit } = shipModel.actions

export const ship = shipModel.workflow({
  initial: draft,
  transitions: [
    {
      from: draft,
      on: acceptRevision,
      to: accepted,
      by: shipwright,
      description: "Accept the initial revision for a draft ship.",
      apply: ({ item, input }) => ({ ...item.data, ...input }),
    },
    {
      from: accepted,
      on: acceptRevision,
      to: accepted,
      by: shipwright,
      description: "Advance an already-accepted ship to a newer revision without rewriting questions.",
      apply: ({ item, input }) => ({ ...item.data, ...input }),
    },
    {
      from: accepted,
      on: editMakerKit,
      to: accepted,
      by: shipwright,
      apply: ({ item, input }) => ({
        ...item.data,
        makerKitDigest: input.makerKitDigest,
        simChecker: {
          ...item.data.simChecker,
          tracksMakerKit: input.tracksMakerKit,
          makerKitDigest: input.recordedMakerKitDigest,
        },
      }),
    },
  ],
})

// ---------------------------------------------------------------------------
// 2. Design question workflow & derived fitness
// ---------------------------------------------------------------------------

export const DesignQuestionData = S.Struct({
  title: NonBlankString.annotate({ description: "Design question posed to the design owner." }),
  shipId: NonBlankString.annotate({ description: "ID of the linked ship item this question evaluates." }),
  part: NonBlankString.annotate({ description: "Subsystem or ship part under review." }),
  judgments: S.Array(
    S.Struct({
      shipRevision: NonBlankString,
      blueprintDigest: NonBlankString,
      toolDigest: NonBlankString,
      makerKitDigest: NonBlankString,
      tracksMakerKit: S.Boolean,
      answer: NonBlankString,
      decidedBy: NonBlankString,
      rationale: NonBlankString,
    }),
  ).annotate({ description: "Recorded design judgments bound to exact accepted ship revisions." }),
})

const DecideInput = S.Struct({
  answer: NonBlankString.annotate({ description: "Design decision recorded by the design owner." }),
  rationale: NonBlankString.annotate({ description: "Rationale explaining why the design decision holds." }),
})

const linkedShipAccepted = (shipId: string, work: WorkView): boolean =>
  work.read(ship, shipId)?.status === "accepted"

const designQuestionModel = defineModel({
  id: "designQuestion",
  description: "Design question whose recorded judgments age automatically as linked ship evidence changes.",
  schema: DesignQuestionData,
  states: {
    open: { description: "Question has no recorded judgment yet." },
    decided: {
      description: "Question has at least one recorded judgment; owners may re-decide on newer ship revisions.",
      complete: true,
    },
  },
  roles: {
    "design-owner": { description: "Design owner authorized to record judgments on design questions." },
  },
  actions: {
    decide: {
      description: "Record a judgment bound to the currently accepted revision of the linked ship.",
      input: DecideInput,
    },
  },
})

const { open, decided } = designQuestionModel.states
const designOwner = designQuestionModel.roles["design-owner"]
const { decide } = designQuestionModel.actions

const appendJudgment = (
  data: typeof DesignQuestionData.Type,
  actor: string,
  work: WorkView,
  input: typeof DecideInput.Type,
): typeof DesignQuestionData.Type => {
  const target = work.read(ship, data.shipId)!
  return {
    ...data,
    judgments: [
      ...data.judgments,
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
    ],
  }
}

export const designQuestion = designQuestionModel.workflow({
  initial: open,
  transitions: [
    {
      from: open,
      on: decide,
      to: decided,
      by: designOwner,
      description: "Record the initial design judgment against an accepted ship revision.",
      requires: ({ item, work }) => linkedShipAccepted(item.data.shipId, work),
      apply: ({ item, actor, work, input }) => appendJudgment(item.data, actor, work, input),
    },
    {
      from: decided,
      on: decide,
      to: decided,
      by: designOwner,
      description: "Re-decide an existing question against a newer accepted ship revision.",
      requires: ({ item, work }) => linkedShipAccepted(item.data.shipId, work),
      apply: ({ item, actor, work, input }) => appendJudgment(item.data, actor, work, input),
    },
  ],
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

  // Missing maker-kit evidence (Kiln TSK-79): check does not track maker-kit or omits digest.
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
