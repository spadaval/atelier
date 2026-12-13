// Public `@atelier/engineering` preset built strictly on `@atelier/workflow`.
// Zero private runtime imports: stages, authority, guards, guidance, and YAML
// mutations are defined here in ordinary TypeScript.
import {
  type ActionContext,
  type ActionDiscoverContext,
  type Blocker,
  type ChangeContext,
  type Guard,
  type MergeRule,
  type ReviewAssessment,
  type ReviewGuidanceContext,
  type ReviewPointer,
  type ReviewRule,
  type RuleAdjustment,
  type WorkItem,
  type WorkQuery,
  type WorkflowDefinition,
  workflow,
} from "./workflow.ts"

export type EngineeringPreset = "default" | "latest"

export interface EngineeringOptions {
  readonly preset?: EngineeringPreset
  readonly kind?: string
  readonly kinds?: readonly string[]
  readonly reviewRules?: RuleAdjustment<ReviewRule>
  readonly mergeRules?: RuleAdjustment<MergeRule>
  readonly blockers?: (item: WorkItem, work: WorkQuery) => readonly Blocker[]
  readonly guidance?: (ctx: ReviewGuidanceContext) => readonly string[]
}

export interface ReviewInput {
  readonly commit?: unknown
  readonly verdict?: unknown
  readonly checked?: unknown
  readonly rationale?: unknown
  readonly omissions?: unknown
  readonly uncertainty?: unknown
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((v): v is string => typeof v === "string" && v.trim().length > 0).map((v) => v.trim())
}

function parseReviewInput(raw: Record<string, unknown>): {
  readonly commit: string
  readonly verdict: "approve" | "changes"
  readonly checked: readonly string[]
  readonly rationale: string
  readonly omissions: readonly string[]
  readonly uncertainty?: string
} {
  const verdict = raw.verdict === "changes" ? "changes" : "approve"
  return {
    commit: typeof raw.commit === "string" ? raw.commit.trim() : "",
    verdict,
    checked: asStringArray(raw.checked),
    rationale: typeof raw.rationale === "string" ? raw.rationale.trim() : "",
    omissions: asStringArray(raw.omissions),
    ...(typeof raw.uncertainty === "string" && raw.uncertainty.trim().length > 0 ? { uncertainty: raw.uncertainty.trim() } : {}),
  }
}

function implementersOf(item: WorkItem): readonly string[] {
  const list = new Set<string>()
  if (item.implementer) list.add(item.implementer)
  for (const imp of item.implementers ?? []) list.add(imp)
  return [...list]
}

export const independentReviewRule: ReviewRule = {
  id: "independent-review",
  description: "An implementer of an item cannot review their own change.",
  phase: "actor",
  check: (ctx) =>
    implementersOf(ctx.item).includes(ctx.actor)
      ? [`actor ${ctx.actor} is an implementer of ${ctx.item.id} and cannot review their own change.`]
      : [],
}

export const checkedRequiredRule: ReviewRule = {
  id: "checked-required",
  description: "A review must list at least one concrete check performed.",
  phase: "assessment",
  check: (ctx) =>
    ctx.assessment.checked.length > 0 ? [] : ["Review assessment must record at least one concrete item in `checked`."],
}

export const rationaleRequiredRule: ReviewRule = {
  id: "rationale-required",
  description: "A review must explain why the evidence convinced the reviewer.",
  phase: "assessment",
  check: (ctx) =>
    ctx.assessment.rationale.length > 0 ? [] : ["Review assessment must include a non-empty `rationale`."],
}

export const omissionsRequiredRule: ReviewRule = {
  id: "omissions-required",
  description: "Under the latest preset, a review must state deliberate omissions (or 'none').",
  phase: "assessment",
  guidance: () => ["Latest preset: state deliberate omissions in `omissions` (use [\"none\"] if nothing was skipped) and any remaining uncertainty."],
  check: (ctx) =>
    ctx.assessment.omissions.length > 0
      ? []
      : ["Latest preset requires explicit `omissions` (state what was not checked, or [\"none\"])."],
}

function isApprovalStale(item: WorkItem, change: ChangeContext): boolean {
  if (!item.reviewedCommit) return true
  if (change.reviewedCommitIsAncestor === false) return true
  if ((change.codePathsSinceReview?.length ?? 0) > 0) return true
  return false
}

export const approvedReviewFreshRule: MergeRule = {
  id: "approved-review-fresh",
  description: "Merge requires an approval targeting the branch's submitted revision with no later unreviewed code edits.",
  check: (ctx) => {
    if (!ctx.latestReview || ctx.latestReview.verdict !== "approve") {
      return ["Item has no approving review."]
    }
    if (!ctx.item.reviewedCommit) {
      return ["Item is missing reviewedCommit."]
    }
    if (ctx.latestReview.commit !== ctx.item.reviewedCommit) {
      return [
        `Latest approving review targets ${ctx.latestReview.commit}, which does not match reviewedCommit ${ctx.item.reviewedCommit}.`,
      ]
    }
    if (ctx.change.reviewedCommitIsAncestor === false) {
      return [
        `Reviewed commit ${ctx.item.reviewedCommit} is not an ancestor of branch head ${ctx.change.headCommit}; re-submit and re-review before merging.`,
      ]
    }
    const edited = ctx.change.codePathsSinceReview ?? []
    if (edited.length > 0) {
      return [
        `Stale approval: unreviewed code changed after reviewedCommit ${ctx.item.reviewedCommit} (${edited.join(", ")}); re-submit and re-review before merging.`,
      ]
    }
    return []
  },
}

const DEFAULT_REVIEW_RULES: readonly ReviewRule[] = [
  independentReviewRule,
  checkedRequiredRule,
  rationaleRequiredRule,
]

const LATEST_REVIEW_RULES: readonly ReviewRule[] = [
  independentReviewRule,
  checkedRequiredRule,
  rationaleRequiredRule,
  omissionsRequiredRule,
]

const DEFAULT_MERGE_RULES: readonly MergeRule[] = [approvedReviewFreshRule]

function resolveRules<R>(base: readonly R[], adjustment?: RuleAdjustment<R>): readonly R[] {
  if (!adjustment) return base
  if ("replace" in adjustment && adjustment.replace !== undefined) return [...adjustment.replace]
  return [...base, ...(adjustment.add ?? [])]
}

function explicitBlockers(item: WorkItem, work: WorkQuery): readonly Blocker[] {
  const blockers: Blocker[] = []
  for (const id of item.blockedBy ?? []) {
    const target = work.byId(id)
    if (!target) {
      blockers.push({ id, reason: `blocked by ${id} (not found)` })
    } else if (target.stage !== "done") {
      blockers.push({ id, reason: `blocked by ${id} (currently ${target.stage})` })
    }
  }
  return blockers
}

function toReviewGuard(rule: ReviewRule): Guard {
  return {
    id: rule.id,
    description: rule.description,
    scope: rule.phase === "actor" ? "discover" : "execute",
    check: (ctx) => {
      const parsed = parseReviewInput(ctx.input)
      return rule.check({
        item: ctx.item,
        actor: ctx.actor,
        change: ctx.change,
        work: ctx.work,
        verdict: parsed.verdict,
        assessment: parsed,
      })
    },
  }
}

function toMergeGuard(rule: MergeRule): Guard {
  return {
    id: rule.id,
    description: rule.description,
    scope: "discover",
    check: (ctx) =>
      rule.check({
        item: ctx.item,
        actor: ctx.actor,
        change: ctx.change,
        work: ctx.work,
        latestReview: ctx.latestReview,
      }),
  }
}

const commitMatchGuard: Guard = {
  id: "commit-match",
  description: "Review assessment must name the exact commit at the tip of the item's branch.",
  scope: "execute",
  check: (ctx) => {
    const commit = typeof ctx.input.commit === "string" ? ctx.input.commit.trim() : ""
    if (!commit) return ["Review assessment must include `commit` naming the exact revision examined."]
    if (commit !== ctx.change.headCommit) {
      return [`assessment targets ${commit}, but branch ${ctx.change.branch} is at ${ctx.change.headCommit}.`]
    }
    return []
  },
}

const verdictValidGuard: Guard = {
  id: "verdict-valid",
  description: "Verdict must be 'approve' or 'changes'.",
  scope: "execute",
  check: (ctx) => {
    const verdict = ctx.input.verdict
    return verdict === "approve" || verdict === "changes"
      ? []
      : [`verdict must be "approve" or "changes", got ${JSON.stringify(verdict)}.`]
  },
}

export function engineering(options: EngineeringOptions = {}): WorkflowDefinition {
  const preset: EngineeringPreset = options.preset ?? "default"
  const baseReviewRules = preset === "latest" ? LATEST_REVIEW_RULES : DEFAULT_REVIEW_RULES
  const activeReviewRules = resolveRules(baseReviewRules, options.reviewRules)
  const activeMergeRules = resolveRules(DEFAULT_MERGE_RULES, options.mergeRules)

  const computeBlockers = (item: WorkItem, work: WorkQuery): readonly Blocker[] => {
    const derived = options.blockers ? options.blockers(item, work) : []
    const seen = new Set<string>()
    const merged: Blocker[] = []
    for (const b of [...explicitBlockers(item, work), ...derived]) {
      const key = `${b.id}:${b.reason}`
      if (!seen.has(key)) {
        seen.add(key)
        merged.push(b)
      }
    }
    return merged
  }

  const presetReviewGuidance = (ctx: ActionDiscoverContext): readonly string[] => {
    const base =
      preset === "latest"
        ? [
            "Design-first review (procedure/design-first-review): before reading the report, frame the simplest change that meets the goal and name what you would challenge.",
            `Inspect commit ${ctx.change.headCommit} on branch ${ctx.change.branch}.`,
          ]
        : [
            "Check the change against the goal and reproduce any claim that could fail.",
            `Inspect commit ${ctx.change.headCommit} on branch ${ctx.change.branch}.`,
          ]
    const ruleLines = activeReviewRules.flatMap((r) => (r.guidance ? r.guidance(ctx) : []))
    const projectLines = options.guidance ? options.guidance(ctx) : []
    return [...base, ...ruleLines, ...projectLines]
  }

  return workflow({
    name: `engineering:${preset}`,
    kind: options.kind ?? "change",
    ...(options.kinds ? { kinds: options.kinds } : {}),
    initialStage: "open",
    terminalStages: ["done"],
    blockers: computeBlockers,
    metadata: {
      preset,
      reviewRuleIds: activeReviewRules.map((r) => r.id),
      mergeRuleIds: activeMergeRules.map((r) => r.id),
      reviewRulesMode: options.reviewRules
        ? "replace" in options.reviewRules && options.reviewRules.replace !== undefined
          ? "replace"
          : "add"
        : "preset",
    },
    actions: {
      claim: {
        description: "Claim an open item and start its branch.",
        from: "open",
        to: "building",
        git: "claim-branch",
        requires: [
          {
            id: "unblocked",
            description: "Item must have no unfinished blockers.",
            scope: "discover",
            check: (ctx) => computeBlockers(ctx.item, ctx.work).map((b) => b.reason),
          },
        ],
        apply: (ctx) => {
          const implementers = [...new Set([...implementersOf(ctx.item), ctx.actor])]
          return {
            item: {
              stage: "building",
              implementer: ctx.actor,
              implementers,
            },
            commitMessage: `claim ${ctx.item.id} (${ctx.actor})`,
          }
        },
      },

      submit: {
        description: "Submit the current branch for review.",
        from: ["building", "changes_requested", "approved"],
        to: "in_review",
        git: "commit-branch",
        by: (ctx) =>
          implementersOf(ctx.item).includes(ctx.actor)
            ? []
            : [`only an implementer of ${ctx.item.id} (${implementersOf(ctx.item).join(", ") || "none"}) may submit.`],
        requires: [
          {
            id: "submit-needed",
            description: "An approved item can only be re-submitted after its approval becomes stale.",
            scope: "discover",
            check: (ctx) =>
              ctx.item.stage === "approved" && !isApprovalStale(ctx.item, ctx.change)
                ? ["Item already has a fresh approval; merge it or commit code changes before re-submitting."]
                : [],
          },
          {
            id: "summary-required",
            description: "Submission must include a non-empty summary of what changed.",
            scope: "execute",
            check: (ctx) =>
              typeof ctx.input.summary === "string" && ctx.input.summary.trim().length > 0
                ? []
                : ["Submit input must include a non-empty `summary`."],
          },
        ],
        apply: (ctx) => ({
          item: {
            stage: "in_review",
            summary: String(ctx.input.summary).trim(),
            submittedCommit: ctx.change.headCommit,
          },
          commitMessage: `submit ${ctx.item.id} for review`,
        }),
      },

      review: {
        description: "Record a full assessment and verdict for the submitted revision.",
        from: "in_review",
        to: (ctx: ActionContext) => (ctx.input.verdict === "changes" ? "changes_requested" : "approved"),
        git: "commit-branch",
        guidance: presetReviewGuidance,
        requires: [
          verdictValidGuard,
          commitMatchGuard,
          ...activeReviewRules.map(toReviewGuard),
        ],
        apply: (ctx) => {
          const parsed = parseReviewInput(ctx.input)
          const round = (ctx.item.reviews?.length ?? 0) + 1
          const short = ctx.change.headCommit.slice(0, 7)
          const reviewId = `${round}-${short}`
          const relativePath = `.atelier/items/${ctx.item.id}/reviews/${reviewId}.yaml`
          const patchPath = ctx.change.codePatch ? `.atelier/items/${ctx.item.id}/reviews/${reviewId}.patch` : undefined
          const baseCommit = ctx.change.mergeBaseCommit ?? ctx.change.baseCommit
          const createdAt = new Date().toISOString()
          const assessment: ReviewAssessment = {
            id: reviewId,
            round,
            commit: parsed.commit,
            baseCommit,
            ...(ctx.change.codeBlobs ? { codeBlobs: ctx.change.codeBlobs } : {}),
            ...(patchPath ? { patchFile: patchPath } : {}),
            reviewer: ctx.actor,
            verdict: parsed.verdict,
            checked: parsed.checked,
            rationale: parsed.rationale,
            omissions: parsed.omissions,
            ...(parsed.uncertainty ? { uncertainty: parsed.uncertainty } : {}),
            createdAt,
          }
          const pointer: ReviewPointer = {
            id: reviewId,
            round,
            commit: parsed.commit,
            reviewer: ctx.actor,
            verdict: parsed.verdict,
            file: relativePath,
          }
          return {
            item: {
              stage: parsed.verdict === "changes" ? "changes_requested" : "approved",
              reviewedCommit: parsed.commit,
              reviews: [...(ctx.item.reviews ?? []), pointer],
            },
            sidecars: [
              {
                relativePath,
                content: assessment as unknown as Record<string, unknown>,
              },
              ...(patchPath && ctx.change.codePatch
                ? [{ relativePath: patchPath, content: ctx.change.codePatch }]
                : []),
            ],
            commitMessage: `review ${ctx.item.id} (${parsed.verdict} at ${short})`,
          }
        },
      },

      merge: {
        description: "Land an approved item onto the base branch.",
        from: "approved",
        to: "done",
        git: "merge-branch",
        requires: [
          {
            id: "unblocked",
            description: "Item must have no unfinished blockers before merge.",
            scope: "discover",
            check: (ctx) => computeBlockers(ctx.item, ctx.work).map((b) => b.reason),
          },
          ...activeMergeRules.map(toMergeGuard),
        ],
        apply: (ctx) => ({
          item: {
            stage: "done",
          },
          commitMessage: `merge ${ctx.item.id}`,
        }),
      },
    },
  })
}
