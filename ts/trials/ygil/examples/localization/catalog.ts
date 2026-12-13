// Project helpers for the "Localization" example in design.md
// (inspired by Weblate translation states).
import type { ActionDiscoverContext, DecisionRule, ReviewRule, WorkItem } from "@atelier/workflow"

export type CatalogReadSource = "accepted-base" | "candidate"

export interface TranslationSubject {
  readonly key: string
  readonly locale: string
  readonly source: string
  readonly text: string
  readonly readSource: CatalogReadSource
  readonly sourceCommit: string
}

function readJsonMap(
  ctx: ActionDiscoverContext,
  repoPath: string,
  source: CatalogReadSource,
): Readonly<Record<string, string>> {
  const reader = source === "accepted-base" ? ctx.change.readAcceptedBaseFile : ctx.change.readFile
  const raw = reader?.(repoPath)
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "string") out[k] = v
    }
    return out
  } catch {
    return {}
  }
}

/**
 * Read a linked translation entry. Defaults to `"accepted-base"` so shared
 * locale files on the accepted base invalidate decisions on separate branches
 * without deleting or merging those branches; pass `{ source: "candidate" }`
 * only for explicit candidate/historical inspection.
 */
export function translation(
  item: WorkItem,
  ctx: ActionDiscoverContext,
  opts: { readonly source?: CatalogReadSource } = {},
): TranslationSubject {
  const readSource: CatalogReadSource = opts.source ?? "accepted-base"
  const key = String(item.fields?.stringKey ?? item.id)
  const locale = String(item.fields?.locale ?? "en-US")
  const sources = readJsonMap(ctx, "locales/source.json", readSource)
  const localized = readJsonMap(ctx, `locales/${locale}.json`, readSource)
  return {
    key,
    locale,
    source: sources[key] ?? String(item.fields?.source ?? ""),
    text: localized[key] ?? String(item.fields?.text ?? ""),
    readSource,
    sourceCommit: readSource === "accepted-base" ? ctx.change.baseCommit : ctx.change.headCommit,
  }
}

/** Deterministic pure-TS fingerprint of (source, localized text). */
export function fingerprint(source: string, text: string): string {
  const payload = `${source}\0${text}`
  let h1 = 0x811c9dc5
  let h2 = 0x9e3779b9
  for (let i = 0; i < payload.length; i++) {
    const ch = payload.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0
    h2 = Math.imul(h2 ^ (ch + (i & 0xff)), 0x85ebca6b) >>> 0
  }
  return `tr-${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`
}

export function localeReviewer(locale: string): string {
  return `reviewer:${locale}`
}

function extractPlaceholders(str: string): readonly string[] {
  const matches = str.match(/\{[a-zA-Z0-9_]+\}/g) ?? []
  return [...new Set(matches)].sort()
}

/** Changed rule: every `{placeholder}` in the source string must appear in the translation. */
export const placeholderParityRule: DecisionRule<TranslationSubject> = {
  id: "placeholder-parity",
  description: "Every {placeholder} in the source string must be preserved in the translation.",
  check: (ctx) => {
    const expected = extractPlaceholders(ctx.subject.source)
    const actual = new Set(extractPlaceholders(ctx.subject.text))
    const missing = expected.filter((p) => !actual.has(p))
    return missing.length === 0
      ? []
      : [`translation for ${ctx.subject.key} (${ctx.subject.locale}) is missing placeholder(s): ${missing.join(", ")}.`]
  },
}

/**
 * Duplicate-policy workaround needed under `@atelier/fixed`: fixed checks
 * `commit === change.headCommit` (branch tip) instead of `fingerprint(source, text)`,
 * so enforcing locale authority requires a custom ReviewRule while staleness per
 * locale still cannot be represented inside fixed's lifecycle.
 */
export const fixedLocaleAuthorityRule: ReviewRule = {
  id: "fixed-locale-reviewer",
  description: "Only the assigned locale reviewer may approve this translation.",
  phase: "actor",
  check: (ctx) => {
    const locale = String(ctx.item.fields?.locale ?? "")
    const expected = localeReviewer(locale)
    return ctx.actor === expected || ctx.actor.startsWith(`${expected}:`)
      ? []
      : [`actor ${ctx.actor} cannot review locale ${locale}; requires ${expected}.`]
  },
}
