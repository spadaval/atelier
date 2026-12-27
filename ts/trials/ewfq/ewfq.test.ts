// Comprehensive tests for atelier-ewfq / atelier-yzrp:
// - 7 scenarios (101 operation attempts, 31 refusals) against 5e408c10d
// - Operationless core API (direct update & transition, bypass protection, live recheck, rollback)
// - State-scoped operations (inferred input, state-specific refinement, multi-state, swappable sets)
// - Compile-time & runtime rejection of wrong states, foreign workflows, raw strings, invalid inputs
// - Independent graph introspection & Function.prototype.toString.call predicate text + bound args
// - Live policy edits on disk, dependency cycles, missing dependencies, and ordered partial batches
import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { Schema as S, SchemaGetter } from "effect"
import { extendWorkflow } from "./compose.ts"
import {
  CodeData,
  engineering,
  engineeringOperations,
  unfinishedDependencies,
} from "./engineering.ts"
import constructionProject, {
  requestForInformation,
  specialists as constructionSpecialists,
} from "./examples/construction/atelier.ts"
import filmProject, { findTake, ShotData } from "./examples/film/atelier.ts"
import journalProject, { atLeastReports, ManuscriptData } from "./examples/journal/atelier.ts"
import kilnProject, { DeliveryData } from "./examples/kiln/atelier.ts"
import localizationProject, { TranslationData } from "./examples/localization/atelier.ts"
import {
  explainOutcome,
  inspectItem,
  inspectOperation,
  inspectProject,
  inspectWorkflow,
} from "./introspect.ts"
import {
  EXAMPLE_PROJECTS,
  formatItemOrientation,
  formatProjectOrientation,
  runChangedJournalDemo,
  runProjectDemo,
} from "./orient.ts"
import { runAll, runExamplesTypecheck, runJournalCase } from "./run.ts"
import {
  analyzeStatusLoops,
  createProject,
  defineModel,
  defineRule,
  describePredicate,
  NonBlankString,
  operation,
  type Project,
  validateOperationDefinition,
  validateWorkflowDefinition,
} from "./workflow.ts"

const TS_ROOT = join(import.meta.dir, "../..")
const TSC_BIN = join(TS_ROOT, "node_modules/.bin/tsc")
const TEMP_ROOT = join(TS_ROOT, "node_modules/.cache")

function makeTempDir(prefix: string): string {
  mkdirSync(TEMP_ROOT, { recursive: true })
  return mkdtempSync(join(TEMP_ROOT, prefix))
}

function runTscOnSnippet(source: string): { readonly ok: boolean; readonly output: string } {
  const dir = makeTempDir("atelier-yzrp-neg-")
  try {
    const file = join(dir, "check.ts")
    const tsconfig = join(dir, "tsconfig.json")
    writeFileSync(file, source, "utf8")
    writeFileSync(
      tsconfig,
      JSON.stringify(
        {
          extends: join(import.meta.dir, "examples/tsconfig.json"),
          include: ["./check.ts"],
        },
        null,
        2,
      ),
      "utf8",
    )
    const proc = Bun.spawnSync([TSC_BIN, "--noEmit", "-p", tsconfig], {
      cwd: TS_ROOT,
      stdout: "pipe",
      stderr: "pipe",
    })
    const output = [proc.stdout.toString().trim(), proc.stderr.toString().trim()]
      .filter(Boolean)
      .join("\n")
    return { ok: proc.exitCode === 0, output }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const WF_IMPORT = join(import.meta.dir, "workflow.ts")
const COMPOSE_IMPORT = join(import.meta.dir, "compose.ts")
const ENG_IMPORT = join(import.meta.dir, "engineering.ts")
const JOURNAL_IMPORT = join(import.meta.dir, "examples/journal/atelier.ts")
const KILN_IMPORT = join(import.meta.dir, "examples/kiln/atelier.ts")
const CONSTRUCTION_IMPORT = join(import.meta.dir, "examples/construction/atelier.ts")
const FILM_IMPORT = join(import.meta.dir, "examples/film/atelier.ts")

describe("atelier-yzrp baseline trial runner (7 scenarios, 101 attempts, 31 refusals)", () => {
  test("typechecks all five examples and passes all 101 operation attempts (31 refusals) across 7 scenarios", () => {
    const report = runAll()
    expect(report.typecheck.ok).toBe(true)
    expect(report.passed).toBe(true)
    expect(report.cases).toHaveLength(7)

    const allSteps = report.cases.flatMap((c) => c.steps)
    const refusals = allSteps.filter((s) => !s.ok)
    expect(allSteps).toHaveLength(101)
    expect(refusals).toHaveLength(31)
    for (const step of allSteps) {
      expect(step.ok).toBe(step.expectedOk)
      expect(step.otherItemsUnchanged).toBe(true)
    }
  })

  test("source audit: no Action registry, no self-loops in examples, no compiler AST reconstruction, no storage/Git imports", () => {
    const files = [
      "workflow.ts",
      "compose.ts",
      "introspect.ts",
      "orient.ts",
      "engineering.ts",
      "examples/kiln/atelier.ts",
      "examples/kiln/ship.ts",
      "examples/journal/atelier.ts",
      "examples/construction/atelier.ts",
      "examples/localization/atelier.ts",
      "examples/film/atelier.ts",
    ]
    for (const rel of files) {
      const content = readFileSync(join(import.meta.dir, rel), "utf8")
      expect(content).not.toContain("typescript/unstable")
      expect(content).not.toContain("packages/core")
      expect(content).not.toContain("node:sqlite")
      expect(content).not.toContain("actions:")
    }
    // Every workflow in all five projects has zero self-loops and ordinary plain-object prototype.
    for (const proj of Object.values(EXAMPLE_PROJECTS)) {
      for (const wf of Object.values(proj.workflows)) {
        expect(Object.getPrototypeOf(wf)).toBe(Object.prototype)
        for (const row of wf.transitions) {
          expect(row.from.id).not.toBe(row.to.id)
        }
      }
    }
  })
})

describe("operationless core API (zero operations installed)", () => {
  const baseCode = {
    title: "Implement core API",
    parentId: null,
    blockedBy: [] as string[],
    implementer: null,
    reviewer: null,
    reviewNote: null,
    checks: [] as { name: string; passed: boolean }[],
    outcome: null,
  }

  test("supports full lifecycle via direct update and transition with zero operations installed", () => {
    const app = createProject({ workflows: { code: engineering } })
    expect(Object.keys(app.operations)).toEqual([])

    app.create("code", "item-1", baseCode)

    // Discovery shows outgoing transition open -> building even with 0 operations.
    const openAvail = app.available("item-1", "agent:dev")!
    expect(openAvail.operations).toEqual([])
    expect(openAvail.updates).toEqual([])
    expect(openAvail.transitions).toHaveLength(1)
    expect(openAvail.transitions[0]?.to).toBe("building")
    expect(openAvail.transitions[0]?.allowed).toBe(true)

    // Direct transition open -> building with patch.
    const started = app.transition("item-1", engineering.states.building, "agent:dev", {
      implementer: "agent:dev",
    })
    expect(started.ok).toBe(true)
    expect(started.toStatus).toBe("building")

    // Direct in-state update in building by implementer.
    const updated = app.update("item-1", "agent:dev", {
      checks: [{ name: "typecheck", passed: true }],
    })
    expect(updated.ok).toBe(true)
    expect(app.read(CodeData, "item-1")!.data.checks).toEqual([{ name: "typecheck", passed: true }])

    // Direct transition building -> in_review -> approved -> done.
    expect(
      app.transition("item-1", engineering.states.in_review, "agent:dev", {
        checks: [{ name: "ci", passed: true }],
      }).ok,
    ).toBe(true)
    expect(
      app.transition("item-1", engineering.states.approved, "reviewer:ada", {
        reviewer: "reviewer:ada",
        reviewNote: "Approved directly.",
      }).ok,
    ).toBe(true)
    const completed = app.transition("item-1", engineering.states.done, "agent:dev", {
      outcome: "landed-directly",
    })
    expect(completed.ok).toBe(true)
    expect(completed.toStatus).toBe("done")
    expect(app.read(CodeData, "item-1")!.data.outcome).toBe("landed-directly")
  })

  test("direct callers cannot bypass authority, edge, schema, state-schema, write_check, or invariants, and rejected writes leave item unchanged", () => {
    const app = createProject({ workflows: { code: engineering } })
    app.create("code", "blocker-1", { ...baseCode, title: "Unfinished blocker" })
    app.create("code", "item-1", { ...baseCode, blockedBy: ["blocker-1"] })

    const snap0 = app.snapshot()

    // Direct update in `open` is refused (`update_not_allowed`), cannot clear blockedBy!
    const clearBlocker = app.update("item-1", "agent:dev", { blockedBy: [] })
    expect(clearBlocker.ok).toBe(false)
    expect(clearBlocker.failedConditions[0]?.kind).toBe("update_not_allowed")
    expect(app.snapshot()).toEqual(snap0)

    // Direct transition skipping states (open -> done) is refused (`no_matching_transition`).
    const skipToDone = app.transition("item-1", engineering.states.done, "agent:dev", {
      implementer: "agent:dev",
      reviewer: "reviewer:ada",
      reviewNote: "Skip",
      checks: [{ name: "ci", passed: true }],
      outcome: "skipped",
    })
    expect(skipToDone.ok).toBe(false)
    expect(skipToDone.failedConditions[0]?.kind).toBe("no_matching_transition")
    expect(app.snapshot()).toEqual(snap0)

    // Foreign state passed to direct transition is refused (`foreign_state`).
    const foreign = app.transition(
      "item-1",
      journalProject.workflows.manuscript.states.review,
      "agent:dev",
    )
    expect(foreign.ok).toBe(false)
    expect(foreign.failedConditions[0]?.kind).toBe("foreign_state")
    expect(app.snapshot()).toEqual(snap0)

    // Direct transition open -> building without implementer fails state_schema on BuildingCodeData.
    app.create("code", "item-2", { ...baseCode, title: "Unblocked" })
    const snap2 = app.get("item-2")
    const missingImpl = app.transition("item-2", engineering.states.building, "agent:dev")
    expect(missingImpl.ok).toBe(false)
    expect(missingImpl.failedConditions[0]?.kind).toBe("state_schema")
    expect(app.get("item-2")).toEqual(snap2)

    // Direct transition claiming another actor as implementer fails write_check.
    const wrongImpl = app.transition("item-2", engineering.states.building, "agent:dev", {
      implementer: "agent:someone-else",
    })
    expect(wrongImpl.ok).toBe(false)
    expect(wrongImpl.failedConditions[0]?.kind).toBe("write_check")
    expect(app.get("item-2")).toEqual(snap2)

    // Move to in_review and verify direct self-approval is blocked.
    expect(
      app.transition("item-2", engineering.states.building, "agent:dev", {
        implementer: "agent:dev",
      }).ok,
    ).toBe(true)
    expect(
      app.transition("item-2", engineering.states.in_review, "agent:dev", {
        checks: [{ name: "ci", passed: false }],
      }).ok,
    ).toBe(true)
    const snapInReview = app.get("item-2")
    const selfApprove = app.transition("item-2", engineering.states.approved, "agent:dev", {
      reviewer: "agent:dev",
      reviewNote: "LGTM",
    })
    expect(selfApprove.ok).toBe(false)
    expect(selfApprove.failedConditions.some((c) => c.kind === "authority")).toBe(true)
    expect(app.get("item-2")).toEqual(snapInReview)

    // Approve with failing check, then verify direct update in `approved` cannot forge checks and `done` rejects failing checks.
    expect(
      app.transition("item-2", engineering.states.approved, "reviewer:ada", {
        reviewer: "reviewer:ada",
        reviewNote: "Code fine, waiting on CI",
      }).ok,
    ).toBe(true)
    const snapApproved = app.get("item-2")
    expect(
      app.update("item-2", "agent:dev", { checks: [{ name: "ci", passed: true }] }).ok,
    ).toBe(false)
    const failDone = app.transition("item-2", engineering.states.done, "agent:dev", {
      outcome: "premature",
    })
    expect(failDone.ok).toBe(false)
    expect(failDone.failedConditions.some((c) => c.kind === "requires")).toBe(true)
    expect(app.get("item-2")).toEqual(snapApproved)
  })

  test("live recheck on direct transition catches newly added unfinished child", () => {
    const app = createProject({ workflows: { code: engineering } })
    app.create(
      "code",
      "parent",
      {
        ...baseCode,
        implementer: "agent:lead",
        reviewer: "reviewer:ada",
        reviewNote: "OK",
        checks: [{ name: "ci", passed: true }],
      },
      "approved",
    )
    expect(app.available("parent", "agent:lead")!.transitions[0]?.allowed).toBe(true)

    app.create("code", "late-child", { ...baseCode, parentId: "parent" })
    const res = app.transition("parent", engineering.states.done, "agent:lead", {
      outcome: "should-fail",
    })
    expect(res.ok).toBe(false)
    expect(res.failedConditions[0]?.kind).toBe("requires")
    expect(res.dependencies?.unfinished).toEqual(["late-child"])
    expect(app.get("parent")?.status).toBe("approved")
  })
})

describe("state-scoped operations, alternative operation sets, and runtime safety", () => {
  test("same workflow works with different operation sets (default vs custom fast-track vs none)", () => {
    const baseCode = {
      title: "Reusable workflow item",
      parentId: null,
      blockedBy: [] as string[],
      implementer: null,
      reviewer: null,
      reviewNote: null,
      checks: [] as { name: string; passed: boolean }[],
      outcome: null,
    }

    // Alternative operation set over the exact same `engineering` workflow:
    // - `recordChecks` updates checks in-state during `building`
    // - `shipApproved` completes an `approved` item with a prefixed summary using refined `reviewer`
    const recordChecks = operation({
      description: "Update verification checks in-place while building.",
      state: engineering.states.building,
      by: ({ item, actor }) => item.data.implementer === actor,
      input: S.Struct({ checkName: NonBlankString, passed: S.Boolean }),
      run: ({ item, input }) => {
        const assigned: string = item.data.implementer
        return item.update({
          checks: [...item.data.checks, { name: `${assigned}:${input.checkName}`, passed: input.passed }],
        })
      },
    })

    const shipApproved = operation({
      description: "Complete an approved item citing the verified reviewer.",
      state: engineering.states.approved,
      by: engineering.roles.agent,
      input: S.Struct({ tag: NonBlankString }),
      run: ({ item, input }) =>
        item.transition(engineering.states.done, {
          outcome: `${input.tag} (reviewed by ${item.data.reviewer})`,
        }),
    })

    const customApp = createProject({
      workflows: { code: engineering },
      operations: {
        start: engineeringOperations.start,
        recordChecks,
        submit: engineeringOperations.submit,
        approve: engineeringOperations.approve,
        shipApproved,
      },
    })

    customApp.create("code", "c-1", baseCode)
    expect(customApp.run("c-1", "start", "agent:dev").ok).toBe(true)

    const recorded = customApp.run("c-1", "recordChecks", "agent:dev", {
      checkName: "lint",
      passed: true,
    })
    expect(recorded.ok).toBe(true)
    expect(recorded.writeMode).toBe("update")
    expect(customApp.read(CodeData, "c-1")!.data.checks).toEqual([
      { name: "agent:dev:lint", passed: true },
    ])

    expect(
      customApp.run("c-1", "submit", "agent:dev", { checks: [{ name: "ci", passed: true }] }).ok,
    ).toBe(true)
    expect(
      customApp.run("c-1", "approve", "reviewer:sol", { note: "Solid." }).ok,
    ).toBe(true)

    const shipped = customApp.run("c-1", "shipApproved", "agent:dev", { tag: "v2.0" })
    expect(shipped.ok).toBe(true)
    expect(customApp.read(CodeData, "c-1")!.data.outcome).toBe("v2.0 (reviewed by reviewer:sol)")
  })

  test("runtime rejects wrong state, foreign workflow, unknown operation, invalid input, no-write, and multi-write operations", () => {
    const app = createProject(kilnProject)
    app.create("code", "c-1", {
      title: "Code task",
      parentId: null,
      blockedBy: [],
      implementer: null,
      reviewer: null,
      reviewNote: null,
      checks: [],
      outcome: null,
    })
    app.create("delivery", "d-1", {
      title: "Delivery",
      workIds: ["c-1"],
      suitePassed: false,
      landedRevision: null,
    })

    // Wrong state: calling `complete` (expects `approved`) on an `open` item.
    const wrongState = app.run("c-1", "complete", "agent:dev", { outcome: "early" })
    expect(wrongState.ok).toBe(false)
    expect(wrongState.failedConditions[0]?.kind).toBe("wrong_state")
    expect(wrongState.failedConditions[0]?.detail).toMatchObject({
      state: "open",
      allowedStates: ["approved"],
    })

    // Wrong workflow: calling `land` (delivery operation) on a `code` item.
    const wrongWorkflow = app.run("c-1", "land", "shipwright:ada", {
      revision: "r1",
      suitePassed: true,
    })
    expect(wrongWorkflow.ok).toBe(false)
    expect(wrongWorkflow.failedConditions[0]?.kind).toBe("wrong_workflow")

    // Unknown operation.
    const unknownOp = app.run("c-1", "nonexistentOp", "agent:dev")
    expect(unknownOp.ok).toBe(false)
    expect(unknownOp.failedConditions[0]?.kind).toBe("unknown_operation")

    // Invalid input schema.
    const badInput = app.run("d-1", "land", "shipwright:ada", {
      revision: "   ",
      suitePassed: true,
    })
    expect(badInput.ok).toBe(false)
    expect(badInput.failedConditions[0]?.kind).toBe("input_schema")

    // Operation that performs no write is refused with `no_write`.
    const noop = operation({
      description: "Does nothing.",
      state: engineering.states.open,
      by: engineering.roles.agent,
      run: () => {},
    })
    // Operation that attempts two writes is refused and rolled back.
    const doubleWrite = operation({
      description: "Attempts two writes.",
      state: engineering.states.open,
      by: engineering.roles.agent,
      run: ({ item, actor }) => {
        item.transition(engineering.states.building, { implementer: actor })
        item.update({ checks: [{ name: "ci", passed: true }] })
      },
    })

    const edgeApp = createProject({
      workflows: { code: engineering },
      operations: { noop, doubleWrite },
    })
    edgeApp.create("code", "e-1", {
      title: "Edge check",
      parentId: null,
      blockedBy: [],
      implementer: null,
      reviewer: null,
      reviewNote: null,
      checks: [],
      outcome: null,
    })
    const before = edgeApp.get("e-1")

    const noopRes = edgeApp.run("e-1", "noop", "agent:dev")
    expect(noopRes.ok).toBe(false)
    expect(noopRes.failedConditions[0]?.kind).toBe("no_write")
    expect(edgeApp.get("e-1")).toEqual(before)

    const doubleRes = edgeApp.run("e-1", "doubleWrite", "agent:dev")
    expect(doubleRes.ok).toBe(false)
    expect(doubleRes.failedConditions[0]?.kind).toBe("operation_error")
    expect(doubleRes.failedConditions[0]?.error).toContain("at most one write")
    // First write was rolled back so rejected invocation leaves item unchanged!
    expect(edgeApp.get("e-1")).toEqual(before)
  })

  test("state schemas reject incompatible runtime definitions on creation, transition, and update without losing or altering base data", () => {
    // Non-schema runtime definitions are rejected by defineModel / validateWorkflowDefinition.
    expect(() =>
      defineModel({
        id: "bad-base",
        description: "Invalid base schema",
        schema: {} as any,
        states: { open: { description: "Open" } },
        roles: { owner: { description: "Owner" } },
      }),
    ).toThrow(/valid Effect Schema/i)

    expect(() =>
      defineModel({
        id: "bad-state",
        description: "Invalid state schema",
        schema: S.Struct({ title: S.String, count: S.Number }),
        states: {
          open: { description: "Open", schema: { notASchema: true } as any },
        },
        roles: { owner: { description: "Owner" } },
      }),
    ).toThrow(/valid Effect Schema/i)

    // Incompatible state schema dropping a required base field (`title`) supplied at runtime via `as any`.
    const Base = S.Struct({
      title: S.String,
      count: S.Number,
      note: S.optional(S.String),
    })
    const strippingModel = defineModel({
      id: "stripping",
      description: "Runtime incompatible state schemas.",
      schema: Base,
      states: {
        draft: { description: "Draft state without refinement." },
        ready: {
          description: "Drops required title field.",
          schema: S.Struct({ count: S.Number }) as any,
        },
        editing: {
          description: "Drops optional note field.",
          schema: S.Struct({ title: S.String, count: S.Number }) as any,
        },
        validRefined: {
          description: "Valid refinement requiring integer count.",
          schema: S.Struct({
            title: NonBlankString,
            count: S.Int,
            note: S.optional(S.String),
          }),
        },
      },
      roles: { owner: { description: "Owner" } },
    })
    const strippingWf = strippingModel.workflow({
      initial: strippingModel.states.draft,
      updates: [
        { state: strippingModel.states.editing, by: strippingModel.roles.owner },
        { state: strippingModel.states.validRefined, by: strippingModel.roles.owner },
      ],
      transitions: [
        { from: strippingModel.states.draft, to: strippingModel.states.ready, by: strippingModel.roles.owner },
        {
          from: strippingModel.states.draft,
          to: strippingModel.states.validRefined,
          by: strippingModel.roles.owner,
        },
      ],
    })
    const app = createProject({ workflows: { item: strippingWf } })

    // 1. Creation into `ready` refuses because `ready`'s schema drops required `title`.
    expect(() => app.create("item", "bad-create", { title: "Keep me", count: 1 }, "ready")).toThrow(
      /not a refinement|dropped base field/i,
    )
    expect(app.get("bad-create")).toBeUndefined()

    // 2. Patchless transition `draft -> ready` refuses with `state_schema` and preserves `title`.
    app.create("item", "x", { title: "Keep me", count: 1 })
    const beforeTrans = app.get("x")
    const badTrans = app.transition("x", strippingWf.states.ready, "owner:a")
    expect(badTrans.ok).toBe(false)
    expect(badTrans.failedConditions[0]?.kind).toBe("state_schema")
    expect(badTrans.failedConditions[0]?.schemaIssues?.[0]).toMatch(/dropped base field.*title/i)
    expect(app.get("x")).toEqual(beforeTrans)
    expect(app.read(strippingWf, "x")!.data.title).toBe("Keep me")

    // 3. In-state update in `editing` refuses when state schema would drop optional `note`.
    app.create("item", "u", { title: "Keep me", count: 1 }, "editing")
    const beforeUpdate = app.get("u")
    const badUpdate = app.update("u", "owner:a", { note: "Must not vanish" })
    expect(badUpdate.ok).toBe(false)
    expect(badUpdate.failedConditions[0]?.kind).toBe("state_schema")
    expect(badUpdate.failedConditions[0]?.schemaIssues?.[0]).toMatch(/dropped base field.*note/i)
    expect(app.get("u")).toEqual(beforeUpdate)

    // 4. Valid refinement still works on create, transition, and update without losing fields.
    const okTrans = app.transition("x", strippingWf.states.validRefined, "owner:a")
    expect(okTrans.ok).toBe(true)
    expect(app.read(strippingWf, "x")!.data).toEqual({ title: "Keep me", count: 1 })
    const badInt = app.update("x", "owner:a", { count: 1.5 })
    expect(badInt.ok).toBe(false)
    expect(badInt.failedConditions[0]?.kind).toBe("state_schema")
    expect(app.update("x", "owner:a", { count: 2, note: "Kept" }).ok).toBe(true)
    expect(app.read(strippingWf, "x")!.data).toEqual({ title: "Keep me", count: 2, note: "Kept" })

    // 5. Transforming state schema that alters a base value is rejected on create, transition, and update.
    const MutatingCount = S.Number.pipe(
      S.decodeTo(S.Number, {
        decode: SchemaGetter.transform((n) => (n > 1 ? n + 1 : n)),
        encode: SchemaGetter.transform((n) => (n > 2 ? n - 1 : n)),
      }),
    )
    const mutatingModel = defineModel({
      id: "mutating",
      description: "State schema that alters base values.",
      schema: S.Struct({ title: S.String, count: S.Number }),
      states: {
        draft: { description: "Draft" },
        mutated: {
          description: "Alters count > 1 during decode.",
          schema: S.Struct({ title: S.String, count: MutatingCount }),
        },
      },
      roles: { owner: { description: "Owner" } },
    })
    const mutatingWf = mutatingModel.workflow({
      initial: mutatingModel.states.draft,
      updates: [{ state: mutatingModel.states.mutated, by: mutatingModel.roles.owner }],
      transitions: [
        { from: mutatingModel.states.draft, to: mutatingModel.states.mutated, by: mutatingModel.roles.owner },
      ],
    })
    const mutApp = createProject({ workflows: { item: mutatingWf } })
    expect(() => mutApp.create("item", "m-0", { title: "Same", count: 2 }, "mutated")).toThrow(
      /altered base field.*count/i,
    )
    mutApp.create("item", "m-1", { title: "Same", count: 2 })
    const mutTrans = mutApp.transition("m-1", mutatingWf.states.mutated, "owner:a")
    expect(mutTrans.ok).toBe(false)
    expect(mutTrans.failedConditions[0]?.kind).toBe("state_schema")
    expect(mutTrans.failedConditions[0]?.schemaIssues?.[0]).toMatch(/altered base field.*count/i)
    expect(mutApp.read(mutatingWf, "m-1")!.data).toEqual({ title: "Same", count: 2 })

    mutApp.create("item", "m-2", { title: "Same", count: 1 }, "mutated")
    const mutUpd = mutApp.update("m-2", "owner:a", { count: 2 })
    expect(mutUpd.ok).toBe(false)
    expect(mutUpd.failedConditions[0]?.kind).toBe("state_schema")
    expect(mutUpd.failedConditions[0]?.schemaIssues?.[0]).toMatch(/altered base field.*count/i)
    expect(mutApp.read(mutatingWf, "m-2")!.data).toEqual({ title: "Same", count: 1 })
  })

  test("revokes item handles on every synchronous exit (thrown, deferred callback, no-write, normal, and async/thenable)", async () => {
    const baseCode = {
      title: "Handle revocation check",
      parentId: null,
      blockedBy: [] as string[],
      implementer: "agent:dev",
      reviewer: null,
      reviewNote: null,
      checks: [] as { name: string; passed: boolean }[],
      outcome: null,
    }

    let deferredError: unknown = null
    const throwWithMicrotask = operation({
      description: "Schedules a microtask write on the handle then throws.",
      state: engineering.states.building,
      by: engineering.roles.agent,
      run: ({ item }) => {
        queueMicrotask(() => {
          try {
            item.update({ checks: [{ name: "late", passed: true }] })
          } catch (err) {
            deferredError = err
          }
        })
        throw new Error("refuse")
      },
    })

    let retainedNoWrite: { update: (p: any) => any; transition: (to: any, p?: any) => any } | null = null
    const captureNoWrite = operation({
      description: "Captures handle and returns without writing.",
      state: engineering.states.building,
      by: engineering.roles.agent,
      run: ({ item }) => {
        retainedNoWrite = item
      },
    })

    let retainedSuccess: { update: (p: any) => any; transition: (to: any, p?: any) => any } | null = null
    const captureSuccess = operation({
      description: "Captures handle and performs a valid update.",
      state: engineering.states.building,
      by: engineering.roles.agent,
      run: ({ item }) => {
        retainedSuccess = item
        return item.update({ checks: [{ name: "sync", passed: true }] })
      },
    })

    let asyncLateError: unknown = null
    const asyncOp = operation({
      description: "Invalid async operation that writes before and after await.",
      state: engineering.states.building,
      by: engineering.roles.agent,
      run: (async ({ item }: any) => {
        item.update({ checks: [{ name: "pre-await", passed: true }] })
        await Promise.resolve()
        try {
          item.update({ checks: [{ name: "post-await", passed: true }] })
        } catch (err) {
          asyncLateError = err
        }
      }) as any,
    })

    const app = createProject({
      workflows: { code: engineering },
      operations: { throwWithMicrotask, captureNoWrite, captureSuccess, asyncOp },
    })
    app.create("code", "c-1", baseCode, "building")

    // 1. Thrown operation with queued microtask cannot mutate item later.
    const thrownRes = app.run("c-1", "throwWithMicrotask", "agent:dev")
    expect(thrownRes.ok).toBe(false)
    expect(thrownRes.failedConditions[0]?.kind).toBe("operation_error")
    expect(app.read(CodeData, "c-1")!.data.checks).toEqual([])
    expect(app.log).toHaveLength(1)

    await Promise.resolve()
    expect(deferredError).toBeInstanceOf(Error)
    expect((deferredError as Error).message).toMatch(/revoked/i)
    expect(app.read(CodeData, "c-1")!.data.checks).toEqual([])
    expect(app.log).toHaveLength(1)

    // 2. Normal no-write return revokes both update and transition on retained handle.
    const noWriteRes = app.run("c-1", "captureNoWrite", "agent:dev")
    expect(noWriteRes.ok).toBe(false)
    expect(noWriteRes.failedConditions[0]?.kind).toBe("no_write")
    expect(retainedNoWrite).not.toBeNull()
    expect(() => retainedNoWrite!.update({ checks: [{ name: "late", passed: true }] })).toThrow(
      /revoked/i,
    )
    expect(() =>
      retainedNoWrite!.transition(engineering.states.in_review, {
        checks: [{ name: "late", passed: true }],
      }),
    ).toThrow(/revoked/i)
    expect(app.read(CodeData, "c-1")!.data.checks).toEqual([])
    expect(app.log).toHaveLength(2)

    // 3. Async / Promise-returning operation rolls back pre-await write and revokes post-await handle.
    const asyncRes = app.run("c-1", "asyncOp", "agent:dev")
    expect(asyncRes.ok).toBe(false)
    expect(asyncRes.failedConditions[0]?.kind).toBe("operation_error")
    expect(asyncRes.failedConditions[0]?.error).toMatch(/synchronous/i)
    expect(app.read(CodeData, "c-1")!.data.checks).toEqual([])
    await Promise.resolve()
    expect(asyncLateError).toBeInstanceOf(Error)
    expect((asyncLateError as Error).message).toMatch(/revoked/i)
    expect(app.read(CodeData, "c-1")!.data.checks).toEqual([])
    expect(app.log).toHaveLength(3)

    // 4. Retained handle after normal successful write is also revoked.
    const okRes = app.run("c-1", "captureSuccess", "agent:dev")
    expect(okRes.ok).toBe(true)
    expect(app.read(CodeData, "c-1")!.data.checks).toEqual([{ name: "sync", passed: true }])
    expect(() => retainedSuccess!.update({ checks: [] })).toThrow(/revoked/i)
    expect(() => retainedSuccess!.transition(engineering.states.in_review)).toThrow(/revoked/i)
    expect(app.read(CodeData, "c-1")!.data.checks).toEqual([{ name: "sync", passed: true }])
    expect(app.log).toHaveLength(4)
  })

  test("a throwing then getter rolls back the write and logs one refusal", () => {
    const checkBuild = operation({
      description: "Record a build check.",
      state: engineering.states.building,
      run: ({ item }) => ({
        ...item.update({ checks: [{ name: "build", passed: true }] }),
        get then(): never {
          throw new Error("then getter failed")
        },
      }),
    })
    const app = createProject({ workflows: { code: engineering }, operations: { checkBuild } })
    app.create("code", "build", {
      title: "Build", parentId: null, blockedBy: [], implementer: "agent:dev",
      reviewer: null, reviewNote: null, checks: [], outcome: null,
    }, "building")
    const before = app.get("build")
    const result = app.run("build", "checkBuild", "agent:dev")
    expect(result.ok).toBe(false)
    expect(result.failedConditions[0]).toMatchObject({ kind: "operation_error", error: "then getter failed" })
    expect(result.item).toEqual(before)
    expect(app.get("build")).toEqual(before)
    expect(app.log).toHaveLength(1)
    expect(app.log[0]).toMatchObject({
      itemId: "build", name: "checkBuild", ok: false, failedKinds: ["operation_error"],
    })
  })

  test("derives operation outcome solely from this invocation's observed writes, never from a returned outcome", () => {
    const baseCode = {
      title: "Outcome derivation check",
      parentId: null,
      blockedBy: [] as string[],
      implementer: null,
      reviewer: null,
      reviewNote: null,
      checks: [] as { name: string; passed: boolean }[],
      outcome: null,
    }

    const seedApp = createProject({ workflows: { code: engineering } })
    seedApp.create("code", "source", { ...baseCode, title: "Source item" })
    const cachedOutcome = seedApp.transition("source", engineering.states.building, "agent:dev", {
      implementer: "agent:dev",
    })
    expect(cachedOutcome.ok).toBe(true)
    expect(cachedOutcome.item?.id).toBe("source")

    const returnCachedWithoutWriting = operation({
      description: "Returns a cached WriteOutcome from another item without calling its handle.",
      state: engineering.states.open,
      by: engineering.roles.agent,
      run: () => cachedOutcome,
    })

    const failWriteThenReturnCached = operation({
      description: "Performs a failing write on its handle, then returns a cached passing outcome.",
      state: engineering.states.open,
      by: engineering.roles.agent,
      run: ({ item }) => {
        item.transition(engineering.states.building, { implementer: "agent:someone-else" })
        return cachedOutcome
      },
    })

    const app = createProject({
      workflows: { code: engineering },
      operations: { returnCachedWithoutWriting, failWriteThenReturnCached },
    })
    app.create("code", "target", { ...baseCode, title: "Target item" })

    // Returning another item's passing outcome without writing refuses with `no_write` and target's own snapshot.
    const spoofed = app.run("target", "returnCachedWithoutWriting", "agent:dev")
    expect(spoofed.ok).toBe(false)
    expect(spoofed.writeMode).toBeNull()
    expect(spoofed.itemId).toBe("target")
    expect(spoofed.fromStatus).toBe("open")
    expect(spoofed.toStatus).toBe("open")
    expect(spoofed.failedConditions[0]?.kind).toBe("no_write")
    expect(spoofed.item?.id).toBe("target")
    expect(spoofed.item?.status).toBe("open")
    expect(app.get("target")?.status).toBe("open")

    // Returning another item's passing outcome after a failed handle write reports the failed write, not the return value.
    const failedThenCached = app.run("target", "failWriteThenReturnCached", "agent:dev")
    expect(failedThenCached.ok).toBe(false)
    expect(failedThenCached.writeMode).toBe("transition")
    expect(failedThenCached.itemId).toBe("target")
    expect(failedThenCached.toStatus).toBe("open")
    expect(failedThenCached.failedConditions[0]?.kind).toBe("write_check")
    expect(failedThenCached.item?.id).toBe("target")
    expect(app.get("target")?.status).toBe("open")
  })
})

describe("negative compile-time TypeScript checks", () => {
  test("tsc checks state-specific refinements and rejects invalid state schemas, foreign states/roles, raw strings, invalid inputs, unrefined access, and async operations", () => {
    // Positive sanity control: state-specific refinements across projects + multi-state narrowing compile cleanly.
    const positive = runTscOnSnippet(`
      import { Schema as S } from "effect"
      import { defineModel, operation } from ${JSON.stringify(WF_IMPORT)}
      import { engineering } from ${JSON.stringify(ENG_IMPORT)}
      import { manuscript } from ${JSON.stringify(JOURNAL_IMPORT)}
      import { delivery } from ${JSON.stringify(KILN_IMPORT)}
      import constructionProject from ${JSON.stringify(CONSTRUCTION_IMPORT)}
      import { shot } from ${JSON.stringify(FILM_IMPORT)}

      const refinedBuildingOp = operation({
        description: "Uses refined non-null implementer in building",
        state: engineering.states.building,
        by: engineering.roles.agent,
        input: S.Struct({ label: S.String }),
        run: ({ item, input }) => {
          const impl: string = item.data.implementer
          const lbl: string = input.label
          void impl
          void lbl
          return item.transition(engineering.states.in_review)
        },
      })

      const refinedApprovedOp = operation({
        description: "Uses refined non-null reviewer and reviewNote in approved",
        state: engineering.states.approved,
        by: engineering.roles.agent,
        run: ({ item }) => {
          const rev: string = item.data.reviewer
          const note: string = item.data.reviewNote
          void rev
          void note
          return item.transition(engineering.states.done)
        },
      })

      const refinedEditorOp = operation({
        description: "Uses refined non-empty responseLetters tuple in editor",
        state: manuscript.states.editor,
        by: manuscript.roles.editor,
        run: ({ item }) => {
          const firstLetter: string = item.data.responseLetters[0].letter
          void firstLetter
          return item.transition(manuscript.states.review)
        },
      })

      const refinedClosedRfiOp = operation({
        description: "Uses refined non-empty officialAnswers tuple in closed",
        state: constructionProject.workflows.rfi.states.closed,
        by: constructionProject.workflows.rfi.roles.manager,
        run: ({ item }) => {
          const firstCloser: string = item.data.officialAnswers[0].closedBy
          void firstCloser
          return item.transition(constructionProject.workflows.rfi.states.open)
        },
      })

      const refinedLandedDeliveryOp = operation({
        description: "Uses refined non-null landedRevision in landed",
        state: delivery.states.landed,
        by: delivery.roles.shipwright,
        run: ({ item }) => {
          const rev: string = item.data.landedRevision
          void rev
          return item.update({})
        },
      })

      const refinedSelectedShotOp = operation({
        description: "Uses refined non-null selection in selected",
        state: shot.states.selected,
        by: shot.roles.supervisor,
        run: ({ item }) => {
          const chosenTake: number = item.data.selection.takeNumber
          void chosenTake
          return item.update({})
        },
      })

      const multiOp = operation({
        description: "Narrows discriminated union across editor and review",
        states: [manuscript.states.editor, manuscript.states.review],
        by: manuscript.roles.editor,
        run: ({ item }) => {
          if (item.status === "editor") {
            const firstLetter: string = item.data.responseLetters[0].letter
            void firstLetter
          }
          return item.transition(manuscript.states.accepted)
        },
      })

      // Valid custom state schema refinement compiles cleanly.
      const validModel = defineModel({
        id: "valid-refine",
        description: "Valid refinement",
        schema: S.Struct({ title: S.String, count: S.Number }),
        states: {
          draft: { description: "Draft" },
          ready: {
            description: "Ready",
            schema: S.Struct({ title: S.String, count: S.Int }),
          },
        },
        roles: { owner: { description: "Owner" } },
      })

      void [
        refinedBuildingOp,
        refinedApprovedOp,
        refinedEditorOp,
        refinedClosedRfiOp,
        refinedLandedDeliveryOp,
        refinedSelectedShotOp,
        multiOp,
        validModel,
      ]
    `)
    expect(positive.ok).toBe(true)

    // 1. Foreign state in multi-state operation (even with same local id "open" or different owner).
    const mixedStates = runTscOnSnippet(`
      import { operation } from ${JSON.stringify(WF_IMPORT)}
      import { engineering } from ${JSON.stringify(ENG_IMPORT)}
      import { manuscript } from ${JSON.stringify(JOURNAL_IMPORT)}
      operation({
        description: "Mixed owners",
        states: [manuscript.states.review, engineering.states.open],
        run: ({ item }) => item.transition(manuscript.states.accepted),
      })
    `)
    expect(mixedStates.ok).toBe(false)

    // 2. Foreign role on operation.
    const foreignRole = runTscOnSnippet(`
      import { operation } from ${JSON.stringify(WF_IMPORT)}
      import { engineering } from ${JSON.stringify(ENG_IMPORT)}
      import { manuscript } from ${JSON.stringify(JOURNAL_IMPORT)}
      operation({
        description: "Foreign role",
        state: manuscript.states.review,
        by: engineering.roles.agent,
        run: ({ item }) => item.transition(manuscript.states.accepted),
      })
    `)
    expect(foreignRole.ok).toBe(false)

    // 3. Foreign target state in item.transition(...) inside operation.run.
    const foreignTransition = runTscOnSnippet(`
      import { operation } from ${JSON.stringify(WF_IMPORT)}
      import { engineering } from ${JSON.stringify(ENG_IMPORT)}
      import { manuscript } from ${JSON.stringify(JOURNAL_IMPORT)}
      operation({
        description: "Foreign transition target",
        state: manuscript.states.review,
        run: ({ item }) => item.transition(engineering.states.done),
      })
    `)
    expect(foreignTransition.ok).toBe(false)

    // 4. Raw string state in operation(...) or item.transition(...).
    const rawState = runTscOnSnippet(`
      import { operation } from ${JSON.stringify(WF_IMPORT)}
      import { manuscript } from ${JSON.stringify(JOURNAL_IMPORT)}
      operation({
        description: "Raw string state",
        state: "review",
        run: ({ item }) => item.transition(manuscript.states.accepted),
      })
    `)
    expect(rawState.ok).toBe(false)

    // 5. Wrong input property inferred from schema.
    const wrongInput = runTscOnSnippet(`
      import { Schema as S } from "effect"
      import { operation } from ${JSON.stringify(WF_IMPORT)}
      import { manuscript } from ${JSON.stringify(JOURNAL_IMPORT)}
      operation({
        description: "Wrong input field",
        state: manuscript.states.review,
        input: S.Struct({ letter: S.String }),
        run: ({ item, input }) => {
          const nope: number = input.letter
          void nope
          return item.transition(manuscript.states.accepted)
        },
      })
    `)
    expect(wrongInput.ok).toBe(false)

    // 6. State-specific refinement actually discriminates: `open` has `implementer: string | null`!
    const unrefinedAccess = runTscOnSnippet(`
      import { operation } from ${JSON.stringify(WF_IMPORT)}
      import { engineering } from ${JSON.stringify(ENG_IMPORT)}
      operation({
        description: "Cannot assume non-null implementer in open",
        state: engineering.states.open,
        run: ({ item }) => {
          const impl: string = item.data.implementer
          void impl
          return item.transition(engineering.states.building)
        },
      })
    `)
    expect(unrefinedAccess.ok).toBe(false)

    // 7. Foreign state in workflow transitions / extendWorkflow.
    const foreignExtend = runTscOnSnippet(`
      import { extendWorkflow } from ${JSON.stringify(COMPOSE_IMPORT)}
      import { engineering } from ${JSON.stringify(ENG_IMPORT)}
      import { manuscript } from ${JSON.stringify(JOURNAL_IMPORT)}
      extendWorkflow(engineering, {
        update: [{ from: manuscript.states.review, to: engineering.states.done }],
      })
    `)
    expect(foreignExtend.ok).toBe(false)

    // 8. State schema dropping a required base field (`title`) is rejected at compile time.
    const droppingStateSchema = runTscOnSnippet(`
      import { Schema as S } from "effect"
      import { defineModel } from ${JSON.stringify(WF_IMPORT)}
      defineModel({
        id: "drop-field",
        description: "Invalid state schema drops required base field",
        schema: S.Struct({ title: S.String, count: S.Number }),
        states: {
          draft: { description: "Draft" },
          ready: {
            description: "Ready",
            schema: S.Struct({ count: S.Number }),
          },
        },
        roles: { owner: { description: "Owner" } },
      })
    `)
    expect(droppingStateSchema.ok).toBe(false)

    // 9. State schema widening a base field type is rejected at compile time.
    const wideningStateSchema = runTscOnSnippet(`
      import { Schema as S } from "effect"
      import { defineModel } from ${JSON.stringify(WF_IMPORT)}
      defineModel({
        id: "widen-field",
        description: "Invalid state schema widens title to string | null",
        schema: S.Struct({ title: S.String, count: S.Number }),
        states: {
          ready: {
            description: "Ready",
            schema: S.Struct({ title: S.NullOr(S.String), count: S.Number }),
          },
        },
        roles: { owner: { description: "Owner" } },
      })
    `)
    expect(wideningStateSchema.ok).toBe(false)

    // 10. State schema adding a field absent from the base schema is rejected at compile time.
    const extraFieldStateSchema = runTscOnSnippet(`
      import { Schema as S } from "effect"
      import { defineModel } from ${JSON.stringify(WF_IMPORT)}
      defineModel({
        id: "extra-field",
        description: "Invalid state schema adds extra field",
        schema: S.Struct({ title: S.String, count: S.Number }),
        states: {
          ready: {
            description: "Ready",
            schema: S.Struct({ title: S.String, count: S.Number, extra: S.String }),
          },
        },
        roles: { owner: { description: "Owner" } },
      })
    `)
    expect(extraFieldStateSchema.ok).toBe(false)

    // 11. Unrefined Journal `review` state cannot assume `responseLetters[0]` is defined.
    const unrefinedJournal = runTscOnSnippet(`
      import { operation } from ${JSON.stringify(WF_IMPORT)}
      import { manuscript } from ${JSON.stringify(JOURNAL_IMPORT)}
      operation({
        description: "Cannot assume non-empty responseLetters in review",
        state: manuscript.states.review,
        run: ({ item }) => {
          const letter: string = item.data.responseLetters[0].letter
          void letter
          return item.transition(manuscript.states.accepted)
        },
      })
    `)
    expect(unrefinedJournal.ok).toBe(false)

    // 12. Async operation.run is rejected at compile time (operations are synchronous).
    const asyncOperation = runTscOnSnippet(`
      import { operation } from ${JSON.stringify(WF_IMPORT)}
      import { engineering } from ${JSON.stringify(ENG_IMPORT)}
      operation({
        description: "Async operation not allowed",
        state: engineering.states.open,
        run: async ({ item, actor }) => {
          return item.transition(engineering.states.building, { implementer: actor })
        },
      })
    `)
    expect(asyncOperation.ok).toBe(false)
  }, 60_000)
})

describe("independent graph introspection, runtime predicate text, and changed Journal threshold", () => {
  test("inspectWorkflow shows the state graph independently of operations and invokes ZERO predicates", () => {
    let calls = 0
    const m = defineModel({
      id: "probe",
      description: "Probe workflow.",
      schema: S.Struct({ count: S.Number }),
      states: {
        a: {
          description: "State A.",
          invariants: () => {
            calls++
            return true
          },
        },
        b: { description: "State B.", complete: true },
      },
      roles: {
        owner: {
          description: "Owner role.",
          matches: () => {
            calls++
            return true
          },
        },
      },
    })
    const wf = m.workflow({
      initial: m.states.a,
      updates: [
        {
          state: m.states.a,
          by: m.roles.owner,
          requires: () => {
            calls++
            return true
          },
          check: () => {
            calls++
            return true
          },
        },
      ],
      transitions: [
        {
          from: m.states.a,
          to: m.states.b,
          by: m.roles.owner,
          requires: () => {
            calls++
            return true
          },
          check: () => {
            calls++
            return true
          },
        },
      ],
      dependencies: () => {
        calls++
        return []
      },
    })

    const orient = inspectWorkflow(wf)
    expect(calls).toBe(0)
    expect(orient.id).toBe("probe")
    expect(orient.completeStates).toEqual(["b"])
    expect(orient.transitions).toHaveLength(1)
    expect(orient.updates).toHaveLength(1)
    expect(() => JSON.stringify(orient)).not.toThrow()
  })

  test("inspection NEVER runs operation.run (both static inspectProject and runtime inspectItem)", () => {
    let runCount = 0
    const explosiveOp = operation({
      description: "Throws if ever executed during inspection.",
      state: engineering.states.open,
      by: engineering.roles.agent,
      run: () => {
        runCount++
        throw new Error("Operation run must NEVER execute during inspection!")
      },
    })
    const proj: Project = {
      workflows: { code: engineering },
      operations: { explosiveOp },
    }

    const staticOrient = inspectProject(proj)
    expect(runCount).toBe(0)
    expect(staticOrient.operations.explosiveOp?.states).toEqual(["open"])
    expect(inspectOperation("explosiveOp", explosiveOp).workflow).toBe("code")

    const app = createProject(proj)
    app.create("code", "c-1", {
      title: "Inspect safely",
      parentId: null,
      blockedBy: [],
      implementer: null,
      reviewer: null,
      reviewNote: null,
      checks: [],
      outcome: null,
    })

    const itemOrient = inspectItem(app, "c-1", "agent:dev")
    expect(runCount).toBe(0)
    expect(itemOrient.operations).toHaveLength(1)
    expect(itemOrient.operations[0]?.operation).toBe("explosiveOp")
    expect(itemOrient.operations[0]?.status).toBe("ready")
  })

  test("describePredicate uses Function.prototype.toString.call on original function, captures boundArgs, and marks unavailable text honestly", () => {
    // Spoofing fn.toString cannot fool Function.prototype.toString.call.
    const realPred = ({ item }: { readonly item: { readonly data: { readonly n: number } } }) =>
      item.data.n > 5
    Object.defineProperty(realPred, "toString", { value: () => "SPOOFED" })
    const realDesc = describePredicate(realPred)
    expect(realDesc.status).toBe("available")
    if (realDesc.status === "available") {
      expect(realDesc.text).toContain("item.data.n > 5")
      expect(realDesc.text).not.toContain("SPOOFED")
    }

    // defineRule unwraps wrapper to inspect original inner function + boundArgs.
    const rule1 = atLeastReports(1)
    const rule2 = atLeastReports(2)
    const d1 = describePredicate(rule1)
    const d2 = describePredicate(rule2)
    expect(d1.status).toBe("available")
    expect(d2.status).toBe("available")
    if (d1.status === "available" && d2.status === "available") {
      expect(d1.text).toBe(d2.text)
      expect(d1.text).toContain("currentReports(item.data).length >= minReports")
      expect(d1.boundArgs).toEqual({ minReports: 1 })
      expect(d2.boundArgs).toEqual({ minReports: 2 })
    }

    // Native, bound, and proxied callables are honestly marked unavailable.
    expect(describePredicate(Boolean).status).toBe("unavailable")
    expect(describePredicate(realPred.bind(null)).status).toBe("unavailable")
    expect(describePredicate(new Proxy(realPred, {})).status).toBe("unavailable")
    expect(describePredicate("not-a-fn").status).toBe("unavailable")

    // defineRule returning a bound function still preserves boundArgs while marking text unavailable.
    const boundFactory = defineRule(
      function boundRule(limit: number) {
        return realPred.bind(null) as unknown as (ctx: any) => boolean
      },
      ["limit"],
    )
    const bd = describePredicate(boundFactory(7))
    expect(bd.status).toBe("unavailable")
    if (bd.status === "unavailable") {
      expect(bd.boundArgs).toEqual({ limit: 7 })
    }
  })

  test("all five projects orient cleanly (static + --demo + --changed-journal) and serialize to JSON", () => {
    for (const [name, proj] of Object.entries(EXAMPLE_PROJECTS)) {
      const st = inspectProject(proj)
      expect(() => JSON.stringify(st)).not.toThrow()
      expect(formatProjectOrientation(name, st)).toContain(`Static Orientation: ${name}`)

      const demo = runProjectDemo(name as keyof typeof EXAMPLE_PROJECTS)
      expect(() => JSON.stringify(demo)).not.toThrow()
      expect(formatItemOrientation(demo)).toContain("Runtime Orientation:")
    }

    const changed = runChangedJournalDemo()
    const reviseEdge = changed.beforeAct.transitions.find((t) => t.to === "revision")!
    expect(reviseEdge.status).toBe("blocked")
    const failedBefore = reviseEdge.failedConditions[0]!
    expect(failedBefore.kind).toBe("requires")
    expect(failedBefore.predicate?.status).toBe("available")
    if (failedBefore.predicate?.status === "available") {
      expect(failedBefore.predicate.name).toBe("atLeastReports")
      expect(failedBefore.predicate.boundArgs).toEqual({ minReports: 2 })
      expect(failedBefore.predicate.text).toContain("currentReports(item.data).length >= minReports")
    }
    expect(failedBefore.evidence.itemFields?.revision).toBe("r1")
    expect(Array.isArray(failedBefore.evidence.itemFields?.reports)).toBe(true)

    expect(changed.actAttempt.ok).toBe(false)
    expect(changed.actAttempt.failedConditions[0]?.kind).toBe("requires")
    expect(changed.actAttempt.failedConditions[0]?.evidence.boundArgs).toEqual({ minReports: 2 })
  })
})

describe("live policy edits, immutability, and runtime validation", () => {
  test("editing a Journal TS file on disk changes both execution and introspected boundArgs together", async () => {
    const dir = makeTempDir("atelier-yzrp-live-")
    try {
      const original = readFileSync(join(import.meta.dir, "examples/journal/atelier.ts"), "utf8")
      const rewritten = original
        .replace(`from "../../workflow.ts"`, `from ${JSON.stringify(WF_IMPORT)}`)
        .replace("requires: atLeastReports(1),", "requires: atLeastReports(2),")
      const editedPath = join(dir, "atelier.ts")
      writeFileSync(editedPath, rewritten, "utf8")

      const mod = await import(`${pathToFileURL(editedPath).href}?t=${Date.now()}`)
      const editedProject: Project = mod.default

      // Introspection shows boundArgs: { minReports: 2 } on review -> revision.
      const orient = inspectProject(editedProject)
      const revEdge = orient.workflows.manuscript!.transitions.find(
        (t) => t.from === "review" && t.to === "revision",
      )!
      expect(revEdge.requires[0]?.predicate.status).toBe("available")
      if (revEdge.requires[0]?.predicate.status === "available") {
        expect(revEdge.requires[0].predicate.boundArgs).toEqual({ minReports: 2 })
      }

      // Running the baseline Journal scenario against the edited project fails at revise on r1!
      const journalResult = runJournalCase(editedProject)
      expect(journalResult.passed).toBe(false)
      expect(
        journalResult.steps.some(
          (s) =>
            s.operation === "revise" &&
            !s.ok &&
            s.failedConditions[0]?.boundArgs?.minReports === 2,
        ),
      ).toBe(true)
      expect(journalResult.highlights[0]).toContain("revision=r1")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("Film: appending QC-passed invariant on `selected` blocks pending take 3 in both select op and direct transition without mutating base", () => {
    const baseShot = filmProject.workflows.shot
    const strictShot = extendWorkflow(baseShot, {
      states: [
        {
          state: baseShot.states.selected,
          appendInvariants: ({ item }) =>
            item.data.selection !== null &&
            findTake(item.data, item.data.selection.takeNumber)?.qcStatus === "passed",
        },
      ],
    })

    // Base workflow remains unmutated.
    expect(baseShot.states.selected.invariants).toHaveLength(2)
    expect(strictShot.states.selected.invariants).toHaveLength(3)

    const app = createProject({
      workflows: { shot: strictShot },
      operations: filmProject.operations,
    })
    app.create("shot", "shot-1", { shotCode: "SH042", takes: [], selection: null })
    expect(
      app.run("shot-1", "submitTake", "artist:maya", {
        takeNumber: 3,
        mediaUri: "studio://shots/SH042/take-003.exr",
        mediaDigest: "sha-t3",
        qcStatus: "pending",
        notes: "Pending QC",
      }).ok,
    ).toBe(true)

    const refusedOp = app.run("shot-1", "select", "supervisor:kiran", {
      takeNumber: 3,
      rationale: "Great eyeline",
    })
    expect(refusedOp.ok).toBe(false)
    expect(refusedOp.failedConditions[0]?.kind).toBe("invariant")
    expect(refusedOp.failedConditions[0]?.index).toBe(2)

    const refusedDirect = app.transition("shot-1", strictShot.states.selected, "supervisor:kiran", {
      selection: {
        takeNumber: 3,
        mediaUri: "studio://shots/SH042/take-003.exr",
        mediaDigest: "sha-t3",
        selectedBy: "supervisor:kiran",
        rationale: "Trying direct transition",
      },
    })
    expect(refusedDirect.ok).toBe(false)
    expect(refusedDirect.failedConditions[0]?.kind).toBe("invariant")
    expect(app.read(ShotData, "shot-1")!.status).toBe("review")
  })

  test("runtime validation rejects self-loops, duplicate edges, foreign states/roles, and invalid operations", () => {
    const m = defineModel({
      id: "bad",
      description: "Test model",
      schema: S.Struct({ x: S.Number }),
      states: {
        a: { description: "A" },
        b: { description: "B" },
      },
      roles: { r: { description: "Role" } },
    })

    // Self-loop transition is rejected (in-state edits belong in `updates`).
    expect(() =>
      m.workflow({
        initial: m.states.a,
        transitions: [{ from: m.states.a, to: m.states.a, by: m.roles.r }],
      }),
    ).toThrow(/self-loop/i)

    // Duplicate (from, to) transition is rejected.
    expect(() =>
      m.workflow({
        initial: m.states.a,
        transitions: [
          { from: m.states.a, to: m.states.b, by: m.roles.r },
          { from: m.states.a, to: m.states.b, by: m.roles.r },
        ],
      }),
    ).toThrow(/duplicate transition/i)

    // Mixing foreign states in operation(...) is rejected at runtime.
    expect(() =>
      operation({
        description: "Mixed",
        states: [m.states.a, engineering.states.open as any],
        run: () => {},
      }),
    ).toThrow(/foreign workflow/i)

    // Duplicate state in operation.states is rejected.
    expect(() =>
      operation({
        description: "Dup",
        states: [m.states.a, m.states.a],
        run: () => {},
      }),
    ).toThrow(/duplicate state/i)

    // Registering an operation whose workflow is missing from project.workflows is rejected.
    expect(() =>
      createProject({
        workflows: { code: engineering },
        operations: { report: journalProject.operations.report },
      }),
    ).toThrow(/not present in project\.workflows/i)

    // Validating malformed plain objects fails cleanly.
    expect(() => validateWorkflowDefinition({} as any)).toThrow()
    expect(() => validateOperationDefinition({} as any)).toThrow()

    // Construction invalid roster validation.
    expect(() => requestForInformation({ specialists: {} })).toThrow()
    expect(() =>
      requestForInformation({
        specialists: constructionSpecialists,
        requiredReplies: ["nonexistent" as any],
      }),
    ).toThrow()
  })
})

describe("dependency cycles, missing dependencies, reopen loops, and ordered batches", () => {
  const baseCode = {
    parentId: null,
    blockedBy: [] as string[],
    implementer: null,
    reviewer: null,
    reviewNote: null,
    checks: [] as { name: string; passed: boolean }[],
    outcome: null,
  }

  test("detects cycles and missing dependencies consistently while distinguishing reopen status loops", () => {
    const app = createProject({
      workflows: { code: engineering },
      operations: engineeringOperations,
    })
    app.create("code", "a", { ...baseCode, title: "A", blockedBy: ["b", "ghost"] })
    app.create("code", "b", { ...baseCode, title: "B", blockedBy: ["a"] })
    app.create("code", "c", { ...baseCode, title: "C", blockedBy: ["a"] })

    const report = app.findDependencyCycles()
    expect(report.cycles).toEqual([["a", "b"]])
    expect(report.blockedByCycle).toEqual({
      a: ["a", "b"],
      b: ["a", "b"],
      c: ["a", "b"],
    })
    expect(report.missingDependencies).toEqual({ a: ["ghost"] })
    expect(unfinishedDependencies({ item: app.read(engineering, "a")!, work: app.view() })).toEqual([
      "b",
      "ghost",
    ])

    expect(analyzeStatusLoops(constructionProject.workflows.rfi).reopenLoops).toEqual([
      ["open", "closed", "open"],
    ])
    expect(analyzeStatusLoops(journalProject.workflows.manuscript).reopenLoops).toEqual([
      ["review", "revision", "editor", "review"],
    ])
  })

  test("runBatch supports mixed direct writes and operations with partial success and no rollback", () => {
    const app = createProject({
      workflows: { code: engineering },
      operations: engineeringOperations,
    })
    app.create("code", "ok-1", { ...baseCode, title: "Starts fine" })
    app.create("code", "blocked-1", { ...baseCode, title: "Blocked", blockedBy: ["missing"] })
    app.create("code", "ok-2", { ...baseCode, title: "Also starts fine" })

    const outcomes = app.runBatch(
      [
        { itemId: "ok-1", operation: "start" },
        { itemId: "blocked-1", operation: "start" },
        { itemId: "ok-2", transition: engineering.states.building, patch: { implementer: "agent:dev" } },
      ],
      "agent:dev",
    )

    expect(outcomes.map((o) => o.ok)).toEqual([true, false, true])
    expect(app.get("ok-1")?.status).toBe("building")
    expect(app.get("blocked-1")?.status).toBe("open")
    expect(app.get("ok-2")?.status).toBe("building")
  })

  test("examples typecheck passes cleanly", () => {
    const res = runExamplesTypecheck()
    expect(res.ok).toBe(true)
  })
})

describe("read-reference immutability", () => {
  test("blocks direct mutation of read references from work.read, work.get, and work.list", () => {
    const app = createProject({ workflows: { code: engineering, delivery: kilnProject.workflows.delivery } })
    app.create("delivery", "d-1", {
      title: "Pipeline",
      workIds: ["c-1"],
      suitePassed: false,
      landedRevision: null,
    })
    const ref = app.read(DeliveryData, "d-1")!
    expect(() => {
      ;(ref.data as { suitePassed: boolean }).suitePassed = true
    }).toThrow()
    expect(() => {
      ;(ref.data.workIds as string[]).push("tampered")
    }).toThrow()
    expect(app.read(DeliveryData, "d-1")!.data.suitePassed).toBe(false)
    expect(app.read(DeliveryData, "d-1")!.data.workIds).toEqual(["c-1"])

    const locApp = createProject(localizationProject)
    locApp.create("source", "s-1", { key: "k", text: "Hello", revision: 1 })
    locApp.create("translation", "t-1", { sourceId: "s-1", locale: "fr-FR", text: "Salut", approvals: [] })
    const trRef = locApp.read(TranslationData, "t-1")!
    expect(() => {
      ;(trRef.data as { text: string }).text = "Mutated"
    }).toThrow()
  })
})
