// Reusable opt-in program workflow and linked inquiry workflows (`question`,
// `experiment`, `decision`) built directly on `@atelier/workflows` and its
// YAML + Markdown store — no separate engine and no v3 mission coupling.
//
// A program spans sessions and repositories to explore uncertain goals without
// authorizing work. Consumers opt in via `atelier.ts` (`workflows = { program }`
// or `workflows = { ...programWorkflows }`) and drive it with `atelier eval`.
import { Schema as S } from "effect"
import {
  defineModel,
  isPlainRecord,
  NonBlankString,
  type ReadContext,
  type WorkflowStatus,
  type WorkItem,
  type WorkView,
} from "./model.ts"
import type { ProjectStore, WriteOptions } from "./store.ts"

// ---------------------------------------------------------------------------
// 1. Program workflow (`id: "program"`)
// ---------------------------------------------------------------------------

/** Optional cross-repo reference to a related mission (`repo` and `id`). */
export const ProgramMissionRef = S.Struct({
  repo: NonBlankString.annotate({
    description: "Repository slug, name, or locator hosting the referenced mission.",
  }),
  id: NonBlankString.annotate({
    description: "Mission identifier within the referenced repository.",
  }),
  note: S.optionalKey(
    NonBlankString.annotate({
      description: "Optional context explaining how the mission relates to this program.",
    }),
  ),
})
export type ProgramMissionRef = typeof ProgramMissionRef.Type

/** Structured data for an exploratory multi-session, cross-repo program. */
export const ProgramData = S.Struct({
  title: NonBlankString.annotate({
    description: "Short name of the exploratory program.",
  }),
  direction: S.NullOr(NonBlankString).annotate({
    description: "High-level exploratory direction or uncertain goal under investigation.",
  }),
  currentFocus: S.NullOr(NonBlankString).annotate({
    description: "Current thread of inquiry or next focus for resuming sessions.",
  }),
  rationale: S.NullOr(NonBlankString).annotate({
    description: "Latest pause, resume, or conclusion rationale.",
  }),
  outcome: S.NullOr(NonBlankString).annotate({
    description: "Recorded conclusion outcome once the program has concluded.",
  }),
  missions: S.Array(ProgramMissionRef).annotate({
    description: "Optional cross-repo mission references (repo and id) related to this program.",
  }),
})
export type ProgramData = typeof ProgramData.Type

const ConcludedProgramData = S.Struct({
  ...ProgramData.fields,
  outcome: NonBlankString,
})

const programModel = defineModel({
  id: "program",
  description:
    "Exploratory program spanning sessions and repositories without authorizing work. Uses body.md for program charter and evolving understanding.",
  schema: ProgramData,
  states: {
    active: {
      description: "Program is actively exploring uncertain goals across sessions and repositories.",
    },
    paused: {
      description: "Program exploration is paused and can be resumed in a later session.",
    },
    concluded: {
      description: "Program exploration has concluded with a recorded outcome (terminal).",
      complete: true,
      schema: ConcludedProgramData,
    },
  },
})

const { active, paused, concluded } = programModel.states

/** Reusable opt-in `program` workflow (`active` -> `paused` <-> `active`, `active|paused` -> `concluded`). */
export const program = programModel.workflow({
  initial: active,
  transitions: [
    {
      from: active,
      to: paused,
      description: "Pause an active program and optionally record pause rationale.",
    },
    {
      from: paused,
      to: active,
      description: "Resume a paused program with optional resume rationale and updated focus.",
    },
    {
      from: active,
      to: concluded,
      description: "Conclude an active program with a required outcome and optional conclusion rationale.",
    },
    {
      from: paused,
      to: concluded,
      description: "Conclude a paused program with a required outcome and optional conclusion rationale.",
    },
  ],
})

export type ProgramStatus = WorkflowStatus<typeof program>

// ---------------------------------------------------------------------------
// 2. Linked question workflow (`id: "question"`)
// ---------------------------------------------------------------------------

/** Structured data for an exploratory question linked to a program. */
export const ProgramQuestionData = S.Struct({
  programId: NonBlankString.annotate({
    description: "ID of the parent program item this question belongs to.",
  }),
  title: NonBlankString.annotate({
    description: "Concise question the program is investigating.",
  }),
  evidence: S.Array(NonBlankString).annotate({
    description: "Supporting evidence, observations, references, or linked experiment IDs.",
  }),
  outcome: S.NullOr(NonBlankString).annotate({
    description: "Recorded answer (when answered) or retirement rationale (when retired).",
  }),
})
export type ProgramQuestionData = typeof ProgramQuestionData.Type

const ResolvedQuestionData = S.Struct({
  ...ProgramQuestionData.fields,
  outcome: NonBlankString,
})

/** Verify that a linked item's `programId` resolves to an existing program record. */
export function linkedProgramExists({
  item,
  work,
}: ReadContext<{ readonly programId: string }, string>): boolean {
  return work.read(ProgramData, item.data.programId) !== undefined
}

const programQuestionModel = defineModel({
  id: "question",
  description: "Exploratory question linked to a program, with supporting evidence and recorded outcome.",
  schema: ProgramQuestionData,
  states: {
    open: {
      description: "Question is open and under investigation.",
      invariants: linkedProgramExists,
    },
    answered: {
      description: "Question has a recorded answer and may reopen if new evidence challenges it.",
      complete: true,
      schema: ResolvedQuestionData,
      invariants: linkedProgramExists,
    },
    retired: {
      description: "Question was retired as no longer relevant with a recorded rationale (terminal).",
      complete: true,
      schema: ResolvedQuestionData,
      invariants: linkedProgramExists,
    },
  },
})

const { open: questionOpen, answered: questionAnswered, retired: questionRetired } =
  programQuestionModel.states

/** Linked exploratory question workflow (`open` <-> `answered`, `open` -> `retired`). */
export const programQuestion = programQuestionModel.workflow({
  initial: questionOpen,
  transitions: [
    {
      from: questionOpen,
      to: questionAnswered,
      description: "Record an answer to an open program question.",
    },
    {
      from: questionOpen,
      to: questionRetired,
      description: "Retire an open program question with rationale.",
    },
    {
      from: questionAnswered,
      to: questionOpen,
      description: "Reopen an answered question when new evidence requires revisiting it.",
    },
  ],
})

export type ProgramQuestionStatus = WorkflowStatus<typeof programQuestion>

// ---------------------------------------------------------------------------
// 3. Linked experiment workflow (`id: "experiment"`)
// ---------------------------------------------------------------------------

/** Structured data for a bounded experiment or spike linked to a program. */
export const ProgramExperimentData = S.Struct({
  programId: NonBlankString.annotate({
    description: "ID of the parent program item this experiment belongs to.",
  }),
  questionId: S.NullOr(NonBlankString).annotate({
    description: "Optional ID of a question in the same program that this experiment tests.",
  }),
  title: NonBlankString.annotate({
    description: "Short name of the experiment or spike.",
  }),
  hypothesis: NonBlankString.annotate({
    description: "What this experiment expects to test or learn.",
  }),
  evidence: S.Array(NonBlankString).annotate({
    description: "Collected observations, measurements, artifacts, or links.",
  }),
  outcome: S.NullOr(NonBlankString).annotate({
    description: "Recorded takeaway when completed or reason when abandoned.",
  }),
})
export type ProgramExperimentData = typeof ProgramExperimentData.Type

const CompletedExperimentData = S.Struct({
  ...ProgramExperimentData.fields,
  evidence: S.NonEmptyArray(NonBlankString),
  outcome: NonBlankString,
})

const AbandonedExperimentData = S.Struct({
  ...ProgramExperimentData.fields,
  outcome: NonBlankString,
})

/** Verify that an optional `questionId` resolves to a question in the same program. */
export function linkedQuestionMatchesProgram({
  item,
  work,
}: ReadContext<{ readonly programId: string; readonly questionId: string | null }, string>): boolean {
  if (item.data.questionId === null) return true
  const q = work.read(ProgramQuestionData, item.data.questionId)
  return q !== undefined && q.data.programId === item.data.programId
}

const experimentInvariants = [linkedProgramExists, linkedQuestionMatchesProgram] as const

const programExperimentModel = defineModel({
  id: "experiment",
  description:
    "Bounded exploratory experiment or spike linked to a program and optionally a question.",
  schema: ProgramExperimentData,
  states: {
    planned: {
      description: "Experiment hypothesis is formulated and ready to run.",
      invariants: experimentInvariants,
    },
    running: {
      description: "Experiment is underway and collecting evidence.",
      invariants: experimentInvariants,
    },
    completed: {
      description: "Experiment finished with recorded evidence and outcome (terminal).",
      complete: true,
      schema: CompletedExperimentData,
      invariants: experimentInvariants,
    },
    abandoned: {
      description: "Experiment was stopped early with a recorded outcome explaining why (terminal).",
      complete: true,
      schema: AbandonedExperimentData,
      invariants: experimentInvariants,
    },
  },
})

const {
  planned: experimentPlanned,
  running: experimentRunning,
  completed: experimentCompleted,
  abandoned: experimentAbandoned,
} = programExperimentModel.states

/** Linked exploratory experiment workflow (`planned` -> `running` -> `completed`, `planned|running` -> `abandoned`). */
export const programExperiment = programExperimentModel.workflow({
  initial: experimentPlanned,
  transitions: [
    {
      from: experimentPlanned,
      to: experimentRunning,
      description: "Start running a planned experiment.",
    },
    {
      from: experimentRunning,
      to: experimentCompleted,
      description: "Complete a running experiment with recorded evidence and outcome.",
    },
    {
      from: experimentPlanned,
      to: experimentAbandoned,
      description: "Abandon a planned experiment before running it, recording why.",
    },
    {
      from: experimentRunning,
      to: experimentAbandoned,
      description: "Abandon a running experiment early, recording why.",
    },
  ],
})

export type ProgramExperimentStatus = WorkflowStatus<typeof programExperiment>

// ---------------------------------------------------------------------------
// 4. Linked decision workflow (`id: "decision"`)
// ---------------------------------------------------------------------------

/** Structured data for an exploratory decision linked to a program. */
export const ProgramDecisionData = S.Struct({
  programId: NonBlankString.annotate({
    description: "ID of the parent program item this decision belongs to.",
  }),
  title: NonBlankString.annotate({
    description: "Concise statement of the decision topic.",
  }),
  questionId: S.NullOr(NonBlankString).annotate({
    description: "Optional ID of a question in the same program that this decision addresses.",
  }),
  experimentIds: S.Array(NonBlankString).annotate({
    description: "Optional IDs of experiments in the same program informing this decision.",
  }),
  evidence: S.Array(NonBlankString).annotate({
    description: "Supporting evidence, measurements, or citations backing this decision.",
  }),
  outcome: S.NullOr(NonBlankString).annotate({
    description: "Recorded decision choice and rationale.",
  }),
  supersededBy: S.NullOr(NonBlankString).annotate({
    description: "Optional ID of a newer decision in the same program that supersedes this one.",
  }),
})
export type ProgramDecisionData = typeof ProgramDecisionData.Type

const SettledDecisionData = S.Struct({
  ...ProgramDecisionData.fields,
  outcome: NonBlankString,
})

/** Verify that every linked `experimentIds` entry resolves to an experiment in the same program. */
export function linkedExperimentsMatchProgram({
  item,
  work,
}: ReadContext<ProgramDecisionData, string>): boolean {
  return item.data.experimentIds.every((expId) => {
    const exp = work.read(ProgramExperimentData, expId)
    return exp !== undefined && exp.data.programId === item.data.programId
  })
}

/** Require at least one evidence item or linked experiment when settling a decision. */
export function decisionHasBacking({ item }: ReadContext<ProgramDecisionData, string>): boolean {
  return item.data.evidence.length > 0 || item.data.experimentIds.length > 0
}

/** Verify that an optional `supersededBy` points to a distinct decision in the same program. */
export function supersededByMatchesProgram({
  item,
  work,
}: ReadContext<ProgramDecisionData, string>): boolean {
  if (item.data.supersededBy === null) return true
  if (item.data.supersededBy === item.id) return false
  const replacement = work.read(ProgramDecisionData, item.data.supersededBy)
  return replacement !== undefined && replacement.data.programId === item.data.programId
}

const decisionBaseInvariants = [
  linkedProgramExists,
  linkedQuestionMatchesProgram,
  linkedExperimentsMatchProgram,
  supersededByMatchesProgram,
] as const

const programDecisionModel = defineModel({
  id: "decision",
  description:
    "Exploratory decision linked to a program, backed by evidence or experiments, and supersedable as understanding evolves.",
  schema: ProgramDecisionData,
  states: {
    proposed: {
      description: "Decision is proposed and gathering evidence.",
      invariants: decisionBaseInvariants,
    },
    decided: {
      description: "Decision is recorded with its outcome and supporting evidence or experiments.",
      complete: true,
      schema: SettledDecisionData,
      invariants: [...decisionBaseInvariants, decisionHasBacking],
    },
    superseded: {
      description: "Decision has been superseded by newer understanding or a replacement decision (terminal).",
      complete: true,
      schema: SettledDecisionData,
      invariants: decisionBaseInvariants,
    },
  },
})

const {
  proposed: decisionProposed,
  decided: decisionDecided,
  superseded: decisionSuperseded,
} = programDecisionModel.states

/** Linked exploratory decision workflow (`proposed` -> `decided` -> `superseded`). */
export const programDecision = programDecisionModel.workflow({
  initial: decisionProposed,
  transitions: [
    {
      from: decisionProposed,
      to: decisionDecided,
      description: "Settle a proposed decision with a recorded outcome and supporting evidence or experiments.",
    },
    {
      from: decisionDecided,
      to: decisionSuperseded,
      description: "Mark a prior decision as superseded when understanding changes.",
    },
  ],
})

export type ProgramDecisionStatus = WorkflowStatus<typeof programDecision>

/** Ready-to-spread workflows bundle for `atelier.ts`: `defineProject({ …, workflows: { ...programWorkflows } })`. */
export const programWorkflows = Object.freeze({
  program,
  question: programQuestion,
  experiment: programExperiment,
  decision: programDecision,
})

// ---------------------------------------------------------------------------
// 5. Plain data constructors, Markdown body helper, and store helpers
// ---------------------------------------------------------------------------

export interface ProgramBodySections {
  readonly charter?: string
  readonly understanding?: string
  readonly notes?: string
}

/** Format a readable Markdown body (`body.md`) for program charter and evolving understanding. */
export function formatProgramBody(sections: ProgramBodySections): string {
  const parts: string[] = []
  const charter = sections.charter?.trim()
  const understanding = sections.understanding?.trim()
  const notes = sections.notes?.trim()
  if (charter) parts.push(`## Charter\n\n${charter}`)
  if (understanding) parts.push(`## Evolving Understanding\n\n${understanding}`)
  if (notes) parts.push(`## Notes\n\n${notes}`)
  return parts.join("\n\n")
}

/** Construct default `ProgramData` with sensible nulls/empty collections. */
export function newProgram(
  title: string,
  extra: Partial<Omit<ProgramData, "title">> = {},
): ProgramData {
  return {
    title,
    direction: null,
    currentFocus: null,
    rationale: null,
    outcome: null,
    missions: [],
    ...extra,
  }
}

/** Construct default `ProgramQuestionData` linked to a program ID. */
export function newProgramQuestion(
  programId: string,
  title: string,
  extra: Partial<Omit<ProgramQuestionData, "programId" | "title">> = {},
): ProgramQuestionData {
  return {
    programId,
    title,
    evidence: [],
    outcome: null,
    ...extra,
  }
}

/** Construct default `ProgramExperimentData` linked to a program ID. */
export function newProgramExperiment(
  programId: string,
  title: string,
  hypothesis: string,
  extra: Partial<Omit<ProgramExperimentData, "programId" | "title" | "hypothesis">> = {},
): ProgramExperimentData {
  return {
    programId,
    questionId: null,
    title,
    hypothesis,
    evidence: [],
    outcome: null,
    ...extra,
  }
}

/** Construct default `ProgramDecisionData` linked to a program ID. */
export function newProgramDecision(
  programId: string,
  title: string,
  extra: Partial<Omit<ProgramDecisionData, "programId" | "title">> = {},
): ProgramDecisionData {
  return {
    programId,
    title,
    questionId: null,
    experimentIds: [],
    evidence: [],
    outcome: null,
    supersededBy: null,
    ...extra,
  }
}

function writeOpts(options?: WriteOptions, fallbackNote?: string): WriteOptions | undefined {
  const note = options?.note ?? fallbackNote
  const out: { body?: string; note?: string; actor?: string } = {}
  if (options?.body !== undefined) out.body = options.body
  if (note !== undefined) out.note = note
  if (options?.actor !== undefined) out.actor = options.actor
  return Object.keys(out).length > 0 ? out : undefined
}

function normalizeMissionRef(ref: ProgramMissionRef): ProgramMissionRef {
  return ref.note !== undefined ? { repo: ref.repo, id: ref.id, note: ref.note } : { repo: ref.repo, id: ref.id }
}

/** Update a program's direction, current focus, and/or Markdown body in place. */
export function updateProgramFocus(
  store: ProjectStore<any>,
  id: string,
  update: {
    readonly direction?: string | null
    readonly currentFocus?: string | null
    readonly body?: string
    readonly note?: string
    readonly actor?: string
  },
) {
  const patch: Partial<ProgramData> = {
    ...(update.direction !== undefined ? { direction: update.direction } : {}),
    ...(update.currentFocus !== undefined ? { currentFocus: update.currentFocus } : {}),
  }
  return store.for(program).update(id, patch, writeOpts(update))
}

/** Add or update a cross-repo mission reference `(repo, id)` on a program without duplicating it. */
export function addProgramMission(
  store: ProjectStore<any>,
  id: string,
  mission: ProgramMissionRef,
  options?: WriteOptions,
) {
  const current = store.read(ProgramData, id)
  const normalized = normalizeMissionRef(mission)
  const existing = current ? current.data.missions : []
  const idx = existing.findIndex((m) => m.repo === normalized.repo && m.id === normalized.id)
  const missions =
    idx >= 0
      ? existing.map((m, i) => (i === idx ? normalized : m))
      : [...existing, normalized]
  return store.for(program).update(id, { missions }, writeOpts(options))
}

/** Pause an active program (`active -> paused`), recording pause rationale and history note. */
export function pauseProgram(
  store: ProjectStore<any>,
  id: string,
  rationale: string,
  options?: WriteOptions,
) {
  return store.transition(id, paused, { rationale }, writeOpts(options, rationale))
}

/** Resume a paused program (`paused -> active`), optionally updating rationale, focus, direction, and body. */
export function resumeProgram(
  store: ProjectStore<any>,
  id: string,
  options?: {
    readonly rationale?: string
    readonly currentFocus?: string | null
    readonly direction?: string | null
    readonly body?: string
    readonly note?: string
    readonly actor?: string
  },
) {
  const patch: Partial<ProgramData> = {
    ...(options?.rationale !== undefined ? { rationale: options.rationale } : {}),
    ...(options?.currentFocus !== undefined ? { currentFocus: options.currentFocus } : {}),
    ...(options?.direction !== undefined ? { direction: options.direction } : {}),
  }
  return store.transition(id, active, patch, writeOpts(options, options?.rationale))
}

/** Conclude an active or paused program (`active|paused -> concluded`) with required outcome and optional rationale. */
export function concludeProgram(
  store: ProjectStore<any>,
  id: string,
  outcome: string,
  options?: {
    readonly rationale?: string
    readonly body?: string
    readonly note?: string
    readonly actor?: string
  },
) {
  const patch: Partial<ProgramData> = {
    outcome,
    ...(options?.rationale !== undefined ? { rationale: options.rationale } : {}),
  }
  return store.transition(
    id,
    concluded,
    patch,
    writeOpts(options, options?.rationale ?? outcome),
  )
}

/** Answer an open program question (`open -> answered`), optionally appending evidence. */
export function answerProgramQuestion(
  store: ProjectStore<any>,
  id: string,
  outcome: string,
  options?: {
    readonly evidence?: readonly string[]
    readonly body?: string
    readonly note?: string
    readonly actor?: string
  },
) {
  const current = store.read(ProgramQuestionData, id)
  const patch: Partial<ProgramQuestionData> = {
    outcome,
    ...(options?.evidence !== undefined
      ? { evidence: [...(current?.data.evidence ?? []), ...options.evidence] }
      : {}),
  }
  return store.transition(id, questionAnswered, patch, writeOpts(options, outcome))
}

/** Retire an open program question (`open -> retired`) with rationale. */
export function retireProgramQuestion(
  store: ProjectStore<any>,
  id: string,
  outcome: string,
  options?: WriteOptions,
) {
  return store.transition(id, questionRetired, { outcome }, writeOpts(options, outcome))
}

/** Reopen an answered program question (`answered -> open`), clearing its outcome while keeping evidence. */
export function reopenProgramQuestion(
  store: ProjectStore<any>,
  id: string,
  options?: WriteOptions,
) {
  return store.transition(id, questionOpen, { outcome: null }, writeOpts(options))
}

/** Start a planned program experiment (`planned -> running`). */
export function startProgramExperiment(
  store: ProjectStore<any>,
  id: string,
  options?: WriteOptions,
) {
  return store.transition(id, experimentRunning, undefined, writeOpts(options))
}

/** Complete a running program experiment (`running -> completed`) with required outcome and evidence. */
export function completeProgramExperiment(
  store: ProjectStore<any>,
  id: string,
  outcome: string,
  evidence: readonly string[] = [],
  options?: WriteOptions,
) {
  const current = store.read(ProgramExperimentData, id)
  const mergedEvidence = [...(current?.data.evidence ?? []), ...evidence]
  return store.transition(
    id,
    experimentCompleted,
    { outcome, evidence: mergedEvidence },
    writeOpts(options, outcome),
  )
}

/** Abandon a planned or running program experiment (`planned|running -> abandoned`) with recorded outcome. */
export function abandonProgramExperiment(
  store: ProjectStore<any>,
  id: string,
  outcome: string,
  options?: WriteOptions,
) {
  return store.transition(id, experimentAbandoned, { outcome }, writeOpts(options, outcome))
}

/** Settle a proposed program decision (`proposed -> decided`) with outcome and backing evidence/experiments. */
export function recordProgramDecision(
  store: ProjectStore<any>,
  id: string,
  outcome: string,
  options?: {
    readonly evidence?: readonly string[]
    readonly experimentIds?: readonly string[]
    readonly body?: string
    readonly note?: string
    readonly actor?: string
  },
) {
  const current = store.read(ProgramDecisionData, id)
  const patch: Partial<ProgramDecisionData> = {
    outcome,
    ...(options?.evidence !== undefined
      ? { evidence: [...(current?.data.evidence ?? []), ...options.evidence] }
      : {}),
    ...(options?.experimentIds !== undefined
      ? {
          experimentIds: [
            ...new Set([...(current?.data.experimentIds ?? []), ...options.experimentIds]),
          ],
        }
      : {}),
  }
  return store.transition(id, decisionDecided, patch, writeOpts(options, outcome))
}

/** Supersede a settled program decision (`decided -> superseded`), preserving its recorded outcome unless overridden. */
export function supersedeProgramDecision(
  store: ProjectStore<any>,
  id: string,
  options?: {
    readonly supersededBy?: string | null
    readonly outcome?: string
    readonly body?: string
    readonly note?: string
    readonly actor?: string
  },
) {
  const patch: Partial<ProgramDecisionData> = {
    ...(options?.outcome !== undefined ? { outcome: options.outcome } : {}),
    ...(options?.supersededBy !== undefined ? { supersededBy: options.supersededBy } : {}),
  }
  const fallbackNote =
    options?.supersededBy !== undefined && options.supersededBy !== null
      ? `Superseded by ${options.supersededBy}`
      : options?.outcome
  return store.transition(
    id,
    decisionSuperseded,
    Object.keys(patch).length > 0 ? patch : undefined,
    writeOpts(options, fallbackNote),
  )
}

export interface ProgramSnapshot {
  readonly program: WorkItem<ProgramData, string>
  readonly questions: readonly WorkItem<ProgramQuestionData, string>[]
  readonly experiments: readonly WorkItem<ProgramExperimentData, string>[]
  readonly decisions: readonly WorkItem<ProgramDecisionData, string>[]
}

/**
 * Store reads refuse a broken parent or identifiable invalid inquiries in this
 * program. A caller-supplied WorkView can only report the valid items it holds.
 */
export function programSnapshot(
  source: ProjectStore<any> | WorkView,
  programId: string,
): ProgramSnapshot | undefined {
  const view = "view" in source
    ? source.view({
        refuseInvalid({ id, raw }) {
          if (id === programId) return true
          if (!isPlainRecord(raw.data) || raw.data.programId !== programId) return false
          const schema = raw.type && source.workflows[raw.type]?.schema
          return schema === ProgramQuestionData || schema === ProgramExperimentData || schema === ProgramDecisionData
        },
      })
    : source
  const prog = view.read(ProgramData, programId)
  if (!prog) return undefined
  return {
    program: prog,
    questions: view.list(ProgramQuestionData).filter((q) => q.data.programId === programId),
    experiments: view.list(ProgramExperimentData).filter((e) => e.data.programId === programId),
    decisions: view.list(ProgramDecisionData).filter((d) => d.data.programId === programId),
  }
}
