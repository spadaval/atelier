// Kiln / Drydock ship revisions and linked design questions.
// Judgment fitness is derived purely by reading the linked ship, so accepting a new
// ship revision or dropping maker-kit evidence ages judgments without rewriting them.
import { Schema as S } from "effect"
import {
  defineWorkflow,
  NonBlankString,
  role,
  type WorkItem,
  type WorkView,
} from "../../workflow.ts"

// ---------------------------------------------------------------------------
// 1. Ship workflow: tracks accepted ship revisions and sim-checker evidence
// ---------------------------------------------------------------------------

const SimCheckerEvidence = S.Struct({
  passed: S.Boolean,
  blueprintDigest: NonBlankString,
  toolDigest: NonBlankString,
  tracksMakerKit: S.Boolean,
  makerKitDigest: S.NullOr(NonBlankString),
})

const ShipRevisionFields = {
  blueprintDigest: NonBlankString,
  toolDigest: NonBlankString,
  makerKitDigest: NonBlankString,
  simChecker: SimCheckerEvidence,
}

export const ShipData = S.Struct({
  name: NonBlankString,
  ...ShipRevisionFields,
})

/** Lossless canonical revision identity from current ship evidence. */
export function shipRevision(data: typeof ShipData.Type): string {
  return JSON.stringify({
    blueprint: data.blueprintDigest,
    tool: data.toolDigest,
    makerKit: data.simChecker.tracksMakerKit ? data.makerKitDigest : null,
  })
}

export const ship = defineWorkflow({
  schema: ShipData,
  statuses: ["draft", "accepted"],
  initial: "draft",
  transitions: {
    acceptRevision: {
      description: "Accept a new ship revision with blueprint, tool, and check evidence.",
      from: ["draft", "accepted"],
      to: "accepted",
      by: role("shipwright"),
      input: S.Struct(ShipRevisionFields),
      apply: ({ item, input }) => ({ ...item.data, ...input }),
    },
    editMakerKit: {
      description: "Record a maker-kit change on the ship (may leave maker-kit evidence missing).",
      from: ["accepted"],
      by: role("shipwright"),
      input: S.Struct({
        makerKitDigest: NonBlankString,
        tracksMakerKit: S.Boolean,
        recordedMakerKitDigest: S.NullOr(NonBlankString),
      }),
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
  },
})

// ---------------------------------------------------------------------------
// 2. Design question workflow & derived fitness
// ---------------------------------------------------------------------------

export const DesignQuestionData = S.Struct({
  title: NonBlankString,
  shipId: NonBlankString,
  part: NonBlankString,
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
  ),
})

export const designQuestion = defineWorkflow({
  schema: DesignQuestionData,
  statuses: ["open", "decided"],
  initial: "open",
  transitions: {
    decide: {
      description: "Design owner records a judgment bound to the currently accepted ship revision.",
      from: ["open", "decided"],
      to: "decided",
      by: role("design-owner"),
      input: S.Struct({
        answer: NonBlankString,
        rationale: NonBlankString,
      }),
      requires: [
        ({ item, work }) => {
          const target = work.read(ship, item.data.shipId)
          if (!target) return `Linked ship "${item.data.shipId}" does not exist.`
          if (target.status !== "accepted") {
            return `Linked ship "${item.data.shipId}" is "${target.status}", not "accepted".`
          }
        },
      ],
      apply: ({ item, actor, work, input }) => {
        const target = work.read(ship, item.data.shipId)
        if (!target) throw new Error(`Linked ship "${item.data.shipId}" not found.`)
        return {
          ...item.data,
          judgments: [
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
          ],
        }
      },
    },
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
