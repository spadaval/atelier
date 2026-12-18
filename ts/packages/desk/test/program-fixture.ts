import {
  newProgram, newProgramQuestion, newProgramExperiment, newProgramDecision,
  openProject, pauseProgram, programWorkflows, recordProgramDecision,
} from "@atelier/workflows"
import type { Fixture } from "../../core/test/fixture.ts"

/** Use the public writers so a change in the published format reaches the contract test. */
export function publishPrograms(f: Fixture) {
  const store = openProject({ root: f.dir, workflows: programWorkflows, actor: "private-actor" })
  store.create("program", {
    id: "p-search",
    data: newProgram("Find a sample", {
      currentFocus: "Measure indexing",
      direction: "Faster search",
      missions: [{ repo: "org/catalog", id: "cat-m1", note: "private note" }],
    }),
    body: "private charter",
    note: "private history",
  })
  pauseProgram(store, "p-search", "Waiting on samples")
  store.create("question", { id: "q-time", data: newProgramQuestion("p-search", "How long?") })
  store.create("experiment", {
    id: "e-index",
    data: newProgramExperiment("p-search", "Try indexing", "Fewer scans", { questionId: "q-time" }),
  })
  store.create("decision", {
    id: "d-test",
    data: newProgramDecision("p-search", "What to measure?", { questionId: "q-time", experimentIds: ["e-index"] }),
  })
  recordProgramDecision(store, "d-test", "Measure cold starts", { evidence: ["/private/results"] })
  return f.commit("Publish search program")
}
