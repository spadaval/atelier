// Pure helpers for extending typed state-machine Workflow objects without mutating
// the base workflow or breaking nominal ownership (so operations built against base
// states continue working automatically on the extended workflow).
import {
  attachWorkflowMeta,
  getWorkflowMeta,
  isRoleValue,
  isStateValue,
  KIND,
  normalizePredicateList,
  OWNER,
  OWNER_TOKEN,
  type PredicateInput,
  type Role,
  type RoleDef,
  type RolesMap,
  type State,
  type StatePredicate,
  type TransitionRow,
  type TransitionRowSpec,
  type UpdateRow,
  type UpdateRowSpec,
  validateWorkflowDefinition,
  type Workflow,
  type WritePredicate,
} from "./workflow.ts"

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
  readonly appendCheck?: PredicateInput<WritePredicate<Data, S["id"], Data, S["id"]>>
  readonly replaceCheck?: PredicateInput<WritePredicate<Data, S["id"], Data, S["id"]>>
}

export interface StateInvariantUpdateSpec<Data = any, S extends State<any, any, any, any> = State<any, any, any, any>> {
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
 * Return a new ordinary Workflow with optional added roles, state invariant edits,
 * transition updates matched by typed (from, to), added updates, and added transitions.
 * Never mutates `base` and preserves `ownerToken` so existing operations keep working.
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
    readonly update?: readonly TransitionUpdateSpec<
      NoInfer<Data>,
      States[keyof States],
      (BaseRoles &
        SafeAddedRoles<NoInfer<AddedRoleSpecs>, Owner, NoInfer<Data>, States[keyof States]["id"]>)[keyof (BaseRoles &
        SafeAddedRoles<NoInfer<AddedRoleSpecs>, Owner, NoInfer<Data>, States[keyof States]["id"]>)]
    >[]
    readonly addUpdates?: (vocab: {
      readonly states: States
      readonly roles: BaseRoles &
        SafeAddedRoles<NoInfer<AddedRoleSpecs>, Owner, NoInfer<Data>, States[keyof States]["id"]>
    }) => readonly UpdateRowSpec<
      NoInfer<Data>,
      States[keyof States],
      (BaseRoles &
        SafeAddedRoles<NoInfer<AddedRoleSpecs>, Owner, NoInfer<Data>, States[keyof States]["id"]>)[keyof (BaseRoles &
        SafeAddedRoles<NoInfer<AddedRoleSpecs>, Owner, NoInfer<Data>, States[keyof States]["id"]>)]
    >[]
    readonly add?: (vocab: {
      readonly states: States
      readonly roles: BaseRoles &
        SafeAddedRoles<NoInfer<AddedRoleSpecs>, Owner, NoInfer<Data>, States[keyof States]["id"]>
    }) => readonly TransitionRowSpec<
      NoInfer<Data>,
      States[keyof States],
      (BaseRoles &
        SafeAddedRoles<NoInfer<AddedRoleSpecs>, Owner, NoInfer<Data>, States[keyof States]["id"]>)[keyof (BaseRoles &
        SafeAddedRoles<NoInfer<AddedRoleSpecs>, Owner, NoInfer<Data>, States[keyof States]["id"]>)]
    >[]
  },
): Workflow<
  Data,
  Owner,
  States,
  BaseRoles & SafeAddedRoles<AddedRoleSpecs, Owner, Data, States[keyof States]["id"]>
> {
  validateWorkflowDefinition(base, base.id)
  const baseMeta = getWorkflowMeta(base)!
  const ownerToken = baseMeta.ownerToken

  const statesRecord: Record<string, State<any, Owner, any, Data>> = { ...base.states }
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
      const current = statesRecord[edit.state.id]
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
      statesRecord[edit.state.id] = Object.freeze({
        ...current,
        invariants: Object.freeze(nextInvariants),
      })
    }
  }
  Object.freeze(statesRecord)
  const nextStates = statesRecord as States

  const rolesRecord: Record<string, Role<any, Owner, any, any>> = { ...base.roles }
  if (edits.roles) {
    for (const [key, def] of Object.entries(edits.roles)) {
      if (Object.hasOwn(rolesRecord, key)) {
        throw new Error(`Role "${key}" already exists on workflow "${base.id}".`)
      }
      if (!def || typeof def.description !== "string" || def.description.trim().length === 0) {
        throw new Error(
          `Added role "${key}" on workflow "${base.id}" requires a non-blank description.`,
        )
      }
      if (def.matches !== undefined && typeof def.matches !== "function") {
        throw new TypeError(`Added role "${key}" matches must be a predicate function.`)
      }
      rolesRecord[key] = Object.freeze({
        [KIND]: "role" as const,
        [OWNER]: base.id,
        [OWNER_TOKEN]: ownerToken,
        id: key,
        description: def.description,
        ...(def.matches ? { matches: def.matches } : {}),
      })
    }
  }
  Object.freeze(rolesRecord)
  const combinedRoles = rolesRecord as BaseRoles &
    SafeAddedRoles<AddedRoleSpecs, Owner, Data, States[keyof States]["id"]>

  const rebindState = (st: State<any, any, any, any>): State<any, any, any, any> =>
    nextStates[st.id] ?? st

  const nextUpdates: UpdateRow<any, any>[] = base.updates.map((row) => ({
    ...row,
    state: rebindState(row.state),
    requires: [...row.requires],
    check: [...row.check],
  }))

  if (edits.addUpdates) {
    const added = edits.addUpdates({ states: nextStates, roles: combinedRoles })
    if (!Array.isArray(added)) {
      throw new TypeError(`extendWorkflow "addUpdates" must return an array.`)
    }
    for (let i = 0; i < added.length; i++) {
      const raw = added[i]!
      if (!isStateValue(raw.state) || raw.state[OWNER_TOKEN] !== ownerToken) {
        throw new Error(`extendWorkflow addUpdates[${i}] "state" must be a State owned by "${base.id}".`)
      }
      nextUpdates.push({
        ...(raw.description !== undefined ? { description: raw.description } : {}),
        state: rebindState(raw.state),
        by: raw.by,
        requires: normalizePredicateList(raw.requires, `extendWorkflow addUpdates[${i}].requires`),
        check: normalizePredicateList(raw.check, `extendWorkflow addUpdates[${i}].check`),
      })
    }
  }

  const nextTransitions: TransitionRow<any, any>[] = base.transitions.map((row) => ({
    ...row,
    from: rebindState(row.from),
    to: rebindState(row.to),
    requires: [...row.requires],
    check: [...row.check],
  }))

  if (edits.update) {
    for (let u = 0; u < edits.update.length; u++) {
      const upd = edits.update[u]!
      if (!isStateValue(upd.from) || upd.from[OWNER_TOKEN] !== ownerToken) {
        throw new Error(`extendWorkflow update[${u}] "from" must be a State owned by "${base.id}".`)
      }
      if (!isStateValue(upd.to) || upd.to[OWNER_TOKEN] !== ownerToken) {
        throw new Error(`extendWorkflow update[${u}] "to" must be a State owned by "${base.id}".`)
      }
      if (upd.appendRequires !== undefined && upd.replaceRequires !== undefined) {
        throw new Error(
          `extendWorkflow update[${u}] cannot specify both appendRequires and replaceRequires.`,
        )
      }
      if (upd.appendCheck !== undefined && upd.replaceCheck !== undefined) {
        throw new Error(
          `extendWorkflow update[${u}] cannot specify both appendCheck and replaceCheck.`,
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
          throw new Error(`extendWorkflow update[${u}] "by" role belongs to a foreign workflow.`)
        }
        nextBy = upd.by
      }

      let nextRequires = [...current.requires]
      if (upd.replaceRequires !== undefined) {
        nextRequires = [
          ...normalizePredicateList(upd.replaceRequires, `update[${u}].replaceRequires`),
        ]
      } else if (upd.appendRequires !== undefined) {
        nextRequires = [
          ...nextRequires,
          ...normalizePredicateList(upd.appendRequires, `update[${u}].appendRequires`),
        ]
      }

      let nextCheck = [...current.check]
      if (upd.replaceCheck !== undefined) {
        nextCheck = [...normalizePredicateList(upd.replaceCheck, `update[${u}].replaceCheck`)]
      } else if (upd.appendCheck !== undefined) {
        nextCheck = [
          ...nextCheck,
          ...normalizePredicateList(upd.appendCheck, `update[${u}].appendCheck`),
        ]
      }

      nextTransitions[rowIndex] = {
        ...current,
        ...(upd.description !== undefined ? { description: upd.description } : {}),
        ...(nextBy !== undefined ? { by: nextBy } : {}),
        requires: nextRequires,
        check: nextCheck,
      }
    }
  }

  if (edits.add) {
    const added = edits.add({ states: nextStates, roles: combinedRoles })
    if (!Array.isArray(added)) {
      throw new TypeError(`extendWorkflow "add" must return an array of transition rows.`)
    }
    for (let a = 0; a < added.length; a++) {
      const raw = added[a]!
      if (!isStateValue(raw.from) || raw.from[OWNER_TOKEN] !== ownerToken) {
        throw new Error(`extendWorkflow add[${a}] "from" must be a State owned by "${base.id}".`)
      }
      if (!isStateValue(raw.to) || raw.to[OWNER_TOKEN] !== ownerToken) {
        throw new Error(`extendWorkflow add[${a}] "to" must be a State owned by "${base.id}".`)
      }
      nextTransitions.push({
        ...(raw.description !== undefined ? { description: raw.description } : {}),
        from: rebindState(raw.from),
        to: rebindState(raw.to),
        ...(raw.by !== undefined ? { by: raw.by } : {}),
        requires: normalizePredicateList(raw.requires, `extendWorkflow add[${a}].requires`),
        check: normalizePredicateList(raw.check, `extendWorkflow add[${a}].check`),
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
    updates: nextUpdates,
    transitions: nextTransitions,
  }

  attachWorkflowMeta(extended, { ownerToken })
  validateWorkflowDefinition(extended, extended.id)
  return extended
}
