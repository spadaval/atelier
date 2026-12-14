// Construction coordination project (Autodesk Build RFI-inspired handoffs).
// Specialists map to disciplines, replies derive their discipline from the roster,
// and managers designate and close official answers per drawing revision.
import { Schema as S } from "effect"
import {
  defineModel,
  defineRule,
  NonBlankString,
  type Project,
  type StatePredicate,
} from "../../workflow.ts"

const DesignationFields = {
  drawingRevision: NonBlankString,
  replyId: NonBlankString,
  designatedBy: NonBlankString,
  note: NonBlankString,
}

export const RfiData = S.Struct({
  title: NonBlankString.annotate({ description: "Short description of the field coordination question." }),
  drawingRevision: NonBlankString.annotate({ description: "Current active drawing revision identifier." }),
  replies: S.Array(
    S.Struct({
      id: NonBlankString,
      drawingRevision: NonBlankString,
      specialist: NonBlankString,
      discipline: NonBlankString,
      body: NonBlankString,
    }),
  ).annotate({ description: "Discipline specialist replies recorded across drawing revisions." }),
  designation: S.NullOr(S.Struct(DesignationFields)).annotate({
    description: "Currently designated official reply for the active drawing revision.",
  }),
  officialAnswers: S.Array(S.Struct({ ...DesignationFields, closedBy: NonBlankString })).annotate({
    description: "Preserved official answers from each closed drawing revision.",
  }),
})

type Rfi = typeof RfiData.Type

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

/** Build an ordinary RFI Workflow directly from a specialist roster and required disciplines. */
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
    (discipline: string): StatePredicate<Rfi, "open" | "closed"> =>
      ({ item }) =>
        currentDrawingReplies(item.data).some(
          (r) => disciplineOf(r.specialist) === discipline && r.discipline === discipline,
        ),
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
      },
    },
    roles: {
      specialist: {
        description: "Project-rostered discipline specialist authorized to file replies for their discipline.",
        matches: ({ actor }) => disciplineOf(actor) !== undefined,
      },
      manager: { description: "RFI manager who designates official answers, closes, and reopens RFIs." },
    },
    actions: {
      reply: {
        description: "Record a specialist reply with discipline derived from the project roster.",
        input: ReplyInput,
      },
      designate: {
        description: "Designate a current-drawing reply as the official answer.",
        input: DesignateInput,
      },
      close: {
        description: "Close the RFI and archive its designated official answer.",
      },
      reopen: {
        description: "Reopen a closed RFI for a revised drawing while preserving prior answers.",
        input: ReopenInput,
      },
    },
  })

  const { open, closed } = rfiModel.states
  const { specialist, manager } = rfiModel.roles
  const { reply, designate, close, reopen } = rfiModel.actions

  const wf = rfiModel.workflow({
    initial: open,
    transitions: [
      {
        from: open,
        on: reply,
        to: open,
        by: specialist,
        validate: ({ actor, input }) =>
          input.discipline === undefined || input.discipline === disciplineOf(actor),
        apply: ({ item, actor, input }) => {
          const discipline = disciplineOf(actor)!
          return {
            ...item.data,
            replies: [
              ...item.data.replies,
              {
                id: `reply-${item.data.replies.length + 1}`,
                drawingRevision: item.data.drawingRevision,
                specialist: actor,
                discipline,
                body: input.body,
              },
            ],
          }
        },
      },
      {
        from: open,
        on: designate,
        to: open,
        by: manager,
        requires: required.map((discipline) => hasDisciplineReply(discipline)),
        validate: ({ item, input }) =>
          currentDrawingReplies(item.data).some((r) => r.id === input.replyId),
        apply: ({ item, actor, input }) => ({
          ...item.data,
          designation: {
            drawingRevision: item.data.drawingRevision,
            replyId: input.replyId,
            designatedBy: actor,
            note: input.note,
          },
        }),
      },
      {
        from: open,
        on: close,
        to: closed,
        by: manager,
        requires: ({ item }) =>
          item.data.designation !== null &&
          item.data.designation.drawingRevision === item.data.drawingRevision,
        apply: ({ item, actor }) => ({
          ...item.data,
          officialAnswers: [
            ...item.data.officialAnswers,
            { ...item.data.designation!, closedBy: actor },
          ],
        }),
      },
      {
        from: closed,
        on: reopen,
        to: open,
        by: manager,
        validate: ({ item, input }) => input.drawingRevision !== item.data.drawingRevision,
        apply: ({ item, input }) => ({
          ...item.data,
          drawingRevision: input.drawingRevision,
          designation: null,
        }),
      },
    ],
  })
  return wf
}

export const specialists = {
  "specialist:mep": "mep",
  "specialist:structural": "structural",
} as const

export default {
  rfi: requestForInformation({
    specialists,
    requiredReplies: ["structural"],
  }),
} satisfies Project
