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
  /** The headings it must have, in place of its kind's. */
  readonly headings?: readonly string[]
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

/** The guidance bundled with the tool, and what a repository puts in place of it. The Markdown itself is under `.atelier/guidance/`. */
export interface GuidanceSpec {
  /** The bundled workflow: `default` when absent, or `latest` for what is being tried. */
  readonly workflow?: "default" | "latest"
  /** The bundled roles and standards the repository's own documents stand in for, by address, such as `role/lead`. */
  readonly replace?: readonly string[]
}

/** A change that would merge: the paths a branch changes from where it left the base. */
export interface ReviewTask {
  readonly kind: "review"
  readonly id: string
  readonly title: string
  readonly goal: string
  readonly scope: string
  /** The Outcome of the item's mission, if it has one. */
  readonly outcome: string
  readonly paths: readonly string[]
  readonly round: number
  readonly checklist: string
  readonly report: string
}

export interface PlanTask {
  readonly kind: "plan"
  readonly id: string
  readonly title: string
  readonly why: string
  readonly outcome: string
  readonly criteria: string
  /** The mission's items, as `<id>: <title>`. */
  readonly items: readonly string[]
  /** The plan review round now open: round 1 until two verdicts count. */
  readonly round: number
  /**
   * In round 1, the other reviews of the plan committed on its branch, each
   * as `<path> (verdict given | no verdict yet)`: a reviewer can read them,
   * so the brief says how to stay independent of them.
   */
  readonly peers: readonly string[]
}

/** A verdict to check before it counts: the latest review of an item, with what its branch changes. */
export interface ValidateTask {
  readonly kind: "validate"
  readonly id: string
  readonly verdict: "approve" | "conditional" | "changes"
  readonly reviewer: string
  readonly round: number
  /** The review's body as the reviewer wrote it. */
  readonly review: string
  readonly paths: readonly string[]
}

export type Task = ReviewTask | PlanTask | ValidateTask

/** What a workflow adds to a brief: lines to read first, and lines to read once the reader has formed a view. */
export interface Brief {
  readonly guidance?: readonly string[]
  readonly details?: readonly string[]
}

/** What a validator finds. An empty list passes. */
export interface ValidatorResult {
  readonly problems?: readonly string[]
}

/** What a repository adds to a review's brief, to a plan review's brief, and to the checks on a verdict. Each is synchronous, and one that is absent adds nothing. */
export interface Handlers {
  readonly review?: (task: ReviewTask) => Brief
  readonly plan?: (task: PlanTask) => Brief
  readonly validate?: (task: ValidateTask) => ValidatorResult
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
  /** The other repositories its declared documents may link to, as `atelier://<name>/…`. */
  readonly links?: readonly string[]
  readonly guidance?: GuidanceSpec
  /** Run from the base's tip alone, by `brief`, `review`, `validate` and `merge`. */
  readonly handlers?: Handlers
  /** The record kinds `atelier eval` serves. No other command reads them. */
  readonly workflows?: Readonly<Record<string, unknown>>
}

/** Returns `project` as given; it is there for its types. */
export const defineProject = <const P extends ProjectDefinition>(project: P): P => project

/** Returns `spec` as given; it is there for its types, in a file of the component's own. */
export const component = <const C extends ComponentSpec>(spec: C): C => spec

/** The component's design document. `atelier check` asks it for its kind's headings, or for `headings` in their place. */
export const design = (path: string, options: { readonly headings?: readonly string[] } = {}): DocumentSpec => ({ ...options, kind: "design", path })

/** The component's threat model. `atelier check` asks it for its kind's headings, or for `headings` in their place. */
export const threatModel = (path: string, options: { readonly headings?: readonly string[] } = {}): DocumentSpec => ({ ...options, kind: "threatModel", path })
