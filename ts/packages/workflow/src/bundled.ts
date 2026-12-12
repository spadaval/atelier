// The two bundled workflows: their documents and their briefs. `default`
// serves the Agent Factory skill's roles and procedures from the skill's own
// files, so the installed tracker and this tool read one source until the
// cutover. `latest` adds what is being tried, and a project opts into it.
import type { Brief, Extension, Kind, PlanTask, ReviewTask } from "./api.ts"
import implementer from "../../../../skills/agent-factory/roles/implementer.md" with { type: "text" }
import reviewer from "../../../../skills/agent-factory/roles/reviewer.md" with { type: "text" }
import lead from "../../../../skills/agent-factory/roles/lead.md" with { type: "text" }
import planner from "../../../../skills/agent-factory/roles/planner.md" with { type: "text" }
import garden from "../../../../skills/agent-factory/procedures/garden.md" with { type: "text" }
import checkpoint from "../../../../skills/agent-factory/procedures/checkpoint.md" with { type: "text" }
import backlog from "../../../../skills/agent-factory/procedures/backlog.md" with { type: "text" }
import readiness from "../../../../skills/agent-factory/procedures/readiness.md" with { type: "text" }
import designFirst from "../guidance/latest/procedures/design-first-review.md" with { type: "text" }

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
  skill("role", "roles", "implementer", implementer),
  skill("role", "roles", "reviewer", reviewer),
  skill("role", "roles", "lead", lead),
  skill("role", "roles", "planner", planner),
  skill("procedure", "procedures", "garden", garden),
  skill("procedure", "procedures", "checkpoint", checkpoint),
  skill("procedure", "procedures", "backlog", backlog),
  skill("procedure", "procedures", "readiness", readiness),
]

const LATEST_DOCUMENTS: readonly Document[] = [
  doc("procedure", "design-first-review", designFirst, "ts/packages/workflow/guidance/latest/procedures/design-first-review.md"),
]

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
    guidance: nonEmpty([t.why, t.outcome, "Agree on what success would look like before dividing up the work.", t.criteria, ...t.items]),
  }),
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
      "Ask one agent to challenge the problem using current behavior, and another to find an alternative that removes work.",
      "Bring the human the first choice that changes the outcome, the evidence on both sides, and a recommendation.",
    ]),
    details: nonEmpty(["Use the existing criteria to check your framing.", t.criteria, "Only then compare the proposed system with the assignments.", ...t.items]),
  }),
}

export const BUNDLED: Readonly<Record<WorkflowName, Extension>> = { default: basic, latest }
