// Pure helpers for extending typed state-machine Workflow objects without mutating
// the base workflow or losing provenance / nominal workflow ownership.
import {
  type Action,
  type ActionDef,
  type ActionInput,
  type ActionsMap,
  attachWorkflowMeta,
  captureCallSite,
  getRuleMeta,
  getWorkflowMeta,
  type InputPredicate,
  isActionValue,
  isRoleValue,
  isStateValue,
  KIND,
  normalizePredicateList,
  OWNER,
  OWNER_TOKEN,
  type PredicateInput,
  type PredicateOrigin,
  type Role,
  type RoleDef,
  type RolesMap,
  type RowProvenance,
  type State,
  type StatePredicate,
  type TransitionRow,
  type TransitionRowSpec,
  validateWorkflowDefinition,
  type Workflow,
} from "./workflow.ts"

export interface RowUpdateSpec<
  Data,
  S extends State<any, any>,
  A extends Action<any, any, any>,
  R extends Role<any, any, any, any>,
> {
  readonly from: S
  readonly on: A
  readonly description?: string
  readonly to?: S
  readonly by?: R | StatePredicate<Data, S["id"]>
  readonly appendRequires?: PredicateInput<StatePredicate<Data, S["id"]>>
  readonly replaceRequires?: PredicateInput<StatePredicate<Data, S["id"]>>
  readonly appendValidate?: PredicateInput<InputPredicate<Data, S["id"], ActionInput<NoInfer<A>>>>
  readonly replaceValidate?: PredicateInput<InputPredicate<Data, S["id"], ActionInput<NoInfer<A>>>>
}

export type TransitionTableBuilder<
  Data,
  S extends State<any, any>,
  A extends Action<any, any, any>,
  R extends Role<any, any, any, any>,
> = <const RowActions extends readonly A[]>(
  rows: { readonly [K in keyof RowActions]: TransitionRowSpec<Data, S, RowActions[K], R> },
) => readonly TransitionRowSpec<Data, S, A, R>[]

type NonCollidingSpecs<Base, Added> = {
  readonly [K in keyof Added]: K extends keyof Base ? never : Added[K]
}

type SafeAddedActions<Specs extends Record<string, ActionDef<any>>, Owner extends string> =
  string extends keyof Specs ? {} : ActionsMap<Specs, Owner>

type SafeAddedRoles<
  Specs extends Record<string, RoleDef<any, any>>,
  Owner extends string,
  Data,
  Status extends string,
> = string extends keyof Specs ? {} : RolesMap<Specs, Owner, Data, Status>

/**
 * Return a new ordinary Workflow with optional added actions/roles, row updates matched
 * by typed (from, on), and added transition rows. Never mutates `base`.
 */
export function extendWorkflow<
  Data,
  Owner extends string,
  States extends Record<string, State<any, Owner>>,
  BaseRoles extends Record<string, Role<any, Owner, any, any>>,
  BaseActions extends Record<string, Action<any, any, Owner>>,
  const AddedRoleSpecs extends Record<string, RoleDef<Data, States[keyof States]["id"]>> = {},
  const AddedActionSpecs extends Record<string, ActionDef<any>> = {},
  const UpdateActions extends readonly BaseActions[keyof BaseActions][] = readonly [],
>(
  base: Workflow<Data, Owner, States, BaseRoles, BaseActions>,
  edits: {
    readonly description?: string
    readonly roles?: AddedRoleSpecs & NonCollidingSpecs<BaseRoles, AddedRoleSpecs>
    readonly actions?: AddedActionSpecs & NonCollidingSpecs<BaseActions, AddedActionSpecs>
    readonly update?: {
      readonly [K in keyof UpdateActions]: RowUpdateSpec<
        NoInfer<Data>,
        States[keyof States],
        UpdateActions[K],
        (BaseRoles & SafeAddedRoles<NoInfer<AddedRoleSpecs>, Owner, NoInfer<Data>, States[keyof States]["id"]>)[keyof (BaseRoles &
          SafeAddedRoles<NoInfer<AddedRoleSpecs>, Owner, NoInfer<Data>, States[keyof States]["id"]>)]
      >
    }
    readonly add?: (vocab: {
      readonly states: States
      readonly roles: BaseRoles & SafeAddedRoles<NoInfer<AddedRoleSpecs>, Owner, NoInfer<Data>, States[keyof States]["id"]>
      readonly actions: BaseActions & SafeAddedActions<NoInfer<AddedActionSpecs>, Owner>
      readonly transitions: TransitionTableBuilder<
        NoInfer<Data>,
        States[keyof States],
        (BaseActions & SafeAddedActions<NoInfer<AddedActionSpecs>, Owner>)[keyof (BaseActions &
          SafeAddedActions<NoInfer<AddedActionSpecs>, Owner>)],
        (BaseRoles & SafeAddedRoles<NoInfer<AddedRoleSpecs>, Owner, NoInfer<Data>, States[keyof States]["id"]>)[keyof (BaseRoles &
          SafeAddedRoles<NoInfer<AddedRoleSpecs>, Owner, NoInfer<Data>, States[keyof States]["id"]>)]
      >
    }) => readonly TransitionRowSpec<
      NoInfer<Data>,
      States[keyof States],
      (BaseActions & SafeAddedActions<NoInfer<AddedActionSpecs>, Owner>)[keyof (BaseActions &
        SafeAddedActions<NoInfer<AddedActionSpecs>, Owner>)],
      (BaseRoles & SafeAddedRoles<NoInfer<AddedRoleSpecs>, Owner, NoInfer<Data>, States[keyof States]["id"]>)[keyof (BaseRoles &
        SafeAddedRoles<NoInfer<AddedRoleSpecs>, Owner, NoInfer<Data>, States[keyof States]["id"]>)]
    >[]
  },
): Workflow<
  Data,
  Owner,
  States,
  BaseRoles & SafeAddedRoles<AddedRoleSpecs, Owner, Data, States[keyof States]["id"]>,
  BaseActions & SafeAddedActions<AddedActionSpecs, Owner>
> {
  validateWorkflowDefinition(base, base.id)
  const baseMeta = getWorkflowMeta(base)!
  const ownerToken = baseMeta.ownerToken
  const extendSite = captureCallSite()

  const rolesRecord: Record<string, Role<any, Owner, any, any>> = { ...base.roles }
  const roleOrigins: Record<string, PredicateOrigin> = { ...baseMeta.roleOrigins }

  if (edits.roles) {
    for (const [key, def] of Object.entries(edits.roles)) {
      if (Object.hasOwn(rolesRecord, key)) {
        throw new Error(`Role "${key}" already exists on workflow "${base.id}".`)
      }
      if (!def || typeof def.description !== "string" || def.description.trim().length === 0) {
        throw new Error(`Added role "${key}" on workflow "${base.id}" requires a non-blank description.`)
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
      roleOrigins[key] = def.matches
        ? {
            kind: "extend-role",
            site: extendSite,
            roleId: key,
            ...(getRuleMeta(def.matches) ? { ruleMeta: getRuleMeta(def.matches) } : {}),
          }
        : { kind: "role-prefix", roleId: key }
    }
  }
  Object.freeze(rolesRecord)

  const actionsRecord: Record<string, Action<any, any, Owner>> = { ...base.actions }
  if (edits.actions) {
    for (const [key, def] of Object.entries(edits.actions)) {
      if (Object.hasOwn(actionsRecord, key)) {
        throw new Error(`Action "${key}" already exists on workflow "${base.id}".`)
      }
      if (!def || typeof def.description !== "string" || def.description.trim().length === 0) {
        throw new Error(`Added action "${key}" on workflow "${base.id}" requires a non-blank description.`)
      }
      actionsRecord[key] = Object.freeze({
        [KIND]: "action" as const,
        [OWNER]: base.id,
        [OWNER_TOKEN]: ownerToken,
        id: key,
        description: def.description,
        ...(def.input ? { input: def.input } : {}),
      })
    }
  }
  Object.freeze(actionsRecord)

  const combinedRoles = rolesRecord as BaseRoles &
    SafeAddedRoles<AddedRoleSpecs, Owner, Data, States[keyof States]["id"]>
  const combinedActions = actionsRecord as BaseActions & SafeAddedActions<AddedActionSpecs, Owner>

  // Clone base rows & origins without mutating base.
  const nextRows: TransitionRow<any, any, any, any>[] = base.transitions.map((row) => ({
    ...row,
    requires: [...row.requires],
    validate: [...row.validate],
  }))
  const nextOrigins: RowProvenance[] = baseMeta.rowOrigins.map((o) => ({
    ...(o.by ? { by: o.by } : {}),
    requires: [...o.requires],
    validate: [...o.validate],
  }))

  if (edits.update) {
    for (let u = 0; u < edits.update.length; u++) {
      const upd = edits.update[u]!
      if (!isStateValue(upd.from) || upd.from[OWNER_TOKEN] !== ownerToken) {
        throw new Error(`extendWorkflow update[${u}] "from" must be a State owned by "${base.id}".`)
      }
      if (!isActionValue(upd.on) || upd.on[OWNER_TOKEN] !== ownerToken) {
        throw new Error(`extendWorkflow update[${u}] "on" must be an Action owned by "${base.id}".`)
      }
      if (upd.appendRequires !== undefined && upd.replaceRequires !== undefined) {
        throw new Error(`extendWorkflow update[${u}] cannot specify both appendRequires and replaceRequires.`)
      }
      if (upd.appendValidate !== undefined && upd.replaceValidate !== undefined) {
        throw new Error(`extendWorkflow update[${u}] cannot specify both appendValidate and replaceValidate.`)
      }

      const rowIndex = nextRows.findIndex(
        (r) => r.from.id === upd.from.id && r.on.id === upd.on.id,
      )
      if (rowIndex === -1) {
        throw new Error(
          `Cannot update unknown transition row (state="${upd.from.id}", action="${upd.on.id}") on workflow "${base.id}".`,
        )
      }

      const currentRow = nextRows[rowIndex]!
      const currentOrigin = nextOrigins[rowIndex]!

      let nextTo = currentRow.to
      if (upd.to !== undefined) {
        if (!isStateValue(upd.to) || upd.to[OWNER_TOKEN] !== ownerToken) {
          throw new Error(`extendWorkflow update[${u}] "to" must be a State owned by "${base.id}".`)
        }
        nextTo = upd.to
      }

      let nextBy = currentRow.by
      let nextByOrigin = currentOrigin.by
      if (upd.by !== undefined) {
        nextBy = upd.by
        if (isRoleValue(upd.by)) {
          nextByOrigin = roleOrigins[upd.by.id] ?? { kind: "role-prefix", roleId: upd.by.id }
        } else if (typeof upd.by === "function") {
          const ruleMeta = getRuleMeta(upd.by)
          nextByOrigin = {
            kind: "extend-update",
            site: extendSite,
            updateIndex: u,
            field: "by",
            predicateIndex: 0,
            single: true,
            ...(ruleMeta ? { ruleMeta } : {}),
          }
        }
      }

      let nextRequires = [...currentRow.requires]
      let nextReqOrigins = [...currentOrigin.requires]
      if (upd.replaceRequires !== undefined) {
        const norm = normalizePredicateList(upd.replaceRequires, `update[${u}].replaceRequires`)
        nextRequires = [...norm.items]
        nextReqOrigins = norm.items.map((fn, j) => {
          const ruleMeta = getRuleMeta(fn)
          return {
            kind: "extend-update" as const,
            site: extendSite,
            updateIndex: u,
            field: "replaceRequires" as const,
            predicateIndex: j,
            single: norm.single,
            ...(ruleMeta ? { ruleMeta } : {}),
          }
        })
      } else if (upd.appendRequires !== undefined) {
        const norm = normalizePredicateList(upd.appendRequires, `update[${u}].appendRequires`)
        nextRequires = [...nextRequires, ...norm.items]
        nextReqOrigins = [
          ...nextReqOrigins,
          ...norm.items.map((fn, j) => {
            const ruleMeta = getRuleMeta(fn)
            return {
              kind: "extend-update" as const,
              site: extendSite,
              updateIndex: u,
              field: "appendRequires" as const,
              predicateIndex: j,
              single: norm.single,
              ...(ruleMeta ? { ruleMeta } : {}),
            }
          }),
        ]
      }

      let nextValidate = [...currentRow.validate]
      let nextValOrigins = [...currentOrigin.validate]
      if (upd.replaceValidate !== undefined) {
        const norm = normalizePredicateList(upd.replaceValidate, `update[${u}].replaceValidate`)
        nextValidate = [...norm.items]
        nextValOrigins = norm.items.map((fn, j) => {
          const ruleMeta = getRuleMeta(fn)
          return {
            kind: "extend-update" as const,
            site: extendSite,
            updateIndex: u,
            field: "replaceValidate" as const,
            predicateIndex: j,
            single: norm.single,
            ...(ruleMeta ? { ruleMeta } : {}),
          }
        })
      } else if (upd.appendValidate !== undefined) {
        const norm = normalizePredicateList(upd.appendValidate, `update[${u}].appendValidate`)
        nextValidate = [...nextValidate, ...norm.items]
        nextValOrigins = [
          ...nextValOrigins,
          ...norm.items.map((fn, j) => {
            const ruleMeta = getRuleMeta(fn)
            return {
              kind: "extend-update" as const,
              site: extendSite,
              updateIndex: u,
              field: "appendValidate" as const,
              predicateIndex: j,
              single: norm.single,
              ...(ruleMeta ? { ruleMeta } : {}),
            }
          }),
        ]
      }

      nextRows[rowIndex] = {
        ...currentRow,
        ...(upd.description !== undefined ? { description: upd.description } : {}),
        to: nextTo,
        ...(nextBy !== undefined ? { by: nextBy } : {}),
        requires: nextRequires,
        validate: nextValidate,
      }
      nextOrigins[rowIndex] = {
        ...(nextByOrigin ? { by: nextByOrigin } : {}),
        requires: nextReqOrigins,
        validate: nextValOrigins,
      }
    }
  }

  if (edits.add) {
    const addedRaw = edits.add({
      states: base.states,
      roles: combinedRoles,
      actions: combinedActions,
      transitions: (rows) => rows as readonly TransitionRowSpec<any, any, any, any>[],
    })
    if (!Array.isArray(addedRaw)) {
      throw new TypeError(`extendWorkflow "add" must return an array of transition rows.`)
    }
    for (let a = 0; a < addedRaw.length; a++) {
      const raw = addedRaw[a]!
      const reqNorm = normalizePredicateList(raw.requires, `extendWorkflow add[${a}].requires`)
      const valNorm = normalizePredicateList(raw.validate, `extendWorkflow add[${a}].validate`)

      nextRows.push({
        ...(raw.description !== undefined ? { description: raw.description } : {}),
        from: raw.from,
        on: raw.on,
        to: raw.to,
        ...(raw.by !== undefined ? { by: raw.by } : {}),
        requires: reqNorm.items,
        validate: valNorm.items,
        ...(raw.apply !== undefined ? { apply: raw.apply } : {}),
      })

      let byOrigin: PredicateOrigin | undefined
      if (raw.by !== undefined) {
        if (isRoleValue(raw.by)) {
          byOrigin = roleOrigins[raw.by.id] ?? { kind: "role-prefix", roleId: raw.by.id }
        } else if (typeof raw.by === "function") {
          const ruleMeta = getRuleMeta(raw.by)
          byOrigin = {
            kind: "extend-add",
            site: extendSite,
            addIndex: a,
            field: "by",
            predicateIndex: 0,
            single: true,
            ...(ruleMeta ? { ruleMeta } : {}),
          }
        }
      }

      nextOrigins.push({
        ...(byOrigin ? { by: byOrigin } : {}),
        requires: reqNorm.items.map((fn, j) => {
          const ruleMeta = getRuleMeta(fn)
          return {
            kind: "extend-add" as const,
            site: extendSite,
            addIndex: a,
            field: "requires" as const,
            predicateIndex: j,
            single: reqNorm.single,
            ...(ruleMeta ? { ruleMeta } : {}),
          }
        }),
        validate: valNorm.items.map((fn, j) => {
          const ruleMeta = getRuleMeta(fn)
          return {
            kind: "extend-add" as const,
            site: extendSite,
            addIndex: a,
            field: "validate" as const,
            predicateIndex: j,
            single: valNorm.single,
            ...(ruleMeta ? { ruleMeta } : {}),
          }
        }),
      })
    }
  }

  const extended: Workflow<
    Data,
    Owner,
    States,
    BaseRoles & SafeAddedRoles<AddedRoleSpecs, Owner, Data, States[keyof States]["id"]>,
    BaseActions & SafeAddedActions<AddedActionSpecs, Owner>
  > = {
    ...base,
    ...(edits.description !== undefined ? { description: edits.description } : {}),
    roles: combinedRoles,
    actions: combinedActions,
    transitions: nextRows,
  }

  attachWorkflowMeta(extended, {
    ownerToken,
    modelSite: baseMeta.modelSite,
    workflowSite: baseMeta.workflowSite,
    roleOrigins,
    rowOrigins: nextOrigins,
  })

  validateWorkflowDefinition(extended, extended.id)
  return extended
}
