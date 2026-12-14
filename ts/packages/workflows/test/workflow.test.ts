// Core workflow model, runtime introspection, durable YAML persistence,
// validation, authority, in-state edits, reopen, and refusal semantics tests.
import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  DEFAULT_WORK_DIR,
  defineModel,
  defineRule,
  describePredicate,
  extendWorkflow,
  inspectProject,
  inspectWorkflow,
  isWorkflowRefusalError,
  NonBlankString,
  openProject,
  type ReadContext,
  Schema as S,
  WorkflowRefusalError,
} from "../src/index.ts"

const tempDirs: string[] = []
function makeTempDir(prefix = "atelier-wf-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}
afterEach(() => {
  for (const d of tempDirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const CheckResult = S.Struct({
  name: NonBlankString.annotate({ description: "Check name." }),
  passed: S.Boolean.annotate({ description: "Whether the check passed." }),
})

const CodeData = S.Struct({
  title: NonBlankString.annotate({ description: "Short summary of the change." }),
  blockedBy: S.Array(NonBlankString).annotate({ description: "IDs of blocking items." }),
  implementer: S.NullOr(NonBlankString).annotate({ description: "Assigned implementer." }),
  reviewer: S.NullOr(NonBlankString).annotate({ description: "Independent reviewer." }),
  reviewNote: S.NullOr(NonBlankString).annotate({ description: "Latest review explanation." }),
  verdict: S.NullOr(S.Literals(["approve", "changes"])).annotate({
    description: "Latest review verdict.",
  }),
  checks: S.Array(CheckResult).annotate({ description: "Recorded verification checks." }),
  outcome: S.NullOr(NonBlankString).annotate({ description: "Final completion summary." }),
})
type CodeData = typeof CodeData.Type

const BuildingCodeData = S.Struct({
  ...CodeData.fields,
  implementer: NonBlankString,
})
const ApprovedCodeData = S.Struct({
  ...BuildingCodeData.fields,
  reviewer: NonBlankString,
  reviewNote: NonBlankString,
  verdict: S.Literal("approve"),
})
const DoneCodeData = S.Struct({
  ...ApprovedCodeData.fields,
  outcome: NonBlankString,
})

const minPassingChecks = defineRule(
  function minPassingChecks(requiredCount: number) {
    return ({ item }: ReadContext<CodeData, string>) =>
      item.data.checks.filter((c) => c.passed).length >= requiredCount
  },
  ["requiredCount"],
)

function noUnfinishedBlockers({ item, work }: ReadContext<CodeData, string>): boolean {
  return item.data.blockedBy.every((depId) => work.get(depId)?.status === "done")
}

function onlyImplementer({ item, actor }: ReadContext<CodeData, string>): boolean {
  return item.data.implementer !== null && item.data.implementer === actor
}

function independentReviewer({ item, actor }: ReadContext<CodeData, string>): boolean {
  return item.data.implementer !== null && item.data.implementer !== actor
}

function reviewerDistinctFromImplementer({ item }: ReadContext<CodeData, string>): boolean {
  return item.data.reviewer !== null && item.data.reviewer !== item.data.implementer
}

function buildEngineeringWorkflow() {
  const model = defineModel({
    id: "code",
    description: "Engineering change requiring independent review before completion.",
    schema: CodeData,
    states: {
      open: { description: "Waiting to be claimed." },
      building: { description: "Implementer is building the change.", schema: BuildingCodeData },
      in_review: { description: "Awaiting independent review.", schema: BuildingCodeData },
      approved: {
        description: "Approved by an independent reviewer.",
        schema: ApprovedCodeData,
        invariants: [reviewerDistinctFromImplementer],
      },
      done: {
        description: "Completed with recorded outcome.",
        complete: true,
        schema: DoneCodeData,
        invariants: [reviewerDistinctFromImplementer, minPassingChecks(1)],
      },
    },
    roles: {
      dev: { description: "Developer claiming and completing work." },
      reviewer: { description: "Independent reviewer giving verdicts." },
      lead: {
        description: "Project lead allowed to reopen finished work.",
        matches: ({ actor }) => actor === "lead" || actor.startsWith("lead:"),
      },
    },
  })

  const { open, building, in_review, approved, done } = model.states
  const { dev, reviewer, lead } = model.roles

  const workflow = model.workflow({
    initial: open,
    dependencies: ({ item, work }) =>
      item.data.blockedBy.filter((depId) => work.get(depId)?.status !== "done"),
    transitions: [
      {
        from: open,
        to: building,
        description: "Claim open work once blockers are done.",
        by: dev,
        requires: noUnfinishedBlockers,
      },
      {
        from: building,
        to: in_review,
        description: "Submit built work for review.",
        by: onlyImplementer,
        requires: minPassingChecks(1),
      },
      {
        from: in_review,
        to: approved,
        description: "Approve submitted work.",
        by: reviewer,
        requires: independentReviewer,
      },
      {
        from: in_review,
        to: building,
        description: "Request changes and send back to building.",
        by: reviewer,
        requires: independentReviewer,
      },
      {
        from: approved,
        to: done,
        description: "Complete approved work once blockers are done.",
        by: dev,
        requires: [noUnfinishedBlockers, minPassingChecks(1)],
      },
      {
        from: done,
        to: open,
        description: "Reopen completed work for follow-up.",
        by: lead,
      },
    ],
  })

  return { model, workflow }
}

const baseData = (title: string, overrides: Partial<CodeData> = {}): CodeData => ({
  title,
  blockedBy: [],
  implementer: null,
  reviewer: null,
  reviewNote: null,
  verdict: null,
  checks: [],
  outcome: null,
  ...overrides,
})

describe("static inspection and predicate descriptions", () => {
  test("inspectWorkflow and inspectProject describe graph, schemas, roles, predicates, boundArgs without running predicates", () => {
    let predicateExecuted = false
    const probe = () => {
      predicateExecuted = true
      return true
    }
    const { workflow } = buildEngineeringWorkflow()
    const probed = extendWorkflow(workflow, {
      updateTransitions: [
        { from: workflow.states.open, to: workflow.states.building, appendRequires: probe },
      ],
    })

    const projInfo = inspectProject({ workflows: { code: probed } })
    expect(predicateExecuted).toBe(false)

    const info = projInfo.workflows.code!
    expect(info.id).toBe("code")
    expect(info.initial).toBe("open")
    expect(info.completeStates).toEqual(["done"])
    expect(info.schemaFields.map((f) => f.name)).toContain("title")
    expect(info.schemaFields.find((f) => f.name === "title")?.description).toBe(
      "Short summary of the change.",
    )

    const doneState = info.states.find((s) => s.id === "done")!
    expect(doneState.complete).toBe(true)
    expect(doneState.hasRefinedSchema).toBe(true)
    expect(doneState.invariants).toHaveLength(2)
    expect(doneState.invariants[1]?.predicate.status).toBe("available")
    if (doneState.invariants[1]?.predicate.status === "available") {
      expect(doneState.invariants[1].predicate.name).toBe("minPassingChecks")
      expect(doneState.invariants[1].predicate.boundArgs).toEqual({ requiredCount: 1 })
      expect(doneState.invariants[1].predicate.text).toContain("requiredCount")
    }

    const submitRow = info.transitions.find((t) => t.from === "building" && t.to === "in_review")!
    expect(submitRow.by?.predicate.status).toBe("available")
    expect(submitRow.requires[0]?.predicate.status).toBe("available")
    if (submitRow.requires[0]?.predicate.status === "available") {
      expect(submitRow.requires[0].predicate.boundArgs).toEqual({ requiredCount: 1 })
    }

    expect(info.graph.reachableStates).toEqual(["open", "building", "in_review", "approved", "done"])
    expect(info.graph.unreachableStates).toEqual([])
    expect(info.graph.cycles.length).toBeGreaterThanOrEqual(2)
    // Review loop + reopen loop are both visible in the graph analysis.
    expect(info.graph.cycles.some((c) => c.includes("building") && c.includes("in_review"))).toBe(
      true,
    )
    expect(info.graph.cycles.some((c) => c.includes("done") && c.includes("open"))).toBe(true)
  })

  test("describePredicate honestly marks native, bound, and proxied callables unavailable", () => {
    const boundFn = ((x: unknown) => Boolean(x)).bind(null)
    const boundDesc = describePredicate(boundFn)
    expect(boundDesc.status).toBe("unavailable")

    const nativeDesc = describePredicate(Boolean)
    expect(nativeDesc.status).toBe("unavailable")

    const proxied = new Proxy(() => true, {})
    const proxyDesc = describePredicate(proxied)
    expect(proxyDesc.status).toBe("unavailable")
  })
})

describe("lifecycle, review requirement, in-state edits, reopen, and refusals", () => {
  test("enforces review before completion, allows ordinary in-state edits without self-loops, supports reopen, and leaves files unchanged on refusal", () => {
    const root = makeTempDir()
    const { workflow } = buildEngineeringWorkflow()
    const { open, building, in_review, approved, done } = workflow.states

    let tick = 0
    const now = () => `2026-12-14T18:00:0${tick++}.000Z`
    const store = openProject({ root, workflows: { code: workflow }, actor: "dev:alice", now })
    const codes = store.for(workflow)

    // Create blocker and main item.
    const blocker = codes.create({
      id: "code-blocker",
      data: baseData("Prerequisite"),
      body: "## Goal\n\nShip prerequisite first.\n",
    })
    const main = codes.create({
      data: baseData("Main feature", { blockedBy: [blocker.id] }),
      body: "## Goal\n\nBuild main feature.\n",
      note: "Filed item",
    })
    expect(main.id).toMatch(/^code-[0-9a-z]{4}$/)
    expect(existsSync(join(root, DEFAULT_WORK_DIR, main.id, "item.yaml"))).toBe(true)
    expect(existsSync(join(root, DEFAULT_WORK_DIR, main.id, "body.md"))).toBe(true)

    // Inspecting main while blocker is unfinished reports blocked with live workGets evidence and writes nothing.
    const beforeInspectYaml = readFileSync(store.itemPath(main.id), "utf8")
    const insp1 = codes.inspect(main.id)!
    expect(insp1.valid).toBe(true)
    if (insp1.valid) {
      expect(insp1.dependencies).toEqual({ unfinished: [blocker.id], missing: [] })
      expect(insp1.transitions).toHaveLength(1)
      expect(insp1.transitions[0]?.status).toBe("blocked")
      const reqFail = insp1.transitions[0]?.failedConditions[0]
      expect(reqFail?.kind).toBe("requires")
      expect(reqFail?.evidence.workGets).toEqual([
        { op: "get", id: blocker.id, found: true, type: "code", status: "open" },
      ])
    }
    expect(readFileSync(store.itemPath(main.id), "utf8")).toBe(beforeInspectYaml)

    // Refused claim leaves file untouched and throws WorkflowRefusalError.
    let claimErr: unknown
    try {
      codes.transition(main.id, building, { implementer: "dev:alice" })
    } catch (err) {
      claimErr = err
    }
    expect(isWorkflowRefusalError(claimErr)).toBe(true)
    expect((claimErr as WorkflowRefusalError).failedConditions[0]?.kind).toBe("requires")
    expect(readFileSync(store.itemPath(main.id), "utf8")).toBe(beforeInspectYaml)

    // Finish blocker through full independent review path.
    codes.transition(blocker.id, building, { implementer: "dev:alice" })
    codes.update(blocker.id, { checks: [{ name: "unit", passed: true }] })
    codes.transition(blocker.id, in_review)
    store.as("reviewer:bob").for(workflow).transition(blocker.id, approved, {
      reviewer: "reviewer:bob",
      reviewNote: "Looks solid",
      verdict: "approve",
    })
    codes.transition(blocker.id, done, { outcome: "Shipped" })

    // Now main can be claimed.
    const claimed = codes.transition(main.id, building, { implementer: "dev:alice" })
    expect(claimed.status).toBe("building")
    expect(claimed.body).toBe("## Goal\n\nBuild main feature.\n")

    // Ordinary in-state data edits work WITHOUT any mutation policy table or self-loop.
    const edited = codes.update(main.id, {
      title: "Main feature (clarified)",
      checks: [{ name: "typecheck", passed: true }],
    })
    expect(edited.status).toBe("building")
    expect(edited.data.title).toBe("Main feature (clarified)")
    expect(edited.body).toBe("## Goal\n\nBuild main feature.\n")

    // Self-loop transition is explicitly refused.
    expect(() => codes.transition(main.id, building, { title: "Self loop" })).toThrow(
      WorkflowRefusalError,
    )

    // Invalid in-state edit violating state refined schema (clearing implementer while building) is refused and leaves disk unchanged.
    const beforeBadEdit = readFileSync(store.itemPath(main.id), "utf8")
    let badEditErr: unknown
    try {
      codes.update(main.id, { implementer: null })
    } catch (err) {
      badEditErr = err
    }
    expect(isWorkflowRefusalError(badEditErr)).toBe(true)
    expect((badEditErr as WorkflowRefusalError).failedConditions[0]?.kind).toBe("state_schema")
    expect(readFileSync(store.itemPath(main.id), "utf8")).toBe(beforeBadEdit)

    // Excess/unknown property in patch is refused strictly.
    expect(() => store.update(main.id, { unknownField: "nope" })).toThrow(WorkflowRefusalError)
    expect(readFileSync(store.itemPath(main.id), "utf8")).toBe(beforeBadEdit)

    // Cannot skip review (no building -> done edge).
    expect(() => codes.transition(main.id, done, { outcome: "Skipped review" })).toThrow(
      WorkflowRefusalError,
    )
    expect(readFileSync(store.itemPath(main.id), "utf8")).toBe(beforeBadEdit)

    // Submit for review.
    codes.transition(main.id, in_review)

    // Implementer cannot approve own work (fails authority + independentReviewer).
    let selfReviewErr: unknown
    try {
      codes.transition(main.id, approved, {
        reviewer: "dev:alice",
        reviewNote: "Self approved",
        verdict: "approve",
      })
    } catch (err) {
      selfReviewErr = err
    }
    expect(isWorkflowRefusalError(selfReviewErr)).toBe(true)
    const selfReviewKinds = (selfReviewErr as WorkflowRefusalError).failedConditions.map((c) => c.kind)
    expect(selfReviewKinds).toContain("authority")
    expect(selfReviewKinds).toContain("requires")

    // Reviewer cannot approve without required review fields (fails approved state schema).
    const reviewerStore = store.as("reviewer:carol").for(workflow)
    expect(() => reviewerStore.transition(main.id, approved)).toThrow(WorkflowRefusalError)

    // Reviewer cannot forge reviewer === implementer (fails destination invariant).
    const beforeForge = readFileSync(store.itemPath(main.id), "utf8")
    let forgeErr: unknown
    try {
      reviewerStore.transition(main.id, approved, {
        reviewer: "dev:alice",
        reviewNote: "Forged",
        verdict: "approve",
      })
    } catch (err) {
      forgeErr = err
    }
    expect(isWorkflowRefusalError(forgeErr)).toBe(true)
    expect((forgeErr as WorkflowRefusalError).failedConditions[0]?.kind).toBe("invariant")
    expect(readFileSync(store.itemPath(main.id), "utf8")).toBe(beforeForge)

    // Independent reviewer approves with valid verdict and writes a companion review file.
    const reviewFile = store.resolveFile(main.id, "reviews/round-1.md")
    const approvedItem = reviewerStore.transition(
      main.id,
      approved,
      {
        reviewer: "reviewer:carol",
        reviewNote: "Verified all checks and diff.",
        verdict: "approve",
      },
      { note: "Round 1 approval" },
    )
    expect(approvedItem.status).toBe("approved")
    writeFileSync(join(store.itemDir(main.id), "review-1.md"), "# Round 1\n\nApproved.\n")
    expect(reviewFile.endsWith(`${main.id}/reviews/round-1.md`)).toBe(true)

    // Complete approved work.
    const finished = codes.transition(main.id, done, { outcome: "Merged cleanly" })
    expect(finished.status).toBe("done")
    expect(finished.history.map((h) => h.action)).toEqual([
      "create",
      "transition",
      "update",
      "transition",
      "transition",
      "transition",
    ])
    // Companion file beside item.yaml stayed untouched.
    expect(readFileSync(join(store.itemDir(main.id), "review-1.md"), "utf8")).toContain("Approved.")

    // Reopen requires lead authority.
    expect(() => codes.transition(main.id, open)).toThrow(WorkflowRefusalError)
    const reopened = store.as("lead:sam").for(workflow).transition(
      main.id,
      open,
      { implementer: null, reviewer: null, reviewNote: null, verdict: null, outcome: null },
      { body: "## Goal\n\nReopened for follow-up.\n", note: "Reopened after regression" },
    )
    expect(reopened.status).toBe("open")
    expect(reopened.body).toBe("## Goal\n\nReopened for follow-up.\n")
    expect(reopened.history.at(-1)?.from).toBe("done")
    expect(reopened.history.at(-1)?.to).toBe("open")
    expect(reopened.history.at(-1)?.note).toBe("Reopened after regression")
  })

  test("sequential calls see prior writes immediately and a later refusal stops execution without rolling back prior writes", () => {
    const root = makeTempDir()
    const { workflow } = buildEngineeringWorkflow()
    const { building, done } = workflow.states
    const store = openProject({ root, workflows: { code: workflow }, actor: "dev:alice" })
    const codes = store.for(workflow)

    codes.create({ id: "seq-1", data: baseData("First") })
    codes.create({ id: "seq-2", data: baseData("Second") })

    let reachedThirdStep = false
    let caught: unknown
    try {
      // Step 1 succeeds and persists to disk immediately.
      codes.transition("seq-1", building, { implementer: "dev:alice" })
      // Step 2 immediately observes Step 1 on disk.
      expect(codes.read("seq-1")?.status).toBe("building")
      // Step 3 fails (cannot jump seq-2 open -> done) and throws.
      codes.transition("seq-2", done, { outcome: "Illegal jump" })
      reachedThirdStep = true
    } catch (err) {
      caught = err
    }

    expect(reachedThirdStep).toBe(false)
    expect(isWorkflowRefusalError(caught)).toBe(true)
    // Prior successful write is still on disk (no rollback).
    expect(codes.read("seq-1")?.status).toBe("building")
    // Failed target is unchanged.
    expect(codes.read("seq-2")?.status).toBe("open")
  })

  test("validates IDs, paths, symlinks, duplicate creation, and default actor identity from env", () => {
    const root = makeTempDir()
    const { workflow } = buildEngineeringWorkflow()

    // Default actor uses @atelier/core identity(env).
    const envStore = openProject({
      root,
      workflows: { code: workflow },
      env: { T3CODE_THREAD_ID: "thread-abc" },
    })
    expect(envStore.actor).toBe("thread-abc")
    const codexSub = openProject({
      root,
      workflows: { code: workflow },
      env: { CODEX_SESSION_ID: "sess-1", CODEX_THREAD_ID: "child-2" },
    })
    expect(codexSub.actor).toBe("sess-1/child-2")
    const humanFallback = openProject({ root, workflows: { code: workflow }, env: {} })
    expect(humanFallback.actor).toBe("human")

    // Reject escaping workDir.
    expect(() =>
      openProject({ root, workflows: { code: workflow }, workDir: "../../outside" }),
    ).toThrow(/must stay inside/i)

    // Reject invalid IDs on create/get/resolveFile.
    for (const badId of ["", " ", "../escape", "a/b", "a\\b", "a.b", "-bad", "CON", "x\0y", "a".repeat(129)]) {
      expect(() =>
        envStore.create("code", { id: badId, data: baseData("Bad") }),
      ).toThrow(WorkflowRefusalError)
    }

    // Reject duplicate creation.
    envStore.create("code", { id: "dup-1", data: baseData("Original") })
    let dupErr: unknown
    try {
      envStore.create("code", { id: "dup-1", data: baseData("Overwrite attempt") })
    } catch (err) {
      dupErr = err
    }
    expect(isWorkflowRefusalError(dupErr)).toBe(true)
    expect((dupErr as WorkflowRefusalError).failedConditions[0]?.kind).toBe("duplicate_item")
    expect(envStore.read(workflow, "dup-1")?.data.title).toBe("Original")

    // Reject path traversal in resolveFile.
    expect(() => envStore.resolveFile("dup-1", "../other/item.yaml")).toThrow()
    expect(() => envStore.resolveFile("dup-1", "/etc/passwd")).toThrow()
    expect(() => envStore.resolveFile("dup-1", "a\\b.md")).toThrow()

    // Reject dangling symlink inside workDir (both on itemDir and on store read/inspect/update).
    symlinkSync("/nonexistent/outside", join(envStore.workDir, "evil-link"))
    expect(() => envStore.itemDir("evil-link")).toThrow(/symbolic link/i)
    expect(() => envStore.get("evil-link")).toThrow(WorkflowRefusalError)
    expect(() => envStore.inspect("evil-link")).toThrow(WorkflowRefusalError)
    expect(() => envStore.update("evil-link", { title: "nope" })).toThrow(WorkflowRefusalError)
  })

  test("extendWorkflow derives updated policies without mutating base, supports optional authority, and clears/preserves prose cleanly", () => {
    const root = makeTempDir()
    const { workflow: baseWf } = buildEngineeringWorkflow()
    const stricter = extendWorkflow(baseWf, {
      description: "Stricter engineering workflow requiring two passing checks.",
      roles: {
        auditor: { description: "Security auditor." },
      },
      updateTransitions: [
        {
          from: baseWf.states.building,
          to: baseWf.states.in_review,
          replaceRequires: minPassingChecks(2),
        },
      ],
    })

    // Base workflow is unchanged (still requires 1 check), extended requires 2.
    const baseSubmit = inspectWorkflow(baseWf).transitions.find(
      (t) => t.from === "building" && t.to === "in_review",
    )!
    const strictSubmit = inspectWorkflow(stricter).transitions.find(
      (t) => t.from === "building" && t.to === "in_review",
    )!
    expect(
      baseSubmit.requires[0]?.predicate.status === "available"
        ? baseSubmit.requires[0].predicate.boundArgs
        : null,
    ).toEqual({ requiredCount: 1 })
    expect(
      strictSubmit.requires[0]?.predicate.status === "available"
        ? strictSubmit.requires[0].predicate.boundArgs
        : null,
    ).toEqual({ requiredCount: 2 })

    // Optional authority workflow (no roles declared, no `by` on transitions).
    const simpleModel = defineModel({
      id: "memo",
      description: "Open memo without authority restrictions.",
      schema: S.Struct({ title: NonBlankString, notes: S.Array(NonBlankString) }),
      states: {
        draft: { description: "Draft." },
        archived: { description: "Archived.", complete: true },
      },
    })
    const memoWf = simpleModel.workflow({
      initial: simpleModel.states.draft,
      transitions: [{ from: simpleModel.states.draft, to: simpleModel.states.archived }],
    })

    const store = openProject({
      root,
      workflows: { code: stricter, memo: memoWf },
      actor: "dev:alice",
    })

    // Stricter workflow enforces 2 passing checks before in_review.
    store.create("code", { id: "c-1", data: baseData("Strict check test") })
    store.transition("c-1", stricter.states.building, {
      implementer: "dev:alice",
      checks: [{ name: "unit", passed: true }],
    })
    expect(() => store.transition("c-1", stricter.states.in_review)).toThrow(WorkflowRefusalError)
    store.update("c-1", {
      checks: [
        { name: "unit", passed: true },
        { name: "integration", passed: true },
      ],
    })
    expect(store.transition("c-1", stricter.states.in_review).status).toBe("in_review")

    // Any actor can transition memoWf, and prose can be set, preserved, and cleared.
    const memo = store.create("memo", {
      id: "m-1",
      data: { title: "Meeting notes", notes: ["Initial"] },
      body: "# Notes\n\nLine 1.\n",
    })
    expect(memo.body).toBe("# Notes\n\nLine 1.\n")
    expect(existsSync(store.bodyPath("m-1"))).toBe(true)

    const updatedMemo = store.as("anyone:else").for(memoWf).update("m-1", {
      notes: ["Initial", "Follow-up"],
    })
    expect(updatedMemo.body).toBe("# Notes\n\nLine 1.\n")

    const clearedMemo = store.for(memoWf).update("m-1", {}, { body: "" })
    expect(clearedMemo.body).toBe("")
    expect(existsSync(store.bodyPath("m-1"))).toBe(false)

    const archived = store.as("guest:1").transition("m-1", memoWf.states.archived)
    expect(archived.status).toBe("archived")
  })
})
