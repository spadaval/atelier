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
