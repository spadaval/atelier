// Construction coordination helpers (Autodesk Build RFI-inspired handoffs).
import { Schema as S } from "effect"
import {
  type ActorRule,
  type ApplyContext,
  type InputRule,
  NonBlankString,
  type ReadContext,
  role,
  type StateRule,
  type Workflow,
} from "../../workflow.ts"

export const RfiReply = S.Struct({
  id: NonBlankString,
  drawingRevision: NonBlankString,
  specialist: NonBlankString,
  discipline: NonBlankString,
  body: NonBlankString,
})
export type RfiReply = typeof RfiReply.Type

export const OfficialAnswer = S.Struct({
  drawingRevision: NonBlankString,
  replyId: NonBlankString,
  designatedBy: NonBlankString,
  note: NonBlankString,
  closedBy: NonBlankString,
})
export type OfficialAnswer = typeof OfficialAnswer.Type

export const RfiData = S.Struct({
  title: NonBlankString,
  drawingRevision: NonBlankString,
  replies: S.Array(RfiReply),
  designatedReplyId: S.NullOr(NonBlankString),
  designatedForRevision: S.NullOr(NonBlankString),
  designatedBy: S.NullOr(NonBlankString),
  designationNote: S.NullOr(NonBlankString),
  officialAnswers: S.Array(OfficialAnswer),
})
export type RfiData = typeof RfiData.Type

export const RFI_STATUSES = ["open", "closed"] as const
export type RfiStatus = (typeof RFI_STATUSES)[number]

export const ReplyInput = S.Struct({
  body: NonBlankString,
  discipline: S.optional(NonBlankString),
})
export type ReplyInput = typeof ReplyInput.Type

export const DesignateInput = S.Struct({
  replyId: NonBlankString,
  note: NonBlankString,
})
export type DesignateInput = typeof DesignateInput.Type

export const ReopenInput = S.Struct({
  drawingRevision: NonBlankString,
  reason: NonBlankString,
})
export type ReopenInput = typeof ReopenInput.Type

/**
 * Project-level actor-to-discipline mapping.
 * Models fixture actor roles without claiming to authenticate people.
 */
export type SpecialistDisciplines = Readonly<Record<string, string>>

export interface RequestForInformationOptions<
  Specialists extends SpecialistDisciplines,
> {
  readonly specialists: Specialists
  readonly requiredReplies?: readonly Specialists[keyof Specialists][]
}

export function disciplineForActor(
  specialists: SpecialistDisciplines,
  actor: string,
): string | undefined {
  return Object.hasOwn(specialists, actor) ? specialists[actor] : undefined
}

export function repliesForCurrentDrawing(data: RfiData): readonly RfiReply[] {
  return data.replies.filter((r) => r.drawingRevision === data.drawingRevision)
}

export function replyMatchesCurrentDrawing({
  item,
  input,
}: ApplyContext<RfiData, RfiStatus, DesignateInput>) {
  const match = repliesForCurrentDrawing(item.data).find((r) => r.id === input.replyId)
  if (!match) {
    const available = repliesForCurrentDrawing(item.data)
      .map((r) => r.id)
      .join(", ")
    return `Reply "${input.replyId}" does not belong to current drawing "${item.data.drawingRevision}" (available: ${available || "none"}).`
  }
}

export function hasCurrentDesignation({ item }: ReadContext<RfiData, RfiStatus>) {
  const rev = item.data.drawingRevision
  if (!item.data.designatedReplyId) {
    return `No official reply has been designated for drawing "${rev}".`
  }
  if (item.data.designatedForRevision !== rev) {
    return `Designated reply "${item.data.designatedReplyId}" is for earlier drawing "${item.data.designatedForRevision}", not current drawing "${rev}".`
  }
}

export function newDrawingDiffers({
  item,
  input,
}: ApplyContext<RfiData, RfiStatus, ReopenInput>) {
  if (input.drawingRevision === item.data.drawingRevision) {
    return `Reopen requires a revised drawing newer than "${item.data.drawingRevision}".`
  }
}

export function selectReply({
  item,
  actor,
  input,
}: ApplyContext<RfiData, RfiStatus, DesignateInput>): RfiData {
  return {
    ...item.data,
    designatedReplyId: input.replyId,
    designatedForRevision: item.data.drawingRevision,
    designatedBy: actor,
    designationNote: input.note,
  }
}

export function recordOfficialAnswer({ item, actor }: ApplyContext<RfiData, RfiStatus, undefined>): RfiData {
  if (!item.data.designatedReplyId || !item.data.designatedBy || !item.data.designationNote) {
    throw new Error(`Cannot close RFI "${item.id}" without a designated reply.`)
  }
  return {
    ...item.data,
    officialAnswers: [
      ...item.data.officialAnswers,
      {
        drawingRevision: item.data.drawingRevision,
        replyId: item.data.designatedReplyId,
        designatedBy: item.data.designatedBy,
        note: item.data.designationNote,
        closedBy: actor,
      },
    ],
  }
}

export function reopenForDrawing({
  item,
  input,
}: ApplyContext<RfiData, RfiStatus, ReopenInput>): RfiData {
  return {
    ...item.data,
    drawingRevision: input.drawingRevision,
    designatedReplyId: null,
    designatedForRevision: null,
    designatedBy: null,
    designationNote: null,
  }
}

function mappedSpecialist(specialists: SpecialistDisciplines): ActorRule<RfiData, RfiStatus> {
  return ({ actor }) => {
    if (!disciplineForActor(specialists, actor)) {
      return `Actor "${actor}" is not mapped to any specialist discipline in this project.`
    }
  }
}

function rejectMismatchedDiscipline(
  specialists: SpecialistDisciplines,
): InputRule<RfiData, RfiStatus, ReplyInput> {
  return ({ actor, input }) => {
    if (input.discipline === undefined) return undefined
    const mapped = disciplineForActor(specialists, actor)
    if (!mapped) {
      return `Actor "${actor}" is not mapped to any specialist discipline in this project.`
    }
    if (input.discipline !== mapped) {
      return `Actor "${actor}" is mapped to discipline "${mapped}", not "${input.discipline}".`
    }
  }
}

function appendReplyFor(specialists: SpecialistDisciplines) {
  return ({ item, actor, input }: ApplyContext<RfiData, RfiStatus, ReplyInput>): RfiData => {
    const discipline = disciplineForActor(specialists, actor)
    if (!discipline) {
      throw new Error(`Actor "${actor}" is not mapped to any specialist discipline in this project.`)
    }
    const nextId = `reply-${item.data.replies.length + 1}`
    return {
      ...item.data,
      replies: [
        ...item.data.replies,
        {
          id: nextId,
          drawingRevision: item.data.drawingRevision,
          specialist: actor,
          discipline,
          body: input.body,
        },
      ],
    }
  }
}

function hasRequiredDisciplines(
  requiredReplies: readonly string[],
  specialists: SpecialistDisciplines,
): StateRule<RfiData, RfiStatus> {
  return ({ item }) => {
    const currentReplies = repliesForCurrentDrawing(item.data)
    const reasons: string[] = []
    for (const discipline of requiredReplies) {
      const matched = currentReplies.some(
        (r) => disciplineForActor(specialists, r.specialist) === discipline && r.discipline === discipline,
      )
      if (!matched) {
        reasons.push(
          `Drawing "${item.data.drawingRevision}" has no reply from a mapped "${discipline}" specialist yet.`,
        )
      }
    }
    return reasons
  }
}

/** Build an ordinary RFI Workflow directly from the project's specialist roster and required disciplines. */
export function requestForInformation<
  const Specialists extends SpecialistDisciplines,
>(options: RequestForInformationOptions<Specialists>) {
  const entries = Object.entries(options.specialists)
  if (entries.length === 0) {
    throw new Error("requestForInformation requires at least one mapped specialist.")
  }

  const specialistMap: Record<string, string> = {}
  const mappedDisciplines = new Set<string>()
  for (const [actor, discipline] of entries) {
    if (actor.trim().length === 0) {
      throw new Error("Specialist actor identifier cannot be blank.")
    }
    if (discipline.trim().length === 0) {
      throw new Error(`Specialist "${actor}" cannot have a blank discipline.`)
    }
    specialistMap[actor] = discipline
    mappedDisciplines.add(discipline)
  }

  const required: string[] = []
  for (const discipline of options.requiredReplies ?? []) {
    if (discipline.trim().length === 0) {
      throw new Error("Required reply discipline cannot be blank.")
    }
    if (!mappedDisciplines.has(discipline)) {
      throw new Error(`Required discipline "${discipline}" has no mapped specialist.`)
    }
    if (!required.includes(discipline)) {
      required.push(discipline)
    }
  }

  return {
    schema: RfiData,
    statuses: RFI_STATUSES,
    initial: "open" as const,
    transitions: {
      reply: {
        description: "Mapped specialist records a reply (discipline derived from roster) without leaving open.",
        from: ["open"] as const,
        by: mappedSpecialist(specialistMap),
        input: ReplyInput,
        validate: [rejectMismatchedDiscipline(specialistMap)],
        apply: appendReplyFor(specialistMap),
      },
      designate: {
        description: "Manager designates an official reply for the current drawing revision.",
        from: ["open"] as const,
        by: role("manager"),
        input: DesignateInput,
        ...(required.length > 0 ? { requires: [hasRequiredDisciplines(required, specialistMap)] } : {}),
        validate: [replyMatchesCurrentDrawing],
        apply: selectReply,
      },
      close: {
        description: "Manager closes the RFI once a current official reply is designated.",
        from: ["open"] as const,
        to: "closed" as const,
        by: role("manager"),
        requires: [hasCurrentDesignation],
        apply: recordOfficialAnswer,
      },
      reopen: {
        description: "Manager reopens a closed RFI for a revised drawing, keeping historical answers.",
        from: ["closed"] as const,
        to: "open" as const,
        by: role("manager"),
        input: ReopenInput,
        validate: [newDrawingDiffers],
        apply: reopenForDrawing,
      },
    },
  } satisfies Workflow<RfiData, RfiStatus>
}
