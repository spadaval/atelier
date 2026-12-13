// Journal publishing project: PLOS One-inspired editorial review.
// Try editing `revise.requires` to `[hasTwoReportsForCurrentRevision]` and re-run `bun ts/trials/ewfq/run.ts`.
import { type Project, role, type Workflow } from "../../workflow.ts"
import {
  appendReport,
  DecisionInput,
  hasEvidenceToAccept,
  hasReportForCurrentRevision,
  MANUSCRIPT_STATUSES,
  ManuscriptData,
  type ManuscriptStatus,
  newRevisionDiffers,
  recordDecision,
  recordReturn,
  ReportInput,
  ReturnRevisionInput,
} from "./journal.ts"

export default {
  manuscript: {
    schema: ManuscriptData,
    statuses: MANUSCRIPT_STATUSES,
    initial: "draft",
    transitions: {
      submit: {
        description: "Author submits a draft manuscript for peer review.",
        from: ["draft"],
        to: "review",
        by: role("author"),
        requires: [],
      },
      report: {
        description: "Referee records a report without moving the manuscript.",
        from: ["review"],
        by: role("referee"),
        input: ReportInput,
        requires: [],
        apply: appendReport,
      },
      revise: {
        description: "Editor requests author revision once peer review has arrived.",
        from: ["review"],
        to: "revision",
        by: role("editor"),
        input: DecisionInput,
        requires: [hasReportForCurrentRevision],
        apply: recordDecision("revise"),
      },
      returnRevision: {
        description: "Author returns a revised manuscript with a response letter.",
        from: ["revision"],
        to: "editor",
        by: role("author"),
        input: ReturnRevisionInput,
        requires: [],
        validate: [newRevisionDiffers],
        apply: recordReturn,
      },
      consult: {
        description: "Editor sends the same revision back out for further referee reports.",
        from: ["editor"],
        to: "review",
        by: role("editor"),
        input: DecisionInput,
        requires: [],
        apply: recordDecision("consult"),
      },
      accept: {
        description: "Editor accepts from the editor desk or after review.",
        from: ["editor", "review"],
        to: "accepted",
        by: role("editor"),
        input: DecisionInput,
        requires: [hasEvidenceToAccept],
        apply: recordDecision("accept"),
      },
    },
  } satisfies Workflow<ManuscriptData, ManuscriptStatus>,
} satisfies Project
