// Focused tests for the reusable opt-in `program` workflow and linked
// `question`, `experiment`, and `decision` workflows exported from `@atelier/workflows`.
import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  abandonProgramExperiment,
  addProgramMission,
  answerProgramQuestion,
  completeProgramExperiment,
  concludeProgram,
  extendWorkflow,
  formatProgramBody,
  inspectProject,
  inspectWorkflow,
  isWorkflowRefusalError,
  newProgram,
  newProgramDecision,
  newProgramExperiment,
  newProgramQuestion,
  openProject,
  pauseProgram,
  program,
  ProgramData,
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
  validateProjectDefinition,
  WorkflowRefusalError,
} from "../src/index.ts"

const tempDirs: string[] = []
function makeTempDir(prefix = "atelier-program-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function expectRefusal(fn: () => unknown): WorkflowRefusalError {
  try {
    fn()
  } catch (err) {
    if (isWorkflowRefusalError(err)) return err
    throw err
  }
  throw new Error("Expected WorkflowRefusalError, but operation succeeded.")
}

describe("program workflow definition and static inspection", () => {
  test("exports plain workflow objects with expected states, terminal concluded, and schema fields", () => {
    validateProjectDefinition({ workflows: programWorkflows })
    for (const wf of Object.values(programWorkflows)) {
      expect(Object.getPrototypeOf(wf)).toBe(Object.prototype)
    }

    const inspected = inspectWorkflow(program)
    expect(inspected.id).toBe("program")
    expect(inspected.initial).toBe("active")
    expect(inspected.states.map((s) => s.id)).toEqual(["active", "paused", "concluded"])
    expect(inspected.completeStates).toEqual(["concluded"])
    expect(inspected.graph.terminalStates).toEqual(["concluded"])
    expect(inspected.graph.unreachableStates).toEqual([])
    expect(inspected.schemaFields.map((f) => f.name)).toEqual([
      "title",
      "direction",
      "currentFocus",
      "rationale",
      "outcome",
      "missions",
    ])
    expect(inspected.states.find((s) => s.id === "concluded")?.hasRefinedSchema).toBe(true)

    const proj = inspectProject({ workflows: programWorkflows })
    expect(Object.keys(proj.workflows)).toEqual(["program", "question", "experiment", "decision"])
    expect(proj.workflows.question?.initial).toBe("open")
    expect(proj.workflows.question?.graph.terminalStates).toEqual(["retired"])
    expect(proj.workflows.experiment?.initial).toBe("planned")
    expect([...(proj.workflows.experiment?.graph.terminalStates ?? [])].sort()).toEqual([
      "abandoned",
      "completed",
    ])
    expect(proj.workflows.decision?.initial).toBe("proposed")
    expect(proj.workflows.decision?.graph.terminalStates).toEqual(["superseded"])
  })
})

describe("resuming a program with invalid records", () => {
  test("a moved question invalidates its old program's links, without blocking the new one", () => {
    const store = openProject({ root: makeTempDir(), workflows: programWorkflows })
    for (const id of ["prog-a", "prog-b"]) store.create("program", { id, data: newProgram(id) })
    store.create("question", { id: "q-a", data: newProgramQuestion("prog-a", "Is it faster?") })
    store.create("experiment", {
      id: "exp-a",
      data: newProgramExperiment("prog-a", "Measure", "Faster", { questionId: "q-a" }),
    })
    startProgramExperiment(store, "exp-a")
    completeProgramExperiment(store, "exp-a", "Faster", ["timings"])
    store.create("decision", {
      id: "dec-a",
      data: newProgramDecision("prog-a", "Adopt", { questionId: "q-a", experimentIds: ["exp-a"] }),
    })
    recordProgramDecision(store, "dec-a", "Adopt for speed")
    store.update("q-a", { programId: "prog-b" })

    const err = expectRefusal(() => programSnapshot(store, "prog-a"))
    expect(["exp-a", "dec-a"]).toContain(err.itemId)
    expect(err.problems[0]?.kind).toBe("invariant_failed")
    expect(programSnapshot(store, "prog-b")?.questions.map(q => q.id)).toEqual(["q-a"])
    expect(programSnapshot(store.view(), "prog-a")?.experiments).toEqual([])
  })

  test("a malformed program is distinguishable from a missing one", () => {
    const store = openProject({ root: makeTempDir(), workflows: programWorkflows })
    store.create("program", { id: "broken", data: newProgram("Broken") })
    writeFileSync(store.itemPath("broken"), "bad: [")
    expect(expectRefusal(() => programSnapshot(store, "broken")).itemId).toBe("broken")
    expect(programSnapshot(store, "missing")).toBeUndefined()
  })
})

describe("program lifecycle, YAML+Markdown persistence, and invalid transitions", () => {
  test("creates, updates focus and cross-repo missions, pauses, resumes across fresh store instances, and concludes", () => {
    const root = makeTempDir()
    let tick = 0
    const now = () => `2026-12-17T01:0${++tick}:00.000Z`

    // Session 1: create program with charter + evolving understanding and cross-repo mission refs.
    const s1 = openProject({ root, workflows: { program }, actor: "session:one", now })
    const initialBody = formatProgramBody({
      charter: "Explore cross-repo schema migration patterns without authorizing implementation work yet.",
      understanding: "Hypothesis: dual-write adapters can decouple release cadence across repos.",
    })
    const created = s1.create("program", {
      id: "prog-schema",
      data: newProgram("Cross-repo schema evolution", {
        direction: "Identify low-risk migration patterns spanning services",
        currentFocus: "Survey existing payload contracts in repo-a and repo-b",
        missions: [{ repo: "org/repo-a", id: "m-101", note: "Initial inventory" }],
      }),
      body: initialBody,
    })

    expect(created.id).toBe("prog-schema")
    expect(created.type).toBe("program")
    expect(created.status).toBe("active")
    expect(created.data.outcome).toBeNull()
    expect(created.data.missions).toEqual([{ repo: "org/repo-a", id: "m-101", note: "Initial inventory" }])
    expect(created.body).toContain("## Charter")
    expect(created.body).toContain("## Evolving Understanding")

    // Verify YAML + Markdown files persisted under `.atelier/work/prog-schema/`.
    expect(existsSync(s1.itemPath("prog-schema"))).toBe(true)
    expect(existsSync(s1.bodyPath("prog-schema"))).toBe(true)
    const rawYaml = readFileSync(s1.itemPath("prog-schema"), "utf8")
    expect(rawYaml).toContain("type: program")
    expect(rawYaml).toContain("status: active")
    expect(rawYaml).toContain("repo: org/repo-a")

    // Update focus and add/deduplicate cross-repo mission references.
    updateProgramFocus(s1, "prog-schema", {
      currentFocus: "Compare versioning headers across org/repo-a and org/repo-b",
      note: "Refined focus after initial read",
    })
    addProgramMission(s1, "prog-schema", { repo: "org/repo-b", id: "m-204" })
    addProgramMission(s1, "prog-schema", {
      repo: "org/repo-a",
      id: "m-101",
      note: "Updated: inventory complete",
    })

    // Pause before ending session 1.
    const paused = pauseProgram(s1, "prog-schema", "Waiting for trace samples from repo-b")
    expect(paused.status).toBe("paused")
    expect(paused.data.rationale).toBe("Waiting for trace samples from repo-b")
    expect(paused.data.missions).toEqual([
      { repo: "org/repo-a", id: "m-101", note: "Updated: inventory complete" },
      { repo: "org/repo-b", id: "m-204" },
    ])

    // Session 2: reopen store from disk cleanly and resume.
    const s2 = openProject({ root, workflows: { program }, actor: "session:two", now })
    const snapBeforeResume = programSnapshot(s2, "prog-schema")
    expect(snapBeforeResume).toBeDefined()
    expect(snapBeforeResume?.program.status).toBe("paused")
    expect(snapBeforeResume?.questions).toEqual([])
    expect(snapBeforeResume?.experiments).toEqual([])
    expect(snapBeforeResume?.decisions).toEqual([])

    const resumedBody = formatProgramBody({
      charter: "Explore cross-repo schema migration patterns without authorizing implementation work yet.",
      understanding:
        "Trace samples confirmed 98% of payloads already carry schema versions; dual-write is only needed on two endpoints.",
    })
    const resumed = resumeProgram(s2, "prog-schema", {
      rationale: "Trace samples arrived from repo-b",
      currentFocus: "Validate backward compatibility on the two unversioned endpoints",
      body: resumedBody,
    })
    expect(resumed.status).toBe("active")
    expect(resumed.data.rationale).toBe("Trace samples arrived from repo-b")
    expect(resumed.data.currentFocus).toBe(
      "Validate backward compatibility on the two unversioned endpoints",
    )
    expect(resumed.body).toContain("98% of payloads")

    // Conclude with required outcome and rationale.
    const done = concludeProgram(
      s2,
      "prog-schema",
      "Ready to plan separate scoped missions for org/repo-a and org/repo-b",
      { rationale: "Uncertainties resolved with trace evidence" },
    )
    expect(done.status).toBe("concluded")
    expect(done.data.outcome).toBe(
      "Ready to plan separate scoped missions for org/repo-a and org/repo-b",
    )
    expect(done.data.rationale).toBe("Uncertainties resolved with trace evidence")

    // Session 3: reopen and confirm history + Markdown persistence survived.
    const s3 = openProject({ root, workflows: { program }, actor: "session:three", now })
    const reread = s3.read(program, "prog-schema")
    expect(reread?.status).toBe("concluded")
    expect(reread?.body).toContain("98% of payloads")
    expect(reread?.history.map((h) => `${h.action}:${h.from ?? ""}->${h.to ?? h.status ?? ""}`)).toEqual([
      "create:->active",
      "update:->active",
      "update:->active",
      "update:->active",
      "transition:active->paused",
      "transition:paused->active",
      "transition:active->concluded",
    ])
  })

  test("allows concluding directly from paused state when outcome is provided", () => {
    const root = makeTempDir()
    const store = openProject({ root, workflows: { program }, actor: "explorer:1" })
    store.create("program", { id: "prog-stop", data: newProgram("Paused-then-concluded") })
    pauseProgram(store, "prog-stop", "Blocked on external platform decision")

    const concluded = concludeProgram(
      store,
      "prog-stop",
      "Closed without follow-up mission because upstream deprecated the API",
    )
    expect(concluded.status).toBe("concluded")
    expect(concluded.data.outcome).toContain("deprecated the API")
  })

  test("refuses invalid transitions, missing/blank conclusion outcomes, self-loops, and blank mission refs", () => {
    const root = makeTempDir()
    const store = openProject({ root, workflows: { program }, actor: "explorer:1" })
    store.create("program", { id: "prog-guard", data: newProgram("Guard rails") })

    // Concluding from active without outcome is refused by ConcludedProgramData.
    const noOutcomeActive = expectRefusal(() =>
      store.transition("prog-guard", program.states.concluded),
    )
    expect(noOutcomeActive.failedConditions.some((c) => c.kind === "state_schema")).toBe(true)
    expect(store.read(program, "prog-guard")?.status).toBe("active")

    // Blank outcome is refused.
    const blankOutcome = expectRefusal(() => concludeProgram(store, "prog-guard", "   "))
    expect(blankOutcome.failedConditions.some((c) => c.kind === "schema" || c.kind === "state_schema")).toBe(true)

    // Self-loop active -> active is refused.
    const selfLoop = expectRefusal(() => store.transition("prog-guard", program.states.active))
    expect(selfLoop.failedConditions.some((c) => c.kind === "self_loop")).toBe(true)

    // Blank cross-repo mission fields are refused without mutating disk.
    const badMission = expectRefusal(() =>
      addProgramMission(store, "prog-guard", { repo: "   ", id: "m-1" }),
    )
    expect(badMission.failedConditions.some((c) => c.kind === "schema")).toBe(true)

    // Concluding from paused without outcome is also refused.
    pauseProgram(store, "prog-guard", "Pausing to check conclusion guard")
    const noOutcomePaused = expectRefusal(() =>
      store.transition("prog-guard", program.states.concluded),
    )
    expect(noOutcomePaused.failedConditions.some((c) => c.kind === "state_schema")).toBe(true)
    expect(store.read(program, "prog-guard")?.status).toBe("paused")

    // Once concluded, terminal state refuses both resume (-> active) and pause (-> paused).
    concludeProgram(store, "prog-guard", "Exploration complete")
    const resumeAfterConclude = expectRefusal(() =>
      resumeProgram(store, "prog-guard", { rationale: "Trying to reopen terminal program" }),
    )
    expect(resumeAfterConclude.failedConditions.some((c) => c.kind === "no_matching_transition")).toBe(true)

    const pauseAfterConclude = expectRefusal(() =>
      pauseProgram(store, "prog-guard", "Trying to pause terminal program"),
    )
    expect(pauseAfterConclude.failedConditions.some((c) => c.kind === "no_matching_transition")).toBe(true)
    expect(store.read(program, "prog-guard")?.status).toBe("concluded")
  })
})

describe("linked questions, experiments, and decisions", () => {
  test("tracks linked questions, experiments, and decisions with evidence, outcomes, superseding, and snapshots", () => {
    const root = makeTempDir()
    const store = openProject({ root, workflows: { ...programWorkflows }, actor: "explorer:1" })

    const prog = store.create("program", {
      id: "prog-cache",
      data: newProgram("Distributed cache exploration", {
        direction: "Evaluate local vs shared build cache trade-offs",
      }),
    })

    // Linked question: open -> answered -> open (reopen) -> answered.
    const q1 = store.create("question", {
      id: "q-hit-rate",
      data: newProgramQuestion(prog.id, "Does a shared cache exceed 70% hit rate on CI branches?"),
    })
    const q2 = store.create("question", {
      id: "q-obsolete",
      data: newProgramQuestion(prog.id, "Should we run a custom NFS mount?"),
    })
    retireProgramQuestion(store, q2.id, "Retired: object storage is available everywhere")

    // Linked experiment: planned -> running -> completed (requires evidence + outcome).
    const exp = store.create("experiment", {
      id: "exp-replay",
      data: newProgramExperiment(
        prog.id,
        "Replay 50 recent builds against shared cache",
        "Hit rate exceeds 70% across feature branches",
        { questionId: q1.id },
      ),
    })
    startProgramExperiment(store, exp.id)
    const expDone = completeProgramExperiment(
      store,
      exp.id,
      "Measured 78% hit rate across 50 builds",
      ["replay-report: hits=39/50 (78%)"],
    )
    expect(expDone.status).toBe("completed")
    expect(expDone.data.evidence).toEqual(["replay-report: hits=39/50 (78%)"])

    // Answer, reopen, and re-answer question.
    const answered1 = answerProgramQuestion(store, q1.id, "Yes, 78% on replay", {
      evidence: [exp.id],
    })
    expect(answered1.status).toBe("answered")
    const reopened = reopenProgramQuestion(store, q1.id, { note: "Checking cold-branch outlier" })
    expect(reopened.status).toBe("open")
    expect(reopened.data.outcome).toBeNull()
    expect(reopened.data.evidence).toEqual([exp.id])
    const answered2 = answerProgramQuestion(store, q1.id, "Yes, 74% including cold branches", {
      evidence: ["cold-branch-check: 74%"],
    })
    expect(answered2.status).toBe("answered")
    expect(answered2.data.evidence).toEqual([exp.id, "cold-branch-check: 74%"])

    // Linked decisions: proposed -> decided -> superseded by newer decision.
    const dec1 = store.create("decision", {
      id: "dec-v1",
      data: newProgramDecision(prog.id, "Cache backend choice", {
        questionId: q1.id,
        experimentIds: [exp.id],
      }),
    })
    const settled1 = recordProgramDecision(store, dec1.id, "Use shared object-store cache")
    expect(settled1.status).toBe("decided")

    const dec2 = store.create("decision", {
      id: "dec-v2",
      data: newProgramDecision(prog.id, "Cache backend choice (revised)", {
        questionId: q1.id,
        evidence: ["cost-estimate: hybrid tier cuts egress 60%"],
      }),
    })
    recordProgramDecision(store, dec2.id, "Use local SSD cache backed by shared object store")
    const superseded = supersedeProgramDecision(store, dec1.id, { supersededBy: dec2.id })
    expect(superseded.status).toBe("superseded")
    expect(superseded.data.outcome).toBe("Use shared object-store cache")
    expect(superseded.data.supersededBy).toBe(dec2.id)

    // Abandoned experiment from planned state.
    const exp2 = store.create("experiment", {
      id: "exp-skipped",
      data: newProgramExperiment(prog.id, "Test NFS mount", "NFS lowers p99 latency"),
    })
    const abandoned = abandonProgramExperiment(
      store,
      exp2.id,
      "Abandoned after retiring NFS question",
    )
    expect(abandoned.status).toBe("abandoned")

    // Concluding the parent program keeps all linked items valid on fresh reopen.
    concludeProgram(store, prog.id, "Adopt hybrid cache design in follow-up missions")
    const reopenedStore = openProject({ root, workflows: { ...programWorkflows }, actor: "explorer:2" })
    expect(reopenedStore.problems()).toEqual([])
    const snap = programSnapshot(reopenedStore, prog.id)
    expect(snap?.program.status).toBe("concluded")
    expect(snap?.questions.map((q) => `${q.id}:${q.status}`)).toEqual([
      "q-hit-rate:answered",
      "q-obsolete:retired",
    ])
    expect(snap?.experiments.map((e) => `${e.id}:${e.status}`)).toEqual([
      "exp-replay:completed",
      "exp-skipped:abandoned",
    ])
    expect(snap?.decisions.map((d) => `${d.id}:${d.status}`)).toEqual([
      "dec-v1:superseded",
      "dec-v2:decided",
    ])
  })

  test("enforces link integrity, evidence/outcome requirements, and terminal states on linked items", () => {
    const root = makeTempDir()
    const store = openProject({ root, workflows: { ...programWorkflows }, actor: "explorer:1" })
    store.create("program", { id: "prog-a", data: newProgram("Program A") })
    store.create("program", { id: "prog-b", data: newProgram("Program B") })
    const qB = store.create("question", {
      id: "q-b",
      data: newProgramQuestion("prog-b", "Question in B"),
    })
    const expB = store.create("experiment", {
      id: "exp-b",
      data: newProgramExperiment("prog-b", "Exp in B", "Hypothesis B"),
    })

    // Dangling programId refused.
    const danglingQ = expectRefusal(() =>
      store.create("question", {
        id: "q-orphan",
        data: newProgramQuestion("prog-missing", "Orphan question"),
      }),
    )
    expect(danglingQ.failedConditions.some((c) => c.kind === "invariant")).toBe(true)

    // Cross-program questionId on experiment refused.
    const crossProgExp = expectRefusal(() =>
      store.create("experiment", {
        id: "exp-cross",
        data: newProgramExperiment("prog-a", "Cross-linked", "Should fail", {
          questionId: qB.id,
        }),
      }),
    )
    expect(crossProgExp.failedConditions.some((c) => c.kind === "invariant")).toBe(true)

    // Cross-program experimentIds on decision refused.
    const crossProgDec = expectRefusal(() =>
      store.create("decision", {
        id: "dec-cross",
        data: newProgramDecision("prog-a", "Cross-linked decision", {
          experimentIds: [expB.id],
        }),
      }),
    )
    expect(crossProgDec.failedConditions.some((c) => c.kind === "invariant")).toBe(true)

    // Experiment cannot jump directly planned -> completed, and cannot complete without evidence.
    const expA = store.create("experiment", {
      id: "exp-a",
      data: newProgramExperiment("prog-a", "Spike A", "Hypothesis A"),
    })
    const skipRunning = expectRefusal(() =>
      completeProgramExperiment(store, expA.id, "Premature completion", ["obs-1"]),
    )
    expect(skipRunning.failedConditions.some((c) => c.kind === "no_matching_transition")).toBe(true)

    startProgramExperiment(store, expA.id)
    const noEvidence = expectRefusal(() =>
      completeProgramExperiment(store, expA.id, "Outcome without evidence", []),
    )
    expect(noEvidence.failedConditions.some((c) => c.kind === "state_schema")).toBe(true)

    completeProgramExperiment(store, expA.id, "Verified", ["metric: 12ms"])
    const rerunCompleted = expectRefusal(() => startProgramExperiment(store, expA.id))
    expect(rerunCompleted.failedConditions.some((c) => c.kind === "no_matching_transition")).toBe(true)

    // Decision cannot settle without outcome or without evidence/experimentIds, and cannot self-supersede.
    const decBadRef = expectRefusal(() =>
      store.create("decision", {
        id: "dec-bad-ref",
        data: newProgramDecision("prog-a", "Invalid supersededBy", {
          supersededBy: "dec-nonexistent",
        }),
      }),
    )
    expect(decBadRef.failedConditions.some((c) => c.kind === "invariant")).toBe(true)

    const decA = store.create("decision", {
      id: "dec-a",
      data: newProgramDecision("prog-a", "Decision A"),
    })
    const noBacking = expectRefusal(() => recordProgramDecision(store, decA.id, "Unbacked choice"))
    expect(noBacking.failedConditions.some((c) => c.kind === "invariant")).toBe(true)

    // Pre-recorded experiment evidence is preserved when completing without passing extra evidence.
    const expPre = store.create("experiment", {
      id: "exp-pre",
      data: newProgramExperiment("prog-a", "Pre-recorded evidence spike", "Hypothesis"),
    })
    startProgramExperiment(store, expPre.id)
    store.update(expPre.id, { evidence: ["trace: pre-recorded"] })
    const expPreDone = completeProgramExperiment(store, expPre.id, "Confirmed with prior evidence")
    expect(expPreDone.status).toBe("completed")
    expect(expPreDone.data.evidence).toEqual(["trace: pre-recorded"])

    // updateProgramFocus refuses a non-program ID even on body-only updates.
    const wrongTypeFocus = expectRefusal(() =>
      updateProgramFocus(store, qB.id, { body: "Should not overwrite question body" }),
    )
    expect(wrongTypeFocus.failedConditions.some((c) => c.kind === "unknown_workflow")).toBe(true)

    recordProgramDecision(store, decA.id, "Backed choice", { evidence: ["trace-1"] })
    const selfSupersede = expectRefusal(() =>
      supersedeProgramDecision(store, decA.id, { supersededBy: decA.id }),
    )
    expect(selfSupersede.failedConditions.some((c) => c.kind === "invariant")).toBe(true)

    supersedeProgramDecision(store, decA.id)
    const redecideSuperseded = expectRefusal(() =>
      recordProgramDecision(store, decA.id, "Cannot revert terminal superseded decision"),
    )
    expect(redecideSuperseded.failedConditions.some((c) => c.kind === "no_matching_transition")).toBe(true)
  })

  test("supports extending program via extendWorkflow while keeping linked workflows compatible", () => {
    const root = makeTempDir()
    const { active, paused } = program.states
    const customProgram = extendWorkflow(program, {
      description: "Extended program requiring a direction before pausing.",
      updateTransitions: [
        {
          from: active,
          to: paused,
          appendRequires: ({ item }) => item.data.direction !== null,
        },
      ],
    })

    const store = openProject({
      root,
      workflows: {
        program: customProgram,
        question: programQuestion,
      },
      actor: "explorer:1",
    })

    store.create("program", { id: "prog-ext", data: newProgram("Extended program") })
    store.create("question", {
      id: "q-ext",
      data: newProgramQuestion("prog-ext", "Works with extended program?"),
    })

    // Extended transition guard blocks pause until direction is set.
    const blocked = expectRefusal(() => pauseProgram(store, "prog-ext", "Need direction first"))
    expect(blocked.failedConditions.some((c) => c.kind === "requires")).toBe(true)

    updateProgramFocus(store, "prog-ext", { direction: "Explore extension ergonomics" })
    const pausedItem = pauseProgram(store, "prog-ext", "Direction recorded; pausing now")
    expect(pausedItem.status).toBe("paused")
    expect(store.read(ProgramData, "prog-ext")?.status).toBe("paused")
    expect(programSnapshot(store, "prog-ext")?.questions.map((q) => q.id)).toEqual(["q-ext"])
  })
})
