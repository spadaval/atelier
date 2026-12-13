// Localization project: separate `source` and `translation` workflows.
// Per-locale freshness is derived by reading `source` — zero cascading writes.
import { type Project, role, type Workflow } from "../../workflow.ts"
import {
  appendApproval,
  applyLocalEdit,
  applySourceEdit,
  ApproveInput,
  EditTextInput,
  isLocaleReviewer,
  placeholdersMatch,
  SOURCE_STATUSES,
  SourceData,
  sourceExists,
  type SourceStatus,
  TRANSLATION_STATUSES,
  TranslationData,
  type TranslationStatus,
} from "./catalog.ts"

export default {
  source: {
    schema: SourceData,
    statuses: SOURCE_STATUSES,
    initial: "active",
    transitions: {
      edit: {
        description: "Writer edits the shared source string (writes only the source item).",
        from: ["active"],
        by: role("writer"),
        input: EditTextInput,
        requires: [],
        apply: applySourceEdit,
      },
    },
  } satisfies Workflow<SourceData, SourceStatus>,
  translation: {
    schema: TranslationData,
    statuses: TRANSLATION_STATUSES,
    initial: "active",
    transitions: {
      edit: {
        description: "Translator edits this locale's text without rewriting other items.",
        from: ["active"],
        by: role("translator"),
        input: EditTextInput,
        requires: [],
        apply: applyLocalEdit,
      },
      approve: {
        description: "Locale reviewer approves current (source, local text) pair.",
        from: ["active"],
        by: isLocaleReviewer,
        input: ApproveInput,
        requires: [sourceExists, placeholdersMatch],
        apply: appendApproval,
      },
    },
  } satisfies Workflow<TranslationData, TranslationStatus>,
} satisfies Project
