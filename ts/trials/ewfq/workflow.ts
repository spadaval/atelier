// Typed, introspectable state-machine workflow API, independent state-scoped operations,
// and in-memory runner for atelier-ewfq / atelier-yzrp.
// Workflows govern valid data, authority, allowed in-state updates, transitions, and continuing
// invariants with zero operations installed. Operations declare the states they accept and act
// exclusively through the same public item.update / item.transition API.
import { Result, Schema as S } from "effect"

/** Any pure Effect Schema whose decoded type is T. */
export type DataSchema<T = unknown> = S.Codec<T, unknown, never, never>

/** Non-empty string with at least one non-whitespace character. */
export const NonBlankString = S.NonEmptyString.check(S.isPattern(/\S/))

export const KIND = Symbol.for("atelier.ewfq.kind")
export const OWNER = Symbol.for("atelier.ewfq.owner")
export const OWNER_TOKEN = Symbol.for("atelier.ewfq.ownerToken")
export const WORKFLOW_META = Symbol.for("atelier.ewfq.workflowMeta")
export const RULE_META = Symbol.for("atelier.ewfq.ruleMeta")

// ---------------------------------------------------------------------------
// Bound rule metadata & runtime predicate text (Function.prototype.toString.call)
// ---------------------------------------------------------------------------

export interface BoundRuleMeta {
  readonly name?: string
  readonly original: (...args: any[]) => boolean
  readonly factory: (...args: any[]) => any
  readonly boundArgs: Readonly<Record<string, unknown>>
  readonly args: readonly unknown[]
}

export type PredicateText =
  | {
      readonly status: "available"
      readonly text: string
      readonly name?: string
      readonly boundArgs?: Readonly<Record<string, unknown>>
      readonly args?: readonly unknown[]
    }
  | {
      readonly status: "role_prefix"
      readonly roleId: string
      readonly pattern: string
    }
  | {
      readonly status: "unavailable"
      readonly reason: string
      readonly name?: string
      readonly boundArgs?: Readonly<Record<string, unknown>>
      readonly args?: readonly unknown[]
    }

export function snapshotValue(value: unknown, depth = 0): unknown {
  if (depth > 6) return "[max-depth]"
  if (
    value === null ||
    value === undefined ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value
  }
  if (typeof value === "bigint") return value.toString()
  if (typeof value === "symbol") return String(value)
  if (typeof value === "function") return `[Function ${value.name || "anonymous"}]`
  if (Array.isArray(value)) return value.map((v) => snapshotValue(v, depth + 1))
  if (value instanceof Set) return [...value].map((v) => snapshotValue(v, depth + 1))
  if (value instanceof Map) {
    return Object.fromEntries(
      [...value.entries()].map(([k, v]) => [String(k), snapshotValue(v, depth + 1)]),
    )
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = snapshotValue(v, depth + 1)
    }
    return out
  }
  return String(value)
}

export function getRuleMeta(fn: unknown): BoundRuleMeta | undefined {
  if (typeof fn !== "function") return undefined
  return (fn as unknown as { readonly [RULE_META]?: BoundRuleMeta })[RULE_META]
}

const NATIVE_CODE_RE = /\{\s*\[native code\]\s*\}/

function extractParamNames(fn: (...args: any[]) => any): readonly string[] {
  try {
    const raw = Function.prototype.toString.call(fn).trim()
    if (NATIVE_CODE_RE.test(raw)) return []
    const parenMatch =
      /^(?:async\s+)?function(?:\s+[\w$]+)?\s*\(([^)]*)\)/.exec(raw) ??
      /^(?:async\s+)?\(([^)]*)\)\s*=>/.exec(raw)
    if (parenMatch) {
      const inner = parenMatch[1]?.trim() ?? ""
      if (!inner) return []
      return inner.split(",").map((part, idx) => {
        const cleaned = part.trim().replace(/^\.\.\./, "").split("=")[0]?.trim() ?? ""
        return /^[A-Za-z_$][\w$]*$/.test(cleaned) ? cleaned : `arg${idx}`
      })
    }
    const singleMatch = /^(?:async\s+)?([A-Za-z_$][\w$]*)\s*=>/.exec(raw)
    if (singleMatch?.[1]) return [singleMatch[1]]
    return []
  } catch {
    return []
  }
}

/**
 * Wrap a parameterized predicate factory so runtime inspection preserves the original
 * predicate function and captures explicit bound arguments separately.
 */
export function defineRule<
  Args extends readonly unknown[],
  Pred extends (...args: any[]) => boolean,
>(
  factory: (...args: Args) => Pred,
  paramNames?: readonly string[],
): (...args: Args) => Pred {
  if (typeof factory !== "function") {
    throw new TypeError("defineRule expects a factory function.")
  }
  const resolvedNames = paramNames ? [...paramNames] : extractParamNames(factory)
  const wrapped = (...args: Args): Pred => {
    const original = factory(...args)
    if (typeof original !== "function") {
      throw new TypeError("defineRule factory must return a boolean predicate function.")
    }
    const snapped = args.map((arg) => snapshotValue(arg))
    const boundArgs: Record<string, unknown> = {}
    for (let i = 0; i < snapped.length; i++) {
      const key = resolvedNames[i] ?? `arg${i}`
      boundArgs[key] = snapped[i]
    }
    const bound = ((...ctxArgs: unknown[]) =>
      (original as (...a: unknown[]) => boolean)(...ctxArgs)) as Pred
    const meta: BoundRuleMeta = {
      ...(factory.name ? { name: factory.name } : {}),
      original,
      factory,
      boundArgs: Object.freeze(boundArgs),
      args: Object.freeze(snapped),
    }
    Object.defineProperty(bound, RULE_META, {
      value: meta,
      enumerable: false,
      configurable: false,
      writable: false,
    })
    return bound
  }
  return wrapped
}

/**
 * Extract readable runtime predicate text via Function.prototype.toString.call on the
 * original function (unwrapping defineRule wrappers) plus explicit bound arguments.
 * Marks native, bound, proxied, or non-printable functions honestly as unavailable.
 */
export function describePredicate(fn: unknown): PredicateText {
  if (typeof fn !== "function") {
    return {
      status: "unavailable",
      reason: `Expected a predicate function, got ${typeof fn}.`,
    }
  }
  const meta = getRuleMeta(fn)
  const target = meta ? meta.original : fn
  const name = meta?.name ?? (target.name ? target.name : undefined)
  const boundExtra = meta
    ? {
        ...(name ? { name } : {}),
        boundArgs: meta.boundArgs,
        args: meta.args,
      }
    : name
      ? { name }
      : {}

  let raw: string
  try {
    raw = Function.prototype.toString.call(target).trim()
  } catch (err) {
    return {
      status: "unavailable",
      reason: `Function.prototype.toString.call failed: ${err instanceof Error ? err.message : String(err)}`,
      ...boundExtra,
    }
  }

  if (!raw) {
    return {
      status: "unavailable",
      reason: "Function.prototype.toString.call returned empty text.",
      ...boundExtra,
    }
  }

  if (NATIVE_CODE_RE.test(raw)) {
    return {
      status: "unavailable",
      reason: "Predicate is a native, bound, or proxied function ([native code]).",
      ...boundExtra,
    }
  }

  return {
    status: "available",
    text: raw,
    ...boundExtra,
  }
}

/**
 * Pure write-check helper: verifies that only the listed top-level data fields changed
 * between `item.data` and `next.data`. Built with `defineRule` so inspection shows the
 * predicate text and bound field names.
 */
export function onlyChanges<Data extends Record<string, unknown>>(
  ...fields: readonly (keyof Data & string)[]
): WritePredicate<Data, any, Data, any> {
  const rule = defineRule(
    function onlyChanges(allowedFields: readonly string[]): WritePredicate<Data, any, Data, any> {
      const allowed = new Set(allowedFields)
      return ({ item, next }) => {
        const prev = item.data as Record<string, unknown>
        const curr = next.data as Record<string, unknown>
        const keys = new Set([...Object.keys(prev), ...Object.keys(curr)])
        for (const key of keys) {
          if (allowed.has(key)) continue
          if (JSON.stringify(prev[key]) !== JSON.stringify(curr[key])) return false
        }
        return true
      }
    },
    ["fields"],
  )
  return rule([...fields])
}

type ArrayFieldKeys<Data> = {
  [K in keyof Data & string]: Data[K] extends readonly unknown[] ? K : never
}[keyof Data & string]

type ElementOf<T> = T extends readonly (infer E)[] ? E : never

/**
 * Pure write-check helper: verifies that an array field grew by exactly one appended entry
 * while preserving all prior entries unchanged, and optionally checks the added entry.
 */
export function appendsEntry<
  Data extends Record<string, unknown>,
  K extends ArrayFieldKeys<Data>,
>(
  field: K,
  checkAdded?: (
    ctx: WriteContext<Data, any, Data, any> & { readonly added: ElementOf<Data[K]> },
  ) => boolean,
): WritePredicate<Data, any, Data, any> {
  const checkDesc = checkAdded ? describePredicate(checkAdded) : undefined
  const checkSummary =
    checkDesc?.status === "available"
      ? checkDesc.text.replace(/\s+/g, " ")
      : checkDesc?.status === "unavailable"
        ? `[unavailable: ${checkDesc.reason}]`
        : undefined
  const rule = defineRule(
    function appendsEntry(
      targetField: string,
      _entryCheck?: string,
    ): WritePredicate<Data, any, Data, any> {
      return (ctx) => {
        const prevList = (ctx.item.data as Record<string, unknown>)[targetField]
        const nextList = (ctx.next.data as Record<string, unknown>)[targetField]
        if (!Array.isArray(prevList) || !Array.isArray(nextList)) return false
        if (nextList.length !== prevList.length + 1) return false
        for (let i = 0; i < prevList.length; i++) {
          if (JSON.stringify(prevList[i]) !== JSON.stringify(nextList[i])) return false
        }
        if (!checkAdded) return true
        return checkAdded({ ...ctx, added: nextList[nextList.length - 1] as ElementOf<Data[K]> })
      }
    },
    checkSummary ? ["field", "entryCheck"] : ["field"],
  )
  return checkSummary ? rule(field, checkSummary) : rule(field)
}

// ---------------------------------------------------------------------------
// First-class typed State, Role, Workflow, and Operation types
// ---------------------------------------------------------------------------

export interface WorkItem<Data = unknown, Status extends string = string> {
  readonly id: string
  readonly type: string
  readonly status: Status
  readonly data: Data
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
  readonly invariants: readonly StatePredicate<StateData, Id>[]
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
  /** Read any item by id (deeply frozen snapshot). */
  get(id: string): WorkItem | undefined
  /** List all items in the project (deeply frozen snapshots). */
  all(): readonly WorkItem[]
  /** Read one item typed by its workflow (zero casts). */
  read<D, States extends Record<string, State<any, any, any, any>>>(
    target: Workflow<D, any, States, any>,
    id: string,
  ): WorkItem<D, States[keyof States]["id"]> | undefined
  /** Read one item typed by its data schema (zero casts). */
  read<D>(target: DataSchema<D>, id: string): WorkItem<D> | undefined
  /** List all items belonging to a workflow, typed and deeply frozen. */
  list<D, States extends Record<string, State<any, any, any, any>>>(
    target: Workflow<D, any, States, any>,
  ): readonly WorkItem<D, States[keyof States]["id"]>[]
  /** List all items whose workflow uses this data schema, typed and deeply frozen. */
  list<D>(target: DataSchema<D>): readonly WorkItem<D>[]
}

export interface ReadContext<Data, Status extends string> {
  readonly item: WorkItem<Data, Status>
  readonly actor: string
  readonly work: WorkView
}

export interface WriteContext<
  Data,
  Status extends string,
  NextData = Data,
  NextStatus extends string = Status,
> extends ReadContext<Data, Status> {
  readonly next: WorkItem<NextData, NextStatus>
}

export interface InputContext<Data, Status extends string, Input> extends ReadContext<Data, Status> {
  readonly input: Input
}

export type StatePredicate<Data = any, Status extends string = any> = (
  ctx: ReadContext<Data, Status>,
) => boolean

export type WritePredicate<
  Data = any,
  Status extends string = any,
  NextData = Data,
  NextStatus extends string = Status,
> = (ctx: WriteContext<Data, Status, NextData, NextStatus>) => boolean

export type InputPredicate<Data = any, Status extends string = any, Input = any> = (
  ctx: InputContext<Data, Status, Input>,
) => boolean

export type PredicateInput<P> = P | readonly P[]

export type StateDef<BaseData = any, Id extends string = string> = {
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

export type RoleDef<Data = any, Status extends string = any> = {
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

export interface UpdateRowSpec<
  Data = any,
  S extends State<any, any, any, any> = State<any, any, any, any>,
  R extends Role<any, any, any, any> = Role<any, any, any, any>,
> {
  readonly description?: string
  readonly state: S
  readonly by: R | StatePredicate<Data, S["id"]>
  readonly requires?: PredicateInput<StatePredicate<Data, S["id"]>>
  readonly check?: PredicateInput<WritePredicate<Data, S["id"], Data, S["id"]>>
}

export interface UpdateRow<
  S extends State<any, any, any, any> = State<any, any, any, any>,
  R extends Role<any, any, any, any> = Role<any, any, any, any>,
> {
  readonly description?: string
  readonly state: S
  readonly by: R | StatePredicate<any, any>
  readonly requires: readonly StatePredicate<any, any>[]
  readonly check: readonly WritePredicate<any, any, any, any>[]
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
  readonly check?: PredicateInput<WritePredicate<Data, S["id"], Data, S["id"]>>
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
  readonly check: readonly WritePredicate<any, any, any, any>[]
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
  readonly updates: readonly UpdateRow<States[keyof States], Roles[keyof Roles]>[]
  readonly transitions: readonly TransitionRow<States[keyof States], Roles[keyof Roles]>[]
  /** Optional pure query returning IDs of unfinished or missing items that block this item. */
  readonly dependencies?: (ctx: {
    readonly item: WorkItem<Data, States[keyof States]["id"]>
    readonly work: WorkView
  }) => readonly string[]
}

export type WorkflowData<W> = W extends Workflow<infer D, any, any, any> ? D : never
export type WorkflowStatus<W> = W extends Workflow<any, any, infer States, any>
  ? States[keyof States]["id"]
  : string

export interface ItemHandle<
  BaseData,
  Owner extends string,
  StateId extends string,
  StateData = BaseData,
> {
  readonly id: string
  readonly type: string
  readonly status: StateId
  readonly data: StateData
  update(patch: Partial<BaseData>): WriteOutcome<BaseData, string>
  transition<To extends State<any, Owner, any, any>>(
    to: To,
    patch?: Partial<BaseData>,
  ): WriteOutcome<BaseData, string>
}

export type OperationItemHandle<S> = S extends State<
  infer Id,
  infer Owner,
  infer StateData,
  infer BaseData
>
  ? ItemHandle<BaseData, Owner, Id, StateData>
  : never

export interface OperationRunContext<S extends State<any, any, any, any>, Input> {
  readonly item: OperationItemHandle<S>
  readonly actor: string
  readonly input: Input
  readonly work: WorkView
}

export interface Operation<
  Owner extends string = string,
  BaseData = any,
  S extends State<any, Owner, any, BaseData> = State<any, Owner, any, BaseData>,
  Input = any,
> {
  readonly [KIND]: "operation"
  readonly [OWNER]: Owner
  readonly [OWNER_TOKEN]: symbol
  readonly description: string
  readonly states: readonly S[]
  readonly by?: Role<any, Owner, any, any> | StatePredicate<any, any>
  readonly input?: DataSchema<Input>
  readonly requires: readonly StatePredicate<any, any>[]
  readonly validate: readonly InputPredicate<any, any, any>[]
  readonly run: (ctx: OperationRunContext<S, Input>) => WriteOutcome<any, any> | void
  readonly _input?: (input: Input) => void
}

/** A project exposes workflows (state machines) and operations as two separate collections. */
export interface Project<
  W extends Readonly<Record<string, Workflow<any, any, any, any>>> = Readonly<
    Record<string, Workflow<any, any, any, any>>
  >,
  O extends Readonly<Record<string, Operation<any, any, any, any>>> = Readonly<
    Record<string, Operation<any, any, any, any>>
  >,
> {
  readonly workflows: W
  readonly operations?: O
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
    readonly updates?: readonly UpdateRowSpec<Data, States[keyof States], Roles[keyof Roles]>[]
    readonly transitions: readonly TransitionRowSpec<Data, States[keyof States], Roles[keyof Roles]>[]
    readonly dependencies?: (ctx: {
      readonly item: WorkItem<Data, States[keyof States]["id"]>
      readonly work: WorkView
    }) => readonly string[]
  }): Workflow<Data, Owner, States, Roles>
}

// ---------------------------------------------------------------------------
// Guards, metadata, and validation
// ---------------------------------------------------------------------------

export function isStateValue(value: unknown): value is State<any, any, any, any> {
  return (
    typeof value === "object" && value !== null && (value as { [KIND]?: unknown })[KIND] === "state"
  )
}

export function isRoleValue(value: unknown): value is Role<any, any, any, any> {
  return (
    typeof value === "object" && value !== null && (value as { [KIND]?: unknown })[KIND] === "role"
  )
}

export function isOperationValue(value: unknown): value is Operation<any, any, any, any> {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { [KIND]?: unknown })[KIND] === "operation"
  )
}

export function getWorkflowMeta(
  wf: Workflow<any, any, any, any>,
): WorkflowInternalMeta | undefined {
  return (wf as unknown as { readonly [WORKFLOW_META]?: WorkflowInternalMeta })[WORKFLOW_META]
}

export function attachWorkflowMeta<W extends object>(wf: W, meta: WorkflowInternalMeta): W {
  Object.defineProperty(wf, WORKFLOW_META, {
    value: meta,
    enumerable: false,
    configurable: false,
    writable: false,
  })
  return wf
}

export function normalizePredicateList<P extends (...args: any[]) => boolean>(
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
  if (wf.initial[OWNER_TOKEN] !== ownerToken || !Object.is(wf.states[wf.initial.id], wf.initial)) {
    throw new Error(
      `Workflow "${label}" initial state "${wf.initial.id}" does not belong to this workflow.`,
    )
  }

  if (!Array.isArray(wf.updates)) {
    throw new Error(`Workflow "${label}" updates must be an array.`)
  }
  for (let i = 0; i < wf.updates.length; i++) {
    const row = wf.updates[i]
    if (!row || typeof row !== "object") {
      throw new Error(`Workflow "${label}" update row ${i} must be an object.`)
    }
    if (!isStateValue(row.state)) {
      throw new Error(
        `Workflow "${label}" update row ${i} "state" must be a typed State value (got ${String(row.state)}).`,
      )
    }
    if (row.state[OWNER_TOKEN] !== ownerToken || !Object.is(wf.states[row.state.id], row.state)) {
      throw new Error(
        `Workflow "${label}" update row ${i} "state" "${row.state.id}" belongs to a foreign workflow or is not declared.`,
      )
    }
    if (isRoleValue(row.by)) {
      if (row.by[OWNER_TOKEN] !== ownerToken || !Object.is(wf.roles[row.by.id], row.by)) {
        throw new Error(
          `Workflow "${label}" update row ${i} "by" role "${row.by.id}" belongs to a foreign workflow or is not declared.`,
        )
      }
    } else if (typeof row.by !== "function") {
      throw new Error(
        `Workflow "${label}" update row ${i} "by" must be a typed Role value or boolean predicate function.`,
      )
    }
    if (!Array.isArray(row.requires)) {
      throw new TypeError(`Workflow "${label}" update row ${i} requires must be an array.`)
    }
    for (let j = 0; j < row.requires.length; j++) {
      if (typeof row.requires[j] !== "function") {
        throw new TypeError(`Workflow "${label}" update row ${i} requires[${j}] must be a function.`)
      }
    }
    if (!Array.isArray(row.check)) {
      throw new TypeError(`Workflow "${label}" update row ${i} check must be an array.`)
    }
    for (let j = 0; j < row.check.length; j++) {
      if (typeof row.check[j] !== "function") {
        throw new TypeError(`Workflow "${label}" update row ${i} check[${j}] must be a function.`)
      }
    }
    if (row.description !== undefined) {
      assertNonBlank(row.description, `Workflow "${label}" update row ${i} description`)
    }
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
    if (row.from[OWNER_TOKEN] !== ownerToken || !Object.is(wf.states[row.from.id], row.from)) {
      throw new Error(
        `Workflow "${label}" transition row ${i} "from" state "${row.from.id}" belongs to a foreign workflow or is not declared.`,
      )
    }
    if (!isStateValue(row.to)) {
      throw new Error(
        `Workflow "${label}" transition row ${i} "to" must be a typed State value (got ${String(row.to)}).`,
      )
    }
    if (row.to[OWNER_TOKEN] !== ownerToken || !Object.is(wf.states[row.to.id], row.to)) {
      throw new Error(
        `Workflow "${label}" transition row ${i} "to" state "${row.to.id}" belongs to a foreign workflow or is not declared.`,
      )
    }
    if (row.from.id === row.to.id) {
      throw new Error(
        `Workflow "${label}" transition row ${i} is a self-loop (${row.from.id} -> ${row.to.id}); declare in-state edits in "updates" instead.`,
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
        if (row.by[OWNER_TOKEN] !== ownerToken || !Object.is(wf.roles[row.by.id], row.by)) {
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
    if (!Array.isArray(row.check)) {
      throw new TypeError(`Workflow "${label}" transition row ${i} check must be an array.`)
    }
    for (let j = 0; j < row.check.length; j++) {
      if (typeof row.check[j] !== "function") {
        throw new TypeError(
          `Workflow "${label}" transition row ${i} check[${j}] must be a function.`,
        )
      }
    }
    if (row.description !== undefined) {
      assertNonBlank(row.description, `Workflow "${label}" transition row ${i} description`)
    }
  }
}

export function validateOperationDefinition(
  op: Operation<any, any, any, any>,
  label = "operation",
): void {
  if (!isOperationValue(op)) {
    throw new Error(`Operation "${label}" is not a typed Operation created with operation(...).`)
  }
  assertNonBlank(op.description, `Operation "${label}" description`)
  if (!Array.isArray(op.states) || op.states.length === 0) {
    throw new Error(`Operation "${label}" must declare at least one typed State.`)
  }
  const ownerToken = op[OWNER_TOKEN]
  const seenStates = new Set<string>()
  for (const st of op.states) {
    if (!isStateValue(st)) {
      throw new Error(`Operation "${label}" contains a non-State value in states.`)
    }
    if (st[OWNER_TOKEN] !== ownerToken) {
      throw new Error(
        `Operation "${label}" mixes states from different workflows ("${st.id}" belongs to a foreign workflow).`,
      )
    }
    if (seenStates.has(st.id)) {
      throw new Error(`Operation "${label}" lists duplicate state "${st.id}".`)
    }
    seenStates.add(st.id)
  }
  if (op.by !== undefined) {
    if (isRoleValue(op.by)) {
      if (op.by[OWNER_TOKEN] !== ownerToken) {
        throw new Error(
          `Operation "${label}" "by" role "${op.by.id}" belongs to a foreign workflow.`,
        )
      }
    } else if (typeof op.by !== "function") {
      throw new Error(
        `Operation "${label}" "by" must be a typed Role value or boolean predicate function.`,
      )
    }
  }
  if (typeof op.run !== "function") {
    throw new TypeError(`Operation "${label}" run must be a function.`)
  }
}

export function validateProjectDefinition(project: Project): void {
  if (!project || typeof project !== "object" || !project.workflows || typeof project.workflows !== "object") {
    throw new Error("Project must be an object with a workflows map.")
  }
  const tokens = new Set<symbol>()
  for (const [type, wf] of Object.entries(project.workflows)) {
    validateWorkflowDefinition(wf, type)
    const token = getWorkflowMeta(wf)!.ownerToken
    tokens.add(token)
  }
  if (project.operations !== undefined) {
    if (!project.operations || typeof project.operations !== "object") {
      throw new Error("Project operations must be an object map when provided.")
    }
    for (const [opName, op] of Object.entries(project.operations)) {
      validateOperationDefinition(op, opName)
      if (!tokens.has(op[OWNER_TOKEN])) {
        throw new Error(
          `Operation "${opName}" targets workflow "${op[OWNER]}", which is not present in project.workflows.`,
        )
      }
    }
  }
}

// ---------------------------------------------------------------------------
// defineModel & operation constructors
// ---------------------------------------------------------------------------

/**
 * Define a workflow's typed vocabulary (states with optional refined schemas & continuing
 * invariants, plus roles) and return a model whose `.workflow(...)` builds an ordinary plain
 * `Workflow` object with zero operations baked in.
 */
export function defineModel<
  const Owner extends string,
  Data,
  const StateSpecs extends Record<string, StateDef<NoInfer<Data>, string>>,
  const RoleSpecs extends Record<string, RoleDef<NoInfer<Data>, keyof StateSpecs & string>>,
>(spec: {
  readonly id: Owner
  readonly description: string
  readonly schema: DataSchema<Data>
  readonly states: StateSpecs & ValidStateSpecs<StateSpecs, NoInfer<Data>>
  readonly roles: RoleSpecs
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
    statesRecord[key] = Object.freeze({
      [KIND]: "state" as const,
      [OWNER]: spec.id,
      [OWNER_TOKEN]: ownerToken,
      id: key,
      description: def.description,
      complete: def.complete ?? false,
      ...(def.schema ? { schema: def.schema } : {}),
      invariants: Object.freeze(invariants),
    })
  }
  if (Object.keys(statesRecord).length === 0) {
    throw new Error(`Workflow "${spec.id}" must declare at least one state.`)
  }
  Object.freeze(statesRecord)

  const rolesRecord: Record<string, Role<string, Owner, Data, keyof StateSpecs & string>> = {}
  for (const [key, def] of Object.entries(spec.roles)) {
    assertNonBlank(key, `Workflow "${spec.id}" role id`)
    assertNonBlank(def.description, `Workflow "${spec.id}" role "${key}" description`)
    if (def.matches !== undefined && typeof def.matches !== "function") {
      throw new TypeError(
        `Workflow "${spec.id}" role "${key}" matches must be a predicate function.`,
      )
    }
    rolesRecord[key] = Object.freeze({
      [KIND]: "role" as const,
      [OWNER]: spec.id,
      [OWNER_TOKEN]: ownerToken,
      id: key,
      description: def.description,
      ...(def.matches ? { matches: def.matches } : {}),
    })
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
      const rawUpdates = wfSpec.updates ?? []
      if (!Array.isArray(rawUpdates)) {
        throw new Error(`Workflow "${spec.id}" updates must be an array.`)
      }

      const normalizedUpdates: UpdateRow<
        StatesMap<StateSpecs, Owner, Data>[keyof StateSpecs & string],
        RolesMap<RoleSpecs, Owner, Data, keyof StateSpecs & string>[keyof RoleSpecs & string]
      >[] = rawUpdates.map((raw, i) => ({
        ...(raw.description !== undefined ? { description: raw.description } : {}),
        state: raw.state,
        by: raw.by,
        requires: normalizePredicateList(raw.requires, `Workflow "${spec.id}" update[${i}] requires`),
        check: normalizePredicateList(raw.check, `Workflow "${spec.id}" update[${i}] check`),
      }))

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
        check: normalizePredicateList(raw.check, `Workflow "${spec.id}" transition[${i}] check`),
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
        updates: normalizedUpdates,
        transitions: normalizedTransitions,
        ...(wfSpec.dependencies ? { dependencies: wfSpec.dependencies } : {}),
      }

      attachWorkflowMeta(wf, { ownerToken })
      validateWorkflowDefinition(wf, spec.id)
      return wf
    },
  }
}

/**
 * Define a state-scoped synchronous operation independently of the workflow state table.
 * Accepts either a single `state` (with state-specific data refinement) or a non-empty
 * `states` tuple from the same workflow. Executes synchronously and exclusively through
 * `item.update` / `item.transition`; the handle is revoked on every exit and the operation
 * outcome is derived strictly from writes observed through that invocation's handle.
 */
export function operation<S extends State<any, any, any, any>, Input = undefined>(spec: {
  readonly description: string
  readonly state: S
  readonly states?: never
  readonly by?:
    | Role<any, StateOwner<S>, any, any>
    | StatePredicate<StateDataOf<S>, StateIdOf<S>>
  readonly input?: DataSchema<Input>
  readonly requires?: PredicateInput<StatePredicate<StateDataOf<S>, StateIdOf<S>>>
  readonly validate?: PredicateInput<InputPredicate<StateDataOf<S>, StateIdOf<S>, NoInfer<Input>>>
  readonly run: (ctx: OperationRunContext<S, NoInfer<Input>>) => WriteOutcome<any, any> | void
}): Operation<StateOwner<S>, StateBaseData<S>, S, Input>
export function operation<
  First extends State<any, any, any, any>,
  const Rest extends readonly State<any, StateOwner<First>, any, any>[] = readonly [],
  Input = undefined,
>(spec: {
  readonly description: string
  readonly state?: never
  readonly states: readonly [First, ...Rest]
  readonly by?:
    | Role<any, StateOwner<First>, any, any>
    | StatePredicate<StateDataOf<First | Rest[number]>, StateIdOf<First | Rest[number]>>
  readonly input?: DataSchema<Input>
  readonly requires?: PredicateInput<
    StatePredicate<StateDataOf<First | Rest[number]>, StateIdOf<First | Rest[number]>>
  >
  readonly validate?: PredicateInput<
    InputPredicate<StateDataOf<First | Rest[number]>, StateIdOf<First | Rest[number]>, NoInfer<Input>>
  >
  readonly run: (
    ctx: OperationRunContext<First | Rest[number], NoInfer<Input>>,
  ) => WriteOutcome<any, any> | void
}): Operation<StateOwner<First>, StateBaseData<First>, First | Rest[number], Input>
export function operation(spec: {
  readonly description: string
  readonly state?: State<any, any, any, any>
  readonly states?: readonly State<any, any, any, any>[]
  readonly by?: Role<any, any, any, any> | StatePredicate<any, any>
  readonly input?: DataSchema<any>
  readonly requires?: PredicateInput<StatePredicate<any, any>>
  readonly validate?: PredicateInput<InputPredicate<any, any, any>>
  readonly run: (ctx: any) => any
}): Operation<any, any, any, any> {
  if (!spec || typeof spec !== "object") {
    throw new Error("operation(...) requires a specification object.")
  }
  assertNonBlank(spec.description, "Operation description")
  const hasSingle = spec.state !== undefined
  const hasMulti = spec.states !== undefined
  if (hasSingle === hasMulti) {
    throw new Error('operation(...) must specify exactly one of "state" or "states".')
  }
  const statesList = hasSingle ? [spec.state!] : [...spec.states!]
  if (statesList.length === 0) {
    throw new Error("operation(...) requires at least one typed State.")
  }
  const first = statesList[0]
  if (!isStateValue(first)) {
    throw new Error("operation(...) state references must be typed State values (raw strings are not allowed).")
  }
  const ownerToken = first[OWNER_TOKEN]
  const owner = first[OWNER]

  const op: Operation<any, any, any, any> = Object.freeze({
    [KIND]: "operation" as const,
    [OWNER]: owner,
    [OWNER_TOKEN]: ownerToken,
    description: spec.description,
    states: Object.freeze(statesList),
    ...(spec.by !== undefined ? { by: spec.by } : {}),
    ...(spec.input !== undefined ? { input: spec.input } : {}),
    requires: Object.freeze(normalizePredicateList(spec.requires, "operation requires")),
    validate: Object.freeze(normalizePredicateList(spec.validate, "operation validate")),
    run: spec.run,
  })
  validateOperationDefinition(op)
  return op
}

// ---------------------------------------------------------------------------
// Evidence & Condition Evaluation (shared across direct writes, operations, and inspection)
// ---------------------------------------------------------------------------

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
  readonly nextFields?: Readonly<Record<string, unknown>>
  readonly inputFields?: Readonly<Record<string, unknown>>
  readonly rawInput?: unknown
  readonly workGets?: readonly WorkGetEvidence[]
  readonly workListMatches?: readonly WorkListItemEvidence[]
  readonly boundArgs?: Readonly<Record<string, unknown>>
  readonly ruleArgs?: readonly unknown[]
}

export type ConditionKind =
  | "authority"
  | "requires"
  | "write_check"
  | "invariant"
  | "input_schema"
  | "input_check"
  | "output_schema"
  | "state_schema"
  | "missing_item"
  | "unknown_workflow"
  | "unknown_state"
  | "foreign_state"
  | "update_not_allowed"
  | "no_matching_transition"
  | "unknown_operation"
  | "wrong_workflow"
  | "wrong_state"
  | "operation_error"
  | "no_write"

export type ConditionStatus = "pass" | "fail" | "needs_input" | "skipped" | "error"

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

export interface AvailableTransition {
  readonly rowIndex: number
  readonly from: string
  readonly to: string
  readonly description?: string
  readonly allowed: boolean
  readonly status: "ready" | "blocked"
  readonly conditions: readonly ConditionEvaluation[]
  readonly failedConditions: readonly ConditionEvaluation[]
  readonly dependencies?: DependencyEvidence
}

export interface AvailableUpdate {
  readonly rowIndex: number
  readonly state: string
  readonly description?: string
  readonly allowed: boolean
  readonly status: "ready" | "blocked"
  readonly conditions: readonly ConditionEvaluation[]
  readonly failedConditions: readonly ConditionEvaluation[]
  readonly dependencies?: DependencyEvidence
}

export interface AvailableOperation {
  readonly operation: string
  readonly description: string
  readonly states: readonly string[]
  readonly allowed: boolean
  readonly status: "ready" | "blocked" | "needs_input"
  readonly conditions: readonly ConditionEvaluation[]
  readonly failedConditions: readonly ConditionEvaluation[]
  readonly dependencies?: DependencyEvidence
}

export interface AvailabilityReport {
  readonly itemId: string
  readonly itemType: string
  readonly status: string
  readonly complete: boolean
  readonly transitions: readonly AvailableTransition[]
  readonly updates: readonly AvailableUpdate[]
  readonly operations: readonly AvailableOperation[]
  readonly dependencies?: DependencyEvidence
}

export interface WriteOutcome<Data = unknown, Status extends string = string> {
  readonly ok: boolean
  readonly mode: "update" | "transition"
  readonly itemId: string
  readonly itemType: string
  readonly actor: string
  readonly rowIndex: number | null
  readonly fromStatus: Status | null
  readonly toStatus: Status | null
  readonly conditions: readonly ConditionEvaluation[]
  readonly failedConditions: readonly ConditionEvaluation[]
  readonly dependencies?: DependencyEvidence
  readonly item: WorkItem<Data, Status> | undefined
}

export interface OperationOutcome<Data = unknown, Status extends string = string> {
  readonly ok: boolean
  readonly itemId: string
  readonly itemType: string
  readonly operation: string
  readonly actor: string
  readonly writeMode: "update" | "transition" | null
  readonly rowIndex: number | null
  readonly fromStatus: Status | null
  readonly toStatus: Status | null
  readonly conditions: readonly ConditionEvaluation[]
  readonly failedConditions: readonly ConditionEvaluation[]
  readonly dependencies?: DependencyEvidence
  readonly item: WorkItem<Data, Status> | undefined
}

export type BatchRequest =
  | {
      readonly itemId: string
      readonly operation: string | Operation<any, any, any, any>
      readonly input?: unknown
    }
  | {
      readonly itemId: string
      readonly update: Readonly<Record<string, unknown>>
    }
  | {
      readonly itemId: string
      readonly transition: string | State<any, any, any, any>
      readonly patch?: Readonly<Record<string, unknown>>
    }

export interface LogEntry {
  readonly seq: number
  readonly kind: "operation" | "update" | "transition"
  readonly itemId: string
  readonly itemType: string
  readonly name: string
  readonly actor: string
  readonly rowIndex: number | null
  readonly fromStatus: string | null
  readonly toStatus: string | null
  readonly ok: boolean
  readonly failedKinds: readonly ConditionKind[]
}

export interface DependencyCycleReport {
  readonly cycles: readonly (readonly string[])[]
  readonly blockedByCycle: Readonly<Record<string, readonly string[]>>
  readonly missingDependencies: Readonly<Record<string, readonly string[]>>
  readonly edges: Readonly<Record<string, readonly string[]>>
}

export interface StatusLoopReport {
  readonly reopenLoops: readonly (readonly string[])[]
}

function isWorkflowTarget(target: unknown): target is Workflow<any, any, any, any> {
  return (
    typeof target === "object" &&
    target !== null &&
    "schema" in target &&
    "states" in target &&
    "transitions" in target
  )
}

export function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== "object") return value
  if (Array.isArray(value)) {
    for (const entry of value) deepFreeze(entry)
  } else {
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key])
    }
  }
  return Object.freeze(value)
}

function freezeClone<T>(value: T): T {
  return deepFreeze(structuredClone(value))
}

function decodeWithSchema<T>(
  schema: DataSchema<T>,
  raw: unknown,
):
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly issues: readonly string[] } {
  try {
    const result = S.decodeUnknownResult(schema)(raw)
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

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false
    }
    return true
  }
  if (a instanceof Date && b instanceof Date) return Object.is(a.getTime(), b.getTime())
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false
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

function validateDataForState(
  wf: Workflow<any, any, any, any>,
  targetState: State<any, any, any, any>,
  rawData: unknown,
):
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly kind: "output_schema" | "state_schema"; readonly issues: readonly string[] } {
  if (!S.isSchema(wf.schema)) {
    return {
      ok: false,
      kind: "output_schema",
      issues: [`Workflow "${wf.id}" schema is not a valid Effect Schema.`],
    }
  }
  const baseDecoded = decodeWithSchema(wf.schema, rawData)
  if (!baseDecoded.ok) {
    return { ok: false, kind: "output_schema", issues: baseDecoded.issues }
  }
  const baseValue = baseDecoded.value
  if (targetState.schema !== undefined) {
    if (!S.isSchema(targetState.schema)) {
      return {
        ok: false,
        kind: "state_schema",
        issues: [`State "${targetState.id}" schema is not a valid Effect Schema.`],
      }
    }
    const stateDecoded = decodeWithSchema(targetState.schema, baseValue)
    if (!stateDecoded.ok) {
      return { ok: false, kind: "state_schema", issues: stateDecoded.issues }
    }
    if (!deepEqual(baseValue, stateDecoded.value)) {
      return {
        ok: false,
        kind: "state_schema",
        issues: [describeRefinementMismatch(targetState.id, baseValue, stateDecoded.value)],
      }
    }
    const baseRecheck = decodeWithSchema(wf.schema, stateDecoded.value)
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
  }
  return { ok: true, value: baseValue }
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    value !== null &&
    (typeof value === "object" || typeof value === "function") &&
    typeof (value as { readonly then?: unknown }).then === "function"
  )
}

function runTrackedPredicate(
  predicate: (ctx: any) => boolean,
  item: WorkItem<any, any>,
  actor: string,
  work: WorkView,
  options?: {
    readonly input?: unknown
    readonly includeInput?: boolean
    readonly next?: WorkItem<any, any>
  },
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
  const nextFields: Record<string, unknown> = {}
  const inputFields: Record<string, unknown> = {}
  let inputReadRaw = false
  const workGets: WorkGetEvidence[] = []
  const workGetKeys = new Set<string>()
  const workListMatches = new Map<string, WorkListItemEvidence>()

  const trackData = (data: unknown, sink: Record<string, unknown>) =>
    data !== null && typeof data === "object"
      ? new Proxy(data as Record<string, unknown>, {
          get(target, prop, receiver) {
            if (typeof prop === "string" && Object.hasOwn(target, prop)) {
              if (!(prop in sink)) sink[prop] = snapshotValue(target[prop])
            }
            return Reflect.get(target, prop, receiver)
          },
        })
      : data

  const trackedItemTarget = Object.freeze({
    id: item.id,
    type: item.type,
    status: item.status,
    data: trackData(item.data, itemFields),
  })
  const trackedItem = new Proxy(trackedItemTarget, {
    get(target, prop, receiver) {
      if (prop === "id") itemIdRead = true
      if (prop === "status") itemStatusRead = true
      return Reflect.get(target, prop, receiver)
    },
  })

  const trackedNext = options?.next
    ? Object.freeze({
        id: options.next.id,
        type: options.next.type,
        status: options.next.status,
        data: trackData(options.next.data, nextFields),
      })
    : undefined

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

  const includeInput = options?.includeInput === true
  const rawInput = options?.input
  const trackedInput =
    includeInput && rawInput !== null && typeof rawInput === "object"
      ? trackData(rawInput, inputFields)
      : rawInput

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
  if (trackedNext) {
    Object.defineProperty(ctx, "next", { enumerable: true, get: () => trackedNext })
  }
  if (includeInput) {
    Object.defineProperty(ctx, "input", {
      enumerable: true,
      get: () => {
        if (rawInput === null || typeof rawInput !== "object") inputReadRaw = true
        return trackedInput
      },
    })
  }

  const buildEvidence = (): ConditionEvidence => ({
    ...(actorRead ? { actor } : {}),
    ...(itemIdRead ? { itemId: item.id } : {}),
    ...(itemStatusRead ? { itemStatus: item.status } : {}),
    ...(Object.keys(itemFields).length > 0 ? { itemFields } : {}),
    ...(Object.keys(nextFields).length > 0 ? { nextFields } : {}),
    ...(Object.keys(inputFields).length > 0 ? { inputFields } : {}),
    ...(inputReadRaw ? { rawInput: snapshotValue(rawInput) } : {}),
    ...(workGets.length > 0 ? { workGets } : {}),
    ...(workListMatches.size > 0 ? { workListMatches: [...workListMatches.values()] } : {}),
    ...(ruleMeta ? { boundArgs: ruleMeta.boundArgs, ruleArgs: ruleMeta.args } : {}),
  })

  try {
    const result: unknown = predicate(ctx)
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

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

// ---------------------------------------------------------------------------
// ProjectRunner (usable with zero operations installed, or with any operation set)
// ---------------------------------------------------------------------------

export interface ProjectRunner<P extends Project> {
  readonly workflows: P["workflows"]
  readonly operations: NonNullable<P["operations"]>
  readonly log: readonly LogEntry[]
  create<K extends keyof P["workflows"] & string>(
    type: K,
    id: string,
    data: P["workflows"][K] extends Workflow<infer D, any, any, any> ? D : never,
    status?: P["workflows"][K] extends Workflow<any, any, infer States, any>
      ? States[keyof States]["id"] | States[keyof States]
      : string,
  ): WorkItem<
    P["workflows"][K] extends Workflow<infer D, any, any, any> ? D : unknown,
    P["workflows"][K] extends Workflow<any, any, infer States, any> ? States[keyof States]["id"] : string
  >
  view(): WorkView
  get(id: string): WorkItem | undefined
  read<D, States extends Record<string, State<any, any, any, any>>>(
    target: Workflow<D, any, States, any>,
    id: string,
  ): WorkItem<D, States[keyof States]["id"]> | undefined
  read<D>(target: DataSchema<D>, id: string): WorkItem<D> | undefined
  list<D, States extends Record<string, State<any, any, any, any>>>(
    target: Workflow<D, any, States, any>,
  ): readonly WorkItem<D, States[keyof States]["id"]>[]
  list<D>(target: DataSchema<D>): readonly WorkItem<D>[]
  all(): readonly WorkItem[]
  snapshot(): Readonly<Record<string, WorkItem>>
  available(id: string, actor: string): AvailabilityReport | undefined
  /** Direct in-state update through the core API (no operation required). */
  update(id: string, actor: string, patch: Readonly<Record<string, unknown>>): WriteOutcome
  /** Direct state transition with optional data patch through the core API (no operation required). */
  transition(
    id: string,
    to: string | State<any, any, any, any>,
    actor: string,
    patch?: Readonly<Record<string, unknown>>,
  ): WriteOutcome
  /** Run a named or typed operation through the same public update/transition API. */
  run(
    id: string,
    operation: string | Operation<any, any, any, any>,
    actor: string,
    rawInput?: unknown,
  ): OperationOutcome
  runBatch(requests: readonly BatchRequest[], actor: string): readonly (OperationOutcome | WriteOutcome)[]
  findDependencyCycles(): DependencyCycleReport
}

/** Create an isolated in-memory runner for a project (works with zero operations installed). */
export function createProject<P extends Project>(project: P): ProjectRunner<P> {
  validateProjectDefinition(project)

  const workflows = project.workflows
  const operations = (project.operations ?? {}) as NonNullable<P["operations"]>
  const items = new Map<string, WorkItem>()
  const log: LogEntry[] = []

  function matchesTarget(
    item: WorkItem,
    target: Workflow<any, any, any, any> | DataSchema,
  ): boolean {
    const wf = workflows[item.type]
    if (!wf) return false
    if (isWorkflowTarget(target)) {
      return (
        (wf === target || wf.schema === target.schema) && Object.hasOwn(target.states, item.status)
      )
    }
    return wf.schema === target
  }

  function makeWorkView(): WorkView {
    const view: WorkView = {
      get(id: string): WorkItem | undefined {
        const found = items.get(id)
        return found ? freezeClone(found) : undefined
      },
      all(): readonly WorkItem[] {
        return deepFreeze([...items.values()].map((item) => structuredClone(item)))
      },
      read(target: Workflow<any, any, any, any> | DataSchema, id: string): any {
        const found = items.get(id)
        if (!found || !matchesTarget(found, target)) return undefined
        return freezeClone(found)
      },
      list(target: Workflow<any, any, any, any> | DataSchema): any {
        const out: WorkItem[] = []
        for (const item of items.values()) {
          if (matchesTarget(item, target)) out.push(structuredClone(item))
        }
        return deepFreeze(out)
      },
    }
    return Object.freeze(view)
  }

  function create<K extends keyof P["workflows"] & string>(
    type: K,
    id: string,
    data: P["workflows"][K] extends Workflow<infer D, any, any, any> ? D : never,
    status?: P["workflows"][K] extends Workflow<any, any, infer States, any>
      ? States[keyof States]["id"] | States[keyof States]
      : string,
  ): any {
    const wf = workflows[type]
    if (!wf) throw new Error(`Unknown item type "${type}".`)
    if (items.has(id)) throw new Error(`Item "${id}" already exists.`)

    let initialStatus: string
    if (status === undefined) {
      initialStatus = wf.initial.id
    } else if (isStateValue(status)) {
      const meta = getWorkflowMeta(wf)
      if (status[OWNER_TOKEN] !== meta?.ownerToken || !Object.hasOwn(wf.states, status.id)) {
        throw new Error(`State "${status.id}" does not belong to workflow "${type}".`)
      }
      initialStatus = status.id
    } else {
      if (!Object.hasOwn(wf.states, status)) {
        throw new Error(`Invalid status "${status}" for type "${type}".`)
      }
      initialStatus = status
    }

    const targetState = wf.states[initialStatus]!
    const validated = validateDataForState(wf, targetState, data)
    if (!validated.ok) {
      if (validated.kind === "output_schema") {
        throw new Error(`Invalid initial data for ${type} "${id}": ${validated.issues.join("; ")}`)
      }
      throw new Error(
        `Initial data for ${type} "${id}" violates state "${initialStatus}" schema: ${validated.issues.join("; ")}`,
      )
    }
    const validatedData = validated.value

    const item: WorkItem = freezeClone({
      id,
      type,
      status: initialStatus,
      data: validatedData,
    })

    if (targetState.invariants.length > 0) {
      const work = makeWorkView()
      for (let i = 0; i < targetState.invariants.length; i++) {
        const res = runTrackedPredicate(targetState.invariants[i]!, item, "system", work)
        if (res.status !== "pass") {
          throw new Error(
            `Initial data for ${type} "${id}" violates state "${initialStatus}" invariant[${i}].`,
          )
        }
      }
    }

    items.set(id, item)
    return freezeClone(item)
  }

  function recordLogEntry(entry: Omit<LogEntry, "seq">): void {
    log.push({ seq: log.length + 1, ...entry })
  }

  function evaluateTransitionPreChecks(
    wf: Workflow<any, any, any, any>,
    rowIndex: number,
    item: WorkItem<any, any>,
    actor: string,
    work: WorkView,
  ): ConditionEvaluation[] {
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

  function evaluateUpdatePreChecks(
    wf: Workflow<any, any, any, any>,
    rowIndex: number,
    item: WorkItem<any, any>,
    actor: string,
    work: WorkView,
  ): ConditionEvaluation[] {
    const row = wf.updates[rowIndex]!
    const conditions: ConditionEvaluation[] = [evaluateAuthority(row.by, item, actor, work)]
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

  function evaluateCandidateSchemasAndInvariants(
    wf: Workflow<any, any, any, any>,
    targetState: State<any, any, any, any>,
    item: WorkItem<any, any>,
    patch: Readonly<Record<string, unknown>> | undefined,
    actor: string,
    work: WorkView,
    checks: readonly WritePredicate<any, any, any, any>[],
  ): {
    readonly ok: boolean
    readonly conditions: readonly ConditionEvaluation[]
    readonly candidate?: WorkItem<any, any>
  } {
    const conditions: ConditionEvaluation[] = []

    if (patch !== undefined && !isPlainRecord(patch)) {
      conditions.push({
        kind: "output_schema",
        index: 0,
        status: "fail",
        evidence: { itemId: item.id, itemStatus: item.status, rawInput: snapshotValue(patch) },
        schemaIssues: ["Patch must be a plain object."],
      })
      return { ok: false, conditions }
    }

    const mergedRaw = patch !== undefined ? { ...(item.data as Record<string, unknown>), ...patch } : item.data
    const validated = validateDataForState(wf, targetState, mergedRaw)
    if (!validated.ok) {
      conditions.push({
        kind: validated.kind,
        index: 0,
        status: "fail",
        evidence: {
          itemId: item.id,
          itemStatus: validated.kind === "state_schema" ? targetState.id : item.status,
        },
        schemaIssues: validated.issues,
        ...(validated.kind === "state_schema" ? { detail: { targetState: targetState.id } } : {}),
      })
      return { ok: false, conditions }
    }
    const finalData: unknown = validated.value

    const candidate: WorkItem<any, any> = freezeClone({
      id: item.id,
      type: item.type,
      status: targetState.id,
      data: finalData,
    })

    for (let i = 0; i < checks.length; i++) {
      const res = runTrackedPredicate(checks[i]!, item, actor, work, { next: candidate })
      conditions.push({
        kind: "write_check",
        index: i,
        status: res.status,
        predicate: res.predicate,
        evidence: res.evidence,
        ...(res.error ? { error: res.error } : {}),
      })
    }

    for (let i = 0; i < targetState.invariants.length; i++) {
      const res = runTrackedPredicate(targetState.invariants[i]!, candidate, actor, work)
      conditions.push({
        kind: "invariant",
        index: i,
        status: res.status,
        predicate: res.predicate,
        evidence: res.evidence,
        ...(res.error ? { error: res.error } : {}),
      })
    }

    const failed = conditions.some((c) => c.status === "fail" || c.status === "error")
    return failed ? { ok: false, conditions } : { ok: true, conditions, candidate }
  }

  function makeCond(
    kind: ConditionKind,
    evidence: ConditionEvidence,
    extra?: Partial<Pick<ConditionEvaluation, "status" | "detail" | "error" | "schemaIssues">>,
  ): ConditionEvaluation {
    return { kind, index: 0, status: extra?.status ?? "fail", evidence, ...extra }
  }

  function failWrite(
    mode: "update" | "transition",
    id: string,
    actor: string,
    rawItem: WorkItem | undefined,
    conds: readonly ConditionEvaluation[],
    opts?: { readonly rowIndex?: number | null; readonly dependencies?: DependencyEvidence },
  ): WriteOutcome {
    return {
      ok: false,
      mode,
      itemId: id,
      itemType: rawItem?.type ?? "unknown",
      actor,
      rowIndex: opts?.rowIndex ?? null,
      fromStatus: rawItem?.status ?? null,
      toStatus: rawItem?.status ?? null,
      conditions: conds,
      failedConditions: conds.filter((c) => c.status === "fail" || c.status === "error"),
      ...(opts?.dependencies ? { dependencies: opts.dependencies } : {}),
      item: rawItem ? freezeClone(rawItem) : undefined,
    }
  }

  function failOp(
    opName: string,
    id: string,
    actor: string,
    rawItem: WorkItem | undefined,
    conds: readonly ConditionEvaluation[],
    opts?: {
      readonly writeMode?: "update" | "transition" | null
      readonly dependencies?: DependencyEvidence
    },
  ): OperationOutcome {
    return {
      ok: false,
      itemId: id,
      itemType: rawItem?.type ?? "unknown",
      operation: opName,
      actor,
      writeMode: opts?.writeMode ?? null,
      rowIndex: null,
      fromStatus: rawItem?.status ?? null,
      toStatus: rawItem?.status ?? null,
      conditions: conds,
      failedConditions: conds.filter((c) => c.status === "fail" || c.status === "error"),
      ...(opts?.dependencies ? { dependencies: opts.dependencies } : {}),
      item: rawItem ? freezeClone(rawItem) : undefined,
    }
  }

  function performUpdate(
    id: string,
    actor: string,
    patch: Readonly<Record<string, unknown>>,
    recordLog: boolean,
  ): WriteOutcome {
    const finish = (outcome: WriteOutcome): WriteOutcome => {
      if (recordLog) {
        recordLogEntry({
          kind: "update",
          itemId: outcome.itemId,
          itemType: outcome.itemType,
          name: "update",
          actor: outcome.actor,
          rowIndex: outcome.rowIndex,
          fromStatus: outcome.fromStatus,
          toStatus: outcome.toStatus,
          ok: outcome.ok,
          failedKinds: outcome.failedConditions.map((c) => c.kind),
        })
      }
      return outcome
    }

    const rawItem = items.get(id)
    if (!rawItem) {
      return finish(failWrite("update", id, actor, undefined, [makeCond("missing_item", { itemId: id }, { detail: { itemId: id } })]))
    }

    const wf = workflows[rawItem.type]
    if (!wf) {
      return finish(failWrite("update", id, actor, rawItem, [makeCond("unknown_workflow", { itemId: id, itemStatus: rawItem.status }, { detail: { itemType: rawItem.type } })]))
    }

    const work = makeWorkView()
    const item = freezeClone(rawItem)
    const dependencies = computeDependencyEvidence(wf, item, work)
    const stateObj = wf.states[rawItem.status]!

    const stateUpdateIndices: number[] = []
    for (let i = 0; i < wf.updates.length; i++) {
      if (wf.updates[i]!.state.id === rawItem.status) stateUpdateIndices.push(i)
    }

    if (stateUpdateIndices.length === 0) {
      return finish(failWrite("update", id, actor, rawItem, [makeCond("update_not_allowed", { itemId: id, itemStatus: rawItem.status, actor }, { detail: { state: rawItem.status } })], { dependencies }))
    }

    const authorizedAttempts: {
      readonly rowIndex: number
      readonly conditions: readonly ConditionEvaluation[]
    }[] = []
    const authFailures: ConditionEvaluation[] = []

    for (const rowIndex of stateUpdateIndices) {
      const row = wf.updates[rowIndex]!
      const auth = evaluateAuthority(row.by, item, actor, work)
      if (auth.status !== "pass") {
        authFailures.push(auth)
        continue
      }

      const preConditions: ConditionEvaluation[] = [auth]
      for (let i = 0; i < row.requires.length; i++) {
        const res = runTrackedPredicate(row.requires[i]!, item, actor, work)
        preConditions.push({
          kind: "requires",
          index: i,
          status: res.status,
          predicate: res.predicate,
          evidence: res.evidence,
          ...(res.error ? { error: res.error } : {}),
        })
      }

      if (preConditions.some((c) => c.status === "fail" || c.status === "error")) {
        authorizedAttempts.push({ rowIndex, conditions: preConditions })
        continue
      }

      const post = evaluateCandidateSchemasAndInvariants(
        wf,
        stateObj,
        item,
        patch,
        actor,
        work,
        row.check,
      )
      const allConditions = [...preConditions, ...post.conditions]
      if (post.ok && post.candidate) {
        items.set(id, post.candidate)
        return finish({
          ok: true,
          mode: "update",
          itemId: id,
          itemType: rawItem.type,
          actor,
          rowIndex,
          fromStatus: rawItem.status,
          toStatus: rawItem.status,
          conditions: allConditions,
          failedConditions: [],
          ...(dependencies ? { dependencies } : {}),
          item: freezeClone(post.candidate),
        })
      }
      authorizedAttempts.push({ rowIndex, conditions: allConditions })
    }

    if (authorizedAttempts.length === 0) {
      return finish(failWrite("update", id, actor, rawItem, authFailures, {
        rowIndex: stateUpdateIndices.length === 1 ? stateUpdateIndices[0]! : null,
        dependencies,
      }))
    }

    const best = authorizedAttempts[0]!
    return finish(failWrite("update", id, actor, rawItem, best.conditions, {
      rowIndex: best.rowIndex,
      dependencies,
    }))
  }

  function performTransition(
    id: string,
    toRef: string | State<any, any, any, any>,
    actor: string,
    patch: Readonly<Record<string, unknown>> | undefined,
    recordLog: boolean,
  ): WriteOutcome {
    const targetId = isStateValue(toRef) ? toRef.id : toRef
    const finish = (outcome: WriteOutcome): WriteOutcome => {
      if (recordLog) {
        recordLogEntry({
          kind: "transition",
          itemId: outcome.itemId,
          itemType: outcome.itemType,
          name: `transition:${targetId}`,
          actor: outcome.actor,
          rowIndex: outcome.rowIndex,
          fromStatus: outcome.fromStatus,
          toStatus: outcome.toStatus,
          ok: outcome.ok,
          failedKinds: outcome.failedConditions.map((c) => c.kind),
        })
      }
      return outcome
    }

    const rawItem = items.get(id)
    if (!rawItem) {
      return finish(failWrite("transition", id, actor, undefined, [makeCond("missing_item", { itemId: id }, { detail: { itemId: id } })]))
    }

    const wf = workflows[rawItem.type]
    if (!wf) {
      return finish(failWrite("transition", id, actor, rawItem, [makeCond("unknown_workflow", { itemId: id, itemStatus: rawItem.status }, { detail: { itemType: rawItem.type } })]))
    }

    const wfMeta = getWorkflowMeta(wf)!
    const declaredTarget = wf.states[targetId]
    if (isStateValue(toRef)) {
      if (toRef[OWNER_TOKEN] !== wfMeta.ownerToken || !declaredTarget) {
        return finish(failWrite("transition", id, actor, rawItem, [makeCond("foreign_state", { itemId: id, itemStatus: rawItem.status, actor }, { detail: { targetState: targetId, targetOwner: toRef[OWNER], workflow: wf.id } })]))
      }
    } else if (!declaredTarget) {
      return finish(failWrite("transition", id, actor, rawItem, [makeCond("unknown_state", { itemId: id, itemStatus: rawItem.status, actor }, { detail: { targetState: targetId, knownStates: Object.keys(wf.states) } })]))
    }

    const rowIndex = wf.transitions.findIndex(
      (r) => r.from.id === rawItem.status && r.to.id === targetId,
    )
    const work = makeWorkView()
    const item = freezeClone(rawItem)
    const dependencies = computeDependencyEvidence(wf, item, work)

    if (rowIndex === -1) {
      const allowedTargets = wf.transitions
        .filter((r) => r.from.id === rawItem.status)
        .map((r) => r.to.id)
      return finish(failWrite("transition", id, actor, rawItem, [makeCond("no_matching_transition", { itemId: id, itemStatus: rawItem.status, actor }, { detail: { from: rawItem.status, to: targetId, allowedTargets } })], { dependencies }))
    }

    const row = wf.transitions[rowIndex]!
    const preConditions = evaluateTransitionPreChecks(wf, rowIndex, item, actor, work)
    if (preConditions.some((c) => c.status === "fail" || c.status === "error")) {
      return finish(failWrite("transition", id, actor, rawItem, preConditions, { rowIndex, dependencies }))
    }

    const post = evaluateCandidateSchemasAndInvariants(
      wf,
      declaredTarget!,
      item,
      patch,
      actor,
      work,
      row.check,
    )
    const allConditions = [...preConditions, ...post.conditions]
    if (!post.ok || !post.candidate) {
      return finish(failWrite("transition", id, actor, rawItem, allConditions, { rowIndex, dependencies }))
    }

    // Single atomic write: only the target item changes.
    items.set(id, post.candidate)
    return finish({
      ok: true,
      mode: "transition",
      itemId: id,
      itemType: rawItem.type,
      actor,
      rowIndex,
      fromStatus: rawItem.status,
      toStatus: targetId,
      conditions: allConditions,
      failedConditions: [],
      ...(dependencies ? { dependencies } : {}),
      item: freezeClone(post.candidate),
    })
  }

  function available(id: string, actor: string): AvailabilityReport | undefined {
    const rawItem = items.get(id)
    if (!rawItem) return undefined
    const wf = workflows[rawItem.type]
    if (!wf) return undefined

    const work = makeWorkView()
    const item = freezeClone(rawItem)
    const wfMeta = getWorkflowMeta(wf)!
    const stateObj = wf.states[item.status]!
    const dependencies = computeDependencyEvidence(wf, item, work)

    const transitions: AvailableTransition[] = []
    for (let i = 0; i < wf.transitions.length; i++) {
      const row = wf.transitions[i]!
      if (row.from.id !== item.status) continue
      const conditions = evaluateTransitionPreChecks(wf, i, item, actor, work)
      const failedConditions = conditions.filter((c) => c.status === "fail" || c.status === "error")
      transitions.push({
        rowIndex: i,
        from: row.from.id,
        to: row.to.id,
        ...(row.description !== undefined ? { description: row.description } : {}),
        allowed: failedConditions.length === 0,
        status: failedConditions.length === 0 ? "ready" : "blocked",
        conditions,
        failedConditions,
        ...(dependencies ? { dependencies } : {}),
      })
    }

    const updates: AvailableUpdate[] = []
    for (let i = 0; i < wf.updates.length; i++) {
      const row = wf.updates[i]!
      if (row.state.id !== item.status) continue
      const conditions = evaluateUpdatePreChecks(wf, i, item, actor, work)
      const failedConditions = conditions.filter((c) => c.status === "fail" || c.status === "error")
      updates.push({
        rowIndex: i,
        state: row.state.id,
        ...(row.description !== undefined ? { description: row.description } : {}),
        allowed: failedConditions.length === 0,
        status: failedConditions.length === 0 ? "ready" : "blocked",
        conditions,
        failedConditions,
        ...(dependencies ? { dependencies } : {}),
      })
    }

    // Never invoke op.run during discovery/inspection.
    const availableOps: AvailableOperation[] = []
    for (const [opName, op] of Object.entries(operations)) {
      if (op[OWNER_TOKEN] !== wfMeta.ownerToken) continue
      if (!op.states.some((s) => s.id === item.status)) continue

      const conditions: ConditionEvaluation[] = []
      if (op.by !== undefined) {
        conditions.push(evaluateAuthority(op.by, item, actor, work))
      }
      for (let i = 0; i < op.requires.length; i++) {
        const res = runTrackedPredicate(op.requires[i]!, item, actor, work)
        conditions.push({
          kind: "requires",
          index: i,
          status: res.status,
          predicate: res.predicate,
          evidence: res.evidence,
          ...(res.error ? { error: res.error } : {}),
        })
      }
      if (op.input !== undefined) {
        conditions.push({
          kind: "input_schema",
          index: 0,
          status: "needs_input",
          evidence: {},
        })
      }
      for (let i = 0; i < op.validate.length; i++) {
        const pred = op.validate[i]!
        const ruleMeta = getRuleMeta(pred)
        conditions.push({
          kind: "input_check",
          index: i,
          status: "needs_input",
          predicate: describePredicate(pred),
          evidence: ruleMeta ? { boundArgs: ruleMeta.boundArgs, ruleArgs: ruleMeta.args } : {},
        })
      }

      const failedConditions = conditions.filter((c) => c.status === "fail" || c.status === "error")
      const needsInput = conditions.some((c) => c.status === "needs_input")
      availableOps.push({
        operation: opName,
        description: op.description,
        states: op.states.map((s) => s.id),
        allowed: failedConditions.length === 0,
        status: failedConditions.length > 0 ? "blocked" : needsInput ? "needs_input" : "ready",
        conditions,
        failedConditions,
        ...(dependencies ? { dependencies } : {}),
      })
    }

    return {
      itemId: item.id,
      itemType: item.type,
      status: item.status,
      complete: stateObj.complete,
      transitions,
      updates,
      operations: availableOps,
      ...(dependencies ? { dependencies } : {}),
    }
  }

  function resolveOperationName(opRef: string | Operation<any, any, any, any>): {
    readonly name: string
    readonly op?: Operation<any, any, any, any>
  } {
    if (typeof opRef === "string") {
      return { name: opRef, op: operations[opRef] }
    }
    for (const [k, candidate] of Object.entries(operations)) {
      if (Object.is(candidate, opRef)) return { name: k, op: opRef }
    }
    return { name: "<operation>", op: isOperationValue(opRef) ? opRef : undefined }
  }

  function run(
    id: string,
    opRef: string | Operation<any, any, any, any>,
    actor: string,
    rawInput?: unknown,
  ): OperationOutcome {
    const { name: opName, op } = resolveOperationName(opRef)
    const finish = (outcome: OperationOutcome): OperationOutcome => {
      recordLogEntry({
        kind: "operation",
        itemId: outcome.itemId,
        itemType: outcome.itemType,
        name: outcome.operation,
        actor: outcome.actor,
        rowIndex: outcome.rowIndex,
        fromStatus: outcome.fromStatus,
        toStatus: outcome.toStatus,
        ok: outcome.ok,
        failedKinds: outcome.failedConditions.map((c) => c.kind),
      })
      return outcome
    }

    const rawItem = items.get(id)
    if (!rawItem) {
      return finish(failOp(opName, id, actor, undefined, [makeCond("missing_item", { itemId: id }, { detail: { itemId: id } })]))
    }

    const wf = workflows[rawItem.type]
    if (!wf) {
      return finish(failOp(opName, id, actor, rawItem, [makeCond("unknown_workflow", { itemId: id, itemStatus: rawItem.status }, { detail: { itemType: rawItem.type } })]))
    }

    const work = makeWorkView()
    const item = freezeClone(rawItem)
    const dependencies = computeDependencyEvidence(wf, item, work)
    const wfMeta = getWorkflowMeta(wf)!

    if (!op) {
      return finish(failOp(opName, id, actor, rawItem, [makeCond("unknown_operation", { itemId: id, itemStatus: rawItem.status, actor }, { detail: { operation: opName, knownOperations: Object.keys(operations) } })], { dependencies }))
    }

    if (op[OWNER_TOKEN] !== wfMeta.ownerToken) {
      return finish(failOp(opName, id, actor, rawItem, [makeCond("wrong_workflow", { itemId: id, itemStatus: rawItem.status, actor }, { detail: { operation: opName, operationOwner: op[OWNER], itemWorkflow: wf.id } })], { dependencies }))
    }

    if (!op.states.some((s) => s.id === rawItem.status)) {
      return finish(failOp(opName, id, actor, rawItem, [makeCond("wrong_state", { itemId: id, itemStatus: rawItem.status, actor }, { detail: { operation: opName, state: rawItem.status, allowedStates: op.states.map((s) => s.id) } })], { dependencies }))
    }

    const opConditions: ConditionEvaluation[] = []
    if (op.by !== undefined) {
      opConditions.push(evaluateAuthority(op.by, item, actor, work))
    }
    for (let i = 0; i < op.requires.length; i++) {
      const res = runTrackedPredicate(op.requires[i]!, item, actor, work)
      opConditions.push({
        kind: "requires",
        index: i,
        status: res.status,
        predicate: res.predicate,
        evidence: res.evidence,
        ...(res.error ? { error: res.error } : {}),
      })
    }

    let decodedInput: unknown = undefined
    let schemaOk = true
    if (op.input !== undefined) {
      const parsed = decodeWithSchema(op.input, rawInput)
      if (!parsed.ok) {
        schemaOk = false
        opConditions.push({
          kind: "input_schema",
          index: 0,
          status: "fail",
          evidence: { rawInput: snapshotValue(rawInput) },
          schemaIssues: parsed.issues,
        })
      } else {
        decodedInput = freezeClone(parsed.value)
        opConditions.push({
          kind: "input_schema",
          index: 0,
          status: "pass",
          evidence: { rawInput: snapshotValue(decodedInput) },
        })
      }
    }

    for (let i = 0; i < op.validate.length; i++) {
      const pred = op.validate[i]!
      const ruleMeta = getRuleMeta(pred)
      if (!schemaOk) {
        opConditions.push({
          kind: "input_check",
          index: i,
          status: "skipped",
          predicate: describePredicate(pred),
          evidence: ruleMeta ? { boundArgs: ruleMeta.boundArgs, ruleArgs: ruleMeta.args } : {},
        })
        continue
      }
      const res = runTrackedPredicate(pred, item, actor, work, {
        input: decodedInput,
        includeInput: true,
      })
      opConditions.push({
        kind: "input_check",
        index: i,
        status: res.status,
        predicate: res.predicate,
        evidence: res.evidence,
        ...(res.error ? { error: res.error } : {}),
      })
    }

    const opFailed = opConditions.filter((c) => c.status === "fail" || c.status === "error")
    if (opFailed.length > 0) {
      return finish({
        ok: false,
        itemId: id,
        itemType: rawItem.type,
        operation: opName,
        actor,
        writeMode: null,
        rowIndex: null,
        fromStatus: rawItem.status,
        toStatus: rawItem.status,
        conditions: opConditions,
        failedConditions: opFailed,
        ...(dependencies ? { dependencies } : {}),
        item: freezeClone(rawItem),
      })
    }

    // Build the public ItemHandle so the operation uses the exact same update/transition API.
    // Operations are strictly synchronous: the handle is valid only during this synchronous
    // invocation and is revoked on every exit (normal return, no-write, or thrown error).
    const beforeItem = rawItem
    const invocation: {
      active: boolean
      writeCount: number
      writeOutcome: WriteOutcome | null
    } = {
      active: true,
      writeCount: 0,
      writeOutcome: null,
    }

    const assertHandleActive = (): void => {
      if (!invocation.active) {
        throw new Error(
          `Item handle for "${id}" has been revoked because operation "${opName}" has already exited.`,
        )
      }
      if (invocation.writeCount > 0) {
        throw new Error("An operation may perform at most one write per invocation.")
      }
    }

    const handle: ItemHandle<any, any, any, any> = Object.freeze({
      id: item.id,
      type: item.type,
      status: item.status,
      data: item.data,
      update(patch: Readonly<Record<string, unknown>>) {
        assertHandleActive()
        invocation.writeCount++
        invocation.writeOutcome = performUpdate(id, actor, patch, false)
        return invocation.writeOutcome
      },
      transition(to: State<any, any, any, any>, patch?: Readonly<Record<string, unknown>>) {
        assertHandleActive()
        invocation.writeCount++
        invocation.writeOutcome = performTransition(id, to, actor, patch, false)
        return invocation.writeOutcome
      },
    })

    let returned: unknown
    try {
      returned = op.run({ item: handle, actor, input: decodedInput, work })
    } catch (err) {
      invocation.active = false
      // Restore item if an error occurred after a write so rejected invocations leave it untouched.
      items.set(id, beforeItem)
      const cond: ConditionEvaluation = {
        kind: "operation_error",
        index: 0,
        status: "error",
        evidence: { itemId: id, itemStatus: rawItem.status, actor },
        error: err instanceof Error ? err.message : String(err),
      }
      return finish({
        ok: false,
        itemId: id,
        itemType: rawItem.type,
        operation: opName,
        actor,
        writeMode: invocation.writeOutcome?.mode ?? null,
        rowIndex: null,
        fromStatus: rawItem.status,
        toStatus: rawItem.status,
        conditions: [...opConditions, cond],
        failedConditions: [cond],
        ...(dependencies ? { dependencies } : {}),
        item: freezeClone(beforeItem),
      })
    } finally {
      invocation.active = false
    }

    if (isThenable(returned)) {
      try {
        returned.then(
          () => {},
          () => {},
        )
      } catch {
        // Ignore hostile thenables; handle is already revoked.
      }
      items.set(id, beforeItem)
      const cond: ConditionEvaluation = {
        kind: "operation_error",
        index: 0,
        status: "error",
        evidence: { itemId: id, itemStatus: rawItem.status, actor },
        error: "Operations must be synchronous; Promise/thenable return values are not supported.",
      }
      return finish({
        ok: false,
        itemId: id,
        itemType: rawItem.type,
        operation: opName,
        actor,
        writeMode: invocation.writeOutcome?.mode ?? null,
        rowIndex: null,
        fromStatus: rawItem.status,
        toStatus: rawItem.status,
        conditions: [...opConditions, cond],
        failedConditions: [cond],
        ...(dependencies ? { dependencies } : {}),
        item: freezeClone(beforeItem),
      })
    }

    // Derive results solely from writes observed through this invocation's handle,
    // never from an arbitrary value returned by op.run.
    const writeOutcome = invocation.writeOutcome
    if (!writeOutcome) {
      const cond: ConditionEvaluation = {
        kind: "no_write",
        index: 0,
        status: "fail",
        evidence: { itemId: id, itemStatus: rawItem.status, actor },
        detail: { operation: opName },
      }
      return finish({
        ok: false,
        itemId: id,
        itemType: rawItem.type,
        operation: opName,
        actor,
        writeMode: null,
        rowIndex: null,
        fromStatus: rawItem.status,
        toStatus: rawItem.status,
        conditions: [...opConditions, cond],
        failedConditions: [cond],
        ...(dependencies ? { dependencies } : {}),
        item: freezeClone(beforeItem),
      })
    }

    const combinedConditions = [...opConditions, ...writeOutcome.conditions]
    return finish({
      ok: writeOutcome.ok,
      itemId: id,
      itemType: rawItem.type,
      operation: opName,
      actor,
      writeMode: writeOutcome.mode,
      rowIndex: writeOutcome.rowIndex,
      fromStatus: writeOutcome.fromStatus,
      toStatus: writeOutcome.toStatus,
      conditions: combinedConditions,
      failedConditions: writeOutcome.failedConditions,
      ...(writeOutcome.dependencies ? { dependencies: writeOutcome.dependencies } : {}),
      item: writeOutcome.item,
    })
  }

  function runBatch(
    requests: readonly BatchRequest[],
    actor: string,
  ): readonly (OperationOutcome | WriteOutcome)[] {
    return [...requests].map((req) => {
      if ("operation" in req) {
        return run(req.itemId, req.operation, actor, req.input)
      }
      if ("update" in req) {
        return performUpdate(req.itemId, actor, req.update, true)
      }
      return performTransition(req.itemId, req.transition, actor, req.patch, true)
    })
  }

  function snapshot(): Readonly<Record<string, WorkItem>> {
    const out: Record<string, WorkItem> = {}
    for (const [id, item] of items.entries()) {
      out[id] = freezeClone(item)
    }
    return deepFreeze(out)
  }

  return {
    workflows,
    operations,
    log,
    create,
    view: makeWorkView,
    get: (id) => makeWorkView().get(id),
    read: ((target: any, id: string) => makeWorkView().read(target, id)) as ProjectRunner<P>["read"],
    list: ((target: any) => makeWorkView().list(target)) as ProjectRunner<P>["list"],
    all: () => makeWorkView().all(),
    snapshot,
    available,
    update: (id, actor, patch) => performUpdate(id, actor, patch, true),
    transition: (id, to, actor, patch) => performTransition(id, to, actor, patch, true),
    run,
    runBatch,
    findDependencyCycles: () => findDependencyCycles(workflows, makeWorkView()),
  }
}

// ---------------------------------------------------------------------------
// Graph & Dependency Diagnostics
// ---------------------------------------------------------------------------

/**
 * Pure query: detect mandatory dependency cycles (deadlocks) across items in the store.
 * Returns every strongly connected cycle plus every downstream item blocked by a cycle.
 */
export function findDependencyCycles(
  workflows: Readonly<Record<string, Workflow<any, any, any, any>>>,
  work: WorkView,
): DependencyCycleReport {
  const allItems = [...work.all()].sort((a, b) => a.id.localeCompare(b.id))
  const ids = new Set(allItems.map((i) => i.id))
  const edges: Record<string, readonly string[]> = {}
  const missingDependencies: Record<string, readonly string[]> = {}

  for (const item of allItems) {
    const wf = workflows[item.type]
    if (!wf?.dependencies) {
      edges[item.id] = []
      continue
    }
    const deps = [...new Set(wf.dependencies({ item, work }))].sort()
    edges[item.id] = deps
    const missing = deps.filter((depId) => !ids.has(depId))
    if (missing.length > 0) missingDependencies[item.id] = missing
  }

  // Tarjan's strongly connected components algorithm.
  let index = 0
  const indices = new Map<string, number>()
  const lowlink = new Map<string, number>()
  const onStack = new Set<string>()
  const stack: string[] = []
  const sccs: string[][] = []

  function strongConnect(v: string): void {
    indices.set(v, index)
    lowlink.set(v, index)
    index++
    stack.push(v)
    onStack.add(v)

    for (const w of edges[v] ?? []) {
      if (!ids.has(w)) continue
      if (!indices.has(w)) {
        strongConnect(w)
        lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!))
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v)!, indices.get(w)!))
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const component: string[] = []
      while (true) {
        const w = stack.pop()!
        onStack.delete(w)
        component.push(w)
        if (w === v) break
      }
      sccs.push(component.sort())
    }
  }

  for (const id of [...ids].sort()) {
    if (!indices.has(id)) strongConnect(id)
  }

  const cycles: string[][] = []
  const cycleByNode = new Map<string, readonly string[]>()
  for (const comp of sccs) {
    const isSelfLoop = comp.length === 1 && (edges[comp[0]!] ?? []).includes(comp[0]!)
    if (comp.length > 1 || isSelfLoop) {
      cycles.push(comp)
      for (const node of comp) cycleByNode.set(node, comp)
    }
  }

  const blockedByCycle: Record<string, readonly string[]> = {}
  for (const id of [...ids].sort()) {
    const directCycle = cycleByNode.get(id)
    if (directCycle) {
      blockedByCycle[id] = directCycle
      continue
    }
    const seen = new Set<string>([id])
    const queue = (edges[id] ?? []).filter((depId) => ids.has(depId))
    const blocking = new Set<string>()
    while (queue.length > 0) {
      const cur = queue.shift()!
      if (seen.has(cur)) continue
      seen.add(cur)
      const cyc = cycleByNode.get(cur)
      if (cyc) {
        for (const c of cyc) blocking.add(c)
      }
      for (const next of edges[cur] ?? []) {
        if (ids.has(next) && !seen.has(next)) queue.push(next)
      }
    }
    if (blocking.size > 0) {
      blockedByCycle[id] = [...blocking].sort()
    }
  }

  return { cycles, blockedByCycle, missingDependencies, edges }
}

/**
 * Pure query: inspect a workflow's state transition graph for legitimate reopen/revision loops
 * (e.g. open -> closed -> open, review -> revision -> editor -> review) independently of operations.
 */
export function analyzeStatusLoops(workflow: Workflow<any, any, any, any>): StatusLoopReport {
  const adj = new Map<string, Set<string>>()
  const stateIds = Object.keys(workflow.states)
  for (const st of stateIds) adj.set(st, new Set())

  for (const row of workflow.transitions) {
    if (row.from.id !== row.to.id) {
      adj.get(row.from.id)?.add(row.to.id)
    }
  }

  const indexOf = new Map(stateIds.map((s, i) => [s, i]))
  const reopenLoops: string[][] = []

  for (let startIdx = 0; startIdx < stateIds.length; startIdx++) {
    const start = stateIds[startIdx]!
    const path: string[] = [start]
    const visited = new Set<string>([start])

    function dfs(cur: string): void {
      for (const next of adj.get(cur) ?? []) {
        const nextIdx = indexOf.get(next) ?? -1
        if (next === start && path.length > 1) {
          reopenLoops.push([...path, start])
        } else if (nextIdx > startIdx && !visited.has(next)) {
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

  return { reopenLoops }
}
