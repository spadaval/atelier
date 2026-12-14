// Core typed workflow model: ordinary plain Workflow objects, nominally-owned
// first-class States and Roles, optional state schema refinements and continuing
// invariants, unique directed transitions without self-loops, optional authority,
// tracked predicate evaluation, and pure workflow extension.
import { Result, Schema as S } from "effect"
import type {
  ConditionEvaluation,
  ConditionEvidence,
  DependencyEvidence,
  WorkGetEvidence,
  WorkListItemEvidence,
} from "./errors.ts"
import {
  describePredicate,
  getRuleMeta,
  type PredicateText,
  snapshotValue,
} from "./predicates.ts"

/** Any pure Effect Schema whose decoded type is T. */
export type DataSchema<T = unknown> = S.Codec<T, unknown, never, never>

/** Non-empty string containing at least one non-whitespace character. */
export const NonBlankString = S.NonEmptyString.check(S.isPattern(/\S/))

export const KIND = Symbol.for("atelier.workflows.kind")
export const OWNER = Symbol.for("atelier.workflows.owner")
export const OWNER_TOKEN = Symbol.for("atelier.workflows.ownerToken")
export const WORKFLOW_META = Symbol.for("atelier.workflows.meta")

export interface HistoryEntry {
  readonly at: string
  readonly by: string
  readonly action: "create" | "update" | "transition"
  readonly from?: string
  readonly to?: string
  readonly status?: string
  readonly changedFields?: readonly string[]
  readonly note?: string
}

export interface WorkItem<Data = unknown, Status extends string = string> {
  readonly id: string
  readonly type: string
  readonly status: Status
  readonly data: Data
  readonly body: string
  readonly createdAt: string
  readonly updatedAt: string
  readonly createdBy: string
  readonly updatedBy: string
  readonly history: readonly HistoryEntry[]
}

export interface State<
  Id extends string = string,
  Owner extends string = string,
  StateData = any,
  BaseData = any,
> {
  readonly [KIND]: "state"
  readonly [OWNER]: Owner
  readonly [OWNER_TOKEN]: symbol
  readonly id: Id
  readonly description: string
  readonly complete: boolean
  readonly schema?: DataSchema<StateData>
  readonly invariants: readonly StatePredicate<BaseData, Id>[]
  readonly _data?: (data: StateData) => void
  readonly _base?: (data: BaseData) => void
}

export type StateIdOf<S> = S extends State<infer Id, any, any, any> ? Id : never
export type StateOwner<S> = S extends State<any, infer Owner, any, any> ? Owner : never
export type StateDataOf<S> = S extends State<any, any, infer StateData, any> ? StateData : never
export type StateBaseData<S> = S extends State<any, any, any, infer BaseData> ? BaseData : never

export interface Role<
  Id extends string = string,
  Owner extends string = string,
  Data = any,
  Status extends string = any,
> {
  readonly [KIND]: "role"
  readonly [OWNER]: Owner
  readonly [OWNER_TOKEN]: symbol
  readonly id: Id
  readonly description: string
  readonly matches?: StatePredicate<Data, Status>
}

export interface WorkView {
  /** Read any valid item by id (deeply frozen snapshot). Returns undefined if absent or invalid. */
  get(id: string): WorkItem | undefined
  /** List all valid items in the store (deeply frozen snapshots, sorted by id). */
  all(): readonly WorkItem[]
  /** Read one valid item typed by its workflow (zero casts). */
  read<D, States extends Record<string, State<any, any, any, any>>>(
    target: Workflow<D, any, States, any>,
    id: string,
  ): WorkItem<D, States[keyof States]["id"]> | undefined
  /** Read one valid item typed by its data schema (zero casts). */
  read<D>(target: DataSchema<D>, id: string): WorkItem<D> | undefined
  /** List all valid items belonging to a workflow, typed and deeply frozen. */
  list<D, States extends Record<string, State<any, any, any, any>>>(
    target: Workflow<D, any, States, any>,
  ): readonly WorkItem<D, States[keyof States]["id"]>[]
  /** List all valid items whose workflow uses this data schema, typed and deeply frozen. */
  list<D>(target: DataSchema<D>): readonly WorkItem<D>[]
}

export interface ReadContext<Data, Status extends string> {
  readonly item: WorkItem<Data, Status>
  readonly actor: string
  readonly work: WorkView
}

export type StatePredicate<Data = any, Status extends string = any> = (
  ctx: ReadContext<Data, Status>,
) => boolean

export type PredicateInput<P> = P | readonly P[]

export interface StateDef<BaseData = any, Id extends string = string> {
  readonly description: string
  readonly complete?: boolean
  readonly schema?: DataSchema<BaseData>
  readonly invariants?: PredicateInput<StatePredicate<BaseData, Id>>
}

type KeysOfUnion<T> = T extends unknown ? keyof T & string : never

type ValidStateSpecs<Specs, BaseData> = {
  readonly [K in keyof Specs]: Specs[K] extends { readonly schema: DataSchema<infer Refined> }
    ? Refined extends BaseData
      ? Exclude<KeysOfUnion<Refined>, KeysOfUnion<BaseData>> extends never
        ? Specs[K]
        : Omit<Specs[K], "schema"> & {
            readonly schema: DataSchema<BaseData> & {
              readonly __stateSchemaCannotAddFields: Exclude<
                KeysOfUnion<Refined>,
                KeysOfUnion<BaseData>
              >
            }
          }
      : Omit<Specs[K], "schema"> & { readonly schema: DataSchema<BaseData> }
    : Specs[K]
}

export interface RoleDef<Data = any, Status extends string = any> {
  readonly description: string
  readonly matches?: StatePredicate<Data, Status>
}

export type StatesMap<
  Specs extends Record<string, StateDef<any, any>>,
  Owner extends string,
  BaseData,
> = {
  readonly [K in keyof Specs & string]: Specs[K] extends { readonly schema: DataSchema<infer Refined> }
    ? State<K, Owner, [Refined] extends [BaseData] ? Refined : BaseData, BaseData>
    : State<K, Owner, BaseData, BaseData>
}

export type RolesMap<
  Specs extends Record<string, RoleDef<any, any>>,
  Owner extends string,
  Data = any,
  Status extends string = any,
> = {
  readonly [K in keyof Specs & string]: Role<K, Owner, Data, Status>
}

export interface TransitionRowSpec<
  Data = any,
  S extends State<any, any, any, any> = State<any, any, any, any>,
  R extends Role<any, any, any, any> = Role<any, any, any, any>,
> {
  readonly description?: string
  readonly from: S
  readonly to: S
  readonly by?: R | StatePredicate<Data, S["id"]>
  readonly requires?: PredicateInput<StatePredicate<Data, S["id"]>>
}

export interface TransitionRow<
  S extends State<any, any, any, any> = State<any, any, any, any>,
  R extends Role<any, any, any, any> = Role<any, any, any, any>,
> {
  readonly description?: string
  readonly from: S
  readonly to: S
  readonly by?: R | StatePredicate<any, any>
  readonly requires: readonly StatePredicate<any, any>[]
}

export interface WorkflowInternalMeta {
  readonly ownerToken: symbol
}

export interface Workflow<
  Data = any,
  Owner extends string = string,
  States extends Record<string, State<any, Owner, any, Data>> = Record<
    string,
    State<any, Owner, any, Data>
  >,
  Roles extends Record<string, Role<any, Owner, any, any>> = Record<
    string,
    Role<any, Owner, any, any>
  >,
> {
  readonly id: Owner
  readonly description: string
  readonly schema: DataSchema<Data>
  readonly states: States
  readonly roles: Roles
  readonly initial: States[keyof States]
  readonly transitions: readonly TransitionRow<States[keyof States], Roles[keyof Roles]>[]
  /** Optional pure query returning IDs of unfinished or missing items blocking this item. */
  readonly dependencies?: (ctx: {
    readonly item: WorkItem<Data, States[keyof States]["id"]>
    readonly work: WorkView
  }) => readonly string[]
}

export type WorkflowData<W> = W extends Workflow<infer D, any, any, any> ? D : never
export type WorkflowOwner<W> = W extends Workflow<any, infer Owner, any, any> ? Owner : never
export type WorkflowStates<W> = W extends Workflow<any, any, infer States, any> ? States : never
export type WorkflowStatus<W> = W extends Workflow<any, any, infer States, any>
  ? States[keyof States]["id"]
  : string
export type WorkflowState<W> = W extends Workflow<any, any, infer States, any>
  ? States[keyof States]
  : State<any, any, any, any>
export type WorkflowRole<W> = W extends Workflow<any, any, any, infer Roles>
  ? Roles[keyof Roles]
  : never

export type WorkflowsMap = Readonly<Record<string, Workflow<any, any, any, any>>>

export interface ProjectDefinition<W extends WorkflowsMap = WorkflowsMap> {
  readonly workflows: W
}

export interface WorkflowModel<
  Owner extends string,
  Data,
  States extends Record<string, State<any, Owner, any, Data>>,
  Roles extends Record<string, Role<any, Owner, Data, States[keyof States]["id"]>>,
> {
  readonly id: Owner
  readonly description: string
  readonly schema: DataSchema<Data>
  readonly states: States
  readonly roles: Roles
  workflow(spec: {
    readonly initial: States[keyof States]
    readonly transitions: readonly TransitionRowSpec<Data, States[keyof States], Roles[keyof Roles]>[]
    readonly dependencies?: (ctx: {
      readonly item: WorkItem<Data, States[keyof States]["id"]>
      readonly work: WorkView
    }) => readonly string[]
  }): Workflow<Data, Owner, States, Roles>
}

// ---------------------------------------------------------------------------
// Guards, helpers, and strict data validation
// ---------------------------------------------------------------------------

export function isStateValue(value: unknown): value is State<any, any, any, any> {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { [KIND]?: unknown })[KIND] === "state"
  )
}

export function isRoleValue(value: unknown): value is Role<any, any, any, any> {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { [KIND]?: unknown })[KIND] === "role"
  )
}

export function isWorkflowValue(value: unknown): value is Workflow<any, any, any, any> {
  return (
    typeof value === "object" &&
    value !== null &&
    getWorkflowMeta(value as Workflow<any, any, any, any>) !== undefined &&
    "schema" in value &&
    "states" in value &&
    "transitions" in value
  )
}

export function getWorkflowMeta(
  wf: Workflow<any, any, any, any>,
): WorkflowInternalMeta | undefined {
  return (wf as unknown as { readonly [WORKFLOW_META]?: WorkflowInternalMeta })[WORKFLOW_META]
}

function attachWorkflowMeta<W extends object>(wf: W, meta: WorkflowInternalMeta): W {
  Object.defineProperty(wf, WORKFLOW_META, {
    value: meta,
    enumerable: false,
    configurable: false,
    writable: false,
  })
  return wf
}

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

export function getOwn<R extends Readonly<Record<string, any>>>(
  record: R,
  key: string,
): R[string] | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined
}

function setOwn<T>(record: Record<string, T>, key: string, value: T): void {
  Object.defineProperty(record, key, {
    value,
    enumerable: true,
    configurable: true,
    writable: true,
  })
}

export function deepFreeze<T>(value: T, seen = new WeakSet<object>()): T {
  if (value === null || typeof value !== "object") return value
  if (seen.has(value)) return value
  seen.add(value)
  if (Array.isArray(value)) {
    for (const entry of value) deepFreeze(entry, seen)
  } else {
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key], seen)
    }
  }
  return Object.freeze(value)
}

export function freezeClone<T>(value: T): T {
  return deepFreeze(structuredClone(value))
}

function formatCtorName(value: object): string {
  const ctor = (value as { constructor?: { name?: unknown } }).constructor?.name
  return typeof ctor === "string" && ctor.length > 0 ? ctor : "custom prototype"
}

/**
 * Enforce the explicit decoded-value boundary supported across persistence,
 * deep equality, and frozen public snapshots:
 * - plain scalars (`null`, `undefined`, `boolean`, `number`, `string`)
 * - plain valid `Date` instances (`Date.prototype`, no extra own properties)
 * - plain dense `Array` instances (`Array.prototype`, no holes or extra properties)
 * - plain objects (`Object.prototype`, own enumerable string-keyed data properties)
 *
 * Unsupported containers (`Map`, `Set`, etc.), class instances (including Effect
 * `Schema.Class`), null-prototype objects, symbols/functions/bigints, accessors,
 * non-enumerable properties, and cycles are refused with an actionable diagnostic
 * before any clone or transformation can strip prototypes or lose data.
 */
export function validateDecodedValue(
  value: unknown,
  path = "data",
  seen = new WeakSet<object>(),
): string | undefined {
  if (
    value === null ||
    value === undefined ||
    typeof value === "string" ||
    typeof value === "boolean" ||
    typeof value === "number"
  ) {
    return undefined
  }
  if (typeof value === "bigint" || typeof value === "symbol" || typeof value === "function") {
    return `Decoded value at "${path}" has unsupported type "${typeof value}". Supported decoded values are plain scalars (null, boolean, number, string), Date, dense arrays, and plain objects.`
  }
  if (typeof value === "object") {
    if (seen.has(value)) {
      return `Decoded value at "${path}" contains a circular reference.`
    }
    seen.add(value)
    try {
      if (value instanceof Date) {
        if (Object.getPrototypeOf(value) !== Date.prototype) {
          return `Decoded value at "${path}" is a Date subclass (${formatCtorName(value)}), which public snapshots do not preserve; use a plain Date with a string/number codec (for example, Schema.DateFromString).`
        }
        if (Number.isNaN(value.getTime())) {
          return `Decoded value at "${path}" is an invalid Date, which cannot be persisted or inspected reliably.`
        }
        if (
          Object.getOwnPropertyNames(value).length > 0 ||
          Object.getOwnPropertySymbols(value).length > 0
        ) {
          return `Decoded value at "${path}" is a Date with extra own properties that public snapshots cannot preserve.`
        }
        return undefined
      }

      if (Array.isArray(value)) {
        if (Object.getPrototypeOf(value) !== Array.prototype) {
          return `Decoded value at "${path}" is an Array subclass (${formatCtorName(value)}), which public snapshots do not preserve; use a plain array.`
        }
        if (Object.getOwnPropertySymbols(value).length > 0) {
          return `Decoded value at "${path}" is an array with symbol properties that public snapshots cannot preserve.`
        }
        for (let i = 0; i < value.length; i++) {
          if (!(i in value)) {
            return `Decoded value at "${path}[${i}]" is a sparse array hole, which cannot be persisted or cloned losslessly.`
          }
          const desc = Object.getOwnPropertyDescriptor(value, i)
          if (!desc || !desc.enumerable || desc.get !== undefined || desc.set !== undefined) {
            return `Decoded value at "${path}[${i}]" uses a non-enumerable element or accessor that public snapshots cannot preserve.`
          }
          const issue = validateDecodedValue(desc.value, `${path}[${i}]`, seen)
          if (issue) return issue
        }
        if (Object.getOwnPropertyNames(value).length !== value.length + 1) {
          return `Decoded value at "${path}" is an array with extra non-index properties that public snapshots cannot preserve.`
        }
        return undefined
      }

      if (
        value instanceof Map ||
        value instanceof Set ||
        value instanceof WeakMap ||
        value instanceof WeakSet
      ) {
        const kindName =
          value instanceof Map
            ? "Map"
            : value instanceof Set
              ? "Set"
              : value instanceof WeakMap
                ? "WeakMap"
                : "WeakSet"
        return `Decoded value at "${path}" is an unsupported container (${kindName}); snapshots and persistence only support plain scalars, Date, dense arrays, and plain objects (represent maps/sets as plain objects or arrays).`
      }

      const proto = Object.getPrototypeOf(value)
      if (proto === null) {
        return `Decoded value at "${path}" is a null-prototype object, which public snapshots do not preserve; use a plain object (Object.prototype).`
      }
      if (proto !== Object.prototype) {
        return `Decoded value at "${path}" is an unsupported class instance or non-plain object (${formatCtorName(value)}); snapshots and persistence only support plain scalars, Date, dense arrays, and plain objects (use Schema.Struct instead of Schema.Class or custom prototypes).`
      }

      if (Object.getOwnPropertySymbols(value).length > 0) {
        return `Decoded value at "${path}" has symbol properties that public snapshots and YAML cannot preserve.`
      }
      for (const key of Object.getOwnPropertyNames(value)) {
        const desc = Object.getOwnPropertyDescriptor(value, key)!
        if (!desc.enumerable || desc.get !== undefined || desc.set !== undefined) {
          return `Decoded value at "${path}.${key}" uses a non-enumerable property or accessor that public snapshots and YAML cannot preserve.`
        }
        const issue = validateDecodedValue(desc.value, `${path}.${key}`, seen)
        if (issue) return issue
      }
      return undefined
    } finally {
      seen.delete(value)
    }
  }
  return `Decoded value at "${path}" is outside the supported decoded value boundary.`
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (
      !Array.isArray(a) ||
      !Array.isArray(b) ||
      Object.getPrototypeOf(a) !== Object.getPrototypeOf(b) ||
      a.length !== b.length
    ) {
      return false
    }
    for (let i = 0; i < a.length; i++) {
      if ((i in a) !== (i in b)) return false
      if (!deepEqual(a[i], b[i])) return false
    }
    return true
  }
  if (a instanceof Date || b instanceof Date) {
    if (
      !(a instanceof Date) ||
      !(b instanceof Date) ||
      Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)
    ) {
      return false
    }
    return Object.is(a.getTime(), b.getTime())
  }
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false
  if (!isPlainRecord(a) || !isPlainRecord(b)) return false
  const keysA = Object.keys(a as Record<string, unknown>)
  const keysB = Object.keys(b as Record<string, unknown>)
  if (keysA.length !== keysB.length) return false
  for (const key of keysA) {
    if (!Object.hasOwn(b, key)) return false
    if (!deepEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])) {
      return false
    }
  }
  return true
}

function normalizePredicateList<P extends (...args: any[]) => boolean>(
  input: PredicateInput<P> | undefined,
  label: string,
): readonly P[] {
  if (input === undefined) return []
  if (typeof input === "function") return [input]
  if (!Array.isArray(input)) {
    throw new TypeError(`${label} must be a predicate function or array of predicate functions.`)
  }
  for (let i = 0; i < input.length; i++) {
    if (typeof input[i] !== "function") {
      throw new TypeError(`${label}[${i}] must be a predicate function.`)
    }
  }
  return [...input]
}

function assertNonBlank(value: unknown, label: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${label} must be a non-blank string.`)
  }
  return value
}

function assertDataSchema(value: unknown, label: string): void {
  if (!S.isSchema(value)) {
    throw new TypeError(`${label} must be a valid Effect Schema.`)
  }
}

const STRICT_DECODE = { onExcessProperty: "error" } as const

function decodeWithSchema<T>(
  schema: DataSchema<T>,
  raw: unknown,
):
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly issues: readonly string[] } {
  try {
    const result = S.decodeUnknownResult(schema, STRICT_DECODE)(raw)
    if (Result.isSuccess(result)) {
      return { ok: true, value: result.success }
    }
    const msg = String(result.failure)
    return { ok: false, issues: msg ? [msg] : ["Schema validation failed."] }
  } catch (err) {
    return {
      ok: false,
      issues: [err instanceof Error ? err.message : String(err)],
    }
  }
}

function encodeWithSchema<T>(
  schema: DataSchema<T>,
  value: unknown,
):
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly issues: readonly string[] } {
  try {
    const result = S.encodeUnknownResult(schema, STRICT_DECODE)(value)
    if (Result.isSuccess(result)) {
      return { ok: true, value: result.success }
    }
    const msg = String(result.failure)
    return { ok: false, issues: msg ? [msg] : ["Schema encoding failed."] }
  } catch (err) {
    return {
      ok: false,
      issues: [err instanceof Error ? err.message : String(err)],
    }
  }
}

function describeRefinementMismatch(
  stateId: string,
  baseValue: unknown,
  stateValue: unknown,
): string {
  if (isPlainRecord(baseValue) && isPlainRecord(stateValue)) {
    const dropped = Object.keys(baseValue).filter((k) => !Object.hasOwn(stateValue, k))
    const added = Object.keys(stateValue).filter((k) => !Object.hasOwn(baseValue, k))
    const changed = Object.keys(baseValue).filter(
      (k) => Object.hasOwn(stateValue, k) && !deepEqual(baseValue[k], stateValue[k]),
    )
    const parts: string[] = []
    if (dropped.length > 0) parts.push(`dropped base field(s): ${dropped.join(", ")}`)
    if (added.length > 0) parts.push(`added unexpected field(s): ${added.join(", ")}`)
    if (changed.length > 0) parts.push(`altered base field(s): ${changed.join(", ")}`)
    if (parts.length > 0) {
      return `State "${stateId}" schema is not a refinement of the base schema (${parts.join("; ")}).`
    }
  }
  return `State "${stateId}" schema is not a refinement of the base schema: decoded value does not match base data.`
}

function validateStateRefinement(
  wf: Workflow<any, any, any, any>,
  targetState: State<any, any, any, any>,
  baseValue: unknown,
):
  | { readonly ok: true }
  | { readonly ok: false; readonly kind: "state_schema"; readonly issues: readonly string[] } {
  if (targetState.schema === undefined) return { ok: true }
  if (!S.isSchema(targetState.schema)) {
    return {
      ok: false,
      kind: "state_schema",
      issues: [`State "${targetState.id}" schema is not a valid Effect Schema.`],
    }
  }
  const stateTypeSchema = S.toType(targetState.schema as S.Top) as DataSchema<unknown>
  const stateDecoded = decodeWithSchema(stateTypeSchema, baseValue)
  if (!stateDecoded.ok) {
    return { ok: false, kind: "state_schema", issues: stateDecoded.issues }
  }
  const stateShapeIssue = validateDecodedValue(stateDecoded.value, "data")
  if (stateShapeIssue) {
    return { ok: false, kind: "state_schema", issues: [stateShapeIssue] }
  }
  if (!deepEqual(baseValue, stateDecoded.value)) {
    return {
      ok: false,
      kind: "state_schema",
      issues: [describeRefinementMismatch(targetState.id, baseValue, stateDecoded.value)],
    }
  }
  const baseTypeSchema = S.toType(wf.schema as S.Top) as DataSchema<unknown>
  const baseRecheck = decodeWithSchema(baseTypeSchema, stateDecoded.value)
  if (!baseRecheck.ok || !deepEqual(baseValue, baseRecheck.value)) {
    return {
      ok: false,
      kind: "state_schema",
      issues: [
        `State "${targetState.id}" schema output failed base schema revalidation${
          baseRecheck.ok ? "" : `: ${baseRecheck.issues.join("; ")}`
        }.`,
      ],
    }
  }
  return { ok: true }
}

/**
 * Decode persisted (encoded-side) `rawData` strictly through the workflow's
 * base schema, check the explicit decoded-value boundary before any clone can
 * lose data, and validate (if present) the target state's refined schema on
 * the decoded value.
 */
export function validateDataForState(
  wf: Workflow<any, any, any, any>,
  targetState: State<any, any, any, any>,
  rawData: unknown,
):
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly kind: "schema" | "state_schema"; readonly issues: readonly string[] } {
  if (!S.isSchema(wf.schema)) {
    return {
      ok: false,
      kind: "schema",
      issues: [`Workflow "${wf.id}" schema is not a valid Effect Schema.`],
    }
  }
  const baseDecoded = decodeWithSchema(wf.schema, rawData)
  if (!baseDecoded.ok) {
    return { ok: false, kind: "schema", issues: baseDecoded.issues }
  }
  const decodedIssue = validateDecodedValue(baseDecoded.value, "data")
  if (decodedIssue) {
    return { ok: false, kind: "schema", issues: [decodedIssue] }
  }
  const refined = validateStateRefinement(wf, targetState, baseDecoded.value)
  if (!refined.ok) return refined
  return { ok: true, value: baseDecoded.value }
}

/**
 * Validate a public decoded `decodedInput` value against the explicit decoded
 * boundary, workflow base schema, and target state refinement, encode it via
 * the workflow codec, round-trip the encoded representation through
 * `roundTripEncoded`, re-decode it using `validateDataForState`, and verify
 * it survives the frozen public snapshot round-trip before any file is written.
 */
export function prepareDataForState(
  wf: Workflow<any, any, any, any>,
  targetState: State<any, any, any, any>,
  decodedInput: unknown,
  roundTripEncoded: (
    encoded: unknown,
  ) =>
    | { readonly ok: true; readonly value: unknown }
    | { readonly ok: false; readonly issues: readonly string[] },
):
  | { readonly ok: true; readonly decoded: unknown; readonly encoded: unknown }
  | { readonly ok: false; readonly kind: "schema" | "state_schema"; readonly issues: readonly string[] } {
  if (!S.isSchema(wf.schema)) {
    return {
      ok: false,
      kind: "schema",
      issues: [`Workflow "${wf.id}" schema is not a valid Effect Schema.`],
    }
  }
  const inputShapeIssue = validateDecodedValue(decodedInput, "data")
  if (inputShapeIssue) {
    return { ok: false, kind: "schema", issues: [inputShapeIssue] }
  }
  const baseTypeSchema = S.toType(wf.schema as S.Top) as DataSchema<unknown>
  const typeChecked = decodeWithSchema(baseTypeSchema, decodedInput)
  if (!typeChecked.ok) {
    return { ok: false, kind: "schema", issues: typeChecked.issues }
  }
  const canonicalDecoded = typeChecked.value
  const decodedShapeIssue = validateDecodedValue(canonicalDecoded, "data")
  if (decodedShapeIssue) {
    return { ok: false, kind: "schema", issues: [decodedShapeIssue] }
  }
  const refined = validateStateRefinement(wf, targetState, canonicalDecoded)
  if (!refined.ok) return refined

  const encodedResult = encodeWithSchema(wf.schema, canonicalDecoded)
  if (!encodedResult.ok) {
    return { ok: false, kind: "schema", issues: encodedResult.issues }
  }

  const persisted = roundTripEncoded(encodedResult.value)
  if (!persisted.ok) {
    return { ok: false, kind: "schema", issues: persisted.issues }
  }

  const redecoded = validateDataForState(wf, targetState, persisted.value)
  if (!redecoded.ok) {
    return {
      ok: false,
      kind: redecoded.kind,
      issues: [
        `Persisted YAML representation cannot be decoded back by workflow "${wf.id}" schema: ${redecoded.issues.join("; ")}`,
      ],
    }
  }
  if (!deepEqual(canonicalDecoded, redecoded.value)) {
    return {
      ok: false,
      kind: "schema",
      issues: [
        `Workflow "${wf.id}" data does not round-trip losslessly through its persisted YAML representation.`,
      ],
    }
  }

  let snapshotted: unknown
  try {
    snapshotted = freezeClone(redecoded.value)
  } catch (err) {
    return {
      ok: false,
      kind: "schema",
      issues: [
        `Workflow "${wf.id}" decoded data cannot be cloned into a public snapshot: ${err instanceof Error ? err.message : String(err)}`,
      ],
    }
  }
  const snapShapeIssue = validateDecodedValue(snapshotted, "data")
  if (snapShapeIssue) {
    return { ok: false, kind: "schema", issues: [snapShapeIssue] }
  }
  if (!deepEqual(canonicalDecoded, snapshotted)) {
    return {
      ok: false,
      kind: "schema",
      issues: [
        `Workflow "${wf.id}" data does not survive the public snapshot round-trip losslessly.`,
      ],
    }
  }
  const snapTypeChecked = decodeWithSchema(baseTypeSchema, snapshotted)
  if (!snapTypeChecked.ok || !deepEqual(canonicalDecoded, snapTypeChecked.value)) {
    return {
      ok: false,
      kind: "schema",
      issues: [
        `Workflow "${wf.id}" public snapshot failed schema revalidation${
          snapTypeChecked.ok ? "" : `: ${snapTypeChecked.issues.join("; ")}`
        }.`,
      ],
    }
  }
  const snapRefined = validateStateRefinement(wf, targetState, snapshotted)
  if (!snapRefined.ok) return snapRefined

  return { ok: true, decoded: redecoded.value, encoded: persisted.value }
}

// ---------------------------------------------------------------------------
// Definition validation
// ---------------------------------------------------------------------------

export function validateWorkflowDefinition(
  wf: Workflow<any, any, any, any>,
  label = wf?.id ?? "workflow",
): void {
  if (!wf || typeof wf !== "object") {
    throw new Error(`Workflow "${label}" must be an object.`)
  }
  assertNonBlank(wf.id, `Workflow "${label}" id`)
  assertNonBlank(wf.description, `Workflow "${label}" description`)
  assertDataSchema(wf.schema, `Workflow "${label}" schema`)

  const meta = getWorkflowMeta(wf)
  const ownerToken = meta?.ownerToken
  if (!ownerToken) {
    throw new Error(
      `Workflow "${label}" was not constructed with defineModel/extendWorkflow (missing ownership token).`,
    )
  }

  if (!wf.states || typeof wf.states !== "object" || Object.keys(wf.states).length === 0) {
    throw new Error(`Workflow "${label}" must declare at least one state.`)
  }
  for (const [key, st] of Object.entries(wf.states)) {
    if (!isStateValue(st)) {
      throw new Error(`Workflow "${label}" state "${key}" is not a typed State value.`)
    }
    if (st[OWNER_TOKEN] !== ownerToken || !Object.hasOwn(wf.states, st.id)) {
      throw new Error(`Workflow "${label}" state "${key}" belongs to a foreign workflow.`)
    }
    if (st.id !== key) {
      throw new Error(`Workflow "${label}" state key "${key}" does not match state.id "${st.id}".`)
    }
    assertNonBlank(st.description, `Workflow "${label}" state "${key}" description`)
    if (typeof st.complete !== "boolean") {
      throw new Error(`Workflow "${label}" state "${key}" complete flag must be boolean.`)
    }
    if (st.schema !== undefined) {
      assertDataSchema(st.schema, `Workflow "${label}" state "${key}" schema`)
    }
    if (!Array.isArray(st.invariants)) {
      throw new TypeError(`Workflow "${label}" state "${key}" invariants must be an array.`)
    }
    for (let j = 0; j < st.invariants.length; j++) {
      if (typeof st.invariants[j] !== "function") {
        throw new TypeError(
          `Workflow "${label}" state "${key}" invariants[${j}] must be a function.`,
        )
      }
    }
  }

  if (!wf.roles || typeof wf.roles !== "object") {
    throw new Error(`Workflow "${label}" must declare a roles map.`)
  }
  for (const [key, r] of Object.entries(wf.roles)) {
    if (!isRoleValue(r)) {
      throw new Error(`Workflow "${label}" role "${key}" is not a typed Role value.`)
    }
    if (r[OWNER_TOKEN] !== ownerToken) {
      throw new Error(`Workflow "${label}" role "${key}" belongs to a foreign workflow.`)
    }
    if (r.id !== key) {
      throw new Error(`Workflow "${label}" role key "${key}" does not match role.id "${r.id}".`)
    }
    assertNonBlank(r.description, `Workflow "${label}" role "${key}" description`)
    if (r.matches !== undefined && typeof r.matches !== "function") {
      throw new TypeError(
        `Workflow "${label}" role "${key}" matches must be a predicate function.`,
      )
    }
  }

  if (!isStateValue(wf.initial)) {
    throw new Error(
      `Workflow "${label}" initial state must be a typed State value (raw strings are not allowed).`,
    )
  }
  if (
    wf.initial[OWNER_TOKEN] !== ownerToken ||
    !Object.is(getOwn(wf.states, wf.initial.id), wf.initial)
  ) {
    throw new Error(
      `Workflow "${label}" initial state "${wf.initial.id}" does not belong to this workflow.`,
    )
  }

  if (!Array.isArray(wf.transitions)) {
    throw new Error(`Workflow "${label}" transitions must be an array of transition rows.`)
  }
  const seenEdges = new Map<string, number>()
  for (let i = 0; i < wf.transitions.length; i++) {
    const row = wf.transitions[i]
    if (!row || typeof row !== "object") {
      throw new Error(`Workflow "${label}" transition row ${i} must be an object.`)
    }
    if (!isStateValue(row.from)) {
      throw new Error(
        `Workflow "${label}" transition row ${i} "from" must be a typed State value (got ${String(row.from)}).`,
      )
    }
    if (
      row.from[OWNER_TOKEN] !== ownerToken ||
      !Object.is(getOwn(wf.states, row.from.id), row.from)
    ) {
      throw new Error(
        `Workflow "${label}" transition row ${i} "from" state "${row.from.id}" belongs to a foreign workflow or is not declared.`,
      )
    }
    if (!isStateValue(row.to)) {
      throw new Error(
        `Workflow "${label}" transition row ${i} "to" must be a typed State value (got ${String(row.to)}).`,
      )
    }
    if (
      row.to[OWNER_TOKEN] !== ownerToken ||
      !Object.is(getOwn(wf.states, row.to.id), row.to)
    ) {
      throw new Error(
        `Workflow "${label}" transition row ${i} "to" state "${row.to.id}" belongs to a foreign workflow or is not declared.`,
      )
    }
    if (row.from.id === row.to.id) {
      throw new Error(
        `Workflow "${label}" transition row ${i} is a self-loop (${row.from.id} -> ${row.to.id}); in-state edits use update() instead of self-loops.`,
      )
    }
    const edgeKey = `${row.from.id}\0${row.to.id}`
    const prevIdx = seenEdges.get(edgeKey)
    if (prevIdx !== undefined) {
      throw new Error(
        `Workflow "${label}" has duplicate transition (${row.from.id} -> ${row.to.id}) at rows ${prevIdx} and ${i}.`,
      )
    }
    seenEdges.set(edgeKey, i)

    if (row.by !== undefined) {
      if (isRoleValue(row.by)) {
        if (
          row.by[OWNER_TOKEN] !== ownerToken ||
          !Object.is(getOwn(wf.roles, row.by.id), row.by)
        ) {
          throw new Error(
            `Workflow "${label}" transition row ${i} "by" role "${row.by.id}" belongs to a foreign workflow or is not declared.`,
          )
        }
      } else if (typeof row.by !== "function") {
        throw new Error(
          `Workflow "${label}" transition row ${i} "by" must be a typed Role value or boolean predicate function.`,
        )
      }
    }
    if (!Array.isArray(row.requires)) {
      throw new TypeError(`Workflow "${label}" transition row ${i} requires must be an array.`)
    }
    for (let j = 0; j < row.requires.length; j++) {
      if (typeof row.requires[j] !== "function") {
        throw new TypeError(
          `Workflow "${label}" transition row ${i} requires[${j}] must be a function.`,
        )
      }
    }
    if (row.description !== undefined) {
      assertNonBlank(row.description, `Workflow "${label}" transition row ${i} description`)
    }
  }
  if (wf.dependencies !== undefined && typeof wf.dependencies !== "function") {
    throw new TypeError(`Workflow "${label}" dependencies must be a function.`)
  }
}

export function validateProjectDefinition(project: ProjectDefinition): void {
  if (
    !project ||
    typeof project !== "object" ||
    !project.workflows ||
    typeof project.workflows !== "object"
  ) {
    throw new Error("Project must be an object with a workflows map.")
  }
  const entries = Object.entries(project.workflows)
  if (entries.length === 0) {
    throw new Error("Project must declare at least one workflow.")
  }
  for (const [type, wf] of entries) {
    assertNonBlank(type, "Workflow type key")
    validateWorkflowDefinition(wf, type)
  }
}

// ---------------------------------------------------------------------------
// defineModel & extendWorkflow
// ---------------------------------------------------------------------------

/**
 * Define a workflow's typed vocabulary (states with optional refined schemas &
 * continuing invariants, plus optional roles) and return a model whose
 * `.workflow(...)` produces an ordinary plain `Workflow` object.
 */
export function defineModel<
  const Owner extends string,
  Data,
  const StateSpecs extends Record<string, StateDef<NoInfer<Data>, string>>,
  const RoleSpecs extends Record<string, RoleDef<NoInfer<Data>, NoInfer<keyof StateSpecs & string>>> = {},
>(spec: {
  readonly id: Owner
  readonly description: string
  readonly schema: DataSchema<Data>
  readonly states: StateSpecs & ValidStateSpecs<StateSpecs, NoInfer<Data>>
  readonly roles?: RoleSpecs &
    Record<string, RoleDef<NoInfer<Data>, NoInfer<keyof StateSpecs & string>>>
}): WorkflowModel<
  Owner,
  Data,
  StatesMap<StateSpecs, Owner, Data>,
  RolesMap<RoleSpecs, Owner, Data, keyof StateSpecs & string>
> {
  assertNonBlank(spec.id, "Workflow id")
  assertNonBlank(spec.description, `Workflow "${spec.id}" description`)
  assertDataSchema(spec.schema, `Workflow "${spec.id}" schema`)

  const ownerToken = Symbol(spec.id)

  const statesRecord: Record<string, State<string, Owner, any, Data>> = {}
  for (const [key, def] of Object.entries(spec.states)) {
    assertNonBlank(key, `Workflow "${spec.id}" state id`)
    assertNonBlank(def.description, `Workflow "${spec.id}" state "${key}" description`)
    if (def.schema !== undefined) {
      assertDataSchema(def.schema, `Workflow "${spec.id}" state "${key}" schema`)
    }
    const invariants = normalizePredicateList(
      def.invariants,
      `Workflow "${spec.id}" state "${key}" invariants`,
    )
    setOwn(
      statesRecord,
      key,
      Object.freeze({
        [KIND]: "state" as const,
        [OWNER]: spec.id,
        [OWNER_TOKEN]: ownerToken,
        id: key,
        description: def.description,
        complete: def.complete ?? false,
        ...(def.schema ? { schema: def.schema } : {}),
        invariants: Object.freeze(invariants),
      }),
    )
  }
  if (Object.keys(statesRecord).length === 0) {
    throw new Error(`Workflow "${spec.id}" must declare at least one state.`)
  }
  Object.freeze(statesRecord)

  const rolesRecord: Record<string, Role<string, Owner, Data, keyof StateSpecs & string>> = {}
  for (const [key, def] of Object.entries(spec.roles ?? {})) {
    assertNonBlank(key, `Workflow "${spec.id}" role id`)
    assertNonBlank(def.description, `Workflow "${spec.id}" role "${key}" description`)
    if (def.matches !== undefined && typeof def.matches !== "function") {
      throw new TypeError(
        `Workflow "${spec.id}" role "${key}" matches must be a predicate function.`,
      )
    }
    setOwn(
      rolesRecord,
      key,
      Object.freeze({
        [KIND]: "role" as const,
        [OWNER]: spec.id,
        [OWNER_TOKEN]: ownerToken,
        id: key,
        description: def.description,
        ...(def.matches ? { matches: def.matches } : {}),
      }),
    )
  }
  Object.freeze(rolesRecord)

  const states = statesRecord as unknown as StatesMap<StateSpecs, Owner, Data>
  const roles = rolesRecord as RolesMap<RoleSpecs, Owner, Data, keyof StateSpecs & string>

  return {
    id: spec.id,
    description: spec.description,
    schema: spec.schema,
    states,
    roles,
    workflow(wfSpec) {
      if (!Array.isArray(wfSpec.transitions)) {
        throw new Error(`Workflow "${spec.id}" transitions must be an array.`)
      }
      const normalizedTransitions: TransitionRow<
        StatesMap<StateSpecs, Owner, Data>[keyof StateSpecs & string],
        RolesMap<RoleSpecs, Owner, Data, keyof StateSpecs & string>[keyof RoleSpecs & string]
      >[] = wfSpec.transitions.map((raw, i) => ({
        ...(raw.description !== undefined ? { description: raw.description } : {}),
        from: raw.from,
        to: raw.to,
        ...(raw.by !== undefined ? { by: raw.by } : {}),
        requires: normalizePredicateList(
          raw.requires,
          `Workflow "${spec.id}" transition[${i}] requires`,
        ),
      }))

      const wf: Workflow<
        Data,
        Owner,
        StatesMap<StateSpecs, Owner, Data>,
        RolesMap<RoleSpecs, Owner, Data, keyof StateSpecs & string>
      > = {
        id: spec.id,
        description: spec.description,
        schema: spec.schema,
        states,
        roles,
        initial: wfSpec.initial,
        transitions: normalizedTransitions,
        ...(wfSpec.dependencies ? { dependencies: wfSpec.dependencies } : {}),
      }

      attachWorkflowMeta(wf, { ownerToken })
      validateWorkflowDefinition(wf, spec.id)
      return wf
    },
  }
}

export interface TransitionUpdateSpec<
  Data = any,
  S extends State<any, any, any, any> = State<any, any, any, any>,
  R extends Role<any, any, any, any> = Role<any, any, any, any>,
> {
  readonly from: S
  readonly to: S
  readonly description?: string
  readonly by?: R | StatePredicate<Data, S["id"]>
  readonly appendRequires?: PredicateInput<StatePredicate<Data, S["id"]>>
  readonly replaceRequires?: PredicateInput<StatePredicate<Data, S["id"]>>
}

export interface StateInvariantUpdateSpec<
  Data = any,
  S extends State<any, any, any, any> = State<any, any, any, any>,
> {
  readonly state: S
  readonly appendInvariants?: PredicateInput<StatePredicate<Data, S["id"]>>
  readonly replaceInvariants?: PredicateInput<StatePredicate<Data, S["id"]>>
}

type NonCollidingSpecs<Base, Added> = {
  readonly [K in keyof Added]: K extends keyof Base ? never : Added[K]
}

type SafeAddedRoles<
  Specs extends Record<string, RoleDef<any, any>>,
  Owner extends string,
  Data,
  Status extends string,
> = string extends keyof Specs ? {} : RolesMap<Specs, Owner, Data, Status>

/**
 * Derive a new ordinary Workflow object without mutating `base` and while
 * preserving nominal ownership so base State and Role values stay valid.
 */
export function extendWorkflow<
  Data,
  Owner extends string,
  States extends Record<string, State<any, Owner, any, Data>>,
  BaseRoles extends Record<string, Role<any, Owner, any, any>>,
  const AddedRoleSpecs extends Record<string, RoleDef<Data, States[keyof States]["id"]>> = {},
>(
  base: Workflow<Data, Owner, States, BaseRoles>,
  edits: {
    readonly description?: string
    readonly roles?: AddedRoleSpecs & NonCollidingSpecs<BaseRoles, AddedRoleSpecs>
    readonly states?: readonly StateInvariantUpdateSpec<NoInfer<Data>, States[keyof States]>[]
    readonly updateTransitions?: readonly TransitionUpdateSpec<
      NoInfer<Data>,
      States[keyof States],
      (BaseRoles &
        SafeAddedRoles<
          NoInfer<AddedRoleSpecs>,
          Owner,
          NoInfer<Data>,
          States[keyof States]["id"]
        >)[keyof (BaseRoles &
        SafeAddedRoles<
          NoInfer<AddedRoleSpecs>,
          Owner,
          NoInfer<Data>,
          States[keyof States]["id"]
        >)]
    >[]
    readonly addTransitions?: (vocab: {
      readonly states: States
      readonly roles: BaseRoles &
        SafeAddedRoles<
          NoInfer<AddedRoleSpecs>,
          Owner,
          NoInfer<Data>,
          States[keyof States]["id"]
        >
    }) => readonly TransitionRowSpec<
      NoInfer<Data>,
      States[keyof States],
      (BaseRoles &
        SafeAddedRoles<
          NoInfer<AddedRoleSpecs>,
          Owner,
          NoInfer<Data>,
          States[keyof States]["id"]
        >)[keyof (BaseRoles &
        SafeAddedRoles<
          NoInfer<AddedRoleSpecs>,
          Owner,
          NoInfer<Data>,
          States[keyof States]["id"]
        >)]
    >[]
    readonly dependencies?: (ctx: {
      readonly item: WorkItem<NoInfer<Data>, States[keyof States]["id"]>
      readonly work: WorkView
    }) => readonly string[]
  },
): Workflow<
  Data,
  Owner,
  States,
  BaseRoles & SafeAddedRoles<AddedRoleSpecs, Owner, Data, States[keyof States]["id"]>
> {
  validateWorkflowDefinition(base, base.id)
  const ownerToken = getWorkflowMeta(base)!.ownerToken

  const statesRecord: Record<string, State<any, Owner, any, Data>> = {}
  for (const [key, st] of Object.entries(base.states)) {
    setOwn(statesRecord, key, st)
  }
  if (edits.states) {
    for (let i = 0; i < edits.states.length; i++) {
      const edit = edits.states[i]!
      if (!isStateValue(edit.state) || edit.state[OWNER_TOKEN] !== ownerToken) {
        throw new Error(`extendWorkflow states[${i}] must be a State owned by "${base.id}".`)
      }
      if (edit.appendInvariants !== undefined && edit.replaceInvariants !== undefined) {
        throw new Error(
          `extendWorkflow states[${i}] cannot specify both appendInvariants and replaceInvariants.`,
        )
      }
      const current = getOwn(statesRecord, edit.state.id)
      if (!current) {
        throw new Error(`Unknown state "${edit.state.id}" on workflow "${base.id}".`)
      }
      let nextInvariants = [...current.invariants]
      if (edit.replaceInvariants !== undefined) {
        nextInvariants = [
          ...normalizePredicateList(
            edit.replaceInvariants,
            `extendWorkflow states[${i}].replaceInvariants`,
          ),
        ]
      } else if (edit.appendInvariants !== undefined) {
        nextInvariants = [
          ...nextInvariants,
          ...normalizePredicateList(
            edit.appendInvariants,
            `extendWorkflow states[${i}].appendInvariants`,
          ),
        ]
      }
      setOwn(
        statesRecord,
        edit.state.id,
        Object.freeze({
          ...current,
          invariants: Object.freeze(nextInvariants),
        }),
      )
    }
  }
  Object.freeze(statesRecord)
  const nextStates = statesRecord as States

  const rolesRecord: Record<string, Role<any, Owner, any, any>> = {}
  for (const [key, r] of Object.entries(base.roles)) {
    setOwn(rolesRecord, key, r)
  }
  if (edits.roles) {
    for (const [key, def] of Object.entries(edits.roles)) {
      if (Object.hasOwn(rolesRecord, key)) {
        throw new Error(`Role "${key}" already exists on workflow "${base.id}".`)
      }
      assertNonBlank(key, `Added role id on workflow "${base.id}"`)
      assertNonBlank(def?.description, `Added role "${key}" on workflow "${base.id}" description`)
      if (def.matches !== undefined && typeof def.matches !== "function") {
        throw new TypeError(`Added role "${key}" matches must be a predicate function.`)
      }
      setOwn(
        rolesRecord,
        key,
        Object.freeze({
          [KIND]: "role" as const,
          [OWNER]: base.id,
          [OWNER_TOKEN]: ownerToken,
          id: key,
          description: def.description,
          ...(def.matches ? { matches: def.matches } : {}),
        }),
      )
    }
  }
  Object.freeze(rolesRecord)
  const combinedRoles = rolesRecord as BaseRoles &
    SafeAddedRoles<AddedRoleSpecs, Owner, Data, States[keyof States]["id"]>

  const rebindState = (st: State<any, any, any, any>): State<any, any, any, any> =>
    getOwn(nextStates, st.id) ?? st

  const nextTransitions: TransitionRow<any, any>[] = base.transitions.map((row) => ({
    ...row,
    from: rebindState(row.from),
    to: rebindState(row.to),
    requires: [...row.requires],
  }))

  if (edits.updateTransitions) {
    for (let u = 0; u < edits.updateTransitions.length; u++) {
      const upd = edits.updateTransitions[u]!
      if (!isStateValue(upd.from) || upd.from[OWNER_TOKEN] !== ownerToken) {
        throw new Error(
          `extendWorkflow updateTransitions[${u}] "from" must be a State owned by "${base.id}".`,
        )
      }
      if (!isStateValue(upd.to) || upd.to[OWNER_TOKEN] !== ownerToken) {
        throw new Error(
          `extendWorkflow updateTransitions[${u}] "to" must be a State owned by "${base.id}".`,
        )
      }
      if (upd.appendRequires !== undefined && upd.replaceRequires !== undefined) {
        throw new Error(
          `extendWorkflow updateTransitions[${u}] cannot specify both appendRequires and replaceRequires.`,
        )
      }
      const rowIndex = nextTransitions.findIndex(
        (r) => r.from.id === upd.from.id && r.to.id === upd.to.id,
      )
      if (rowIndex === -1) {
        throw new Error(
          `Cannot update unknown transition (${upd.from.id} -> ${upd.to.id}) on workflow "${base.id}".`,
        )
      }
      const current = nextTransitions[rowIndex]!

      let nextBy = current.by
      if (upd.by !== undefined) {
        if (isRoleValue(upd.by) && upd.by[OWNER_TOKEN] !== ownerToken) {
          throw new Error(
            `extendWorkflow updateTransitions[${u}] "by" role belongs to a foreign workflow.`,
          )
        }
        nextBy = upd.by
      }

      let nextRequires = [...current.requires]
      if (upd.replaceRequires !== undefined) {
        nextRequires = [
          ...normalizePredicateList(
            upd.replaceRequires,
            `extendWorkflow updateTransitions[${u}].replaceRequires`,
          ),
        ]
      } else if (upd.appendRequires !== undefined) {
        nextRequires = [
          ...nextRequires,
          ...normalizePredicateList(
            upd.appendRequires,
            `extendWorkflow updateTransitions[${u}].appendRequires`,
          ),
        ]
      }

      nextTransitions[rowIndex] = {
        ...current,
        ...(upd.description !== undefined ? { description: upd.description } : {}),
        ...(nextBy !== undefined ? { by: nextBy } : {}),
        requires: nextRequires,
      }
    }
  }

  if (edits.addTransitions) {
    const added = edits.addTransitions({ states: nextStates, roles: combinedRoles })
    if (!Array.isArray(added)) {
      throw new TypeError(`extendWorkflow "addTransitions" must return an array of transition rows.`)
    }
    for (let a = 0; a < added.length; a++) {
      const raw = added[a]!
      if (!isStateValue(raw.from) || raw.from[OWNER_TOKEN] !== ownerToken) {
        throw new Error(
          `extendWorkflow addTransitions[${a}] "from" must be a State owned by "${base.id}".`,
        )
      }
      if (!isStateValue(raw.to) || raw.to[OWNER_TOKEN] !== ownerToken) {
        throw new Error(
          `extendWorkflow addTransitions[${a}] "to" must be a State owned by "${base.id}".`,
        )
      }
      nextTransitions.push({
        ...(raw.description !== undefined ? { description: raw.description } : {}),
        from: rebindState(raw.from),
        to: rebindState(raw.to),
        ...(raw.by !== undefined ? { by: raw.by } : {}),
        requires: normalizePredicateList(
          raw.requires,
          `extendWorkflow addTransitions[${a}].requires`,
        ),
      })
    }
  }

  const extended: Workflow<
    Data,
    Owner,
    States,
    BaseRoles & SafeAddedRoles<AddedRoleSpecs, Owner, Data, States[keyof States]["id"]>
  > = {
    ...base,
    ...(edits.description !== undefined ? { description: edits.description } : {}),
    states: nextStates,
    roles: combinedRoles,
    initial: rebindState(base.initial) as States[keyof States],
    transitions: nextTransitions,
    ...(edits.dependencies !== undefined ? { dependencies: edits.dependencies } : {}),
  }

  attachWorkflowMeta(extended, { ownerToken })
  validateWorkflowDefinition(extended, extended.id)
  return extended
}

// ---------------------------------------------------------------------------
// Graph analysis (pure, never runs predicates)
// ---------------------------------------------------------------------------

export interface WorkflowGraphInfo {
  readonly reachableStates: readonly string[]
  readonly unreachableStates: readonly string[]
  readonly completeStates: readonly string[]
  readonly terminalStates: readonly string[]
  readonly cycles: readonly (readonly string[])[]
}

export function analyzeWorkflowGraph(wf: Workflow<any, any, any, any>): WorkflowGraphInfo {
  const stateIds = Object.keys(wf.states)
  const adj = new Map<string, string[]>()
  for (const id of stateIds) adj.set(id, [])
  for (const row of wf.transitions) {
    adj.get(row.from.id)?.push(row.to.id)
  }

  const reachable = new Set<string>([wf.initial.id])
  const queue: string[] = [wf.initial.id]
  while (queue.length > 0) {
    const curr = queue.shift()!
    for (const next of adj.get(curr) ?? []) {
      if (!reachable.has(next)) {
        reachable.add(next)
        queue.push(next)
      }
    }
  }

  const reachableStates = stateIds.filter((id) => reachable.has(id))
  const unreachableStates = stateIds.filter((id) => !reachable.has(id))
  const completeStates = stateIds.filter((id) => getOwn(wf.states, id)!.complete)
  const terminalStates = stateIds.filter((id) => (adj.get(id)?.length ?? 0) === 0)

  // Enumerate simple cycles deterministically (capped to keep huge graphs safe).
  const cycles: string[][] = []
  const seenCycles = new Set<string>()
  const MAX_CYCLES = 64

  for (const start of stateIds) {
    if (cycles.length >= MAX_CYCLES) break
    const path: string[] = [start]
    const visited = new Set<string>([start])
    const dfs = (curr: string) => {
      if (cycles.length >= MAX_CYCLES) return
      for (const next of adj.get(curr) ?? []) {
        if (next === start && path.length > 1) {
          const cycle = [...path, start]
          // Canonicalize by rotating to lexicographically smallest node in the cycle.
          const nodes = path
          let minIdx = 0
          for (let i = 1; i < nodes.length; i++) {
            if (nodes[i]! < nodes[minIdx]!) minIdx = i
          }
          const canonical = [
            ...nodes.slice(minIdx),
            ...nodes.slice(0, minIdx),
            nodes[minIdx]!,
          ]
          const key = canonical.join("->")
          if (!seenCycles.has(key)) {
            seenCycles.add(key)
            cycles.push(canonical)
          }
        } else if (!visited.has(next) && next > start) {
          visited.add(next)
          path.push(next)
          dfs(next)
          path.pop()
          visited.delete(next)
        }
      }
    }
    dfs(start)
  }

  return {
    reachableStates,
    unreachableStates,
    completeStates,
    terminalStates,
    cycles,
  }
}

// ---------------------------------------------------------------------------
// Tracked predicate & authority evaluation (captures live evidence without writes)
// ---------------------------------------------------------------------------

export function runTrackedPredicate(
  predicate: (ctx: any) => boolean,
  item: WorkItem<any, any>,
  actor: string,
  work: WorkView,
): {
  readonly status: "pass" | "fail" | "error"
  readonly predicate: PredicateText
  readonly evidence: ConditionEvidence
  readonly error?: string
} {
  const ruleMeta = getRuleMeta(predicate)
  const predicateText = describePredicate(predicate)

  let actorRead = false
  let itemIdRead = false
  let itemStatusRead = false
  const itemFields: Record<string, unknown> = {}
  const workGets: WorkGetEvidence[] = []
  const workGetKeys = new Set<string>()
  const workListMatches = new Map<string, WorkListItemEvidence>()

  const trackData = (data: unknown, sink: Record<string, unknown>) =>
    isPlainRecord(data)
      ? new Proxy(data, {
          get(target, prop, receiver) {
            if (typeof prop === "string" && Object.hasOwn(target, prop)) {
              if (!Object.hasOwn(sink, prop)) setOwn(sink, prop, snapshotValue(target[prop]))
            }
            return Reflect.get(target, prop, receiver)
          },
        })
      : data

  const trackedItemTarget = Object.freeze({
    ...item,
    data: trackData(item.data, itemFields),
  })
  const trackedItem = new Proxy(trackedItemTarget, {
    get(target, prop, receiver) {
      if (prop === "id") itemIdRead = true
      if (prop === "status") itemStatusRead = true
      return Reflect.get(target, prop, receiver)
    },
  })

  const wrapListItem = (peer: WorkItem): WorkItem =>
    new Proxy(peer, {
      get(target, prop, receiver) {
        if (prop === "status" && !workListMatches.has(target.id)) {
          workListMatches.set(target.id, {
            id: target.id,
            type: target.type,
            status: target.status,
          })
        }
        return Reflect.get(target, prop, receiver)
      },
    })

  const recordGet = (op: "get" | "read", id: string, res: WorkItem | undefined) => {
    const key = `${op}:${id}`
    if (workGetKeys.has(key)) return
    workGetKeys.add(key)
    workGets.push(
      res
        ? { op, id, found: true, type: res.type, status: res.status }
        : { op, id, found: false },
    )
  }

  const trackedWork: WorkView = Object.freeze({
    get(id: string) {
      const res = work.get(id)
      recordGet("get", id, res)
      return res
    },
    all() {
      return Object.freeze(work.all().map(wrapListItem))
    },
    read(target: any, id: string): any {
      const res = work.read(target, id)
      recordGet("read", id, res)
      return res
    },
    list(target: any): any {
      return Object.freeze(work.list(target).map(wrapListItem))
    },
  })

  const ctx: Record<string, unknown> = {}
  Object.defineProperty(ctx, "item", { enumerable: true, get: () => trackedItem })
  Object.defineProperty(ctx, "actor", {
    enumerable: true,
    get: () => {
      actorRead = true
      return actor
    },
  })
  Object.defineProperty(ctx, "work", { enumerable: true, get: () => trackedWork })

  const buildEvidence = (): ConditionEvidence => ({
    ...(actorRead ? { actor } : {}),
    ...(itemIdRead ? { itemId: item.id } : {}),
    ...(itemStatusRead ? { itemStatus: item.status } : {}),
    ...(Object.keys(itemFields).length > 0 ? { itemFields } : {}),
    ...(workGets.length > 0 ? { workGets } : {}),
    ...(workListMatches.size > 0 ? { workListMatches: [...workListMatches.values()] } : {}),
    ...(ruleMeta ? { boundArgs: ruleMeta.boundArgs, ruleArgs: ruleMeta.args } : {}),
  })

  try {
    const result: unknown = predicate(ctx)
    if (result !== null && (typeof result === "object" || typeof result === "function")) {
      const then = (result as { readonly then?: unknown }).then
      if (typeof then === "function") {
        Reflect.apply(then, result, [() => {}, () => {}])
        return {
          status: "error",
          predicate: predicateText,
          evidence: buildEvidence(),
          error: "Predicate must be synchronous and return a boolean, got a Promise/thenable.",
        }
      }
    }
    if (typeof result !== "boolean") {
      return {
        status: "error",
        predicate: predicateText,
        evidence: buildEvidence(),
        error: `Predicate must return a boolean, got ${typeof result}.`,
      }
    }
    return {
      status: result ? "pass" : "fail",
      predicate: predicateText,
      evidence: buildEvidence(),
    }
  } catch (err) {
    return {
      status: "error",
      predicate: predicateText,
      evidence: buildEvidence(),
      error: err instanceof Error ? err.message : String(err),
    }
  }
}

export function evaluateAuthority(
  by: Role<any, any, any, any> | StatePredicate<any, any>,
  item: WorkItem<any, any>,
  actor: string,
  work: WorkView,
): ConditionEvaluation {
  if (isRoleValue(by)) {
    const roleInfo = { id: by.id, description: by.description }
    if (by.matches) {
      const res = runTrackedPredicate(by.matches, item, actor, work)
      return {
        kind: "authority",
        index: 0,
        status: res.status,
        role: roleInfo,
        predicate: res.predicate,
        evidence: { ...res.evidence, actor, expectedRole: by.id },
        ...(res.error ? { error: res.error } : {}),
      }
    }
    const matched = actor === by.id || actor.startsWith(`${by.id}:`)
    return {
      kind: "authority",
      index: 0,
      status: matched ? "pass" : "fail",
      role: roleInfo,
      predicate: {
        status: "role_prefix",
        roleId: by.id,
        pattern: `actor === "${by.id}" || actor.startsWith("${by.id}:")`,
      },
      evidence: { actor, expectedRole: by.id },
    }
  }
  const res = runTrackedPredicate(by, item, actor, work)
  return {
    kind: "authority",
    index: 0,
    status: res.status,
    predicate: res.predicate,
    evidence: { actor, ...res.evidence },
    ...(res.error ? { error: res.error } : {}),
  }
}

export function computeDependencyEvidence(
  wf: Workflow<any, any, any, any>,
  item: WorkItem<any, any>,
  work: WorkView,
): DependencyEvidence | undefined {
  if (!wf.dependencies) return undefined
  const deps = [...new Set(wf.dependencies({ item, work }))].sort()
  const missing = deps.filter((depId) => !work.get(depId))
  return { unfinished: deps, missing }
}
