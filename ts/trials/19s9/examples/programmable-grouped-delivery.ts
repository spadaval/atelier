// Programmable workflow extending `@atelier/engineering` with three project
// policies exercised in atelier-19s9:
// 1. Derived `requiredFor` blockers (rewrite replay).
// 2. Round-cap lead ruling (`rule` action) after 3 changes_requested rounds.
// 3. Grouped delivery (`deliver` action) updating multiple items with distinct
//    outcomes, plus post-delivery asset fitness (`reverify` action) that detects
//    later asset drift without undoing the landed delivery.
import { approvedReviewFreshRule, engineering } from "@atelier/engineering"
import { type ActionDefinition, type RelatedItemPatch, workflow } from "@atelier/workflow"
import { derivedRequiredForBlockers } from "./rules/blockers"

const base = engineering({
  preset: "latest",
  blockers: derivedRequiredForBlockers,
})

const ROUND_CAP = 3

interface ContributionInput {
  readonly id: string
  readonly outcome: "done" | "partial"
  readonly note: string
}

function parseContributions(raw: unknown): ContributionInput[] {
  if (!Array.isArray(raw)) return []
  const out: ContributionInput[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue
    const e = entry as Record<string, unknown>
    const id = typeof e.id === "string" ? e.id.trim() : ""
    const outcome = e.outcome === "done" || e.outcome === "partial" ? e.outcome : undefined
    const note = typeof e.note === "string" ? e.note.trim() : ""
    if (id && outcome && note) out.push({ id, outcome, note })
  }
  return out
}

const baseSubmit = base.actions.submit!

const submitWithRoundCap: ActionDefinition = {
  ...baseSubmit,
  requires: [
    ...(baseSubmit.requires ?? []),
    {
      id: "round-cap-ruling",
      description: "After 3 review rounds requesting changes, re-submission waits on a lead ruling.",
      scope: "discover",
      check: (ctx) => {
        if (ctx.item.stage !== "changes_requested") return []
        const rounds = ctx.item.reviews?.length ?? 0
        const ruledAtRound = typeof ctx.item.fields?.leadRulingRound === "number" ? ctx.item.fields.leadRulingRound : 0
        if (rounds >= ROUND_CAP && ruledAtRound < rounds) {
          return [
            `round cap (${rounds}/${ROUND_CAP}) reached on ${ctx.item.id}; lead must run \`rule\` before round ${rounds + 1} may be submitted.`,
          ]
        }
        return []
      },
    },
  ],
}

const ruleAction: ActionDefinition = {
  description: "Record the mission lead's ruling at the review round cap.",
  from: "changes_requested",
  to: "changes_requested",
  git: "commit-branch",
  by: (ctx) => (ctx.actor.startsWith("lead:") ? [] : [`only a lead (lead:*) may record a round-cap ruling; got ${ctx.actor}.`]),
  requires: [
    {
      id: "round-cap-reached",
      description: "Lead ruling applies once an item has reached the review round cap.",
      scope: "discover",
      check: (ctx) => {
        const rounds = ctx.item.reviews?.length ?? 0
        return rounds >= ROUND_CAP ? [] : [`item has only ${rounds} review round(s); round cap is ${ROUND_CAP}.`]
      },
    },
    {
      id: "ruling-required",
      description: "Lead ruling must state the decision and any enabler item filed.",
      scope: "execute",
      check: (ctx) =>
        typeof ctx.input.ruling === "string" && ctx.input.ruling.trim().length > 0
          ? []
          : ["Input must include a non-empty `ruling`."],
    },
  ],
  apply: (ctx) => {
    const round = ctx.item.reviews?.length ?? 0
    const enabler = typeof ctx.input.enabler === "string" ? ctx.input.enabler.trim() : undefined
    return {
      item: {
        stage: "changes_requested",
        fields: {
          leadRuling: String(ctx.input.ruling).trim(),
          leadRulingBy: ctx.actor,
          leadRulingRound: round,
          ...(enabler ? { leadRulingEnabler: enabler } : {}),
        },
      },
      commitMessage: `rule ${ctx.item.id} at round ${round}`,
    }
  },
}

const deliverAction: ActionDefinition = {
  description: "Land one approved delivery contributing to multiple items with distinct results and optional asset verification.",
  from: "approved",
  to: "done",
  git: "merge-branch",
  requires: [
    {
      id: "unblocked",
      description: "Primary item must have no unfinished blockers.",
      scope: "discover",
      check: (ctx) => (base.blockers ? base.blockers(ctx.item, ctx.work).map((b) => b.reason) : []),
    },
    {
      id: approvedReviewFreshRule.id,
      description: approvedReviewFreshRule.description,
      scope: "discover",
      check: (ctx) =>
        approvedReviewFreshRule.check({
          item: ctx.item,
          actor: ctx.actor,
          change: ctx.change,
          work: ctx.work,
          latestReview: ctx.latestReview,
        }),
    },
    {
      id: "delivery-input",
      description: "Grouped delivery must name a deliveryId and at least one item contribution.",
      scope: "execute",
      check: (ctx) => {
        const errors: string[] = []
        if (typeof ctx.input.deliveryId !== "string" || !ctx.input.deliveryId.trim()) {
          errors.push("Input must include a non-empty `deliveryId`.")
        }
        if (parseContributions(ctx.input.contributions).length === 0) {
          errors.push("Input must include at least one valid entry in `contributions`.")
        }
        return errors
      },
    },
  ],
  apply: (ctx) => {
    const deliveryId = String(ctx.input.deliveryId).trim()
    const contributions = parseContributions(ctx.input.contributions)
    const assetPath = typeof ctx.input.assetPath === "string" ? ctx.input.assetPath.trim() : undefined
    // Read the candidate revision's asset blob being landed in this delivery.
    const assetBlob = assetPath ? ctx.change.blobHash?.(assetPath) : undefined
    const relatedItems: RelatedItemPatch[] = []

    for (const c of contributions) {
      if (c.id === ctx.item.id) continue
      const existing = ctx.work.byId(c.id)
      const prevDeliveries = Array.isArray(existing?.fields?.deliveries) ? existing.fields.deliveries : []
      relatedItems.push({
        id: c.id,
        patch: {
          stage: c.outcome === "done" ? "done" : existing?.stage === "open" ? "building" : (existing?.stage ?? "building"),
          fields: {
            deliveries: [
              ...prevDeliveries,
              {
                deliveryId,
                outcome: c.outcome,
                note: c.note,
                reviewedCommit: ctx.item.reviewedCommit,
              },
            ],
          },
        },
      })
    }

    const primaryNote = contributions.find((c) => c.id === ctx.item.id)?.note ?? "delivered"
    return {
      item: {
        stage: "done",
        fields: {
          deliveryId,
          deliveryOutcome: "done",
          deliveryNote: primaryNote,
          ...(assetPath && assetBlob
            ? {
                assetPath,
                verifiedAssetBlob: assetBlob,
                assetFitness: "fit",
              }
            : {}),
        },
      },
      relatedItems,
      sidecars: [
        {
          relativePath: `.atelier/deliveries/${deliveryId}.yaml`,
          content: {
            id: deliveryId,
            primaryItem: ctx.item.id,
            branch: ctx.change.branch,
            reviewedCommit: ctx.item.reviewedCommit,
            codePaths: ctx.change.codePaths,
            contributions,
            ...(assetPath && assetBlob ? { assetPath, verifiedAssetBlob: assetBlob } : {}),
            recordedBy: ctx.actor,
          },
        },
      ],
      commitMessage: `deliver ${deliveryId} (${ctx.item.id})`,
    }
  },
}

const reverifyAction: ActionDefinition = {
  description: "Re-verify an asset linked to a landed delivery against the latest fetched accepted base and publish the verdict.",
  from: "done",
  to: "done",
  git: "merge-branch",
  requires: [
    {
      id: "records-only",
      description: "Reverification may publish records only. Submit code changes separately for review.",
      scope: "discover",
      check: ({ change }) => change.codePaths.length
        ? [`Submit these changes for review before reverifying: ${change.codePaths.join(", ")}.`]
        : [],
    },
    {
      id: "asset-stale",
      description: "Reverification is only allowed when the linked asset on the accepted base differs from verifiedAssetBlob.",
      scope: "discover",
      check: (ctx) => {
        const assetPath = typeof ctx.item.fields?.assetPath === "string" ? ctx.item.fields.assetPath : undefined
        const verified = typeof ctx.item.fields?.verifiedAssetBlob === "string" ? ctx.item.fields.verifiedAssetBlob : undefined
        if (!assetPath || !verified) {
          return ["Item has no linked asset verification record."]
        }
        const baseRef = ctx.change.acceptedBaseRef ?? "base"
        const baseCommit = (ctx.change.acceptedBaseCommit ?? ctx.change.baseCommit).slice(0, 12)
        if (!ctx.change.acceptedBaseBlobHash) {
          return [
            `Asset freshness unknown: acceptedBaseBlobHash is unavailable for ${assetPath} (decision read from ${ctx.change.branch} @ ${ctx.change.headCommit.slice(0, 12)}).`,
          ]
        }
        const current = ctx.change.acceptedBaseBlobHash(assetPath)
        if (!current) {
          return [
            `Asset freshness unknown: linked asset ${assetPath} is missing at accepted base ${baseRef} @ ${baseCommit}.`,
          ]
        }
        if (current === verified) {
          return [
            `Asset ${assetPath} is still fit at accepted base ${baseRef} @ ${baseCommit} (blob ${verified.slice(0, 12)}).`,
          ]
        }
        return []
      },
    },
    {
      id: "fitness-verdict",
      description: "Reverification must record a verdict ('fit' or 'unfit') and rationale.",
      scope: "execute",
      check: (ctx) => {
        const errs: string[] = []
        if (ctx.input.verdict !== "fit" && ctx.input.verdict !== "unfit") {
          errs.push("Input `verdict` must be 'fit' or 'unfit'.")
        }
        if (typeof ctx.input.rationale !== "string" || !ctx.input.rationale.trim()) {
          errs.push("Input must include a non-empty `rationale`.")
        }
        return errs
      },
    },
  ],
  guidance: (ctx) => {
    const assetPath = typeof ctx.item.fields?.assetPath === "string" ? ctx.item.fields.assetPath : ""
    const verified = typeof ctx.item.fields?.verifiedAssetBlob === "string" ? ctx.item.fields.verifiedAssetBlob : ""
    if (!assetPath || !verified) return []
    const baseRef = ctx.change.acceptedBaseRef ?? "base"
    const baseCommit = (ctx.change.acceptedBaseCommit ?? ctx.change.baseCommit).slice(0, 12)
    const decisionSource = `${ctx.change.branch} @ ${ctx.change.headCommit.slice(0, 12)}`
    const current = ctx.change.acceptedBaseBlobHash?.(assetPath)
    if (!current) {
      return [
        `Asset freshness unknown for ${assetPath} (decision read from ${decisionSource}; accepted base ${baseRef} @ ${baseCommit} has no readable blob).`,
      ]
    }
    if (current !== verified) {
      return [
        `Decision read from ${decisionSource}; asset ${assetPath} on accepted base ${baseRef} @ ${baseCommit} drifted (${verified.slice(0, 12)} -> ${current.slice(0, 12)}); delivery ${String(ctx.item.fields?.deliveryId ?? "")} remains done, but asset fitness is stale.`,
      ]
    }
    return []
  },
  apply: (ctx) => {
    const assetPath = String(ctx.item.fields?.assetPath ?? "")
    const previousBlob = String(ctx.item.fields?.verifiedAssetBlob ?? "")
    const baseRef = ctx.change.acceptedBaseRef ?? "base"
    const baseCommit = ctx.change.acceptedBaseCommit ?? ctx.change.baseCommit
    const current = ctx.change.acceptedBaseBlobHash?.(assetPath) ?? ""
    const verdict = ctx.input.verdict === "fit" ? "fit" : "unfit"
    const rationale = String(ctx.input.rationale).trim()
    const count = (typeof ctx.item.fields?.reverifyCount === "number" ? ctx.item.fields.reverifyCount : 0) + 1
    const sidecarPath = `.atelier/items/${ctx.item.id}/reverify/${count}-${current.slice(0, 7)}.yaml`
    return {
      item: {
        stage: "done",
        fields: {
          assetFitness: verdict,
          ...(verdict === "fit" ? { verifiedAssetBlob: current } : { staleAssetBlob: current }),
          assetVerifiedBaseCommit: baseCommit,
          assetRationale: rationale,
          assetVerifiedBy: ctx.actor,
          reverifyCount: count,
        },
      },
      sidecars: [
        {
          relativePath: sidecarPath,
          content: {
            round: count,
            assetPath,
            previousBlob,
            currentBlob: current,
            acceptedBaseRef: baseRef,
            acceptedBaseCommit: baseCommit,
            verdict,
            rationale,
            reviewer: ctx.actor,
          },
        },
      ],
      commitMessage: `reverify ${ctx.item.id} (${verdict} at ${current.slice(0, 12)})`,
    }
  },
}

export default workflow({
  name: "engineering:19s9-grouped-delivery",
  kind: base.kind,
  initialStage: base.initialStage,
  terminalStages: base.terminalStages,
  blockers: base.blockers,
  metadata: {
    ...(base.metadata ?? {}),
    extensions: ["round-cap-ruling", "grouped-delivery", "asset-fitness"],
  },
  actions: {
    ...base.actions,
    submit: submitWithRoundCap,
    rule: ruleAction,
    deliver: deliverAction,
    reverify: reverifyAction,
  },
})
