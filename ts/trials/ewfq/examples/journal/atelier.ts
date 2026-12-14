// Journal publishing project: PLOS One-inspired editorial review.
import { Schema as S } from "effect"
import { defineWorkflow, NonBlankString, type Project, role, type StateRule } from "../../workflow.ts"

const Recommendation = S.Literals(["favorable", "revise", "reject"])
const DecisionOutcome = S.Literals(["revise", "consult", "accept"])
const DecisionInput = S.Struct({ letter: NonBlankString })

export const ManuscriptData = S.Struct({
  title: NonBlankString,
  revision: NonBlankString,
  reports: S.Array(
    S.Struct({
      revision: NonBlankString,
      referee: NonBlankString,
      recommendation: Recommendation,
      summary: NonBlankString,
    }),
  ),
  responseLetters: S.Array(
    S.Struct({
      fromRevision: NonBlankString,
      toRevision: NonBlankString,
      author: NonBlankString,
      letter: NonBlankString,
    }),
  ),
  decisions: S.Array(
    S.Struct({
      revision: NonBlankString,
      editor: NonBlankString,
      outcome: DecisionOutcome,
      letter: NonBlankString,
    }),
  ),
})

type Manuscript = typeof ManuscriptData.Type

const reportsOnCurrentRevision = (data: Manuscript) =>
  data.reports.filter((r) => r.revision === data.revision)

export function atLeastReports(minReports: number): StateRule<Manuscript, string> {
  if (!Number.isInteger(minReports) || minReports < 1) {
    throw new RangeError(`atLeastReports requires a positive integer, got ${minReports}.`)
  }
  return ({ item }) => {
    const count = reportsOnCurrentRevision(item.data).length
    if (count < minReports) {
      return `Revision "${item.data.revision}" has ${count} referee report(s); policy requires at least ${minReports}.`
    }
  }
}

const withDecision = (
  data: Manuscript,
  editor: string,
  outcome: typeof DecisionOutcome.Type,
  letter: string,
): Manuscript => ({
  ...data,
  decisions: [...data.decisions, { revision: data.revision, editor, outcome, letter }],
})

export const manuscript = defineWorkflow({
  schema: ManuscriptData,
  statuses: ["draft", "review", "revision", "editor", "accepted"],
  initial: "draft",
  transitions: {
    submit: {
      description: "Author submits a draft manuscript for peer review.",
      from: ["draft"],
      to: "review",
      by: role("author"),
    },
    report: {
      description: "Referee records a report without moving the manuscript.",
      from: ["review"],
      by: role("referee"),
      input: S.Struct({
        recommendation: Recommendation,
        summary: NonBlankString,
      }),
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
    revise: {
      description: "Editor requests author revision once peer review has arrived.",
      from: ["review"],
      to: "revision",
      by: role("editor"),
      input: DecisionInput,
      requires: [atLeastReports(1)],
      apply: ({ item, actor, input }) => withDecision(item.data, actor, "revise", input.letter),
    },
    returnRevision: {
      description: "Author returns a revised manuscript with a response letter.",
      from: ["revision"],
      to: "editor",
      by: role("author"),
      input: S.Struct({
        revision: NonBlankString,
        letter: NonBlankString,
      }),
      validate: [
        ({ item, input }) => {
          if (input.revision === item.data.revision) {
            return `Returned revision must differ from current revision "${item.data.revision}".`
          }
        },
      ],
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
    consult: {
      description: "Editor sends the same revision back out for further referee reports.",
      from: ["editor"],
      to: "review",
      by: role("editor"),
      input: DecisionInput,
      apply: ({ item, actor, input }) => withDecision(item.data, actor, "consult", input.letter),
    },
    accept: {
      description: "Editor accepts from the editor desk or after review.",
      from: ["editor", "review"],
      to: "accepted",
      by: role("editor"),
      input: DecisionInput,
      requires: [
        ({ item }) => {
          if (item.status === "review" && reportsOnCurrentRevision(item.data).length < 1) {
            return `Cannot accept from review before at least one referee report arrives for revision "${item.data.revision}".`
          }
          if (item.status === "editor" && item.data.responseLetters.length < 1) {
            return `Cannot accept from editor desk without an author response letter.`
          }
        },
      ],
      apply: ({ item, actor, input }) => withDecision(item.data, actor, "accept", input.letter),
    },
  },
})

export default { manuscript } satisfies Project
