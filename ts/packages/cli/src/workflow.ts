// The guidance commands: `guide`, `brief`, `validate` and `trust`. Only
// `brief` and `validate` can run project code, and only an extension the
// base's policy names and this clone trusts.
import { Effect } from "effect"
import type { Session } from "@atelier/core"
import {
  type Contribution,
  type ExtensionState,
  type Guide,
  type Policy,
  type Validation,
  type WorkflowName,
  ExtensionError,
  PolicyError,
  TaskError,
  WORKFLOWS,
  effectiveBase,
  trusted,
  brief,
  extensionState,
  guide,
  guides,
  planTask,
  readPolicy,
  reviewTask,
  setTrust,
  sources,
  validate,
  validateTask,
} from "@atelier/workflow"

export const WORKFLOW_COMMANDS = ["guide", "brief", "validate", "trust"]

export const WORKFLOW_HELP = `Guidance (from the base's policy, .atelier/workflow.toml):
  guide [ADDRESS] [--workflow W] the roles, procedures and standards, or one of them, with where each part comes from
  brief <ID> [--details] [--workflow W]
                                 the workflow's brief for reviewing an item or a plan
  validate [<ID>] [--verdict V]  run the project's validators on an item's latest review; exit 1 unless it passes
  trust [--revoke]               let this clone run its project's extension (local Git config, never committed)`

type Out = { out: string; code: number }
type Print = (json: unknown, text: () => string) => string
type Values = { workflow?: string | undefined; details?: boolean | undefined; revoke?: boolean | undefined; verdict?: string | undefined }

export class WorkflowUsage extends Error {}

const describe = (x: ExtensionState): string =>
  x.state === "none"
    ? "The base's policy names no project extension."
    : x.state === "unanchored"
      ? `The project extension ${x.path} (at ${x.commit.slice(0, 12)}) is not loaded: ${x.reason}.`
      : x.state === "untrusted"
      ? `The project extension ${x.path} (at ${x.commit.slice(0, 12)}) is not loaded: this clone has not trusted it. Read it, then run \`atelier-next trust\` to let it run.`
      : `The project extension ${x.path} (at ${x.commit.slice(0, 12)}) is trusted by this clone's ${x.by === "config" ? "local Git config" : "ATELIER_TRUST_EXTENSIONS"}; \`brief\` and \`validate\` run it.`

function selected(policy: Policy, flag: string | undefined): Effect.Effect<{ workflow: WorkflowName; from: string }, WorkflowUsage> {
  if (flag === undefined) return Effect.succeed({ workflow: policy.workflow, from: policy.declared ? `.atelier/workflow.toml at ${policy.commit.slice(0, 12)}` : "the default" })
  if (!WORKFLOWS.includes(flag as WorkflowName)) return Effect.fail(new WorkflowUsage(`--workflow is ${WORKFLOWS.join(" or ")}`))
  return Effect.succeed({ workflow: flag as WorkflowName, from: "--workflow" })
}

const renderGuide = (g: Guide) => g.parts.map((p) => `<!-- ${g.address}: from the ${p.source} (${p.file}) -->\n${p.text.trimEnd()}`).join("\n\n")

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
    if (command === "trust") {
      yield* usage(0)
      yield* setTrust(s.git, s.view.config, !values.revoke)
      // Report what the clone's config now says, not what was asked for.
      const now = yield* trusted(s.git, s.view.config, {})
      if (now.trusted === !!values.revoke) return yield* Effect.fail(new PolicyError(`the clone's config still ${now.trusted ? "trusts" : "does not trust"} the extension after \`trust${values.revoke ? " --revoke" : ""}\``))
      const said = values.revoke ? `This clone no longer runs ${s.view.config.slug}'s project extension.` : `This clone now runs ${s.view.config.slug}'s project extension, as the base's policy names it, for \`brief\` and \`validate\`.`
      return { out: print({ trusted: !values.revoke, slug: s.view.config.slug }, () => said), code: 0 }
    }
    // The policy is read at the base as the clone names it, never as the
    // checkout's config does: a branch can rewrite that to call itself the base.
    const base = yield* effectiveBase(s.git)
    if (base.kind === "base" && base.branch !== s.view.config.baseBranch)
      return yield* Effect.fail(new PolicyError(`the checkout's .atelier/config.toml names ${s.view.config.baseBranch} as the base, but the ${base.by === "forge" ? "forge's default branch" : "clone's atelier.base"} is ${base.branch}`))
    // With nothing naming the base, the Markdown still reads; no extension loads, and validate is refused.
    const policy = yield* readPolicy(s.git, base.kind === "base" ? base.tip : s.view.baseTip)
    const { workflow, from } = yield* selected(policy, values.workflow)
    switch (command) {
      case "guide": {
        yield* usage(0, 1)
        const extension = yield* extensionState(s.git, s.view.config, policy, env)
        const head = `Workflow: ${workflow} (from ${from}). ${describe(extension)}`
        if (args.length === 0) {
          const all = guides(policy, workflow)
          const text = () => [head, "", ...all.map((g) => `${g.address.padEnd(36)} ${g.parts.map((p) => p.source).join("; ")}`), "", "Read one with `atelier-next guide <address>`."].join("\n")
          return { out: print({ workflow, from, extension, ignored: policy.ignored, guides: all.map((g) => ({ address: g.address, sources: g.parts.map((p) => ({ source: p.source, file: p.file })) })) }, text), code: 0 }
        }
        const g = guide(policy, workflow, args[0]!)
        if (!g) return yield* Effect.fail(new WorkflowUsage(`no guidance at ${args[0]}; \`atelier-next guide\` lists them`))
        return { out: print({ workflow, from, extension, guide: g }, () => `${renderGuide(g)}\n\n<!-- ${head} -->`), code: 0 }
      }
      case "brief": {
        yield* usage(1)
        const id = args[0]!
        const task = s.work.item(id) ? yield* reviewTask(s, id) : yield* planTask(s, id)
        const { sources: ss, extension } = yield* sources(s.git, s.view.config, policy, workflow, env)
        const cs = yield* brief(ss, task)
        // The JSON holds back what the text does, so asking for JSON is not a way round the order.
        const shown = values.details
          ? { task, contributions: cs }
          : { task: task.kind === "review" ? { ...task, checklist: undefined, report: undefined } : { ...task, criteria: undefined, items: undefined }, contributions: cs.map((c) => ({ ...c, details: [], held: c.details.length })) }
        return { out: print({ workflow, from, extension, ...shown }, () => `${renderBrief(id, cs, !!values.details)}\n\nWorkflow: ${workflow} (from ${from}). ${describe(extension)}`), code: 0 }
      }
      case "validate": {
        yield* usage(0, 1)
        const prefix = s.view.config.branchPrefix
        const id = args[0] ?? (s.checkout.branch?.startsWith(prefix) ? s.checkout.branch.slice(prefix.length) : "")
        if (!id) return yield* Effect.fail(new WorkflowUsage("name the item to validate, or run it on the item's branch"))
        const v = values.verdict
        if (v !== undefined && v !== "approve" && v !== "conditional" && v !== "changes") return yield* Effect.fail(new WorkflowUsage("--verdict is approve, conditional or changes"))
        if (base.kind !== "base") {
          const refused: Validation = { passed: false, refused: "base", problems: [{ source: "policy", message: base.reason }], ran: [] }
          return { out: print({ id, policy: policy.commit, ...refused }, () => renderValidation(id, refused)), code: 1 }
        }
        const task = yield* validateTask(s, base, id, v)
        const result = yield* validate(s.git, s.view.config, policy, env, task)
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
