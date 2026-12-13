// Fixed-lifecycle engine: engineering stages and transitions are hardcoded in
// the runtime (`open -> building -> in_review -> changes_requested|approved -> done`),
// while the project configures presets, rules, blockers, and guidance through
// `@atelier/fixed`.
import type { FixedEngineeringConfig } from "../public/fixed.ts"
import type {
  Blocker,
  ChangeContext,
  MergeRule,
  ReviewAssessment,
  ReviewPointer,
  ReviewRule,
  RuleAdjustment,
  WorkItem,
  WorkQuery,
} from "../public/workflow.ts"
import type { ActionOffer, EngineContext, ExecutionResult, WorkflowEngine } from "./types.ts"

export const FIXED_STAGES = [
  "open",
  "building",
  "in_review",
  "changes_requested",
  "approved",
  "done",
] as const

const FIXED_ACTIONS = ["claim", "submit", "review", "merge"] as const
type FixedAction = (typeof FIXED_ACTIONS)[number]

function implementersOf(item: WorkItem): readonly string[] {
  const set = new Set<string>()
  if (item.implementer) set.add(item.implementer)
  for (const imp of item.implementers ?? []) set.add(imp)
  return [...set]
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((v): v is string => typeof v === "string" && v.trim().length > 0).map((v) => v.trim())
}

function parseReviewInput(raw: Record<string, unknown>) {
  const verdict: "approve" | "changes" = raw.verdict === "changes" ? "changes" : "approve"
  return {
    commit: typeof raw.commit === "string" ? raw.commit.trim() : "",
    verdict,
    checked: asStringArray(raw.checked),
    rationale: typeof raw.rationale === "string" ? raw.rationale.trim() : "",
    omissions: asStringArray(raw.omissions),
    ...(typeof raw.uncertainty === "string" && raw.uncertainty.trim().length > 0
      ? { uncertainty: raw.uncertainty.trim() }
      : {}),
  }
}

const BUILTIN_INDEPENDENT_REVIEW: ReviewRule = {
  id: "independent-review",
  description: "An implementer of an item cannot review their own change.",
  phase: "actor",
  check: (ctx) =>
    implementersOf(ctx.item).includes(ctx.actor)
      ? [`actor ${ctx.actor} is an implementer of ${ctx.item.id} and cannot review their own change.`]
      : [],
}

const BUILTIN_CHECKED_REQUIRED: ReviewRule = {
  id: "checked-required",
  description: "A review must list at least one concrete check performed.",
  phase: "assessment",
  check: (ctx) =>
    ctx.assessment.checked.length > 0 ? [] : ["Review assessment must record at least one concrete item in `checked`."],
}

const BUILTIN_RATIONALE_REQUIRED: ReviewRule = {
  id: "rationale-required",
  description: "A review must explain why the evidence convinced the reviewer.",
  phase: "assessment",
  check: (ctx) =>
    ctx.assessment.rationale.length > 0 ? [] : ["Review assessment must include a non-empty `rationale`."],
}

const BUILTIN_OMISSIONS_REQUIRED: ReviewRule = {
  id: "omissions-required",
  description: "Under the latest preset, a review must state deliberate omissions (or 'none').",
  phase: "assessment",
  guidance: () => [
    "Latest preset: state deliberate omissions in `omissions` (use [\"none\"] if nothing was skipped) and any remaining uncertainty.",
  ],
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

const BUILTIN_APPROVED_MERGE: MergeRule = {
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

function resolveRules<R>(base: readonly R[], adjustment?: RuleAdjustment<R>): readonly R[] {
  if (!adjustment) return base
  if ("replace" in adjustment && adjustment.replace !== undefined) return [...adjustment.replace]
  return [...base, ...(adjustment.add ?? [])]
}

export function createFixedEngine(config: FixedEngineeringConfig): WorkflowEngine {
  const preset = config.preset
  const baseReviewRules: readonly ReviewRule[] =
    preset === "latest"
      ? [BUILTIN_INDEPENDENT_REVIEW, BUILTIN_CHECKED_REQUIRED, BUILTIN_RATIONALE_REQUIRED, BUILTIN_OMISSIONS_REQUIRED]
      : [BUILTIN_INDEPENDENT_REVIEW, BUILTIN_CHECKED_REQUIRED, BUILTIN_RATIONALE_REQUIRED]
  const activeReviewRules = resolveRules(baseReviewRules, config.reviewRules)
  const activeMergeRules = resolveRules([BUILTIN_APPROVED_MERGE], config.mergeRules)

  const blockers = (item: WorkItem, work: WorkQuery): readonly Blocker[] => {
    const out: Blocker[] = []
    for (const id of item.blockedBy ?? []) {
      const target = work.byId(id)
      if (!target) out.push({ id, reason: `blocked by ${id} (not found)` })
      else if (target.stage !== "done") out.push({ id, reason: `blocked by ${id} (currently ${target.stage})` })
    }
    if (config.blockers) {
      for (const b of config.blockers(item, work)) {
        if (!out.some((x) => x.id === b.id && x.reason === b.reason)) out.push(b)
      }
    }
    return out
  }

  const reviewGuidance = (ctx: EngineContext): readonly string[] => {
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
    const projectLines = config.guidance ? config.guidance(ctx) : []
    return [...base, ...ruleLines, ...projectLines]
  }

  const discoverOne = (ctx: EngineContext, action: FixedAction): ActionOffer => {
    const latestReview = ctx.reviews.at(-1)
    switch (action) {
      case "claim": {
        const reasons: string[] = []
        if (ctx.item.stage !== "open") {
          reasons.push(`stage is ${ctx.item.stage}; claim requires stage open.`)
        }
        for (const b of blockers(ctx.item, ctx.work)) {
          reasons.push(`unblocked: ${b.reason}`)
        }
        return {
          action,
          description: "Claim an open item and start its branch.",
          allowed: reasons.length === 0,
          targetStages: ["building"],
          reasons,
          guidance: [],
          inputRules: [],
        }
      }
      case "submit": {
        const reasons: string[] = []
        if (ctx.item.stage !== "building" && ctx.item.stage !== "changes_requested" && ctx.item.stage !== "approved") {
          reasons.push(`stage is ${ctx.item.stage}; submit requires stage building, changes_requested, or approved.`)
        }
        if (ctx.item.stage === "approved" && !isApprovalStale(ctx.item, ctx.change)) {
          reasons.push("submit-needed: Item already has a fresh approval; merge it or commit code changes before re-submitting.")
        }
        const imps = implementersOf(ctx.item)
        if (!imps.includes(ctx.actor)) {
          reasons.push(`only an implementer of ${ctx.item.id} (${imps.join(", ") || "none"}) may submit.`)
        }
        return {
          action,
          description: "Submit the current branch for review.",
          allowed: reasons.length === 0,
          targetStages: ["in_review"],
          reasons,
          guidance: [],
          inputRules: [{ id: "summary-required", description: "Submission must include a non-empty summary of what changed." }],
        }
      }
      case "review": {
        const reasons: string[] = []
        if (ctx.item.stage !== "in_review") {
          reasons.push(`stage is ${ctx.item.stage}; review requires stage in_review.`)
        }
        const dummyAssessment = {
          commit: ctx.change.headCommit,
          verdict: "approve" as const,
          checked: [],
          rationale: "",
          omissions: [],
        }
        for (const rule of activeReviewRules) {
          if (rule.phase === "actor") {
            for (const msg of rule.check({
              item: ctx.item,
              actor: ctx.actor,
              change: ctx.change,
              work: ctx.work,
              verdict: "approve",
              assessment: dummyAssessment,
            })) {
              reasons.push(`${rule.id}: ${msg}`)
            }
          }
        }
        return {
          action,
          description: "Record a full assessment and verdict for the submitted revision.",
          allowed: reasons.length === 0,
          targetStages: ["approved", "changes_requested"],
          reasons,
          guidance: reviewGuidance(ctx),
          inputRules: [
            { id: "verdict-valid", description: "Verdict must be 'approve' or 'changes'." },
            { id: "commit-match", description: "Review assessment must name the exact commit at the tip of the item's branch." },
            ...activeReviewRules
              .filter((r) => r.phase !== "actor")
              .map((r) => ({ id: r.id, description: r.description })),
          ],
        }
      }
      case "merge": {
        const reasons: string[] = []
        if (ctx.item.stage !== "approved") {
          reasons.push(`stage is ${ctx.item.stage}; merge requires stage approved.`)
        }
        for (const b of blockers(ctx.item, ctx.work)) {
          reasons.push(`unblocked: ${b.reason}`)
        }
        for (const rule of activeMergeRules) {
          for (const msg of rule.check({
            item: ctx.item,
            actor: ctx.actor,
            change: ctx.change,
            work: ctx.work,
            latestReview,
          })) {
            reasons.push(`${rule.id}: ${msg}`)
          }
        }
        return {
          action,
          description: "Land an approved item onto the base branch.",
          allowed: reasons.length === 0,
          targetStages: ["done"],
          reasons,
          guidance: [],
          inputRules: [],
        }
      }
    }
  }

  return {
    design: "fixed",
    name: `fixed:${preset}`,
    metadata: {
      preset,
      stages: FIXED_STAGES,
      reviewRuleIds: activeReviewRules.map((r) => r.id),
      mergeRuleIds: activeMergeRules.map((r) => r.id),
      reviewRulesMode: config.reviewRules
        ? "replace" in config.reviewRules && config.reviewRules.replace !== undefined
          ? "replace"
          : "add"
        : "preset",
    },
    blockers,
    discover(ctx) {
      return FIXED_ACTIONS.map((a) => discoverOne(ctx, a))
    },
    execute(ctx, action, input): ExecutionResult {
      if (!(FIXED_ACTIONS as readonly string[]).includes(action)) {
        return {
          ok: false,
          reasons: [`unknown action ${JSON.stringify(action)}; fixed lifecycle actions are ${FIXED_ACTIONS.join(", ")}.`],
        }
      }
      const offer = discoverOne(ctx, action as FixedAction)
      const reasons = [...offer.reasons]

      switch (action as FixedAction) {
        case "claim": {
          if (reasons.length) return { ok: false, reasons }
          const implementers = [...new Set([...implementersOf(ctx.item), ctx.actor])]
          return {
            ok: true,
            git: "claim-branch",
            nextStage: "building",
            patch: {
              item: { stage: "building", implementer: ctx.actor, implementers },
              commitMessage: `claim ${ctx.item.id} (${ctx.actor})`,
            },
          }
        }
        case "submit": {
          const summary = typeof input.summary === "string" ? input.summary.trim() : ""
          if (!summary) reasons.push("summary-required: Submit input must include a non-empty `summary`.")
          if (reasons.length) return { ok: false, reasons }
          return {
            ok: true,
            git: "commit-branch",
            nextStage: "in_review",
            patch: {
              item: {
                stage: "in_review",
                summary,
                submittedCommit: ctx.change.headCommit,
              },
              commitMessage: `submit ${ctx.item.id} for review`,
            },
          }
        }
        case "review": {
          if (input.verdict !== "approve" && input.verdict !== "changes") {
            reasons.push(`verdict-valid: verdict must be "approve" or "changes", got ${JSON.stringify(input.verdict)}.`)
          }
          const parsed = parseReviewInput(input)
          if (!parsed.commit) {
            reasons.push("commit-match: Review assessment must include `commit` naming the exact revision examined.")
          } else if (parsed.commit !== ctx.change.headCommit) {
            reasons.push(
              `commit-match: assessment targets ${parsed.commit}, but branch ${ctx.change.branch} is at ${ctx.change.headCommit}.`,
            )
          }
          for (const rule of activeReviewRules) {
            if (rule.phase === "actor") continue // already checked in offer.reasons
            for (const msg of rule.check({
              item: ctx.item,
              actor: ctx.actor,
              change: ctx.change,
              work: ctx.work,
              verdict: parsed.verdict,
              assessment: parsed,
            })) {
              reasons.push(`${rule.id}: ${msg}`)
            }
          }
          if (reasons.length) return { ok: false, reasons }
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
          const nextStage = parsed.verdict === "changes" ? "changes_requested" : "approved"
          return {
            ok: true,
            git: "commit-branch",
            nextStage,
            patch: {
              item: {
                stage: nextStage,
                reviewedCommit: parsed.commit,
                reviews: [...(ctx.item.reviews ?? []), pointer],
              },
              sidecars: [
                { relativePath, content: assessment as unknown as Record<string, unknown> },
                ...(patchPath && ctx.change.codePatch
                  ? [{ relativePath: patchPath, content: ctx.change.codePatch }]
                  : []),
              ],
              commitMessage: `review ${ctx.item.id} (${parsed.verdict} at ${short})`,
            },
          }
        }
        case "merge": {
          if (reasons.length) return { ok: false, reasons }
          return {
            ok: true,
            git: "merge-branch",
            nextStage: "done",
            patch: {
              item: { stage: "done" },
              commitMessage: `merge ${ctx.item.id}`,
            },
          }
        }
      }
    },
  }
}
