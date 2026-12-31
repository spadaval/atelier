// The one reader of a repository's policy, `atelier.ts` at a commit. The
// commit is chosen before anything runs (`base.ts`), `mayRun` says whether
// its file may run (`trust.ts`), and the file runs in a child process with a
// time limit, so one that hangs or exits ends as a refusal and the caller's
// process never holds repository code. The limit confines nothing: the file
// has the caller's privileges. A handler of the project runs in such a child
// too (`runHandler`), from the base's tip alone.
import { Effect, Option, Result, Schema as S } from "effect"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { BASE_KEY, type Base, ConfigError, FORGE_KEY, resolveBase } from "./base.ts"
import type { CheckSpec, ComponentSpec, DocumentSpec, GuidanceSpec, Task } from "./define.ts"
import { ANSWER_FILE, type Answer, EVALUATE, HANDLE, HANDLERS, type HandlerName, KINDS, PROJECT_FILE } from "./evaluation.ts"
import { Git, GitError } from "./git.ts"
import { type Modules, digestOf, readModules, repositoryPaths, treeFiles, writeModules } from "./project-files.ts"
import { type Config, SLUG } from "./records.ts"
import { type Env, mayRun, mayRunHandlers, noProject } from "./trust.ts"

/** A component as declared, with every list it left out empty. */
export interface Component extends ComponentSpec {
  readonly watch: readonly string[]
  readonly setup: readonly string[]
  readonly checks: readonly (CheckSpec & { readonly paths: readonly string[] })[]
  readonly review?: { readonly guidance?: string; readonly docs: readonly string[] }
  readonly docs: readonly DocumentSpec[]
}

/** What an `atelier.ts` declares. */
export interface Declared {
  readonly config: Config
  readonly checks: readonly CheckSpec[]
  /** In the order written. Their fields have their types; whether they name what the tree holds is `catalogOf`'s in @atelier/delivery. */
  readonly components: readonly Component[]
  /** The other repositories its documents may link to. */
  readonly links: readonly string[]
  /** Which bundled guidance it uses. The addresses in `replace` are as written: `catalog` in @atelier/workflow checks them. */
  readonly guidance: GuidanceSpec
  /** The handlers it has, by name alone: `runHandler` runs one. */
  readonly handlers: readonly HandlerName[]
  /** `atelier.ts` and every file it imports: a change to any of them is a change to the policy. */
  readonly files: readonly string[]
  /** What identifies those files and their text. */
  readonly digest: string
}

/** A repository's policy as `atelier.ts` declares it at `commit`. */
export interface Project extends Declared {
  readonly commit: string
}

/** How long an `atelier.ts` may take to load, and one of its handlers to answer with it, in seconds. */
export const LOAD_SECONDS = 10
/** How long a long-lived process remembers that a file does not load before it tries again. */
const FAILURE_KEPT = 5 * 60_000

const text = S.String.check(S.isMinLength(1))
const texts = S.optionalKey(S.Array(S.String))
const Check = S.Struct({ name: S.optionalKey(S.String), run: S.String, cwd: S.optionalKey(S.String), paths: texts })
const ComponentDefinition = S.Struct({
  name: S.String,
  dir: S.String,
  description: S.optionalKey(S.String),
  lifecycle: S.optionalKey(S.Literals(["experimental", "production", "deprecated"])),
  userFacing: S.optionalKey(S.Struct({ run: S.String })),
  watch: texts,
  setup: texts,
  checks: S.optionalKey(S.Array(Check)),
  review: S.optionalKey(S.Struct({ guidance: S.optionalKey(S.String), docs: texts })),
  docs: S.optionalKey(S.Array(S.Struct({ kind: S.Literals(["design", "threatModel"]), path: S.String, headings: texts }))),
})
const Definition = S.Struct({
  slug: S.String.check(S.isPattern(SLUG)),
  base: text,
  branchPrefix: S.optionalKey(S.String),
  forge: S.optionalKey(S.Struct({ provider: text, remote: text, ciWorkflow: S.optionalKey(text) })),
  checks: S.optionalKey(S.Array(Check)),
  components: S.optionalKey(S.Array(ComponentDefinition)),
  links: texts,
  guidance: S.optionalKey(S.Struct({ workflow: S.optionalKey(S.Literals(["default", "latest"])), replace: texts })),
  handlers: S.Array(S.Literals(HANDLERS)),
})

/** `spec` with every list it leaves out empty. */
export function componentOf(spec: ComponentSpec): Component {
  const { watch = [], setup = [], checks = [], review, docs = [], ...rest } = spec
  return { ...rest, watch, setup, checks: checks.map((c) => ({ ...c, paths: c.paths ?? [] })), ...(review ? { review: { ...review, docs: review.docs ?? [] } } : {}), docs }
}

type Loaded = Omit<Declared, "files" | "digest">

/** The project `raw` declares, which is what `projectData` in @atelier/workflows made of a default export. */
export function decodeProject(raw: unknown): Loaded {
  const r = S.decodeUnknownResult(Definition, { onExcessProperty: "error" })(raw)
  if (Result.isFailure(r)) throw new Error(`its default export is not a project: ${r.failure.message.replace(/\s*\n\s*/g, " ")}`)
  const p = r.success
  return {
    config: {
      slug: p.slug,
      baseBranch: p.base,
      branchPrefix: p.branchPrefix ?? "",
      forgeRemote: p.forge?.remote ?? null,
      forgeProvider: p.forge?.provider ?? null,
      ciWorkflow: p.forge?.ciWorkflow ?? null,
    },
    checks: p.checks ?? [],
    components: (p.components ?? []).map(componentOf),
    links: p.links ?? [],
    guidance: p.guidance ?? {},
    handlers: p.handlers,
  }
}

/** The command that evaluates a directory: this executable when it is compiled, else Bun on the source. Neither fetches a package the file names. */
const evaluator = () => (import.meta.path.startsWith("/$bunfs/") ? [process.execPath, EVALUATE] : [process.execPath, "--no-install", join(import.meta.dir, "../../workflows/src/evaluate.ts"), EVALUATE])

const IMPORTS_KINDS = /["'](?:effect|@atelier\/workflows)["']/

const decodeAnswer = S.decodeUnknownOption(S.Union([S.Struct({ gave: S.Record(S.String, S.Unknown) }), S.Struct({ error: S.String })]), { onExcessProperty: "error" })

/** The answer the child left in `dir`, or undefined where there is none or it is not one. */
function answerIn(dir: string): Answer | undefined {
  try {
    return Option.getOrUndefined(decodeAnswer(JSON.parse(readFileSync(join(dir, ANSWER_FILE), "utf8"))))
  } catch {
    return undefined
  }
}

/**
 * What `modules` gave in a child process: their project's data or, with
 * `task`, what its handler for that returned, whose fields the caller checks.
 * Anything but an answer from a process that ended cleanly is an error.
 */
async function evaluate(modules: Modules, task?: Task): Promise<Readonly<Record<string, unknown>>> {
  const at = writeModules(modules)
  try {
    // The checkout's .env and bunfig.toml are a branch's, so the child starts outside it.
    const child = Bun.spawn([...evaluator(), at.dir, ...([...modules.values()].some((t) => IMPORTS_KINDS.test(t)) ? [KINDS] : []), ...(task ? [HANDLE] : [])], { cwd: at.dir, stdin: task ? new Blob([JSON.stringify(task)]) : "ignore", stdout: "ignore", stderr: "ignore", timeout: LOAD_SECONDS * 1000, killSignal: "SIGKILL" })
    const started = performance.now()
    await child.exited
    // The file's code runs until the process is gone, its exit listeners included, and shares a directory with the answer: what it left counts only from a clean exit, in the shape asked for.
    const answer = child.exitCode === 0 ? answerIn(at.dir) : undefined
    if (!answer) {
      if (child.signalCode === "SIGKILL" && performance.now() - started >= LOAD_SECONDS * 1000 - 100)
        throw new Error(`it did not finish ${task ? `loading and answering its ${task.kind} handler's task` : "loading"} within ${LOAD_SECONDS} seconds`)
      throw new Error(`the process that ${task ? `runs its ${task.kind} handler` : "loads it"} failed (${child.signalCode ?? `exit ${child.exitCode}`}${child.exitCode === 0 ? ", with no valid answer" : ""})`)
    }
    if ("error" in answer) throw new Error(repositoryPaths(answer.error, at.dir))
    return answer.gave
  } finally {
    at.remove()
  }
}

/** What each set of modules gave, so a process runs the same files once, whichever commits hold them. */
const evaluated = new Map<string, Promise<Loaded>>()

function evaluateOnce(modules: Modules, key: string): Promise<Loaded> {
  const kept = evaluated.get(key)
  if (kept) return kept
  const run = evaluate(modules).then(decodeProject)
  evaluated.set(key, run)
  // A failure may be the host's, such as a limit met under load.
  run.catch(() => setTimeout(() => evaluated.delete(key), FAILURE_KEPT).unref())
  return run
}

/** An `atelier.ts` that is there and gives no project. */
export class DoesNotLoad extends ConfigError {
  constructor(where: string, readonly why: string) {
    super(`${PROJECT_FILE} ${where} does not load: ${why}`)
  }
}

/** `effect`, whose failures but Git's say why the file `where` does not load. */
export const orDoesNotLoad = <A>(effect: Effect.Effect<A, GitError | Error>, where: string): Effect.Effect<A, GitError | DoesNotLoad> =>
  effect.pipe(Effect.mapError((e) => (e instanceof GitError ? e : new DoesNotLoad(where, e.message))))

/** What `modules`, read from `where`, declare. It runs them unless this process has: the caller has asked `trust.ts` whether it may. */
export function runModules(modules: Modules, where: string): Effect.Effect<Declared, GitError | DoesNotLoad> {
  const digest = digestOf(modules)
  return orDoesNotLoad(Effect.tryPromise({ try: () => evaluateOnce(modules, digest), catch: (e) => e as Error }), where).pipe(Effect.map((loaded) => ({ ...loaded, files: [...modules.keys()], digest })))
}

/**
 * The project `atelier.ts` declares at `commit`: the base's tip, or a
 * revision the caller named to be read as the base. A file that is missing,
 * may not run, throws, hangs or exports anything else is a `ConfigError`,
 * never an empty project.
 */
export function loadProject(git: Git, commit: string, env: Env): Effect.Effect<Project, GitError | ConfigError> {
  return Effect.gen(function* () {
    yield* mayRun(git, commit, env)
    const files = treeFiles(git, commit)
    const modules = yield* orDoesNotLoad(readModules(files), files.where)
    if (!modules) return yield* Effect.fail(noProject(commit))
    return { ...(yield* runModules(modules, files.where)), commit }
  })
}

/** A handler that gave no answer. */
export class HandlerFailed extends ConfigError {}

/**
 * What the handler of `project` for `task` returned, as data: a plain object
 * whose fields the caller checks. Undefined only where the project declares
 * none for it: one it declares that gives no answer is a `HandlerFailed`. The handler runs in a child process with the loader's time limit, and
 * only where `mayRunHandlers` allows `project.commit`, so a project read
 * anywhere but at the base's tip is refused, one with no handler included.
 * What a change declares (`declaredIn`) has no commit and cannot be passed,
 * except where its files are the base's: that is the base's own project.
 */
export function runHandler(git: Git, project: Project, task: Task, env: Env): Effect.Effect<Readonly<Record<string, unknown>> | undefined, GitError | ConfigError> {
  return Effect.gen(function* () {
    yield* mayRunHandlers(git, project.commit, env)
    if (!project.handlers.includes(task.kind)) return undefined
    const files = treeFiles(git, project.commit)
    const modules = yield* orDoesNotLoad(readModules(files), files.where)
    if (!modules) return yield* Effect.fail(noProject(project.commit))
    return yield* Effect.tryPromise({ try: () => evaluate(modules, task), catch: (e) => new HandlerFailed((e as Error).message) })
  })
}

/** One setting of an `atelier.ts` that Git contradicts: the value it `names`, as `what`; Git's value, which `by` holds; and the command that makes Git agree. */
export interface Disagreement {
  readonly what: string
  readonly names: string
  readonly by: string
  readonly git: string
  readonly fix: string
}

/** Where `config` names another base branch or forge remote than Git does. At the base's tip, one stops every command. */
export function disagreements(config: Project["config"], base: Base): Disagreement[] {
  const { baseBranch, forgeRemote } = config
  const out: Disagreement[] = []
  if (baseBranch !== base.branch)
    out.push({
      what: "the base",
      names: baseBranch,
      git: base.branch,
      ...(base.namedBy === "forge" ? { by: `${base.remote}'s default branch`, fix: `git remote set-head ${base.remote} ${baseBranch}` } : { by: `this clone's ${BASE_KEY}`, fix: `git config ${BASE_KEY} ${baseBranch}` }),
    })
  if (forgeRemote !== null && forgeRemote !== base.remote) out.push({ what: "the forge's remote", names: forgeRemote, by: "the remote this clone reads its base from", git: base.remote, fix: `git config ${FORGE_KEY} ${forgeRemote}` })
  return out
}

/** The base Git names, and the project at its tip, which must name the same base and forge remote. */
export function projectAtBase(git: Git, env: Env): Effect.Effect<{ readonly base: Base; readonly project: Project }, GitError | ConfigError> {
  return Effect.gen(function* () {
    const base = yield* resolveBase(git)
    const project = yield* loadProject(git, base.tip, env)
    const [d] = disagreements(project.config, base)
    if (d) return yield* Effect.fail(new ConfigError(`${PROJECT_FILE} at ${base.tip.slice(0, 12)} names ${d.names} as ${d.what}, and ${d.by} is ${d.git}: if the file is right, run \`${d.fix}\``))
    return { base, project }
  })
}
