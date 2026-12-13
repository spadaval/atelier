// Construction coordination helpers (Autodesk Build RFI-inspired handoffs).
// Base `rfi` workflow has no structural-discipline switch; projects compose that
// requirement outside the base workflow via plain object/array spread.
import { Schema as S } from "effect"
import {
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
  discipline: NonBlankString,
  body: NonBlankString,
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

/**
 * Project-level actor-to-discipline mapping.
 * Models actor roles in a fixture and makes no claim to authenticate people.
 */
export type SpecialistDisciplines = Readonly<Record<string, string>>

export function disciplineForActor(
  disciplines: SpecialistDisciplines,
  actor: string,
): string | undefined {
  return Object.hasOwn(disciplines, actor) ? disciplines[actor] : undefined
}

/**
 * Policy rule composed OUTSIDE the base `rfi` workflow in `construction/atelier.ts`:
 * binds a replying specialist's claimed discipline to the project's actor mapping.
 */
export function actorMatchesDiscipline(
  disciplines: SpecialistDisciplines,
): InputRule<RfiData, RfiStatus, ReplyInput> {
  return ({ actor, input }) => {
    const mapped = disciplineForActor(disciplines, actor)
    if (!mapped) {
      return `Actor "${actor}" is not mapped to any specialist discipline in this project.`
    }
    if (mapped !== input.discipline) {
      return `Actor "${actor}" is mapped to discipline "${mapped}", not "${input.discipline}".`
    }
  }
}

/**
 * Policy rule composed OUTSIDE the base `rfi` workflow in `construction/atelier.ts`:
 * requires at least one reply for the current drawing from an actor mapped to `discipline`
 * in the project's actor mapping.
 */
export function hasDisciplineReply(
  discipline: string,
  disciplines: SpecialistDisciplines,
): StateRule<RfiData, RfiStatus> {
  return ({ item }) => {
    const matched = repliesForCurrentDrawing(item.data).some(
      (r) => disciplineForActor(disciplines, r.specialist) === discipline && r.discipline === discipline,
    )
    if (!matched) {
      return `Drawing "${item.data.drawingRevision}" has no reply from a mapped "${discipline}" specialist yet.`
    }
  }
}

/**
 * Policy rule composed OUTSIDE the base `rfi` workflow in `construction/atelier.ts`:
 * requires at least one structural specialist reply for the current drawing before designating.
 */
export function hasStructuralReply(
  disciplines: SpecialistDisciplines,
): StateRule<RfiData, RfiStatus> {
  return hasDisciplineReply("structural", disciplines)
}

export function appendReply({
  item,
  actor,
  input,
}: ApplyContext<RfiData, RfiStatus, ReplyInput>): RfiData {
  const nextId = `reply-${item.data.replies.length + 1}`
  return {
    ...item.data,
    replies: [
      ...item.data.replies,
      {
        id: nextId,
        drawingRevision: item.data.drawingRevision,
        specialist: actor,
        discipline: input.discipline,
        body: input.body,
      },
    ],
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
    // Prior drawing's official answer remains in `officialAnswers`, but is no longer current.
    designatedReplyId: null,
    designatedForRevision: null,
    designatedBy: null,
    designationNote: null,
  }
}

export const rfi = {
  schema: RfiData,
  statuses: RFI_STATUSES,
  initial: "open" as const,
  transitions: {
    reply: {
      description: "Specialist appends a technical reply without moving the RFI out of open.",
      from: ["open"] as const,
      by: role("specialist"),
      input: ReplyInput,
      requires: [],
      validate: [],
      apply: appendReply,
    },
    designate: {
      description: "Manager designates an official reply for the current drawing revision.",
      from: ["open"] as const,
      by: role("manager"),
      input: DesignateInput,
      requires: [],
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
      requires: [],
      validate: [newDrawingDiffers],
      apply: reopenForDrawing,
    },
  },
} satisfies Workflow<RfiData, RfiStatus>
