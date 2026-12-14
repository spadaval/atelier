// Construction coordination project (Autodesk Build RFI-inspired handoffs).
// Specialists map to disciplines, replies derive their discipline from the roster,
// and managers designate and close official answers per drawing revision.
import { Schema as S } from "effect"
import { defineWorkflow, NonBlankString, type Project, role, type StateRule } from "../../workflow.ts"

const DesignationFields = {
  drawingRevision: NonBlankString,
  replyId: NonBlankString,
  designatedBy: NonBlankString,
  note: NonBlankString,
}

export const RfiData = S.Struct({
  title: NonBlankString,
  drawingRevision: NonBlankString,
  replies: S.Array(
    S.Struct({
      id: NonBlankString,
      drawingRevision: NonBlankString,
      specialist: NonBlankString,
      discipline: NonBlankString,
      body: NonBlankString,
    }),
  ),
  designation: S.NullOr(S.Struct(DesignationFields)),
  officialAnswers: S.Array(S.Struct({ ...DesignationFields, closedBy: NonBlankString })),
})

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
  const currentDrawingReplies = (data: typeof RfiData.Type) =>
    data.replies.filter((r) => r.drawingRevision === data.drawingRevision)

  return defineWorkflow({
    schema: RfiData,
    statuses: ["open", "closed"],
    initial: "open",
    transitions: {
      reply: {
        description: "Mapped specialist records a reply (discipline derived from roster) without leaving open.",
        from: ["open"],
        by: ({ actor }) => {
          if (!disciplineOf(actor)) {
            return `Actor "${actor}" is not mapped to any specialist discipline in this project.`
          }
        },
        input: S.Struct({
          body: NonBlankString,
          discipline: S.optional(NonBlankString),
        }),
        validate: [
          ({ actor, input }) => {
            if (input.discipline === undefined) return undefined
            const mapped = disciplineOf(actor)
            if (!mapped) {
              return `Actor "${actor}" is not mapped to any specialist discipline in this project.`
            }
            if (input.discipline !== mapped) {
              return `Actor "${actor}" is mapped to discipline "${mapped}", not "${input.discipline}".`
            }
          },
        ],
        apply: ({ item, actor, input }) => {
          const discipline = disciplineOf(actor)
          if (!discipline) {
            throw new Error(`Actor "${actor}" is not mapped to any specialist discipline in this project.`)
          }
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
      designate: {
        description: "Manager designates an official reply for the current drawing revision.",
        from: ["open"],
        by: role("manager"),
        input: S.Struct({
          replyId: NonBlankString,
          note: NonBlankString,
        }),
        requires: required.map(
          (discipline): StateRule<typeof RfiData.Type> =>
            ({ item }) => {
              const replied = currentDrawingReplies(item.data).some(
                (r) => disciplineOf(r.specialist) === discipline && r.discipline === discipline,
              )
              if (!replied) {
                return `Drawing "${item.data.drawingRevision}" has no reply from a mapped "${discipline}" specialist yet.`
              }
            },
        ),
        validate: [
          ({ item, input }) => {
            const replies = currentDrawingReplies(item.data)
            if (!replies.some((r) => r.id === input.replyId)) {
              const available = replies.map((r) => r.id).join(", ")
              return `Reply "${input.replyId}" does not belong to current drawing "${item.data.drawingRevision}" (available: ${available || "none"}).`
            }
          },
        ],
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
      close: {
        description: "Manager closes the RFI once a current official reply is designated.",
        from: ["open"],
        to: "closed",
        by: role("manager"),
        requires: [
          ({ item }) => {
            const { designation, drawingRevision } = item.data
            if (!designation) {
              return `No official reply has been designated for drawing "${drawingRevision}".`
            }
            if (designation.drawingRevision !== drawingRevision) {
              return `Designated reply "${designation.replyId}" is for earlier drawing "${designation.drawingRevision}", not current drawing "${drawingRevision}".`
            }
          },
        ],
        apply: ({ item, actor }) => {
          if (!item.data.designation) {
            throw new Error(`Cannot close RFI "${item.id}" without a designated reply.`)
          }
          return {
            ...item.data,
            officialAnswers: [
              ...item.data.officialAnswers,
              { ...item.data.designation, closedBy: actor },
            ],
          }
        },
      },
      reopen: {
        description: "Manager reopens a closed RFI for a revised drawing, keeping historical answers.",
        from: ["closed"],
        to: "open",
        by: role("manager"),
        input: S.Struct({
          drawingRevision: NonBlankString,
          reason: NonBlankString,
        }),
        validate: [
          ({ item, input }) => {
            if (input.drawingRevision === item.data.drawingRevision) {
              return `Reopen requires a revised drawing newer than "${item.data.drawingRevision}".`
            }
          },
        ],
        apply: ({ item, input }) => ({
          ...item.data,
          drawingRevision: input.drawingRevision,
          designation: null,
        }),
      },
    },
  })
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
