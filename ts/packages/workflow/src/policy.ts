// The effective policy: which bundled workflow, which project guidance and
// which extension apply. It is read from the base branch's tip and nowhere
// else: not the checkout's files, not the branch it is out on, and not a
// branch being reviewed. A branch that edits the policy changes what applies
// after it merges, never what applies to its own review.
import { Effect } from "effect"
import { ConfigError, type Git, GitError, resolveBase } from "@atelier/core"
import { KINDS, type Kind } from "./api.ts"
import { WORKFLOWS, type WorkflowName } from "./bundled.ts"

export const POLICY_FILE = ".atelier/workflow.toml"
export const GUIDANCE_DIR = ".atelier/guidance"

export class PolicyError extends Error {
  readonly _tag = "PolicyError"
}

export interface ProjectDocument {
  readonly kind: Kind
  readonly name: string
  readonly path: string
  readonly text: string
  /** Whether the tree holds a symbolic link here, whose text is only the path it names. */
  readonly link: boolean
}

export interface Policy {
  /** The base tip every part of the policy was read from. */
  readonly commit: string
  /** Whether the base has a policy file; without one every setting is the default. */
  readonly declared: boolean
  readonly workflow: WorkflowName
  /** The extension the base names, by path; its source is read from `commit` when it runs. */
  readonly extension: string | null
  /**
   * The addresses whose bundled document the project's own replaces, as
   * written. `catalog` checks them: one that is wrong refuses the guides and
   * nothing else, since a merge has to be able to land its fix.
   */
  readonly replace: readonly string[]
  readonly documents: readonly ProjectDocument[]
  /** Files under the guidance directory that are not a document, which are ignored. */
  readonly ignored: readonly string[]
}

const DIRS: Readonly<Record<string, Kind>> = { roles: "role", procedures: "procedure", standards: "standard" }
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/
const EXTENSION_PATH = /^\.atelier\/[A-Za-z0-9._/-]+\.(ts|js|mjs)$/

const SETTINGS = ["workflow", "extension", "replace"]

/** Parses the policy file's text: `workflow`, `extension` and `replace`, each optional, and nothing else. */
export function parsePolicy(text: string): Pick<Policy, "workflow" | "extension" | "replace"> {
  let raw: unknown
  try {
    raw = Bun.TOML.parse(text)
  } catch (e) {
    throw new PolicyError(`${POLICY_FILE} does not parse: ${(e as Error).message}`)
  }
  const t = raw as Record<string, unknown>
  const unknown = Object.keys(t).filter((k) => !SETTINGS.includes(k))
  if (unknown.length) throw new PolicyError(`${POLICY_FILE} has unknown settings: ${unknown.join(", ")}; it takes \`workflow\`, \`extension\` and \`replace\``)
  const workflow = t.workflow ?? "default"
  if (typeof workflow !== "string" || !WORKFLOWS.includes(workflow as WorkflowName))
    throw new PolicyError(`${POLICY_FILE}: \`workflow\` is ${JSON.stringify(workflow)}; it is ${WORKFLOWS.map((w) => `"${w}"`).join(" or ")}`)
  const extension = t.extension ?? null
  if (extension !== null && (typeof extension !== "string" || !EXTENSION_PATH.test(extension) || extension.split("/").includes("..")))
    throw new PolicyError(`${POLICY_FILE}: \`extension\` is ${JSON.stringify(extension)}; it is a .ts, .js or .mjs file under .atelier/`)
  const replace = t.replace ?? []
  if (!Array.isArray(replace) || replace.some((a) => typeof a !== "string"))
    throw new PolicyError(`${POLICY_FILE}: \`replace\` is ${JSON.stringify(replace)}; it is a list of addresses, such as ["role/lead"]`)
  return { workflow: workflow as WorkflowName, extension, replace: replace as string[] }
}

/**
 * The text of `path` at `commit`, or undefined only when the tree has no such
 * file. A file the tree lists but Git cannot read is an error, never absent:
 * an unreadable policy must not read as no policy.
 */
export function readFile(git: Git, commit: string, path: string): Effect.Effect<string | undefined, GitError | PolicyError> {
  return git.file(commit, path).pipe(Effect.mapError((e) => new PolicyError(e.message)))
}

/** Reads the policy at the base tip `commit`. */
export function readPolicy(git: Git, commit: string): Effect.Effect<Policy, GitError | PolicyError> {
  return Effect.gen(function* () {
    const text = yield* readFile(git, commit, POLICY_FILE)
    const parsed = yield* Effect.try({ try: () => parsePolicy(text ?? ""), catch: (e) => e as PolicyError })
    if (parsed.extension !== null && (yield* readFile(git, commit, parsed.extension)) === undefined)
      return yield* Effect.fail(new PolicyError(`${POLICY_FILE} names the extension ${parsed.extension}, which the base (${commit.slice(0, 12)}) does not have`))
    const listed = (yield* git.text(["ls-tree", "-r", "-z", commit, "--", `${GUIDANCE_DIR}/`])).split("\0").filter(Boolean)
    const documents: ProjectDocument[] = []
    const ignored: string[] = []
    for (const entry of listed) {
      const path = entry.slice(entry.indexOf("\t") + 1)
      const [dir, file, ...rest] = path.slice(GUIDANCE_DIR.length + 1).split("/")
      const kind = dir ? DIRS[dir] : undefined
      const name = file?.endsWith(".md") ? file.slice(0, -3) : undefined
      if (!kind || !name || !NAME.test(name) || rest.length) {
        ignored.push(path)
        continue
      }
      documents.push({ kind, name, path, text: (yield* readFile(git, commit, path)) ?? "", link: entry.startsWith("120000 ") })
    }
    return { commit, declared: text !== undefined, workflow: parsed.workflow, extension: parsed.extension, replace: parsed.replace, documents, ignored }
  })
}

/**
 * Why a policy read at `commit` cannot be trusted as the base's, or null when
 * it can: `commit` must be the tip of the base `resolveBase` names. A base it
 * cannot resolve is a refusal too.
 */
export function baseProblem(git: Git, commit: string): Effect.Effect<string | null, GitError> {
  return Effect.gen(function* () {
    const r = yield* Effect.result(resolveBase(git))
    if (r._tag === "Failure") {
      if (r.failure instanceof ConfigError) return r.failure.message
      return yield* Effect.fail(r.failure)
    }
    return commit !== r.success.tip ? `the policy was read at ${commit.slice(0, 12)}, which is not the tip of ${r.success.branch} (${r.success.tip.slice(0, 12)})` : null
  })
}

export { GitError, KINDS }
