// Localization helpers (Weblate-inspired per-locale review).
// Per-locale approval freshness is derived purely from shared source + local text,
// so neither source edits nor local edits ever trigger cascading writes.
import { Schema as S } from "effect"
import {
  type ApplyContext,
  NonBlankString,
  type ReadContext,
  role,
  type Workflow,
  type WorkItem,
  type WorkView,
} from "../../workflow.ts"

/** Lossless canonical identity for a (source text, localized text) pair. */
export function fingerprint(sourceText: string, localText: string): string {
  return JSON.stringify([sourceText, localText])
}

export function extractPlaceholders(text: string): readonly string[] {
  const matches = text.match(/\{[a-zA-Z0-9_]+\}/g) ?? []
  return [...new Set(matches)].sort()
}

// ---------------------------------------------------------------------------
// 1. Shared source string workflow
// ---------------------------------------------------------------------------

export const SourceData = S.Struct({
  key: NonBlankString,
  text: NonBlankString,
  revision: S.Int.check(S.isGreaterThan(0)),
})
export type SourceData = typeof SourceData.Type

export const SOURCE_STATUSES = ["active"] as const
export type SourceStatus = (typeof SOURCE_STATUSES)[number]

export const EditTextInput = S.Struct({
  text: NonBlankString,
})
export type EditTextInput = typeof EditTextInput.Type

export function applySourceEdit({
  item,
  input,
}: ApplyContext<SourceData, SourceStatus, EditTextInput>): SourceData {
  return {
    ...item.data,
    text: input.text,
    revision: item.data.revision + 1,
  }
}

export const source = {
  schema: SourceData,
  statuses: SOURCE_STATUSES,
  initial: "active" as const,
  transitions: {
    edit: {
      description: "Writer edits the shared source string (writes only the source item).",
      from: ["active"] as const,
      by: role("writer"),
      input: EditTextInput,
      apply: applySourceEdit,
    },
  },
} satisfies Workflow<SourceData, SourceStatus>

// ---------------------------------------------------------------------------
// 2. Per-locale translation workflow
// ---------------------------------------------------------------------------

export const TranslationApproval = S.Struct({
  fingerprint: NonBlankString,
  sourceRevision: S.Int.check(S.isGreaterThan(0)),
  sourceText: NonBlankString,
  text: NonBlankString,
  reviewer: NonBlankString,
  note: NonBlankString,
})
export type TranslationApproval = typeof TranslationApproval.Type

export const TranslationData = S.Struct({
  sourceId: NonBlankString,
  locale: NonBlankString,
  text: NonBlankString,
  approvals: S.Array(TranslationApproval),
})
export type TranslationData = typeof TranslationData.Type

export const TRANSLATION_STATUSES = ["active"] as const
export type TranslationStatus = (typeof TRANSLATION_STATUSES)[number]

export const ApproveInput = S.Struct({
  note: NonBlankString,
})
export type ApproveInput = typeof ApproveInput.Type

export interface TranslationFreshness {
  readonly state: "unapproved" | "fresh" | "stale"
  readonly currentFingerprint: string | null
  readonly approvedFingerprint: string | null
  readonly sourceChanged: boolean
  readonly localTextChanged: boolean
  readonly reason: string
}

export function isLocaleReviewer({ item, actor }: ReadContext<TranslationData, TranslationStatus>) {
  const expected = `reviewer:${item.data.locale}`
  if (actor !== expected) {
    return `Actor "${actor}" cannot approve locale "${item.data.locale}"; requires "${expected}".`
  }
}

export function sourceExists({ item, work }: ReadContext<TranslationData, TranslationStatus>) {
  if (!work.read(SourceData, item.data.sourceId)) {
    return `Shared source "${item.data.sourceId}" does not exist.`
  }
}

/** Requires every `{placeholder}` in the shared source string to appear in the local text. */
export function placeholdersMatch({ item, work }: ReadContext<TranslationData, TranslationStatus>) {
  const src = work.read(SourceData, item.data.sourceId)
  if (!src) return undefined
  const expected = extractPlaceholders(src.data.text)
  const actual = new Set(extractPlaceholders(item.data.text))
  const missing = expected.filter((p) => !actual.has(p))
  if (missing.length > 0) {
    return `Translation "${item.id}" (${item.data.locale}) is missing placeholder(s): ${missing.join(", ")}.`
  }
}

export function applyLocalEdit({
  item,
  input,
}: ApplyContext<TranslationData, TranslationStatus, EditTextInput>): TranslationData {
  return {
    ...item.data,
    text: input.text,
  }
}

export function appendApproval({
  item,
  actor,
  work,
  input,
}: ApplyContext<TranslationData, TranslationStatus, ApproveInput>): TranslationData {
  const src = work.read(SourceData, item.data.sourceId)
  if (!src) {
    throw new Error(`Shared source "${item.data.sourceId}" not found.`)
  }
  const approval: TranslationApproval = {
    fingerprint: fingerprint(src.data.text, item.data.text),
    sourceRevision: src.data.revision,
    sourceText: src.data.text,
    text: item.data.text,
    reviewer: actor,
    note: input.note,
  }
  return {
    ...item.data,
    approvals: [...item.data.approvals, approval],
  }
}

export const translation = {
  schema: TranslationData,
  statuses: TRANSLATION_STATUSES,
  initial: "active" as const,
  transitions: {
    edit: {
      description: "Translator edits this locale's text without rewriting other items.",
      from: ["active"] as const,
      by: role("translator"),
      input: EditTextInput,
      apply: applyLocalEdit,
    },
    approve: {
      description: "Locale reviewer approves current (source, local text) pair.",
      from: ["active"] as const,
      by: isLocaleReviewer,
      input: ApproveInput,
      requires: [sourceExists, placeholdersMatch],
      apply: appendApproval,
    },
  },
} satisfies Workflow<TranslationData, TranslationStatus>

/**
 * Pure derived query: compute per-locale approval freshness from shared source + local text
 * without modifying any item.
 */
export function translationFreshness(
  item: WorkItem<TranslationData>,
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
