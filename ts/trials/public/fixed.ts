// Public `@atelier/fixed` API for the competing fixed-lifecycle design.
// Under this design, the runtime owns the engineering stages and transitions
// directly; the project only returns a declarative configuration object.
import type {
  Blocker,
  MergeRule,
  ReviewGuidanceContext,
  ReviewRule,
  RuleAdjustment,
  WorkItem,
  WorkQuery,
} from "./workflow.ts"

export type FixedPreset = "default" | "latest"

export interface FixedEngineeringOptions {
  readonly preset?: FixedPreset
  readonly reviewRules?: RuleAdjustment<ReviewRule>
  readonly mergeRules?: RuleAdjustment<MergeRule>
  readonly blockers?: (item: WorkItem, work: WorkQuery) => readonly Blocker[]
  readonly guidance?: (ctx: ReviewGuidanceContext) => readonly string[]
}

export interface FixedEngineeringConfig {
  readonly __design: "fixed"
  readonly preset: FixedPreset
  readonly reviewRules?: RuleAdjustment<ReviewRule>
  readonly mergeRules?: RuleAdjustment<MergeRule>
  readonly blockers?: (item: WorkItem, work: WorkQuery) => readonly Blocker[]
  readonly guidance?: (ctx: ReviewGuidanceContext) => readonly string[]
}

export function engineering(options: FixedEngineeringOptions = {}): FixedEngineeringConfig {
  return {
    __design: "fixed",
    preset: options.preset ?? "default",
    ...(options.reviewRules ? { reviewRules: options.reviewRules } : {}),
    ...(options.mergeRules ? { mergeRules: options.mergeRules } : {}),
    ...(options.blockers ? { blockers: options.blockers } : {}),
    ...(options.guidance ? { guidance: options.guidance } : {}),
  }
}
