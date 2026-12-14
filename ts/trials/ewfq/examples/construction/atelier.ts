// Construction coordination project (Autodesk Build RFI-inspired handoffs).
// Specialists map to disciplines, replies derive their discipline from the roster,
// and managers designate and close official answers per drawing revision.
import { Schema as S } from "effect"
import {
  appendsEntry,
  defineModel,
  defineRule,
  NonBlankString,
  onlyChanges,
  operation,
  type Project,
  type StatePredicate,
} from "../../workflow.ts"

const DesignationFields = {
  drawingRevision: NonBlankString,
  replyId: NonBlankString,
  designatedBy: NonBlankString,
  note: NonBlankString,
}

const ReplyRecord = S.Struct({
  id: NonBlankString,
  drawingRevision: NonBlankString,
  specialist: NonBlankString,
  discipline: NonBlankString,
  body: NonBlankString,
})
const OfficialAnswer = S.Struct({ ...DesignationFields, closedBy: NonBlankString })

export const RfiData = S.Struct({
  title: NonBlankString.annotate({ description: "Short description of the field coordination question." }),
  drawingRevision: NonBlankString.annotate({ description: "Current active drawing revision identifier." }),
  replies: S.Array(ReplyRecord).annotate({
    description: "Discipline specialist replies recorded across drawing revisions.",
  }),
  designation: S.NullOr(S.Struct(DesignationFields)).annotate({
    description: "Currently designated official reply for the active drawing revision.",
  }),
  officialAnswers: S.Array(OfficialAnswer).annotate({
    description: "Preserved official answers from each closed drawing revision.",
  }),
})
type Rfi = typeof RfiData.Type

const ClosedRfiData = S.Struct({
  ...RfiData.fields,
  officialAnswers: S.NonEmptyArray(OfficialAnswer),
})

const ReplyInput = S.Struct({
  body: NonBlankString.annotate({ description: "Technical response from the discipline specialist." }),
  discipline: S.optional(NonBlankString).annotate({
    description: "Optional discipline claim; must match the actor's mapped roster discipline if supplied.",
  }),
})
const DesignateInput = S.Struct({
  replyId: NonBlankString.annotate({ description: "ID of the current-drawing reply chosen as official." }),
  note: NonBlankString.annotate({ description: "Manager note explaining the designated resolution." }),
})
const ReopenInput = S.Struct({
  drawingRevision: NonBlankString.annotate({ description: "Newer drawing revision requiring fresh coordination." }),
  reason: NonBlankString.annotate({ description: "Reason the RFI is reopened for the revised drawing." }),
})

const currentDrawingReplies = (data: Rfi) =>
  data.replies.filter((r) => r.drawingRevision === data.drawingRevision)

/** Build an ordinary RFI project (workflow + operations) from a specialist roster and required disciplines. */
export function requestForInformation<
  const Specialists extends Readonly<Record<string, string>>,
>(options: {
  readonly specialists: Specialists
  readonly requiredReplies?: readonly Specialists[keyof Specialists][]
}) {
  const entries = Object.entries(options.specialists)
  if (entries.length === 0) {
    throw new Error("requestForInformation requires at least one mapped specialist.")
  }
  for (const [actor, discipline] of entries) {
    if (actor.trim().length === 0) throw new Error("Specialist actor identifier cannot be blank.")
    if (discipline.trim().length === 0) {
      throw new Error(`Specialist "${actor}" cannot have a blank discipline.`)
    }
  }

  const roster: Readonly<Record<string, string>> = Object.freeze(Object.fromEntries(entries))
  const mappedDisciplines = new Set(Object.values(roster))
  const required = [...new Set(options.requiredReplies ?? [])]
  for (const discipline of required) {
    if (discipline.trim().length === 0) throw new Error("Required reply discipline cannot be blank.")
    if (!mappedDisciplines.has(discipline)) {
      throw new Error(`Required discipline "${discipline}" has no mapped specialist.`)
    }
  }

  const disciplineOf = (actor: string) => (Object.hasOwn(roster, actor) ? roster[actor] : undefined)

  const hasDisciplineReply = defineRule(
    function hasDisciplineReply(discipline: string): StatePredicate<Rfi, string> {
      return ({ item }) =>
        currentDrawingReplies(item.data).some(
          (r) => disciplineOf(r.specialist) === discipline && r.discipline === discipline,
        )
    },
    ["discipline"],
  )

  const rfiModel = defineModel({
    id: "rfi",
    description: "Construction Request for Information with rostered discipline replies and per-drawing closure.",
    schema: RfiData,
    states: {
      open: { description: "RFI is collecting specialist replies and awaiting an official designation." },
      closed: {
        description: "Official answer is recorded for the current drawing; may reopen for a newer drawing.",
        complete: true,
        schema: ClosedRfiData,
      },
    },
    roles: {
      specialist: {
        description: "Project-rostered discipline specialist authorized to file replies for their discipline.",
        matches: ({ actor }) => disciplineOf(actor) !== undefined,
      },
      manager: { description: "RFI manager who designates official answers, closes, and reopens RFIs." },
    },
  })

  const { open, closed } = rfiModel.states
  const { specialist, manager } = rfiModel.roles

  const rfi = rfiModel.workflow({
    initial: open,
    updates: [
      {
        state: open,
        description: "Rostered specialist appends a reply with discipline derived from the roster.",
        by: specialist,
        check: [
          onlyChanges<Rfi>("replies"),
          appendsEntry<Rfi, "replies">(
            "replies",
            ({ item, actor, added }) =>
              added.drawingRevision === item.data.drawingRevision &&
              added.specialist === actor &&
              added.discipline === disciplineOf(actor),
          ),
        ],
      },
      {
        state: open,
        description: "Manager designates a current-drawing reply once required disciplines have replied.",
        by: manager,
        requires: required.map((discipline) => hasDisciplineReply(discipline)),
        check: [
          onlyChanges<Rfi>("designation"),
          ({ item, next, actor }) =>
            next.data.designation !== null &&
            next.data.designation.drawingRevision === item.data.drawingRevision &&
            next.data.designation.designatedBy === actor &&
            currentDrawingReplies(item.data).some((r) => r.id === next.data.designation!.replyId),
        ],
      },
    ],
    transitions: [
      {
        from: open,
        to: closed,
        description: "Close the RFI and archive its designated official answer.",
        by: manager,
        requires: ({ item }) =>
          item.data.designation !== null &&
          item.data.designation.drawingRevision === item.data.drawingRevision,
        check: [
          onlyChanges<Rfi>("officialAnswers"),
          appendsEntry<Rfi, "officialAnswers">(
            "officialAnswers",
            ({ item, actor, added }) =>
              item.data.designation !== null &&
              added.drawingRevision === item.data.designation.drawingRevision &&
              added.replyId === item.data.designation.replyId &&
              added.designatedBy === item.data.designation.designatedBy &&
              added.note === item.data.designation.note &&
              added.closedBy === actor,
          ),
        ],
      },
      {
        from: closed,
        to: open,
        description: "Reopen a closed RFI for a revised drawing while preserving prior official answers.",
        by: manager,
        check: [
          onlyChanges<Rfi>("drawingRevision", "designation"),
          ({ item, next }) =>
            next.data.drawingRevision !== item.data.drawingRevision && next.data.designation === null,
        ],
      },
    ],
  })

  const reply = operation({
    description: "Record a specialist reply with discipline derived from the project roster.",
    state: open,
    by: specialist,
    input: ReplyInput,
    validate: ({ actor, input }) =>
      input.discipline === undefined || input.discipline === disciplineOf(actor),
    run: ({ item, actor, input }) =>
      item.update({
        replies: [
          ...item.data.replies,
          {
            id: `reply-${item.data.replies.length + 1}`,
            drawingRevision: item.data.drawingRevision,
            specialist: actor,
            discipline: disciplineOf(actor)!,
            body: input.body,
          },
        ],
      }),
  })

  const designate = operation({
    description: "Designate a current-drawing reply as the official answer.",
    state: open,
    by: manager,
    input: DesignateInput,
    run: ({ item, actor, input }) =>
      item.update({
        designation: {
          drawingRevision: item.data.drawingRevision,
          replyId: input.replyId,
          designatedBy: actor,
          note: input.note,
        },
      }),
  })

  const close = operation({
    description: "Close the RFI and archive its designated official answer.",
    state: open,
    by: manager,
    run: ({ item, actor }) =>
      item.transition(
        closed,
        item.data.designation
          ? {
              officialAnswers: [
                ...item.data.officialAnswers,
                { ...item.data.designation, closedBy: actor },
              ],
            }
          : undefined,
      ),
  })

  const reopen = operation({
    description: "Reopen a closed RFI for a revised drawing while preserving prior answers.",
    state: closed,
    by: manager,
    input: ReopenInput,
    validate: ({ item, input }) => input.drawingRevision !== item.data.drawingRevision,
    run: ({ item, input }) => {
      // State-specific refinement: officialAnswers is guaranteed non-empty in `closed`.
      const _archivedCount: number = item.data.officialAnswers.length
      void _archivedCount
      return item.transition(open, { drawingRevision: input.drawingRevision, designation: null })
    },
  })

  return {
    workflows: { rfi },
    operations: { reply, designate, close, reopen },
  } satisfies Project
}

export const specialists = {
  "specialist:mep": "mep",
  "specialist:structural": "structural",
} as const

export default requestForInformation({
  specialists,
  requiredReplies: ["structural"],
})
