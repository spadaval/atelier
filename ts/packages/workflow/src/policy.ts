// The effective policy: which bundled workflow, which project guidance and
// which extension apply. It is read from the base branch's tip and nowhere
// else: not the checkout's files, not the branch it is out on, and not a
// branch being reviewed. A branch that edits the policy changes what applies
// after it merges, never what applies to its own review.
import { Effect } from "effect"
import { type Config, type Git, GitError, parseConfig } from "@atelier/core"
import { KINDS, type Kind } from "./api.ts"
import { WORKFLOWS, type WorkflowName } from "./bundled.ts"

export const POLICY_FILE = ".atelier/workflow.toml"
export const GUIDANCE_DIR = ".atelier/guidance"
/** The local Git setting that trusts this clone's project extension, by the repository's slug. */
export const TRUST_KEY = "atelier.trust"
/** Trusts the project extension for one process, as CI does: `ATELIER_TRUST_EXTENSIONS=1`. */
export const TRUST_ENV = "ATELIER_TRUST_EXTENSIONS"

export class PolicyError extends Error {
  readonly _tag = "PolicyError"
}

export interface ProjectDocument {
  readonly kind: Kind
  readonly name: string
  readonly path: string
  readonly text: string
}

export interface Policy {
  /** The base tip every part of the policy was read from. */
  readonly commit: string
  /** Whether the base has a policy file; without one every setting is the default. */
  readonly declared: boolean
  readonly workflow: WorkflowName
  /** The extension the base names, by path; its source is read from `commit` when it runs. */
  readonly extension: string | null
  readonly documents: readonly ProjectDocument[]
  /** Files under the guidance directory that are not a document, which are ignored. */
  readonly ignored: readonly string[]
}

const DIRS: Readonly<Record<string, Kind>> = { roles: "role", procedures: "procedure", standards: "standard" }
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/
const EXTENSION_PATH = /^\.atelier\/[A-Za-z0-9._/-]+\.(ts|js|mjs)$/

/** Parses the policy file's text: `workflow` and `extension`, both optional, and nothing else. */
export function parsePolicy(text: string): { workflow: WorkflowName; extension: string | null } {
  let raw: unknown
  try {
    raw = Bun.TOML.parse(text)
  } catch (e) {
    throw new PolicyError(`${POLICY_FILE} does not parse: ${(e as Error).message}`)
  }
  const t = raw as Record<string, unknown>
  const unknown = Object.keys(t).filter((k) => k !== "workflow" && k !== "extension")
  if (unknown.length) throw new PolicyError(`${POLICY_FILE} has unknown settings: ${unknown.join(", ")}; it takes \`workflow\` and \`extension\``)
  const workflow = t.workflow ?? "default"
  if (typeof workflow !== "string" || !WORKFLOWS.includes(workflow as WorkflowName))
    throw new PolicyError(`${POLICY_FILE}: \`workflow\` is ${JSON.stringify(workflow)}; it is ${WORKFLOWS.map((w) => `"${w}"`).join(" or ")}`)
  const extension = t.extension ?? null
  if (extension !== null && (typeof extension !== "string" || !EXTENSION_PATH.test(extension) || extension.split("/").includes("..")))
    throw new PolicyError(`${POLICY_FILE}: \`extension\` is ${JSON.stringify(extension)}; it is a .ts, .js or .mjs file under .atelier/`)
  return { workflow: workflow as WorkflowName, extension }
}

/**
 * The text of `path` at `commit`, or undefined only when the tree has no such
 * file. A file the tree lists but Git cannot read is an error, never absent:
 * an unreadable policy must not read as no policy.
 */
export function readFile(git: Git, commit: string, path: string): Effect.Effect<string | undefined, GitError | PolicyError> {
  return Effect.gen(function* () {
    const listed = yield* git.text(["ls-tree", "-z", "--name-only", commit, "--", path])
    if (!listed.split("\0").includes(path)) return undefined
    const r = yield* git.exec(["cat-file", "blob", `${commit}:${path}`])
    if (r.code !== 0) return yield* Effect.fail(new PolicyError(`${path} at ${commit.slice(0, 12)} cannot be read: ${r.stderr.trim() || `git cat-file exited ${r.code}`}`))
    return new TextDecoder().decode(r.stdout)
  })
}

/** Reads the policy at the base tip `commit`. */
export function readPolicy(git: Git, commit: string): Effect.Effect<Policy, GitError | PolicyError> {
  return Effect.gen(function* () {
    const text = yield* readFile(git, commit, POLICY_FILE)
    const parsed = yield* Effect.try({ try: () => (text === undefined ? { workflow: "default" as const, extension: null } : parsePolicy(text)), catch: (e) => e as PolicyError })
    if (parsed.extension !== null && (yield* readFile(git, commit, parsed.extension)) === undefined)
      return yield* Effect.fail(new PolicyError(`${POLICY_FILE} names the extension ${parsed.extension}, which the base (${commit.slice(0, 12)}) does not have`))
    const listed = (yield* git.text(["ls-tree", "-r", "-z", "--name-only", commit, "--", `${GUIDANCE_DIR}/`])).split("\0").filter(Boolean)
    const documents: ProjectDocument[] = []
    const ignored: string[] = []
    for (const path of listed) {
      const [dir, file, ...rest] = path.slice(GUIDANCE_DIR.length + 1).split("/")
      const kind = dir ? DIRS[dir] : undefined
      const name = file?.endsWith(".md") ? file.slice(0, -3) : undefined
      if (!kind || !name || !NAME.test(name) || rest.length) {
        ignored.push(path)
        continue
      }
      documents.push({ kind, name, path, text: (yield* readFile(git, commit, path)) ?? "" })
    }
    return { commit, declared: text !== undefined, workflow: parsed.workflow, extension: parsed.extension, documents, ignored }
  })
}

/**
 * Whether this clone runs the project's extension: its local Git config names
 * the repository's slug under `atelier.trust`, or the process says so
 * explicitly. A committed file never trusts anything, so a fresh clone of an
 * unfamiliar repository runs none of its code.
 */
export function trusted(git: Git, config: Config, env: Readonly<Record<string, string | undefined>>): Effect.Effect<{ trusted: boolean; by: "config" | "environment" | null }, GitError> {
  return Effect.gen(function* () {
    if (env[TRUST_ENV] === "1") return { trusted: true, by: "environment" as const }
    const r = yield* git.exec(["config", "--local", "--get", TRUST_KEY])
    const value = r.code === 0 ? new TextDecoder().decode(r.stdout).trim() : ""
    return value === config.slug ? { trusted: true, by: "config" as const } : { trusted: false, by: null }
  })
}

/** The local Git setting that names this clone's base branch where the forge does not. */
export const BASE_KEY = "atelier.base"

export interface Base {
  readonly kind: "base"
  readonly branch: string
  /** What named the branch: the clone's `atelier.base`, or the remotes' default branch. */
  readonly by: "clone config" | "forge"
  /** The base's tip: the forge's copy unless the local branch is strictly ahead of it. */
  readonly tip: string
  /** The base's own configuration, read at `tip`: how branches are read when the base is this. */
  readonly config: Config
}

/** Nothing names the base: no `atelier.base` and no remote default branch. Only this lets `trust` record one. */
export interface NoBase {
  readonly kind: "none"
  readonly reason: string
}

/** The base cannot be established: the remotes disagree, or a configuration cannot be read. Nothing may be guessed. */
export interface BaseProblem {
  readonly kind: "problem"
  readonly reason: string
}

export type BaseLookup = Base | NoBase | BaseProblem

const decode = (r: { code: number; stdout: Uint8Array }) => (r.code === 0 ? new TextDecoder().decode(r.stdout).trim() : "")

/** The configuration at `commit`, or why it cannot be read: an unreadable file is never taken for an absent one. */
function configAt(git: Git, commit: string): Effect.Effect<Config | string, GitError> {
  return Effect.gen(function* () {
    const r = yield* Effect.result(readFile(git, commit, ".atelier/config.toml"))
    if (r._tag === "Failure") return r.failure instanceof PolicyError ? r.failure.message : yield* Effect.fail(r.failure)
    if (r.success === undefined) return `${commit.slice(0, 12)} has no .atelier/config.toml`
    try {
      return parseConfig(`${commit}:.atelier/config.toml`, r.success)
    } catch (e) {
      return `.atelier/config.toml at ${commit.slice(0, 12)} does not read: ${(e as Error).message}`
    }
  })
}

/**
 * The base, named and resolved from outside every branch's files. The branch
 * is `atelier.base` in the clone's local config, or else the default branch
 * the clone's remotes agree on (`refs/remotes/<remote>/HEAD`, which `git
 * clone` sets). Its forge is the remote whose copy of the branch names that
 * remote as its forge, or the remote the local copy names: every copy is
 * read, so a local branch from before the project adopted a forge cannot
 * hide the forge's newer tip. Copies that name different forges, or a
 * configuration that cannot be read, are a problem, never a guess.
 */
export function effectiveBase(git: Git): Effect.Effect<BaseLookup, GitError> {
  return Effect.gen(function* () {
    const problem = (reason: string) => ({ kind: "problem" as const, reason })
    let branch = decode(yield* git.exec(["config", "--local", "--get", BASE_KEY]))
    let by: Base["by"] = "clone config"
    const remotes = decode(yield* git.exec(["remote"])).split("\n").filter(Boolean)
    if (!branch) {
      by = "forge"
      const heads = new Set<string>()
      for (const remote of remotes) {
        const head = decode(yield* git.exec(["symbolic-ref", "-q", `refs/remotes/${remote}/HEAD`]))
        if (head.startsWith(`refs/remotes/${remote}/`)) heads.add(head.slice(`refs/remotes/${remote}/`.length))
      }
      if (heads.size > 1) return problem(`this clone's remotes name different default branches (${[...heads].join(", ")}); name the base with \`git config --local ${BASE_KEY} <branch>\``)
      if (heads.size === 0)
        return {
          kind: "none" as const,
          reason: `nothing outside the branches names this clone's base: no remote has a default branch (\`git remote set-head <remote> --auto\`) and the clone's config has no ${BASE_KEY} (\`atelier-next trust\` records it)`,
        }
      branch = [...heads][0]!
    }
    const local = yield* git.commit(`refs/heads/${branch}`)
    const copies: { remote: string; tip: string }[] = []
    for (const remote of remotes) {
      const tip = yield* git.commit(`refs/remotes/${remote}/${branch}`)
      if (tip) copies.push({ remote, tip })
    }
    if (!local && !copies.length) return problem(`the base ${branch} (from the ${by}) has no local or remote branch in this clone`)
    const forges = new Set<string>()
    let localConfig: Config | undefined
    if (local) {
      const c = yield* configAt(git, local)
      if (typeof c === "string") return problem(`the base's own configuration cannot be read: ${c}`)
      localConfig = c
      if (c.forgeRemote && copies.some((x) => x.remote === c.forgeRemote)) forges.add(c.forgeRemote)
    }
    for (const copy of copies) {
      const c = yield* configAt(git, copy.tip)
      if (typeof c === "string") return problem(`the base's own configuration cannot be read: ${c}`)
      if (c.forgeRemote === copy.remote) forges.add(copy.remote)
    }
    if (forges.size > 1) return problem(`the copies of ${branch} name different forges (${[...forges].join(", ")}); fetch, or name one copy as the base`)
    const forge = [...forges][0]
    const tracking = forge ? copies.find((x) => x.remote === forge)!.tip : undefined
    if (!local) {
      if (!tracking) return problem(`${branch} exists only on remotes that are not its forge`)
    }
    const tip = !local ? tracking! : tracking && tracking !== local && !(yield* git.isAncestor(tracking, local)) ? tracking : local
    const config = tip === local && localConfig ? localConfig : yield* configAt(git, tip)
    if (typeof config === "string") return problem(`the base's own configuration cannot be read: ${config}`)
    if (config.baseBranch !== branch) return problem(`the base ${branch}'s own configuration names ${config.baseBranch} as the base`)
    return { kind: "base" as const, branch, by, tip, config }
  })
}

/**
 * Why a session reading the repository through `config` at `baseTip` does
 * not read it as the base does, or null when it does: the branch, the branch
 * prefix and the forge decide which copy of each record and branch is read,
 * so a checkout whose configuration differs from the base's could select a
 * different review, tip or merge state from the one the policy governs.
 */
export function sessionProblem(base: Base, config: Config, baseTip: string): string | null {
  const differ = (["baseBranch", "branchPrefix", "forgeRemote"] as const).filter((k) => config[k] !== base.config[k])
  if (differ.length)
    return `this checkout's .atelier/config.toml reads branches differently from the base's own (${differ.map((k) => `${k}: ${JSON.stringify(config[k])} here, ${JSON.stringify(base.config[k])} on ${base.branch}`).join("; ")}); run it from a checkout of ${base.branch}, or bring this branch up to date with it`
  if (baseTip !== base.tip) return `this checkout reads ${base.branch} at ${baseTip.slice(0, 12)}, but its tip is ${base.tip.slice(0, 12)}`
  return null
}

/**
 * Why a policy read at `commit` cannot be trusted as the base's, or null when
 * it can: a base must be named from outside the branches, agree with the base
 * the checkout's configuration names, and `commit` must be its current tip.
 */
export function baseProblem(git: Git, config: Config, commit: string): Effect.Effect<string | null, GitError> {
  return Effect.gen(function* () {
    const base = yield* effectiveBase(git)
    if (base.kind !== "base") return base.reason
    if (base.branch !== config.baseBranch)
      return `the checkout's .atelier/config.toml names ${config.baseBranch} as the base, but the ${base.by === "forge" ? "forge's default branch" : `clone's ${BASE_KEY}`} is ${base.branch}`
    if (commit !== base.tip) return `the policy was read at ${commit.slice(0, 12)}, which is not the tip of ${base.branch} (${base.tip.slice(0, 12)})`
    return null
  })
}

/**
 * Records, in this clone's local Git config, that it trusts its project's
 * extension, and the base branch it trusts it on when nothing names one; or
 * revokes the trust. It writes nothing when the base cannot be established,
 * and never replaces a base the clone or its remotes already name.
 */
export function setTrust(git: Git, config: Config, on: boolean): Effect.Effect<void, GitError | PolicyError> {
  return Effect.gen(function* () {
    if (!on) {
      // Exit 5 means the setting was already absent; anything else is a failed write.
      const r = yield* git.exec(["config", "--local", "--unset-all", TRUST_KEY])
      if (r.code !== 0 && r.code !== 5) return yield* Effect.fail(new GitError({ args: ["config", "--unset-all", TRUST_KEY], message: r.stderr.trim() || `git config exited ${r.code}` }))
      return
    }
    const base = yield* effectiveBase(git)
    if (base.kind === "problem") return yield* Effect.fail(new PolicyError(`not trusted: ${base.reason}`))
    if (base.kind === "none") yield* git.text(["config", "--local", BASE_KEY, config.baseBranch])
    yield* git.text(["config", "--local", TRUST_KEY, config.slug])
  })
}

export { GitError, KINDS }
