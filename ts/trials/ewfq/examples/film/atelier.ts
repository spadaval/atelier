// Film production project: shot review with immutable takes and exact selection.
// Try adding `takePassedQc` (from `./screening.ts`) to `select.validate` to require studio QC.
import { type Project, role, type Workflow } from "../../workflow.ts"
import {
  addTake,
  chooseTake,
  hasAnyTake,
  SelectTakeInput,
  SHOT_STATUSES,
  ShotData,
  type ShotStatus,
  SubmitTakeInput,
  takeExists,
  uniqueTakeNumber,
} from "./screening.ts"

export default {
  shot: {
    schema: ShotData,
    statuses: SHOT_STATUSES,
    initial: "review",
    transitions: {
      submitTake: {
        description: "Artist records a new take pointer (media stays in studio storage).",
        from: ["review"],
        by: role("artist"),
        input: SubmitTakeInput,
        requires: [],
        validate: [uniqueTakeNumber],
        apply: addTake,
      },
      select: {
        description: "Supervisor selects an exact take (even an earlier one) with rationale.",
        from: ["review"],
        to: "selected",
        by: role("supervisor"),
        input: SelectTakeInput,
        requires: [hasAnyTake],
        validate: [takeExists],
        apply: chooseTake,
      },
    },
  } satisfies Workflow<ShotData, ShotStatus>,
} satisfies Project
