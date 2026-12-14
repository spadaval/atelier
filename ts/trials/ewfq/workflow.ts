// Typed, introspectable state-machine workflow API and in-memory runner for atelier-ewfq.
// Ordinary objects, first-class typed states/actions/roles, boolean predicates only,
// one workflow per item type, and one write per transition.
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
// Source call-site & provenance descriptors (no Function.toString, no hardcoded lines)
// ---------------------------------------------------------------------------

export interface CallSite {
  readonly file: string
  readonly line: number
  readonly column: number
}

export interface ParameterizedRuleMeta {
  readonly kind: "parameterized-rule"
  readonly definitionSite: CallSite | null
  readonly callSite: CallSite | null
  readonly args: readonly unknown[]
}

export type PredicateOrigin =
  | {
      readonly kind: "workflow-row"
      readonly site: CallSite | null
      readonly rowIndex: number
      readonly field: "by" | "requires" | "validate"
      readonly predicateIndex: number
      readonly single: boolean
      readonly ruleMeta?: ParameterizedRuleMeta
    }
  | {
      readonly kind: "extend-update"
      readonly site: CallSite | null
      readonly updateIndex: number
      readonly field: "by" | "appendRequires" | "replaceRequires" | "appendValidate" | "replaceValidate"
      readonly predicateIndex: number
      readonly single: boolean
      readonly ruleMeta?: ParameterizedRuleMeta
    }
  | {
      readonly kind: "extend-add"
      readonly site: CallSite | null
      readonly addIndex: number
      readonly field: "by" | "requires" | "validate"
      readonly predicateIndex: number
      readonly single: boolean
      readonly ruleMeta?: ParameterizedRuleMeta
    }
  | {
      readonly kind: "model-role"
      readonly site: CallSite | null
      readonly roleId: string
      readonly ruleMeta?: ParameterizedRuleMeta
    }
  | {
      readonly kind: "extend-role"
      readonly site: CallSite | null
      readonly roleId: string
      readonly ruleMeta?: ParameterizedRuleMeta
    }
  | {
      readonly kind: "role-prefix"
      readonly roleId: string
    }
  | {
      readonly kind: "untracked"
      readonly reason: string
      readonly ruleMeta?: ParameterizedRuleMeta
    }

export interface RowProvenance {
  readonly by?: PredicateOrigin
  readonly requires: readonly PredicateOrigin[]
  readonly validate: readonly PredicateOrigin[]
}

export interface WorkflowInternalMeta {
  readonly ownerToken: symbol
  readonly modelSite: CallSite | null
  readonly workflowSite: CallSite | null
  readonly roleOrigins: Readonly<Record<string, PredicateOrigin>>
  readonly rowOrigins: readonly RowProvenance[]
}

const INTERNAL_FILES = new Set<string>([
  import.meta.path,
  `${import.meta.dir}/compose.ts`,
])

/** Capture the first stack frame outside internal workflow/compose helpers. */
export function captureCallSite(extraSkipFiles?: ReadonlySet<string>): CallSite | null {
  const stack = new Error().stack
  if (!stack) return null
  const lines = stack.split("\n").slice(1)
  for (const rawLine of lines) {
    const line = rawLine.trim()
    // Matches both "at fn (/abs/path.ts:12:34)" and "at /abs/path.ts:12:34"
    const match =
      /\(([^()]+):(\d+):(\d+)\)$/.exec(line) ?? /^at\s+(.+):(\d+):(\d+)$/.exec(line)
    if (!match) continue
    let file = match[1]!
    if (file.startsWith("file://")) {
      try {
        file = new URL(file).pathname
      } catch {
        // Keep raw identifier; resolver will report unsupported provenance.
      }
    }
    const lineNum = Number(match[2])
    const colNum = Number(match[3])
    if (!Number.isFinite(lineNum) || !Number.isFinite(colNum)) continue
    if (INTERNAL_FILES.has(file) || extraSkipFiles?.has(file)) continue
    return { file, line: lineNum, column: colNum }
  }
  return null
}

function snapshotValue(value: unknown, depth = 0): unknown {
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

export function getRuleMeta(fn: unknown): ParameterizedRuleMeta | undefined {
  if (typeof fn !== "function") return undefined
  return (fn as unknown as { readonly [RULE_META]?: ParameterizedRuleMeta })[RULE_META]
}

export function getWorkflowMeta(wf: Workflow<any, any, any, any, any>): WorkflowInternalMeta | undefined {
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

/**
 * Wrap a parameterized predicate factory so runtime orientation records its exact
 * TypeScript definition site, call site, and actual runtime argument values without
 * Function.toString or hand-written rule descriptions.
 */
export function defineRule<Args extends readonly unknown[], Pred extends (...args: any[]) => boolean>(
  factory: (...args: Args) => Pred,
): (...args: Args) => Pred {
  if (typeof factory !== "function") {
    throw new TypeError("defineRule expects a factory function.")
  }
  const definitionSite = captureCallSite()
  const wrapped = (...args: Args): Pred => {
    const callSite = captureCallSite()
    const predicate = factory(...args)
    if (typeof predicate !== "function") {
      throw new TypeError("defineRule factory must return a boolean predicate function.")
    }
    const bound = ((...ctxArgs: unknown[]) => (predicate as (...a: unknown[]) => boolean)(...ctxArgs)) as Pred
    const meta: ParameterizedRuleMeta = {
      kind: "parameterized-rule",
      definitionSite,
      callSite,
      args: args.map((arg) => snapshotValue(arg)),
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

// ---------------------------------------------------------------------------
// First-class typed State, Role, Action, and Workflow types
// ---------------------------------------------------------------------------

export interface WorkItem<Data = unknown, Status extends string = string> {
  readonly id: string
  readonly type: string
  readonly status: Status
  readonly data: Data
}

export interface State<Id extends string = string, Owner extends string = string> {
  readonly [KIND]: "state"
  readonly [OWNER]: Owner
  readonly [OWNER_TOKEN]: symbol
  readonly id: Id
  readonly description: string
  readonly complete: boolean
}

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

export interface Action<
  Id extends string = string,
  Input = unknown,
  Owner extends string = string,
> {
  readonly [KIND]: "action"
  readonly [OWNER]: Owner
  readonly [OWNER_TOKEN]: symbol
  readonly id: Id
  readonly description: string
  readonly input?: DataSchema<Input>
  readonly _input?: (input: Input) => void
}

export type StateDef = {
  readonly description: string
  readonly complete?: boolean
}

export type RoleDef<Data = any, Status extends string = any> = {
  readonly description: string
  readonly matches?: StatePredicate<Data, Status>
}

export type ActionDef<Input = undefined> = {
  readonly description: string
  readonly input?: DataSchema<Input>
}

export type ActionInput<A> = A extends Action<any, infer I, any> ? I : never

export type StatesMap<Specs extends Record<string, StateDef>, Owner extends string> = {
  readonly [K in keyof Specs & string]: State<K, Owner>
}

export type RolesMap<
  Specs extends Record<string, RoleDef<any, any>>,
  Owner extends string,
  Data = any,
  Status extends string = any,
> = {
  readonly [K in keyof Specs & string]: Role<K, Owner, Data, Status>
}

export type ActionsMap<Specs extends Record<string, ActionDef<any>>, Owner extends string> = {
  readonly [K in keyof Specs & string]: Specs[K] extends { readonly input: DataSchema<infer I> }
    ? Action<K, I, Owner>
    : Action<K, undefined, Owner>
}

export interface WorkView {
  /** Read any item by id (deeply frozen snapshot). */
  get(id: string): WorkItem | undefined
  /** List all items in the project (deeply frozen snapshots). */
  all(): readonly WorkItem[]
  /** Read one item typed by its workflow (zero casts). */
  read<D, States extends Record<string, State<any, any>>>(
    target: Workflow<D, any, States, any, any>,
    id: string,
  ): WorkItem<D, States[keyof States]["id"]> | undefined
  /** Read one item typed by its data schema (zero casts). */
  read<D>(target: DataSchema<D>, id: string): WorkItem<D> | undefined
  /** List all items belonging to a workflow, typed and deeply frozen. */
  list<D, States extends Record<string, State<any, any>>>(
    target: Workflow<D, any, States, any, any>,
  ): readonly WorkItem<D, States[keyof States]["id"]>[]
  /** List all items whose workflow uses this data schema, typed and deeply frozen. */
  list<D>(target: DataSchema<D>): readonly WorkItem<D>[]
}

export interface ReadContext<Data, Status extends string> {
  readonly item: WorkItem<Data, Status>
  readonly actor: string
  readonly work: WorkView
}

export interface ApplyContext<Data, Status extends string, Input> extends ReadContext<Data, Status> {
  readonly input: Input
}

export type StatePredicate<Data = any, Status extends string = any> = (
  ctx: ReadContext<Data, Status>,
) => boolean

export type InputPredicate<Data = any, Status extends string = any, Input = any> = (
  ctx: ApplyContext<Data, Status, Input>,
) => boolean

export type PredicateInput<P> = P | readonly P[]

export interface TransitionRowSpec<
  Data = any,
  S extends State<any, any> = State<any, any>,
  A extends Action<any, any, any> = Action<any, any, any>,
  R extends Role<any, any, any, any> = Role<any, any, any, any>,
> {
  readonly description?: string
  readonly from: S
  readonly on: A
  readonly to: S
  readonly by?: R | StatePredicate<Data, S["id"]>
  readonly requires?: PredicateInput<StatePredicate<Data, S["id"]>>
  readonly validate?: PredicateInput<InputPredicate<Data, S["id"], ActionInput<NoInfer<A>>>>
  readonly apply?: (ctx: ApplyContext<Data, S["id"], ActionInput<NoInfer<A>>>) => Data
}

export interface TransitionRow<
  Data = any,
  S extends State<any, any> = State<any, any>,
  A extends Action<any, any, any> = Action<any, any, any>,
  R extends Role<any, any, any, any> = Role<any, any, any, any>,
> {
  readonly description?: string
  readonly from: S
  readonly on: A
  readonly to: S
  readonly by?: R | StatePredicate<Data, S["id"]>
  readonly requires: readonly StatePredicate<Data, S["id"]>[]
  readonly validate: readonly InputPredicate<Data, S["id"], any>[]
  readonly apply?: (ctx: ApplyContext<Data, S["id"], any>) => Data
}

export interface Workflow<
  Data = any,
  Owner extends string = string,
  States extends Record<string, State<any, Owner>> = Record<string, State<any, Owner>>,
  Roles extends Record<string, Role<any, Owner, any, any>> = Record<string, Role<any, Owner, any, any>>,
  Actions extends Record<string, Action<any, any, Owner>> = Record<string, Action<any, any, Owner>>,
> {
  readonly id: Owner
  readonly description: string
  readonly schema: DataSchema<Data>
  readonly states: States
  readonly roles: Roles
  readonly actions: Actions
  readonly initial: States[keyof States]
  readonly transitions: readonly TransitionRow<
    Data,
    States[keyof States],
    Actions[keyof Actions],
    Roles[keyof Roles]
  >[]
  /** Optional pure query returning IDs of unfinished or missing items that block this item. */
  readonly dependencies?: (ctx: {
    readonly item: WorkItem<Data, States[keyof States]["id"]>
    readonly work: WorkView
  }) => readonly string[]
}

export type WorkflowData<W> = W extends Workflow<infer D, any, any, any, any> ? D : never
export type WorkflowStatus<W> = W extends Workflow<any, any, infer States, any, any>
  ? States[keyof States]["id"]
  : string

/** A project is a plain object keyed by work item type. */
export type Project = Readonly<Record<string, Workflow<any, any, any, any, any>>>

export interface WorkflowModel<
  Owner extends string,
  Data,
  States extends Record<string, State<any, Owner>>,
  Roles extends Record<string, Role<any, Owner, Data, States[keyof States]["id"]>>,
  Actions extends Record<string, Action<any, any, Owner>>,
> {
  readonly id: Owner
  readonly description: string
  readonly schema: DataSchema<Data>
  readonly states: States
  readonly roles: Roles
  readonly actions: Actions
  workflow<const RowActions extends readonly Actions[keyof Actions][]>(spec: {
    readonly initial: States[keyof States]
    readonly transitions: {
      readonly [K in keyof RowActions]: TransitionRowSpec<
        Data,
        States[keyof States],
        RowActions[K],
        Roles[keyof Roles]
      >
    }
    readonly dependencies?: (ctx: {
      readonly item: WorkItem<Data, States[keyof States]["id"]>
      readonly work: WorkView
    }) => readonly string[]
  }): Workflow<Data, Owner, States, Roles, Actions>
}

// ---------------------------------------------------------------------------
// Validation & normalization helpers
// ---------------------------------------------------------------------------

export function isStateValue(value: unknown): value is State<any, any> {
  return typeof value === "object" && value !== null && (value as { [KIND]?: unknown })[KIND] === "state"
}

export function isRoleValue(value: unknown): value is Role<any, any, any, any> {
  return typeof value === "object" && value !== null && (value as { [KIND]?: unknown })[KIND] === "role"
}

export function isActionValue(value: unknown): value is Action<any, any, any> {
  return typeof value === "object" && value !== null && (value as { [KIND]?: unknown })[KIND] === "action"
}

export function normalizePredicateList<P extends (...args: any[]) => boolean>(
  input: PredicateInput<P> | undefined,
  label: string,
): { readonly items: readonly P[]; readonly single: boolean } {
  if (input === undefined) return { items: [], single: false }
  if (typeof input === "function") return { items: [input], single: true }
  if (!Array.isArray(input)) {
    throw new TypeError(`${label} must be a predicate function or array of predicate functions.`)
  }
  for (let i = 0; i < input.length; i++) {
    if (typeof input[i] !== "function") {
      throw new TypeError(`${label}[${i}] must be a predicate function.`)
    }
  }
  return { items: [...input], single: false }
}

function assertNonBlank(value: unknown, label: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${label} must be a non-blank string.`)
  }
  return value
}

export function validateWorkflowDefinition(
  wf: Workflow<any, any, any, any, any>,
  label = wf?.id ?? "workflow",
): void {
  if (!wf || typeof wf !== "object") {
    throw new Error(`Workflow "${label}" must be an object.`)
  }
  assertNonBlank(wf.id, `Workflow "${label}" id`)
  assertNonBlank(wf.description, `Workflow "${label}" description`)

  const meta = getWorkflowMeta(wf)
  const ownerToken = meta?.ownerToken
  if (!ownerToken) {
    throw new Error(`Workflow "${label}" was not constructed with defineModel/extendWorkflow (missing ownership token).`)
  }

  if (!wf.states || typeof wf.states !== "object" || Object.keys(wf.states).length === 0) {
    throw new Error(`Workflow "${label}" must declare at least one state.`)
  }
  for (const [key, st] of Object.entries(wf.states)) {
    if (!isStateValue(st)) {
      throw new Error(`Workflow "${label}" state "${key}" is not a typed State value.`)
    }
    if (st[OWNER_TOKEN] !== ownerToken) {
      throw new Error(`Workflow "${label}" state "${key}" belongs to a foreign workflow.`)
    }
    if (st.id !== key) {
      throw new Error(`Workflow "${label}" state key "${key}" does not match state.id "${st.id}".`)
    }
    assertNonBlank(st.description, `Workflow "${label}" state "${key}" description`)
    if (typeof st.complete !== "boolean") {
      throw new Error(`Workflow "${label}" state "${key}" complete flag must be boolean.`)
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
      throw new TypeError(`Workflow "${label}" role "${key}" matches must be a predicate function.`)
    }
  }

  if (!wf.actions || typeof wf.actions !== "object") {
    throw new Error(`Workflow "${label}" must declare an actions map.`)
  }
  for (const [key, act] of Object.entries(wf.actions)) {
    if (!isActionValue(act)) {
      throw new Error(`Workflow "${label}" action "${key}" is not a typed Action value.`)
    }
    if (act[OWNER_TOKEN] !== ownerToken) {
      throw new Error(`Workflow "${label}" action "${key}" belongs to a foreign workflow.`)
    }
    if (act.id !== key) {
      throw new Error(`Workflow "${label}" action key "${key}" does not match action.id "${act.id}".`)
    }
    assertNonBlank(act.description, `Workflow "${label}" action "${key}" description`)
  }

  if (!isStateValue(wf.initial)) {
    throw new Error(`Workflow "${label}" initial state must be a typed State value (raw strings are not allowed).`)
  }
  if (wf.initial[OWNER_TOKEN] !== ownerToken || !Object.is(wf.states[wf.initial.id], wf.initial)) {
    throw new Error(
      `Workflow "${label}" initial state "${wf.initial.id}" does not belong to this workflow.`,
    )
  }

  if (!Array.isArray(wf.transitions)) {
    throw new Error(`Workflow "${label}" transitions must be an array of transition rows.`)
  }

  const seenPairs = new Map<string, number>()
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
    if (!isActionValue(row.on)) {
      throw new Error(
        `Workflow "${label}" transition row ${i} "on" must be a typed Action value (got ${String(row.on)}).`,
      )
    }
    if (row.on[OWNER_TOKEN] !== ownerToken || !Object.is(wf.actions[row.on.id], row.on)) {
      throw new Error(
        `Workflow "${label}" transition row ${i} "on" action "${row.on.id}" belongs to a foreign workflow or is not declared.`,
      )
    }
    if (!isStateValue(row.to)) {
      throw new Error(
        `Workflow "${label}" transition row ${i} "to" must be an explicit typed State value (use an explicit self-loop for same-state actions).`,
      )
    }
    if (row.to[OWNER_TOKEN] !== ownerToken || !Object.is(wf.states[row.to.id], row.to)) {
      throw new Error(
        `Workflow "${label}" transition row ${i} "to" state "${row.to.id}" belongs to a foreign workflow or is not declared.`,
      )
    }

    const pairKey = `${row.from.id}\0${row.on.id}`
    const prevIdx = seenPairs.get(pairKey)
    if (prevIdx !== undefined) {
      throw new Error(
        `Workflow "${label}" has ambiguous transitions for (state="${row.from.id}", action="${row.on.id}") at rows ${prevIdx} and ${i}.`,
      )
    }
    seenPairs.set(pairKey, i)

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
        throw new TypeError(`Workflow "${label}" transition row ${i} requires[${j}] must be a function.`)
      }
    }

    if (!Array.isArray(row.validate)) {
      throw new TypeError(`Workflow "${label}" transition row ${i} validate must be an array.`)
    }
    for (let j = 0; j < row.validate.length; j++) {
      if (typeof row.validate[j] !== "function") {
        throw new TypeError(`Workflow "${label}" transition row ${i} validate[${j}] must be a function.`)
      }
    }

    if (row.apply !== undefined && typeof row.apply !== "function") {
      throw new TypeError(`Workflow "${label}" transition row ${i} apply must be a function.`)
    }
    if (row.description !== undefined) {
      assertNonBlank(row.description, `Workflow "${label}" transition row ${i} description`)
    }
  }
}

export function validateProjectDefinition(project: Project): void {
  for (const [type, wf] of Object.entries(project)) {
    validateWorkflowDefinition(wf, type)
  }
}

/**
 * Define a workflow's typed vocabulary (states, roles, actions) and return a model
 * whose `.workflow(...)` builds an ordinary plain `Workflow` object with full
 * TypeScript inference across transition rows and nominal ownership checks.
 */
export function defineModel<
  const Owner extends string,
  Data,
  const StateSpecs extends Record<string, StateDef>,
  const RoleSpecs extends Record<string, RoleDef<Data, keyof StateSpecs & string>>,
  const ActionSpecs extends Record<string, ActionDef<any>>,
>(spec: {
  readonly id: Owner
  readonly description: string
  readonly schema: DataSchema<Data>
  readonly states: StateSpecs
  readonly roles: RoleSpecs
  readonly actions: ActionSpecs
}): WorkflowModel<
  Owner,
  Data,
  StatesMap<StateSpecs, Owner>,
  RolesMap<RoleSpecs, Owner, Data, keyof StateSpecs & string>,
  ActionsMap<ActionSpecs, Owner>
> {
  assertNonBlank(spec.id, "Workflow id")
  assertNonBlank(spec.description, `Workflow "${spec.id}" description`)

  const modelSite = captureCallSite()
  const ownerToken = Symbol(spec.id)

  const statesRecord: Record<string, State<string, Owner>> = {}
  for (const [key, def] of Object.entries(spec.states)) {
    assertNonBlank(key, `Workflow "${spec.id}" state id`)
    assertNonBlank(def.description, `Workflow "${spec.id}" state "${key}" description`)
    statesRecord[key] = Object.freeze({
      [KIND]: "state" as const,
      [OWNER]: spec.id,
      [OWNER_TOKEN]: ownerToken,
      id: key,
      description: def.description,
      complete: def.complete ?? false,
    })
  }
  if (Object.keys(statesRecord).length === 0) {
    throw new Error(`Workflow "${spec.id}" must declare at least one state.`)
  }
  Object.freeze(statesRecord)

  const rolesRecord: Record<string, Role<string, Owner, Data, keyof StateSpecs & string>> = {}
  const roleOrigins: Record<string, PredicateOrigin> = {}
  for (const [key, def] of Object.entries(spec.roles)) {
    assertNonBlank(key, `Workflow "${spec.id}" role id`)
    assertNonBlank(def.description, `Workflow "${spec.id}" role "${key}" description`)
    if (def.matches !== undefined && typeof def.matches !== "function") {
      throw new TypeError(`Workflow "${spec.id}" role "${key}" matches must be a predicate function.`)
    }
    const roleObj: Role<string, Owner, Data, keyof StateSpecs & string> = Object.freeze({
      [KIND]: "role" as const,
      [OWNER]: spec.id,
      [OWNER_TOKEN]: ownerToken,
      id: key,
      description: def.description,
      ...(def.matches ? { matches: def.matches } : {}),
    })
    rolesRecord[key] = roleObj
    roleOrigins[key] = def.matches
      ? {
          kind: "model-role",
          site: modelSite,
          roleId: key,
          ...(getRuleMeta(def.matches) ? { ruleMeta: getRuleMeta(def.matches) } : {}),
        }
      : { kind: "role-prefix", roleId: key }
  }
  Object.freeze(rolesRecord)

  const actionsRecord: Record<string, Action<string, any, Owner>> = {}
  for (const [key, def] of Object.entries(spec.actions)) {
    assertNonBlank(key, `Workflow "${spec.id}" action id`)
    assertNonBlank(def.description, `Workflow "${spec.id}" action "${key}" description`)
    actionsRecord[key] = Object.freeze({
      [KIND]: "action" as const,
      [OWNER]: spec.id,
      [OWNER_TOKEN]: ownerToken,
      id: key,
      description: def.description,
      ...(def.input ? { input: def.input } : {}),
    })
  }
  Object.freeze(actionsRecord)

  const states = statesRecord as StatesMap<StateSpecs, Owner>
  const roles = rolesRecord as RolesMap<RoleSpecs, Owner, Data, keyof StateSpecs & string>
  const actions = actionsRecord as ActionsMap<ActionSpecs, Owner>

  return {
    id: spec.id,
    description: spec.description,
    schema: spec.schema,
    states,
    roles,
    actions,
    workflow(wfSpec) {
      const workflowSite = captureCallSite()
      const normalizedRows: TransitionRow<
        Data,
        StatesMap<StateSpecs, Owner>[keyof StateSpecs & string],
        ActionsMap<ActionSpecs, Owner>[keyof ActionSpecs & string],
        RolesMap<RoleSpecs, Owner, Data, keyof StateSpecs & string>[keyof RoleSpecs & string]
      >[] = []
      const rowOrigins: RowProvenance[] = []

      if (!Array.isArray(wfSpec.transitions)) {
        throw new Error(`Workflow "${spec.id}" transitions must be an array.`)
      }

      for (let i = 0; i < wfSpec.transitions.length; i++) {
        const raw = wfSpec.transitions[i]!
        const reqNorm = normalizePredicateList(raw.requires, `Workflow "${spec.id}" row ${i} requires`)
        const valNorm = normalizePredicateList(raw.validate, `Workflow "${spec.id}" row ${i} validate`)

        const normalizedRow: TransitionRow<
          Data,
          StatesMap<StateSpecs, Owner>[keyof StateSpecs & string],
          ActionsMap<ActionSpecs, Owner>[keyof ActionSpecs & string],
          RolesMap<RoleSpecs, Owner, Data, keyof StateSpecs & string>[keyof RoleSpecs & string]
        > = {
          ...(raw.description !== undefined ? { description: raw.description } : {}),
          from: raw.from,
          on: raw.on,
          to: raw.to,
          ...(raw.by !== undefined ? { by: raw.by } : {}),
          requires: reqNorm.items,
          validate: valNorm.items,
          ...(raw.apply !== undefined ? { apply: raw.apply } : {}),
        }
        normalizedRows.push(normalizedRow)

        let byOrigin: PredicateOrigin | undefined
        if (raw.by !== undefined) {
          if (isRoleValue(raw.by)) {
            byOrigin = roleOrigins[raw.by.id] ?? { kind: "role-prefix", roleId: raw.by.id }
          } else if (typeof raw.by === "function") {
            const ruleMeta = getRuleMeta(raw.by)
            byOrigin = {
              kind: "workflow-row",
              site: workflowSite,
              rowIndex: i,
              field: "by",
              predicateIndex: 0,
              single: true,
              ...(ruleMeta ? { ruleMeta } : {}),
            }
          }
        }

        const requiresOrigins: PredicateOrigin[] = reqNorm.items.map((fn, j) => {
          const ruleMeta = getRuleMeta(fn)
          return {
            kind: "workflow-row",
            site: workflowSite,
            rowIndex: i,
            field: "requires",
            predicateIndex: j,
            single: reqNorm.single,
            ...(ruleMeta ? { ruleMeta } : {}),
          }
        })

        const validateOrigins: PredicateOrigin[] = valNorm.items.map((fn, j) => {
          const ruleMeta = getRuleMeta(fn)
          return {
            kind: "workflow-row",
            site: workflowSite,
            rowIndex: i,
            field: "validate",
            predicateIndex: j,
            single: valNorm.single,
            ...(ruleMeta ? { ruleMeta } : {}),
          }
        })

        rowOrigins.push({
          ...(byOrigin ? { by: byOrigin } : {}),
          requires: requiresOrigins,
          validate: validateOrigins,
        })
      }

      const wf: Workflow<
        Data,
        Owner,
        StatesMap<StateSpecs, Owner>,
        RolesMap<RoleSpecs, Owner, Data, keyof StateSpecs & string>,
        ActionsMap<ActionSpecs, Owner>
      > = {
        id: spec.id,
        description: spec.description,
        schema: spec.schema,
        states,
        roles,
        actions,
        initial: wfSpec.initial,
        transitions: normalizedRows,
        ...(wfSpec.dependencies ? { dependencies: wfSpec.dependencies } : {}),
      }

      attachWorkflowMeta(wf, {
        ownerToken,
        modelSite,
        workflowSite,
        roleOrigins: { ...roleOrigins },
        rowOrigins,
      })

      validateWorkflowDefinition(wf, spec.id)
      return wf
    },
  }
}

// ---------------------------------------------------------------------------
// Evidence & Condition Evaluation (shared between execution and inspection)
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
  readonly inputFields?: Readonly<Record<string, unknown>>
  readonly rawInput?: unknown
  readonly workGets?: readonly WorkGetEvidence[]
  readonly workListMatches?: readonly WorkListItemEvidence[]
  readonly ruleArgs?: readonly unknown[]
}

export type ConditionKind =
  | "authority"
  | "requires"
  | "input_schema"
  | "input_check"
  | "missing_item"
  | "unknown_workflow"
  | "unknown_action"
  | "no_matching_transition"
  | "apply_error"
  | "output_schema"

export type ConditionStatus = "pass" | "fail" | "needs_input" | "skipped" | "error"

export interface ConditionEvaluation {
  readonly kind: ConditionKind
  readonly index: number
  readonly status: ConditionStatus
  readonly role?: { readonly id: string; readonly description: string }
  readonly origin?: PredicateOrigin
  readonly evidence: ConditionEvidence
  readonly schemaIssues?: readonly string[]
  readonly error?: string
  readonly detail?: Readonly<Record<string, unknown>>
}

export interface DependencyEvidence {
  readonly unfinished: readonly string[]
  readonly missing: readonly string[]
}

export interface RowEvaluation {
  readonly rowIndex: number
  readonly from: string
  readonly on: string
  readonly to: string
  readonly sameState: boolean
  readonly description?: string
  readonly status: "ready" | "blocked" | "needs_input"
  readonly conditions: readonly ConditionEvaluation[]
  readonly failedConditions: readonly ConditionEvaluation[]
  readonly decodedInput: unknown
}

export interface AvailableTransition {
  readonly rowIndex: number
  readonly action: string
  readonly allowed: boolean
  readonly status: "ready" | "blocked" | "needs_input"
  readonly from: string
  readonly to: string
  readonly sameState: boolean
  readonly conditions: readonly ConditionEvaluation[]
  readonly failedConditions: readonly ConditionEvaluation[]
  readonly dependencies?: DependencyEvidence
}

export interface TransitionRequest {
  readonly itemId: string
  readonly action: string
  readonly input?: unknown
}

export interface TransitionOutcome<Data = unknown, Status extends string = string> {
  readonly ok: boolean
  readonly itemId: string
  readonly itemType: string
  readonly action: string
  readonly actor: string
  readonly rowIndex: number | null
  readonly fromStatus: Status | null
  readonly toStatus: Status | null
  readonly conditions: readonly ConditionEvaluation[]
  readonly failedConditions: readonly ConditionEvaluation[]
  readonly dependencies?: DependencyEvidence
  readonly item: WorkItem<Data, Status> | undefined
}

export interface LogEntry {
  readonly seq: number
  readonly itemId: string
  readonly itemType: string
  readonly action: string
  readonly actor: string
  readonly rowIndex: number | null
  readonly fromStatus: string | null
  readonly toStatus: string | null
  readonly ok: boolean
  readonly failedKinds: readonly ConditionKind[]
}

export interface DependencyCycleReport {
  /** Strongly connected mandatory-dependency cycles that deadlock progress. */
  readonly cycles: readonly (readonly string[])[]
  /** Every item blocked directly or transitively by a cycle -> blocking cycle IDs. */
  readonly blockedByCycle: Readonly<Record<string, readonly string[]>>
  /** Every item with unresolved dependency IDs not present in the store -> missing IDs. */
  readonly missingDependencies: Readonly<Record<string, readonly string[]>>
  /** Per-item unfinished or missing dependency edges returned by workflow queries. */
  readonly edges: Readonly<Record<string, readonly string[]>>
}

export interface StatusLoopReport {
  /** Multi-status cycles in a workflow's transition graph (reopen/revision loops). */
  readonly reopenLoops: readonly (readonly string[])[]
  /** Explicit self-loop transitions (from === to) where the item remains in the same state. */
  readonly sameStateActions: readonly { readonly state: string; readonly action: string }[]
}

function isWorkflowTarget(target: unknown): target is Workflow<any, any, any, any, any> {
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
): { readonly ok: true; readonly value: T } | { readonly ok: false; readonly issues: readonly string[] } {
  const result = S.decodeUnknownResult(schema)(raw)
  if (Result.isSuccess(result)) {
    return { ok: true, value: result.success }
  }
  const msg = String(result.failure)
  return { ok: false, issues: msg ? [msg] : ["Schema validation failed."] }
}

/**
 * Wrap a deeply frozen ReadContext/ApplyContext with read tracking so every predicate
 * automatically captures the exact item fields, actor, input fields, and peer items it read.
 */
function runTrackedPredicate(
  predicate: (ctx: any) => boolean,
  item: WorkItem<any, any>,
  actor: string,
  work: WorkView,
  input: unknown,
  includeInput: boolean,
  ruleMeta?: ParameterizedRuleMeta,
): { readonly status: "pass" | "fail" | "error"; readonly evidence: ConditionEvidence; readonly error?: string } {
  let actorRead = false
  let itemIdRead = false
  let itemStatusRead = false
  const itemFields: Record<string, unknown> = {}
  const inputFields: Record<string, unknown> = {}
  let inputReadRaw = false
  const workGets: WorkGetEvidence[] = []
  const workGetKeys = new Set<string>()
  const workListMatches = new Map<string, WorkListItemEvidence>()

  const trackedData =
    item.data !== null && typeof item.data === "object"
      ? new Proxy(item.data as Record<string, unknown>, {
          get(target, prop, receiver) {
            if (typeof prop === "string" && Object.hasOwn(target, prop)) {
              if (!(prop in itemFields)) {
                itemFields[prop] = snapshotValue(target[prop])
              }
            }
            return Reflect.get(target, prop, receiver)
          },
        })
      : item.data

  const trackedItemTarget = Object.freeze({
    id: item.id,
    type: item.type,
    status: item.status,
    data: trackedData,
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
        if (prop === "status") {
          if (!workListMatches.has(target.id)) {
            workListMatches.set(target.id, {
              id: target.id,
              type: target.type,
              status: target.status,
            })
          }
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

  const trackedInput =
    includeInput && input !== null && typeof input === "object"
      ? new Proxy(input as Record<string, unknown>, {
          get(target, prop, receiver) {
            if (typeof prop === "string" && Object.hasOwn(target, prop)) {
              if (!(prop in inputFields)) {
                inputFields[prop] = snapshotValue(target[prop])
              }
            }
            return Reflect.get(target, prop, receiver)
          },
        })
      : input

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
  if (includeInput) {
    Object.defineProperty(ctx, "input", {
      enumerable: true,
      get: () => {
        if (input === null || typeof input !== "object") {
          inputReadRaw = true
        }
        return trackedInput
      },
    })
  }

  const buildEvidence = (): ConditionEvidence => ({
    ...(actorRead ? { actor } : {}),
    ...(itemIdRead ? { itemId: item.id } : {}),
    ...(itemStatusRead ? { itemStatus: item.status } : {}),
    ...(Object.keys(itemFields).length > 0 ? { itemFields } : {}),
    ...(Object.keys(inputFields).length > 0 ? { inputFields } : {}),
    ...(inputReadRaw ? { rawInput: snapshotValue(input) } : {}),
    ...(workGets.length > 0 ? { workGets } : {}),
    ...(workListMatches.size > 0 ? { workListMatches: [...workListMatches.values()] } : {}),
    ...(ruleMeta ? { ruleArgs: ruleMeta.args } : {}),
  })

  try {
    const result: unknown = predicate(ctx)
    if (typeof result !== "boolean") {
      return {
        status: "error",
        evidence: buildEvidence(),
        error: `Predicate must return a boolean, got ${typeof result}.`,
      }
    }
    return {
      status: result ? "pass" : "fail",
      evidence: buildEvidence(),
    }
  } catch (err) {
    return {
      status: "error",
      evidence: buildEvidence(),
      error: err instanceof Error ? err.message : String(err),
    }
  }
}

export function computeDependencyEvidence(
  wf: Workflow<any, any, any, any, any>,
  item: WorkItem<any, any>,
  work: WorkView,
): DependencyEvidence | undefined {
  if (!wf.dependencies) return undefined
  const deps = [...new Set(wf.dependencies({ item, work }))].sort()
  const missing = deps.filter((depId) => !work.get(depId))
  return { unfinished: deps, missing }
}

/**
 * Shared check evaluator reused by both live execution (`runner.run`) and
 * runtime orientation (`runner.available` / `inspectItem`). Never invokes `apply`.
 */
export function evaluateRowChecks(
  wf: Workflow<any, any, any, any, any>,
  rowIndex: number,
  item: WorkItem<any, any>,
  actor: string,
  work: WorkView,
  inputOption: { readonly provided: false } | { readonly provided: true; readonly rawInput: unknown },
): RowEvaluation {
  const row = wf.transitions[rowIndex]!
  const meta = getWorkflowMeta(wf)
  const rowOrigin = meta?.rowOrigins[rowIndex]
  const conditions: ConditionEvaluation[] = []

  // 1. Authority check (`by`)
  if (row.by !== undefined) {
    if (isRoleValue(row.by)) {
      const roleInfo = { id: row.by.id, description: row.by.description }
      const origin =
        rowOrigin?.by ??
        meta?.roleOrigins[row.by.id] ?? { kind: "role-prefix" as const, roleId: row.by.id }
      if (row.by.matches) {
        const res = runTrackedPredicate(
          row.by.matches,
          item,
          actor,
          work,
          undefined,
          false,
          getRuleMeta(row.by.matches),
        )
        conditions.push({
          kind: "authority",
          index: 0,
          status: res.status,
          role: roleInfo,
          origin,
          evidence: { ...res.evidence, actor, expectedRole: row.by.id },
          ...(res.error ? { error: res.error } : {}),
        })
      } else {
        const matched = actor === row.by.id || actor.startsWith(`${row.by.id}:`)
        conditions.push({
          kind: "authority",
          index: 0,
          status: matched ? "pass" : "fail",
          role: roleInfo,
          origin,
          evidence: { actor, expectedRole: row.by.id },
        })
      }
    } else {
      const ruleMeta = getRuleMeta(row.by)
      const origin: PredicateOrigin = rowOrigin?.by ?? {
        kind: "untracked",
        reason: "Authority predicate was attached without a tracked workflow/extend call site.",
        ...(ruleMeta ? { ruleMeta } : {}),
      }
      const res = runTrackedPredicate(row.by, item, actor, work, undefined, false, ruleMeta)
      conditions.push({
        kind: "authority",
        index: 0,
        status: res.status,
        origin,
        evidence: { actor, ...res.evidence },
        ...(res.error ? { error: res.error } : {}),
      })
    }
  }

  // 2. State prerequisites (`requires`) — evaluate every predicate without short-circuiting.
  for (let i = 0; i < row.requires.length; i++) {
    const pred = row.requires[i]!
    const ruleMeta = getRuleMeta(pred)
    const origin: PredicateOrigin = rowOrigin?.requires[i] ?? {
      kind: "untracked",
      reason: `Requirement predicate [${i}] was attached without a tracked workflow/extend call site.`,
      ...(ruleMeta ? { ruleMeta } : {}),
    }
    const res = runTrackedPredicate(pred, item, actor, work, undefined, false, ruleMeta)
    conditions.push({
      kind: "requires",
      index: i,
      status: res.status,
      origin,
      evidence: res.evidence,
      ...(res.error ? { error: res.error } : {}),
    })
  }

  // 3. Action input schema & input checks (`validate`)
  let decodedInput: unknown = undefined
  const hasInputSchema = row.on.input !== undefined

  if (!inputOption.provided) {
    if (hasInputSchema) {
      conditions.push({
        kind: "input_schema",
        index: 0,
        status: "needs_input",
        evidence: {},
      })
    }
    for (let i = 0; i < row.validate.length; i++) {
      const pred = row.validate[i]!
      const ruleMeta = getRuleMeta(pred)
      const origin: PredicateOrigin = rowOrigin?.validate[i] ?? {
        kind: "untracked",
        reason: `Input predicate [${i}] was attached without a tracked workflow/extend call site.`,
        ...(ruleMeta ? { ruleMeta } : {}),
      }
      conditions.push({
        kind: "input_check",
        index: i,
        status: "needs_input",
        origin,
        evidence: ruleMeta ? { ruleArgs: ruleMeta.args } : {},
      })
    }
  } else {
    let schemaOk = true
    if (hasInputSchema) {
      const parsed = decodeWithSchema(row.on.input!, inputOption.rawInput)
      if (!parsed.ok) {
        schemaOk = false
        conditions.push({
          kind: "input_schema",
          index: 0,
          status: "fail",
          evidence: { rawInput: snapshotValue(inputOption.rawInput) },
          schemaIssues: parsed.issues,
        })
      } else {
        decodedInput = freezeClone(parsed.value)
        conditions.push({
          kind: "input_schema",
          index: 0,
          status: "pass",
          evidence: { rawInput: snapshotValue(decodedInput) },
        })
      }
    }

    for (let i = 0; i < row.validate.length; i++) {
      const pred = row.validate[i]!
      const ruleMeta = getRuleMeta(pred)
      const origin: PredicateOrigin = rowOrigin?.validate[i] ?? {
        kind: "untracked",
        reason: `Input predicate [${i}] was attached without a tracked workflow/extend call site.`,
        ...(ruleMeta ? { ruleMeta } : {}),
      }
      if (!schemaOk) {
        conditions.push({
          kind: "input_check",
          index: i,
          status: "skipped",
          origin,
          evidence: ruleMeta ? { ruleArgs: ruleMeta.args } : {},
        })
        continue
      }
      const res = runTrackedPredicate(pred, item, actor, work, decodedInput, true, ruleMeta)
      conditions.push({
        kind: "input_check",
        index: i,
        status: res.status,
        origin,
        evidence: res.evidence,
        ...(res.error ? { error: res.error } : {}),
      })
    }
  }

  const failedConditions = conditions.filter((c) => c.status === "fail" || c.status === "error")
  const hasNeedsInput = conditions.some((c) => c.status === "needs_input")
  const status: RowEvaluation["status"] =
    failedConditions.length > 0 ? "blocked" : hasNeedsInput ? "needs_input" : "ready"

  return {
    rowIndex,
    from: row.from.id,
    on: row.on.id,
    to: row.to.id,
    sameState: row.from.id === row.to.id,
    ...(row.description !== undefined ? { description: row.description } : {}),
    status,
    conditions,
    failedConditions,
    decodedInput,
  }
}

// ---------------------------------------------------------------------------
// ProjectRunner
// ---------------------------------------------------------------------------

export interface ProjectRunner<P extends Project> {
  readonly workflows: P
  readonly log: readonly LogEntry[]
  create<K extends keyof P & string>(
    type: K,
    id: string,
    data: P[K] extends Workflow<infer D, any, any, any, any> ? D : never,
    status?: P[K] extends Workflow<any, any, infer States, any, any>
      ? States[keyof States]["id"] | States[keyof States]
      : string,
  ): WorkItem<
    P[K] extends Workflow<infer D, any, any, any, any> ? D : unknown,
    P[K] extends Workflow<any, any, infer States, any, any> ? States[keyof States]["id"] : string
  >
  view(): WorkView
  get(id: string): WorkItem | undefined
  read<D, States extends Record<string, State<any, any>>>(
    target: Workflow<D, any, States, any, any>,
    id: string,
  ): WorkItem<D, States[keyof States]["id"]> | undefined
  read<D>(target: DataSchema<D>, id: string): WorkItem<D> | undefined
  list<D, States extends Record<string, State<any, any>>>(
    target: Workflow<D, any, States, any, any>,
  ): readonly WorkItem<D, States[keyof States]["id"]>[]
  list<D>(target: DataSchema<D>): readonly WorkItem<D>[]
  all(): readonly WorkItem[]
  snapshot(): Readonly<Record<string, WorkItem>>
  available(id: string, actor: string): readonly AvailableTransition[]
  run(id: string, action: string | Action<any, any, any>, actor: string, rawInput?: unknown): TransitionOutcome
  runBatch(requests: readonly TransitionRequest[], actor: string): readonly TransitionOutcome[]
  findDependencyCycles(): DependencyCycleReport
}

/** Create an isolated in-memory runner for a project definition. */
export function createProject<P extends Project>(project: P): ProjectRunner<P> {
  validateProjectDefinition(project)

  const items = new Map<string, WorkItem>()
  const log: LogEntry[] = []

  function matchesTarget(item: WorkItem, target: Workflow<any, any, any, any, any> | DataSchema): boolean {
    const wf = project[item.type]
    if (!wf) return false
    if (isWorkflowTarget(target)) {
      return (wf === target || wf.schema === target.schema) && Object.hasOwn(target.states, item.status)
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
      read(target: Workflow<any, any, any, any, any> | DataSchema, id: string): any {
        const found = items.get(id)
        if (!found || !matchesTarget(found, target)) return undefined
        return freezeClone(found)
      },
      list(target: Workflow<any, any, any, any, any> | DataSchema): any {
        const out: WorkItem[] = []
        for (const item of items.values()) {
          if (matchesTarget(item, target)) out.push(structuredClone(item))
        }
        return deepFreeze(out)
      },
    }
    return Object.freeze(view)
  }

  function create<K extends keyof P & string>(
    type: K,
    id: string,
    data: P[K] extends Workflow<infer D, any, any, any, any> ? D : never,
    status?: P[K] extends Workflow<any, any, infer States, any, any>
      ? States[keyof States]["id"] | States[keyof States]
      : string,
  ): any {
    const wf = project[type]
    if (!wf) throw new Error(`Unknown item type "${type}".`)
    if (items.has(id)) throw new Error(`Item "${id}" already exists.`)

    let initialStatus: string
    if (status === undefined) {
      initialStatus = wf.initial.id
    } else if (isStateValue(status)) {
      const meta = getWorkflowMeta(wf)
      if (status[OWNER_TOKEN] !== meta?.ownerToken || !Object.is(wf.states[status.id], status)) {
        throw new Error(`State "${status.id}" does not belong to workflow "${type}".`)
      }
      initialStatus = status.id
    } else {
      if (!Object.hasOwn(wf.states, status)) {
        throw new Error(`Invalid status "${status}" for type "${type}".`)
      }
      initialStatus = status
    }

    const decoded = decodeWithSchema(wf.schema, data)
    if (!decoded.ok) {
      throw new Error(`Invalid initial data for ${type} "${id}": ${decoded.issues.join("; ")}`)
    }
    const item: WorkItem = freezeClone({
      id,
      type,
      status: initialStatus,
      data: decoded.value,
    })
    items.set(id, item)
    return freezeClone(item)
  }

  function available(id: string, actor: string): readonly AvailableTransition[] {
    const rawItem = items.get(id)
    if (!rawItem) return []
    const wf = project[rawItem.type]
    if (!wf) return []
    const work = makeWorkView()
    const item = freezeClone(rawItem)
    const dependencies = computeDependencyEvidence(wf, item, work)

    const results: AvailableTransition[] = []
    for (let i = 0; i < wf.transitions.length; i++) {
      const row = wf.transitions[i]!
      if (row.from.id !== item.status) continue
      const evalRes = evaluateRowChecks(wf, i, item, actor, work, { provided: false })
      results.push({
        rowIndex: i,
        action: row.on.id,
        allowed: evalRes.failedConditions.length === 0,
        status: evalRes.status,
        from: evalRes.from,
        to: evalRes.to,
        sameState: evalRes.sameState,
        conditions: evalRes.conditions,
        failedConditions: evalRes.failedConditions,
        ...(dependencies ? { dependencies } : {}),
      })
    }
    return results
  }

  function recordOutcome(outcome: TransitionOutcome): TransitionOutcome {
    log.push({
      seq: log.length + 1,
      itemId: outcome.itemId,
      itemType: outcome.itemType,
      action: outcome.action,
      actor: outcome.actor,
      rowIndex: outcome.rowIndex,
      fromStatus: outcome.fromStatus,
      toStatus: outcome.toStatus,
      ok: outcome.ok,
      failedKinds: outcome.failedConditions.map((c) => c.kind),
    })
    return outcome
  }

  function run(
    id: string,
    actionRef: string | Action<any, any, any>,
    actor: string,
    rawInput?: unknown,
  ): TransitionOutcome {
    const actionId = isActionValue(actionRef) ? actionRef.id : actionRef
    const rawItem = items.get(id)
    if (!rawItem) {
      const cond: ConditionEvaluation = {
        kind: "missing_item",
        index: 0,
        status: "fail",
        evidence: { itemId: id },
        detail: { itemId: id },
      }
      return recordOutcome({
        ok: false,
        itemId: id,
        itemType: "unknown",
        action: actionId,
        actor,
        rowIndex: null,
        fromStatus: null,
        toStatus: null,
        conditions: [cond],
        failedConditions: [cond],
        item: undefined,
      })
    }

    const wf = project[rawItem.type]
    if (!wf) {
      const cond: ConditionEvaluation = {
        kind: "unknown_workflow",
        index: 0,
        status: "fail",
        evidence: { itemId: id, itemStatus: rawItem.status },
        detail: { itemType: rawItem.type },
      }
      return recordOutcome({
        ok: false,
        itemId: id,
        itemType: rawItem.type,
        action: actionId,
        actor,
        rowIndex: null,
        fromStatus: rawItem.status,
        toStatus: rawItem.status,
        conditions: [cond],
        failedConditions: [cond],
        item: freezeClone(rawItem),
      })
    }

    const wfMeta = getWorkflowMeta(wf)
    const declaredAction = wf.actions[actionId]
    if (
      !declaredAction ||
      (isActionValue(actionRef) &&
        (actionRef[OWNER_TOKEN] !== wfMeta?.ownerToken || !Object.is(declaredAction, actionRef)))
    ) {
      const cond: ConditionEvaluation = {
        kind: "unknown_action",
        index: 0,
        status: "fail",
        evidence: { itemId: id, itemStatus: rawItem.status },
        detail: { action: actionId, knownActions: Object.keys(wf.actions) },
      }
      return recordOutcome({
        ok: false,
        itemId: id,
        itemType: rawItem.type,
        action: actionId,
        actor,
        rowIndex: null,
        fromStatus: rawItem.status,
        toStatus: rawItem.status,
        conditions: [cond],
        failedConditions: [cond],
        item: freezeClone(rawItem),
      })
    }

    const matchingIndices: number[] = []
    const allowedFromStates: string[] = []
    for (let i = 0; i < wf.transitions.length; i++) {
      const row = wf.transitions[i]!
      if (row.on.id !== actionId) continue
      allowedFromStates.push(row.from.id)
      if (row.from.id === rawItem.status) matchingIndices.push(i)
    }

    if (matchingIndices.length > 1) {
      throw new Error(
        `Ambiguous transition in workflow "${wf.id}" for (state="${rawItem.status}", action="${actionId}") at rows ${matchingIndices.join(", ")}.`,
      )
    }

    if (matchingIndices.length === 0) {
      const cond: ConditionEvaluation = {
        kind: "no_matching_transition",
        index: 0,
        status: "fail",
        evidence: { itemId: id, itemStatus: rawItem.status },
        detail: {
          state: rawItem.status,
          action: actionId,
          allowedFromStates,
        },
      }
      return recordOutcome({
        ok: false,
        itemId: id,
        itemType: rawItem.type,
        action: actionId,
        actor,
        rowIndex: null,
        fromStatus: rawItem.status,
        toStatus: rawItem.status,
        conditions: [cond],
        failedConditions: [cond],
        item: freezeClone(rawItem),
      })
    }

    const rowIndex = matchingIndices[0]!
    const row = wf.transitions[rowIndex]!
    const work = makeWorkView()
    const item = freezeClone(rawItem)
    const dependencies = computeDependencyEvidence(wf, item, work)

    // Always recheck authority, state prerequisites, input schema, and input checks live.
    const evalRes = evaluateRowChecks(wf, rowIndex, item, actor, work, {
      provided: true,
      rawInput,
    })

    if (evalRes.failedConditions.length > 0) {
      return recordOutcome({
        ok: false,
        itemId: id,
        itemType: rawItem.type,
        action: actionId,
        actor,
        rowIndex,
        fromStatus: rawItem.status,
        toStatus: rawItem.status,
        conditions: evalRes.conditions,
        failedConditions: evalRes.failedConditions,
        ...(dependencies ? { dependencies } : {}),
        item: freezeClone(rawItem),
      })
    }

    let nextData: unknown = item.data
    if (row.apply) {
      try {
        nextData = row.apply({ item, actor, work, input: evalRes.decodedInput })
      } catch (err) {
        const cond: ConditionEvaluation = {
          kind: "apply_error",
          index: 0,
          status: "error",
          evidence: { itemId: id, itemStatus: rawItem.status },
          error: err instanceof Error ? err.message : String(err),
        }
        return recordOutcome({
          ok: false,
          itemId: id,
          itemType: rawItem.type,
          action: actionId,
          actor,
          rowIndex,
          fromStatus: rawItem.status,
          toStatus: rawItem.status,
          conditions: [...evalRes.conditions, cond],
          failedConditions: [cond],
          ...(dependencies ? { dependencies } : {}),
          item: freezeClone(rawItem),
        })
      }
    }

    const validatedNext = decodeWithSchema(wf.schema, nextData)
    if (!validatedNext.ok) {
      const cond: ConditionEvaluation = {
        kind: "output_schema",
        index: 0,
        status: "fail",
        evidence: { itemId: id, itemStatus: rawItem.status },
        schemaIssues: validatedNext.issues,
      }
      return recordOutcome({
        ok: false,
        itemId: id,
        itemType: rawItem.type,
        action: actionId,
        actor,
        rowIndex,
        fromStatus: rawItem.status,
        toStatus: rawItem.status,
        conditions: [...evalRes.conditions, cond],
        failedConditions: [cond],
        ...(dependencies ? { dependencies } : {}),
        item: freezeClone(rawItem),
      })
    }

    const nextStatus = row.to.id
    const nextItem: WorkItem = freezeClone({
      id: rawItem.id,
      type: rawItem.type,
      status: nextStatus,
      data: validatedNext.value,
    })

    // Single write: only the target item changes.
    items.set(id, nextItem)

    return recordOutcome({
      ok: true,
      itemId: id,
      itemType: rawItem.type,
      action: actionId,
      actor,
      rowIndex,
      fromStatus: rawItem.status,
      toStatus: nextStatus,
      conditions: evalRes.conditions,
      failedConditions: [],
      ...(dependencies ? { dependencies } : {}),
      item: freezeClone(nextItem),
    })
  }

  function runBatch(
    requests: readonly TransitionRequest[],
    actor: string,
  ): readonly TransitionOutcome[] {
    return [...requests].map((req) => run(req.itemId, req.action, actor, req.input))
  }

  function snapshot(): Readonly<Record<string, WorkItem>> {
    const out: Record<string, WorkItem> = {}
    for (const [id, item] of items.entries()) {
      out[id] = freezeClone(item)
    }
    return deepFreeze(out)
  }

  return {
    workflows: project,
    log,
    create,
    view: makeWorkView,
    get: (id) => makeWorkView().get(id),
    read: ((target: any, id: string) => makeWorkView().read(target, id)) as ProjectRunner<P>["read"],
    list: ((target: any) => makeWorkView().list(target)) as ProjectRunner<P>["list"],
    all: () => makeWorkView().all(),
    snapshot,
    available,
    run,
    runBatch,
    findDependencyCycles: () => findDependencyCycles(project, makeWorkView()),
  }
}

/**
 * Pure query: detect mandatory dependency cycles (deadlocks) across items in the store.
 * Returns every strongly connected cycle plus every downstream item blocked by a cycle.
 */
export function findDependencyCycles(project: Project, work: WorkView): DependencyCycleReport {
  const allItems = [...work.all()].sort((a, b) => a.id.localeCompare(b.id))
  const ids = new Set(allItems.map((i) => i.id))
  const edges: Record<string, readonly string[]> = {}
  const missingDependencies: Record<string, readonly string[]> = {}

  for (const item of allItems) {
    const wf = project[item.type]
    if (!wf?.dependencies) {
      edges[item.id] = []
      continue
    }
    const deps = [...new Set(wf.dependencies({ item, work }))].sort()
    edges[item.id] = deps
    const missing = deps.filter((depId) => !ids.has(depId))
    if (missing.length > 0) {
      missingDependencies[item.id] = missing
    }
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
 * Pure query: inspect a workflow's state transition graph to distinguish ordinary
 * reopen/revision loops (e.g. open -> closed -> open) from mandatory dependency cycles.
 */
export function analyzeStatusLoops(workflow: Workflow<any, any, any, any, any>): StatusLoopReport {
  const adj = new Map<string, Set<string>>()
  const sameStateActions: { readonly state: string; readonly action: string }[] = []

  const stateIds = Object.keys(workflow.states)
  for (const st of stateIds) adj.set(st, new Set())

  for (const row of workflow.transitions) {
    if (row.from.id === row.to.id) {
      sameStateActions.push({ state: row.from.id, action: row.on.id })
    } else {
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

  return { reopenLoops, sameStateActions }
}
