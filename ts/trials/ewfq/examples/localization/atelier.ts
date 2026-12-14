// Localization project (Weblate-inspired per-locale review).
// Per-locale approval freshness is derived purely from shared source + local text,
// so neither source edits nor local edits ever trigger cascading writes.
import { Schema as S } from "effect"
import {
  defineModel,
  NonBlankString,
  type Project,
  type WorkItem,
  type WorkView,
} from "../../workflow.ts"

const PositiveInt = S.Int.check(S.isGreaterThan(0))

const EditTextInput = S.Struct({
  text: NonBlankString.annotate({ description: "Updated string content." }),
})

const ApproveInput = S.Struct({
  note: NonBlankString.annotate({ description: "Reviewer note recorded with the approval." }),
})

/** Lossless canonical identity for a (source text, localized text) pair. */
export const fingerprint = (sourceText: string, localText: string) =>
  JSON.stringify([sourceText, localText])

const extractPlaceholders = (text: string) =>
  [...new Set(text.match(/\{[a-zA-Z0-9_]+\}/g) ?? [])].sort()

// ---------------------------------------------------------------------------
// 1. Shared source string workflow
// ---------------------------------------------------------------------------

export const SourceData = S.Struct({
  key: NonBlankString.annotate({ description: "Stable message key shared across locales." }),
  text: NonBlankString.annotate({ description: "Current shared source copy." }),
  revision: PositiveInt.annotate({ description: "Monotonically increasing source revision number." }),
})

const sourceModel = defineModel({
  id: "source",
  description: "Shared source string maintained by writers without cascading writes to translations.",
  schema: SourceData,
  states: {
    active: { description: "Source string is live and editable as product copy evolves." },
  },
  roles: {
    writer: { description: "Copywriter authorized to update the shared source string." },
  },
  actions: {
    edit: {
      description: "Update the shared source string and bump its revision.",
      input: EditTextInput,
    },
  },
})

export const source = sourceModel.workflow({
  initial: sourceModel.states.active,
  transitions: [
    {
      from: sourceModel.states.active,
      on: sourceModel.actions.edit,
      to: sourceModel.states.active,
      by: sourceModel.roles.writer,
      apply: ({ item, input }) => ({
        ...item.data,
        text: input.text,
        revision: item.data.revision + 1,
      }),
    },
  ],
})

// ---------------------------------------------------------------------------
// 2. Per-locale translation workflow & derived freshness
// ---------------------------------------------------------------------------

export const TranslationData = S.Struct({
  sourceId: NonBlankString.annotate({ description: "ID of the shared source string item." }),
  locale: NonBlankString.annotate({ description: "BCP 47 locale tag (e.g. fr-FR, ja-JP)." }),
  text: NonBlankString.annotate({ description: "Current localized copy for this locale." }),
  approvals: S.Array(
    S.Struct({
      fingerprint: NonBlankString,
      sourceRevision: PositiveInt,
      sourceText: NonBlankString,
      text: NonBlankString,
      reviewer: NonBlankString,
      note: NonBlankString,
    }),
  ).annotate({ description: "Recorded approvals bound to exact (source text, local text) pairs." }),
})

type Translation = typeof TranslationData.Type

const missingPlaceholders = (data: Translation, work: WorkView): readonly string[] => {
  const src = work.read(SourceData, data.sourceId)
  if (!src) return []
  const actual = new Set(extractPlaceholders(data.text))
  return extractPlaceholders(src.data.text).filter((p) => !actual.has(p))
}

const translationModel = defineModel({
  id: "translation",
  description: "Per-locale translation with locale-scoped reviewer authority and derived freshness.",
  schema: TranslationData,
  states: {
    active: { description: "Locale translation is live and tracks approval freshness against source." },
  },
  roles: {
    translator: { description: "Translator who edits localized text without rewriting other items." },
    reviewer: {
      description: "Locale-scoped reviewer authorized only for their matching reviewer:<locale> identity.",
      matches: ({ item, actor }) => actor === `reviewer:${item.data.locale}`,
    },
  },
  actions: {
    edit: {
      description: "Edit this locale's text without rewriting other items.",
      input: EditTextInput,
    },
    approve: {
      description: "Record an approval bound to the current shared source and local text.",
      input: ApproveInput,
    },
  },
})

const { active } = translationModel.states
const { translator, reviewer } = translationModel.roles
const { edit, approve } = translationModel.actions

export const translation = translationModel.workflow({
  initial: active,
  transitions: [
    {
      from: active,
      on: edit,
      to: active,
      by: translator,
      apply: ({ item, input }) => ({ ...item.data, text: input.text }),
    },
    {
      from: active,
      on: approve,
      to: active,
      by: reviewer,
      requires: [
        ({ item, work }) => work.read(SourceData, item.data.sourceId) !== undefined,
        ({ item, work }) => missingPlaceholders(item.data, work).length === 0,
      ],
      apply: ({ item, actor, work, input }) => {
        const src = work.read(SourceData, item.data.sourceId)!
        return {
          ...item.data,
          approvals: [
            ...item.data.approvals,
            {
              fingerprint: fingerprint(src.data.text, item.data.text),
              sourceRevision: src.data.revision,
              sourceText: src.data.text,
              text: item.data.text,
              reviewer: actor,
              note: input.note,
            },
          ],
        }
      },
    },
  ],
})

export interface TranslationFreshness {
  readonly state: "unapproved" | "fresh" | "stale"
  readonly currentFingerprint: string | null
  readonly approvedFingerprint: string | null
  readonly sourceChanged: boolean
  readonly localTextChanged: boolean
  readonly reason: string
}

/**
 * Pure derived query: compute per-locale approval freshness from shared source + local text
 * without modifying any item.
 */
export function translationFreshness(
  item: WorkItem<Translation>,
  work: WorkView,
): TranslationFreshness {
  const src = work.read(SourceData, item.data.sourceId)
  const latest = item.data.approvals.at(-1)
  if (!src) {
    return {
      state: "unapproved",
      currentFingerprint: null,
      approvedFingerprint: latest?.fingerprint ?? null,
      sourceChanged: false,
      localTextChanged: false,
      reason: `Shared source "${item.data.sourceId}" is missing.`,
    }
  }
  const current = fingerprint(src.data.text, item.data.text)
  if (!latest) {
    return {
      state: "unapproved",
      currentFingerprint: current,
      approvedFingerprint: null,
      sourceChanged: false,
      localTextChanged: false,
      reason: `Locale "${item.data.locale}" has not been approved yet.`,
    }
  }
  const sourceChanged = latest.sourceText !== src.data.text
  const localTextChanged = latest.text !== item.data.text
  if (!sourceChanged && !localTextChanged) {
    return {
      state: "fresh",
      currentFingerprint: current,
      approvedFingerprint: latest.fingerprint,
      sourceChanged: false,
      localTextChanged: false,
      reason: `Approval matches current source rev ${src.data.revision} and local text (${current}).`,
    }
  }
  const cause =
    sourceChanged && localTextChanged
      ? "both shared source and local text changed"
      : sourceChanged
        ? "shared source changed"
        : "local translation text changed"
  return {
    state: "stale",
    currentFingerprint: current,
    approvedFingerprint: latest.fingerprint,
    sourceChanged,
    localTextChanged,
    reason: `Approval aged because ${cause} (approved ${latest.fingerprint}, current ${current}).`,
  }
}

export default { source, translation } satisfies Project
