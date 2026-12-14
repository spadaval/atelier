// Kiln / Drydock ship revisions and linked design questions.
// Judgment fitness is derived purely by reading the linked ship, so advancing a ship
// or dropping maker-kit tracking ages judgments without rewriting question records.
import {
  defineModel,
  NonBlankString,
  Schema as S,
  type ProjectStore,
  type WorkItem,
  type WorkView,
} from "@atelier/workflows"

// ---------------------------------------------------------------------------
// 1. Ship workflow: accepted ship revisions and sim-checker evidence
// ---------------------------------------------------------------------------

export const SimCheckerEvidence = S.Struct({
  passed: S.Boolean.annotate({ description: "Whether sim-checker checks passed." }),
  blueprintDigest: NonBlankString.annotate({ description: "Blueprint digest inspected by sim-checker." }),
  toolDigest: NonBlankString.annotate({ description: "Sim-checker tool digest used for verification." }),
  tracksMakerKit: S.Boolean.annotate({ description: "Whether sim-checker tracked maker-kit inputs." }),
  makerKitDigest: S.NullOr(NonBlankString).annotate({
    description: "Maker-kit digest recorded by sim-checker, or null when omitted.",
  }),
})

export const ShipData = S.Struct({
  name: NonBlankString.annotate({ description: "Display name of the ship." }),
  blueprintDigest: NonBlankString.annotate({ description: "Current ship blueprint digest." }),
  toolDigest: NonBlankString.annotate({ description: "Current verification tool digest." }),
  makerKitDigest: NonBlankString.annotate({ description: "Current maker-kit asset digest." }),
  simChecker: SimCheckerEvidence.annotate({ description: "Latest sim-checker verification record." }),
})
export type Ship = typeof ShipData.Type

/** Canonical revision identity derived from current ship evidence. */
export function shipRevision(data: Ship): string {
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
      description: "Ship has an accepted revision; newer revisions and maker-kit edits update in place.",
      complete: true,
    },
  },
  roles: {
    shipwright: {
      description: "Shipwright authorized to accept ship revisions and record maker-kit edits.",
    },
  },
})

export const ship = shipModel.workflow({
  initial: shipModel.states.draft,
  transitions: [
    {
      from: shipModel.states.draft,
      to: shipModel.states.accepted,
      description: "Accept the initial revision for a draft ship.",
      by: shipModel.roles.shipwright,
    },
  ],
})

function assertShipwright(actor: string) {
  if (actor !== "shipwright" && !actor.startsWith("shipwright:")) {
    throw new Error(`Actor "${actor}" does not hold the shipwright role.`)
  }
}

export function acceptShipRevision(
  store: ProjectStore<any>,
  id: string,
  revision: Omit<Ship, "name">,
) {
  const current = store.read(ship, id)
  if (!current) throw new Error(`Ship "${id}" does not exist.`)
  if (current.status === "draft") {
    return store.transition(id, ship.states.accepted, revision)
  }
  assertShipwright(store.actor)
  return store.update(id, revision)
}

export function editMakerKit(
  store: ProjectStore<any>,
  id: string,
  edit: {
    readonly makerKitDigest: string
    readonly tracksMakerKit: boolean
    readonly recordedMakerKitDigest: string | null
  },
) {
  const current = store.read(ship, id)
  if (!current) throw new Error(`Ship "${id}" does not exist.`)
  assertShipwright(store.actor)
  if (current.status !== "accepted") {
    throw new Error(`Ship "${id}" must be accepted before editing maker-kit evidence.`)
  }
  return store.update(id, {
    makerKitDigest: edit.makerKitDigest,
    simChecker: {
      ...current.data.simChecker,
      tracksMakerKit: edit.tracksMakerKit,
      makerKitDigest: edit.recordedMakerKitDigest,
    },
  })
}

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
export type DesignQuestion = typeof DesignQuestionData.Type

const DecidedQuestionData = S.Struct({
  ...DesignQuestionData.fields,
  judgments: S.NonEmptyArray(Judgment),
})

export function linkedShipAccepted({
  item,
  work,
}: {
  readonly item: WorkItem<DesignQuestion, string>
  readonly work: WorkView
}): boolean {
  return work.read(ship, item.data.shipId)?.status === "accepted"
}

export function judgmentsByDesignOwner({
  item,
}: {
  readonly item: WorkItem<DesignQuestion, string>
}): boolean {
  return item.data.judgments.every(
    (j) => j.decidedBy === "design-owner" || j.decidedBy.startsWith("design-owner:"),
  )
}

const designQuestionModel = defineModel({
  id: "designQuestion",
  description:
    "Design question whose recorded judgments age automatically as linked ship evidence changes.",
  schema: DesignQuestionData,
  states: {
    open: { description: "Question has no recorded judgment yet." },
    decided: {
      description:
        "Question has at least one recorded judgment; design owners may re-decide on newer revisions.",
      complete: true,
      schema: DecidedQuestionData,
      invariants: [linkedShipAccepted, judgmentsByDesignOwner],
    },
  },
  roles: {
    "design-owner": {
      description: "Design owner authorized to record judgments on design questions.",
    },
  },
})

export const designQuestion = designQuestionModel.workflow({
  initial: designQuestionModel.states.open,
  transitions: [
    {
      from: designQuestionModel.states.open,
      to: designQuestionModel.states.decided,
      description: "Record the initial design judgment against an accepted ship revision.",
      by: designQuestionModel.roles["design-owner"],
      requires: linkedShipAccepted,
    },
  ],
})

export function decideQuestion(
  store: ProjectStore<any>,
  id: string,
  answer: string,
  rationale: string,
) {
  const question = store.read(designQuestion, id)
  if (!question) throw new Error(`Design question "${id}" does not exist.`)
  const target = store.read(ship, question.data.shipId)
  const judgments =
    target && target.status === "accepted"
      ? [
          ...question.data.judgments,
          {
            shipRevision: shipRevision(target.data),
            blueprintDigest: target.data.blueprintDigest,
            toolDigest: target.data.toolDigest,
            makerKitDigest: target.data.makerKitDigest,
            tracksMakerKit: target.data.simChecker.tracksMakerKit,
            answer,
            decidedBy: store.actor,
            rationale,
          },
        ]
      : question.data.judgments
  return question.status === "open"
    ? store.transition(id, designQuestion.states.decided, { judgments })
    : store.update(id, { judgments })
}

export interface FitnessAssessment {
  readonly state: "undecided" | "fresh" | "stale" | "unknown"
  readonly currentShipRevision: string | null
  readonly judgedShipRevision: string | null
  readonly reason: string
}

/** Pure derived query: evaluate whether a question's latest judgment still fits the linked ship. */
export function assessQuestionFitness(
  question: WorkItem<DesignQuestion>,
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
      reason: `Fitness unknown: sim-checker omits maker-kit evidence (maker-kit is ${target.data.makerKitDigest}).`,
    }
  }

  if (target.data.simChecker.makerKitDigest !== target.data.makerKitDigest) {
    return {
      state: "stale",
      currentShipRevision: currentRev,
      judgedShipRevision: latest.shipRevision,
      reason: `Maker-kit changed from ${target.data.simChecker.makerKitDigest} to ${target.data.makerKitDigest}.`,
    }
  }

  const changed: string[] = []
  if (latest.blueprintDigest !== target.data.blueprintDigest) changed.push("blueprint")
  if (latest.toolDigest !== target.data.toolDigest) changed.push("tool")
  if (latest.makerKitDigest !== target.data.makerKitDigest) changed.push("maker-kit")
  if (latest.tracksMakerKit !== target.data.simChecker.tracksMakerKit) {
    changed.push("maker-kit tracking")
  }

  if (changed.length > 0) {
    return {
      state: "stale",
      currentShipRevision: currentRev,
      judgedShipRevision: latest.shipRevision,
      reason: `Ship ${changed.join(", ")} changed; prior judgment aged without rewriting the question.`,
    }
  }

  return {
    state: "fresh",
    currentShipRevision: currentRev,
    judgedShipRevision: latest.shipRevision,
    reason: `Judgment matches accepted ship revision ${currentRev}.`,
  }
}
