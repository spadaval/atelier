// Localization project (Weblate-inspired per-locale review).
// Per-locale approval freshness is derived purely from shared source + local text,
// so neither source edits nor local edits ever trigger cascading writes.
import { Schema as S } from "effect"
import {
  defineWorkflow,
  NonBlankString,
  type Project,
  role,
  type WorkItem,
  type WorkView,
} from "../../workflow.ts"

const PositiveInt = S.Int.check(S.isGreaterThan(0))
const EditTextInput = S.Struct({ text: NonBlankString })

/** Lossless canonical identity for a (source text, localized text) pair. */
export const fingerprint = (sourceText: string, localText: string) =>
  JSON.stringify([sourceText, localText])

const extractPlaceholders = (text: string) =>
  [...new Set(text.match(/\{[a-zA-Z0-9_]+\}/g) ?? [])].sort()

// ---------------------------------------------------------------------------
// 1. Shared source string workflow
// ---------------------------------------------------------------------------

export const SourceData = S.Struct({
  key: NonBlankString,
  text: NonBlankString,
  revision: PositiveInt,
})

export const source = defineWorkflow({
  schema: SourceData,
  statuses: ["active"],
  initial: "active",
  transitions: {
    edit: {
      description: "Writer edits the shared source string (writes only the source item).",
      from: ["active"],
      by: role("writer"),
      input: EditTextInput,
      apply: ({ item, input }) => ({
        ...item.data,
        text: input.text,
        revision: item.data.revision + 1,
      }),
    },
  },
})

// ---------------------------------------------------------------------------
// 2. Per-locale translation workflow & derived freshness
// ---------------------------------------------------------------------------

export const TranslationData = S.Struct({
  sourceId: NonBlankString,
  locale: NonBlankString,
  text: NonBlankString,
  approvals: S.Array(
    S.Struct({
      fingerprint: NonBlankString,
      sourceRevision: PositiveInt,
      sourceText: NonBlankString,
      text: NonBlankString,
      reviewer: NonBlankString,
      note: NonBlankString,
    }),
  ),
})

export const translation = defineWorkflow({
  schema: TranslationData,
  statuses: ["active"],
  initial: "active",
  transitions: {
    edit: {
      description: "Translator edits this locale's text without rewriting other items.",
      from: ["active"],
      by: role("translator"),
      input: EditTextInput,
      apply: ({ item, input }) => ({ ...item.data, text: input.text }),
    },
    approve: {
      description: "Locale reviewer approves current (source, local text) pair.",
      from: ["active"],
      by: ({ item, actor }) => {
        const expected = `reviewer:${item.data.locale}`
        if (actor !== expected) {
          return `Actor "${actor}" cannot approve locale "${item.data.locale}"; requires "${expected}".`
        }
      },
      input: S.Struct({ note: NonBlankString }),
      requires: [
        ({ item, work }) => {
          if (!work.read(SourceData, item.data.sourceId)) {
            return `Shared source "${item.data.sourceId}" does not exist.`
          }
        },
        ({ item, work }) => {
          const src = work.read(SourceData, item.data.sourceId)
          if (!src) return undefined
          const actual = new Set(extractPlaceholders(item.data.text))
          const missing = extractPlaceholders(src.data.text).filter((p) => !actual.has(p))
          if (missing.length > 0) {
            return `Translation "${item.id}" (${item.data.locale}) is missing placeholder(s): ${missing.join(", ")}.`
          }
        },
      ],
      apply: ({ item, actor, work, input }) => {
        const src = work.read(SourceData, item.data.sourceId)
        if (!src) throw new Error(`Shared source "${item.data.sourceId}" not found.`)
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
  },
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
  item: WorkItem<typeof TranslationData.Type>,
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
