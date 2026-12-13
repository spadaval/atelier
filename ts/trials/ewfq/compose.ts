// Small pure helpers for extending ordinary Workflow objects without mutating them
// or hiding implicit recursive merging.
import type {
  DataSchema,
  InputRule,
  StateRule,
  Transition,
  Workflow,
} from "./workflow.ts"

export type TransitionInput<T> = T extends { readonly input: DataSchema<infer I> }
  ? I
  : T extends { readonly input?: DataSchema<infer I> | undefined }
    ? [undefined] extends [I]
      ? undefined
      : I
    : undefined

export type TransitionUpdater<Data, Status extends string, Input> = (
  current: Transition<Data, Status, Input>,
) => Transition<Data, Status, Input>

type NormalizedAddedInput<I> = [unknown] extends [I] ? undefined : I

export type AddedTransition<Data, Status extends string, Input = undefined> = Transition<
  Data,
  Status,
  NormalizedAddedInput<Input>
> &
  ([undefined] extends [NormalizedAddedInput<Input>]
    ? { readonly input?: DataSchema<Input> }
    : { readonly input: DataSchema<Input> })

/** Explicitly append state prerequisites while keeping existing ones intact. */
export function appendRequires<Data, Status extends string, Input = any>(
  first: StateRule<Data, Status>,
  ...rest: readonly StateRule<Data, Status>[]
): TransitionUpdater<Data, Status, Input> {
  const rules = [first, ...rest]
  for (const rule of rules) {
    if (typeof rule !== "function") {
      throw new TypeError("appendRequires expects rule functions.")
    }
  }
  return (transition) => ({
    ...transition,
    requires: [...(transition.requires ?? []), ...rules],
  })
}

/** Explicitly append input validations while keeping existing ones intact. */
export function appendValidate<Data, Status extends string, Input>(
  first: InputRule<Data, Status, Input>,
  ...rest: readonly InputRule<Data, Status, Input>[]
): TransitionUpdater<Data, Status, Input> {
  const rules = [first, ...rest]
  for (const rule of rules) {
    if (typeof rule !== "function") {
      throw new TypeError("appendValidate expects rule functions.")
    }
  }
  return (transition) => ({
    ...transition,
    validate: [...(transition.validate ?? []), ...rules],
  })
}

function validateTransitionStatuses<Data, Status extends string>(
  name: string,
  transition: Transition<Data, Status, any>,
  statuses: readonly Status[],
): void {
  for (const st of transition.from) {
    if (!statuses.includes(st)) {
      throw new Error(`Transition "${name}" references unknown from status "${st}".`)
    }
  }
  if (transition.to !== undefined && !statuses.includes(transition.to)) {
    throw new Error(`Transition "${name}" references unknown to status "${transition.to}".`)
  }
}

/**
 * Return a new ordinary Workflow with selected transitions updated and/or added.
 * Never mutates the base workflow and performs no implicit recursive merging.
 */
export function extendWorkflow<
  Data,
  Status extends string,
  Base extends Record<string, Transition<Data, Status, any>>,
  AddedInputs extends Record<string, unknown> = {},
>(
  base: Workflow<Data, Status, Base>,
  edits: {
    readonly update?: {
      readonly [K in keyof NoInfer<Base>]?: TransitionUpdater<
        NoInfer<Data>,
        NoInfer<Status>,
        TransitionInput<NoInfer<Base>[K]>
      >
    }
    readonly add?: {
      readonly [K in keyof AddedInputs]: K extends keyof NoInfer<Base>
        ? never
        : AddedTransition<NoInfer<Data>, NoInfer<Status>, AddedInputs[K]>
    }
  },
): Workflow<
  Data,
  Status,
  {
    readonly [K in keyof Base]: Transition<Data, Status, TransitionInput<Base[K]>>
  } & {
    readonly [K in Exclude<keyof AddedInputs, keyof Base>]: Transition<
      Data,
      Status,
      NormalizedAddedInput<AddedInputs[K]>
    >
  }
> {
  const transitions: Record<string, Transition<Data, Status, any>> = { ...base.transitions }

  if (edits.update) {
    for (const [name, edit] of Object.entries(edits.update)) {
      if (edit === undefined) continue
      if (typeof edit !== "function") {
        throw new TypeError(`Update for transition "${name}" must be a function.`)
      }
      if (!Object.hasOwn(base.transitions, name)) {
        throw new Error(`Cannot update unknown transition "${name}".`)
      }
      const next: unknown = edit(base.transitions[name] as Transition<Data, Status, any>)
      if (!next || typeof next !== "object" || !Array.isArray((next as Transition<Data, Status, any>).from)) {
        throw new TypeError(`Update for transition "${name}" must return a transition object.`)
      }
      const updated = next as Transition<Data, Status, any>
      validateTransitionStatuses(name, updated, base.statuses)
      transitions[name] = updated
    }
  }

  if (edits.add) {
    for (const [name, transition] of Object.entries(edits.add)) {
      const candidate: unknown = transition
      if (candidate === undefined) continue
      if (
        !candidate ||
        typeof candidate !== "object" ||
        !Array.isArray((candidate as Transition<Data, Status, any>).from)
      ) {
        throw new TypeError(`Added transition "${name}" must be a transition object.`)
      }
      if (Object.hasOwn(base.transitions, name)) {
        throw new Error(`Transition "${name}" already exists; use update to change it.`)
      }
      const added = candidate as Transition<Data, Status, any>
      validateTransitionStatuses(name, added, base.statuses)
      transitions[name] = added
    }
  }

  return {
    ...base,
    transitions: transitions as {
      readonly [K in keyof Base]: Transition<Data, Status, TransitionInput<Base[K]>>
    } & {
      readonly [K in Exclude<keyof AddedInputs, keyof Base>]: Transition<
        Data,
        Status,
        NormalizedAddedInput<AddedInputs[K]>
      >
    },
  }
}
