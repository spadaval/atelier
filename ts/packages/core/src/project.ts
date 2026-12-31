// The one reader of a repository's policy, `atelier.ts` at a commit. The
// commit is chosen before anything runs (`base.ts`), `mayRun` says whether
// its file may run (`trust.ts`), and the file runs in a child process with a
// time limit, so one that hangs or exits ends as a refusal and the caller's
// process never holds repository code. The limit confines nothing: the file
// has the caller's privileges.
import { Effect, Result, Schema as S } from "effect"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { BASE_KEY, type Base, ConfigError, FORGE_KEY, resolveBase } from "./base.ts"
import type { CheckSpec } from "./define.ts"
import { ANSWER_FILE, type Answer, EVALUATE, KINDS, PROJECT_FILE } from "./evaluation.ts"
import { Git, GitError } from "./git.ts"
import { type Modules, readModules, repositoryPaths, writeModules } from "./project-files.ts"
import { type Config, SLUG } from "./records.ts"
import { type Env, mayRun, noProject } from "./trust.ts"

/** A repository's policy as `atelier.ts` declares it at `commit`. */
export interface Project {
  readonly commit: string
  readonly config: Config
  readonly checks: readonly CheckSpec[]
  readonly components: boolean
  /** `atelier.ts` and every file it imports: a change to any of them is a change to the policy. */
  readonly files: readonly string[]
}

/** How long an `atelier.ts` may take to load, in seconds. */
export const LOAD_SECONDS = 10
/** How long a long-lived process remembers that a file does not load before it tries again. */
const FAILURE_KEPT = 5 * 60_000

const text = S.String.check(S.isMinLength(1))
const Definition = S.Struct({
  slug: S.String.check(S.isPattern(SLUG)),
  base: text,
  branchPrefix: S.optionalKey(S.String),
  forge: S.optionalKey(S.Struct({ provider: text, remote: text, ciWorkflow: S.optionalKey(text) })),
  checks: S.optionalKey(S.Array(S.Struct({ name: S.optionalKey(S.String), run: S.String, cwd: S.optionalKey(S.String), paths: S.optionalKey(S.Array(S.String)) }))),
  components: S.optionalKey(S.Boolean),
})

type Loaded = Omit<Project, "commit" | "files">

function decode(raw: unknown): Loaded {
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
    components: p.components ?? false,
  }
}

/** The command that evaluates a directory: this executable when it is compiled, else Bun on the source. Neither fetches a package the file names. */
const evaluator = () => (import.meta.path.startsWith("/$bunfs/") ? [process.execPath, EVALUATE] : [process.execPath, "--no-install", join(import.meta.dir, "../../workflows/src/evaluate.ts"), EVALUATE])

const IMPORTS_KINDS = /["'](?:effect|@atelier\/workflows)["']/

async function evaluate(modules: Modules): Promise<Loaded> {
  const at = writeModules(modules)
  try {
    // The checkout's .env and bunfig.toml are a branch's, so the child starts outside it.
    const child = Bun.spawn([...evaluator(), at.dir, ...([...modules.values()].some((t) => IMPORTS_KINDS.test(t)) ? [KINDS] : [])], { cwd: at.dir, stdin: "ignore", stdout: "ignore", stderr: "ignore", timeout: LOAD_SECONDS * 1000, killSignal: "SIGKILL" })
    const started = performance.now()
    await child.exited
    let answer: Answer
    try {
      answer = JSON.parse(readFileSync(join(at.dir, ANSWER_FILE), "utf8")) as Answer
    } catch {
      throw new Error(
        child.signalCode === "SIGKILL" && performance.now() - started >= LOAD_SECONDS * 1000 - 100
          ? `it did not finish loading within ${LOAD_SECONDS} seconds`
          : `it ended the process that loads it (${child.signalCode ?? `exit ${child.exitCode}`}) before it had loaded`,
      )
    }
    if ("error" in answer) throw new Error(repositoryPaths(answer.error, at.dir))
    return decode(answer.project)
  } finally {
    at.remove()
  }
}

/** What each set of modules gave, so a process runs the same files once, whichever commits hold them. */
const evaluated = new Map<string, Promise<Loaded>>()

function evaluateOnce(modules: Modules): Promise<Loaded> {
  const key = createHash("sha256").update(JSON.stringify([...modules])).digest("hex")
  const kept = evaluated.get(key)
  if (kept) return kept
  const run = evaluate(modules)
  evaluated.set(key, run)
  // A failure may be the host's, such as a limit met under load.
  run.catch(() => setTimeout(() => evaluated.delete(key), FAILURE_KEPT).unref())
  return run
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
    const broken = (e: Error) => (e instanceof GitError ? e : new ConfigError(`${PROJECT_FILE} at ${commit.slice(0, 12)} does not load: ${e.message}`))
    const modules = yield* readModules(git, commit).pipe(Effect.mapError(broken))
    if (!modules) return yield* Effect.fail(noProject(commit))
    const loaded = yield* Effect.tryPromise({ try: () => evaluateOnce(modules), catch: (e) => broken(e as Error) })
    return { ...loaded, commit, files: [...modules.keys()] }
  })
}

/** The base Git names, and the project at its tip, which must name the same base and forge remote. */
export function projectAtBase(git: Git, env: Env): Effect.Effect<{ readonly base: Base; readonly project: Project }, GitError | ConfigError> {
  return Effect.gen(function* () {
    const base = yield* resolveBase(git)
    const project = yield* loadProject(git, base.tip, env)
    const { baseBranch, forgeRemote } = project.config
    const said = `${PROJECT_FILE} at ${base.tip.slice(0, 12)} names`
    if (baseBranch !== base.branch) {
      const [by, fix] = base.namedBy === "forge" ? [`${base.remote}'s default branch`, `git remote set-head ${base.remote} ${baseBranch}`] : [`this clone's ${BASE_KEY}`, `git config ${BASE_KEY} ${baseBranch}`]
      return yield* Effect.fail(new ConfigError(`${said} ${baseBranch} as the base, and ${by} is ${base.branch}: if the file is right, run \`${fix}\``))
    }
    if (forgeRemote !== null && forgeRemote !== base.remote)
      return yield* Effect.fail(new ConfigError(`${said} the remote ${forgeRemote} as the forge, and this clone reads its base from ${base.remote}: if the file is right, run \`git config ${FORGE_KEY} ${forgeRemote}\``))
    return { base, project }
  })
}
