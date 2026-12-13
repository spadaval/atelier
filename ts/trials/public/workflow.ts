// Public API for `@atelier/workflow`.
// Zero internal runtime, Bun, or Effect dependencies so external projects can
// typecheck strictly against these imports alone.

export interface ReviewPointer {
  readonly id: string
  readonly round: number
  readonly commit: string
  readonly reviewer: string
  readonly verdict: "approve" | "changes"
  readonly file: string
}

export interface ReviewAssessment {
  readonly id: string
  readonly round: number
  readonly commit: string
  readonly baseCommit?: string
  readonly codeBlobs?: Readonly<Record<string, string | null>>
  readonly patchFile?: string
  readonly reviewer: string
  readonly verdict: "approve" | "changes"
  readonly checked: readonly string[]
  readonly rationale: string
  readonly omissions: readonly string[]
  readonly uncertainty?: string
  readonly createdAt: string
}

export interface WorkItem {
  readonly id: string
  readonly kind: string
  readonly stage: string
  readonly title: string
  readonly goal: string
  readonly mission?: string
  readonly implementer?: string
  readonly implementers?: readonly string[]
  readonly blockedBy?: readonly string[]
  readonly requiredFor?: string | readonly string[]
  readonly summary?: string
  readonly submittedCommit?: string
  readonly reviewedCommit?: string
  readonly reviews?: readonly ReviewPointer[]
  readonly fields?: Readonly<Record<string, unknown>>
}

export interface ChangeContext {
  readonly branch: string
  readonly baseCommit: string
  readonly mergeBaseCommit?: string
  readonly acceptedBaseRef?: string
  readonly acceptedBaseCommit?: string
  readonly headCommit: string
  readonly paths: readonly string[]
  readonly codePaths: readonly string[]
  readonly codeBlobs?: Readonly<Record<string, string | null>>
  readonly codePatch?: string
  readonly reviewedCommit?: string
  readonly reviewedCommitIsAncestor?: boolean
  readonly pathsSinceReview?: readonly string[]
  readonly codePathsSinceReview?: readonly string[]
  /** Git blob ID at the candidate revision (`headCommit`). */
  readonly blobHash?: (path: string) => string | undefined
  /** Git blob ID at the current accepted base (`acceptedBaseCommit`, pinned on `--at` reads). */
  readonly acceptedBaseBlobHash?: (path: string) => string | undefined
  /** Read a UTF-8 file from the item's evaluated/candidate Git revision (`headCommit`), if present. */
  readonly readFile?: (repoPath: string) => string | undefined
  /** Read a UTF-8 file from the repository's current accepted base revision (`acceptedBaseCommit`), if present. */
  readonly readAcceptedBaseFile?: (repoPath: string) => string | undefined
}

export interface WorkQuery {
  readonly all: () => readonly WorkItem[]
  readonly byId: (id: string) => WorkItem | undefined
  readonly inMission: (mission: string | undefined) => readonly WorkItem[]
}

export interface Blocker {
  readonly id: string
  readonly reason: string
}

export interface ReviewGuidanceContext {
  readonly item: WorkItem
  readonly actor: string
  readonly change: ChangeContext
  readonly work: WorkQuery
}

export interface ReviewRuleContext extends ReviewGuidanceContext {
  readonly verdict: "approve" | "changes"
  readonly assessment: {
    readonly commit: string
    readonly verdict: "approve" | "changes"
    readonly checked: readonly string[]
    readonly rationale: string
    readonly omissions: readonly string[]
    readonly uncertainty?: string
  }
}

export interface ReviewRule {
  readonly id: string
  readonly description: string
  /**
   * "actor": checked during both action discovery and execution (for example,
   * whether this actor may review the item at all).
   * "assessment" (default): checked against the submitted assessment on execute
   * and advertised as a requirement during discovery.
   */
  readonly phase?: "actor" | "assessment"
  readonly guidance?: (ctx: ReviewGuidanceContext) => readonly string[]
  readonly check: (ctx: ReviewRuleContext) => readonly string[]
}

export interface MergeRuleContext {
  readonly item: WorkItem
  readonly actor: string
  readonly change: ChangeContext
  readonly work: WorkQuery
  readonly latestReview?: ReviewAssessment
}

export interface MergeRule {
  readonly id: string
  readonly description: string
  readonly check: (ctx: MergeRuleContext) => readonly string[]
}

export type RuleAdjustment<R> =
  | { readonly add: readonly R[]; readonly replace?: never }
  | { readonly replace: readonly R[]; readonly add?: never }

export type GitEffect = "claim-branch" | "commit-branch" | "merge-branch"

export interface SidecarWrite {
  readonly relativePath: string
  readonly content: Record<string, unknown> | string
}

export interface RelatedItemPatch {
  readonly id: string
  readonly patch: Partial<WorkItem>
}

export interface ActionPatch {
  readonly item: Partial<WorkItem>
  readonly relatedItems?: readonly RelatedItemPatch[]
  readonly sidecars?: readonly SidecarWrite[]
  readonly commitMessage: string
}

export interface ActionDiscoverContext {
  readonly item: WorkItem
  readonly actor: string
  readonly change: ChangeContext
  readonly work: WorkQuery
  readonly latestReview?: ReviewAssessment
  readonly reviews: readonly ReviewAssessment[]
}

export interface ActionContext<TInput = Record<string, unknown>> extends ActionDiscoverContext {
  readonly input: TInput
}

export interface Guard<TInput = Record<string, unknown>> {
  readonly id: string
  readonly description: string
  /**
   * "discover": checked during discovery and execution (state/actor/blocker preconditions).
   * "execute": checked only when input is supplied; listed as a requirement during discovery.
   */
  readonly scope: "discover" | "execute"
  readonly check: (ctx: ActionContext<TInput>) => readonly string[]
}

export interface ActionDefinition<TInput = Record<string, unknown>> {
  readonly description: string
  readonly from: string | readonly string[]
  readonly to?: string | ((ctx: ActionContext<TInput>) => string)
  readonly git: GitEffect
  readonly by?: (ctx: ActionDiscoverContext) => readonly string[]
  readonly requires?: readonly Guard<TInput>[]
  readonly guidance?: (ctx: ActionDiscoverContext) => readonly string[]
  readonly apply: (ctx: ActionContext<TInput>) => ActionPatch
}

export interface WorkflowDefinition {
  readonly __design: "programmable"
  readonly name: string
  readonly kind: string
  readonly kinds?: readonly string[]
  readonly initialStage: string
  readonly terminalStages: readonly string[]
  readonly actions: Readonly<Record<string, ActionDefinition<Record<string, unknown>>>>
  readonly blockers?: (item: WorkItem, work: WorkQuery) => readonly Blocker[]
  readonly metadata?: Readonly<Record<string, unknown>>
}

export interface ProjectDefinition {
  readonly __design: "programmable-project"
  readonly workflows: readonly WorkflowDefinition[]
}

export function workflow(spec: Omit<WorkflowDefinition, "__design">): WorkflowDefinition {
  return {
    __design: "programmable",
    ...spec,
  }
}

export function project(spec: { readonly workflows: readonly WorkflowDefinition[] }): ProjectDefinition {
  return {
    __design: "programmable-project",
    workflows: spec.workflows,
  }
}

export function defineReviewRule(rule: ReviewRule): ReviewRule {
  return rule
}

export function defineMergeRule(rule: MergeRule): MergeRule {
  return rule
}

export type FreshnessStatus = "fresh" | "stale" | "unknown"

export interface FreshnessAssessment {
  readonly status: FreshnessStatus
  readonly reason: string
  readonly determinedBy?: string
}

export interface DecisionRuleContext<TSubject = unknown> {
  readonly item: WorkItem
  readonly actor: string
  readonly subject: TSubject
  readonly revision: string
  readonly freshness: FreshnessAssessment
  readonly input: Readonly<Record<string, unknown>>
  readonly change: ChangeContext
  readonly work: WorkQuery
}

export interface DecisionRule<TSubject = unknown> {
  readonly id: string
  readonly description: string
  readonly check: (ctx: DecisionRuleContext<TSubject>) => readonly string[]
}

export interface DecisionOptions<TSubject = unknown> {
  readonly name?: string
  readonly kind: string
  readonly subject: (item: WorkItem, ctx: ActionDiscoverContext) => TSubject
  readonly revision: (subject: TSubject, item: WorkItem) => string
  readonly subjectSource?: (subject: TSubject, ctx: ActionDiscoverContext) => string
  readonly freshness?: (
    subject: TSubject,
    recordedRevision: string | undefined,
    item: WorkItem,
    ctx: ActionDiscoverContext,
  ) => FreshnessAssessment
  readonly open?: (subject: TSubject, item: WorkItem) => string | undefined
  readonly decideBy: string | ((item: WorkItem, subject: TSubject) => string | readonly string[])
  readonly rules?: readonly DecisionRule<TSubject>[]
  readonly strictFreshness?: boolean
}

function normalizeRoles(roles: string | readonly string[]): readonly string[] {
  return typeof roles === "string" ? [roles] : roles
}

function actorMatchesRole(actor: string, allowed: readonly string[]): boolean {
  return allowed.some((role) => actor === role || actor.startsWith(`${role}:`))
}

function sanitizeIdPart(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9._-]/g, "-").slice(0, 16) || "rev"
}

/**
 * Generic, domain-agnostic revision-bound decision workflow built strictly on
 * `workflow(...)`. Tracks a subject's current revision, freshness (`fresh`,
 * `stale`, or `unknown`), an optional link into the owning application, and
 * durable decision history in sidecar YAML files.
 */
export function decision<TSubject = unknown>(options: DecisionOptions<TSubject>): WorkflowDefinition {
  const evaluate = (ctx: ActionDiscoverContext) => {
    const subj = options.subject(ctx.item, ctx)
    const rev = options.revision(subj, ctx.item)
    const fields = ctx.item.fields ?? {}
    const decidedRevision = typeof fields.decidedRevision === "string" ? fields.decidedRevision : undefined
    const freshness: FreshnessAssessment = options.freshness
      ? options.freshness(subj, decidedRevision, ctx.item, ctx)
      : !decidedRevision
        ? { status: "stale", reason: "No decision recorded yet for this subject.", determinedBy: "workflow:decision" }
        : decidedRevision === rev
          ? {
              status: "fresh",
              reason: `Decision matches current revision ${rev}.`,
              determinedBy: "workflow:decision",
            }
          : {
              status: "stale",
              reason: `Recorded decision targeted ${decidedRevision}, but live revision is ${rev}.`,
              determinedBy: "workflow:decision",
            }
    const openLink = options.open ? options.open(subj, ctx.item) : undefined
    const subjectSource = options.subjectSource ? options.subjectSource(subj, ctx) : undefined
    const allowedRoles = normalizeRoles(
      typeof options.decideBy === "function" ? options.decideBy(ctx.item, subj) : options.decideBy,
    )
    return { subj, rev, decidedRevision, freshness, openLink, subjectSource, allowedRoles }
  }

  return workflow({
    name: options.name ?? `decision:${options.kind}`,
    kind: options.kind,
    initialStage: "open",
    terminalStages: ["decided"],
    metadata: {
      pattern: "decision",
      strictFreshness: Boolean(options.strictFreshness),
    },
    actions: {
      decide: {
        description: "Record an authoritative decision against the subject's current revision.",
        from: ["open", "decided"],
        to: "decided",
        git: "commit-branch",
        by: (ctx) => {
          const { allowedRoles } = evaluate(ctx)
          return actorMatchesRole(ctx.actor, allowedRoles)
            ? []
            : [`actor ${ctx.actor} is not authorized; requires ${allowedRoles.join(" or ")}.`]
        },
        guidance: (ctx) => {
          const { rev, decidedRevision, freshness, openLink, subjectSource, allowedRoles } = evaluate(ctx)
          const lines = [
            `Authorized decider: ${allowedRoles.join(" or ")}`,
            `Current subject revision: ${rev}`,
            ...(subjectSource
              ? [
                  `Subject source: ${subjectSource} (decision record from ${ctx.change.branch} @ ${ctx.change.headCommit.slice(0, 12)})`,
                ]
              : []),
            `Freshness: ${freshness.status} (${freshness.reason})${freshness.determinedBy ? ` [by ${freshness.determinedBy}]` : ""}`,
          ]
          if (decidedRevision) lines.push(`Previous decided revision: ${decidedRevision}`)
          if (openLink) lines.push(`Open in owning app: ${openLink}`)
          return lines
        },
        requires: [
          {
            id: "revision-match",
            description: "Decision input must name the subject's current revision.",
            scope: "execute",
            check: (ctx) => {
              const { rev } = evaluate(ctx)
              const target = typeof ctx.input.revision === "string" ? ctx.input.revision.trim() : ""
              if (!target) return ["Decision input must include `revision` naming the exact subject version judged."]
              if (target !== rev) {
                return [`stale decision: input targeted revision ${target}, but current revision is ${rev}.`]
              }
              return []
            },
          },
          {
            id: "choice-and-rationale",
            description: "Decision must record a non-empty `choice` and `rationale`.",
            scope: "execute",
            check: (ctx) => {
              const errs: string[] = []
              if (typeof ctx.input.choice !== "string" || !ctx.input.choice.trim()) {
                errs.push("Decision input must include a non-empty `choice`.")
              }
              if (typeof ctx.input.rationale !== "string" || !ctx.input.rationale.trim()) {
                errs.push("Decision input must include a non-empty `rationale`.")
              }
              return errs
            },
          },
          ...(options.strictFreshness
            ? [
                {
                  id: "freshness-known",
                  description: "Strict freshness policy refuses decisions when subject freshness is unknown.",
                  scope: "execute" as const,
                  check: (ctx: ActionContext) => {
                    const { freshness } = evaluate(ctx)
                    return freshness.status === "unknown"
                      ? [`freshness is unknown (${freshness.reason}); resolve untracked inputs before deciding.`]
                      : []
                  },
                },
              ]
            : []),
          ...(options.rules ?? []).map((rule) => ({
            id: rule.id,
            description: rule.description,
            scope: "execute" as const,
            check: (ctx: ActionContext) => {
              const { subj, rev, freshness } = evaluate(ctx)
              return rule.check({
                item: ctx.item,
                actor: ctx.actor,
                subject: subj,
                revision: rev,
                freshness,
                input: ctx.input,
                change: ctx.change,
                work: ctx.work,
              })
            },
          })),
        ],
        apply: (ctx) => {
          const { rev, openLink, freshness } = evaluate(ctx)
          const existingFields = ctx.item.fields ?? {}
          const priorHistory = Array.isArray(existingFields.decisions)
            ? (existingFields.decisions as readonly Record<string, unknown>[])
            : []
          const round = priorHistory.length + 1
          const decisionId = `${round}-${sanitizeIdPart(rev)}`
          const relativePath = `.atelier/items/${ctx.item.id}/decisions/${decisionId}.yaml`
          const choice = String(ctx.input.choice).trim()
          const rationale = String(ctx.input.rationale).trim()
          const channel = ctx.input.channel === "relayed" ? "relayed" : "direct"
          const relayedBy = typeof ctx.input.relayedBy === "string" ? ctx.input.relayedBy.trim() : undefined
          const attributedTo = typeof ctx.input.attributedTo === "string" ? ctx.input.attributedTo.trim() : undefined
          const record: Record<string, unknown> = {
            id: decisionId,
            round,
            revision: rev,
            choice,
            rationale,
            decidedBy: ctx.actor,
            channel,
            ...(relayedBy ? { relayedBy } : {}),
            ...(attributedTo ? { attributedTo } : {}),
            ...(openLink ? { link: openLink } : {}),
            freshnessAtDecision: freshness.status,
            recordedAt: new Date().toISOString(),
          }
          const pointer: Record<string, unknown> = {
            id: decisionId,
            round,
            revision: rev,
            choice,
            decidedBy: ctx.actor,
            channel,
            file: relativePath,
          }
          return {
            item: {
              stage: "decided",
              fields: {
                ...existingFields,
                decidedRevision: rev,
                selectedChoice: choice,
                decidedBy: ctx.actor,
                decisionChannel: channel,
                ...(openLink ? { link: openLink } : {}),
                decisions: [...priorHistory, pointer],
              },
            },
            sidecars: [{ relativePath, content: record }],
            commitMessage: `decide ${ctx.item.id} (${choice} @ ${sanitizeIdPart(rev)})`,
          }
        },
      },

      verify: {
        description: "Verify that the recorded decision still applies to the subject's current revision.",
        from: "decided",
        git: "commit-branch",
        guidance: (ctx) => {
          const { rev, decidedRevision, freshness, subjectSource } = evaluate(ctx)
          return [
            `Recorded revision: ${decidedRevision ?? "none"} | Live revision: ${rev}`,
            ...(subjectSource
              ? [
                  `Subject source: ${subjectSource} (decision record from ${ctx.change.branch} @ ${ctx.change.headCommit.slice(0, 12)})`,
                ]
              : []),
            `Freshness: ${freshness.status} (${freshness.reason})`,
          ]
        },
        requires: [
          {
            id: "decision-current",
            description: "Recorded decision must still be fresh for the current subject revision.",
            scope: "discover",
            check: (ctx) => {
              const { rev, decidedRevision, freshness } = evaluate(ctx)
              if (freshness.status === "stale") {
                return [`stale decision: ${freshness.reason} (recorded=${decidedRevision ?? "none"}, live=${rev}).`]
              }
              if (freshness.status === "unknown") {
                return [`freshness unknown: ${freshness.reason} (cannot confirm recorded=${decidedRevision ?? "none"} still applies).`]
              }
              return []
            },
          },
        ],
        apply: (ctx) => {
          const { rev, freshness } = evaluate(ctx)
          return {
            item: {
              fields: {
                ...(ctx.item.fields ?? {}),
                lastVerifiedRevision: rev,
                lastVerifiedFreshness: freshness.status,
              },
            },
            commitMessage: `verify ${ctx.item.id} current @ ${sanitizeIdPart(rev)}`,
          }
        },
      },
    },
  })
}
