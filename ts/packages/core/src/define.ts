// What a repository's `atelier.ts` imports as `atelier`. It imports nothing,
// so evaluating a project loads nothing else.

/** One merge check, the root's or a component's. */
export interface CheckSpec {
  /** What names it in a merge's message and in `ATELIER_SKIP`; its `run` when absent. */
  readonly name?: string
  /** Run with `sh -c` on the merged tree. */
  readonly run: string
  /** Where it runs, from the repository's root, or from the component's directory. */
  readonly cwd?: string
  /** The globs from the repository's root that select it. A root check with none runs on every merge, a component's on every change that touches the component. */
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

export type Lifecycle = "experimental" | "production" | "deprecated"

/** A document of a component, named by what it is. */
export interface DocumentSpec {
  readonly kind: "design" | "threatModel"
  /** From the component's directory, inside the repository. */
  readonly path: string
}

/** A part of the repository, with its own merge checks and its own standards for a review (docs/product.md, "Components"). */
export interface ComponentSpec {
  /** Unique in the repository; a slug. */
  readonly name: string
  /** Its directory, from the repository's root and below it. */
  readonly dir: string
  readonly description?: string
  readonly lifecycle?: Lifecycle
  /** Set where people use what it makes; `run` says what to run before such work lands. */
  readonly userFacing?: { readonly run: string }
  /** Globs from the repository's root that also touch it, and with `!` before them paths that do not. */
  readonly watch?: readonly string[]
  /** Commands run in its directory, in order, before the first of its checks that runs. */
  readonly setup?: readonly string[]
  readonly checks?: readonly CheckSpec[]
  /** What its reviewer is told: `guidance`, and documents to read, from its directory. */
  readonly review?: { readonly guidance?: string; readonly docs?: readonly string[] }
  readonly docs?: readonly DocumentSpec[]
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
  /** The repository's parts, each written here or imported from a file beside its code. */
  readonly components?: readonly ComponentSpec[]
  /** The record kinds `atelier eval` serves. No other command reads them. */
  readonly workflows?: Readonly<Record<string, unknown>>
}

/** Returns `project` as given; it is there for its types. */
export const defineProject = <const P extends ProjectDefinition>(project: P): P => project

/** Returns `spec` as given; it is there for its types, in a file of the component's own. */
export const component = <const C extends ComponentSpec>(spec: C): C => spec

/** The component's design document. */
export const design = (path: string): DocumentSpec => ({ kind: "design", path })

/** The component's threat model. */
export const threatModel = (path: string): DocumentSpec => ({ kind: "threatModel", path })
