// The guidance commands: `guide`, `brief`, `validate` and `trust`. Only
// `brief` and `validate` can run project code, and only an extension the
// base's policy names and this clone trusts.
import { Effect } from "effect"
import { resolve } from "node:path"
import { type ConfigError, Git, type GitError, type OrientationGuidance, type Session, revokeTrust, trust } from "@atelier/core"
import {
  type Catalog,
  type Contribution,
  type ExtensionState,
  type Guide,
  type Policy,
  type Seat,
  type Skipped,
  type Validation,
  type WorkflowName,
  ExtensionError,
  PROCEDURES,
  PolicyError,
  TaskError,
  WORKFLOWS,
  brief,
  catalog,
  extensionState,
  guide,
  normal,
  planTask,
  pointers,
  readPolicy,
  reviewTask,
  sources,
  validate,
  validateTask,
} from "@atelier/workflow"
import { reviewStandards } from "./components.ts"

export { WORKFLOWS }
export const WORKFLOW_COMMANDS = ["guide", "brief", "validate"]

export const WORKFLOW_HELP = `Guidance (from the base's policy, .atelier/workflow.toml):
  guide [ADDRESS] [--workflow W] the roles, procedures and standards, or one of them, with where each part comes from;
                                 where there is no Atelier project, or this clone has not trusted it, the bundled ones alone
  brief <ID> [--details] [--workflow W]
                                 the workflow's brief for reviewing an item or a plan
  validate [<ID>] [--verdict V]  run the project's validators on an item's latest review; exit 1 unless it passes
  trust [--revoke]               let this clone run the project's atelier.ts and extension from its base, which every command that
                                 reads the project needs (local Git config, never committed)`

type Out = { out: string; code: number }
type Print = (json: unknown, text: () => string) => string
type Values = { workflow?: string | undefined; details?: boolean | undefined; revoke?: boolean | undefined; verdict?: string | undefined }

export class WorkflowUsage extends Error {}

const describe = (x: ExtensionState): string =>
  x.state === "none"
    ? "The base's policy names no project extension."
    : x.state === "stale"
      ? `The project extension ${x.path} (at ${x.commit.slice(0, 12)}) is not loaded: ${x.reason}.`
      : x.state === "untrusted"
      ? `The project extension ${x.path} (at ${x.commit.slice(0, 12)}) is not loaded: this clone has not trusted it. Read it, then run \`atelier trust\` to let it run.`
      : `The project extension ${x.path} (at ${x.commit.slice(0, 12)}) is trusted by this clone's ${x.by === "config" ? "local Git config" : "ATELIER_TRUST_EXTENSIONS"}; \`brief\` and \`validate\` run it.`

function selected(policy: Policy | null, flag: string | undefined): Effect.Effect<{ workflow: WorkflowName; from: string }, WorkflowUsage> {
  if (flag === undefined) return Effect.succeed({ workflow: policy?.workflow ?? "default", from: policy?.declared ? `.atelier/workflow.toml at ${policy.commit.slice(0, 12)}` : "the default" })
  if (!WORKFLOWS.includes(flag as WorkflowName)) return Effect.fail(new WorkflowUsage(`--workflow is ${WORKFLOWS.join(" or ")}`))
  return Effect.succeed({ workflow: flag as WorkflowName, from: "--workflow" })
}

/** The guidance `policy` gives under `workflow`. */
function served(policy: Policy, workflow: WorkflowName): Effect.Effect<Catalog, PolicyError> {
  return Effect.try({ try: () => catalog(policy, workflow), catch: (e) => e as PolicyError })
}

const renderGuide = (g: Guide) =>
  g.parts
    .map((p) => `<!-- ${g.address}: ${g.replaces ? `from ${p.source}, in place of the ${g.replaces.source} (${g.replaces.file})` : `from the ${p.source} (${p.file})`} -->\n${p.text.trimEnd()}`)
    .join("\n\n")

/** What a read left out of the policy's `replace`, a line for each. */
const skippedLines = (skipped: readonly Skipped[]) => skipped.map((x) => `Not applied: the policy's replacement of ${x.address} (${x.file}), because ${x.reason}.`)
/** The same for JSON, and nothing at all where nothing was left out. */
const skippedJson = (skipped: readonly Skipped[]) => (skipped.length ? { skipped } : {})

/** What a `guide` read is from; `base` is null where there is no project. `head` says it in words. */
interface GuideSource {
  /** Files under the guidance directory that are no document. */
  readonly ignored: readonly string[]
  readonly catalog: Catalog
  readonly base: { readonly branch: string; readonly tip: string } | null
  readonly from: string
  readonly extension: ExtensionState
  readonly head: string
}

/** `guide`: every document, or the one at an address. */
function readGuide(args: readonly string[], src: GuideSource, print: Print): Effect.Effect<Out, WorkflowUsage> {
  const { base, from, extension, head } = src
  const { workflow, guides, skipped } = src.catalog
  if (args.length > 1) return Effect.fail(new WorkflowUsage(WORKFLOW_HELP))
  if (args.length === 0) {
    const origin = (g: Guide) => `${g.parts.map((p) => p.source).join("; ")}${g.replaces ? `; replaces the ${g.replaces.source}'s` : ""}`
    const text = () => [head, ...skippedLines(skipped), "", ...guides.map((g) => `${g.address.padEnd(36)} ${origin(g)}`), "", "Read one with `atelier guide <address>`."].join("\n")
    const listed = guides.map((g) => ({ address: g.address, ...(g.replaces ? { replaces: g.replaces } : {}), sources: g.parts.map((p) => ({ source: p.source, file: p.file })) }))
    return Effect.succeed({ out: print({ workflow, from, base, extension, ignored: src.ignored, ...skippedJson(skipped), guides: listed }, text), code: 0 })
  }
  const g = guide(src.catalog, args[0]!)
  if (!g) return Effect.fail(new WorkflowUsage([`no guidance at ${args[0]}; \`atelier guide\` lists them`, ...skippedLines(skipped.filter((x) => x.address === normal(args[0]!)))].join("\n")))
  // In a project, a role read by its address alone says where its tracked steps are: a reader who was only told the role would miss them.
  const procedure = base && PROCEDURES[g.address]
  const steps = procedure ? `atelier guide ${procedure}${from === "--workflow" ? ` --workflow ${workflow}` : ""}` : null
  const notes = [head, ...skippedLines(skipped), ...(steps ? [`The steps for tracked work in this project: ${steps}`] : [])]
  return Effect.succeed({
    out: print({ workflow, from, base, extension, ...skippedJson(skipped), guide: g, ...(steps ? { steps } : {}) }, () => `${renderGuide(g)}\n\n${notes.map((n) => `<!-- ${n} -->`).join("\n")}`),
    code: 0,
  })
}

/** `guide` where the project's own guidance is not read, for the reason `why` gives: the bundled documents alone, with no base, policy or extension to name. */
export function guideAlone(args: readonly string[], values: Values, why: string, print: Print): Effect.Effect<Out, WorkflowUsage> {
  return Effect.gen(function* () {
    const { workflow, from } = yield* selected(null, values.workflow)
    return yield* readGuide(args, { ignored: [], catalog: catalog(null, workflow), base: null, from, extension: { state: "none" }, head: `Workflow: ${workflow} (from ${from}). Bundled guidance alone: ${why}.` }, print)
  })
}

/** `trust`: says in this clone's Git config whether its project's code may run. It runs none of it, so it works in a clone where nothing else does. */
export function runTrust(args: readonly string[], values: Values, dir: string, print: Print): Effect.Effect<Out, WorkflowUsage | ConfigError | GitError> {
  return Effect.gen(function* () {
    if (args.length) return yield* Effect.fail(new WorkflowUsage(WORKFLOW_HELP))
    const git = new Git((yield* new Git(dir).text(["rev-parse", "--show-toplevel"])).trimEnd())
    if (values.revoke) {
      yield* revokeTrust(git)
      return { out: print({ trusted: false }, () => "This clone no longer runs its project's code, so every command that reads the project refuses."), code: 0 }
    }
    const { base, recorded } = yield* trust(git)
    const said = [
      ...(recorded ? [`Recorded ${base.branch}, the branch checked out here, as this clone's base (atelier.base), since no remote's default branch names one.`] : []),
      `This clone now runs atelier.ts, and any extension its policy names, from its base ${base.branch} (at ${base.tip.slice(0, 12)}), there and as ${base.branch} moves.`,
    ]
    return { out: print({ trusted: true, base: { branch: base.branch, tip: base.tip, recorded } }, () => said.join("\n")), code: 0 }
  })
}

const renderBrief = (id: string, cs: readonly Contribution[], details: boolean) =>
  [
    `Brief for ${id}:`,
    ...cs.flatMap((c) => {
      const lines = [...c.guidance, ...(details ? c.details : [])]
      const held = !details && c.details.length ? [`(${c.details.length} more after you have formed your view: --details)`] : []
      return lines.length || held.length ? [`\nFrom the ${c.source}:`, ...lines.map((l) => l.trim()), ...held] : []
    }),
  ].join("\n")

const renderValidation = (id: string, v: Validation) =>
  v.passed
    ? `${id}: validation passed${v.ran.length ? ` (${v.ran.join(", ")})` : "; the base's policy names no validator"}.`
    : `${id}: ${v.refused === "untrusted" ? "validation refused" : v.refused === "broken" ? "validation could not run" : "validation found problems"}:\n${v.problems.map((p) => `- ${p.message} (${p.source})`).join("\n")}`

export function runWorkflow(command: string, args: readonly string[], values: Values, s: Session, env: Readonly<Record<string, string | undefined>>, print: Print): Effect.Effect<Out, unknown> {
  return Effect.gen(function* () {
    const usage = (n: number, m = n) => (args.length < n || args.length > m ? Effect.fail(new WorkflowUsage(WORKFLOW_HELP)) : Effect.void)
    // Core resolved the base once for the whole session; a base it cannot resolve refused the session already.
    const base = s.view.base
    if (!base) return yield* Effect.fail(new PolicyError("the session read one revision without resolving the base"))
    // The policy is read at the base's tip.
    const policy = yield* readPolicy(s.git, base.tip)
    const { workflow, from } = yield* selected(policy, values.workflow)
    const baseJson = { branch: base.branch, tip: base.tip }
    switch (command) {
      case "guide": {
        const extension = yield* extensionState(s.git, policy, env)
        const head = `Workflow: ${workflow} (from ${from}). ${describe(extension)}`
        return yield* readGuide(args, { ignored: policy.ignored, catalog: yield* served(policy, workflow), base: baseJson, from, extension, head }, print)
      }
      case "brief": {
        yield* usage(1)
        const id = args[0]!
        const task = s.work.item(id) ? yield* reviewTask(s, id) : yield* planTask(s, id)
        const { sources: ss, extension } = yield* sources(s.git, policy, workflow, env)
        const cs = yield* brief(ss, task)
        // The JSON holds back what the text does, so asking for JSON is not a way round the order.
        const shown = values.details
          ? { task, contributions: cs }
          : { task: task.kind === "review" ? { ...task, checklist: undefined, report: undefined } : { ...task, criteria: undefined, items: undefined }, contributions: cs.map((c) => ({ ...c, details: [], held: c.details.length })) }
        // A reviewer of an item also gets the standards of the components its change touches, each time the brief is shown: at the commit the caller's open review holds, else at the branch's tip.
        const branch = s.work.item(id)?.located.branch
        const open = branch?.record?.reviews.findLast((r) => r.review.verdict === null && r.review.reviewers.includes(s.caller))
        const standards = branch && !branch.merged ? yield* reviewStandards(s.git, s.view.project, branch.name, open?.review.commit ?? branch.tip, env) : ""
        return { out: print({ workflow, from, base: baseJson, extension, ...shown }, () => `${renderBrief(id, cs, !!values.details)}${standards ? `\n\n${standards}` : ""}\n\nWorkflow: ${workflow} (from ${from}). ${describe(extension)}`), code: 0 }
      }
      case "validate": {
        yield* usage(0, 1)
        const onBranch = s.work.ofBranch(s.checkout.branch)
        const id = args[0] ?? (onBranch?.kind === "item" ? onBranch.id : "")
        if (!id) return yield* Effect.fail(new WorkflowUsage("name the item to validate, or run it on the item's branch"))
        const v = values.verdict
        if (v !== undefined && v !== "approve" && v !== "conditional" && v !== "changes") return yield* Effect.fail(new WorkflowUsage("--verdict is approve, conditional or changes"))
        const task = yield* validateTask(s, id, v)
        const result = yield* validate(s.git, policy, env, task)
        return { out: print({ id, policy: policy.commit, ...result }, () => renderValidation(id, result)), code: result.passed ? 0 : 1 }
      }
    }
    return yield* Effect.fail(new WorkflowUsage(WORKFLOW_HELP))
  }).pipe(
    Effect.catchIf(
      (e): e is PolicyError | ExtensionError | TaskError => e instanceof PolicyError || e instanceof ExtensionError || e instanceof TaskError,
      (e) => Effect.succeed({ out: print({ refused: command, error: e._tag, message: e.message }, () => `\`${command}\` refused:\n- ${e.message}`), code: 1 }),
    ),
  )
}

/** A seat a caller holds, and the record it holds it on, if any. */
export interface Pointer {
  readonly seat: Seat
  readonly id?: string
}

const SEAT_WORDS: Record<Seat, string> = { implementer: "implementer", reviewer: "reviewer", lead: "lead", planner: "planner", unassigned: "with no record yet" }

/**
 * Where each seat's guidance is, under the base's workflow, as commands to run
 * as printed, keeping a workflow the caller chose. `status --json` carries
 * this value and `pointerLines` words it. It reads the policy's Markdown only
 * and never imports an extension. A policy that cannot be read is an `error`,
 * said, not hidden, and never fails the command.
 */
export function guidancePointers(s: Session, wanted: readonly Pointer[], flag?: string): Effect.Effect<OrientationGuidance | null> {
  return Effect.gen(function* () {
    if (!wanted.length) return null
    const base = s.view.base
    if (!base) return null
    const policy = yield* readPolicy(s.git, base.tip)
    const { workflow, from } = yield* selected(policy, flag)
    const all = yield* served(policy, workflow)
    const chosen = flag === undefined ? "" : ` --workflow ${workflow}`
    const seats = wanted.flatMap((p) => {
      const at = pointers(all, p.seat)
      if (!at.length) return []
      const brief = p.seat === "reviewer" && p.id ? [`atelier brief ${p.id}${chosen}`] : []
      return [{ seat: p.seat, id: p.id ?? null, commands: [...brief, ...at.map((a) => `atelier guide ${a}${chosen}`)] }]
    })
    return { workflow, from, ...skippedJson(all.skipped), seats } satisfies OrientationGuidance
  }).pipe(Effect.catch((e: unknown) => Effect.succeed({ error: e instanceof Error ? e.message : String(e) } satisfies OrientationGuidance)))
}

/** The text that `status` and the lifecycle commands print after they act: `guidancePointers` in words. */
export function pointerLines(s: Session, wanted: readonly Pointer[], flag?: string): Effect.Effect<string[]> {
  return guidancePointers(s, wanted, flag).pipe(Effect.map(renderGuidance))
}

export function renderGuidance(g: OrientationGuidance | null): string[] {
  if (!g) return []
  if ("error" in g) return [`Guidance could not be read: ${g.error}`]
  const lines = g.seats.flatMap((p) => {
    const who = p.seat === "unassigned" ? "To take a role with no record yet (atelier guide lists every one)" : `As ${SEAT_WORDS[p.seat as Seat]}${p.id ? ` of ${p.id}` : ""}`
    return [`  ${who}:`, ...p.commands.map((c) => `    ${c}`)]
  })
  return lines.length ? [`Guidance, from the ${g.workflow} workflow (${g.from}):`, ...skippedLines(g.skipped ?? []).map((l) => `  ${l}`), ...lines] : []
}
