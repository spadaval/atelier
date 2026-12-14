// Minimal workflow API and in-memory runner for the atelier-ewfq API trial.
// Plain objects, typed schemas, one workflow per item type, one write per transition.
import { Result, Schema as S } from "effect"

/** Any pure Effect Schema whose decoded type is T. */
export type DataSchema<T = unknown> = S.Codec<T, unknown, never, never>

/** Non-empty string with at least one non-whitespace character. */
export const NonBlankString = S.NonEmptyString.check(S.isPattern(/\S/))

export interface WorkItem<Data = unknown, Status extends string = string> {
  readonly id: string
  readonly type: string
  readonly status: Status
  readonly data: Data
}

export type RuleResult = string | readonly string[] | null | undefined | void

export interface WorkView {
  /** Read any item by id (deeply frozen snapshot). */
  get(id: string): WorkItem | undefined
  /** List all items in the project (deeply frozen snapshots). */
  all(): readonly WorkItem[]
  /** Read one item typed by its workflow (zero casts). */
  read<D, St extends string>(target: Workflow<D, St>, id: string): WorkItem<D, St> | undefined
  /** Read one item typed by its data schema (zero casts). */
  read<D>(target: DataSchema<D>, id: string): WorkItem<D> | undefined
  /** List all items belonging to a workflow, typed and deeply frozen. */
  list<D, St extends string>(target: Workflow<D, St>): readonly WorkItem<D, St>[]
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

export type ActorRule<Data = any, Status extends string = any> = (
  ctx: ReadContext<Data, Status>,
) => RuleResult

export type StateRule<Data = any, Status extends string = any> = (
  ctx: ReadContext<Data, Status>,
) => RuleResult

export type InputRule<Data = any, Status extends string = any, Input = any> = (
  ctx: ApplyContext<Data, Status, Input>,
) => RuleResult

export interface Transition<Data = any, Status extends string = string, Input = undefined> {
  readonly description?: string
  readonly from: readonly Status[]
  readonly to?: Status
  readonly by?: ActorRule<Data, Status>
  readonly input?: DataSchema<Input>
  readonly requires?: readonly StateRule<Data, Status>[]
  readonly validate?: readonly InputRule<Data, Status, Input>[]
  readonly apply?: (ctx: ApplyContext<Data, Status, Input>) => Data
}

export interface Workflow<
  Data = any,
  Status extends string = string,
  Transitions extends Record<string, Transition<Data, Status, any>> = Record<
    string,
    Transition<Data, Status, any>
  >,
> {
  readonly schema: DataSchema<Data>
  readonly statuses: readonly Status[]
  readonly initial: Status
  readonly transitions: Transitions
  /** Optional pure query returning IDs of unfinished items that block this item. */
  readonly dependencies?: (ctx: {
    readonly item: WorkItem<Data, Status>
    readonly work: WorkView
  }) => readonly string[]
}

type NormalizedInput<Input> = [unknown] extends [Input] ? undefined : Input

export interface TransitionSpec<Data, Status extends string, Input = undefined> {
  readonly description?: string
  readonly from: readonly Status[]
  readonly to?: Status
  readonly by?: ActorRule<Data, Status>
  readonly input?: DataSchema<Input>
  readonly requires?: readonly StateRule<Data, Status>[]
  readonly validate?: readonly InputRule<Data, Status, NormalizedInput<NoInfer<Input>>>[]
  readonly apply?: (ctx: ApplyContext<Data, Status, NormalizedInput<NoInfer<Input>>>) => Data
}

/**
 * Identity typing helper for plain Workflow objects.
 * Infers Data from `schema`, Status from `statuses`, and each transition's `input`
 * so inline rules and `apply` callbacks are strictly typed without extra declarations.
 */
export function defineWorkflow<
  Data,
  const Status extends string,
  Inputs extends Record<string, unknown> = {},
>(definition: {
  readonly schema: DataSchema<Data>
  readonly statuses: readonly Status[]
  readonly initial: NoInfer<Status>
  readonly transitions: {
    readonly [K in keyof Inputs]: TransitionSpec<NoInfer<Data>, NoInfer<Status>, Inputs[K]>
  }
  readonly dependencies?: (ctx: {
    readonly item: WorkItem<NoInfer<Data>, NoInfer<Status>>
    readonly work: WorkView
  }) => readonly string[]
}): Workflow<
  Data,
  Status,
  { readonly [K in keyof Inputs]: Transition<Data, Status, NormalizedInput<Inputs[K]>> }
> {
  return definition as Workflow<
    Data,
    Status,
    { readonly [K in keyof Inputs]: Transition<Data, Status, NormalizedInput<Inputs[K]>> }
  >
}

/** A project is a plain object keyed by work item type. */
export type Project = Readonly<Record<string, Workflow<any, any>>>

/** Convenience actor predicate matching "role" or "role:<name>". */
export function role(requiredRole: string): ActorRule {
  return ({ actor }) =>
    actor === requiredRole || actor.startsWith(`${requiredRole}:`)
      ? undefined
      : `Actor "${actor}" is not authorized; requires role "${requiredRole}".`
}

export interface AvailableTransition {
  readonly transition: string
  readonly allowed: boolean
  readonly from: readonly string[]
  readonly to: string
  readonly reasons: readonly string[]
}

export interface TransitionRequest {
  readonly itemId: string
  readonly transition: string
  readonly input?: unknown
}

export interface TransitionOutcome<Data = unknown, Status extends string = string> {
  readonly ok: boolean
  readonly itemId: string
  readonly itemType: string
  readonly transition: string
  readonly actor: string
  readonly fromStatus: Status | null
  readonly toStatus: Status | null
  readonly reasons: readonly string[]
  readonly item: WorkItem<Data, Status> | undefined
}

export interface LogEntry {
  readonly seq: number
  readonly itemId: string
  readonly itemType: string
  readonly transition: string
  readonly actor: string
  readonly fromStatus: string | null
  readonly toStatus: string | null
  readonly ok: boolean
  readonly reasons: readonly string[]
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
  /** Transitions that keep the item in the same status (e.g. reply, report, submitTake). */
  readonly sameStatusTransitions: readonly string[]
}

function normalizeReasons(result: RuleResult): readonly string[] {
  if (!result) return []
  if (typeof result === "string") return result.trim() ? [result] : []
  return result.filter((r) => r.trim().length > 0)
}

function isWorkflowTarget(target: unknown): target is Workflow {
  return (
    typeof target === "object" &&
    target !== null &&
    "schema" in target &&
    "statuses" in target &&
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

function decodeWithSchema<T>(schema: DataSchema<T>, raw: unknown, label: string): { ok: true; value: T } | { ok: false; error: string } {
  const result = S.decodeUnknownResult(schema)(raw)
  if (Result.isSuccess(result)) {
    return { ok: true, value: result.success }
  }
  return { ok: false, error: `${label}: ${String(result.failure)}` }
}

function validateProjectDefinition(project: Project): void {
  for (const [type, wf] of Object.entries(project)) {
    if (!wf.statuses.includes(wf.initial)) {
      throw new Error(`Workflow "${type}" initial status "${wf.initial}" is not in statuses [${wf.statuses.join(", ")}].`)
    }
    for (const [name, tr] of Object.entries(wf.transitions)) {
      for (const st of tr.from) {
        if (!wf.statuses.includes(st)) {
          throw new Error(`Workflow "${type}" transition "${name}" references unknown from status "${st}".`)
        }
      }
      if (tr.to !== undefined && !wf.statuses.includes(tr.to)) {
        throw new Error(`Workflow "${type}" transition "${name}" references unknown to status "${tr.to}".`)
      }
    }
  }
}

export interface ProjectRunner<P extends Project> {
  readonly workflows: P
  readonly log: readonly LogEntry[]
  create<K extends keyof P & string>(
    type: K,
    id: string,
    data: P[K] extends Workflow<infer D, any, any> ? D : never,
    status?: P[K] extends Workflow<any, infer St, any> ? St : string,
  ): WorkItem<
    P[K] extends Workflow<infer D, any, any> ? D : unknown,
    P[K] extends Workflow<any, infer St, any> ? St : string
  >
  view(): WorkView
  get(id: string): WorkItem | undefined
  read<D, St extends string>(target: Workflow<D, St>, id: string): WorkItem<D, St> | undefined
  read<D>(target: DataSchema<D>, id: string): WorkItem<D> | undefined
  list<D, St extends string>(target: Workflow<D, St>): readonly WorkItem<D, St>[]
  list<D>(target: DataSchema<D>): readonly WorkItem<D>[]
  all(): readonly WorkItem[]
  snapshot(): Readonly<Record<string, WorkItem>>
  available(id: string, actor: string): readonly AvailableTransition[]
  run(id: string, transitionName: string, actor: string, rawInput?: unknown): TransitionOutcome
  runBatch(requests: readonly TransitionRequest[], actor: string): readonly TransitionOutcome[]
  findDependencyCycles(): DependencyCycleReport
}

/** Create an isolated in-memory runner for a project definition. */
export function createProject<P extends Project>(project: P): ProjectRunner<P> {
  validateProjectDefinition(project)

  const items = new Map<string, WorkItem>()
  const log: LogEntry[] = []

  function matchesTarget(item: WorkItem, target: Workflow | DataSchema): boolean {
    const wf = project[item.type]
    if (!wf) return false
    if (isWorkflowTarget(target)) {
      return (wf === target || wf.schema === target.schema) && target.statuses.includes(item.status)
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
      read(target: Workflow | DataSchema, id: string): any {
        const found = items.get(id)
        if (!found || !matchesTarget(found, target)) return undefined
        return freezeClone(found)
      },
      list(target: Workflow | DataSchema): any {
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
    data: P[K] extends Workflow<infer D, any, any> ? D : never,
    status?: P[K] extends Workflow<any, infer St, any> ? St : string,
  ): any {
    const wf = project[type]
    if (!wf) throw new Error(`Unknown item type "${type}".`)
    if (items.has(id)) throw new Error(`Item "${id}" already exists.`)
    const initialStatus = status ?? wf.initial
    if (!wf.statuses.includes(initialStatus)) {
      throw new Error(`Invalid status "${initialStatus}" for type "${type}".`)
    }
    const decoded = decodeWithSchema(wf.schema, data, `Invalid initial data for ${type} "${id}"`)
    if (!decoded.ok) throw new Error(decoded.error)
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

    const results: AvailableTransition[] = []
    for (const [name, tr] of Object.entries(wf.transitions)) {
      const reasons: string[] = []
      if (!tr.from.includes(item.status)) {
        reasons.push(
          `Transition "${name}" requires status in [${tr.from.join(", ")}], but "${id}" is "${item.status}".`,
        )
      }
      if (tr.by) {
        reasons.push(...normalizeReasons(tr.by({ item, actor, work })))
      }
      if (tr.requires) {
        for (const rule of tr.requires) {
          reasons.push(...normalizeReasons(rule({ item, actor, work })))
        }
      }
      results.push({
        transition: name,
        allowed: reasons.length === 0,
        from: tr.from,
        to: tr.to ?? item.status,
        reasons,
      })
    }
    return results
  }

  function recordOutcome(outcome: TransitionOutcome): TransitionOutcome {
    log.push({
      seq: log.length + 1,
      itemId: outcome.itemId,
      itemType: outcome.itemType,
      transition: outcome.transition,
      actor: outcome.actor,
      fromStatus: outcome.fromStatus,
      toStatus: outcome.toStatus,
      ok: outcome.ok,
      reasons: outcome.reasons,
    })
    return outcome
  }

  function run(id: string, transitionName: string, actor: string, rawInput?: unknown): TransitionOutcome {
    const rawItem = items.get(id)
    if (!rawItem) {
      return recordOutcome({
        ok: false,
        itemId: id,
        itemType: "unknown",
        transition: transitionName,
        actor,
        fromStatus: null,
        toStatus: null,
        reasons: [`Item "${id}" does not exist.`],
        item: undefined,
      })
    }

    const wf = project[rawItem.type]
    if (!wf) {
      return recordOutcome({
        ok: false,
        itemId: id,
        itemType: rawItem.type,
        transition: transitionName,
        actor,
        fromStatus: rawItem.status,
        toStatus: rawItem.status,
        reasons: [`No workflow registered for item type "${rawItem.type}".`],
        item: freezeClone(rawItem),
      })
    }

    const tr = wf.transitions[transitionName]
    if (!tr) {
      const known = Object.keys(wf.transitions).join(", ")
      return recordOutcome({
        ok: false,
        itemId: id,
        itemType: rawItem.type,
        transition: transitionName,
        actor,
        fromStatus: rawItem.status,
        toStatus: rawItem.status,
        reasons: [
          `Unknown transition "${transitionName}" on type "${rawItem.type}" (defined: ${known || "none"}).`,
        ],
        item: freezeClone(rawItem),
      })
    }

    const work = makeWorkView()
    const item = freezeClone(rawItem)
    const reasons: string[] = []

    // Always recheck status, actor authorization, and state prerequisites on execution.
    if (!tr.from.includes(item.status)) {
      reasons.push(
        `Transition "${transitionName}" requires status in [${tr.from.join(", ")}], but "${id}" is "${item.status}".`,
      )
    }
    if (tr.by) {
      try {
        reasons.push(...normalizeReasons(tr.by({ item, actor, work })))
      } catch (err) {
        reasons.push(`Blocked error during actor check: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    if (tr.requires) {
      for (const rule of tr.requires) {
        try {
          reasons.push(...normalizeReasons(rule({ item, actor, work })))
        } catch (err) {
          reasons.push(`Blocked error during requirement check: ${err instanceof Error ? err.message : String(err)}`)
        }
      }
    }

    // Decode input via transition's schema (no manual decoding inside workflows).
    let decodedInput: unknown = undefined
    if (tr.input) {
      const parsed = decodeWithSchema(tr.input, rawInput, `Invalid input for "${transitionName}"`)
      if (!parsed.ok) {
        reasons.push(parsed.error)
      } else {
        decodedInput = freezeClone(parsed.value)
      }
    }

    // Run input-dependent invariants only when input decoded cleanly.
    if (reasons.length === 0 && tr.validate) {
      for (const rule of tr.validate) {
        try {
          reasons.push(...normalizeReasons(rule({ item, actor, work, input: decodedInput })))
        } catch (err) {
          reasons.push(`Blocked error during validation: ${err instanceof Error ? err.message : String(err)}`)
        }
      }
    }

    if (reasons.length > 0) {
      return recordOutcome({
        ok: false,
        itemId: id,
        itemType: rawItem.type,
        transition: transitionName,
        actor,
        fromStatus: rawItem.status,
        toStatus: rawItem.status,
        reasons,
        item: freezeClone(rawItem),
      })
    }

    let nextData: unknown = item.data
    if (tr.apply) {
      try {
        nextData = tr.apply({ item, actor, work, input: decodedInput })
      } catch (err) {
        return recordOutcome({
          ok: false,
          itemId: id,
          itemType: rawItem.type,
          transition: transitionName,
          actor,
          fromStatus: rawItem.status,
          toStatus: rawItem.status,
          reasons: [
            `Transition "${transitionName}" aborted without writing: ${err instanceof Error ? err.message : String(err)}`,
          ],
          item: freezeClone(rawItem),
        })
      }
    }

    const validatedNext = decodeWithSchema(
      wf.schema,
      nextData,
      `Transition "${transitionName}" produced invalid data for "${id}"`,
    )
    if (!validatedNext.ok) {
      return recordOutcome({
        ok: false,
        itemId: id,
        itemType: rawItem.type,
        transition: transitionName,
        actor,
        fromStatus: rawItem.status,
        toStatus: rawItem.status,
        reasons: [validatedNext.error],
        item: freezeClone(rawItem),
      })
    }

    const nextStatus = tr.to ?? rawItem.status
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
      transition: transitionName,
      actor,
      fromStatus: rawItem.status,
      toStatus: nextStatus,
      reasons: [],
      item: freezeClone(nextItem),
    })
  }

  function runBatch(
    requests: readonly TransitionRequest[],
    actor: string,
  ): readonly TransitionOutcome[] {
    return [...requests].map((req) => run(req.itemId, req.transition, actor, req.input))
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
    // BFS to check if id transitively depends on any cycle node.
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
 * Pure query: inspect a workflow's status transition graph to distinguish ordinary
 * reopen/revision loops (e.g. open -> closed -> open) from mandatory dependency cycles.
 */
export function analyzeStatusLoops(workflow: Workflow<any, any>): StatusLoopReport {
  const adj = new Map<string, Set<string>>()
  const sameStatusTransitions: string[] = []

  for (const st of workflow.statuses) adj.set(st, new Set())

  for (const [name, tr] of Object.entries(workflow.transitions)) {
    if (tr.to === undefined) {
      sameStatusTransitions.push(name)
      continue
    }
    for (const from of tr.from) {
      if (from === tr.to) {
        sameStatusTransitions.push(name)
      } else {
        adj.get(from)?.add(tr.to)
      }
    }
  }

  // Find elementary status cycles (DFS from each status as lowest-index start).
  const statuses = [...workflow.statuses]
  const indexOf = new Map(statuses.map((s, i) => [s, i]))
  const reopenLoops: string[][] = []

  for (let startIdx = 0; startIdx < statuses.length; startIdx++) {
    const start = statuses[startIdx]!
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

  return { reopenLoops, sameStatusTransitions }
}
