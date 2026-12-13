// Programmable workflow engine: completely generic over WorkflowDefinition.
// Knows zero engineering stages, zero actor roles, and zero review rules;
// every stage, authority check, guard, guidance line, and YAML mutation comes
// from the project's workflow definition (or the public `@atelier/engineering`
// preset written on top of `@atelier/workflow`).
import type {
  ActionContext,
  ActionDefinition,
  ActionDiscoverContext,
  Blocker,
  ProjectDefinition,
  WorkItem,
  WorkQuery,
  WorkflowDefinition,
} from "../public/workflow.ts"
import type { ActionOffer, EngineContext, ExecutionResult, WorkflowEngine } from "./types.ts"

export class WorkflowRoutingError extends Error {
  readonly errorKind = "routing-error" as const
  constructor(
    readonly itemKind: string,
    readonly registeredKinds: readonly string[],
    message: string,
  ) {
    super(message)
    this.name = "WorkflowRoutingError"
  }
}

function workflowMatchesKind(wf: WorkflowDefinition, kind: string): boolean {
  return wf.kind === kind || Boolean(wf.kinds?.includes(kind))
}

function selectWorkflow(def: WorkflowDefinition | ProjectDefinition, kind: string): WorkflowDefinition {
  if (def.__design === "programmable") {
    if (def.kinds && !workflowMatchesKind(def, kind)) {
      const registered = [def.kind, ...def.kinds]
      throw new WorkflowRoutingError(
        kind,
        registered,
        `routing error: workflow ${def.name} handles kinds [${registered.join(", ")}], not ${JSON.stringify(kind)}.`,
      )
    }
    return def
  }
  const match = def.workflows.find((w) => workflowMatchesKind(w, kind))
  if (!match) {
    const registered = def.workflows.flatMap((w) => (w.kinds ? [w.kind, ...w.kinds] : [w.kind]))
    throw new WorkflowRoutingError(
      kind,
      registered,
      `routing error: project defines no workflow for item kind ${JSON.stringify(kind)} (registered kinds: ${registered.join(", ") || "none"}).`,
    )
  }
  return match
}

function allowedFrom(action: ActionDefinition): readonly string[] {
  return typeof action.from === "string" ? [action.from] : action.from
}

function discoverAction(
  name: string,
  action: ActionDefinition,
  ctx: ActionDiscoverContext,
): ActionOffer {
  const reasons: string[] = []
  const from = allowedFrom(action)
  if (!from.includes(ctx.item.stage)) {
    reasons.push(`stage is ${ctx.item.stage}; ${name} requires stage ${from.join(" or ")}.`)
  }
  if (action.by) {
    for (const msg of action.by(ctx)) reasons.push(msg)
  }
  const inputRules: { readonly id: string; readonly description: string }[] = []
  for (const guard of action.requires ?? []) {
    if (guard.scope === "discover") {
      const dummy: ActionContext = { ...ctx, input: {} }
      for (const msg of guard.check(dummy)) {
        reasons.push(`${guard.id}: ${msg}`)
      }
    } else {
      inputRules.push({ id: guard.id, description: guard.description })
    }
  }
  const guidance = action.guidance ? action.guidance(ctx) : []
  const targetStages = typeof action.to === "string" ? [action.to] : undefined
  return {
    action: name,
    description: action.description,
    allowed: reasons.length === 0,
    ...(targetStages ? { targetStages } : {}),
    reasons,
    guidance,
    inputRules,
  }
}

export function createProgrammableEngine(
  def: WorkflowDefinition | ProjectDefinition,
  itemKind: string,
): WorkflowEngine {
  const wf = selectWorkflow(def, itemKind)

  const blockers = (item: WorkItem, work: WorkQuery): readonly Blocker[] =>
    wf.blockers ? wf.blockers(item, work) : []

  return {
    design: "programmable",
    name: wf.name,
    metadata: {
      kind: wf.kind,
      initialStage: wf.initialStage,
      terminalStages: wf.terminalStages,
      actions: Object.keys(wf.actions),
      ...(wf.metadata ?? {}),
    },
    blockers,
    discover(ctx: EngineContext): readonly ActionOffer[] {
      const discoverCtx: ActionDiscoverContext = {
        item: ctx.item,
        actor: ctx.actor,
        change: ctx.change,
        work: ctx.work,
        latestReview: ctx.reviews.at(-1),
        reviews: ctx.reviews,
      }
      return Object.entries(wf.actions).map(([name, action]) => discoverAction(name, action, discoverCtx))
    },
    execute(ctx: EngineContext, actionName: string, input: Record<string, unknown>): ExecutionResult {
      const action = wf.actions[actionName]
      if (!action) {
        const names = Object.keys(wf.actions)
        if (def.__design === "programmable-project") {
          const owners = def.workflows.filter((other) => other !== wf && actionName in other.actions)
          if (owners.length > 0) {
            const ownerKinds = owners.map((o) => o.kind).join(", ")
            return {
              ok: false,
              errorKind: "routing-error",
              reasons: [
                `routing error: action ${JSON.stringify(actionName)} belongs to workflow kind ${ownerKinds}, not ${JSON.stringify(wf.kind)}; workflow ${wf.name} defines ${names.join(", ")}.`,
              ],
            }
          }
        }
        return {
          ok: false,
          errorKind: "missing-capability",
          reasons: [
            `unknown action ${JSON.stringify(actionName)}; workflow ${wf.name} defines ${names.join(", ")}.`,
          ],
        }
      }
      const actionCtx: ActionContext = {
        item: ctx.item,
        actor: ctx.actor,
        change: ctx.change,
        work: ctx.work,
        latestReview: ctx.reviews.at(-1),
        reviews: ctx.reviews,
        input,
      }
      const reasons: string[] = []
      const from = allowedFrom(action)
      if (!from.includes(ctx.item.stage)) {
        reasons.push(`stage is ${ctx.item.stage}; ${actionName} requires stage ${from.join(" or ")}.`)
      }
      if (action.by) {
        for (const msg of action.by(actionCtx)) reasons.push(msg)
      }
      for (const guard of action.requires ?? []) {
        for (const msg of guard.check(actionCtx)) {
          reasons.push(`${guard.id}: ${msg}`)
        }
      }
      if (reasons.length) return { ok: false, reasons }

      const patch = action.apply(actionCtx)
      const expectedStage =
        typeof action.to === "function"
          ? action.to(actionCtx)
          : action.to ?? patch.item.stage ?? ctx.item.stage
      if (patch.item.stage !== undefined && patch.item.stage !== expectedStage) {
        return {
          ok: false,
          reasons: [
            `workflow bug: action ${actionName} declared target stage ${expectedStage}, but apply() wrote ${patch.item.stage}.`,
          ],
        }
      }
      return {
        ok: true,
        git: action.git,
        nextStage: expectedStage,
        patch: {
          ...patch,
          item: {
            ...patch.item,
            stage: expectedStage,
          },
        },
      }
    },
  }
}
