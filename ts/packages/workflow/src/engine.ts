// Asks the selected bundled workflow and the project's handlers about a task,
// and says where each line came from. A project's handler runs in a child
// process, from the base's tip alone (`runHandler` in @atelier/core), and only
// for the commands that need it: `brief`, `review`, `validate` and `merge`.
// What comes back is data, whose shape is checked here.
import { Effect } from "effect"
import { type Env, type Git, GitError, NotTheBase, PROJECT_FILE, type PlanTask, type Project, type ReviewTask, Untrusted, type ValidateTask, runHandler } from "@atelier/core"
import { BUNDLED, type WorkflowName } from "./bundled.ts"

/** A handler of the project that could not run, or answered in the wrong shape. */
export class HandlerError extends Error {
  readonly _tag = "HandlerError"
  constructor(source: string, message: string) {
    super(`${source}: ${message}`)
  }
}

export const workflowSource = (w: WorkflowName) => `bundled ${w} workflow`
export const projectSource = (project: Project) => `project's ${PROJECT_FILE} at ${project.commit.slice(0, 12)}`

/** `answer`'s `fields`, each a list of strings, empty where it left one out. Anything else in it is refused. */
function lines<const F extends string>(answer: Readonly<Record<string, unknown>>, what: string, fields: readonly F[]): Record<F, readonly string[]> {
  const extra = Object.keys(answer).filter((k) => !(fields as readonly string[]).includes(k))
  if (extra.length) throw new Error(`${what} returns ${fields.join(" and ")} only, not ${extra.join(", ")}`)
  const out = {} as Record<F, readonly string[]>
  for (const f of fields) {
    const v = answer[f] === undefined ? [] : answer[f]
    if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) throw new Error(`\`${f}\` must be a list of strings`)
    out[f] = v
  }
  return out
}

export interface Contribution {
  /** Who wrote these lines, for the reader: the bundled workflow, or the project's file and its commit. */
  readonly source: string
  readonly guidance: readonly string[]
  readonly details: readonly string[]
}

/** The brief for `task`: the workflow's part first, then the project's, if it has a handler for it. */
export function brief(git: Git, project: Project, workflow: WorkflowName, env: Env, task: ReviewTask | PlanTask): Effect.Effect<Contribution[], GitError | HandlerError> {
  return Effect.gen(function* () {
    const bundled = task.kind === "review" ? BUNDLED[workflow].review(task) : BUNDLED[workflow].plan(task)
    const out: Contribution[] = [{ source: workflowSource(workflow), guidance: bundled.guidance ?? [], details: bundled.details ?? [] }]
    const source = projectSource(project)
    const failed = (e: unknown) => (e instanceof GitError ? e : new HandlerError(source, (e as Error).message))
    const answer = yield* runHandler(git, project, task, env).pipe(Effect.mapError(failed))
    if (answer !== undefined) out.push({ source, ...(yield* Effect.try({ try: () => lines(answer, "a brief", ["guidance", "details"]), catch: (e) => new HandlerError(source, (e as Error).message) })) })
    return out
  })
}

export interface Problem {
  readonly source: string
  readonly message: string
}

export interface Validation {
  /** True only when the base's validator, if it has one, ran and found nothing. */
  readonly passed: boolean
  /** Why validation could not run, when it could not: it never passes then. */
  readonly refused: "base" | "untrusted" | "broken" | null
  readonly problems: readonly Problem[]
  /** The sources that ran. */
  readonly ran: readonly string[]
}

/**
 * Runs the validator of `project` on `task`. It fails closed: a project not
 * read at the base's tip, whether or not it has a validator, a clone that no
 * longer trusts it, and a validator that throws, hangs, is gone or answers in
 * the wrong shape each give a refusal, never a pass.
 */
export function validate(git: Git, project: Project, env: Env, task: ValidateTask): Effect.Effect<Validation, GitError> {
  const source = projectSource(project)
  const refuse = (refused: NonNullable<Validation["refused"]>, message: string): Validation => ({ passed: false, refused, problems: [{ source, message }], ran: [] })
  return Effect.gen(function* () {
    const r = yield* Effect.result(runHandler(git, project, task, env))
    if (r._tag === "Failure") {
      const e = r.failure
      if (e instanceof GitError) return yield* Effect.fail(e)
      return refuse(e instanceof NotTheBase ? "base" : e instanceof Untrusted ? "untrusted" : "broken", e.message)
    }
    // A project with no validator is not listed as having run one.
    if (r.success === undefined) return { passed: true, refused: null, problems: [], ran: [] }
    try {
      const problems = lines(r.success, "a validator", ["problems"]).problems.map((message) => ({ source, message }))
      return { passed: problems.length === 0, refused: null, problems, ran: [source] }
    } catch (e) {
      return refuse("broken", (e as Error).message)
    }
  })
}
