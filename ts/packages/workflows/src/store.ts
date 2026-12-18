// Durable public project store over Git-friendly YAML + Markdown records.
// Reads current state from disk on every operation, validates the existing
// record before any change, enforces schemas, state refinements, destination
// invariants, transition edges, authority, and requirements, persists each
// successful mutation immediately, and throws WorkflowRefusalError on refusal.
import { identity, normalizeMarkdown } from "@atelier/core"
import {
  type ConditionEvaluation,
  type ConditionEvidence,
  type ConditionKind,
  type ItemProblem,
  type RefusalMode,
  WorkflowRefusalError,
} from "./errors.ts"
import {
  buildValidItemInspection,
  evaluateStateInvariants,
  evaluateTransitionChecks,
  type InvalidItemInspection,
  type ItemInspection,
} from "./inspect.ts"
import {
  computeDependencyEvidence,
  type DataSchema,
  deepEqual,
  freezeClone,
  getOwn,
  getWorkflowMeta,
  type HistoryEntry,
  isPlainRecord,
  isStateValue,
  isWorkflowValue,
  OWNER,
  OWNER_TOKEN,
  prepareDataForState,
  type Role,
  type State,
  type StateBaseData,
  type StateIdOf,
  validateDataForState,
  validateDecodedValue,
  validateProjectDefinition,
  type Workflow,
  type WorkflowData,
  type WorkflowsMap,
  type WorkflowState,
  type WorkflowStatus,
  type WorkItem,
  type WorkView,
} from "./model.ts"
import {
  allocateWorkId,
  assertWorkDirSafe,
  BODY_FILE,
  buildRawSnapshot,
  createRecordOnDisk,
  DEFAULT_WORK_DIR,
  ITEM_FILE,
  listRawRecords,
  type LoadedRawRecord,
  loadRawRecord,
  parseRecordText,
  RECORD_SCHEMA,
  RECORD_SCHEMA_VERSION,
  resolveCompanionPath,
  resolveItemDirectory,
  resolveWorkLayout,
  roundTripYamlData,
  type StoredRecordEnvelope,
  validateActor,
  validateItemId,
  writeRecordOnDisk,
} from "./storage.ts"
import { join } from "node:path"

export interface OpenProjectOptions<W extends WorkflowsMap> {
  /** Root directory of the project or repository checkout. */
  readonly root: string
  /** Workflow definitions keyed by item type name. */
  readonly workflows: W
  /** Current actor identifier; defaults to Atelier's thread identity from env. */
  readonly actor?: string
  /** Opt-in record directory (default `.atelier/work`, relative to `root`). */
  readonly workDir?: string
  /** Environment variables used when resolving default actor identity. */
  readonly env?: Readonly<Record<string, string | undefined>>
  /** Clock returning ISO timestamps (replaceable in tests). */
  readonly now?: () => string
}

export interface CreateItemInput<Data, S extends State<any, any, any, any>> {
  /** Optional stable item ID; auto-allocated as `<type>-<4 base-36 chars>` when omitted. */
  readonly id?: string
  readonly data: Data
  /** Optional initial state (first-class State owned by this workflow); defaults to `workflow.initial`. */
  readonly status?: S
  /** Optional Markdown prose stored in `body.md`. */
  readonly body?: string
  /** Optional history note recorded on the creation entry. */
  readonly note?: string
  /** Optional per-call actor override. */
  readonly actor?: string
}

export interface WriteOptions {
  /** Optional Markdown prose replacement written to `body.md`; omitted leaves existing prose untouched. */
  readonly body?: string
  /** Optional history note recorded on this mutation entry. */
  readonly note?: string
  /** Optional per-call actor override. */
  readonly actor?: string
}

export type ProjectState<W extends WorkflowsMap> = WorkflowState<W[keyof W]>

/** Strongly-typed collection scoped to one workflow in a ProjectStore. */
export interface WorkflowCollection<
  Data,
  Owner extends string,
  States extends Record<string, State<any, Owner, any, Data>>,
  Roles extends Record<string, Role<any, Owner, any, any>>,
> {
  readonly type: string
  readonly workflow: Workflow<Data, Owner, States, Roles>
  readonly actor: string
  create(
    input: CreateItemInput<Data, States[keyof States]>,
  ): WorkItem<Data, States[keyof States]["id"]>
  read(id: string): WorkItem<Data, States[keyof States]["id"]> | undefined
  list(): readonly WorkItem<Data, States[keyof States]["id"]>[]
  update(
    id: string,
    patch: Partial<Data>,
    options?: WriteOptions,
  ): WorkItem<Data, States[keyof States]["id"]>
  transition<To extends States[keyof States]>(
    id: string,
    to: To,
    patch?: Partial<Data>,
    options?: WriteOptions,
  ): WorkItem<Data, States[keyof States]["id"]>
  inspect(id: string, actor?: string): ItemInspection<Data, States[keyof States]["id"]> | undefined
}

export interface ProjectStore<W extends WorkflowsMap> {
  readonly root: string
  readonly workDir: string
  readonly actor: string
  readonly workflows: W
  /** Return a store handle bound to a different current actor on the same directory. */
  as(actor: string): ProjectStore<W>
  /** Return a strongly-typed collection scoped to a registered workflow object. */
  for<
    Data,
    Owner extends string,
    States extends Record<string, State<any, Owner, any, Data>>,
    Roles extends Record<string, Role<any, Owner, any, any>>,
  >(
    workflow: Workflow<Data, Owner, States, Roles>,
  ): WorkflowCollection<Data, Owner, States, Roles>
  /** Return a strongly-typed collection scoped to a registered workflow type key. */
  collection<K extends keyof W & string>(
    type: K,
  ): W[K] extends Workflow<infer D, infer Owner, infer States, infer Roles>
    ? WorkflowCollection<D, Owner, States, Roles>
    : never
  /** Create a new durable item on disk. Rejects duplicate or invalid IDs and invalid data. */
  create<K extends keyof W & string>(
    type: K,
    input: CreateItemInput<WorkflowData<W[K]>, WorkflowState<W[K]>>,
  ): WorkItem<WorkflowData<W[K]>, WorkflowStatus<W[K]>>
  /** Read any valid item by ID. Throws WorkflowRefusalError if the record on disk is invalid. */
  get(id: string): WorkItem | undefined
  /** Read one valid item typed by its workflow. Throws WorkflowRefusalError if the record is invalid. */
  read<D, States extends Record<string, State<any, any, any, any>>>(
    target: Workflow<D, any, States, any>,
    id: string,
  ): WorkItem<D, States[keyof States]["id"]> | undefined
  /** Read one valid item typed by its data schema. */
  read<D>(target: DataSchema<D>, id: string): WorkItem<D> | undefined
  /** List all valid items (or all valid items for a workflow / schema), sorted by ID. */
  list(): readonly WorkItem[]
  list<D, States extends Record<string, State<any, any, any, any>>>(
    target: Workflow<D, any, States, any>,
  ): readonly WorkItem<D, States[keyof States]["id"]>[]
  list<D>(target: DataSchema<D>): readonly WorkItem<D>[]
  /** In-state data and/or prose update (no self-loops, no mutation policy table). */
  update(
    id: string,
    patch: Readonly<Record<string, unknown>>,
    options?: WriteOptions,
  ): WorkItem
  /** Transition an item to a first-class State owned by its workflow, with an optional patch. */
  transition<To extends ProjectState<W>>(
    id: string,
    to: To,
    patch?: Partial<StateBaseData<To>>,
    options?: WriteOptions,
  ): WorkItem<StateBaseData<To>, StateIdOf<To>>
  /** Inspect one item (valid or invalid) and its transition eligibility/evidence without writing. */
  inspect(id: string, actor?: string): ItemInspection | undefined
  /** Inspect all records currently on disk (both valid and invalid) without writing. */
  inspectAll(actor?: string): readonly ItemInspection[]
  /** List all invalid or malformed records on disk with preserved raw data and explanations. */
  problems(actor?: string): readonly InvalidItemInspection[]
  /** Return valid items, optionally refusing selected invalid records from the same disk snapshot. */
  view(options?: { refuseInvalid?: (record: InvalidItemInspection) => boolean }): WorkView
  /** Return the validated directory path `.atelier/work/<id>` for an item. */
  itemDir(id: string): string
  /** Return the validated path `.atelier/work/<id>/item.yaml` for an item. */
  itemPath(id: string): string
  /** Return the validated path `.atelier/work/<id>/body.md` for an item. */
  bodyPath(id: string): string
  /** Resolve a validated companion file path inside `.atelier/work/<id>/`. */
  resolveFile(id: string, relativePath: string): string
}

// ---------------------------------------------------------------------------
// Internal record evaluation & store implementation
// ---------------------------------------------------------------------------

interface SchemaEvaluatedRecord {
  readonly valid: boolean
  readonly item?: WorkItem
  readonly workflow?: Workflow<any, any, any, any>
  readonly problems: readonly ItemProblem[]
}

interface FullyEvaluatedRecord {
  readonly raw: LoadedRawRecord
  readonly valid: boolean
  readonly item?: WorkItem
  readonly workflow?: Workflow<any, any, any, any>
  readonly invariants: readonly ConditionEvaluation[]
  readonly problems: readonly ItemProblem[]
}

interface SchemaValidCandidate {
  readonly id: string
  readonly item: WorkItem
  readonly workflow: Workflow<any, any, any, any>
  readonly raw?: LoadedRawRecord
}

interface FixedPointEvaluation {
  readonly validItems: ReadonlyMap<string, WorkItem>
  readonly invariantsById: ReadonlyMap<string, readonly ConditionEvaluation[]>
  readonly failedById: ReadonlyMap<string, readonly ConditionEvaluation[]>
  readonly work: WorkView
}

interface LoadedSnapshot {
  readonly records: ReadonlyMap<string, FullyEvaluatedRecord>
  readonly validItems: ReadonlyMap<string, WorkItem>
  readonly schemaValid: readonly SchemaValidCandidate[]
  readonly work: WorkView
}

function makeCond(
  kind: ConditionKind,
  evidence: ConditionEvidence,
  extra?: Partial<Pick<ConditionEvaluation, "status" | "detail" | "error" | "schemaIssues">>,
): ConditionEvaluation {
  return { kind, index: 0, status: extra?.status ?? "fail", evidence, ...extra }
}

function toWorkItem(rec: StoredRecordEnvelope, data: unknown, body: string): WorkItem {
  return freezeClone({
    id: rec.id,
    type: rec.type,
    status: rec.status,
    data,
    body,
    createdAt: rec.created_at,
    updatedAt: rec.updated_at,
    createdBy: rec.created_by,
    updatedBy: rec.updated_by,
    history: rec.history,
  })
}

function changedTopLevelFields(
  prev: unknown,
  next: unknown,
  bodyChanged: boolean,
): readonly string[] {
  const fields: string[] = []
  if (isPlainRecord(prev) && isPlainRecord(next)) {
    const keys = new Set([...Object.keys(prev), ...Object.keys(next)])
    for (const k of keys) {
      if (!deepEqual(prev[k], next[k])) fields.push(k)
    }
  }
  if (bodyChanged) fields.push("body")
  fields.sort()
  return fields
}

/** Both the filesystem store and committed snapshots use the same schema and invariant passes. */
function evaluator(workflows: WorkflowsMap) {
  function matchesTarget(
    item: WorkItem,
    target: Workflow<any, any, any, any> | DataSchema,
  ): boolean {
    const wf = getOwn(workflows, item.type)
    if (!wf) return false
    if (isWorkflowValue(target)) {
      const wfMeta = getWorkflowMeta(wf)
      const targetMeta = getWorkflowMeta(target)
      return (
        (wf === target || (wfMeta !== undefined && wfMeta.ownerToken === targetMeta?.ownerToken)) &&
        Object.hasOwn(target.states, item.status)
      )
    }
    return wf.schema === target
  }

  function makeWorkViewFromMap(itemsMap: ReadonlyMap<string, WorkItem>): WorkView {
    const view: WorkView = {
      get(id: string): WorkItem | undefined {
        const found = itemsMap.get(id)
        return found ? freezeClone(found) : undefined
      },
      all(): readonly WorkItem[] {
        const sorted = [...itemsMap.values()].sort((a, b) => a.id.localeCompare(b.id))
        return freezeClone(sorted)
      },
      read(target: Workflow<any, any, any, any> | DataSchema, id: string): any {
        const found = itemsMap.get(id)
        if (!found || !matchesTarget(found, target)) return undefined
        return freezeClone(found)
      },
      list(target: Workflow<any, any, any, any> | DataSchema): any {
        const out: WorkItem[] = []
        for (const item of itemsMap.values()) {
          if (matchesTarget(item, target)) out.push(item)
        }
        out.sort((a, b) => a.id.localeCompare(b.id))
        return freezeClone(out)
      },
    }
    return Object.freeze(view)
  }

  /** Pass 1: validate YAML envelope, ID match, workflow, state, and schemas (no WorkView needed). */
  function evaluateSchemaLayer(raw: Pick<LoadedRawRecord, "id" | "parsed" | "body" | "relPath">): SchemaEvaluatedRecord {
    if (!raw.parsed.ok) {
      return { valid: false, problems: raw.parsed.problems }
    }
    const rec = raw.parsed.record
    if (rec.id !== raw.id) {
      return {
        valid: false,
        problems: [
          {
            kind: "id_mismatch",
            path: raw.relPath,
            message: `${raw.relPath}: record id "${rec.id}" does not match directory name "${raw.id}".`,
          },
        ],
      }
    }
    const wf = getOwn(workflows, rec.type)
    if (!wf) {
      return {
        valid: false,
        problems: [
          {
            kind: "unknown_workflow",
            path: raw.relPath,
            message: `${raw.relPath}: item "${rec.id}" references unknown workflow type "${rec.type}" (known workflows: ${Object.keys(workflows).join(", ")}). Manual correction is required before writes can resume.`,
          },
        ],
      }
    }
    const stateObj = getOwn(wf.states, rec.status)
    if (!stateObj) {
      const knownStates = Object.keys(wf.states)
      return {
        valid: false,
        workflow: wf,
        problems: [
          {
            kind: "unknown_state",
            path: raw.relPath,
            occupiedState: rec.status,
            knownStates,
            message: `${raw.relPath}: item "${rec.id}" occupies state "${rec.status}", which is not defined in workflow "${rec.type}" (known states: ${knownStates.join(", ")}). Manual correction is required before writes can resume.`,
          },
        ],
      }
    }
    const validated = validateDataForState(wf, stateObj, rec.data)
    if (!validated.ok) {
      const kind = validated.kind === "schema" ? "schema_invalid" : "state_schema_invalid"
      return {
        valid: false,
        workflow: wf,
        problems: [
          {
            kind,
            path: raw.relPath,
            issues: validated.issues,
            message:
              validated.kind === "schema"
                ? `${raw.relPath}: item "${rec.id}" data violates workflow "${rec.type}" schema: ${validated.issues.join("; ")}. Manual correction is required before writes can resume.`
                : `${raw.relPath}: item "${rec.id}" data violates state "${rec.status}" refined schema: ${validated.issues.join("; ")}. Manual correction is required before writes can resume.`,
          },
        ],
      }
    }
    return {
      valid: true,
      workflow: wf,
      item: toWorkItem(rec, validated.value, raw.body),
      problems: [],
    }
  }

  /**
   * Shared bounded, deterministic invariant evaluation over a set of
   * schema-valid candidates: iteratively prunes items whose state invariants
   * fail against the current surviving WorkView until a pass removes no more
   * items (monotone shrinking fixed point: at most N + 1 passes, never
   * re-adding excluded items so cyclic or non-monotonic predicates always
   * terminate). Used identically by fresh snapshot loads and candidate writes.
   */
  function evaluateSnapshotInvariants(
    initialCandidates: readonly SchemaValidCandidate[],
    actor: string,
  ): FixedPointEvaluation {
    let candidates = [...initialCandidates]
    let finalInvariants = new Map<string, readonly ConditionEvaluation[]>()
    const failedById = new Map<string, readonly ConditionEvaluation[]>()

    while (candidates.length > 0) {
      const currentValidMap = new Map<string, WorkItem>()
      for (const c of candidates) currentValidMap.set(c.item.id, c.item)
      const currentView = makeWorkViewFromMap(currentValidMap)

      const survivors: SchemaValidCandidate[] = []
      const passInvariants = new Map<string, readonly ConditionEvaluation[]>()
      let removedAny = false

      for (const c of candidates) {
        const stateObj = getOwn(c.workflow.states, c.item.status)!
        const invariants = evaluateStateInvariants(stateObj, c.item, actor, currentView)
        const failed = invariants.filter(
          (cond) => cond.status === "fail" || cond.status === "error",
        )
        if (failed.length > 0) {
          removedAny = true
          failedById.set(c.id, invariants)
        } else {
          survivors.push(c)
          passInvariants.set(c.id, invariants)
        }
      }

      if (!removedAny) {
        finalInvariants = passInvariants
        break
      }
      candidates = survivors
    }

    const validItems = new Map<string, WorkItem>()
    for (const c of candidates) {
      validItems.set(c.id, c.item)
    }

    return {
      validItems,
      invariantsById: finalInvariants,
      failedById,
      work: makeWorkViewFromMap(validItems),
    }
  }

  return { matchesTarget, evaluateSchemaLayer, evaluateSnapshotInvariants }
}

/**
 * Read item.yaml texts keyed by directory ID without opening a checkout. The
 * caller supplies trusted workflows, never code from the record source. Ignore
 * other item types. Broken or unidentifiable records make the view incomplete.
 * Bodies are empty, so use this only for workflows whose rules need no prose.
 */
export function readRecordView(
  workflows: WorkflowsMap,
  records: ReadonlyMap<string, string>,
  actor: string,
): { work: WorkView; incomplete: boolean } {
  const { evaluateSchemaLayer, evaluateSnapshotInvariants } = evaluator(workflows)
  const candidates: SchemaValidCandidate[] = []
  let incomplete = false
  for (const [id, text] of records) {
    const parsed = parseRecordText(text, ITEM_FILE, 0)
    const type = parsed.ok ? parsed.record.type : parsed.partial.type
    if (type?.trim() && !Object.hasOwn(workflows, type)) continue
    const entry = evaluateSchemaLayer({ id, parsed, body: "", relPath: ITEM_FILE })
    if (entry.valid && entry.workflow && entry.item) {
      candidates.push({ id, workflow: entry.workflow, item: entry.item })
    } else incomplete = true
  }
  const { work, failedById } = evaluateSnapshotInvariants(candidates, actor)
  return { work, incomplete: incomplete || failedById.size > 0 }
}

/** Open a durable project store over an opt-in `.atelier/work` layout. */
export function openProject<W extends WorkflowsMap>(
  options: OpenProjectOptions<W>,
): ProjectStore<W> {
  validateProjectDefinition({ workflows: options.workflows })
  const { rootDir, workDir, workIsRelative } = resolveWorkLayout(
    options.root,
    options.workDir ?? DEFAULT_WORK_DIR,
  )
  const defaultActor = validateActor(
    options.actor ?? identity(options.env ?? process.env),
  )
  const now = options.now ?? (() => new Date().toISOString())
  const workflows = options.workflows

  function ensureWorkDirSafe(): void {
    assertWorkDirSafe(rootDir, workDir, workIsRelative)
  }

  function findTypeForWorkflow(wf: Workflow<any, any, any, any>): string | undefined {
    const meta = getWorkflowMeta(wf)
    for (const [key, candidate] of Object.entries(workflows)) {
      if (candidate === wf) return key
      if (meta && getWorkflowMeta(candidate)?.ownerToken === meta.ownerToken) return key
    }
    return undefined
  }

  const { matchesTarget, evaluateSchemaLayer, evaluateSnapshotInvariants } = evaluator(workflows)

  function loadSchemaLayer(): {
    readonly rawList: readonly LoadedRawRecord[]
    readonly schemaInvalid: ReadonlyMap<string, FullyEvaluatedRecord>
    readonly schemaValid: readonly SchemaValidCandidate[]
  } {
    const rawList = listRawRecords(rootDir, workDir, workIsRelative)
    const pass1 = rawList.map((raw) => ({ raw, ...evaluateSchemaLayer(raw) }))

    const schemaInvalid = new Map<string, FullyEvaluatedRecord>()
    const schemaValid: SchemaValidCandidate[] = []

    for (const entry of pass1) {
      if (!entry.valid || !entry.item || !entry.workflow) {
        schemaInvalid.set(entry.raw.id, {
          raw: entry.raw,
          valid: false,
          workflow: entry.workflow,
          invariants: [],
          problems: entry.problems,
        })
      } else {
        schemaValid.push({
          id: entry.raw.id,
          raw: entry.raw,
          item: entry.item,
          workflow: entry.workflow,
        })
      }
    }

    return { rawList, schemaInvalid, schemaValid }
  }

  /**
   * Load and evaluate all records on disk in two bounded, deterministic phases:
   * Phase 1 validates YAML, envelope, workflow, state, and schemas.
   * Phase 2 runs `evaluateSnapshotInvariants` over all schema-valid records.
   * Every surviving item is guaranteed to satisfy its invariants against the
   * exact returned WorkView used by `view()`, `inspect()`, `update()`, and
   * `transition()`.
   */
  function loadSnapshot(actor: string): LoadedSnapshot {
    const { rawList, schemaInvalid, schemaValid } = loadSchemaLayer()
    const evaluated = evaluateSnapshotInvariants(schemaValid, actor)

    const records = new Map<string, FullyEvaluatedRecord>(schemaInvalid)
    for (const c of schemaValid) {
      const raw = c.raw!
      if (evaluated.validItems.has(c.id)) {
        records.set(c.id, {
          raw,
          valid: true,
          workflow: c.workflow,
          item: c.item,
          invariants: evaluated.invariantsById.get(c.id) ?? [],
          problems: [],
        })
      } else {
        const invariants = evaluated.failedById.get(c.id) ?? []
        const failedInvariants = invariants.filter(
          (cond) => cond.status === "fail" || cond.status === "error",
        )
        const problems: ItemProblem[] = failedInvariants.map((cond) => ({
          kind: "invariant_failed" as const,
          path: raw.relPath,
          condition: cond,
          message: `${raw.relPath}: item "${c.item.id}" violates state "${c.item.status}" invariant[${cond.index}]${cond.error ? ` (${cond.error})` : ""}. Manual correction is required before writes can resume.`,
        }))
        records.set(c.id, {
          raw,
          valid: false,
          workflow: c.workflow,
          invariants,
          problems,
        })
      }
    }

    const orderedRecords = new Map<string, FullyEvaluatedRecord>()
    for (const raw of rawList) {
      const rec = records.get(raw.id)
      if (rec) orderedRecords.set(raw.id, rec)
    }

    return {
      records: orderedRecords,
      validItems: evaluated.validItems,
      schemaValid,
      work: evaluated.work,
    }
  }

  /**
   * Validate a proposed target item against all schema-valid records on disk
   * (including any peers previously pruned by invariants) using the exact same
   * bounded fixed-point evaluation as `loadSnapshot(actor)`.
   */
  function evaluateCandidateInSnapshot(
    schemaValid: readonly SchemaValidCandidate[],
    candidate: WorkItem,
    workflow: Workflow<any, any, any, any>,
    actor: string,
  ): {
    readonly survived: boolean
    readonly invariants: readonly ConditionEvaluation[]
    readonly failed: readonly ConditionEvaluation[]
  } {
    const targetState = getOwn(workflow.states, candidate.status)!
    if (targetState.invariants.length === 0) {
      return { survived: true, invariants: [], failed: [] }
    }
    const nextMap = new Map<string, SchemaValidCandidate>()
    for (const entry of schemaValid) {
      nextMap.set(entry.id, entry)
    }
    nextMap.set(candidate.id, { id: candidate.id, item: candidate, workflow })
    const ordered = [...nextMap.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    const evaluated = evaluateSnapshotInvariants(ordered, actor)
    if (evaluated.validItems.has(candidate.id)) {
      return {
        survived: true,
        invariants: evaluated.invariantsById.get(candidate.id) ?? [],
        failed: [],
      }
    }
    const invariants = evaluated.failedById.get(candidate.id) ?? []
    const failed = invariants.filter((c) => c.status === "fail" || c.status === "error")
    return { survived: false, invariants, failed }
  }

  function makeInvalidInspection(entry: FullyEvaluatedRecord, actor: string): InvalidItemInspection {
    return {
      valid: false,
      id: entry.raw.id,
      path: entry.raw.relPath,
      bodyPath: entry.raw.relBodyPath,
      actor,
      raw: buildRawSnapshot(entry.raw),
      problems: entry.problems,
      transitions: [],
    }
  }

  function invalidConditionsFor(entry: FullyEvaluatedRecord, actor: string): readonly ConditionEvaluation[] {
    return entry.problems.map((p, index) => {
      if (p.condition) return p.condition
      const kind: ConditionKind =
        p.kind === "parse_error"
          ? "parse_error"
          : p.kind === "unknown_workflow"
            ? "unknown_workflow"
            : p.kind === "unknown_state"
              ? "unknown_state"
              : p.kind === "schema_invalid"
                ? "schema"
                : p.kind === "state_schema_invalid"
                  ? "state_schema"
                  : "invalid_current_item"
      return {
        kind,
        index,
        status: "fail" as const,
        evidence: {
          actor,
          itemId: entry.raw.id,
          ...(entry.raw.parsed.ok
            ? { itemStatus: entry.raw.parsed.record.status }
            : entry.raw.parsed.partial.status
              ? { itemStatus: entry.raw.parsed.partial.status }
              : {}),
        },
        ...(p.issues ? { schemaIssues: p.issues } : {}),
        detail: {
          message: p.message,
          ...(p.occupiedState ? { occupiedState: p.occupiedState } : {}),
          ...(p.knownStates ? { knownStates: p.knownStates } : {}),
        },
      }
    })
  }

  function refuseInvalidRecord(
    mode: RefusalMode,
    entry: FullyEvaluatedRecord,
    actor: string,
    toStatus: string | null = null,
  ): never {
    const conds = invalidConditionsFor(entry, actor)
    const rawSnap = buildRawSnapshot(entry.raw)
    throw new WorkflowRefusalError({
      mode,
      itemId: entry.raw.id,
      itemType: rawSnap.type ?? null,
      actor,
      fromStatus: rawSnap.status ?? null,
      toStatus,
      conditions: conds,
      failedConditions: conds,
      problems: entry.problems,
      raw: rawSnap,
    })
  }

  function assertValidIdOrRefuse(mode: RefusalMode, id: string, actor: string): string {
    const checked = validateItemId(id)
    if (!checked.ok) {
      const cond = makeCond("invalid_id", { actor, itemId: String(id) }, { detail: { message: checked.message } })
      throw new WorkflowRefusalError({
        mode,
        itemId: String(id),
        itemType: null,
        actor,
        fromStatus: null,
        toStatus: null,
        conditions: [cond],
        failedConditions: [cond],
      })
    }
    try {
      ensureWorkDirSafe()
      resolveItemDirectory(workDir, checked.id)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      const cond = makeCond("invalid_path", { actor, itemId: checked.id }, { detail: { message: msg } })
      throw new WorkflowRefusalError({
        mode,
        itemId: checked.id,
        itemType: null,
        actor,
        fromStatus: null,
        toStatus: null,
        conditions: [cond],
        failedConditions: [cond],
      })
    }
    return checked.id
  }

  function makeStoreForActor(currentActor: string): ProjectStore<W> {
    function resolveActor(override?: string): string {
      return override !== undefined ? validateActor(override) : currentActor
    }

    function createItem<K extends keyof W & string>(
      type: K,
      input: CreateItemInput<WorkflowData<W[K]>, WorkflowState<W[K]>>,
    ): WorkItem<WorkflowData<W[K]>, WorkflowStatus<W[K]>> {
      const actor = resolveActor(input.actor)
      const wf = getOwn(workflows, type)
      if (!wf) {
        const cond = makeCond(
          "unknown_workflow",
          { actor },
          { detail: { message: `Unknown workflow type "${type}".`, itemType: type } },
        )
        throw new WorkflowRefusalError({
          mode: "create",
          itemId: input.id ?? "<new>",
          itemType: type,
          actor,
          fromStatus: null,
          toStatus: null,
          conditions: [cond],
          failedConditions: [cond],
        })
      }

      if (input.id === undefined) {
        try {
          ensureWorkDirSafe()
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err)
          const cond = makeCond("invalid_path", { actor }, { detail: { message: msg } })
          throw new WorkflowRefusalError({
            mode: "create",
            itemId: "<new>",
            itemType: type,
            actor,
            fromStatus: null,
            toStatus: null,
            conditions: [cond],
            failedConditions: [cond],
          })
        }
      }

      const id =
        input.id !== undefined
          ? assertValidIdOrRefuse("create", input.id, actor)
          : allocateWorkId(workDir, type)

      // Check existing directory / item before validating further so duplicate IDs fail clearly.
      const existing = loadRawRecord(rootDir, workDir, id, workIsRelative)
      if (existing) {
        const cond = makeCond(
          "duplicate_item",
          { actor, itemId: id },
          { detail: { message: `Item "${id}" already exists at ${existing.relPath}.` } },
        )
        throw new WorkflowRefusalError({
          mode: "create",
          itemId: id,
          itemType: type,
          actor,
          fromStatus: null,
          toStatus: null,
          conditions: [cond],
          failedConditions: [cond],
          raw: buildRawSnapshot(existing),
        })
      }

      const wfMeta = getWorkflowMeta(wf)!
      const rawStatus: unknown = input.status
      let targetState: State<any, any, any, any>
      if (rawStatus === undefined) {
        targetState = wf.initial
      } else if (!isStateValue(rawStatus)) {
        const cond = makeCond(
          "invalid_target",
          { actor, itemId: id },
          {
            detail: {
              message: `Initial status must be a first-class State owned by "${type}" (got ${JSON.stringify(rawStatus)}).`,
            },
          },
        )
        throw new WorkflowRefusalError({
          mode: "create",
          itemId: id,
          itemType: type,
          actor,
          fromStatus: null,
          toStatus: String(rawStatus),
          conditions: [cond],
          failedConditions: [cond],
        })
      } else {
        const declaredState = getOwn(wf.states, rawStatus.id)
        if (rawStatus[OWNER_TOKEN] !== wfMeta.ownerToken || !declaredState) {
          const cond = makeCond(
            "foreign_state",
            { actor, itemId: id },
            {
              detail: {
                message: `State "${rawStatus.id}" belongs to workflow "${rawStatus[OWNER]}", not "${type}".`,
                targetState: rawStatus.id,
                targetOwner: rawStatus[OWNER],
                workflow: wf.id,
              },
            },
          )
          throw new WorkflowRefusalError({
            mode: "create",
            itemId: id,
            itemType: type,
            actor,
            fromStatus: null,
            toStatus: rawStatus.id,
            conditions: [cond],
            failedConditions: [cond],
          })
        }
        targetState = declaredState
      }

      if (input.body !== undefined && typeof input.body !== "string") {
        const cond = makeCond(
          "invalid_patch",
          { actor, itemId: id },
          { detail: { message: "Item body must be a string." } },
        )
        throw new WorkflowRefusalError({
          mode: "create",
          itemId: id,
          itemType: type,
          actor,
          fromStatus: null,
          toStatus: targetState.id,
          conditions: [cond],
          failedConditions: [cond],
        })
      }

      const validated = prepareDataForState(wf, targetState, input.data, roundTripYamlData)
      if (!validated.ok) {
        const cond = makeCond(
          validated.kind,
          { actor, itemId: id, itemStatus: targetState.id },
          { schemaIssues: validated.issues, detail: { targetState: targetState.id } },
        )
        throw new WorkflowRefusalError({
          mode: "create",
          itemId: id,
          itemType: type,
          actor,
          fromStatus: null,
          toStatus: targetState.id,
          conditions: [cond],
          failedConditions: [cond],
        })
      }

      const ts = now()
      const body = input.body !== undefined ? normalizeMarkdown(input.body) : ""
      const history: HistoryEntry[] = [
        {
          at: ts,
          by: actor,
          action: "create",
          to: targetState.id,
          ...(input.note !== undefined ? { note: input.note } : {}),
        },
      ]
      const envelope: StoredRecordEnvelope = {
        schema: RECORD_SCHEMA,
        schema_version: RECORD_SCHEMA_VERSION,
        id,
        type,
        status: targetState.id,
        created_at: ts,
        updated_at: ts,
        created_by: actor,
        updated_by: actor,
        data: validated.encoded,
        history,
      }
      const candidate = toWorkItem(envelope, validated.decoded, body)

      if (targetState.invariants.length > 0) {
        const { schemaValid } = loadSchemaLayer()
        const candidateEval = evaluateCandidateInSnapshot(schemaValid, candidate, wf, actor)
        if (!candidateEval.survived) {
          throw new WorkflowRefusalError({
            mode: "create",
            itemId: id,
            itemType: type,
            actor,
            fromStatus: null,
            toStatus: targetState.id,
            conditions: candidateEval.invariants,
            failedConditions: candidateEval.failed,
          })
        }
      }

      const created = createRecordOnDisk(workDir, id, envelope, body, rootDir, workIsRelative)
      if (created.duplicate) {
        const cond = makeCond(
          "duplicate_item",
          { actor, itemId: id },
          { detail: { message: `Item "${id}" already exists.` } },
        )
        throw new WorkflowRefusalError({
          mode: "create",
          itemId: id,
          itemType: type,
          actor,
          fromStatus: null,
          toStatus: targetState.id,
          conditions: [cond],
          failedConditions: [cond],
        })
      }

      return candidate as WorkItem<WorkflowData<W[K]>, WorkflowStatus<W[K]>>
    }

    function getItem(id: string): WorkItem | undefined {
      const checkedId = assertValidIdOrRefuse("read", id, currentActor)
      const snap = loadSnapshot(currentActor)
      const entry = snap.records.get(checkedId)
      if (!entry) return undefined
      if (!entry.valid || !entry.item) {
        refuseInvalidRecord("read", entry, currentActor)
      }
      return freezeClone(entry.item)
    }

    function readItem(
      target: Workflow<any, any, any, any> | DataSchema,
      id: string,
    ): any {
      const item = getItem(id)
      if (!item || !matchesTarget(item, target)) return undefined
      return item
    }

    function listItems(target?: Workflow<any, any, any, any> | DataSchema): any {
      const snap = loadSnapshot(currentActor)
      if (!target) return snap.work.all()
      return snap.work.list(target as any)
    }

    function performUpdate(
      id: string,
      patch: Readonly<Record<string, unknown>>,
      options: WriteOptions | undefined,
      expectedType?: string,
    ): WorkItem {
      const actor = resolveActor(options?.actor)
      const checkedId = assertValidIdOrRefuse("update", id, actor)
      const snap = loadSnapshot(actor)
      const entry = snap.records.get(checkedId)
      if (!entry) {
        const cond = makeCond(
          "missing_item",
          { actor, itemId: checkedId },
          { detail: { message: `Item "${checkedId}" does not exist.` } },
        )
        throw new WorkflowRefusalError({
          mode: "update",
          itemId: checkedId,
          itemType: expectedType ?? null,
          actor,
          fromStatus: null,
          toStatus: null,
          conditions: [cond],
          failedConditions: [cond],
        })
      }
      if (!entry.valid || !entry.item || !entry.workflow) {
        refuseInvalidRecord("update", entry, actor)
      }
      const current = entry.item
      const wf = entry.workflow
      if (expectedType !== undefined && current.type !== expectedType) {
        const cond = makeCond(
          "unknown_workflow",
          { actor, itemId: checkedId, itemStatus: current.status },
          {
            detail: {
              message: `Item "${checkedId}" has workflow type "${current.type}", not "${expectedType}".`,
            },
          },
        )
        throw new WorkflowRefusalError({
          mode: "update",
          itemId: checkedId,
          itemType: current.type,
          actor,
          fromStatus: current.status,
          toStatus: current.status,
          conditions: [cond],
          failedConditions: [cond],
          item: current,
        })
      }

      if (!isPlainRecord(patch)) {
        const cond = makeCond(
          "invalid_patch",
          { actor, itemId: checkedId, itemStatus: current.status },
          { detail: { message: "Update patch must be a plain object." } },
        )
        throw new WorkflowRefusalError({
          mode: "update",
          itemId: checkedId,
          itemType: current.type,
          actor,
          fromStatus: current.status,
          toStatus: current.status,
          conditions: [cond],
          failedConditions: [cond],
          item: current,
        })
      }

      if (options?.body !== undefined && typeof options.body !== "string") {
        const cond = makeCond(
          "invalid_patch",
          { actor, itemId: checkedId, itemStatus: current.status },
          { detail: { message: "Update body must be a string." } },
        )
        throw new WorkflowRefusalError({
          mode: "update",
          itemId: checkedId,
          itemType: current.type,
          actor,
          fromStatus: current.status,
          toStatus: current.status,
          conditions: [cond],
          failedConditions: [cond],
          item: current,
        })
      }

      const dependencies = computeDependencyEvidence(wf, current, snap.work)
      const currentState = getOwn(wf.states, current.status)!
      const patchShapeIssue = validateDecodedValue(patch, "patch")
      if (patchShapeIssue) {
        const cond = makeCond(
          "schema",
          { actor, itemId: checkedId, itemStatus: current.status },
          { schemaIssues: [patchShapeIssue], detail: { targetState: current.status } },
        )
        throw new WorkflowRefusalError({
          mode: "update",
          itemId: checkedId,
          itemType: current.type,
          actor,
          fromStatus: current.status,
          toStatus: current.status,
          conditions: [cond],
          failedConditions: [cond],
          ...(dependencies ? { dependencies } : {}),
          item: current,
        })
      }
      const mergedRaw = { ...(current.data as Record<string, unknown>), ...patch }
      const validated = prepareDataForState(wf, currentState, mergedRaw, roundTripYamlData)
      if (!validated.ok) {
        const cond = makeCond(
          validated.kind,
          { actor, itemId: checkedId, itemStatus: current.status },
          { schemaIssues: validated.issues, detail: { targetState: current.status } },
        )
        throw new WorkflowRefusalError({
          mode: "update",
          itemId: checkedId,
          itemType: current.type,
          actor,
          fromStatus: current.status,
          toStatus: current.status,
          conditions: [cond],
          failedConditions: [cond],
          ...(dependencies ? { dependencies } : {}),
          item: current,
        })
      }

      const ts = now()
      const nextBody =
        options?.body !== undefined ? normalizeMarkdown(options.body) : current.body
      const bodyChanged = options?.body !== undefined && nextBody !== current.body
      const changedFields = changedTopLevelFields(current.data, validated.decoded, bodyChanged)
      const nextHistory: HistoryEntry[] = [
        ...current.history,
        {
          at: ts,
          by: actor,
          action: "update",
          status: current.status,
          ...(changedFields.length > 0 ? { changedFields } : {}),
          ...(options?.note !== undefined ? { note: options.note } : {}),
        },
      ]
      const envelope: StoredRecordEnvelope = {
        schema: RECORD_SCHEMA,
        schema_version: RECORD_SCHEMA_VERSION,
        id: current.id,
        type: current.type,
        status: current.status,
        created_at: current.createdAt,
        updated_at: ts,
        created_by: current.createdBy,
        updated_by: actor,
        data: validated.encoded,
        history: nextHistory,
      }
      const candidate = toWorkItem(envelope, validated.decoded, nextBody)

      const candidateEval = evaluateCandidateInSnapshot(snap.schemaValid, candidate, wf, actor)
      if (!candidateEval.survived) {
        throw new WorkflowRefusalError({
          mode: "update",
          itemId: checkedId,
          itemType: current.type,
          actor,
          fromStatus: current.status,
          toStatus: current.status,
          conditions: candidateEval.invariants,
          failedConditions: candidateEval.failed,
          ...(dependencies ? { dependencies } : {}),
          item: current,
        })
      }

      writeRecordOnDisk(workDir, current.id, envelope, options?.body, rootDir, workIsRelative)
      return candidate
    }

    function performTransition(
      id: string,
      toRef: State<any, any, any, any>,
      patch: Readonly<Record<string, unknown>> | undefined,
      options: WriteOptions | undefined,
      expectedType?: string,
    ): WorkItem {
      const actor = resolveActor(options?.actor)
      const checkedId = assertValidIdOrRefuse("transition", id, actor)
      const targetLabel = isStateValue(toRef) ? toRef.id : String(toRef)

      const snap = loadSnapshot(actor)
      const entry = snap.records.get(checkedId)
      if (!entry) {
        const cond = makeCond(
          "missing_item",
          { actor, itemId: checkedId },
          { detail: { message: `Item "${checkedId}" does not exist.` } },
        )
        throw new WorkflowRefusalError({
          mode: "transition",
          itemId: checkedId,
          itemType: expectedType ?? null,
          actor,
          fromStatus: null,
          toStatus: targetLabel,
          conditions: [cond],
          failedConditions: [cond],
        })
      }
      if (!entry.valid || !entry.item || !entry.workflow) {
        refuseInvalidRecord("transition", entry, actor, targetLabel)
      }
      const current = entry.item
      const wf = entry.workflow
      if (expectedType !== undefined && current.type !== expectedType) {
        const cond = makeCond(
          "unknown_workflow",
          { actor, itemId: checkedId, itemStatus: current.status },
          {
            detail: {
              message: `Item "${checkedId}" has workflow type "${current.type}", not "${expectedType}".`,
            },
          },
        )
        throw new WorkflowRefusalError({
          mode: "transition",
          itemId: checkedId,
          itemType: current.type,
          actor,
          fromStatus: current.status,
          toStatus: targetLabel,
          conditions: [cond],
          failedConditions: [cond],
          item: current,
        })
      }

      const dependencies = computeDependencyEvidence(wf, current, snap.work)
      const wfMeta = getWorkflowMeta(wf)!

      if (!isStateValue(toRef)) {
        const cond = makeCond(
          "invalid_target",
          { actor, itemId: checkedId, itemStatus: current.status },
          {
            detail: {
              message: `Transition target must be a first-class State owned by "${wf.id}" (got ${JSON.stringify(toRef)}).`,
            },
          },
        )
        throw new WorkflowRefusalError({
          mode: "transition",
          itemId: checkedId,
          itemType: current.type,
          actor,
          fromStatus: current.status,
          toStatus: targetLabel,
          conditions: [cond],
          failedConditions: [cond],
          ...(dependencies ? { dependencies } : {}),
          item: current,
        })
      }

      const declaredTarget = getOwn(wf.states, toRef.id)
      if (toRef[OWNER_TOKEN] !== wfMeta.ownerToken || !declaredTarget) {
        const cond = makeCond(
          "foreign_state",
          { actor, itemId: checkedId, itemStatus: current.status },
          {
            detail: {
              message: `Target state "${toRef.id}" belongs to workflow "${toRef[OWNER]}", not "${wf.id}".`,
              targetState: toRef.id,
              targetOwner: toRef[OWNER],
              workflow: wf.id,
            },
          },
        )
        throw new WorkflowRefusalError({
          mode: "transition",
          itemId: checkedId,
          itemType: current.type,
          actor,
          fromStatus: current.status,
          toStatus: toRef.id,
          conditions: [cond],
          failedConditions: [cond],
          ...(dependencies ? { dependencies } : {}),
          item: current,
        })
      }

      if (toRef.id === current.status) {
        const cond = makeCond(
          "self_loop",
          { actor, itemId: checkedId, itemStatus: current.status },
          {
            detail: {
              message: `Cannot transition "${checkedId}" from "${current.status}" to "${toRef.id}": use update() for in-state edits.`,
              state: current.status,
            },
          },
        )
        throw new WorkflowRefusalError({
          mode: "transition",
          itemId: checkedId,
          itemType: current.type,
          actor,
          fromStatus: current.status,
          toStatus: toRef.id,
          conditions: [cond],
          failedConditions: [cond],
          ...(dependencies ? { dependencies } : {}),
          item: current,
        })
      }

      const rowIndex = wf.transitions.findIndex(
        (r) => r.from.id === current.status && r.to.id === toRef.id,
      )
      if (rowIndex === -1) {
        const allowedTargets = wf.transitions
          .filter((r) => r.from.id === current.status)
          .map((r) => r.to.id)
        const cond = makeCond(
          "no_matching_transition",
          { actor, itemId: checkedId, itemStatus: current.status },
          {
            detail: {
              message: `No transition from "${current.status}" to "${toRef.id}" in workflow "${wf.id}" (allowed targets: ${allowedTargets.length ? allowedTargets.join(", ") : "none"}).`,
              from: current.status,
              to: toRef.id,
              allowedTargets,
            },
          },
        )
        throw new WorkflowRefusalError({
          mode: "transition",
          itemId: checkedId,
          itemType: current.type,
          actor,
          fromStatus: current.status,
          toStatus: toRef.id,
          conditions: [cond],
          failedConditions: [cond],
          ...(dependencies ? { dependencies } : {}),
          item: current,
        })
      }

      const preConditions = evaluateTransitionChecks(wf, rowIndex, current, actor, snap.work)
      const failedPre = preConditions.filter((c) => c.status === "fail" || c.status === "error")
      if (failedPre.length > 0) {
        throw new WorkflowRefusalError({
          mode: "transition",
          itemId: checkedId,
          itemType: current.type,
          actor,
          fromStatus: current.status,
          toStatus: toRef.id,
          conditions: preConditions,
          failedConditions: failedPre,
          ...(dependencies ? { dependencies } : {}),
          item: current,
        })
      }

      if (patch !== undefined && !isPlainRecord(patch)) {
        const cond = makeCond(
          "invalid_patch",
          { actor, itemId: checkedId, itemStatus: current.status },
          { detail: { message: "Transition patch must be a plain object when provided." } },
        )
        const allConds = [...preConditions, cond]
        throw new WorkflowRefusalError({
          mode: "transition",
          itemId: checkedId,
          itemType: current.type,
          actor,
          fromStatus: current.status,
          toStatus: toRef.id,
          conditions: allConds,
          failedConditions: [cond],
          ...(dependencies ? { dependencies } : {}),
          item: current,
        })
      }

      if (options?.body !== undefined && typeof options.body !== "string") {
        const cond = makeCond(
          "invalid_patch",
          { actor, itemId: checkedId, itemStatus: current.status },
          { detail: { message: "Transition body must be a string." } },
        )
        const allConds = [...preConditions, cond]
        throw new WorkflowRefusalError({
          mode: "transition",
          itemId: checkedId,
          itemType: current.type,
          actor,
          fromStatus: current.status,
          toStatus: toRef.id,
          conditions: allConds,
          failedConditions: [cond],
          ...(dependencies ? { dependencies } : {}),
          item: current,
        })
      }

      if (patch !== undefined) {
        const patchShapeIssue = validateDecodedValue(patch, "patch")
        if (patchShapeIssue) {
          const cond = makeCond(
            "schema",
            { actor, itemId: checkedId, itemStatus: toRef.id },
            { schemaIssues: [patchShapeIssue], detail: { targetState: toRef.id } },
          )
          const allConds = [...preConditions, cond]
          throw new WorkflowRefusalError({
            mode: "transition",
            itemId: checkedId,
            itemType: current.type,
            actor,
            fromStatus: current.status,
            toStatus: toRef.id,
            conditions: allConds,
            failedConditions: [cond],
            ...(dependencies ? { dependencies } : {}),
            item: current,
          })
        }
      }
      const mergedRaw =
        patch !== undefined
          ? { ...(current.data as Record<string, unknown>), ...patch }
          : current.data
      const validated = prepareDataForState(wf, declaredTarget, mergedRaw, roundTripYamlData)
      if (!validated.ok) {
        const cond = makeCond(
          validated.kind,
          { actor, itemId: checkedId, itemStatus: toRef.id },
          { schemaIssues: validated.issues, detail: { targetState: toRef.id } },
        )
        const allConds = [...preConditions, cond]
        throw new WorkflowRefusalError({
          mode: "transition",
          itemId: checkedId,
          itemType: current.type,
          actor,
          fromStatus: current.status,
          toStatus: toRef.id,
          conditions: allConds,
          failedConditions: [cond],
          ...(dependencies ? { dependencies } : {}),
          item: current,
        })
      }

      const ts = now()
      const nextBody =
        options?.body !== undefined ? normalizeMarkdown(options.body) : current.body
      const bodyChanged = options?.body !== undefined && nextBody !== current.body
      const changedFields = changedTopLevelFields(current.data, validated.decoded, bodyChanged)
      const nextHistory: HistoryEntry[] = [
        ...current.history,
        {
          at: ts,
          by: actor,
          action: "transition",
          from: current.status,
          to: declaredTarget.id,
          ...(changedFields.length > 0 ? { changedFields } : {}),
          ...(options?.note !== undefined ? { note: options.note } : {}),
        },
      ]
      const envelope: StoredRecordEnvelope = {
        schema: RECORD_SCHEMA,
        schema_version: RECORD_SCHEMA_VERSION,
        id: current.id,
        type: current.type,
        status: declaredTarget.id,
        created_at: current.createdAt,
        updated_at: ts,
        created_by: current.createdBy,
        updated_by: actor,
        data: validated.encoded,
        history: nextHistory,
      }
      const candidate = toWorkItem(envelope, validated.decoded, nextBody)

      const candidateEval = evaluateCandidateInSnapshot(snap.schemaValid, candidate, wf, actor)
      const allConds = [...preConditions, ...candidateEval.invariants]
      if (!candidateEval.survived) {
        throw new WorkflowRefusalError({
          mode: "transition",
          itemId: checkedId,
          itemType: current.type,
          actor,
          fromStatus: current.status,
          toStatus: declaredTarget.id,
          conditions: allConds,
          failedConditions: candidateEval.failed,
          ...(dependencies ? { dependencies } : {}),
          item: current,
        })
      }

      writeRecordOnDisk(workDir, current.id, envelope, options?.body, rootDir, workIsRelative)
      return candidate
    }

    function inspectOne(id: string, actorOverride?: string): ItemInspection | undefined {
      const actor = resolveActor(actorOverride)
      const checkedId = assertValidIdOrRefuse("read", id, actor)
      const snap = loadSnapshot(actor)
      const entry = snap.records.get(checkedId)
      if (!entry) return undefined
      if (!entry.valid || !entry.item || !entry.workflow) {
        return makeInvalidInspection(entry, actor)
      }
      return buildValidItemInspection({
        path: entry.raw.relPath,
        bodyPath: entry.raw.relBodyPath,
        item: entry.item,
        workflow: entry.workflow,
        actor,
        work: snap.work,
        invariants: entry.invariants,
      })
    }

    function inspectAllItems(actorOverride?: string): readonly ItemInspection[] {
      const actor = resolveActor(actorOverride)
      const snap = loadSnapshot(actor)
      const out: ItemInspection[] = []
      for (const entry of snap.records.values()) {
        if (!entry.valid || !entry.item || !entry.workflow) {
          out.push(makeInvalidInspection(entry, actor))
        } else {
          out.push(
            buildValidItemInspection({
              path: entry.raw.relPath,
              bodyPath: entry.raw.relBodyPath,
              item: entry.item,
              workflow: entry.workflow,
              actor,
              work: snap.work,
              invariants: entry.invariants,
            }),
          )
        }
      }
      return out
    }

    function listProblems(actorOverride?: string): readonly InvalidItemInspection[] {
      return inspectAllItems(actorOverride).filter(
        (i): i is InvalidItemInspection => !i.valid,
      )
    }

    function makeCollection<
      Data,
      Owner extends string,
      States extends Record<string, State<any, Owner, any, Data>>,
      Roles extends Record<string, Role<any, Owner, any, any>>,
    >(
      type: string,
      workflow: Workflow<Data, Owner, States, Roles>,
    ): WorkflowCollection<Data, Owner, States, Roles> {
      return {
        type,
        workflow,
        actor: currentActor,
        create(input) {
          return createItem(type as keyof W & string, input as any) as any
        },
        read(id) {
          return readItem(workflow, id)
        },
        list() {
          return listItems(workflow)
        },
        update(id, patch, opts) {
          return performUpdate(id, patch as Readonly<Record<string, unknown>>, opts, type) as any
        },
        transition(id, to, patch, opts) {
          return performTransition(
            id,
            to,
            patch as Readonly<Record<string, unknown>> | undefined,
            opts,
            type,
          ) as any
        },
        inspect(id, actorOverride) {
          const res = inspectOne(id, actorOverride)
          if (!res) return undefined
          if (res.valid) {
            if (res.item.type !== type) return undefined
            return res as ItemInspection<Data, States[keyof States]["id"]>
          }
          if (res.raw.type !== undefined && res.raw.type !== type) return undefined
          return res
        },
      }
    }

    const store: ProjectStore<W> = {
      root: rootDir,
      workDir,
      actor: currentActor,
      workflows,
      as(nextActor: string) {
        return makeStoreForActor(validateActor(nextActor))
      },
      for(workflow) {
        const type = findTypeForWorkflow(workflow)
        if (!type) {
          throw new Error(
            `Workflow "${workflow.id}" is not registered in this project store.`,
          )
        }
        return makeCollection(type, workflow)
      },
      collection(type) {
        const wf = getOwn(workflows, type)
        if (!wf) {
          throw new Error(`Unknown workflow type "${type}".`)
        }
        return makeCollection(type, wf as any) as any
      },
      create: createItem,
      get: getItem,
      read: readItem,
      list: listItems,
      update(id, patch, opts) {
        return performUpdate(id, patch, opts)
      },
      transition(id, to, patch, opts) {
        return performTransition(
          id,
          to,
          patch as Readonly<Record<string, unknown>> | undefined,
          opts,
        ) as any
      },
      inspect: inspectOne,
      inspectAll: inspectAllItems,
      problems: listProblems,
      view(options) {
        const snapshot = loadSnapshot(currentActor)
        if (options?.refuseInvalid) {
          // A malformed source can also invalidate its dependents. Report
          // the parse or schema failure before the resulting broken links.
          let failedInvariant: FullyEvaluatedRecord | undefined
          for (const entry of snapshot.records.values()) {
            if (entry.valid || !options.refuseInvalid(makeInvalidInspection(entry, currentActor))) continue
            if (entry.problems.some(p => p.kind !== "invariant_failed")) {
              refuseInvalidRecord("read", entry, currentActor)
            }
            failedInvariant ??= entry
          }
          if (failedInvariant) refuseInvalidRecord("read", failedInvariant, currentActor)
        }
        return snapshot.work
      },
      itemDir(id) {
        ensureWorkDirSafe()
        return resolveItemDirectory(workDir, id)
      },
      itemPath(id) {
        ensureWorkDirSafe()
        return join(resolveItemDirectory(workDir, id), ITEM_FILE)
      },
      bodyPath(id) {
        ensureWorkDirSafe()
        return join(resolveItemDirectory(workDir, id), BODY_FILE)
      },
      resolveFile(id, relativePath) {
        ensureWorkDirSafe()
        return resolveCompanionPath(workDir, id, relativePath)
      },
    }
    return store
  }

  return makeStoreForActor(defaultActor)
}
