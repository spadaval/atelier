// Localization helpers (Weblate-inspired per-locale review).
// Per-locale approval freshness is derived purely from shared source + local text,
// so neither source edits nor local edits ever trigger cascading writes.
import { Schema as S } from "effect"
import {
  type ApplyContext,
  NonBlankString,
  type ReadContext,
  type WorkItem,
  type WorkView,
} from "../../workflow.ts"

/** Deterministic pure-TS fingerprint of (source text, localized text). */
export function fingerprint(sourceText: string, localText: string): string {
  const payload = `${sourceText}\0${localText}`
  let h1 = 0x811c9dc5
  let h2 = 0x9e3779b9
  for (let i = 0; i < payload.length; i++) {
    const ch = payload.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0
    h2 = Math.imul(h2 ^ (ch + (i & 0xff)), 0x85ebca6b) >>> 0
  }
  return `tr-${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`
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

// Pure helper functions and schemas live above; `atelier.ts` defines the source & translation workflows.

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

/** Optional policy rule: every `{placeholder}` in source must appear in local text. */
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
  if (latest.fingerprint === current) {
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

// End of localization helpers.
