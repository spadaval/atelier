// The interface a workflow is written against: both bundled workflows and a
// project's extension. A project imports these types only (`import type`), so
// its extension needs no runtime dependency and no installed SDK.

/** A role (a responsibility), a procedure (how to approach a problem) or a standard (what good work looks like). */
export type Kind = "role" | "procedure" | "standard"
export const KINDS: readonly Kind[] = ["role", "procedure", "standard"]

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

/**
 * A workflow, or a project's extension: each handler is optional, and a
 * handler that is absent contributes nothing. Handlers are synchronous and
 * receive their own copy of the task.
 */
export interface Extension {
  readonly review?: (task: ReviewTask) => Brief
  readonly plan?: (task: PlanTask) => Brief
  readonly validate?: (task: ValidateTask) => ValidatorResult
}
