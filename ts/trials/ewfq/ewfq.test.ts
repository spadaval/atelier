// Automated tests for the atelier-ewfq typed, introspectable state-machine trial.
import { describe, expect, spyOn, test } from "bun:test"
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Schema as S } from "effect"
import { extendWorkflow } from "./compose.ts"
import {
  allChecksPassed,
  CodeData,
  engineering,
  noUnfinishedDependencies,
  unfinishedDependencies,
} from "./engineering.ts"
import constructionProject, {
  requestForInformation,
  specialists,
} from "./examples/construction/atelier.ts"
import filmProject, { findTake, shot } from "./examples/film/atelier.ts"
import journalProject, { atLeastReports } from "./examples/journal/atelier.ts"
import kilnProject from "./examples/kiln/atelier.ts"
import localizationProject, {
  source,
  translation,
  TranslationData,
  translationFreshness,
} from "./examples/localization/atelier.ts"
import {
  explainOutcome,
  inspectItem,
  inspectProject,
  inspectWorkflow,
  withSourceResolver,
} from "./introspect.ts"
import { EXAMPLE_PROJECTS, runChangedJournalDemo } from "./orient.ts"
import { runAll, runExamplesTypecheck, runJournalCase } from "./run.ts"
import {
  analyzeStatusLoops,
  createProject,
  defineModel,
  defineRule,
  type ReadContext,
  type StatePredicate,
  type Workflow,
} from "./workflow.ts"

const BASE_CODE = {
  parentId: null,
  blockedBy: [] as string[],
  implementer: null,
  reviewer: null,
  reviewNote: null,
  checks: [] as { name: string; passed: boolean }[],
  outcome: null,
}

function runTempTypecheck(sourceCode: string): { exitCode: number | null; output: string } {
  const tsRoot = join(import.meta.dir, "../..")
  const tscBin = join(tsRoot, "node_modules/.bin/tsc")
  const effectEntry = join(tsRoot, "node_modules/effect/dist/index.d.ts")
  const dir = mkdtempSync(join(tmpdir(), "atelier-ewfq-neg-tsc-"))
  try {
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, "check.ts"), sourceCode, "utf8")
    writeFileSync(
      join(dir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          strict: true,
          target: "ESNext",
          module: "Preserve",
          moduleResolution: "bundler",
          allowImportingTsExtensions: true,
          verbatimModuleSyntax: true,
          skipLibCheck: true,
          noEmit: true,
          paths: { effect: [effectEntry] },
        },
        include: ["./check.ts"],
      }),
      "utf8",
    )
    const proc = Bun.spawnSync([tscBin, "--noEmit", "-p", join(dir, "tsconfig.json")], {
      cwd: tsRoot,
      stdout: "pipe",
      stderr: "pipe",
    })
    return {
      exitCode: proc.exitCode,
      output: proc.stdout.toString() + proc.stderr.toString(),
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function listExampleTsFiles(dir = join(import.meta.dir, "examples")): readonly string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      out.push(...listExampleTsFiles(full))
    } else if (entry.name.endsWith(".ts")) {
      out.push(full)
    }
  }
  return out.sort()
}

describe("atelier-ewfq trial runner", () => {
  test("typechecks all five editable atelier.ts examples and passes all 101 action outcomes across 7 scenarios", () => {
    const report = runAll()
    expect(report.typecheck.ok).toBe(true)
    expect(report.passed).toBe(true)
    expect(report.cases.length).toBe(7)
    let totalSteps = 0
    for (const c of report.cases) {
      expect(c.passed).toBe(true)
      expect(c.failures).toEqual([])
      totalSteps += c.steps.length
      for (const s of c.steps) {
        expect(s.otherItemsUnchanged).toBe(true)
      }
    }
    expect(totalSteps).toBe(101)
  })

  test("negative typecheck: tsc rejects foreign states with same local ID, raw strings, missing explicit to, wrong inputs, non-boolean predicates, and invalid extensions", () => {
    const workflowPath = join(import.meta.dir, "workflow.ts")
    const composePath = join(import.meta.dir, "compose.ts")
    const engineeringPath = join(import.meta.dir, "engineering.ts")
    const kilnPath = join(import.meta.dir, "examples/kiln/atelier.ts")
    const filmPath = join(import.meta.dir, "examples/film/atelier.ts")
    const constructionPath = join(import.meta.dir, "examples/construction/atelier.ts")

    // 1. Foreign state with the EXACT SAME local ID ("open" from delivery used in engineering/code)
    const foreignSameIdState = runTempTypecheck(`
import { extendWorkflow } from ${JSON.stringify(composePath)}
import { engineering } from ${JSON.stringify(engineeringPath)}
import { delivery } from ${JSON.stringify(kilnPath)}

export const wf = extendWorkflow(engineering, {
  update: [
    { from: delivery.states.open, on: engineering.actions.start },
  ],
})
`)
    expect(foreignSameIdState.exitCode).not.toBe(0)
    expect(foreignSameIdState.output).toContain('"delivery"')

    // 2. Foreign state with same local ID in defineModel().workflow() initial & transition row
    const foreignInitialAndRow = runTempTypecheck(`
import { Schema as S } from "effect"
import { defineModel } from ${JSON.stringify(workflowPath)}

const D = S.Struct({ x: S.Number })
const m1 = defineModel({
  id: "alpha",
  description: "Alpha",
  schema: D,
  states: { open: { description: "Open" }, done: { description: "Done", complete: true } },
  roles: { owner: { description: "Owner" } },
  actions: { go: { description: "Go" } },
})
const m2 = defineModel({
  id: "beta",
  description: "Beta",
  schema: D,
  states: { open: { description: "Open" } },
  roles: { owner: { description: "Owner" } },
  actions: { go: { description: "Go" } },
})

export const bad = m1.workflow({
  initial: m2.states.open,
  transitions: [
    { from: m2.states.open, on: m2.actions.go, to: m1.states.done, by: m2.roles.owner },
  ],
})
`)
    expect(foreignInitialAndRow.exitCode).not.toBe(0)
    expect(foreignInitialAndRow.output).toContain('"beta"')

    // 3. Raw string references for initial, from, on, to, by
    const rawStrings = runTempTypecheck(`
import { Schema as S } from "effect"
import { defineModel } from ${JSON.stringify(workflowPath)}

const m = defineModel({
  id: "demo",
  description: "Demo",
  schema: S.Struct({ x: S.Number }),
  states: { review: { description: "Review" }, accepted: { description: "Accepted", complete: true } },
  roles: { editor: { description: "Editor" } },
  actions: { accept: { description: "Accept" } },
})

export const bad = m.workflow({
  initial: "review",
  transitions: [
    { from: "review", on: "accept", to: "accepted", by: "editor" },
  ],
})
`)
    expect(rawStrings.exitCode).not.toBe(0)

    // 4. Omitting explicit `to` (must use explicit self-loops)
    const missingExplicitTo = runTempTypecheck(`
import { Schema as S } from "effect"
import { defineModel } from ${JSON.stringify(workflowPath)}

const m = defineModel({
  id: "demo",
  description: "Demo",
  schema: S.Struct({ x: S.Number }),
  states: { review: { description: "Review" } },
  roles: { referee: { description: "Referee" } },
  actions: { report: { description: "Report" } },
})

export const bad = m.workflow({
  initial: m.states.review,
  transitions: [
    { from: m.states.review, on: m.actions.report, by: m.roles.referee },
  ],
})
`)
    expect(missingExplicitTo.exitCode).not.toBe(0)
    expect(missingExplicitTo.output).toContain("to")

    // 5. Wrong action input property in inline validate
    const badInlineInputProp = runTempTypecheck(`
import { Schema as S } from "effect"
import { defineModel } from ${JSON.stringify(workflowPath)}
import { ShotData } from ${JSON.stringify(filmPath)}

const m = defineModel({
  id: "shotCheck",
  description: "Shot check",
  schema: ShotData,
  states: { review: { description: "Review" }, selected: { description: "Selected", complete: true } },
  roles: { supervisor: { description: "Supervisor" } },
  actions: { select: { description: "Select", input: S.Struct({ takeNumber: S.Number }) } },
})

export const wf = m.workflow({
  initial: m.states.review,
  transitions: [
    {
      from: m.states.review,
      on: m.actions.select,
      to: m.states.selected,
      by: m.roles.supervisor,
      validate: ({ input }) => input.mediaDigest.length > 0,
    },
  ],
})
`)
    expect(badInlineInputProp.exitCode).not.toBe(0)
    expect(badInlineInputProp.output).toContain("mediaDigest")

    // 6. Passing input-expecting apply to a no-input action
    const badNoInputApply = runTempTypecheck(`
import { Schema as S } from "effect"
import { defineModel } from ${JSON.stringify(workflowPath)}
import { shot, ShotData } from ${JSON.stringify(filmPath)}

const m = defineModel({
  id: "shotNoInput",
  description: "Shot no input",
  schema: ShotData,
  states: { review: { description: "Review" } },
  roles: { artist: { description: "Artist" } },
  actions: { ping: { description: "No input action" } },
})

export const wf = m.workflow({
  initial: m.states.review,
  transitions: [
    {
      from: m.states.review,
      on: m.actions.ping,
      to: m.states.review,
      by: m.roles.artist,
      apply: ({ item, input }) => ({ ...item.data, shotCode: input.takeNumber.toString() }),
    },
  ],
})
`)
    expect(badNoInputApply.exitCode).not.toBe(0)

    // 7. Non-boolean predicates rejected in by, requires, validate, and role.matches
    const nonBooleanPredicates = runTempTypecheck(`
import { Schema as S } from "effect"
import { defineModel } from ${JSON.stringify(workflowPath)}

const m = defineModel({
  id: "nonBool",
  description: "Non boolean predicates",
  schema: S.Struct({ count: S.Number }),
  states: { open: { description: "Open" } },
  roles: {
    badRole: {
      description: "Bad role",
      matches: ({ actor }) => "not authorized",
    },
  },
  actions: {
    act: { description: "Act", input: S.Struct({ n: S.Number }) },
  },
})

export const wf = m.workflow({
  initial: m.states.open,
  transitions: [
    {
      from: m.states.open,
      on: m.actions.act,
      to: m.states.open,
      by: ({ actor }) => actor,
      requires: ({ item }) => item.data.count > 0 ? undefined : "count too low",
      validate: ({ input }) => input.n,
    },
  ],
})
`)
    expect(nonBooleanPredicates.exitCode).not.toBe(0)
    expect(nonBooleanPredicates.output).toContain("boolean")

    // 8. Unknown required discipline in requestForInformation
    const badRequiredDiscipline = runTempTypecheck(`
import { requestForInformation } from ${JSON.stringify(constructionPath)}

export const wf = requestForInformation({
  specialists: {
    "specialist:mep": "mep",
    "specialist:structural": "structural",
  },
  requiredReplies: ["plumbing"],
})
`)
    expect(badRequiredDiscipline.exitCode).not.toBe(0)
    expect(badRequiredDiscipline.output).toContain("plumbing")

    // 9. Colliding added action key in extendWorkflow
    const collidingActionKey = runTempTypecheck(`
import { extendWorkflow } from ${JSON.stringify(composePath)}
import { engineering } from ${JSON.stringify(engineeringPath)}

export const wf = extendWorkflow(engineering, {
  actions: {
    complete: { description: "Duplicate action name" },
  },
})
`)
    expect(collidingActionKey.exitCode).not.toBe(0)

    // 10. Wrong domain rule passed to extendWorkflow appendRequires
    const wrongDomainRule = runTempTypecheck(`
import { extendWorkflow } from ${JSON.stringify(composePath)}
import { engineering } from ${JSON.stringify(engineeringPath)}
import type { StatePredicate } from ${JSON.stringify(workflowPath)}
import type { RfiData } from ${JSON.stringify(constructionPath)}

const rfiRule: StatePredicate<typeof RfiData.Type, "open" | "closed"> = ({ item }) =>
  item.data.drawingRevision.length > 0

export const wf = extendWorkflow(engineering, {
  update: [
    {
      from: engineering.states.approved,
      on: engineering.actions.complete,
      appendRequires: rfiRule,
    },
  ],
})
`)
    expect(wrongDomainRule.exitCode).not.toBe(0)

    // 11. Wrong input field in extendWorkflow appendValidate
    const wrongInputInExtend = runTempTypecheck(`
import { extendWorkflow } from ${JSON.stringify(composePath)}
import { shot } from ${JSON.stringify(filmPath)}

export const wf = extendWorkflow(shot, {
  update: [
    {
      from: shot.states.review,
      on: shot.actions.select,
      appendValidate: ({ input }) => input.mediaUri.length > 0,
    },
  ],
})
`)
    expect(wrongInputInExtend.exitCode).not.toBe(0)
    expect(wrongInputInExtend.output).toContain("mediaUri")
  })

  test("source audit: examples and core contain no storage/Git imports, untyped casts, Function.toString, or empty rule arrays", () => {
    const exampleFiles = listExampleTsFiles()
    for (const project of ["kiln", "journal", "construction", "localization", "film"]) {
      expect(exampleFiles).toContain(join(import.meta.dir, "examples", project, "atelier.ts"))
    }
    for (const file of [...exampleFiles, join(import.meta.dir, "engineering.ts")]) {
      const src = readFileSync(file, "utf8")
      const codeOnly = src
        .split("\n")
        .filter((line) => !line.trimStart().startsWith("import ") && !line.trimStart().startsWith("//"))
        .join("\n")
        .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g, '""')
      expect(src).not.toContain("node:fs")
      expect(src).not.toContain("node:child_process")
      expect(src).not.toContain("Bun.spawn")
      expect(src).not.toContain("Function.toString")
      expect(src).not.toContain(".toString(")
      expect(codeOnly).not.toMatch(/\bas\s+(?!const\b)[A-Za-z{[]/)
      expect(src).not.toMatch(/\b(?:requires|validate):\s*\[\s*\]/)
    }

    // Core framework & introspection modules must NEVER call Function.toString or fn.toString().
    for (const coreFile of ["workflow.ts", "compose.ts", "introspect.ts", "orient.ts"]) {
      const src = readFileSync(join(import.meta.dir, coreFile), "utf8")
      const nonComment = src
        .split("\n")
        .filter((line) => !line.trimStart().startsWith("//") && !line.trimStart().startsWith("*"))
        .join("\n")
      expect(nonComment).not.toMatch(/\bFunction(?:\.prototype)?\.toString\b/)
      expect(nonComment).not.toMatch(/\b(?:predicate|pred|fn|rule|factory)\.toString\s*\(/)
    }
  })

  test("all five authoring paths produce ordinary plain Workflow values with explicit complete states", () => {
    const workflows: readonly Workflow<any, any, any, any, any>[] = [
      constructionProject.rfi,
      journalProject.manuscript,
      filmProject.shot,
      localizationProject.source,
      localizationProject.translation,
      kilnProject.code,
      kilnProject.delivery,
      kilnProject.ship,
      kilnProject.designQuestion,
    ]
    for (const wf of workflows) {
      expect(Object.getPrototypeOf(wf)).toBe(Object.prototype)
      expect(Object.is(wf.states[wf.initial.id], wf.initial)).toBe(true)
      expect(wf.transitions.length).toBeGreaterThan(0)
    }

    // Completion is independent from outgoing transitions:
    // closed (Construction), accepted (Kiln ship), and decided (Kiln designQuestion) are complete AND have outgoing rows!
    expect(constructionProject.rfi.states.closed.complete).toBe(true)
    expect(constructionProject.rfi.transitions.some((r) => r.from.id === "closed")).toBe(true)

    expect(kilnProject.ship.states.accepted.complete).toBe(true)
    expect(kilnProject.ship.transitions.some((r) => r.from.id === "accepted")).toBe(true)

    expect(kilnProject.designQuestion.states.decided.complete).toBe(true)
    expect(kilnProject.designQuestion.transitions.some((r) => r.from.id === "decided")).toBe(true)

    // Localization's active state is ongoing (not complete) despite only having self-loops.
    expect(localizationProject.source.states.active.complete).toBe(false)
    expect(localizationProject.translation.states.active.complete).toBe(false)

    // Journal accept uses two separate rows (editor -> accepted, review -> accepted) sharing one action & input schema.
    const acceptRows = journalProject.manuscript.transitions.filter((r) => r.on.id === "accept")
    expect(acceptRows).toHaveLength(2)
    expect(acceptRows.map((r) => `${r.from.id}->${r.to.id}`)).toEqual([
      "editor->accepted",
      "review->accepted",
    ])
    expect(acceptRows[0]!.on).toBe(acceptRows[1]!.on)
    expect(acceptRows[0]!.on.input).toBeDefined()
  })
})

describe("static & runtime orientation, source provenance, and changed rules", () => {
  test("static orientation across all five projects is serializable, complete, and invokes ZERO predicates or effects", async () => {
    const fnToStringSpy = spyOn(Function.prototype, "toString")
    try {
      await withSourceResolver(async (resolver) => {
        for (const [name, project] of Object.entries(EXAMPLE_PROJECTS)) {
          const orient = await inspectProject(project, resolver)
          const roundTrip = JSON.parse(JSON.stringify(orient))
          expect(roundTrip).toEqual(orient)

          for (const wf of Object.values(orient.workflows)) {
            expect(wf.description.length).toBeGreaterThan(0)
            expect(wf.states.length).toBeGreaterThan(0)
            expect(wf.roles.length).toBeGreaterThan(0)
            for (const r of wf.roles) {
              expect(r.description.length).toBeGreaterThan(0)
            }
            expect(wf.graph.edges.length).toBe(wf.transitions.length)
            for (const tr of wf.transitions) {
              if (tr.by) expect(tr.by.source.status).not.toBe("unsupported")
              for (const req of tr.requires) expect(req.source.status).not.toBe("unsupported")
              for (const val of tr.validate) expect(val.source.status).not.toBe("unsupported")
            }
          }

          if (name === "journal") {
            const ms = orient.workflows.manuscript!
            expect(ms.completeStates).toEqual(["accepted"])
            expect(ms.graph.sameStateActions).toEqual([{ state: "review", action: "report" }])
            expect(ms.actions.find((a) => a.id === "accept")?.inputFields.map((f) => f.name)).toEqual(["letter"])
          }
          if (name === "construction") {
            const rfi = orient.workflows.rfi!
            expect(rfi.completeStates).toEqual(["closed"])
            expect(rfi.roles.find((r) => r.id === "specialist")?.matcherKind).toBe("predicate")
          }
        }
      })
      expect(fnToStringSpy).not.toHaveBeenCalled()
    } finally {
      fnToStringSpy.mockRestore()
    }
  })

  test("structural inspection NEVER invokes predicates, role matchers, dependency queries, or apply effects", async () => {
    let calls = 0
    const bump = () => {
      calls++
      throw new Error("Structural inspection must not execute predicates or effects!")
    }

    const spyModel = defineModel({
      id: "spy",
      description: "Workflow asserting zero runtime execution during structural inspection.",
      schema: S.Struct({ count: S.Number }),
      states: {
        open: { description: "Open state" },
        done: { description: "Done state", complete: true },
      },
      roles: {
        guarded: {
          description: "Role with throwing matcher",
          matches: () => {
            bump()
            return true
          },
        },
      },
      actions: {
        finish: {
          description: "Finish item",
          input: S.Struct({ note: S.String }),
        },
      },
    })

    const spyWf = spyModel.workflow({
      initial: spyModel.states.open,
      dependencies: () => {
        bump()
        return []
      },
      transitions: [
        {
          from: spyModel.states.open,
          on: spyModel.actions.finish,
          to: spyModel.states.done,
          by: spyModel.roles.guarded,
          requires: () => {
            bump()
            return true
          },
          validate: () => {
            bump()
            return true
          },
          apply: ({ item }) => {
            bump()
            return item.data
          },
        },
      ],
    })

    const orient = await inspectWorkflow(spyWf)
    expect(calls).toBe(0)
    expect(orient.transitions).toHaveLength(1)
    expect(orient.transitions[0]?.requires[0]?.source.status).toBe("resolved")
  })

  test("runtime item orientation reuses real checks, surfaces pass/fail/needs_input + evidence, and NEVER runs apply effects", async () => {
    let applyCalls = 0
    const m = defineModel({
      id: "effectGuard",
      description: "Verifies inspectItem never runs apply effects.",
      schema: S.Struct({ ready: S.Boolean }),
      states: {
        open: { description: "Open" },
        done: { description: "Done", complete: true },
      },
      roles: {
        worker: { description: "Worker" },
      },
      actions: {
        finish: { description: "Finish without input" },
        finishWithNote: { description: "Finish with note", input: S.Struct({ note: S.NonEmptyString }) },
      },
    })
    const wf = m.workflow({
      initial: m.states.open,
      transitions: [
        {
          from: m.states.open,
          on: m.actions.finish,
          to: m.states.done,
          by: m.roles.worker,
          requires: ({ item }) => item.data.ready,
          apply: ({ item }) => {
            applyCalls++
            return item.data
          },
        },
        {
          from: m.states.open,
          on: m.actions.finishWithNote,
          to: m.states.done,
          by: m.roles.worker,
          requires: ({ item }) => item.data.ready,
          validate: ({ input }) => input.note.length >= 3,
          apply: ({ item }) => {
            applyCalls++
            return item.data
          },
        },
      ],
    })

    const app = createProject({ item: wf })
    app.create("item", "i-1", { ready: true })

    const orient = await inspectItem(app, "i-1", "worker:alex")
    expect(applyCalls).toBe(0)
    expect(app.get("i-1")?.status).toBe("open")

    const rowFinish = orient.applicableRows.find((r) => r.on === "finish")!
    expect(rowFinish.status).toBe("ready")
    expect(rowFinish.conditions.every((c) => c.status === "pass")).toBe(true)

    const rowNote = orient.applicableRows.find((r) => r.on === "finishWithNote")!
    expect(rowNote.status).toBe("needs_input")
    expect(rowNote.conditions.find((c) => c.kind === "authority")?.status).toBe("pass")
    expect(rowNote.conditions.find((c) => c.kind === "requires")?.status).toBe("pass")
    expect(rowNote.conditions.find((c) => c.kind === "input_schema")?.status).toBe("needs_input")
    expect(rowNote.conditions.find((c) => c.kind === "input_check")?.status).toBe("needs_input")

    // Even when valid input is passed to inspectItem, apply still does NOT run!
    const withInput = await inspectItem(app, "i-1", "worker:alex", {
      action: "finishWithNote",
      input: { note: "ok!" },
    })
    expect(applyCalls).toBe(0)
    expect(withInput.applicableRows[0]?.status).toBe("ready")
    expect(app.get("i-1")?.status).toBe("open")
  })

  test("changed Journal report count demo reports failed condition, TypeScript source, actual arg minReports=2, helper currentReports, and evidence", async () => {
    const fnToStringSpy = spyOn(Function.prototype, "toString")
    try {
      const demo = await runChangedJournalDemo()
      expect(JSON.parse(JSON.stringify(demo))).toEqual(demo)

      const reviseRow = demo.beforeAct.applicableRows.find((r) => r.on === "revise")!
      expect(reviseRow.status).toBe("blocked")
      expect(reviseRow.conditions.find((c) => c.kind === "authority")?.status).toBe("pass")
      const failedReq = reviseRow.failedConditions[0]!
      expect(failedReq.kind).toBe("requires")
      expect(failedReq.status).toBe("fail")
      expect(failedReq.evidence.ruleArgs).toEqual([2])
      expect(failedReq.evidence.itemFields?.revision).toBe("r1")
      expect((failedReq.evidence.itemFields?.reports as readonly unknown[])?.length).toBe(1)

      expect(failedReq.source?.status).toBe("resolved")
      if (failedReq.source?.status === "resolved") {
        expect(failedReq.source.code).toContain("atLeastReports(2)")
        expect(failedReq.source.factory?.name).toBe("atLeastReports")
        expect(failedReq.source.factory?.args).toEqual([{ name: "minReports", value: 2 }])
        expect(failedReq.source.factory?.code).toContain("currentReports(item.data).length >= minReports")
        expect(failedReq.source.helpers.some((h) => h.name === "currentReports")).toBe(true)
      }

      // Acting on revise rechecks and produces the same failed condition and source!
      expect(demo.actAttempt.ok).toBe(false)
      expect(demo.actAttempt.failedConditions[0]?.kind).toBe("requires")
      expect(demo.actAttempt.failedConditions[0]?.evidence.ruleArgs).toEqual([2])
      expect(fnToStringSpy).not.toHaveBeenCalled()
    } finally {
      fnToStringSpy.mockRestore()
    }
  })

  test("editing an actual Journal TS module on disk changes both behavior and introspected source/args together", async () => {
    const dir = mkdtempSync(join(tmpdir(), "atelier-ewfq-edit-journal-"))
    try {
      const originalSrc = readFileSync(join(import.meta.dir, "examples/journal/atelier.ts"), "utf8")
      const workflowImport = join(import.meta.dir, "workflow.ts")
      const effectImport = Bun.resolveSync("effect", import.meta.dir)
      const editedSrc = originalSrc
        .replace('"effect"', JSON.stringify(effectImport))
        .replace("../../workflow.ts", workflowImport)
        .replace("requires: atLeastReports(1),", "requires: atLeastReports(2),")
      const tempFile = join(dir, "atelier.ts")
      writeFileSync(tempFile, editedSrc, "utf8")

      const mod = (await import(`${tempFile}?t=${Date.now()}`)) as {
        default: typeof journalProject
      }
      const app = createProject(mod.default)
      app.create("manuscript", "ms-edit", {
        title: "Edited Policy Test",
        revision: "r1",
        reports: [],
        responseLetters: [],
        decisions: [],
      })
      app.run("ms-edit", "submit", "author:nina")
      app.run("ms-edit", "report", "referee:omar", {
        recommendation: "revise",
        summary: "One report only",
      })

      const orient = await inspectItem(app, "ms-edit", "editor:lin", { action: "revise" })
      const failed = orient.applicableRows[0]?.failedConditions[0]!
      expect(failed.kind).toBe("requires")
      expect(failed.evidence.ruleArgs).toEqual([2])
      expect(failed.source?.status).toBe("resolved")
      if (failed.source?.status === "resolved") {
        expect(failed.source.location.file).toBe(tempFile)
        expect(failed.source.code).toBe("atLeastReports(2)")
        expect(failed.source.factory?.args).toEqual([{ name: "minReports", value: 2 }])
        expect(failed.source.helpers.some((h) => h.name === "currentReports")).toBe(true)
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("explicitly reports unsupported source provenance for dynamic Function constructors and untracked closures without calling Function.toString", async () => {
    const fnToStringSpy = spyOn(Function.prototype, "toString")
    try {
      const m = defineModel({
        id: "unsup",
        description: "Tests explicit unsupported source provenance.",
        schema: S.Struct({ x: S.Number }),
        states: { open: { description: "Open" }, done: { description: "Done", complete: true } },
        roles: { actor: { description: "Actor" } },
        actions: {
          dynFn: { description: "Uses new Function" },
          dynArray: { description: "Uses dynamic array without defineRule" },
        },
      })

      const dynamicRules = [1].map((n): StatePredicate<{ x: number }, "open" | "done"> => ({ item }) => item.data.x >= n)

      const wf = m.workflow({
        initial: m.states.open,
        transitions: [
          {
            from: m.states.open,
            on: m.actions.dynFn,
            to: m.states.done,
            by: m.roles.actor,
            requires: new Function("ctx", "return false") as StatePredicate<{ x: number }, "open" | "done">,
          },
          {
            from: m.states.open,
            on: m.actions.dynArray,
            to: m.states.done,
            by: m.roles.actor,
            requires: dynamicRules,
          },
        ],
      })

      const staticOrient = await inspectWorkflow(wf)
      expect(staticOrient.transitions[0]?.requires[0]?.source.status).toBe("unsupported")
      if (staticOrient.transitions[0]?.requires[0]?.source.status === "unsupported") {
        expect(staticOrient.transitions[0].requires[0].source.reason).toContain("Constructor expression")
      }
      expect(staticOrient.transitions[1]?.requires[0]?.source.status).toBe("unsupported")
      if (staticOrient.transitions[1]?.requires[0]?.source.status === "unsupported") {
        expect(staticOrient.transitions[1].requires[0].source.reason).toContain("defineRule")
      }

      const app = createProject({ u: wf })
      app.create("u", "u-1", { x: 0 })
      const runtimeOrient = await inspectItem(app, "u-1", "actor:sam")
      expect(runtimeOrient.applicableRows[0]?.failedConditions[0]?.source?.status).toBe("unsupported")
      expect(runtimeOrient.applicableRows[1]?.failedConditions[0]?.source?.status).toBe("unsupported")
      expect(fnToStringSpy).not.toHaveBeenCalled()
    } finally {
      fnToStringSpy.mockRestore()
    }
  })

  test("guards predicate arrays, transition tables, extendWorkflow update/add tables, and object spreads against wrong-source attribution", async () => {
    await withSourceResolver(async (resolver) => {
      type CountData = { readonly count: number }
      type CountStatus = "open" | "done"

      const m = defineModel({
        id: "spreadGuard",
        description: "Regression coverage for array and object spreads in provenance.",
        schema: S.Struct({ count: S.Number }),
        states: {
          open: { description: "Open" },
          done: { description: "Done", complete: true },
        },
        roles: { actor: { description: "Actor" } },
        actions: {
          predSpread: { description: "Predicate array with 2-entry spread followed by literal" },
          emptyPredSpread: { description: "Predicate array with literal before empty spread and literals after" },
          valSpread: {
            description: "Validate array with 2-entry spread followed by literal",
            input: S.Struct({ step: S.Number }),
          },
          objOverride: { description: "Transition row where object spread overrides requires" },
          objSafePrefix: { description: "Transition row where explicit requires follows object spread" },
        },
      })

      const common: StatePredicate<CountData, CountStatus>[] = [
        ({ item }) => item.data.count > 2,
        ({ item }) => item.data.count > 1,
      ]
      const emptyPreds: StatePredicate<CountData, CountStatus>[] = []
      const commonVal = [
        ({ input }: { readonly input: { readonly step: number } }) => input.step > 2,
        ({ input }: { readonly input: { readonly step: number } }) => input.step > 1,
      ]
      const overrideRequires: { readonly requires?: StatePredicate<CountData, CountStatus> } = {
        requires: ({ item }) => item.data.count > 100,
      }
      const baseRowDefaults = {
        requires: (({ item }: ReadContext<CountData, CountStatus>) => item.data.count > 999) as StatePredicate<
          CountData,
          CountStatus
        >,
      }

      const wf = m.workflow({
        initial: m.states.open,
        transitions: [
          {
            from: m.states.open,
            on: m.actions.predSpread,
            to: m.states.done,
            by: m.roles.actor,
            requires: [...common, ({ item }) => item.data.count > 0],
          },
          {
            from: m.states.open,
            on: m.actions.emptyPredSpread,
            to: m.states.done,
            by: m.roles.actor,
            requires: [
              ({ item }) => item.data.count > 10,
              ...emptyPreds,
              ({ item }) => item.data.count > 5,
              ({ item }) => item.data.count > 0,
            ],
          },
          {
            from: m.states.open,
            on: m.actions.valSpread,
            to: m.states.done,
            by: m.roles.actor,
            validate: [...commonVal, ({ input }) => input.step > 0],
          },
          {
            from: m.states.open,
            on: m.actions.objOverride,
            to: m.states.done,
            by: m.roles.actor,
            requires: ({ item }) => item.data.count > 0,
            ...overrideRequires,
          },
          {
            ...baseRowDefaults,
            from: m.states.open,
            on: m.actions.objSafePrefix,
            to: m.states.done,
            by: m.roles.actor,
            requires: ({ item }) => item.data.count > 5,
          },
        ],
      })

      // 1. Structural inspection
      const staticOrient = await inspectWorkflow(wf, resolver)

      // Exact reviewer repro: [...common, count > 0] -> all 3 unsupported, none attributed to count > 0
      const predSpreadRow = staticOrient.transitions.find((t) => t.on === "predSpread")!
      expect(predSpreadRow.requires).toHaveLength(3)
      for (const req of predSpreadRow.requires) {
        expect(req.source.status).toBe("unsupported")
      }

      // [count > 10, ...emptyPreds, count > 5, count > 0] -> index 0 resolves, indices 1 & 2 unsupported
      const emptySpreadRow = staticOrient.transitions.find((t) => t.on === "emptyPredSpread")!
      expect(emptySpreadRow.requires).toHaveLength(3)
      expect(emptySpreadRow.requires[0]?.source.status).toBe("resolved")
      if (emptySpreadRow.requires[0]?.source.status === "resolved") {
        expect(emptySpreadRow.requires[0].source.code).toContain("count > 10")
      }
      expect(emptySpreadRow.requires[1]?.source.status).toBe("unsupported")
      expect(emptySpreadRow.requires[2]?.source.status).toBe("unsupported")

      // validate spread: all 3 unsupported
      const valSpreadRow = staticOrient.transitions.find((t) => t.on === "valSpread")!
      expect(valSpreadRow.validate).toHaveLength(3)
      for (const val of valSpreadRow.validate) {
        expect(val.source.status).toBe("unsupported")
      }

      // object spread after requires overrides requires -> unsupported (never attributes count > 0)
      const objOverrideRow = staticOrient.transitions.find((t) => t.on === "objOverride")!
      expect(objOverrideRow.requires[0]?.source.status).toBe("unsupported")

      // explicit requires after object spread -> resolved to count > 5
      const objSafeRow = staticOrient.transitions.find((t) => t.on === "objSafePrefix")!
      expect(objSafeRow.requires[0]?.source.status).toBe("resolved")
      if (objSafeRow.requires[0]?.source.status === "resolved") {
        expect(objSafeRow.requires[0].source.code).toContain("count > 5")
      }

      // 2. Runtime item inspection + explainOutcome on count = 1
      const app = createProject({ c: wf })
      app.create("c", "c-1", { count: 1 })

      const itemPredSpread = await inspectItem(app, "c-1", "actor:sam", { action: "predSpread", resolver })
      const reqConds = itemPredSpread.applicableRows[0]!.conditions.filter((c) => c.kind === "requires")
      expect(reqConds.map((c) => c.status)).toEqual(["fail", "fail", "pass"])
      for (const c of reqConds) {
        expect(c.source?.status).toBe("unsupported")
      }

      const predOutcome = app.run("c-1", "predSpread", "actor:sam")
      expect(predOutcome.ok).toBe(false)
      const explainedPred = await explainOutcome(wf, predOutcome, resolver)
      expect(explainedPred.failedConditions.map((c) => c.index)).toEqual([0, 1])
      for (const f of explainedPred.failedConditions) {
        expect(f.source?.status).toBe("unsupported")
      }

      const emptyOutcome = app.run("c-1", "emptyPredSpread", "actor:sam")
      const explainedEmpty = await explainOutcome(wf, emptyOutcome, resolver)
      expect(explainedEmpty.failedConditions.map((c) => c.index)).toEqual([0, 1])
      expect(explainedEmpty.failedConditions[0]?.source?.status).toBe("resolved")
      if (explainedEmpty.failedConditions[0]?.source?.status === "resolved") {
        expect(explainedEmpty.failedConditions[0].source.code).toContain("count > 10")
      }
      expect(explainedEmpty.failedConditions[1]?.source?.status).toBe("unsupported")

      const valOutcome = app.run("c-1", "valSpread", "actor:sam", { step: 1 })
      expect(valOutcome.ok).toBe(false)
      const explainedVal = await explainOutcome(wf, valOutcome, resolver)
      expect(explainedVal.failedConditions.map((c) => c.index)).toEqual([0, 1])
      for (const f of explainedVal.failedConditions) {
        expect(f.source?.status).toBe("unsupported")
      }

      const overrideOutcome = app.run("c-1", "objOverride", "actor:sam")
      expect(overrideOutcome.ok).toBe(false)
      const explainedOverride = await explainOutcome(wf, overrideOutcome, resolver)
      expect(explainedOverride.failedConditions[0]?.source?.status).toBe("unsupported")
      const itemOverride = await inspectItem(app, "c-1", "actor:sam", { action: "objOverride", resolver })
      expect(itemOverride.applicableRows[0]?.failedConditions[0]?.source?.status).toBe("unsupported")

      const safeOutcome = app.run("c-1", "objSafePrefix", "actor:sam")
      expect(safeOutcome.ok).toBe(false)
      const explainedSafe = await explainOutcome(wf, safeOutcome, resolver)
      expect(explainedSafe.failedConditions[0]?.source?.status).toBe("resolved")
      if (explainedSafe.failedConditions[0]?.source?.status === "resolved") {
        expect(explainedSafe.failedConditions[0].source.code).toContain("count > 5")
      }

      // 3. Transition-table spreads (2 spread rows followed by literal row, plus prefix literal & empty spread)
      const tm = defineModel({
        id: "trSpread",
        description: "Transition table spread regression",
        schema: S.Struct({ count: S.Number }),
        states: { open: { description: "Open" }, done: { description: "Done", complete: true } },
        roles: { actor: { description: "Actor" } },
        actions: {
          before: { description: "Literal row before spread" },
          s0: { description: "Spread row 0" },
          s1: { description: "Spread row 1 (failing)" },
          after: { description: "Literal row after spread (passing)" },
        },
      })
      const spreadRows = [
        {
          from: tm.states.open,
          on: tm.actions.s0,
          to: tm.states.done,
          by: tm.roles.actor,
          requires: (() => false) as StatePredicate<CountData, CountStatus>,
        },
        {
          from: tm.states.open,
          on: tm.actions.s1,
          to: tm.states.done,
          by: tm.roles.actor,
          requires: (() => false) as StatePredicate<CountData, CountStatus>,
        },
      ] as const

      const trSpreadWf = tm.workflow({
        initial: tm.states.open,
        transitions: [
          ...spreadRows,
          {
            from: tm.states.open,
            on: tm.actions.after,
            to: tm.states.done,
            by: tm.roles.actor,
            requires: () => true,
          },
        ],
      })

      const trStatic = await inspectWorkflow(trSpreadWf, resolver)
      for (const tr of trStatic.transitions) {
        expect(tr.requires[0]?.source.status).toBe("unsupported")
      }

      const trApp = createProject({ t: trSpreadWf })
      trApp.create("t", "t-1", { count: 0 })
      const trItem = await inspectItem(trApp, "t-1", "actor:sam", { action: "s1", resolver })
      expect(trItem.applicableRows[0]?.failedConditions[0]?.source?.status).toBe("unsupported")
      const trOut = trApp.run("t-1", "s1", "actor:sam")
      expect(trOut.ok).toBe(false)
      const trExplained = await explainOutcome(trSpreadWf, trOut, resolver)
      expect(trExplained.failedConditions[0]?.source?.status).toBe("unsupported")

      // Empty spread in transitions: literal BEFORE empty spread resolves, literals AFTER do not misattribute
      const emptyRows: readonly (typeof spreadRows)[number][] = []
      const emptyTrWf = tm.workflow({
        initial: tm.states.open,
        transitions: [
          {
            from: tm.states.open,
            on: tm.actions.before,
            to: tm.states.done,
            by: tm.roles.actor,
            requires: ({ item }) => item.data.count > 7,
          },
          ...emptyRows,
          {
            from: tm.states.open,
            on: tm.actions.s0,
            to: tm.states.done,
            by: tm.roles.actor,
            requires: () => false,
          },
          {
            from: tm.states.open,
            on: tm.actions.after,
            to: tm.states.done,
            by: tm.roles.actor,
            requires: () => true,
          },
        ],
      })
      const emptyTrStatic = await inspectWorkflow(emptyTrWf, resolver)
      expect(emptyTrStatic.transitions[0]?.requires[0]?.source.status).toBe("resolved")
      if (emptyTrStatic.transitions[0]?.requires[0]?.source.status === "resolved") {
        expect(emptyTrStatic.transitions[0].requires[0].source.code).toContain("count > 7")
      }
      expect(emptyTrStatic.transitions[1]?.requires[0]?.source.status).toBe("unsupported")
      expect(emptyTrStatic.transitions[2]?.requires[0]?.source.status).toBe("unsupported")

      // 4. extendWorkflow update & add table spreads (2-entry spread + empty spread + prefix literal)
      const baseExtModel = defineModel({
        id: "extSpreadBase",
        description: "Base workflow for extendWorkflow spread tests",
        schema: S.Struct({ count: S.Number }),
        states: { open: { description: "Open" }, done: { description: "Done", complete: true } },
        roles: { actor: { description: "Actor" } },
        actions: {
          uBefore: { description: "Updated before spread" },
          u0: { description: "Updated via spread[0]" },
          u1: { description: "Updated via spread[1]" },
          uAfter: { description: "Updated after spread" },
        },
      })
      const baseExtWf = baseExtModel.workflow({
        initial: baseExtModel.states.open,
        transitions: [
          { from: baseExtModel.states.open, on: baseExtModel.actions.uBefore, to: baseExtModel.states.done, by: baseExtModel.roles.actor },
          { from: baseExtModel.states.open, on: baseExtModel.actions.u0, to: baseExtModel.states.done, by: baseExtModel.roles.actor },
          { from: baseExtModel.states.open, on: baseExtModel.actions.u1, to: baseExtModel.states.done, by: baseExtModel.roles.actor },
          { from: baseExtModel.states.open, on: baseExtModel.actions.uAfter, to: baseExtModel.states.done, by: baseExtModel.roles.actor },
        ],
      })

      const spreadUpdates = [
        {
          from: baseExtWf.states.open,
          on: baseExtWf.actions.u0,
          appendRequires: (() => false) as StatePredicate<CountData, CountStatus>,
        },
        {
          from: baseExtWf.states.open,
          on: baseExtWf.actions.u1,
          appendRequires: (() => false) as StatePredicate<CountData, CountStatus>,
        },
      ] as const

      const extendedSpreadWf = extendWorkflow(baseExtWf, {
        actions: {
          aBefore: { description: "Added before spread" },
          a0: { description: "Added via spread[0]" },
          a1: { description: "Added via spread[1]" },
          aAfter: { description: "Added after spread" },
        },
        update: [
          {
            from: baseExtWf.states.open,
            on: baseExtWf.actions.uBefore,
            appendRequires: ({ item }) => item.data.count > 3,
          },
          ...spreadUpdates,
          {
            from: baseExtWf.states.open,
            on: baseExtWf.actions.uAfter,
            appendRequires: () => true,
          },
        ],
        add: ({ states, actions, roles, transitions }) => {
          const addedSpread = [
            {
              from: states.open,
              on: actions.a0,
              to: states.done,
              by: roles.actor,
              requires: (() => false) as StatePredicate<CountData, CountStatus>,
            },
            {
              from: states.open,
              on: actions.a1,
              to: states.done,
              by: roles.actor,
              requires: (() => false) as StatePredicate<CountData, CountStatus>,
            },
          ] as const
          return transitions([
            {
              from: states.open,
              on: actions.aBefore,
              to: states.done,
              by: roles.actor,
              requires: ({ item }) => item.data.count > 4,
            },
            ...addedSpread,
            {
              from: states.open,
              on: actions.aAfter,
              to: states.done,
              by: roles.actor,
              requires: () => true,
            },
          ])
        },
      })

      const extStatic = await inspectWorkflow(extendedSpreadWf, resolver)
      // Update before spread resolves cleanly; spread updates and update after spread are unsupported
      const uBeforeRow = extStatic.transitions.find((t) => t.on === "uBefore")!
      expect(uBeforeRow.requires[0]?.source.status).toBe("resolved")
      if (uBeforeRow.requires[0]?.source.status === "resolved") {
        expect(uBeforeRow.requires[0].source.code).toContain("count > 3")
      }
      for (const actionName of ["u0", "u1", "uAfter"]) {
        expect(extStatic.transitions.find((t) => t.on === actionName)?.requires[0]?.source.status).toBe("unsupported")
      }

      // Add before spread resolves cleanly; spread adds and add after spread are unsupported
      const aBeforeRow = extStatic.transitions.find((t) => t.on === "aBefore")!
      expect(aBeforeRow.requires[0]?.source.status).toBe("resolved")
      if (aBeforeRow.requires[0]?.source.status === "resolved") {
        expect(aBeforeRow.requires[0].source.code).toContain("count > 4")
      }
      for (const actionName of ["a0", "a1", "aAfter"]) {
        expect(extStatic.transitions.find((t) => t.on === actionName)?.requires[0]?.source.status).toBe("unsupported")
      }

      // Runtime item + explainOutcome checks on u1 (update spread) and a1 (add spread)
      const extApp = createProject({ e: extendedSpreadWf })
      extApp.create("e", "e-1", { count: 0 })
      for (const actionName of ["u1", "a1"]) {
        const itemRes = await inspectItem(extApp, "e-1", "actor:sam", { action: actionName, resolver })
        expect(itemRes.applicableRows[0]?.failedConditions[0]?.source?.status).toBe("unsupported")
        const runOut = extApp.run("e-1", actionName, "actor:sam")
        expect(runOut.ok).toBe(false)
        const expOut = await explainOutcome(extendedSpreadWf, runOut, resolver)
        expect(expOut.failedConditions[0]?.source?.status).toBe("unsupported")
      }

      // Empty spreads in extendWorkflow update & add: prefix resolves, elements after empty spread do not shift-attribute
      const emptyUpdates: readonly (typeof spreadUpdates)[number][] = []
      const emptyExtWf = extendWorkflow(baseExtWf, {
        actions: {
          eaBefore: { description: "Added before empty spread" },
          eaAfter0: { description: "Added after empty spread 0" },
          eaAfter1: { description: "Added after empty spread 1" },
        },
        update: [
          {
            from: baseExtWf.states.open,
            on: baseExtWf.actions.uBefore,
            appendRequires: ({ item }) => item.data.count > 8,
          },
          ...emptyUpdates,
          {
            from: baseExtWf.states.open,
            on: baseExtWf.actions.u0,
            appendRequires: () => false,
          },
          {
            from: baseExtWf.states.open,
            on: baseExtWf.actions.u1,
            appendRequires: () => true,
          },
        ],
        add: ({ states, actions, roles, transitions }) => {
          const emptyAdded: readonly {
            readonly from: typeof states.open
            readonly on: typeof actions.eaAfter0
            readonly to: typeof states.done
            readonly by: typeof roles.actor
            readonly requires: StatePredicate<CountData, CountStatus>
          }[] = []
          return transitions([
            {
              from: states.open,
              on: actions.eaBefore,
              to: states.done,
              by: roles.actor,
              requires: ({ item }) => item.data.count > 9,
            },
            ...emptyAdded,
            {
              from: states.open,
              on: actions.eaAfter0,
              to: states.done,
              by: roles.actor,
              requires: () => false,
            },
            {
              from: states.open,
              on: actions.eaAfter1,
              to: states.done,
              by: roles.actor,
              requires: () => true,
            },
          ])
        },
      })
      const emptyExtStatic = await inspectWorkflow(emptyExtWf, resolver)
      const emptyUBefore = emptyExtStatic.transitions.find((t) => t.on === "uBefore")!
      expect(emptyUBefore.requires[0]?.source.status).toBe("resolved")
      if (emptyUBefore.requires[0]?.source.status === "resolved") {
        expect(emptyUBefore.requires[0].source.code).toContain("count > 8")
      }
      expect(emptyExtStatic.transitions.find((t) => t.on === "u0")?.requires[0]?.source.status).toBe("unsupported")
      expect(emptyExtStatic.transitions.find((t) => t.on === "u1")?.requires[0]?.source.status).toBe("unsupported")

      const emptyABefore = emptyExtStatic.transitions.find((t) => t.on === "eaBefore")!
      expect(emptyABefore.requires[0]?.source.status).toBe("resolved")
      if (emptyABefore.requires[0]?.source.status === "resolved") {
        expect(emptyABefore.requires[0].source.code).toContain("count > 9")
      }
      expect(emptyExtStatic.transitions.find((t) => t.on === "eaAfter0")?.requires[0]?.source.status).toBe("unsupported")
      expect(emptyExtStatic.transitions.find((t) => t.on === "eaAfter1")?.requires[0]?.source.status).toBe("unsupported")
    })
  })

  test("proves supported static TypeScript predicate forms and rejects dynamic constructors, ambiguous member lookups, mutable bindings, and unproved factories", async () => {
    const fnToStringSpy = spyOn(Function.prototype, "toString")
    const dir = mkdtempSync(join(tmpdir(), "atelier-ewfq-dyn-import-"))
    try {
      // Part A: Local bindings, aliases, casts, globalThis["Function"], named/aliased defineRule,
      // overridden & plain object helpers, mutable let, arbitrary calls/conditionals, and ordinary good helpers.
      type CountData = { readonly count: number }
      type CountStatus = "open" | "done"
      type CountPred = StatePredicate<CountData, CountStatus>

      const dynamic = new Function("ctx", "return false") as CountPred
      const aliasedDynamic = (dynamic as CountPred) satisfies CountPred
      const FnCtor = Function
      const aliasedCtorDyn = new FnCtor("ctx", "return false") as CountPred
      const globalFnDyn = new globalThis.Function("ctx", "return false") as CountPred
      const bracketGlobalFnDyn = new globalThis["Function"]("ctx", "return false") as CountPred
      const makeDynamicPred = (): CountPred => new Function("ctx", "return false") as CountPred
      const factoryDynamic = makeDynamicPred()
      const dynDefineRule = defineRule(
        (_min: number): CountPred => new Function("ctx", "return false") as CountPred,
      )
      function makeDynamicRule(_min: number): CountPred {
        return new Function("ctx", "return false") as CountPred
      }
      const aliasedMakeDynamicRule = makeDynamicRule
      const namedDynDefineRule = defineRule(makeDynamicRule)
      const aliasedDynDefineRule = defineRule(aliasedMakeDynamicRule)

      function makeMinRule(min: number): CountPred {
        return ({ item }) => item.data.count >= min
      }
      const aliasedMakeMinRule = makeMinRule
      const goodNamedDefineRule = defineRule(makeMinRule)
      const goodAliasedDefineRule = defineRule(aliasedMakeMinRule)

      // 2-vzlw Finding 3 exact ordinary-predicate repro: spread overrides helpers.check.
      const overrides: { check?: CountPred } = {
        check: ({ item }) => item.data.count > 100,
      }
      const helpers = {
        check: (({ item }) => item.data.count > 0) as CountPred,
        ...overrides,
      }
      const plainHelpers = {
        check: (({ item }) => item.data.count > 100) as CountPred,
      }
      let mutablePred: CountPred = ({ item }) => item.data.count > 10
      const pickFirst = true

      const namedConstHelper: CountPred = ({ item }) => item.data.count > 2
      function namedFnHelper({ item }: ReadContext<CountData, CountStatus>): boolean {
        return item.data.count > 2
      }
      const aliasedGoodHelper = namedConstHelper

      const m = defineModel({
        id: "dynNamed",
        description: "Tests positive proof of static predicate forms vs unproved/dynamic forms.",
        schema: S.Struct({ count: S.Number }),
        states: { open: { description: "Open" }, done: { description: "Done", complete: true } },
        roles: {
          actor: { description: "Normal prefix actor" },
          dynRole: { description: "Role using named dynamic matcher", matches: dynamic },
        },
        actions: {
          viaNamed: { description: "Named dynamic binding" },
          viaAlias: { description: "Aliased + cast dynamic binding" },
          viaCtorAlias: { description: "Aliased Function constructor" },
          viaGlobalFn: { description: "globalThis.Function" },
          viaBracketGlobalFn: { description: "globalThis['Function']" },
          viaFactoryBinding: { description: "Factory returning new Function" },
          viaInlineFactory: { description: "Direct call to factory returning new Function" },
          viaDefineRule: { description: "Inline defineRule returning new Function" },
          viaNamedDynDefineRule: { description: "Named defineRule factory returning new Function" },
          viaAliasedDynDefineRule: { description: "Aliased defineRule factory returning new Function" },
          viaOverriddenHelperProp: { description: "Dot-property helper overridden by object spread" },
          viaBracketHelperProp: { description: "Bracket-indexed helper property" },
          viaPlainHelperProp: { description: "Plain mutable object helper property" },
          viaMutableLet: { description: "Mutable let predicate binding" },
          viaUnwrappedCall: { description: "Arbitrary unwrapped factory call without defineRule" },
          viaConditional: { description: "Conditional ternary predicate expression" },
          viaDynRole: { description: "Role backed by named dynamic matcher" },
          goodConst: { description: "Normal named const helper" },
          goodFn: { description: "Normal function declaration helper" },
          goodAlias: { description: "Alias of normal named helper" },
          goodNamedRule: { description: "Named defineRule factory returning proven predicate" },
          goodAliasedRule: { description: "Aliased defineRule factory returning proven predicate" },
        },
      })

      const wf = m.workflow({
        initial: m.states.open,
        transitions: [
          { from: m.states.open, on: m.actions.viaNamed, to: m.states.done, by: m.roles.actor, requires: dynamic },
          { from: m.states.open, on: m.actions.viaAlias, to: m.states.done, by: m.roles.actor, requires: aliasedDynamic },
          { from: m.states.open, on: m.actions.viaCtorAlias, to: m.states.done, by: m.roles.actor, requires: aliasedCtorDyn },
          { from: m.states.open, on: m.actions.viaGlobalFn, to: m.states.done, by: m.roles.actor, requires: globalFnDyn },
          { from: m.states.open, on: m.actions.viaBracketGlobalFn, to: m.states.done, by: m.roles.actor, requires: bracketGlobalFnDyn },
          { from: m.states.open, on: m.actions.viaFactoryBinding, to: m.states.done, by: m.roles.actor, requires: factoryDynamic },
          { from: m.states.open, on: m.actions.viaInlineFactory, to: m.states.done, by: m.roles.actor, requires: makeDynamicPred() },
          { from: m.states.open, on: m.actions.viaDefineRule, to: m.states.done, by: m.roles.actor, requires: dynDefineRule(1) },
          { from: m.states.open, on: m.actions.viaNamedDynDefineRule, to: m.states.done, by: m.roles.actor, requires: namedDynDefineRule(3) },
          { from: m.states.open, on: m.actions.viaAliasedDynDefineRule, to: m.states.done, by: m.roles.actor, requires: aliasedDynDefineRule(3) },
          { from: m.states.open, on: m.actions.viaOverriddenHelperProp, to: m.states.done, by: m.roles.actor, requires: helpers.check },
          { from: m.states.open, on: m.actions.viaBracketHelperProp, to: m.states.done, by: m.roles.actor, requires: helpers["check"] },
          { from: m.states.open, on: m.actions.viaPlainHelperProp, to: m.states.done, by: m.roles.actor, requires: plainHelpers.check },
          { from: m.states.open, on: m.actions.viaMutableLet, to: m.states.done, by: m.roles.actor, requires: mutablePred },
          { from: m.states.open, on: m.actions.viaUnwrappedCall, to: m.states.done, by: m.roles.actor, requires: makeMinRule(3) },
          {
            from: m.states.open,
            on: m.actions.viaConditional,
            to: m.states.done,
            by: m.roles.actor,
            requires: pickFirst ? namedConstHelper : namedFnHelper,
          },
          { from: m.states.open, on: m.actions.viaDynRole, to: m.states.done, by: m.roles.dynRole },
          { from: m.states.open, on: m.actions.goodConst, to: m.states.done, by: m.roles.actor, requires: namedConstHelper },
          { from: m.states.open, on: m.actions.goodFn, to: m.states.done, by: m.roles.actor, requires: namedFnHelper },
          { from: m.states.open, on: m.actions.goodAlias, to: m.states.done, by: m.roles.actor, requires: aliasedGoodHelper },
          { from: m.states.open, on: m.actions.goodNamedRule, to: m.states.done, by: m.roles.actor, requires: goodNamedDefineRule(3) },
          { from: m.states.open, on: m.actions.goodAliasedRule, to: m.states.done, by: m.roles.actor, requires: goodAliasedDefineRule(3) },
        ],
      })

      await withSourceResolver(async (resolver) => {
        const staticOrient = await inspectWorkflow(wf, resolver)
        expect(staticOrient.roles.find((r) => r.id === "dynRole")?.matcherSource?.status).toBe("unsupported")

        const app = createProject({ d: wf })
        // count: 1 fails overridden helpers.check (count > 100) while passing the shadowed base (count > 0).
        app.create("d", "d-1", { count: 1 })

        for (const actionName of [
          "viaNamed",
          "viaAlias",
          "viaCtorAlias",
          "viaGlobalFn",
          "viaBracketGlobalFn",
          "viaFactoryBinding",
          "viaInlineFactory",
          "viaDefineRule",
          "viaNamedDynDefineRule",
          "viaAliasedDynDefineRule",
          "viaOverriddenHelperProp",
          "viaBracketHelperProp",
          "viaPlainHelperProp",
          "viaMutableLet",
          "viaUnwrappedCall",
          "viaConditional",
        ]) {
          const stRow = staticOrient.transitions.find((t) => t.on === actionName)!
          expect(stRow.requires[0]?.source.status).toBe("unsupported")
          if (stRow.requires[0]?.source.status === "unsupported") {
            expect(stRow.requires[0].source.reason.length).toBeGreaterThan(0)
          }

          const itemRes = await inspectItem(app, "d-1", "actor:sam", { action: actionName, resolver })
          expect(itemRes.applicableRows[0]?.failedConditions[0]?.source?.status).toBe("unsupported")

          const outcome = app.run("d-1", actionName, "actor:sam")
          expect(outcome.ok).toBe(false)
          const explained = await explainOutcome(wf, outcome, resolver)
          expect(explained.failedConditions[0]?.source?.status).toBe("unsupported")
        }

        // Dynamic role matcher on viaDynRole
        const dynRoleRow = staticOrient.transitions.find((t) => t.on === "viaDynRole")!
        expect(dynRoleRow.by?.source.status).toBe("unsupported")
        const dynRoleItem = await inspectItem(app, "d-1", "actor:sam", { action: "viaDynRole", resolver })
        expect(dynRoleItem.applicableRows[0]?.failedConditions[0]?.source?.status).toBe("unsupported")
        const dynRoleOut = app.run("d-1", "viaDynRole", "actor:sam")
        expect(dynRoleOut.ok).toBe(false)
        const dynRoleExplained = await explainOutcome(wf, dynRoleOut, resolver)
        expect(dynRoleExplained.failedConditions[0]?.source?.status).toBe("unsupported")

        // Parameter predicate without defineRule metadata must also report unsupported across all three paths.
        const buildWithParam = (pred: CountPred) => {
          const pm = defineModel({
            id: "paramPred",
            description: "Workflow accepting an unproved parameter predicate.",
            schema: S.Struct({ count: S.Number }),
            states: { open: { description: "Open" }, done: { description: "Done", complete: true } },
            roles: { actor: { description: "Actor" } },
            actions: { go: { description: "Go" } },
          })
          return pm.workflow({
            initial: pm.states.open,
            transitions: [
              { from: pm.states.open, on: pm.actions.go, to: pm.states.done, by: pm.roles.actor, requires: pred },
            ],
          })
        }
        const paramWf = buildWithParam(({ item }) => item.data.count > 10)
        const paramStatic = await inspectWorkflow(paramWf, resolver)
        expect(paramStatic.transitions[0]?.requires[0]?.source.status).toBe("unsupported")
        const paramApp = createProject({ p: paramWf })
        paramApp.create("p", "p-1", { count: 1 })
        const paramItem = await inspectItem(paramApp, "p-1", "actor:sam", { action: "go", resolver })
        expect(paramItem.applicableRows[0]?.failedConditions[0]?.source?.status).toBe("unsupported")
        const paramOut = paramApp.run("p-1", "go", "actor:sam")
        expect(paramOut.ok).toBe(false)
        const paramExplained = await explainOutcome(paramWf, paramOut, resolver)
        expect(paramExplained.failedConditions[0]?.source?.status).toBe("unsupported")

        // Ordinary named TypeScript helpers MUST still resolve cleanly with helper definitions!
        for (const [actionName, expectedCode, expectedHelper] of [
          ["goodConst", "namedConstHelper", "namedConstHelper"],
          ["goodFn", "namedFnHelper", "namedFnHelper"],
          ["goodAlias", "aliasedGoodHelper", "namedConstHelper"],
        ] as const) {
          const stRow = staticOrient.transitions.find((t) => t.on === actionName)!
          expect(stRow.requires[0]?.source.status).toBe("resolved")
          if (stRow.requires[0]?.source.status === "resolved") {
            expect(stRow.requires[0].source.code).toBe(expectedCode)
            expect(stRow.requires[0].source.helpers.some((h) => h.name === expectedHelper)).toBe(true)
          }

          const itemRes = await inspectItem(app, "d-1", "actor:sam", { action: actionName, resolver })
          expect(itemRes.applicableRows[0]?.failedConditions[0]?.source?.status).toBe("resolved")

          const outcome = app.run("d-1", actionName, "actor:sam")
          expect(outcome.ok).toBe(false)
          const explained = await explainOutcome(wf, outcome, resolver)
          const src = explained.failedConditions[0]?.source
          expect(src?.status).toBe("resolved")
          if (src?.status === "resolved") {
            expect(src.helpers.some((h) => h.name === expectedHelper)).toBe(true)
          }
        }

        // Named and aliased defineRule factories returning proven TS predicates MUST resolve with parameter names + args!
        for (const actionName of ["goodNamedRule", "goodAliasedRule"] as const) {
          const stRow = staticOrient.transitions.find((t) => t.on === actionName)!
          expect(stRow.requires[0]?.source.status).toBe("resolved")
          if (stRow.requires[0]?.source.status === "resolved") {
            expect(stRow.requires[0].source.factory?.name).toBe("makeMinRule")
            expect(stRow.requires[0].source.factory?.args).toEqual([{ name: "min", value: 3 }])
            expect(stRow.requires[0].source.factory?.code).toContain("item.data.count >= min")
          }

          const itemRes = await inspectItem(app, "d-1", "actor:sam", { action: actionName, resolver })
          const itemSrc = itemRes.applicableRows[0]?.failedConditions[0]?.source
          expect(itemSrc?.status).toBe("resolved")
          if (itemSrc?.status === "resolved") {
            expect(itemSrc.factory?.name).toBe("makeMinRule")
            expect(itemSrc.factory?.args).toEqual([{ name: "min", value: 3 }])
          }

          const outcome = app.run("d-1", actionName, "actor:sam")
          expect(outcome.ok).toBe(false)
          const explained = await explainOutcome(wf, outcome, resolver)
          const expSrc = explained.failedConditions[0]?.source
          expect(expSrc?.status).toBe("resolved")
          if (expSrc?.status === "resolved") {
            expect(expSrc.factory?.name).toBe("makeMinRule")
            expect(expSrc.factory?.args).toEqual([{ name: "min", value: 3 }])
          }
        }
      })

      // Part B: Cross-file imports (named, renamed, re-exported, default, namespace) of dynamic vs normal helpers.
      const workflowImport = join(import.meta.dir, "workflow.ts")
      const effectImport = Bun.resolveSync("effect", import.meta.dir)
      const tsRoot = join(import.meta.dir, "../..")
      const effectDts = join(tsRoot, "node_modules/effect/dist/index.d.ts")

      writeFileSync(
        join(dir, "tsconfig.json"),
        JSON.stringify({
          compilerOptions: {
            strict: true,
            target: "ESNext",
            module: "Preserve",
            moduleResolution: "bundler",
            allowImportingTsExtensions: true,
            noEmit: true,
            paths: { effect: [effectDts] },
          },
          include: ["./*.ts"],
        }),
        "utf8",
      )

      writeFileSync(
        join(dir, "helpers.ts"),
        `import type { ReadContext, StatePredicate } from ${JSON.stringify(workflowImport)}
export type CountData = { readonly count: number }
export type CountStatus = "open" | "done"
export const exportedDyn = new Function("ctx", "return false") as StatePredicate<CountData, CountStatus>
export const exportedGood: StatePredicate<CountData, CountStatus> = ({ item }) => item.data.count > 0
export function exportedFnGood({ item }: ReadContext<CountData, CountStatus>): boolean {
  return item.data.count > 1
}
export default new Function("ctx", "return false") as StatePredicate<CountData, CountStatus>
`,
        "utf8",
      )

      writeFileSync(
        join(dir, "reexport.ts"),
        `export { exportedDyn as reexportedDyn, exportedGood as reexportedGood } from "./helpers.ts"
`,
        "utf8",
      )

      const wfFile = join(dir, "wf.ts")
      writeFileSync(
        wfFile,
        `import { Schema as S } from ${JSON.stringify(effectImport)}
import { defineModel, type StatePredicate } from ${JSON.stringify(workflowImport)}
import defaultDyn, { exportedDyn, exportedDyn as renamedDyn, exportedGood, exportedFnGood, type CountData, type CountStatus } from "./helpers.ts"
import * as ns from "./helpers.ts"
import { reexportedDyn, reexportedGood } from "./reexport.ts"

const castImportedDyn = renamedDyn as StatePredicate<CountData, CountStatus>

const m = defineModel({
  id: "importedDynTest",
  description: "Cross-file imported dynamic vs static predicates",
  schema: S.Struct({ count: S.Number }),
  states: { open: { description: "Open" }, done: { description: "Done", complete: true } },
  roles: { actor: { description: "Actor" } },
  actions: {
    namedDyn: { description: "Named import dynamic" },
    renamedDyn: { description: "Renamed import dynamic" },
    castDyn: { description: "Cast alias of imported dynamic" },
    defaultDyn: { description: "Default import dynamic" },
    nsDyn: { description: "Namespace import dynamic" },
    reexpDyn: { description: "Re-exported dynamic" },
    namedGood: { description: "Named import helper" },
    fnGood: { description: "Named function import helper" },
    nsGood: { description: "Namespace import helper" },
    reexpGood: { description: "Re-exported helper" },
  },
})

export const importedWf = m.workflow({
  initial: m.states.open,
  transitions: [
    { from: m.states.open, on: m.actions.namedDyn, to: m.states.done, by: m.roles.actor, requires: exportedDyn },
    { from: m.states.open, on: m.actions.renamedDyn, to: m.states.done, by: m.roles.actor, requires: renamedDyn },
    { from: m.states.open, on: m.actions.castDyn, to: m.states.done, by: m.roles.actor, requires: castImportedDyn },
    { from: m.states.open, on: m.actions.defaultDyn, to: m.states.done, by: m.roles.actor, requires: defaultDyn },
    { from: m.states.open, on: m.actions.nsDyn, to: m.states.done, by: m.roles.actor, requires: ns.exportedDyn },
    { from: m.states.open, on: m.actions.reexpDyn, to: m.states.done, by: m.roles.actor, requires: reexportedDyn },
    { from: m.states.open, on: m.actions.namedGood, to: m.states.done, by: m.roles.actor, requires: exportedGood },
    { from: m.states.open, on: m.actions.fnGood, to: m.states.done, by: m.roles.actor, requires: exportedFnGood },
    { from: m.states.open, on: m.actions.nsGood, to: m.states.done, by: m.roles.actor, requires: ns.exportedGood },
    { from: m.states.open, on: m.actions.reexpGood, to: m.states.done, by: m.roles.actor, requires: reexportedGood },
  ],
})
`,
        "utf8",
      )

      const mod = (await import(`${wfFile}?t=${Date.now()}`)) as {
        importedWf: Workflow<any, any, any, any, any>
      }

      await withSourceResolver(async (resolver) => {
        const staticOrient = await inspectWorkflow(mod.importedWf, resolver)
        const app = createProject({ i: mod.importedWf })
        app.create("i", "i-1", { count: 0 })

        for (const actionName of ["namedDyn", "renamedDyn", "castDyn", "defaultDyn", "nsDyn", "reexpDyn"]) {
          const stRow = staticOrient.transitions.find((t) => t.on === actionName)!
          expect(stRow.requires[0]?.source.status).toBe("unsupported")
          if (stRow.requires[0]?.source.status === "unsupported") {
            expect(stRow.requires[0].source.reason.length).toBeGreaterThan(0)
          }

          const itemRes = await inspectItem(app, "i-1", "actor:sam", { action: actionName, resolver })
          expect(itemRes.applicableRows[0]?.failedConditions[0]?.source?.status).toBe("unsupported")

          const outcome = app.run("i-1", actionName, "actor:sam")
          expect(outcome.ok).toBe(false)
          const explained = await explainOutcome(mod.importedWf, outcome, resolver)
          expect(explained.failedConditions[0]?.source?.status).toBe("unsupported")
        }

        for (const [actionName, helperName] of [
          ["namedGood", "exportedGood"],
          ["fnGood", "exportedFnGood"],
          ["nsGood", "exportedGood"],
          ["reexpGood", "exportedGood"],
        ] as const) {
          const stRow = staticOrient.transitions.find((t) => t.on === actionName)!
          expect(stRow.requires[0]?.source.status).toBe("resolved")
          if (stRow.requires[0]?.source.status === "resolved") {
            expect(stRow.requires[0].source.helpers.some((h) => h.name === helperName)).toBe(true)
          }

          const itemRes = await inspectItem(app, "i-1", "actor:sam", { action: actionName, resolver })
          expect(itemRes.applicableRows[0]?.failedConditions[0]?.source?.status).toBe("resolved")

          const outcome = app.run("i-1", actionName, "actor:sam")
          expect(outcome.ok).toBe(false)
          const explained = await explainOutcome(mod.importedWf, outcome, resolver)
          expect(explained.failedConditions[0]?.source?.status).toBe("resolved")
        }
      })

      expect(fnToStringSpy).not.toHaveBeenCalled()
    } finally {
      fnToStringSpy.mockRestore()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe("policy authoring variants, defaults, immutability, and invalid configuration", () => {
  test("Journal: default requires 1 report; parameterized atLeastReports(2) requires 2 while keeping both editor paths", async () => {
    const defaultApp = createProject(journalProject)
    defaultApp.create("manuscript", "ms-1", {
      title: "Default Peer Review",
      revision: "r1",
      reports: [],
      responseLetters: [],
      decisions: [],
    })
    expect(defaultApp.run("ms-1", "submit", "author:nina").ok).toBe(true)
    expect(
      defaultApp.run("ms-1", "report", "referee:one", { recommendation: "revise", summary: "Fix proof." }).ok,
    ).toBe(true)
    expect(defaultApp.run("ms-1", "revise", "editor:lin", { letter: "Please revise." }).ok).toBe(true)

    // Policy variant: require 2 reports for requesting revisions.
    const strictJournal = {
      manuscript: extendWorkflow(journalProject.manuscript, {
        update: [
          {
            from: journalProject.manuscript.states.review,
            on: journalProject.manuscript.actions.revise,
            replaceRequires: atLeastReports(2),
          },
        ],
      }),
    }
    const app = createProject(strictJournal)
    app.create("manuscript", "ms-2", {
      title: "Strict Peer Review",
      revision: "r1",
      reports: [],
      responseLetters: [],
      decisions: [],
    })
    expect(app.run("ms-2", "submit", "author:nina").ok).toBe(true)
    expect(
      app.run("ms-2", "report", "referee:one", { recommendation: "revise", summary: "Fix proof." }).ok,
    ).toBe(true)

    const refused = app.run("ms-2", "revise", "editor:lin", { letter: "Please revise." })
    expect(refused.ok).toBe(false)
    expect(refused.failedConditions[0]?.kind).toBe("requires")
    expect(refused.failedConditions[0]?.evidence.ruleArgs).toEqual([2])
    const explained = await explainOutcome(strictJournal.manuscript, refused)
    expect(explained.failedConditions[0]?.source?.status).toBe("resolved")

    expect(
      app.run("ms-2", "report", "referee:two", { recommendation: "revise", summary: "Check table 2." }).ok,
    ).toBe(true)
    expect(app.run("ms-2", "revise", "editor:lin", { letter: "Please revise." }).ok).toBe(true)
    expect(
      app.run("ms-2", "returnRevision", "author:nina", { revision: "r2", letter: "Fixed both." }).ok,
    ).toBe(true)
    // Direct editor acceptance path still works after 2-report revision rule.
    expect(app.run("ms-2", "accept", "editor:lin", { letter: "Accepted on r2." }).ok).toBe(true)

    // Invalid report counts are rejected immediately.
    expect(() => atLeastReports(0)).toThrow(RangeError)
    expect(() => atLeastReports(-2)).toThrow(RangeError)
    expect(() => atLeastReports(1.5)).toThrow(RangeError)
    expect(() => atLeastReports(Number.NaN)).toThrow(RangeError)
  })

  test("Journal walkthrough stops after failed revise under atLeastReports(2) with actual r1 evidence and no r2 mislabeling", () => {
    const strictJournal = {
      manuscript: extendWorkflow(journalProject.manuscript, {
        update: [
          {
            from: journalProject.manuscript.states.review,
            on: journalProject.manuscript.actions.revise,
            replaceRequires: atLeastReports(2),
          },
        ],
      }),
    }

    const result = runJournalCase(strictJournal)
    expect(result.passed).toBe(false)
    expect(result.steps.map((s) => `${s.action}:${s.ok}`)).toEqual([
      "submit:true",
      "revise:false",
      "report:true",
      "revise:false",
    ])
    expect(result.steps.every((s) => s.otherItemsUnchanged)).toBe(true)
    expect(result.steps[3]?.failedConditions[0]?.kind).toBe("requires")
    expect(result.steps[3]?.failedConditions[0]?.ruleArgs).toEqual([2])
    expect(result.steps[3]?.failedConditions[0]?.evidence.itemFields?.revision).toBe("r1")
    expect(result.failures).toHaveLength(1)
    expect(result.highlights).toHaveLength(1)
    expect(result.highlights[0]).toContain("status=review")
    expect(result.highlights[0]).toContain("revision=r1")
    expect(result.highlights[0]).toContain("reports=1")
    expect(result.highlights[0]).toContain("responseLetters=0")
    expect(result.highlights[0]).toContain("decisions=none")
    for (const h of result.highlights) {
      expect(h).not.toContain("r2")
      expect(h).not.toContain("accepted")
    }
    for (const s of result.steps) {
      expect(s.action).not.toBe("returnRevision")
      expect(s.action).not.toBe("accept")
      expect(s.action).not.toBe("consult")
    }
  })

  test("Film: default allows pending take 3; appending a QC check blocks pending take 3 while retaining takeExists, duplicate check, and base immutability", async () => {
    const strictFilm = {
      shot: extendWorkflow(shot, {
        update: [
          {
            from: shot.states.review,
            on: shot.actions.select,
            appendValidate: ({ item, input }) => findTake(item.data, input.takeNumber)?.qcStatus === "passed",
          },
        ],
      }),
    }

    // Unchanged default shot workflow was not mutated and still selects pending take 3.
    const defaultSelectRow = shot.transitions.find((r) => r.on.id === "select")!
    expect(defaultSelectRow.validate).toHaveLength(1)
    const defaultApp = createProject(filmProject)
    defaultApp.create("shot", "shot-default", { shotCode: "SH008", takes: [], selection: null })
    expect(
      defaultApp.run("shot-default", "submitTake", "artist:maya", {
        takeNumber: 3,
        mediaUri: "studio://SH008/take-3.exr",
        mediaDigest: "sha-3",
        qcStatus: "pending",
        notes: "Good acting",
      }).ok,
    ).toBe(true)
    expect(
      defaultApp.run("shot-default", "select", "supervisor:kiran", {
        takeNumber: 3,
        rationale: "Default allows pending take 3",
      }).ok,
    ).toBe(true)

    const app = createProject(strictFilm)
    app.create("shot", "shot-9", { shotCode: "SH009", takes: [], selection: null })
    expect(
      app.run("shot-9", "submitTake", "artist:maya", {
        takeNumber: 3,
        mediaUri: "studio://SH009/take-3.exr",
        mediaDigest: "sha-3",
        qcStatus: "pending",
        notes: "Good acting",
      }).ok,
    ).toBe(true)
    expect(
      app.run("shot-9", "submitTake", "artist:maya", {
        takeNumber: 3,
        mediaUri: "studio://SH009/take-3-dup.exr",
        mediaDigest: "sha-dup",
        qcStatus: "passed",
        notes: "Duplicate should fail",
      }).ok,
    ).toBe(false)
    expect(
      app.run("shot-9", "submitTake", "artist:maya", {
        takeNumber: 4,
        mediaUri: "studio://SH009/take-4.exr",
        mediaDigest: "sha-4",
        qcStatus: "passed",
        notes: "Passed QC",
      }).ok,
    ).toBe(true)

    // Missing take 99 fails validate[0] (existence) and validate[1] (qcStatus).
    const missingTake = app.run("shot-9", "select", "supervisor:kiran", {
      takeNumber: 99,
      rationale: "Missing take",
    })
    expect(missingTake.ok).toBe(false)
    expect(missingTake.failedConditions.some((c) => c.kind === "input_check" && c.index === 0)).toBe(true)
    expect(missingTake.failedConditions[0]?.evidence.inputFields?.takeNumber).toBe(99)

    // Take 3 passes validate[0] (exists) and fails ONLY validate[1] (qcStatus === "passed")!
    const refused = app.run("shot-9", "select", "supervisor:kiran", {
      takeNumber: 3,
      rationale: "Prefer take 3",
    })
    expect(refused.ok).toBe(false)
    expect(refused.failedConditions).toHaveLength(1)
    expect(refused.failedConditions[0]?.kind).toBe("input_check")
    expect(refused.failedConditions[0]?.index).toBe(1)
    expect(refused.failedConditions[0]?.evidence.inputFields?.takeNumber).toBe(3)
    const explained = await explainOutcome(strictFilm.shot, refused)
    const src = explained.failedConditions[0]?.source
    expect(src?.status).toBe("resolved")
    if (src?.status === "resolved") {
      expect(src.code).toContain('qcStatus === "passed"')
    }

    const ok = app.run("shot-9", "select", "supervisor:kiran", {
      takeNumber: 4,
      rationale: "Take 4 passed studio QC",
    })
    expect(ok.ok).toBe(true)
  })

  test("Localization: default composes reusable source and translation workflows, and translation can be extended without mutation", () => {
    expect(localizationProject.source).toBe(source)
    expect(localizationProject.translation).toBe(translation)

    const strictLocale = {
      source,
      translation: extendWorkflow(translation, {
        update: [
          {
            from: translation.states.active,
            on: translation.actions.approve,
            appendRequires: ({ item }) => item.data.text.trim().length >= 5,
          },
        ],
      }),
    }
    const baseApprove = translation.transitions.find((r) => r.on.id === "approve")!
    expect(baseApprove.requires).toHaveLength(2)

    const app = createProject(strictLocale)
    app.create("source", "src-1", { key: "k", text: "Hi {n}", revision: 1 })
    app.create("translation", "tr-fr", {
      sourceId: "src-1",
      locale: "fr-FR",
      text: "{n}",
      approvals: [],
    })
    const tooShort = app.run("tr-fr", "approve", "reviewer:fr-FR", { note: "Try approving" })
    expect(tooShort.ok).toBe(false)
    expect(tooShort.failedConditions).toHaveLength(1)
    expect(tooShort.failedConditions[0]?.kind).toBe("requires")
    expect(tooShort.failedConditions[0]?.index).toBe(2)
    expect(tooShort.failedConditions[0]?.evidence.itemFields?.text).toBe("{n}")

    // Typed locale authority is preserved.
    const wrongLocale = app.run("tr-fr", "approve", "reviewer:ja-JP", { note: "Wrong locale" })
    expect(wrongLocale.ok).toBe(false)
    expect(wrongLocale.failedConditions.some((c) => c.kind === "authority" && c.role?.id === "reviewer")).toBe(true)
    expect(wrongLocale.failedConditions[0]?.evidence.actor).toBe("reviewer:ja-JP")
    expect(wrongLocale.failedConditions[0]?.evidence.itemFields?.locale).toBe("fr-FR")
  })

  test("Kiln: extends engineering without mutating it, preserves ordinary checks, and enforces linked deliveries", async () => {
    // Imported engineering definition must remain unmutated.
    expect("recordProgress" in engineering.actions).toBe(false)
    const engComplete = engineering.transitions.find((r) => r.on.id === "complete")!
    const kilnComplete = kilnProject.code.transitions.find((r) => r.on.id === "complete")!
    expect(engComplete.requires).toEqual([noUnfinishedDependencies, allChecksPassed])
    expect(kilnComplete.requires).toHaveLength(3)

    const app = createProject(kilnProject)
    app.create("delivery", "del-1", {
      title: "Shared pipeline",
      workIds: ["linked-task"],
      suitePassed: false,
      landedRevision: null,
    })
    app.create("code", "linked-task", { ...BASE_CODE, title: "Linked task" })
    app.create("code", "unlinked-task", { ...BASE_CODE, title: "Unlinked task" })
    app.create("code", "failing-checks", { ...BASE_CODE, title: "Failing checks task" })

    for (const id of ["linked-task", "unlinked-task"]) {
      expect(app.run(id, "start", "agent:dev").ok).toBe(true)
      expect(app.run(id, "submit", "agent:dev", { checks: [{ name: "ci", passed: true }] }).ok).toBe(true)
      expect(app.run(id, "approve", "reviewer:ada", { note: "Approved" }).ok).toBe(true)
    }

    expect(app.run("failing-checks", "start", "agent:dev").ok).toBe(true)
    expect(app.run("failing-checks", "submit", "agent:dev", { checks: [{ name: "ci", passed: false }] }).ok).toBe(true)
    expect(app.run("failing-checks", "approve", "reviewer:ada", { note: "Approved" }).ok).toBe(true)
    const failedCheckComplete = app.run("failing-checks", "complete", "agent:dev", { outcome: "nope" })
    expect(failedCheckComplete.ok).toBe(false)
    expect(failedCheckComplete.failedConditions).toHaveLength(1)
    expect(failedCheckComplete.failedConditions[0]?.kind).toBe("requires")
    expect(failedCheckComplete.failedConditions[0]?.index).toBe(1) // allChecksPassed
    expect(failedCheckComplete.failedConditions[0]?.evidence.itemFields?.checks).toEqual([
      { name: "ci", passed: false },
    ])

    // Linked task is blocked on requires[2] (allLinkedDeliveriesLanded) with del-1 status="open" evidence.
    const blocked = app.run("linked-task", "complete", "agent:dev", { outcome: "done" })
    expect(blocked.ok).toBe(false)
    expect(blocked.failedConditions).toHaveLength(1)
    expect(blocked.failedConditions[0]?.kind).toBe("requires")
    expect(blocked.failedConditions[0]?.index).toBe(2)
    expect(blocked.failedConditions[0]?.evidence.workListMatches).toEqual([
      { id: "del-1", type: "delivery", status: "open" },
    ])
    const explainedBlocked = await explainOutcome(kilnProject.code, blocked)
    expect(explainedBlocked.failedConditions[0]?.source?.status).toBe("resolved")
    if (explainedBlocked.failedConditions[0]?.source?.status === "resolved") {
      expect(explainedBlocked.failedConditions[0].source.code).toBe("allLinkedDeliveriesLanded")
      expect(explainedBlocked.failedConditions[0].source.location.file).toContain("kiln/atelier.ts")
    }

    // Unlinked task fails hasLinkedDelivery (requires[0]) on recordProgress.
    const noDel = app.run("unlinked-task", "recordProgress", "agent:dev", { outcome: "partial" })
    expect(noDel.ok).toBe(false)
    expect(noDel.failedConditions).toHaveLength(1)
    expect(noDel.failedConditions[0]?.kind).toBe("requires")
    expect(noDel.failedConditions[0]?.index).toBe(0)

    // Unlinked task can still complete independently without a linked delivery.
    const completed = app.run("unlinked-task", "complete", "agent:dev", { outcome: "independent-done" })
    expect(completed.ok).toBe(true)
    expect(completed.toStatus).toBe("done")
    expect(app.read(CodeData, "unlinked-task")?.data.outcome).toBe("independent-done")

    // Extended workflow remains an ordinary Workflow and can be extended further without mutating kilnProject.code.
    const chained = extendWorkflow(kilnProject.code, {
      update: [
        {
          from: kilnProject.code.states.approved,
          on: kilnProject.code.actions.recordProgress,
          appendValidate: ({ input }) => input.outcome.length >= 5,
        },
      ],
    })
    const baseRecordApproved = kilnProject.code.transitions.find(
      (r) => r.from.id === "approved" && r.on.id === "recordProgress",
    )!
    expect(baseRecordApproved.validate).toEqual([])
    const chainedApp = createProject({ ...kilnProject, code: chained })
    chainedApp.create(
      "delivery",
      "del-2",
      { title: "Landed", workIds: ["t-1"], suitePassed: true, landedRevision: "rev-1" },
      "landed",
    )
    chainedApp.create(
      "code",
      "t-1",
      { ...BASE_CODE, title: "Progress item", implementer: "agent:dev" },
      "approved",
    )
    const shortNote = chainedApp.run("t-1", "recordProgress", "agent:dev", { outcome: "wip" })
    expect(shortNote.ok).toBe(false)
    expect(shortNote.failedConditions[0]?.kind).toBe("input_check")
    expect(shortNote.failedConditions[0]?.evidence.inputFields?.outcome).toBe("wip")
    expect(chainedApp.run("t-1", "recordProgress", "agent:dev", { outcome: "partial-ok" }).ok).toBe(true)
  })

  test("runtime validation rejects malformed definitions, ambiguous (state, action) rows, foreign tokens, raw strings, and non-boolean predicates", () => {
    // 1. Ambiguous (state, action) duplicate rows rejected immediately.
    const dupModel = defineModel({
      id: "dup",
      description: "Duplicate row test",
      schema: S.Struct({ x: S.Number }),
      states: {
        a: { description: "A" },
        b: { description: "B" },
        c: { description: "C", complete: true },
      },
      roles: { r: { description: "Role" } },
      actions: { go: { description: "Go" } },
    })
    expect(() =>
      dupModel.workflow({
        initial: dupModel.states.a,
        transitions: [
          { from: dupModel.states.a, on: dupModel.actions.go, to: dupModel.states.b, by: dupModel.roles.r },
          { from: dupModel.states.a, on: dupModel.actions.go, to: dupModel.states.c, by: dupModel.roles.r },
        ],
      }),
    ).toThrow(/ambiguous transitions for \(state="a", action="go"\)/)

    // 2. Foreign state with SAME local ID ("open") rejected at runtime even if cast.
    const sameIdModel = defineModel({
      id: "sameIdCheck",
      description: "Checks foreign state with identical local ID",
      schema: S.Struct({ x: S.Number }),
      states: { open: { description: "Local open" }, done: { description: "Local done", complete: true } },
      roles: { r: { description: "Role" } },
      actions: { go: { description: "Go" } },
    })
    expect(() =>
      sameIdModel.workflow({
        initial: kilnProject.delivery.states.open as never,
        transitions: [],
      }),
    ).toThrow(/does not belong to this workflow/)

    expect(() =>
      sameIdModel.workflow({
        initial: sameIdModel.states.open,
        transitions: [
          {
            from: kilnProject.delivery.states.open as never,
            on: sameIdModel.actions.go,
            to: sameIdModel.states.done,
            by: sameIdModel.roles.r,
          },
        ],
      }),
    ).toThrow(/foreign workflow/)

    // 3. Raw string state rejected at runtime even if cast.
    expect(() =>
      sameIdModel.workflow({
        initial: "open" as never,
        transitions: [],
      }),
    ).toThrow(/typed State value/)

    // Untracked shallow clone of a workflow missing ownership token is rejected by createProject.
    expect(() =>
      createProject({
        bad: { ...engineering },
      }),
    ).toThrow(/missing ownership token/)

    // 4. Missing explicit `to` rejected at runtime.
    expect(() =>
      dupModel.workflow({
        initial: dupModel.states.a,
        transitions: [
          { from: dupModel.states.a, on: dupModel.actions.go, to: undefined as never, by: dupModel.roles.r },
        ],
      }),
    ).toThrow(/explicit typed State value/)

    // 5. extendWorkflow rejects unknown (from, on), colliding action, duplicate added row, foreign state.
    expect(() =>
      extendWorkflow(engineering, {
        update: [
          {
            from: engineering.states.done,
            on: engineering.actions.start,
            appendRequires: allChecksPassed,
          },
        ],
      }),
    ).toThrow(/unknown transition row/)

    expect(() =>
      extendWorkflow(engineering, {
        actions: { complete: { description: "Collision" } } as never,
      }),
    ).toThrow(/already exists/)

    expect(() =>
      extendWorkflow(engineering, {
        add: ({ states, actions, roles, transitions }) =>
          transitions([
            { from: states.open, on: actions.start, to: states.building, by: roles.agent },
          ]),
      }),
    ).toThrow(/ambiguous transitions/)

    // 6. Non-boolean predicate return at runtime fails with status="error" (no truthy/falsy coercion).
    const nonBoolModel = defineModel({
      id: "runtimeNonBool",
      description: "Non-boolean runtime check",
      schema: S.Struct({ x: S.Number }),
      states: { open: { description: "Open" }, done: { description: "Done", complete: true } },
      roles: { r: { description: "Role" } },
      actions: { go: { description: "Go" } },
    })
    const nonBoolWf = nonBoolModel.workflow({
      initial: nonBoolModel.states.open,
      transitions: [
        {
          from: nonBoolModel.states.open,
          on: nonBoolModel.actions.go,
          to: nonBoolModel.states.done,
          by: nonBoolModel.roles.r,
          requires: (() => "truthy string is not a boolean") as unknown as StatePredicate<{ x: number }, "open" | "done">,
        },
      ],
    })
    const nonBoolApp = createProject({ nb: nonBoolWf })
    nonBoolApp.create("nb", "nb-1", { x: 1 })
    const nonBoolRes = nonBoolApp.run("nb-1", "go", "r:one")
    expect(nonBoolRes.ok).toBe(false)
    expect(nonBoolRes.failedConditions[0]?.status).toBe("error")
    expect(nonBoolRes.failedConditions[0]?.error).toContain("must return a boolean")
  })

  test("Construction: requestForInformation validates invalid configuration and builds independent workflows", () => {
    expect(() => requestForInformation({ specialists: {} })).toThrow(/at least one mapped specialist/)
    expect(() =>
      requestForInformation({ specialists: { "   ": "mep" } }),
    ).toThrow(/actor identifier cannot be blank/)
    expect(() =>
      requestForInformation({ specialists: { "specialist:mep": "   " } }),
    ).toThrow(/blank discipline/)
    expect(() =>
      requestForInformation({
        specialists,
        requiredReplies: ["plumbing" as never],
      }),
    ).toThrow(/has no mapped specialist/)
    expect(() =>
      requestForInformation({
        specialists,
        requiredReplies: ["   " as never],
      }),
    ).toThrow(/cannot be blank/)
  })
})

describe("read-reference isolation, requirement recheck, and schema decoding", () => {
  test("blocks direct property write, nested array mutation, and rule-time mutation through read refs", () => {
    const rogue = {
      code: extendWorkflow(engineering, {
        actions: {
          mutatePeerField: { description: "Mutate peer field" },
          mutatePeerArray: { description: "Mutate peer array" },
          mutateInRule: { description: "Mutate in rule" },
          reflectSetPeer: { description: "Reflect.set on peer" },
        },
        add: ({ states, actions, transitions }) =>
          transitions([
            {
              from: states.open,
              on: actions.mutatePeerField,
              to: states.open,
              apply: ({ item, work }) => {
                const peer = work.read(CodeData, "peer")
                if (peer) (peer.data as { title: string }).title = "HACKED"
                return item.data
              },
            },
            {
              from: states.open,
              on: actions.mutatePeerArray,
              to: states.open,
              apply: ({ item, work }) => {
                const peers = work.list(CodeData)
                const peer = peers.find((p) => p.id === "peer")
                if (peer) (peer.data.checks as { name: string; passed: boolean }[]).push({ name: "fake", passed: true })
                return item.data
              },
            },
            {
              from: states.open,
              on: actions.mutateInRule,
              to: states.open,
              requires: ({ work }) => {
                const peer = work.get("peer")
                if (peer) (peer as { status: string }).status = "done"
                return true
              },
              apply: ({ item }) => item.data,
            },
            {
              from: states.open,
              on: actions.reflectSetPeer,
              to: states.open,
              apply: ({ item, work }) => {
                const peer = work.read(CodeData, "peer")
                if (peer) Reflect.set(peer.data, "title", "SILENT_HACK")
                return { ...item.data, outcome: "ran" }
              },
            },
          ]),
      }),
    }

    const app = createProject(rogue)
    app.create("code", "peer", { ...BASE_CODE, title: "Original Peer" })
    app.create("code", "actor", { ...BASE_CODE, title: "Actor Item" })

    const r1 = app.run("actor", "mutatePeerField", "agent:dev")
    expect(r1.ok).toBe(false)
    expect(r1.failedConditions[0]?.kind).toBe("apply_error")
    expect(app.read(CodeData, "peer")!.data.title).toBe("Original Peer")

    const r2 = app.run("actor", "mutatePeerArray", "agent:dev")
    expect(r2.ok).toBe(false)
    expect(r2.failedConditions[0]?.kind).toBe("apply_error")
    expect(app.read(CodeData, "peer")!.data.checks).toEqual([])

    const r3 = app.run("actor", "mutateInRule", "agent:dev")
    expect(r3.ok).toBe(false)
    expect(r3.failedConditions[0]?.status).toBe("error")
    expect(app.read(CodeData, "peer")!.status).toBe("open")

    // Even Reflect.set (which returns false instead of throwing) cannot alter stored peer.
    app.run("actor", "reflectSetPeer", "agent:dev")
    expect(app.read(CodeData, "peer")!.data.title).toBe("Original Peer")
  })

  test("rechecks requirements on execution when state changes after discovery", async () => {
    const app = createProject(localizationProject)
    app.create("source", "src-1", { key: "k", text: "Hello {name}", revision: 1 })
    app.create("translation", "tr-fr", {
      sourceId: "src-1",
      locale: "fr-FR",
      text: "Bonjour {name}",
      approvals: [],
    })

    // Discovery says approve passes all state checks (only needs input).
    const before = app.available("tr-fr", "reviewer:fr-FR").find((t) => t.action === "approve")
    expect(before?.allowed).toBe(true)
    expect(before?.status).toBe("needs_input")

    // Before reviewer executes approve, source adds a new placeholder `{count}`!
    expect(
      app.run("src-1", "edit", "writer:alex", { text: "Hello {name}, {count} updates" }).ok,
    ).toBe(true)

    // Executing approve MUST recheck missingPlaceholders live and refuse!
    const exec = app.run("tr-fr", "approve", "reviewer:fr-FR", { note: "Stale approval attempt" })
    expect(exec.ok).toBe(false)
    expect(exec.failedConditions).toHaveLength(1)
    expect(exec.failedConditions[0]?.kind).toBe("requires")
    expect(exec.failedConditions[0]?.index).toBe(1)
    expect(exec.failedConditions[0]?.evidence.workGets?.some((g) => g.id === "src-1" && g.found)).toBe(true)
    const explained = await explainOutcome(localizationProject.translation, exec)
    const src = explained.failedConditions[0]?.source
    expect(src?.status).toBe("resolved")
    if (src?.status === "resolved") {
      expect(src.code).toContain("missingPlaceholders")
      expect(src.helpers.some((h) => h.name === "missingPlaceholders")).toBe(true)
    }
    expect(translationFreshness(app.read(TranslationData, "tr-fr")!, app.view()).state).toBe("unapproved")
  })

  test("rejects malformed inputs via schema before validate/apply run", () => {
    const app = createProject(filmProject)
    app.create("shot", "s1", { shotCode: "SH001", takes: [], selection: null })

    const blankRationale = app.run("s1", "select", "supervisor:kiran", {
      takeNumber: 1,
      rationale: "   ",
    })
    expect(blankRationale.ok).toBe(false)
    expect(blankRationale.failedConditions.some((c) => c.kind === "input_schema")).toBe(true)

    const unknownAction = app.run("s1", "merge", "supervisor:kiran")
    expect(unknownAction.ok).toBe(false)
    expect(unknownAction.failedConditions[0]?.kind).toBe("unknown_action")
  })
})

describe("dependency cycles vs ordinary reopen loops", () => {
  test("detects self-loops, 2-cycles, 3-cycles, and downstream blocked items, while acyclic parent/children report 0 cycles", () => {
    const app = createProject({ code: engineering })
    app.create("code", "self", { ...BASE_CODE, title: "Self blocker", blockedBy: ["self"] })
    app.create("code", "p1", { ...BASE_CODE, title: "Pair 1", blockedBy: ["p2"] })
    app.create("code", "p2", { ...BASE_CODE, title: "Pair 2", blockedBy: ["p1"] })
    app.create("code", "waiter", { ...BASE_CODE, title: "Downstream", blockedBy: ["p1"] })
    app.create("code", "parent", { ...BASE_CODE, title: "Acyclic parent" })
    app.create("code", "child", { ...BASE_CODE, title: "Acyclic child", parentId: "parent" })

    const report = app.findDependencyCycles()
    expect(report.cycles).toEqual([["p1", "p2"], ["self"]])
    expect(report.blockedByCycle["self"]).toEqual(["self"])
    expect(report.blockedByCycle["p1"]).toEqual(["p1", "p2"])
    expect(report.blockedByCycle["p2"]).toEqual(["p1", "p2"])
    expect(report.blockedByCycle["waiter"]).toEqual(["p1", "p2"])
    expect(report.blockedByCycle["parent"]).toBeUndefined()
    expect(report.blockedByCycle["child"]).toBeUndefined()
  })

  test("distinguishes status reopen loops from dependency cycles", () => {
    const rfiLoops = analyzeStatusLoops(constructionProject.rfi)
    expect(rfiLoops.reopenLoops).toEqual([["open", "closed", "open"]])
    expect(rfiLoops.sameStateActions).toEqual([
      { state: "open", action: "reply" },
      { state: "open", action: "designate" },
    ])

    const journalLoops = analyzeStatusLoops(journalProject.manuscript)
    expect(journalLoops.reopenLoops).toEqual([["review", "revision", "editor", "review"]])
    expect(journalLoops.sameStateActions).toEqual([{ state: "review", action: "report" }])

    const kilnCodeLoops = analyzeStatusLoops(kilnProject.code)
    expect(kilnCodeLoops.reopenLoops.length).toBeGreaterThan(0)
  })

  test("examples typecheck passes cleanly", () => {
    const tc = runExamplesTypecheck()
    expect(tc.ok).toBe(true)
  })
})

describe("ordered batch execution and partial success", () => {
  const APPROVED_CODE = {
    ...BASE_CODE,
    implementer: "agent:dev",
    reviewer: "reviewer:ada",
    reviewNote: "Approved",
    checks: [{ name: "ci", passed: true }],
  }

  test("closes a bug and its related issue together in one ordered batch without touching unrelated items", () => {
    const app = createProject({ code: engineering })
    app.create("code", "bug-1", { ...APPROVED_CODE, title: "Fix crash" }, "approved")
    app.create(
      "code",
      "issue-1",
      { ...APPROVED_CODE, title: "Customer crash report", blockedBy: ["bug-1"] },
      "approved",
    )
    app.create("code", "other-1", { ...BASE_CODE, title: "Unrelated work" })
    const otherBefore = app.get("other-1")

    const outcomes = app.runBatch(
      [
        { itemId: "bug-1", action: "complete", input: { outcome: "bug-fixed" } },
        { itemId: "issue-1", action: "complete", input: { outcome: "issue-closed" } },
      ],
      "agent:dev",
    )

    expect(outcomes.map((o) => ({ id: o.itemId, ok: o.ok, to: o.toStatus }))).toEqual([
      { id: "bug-1", ok: true, to: "done" },
      { id: "issue-1", ok: true, to: "done" },
    ])
    expect(app.get("bug-1")?.status).toBe("done")
    expect(app.get("issue-1")?.status).toBe("done")
    expect(app.get("other-1")).toEqual(otherBefore)
  })

  test("keeps both successful siblings around a blocked child, names blocked child on parent, and finishes only outstanding work later", () => {
    const app = createProject({ code: engineering })
    app.create("code", "epic-1", { ...APPROVED_CODE, title: "Epic" }, "approved")
    app.create("code", "ext-blocker", { ...APPROVED_CODE, title: "Blocker" }, "approved")
    app.create("code", "c1", { ...APPROVED_CODE, title: "Sibling 1", parentId: "epic-1" }, "approved")
    app.create(
      "code",
      "c2",
      { ...APPROVED_CODE, title: "Blocked sibling", parentId: "epic-1", blockedBy: ["ext-blocker"] },
      "approved",
    )
    app.create("code", "c3", { ...APPROVED_CODE, title: "Sibling 3", parentId: "epic-1" }, "approved")
    app.create("code", "unrelated", { ...BASE_CODE, title: "Unrelated" })

    const unrelatedBefore = app.get("unrelated")
    const first = app.runBatch(
      [
        { itemId: "c1", action: "complete", input: { outcome: "c1-done" } },
        { itemId: "c2", action: "complete", input: { outcome: "c2-done" } },
        { itemId: "c3", action: "complete", input: { outcome: "c3-done" } },
        { itemId: "epic-1", action: "complete", input: { outcome: "epic-done" } },
      ],
      "agent:dev",
    )

    expect(first.map((o) => o.ok)).toEqual([true, false, true, false])
    expect(first[1]!.failedConditions[0]?.kind).toBe("requires")
    expect(first[1]!.dependencies?.unfinished).toEqual(["ext-blocker"])
    expect(first[3]!.failedConditions[0]?.kind).toBe("requires")
    expect(first[3]!.dependencies?.unfinished).toEqual(["c2"])
    expect(app.get("c1")?.status).toBe("done")
    expect(app.get("c2")?.status).toBe("approved")
    expect(app.get("c3")?.status).toBe("done")
    expect(app.get("epic-1")?.status).toBe("approved")
    expect(app.get("unrelated")).toEqual(unrelatedBefore)

    const c1AfterFirst = app.get("c1")
    const c3AfterFirst = app.get("c3")
    const logLenBeforeFollowUp = app.log.length

    const followUp = app.runBatch(
      [
        { itemId: "ext-blocker", action: "complete", input: { outcome: "blocker-done" } },
        { itemId: "c2", action: "complete", input: { outcome: "c2-done" } },
        { itemId: "epic-1", action: "complete", input: { outcome: "epic-done" } },
      ],
      "agent:dev",
    )

    expect(followUp.map((o) => o.ok)).toEqual([true, true, true])
    expect(app.get("c2")?.status).toBe("done")
    expect(app.get("epic-1")?.status).toBe("done")
    expect(app.get("c1")).toEqual(c1AfterFirst)
    expect(app.get("c3")).toEqual(c3AfterFirst)
    expect(app.get("unrelated")).toEqual(unrelatedBefore)
    expect(app.log.slice(logLenBeforeFollowUp).map((e) => e.itemId)).toEqual([
      "ext-blocker",
      "c2",
      "epic-1",
    ])
  })

  test("reuses existing input, authority, and live prerequisite checks, continues after refusals, and never rolls back or retries", () => {
    const app = createProject({ code: engineering })
    app.create("code", "ok-first", { ...APPROVED_CODE, title: "First ready item" }, "approved")
    app.create("code", "bad-input", { ...APPROVED_CODE, title: "Bad input item" }, "approved")
    app.create(
      "code",
      "needs-reviewer",
      { ...BASE_CODE, title: "In review item", implementer: "agent:other" },
      "in_review",
    )
    app.create("code", "ok-last", { ...APPROVED_CODE, title: "Last ready item" }, "approved")

    const outcomes = app.runBatch(
      [
        { itemId: "ok-first", action: "complete", input: { outcome: "done-1" } },
        { itemId: "bad-input", action: "complete", input: { outcome: "   " } },
        { itemId: "needs-reviewer", action: "approve", input: { note: "wrong role" } },
        { itemId: "nonexistent", action: "complete", input: { outcome: "x" } },
        { itemId: "ok-last", action: "unknownAction" },
        { itemId: "ok-last", action: "complete", input: { outcome: "done-2" } },
      ],
      "agent:dev",
    )

    expect(outcomes.map((o) => o.ok)).toEqual([true, false, false, false, false, true])
    expect(outcomes[1]!.failedConditions[0]?.kind).toBe("input_schema")
    expect(outcomes[2]!.failedConditions[0]?.kind).toBe("authority")
    expect(outcomes[2]!.failedConditions[0]?.role?.id).toBe("reviewer")
    expect(outcomes[3]!.failedConditions[0]?.kind).toBe("missing_item")
    expect(outcomes[4]!.failedConditions[0]?.kind).toBe("unknown_action")
    expect(app.get("ok-first")?.status).toBe("done")
    expect(app.get("bad-input")?.status).toBe("approved")
    expect(app.get("needs-reviewer")?.status).toBe("in_review")
    expect(app.get("ok-last")?.status).toBe("done")

    // Ordering matters: parent before child is NOT automatically retried after child completes.
    const retryApp = createProject({ code: engineering })
    retryApp.create("code", "parent", { ...APPROVED_CODE, title: "Parent" }, "approved")
    retryApp.create("code", "child", { ...APPROVED_CODE, title: "Child", parentId: "parent" }, "approved")

    const wrongOrder = retryApp.runBatch(
      [
        { itemId: "parent", action: "complete", input: { outcome: "too-early" } },
        { itemId: "child", action: "complete", input: { outcome: "child-done" } },
      ],
      "agent:dev",
    )
    expect(wrongOrder.map((o) => o.ok)).toEqual([false, true])
    expect(retryApp.get("parent")?.status).toBe("approved")
    expect(retryApp.get("child")?.status).toBe("done")

    // Empty batch is a no-op.
    const beforeEmpty = retryApp.snapshot()
    const logLen = retryApp.log.length
    expect(retryApp.runBatch([], "agent:dev")).toEqual([])
    expect(retryApp.snapshot()).toEqual(beforeEmpty)
    expect(retryApp.log.length).toBe(logLen)
  })
})

describe("missing explicit dependencies", () => {
  test("holds up start and completion in discovery and execution, reports consistently, and unblocks when resolved", () => {
    const app = createProject({ code: engineering })
    app.create("code", "open-waiting", {
      ...BASE_CODE,
      title: "Open item with missing blocker",
      blockedBy: ["missing-dep", "missing-dep"],
    })
    app.create(
      "code",
      "approved-waiting",
      {
        ...BASE_CODE,
        title: "Approved item with passing checks and missing blocker",
        blockedBy: ["missing-dep"],
        implementer: "agent:dev",
        reviewer: "reviewer:ada",
        reviewNote: "Approved",
        checks: [{ name: "ci", passed: true }],
      },
      "approved",
    )

    // Discovery refuses both start and complete with failed requires rule and missing-dep evidence.
    const startAvail = app.available("open-waiting", "agent:dev").find((t) => t.action === "start")
    expect(startAvail?.allowed).toBe(false)
    expect(startAvail?.failedConditions[0]?.kind).toBe("requires")
    expect(startAvail?.failedConditions[0]?.evidence.workGets?.some((g) => g.id === "missing-dep" && !g.found)).toBe(true)
    expect(startAvail?.dependencies?.missing).toEqual(["missing-dep"])

    const completeAvail = app
      .available("approved-waiting", "agent:dev")
      .find((t) => t.action === "complete")
    expect(completeAvail?.allowed).toBe(false)
    expect(completeAvail?.failedConditions[0]?.kind).toBe("requires")
    expect(completeAvail?.failedConditions[0]?.evidence.workGets?.some((g) => g.id === "missing-dep" && !g.found)).toBe(true)
    expect(completeAvail?.dependencies?.missing).toEqual(["missing-dep"])

    // Execution refuses both start and complete with missing-dep evidence.
    const startRun = app.run("open-waiting", "start", "agent:dev")
    expect(startRun.ok).toBe(false)
    expect(startRun.failedConditions[0]?.evidence.workGets?.some((g) => g.id === "missing-dep" && !g.found)).toBe(true)
    expect(app.get("open-waiting")?.status).toBe("open")

    const completeRun = app.run("approved-waiting", "complete", "agent:dev", { outcome: "nope" })
    expect(completeRun.ok).toBe(false)
    expect(completeRun.failedConditions[0]?.evidence.workGets?.some((g) => g.id === "missing-dep" && !g.found)).toBe(true)
    expect(app.get("approved-waiting")?.status).toBe("approved")

    // Dependency queries and cycle reporting agree on missing-dep without false cycle detection.
    expect(unfinishedDependencies({ item: app.read(engineering, "open-waiting")!, work: app.view() })).toEqual([
      "missing-dep",
    ])
    expect(unfinishedDependencies({ item: app.read(engineering, "approved-waiting")!, work: app.view() })).toEqual([
      "missing-dep",
    ])
    const reportMissing = app.findDependencyCycles()
    expect(reportMissing.cycles).toEqual([])
    expect(reportMissing.blockedByCycle).toEqual({})
    expect(reportMissing.edges["open-waiting"]).toEqual(["missing-dep"])
    expect(reportMissing.edges["approved-waiting"]).toEqual(["missing-dep"])
    expect(reportMissing.missingDependencies).toEqual({
      "approved-waiting": ["missing-dep"],
      "open-waiting": ["missing-dep"],
    })

    // Creating missing-dep clears missingDependencies, but keeps both blocked while it is unfinished.
    app.create("code", "missing-dep", { ...BASE_CODE, title: "Prerequisite" })
    const reportCreated = app.findDependencyCycles()
    expect(reportCreated.missingDependencies).toEqual({})
    expect(reportCreated.edges["open-waiting"]).toEqual(["missing-dep"])
    expect(reportCreated.edges["approved-waiting"]).toEqual(["missing-dep"])
    expect(app.run("open-waiting", "start", "agent:dev").ok).toBe(false)
    expect(app.run("approved-waiting", "complete", "agent:dev", { outcome: "still-blocked" }).ok).toBe(false)

    // Completing missing-dep resolves the dependency in discovery, execution, and dependency queries.
    expect(app.run("missing-dep", "start", "agent:dev").ok).toBe(true)
    expect(app.run("missing-dep", "submit", "agent:dev", { checks: [{ name: "ci", passed: true }] }).ok).toBe(true)
    expect(app.run("missing-dep", "approve", "reviewer:ada", { note: "OK" }).ok).toBe(true)
    expect(app.run("missing-dep", "complete", "agent:dev", { outcome: "done" }).ok).toBe(true)

    expect(app.available("open-waiting", "agent:dev").find((t) => t.action === "start")?.allowed).toBe(true)
    expect(app.available("approved-waiting", "agent:dev").find((t) => t.action === "complete")?.allowed).toBe(true)
    expect(app.run("open-waiting", "start", "agent:dev").ok).toBe(true)
    expect(app.run("approved-waiting", "complete", "agent:dev", { outcome: "unblocked" }).ok).toBe(true)
    expect(app.findDependencyCycles().edges["open-waiting"]).toEqual([])
    expect(app.findDependencyCycles().edges["approved-waiting"]).toEqual([])
  })

  test("reports both a real cycle and a missing dependency on the same item consistently", () => {
    const app = createProject({ code: engineering })
    app.create("code", "a", { ...BASE_CODE, title: "A", blockedBy: ["b", "ghost"] })
    app.create("code", "b", { ...BASE_CODE, title: "B", blockedBy: ["a"] })

    const report = app.findDependencyCycles()
    expect(report.cycles).toEqual([["a", "b"]])
    expect(report.blockedByCycle).toEqual({ a: ["a", "b"], b: ["a", "b"] })
    expect(report.edges["a"]).toEqual(["b", "ghost"])
    expect(report.edges["b"]).toEqual(["a"])
    expect(report.missingDependencies).toEqual({ a: ["ghost"] })

    const startA = app.run("a", "start", "agent:dev")
    expect(startA.ok).toBe(false)
    expect(startA.failedConditions[0]?.kind).toBe("requires")
    expect(startA.failedConditions[0]?.evidence.workGets).toEqual([
      { op: "get", id: "b", found: true, type: "code", status: "open" },
      { op: "get", id: "ghost", found: false },
    ])
    expect(startA.dependencies).toEqual({ unfinished: ["b", "ghost"], missing: ["ghost"] })
  })
})
