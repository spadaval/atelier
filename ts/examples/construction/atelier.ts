// Construction coordination project (Autodesk Build RFI-inspired handoffs).
// Demonstrates a reusable plain TypeScript constructor (`requestForInformation`) parameterized
// by a specialist roster and required disciplines, with reopen preserving prior official answers.
import { defineProject } from "atelier"
import {
  defineModel,
  defineRule,
  NonBlankString,
  Schema as S,
  type ProjectStore,
  type StatePredicate,
} from "@atelier/workflows"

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
export type Rfi = typeof RfiData.Type

const ClosedRfiData = S.Struct({
  ...RfiData.fields,
  officialAnswers: S.NonEmptyArray(OfficialAnswer),
})

export const currentDrawingReplies = (data: Rfi) =>
  data.replies.filter((r) => r.drawingRevision === data.drawingRevision)

export function newRfi(title: string, drawingRevision = "rev-A"): Rfi {
  return { title, drawingRevision, replies: [], designation: null, officialAnswers: [] }
}

/** Build an ordinary RFI workflow and plain helper functions for a project roster. */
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

  const roster: Readonly<Record<string, string>> = Object.freeze(Object.fromEntries(entries))
  const mappedDisciplines = new Set(Object.values(roster))
  const required = [...new Set(options.requiredReplies ?? [])]
  for (const discipline of required) {
    if (!mappedDisciplines.has(discipline)) {
      throw new Error(`Required discipline "${discipline}" has no mapped specialist.`)
    }
  }

  const disciplineOf = (actor: string): string | undefined =>
    Object.hasOwn(roster, actor) ? roster[actor] : undefined

  const repliesMatchRoster: StatePredicate<Rfi, string> = ({ item }) =>
    item.data.replies.every((r) => disciplineOf(r.specialist) === r.discipline)

  const hasCurrentDesignation: StatePredicate<Rfi, string> = ({ item }) =>
    item.data.designation !== null &&
    item.data.designation.drawingRevision === item.data.drawingRevision &&
    currentDrawingReplies(item.data).some((r) => r.id === item.data.designation?.replyId)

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
      open: {
        description: "RFI is collecting specialist replies and awaiting an official designation.",
        invariants: repliesMatchRoster,
      },
      closed: {
        description: "Official answer is recorded for the current drawing; may reopen for a newer drawing.",
        complete: true,
        schema: ClosedRfiData,
        invariants: [
          repliesMatchRoster,
          ({ item }) =>
            item.data.officialAnswers.some((a) => a.drawingRevision === item.data.drawingRevision),
        ],
      },
    },
    roles: {
      specialist: {
        description: "Project-rostered discipline specialist authorized to file replies for their discipline.",
        matches: ({ actor }) => disciplineOf(actor) !== undefined,
      },
      manager: {
        description: "RFI manager who designates official answers, closes, and reopens RFIs.",
      },
    },
  })

  const { open, closed } = rfiModel.states
  const { manager } = rfiModel.roles

  const rfi = rfiModel.workflow({
    initial: open,
    transitions: [
      {
        from: open,
        to: closed,
        description: "Close the RFI once required disciplines have replied and an answer is designated.",
        by: manager,
        requires: [hasCurrentDesignation, ...required.map((d) => hasDisciplineReply(d))],
      },
      {
        from: closed,
        to: open,
        description: "Reopen a closed RFI for a revised drawing while preserving prior official answers.",
        by: manager,
      },
    ],
  })

  function reply(store: ProjectStore<any>, id: string, body: string, claimedDiscipline?: string) {
    const current = store.read(rfi, id)
    if (!current) throw new Error(`RFI "${id}" does not exist.`)
    if (current.status !== "open") throw new Error(`RFI "${id}" must be open to record replies.`)
    const mapped = disciplineOf(store.actor)
    if (!mapped) throw new Error(`Actor "${store.actor}" is not in the project specialist roster.`)
    const discipline = claimedDiscipline ?? mapped
    return store.update(id, {
      replies: [
        ...current.data.replies,
        {
          id: `reply-${current.data.replies.length + 1}`,
          drawingRevision: current.data.drawingRevision,
          specialist: store.actor,
          discipline,
          body,
        },
      ],
    })
  }

  function designate(store: ProjectStore<any>, id: string, replyId: string, note: string) {
    const current = store.read(rfi, id)
    if (!current) throw new Error(`RFI "${id}" does not exist.`)
    if (current.status !== "open") throw new Error(`RFI "${id}" must be open to designate a reply.`)
    if (store.actor !== "manager" && !store.actor.startsWith("manager:")) {
      throw new Error(`Actor "${store.actor}" does not hold the manager role.`)
    }
    if (!currentDrawingReplies(current.data).some((r) => r.id === replyId)) {
      throw new Error(`Reply "${replyId}" does not belong to drawing "${current.data.drawingRevision}".`)
    }
    return store.update(id, {
      designation: {
        drawingRevision: current.data.drawingRevision,
        replyId,
        designatedBy: store.actor,
        note,
      },
    })
  }

  function closeRfi(store: ProjectStore<any>, id: string) {
    const current = store.read(rfi, id)
    if (!current) throw new Error(`RFI "${id}" does not exist.`)
    const patch = current.data.designation
      ? {
          officialAnswers: [
            ...current.data.officialAnswers,
            { ...current.data.designation, closedBy: store.actor },
          ],
        }
      : undefined
    return store.transition(id, closed, patch)
  }

  function reopenRfi(store: ProjectStore<any>, id: string, nextDrawingRevision: string) {
    const current = store.read(rfi, id)
    if (!current) throw new Error(`RFI "${id}" does not exist.`)
    if (nextDrawingRevision === current.data.drawingRevision) {
      throw new Error(`New drawing revision "${nextDrawingRevision}" must differ from current revision.`)
    }
    return store.transition(id, open, { drawingRevision: nextDrawingRevision, designation: null })
  }

  return {
    workflows: { rfi },
    rfi,
    disciplineOf,
    hasDisciplineReply,
    reply,
    designate,
    closeRfi,
    reopenRfi,
  }
}

export const specialists = {
  "specialist:mep": "mep",
  "specialist:structural": "structural",
} as const

const site = requestForInformation({
  specialists,
  requiredReplies: ["structural"],
})

export default defineProject({ slug: "construction", base: "master", workflows: site.workflows })
export const { rfi, disciplineOf, hasDisciplineReply, reply, designate, closeRfi, reopenRfi } = site
