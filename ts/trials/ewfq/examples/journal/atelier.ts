// Journal publishing project: PLOS One-inspired editorial review.
// Referees add advisory reports in-state without transitioning; one multi-state
// `accept` operation lets the handling editor accept from either `editor` or `review`.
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
type Manuscript = typeof ManuscriptData.Type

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

const recordsDecision = (outcome: typeof DecisionOutcome.Type) => [
  onlyChanges<Manuscript>("decisions"),
  appendsEntry<Manuscript, "decisions">(
    "decisions",
    ({ item, actor, added }) =>
      added.revision === item.data.revision && added.editor === actor && added.outcome === outcome,
  ),
]

const manuscriptModel = defineModel({
  id: "manuscript",
  description: "PLOS One-inspired editorial peer review where referees advise and editors decide.",
  schema: ManuscriptData,
  states: {
    draft: { description: "Author is preparing the initial manuscript before submission." },
    review: { description: "Manuscript is out with referees collecting reports on the current revision." },
    revision: { description: "Author is revising the manuscript after an editorial revision request." },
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
const { author, referee, editor: editorRole } = manuscriptModel.roles

export const manuscript = manuscriptModel.workflow({
  initial: draft,
  updates: [
    {
      state: review,
      description: "Referee records an advisory report on the current revision without transitioning.",
      by: referee,
      check: [
        onlyChanges<Manuscript>("reports"),
        appendsEntry<Manuscript, "reports">(
          "reports",
          ({ item, actor, added }) =>
            added.revision === item.data.revision && added.referee === actor,
        ),
      ],
    },
  ],
  transitions: [
    {
      from: draft,
      to: review,
      description: "Submit a draft manuscript for peer review.",
      by: author,
      check: onlyChanges<Manuscript>(),
    },
    {
      from: review,
      to: revision,
      description: "Request an author revision once sufficient referee reports exist.",
      by: editorRole,
      requires: atLeastReports(1),
      check: recordsDecision("revise"),
    },
    {
      from: revision,
      to: editor,
      description: "Return a new manuscript revision accompanied by a response letter.",
      by: author,
      check: [
        onlyChanges<Manuscript>("revision", "responseLetters"),
        ({ item, next }) => next.data.revision !== item.data.revision,
        appendsEntry<Manuscript, "responseLetters">(
          "responseLetters",
          ({ item, next, actor, added }) =>
            added.fromRevision === item.data.revision &&
            added.toRevision === next.data.revision &&
            added.author === actor,
        ),
      ],
    },
    {
      from: editor,
      to: review,
      description: "Send the current revision back to referees for additional peer review.",
      by: editorRole,
      check: recordsDecision("consult"),
    },
    {
      from: editor,
      to: accepted,
      description: "Editor accepts directly from the editor desk after an author response.",
      by: editorRole,
      requires: ({ item }) => item.data.responseLetters.length >= 1,
      check: recordsDecision("accept"),
    },
    {
      from: review,
      to: accepted,
      description: "Editor accepts directly from peer review on the current revision.",
      by: editorRole,
      requires: atLeastReports(1),
      check: recordsDecision("accept"),
    },
  ],
})

const withDecision = (
  data: Manuscript,
  editorActor: string,
  outcome: typeof DecisionOutcome.Type,
  letter: string,
) => ({
  decisions: [...data.decisions, { revision: data.revision, editor: editorActor, outcome, letter }],
})

export const submit = operation({
  description: "Submit a draft manuscript for peer review.",
  state: draft,
  by: author,
  run: ({ item }) => item.transition(review),
})

export const report = operation({
  description: "Record a referee report on the current revision without changing state.",
  state: review,
  by: referee,
  input: ReportInput,
  run: ({ item, actor, input }) =>
    item.update({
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
})

export const revise = operation({
  description: "Request an author revision once sufficient reports exist.",
  state: review,
  by: editorRole,
  input: DecisionInput,
  run: ({ item, actor, input }) =>
    item.transition(revision, withDecision(item.data, actor, "revise", input.letter)),
})

export const returnRevision = operation({
  description: "Return a new manuscript revision accompanied by a response letter.",
  state: revision,
  by: author,
  input: ReturnRevisionInput,
  validate: ({ item, input }) => input.revision !== item.data.revision,
  run: ({ item, actor, input }) =>
    item.transition(editor, {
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
})

export const consult = operation({
  description: "Send the current revision back to referees for additional peer review.",
  state: editor,
  by: editorRole,
  input: DecisionInput,
  run: ({ item, actor, input }) => {
    // State-specific refinement: responseLetters is guaranteed non-empty in `editor`.
    const _latestResponse = item.data.responseLetters[0]
    void _latestResponse
    return item.transition(review, withDecision(item.data, actor, "consult", input.letter))
  },
})

export const accept = operation({
  description: "Accept the manuscript for publication from either editor desk or peer review.",
  states: [editor, review],
  by: editorRole,
  input: DecisionInput,
  run: ({ item, actor, input }) =>
    item.transition(accepted, withDecision(item.data, actor, "accept", input.letter)),
})

export default {
  workflows: { manuscript },
  operations: { submit, report, revise, returnRevision, consult, accept },
} satisfies Project
