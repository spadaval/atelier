// Shared typed YAML record storage used identically by both designs.
// Items live at `.atelier/items/<id>.yaml`; review assessments live beside
// them at `.atelier/items/<id>/reviews/<review-id>.yaml`.
import type { ReviewAssessment, ReviewPointer, WorkItem, WorkQuery } from "../public/workflow.ts"
import { type BaseInfo, listBranchNames, listFilesAt, readFileAt, resolveItemRef } from "./git.ts"

export const TRIAL_CONFIG_PATH = ".atelier/trial.yaml"

export interface TrialProjectConfig {
  readonly slug: string
}

export function itemYamlPath(id: string): string {
  return `.atelier/items/${id}.yaml`
}

export function readTrialConfig(dir: string, commit: string): TrialProjectConfig {
  const raw = readFileAt(dir, commit, TRIAL_CONFIG_PATH)
  if (!raw) return { slug: "trial" }
  const parsed = Bun.YAML.parse(raw) as Record<string, unknown> | null
  const slug = typeof parsed?.slug === "string" && parsed.slug.trim() ? parsed.slug.trim() : "trial"
  return { slug }
}

function stripUndefined(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) out[key] = value
  }
  return out
}

export function serializeYaml(record: Record<string, unknown>): string {
  return `${Bun.YAML.stringify(stripUndefined(record), null, 2).trimEnd()}\n`
}

function asString(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback
}

function asOptionalString(v: unknown): string | undefined {
  return typeof v === "string" && v.length > 0 ? v : undefined
}

function asStringList(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) return undefined
  return v.filter((x): x is string => typeof x === "string")
}

function asRequiredFor(v: unknown): string | string[] | undefined {
  if (typeof v === "string" && v.length > 0) return v
  if (Array.isArray(v)) {
    const items = v.filter((x): x is string => typeof x === "string" && x.length > 0)
    return items.length > 0 ? items : undefined
  }
  return undefined
}

function parseReviewPointers(v: unknown): ReviewPointer[] | undefined {
  if (!Array.isArray(v)) return undefined
  const out: ReviewPointer[] = []
  for (const entry of v) {
    if (!entry || typeof entry !== "object") continue
    const e = entry as Record<string, unknown>
    const verdict = e.verdict === "changes" ? "changes" : "approve"
    out.push({
      id: asString(e.id),
      round: typeof e.round === "number" ? e.round : 1,
      commit: asString(e.commit),
      reviewer: asString(e.reviewer),
      verdict,
      file: asString(e.file),
    })
  }
  return out
}

export function parseWorkItem(raw: string, path: string): WorkItem {
  const parsed = Bun.YAML.parse(raw)
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${path}: expected YAML mapping for item record`)
  }
  const o = parsed as Record<string, unknown>
  const id = asString(o.id)
  const kind = asString(o.kind, "change")
  const stage = asString(o.stage, "open")
  const title = asString(o.title)
  const goal = asString(o.goal)
  if (!id || !title) {
    throw new Error(`${path}: item record requires non-empty id and title`)
  }
  return {
    id,
    kind,
    stage,
    title,
    goal,
    ...(asOptionalString(o.mission) ? { mission: asOptionalString(o.mission) } : {}),
    ...(asOptionalString(o.implementer) ? { implementer: asOptionalString(o.implementer) } : {}),
    ...(asStringList(o.implementers) ? { implementers: asStringList(o.implementers) } : {}),
    ...(asStringList(o.blockedBy) ? { blockedBy: asStringList(o.blockedBy) } : {}),
    ...(asRequiredFor(o.requiredFor) ? { requiredFor: asRequiredFor(o.requiredFor) } : {}),
    ...(asOptionalString(o.summary) ? { summary: asOptionalString(o.summary) } : {}),
    ...(asOptionalString(o.submittedCommit) ? { submittedCommit: asOptionalString(o.submittedCommit) } : {}),
    ...(asOptionalString(o.reviewedCommit) ? { reviewedCommit: asOptionalString(o.reviewedCommit) } : {}),
    ...(parseReviewPointers(o.reviews) ? { reviews: parseReviewPointers(o.reviews) } : {}),
    ...(o.fields && typeof o.fields === "object" && !Array.isArray(o.fields)
      ? { fields: o.fields as Record<string, unknown> }
      : {}),
  }
}

function asNullableStringMap(v: unknown): Record<string, string | null> | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined
  const out: Record<string, string | null> = {}
  for (const [key, val] of Object.entries(v as Record<string, unknown>)) {
    if (typeof val === "string") out[key] = val
    else if (val === null) out[key] = null
  }
  return out
}

export function parseReviewAssessment(raw: string, path: string): ReviewAssessment {
  const parsed = Bun.YAML.parse(raw)
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${path}: expected YAML mapping for review assessment`)
  }
  const o = parsed as Record<string, unknown>
  return {
    id: asString(o.id),
    round: typeof o.round === "number" ? o.round : 1,
    commit: asString(o.commit),
    ...(asOptionalString(o.baseCommit) ? { baseCommit: asOptionalString(o.baseCommit) } : {}),
    ...(asNullableStringMap(o.codeBlobs) ? { codeBlobs: asNullableStringMap(o.codeBlobs) } : {}),
    ...(asOptionalString(o.patchFile) ? { patchFile: asOptionalString(o.patchFile) } : {}),
    reviewer: asString(o.reviewer),
    verdict: o.verdict === "changes" ? "changes" : "approve",
    checked: asStringList(o.checked) ?? [],
    rationale: asString(o.rationale),
    omissions: asStringList(o.omissions) ?? [],
    ...(asOptionalString(o.uncertainty) ? { uncertainty: asOptionalString(o.uncertainty) } : {}),
    createdAt: asString(o.createdAt),
  }
}

export function readItemAt(dir: string, commit: string, itemId: string): {
  readonly item: WorkItem
  readonly reviews: readonly ReviewAssessment[]
} | undefined {
  const path = itemYamlPath(itemId)
  const raw = readFileAt(dir, commit, path)
  if (raw === undefined) return undefined
  const item = parseWorkItem(raw, path)
  const reviews: ReviewAssessment[] = []
  const seen = new Set<string>()
  for (const pointer of item.reviews ?? []) {
    if (!pointer.file || seen.has(pointer.file)) continue
    seen.add(pointer.file)
    const revRaw = readFileAt(dir, commit, pointer.file)
    if (revRaw !== undefined) {
      reviews.push(parseReviewAssessment(revRaw, pointer.file))
    }
  }
  for (const file of listFilesAt(dir, commit, `.atelier/items/${itemId}/reviews/`)) {
    if (!file.endsWith(".yaml") || seen.has(file)) continue
    seen.add(file)
    const revRaw = readFileAt(dir, commit, file)
    if (revRaw !== undefined) {
      reviews.push(parseReviewAssessment(revRaw, file))
    }
  }
  reviews.sort((a, b) => a.round - b.round || a.id.localeCompare(b.id))
  return { item, reviews }
}

export function readWorkQuery(dir: string, base: BaseInfo, atRev?: string): WorkQuery {
  const items = new Map<string, WorkItem>()
  const commit = atRev ? resolveItemRef(dir, base, base.branch, atRev).commit : base.tip
  const baseFiles = listFilesAt(dir, commit, ".atelier/items/")
  for (const file of baseFiles) {
    const match = /^\.atelier\/items\/([^/]+)\.yaml$/.exec(file)
    if (!match) continue
    const id = match[1]!
    const located = resolveItemRef(dir, base, id, atRev)
    const read = readItemAt(dir, located.commit, id)
    if (read) items.set(id, read.item)
  }
  // Also discover items created only on an active item branch (when not reading at a single rev).
  if (!atRev) {
    for (const branch of listBranchNames(dir)) {
      if (branch === base.branch || items.has(branch)) continue
      const located = resolveItemRef(dir, base, branch)
      const read = readItemAt(dir, located.commit, branch)
      if (read) items.set(branch, read.item)
    }
  }

  const all = [...items.values()].sort((a, b) => a.id.localeCompare(b.id))
  return {
    all: () => all,
    byId: (id) => items.get(id),
    inMission: (mission) => (mission ? all.filter((i) => i.mission === mission) : []),
  }
}
