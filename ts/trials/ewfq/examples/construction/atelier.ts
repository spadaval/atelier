// Construction coordination project: composes the structural response requirement
// OUTSIDE the base `rfi` workflow using plain object and array spread.
import type { Project, Workflow } from "../../workflow.ts"
import { hasStructuralReply, rfi, type RfiData, type RfiStatus } from "./site.ts"

export default {
  rfi: {
    ...rfi,
    transitions: {
      ...rfi.transitions,
      designate: {
        ...rfi.transitions.designate,
        requires: [...rfi.transitions.designate.requires, hasStructuralReply],
      },
    },
  } satisfies Workflow<RfiData, RfiStatus>,
} satisfies Project
