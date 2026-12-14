// Read-only static workflow graph inspection and item-specific eligibility,
// invariant, and diagnostic inspection. Never executes writes.
import { Schema as S } from "effect"
import type {
  ConditionEvaluation,
  DependencyEvidence,
  ItemProblem,
  RawRecordSnapshot,
} from "./errors.ts"
import {
  analyzeWorkflowGraph,
  computeDependencyEvidence,
  type DataSchema,
  evaluateAuthority,
  getOwn,
  isRoleValue,
  type ProjectDefinition,
  type Role,
  runTrackedPredicate,
  type State,
  validateProjectDefinition,
  validateWorkflowDefinition,
  type Workflow,
  type WorkflowGraphInfo,
  type WorkItem,
  type WorkView,
} from "./model.ts"
import { describePredicate, type PredicateText } from "./predicates.ts"

export interface SchemaFieldInfo {
  readonly name: string
  readonly required: boolean
  readonly description?: string
  readonly schema: Record<string, unknown>
}

export interface StaticConditionInfo {
  readonly kind: "authority" | "requires" | "invariant"
  readonly index: number
  readonly role?: { readonly id: string; readonly description: string }
  readonly predicate: PredicateText
}

export interface StateInfo {
  readonly id: string
  readonly description: string
  readonly isInitial: boolean
  readonly complete: boolean
  readonly hasRefinedSchema: boolean
  readonly refinedSchemaFields?: readonly SchemaFieldInfo[]
  readonly invariants: readonly StaticConditionInfo[]
}

export interface RoleInfo {
  readonly id: string
  readonly description: string
  readonly matcherKind: "prefix" | "predicate"
  readonly matcher: PredicateText
}

export interface TransitionInfo {
  readonly index: number
  readonly from: string
  readonly to: string
  readonly description?: string
  readonly by?: StaticConditionInfo
  readonly requires: readonly StaticConditionInfo[]
}

export interface WorkflowInspection {
  readonly id: string
  readonly description: string
  readonly initial: string
  readonly completeStates: readonly string[]
  readonly schemaFields: readonly SchemaFieldInfo[]
  readonly states: readonly StateInfo[]
  readonly roles: readonly RoleInfo[]
  readonly transitions: readonly TransitionInfo[]
  readonly graph: WorkflowGraphInfo
}

export interface ProjectInspection {
  readonly workflows: Readonly<Record<string, WorkflowInspection>>
}

export interface TransitionEligibility {
  readonly index: number
  readonly from: string
  readonly to: string
  readonly description?: string
  readonly allowed: boolean
  readonly status: "ready" | "blocked"
  readonly conditions: readonly ConditionEvaluation[]
  readonly failedConditions: readonly ConditionEvaluation[]
}

export interface ValidItemInspection<Data = unknown, Status extends string = string> {
  readonly valid: true
  readonly id: string
  readonly path: string
  readonly bodyPath: string
  readonly item: WorkItem<Data, Status>
  readonly workflow: { readonly id: string; readonly description: string }
  readonly currentState: {
    readonly id: Status
    readonly description: string
    readonly complete: boolean
  }
  readonly actor: string
  readonly problems: readonly []
  readonly invariants: readonly ConditionEvaluation[]
  readonly dependencies?: DependencyEvidence
  readonly transitions: readonly TransitionEligibility[]
}

export interface InvalidItemInspection {
  readonly valid: false
  readonly id: string
  readonly path: string
  readonly bodyPath: string
  readonly actor: string
  readonly raw: RawRecordSnapshot
  readonly problems: readonly ItemProblem[]
  readonly transitions: readonly []
}

export type ItemInspection<Data = unknown, Status extends string = string> =
  | ValidItemInspection<Data, Status>
  | InvalidItemInspection

// ---------------------------------------------------------------------------
// Schema field extraction via Effect JSON Schema
// ---------------------------------------------------------------------------

function decodeJsonPointerToken(token: string): string {
  const unescaped = token.replace(/~1/g, "/").replace(/~0/g, "~")
  try {
    return decodeURIComponent(unescaped)
  } catch {
    return unescaped
  }
}

function resolveSchemaRef(
  node: Record<string, unknown> | undefined,
  definitions: Record<string, Record<string, unknown>> | undefined,
  seen = new Set<string>(),
): Record<string, unknown> | undefined {
  let current = node
  while (current && typeof current === "object" && typeof current.$ref === "string") {
    const ref = current.$ref
    if (seen.has(ref)) return undefined
    seen.add(ref)
    if (!definitions || typeof definitions !== "object") return current
    const prefix = ref.startsWith("#/$defs/")
      ? "#/$defs/"
      : ref.startsWith("#/definitions/")
        ? "#/definitions/"
        : undefined
    if (!prefix) return current
    const key = decodeJsonPointerToken(ref.slice(prefix.length))
    if (!Object.hasOwn(definitions, key)) return current
    const target = definitions[key]
    if (!target || typeof target !== "object") return current
    current = target
  }
  return current
}

function extractSchemaDescription(
  schema: Record<string, unknown> | undefined,
  definitions?: Record<string, Record<string, unknown>>,
  seen = new Set<string>(),
): string | undefined {
  if (!schema || typeof schema !== "object") return undefined
  if (typeof schema.description === "string" && schema.description.trim().length > 0) {
    return schema.description
  }
  if (typeof schema.$ref === "string") {
    const target = resolveSchemaRef(schema, definitions, new Set(seen))
    if (target && target !== schema) {
      const nextSeen = new Set(seen)
      nextSeen.add(schema.$ref)
      const desc = extractSchemaDescription(target, definitions, nextSeen)
      if (desc) return desc
    }
  }
  if (Array.isArray(schema.anyOf)) {
    for (const branch of schema.anyOf) {
      if (branch && typeof branch === "object") {
        const desc = extractSchemaDescription(branch as Record<string, unknown>, definitions, seen)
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
    const definitions = doc.definitions as Record<string, Record<string, unknown>> | undefined
    const root = resolveSchemaRef(doc.schema as Record<string, unknown> | undefined, definitions)
    if (!root || typeof root !== "object") return []
    const props = root.properties as Record<string, Record<string, unknown>> | undefined
    if (!props || typeof props !== "object") return []
    const requiredSet = new Set<string>(
      Array.isArray(root.required) ? (root.required as string[]) : [],
    )
    return Object.entries(props).map(([name, propSchema]) => {
      const description = extractSchemaDescription(propSchema, definitions)
      const resolvedSchema = resolveSchemaRef(propSchema, definitions) ?? propSchema
      return {
        name,
        required: requiredSet.has(name),
        ...(description ? { description } : {}),
        schema: resolvedSchema,
      }
    })
  } catch {
    return []
  }
}

function describeBy(
  by: Role<any, any, any, any> | ((...args: any[]) => boolean),
): StaticConditionInfo {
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
// Static inspection (never runs predicates or writes)
// ---------------------------------------------------------------------------

/** Inspect a workflow's states, schemas, roles, transitions, and graph without executing predicates. */
export function inspectWorkflow(wf: Workflow<any, any, any, any>): WorkflowInspection {
  validateWorkflowDefinition(wf, wf.id)
  const graph = analyzeWorkflowGraph(wf)

  const states: StateInfo[] = (Object.values(wf.states) as State[]).map((st) => ({
    id: st.id,
    description: st.description,
    isInitial: st.id === wf.initial.id,
    complete: st.complete,
    hasRefinedSchema: st.schema !== undefined,
    ...(st.schema !== undefined ? { refinedSchemaFields: extractSchemaFields(st.schema) } : {}),
    invariants: st.invariants.map((fn, index) => ({
      kind: "invariant" as const,
      index,
      predicate: describePredicate(fn),
    })),
  }))

  const roles: RoleInfo[] = (Object.values(wf.roles) as Role[]).map((r) => ({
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

  const transitions: TransitionInfo[] = wf.transitions.map((row, index) => ({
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
  }))

  return {
    id: wf.id,
    description: wf.description,
    initial: wf.initial.id,
    completeStates: graph.completeStates,
    schemaFields: extractSchemaFields(wf.schema),
    states,
    roles,
    transitions,
    graph,
  }
}

/** Inspect every workflow in a project definition without executing predicates. */
export function inspectProject(project: ProjectDefinition): ProjectInspection {
  validateProjectDefinition(project)
  const workflows: Record<string, WorkflowInspection> = {}
  for (const [key, wf] of Object.entries(project.workflows)) {
    workflows[key] = inspectWorkflow(wf)
  }
  return { workflows }
}

// ---------------------------------------------------------------------------
// Live item eligibility inspection (never executes writes)
// ---------------------------------------------------------------------------

export function evaluateTransitionChecks(
  wf: Workflow<any, any, any, any>,
  rowIndex: number,
  item: WorkItem<any, any>,
  actor: string,
  work: WorkView,
): readonly ConditionEvaluation[] {
  const row = wf.transitions[rowIndex]!
  const conditions: ConditionEvaluation[] = []
  if (row.by !== undefined) {
    conditions.push(evaluateAuthority(row.by, item, actor, work))
  }
  for (let i = 0; i < row.requires.length; i++) {
    const res = runTrackedPredicate(row.requires[i]!, item, actor, work)
    conditions.push({
      kind: "requires",
      index: i,
      status: res.status,
      predicate: res.predicate,
      evidence: res.evidence,
      ...(res.error ? { error: res.error } : {}),
    })
  }
  return conditions
}

export function evaluateStateInvariants(
  state: State<any, any, any, any>,
  item: WorkItem<any, any>,
  actor: string,
  work: WorkView,
): readonly ConditionEvaluation[] {
  const out: ConditionEvaluation[] = []
  for (let i = 0; i < state.invariants.length; i++) {
    const res = runTrackedPredicate(state.invariants[i]!, item, actor, work)
    out.push({
      kind: "invariant",
      index: i,
      status: res.status,
      predicate: res.predicate,
      evidence: res.evidence,
      ...(res.error ? { error: res.error } : {}),
    })
  }
  return out
}

export function buildValidItemInspection<Data, Status extends string>(params: {
  readonly path: string
  readonly bodyPath: string
  readonly item: WorkItem<Data, Status>
  readonly workflow: Workflow<any, any, any, any>
  readonly actor: string
  readonly work: WorkView
  readonly invariants: readonly ConditionEvaluation[]
}): ValidItemInspection<Data, Status> {
  const { path, bodyPath, item, workflow, actor, work, invariants } = params
  const stateObj = getOwn(workflow.states, item.status)!
  const dependencies = computeDependencyEvidence(workflow, item, work)

  const transitions: TransitionEligibility[] = []
  for (let i = 0; i < workflow.transitions.length; i++) {
    const row = workflow.transitions[i]!
    if (row.from.id !== item.status) continue
    const conditions = evaluateTransitionChecks(workflow, i, item, actor, work)
    const failedConditions = conditions.filter((c) => c.status === "fail" || c.status === "error")
    transitions.push({
      index: i,
      from: row.from.id,
      to: row.to.id,
      ...(row.description !== undefined ? { description: row.description } : {}),
      allowed: failedConditions.length === 0,
      status: failedConditions.length === 0 ? "ready" : "blocked",
      conditions,
      failedConditions,
    })
  }

  return {
    valid: true,
    id: item.id,
    path,
    bodyPath,
    item,
    workflow: { id: workflow.id, description: workflow.description },
    currentState: {
      id: stateObj.id as Status,
      description: stateObj.description,
      complete: stateObj.complete,
    },
    actor,
    problems: [],
    invariants,
    ...(dependencies ? { dependencies } : {}),
    transitions,
  }
}
