// Structured conditions, diagnostic problems, and refusal errors.
// A refused mutation throws WorkflowRefusalError so an uncaught script stops
// immediately while callers catching the error receive the complete evidence.
import type { PredicateText } from "./predicates.ts"

export interface WorkGetEvidence {
  readonly op: "get" | "read"
  readonly id: string
  readonly found: boolean
  readonly type?: string
  readonly status?: string
}

export interface WorkListItemEvidence {
  readonly id: string
  readonly type: string
  readonly status: string
}

export interface ConditionEvidence {
  readonly actor?: string
  readonly expectedRole?: string
  readonly itemId?: string
  readonly itemStatus?: string
  readonly itemFields?: Readonly<Record<string, unknown>>
  readonly workGets?: readonly WorkGetEvidence[]
  readonly workListMatches?: readonly WorkListItemEvidence[]
  readonly boundArgs?: Readonly<Record<string, unknown>>
  readonly ruleArgs?: readonly unknown[]
}

export type ConditionKind =
  | "authority"
  | "requires"
  | "invariant"
  | "schema"
  | "state_schema"
  | "invalid_current_item"
  | "parse_error"
  | "missing_item"
  | "duplicate_item"
  | "invalid_id"
  | "invalid_path"
  | "unknown_workflow"
  | "unknown_state"
  | "foreign_state"
  | "invalid_target"
  | "self_loop"
  | "no_matching_transition"
  | "invalid_patch"

export type ConditionStatus = "pass" | "fail" | "error"

export interface ConditionEvaluation {
  readonly kind: ConditionKind
  readonly index: number
  readonly status: ConditionStatus
  readonly role?: { readonly id: string; readonly description: string }
  readonly predicate?: PredicateText
  readonly evidence: ConditionEvidence
  readonly schemaIssues?: readonly string[]
  readonly error?: string
  readonly detail?: Readonly<Record<string, unknown>>
}

export interface DependencyEvidence {
  readonly unfinished: readonly string[]
  readonly missing: readonly string[]
}

export type ItemProblemKind =
  | "parse_error"
  | "id_mismatch"
  | "unknown_workflow"
  | "unknown_state"
  | "schema_invalid"
  | "state_schema_invalid"
  | "invariant_failed"

export interface ItemProblem {
  readonly kind: ItemProblemKind
  readonly message: string
  readonly path?: string
  readonly issues?: readonly string[]
  readonly condition?: ConditionEvaluation
  readonly occupiedState?: string
  readonly knownStates?: readonly string[]
}

export interface RawRecordSnapshot {
  readonly id: string
  readonly path: string
  readonly bodyPath: string
  readonly type?: string
  readonly status?: string
  readonly data?: unknown
  readonly body: string
  readonly createdAt?: string
  readonly updatedAt?: string
  readonly createdBy?: string
  readonly updatedBy?: string
  readonly history?: readonly unknown[]
  readonly rawYaml: string
  readonly parsed?: unknown
}

export type RefusalMode = "create" | "read" | "update" | "transition"

export interface WorkflowRefusalDetails {
  readonly mode: RefusalMode
  readonly itemId: string
  readonly itemType: string | null
  readonly actor: string
  readonly fromStatus: string | null
  readonly toStatus: string | null
  readonly conditions: readonly ConditionEvaluation[]
  readonly failedConditions: readonly ConditionEvaluation[]
  readonly problems?: readonly ItemProblem[]
  readonly dependencies?: DependencyEvidence
  readonly item?: unknown
  readonly raw?: RawRecordSnapshot
}

function summarizeCondition(cond: ConditionEvaluation): string {
  const parts: string[] = [cond.kind]
  if (cond.role) parts.push(`role=${cond.role.id}`)
  if (cond.predicate?.status === "available" && cond.predicate.name) {
    parts.push(`rule=${cond.predicate.name}`)
  }
  if (cond.evidence.boundArgs && Object.keys(cond.evidence.boundArgs).length > 0) {
    parts.push(`args=${JSON.stringify(cond.evidence.boundArgs)}`)
  }
  if (cond.schemaIssues && cond.schemaIssues.length > 0) {
    parts.push(cond.schemaIssues.join("; "))
  } else if (cond.error) {
    parts.push(cond.error)
  } else if (cond.detail) {
    const msg = cond.detail.message
    if (typeof msg === "string" && msg.length > 0) {
      parts.push(msg)
    } else {
      parts.push(JSON.stringify(cond.detail))
    }
  }
  return parts.join(": ")
}

function formatRefusalMessage(details: WorkflowRefusalDetails): string {
  const target =
    details.mode === "transition" && details.toStatus
      ? `transition "${details.itemId}" -> "${details.toStatus}"`
      : `${details.mode} "${details.itemId}"`
  const reasons: string[] = []
  if (details.problems && details.problems.length > 0) {
    for (const p of details.problems) reasons.push(p.message)
  } else {
    for (const c of details.failedConditions) reasons.push(summarizeCondition(c))
  }
  const detailText = reasons.length > 0 ? reasons.join(" | ") : "refused"
  return `Refused ${target} (actor=${details.actor}): ${detailText}`
}

/**
 * Thrown whenever a create, update, transition, or typed read of an invalid
 * record is refused. Carrying the full structured evaluation keeps refusals
 * inspectable in `catch` blocks while stopping uncaught scripts immediately.
 */
export class WorkflowRefusalError extends Error {
  readonly _tag = "WorkflowRefusalError"
  readonly mode: RefusalMode
  readonly itemId: string
  readonly itemType: string | null
  readonly actor: string
  readonly fromStatus: string | null
  readonly toStatus: string | null
  readonly conditions: readonly ConditionEvaluation[]
  readonly failedConditions: readonly ConditionEvaluation[]
  readonly problems: readonly ItemProblem[]
  readonly dependencies?: DependencyEvidence
  readonly item?: unknown
  readonly raw?: RawRecordSnapshot

  constructor(details: WorkflowRefusalDetails, message?: string) {
    super(message ?? formatRefusalMessage(details))
    this.name = "WorkflowRefusalError"
    this.mode = details.mode
    this.itemId = details.itemId
    this.itemType = details.itemType
    this.actor = details.actor
    this.fromStatus = details.fromStatus
    this.toStatus = details.toStatus
    this.conditions = details.conditions
    this.failedConditions = details.failedConditions
    this.problems = details.problems ?? []
    if (details.dependencies !== undefined) this.dependencies = details.dependencies
    if (details.item !== undefined) this.item = details.item
    if (details.raw !== undefined) this.raw = details.raw
  }
}

export function isWorkflowRefusalError(error: unknown): error is WorkflowRefusalError {
  return error instanceof WorkflowRefusalError
}
