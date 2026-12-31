// What a repository's `atelier.ts` imports as `atelier`. It imports nothing,
// so evaluating a project loads nothing else.

/** One root merge check. */
export interface CheckSpec {
  /** What names it in a merge's message and in `ATELIER_SKIP`; its `run` when absent. */
  readonly name?: string
  /** Run with `sh -c` on the merged tree. */
  readonly run: string
  /** Where it runs, from the repository's root. */
  readonly cwd?: string
  /** The globs that select it; every merge runs one with none. */
  readonly paths?: readonly string[]
}

export interface ForgeSpec {
  /** `github` is the only one known. */
  readonly provider: string
  /** The Git remote its merges land on. */
  readonly remote: string
  /** The workflow an item's merge waits for. */
  readonly ciWorkflow?: string
}

/** A repository's policy: `atelier.ts`'s default export. */
export interface ProjectDefinition {
  /** What each record's ID starts with. */
  readonly slug: string
  /** The base branch. */
  readonly base: string
  /** What an item's or mission's branch name starts with, before its ID. */
  readonly branchPrefix?: string
  readonly forge?: ForgeSpec
  readonly checks?: readonly CheckSpec[]
  /** Whether `atelier-component.toml` descriptors select merge checks. atelier-sff0 replaces it with declared components. */
  readonly components?: boolean
  /** The record kinds `atelier eval` serves. No other command reads them. */
  readonly workflows?: Readonly<Record<string, unknown>>
}

/** Returns `project` as given; it is there for its types. */
export const defineProject = <const P extends ProjectDefinition>(project: P): P => project
