// Minimal consumer opt-in for `@atelier/workflows`'s reusable `program`
// workflow and linked `question`, `experiment`, and `decision` workflows.
// Copy or import this in a repository's root `atelier.ts` and run via `atelier eval`.
import { defineProject } from "atelier"
import {
  abandonProgramExperiment,
  addProgramMission,
  answerProgramQuestion,
  completeProgramExperiment,
  concludeProgram,
  formatProgramBody,
  newProgram,
  newProgramDecision,
  newProgramExperiment,
  newProgramQuestion,
  pauseProgram,
  program,
  programDecision,
  programExperiment,
  programQuestion,
  programSnapshot,
  programWorkflows,
  recordProgramDecision,
  reopenProgramQuestion,
  resumeProgram,
  retireProgramQuestion,
  startProgramExperiment,
  supersedeProgramDecision,
  updateProgramFocus,
} from "@atelier/workflows"

export default defineProject({ slug: "program", base: "master", workflows: { ...programWorkflows } })

export {
  abandonProgramExperiment,
  addProgramMission,
  answerProgramQuestion,
  completeProgramExperiment,
  concludeProgram,
  formatProgramBody,
  newProgram,
  newProgramDecision,
  newProgramExperiment,
  newProgramQuestion,
  pauseProgram,
  program,
  programDecision,
  programExperiment,
  programQuestion,
  programSnapshot,
  recordProgramDecision,
  reopenProgramQuestion,
  resumeProgram,
  retireProgramQuestion,
  startProgramExperiment,
  supersedeProgramDecision,
  updateProgramFocus,
}
