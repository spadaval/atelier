// The two bundled workflows: their documents and their briefs. `default`
// serves the Agent Factory skill's roles and procedures from the skill's own
// files, so the installed tracker and this tool read one source until the
// cutover. `latest` adds what is being tried, and a project opts into it.
// `role/implementer` is the perspective alone, which reads the same with or
// without a project. The skill's implementer file, whose steps need a tracked
// item, is served at `procedure/implementation`. The other roles follow
// (atelier-9lf6).
import type { Brief, Extension, Kind, PlanTask, ReviewTask } from "./api.ts"
import implementer from "../guidance/default/roles/implementer.md" with { type: "text" }
import implementation from "../../../../skills/agent-factory/roles/implementer.md" with { type: "text" }
import reviewer from "../../../../skills/agent-factory/roles/reviewer.md" with { type: "text" }
import lead from "../../../../skills/agent-factory/roles/lead.md" with { type: "text" }
import planner from "../../../../skills/agent-factory/roles/planner.md" with { type: "text" }
import garden from "../../../../skills/agent-factory/procedures/garden.md" with { type: "text" }
import checkpoint from "../../../../skills/agent-factory/procedures/checkpoint.md" with { type: "text" }
import backlog from "../../../../skills/agent-factory/procedures/backlog.md" with { type: "text" }
import readiness from "../../../../skills/agent-factory/procedures/readiness.md" with { type: "text" }
import latestImplementation from "../guidance/latest/roles/implementer.md" with { type: "text" }
import latestReviewer from "../guidance/latest/roles/reviewer.md" with { type: "text" }
import latestLead from "../guidance/latest/roles/lead.md" with { type: "text" }
import latestPlanner from "../guidance/latest/roles/planner.md" with { type: "text" }
import productManager from "../guidance/latest/roles/product-manager.md" with { type: "text" }
import gardener from "../guidance/latest/roles/gardener.md" with { type: "text" }
import planning from "../guidance/latest/procedures/planning.md" with { type: "text" }
import designFirst from "../guidance/latest/procedures/design-first-review.md" with { type: "text" }
import latestCheckpoint from "../guidance/latest/procedures/checkpoint.md" with { type: "text" }
import latestGarden from "../guidance/latest/procedures/garden.md" with { type: "text" }
import latestBacklog from "../guidance/latest/procedures/backlog.md" with { type: "text" }
import planStandard from "../guidance/latest/standards/plan.md" with { type: "text" }
import writing from "../guidance/latest/standards/writing.md" with { type: "text" }

export type WorkflowName = "default" | "latest"
export const WORKFLOWS: readonly WorkflowName[] = ["default", "latest"]

export interface Document {
  readonly kind: Kind
  readonly name: string
  readonly text: string
  /** Where the text comes from, in the source tree. */
  readonly file: string
}

const doc = (kind: Kind, name: string, text: string, file: string): Document => ({ kind, name, text, file })
const skill = (kind: Kind, dir: string, name: string, text: string) => doc(kind, name, text, `skills/agent-factory/${dir}/${name}.md`)

const DEFAULT_DOCUMENTS: readonly Document[] = [
  doc("role", "implementer", implementer, "ts/packages/workflow/guidance/default/roles/implementer.md"),
  skill("role", "roles", "reviewer", reviewer),
  skill("role", "roles", "lead", lead),
  skill("role", "roles", "planner", planner),
  doc("procedure", "implementation", implementation, "skills/agent-factory/roles/implementer.md"),
  skill("procedure", "procedures", "garden", garden),
  skill("procedure", "procedures", "checkpoint", checkpoint),
  skill("procedure", "procedures", "backlog", backlog),
  skill("procedure", "procedures", "readiness", readiness),
]

const own = (kind: Kind, name: string, text: string) => doc(kind, name, text, `ts/packages/workflow/guidance/latest/${kind}s/${name}.md`)

/** `latest`'s own documents. One at the address of a default document replaces it. */
const LATEST_DOCUMENTS: readonly Document[] = [
  // The skill's implementer and reviewer name the Rust tool's commands, which it keeps until hosts install this build (atelier-zmho).
  // `role/implementer` is the default's: nothing in it depends on the workflow.
  doc("procedure", "implementation", latestImplementation, "ts/packages/workflow/guidance/latest/roles/implementer.md"),
  own("role", "reviewer", latestReviewer),
  own("role", "lead", latestLead),
  own("role", "planner", latestPlanner),
  own("role", "product-manager", productManager),
  own("role", "gardener", gardener),
  own("procedure", "planning", planning),
  own("procedure", "design-first-review", designFirst),
  own("procedure", "checkpoint", latestCheckpoint),
  own("procedure", "garden", latestGarden),
  own("procedure", "backlog", latestBacklog),
  own("standard", "plan", planStandard),
  own("standard", "writing", writing),
]

/**
 * Where a caller's work points it, by the seat it holds: the documents a
 * command names after it acts, and `status` beside each role. `unassigned`
 * is a thread holding nothing, which can still ask for a role.
 */
export type Seat = "implementer" | "reviewer" | "lead" | "planner" | "unassigned"

export const SEATS: Readonly<Record<WorkflowName, Readonly<Record<Seat, readonly string[]>>>> = {
  default: {
    implementer: ["role/implementer", "procedure/implementation"],
    reviewer: ["role/reviewer"],
    lead: ["role/lead", "procedure/checkpoint"],
    planner: ["role/planner"],
    unassigned: ["role/planner", "procedure/backlog", "procedure/garden"],
  },
  latest: {
    implementer: ["role/implementer", "procedure/implementation"],
    reviewer: ["role/reviewer", "procedure/design-first-review"],
    lead: ["role/lead", "procedure/checkpoint"],
    planner: ["role/planner", "procedure/planning", "standard/plan"],
    unassigned: ["role/planner", "role/product-manager", "role/gardener"],
  },
}

/** The documents a workflow serves: `latest` is `default` with its own additions and replacements. */
export function documents(workflow: WorkflowName): readonly Document[] {
  if (workflow === "default") return DEFAULT_DOCUMENTS
  const own = new Set(LATEST_DOCUMENTS.map((d) => `${d.kind}/${d.name}`))
  return [...DEFAULT_DOCUMENTS.filter((d) => !own.has(`${d.kind}/${d.name}`)), ...LATEST_DOCUMENTS]
}

const nonEmpty = (xs: readonly string[]) => xs.filter((x) => x.trim() !== "")

const basic: Extension = {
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

const latest: Extension = {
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

export const BUNDLED: Readonly<Record<WorkflowName, Extension>> = { default: basic, latest }
