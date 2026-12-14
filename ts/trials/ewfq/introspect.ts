// Synchronous runtime introspection for atelier-ewfq / atelier-yzrp.
// Inspects workflow state graphs completely independently of available operations,
// uses Function.prototype.toString.call on original predicate functions plus explicit
// bound arguments, marks unavailable text honestly, and NEVER runs operations during inspection.
import { Schema as S } from "effect"
import {
  analyzeStatusLoops,
  type ConditionEvaluation,
  type DataSchema,
  type DependencyEvidence,
  describePredicate,
  isRoleValue,
  type Operation,
  type OperationOutcome,
  OWNER,
  type PredicateText,
  type Project,
  type ProjectRunner,
  type Role,
  type State,
  type StatusLoopReport,
  validateOperationDefinition,
  validateProjectDefinition,
  validateWorkflowDefinition,
  type Workflow,
  type WriteOutcome,
} from "./workflow.ts"

export interface SchemaFieldInfo {
  readonly name: string
  readonly required: boolean
  readonly description?: string
  readonly schema: Record<string, unknown>
}

export interface StaticConditionOrientation {
  readonly kind: "authority" | "requires" | "write_check" | "invariant" | "input_check"
  readonly index: number
  readonly role?: { readonly id: string; readonly description: string }
  readonly predicate: PredicateText
}

export interface StateOrientation {
  readonly id: string
  readonly description: string
  readonly isInitial: boolean
  readonly complete: boolean
  readonly hasRefinedSchema: boolean
  readonly invariants: readonly StaticConditionOrientation[]
}

export interface RoleOrientation {
  readonly id: string
  readonly description: string
  readonly matcherKind: "prefix" | "predicate"
  readonly matcher: PredicateText
}

export interface UpdateRuleOrientation {
  readonly index: number
  readonly state: string
  readonly description?: string
  readonly by: StaticConditionOrientation
  readonly requires: readonly StaticConditionOrientation[]
  readonly check: readonly StaticConditionOrientation[]
}

export interface TransitionOrientation {
  readonly index: number
  readonly from: string
  readonly to: string
  readonly description?: string
  readonly by?: StaticConditionOrientation
  readonly requires: readonly StaticConditionOrientation[]
  readonly check: readonly StaticConditionOrientation[]
}

export interface WorkflowOrientation {
  readonly id: string
  readonly description: string
  readonly initial: string
  readonly completeStates: readonly string[]
  readonly schemaFields: readonly SchemaFieldInfo[]
  readonly states: readonly StateOrientation[]
  readonly roles: readonly RoleOrientation[]
  readonly updates: readonly UpdateRuleOrientation[]
  readonly transitions: readonly TransitionOrientation[]
  readonly graph: StatusLoopReport
}

export interface OperationOrientation {
  readonly name: string
  readonly workflow: string
  readonly description: string
  readonly states: readonly string[]
  readonly by?: StaticConditionOrientation
  readonly requires: readonly StaticConditionOrientation[]
  readonly inputFields: readonly SchemaFieldInfo[]
  readonly validate: readonly StaticConditionOrientation[]
}

export interface ProjectOrientation {
  readonly workflows: Readonly<Record<string, WorkflowOrientation>>
  readonly operations: Readonly<Record<string, OperationOrientation>>
}

export interface ItemTransitionOrientation {
  readonly rowIndex: number
  readonly from: string
  readonly to: string
  readonly description?: string
  readonly status: "ready" | "blocked"
  readonly conditions: readonly ConditionEvaluation[]
  readonly failedConditions: readonly ConditionEvaluation[]
}

export interface ItemUpdateOrientation {
  readonly rowIndex: number
  readonly state: string
  readonly description?: string
  readonly status: "ready" | "blocked"
  readonly conditions: readonly ConditionEvaluation[]
  readonly failedConditions: readonly ConditionEvaluation[]
}

export interface ItemOperationOrientation {
  readonly operation: string
  readonly description: string
  readonly states: readonly string[]
  readonly status: "ready" | "blocked" | "needs_input"
  readonly inputFields: readonly SchemaFieldInfo[]
  readonly conditions: readonly ConditionEvaluation[]
  readonly failedConditions: readonly ConditionEvaluation[]
}

export interface ItemOrientation {
  readonly item: {
    readonly id: string
    readonly type: string
    readonly status: string
    readonly data: unknown
  }
  readonly workflow: {
    readonly id: string
    readonly description: string
  }
  readonly actor: string
  readonly currentState: {
    readonly id: string
    readonly description: string
    readonly complete: boolean
  }
  readonly dependencies?: DependencyEvidence
  readonly transitions: readonly ItemTransitionOrientation[]
  readonly updates: readonly ItemUpdateOrientation[]
  readonly operations: readonly ItemOperationOrientation[]
}

export interface ExplainedOutcome {
  readonly ok: boolean
  readonly itemId: string
  readonly itemType: string
  readonly target: string
  readonly actor: string
  readonly writeMode: "update" | "transition" | null
  readonly rowIndex: number | null
  readonly fromStatus: string | null
  readonly toStatus: string | null
  readonly conditions: readonly ConditionEvaluation[]
  readonly failedConditions: readonly ConditionEvaluation[]
  readonly dependencies?: DependencyEvidence
}

// ---------------------------------------------------------------------------
// Schema field introspection via Effect Schema JSON Schema
// ---------------------------------------------------------------------------

function extractSchemaDescription(schema: Record<string, unknown> | undefined): string | undefined {
  if (!schema || typeof schema !== "object") return undefined
  if (typeof schema.description === "string" && schema.description.trim().length > 0) {
    return schema.description
  }
  if (Array.isArray(schema.anyOf)) {
    for (const branch of schema.anyOf) {
      if (branch && typeof branch === "object") {
        const desc = extractSchemaDescription(branch as Record<string, unknown>)
        if (desc) return desc
      }
    }
  }
  return undefined
}

export function extractSchemaFields(schema: DataSchema<any> | undefined): readonly SchemaFieldInfo[] {
  if (!schema) return []
  try {
    const doc = S.toJsonSchemaDocument(schema as S.Top)
    const root = doc.schema as Record<string, unknown> | undefined
    if (!root || typeof root !== "object") return []
    const props = root.properties as Record<string, Record<string, unknown>> | undefined
    if (!props || typeof props !== "object") return []
    const requiredSet = new Set<string>(
      Array.isArray(root.required) ? (root.required as string[]) : [],
    )
    return Object.entries(props).map(([name, propSchema]) => {
      const description = extractSchemaDescription(propSchema)
      return {
        name,
        required: requiredSet.has(name),
        ...(description ? { description } : {}),
        schema: propSchema,
      }
    })
  } catch {
    return []
  }
}

function describeBy(
  by: Role<any, any, any, any> | ((...args: any[]) => boolean),
): StaticConditionOrientation {
  if (isRoleValue(by)) {
    const predicate: PredicateText = by.matches
      ? describePredicate(by.matches)
      : {
          status: "role_prefix",
          roleId: by.id,
          pattern: `actor === "${by.id}" || actor.startsWith("${by.id}:")`,
        }
    return {
      kind: "authority",
      index: 0,
      role: { id: by.id, description: by.description },
      predicate,
    }
  }
  return {
    kind: "authority",
    index: 0,
    predicate: describePredicate(by),
  }
}

// ---------------------------------------------------------------------------
// Independent workflow, operation, project, and item inspection
// ---------------------------------------------------------------------------

/** Inspect a workflow's state machine independently of any operations. Never runs predicates. */
export function inspectWorkflow(wf: Workflow<any, any, any, any>): WorkflowOrientation {
  validateWorkflowDefinition(wf, wf.id)
  const graph = analyzeStatusLoops(wf)

  const states: StateOrientation[] = (Object.values(wf.states) as State[]).map((st) => ({
    id: st.id,
    description: st.description,
    isInitial: st.id === wf.initial.id,
    complete: st.complete,
    hasRefinedSchema: st.schema !== undefined,
    invariants: st.invariants.map((fn, index) => ({
      kind: "invariant" as const,
      index,
      predicate: describePredicate(fn),
    })),
  }))

  const roles: RoleOrientation[] = (Object.values(wf.roles) as Role[]).map((r) => ({
    id: r.id,
    description: r.description,
    matcherKind: r.matches ? "predicate" : "prefix",
    matcher: r.matches
      ? describePredicate(r.matches)
      : {
          status: "role_prefix",
          roleId: r.id,
          pattern: `actor === "${r.id}" || actor.startsWith("${r.id}:")`,
        },
  }))

  const updates: UpdateRuleOrientation[] = wf.updates.map((row, index) => ({
    index,
    state: row.state.id,
    ...(row.description !== undefined ? { description: row.description } : {}),
    by: describeBy(row.by),
    requires: row.requires.map((fn, i) => ({
      kind: "requires" as const,
      index: i,
      predicate: describePredicate(fn),
    })),
    check: row.check.map((fn, i) => ({
      kind: "write_check" as const,
      index: i,
      predicate: describePredicate(fn),
    })),
  }))

  const transitions: TransitionOrientation[] = wf.transitions.map((row, index) => ({
    index,
    from: row.from.id,
    to: row.to.id,
    ...(row.description !== undefined ? { description: row.description } : {}),
    ...(row.by !== undefined ? { by: describeBy(row.by) } : {}),
    requires: row.requires.map((fn, i) => ({
      kind: "requires" as const,
      index: i,
      predicate: describePredicate(fn),
    })),
    check: row.check.map((fn, i) => ({
      kind: "write_check" as const,
      index: i,
      predicate: describePredicate(fn),
    })),
  }))

  return {
    id: wf.id,
    description: wf.description,
    initial: wf.initial.id,
    completeStates: states.filter((s) => s.complete).map((s) => s.id),
    schemaFields: extractSchemaFields(wf.schema),
    states,
    roles,
    updates,
    transitions,
    graph,
  }
}

/** Inspect one operation's metadata, accepted states, and checks without ever running it. */
export function inspectOperation(
  name: string,
  op: Operation<any, any, any, any>,
): OperationOrientation {
  validateOperationDefinition(op, name)
  return {
    name,
    workflow: op[OWNER],
    description: op.description,
    states: op.states.map((s) => s.id),
    ...(op.by !== undefined ? { by: describeBy(op.by) } : {}),
    requires: op.requires.map((fn, index) => ({
      kind: "requires" as const,
      index,
      predicate: describePredicate(fn),
    })),
    inputFields: extractSchemaFields(op.input),
    validate: op.validate.map((fn, index) => ({
      kind: "input_check" as const,
      index,
      predicate: describePredicate(fn),
    })),
  }
}

/** Inspect a whole project: workflows and operations remain separate, independent sections. */
export function inspectProject(project: Project): ProjectOrientation {
  validateProjectDefinition(project)
  const workflows: Record<string, WorkflowOrientation> = {}
  for (const [key, wf] of Object.entries(project.workflows)) {
    workflows[key] = inspectWorkflow(wf)
  }
  const operations: Record<string, OperationOrientation> = {}
  if (project.operations) {
    for (const [name, op] of Object.entries(project.operations)) {
      operations[name] = inspectOperation(name, op)
    }
  }
  return { workflows, operations }
}

/**
 * Inspect live availability for a concrete item and actor: permitted/blocked state changes,
 * permitted/blocked in-state updates, and applicable operations (NEVER running any operation).
 */
export function inspectItem<P extends Project>(
  runner: ProjectRunner<P>,
  itemId: string,
  actor: string,
): ItemOrientation {
  const item = runner.get(itemId)
  if (!item) {
    throw new Error(`Item "${itemId}" does not exist.`)
  }
  const wf = runner.workflows[item.type]
  if (!wf) {
    throw new Error(`Unknown workflow "${item.type}" for item "${itemId}".`)
  }
  const stateObj = wf.states[item.status]!
  const avail = runner.available(itemId, actor)!

  const operations: ItemOperationOrientation[] = avail.operations.map((opAvail) => {
    const opDef = runner.operations[opAvail.operation]
    return {
      operation: opAvail.operation,
      description: opAvail.description,
      states: opAvail.states,
      status: opAvail.status,
      inputFields: extractSchemaFields(opDef?.input),
      conditions: opAvail.conditions,
      failedConditions: opAvail.failedConditions,
    }
  })

  return {
    item: {
      id: item.id,
      type: item.type,
      status: item.status,
      data: item.data,
    },
    workflow: {
      id: wf.id,
      description: wf.description,
    },
    actor,
    currentState: {
      id: stateObj.id,
      description: stateObj.description,
      complete: stateObj.complete,
    },
    ...(avail.dependencies ? { dependencies: avail.dependencies } : {}),
    transitions: avail.transitions.map((t) => ({
      rowIndex: t.rowIndex,
      from: t.from,
      to: t.to,
      ...(t.description !== undefined ? { description: t.description } : {}),
      status: t.status,
      conditions: t.conditions,
      failedConditions: t.failedConditions,
    })),
    updates: avail.updates.map((u) => ({
      rowIndex: u.rowIndex,
      state: u.state,
      ...(u.description !== undefined ? { description: u.description } : {}),
      status: u.status,
      conditions: u.conditions,
      failedConditions: u.failedConditions,
    })),
    operations,
  }
}

/** Return a structured explanation of an operation or direct write outcome. */
export function explainOutcome(outcome: OperationOutcome | WriteOutcome): ExplainedOutcome {
  const isOp = "operation" in outcome
  return {
    ok: outcome.ok,
    itemId: outcome.itemId,
    itemType: outcome.itemType,
    target: isOp ? outcome.operation : outcome.mode,
    actor: outcome.actor,
    writeMode: isOp ? outcome.writeMode : outcome.mode,
    rowIndex: outcome.rowIndex,
    fromStatus: outcome.fromStatus,
    toStatus: outcome.toStatus,
    conditions: outcome.conditions,
    failedConditions: outcome.failedConditions,
    ...(outcome.dependencies ? { dependencies: outcome.dependencies } : {}),
  }
}
