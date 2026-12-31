// The two bundled workflows: their documents and their briefs. `latest` adds
// what is being tried, and a project opts into it. A document's file is its
// address under guidance/<workflow>/, which test/moments.test.ts holds.
//
// A role is a perspective that reads the same with or without a project, so
// both workflows serve one text of each. What a tracked assignment has to do
// is the procedure beside it. The default procedures for the four seats were
// the Agent Factory skill's roles until atelier-z3ka retired it; no other copy
// is kept in step with these.
import type { Brief, GuidanceSpec, Handlers, PlanTask, ReviewTask } from "@atelier/core"
import defaultPlannerRole from "../guidance/default/roles/planner.md" with { type: "text" }
import defaultLeadRole from "../guidance/default/roles/lead.md" with { type: "text" }
import defaultImplementerRole from "../guidance/default/roles/implementer.md" with { type: "text" }
import defaultReviewerRole from "../guidance/default/roles/reviewer.md" with { type: "text" }
import defaultGardenerRole from "../guidance/default/roles/gardener.md" with { type: "text" }
import defaultPlanning from "../guidance/default/procedures/planning.md" with { type: "text" }
import defaultLead from "../guidance/default/procedures/lead.md" with { type: "text" }
import defaultImplementation from "../guidance/default/procedures/implementation.md" with { type: "text" }
import defaultReview from "../guidance/default/procedures/review.md" with { type: "text" }
import defaultCheckpoint from "../guidance/default/procedures/checkpoint.md" with { type: "text" }
import defaultGarden from "../guidance/default/procedures/garden.md" with { type: "text" }
import defaultBacklog from "../guidance/default/procedures/backlog.md" with { type: "text" }
import defaultReadiness from "../guidance/default/procedures/readiness.md" with { type: "text" }
import defaultEngineeringStandard from "../guidance/default/standards/engineering.md" with { type: "text" }
import latestProductManagerRole from "../guidance/latest/roles/product-manager.md" with { type: "text" }
import latestPlanning from "../guidance/latest/procedures/planning.md" with { type: "text" }
import latestLead from "../guidance/latest/procedures/lead.md" with { type: "text" }
import latestImplementation from "../guidance/latest/procedures/implementation.md" with { type: "text" }
import latestReview from "../guidance/latest/procedures/review.md" with { type: "text" }
import latestDesignFirstReview from "../guidance/latest/procedures/design-first-review.md" with { type: "text" }
import latestCheckpoint from "../guidance/latest/procedures/checkpoint.md" with { type: "text" }
import latestGarden from "../guidance/latest/procedures/garden.md" with { type: "text" }
import latestBacklog from "../guidance/latest/procedures/backlog.md" with { type: "text" }
import latestPlanStandard from "../guidance/latest/standards/plan.md" with { type: "text" }
import latestWritingStandard from "../guidance/latest/standards/writing.md" with { type: "text" }

/** A role (a responsibility), a procedure (how to approach a problem) or a standard (what good work looks like). */
export type Kind = "role" | "procedure" | "standard"
export const KINDS: readonly Kind[] = ["role", "procedure", "standard"]

export type WorkflowName = NonNullable<GuidanceSpec["workflow"]>
export const WORKFLOWS: readonly WorkflowName[] = ["default", "latest"]

export interface Document {
  readonly kind: Kind
  readonly name: string
  readonly text: string
  /** Where the text comes from, in the source tree. */
  readonly file: string
}

const doc = (workflow: WorkflowName, kind: Kind, name: string, text: string): Document => ({ kind, name, text, file: `ts/packages/workflow/guidance/${workflow}/${kind}s/${name}.md` })

const DEFAULT_DOCUMENTS: readonly Document[] = [
  doc("default", "role", "planner", defaultPlannerRole),
  doc("default", "role", "lead", defaultLeadRole),
  doc("default", "role", "implementer", defaultImplementerRole),
  doc("default", "role", "reviewer", defaultReviewerRole),
  doc("default", "role", "gardener", defaultGardenerRole),
  doc("default", "procedure", "planning", defaultPlanning),
  doc("default", "procedure", "lead", defaultLead),
  doc("default", "procedure", "implementation", defaultImplementation),
  doc("default", "procedure", "review", defaultReview),
  doc("default", "procedure", "checkpoint", defaultCheckpoint),
  doc("default", "procedure", "garden", defaultGarden),
  doc("default", "procedure", "backlog", defaultBacklog),
  doc("default", "procedure", "readiness", defaultReadiness),
  doc("default", "standard", "engineering", defaultEngineeringStandard),
]

/** `latest`'s own documents. One at the address of a default document replaces it. */
const LATEST_DOCUMENTS: readonly Document[] = [
  doc("latest", "role", "product-manager", latestProductManagerRole),
  doc("latest", "procedure", "planning", latestPlanning),
  doc("latest", "procedure", "lead", latestLead),
  doc("latest", "procedure", "implementation", latestImplementation),
  doc("latest", "procedure", "review", latestReview),
  doc("latest", "procedure", "design-first-review", latestDesignFirstReview),
  doc("latest", "procedure", "checkpoint", latestCheckpoint),
  doc("latest", "procedure", "garden", latestGarden),
  doc("latest", "procedure", "backlog", latestBacklog),
  doc("latest", "standard", "plan", latestPlanStandard),
  doc("latest", "standard", "writing", latestWritingStandard),
]

/** The procedure with a role's tracked steps, in either workflow: what a reader of the role alone is still missing in a project. */
export const PROCEDURES: Readonly<Record<string, string>> = {
  "role/planner": "procedure/planning",
  "role/lead": "procedure/lead",
  "role/implementer": "procedure/implementation",
  "role/reviewer": "procedure/review",
  "role/gardener": "procedure/garden",
}

/**
 * Where a caller's work points it, by the seat it holds: the documents a
 * command names after it acts, and `status` beside each role. `unassigned`
 * is a thread holding nothing, which can still ask for a role; gardening is
 * one of those, since no command makes a gardener.
 *
 * A reviewer is not sent to `role/reviewer`. Its procedure holds the scales
 * the evals tested, and the one passage tried beside them cost half the known
 * defects found (docs/product/agent-factory.md, section 6), so the role waits
 * on demand until a comparison supports it (atelier-0tvd).
 */
export type Seat = "implementer" | "reviewer" | "lead" | "planner" | "unassigned"

export const SEATS: Readonly<Record<WorkflowName, Readonly<Record<Seat, readonly string[]>>>> = {
  default: {
    implementer: ["role/implementer", "procedure/implementation"],
    reviewer: ["procedure/review"],
    lead: ["role/lead", "procedure/lead"],
    planner: ["role/planner", "procedure/planning"],
    unassigned: ["role/planner", "procedure/planning", "procedure/backlog", "role/gardener", "procedure/garden"],
  },
  latest: {
    implementer: ["role/implementer", "procedure/implementation"],
    reviewer: ["procedure/review", "procedure/design-first-review"],
    lead: ["role/lead", "procedure/lead"],
    planner: ["role/planner", "procedure/planning", "standard/plan"],
    unassigned: ["role/planner", "procedure/planning", "role/product-manager", "role/gardener", "procedure/garden"],
  },
}

/** The documents a workflow serves: `latest` is `default` with its own additions and replacements. */
export function documents(workflow: WorkflowName): readonly Document[] {
  if (workflow === "default") return DEFAULT_DOCUMENTS
  const own = new Set(LATEST_DOCUMENTS.map((d) => `${d.kind}/${d.name}`))
  return [...DEFAULT_DOCUMENTS.filter((d) => !own.has(`${d.kind}/${d.name}`)), ...LATEST_DOCUMENTS]
}

const nonEmpty = (xs: readonly string[]) => xs.filter((x) => x.trim() !== "")

/** Neither workflow validates a verdict: that is a project's own to add. */
type Briefs = Required<Pick<Handlers, "review" | "plan">>

const basic: Briefs = {
  review: (t: ReviewTask): Brief => ({
    guidance: nonEmpty([t.outcome, t.goal, t.scope, "Check the change against the goal. Reproduce a claim that could fail.", t.checklist, t.report]),
  }),
  plan: (t: PlanTask): Brief => ({
    guidance: nonEmpty([t.why, t.outcome, "Agree on what success would look like before dividing up the work.", ...peers(t), t.criteria, ...t.items]),
  }),
}

/**
 * Round-1 plan reviewers share the mission's branch, so each can read the
 * other's committed review. Nothing stops it; the brief says how to stay
 * independent and to disclose it.
 */
function peers(t: PlanTask): string[] {
  if (t.round !== 1) return []
  const where = t.peers.length ? `The other round-1 review is on this branch: ${t.peers.join(", ")}.` : "The other round-1 reviewer's file will be on this branch too."
  return [`${where} Write your own assessment before you open it, and say in your Summary whether you read it before your verdict.`]
}

const latest: Briefs = {
  review: (t: ReviewTask): Brief => ({
    guidance: nonEmpty([
      t.outcome,
      t.goal,
      t.scope,
      "Before reading the implementation, describe the simplest system that would meet the goal. Which part of this change would you challenge even if it passed every test? (procedure/design-first-review)",
    ]),
    details: nonEmpty(["Check the author's evidence against your own assessment. Try to disprove the most consequential claim.", t.checklist, t.report]),
  }),
  plan: (t: PlanTask): Brief => ({
    guidance: nonEmpty([
      t.why,
      t.outcome,
      "Before you read the proposed system, write down what would have to be true for this outcome and the cheapest way to show it. (procedure/design-first-review)",
      ...peers(t),
      "Check that the plan is easy to undo: small steps, each reverted on its own. Where a step cannot be reverted (lost data, money spent, credentials, anything sent outside), it says so, and that the human is asked before it runs.",
    ]),
    details: nonEmpty(["Check your framing against the plan's own criteria.", t.criteria, "Then check whether the proposed system and its items can show them.", ...t.items]),
  }),
}

export const BUNDLED: Readonly<Record<WorkflowName, Briefs>> = { default: basic, latest }
