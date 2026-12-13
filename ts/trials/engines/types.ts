// Common execution interface implemented by both trial engines so the
// standalone CLI and shared runner drive both designs identically.
import type {
  ActionPatch,
  Blocker,
  ChangeContext,
  GitEffect,
  ReviewAssessment,
  WorkItem,
  WorkQuery,
} from "../public/workflow.ts"

export interface InputRuleSummary {
  readonly id: string
  readonly description: string
}

export interface ActionOffer {
  readonly action: string
  readonly description: string
  readonly allowed: boolean
  readonly targetStages?: readonly string[]
  readonly reasons: readonly string[]
  readonly guidance: readonly string[]
  readonly inputRules: readonly InputRuleSummary[]
}

export interface EngineContext {
  readonly item: WorkItem
  readonly actor: string
  readonly change: ChangeContext
  readonly work: WorkQuery
  readonly reviews: readonly ReviewAssessment[]
}

export type ExecutionResult =
  | {
      readonly ok: true
      readonly git: GitEffect
      readonly patch: ActionPatch
      readonly nextStage: string
    }
  | {
      readonly ok: false
      readonly errorKind?: "routing-error" | "missing-capability" | "policy-refusal"
      readonly reasons: readonly string[]
    }

export interface WorkflowEngine {
  readonly design: "fixed" | "programmable"
  readonly name: string
  readonly metadata: Readonly<Record<string, unknown>>
  discover(ctx: EngineContext): readonly ActionOffer[]
  execute(ctx: EngineContext, action: string, input: Record<string, unknown>): ExecutionResult
  blockers(item: WorkItem, work: WorkQuery): readonly Blocker[]
}
