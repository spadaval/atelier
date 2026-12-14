// Journal publishing project: PLOS One-inspired editorial review.
import { Schema as S } from "effect"
import {
  defineModel,
  defineRule,
  NonBlankString,
  type Project,
  type StatePredicate,
} from "../../workflow.ts"

const Recommendation = S.Literals(["favorable", "revise", "reject"])
const DecisionOutcome = S.Literals(["revise", "consult", "accept"])

const DecisionInput = S.Struct({
  letter: NonBlankString.annotate({ description: "Editorial decision letter sent to the author." }),
})

const ReportInput = S.Struct({
  recommendation: Recommendation.annotate({ description: "Referee recommendation for the current revision." }),
  summary: NonBlankString.annotate({ description: "Peer review report summary." }),
})

const ReturnRevisionInput = S.Struct({
  revision: NonBlankString.annotate({ description: "Identifier for the new manuscript revision (e.g. r2)." }),
  letter: NonBlankString.annotate({ description: "Author response letter addressing referee feedback." }),
})

export const ManuscriptData = S.Struct({
  title: NonBlankString.annotate({ description: "Manuscript title." }),
  revision: NonBlankString.annotate({ description: "Current active manuscript revision identifier." }),
  reports: S.Array(
    S.Struct({
      revision: NonBlankString,
      referee: NonBlankString,
      recommendation: Recommendation,
      summary: NonBlankString,
    }),
  ).annotate({ description: "Referee reports filed across all revisions." }),
  responseLetters: S.Array(
    S.Struct({
      fromRevision: NonBlankString,
      toRevision: NonBlankString,
      author: NonBlankString,
      letter: NonBlankString,
    }),
  ).annotate({ description: "Author response letters submitted with revised manuscripts." }),
  decisions: S.Array(
    S.Struct({
      revision: NonBlankString,
      editor: NonBlankString,
      outcome: DecisionOutcome,
      letter: NonBlankString,
    }),
  ).annotate({ description: "Editorial decisions recorded for this manuscript." }),
})

type Manuscript = typeof ManuscriptData.Type

const manuscriptModel = defineModel({
  id: "manuscript",
  description: "PLOS One-inspired editorial peer review where referees advise and editors decide.",
  schema: ManuscriptData,
  states: {
    draft: { description: "Author is preparing the initial manuscript before submission." },
    review: { description: "Manuscript is out with referees collecting reports on the current revision." },
    revision: { description: "Author is revising the manuscript after an editorial revision request." },
    editor: { description: "Revised manuscript is at the editor desk awaiting consultation or acceptance." },
    accepted: { description: "Manuscript is accepted for publication.", complete: true },
  },
  roles: {
    author: { description: "Manuscript author who submits drafts and returns revisions." },
    referee: { description: "Peer reviewer who files advisory reports without making editorial decisions." },
    editor: { description: "Handling editor who requests revisions, consults referees, or accepts." },
  },
  actions: {
    submit: { description: "Submit a draft manuscript for peer review." },
    report: { description: "Record a referee report on the current revision.", input: ReportInput },
    revise: { description: "Request an author revision once sufficient reports exist.", input: DecisionInput },
    returnRevision: {
      description: "Return a new manuscript revision accompanied by a response letter.",
      input: ReturnRevisionInput,
    },
    consult: {
      description: "Send the current revision back to referees for additional peer review.",
      input: DecisionInput,
    },
    accept: {
      description: "Accept the manuscript for publication with an editorial decision letter.",
      input: DecisionInput,
    },
  },
})

type ManuscriptStatus = keyof typeof manuscriptModel.states

export const currentReports = (data: Manuscript) =>
  data.reports.filter((r) => r.revision === data.revision)

export const atLeastReports = defineRule(
  (minReports: number): StatePredicate<Manuscript, ManuscriptStatus> => {
    if (!Number.isInteger(minReports) || minReports < 1) {
      throw new RangeError(`atLeastReports requires a positive integer, got ${minReports}.`)
    }
    return ({ item }) => currentReports(item.data).length >= minReports
  },
)

const withDecision = (
  data: Manuscript,
  editor: string,
  outcome: typeof DecisionOutcome.Type,
  letter: string,
): Manuscript => ({
  ...data,
  decisions: [...data.decisions, { revision: data.revision, editor, outcome, letter }],
})

const { draft, review, revision, editor, accepted } = manuscriptModel.states
const { author, referee, editor: editorRole } = manuscriptModel.roles
const { submit, report, revise, returnRevision, consult, accept } = manuscriptModel.actions

export const manuscript = manuscriptModel.workflow({
  initial: draft,
  transitions: [
    {
      from: draft,
      on: submit,
      to: review,
      by: author,
    },
    {
      from: review,
      on: report,
      to: review,
      by: referee,
      apply: ({ item, actor, input }) => ({
        ...item.data,
        reports: [
          ...item.data.reports,
          {
            revision: item.data.revision,
            referee: actor,
            recommendation: input.recommendation,
            summary: input.summary,
          },
        ],
      }),
    },
    {
      from: review,
      on: revise,
      to: revision,
      by: editorRole,
      requires: atLeastReports(1),
      apply: ({ item, actor, input }) => withDecision(item.data, actor, "revise", input.letter),
    },
    {
      from: revision,
      on: returnRevision,
      to: editor,
      by: author,
      validate: ({ item, input }) => input.revision !== item.data.revision,
      apply: ({ item, actor, input }) => ({
        ...item.data,
        revision: input.revision,
        responseLetters: [
          ...item.data.responseLetters,
          {
            fromRevision: item.data.revision,
            toRevision: input.revision,
            author: actor,
            letter: input.letter,
          },
        ],
      }),
    },
    {
      from: editor,
      on: consult,
      to: review,
      by: editorRole,
      apply: ({ item, actor, input }) => withDecision(item.data, actor, "consult", input.letter),
    },
    {
      from: editor,
      on: accept,
      to: accepted,
      by: editorRole,
      description: "Editor accepts directly from the editor desk after an author response.",
      requires: ({ item }) => item.data.responseLetters.length >= 1,
      apply: ({ item, actor, input }) => withDecision(item.data, actor, "accept", input.letter),
    },
    {
      from: review,
      on: accept,
      to: accepted,
      by: editorRole,
      description: "Editor accepts directly from peer review on the current revision.",
      requires: ({ item }) => currentReports(item.data).length >= 1,
      apply: ({ item, actor, input }) => withDecision(item.data, actor, "accept", input.letter),
    },
  ],
})

export default { manuscript } satisfies Project
