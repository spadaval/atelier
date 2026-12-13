// Journal publishing helpers (PLOS One-inspired editorial review).
// Ordinary schemas, plain objects, and pure functions — zero storage or manual decoding.
import { Schema as S } from "effect"
import {
  type ApplyContext,
  NonBlankString,
  type ReadContext,
} from "../../workflow.ts"

export const RefereeReport = S.Struct({
  revision: NonBlankString,
  referee: NonBlankString,
  recommendation: S.Literals(["favorable", "revise", "reject"]),
  summary: NonBlankString,
})
export type RefereeReport = typeof RefereeReport.Type

export const ResponseLetter = S.Struct({
  fromRevision: NonBlankString,
  toRevision: NonBlankString,
  author: NonBlankString,
  letter: NonBlankString,
})
export type ResponseLetter = typeof ResponseLetter.Type

export const EditorialDecision = S.Struct({
  revision: NonBlankString,
  editor: NonBlankString,
  outcome: S.Literals(["revise", "consult", "accept"]),
  letter: NonBlankString,
})
export type EditorialDecision = typeof EditorialDecision.Type

export const ManuscriptData = S.Struct({
  title: NonBlankString,
  revision: NonBlankString,
  reports: S.Array(RefereeReport),
  responseLetters: S.Array(ResponseLetter),
  decisions: S.Array(EditorialDecision),
})
export type ManuscriptData = typeof ManuscriptData.Type

export const MANUSCRIPT_STATUSES = ["draft", "review", "revision", "editor", "accepted"] as const
export type ManuscriptStatus = (typeof MANUSCRIPT_STATUSES)[number]

export const ReportInput = S.Struct({
  recommendation: S.Literals(["favorable", "revise", "reject"]),
  summary: NonBlankString,
})
export type ReportInput = typeof ReportInput.Type

export const DecisionInput = S.Struct({
  letter: NonBlankString,
})
export type DecisionInput = typeof DecisionInput.Type

export const ReturnRevisionInput = S.Struct({
  revision: NonBlankString,
  letter: NonBlankString,
})
export type ReturnRevisionInput = typeof ReturnRevisionInput.Type

export function reportsOnCurrentRevision(data: ManuscriptData): readonly RefereeReport[] {
  return data.reports.filter((r) => r.revision === data.revision)
}

export function hasReportForCurrentRevision({ item }: ReadContext<ManuscriptData, ManuscriptStatus>) {
  const count = reportsOnCurrentRevision(item.data).length
  if (count < 1) {
    return `Revision "${item.data.revision}" has no referee report yet.`
  }
}

export function hasTwoReportsForCurrentRevision({ item }: ReadContext<ManuscriptData, ManuscriptStatus>) {
  const count = reportsOnCurrentRevision(item.data).length
  if (count < 2) {
    return `Revision "${item.data.revision}" has ${count} referee report(s); policy requires at least 2.`
  }
}

/**
 * From "review" (including after editor consultation), accepting requires at least one
 * report on the current revision. From "editor", the editor may accept directly after
 * reading the author's response letter.
 */
export function hasEvidenceToAccept({ item }: ReadContext<ManuscriptData, ManuscriptStatus>) {
  if (item.status === "review" && reportsOnCurrentRevision(item.data).length < 1) {
    return `Cannot accept from review before at least one referee report arrives for revision "${item.data.revision}".`
  }
  if (item.status === "editor" && item.data.responseLetters.length < 1) {
    return `Cannot accept from editor desk without an author response letter.`
  }
}

export function newRevisionDiffers({
  item,
  input,
}: ApplyContext<ManuscriptData, ManuscriptStatus, ReturnRevisionInput>) {
  if (input.revision === item.data.revision) {
    return `Returned revision must differ from current revision "${item.data.revision}".`
  }
}

export function appendReport({
  item,
  actor,
  input,
}: ApplyContext<ManuscriptData, ManuscriptStatus, ReportInput>): ManuscriptData {
  return {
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
  }
}

export function recordReturn({
  item,
  actor,
  input,
}: ApplyContext<ManuscriptData, ManuscriptStatus, ReturnRevisionInput>): ManuscriptData {
  return {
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
  }
}

export function recordDecision(outcome: "revise" | "consult" | "accept") {
  return ({
    item,
    actor,
    input,
  }: ApplyContext<ManuscriptData, ManuscriptStatus, DecisionInput>): ManuscriptData => ({
    ...item.data,
    decisions: [
      ...item.data.decisions,
      {
        revision: item.data.revision,
        editor: actor,
        outcome,
        letter: input.letter,
      },
    ],
  })
}

// Pure helper functions and schemas live above; `atelier.ts` defines the manuscript workflow.
