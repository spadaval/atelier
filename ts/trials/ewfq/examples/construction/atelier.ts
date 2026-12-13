// Construction coordination project: composes the structural response requirement
// and actor-to-discipline mapping OUTSIDE the base `rfi` workflow using plain
// object and array spread.
import type { Project, Workflow } from "../../workflow.ts"
import {
  actorMatchesDiscipline,
  hasStructuralReply,
  rfi,
  type RfiData,
  type RfiStatus,
  type SpecialistDisciplines,
} from "./site.ts"

/**
 * Project fixture mapping specialist actors to their disciplines.
 * Models actor roles in a fixture and makes no claim to authenticate people.
 */
export const specialistDisciplines: SpecialistDisciplines = {
  "specialist:mep": "mep",
  "specialist:structural": "structural",
}

export default {
  rfi: {
    ...rfi,
    transitions: {
      ...rfi.transitions,
      reply: {
        ...rfi.transitions.reply,
        validate: [
          ...rfi.transitions.reply.validate,
          actorMatchesDiscipline(specialistDisciplines),
        ],
      },
      designate: {
        ...rfi.transitions.designate,
        requires: [
          ...rfi.transitions.designate.requires,
          hasStructuralReply(specialistDisciplines),
        ],
      },
    },
  } satisfies Workflow<RfiData, RfiStatus>,
} satisfies Project
