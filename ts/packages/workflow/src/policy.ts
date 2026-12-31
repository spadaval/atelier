// The project's own Markdown guidance, read with the settings `atelier.ts`
// gives beside it. Both come from the project's one commit, the base's tip:
// not the checkout's files, not the branch it is out on, and not a branch
// being reviewed. A branch that edits either changes what applies after it
// merges, never what applies to its own review.
import { Effect } from "effect"
import { type Git, GitError, type GuidanceSpec, type Project } from "@atelier/core"
import { type Kind } from "./bundled.ts"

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
  /** The commit every part of the policy was read from. */
  readonly commit: string
  /** What `atelier.ts` says there. `catalog` checks `replace`: an address that is wrong refuses the guides and nothing else, since a merge has to be able to land its fix. */
  readonly guidance: GuidanceSpec
  readonly documents: readonly ProjectDocument[]
  /** Files under the guidance directory that are not a document, which are ignored. */
  readonly ignored: readonly string[]
}

const DIRS: Readonly<Record<string, Kind>> = { roles: "role", procedures: "procedure", standards: "standard" }
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/

/** The guidance policy of `project`, with its documents. A file the tree lists but Git cannot read is an error, never absent. */
export function readPolicy(git: Git, project: Project): Effect.Effect<Policy, GitError | PolicyError> {
  return Effect.gen(function* () {
    const { commit, guidance } = project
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
      const text = yield* git.file(commit, path).pipe(Effect.mapError((e) => new PolicyError(e.message)))
      documents.push({ kind, name, path, text: text ?? "", link: entry.startsWith("120000 ") })
    }
    return { commit, guidance, documents, ignored }
  })
}
