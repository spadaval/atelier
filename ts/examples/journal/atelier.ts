// Journal publishing project: PLOS One-inspired editorial peer review.
// Referees file advisory reports in-state without changing state; the editor can accept
// from either the `editor` desk or `review`, or consult referees again on the same revision.
import { defineProject } from "atelier"
import {
  defineModel,
  defineRule,
  NonBlankString,
  Schema as S,
  type ProjectStore,
  type StatePredicate,
} from "@atelier/workflows"

const Recommendation = S.Literals(["favorable", "revise", "reject"])
const DecisionOutcome = S.Literals(["revise", "consult", "accept"])

const ReportRecord = S.Struct({
  revision: NonBlankString,
  referee: NonBlankString,
  recommendation: Recommendation,
  summary: NonBlankString,
})
const ResponseLetter = S.Struct({
  fromRevision: NonBlankString,
  toRevision: NonBlankString,
  author: NonBlankString,
  letter: NonBlankString,
})
const DecisionRecord = S.Struct({
  revision: NonBlankString,
  editor: NonBlankString,
  outcome: DecisionOutcome,
  letter: NonBlankString,
})

export const ManuscriptData = S.Struct({
  title: NonBlankString.annotate({ description: "Manuscript title." }),
  revision: NonBlankString.annotate({ description: "Current active manuscript revision identifier." }),
  reports: S.Array(ReportRecord).annotate({ description: "Referee reports filed across all revisions." }),
  responseLetters: S.Array(ResponseLetter).annotate({
    description: "Author response letters submitted with revised manuscripts.",
  }),
  decisions: S.Array(DecisionRecord).annotate({
    description: "Editorial decisions recorded for this manuscript.",
  }),
})
export type Manuscript = typeof ManuscriptData.Type

const EditorManuscriptData = S.Struct({
  ...ManuscriptData.fields,
  responseLetters: S.NonEmptyArray(ResponseLetter),
})

export const currentReports = (data: Manuscript) =>
  data.reports.filter((r) => r.revision === data.revision)

export const atLeastReports = defineRule(
  function atLeastReports(minReports: number): StatePredicate<Manuscript, string> {
    if (!Number.isInteger(minReports) || minReports < 1) {
      throw new RangeError(`atLeastReports requires a positive integer, got ${minReports}.`)
    }
    return ({ item }) => currentReports(item.data).length >= minReports
  },
  ["minReports"],
)

const manuscriptModel = defineModel({
  id: "manuscript",
  description: "PLOS One-inspired editorial peer review where referees advise and editors decide.",
  schema: ManuscriptData,
  states: {
    draft: {
      description: "Author is preparing the initial manuscript before submission.",
      invariants: ({ item }) => item.data.reports.length === 0,
    },
    review: {
      description: "Manuscript is out with referees collecting advisory reports on the current revision.",
    },
    revision: {
      description: "Author is revising the manuscript after an editorial revision request.",
    },
    editor: {
      description: "Revised manuscript is at the editor desk awaiting consultation or acceptance.",
      schema: EditorManuscriptData,
    },
    accepted: {
      description: "Manuscript is accepted for publication.",
      complete: true,
      invariants: ({ item }) => item.data.decisions.some((d) => d.outcome === "accept"),
    },
  },
  roles: {
    author: { description: "Manuscript author who submits drafts and returns revisions." },
    referee: { description: "Peer reviewer who files advisory reports without making editorial decisions." },
    editor: { description: "Handling editor who requests revisions, consults referees, or accepts." },
  },
})

const { draft, review, revision, editor, accepted } = manuscriptModel.states
const { author, editor: editorRole } = manuscriptModel.roles

export const manuscript = manuscriptModel.workflow({
  initial: draft,
  transitions: [
    {
      from: draft,
      to: review,
      description: "Submit a draft manuscript for peer review.",
      by: author,
    },
    {
      from: review,
      to: revision,
      description: "Request an author revision once sufficient referee reports exist.",
      by: editorRole,
      requires: atLeastReports(1),
    },
    {
      from: revision,
      to: editor,
      description: "Return a new manuscript revision accompanied by a response letter.",
      by: author,
    },
    {
      from: editor,
      to: review,
      description: "Send the current revision back to referees for additional peer review.",
      by: editorRole,
    },
    {
      from: editor,
      to: accepted,
      description: "Accept directly from the editor desk after an author response.",
      by: editorRole,
      requires: ({ item }) => item.data.responseLetters.length >= 1,
    },
    {
      from: review,
      to: accepted,
      description: "Accept directly from peer review once sufficient reports exist.",
      by: editorRole,
      requires: atLeastReports(1),
    },
  ],
})

export default defineProject({ slug: "journal", base: "master", workflows: { manuscript } })

function withDecision(
  data: Manuscript,
  editorActor: string,
  outcome: typeof DecisionOutcome.Type,
  letter: string,
) {
  return {
    decisions: [...data.decisions, { revision: data.revision, editor: editorActor, outcome, letter }],
  }
}

export function newManuscript(title: string, revisionId = "r1"): Manuscript {
  return { title, revision: revisionId, reports: [], responseLetters: [], decisions: [] }
}

export function submitManuscript(store: ProjectStore<any>, id: string) {
  return store.transition(id, review)
}

export function fileReport(
  store: ProjectStore<any>,
  id: string,
  recommendation: typeof Recommendation.Type,
  summary: string,
) {
  const current = store.read(manuscript, id)
  if (!current) throw new Error(`Manuscript "${id}" does not exist.`)
  if (current.status !== "review") {
    throw new Error(`Manuscript "${id}" must be in review to file a referee report (currently ${current.status}).`)
  }
  if (store.actor !== "referee" && !store.actor.startsWith("referee:")) {
    throw new Error(`Actor "${store.actor}" does not hold the referee role.`)
  }
  return store.update(id, {
    reports: [
      ...current.data.reports,
      { revision: current.data.revision, referee: store.actor, recommendation, summary },
    ],
  })
}

export function requestRevision(store: ProjectStore<any>, id: string, letter: string) {
  const current = store.read(manuscript, id)
  if (!current) throw new Error(`Manuscript "${id}" does not exist.`)
  return store.transition(id, revision, withDecision(current.data, store.actor, "revise", letter))
}

export function returnRevision(
  store: ProjectStore<any>,
  id: string,
  nextRevision: string,
  letter: string,
) {
  const current = store.read(manuscript, id)
  if (!current) throw new Error(`Manuscript "${id}" does not exist.`)
  if (nextRevision === current.data.revision) {
    throw new Error(`Returned revision "${nextRevision}" must differ from current revision.`)
  }
  return store.transition(id, editor, {
    revision: nextRevision,
    responseLetters: [
      ...current.data.responseLetters,
      {
        fromRevision: current.data.revision,
        toRevision: nextRevision,
        author: store.actor,
        letter,
      },
    ],
  })
}

export function consultReferees(store: ProjectStore<any>, id: string, letter: string) {
  const current = store.read(manuscript, id)
  if (!current) throw new Error(`Manuscript "${id}" does not exist.`)
  return store.transition(id, review, withDecision(current.data, store.actor, "consult", letter))
}

export function acceptManuscript(store: ProjectStore<any>, id: string, letter: string) {
  const current = store.read(manuscript, id)
  if (!current) throw new Error(`Manuscript "${id}" does not exist.`)
  return store.transition(id, accepted, withDecision(current.data, store.actor, "accept", letter))
}
