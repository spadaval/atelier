// Localization project (Weblate-inspired per-locale review).
// Shared source edits never cascade writes to locale items; per-locale approval freshness
// is derived purely from (source text, localized text) fingerprints.
import { defineProject } from "atelier"
import {
  defineModel,
  NonBlankString,
  Schema as S,
  type ProjectStore,
  type WorkItem,
  type WorkView,
} from "@atelier/workflows"

const PositiveInt = S.Int.check(S.isGreaterThan(0))

/** Canonical identity for a (source text, localized text) pair. */
export const fingerprint = (sourceText: string, localText: string) =>
  JSON.stringify([sourceText, localText])

export const extractPlaceholders = (text: string) =>
  [...new Set(text.match(/\{[a-zA-Z0-9_]+\}/g) ?? [])].sort()

// ---------------------------------------------------------------------------
// 1. Shared source string workflow (ongoing single-state item)
// ---------------------------------------------------------------------------

export const SourceData = S.Struct({
  key: NonBlankString.annotate({ description: "Stable message key shared across locales." }),
  text: NonBlankString.annotate({ description: "Current shared source copy." }),
  revision: PositiveInt.annotate({ description: "Monotonically increasing source revision number." }),
})
export type Source = typeof SourceData.Type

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
})

export const source = sourceModel.workflow({
  initial: sourceModel.states.active,
  transitions: [],
})

export function editSource(store: ProjectStore<any>, id: string, text: string) {
  const current = store.read(source, id)
  if (!current) throw new Error(`Source "${id}" does not exist.`)
  if (store.actor !== "writer" && !store.actor.startsWith("writer:")) {
    throw new Error(`Actor "${store.actor}" does not hold the writer role.`)
  }
  return store.update(id, { text, revision: current.data.revision + 1 })
}

// ---------------------------------------------------------------------------
// 2. Per-locale translation workflow & derived freshness
// ---------------------------------------------------------------------------

const ApprovalRecord = S.Struct({
  fingerprint: NonBlankString,
  sourceRevision: PositiveInt,
  sourceText: NonBlankString,
  text: NonBlankString,
  reviewer: NonBlankString,
  note: NonBlankString,
})

export const TranslationData = S.Struct({
  sourceId: NonBlankString.annotate({ description: "ID of the shared source string item." }),
  locale: NonBlankString.annotate({ description: "BCP 47 locale tag (e.g. fr-FR, ja-JP)." }),
  text: NonBlankString.annotate({ description: "Current localized copy for this locale." }),
  approvals: S.Array(ApprovalRecord).annotate({
    description: "Recorded approvals bound to exact (source text, local text) pairs.",
  }),
})
export type Translation = typeof TranslationData.Type

export function approvalsMatchLocaleReviewer({
  item,
}: {
  readonly item: WorkItem<Translation, string>
}): boolean {
  return item.data.approvals.every((a) => a.reviewer === `reviewer:${item.data.locale}`)
}

export function approvalsPreservePlaceholders({
  item,
}: {
  readonly item: WorkItem<Translation, string>
}): boolean {
  return item.data.approvals.every((a) => {
    const present = new Set(extractPlaceholders(a.text))
    return extractPlaceholders(a.sourceText).every((token) => present.has(token))
  })
}

const translationModel = defineModel({
  id: "translation",
  description: "Per-locale translation with locale-scoped reviewer authority and derived freshness.",
  schema: TranslationData,
  states: {
    active: {
      description: "Locale translation is live and tracks approval freshness against the shared source.",
      invariants: [approvalsMatchLocaleReviewer, approvalsPreservePlaceholders],
    },
  },
  roles: {
    translator: { description: "Translator who edits localized text without rewriting other items." },
    reviewer: {
      description: "Locale-scoped reviewer matching `reviewer:<locale>`.",
      matches: ({ item, actor }) => actor === `reviewer:${item.data.locale}`,
    },
  },
})

export const translation = translationModel.workflow({
  initial: translationModel.states.active,
  transitions: [],
})

export default defineProject({ slug: "localization", base: "master", workflows: { source, translation } })

export function editTranslation(store: ProjectStore<any>, id: string, text: string) {
  const current = store.read(translation, id)
  if (!current) throw new Error(`Translation "${id}" does not exist.`)
  if (store.actor !== "translator" && !store.actor.startsWith("translator:")) {
    throw new Error(`Actor "${store.actor}" does not hold the translator role.`)
  }
  return store.update(id, { text })
}

export function approveTranslation(store: ProjectStore<any>, id: string, note: string) {
  const current = store.read(translation, id)
  if (!current) throw new Error(`Translation "${id}" does not exist.`)
  const src = store.read(source, current.data.sourceId)
  if (!src) throw new Error(`Shared source "${current.data.sourceId}" does not exist.`)
  return store.update(id, {
    approvals: [
      ...current.data.approvals,
      {
        fingerprint: fingerprint(src.data.text, current.data.text),
        sourceRevision: src.data.revision,
        sourceText: src.data.text,
        text: current.data.text,
        reviewer: store.actor,
        note,
      },
    ],
  })
}

export interface TranslationFreshness {
  readonly state: "unapproved" | "fresh" | "stale"
  readonly currentFingerprint: string | null
  readonly approvedFingerprint: string | null
  readonly sourceChanged: boolean
  readonly localTextChanged: boolean
  readonly reason: string
}

/** Pure derived query: compute approval freshness from shared source + local text. */
export function translationFreshness(
  item: WorkItem<Translation>,
  work: WorkView,
): TranslationFreshness {
  const src = work.read(source, item.data.sourceId)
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
      reason: `Approval matches source rev ${src.data.revision} and local text.`,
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
    reason: `Approval aged because ${cause}.`,
  }
}
