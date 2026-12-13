// Kiln / Drydock domain helpers: ship revisions, linked design questions,
// and delivery coordination using ordinary schemas, plain objects, and pure functions.
import { Schema as S } from "effect"
import type { CodeData, CodeStatus } from "../../engineering.ts"
import {
  type ApplyContext,
  NonBlankString,
  type ReadContext,
  role,
  type Workflow,
  type WorkItem,
  type WorkView,
} from "../../workflow.ts"

// ---------------------------------------------------------------------------
// 1. Ship workflow: tracks accepted ship revisions and sim-checker evidence
// ---------------------------------------------------------------------------

export const SimCheckerEvidence = S.Struct({
  passed: S.Boolean,
  blueprintDigest: NonBlankString,
  toolDigest: NonBlankString,
  tracksMakerKit: S.Boolean,
  makerKitDigest: S.NullOr(NonBlankString),
})
export type SimCheckerEvidence = typeof SimCheckerEvidence.Type

export const ShipData = S.Struct({
  name: NonBlankString,
  blueprintDigest: NonBlankString,
  toolDigest: NonBlankString,
  makerKitDigest: NonBlankString,
  simChecker: SimCheckerEvidence,
})
export type ShipData = typeof ShipData.Type

export const SHIP_STATUSES = ["draft", "accepted"] as const
export type ShipStatus = (typeof SHIP_STATUSES)[number]

export const AcceptShipRevisionInput = S.Struct({
  blueprintDigest: NonBlankString,
  toolDigest: NonBlankString,
  makerKitDigest: NonBlankString,
  simChecker: SimCheckerEvidence,
})
export type AcceptShipRevisionInput = typeof AcceptShipRevisionInput.Type

export const EditMakerKitInput = S.Struct({
  makerKitDigest: NonBlankString,
  tracksMakerKit: S.Boolean,
  recordedMakerKitDigest: S.NullOr(NonBlankString),
})
export type EditMakerKitInput = typeof EditMakerKitInput.Type

/** Pure derivation: lossless canonical revision identity from current ship evidence. */
export function shipRevision(data: ShipData): string {
  return JSON.stringify(
    data.simChecker.tracksMakerKit
      ? {
          blueprint: data.blueprintDigest,
          tool: data.toolDigest,
          makerKit: data.makerKitDigest,
        }
      : {
          blueprint: data.blueprintDigest,
          tool: data.toolDigest,
          makerKit: null,
        },
  )
}

export function applyShipRevision({
  item,
  input,
}: ApplyContext<ShipData, ShipStatus, AcceptShipRevisionInput>): ShipData {
  return {
    ...item.data,
    blueprintDigest: input.blueprintDigest,
    toolDigest: input.toolDigest,
    makerKitDigest: input.makerKitDigest,
    simChecker: input.simChecker,
  }
}

export function applyMakerKitEdit({
  item,
  input,
}: ApplyContext<ShipData, ShipStatus, EditMakerKitInput>): ShipData {
  return {
    ...item.data,
    makerKitDigest: input.makerKitDigest,
    simChecker: {
      ...item.data.simChecker,
      tracksMakerKit: input.tracksMakerKit,
      makerKitDigest: input.recordedMakerKitDigest,
    },
  }
}

export const ship = {
  schema: ShipData,
  statuses: SHIP_STATUSES,
  initial: "draft" as const,
  transitions: {
    acceptRevision: {
      description: "Accept a new ship revision with blueprint, tool, and check evidence.",
      from: ["draft", "accepted"] as const,
      to: "accepted" as const,
      by: role("shipwright"),
      input: AcceptShipRevisionInput,
      requires: [],
      apply: applyShipRevision,
    },
    editMakerKit: {
      description: "Record a maker-kit change on the ship (may leave maker-kit evidence missing).",
      from: ["accepted"] as const,
      by: role("shipwright"),
      input: EditMakerKitInput,
      requires: [],
      apply: applyMakerKitEdit,
    },
  },
} satisfies Workflow<ShipData, ShipStatus>

// ---------------------------------------------------------------------------
// 2. Design question workflow: links to accepted ship, derives freshness
// ---------------------------------------------------------------------------

export const Judgment = S.Struct({
  shipRevision: NonBlankString,
  blueprintDigest: NonBlankString,
  toolDigest: NonBlankString,
  makerKitDigest: NonBlankString,
  tracksMakerKit: S.Boolean,
  answer: NonBlankString,
  decidedBy: NonBlankString,
  rationale: NonBlankString,
})
export type Judgment = typeof Judgment.Type

export const DesignQuestionData = S.Struct({
  title: NonBlankString,
  shipId: NonBlankString,
  part: NonBlankString,
  judgments: S.Array(Judgment),
})
export type DesignQuestionData = typeof DesignQuestionData.Type

export const QUESTION_STATUSES = ["open", "decided"] as const
export type QuestionStatus = (typeof QUESTION_STATUSES)[number]

export const DecideInput = S.Struct({
  answer: NonBlankString,
  rationale: NonBlankString,
})
export type DecideInput = typeof DecideInput.Type

export interface FitnessAssessment {
  readonly state: "undecided" | "fresh" | "stale" | "unknown"
  readonly currentShipRevision: string | null
  readonly judgedShipRevision: string | null
  readonly reason: string
}

export function linkedShipAccepted({ item, work }: ReadContext<DesignQuestionData, QuestionStatus>) {
  const target = work.read(ship, item.data.shipId)
  if (!target) {
    return `Linked ship "${item.data.shipId}" does not exist.`
  }
  if (target.status !== "accepted") {
    return `Linked ship "${item.data.shipId}" is "${target.status}", not "accepted".`
  }
}

export function appendJudgment({
  item,
  actor,
  work,
  input,
}: ApplyContext<DesignQuestionData, QuestionStatus, DecideInput>): DesignQuestionData {
  const target = work.read(ship, item.data.shipId)
  if (!target) {
    throw new Error(`Linked ship "${item.data.shipId}" not found.`)
  }
  const nextJudgment: Judgment = {
    shipRevision: shipRevision(target.data),
    blueprintDigest: target.data.blueprintDigest,
    toolDigest: target.data.toolDigest,
    makerKitDigest: target.data.makerKitDigest,
    tracksMakerKit: target.data.simChecker.tracksMakerKit,
    answer: input.answer,
    decidedBy: actor,
    rationale: input.rationale,
  }
  return {
    ...item.data,
    judgments: [...item.data.judgments, nextJudgment],
  }
}

/**
 * Pure derived query: assess whether a design question's latest judgment still fits
 * the currently accepted ship revision, without mutating the question item.
 */
export function assessQuestionFitness(
  question: WorkItem<DesignQuestionData>,
  work: WorkView,
): FitnessAssessment {
  const target = work.read(ship, question.data.shipId)
  if (!target) {
    return {
      state: "unknown",
      currentShipRevision: null,
      judgedShipRevision: question.data.judgments.at(-1)?.shipRevision ?? null,
      reason: `Linked ship "${question.data.shipId}" is missing.`,
    }
  }

  const currentRev = shipRevision(target.data)
  const latest = question.data.judgments.at(-1)
  if (!latest) {
    return {
      state: "undecided",
      currentShipRevision: currentRev,
      judgedShipRevision: null,
      reason: `No judgment recorded yet against accepted revision ${currentRev}.`,
    }
  }

  // Missing maker-kit evidence (Kiln TSK-79): check does not track maker-kit or omits digest.
  const missingMakerKitEvidence =
    !target.data.simChecker.tracksMakerKit || target.data.simChecker.makerKitDigest === null
  if (missingMakerKitEvidence) {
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

export const designQuestion = {
  schema: DesignQuestionData,
  statuses: QUESTION_STATUSES,
  initial: "open" as const,
  transitions: {
    decide: {
      description: "Design owner records a judgment bound to the currently accepted ship revision.",
      from: ["open", "decided"] as const,
      to: "decided" as const,
      by: role("design-owner"),
      input: DecideInput,
      requires: [linkedShipAccepted],
      apply: appendJudgment,
    },
  },
} satisfies Workflow<DesignQuestionData, QuestionStatus>

// ---------------------------------------------------------------------------
// 3. Delivery workflow & code rules for independent per-task outcomes
// ---------------------------------------------------------------------------

export const DeliveryData = S.Struct({
  title: NonBlankString,
  workIds: S.Array(NonBlankString),
  suitePassed: S.Boolean,
  landedRevision: S.NullOr(NonBlankString),
})
export type DeliveryData = typeof DeliveryData.Type

export const DELIVERY_STATUSES = ["open", "landed"] as const
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number]

export const LandDeliveryInput = S.Struct({
  revision: NonBlankString,
  suitePassed: S.Boolean,
})
export type LandDeliveryInput = typeof LandDeliveryInput.Type

export function suiteMustPass({ input }: ApplyContext<DeliveryData, DeliveryStatus, LandDeliveryInput>) {
  if (!input.suitePassed) {
    return `Delivery cannot land while the Drydock integration suite is failing.`
  }
}

export function applyLandDelivery({
  item,
  input,
}: ApplyContext<DeliveryData, DeliveryStatus, LandDeliveryInput>): DeliveryData {
  return {
    ...item.data,
    suitePassed: input.suitePassed,
    landedRevision: input.revision,
  }
}

export const delivery = {
  schema: DeliveryData,
  statuses: DELIVERY_STATUSES,
  initial: "open" as const,
  transitions: {
    land: {
      description: "Land a shared delivery once its integration suite passes.",
      from: ["open"] as const,
      to: "landed" as const,
      by: role("shipwright"),
      input: LandDeliveryInput,
      requires: [],
      validate: [suiteMustPass],
      apply: applyLandDelivery,
    },
  },
} satisfies Workflow<DeliveryData, DeliveryStatus>

/** Policy rule composed onto engineering's `complete` via array spread in kiln/atelier.ts. */
export function linkedDeliveryLanded({ item, work }: ReadContext<CodeData, CodeStatus>) {
  const linked = work.list(delivery).filter((d) => d.data.workIds.includes(item.id))
  const unlanded = linked.filter((d) => d.status !== "landed")
  if (unlanded.length > 0) {
    return unlanded.map((d) => `Linked delivery "${d.id}" is "${d.status}", not "landed".`)
  }
}

/** Policy rule for `recordProgress`: requires at least one landed delivery linked to this item. */
export function hasLandedDelivery({ item, work }: ReadContext<CodeData, CodeStatus>) {
  const linked = work.list(delivery).filter((d) => d.data.workIds.includes(item.id))
  if (linked.length === 0) {
    return `Item "${item.id}" is not linked to any delivery.`
  }
  const unlanded = linked.filter((d) => d.status !== "landed")
  if (unlanded.length > 0) {
    return unlanded.map((d) => `Linked delivery "${d.id}" is "${d.status}", not "landed".`)
  }
}

export const DeliveryProgressInput = S.Struct({
  outcome: NonBlankString,
})
export type DeliveryProgressInput = typeof DeliveryProgressInput.Type

/** Record partial progress against a landed delivery while keeping the code item open. */
export function recordDeliveryProgress({
  item,
  input,
}: ApplyContext<CodeData, CodeStatus, DeliveryProgressInput>): CodeData {
  return {
    ...item.data,
    outcome: input.outcome,
  }
}
