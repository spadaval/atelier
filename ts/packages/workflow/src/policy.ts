// The effective policy: which bundled workflow, which project guidance and
// which extension apply. It is read from the base branch's tip and nowhere
// else: not the checkout's files, not the branch it is out on, and not a
// branch being reviewed. A branch that edits the policy changes what applies
// after it merges, never what applies to its own review.
import { Effect } from "effect"
import { type Config, type Git, GitError } from "@atelier/core"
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

/** Reads the policy at the base tip `commit`. */
export function readPolicy(git: Git, commit: string): Effect.Effect<Policy, GitError | PolicyError> {
  return Effect.gen(function* () {
    const text = yield* git.show(commit, POLICY_FILE)
    const parsed = yield* Effect.try({ try: () => (text === undefined ? { workflow: "default" as const, extension: null } : parsePolicy(text)), catch: (e) => e as PolicyError })
    if (parsed.extension !== null && (yield* git.show(commit, parsed.extension)) === undefined)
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
      documents.push({ kind, name, path, text: (yield* git.show(commit, path)) ?? "" })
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

/** Records, in this clone's local Git config, that it trusts its project's extension; or revokes that. */
export function setTrust(git: Git, config: Config, on: boolean): Effect.Effect<void, GitError> {
  return Effect.gen(function* () {
    if (on) yield* git.text(["config", "--local", TRUST_KEY, config.slug])
    else yield* git.exec(["config", "--local", "--unset-all", TRUST_KEY])
  })
}

export { GitError, KINDS }
