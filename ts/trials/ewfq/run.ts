// Single-command runner for the atelier-ewfq API trial.
// Exercises all five editable atelier.ts projects, parent/child ordering,
// dependency cycles vs reopen loops, requirement rechecking, and frozen read refs.
import { existsSync } from "node:fs"
import { join } from "node:path"
import { extendWorkflow } from "./compose.ts"
import { CodeData, engineering, unfinishedDependencies } from "./engineering.ts"
import constructionProject, {
  requestForInformation,
  RfiData,
  specialists as constructionSpecialists,
} from "./examples/construction/atelier.ts"
import filmProject, { ShotData } from "./examples/film/atelier.ts"
import journalProject, { ManuscriptData } from "./examples/journal/atelier.ts"
import kilnProject from "./examples/kiln/atelier.ts"
import {
  assessQuestionFitness,
  DesignQuestionData,
  ShipData,
  shipRevision,
} from "./examples/kiln/ship.ts"
import localizationProject, {
  SourceData,
  TranslationData,
  translationFreshness,
} from "./examples/localization/atelier.ts"
import {
  analyzeStatusLoops,
  type ConditionEvaluation,
  createProject,
  type DependencyCycleReport,
  type DependencyEvidence,
  type StatusLoopReport,
  type TransitionOutcome,
  type WorkItem,
} from "./workflow.ts"

export interface StepFailureSummary {
  readonly kind: ConditionEvaluation["kind"]
  readonly index: number
  readonly status: ConditionEvaluation["status"]
  readonly role?: string
  readonly ruleArgs?: readonly unknown[]
  readonly evidence: ConditionEvaluation["evidence"]
  readonly schemaIssues?: readonly string[]
  readonly error?: string
}

export interface StepRecord {
  readonly label: string
  readonly itemId: string
  readonly action: string
  readonly actor: string
  readonly rowIndex: number | null
  readonly ok: boolean
  readonly expectedOk: boolean
  readonly fromStatus: string | null
  readonly toStatus: string | null
  readonly failedConditions: readonly StepFailureSummary[]
  readonly dependencies?: DependencyEvidence
  readonly otherItemsUnchanged: boolean
}

export interface CaseResult {
  readonly name: string
  readonly entryFile: string
  readonly passed: boolean
  readonly steps: readonly StepRecord[]
  readonly highlights: readonly string[]
  readonly failures: readonly string[]
}

export interface TypecheckResult {
  readonly ok: boolean
  readonly command: string
  readonly diagnostics: string
}

export interface TrialReport {
  readonly typecheck: TypecheckResult
  readonly cases: readonly CaseResult[]
  readonly passed: boolean
  readonly limits: readonly string[]
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

function summarizeFailures(outcome: TransitionOutcome): readonly StepFailureSummary[] {
  return outcome.failedConditions.map((c) => ({
    kind: c.kind,
    index: c.index,
    status: c.status,
    ...(c.role ? { role: c.role.id } : {}),
    ...(c.evidence.ruleArgs ? { ruleArgs: c.evidence.ruleArgs } : {}),
    evidence: c.evidence,
    ...(c.schemaIssues ? { schemaIssues: c.schemaIssues } : {}),
    ...(c.error ? { error: c.error } : {}),
  }))
}

function formatFailureShort(failures: readonly StepFailureSummary[]): string {
  return failures
    .map((f) => {
      const parts = [`${f.kind}[${f.index}]`]
      if (f.role) parts.push(`role=${f.role}`)
      if (f.ruleArgs) parts.push(`args=${JSON.stringify(f.ruleArgs)}`)
      if (f.schemaIssues?.length) parts.push(`schema=${f.schemaIssues[0]}`)
      if (f.error) parts.push(`error=${f.error}`)
      return parts.join(" ")
    })
    .join("; ")
}

function otherItemsUnchanged(
  before: Readonly<Record<string, WorkItem>>,
  after: Readonly<Record<string, WorkItem>>,
  targetId: string,
): boolean {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)])
  for (const key of keys) {
    if (key === targetId) continue
    if (!sameJson(before[key], after[key])) return false
  }
  return true
}

function execStep(
  runner: ReturnType<typeof createProject>,
  steps: StepRecord[],
  failures: string[],
  spec: {
    readonly label: string
    readonly itemId: string
    readonly action: string
    readonly actor: string
    readonly input?: unknown
    readonly expectOk: boolean
  },
): TransitionOutcome {
  const before = runner.snapshot()
  const outcome = runner.run(spec.itemId, spec.action, spec.actor, spec.input)
  const after = runner.snapshot()
  const untouched = otherItemsUnchanged(before, after, spec.itemId)
  const failedSummaries = summarizeFailures(outcome)

  steps.push({
    label: spec.label,
    itemId: spec.itemId,
    action: spec.action,
    actor: spec.actor,
    rowIndex: outcome.rowIndex,
    ok: outcome.ok,
    expectedOk: spec.expectOk,
    fromStatus: outcome.fromStatus,
    toStatus: outcome.toStatus,
    failedConditions: failedSummaries,
    ...(outcome.dependencies ? { dependencies: outcome.dependencies } : {}),
    otherItemsUnchanged: untouched,
  })

  if (outcome.ok !== spec.expectOk) {
    failures.push(
      `${spec.label}: expected ok=${spec.expectOk} but got ok=${outcome.ok} (${formatFailureShort(failedSummaries) || "none"})`,
    )
  }
  if (!untouched) {
    failures.push(`${spec.label}: action on "${spec.itemId}" unexpectedly mutated another item!`)
  }
  return outcome
}

function nonSucceededItemsUnchanged(
  before: Readonly<Record<string, WorkItem>>,
  after: Readonly<Record<string, WorkItem>>,
  succeededIds: ReadonlySet<string>,
): boolean {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)])
  for (const key of keys) {
    if (succeededIds.has(key)) continue
    if (!sameJson(before[key], after[key])) return false
  }
  return true
}

function execBatch(
  runner: ReturnType<typeof createProject>,
  steps: StepRecord[],
  failures: string[],
  actor: string,
  specs: readonly {
    readonly label: string
    readonly itemId: string
    readonly action: string
    readonly input?: unknown
    readonly expectOk: boolean
  }[],
): readonly TransitionOutcome[] {
  const before = runner.snapshot()
  const outcomes = runner.runBatch(
    specs.map((s) => ({
      itemId: s.itemId,
      action: s.action,
      ...(s.input !== undefined ? { input: s.input } : {}),
    })),
    actor,
  )
  const after = runner.snapshot()

  if (outcomes.length !== specs.length) {
    failures.push(`Batch for "${actor}" returned ${outcomes.length} outcomes for ${specs.length} requests.`)
  }

  const succeededIds = new Set(outcomes.filter((o) => o.ok).map((o) => o.itemId))
  const untouched = nonSucceededItemsUnchanged(before, after, succeededIds)
  if (!untouched) {
    failures.push(`Batch for "${actor}" unexpectedly mutated a refused or unrelated item!`)
  }

  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i]!
    const outcome = outcomes[i]
    if (!outcome) {
      failures.push(`${spec.label}: missing batch outcome at index ${i}.`)
      continue
    }
    const failedSummaries = summarizeFailures(outcome)
    steps.push({
      label: spec.label,
      itemId: outcome.itemId,
      action: outcome.action,
      actor: outcome.actor,
      rowIndex: outcome.rowIndex,
      ok: outcome.ok,
      expectedOk: spec.expectOk,
      fromStatus: outcome.fromStatus,
      toStatus: outcome.toStatus,
      failedConditions: failedSummaries,
      ...(outcome.dependencies ? { dependencies: outcome.dependencies } : {}),
      otherItemsUnchanged: untouched,
    })
    if (outcome.ok !== spec.expectOk) {
      failures.push(
        `${spec.label}: expected ok=${spec.expectOk} but got ok=${outcome.ok} (${formatFailureShort(failedSummaries) || "none"})`,
      )
    }
  }
  return outcomes
}

export function runExamplesTypecheck(): TypecheckResult {
  const tsRoot = join(import.meta.dir, "../..")
  const tscBin = join(tsRoot, "node_modules/.bin/tsc")
  const tsconfigPath = join(import.meta.dir, "examples/tsconfig.json")
  const command = "tsc --noEmit -p ts/trials/ewfq/examples/tsconfig.json"

  if (!existsSync(tscBin)) {
    return {
      ok: false,
      command,
      diagnostics: `TypeScript compiler not found at ${tscBin}. Run: cd ts && bun install --frozen-lockfile`,
    }
  }

  const proc = Bun.spawnSync([tscBin, "--noEmit", "-p", tsconfigPath], {
    cwd: tsRoot,
    stdout: "pipe",
    stderr: "pipe",
  })
  const diagnostics = [proc.stdout.toString().trim(), proc.stderr.toString().trim()]
    .filter(Boolean)
    .join("\n")

  return {
    ok: proc.exitCode === 0,
    command,
    diagnostics,
  }
}

// ---------------------------------------------------------------------------
// Case 1: Kiln / Drydock
// ---------------------------------------------------------------------------

export function runKilnCase(): CaseResult {
  const steps: StepRecord[] = []
  const highlights: string[] = []
  const failures: string[] = []

  const app = createProject(kilnProject)

  app.create(
    "ship",
    "lance",
    {
      name: "Lance Corvette",
      blueprintDigest: "bp-v1",
      toolDigest: "sim-v1",
      makerKitDigest: "mk-v1",
      simChecker: {
        passed: true,
        blueprintDigest: "bp-v1",
        toolDigest: "sim-v1",
        tracksMakerKit: true,
        makerKitDigest: "mk-v1",
      },
    },
    "accepted",
  )

  app.create("designQuestion", "lance-cooling", {
    title: "Approve split cooling loop routing",
    shipId: "lance",
    part: "cooling-loop",
    judgments: [],
  })

  app.create("delivery", "drydock-ships-pipeline", {
    title: "Drydock ship compiler and runtime pipeline",
    workIds: ["tsk-70", "tsk-72"],
    suitePassed: false,
    landedRevision: null,
  })

  app.create("code", "tsk-70", {
    title: "Ship blueprint compiler",
    parentId: null,
    blockedBy: [],
    implementer: null,
    reviewer: null,
    reviewNote: null,
    checks: [],
    outcome: null,
  })

  app.create("code", "tsk-72", {
    title: "Game runtime network sim integration",
    parentId: null,
    blockedBy: [],
    implementer: null,
    reviewer: null,
    reviewNote: null,
    checks: [],
    outcome: null,
  })

  app.create("code", "tsk-77", {
    title: "Unrelated hull geometry generator",
    parentId: null,
    blockedBy: [],
    implementer: null,
    reviewer: null,
    reviewNote: null,
    checks: [],
    outcome: null,
  })

  const unrelatedBefore = app.get("tsk-77")

  // Refusal: non-owner cannot decide a design question.
  execStep(app, steps, failures, {
    label: "Non-owner attempt to decide lance-cooling",
    itemId: "lance-cooling",
    action: "decide",
    actor: "agent:shipwright",
    input: { answer: "approve", rationale: "trying without authority" },
    expectOk: false,
  })

  // Design owner decides against accepted ship V1.
  execStep(app, steps, failures, {
    label: "Design owner decides lance-cooling on V1",
    itemId: "lance-cooling",
    action: "decide",
    actor: "design-owner:sumeet",
    input: { answer: "approve-split-loop", rationale: "Thermal margins pass on V1." },
    expectOk: true,
  })

  const qV1 = app.read(DesignQuestionData, "lance-cooling")!
  const fitV1 = assessQuestionFitness(qV1, app.view())
  highlights.push(`After V1 decision: fitness=${fitV1.state} (${fitV1.reason})`)
  if (fitV1.state !== "fresh") failures.push(`Expected V1 fitness fresh, got ${fitV1.state}`)

  // Ship advances to V2: only `lance` is written; `lance-cooling` is untouched and ages to stale.
  const qBeforeShipV2 = app.get("lance-cooling")
  execStep(app, steps, failures, {
    label: "Accept ship revision V2 (ages prior judgment without rewriting question)",
    itemId: "lance",
    action: "acceptRevision",
    actor: "shipwright:ada",
    input: {
      blueprintDigest: "bp-v2",
      toolDigest: "sim-v1",
      makerKitDigest: "mk-v1",
      simChecker: {
        passed: true,
        blueprintDigest: "bp-v2",
        toolDigest: "sim-v1",
        tracksMakerKit: true,
        makerKitDigest: "mk-v1",
      },
    },
    expectOk: true,
  })

  const qAfterShipV2 = app.read(DesignQuestionData, "lance-cooling")!
  if (!sameJson(qBeforeShipV2, qAfterShipV2)) {
    failures.push("Expected lance-cooling to remain unrewritten when lance moved to V2.")
  }
  const fitAfterV2 = assessQuestionFitness(qAfterShipV2, app.view())
  highlights.push(`After ship V2: fitness=${fitAfterV2.state} (judgments kept=${qAfterShipV2.data.judgments.length})`)
  if (fitAfterV2.state !== "stale") failures.push(`Expected stale after V2, got ${fitAfterV2.state}`)

  // Re-decide for V2, then omit maker-kit evidence (Kiln TSK-79) -> fitness becomes unknown.
  execStep(app, steps, failures, {
    label: "Design owner re-decides lance-cooling on V2",
    itemId: "lance-cooling",
    action: "decide",
    actor: "design-owner:sumeet",
    input: { answer: "approve-split-loop-v2", rationale: "Verified radiator clearance on V2." },
    expectOk: true,
  })

  execStep(app, steps, failures, {
    label: "Maker-kit edited without sim-checker tracking (TSK-79 unknown fitness)",
    itemId: "lance",
    action: "editMakerKit",
    actor: "shipwright:ada",
    input: {
      makerKitDigest: "mk-v2",
      tracksMakerKit: false,
      recordedMakerKitDigest: null,
    },
    expectOk: true,
  })

  const qAfterMakerKit = app.read(DesignQuestionData, "lance-cooling")!
  const fitUnknown = assessQuestionFitness(qAfterMakerKit, app.view())
  highlights.push(`After untracked maker-kit edit: fitness=${fitUnknown.state} (${fitUnknown.reason})`)
  if (fitUnknown.state !== "unknown") failures.push(`Expected unknown fitness, got ${fitUnknown.state}`)

  // Compiler (tsk-70) and runtime (tsk-72) proceed through imported engineering workflow.
  for (const id of ["tsk-70", "tsk-72"]) {
    execStep(app, steps, failures, {
      label: `Start ${id}`,
      itemId: id,
      action: "start",
      actor: "agent:dev",
      expectOk: true,
    })
    execStep(app, steps, failures, {
      label: `Submit ${id}`,
      itemId: id,
      action: "submit",
      actor: "agent:dev",
      input: { checks: [{ name: "unit", passed: true }] },
      expectOk: true,
    })
  }

  // Self-review refusal from imported engineering workflow.
  execStep(app, steps, failures, {
    label: "Implementer cannot self-approve tsk-70",
    itemId: "tsk-70",
    action: "approve",
    actor: "agent:dev",
    input: { note: "looks good to me" },
    expectOk: false,
  })

  for (const id of ["tsk-70", "tsk-72"]) {
    execStep(app, steps, failures, {
      label: `Independent review approves ${id}`,
      itemId: id,
      action: "approve",
      actor: "reviewer:sol",
      input: { note: `Reviewed ${id} against delivery plan.` },
      expectOk: true,
    })
  }

  // Refusal from Kiln's extended complete transition: cannot complete before linked delivery lands.
  execStep(app, steps, failures, {
    label: "Complete tsk-70 before linked delivery lands",
    itemId: "tsk-70",
    action: "complete",
    actor: "agent:dev",
    input: { outcome: "compiler-complete" },
    expectOk: false,
  })

  // Refusal: delivery cannot land with failing integration suite.
  execStep(app, steps, failures, {
    label: "Delivery land refused while suitePassed=false",
    itemId: "drydock-ships-pipeline",
    action: "land",
    actor: "shipwright:ada",
    input: { revision: "rev-del-1", suitePassed: false },
    expectOk: false,
  })

  // Land delivery once suite passes, then complete compiler and record partial runtime progress.
  execStep(app, steps, failures, {
    label: "Land shared delivery drydock-ships-pipeline",
    itemId: "drydock-ships-pipeline",
    action: "land",
    actor: "shipwright:ada",
    input: { revision: "rev-del-1", suitePassed: true },
    expectOk: true,
  })

  execStep(app, steps, failures, {
    label: "Complete compiler task tsk-70 against landed delivery",
    itemId: "tsk-70",
    action: "complete",
    actor: "agent:dev",
    input: { outcome: "compiler-complete" },
    expectOk: true,
  })

  execStep(app, steps, failures, {
    label: "Record partial runtime progress on tsk-72 (stays open)",
    itemId: "tsk-72",
    action: "recordProgress",
    actor: "agent:dev",
    input: { outcome: "compiler-delivered-runtime-not-integrated" },
    expectOk: true,
  })

  const tsk70 = app.read(CodeData, "tsk-70")!
  const tsk72 = app.read(CodeData, "tsk-72")!
  const unrelatedAfter = app.get("tsk-77")
  const shipNow = app.read(ShipData, "lance")!
  highlights.push(
    `Delivery outcomes: tsk-70=${tsk70.status} (${tsk70.data.outcome}), tsk-72=${tsk72.status} (${tsk72.data.outcome}), tsk-77 untouched=${sameJson(unrelatedBefore, unrelatedAfter)}`,
  )
  highlights.push(`Current ship revision digest: ${shipRevision(shipNow.data)}`)

  if (tsk70.status !== "done") failures.push(`Expected tsk-70 done, got ${tsk70.status}`)
  if (tsk72.status !== "open") failures.push(`Expected tsk-72 open, got ${tsk72.status}`)
  if (!sameJson(unrelatedBefore, unrelatedAfter)) {
    failures.push("Unrelated work item tsk-77 was modified.")
  }

  return {
    name: "Kiln / Drydock",
    entryFile: "ts/trials/ewfq/examples/kiln/atelier.ts",
    passed: failures.length === 0,
    steps,
    highlights,
    failures,
  }
}

// ---------------------------------------------------------------------------
// Case 2: Journal publishing
// ---------------------------------------------------------------------------

export function runJournalCase(project: typeof journalProject = journalProject): CaseResult {
  const steps: StepRecord[] = []
  const highlights: string[] = []
  const failures: string[] = []

  // Helper to build a fresh manuscript up through revision r2 at the editor's desk.
  function runToEditorOnR2(recordSharedSteps: boolean) {
    const app = createProject(project)
    app.create("manuscript", "ms-101", {
      title: "Composable Workflows for Multi-Discipline Teams",
      revision: "r1",
      reports: [],
      responseLetters: [],
      decisions: [],
    })
    const localSteps = recordSharedSteps ? steps : []
    const localFailures = recordSharedSteps ? failures : []

    const submit = execStep(app, localSteps, localFailures, {
      label: "Author submits draft r1",
      itemId: "ms-101",
      action: "submit",
      actor: "author:nina",
      expectOk: true,
    })
    if (!submit.ok) return { app, ready: false as const, failedStep: "Author submits draft r1" }

    if (recordSharedSteps) {
      const prematureRevise = execStep(app, localSteps, localFailures, {
        label: "Editor revise refused before any referee report",
        itemId: "ms-101",
        action: "revise",
        actor: "editor:lin",
        input: { letter: "Premature revise" },
        expectOk: false,
      })
      if (prematureRevise.ok) {
        return {
          app,
          ready: false as const,
          failedStep: "Editor revise refused before any referee report",
        }
      }
    }

    const report = execStep(app, localSteps, localFailures, {
      label: "Referee files report on r1",
      itemId: "ms-101",
      action: "report",
      actor: "referee:omar",
      input: { recommendation: "revise", summary: "Clarify section 3 evaluation." },
      expectOk: true,
    })
    if (!report.ok) return { app, ready: false as const, failedStep: "Referee files report on r1" }

    const revise = execStep(app, localSteps, localFailures, {
      label: "Editor requests revision on r1",
      itemId: "ms-101",
      action: "revise",
      actor: "editor:lin",
      input: { letter: "Please address referee Omar's section 3 comments." },
      expectOk: true,
    })
    if (!revise.ok) return { app, ready: false as const, failedStep: "Editor requests revision on r1" }

    const returned = execStep(app, localSteps, localFailures, {
      label: "Author returns revision r2 with response letter",
      itemId: "ms-101",
      action: "returnRevision",
      actor: "author:nina",
      input: { revision: "r2", letter: "Expanded section 3 with full trace." },
      expectOk: true,
    })
    if (!returned.ok) {
      return { app, ready: false as const, failedStep: "Author returns revision r2 with response letter" }
    }

    const ms = app.read(ManuscriptData, "ms-101")!
    if (ms.status !== "editor" || ms.data.revision !== "r2") {
      if (recordSharedSteps) {
        failures.push(
          `Expected manuscript ms-101 at editor desk on r2 after setup, got status="${ms.status}" revision="${ms.data.revision}".`,
        )
      }
      return { app, ready: false as const, failedStep: "Reach editor desk on r2" }
    }

    return { app, ready: true as const }
  }

  // Path A: editor accepts r2 directly from editor desk.
  const setupA = runToEditorOnR2(true)
  if (!setupA.ready) {
    const ms = setupA.app.read(ManuscriptData, "ms-101")!
    highlights.push(
      `Stopped after failed setup ("${setupA.failedStep}"): status=${ms.status}, revision=${ms.data.revision}, reports=${ms.data.reports.length}, responseLetters=${ms.data.responseLetters.length}, decisions=${ms.data.decisions.map((d) => d.outcome).join("->") || "none"}`,
    )
    return {
      name: "Journal publishing",
      entryFile: "ts/trials/ewfq/examples/journal/atelier.ts",
      passed: false,
      steps,
      highlights,
      failures,
    }
  }
  const pathA = setupA.app
  execStep(pathA, steps, failures, {
    label: `Path A: Editor accepts ${pathA.read(ManuscriptData, "ms-101")!.data.revision} directly from editor desk`,
    itemId: "ms-101",
    action: "accept",
    actor: "editor:lin",
    input: { letter: "Author response resolves all r1 concerns; accepted." },
    expectOk: true,
  })
  const msA = pathA.read(ManuscriptData, "ms-101")!
  highlights.push(
    `Path A (direct accept on ${msA.data.revision}): status=${msA.status}, reports=${msA.data.reports.length}, responseLetters=${msA.data.responseLetters.length}, decisions=${msA.data.decisions.map((d) => d.outcome).join("->")}`,
  )

  // Path B: from the exact same r2 state, editor consults another referee.
  const setupB = runToEditorOnR2(false)
  if (!setupB.ready) {
    const ms = setupB.app.read(ManuscriptData, "ms-101")!
    failures.push(`Path B setup failed at "${setupB.failedStep}".`)
    highlights.push(
      `Path B stopped after failed setup ("${setupB.failedStep}"): status=${ms.status}, revision=${ms.data.revision}, reports=${ms.data.reports.length}, responseLetters=${ms.data.responseLetters.length}, decisions=${ms.data.decisions.map((d) => d.outcome).join("->") || "none"}`,
    )
    return {
      name: "Journal publishing",
      entryFile: "ts/trials/ewfq/examples/journal/atelier.ts",
      passed: false,
      steps,
      highlights,
      failures,
    }
  }
  const pathB = setupB.app
  execStep(pathB, steps, failures, {
    label: `Path B: Editor consults again on the same ${pathB.read(ManuscriptData, "ms-101")!.data.revision}`,
    itemId: "ms-101",
    action: "consult",
    actor: "editor:lin",
    input: { letter: "Seeking second opinion on r2 evaluation." },
    expectOk: true,
  })

  execStep(pathB, steps, failures, {
    label: "Path B: Editor accept refused before new r2 referee report",
    itemId: "ms-101",
    action: "accept",
    actor: "editor:lin",
    input: { letter: "Accepting too early" },
    expectOk: false,
  })

  execStep(pathB, steps, failures, {
    label: "Path B: Second referee submits favorable report on r2",
    itemId: "ms-101",
    action: "report",
    actor: "referee:chen",
    input: { recommendation: "favorable", summary: "Section 3 is solid." },
    expectOk: true,
  })

  execStep(pathB, steps, failures, {
    label: "Path B: Favorable referee cannot accept manuscript",
    itemId: "ms-101",
    action: "accept",
    actor: "referee:chen",
    input: { letter: "I recommend accept." },
    expectOk: false,
  })

  execStep(pathB, steps, failures, {
    label: `Path B: Editor accepts ${pathB.read(ManuscriptData, "ms-101")!.data.revision} after consultation`,
    itemId: "ms-101",
    action: "accept",
    actor: "editor:lin",
    input: { letter: "Accepted following favorable r2 consultation." },
    expectOk: true,
  })

  const msB = pathB.read(ManuscriptData, "ms-101")!
  highlights.push(
    `Path B (consult on same ${msB.data.revision}): status=${msB.status}, reports=${msB.data.reports.length}, responseLetters=${msB.data.responseLetters.length}, decisions=${msB.data.decisions.map((d) => d.outcome).join("->")}`,
  )

  if (msA.status !== "accepted" || msA.data.revision !== "r2" || msA.data.decisions.length !== 2) {
    failures.push("Path A did not preserve expected direct-accept evidence.")
  }
  if (
    msB.status !== "accepted" ||
    msB.data.revision !== "r2" ||
    msB.data.reports.length !== 2 ||
    msB.data.decisions.length !== 3
  ) {
    failures.push("Path B did not preserve expected consult-and-accept evidence.")
  }

  return {
    name: "Journal publishing",
    entryFile: "ts/trials/ewfq/examples/journal/atelier.ts",
    passed: failures.length === 0,
    steps,
    highlights,
    failures,
  }
}

// ---------------------------------------------------------------------------
// Case 3: Construction coordination
// ---------------------------------------------------------------------------

export function runConstructionCase(): CaseResult {
  const steps: StepRecord[] = []
  const highlights: string[] = []
  const failures: string[] = []

  const emptyRfi = {
    title: "Level 3 mechanical duct beam penetration",
    drawingRevision: "rev-A",
    replies: [],
    designation: null,
    officialAnswers: [],
  }

  // Zero required disciplines: MEP-only designation succeeds on the current drawing.
  const zeroApp = createProject({
    rfi: requestForInformation({ specialists: constructionSpecialists }),
  })
  zeroApp.create("rfi", "rfi-zero", emptyRfi)
  zeroApp.run("rfi-zero", "reply", "specialist:mep", {
    body: "Route duct 50mm lower.",
  })
  const zeroDesignate = zeroApp.run("rfi-zero", "designate", "manager:pat", {
    replyId: "reply-1",
    note: "Zero required disciplines allows MEP-only designation.",
  })
  if (!zeroDesignate.ok) {
    failures.push("Expected zero requiredReplies to allow designating reply-1 without a structural reply.")
  }

  // Several required disciplines: both structural and fire must reply on the current drawing.
  const multiApp = createProject({
    rfi: requestForInformation({
      specialists: {
        ...constructionSpecialists,
        "specialist:fire": "fire",
      },
      requiredReplies: ["structural", "fire"],
    }),
  })
  multiApp.create("rfi", "rfi-multi", emptyRfi)
  multiApp.run("rfi-multi", "reply", "specialist:mep", { body: "Sleeve through fire-rated beam." })
  const multiMissingBoth = multiApp.run("rfi-multi", "designate", "manager:pat", {
    replyId: "reply-1",
    note: "Missing structural and fire replies.",
  })
  multiApp.run("rfi-multi", "reply", "specialist:structural", { body: "12mm collar plate OK." })
  const multiMissingFire = multiApp.run("rfi-multi", "designate", "manager:pat", {
    replyId: "reply-2",
    note: "Still missing fire reply.",
  })
  multiApp.run("rfi-multi", "reply", "specialist:fire", { body: "Intumescent firestop collar required." })
  const multiReady = multiApp.run("rfi-multi", "designate", "manager:pat", {
    replyId: "reply-3",
    note: "Install 12mm collar with intumescent firestop.",
  })
  if (multiMissingBoth.ok || multiMissingFire.ok || !multiReady.ok) {
    failures.push("Expected multi-discipline RFI to wait for both structural and fire replies before designating.")
  }

  // Project policy from examples/construction/atelier.ts: requiredReplies: ["structural"].
  const app = createProject(constructionProject)
  app.create("rfi", "rfi-042", emptyRfi)

  // Specialist MEP replies without passing discipline -> derived as "mep" from specialists mapping.
  const r1 = execStep(app, steps, failures, {
    label: "MEP specialist replies on rev-A (discipline derived from roster; RFI stays open)",
    itemId: "rfi-042",
    action: "reply",
    actor: "specialist:mep",
    input: { body: "Need 200mm sleeve through beam B4." },
    expectOk: true,
  })
  if (r1.toStatus !== "open") failures.push(`Expected RFI to stay open after reply, got ${r1.toStatus}`)

  // Refusal: MEP specialist cannot claim another discipline.
  const spoofReply = execStep(app, steps, failures, {
    label: "MEP specialist claims structural discipline on rev-A",
    itemId: "rfi-042",
    action: "reply",
    actor: "specialist:mep",
    input: { discipline: "structural", body: "Attempting to sign off as structural." },
    expectOk: false,
  })

  // Required-discipline policy refuses MEP-only designation!
  const mepOnlyDesignateRevA = execStep(app, steps, failures, {
    label: "Manager designates reply-1 on rev-A before structural reply",
    itemId: "rfi-042",
    action: "designate",
    actor: "manager:pat",
    input: { replyId: "reply-1", note: "Trying to designate before structural check." },
    expectOk: false,
  })

  // Structural specialist replies -> RFI still stays open, discipline derived as "structural".
  const r2 = execStep(app, steps, failures, {
    label: "Structural specialist replies on rev-A (discipline derived from roster; RFI stays open)",
    itemId: "rfi-042",
    action: "reply",
    actor: "specialist:structural",
    input: { body: "Approved with 12mm collar plate." },
    expectOk: true,
  })
  if (r2.toStatus !== "open") failures.push(`Expected RFI to stay open after second reply, got ${r2.toStatus}`)

  // Refusals: specialist cannot designate; manager cannot close before designating.
  execStep(app, steps, failures, {
    label: "Specialist cannot designate official reply",
    itemId: "rfi-042",
    action: "designate",
    actor: "specialist:structural",
    input: { replyId: "reply-2", note: "Not a manager" },
    expectOk: false,
  })

  execStep(app, steps, failures, {
    label: "Manager cannot close before designating official reply",
    itemId: "rfi-042",
    action: "close",
    actor: "manager:pat",
    expectOk: false,
  })

  // Manager designates reply-2 and closes rev-A.
  execStep(app, steps, failures, {
    label: "Manager designates reply-2 on rev-A",
    itemId: "rfi-042",
    action: "designate",
    actor: "manager:pat",
    input: { replyId: "reply-2", note: "Install 200mm sleeve with 12mm collar plate." },
    expectOk: true,
  })

  execStep(app, steps, failures, {
    label: "Manager closes RFI for rev-A",
    itemId: "rfi-042",
    action: "close",
    actor: "manager:pat",
    expectOk: true,
  })

  // Revised drawing rev-B reopens RFI while keeping rev-A official answer intact.
  execStep(app, steps, failures, {
    label: "Manager reopens RFI for revised drawing rev-B",
    itemId: "rfi-042",
    action: "reopen",
    actor: "manager:pat",
    input: { drawingRevision: "rev-B", reason: "Beam B4 shifted 150mm east in rev-B." },
    expectOk: true,
  })

  // Cannot immediately close rev-B with cleared/historical rev-A designation.
  execStep(app, steps, failures, {
    label: "Close refused immediately after reopen for rev-B",
    itemId: "rfi-042",
    action: "close",
    actor: "manager:pat",
    expectOk: false,
  })

  // On rev-B: MEP replies, designate still refused until structural replies, then close.
  execStep(app, steps, failures, {
    label: "MEP specialist replies on rev-B",
    itemId: "rfi-042",
    action: "reply",
    actor: "specialist:mep",
    input: { body: "Updated sleeve center to match shifted beam." },
    expectOk: true,
  })

  const mepOnlyDesignateRevB = execStep(app, steps, failures, {
    label: "Manager designates reply-3 on rev-B before structural reply",
    itemId: "rfi-042",
    action: "designate",
    actor: "manager:pat",
    input: { replyId: "reply-3", note: "Missing structural check on rev-B" },
    expectOk: false,
  })

  execStep(app, steps, failures, {
    label: "Structural specialist replies on rev-B",
    itemId: "rfi-042",
    action: "reply",
    actor: "specialist:structural",
    input: { body: "Shifted sleeve approved with 15mm collar plate." },
    expectOk: true,
  })

  execStep(app, steps, failures, {
    label: "Manager designates reply-4 on rev-B",
    itemId: "rfi-042",
    action: "designate",
    actor: "manager:pat",
    input: { replyId: "reply-4", note: "Use 15mm collar plate per rev-B structural reply." },
    expectOk: true,
  })

  execStep(app, steps, failures, {
    label: "Manager closes RFI for rev-B",
    itemId: "rfi-042",
    action: "close",
    actor: "manager:pat",
    expectOk: true,
  })

  const finalRfi = app.read(RfiData, "rfi-042")!
  const derivedDisciplines = finalRfi.data.replies.map((r) => `${r.id}=${r.discipline}`).join(", ")
  if (
    finalRfi.data.replies[0]?.discipline !== "mep" ||
    finalRfi.data.replies[1]?.discipline !== "structural"
  ) {
    failures.push(`Expected derived reply disciplines mep/structural, got ${derivedDisciplines}`)
  }
  const multiEnforced = !multiMissingBoth.ok && !multiMissingFire.ok && multiReady.ok
  highlights.push(
    `atelier.ts MEP-only designate: rev-A=${mepOnlyDesignateRevA.ok ? "allowed" : "refused"}, rev-B=${mepOnlyDesignateRevB.ok ? "allowed" : "refused"} (variants: 0 required allowed=${zeroDesignate.ok}, 2 required ["structural", "fire"] enforced=${multiEnforced}).`,
  )
  highlights.push(
    `Reply disciplines derived from actor mapping (${derivedDisciplines}); spoofed discipline claim ${spoofReply.ok ? "allowed" : "refused"}.`,
  )
  highlights.push(
    `Historical official answers preserved: ${finalRfi.data.officialAnswers.map((a) => `${a.drawingRevision}:${a.replyId}`).join(", ")} (total replies=${finalRfi.data.replies.length})`,
  )
  if (finalRfi.data.officialAnswers.length !== 2) {
    failures.push(`Expected 2 preserved official answers, got ${finalRfi.data.officialAnswers.length}`)
  }

  return {
    name: "Construction coordination",
    entryFile: "ts/trials/ewfq/examples/construction/atelier.ts",
    passed: failures.length === 0,
    steps,
    highlights,
    failures,
  }
}

// ---------------------------------------------------------------------------
// Case 4: Localization
// ---------------------------------------------------------------------------

export function runLocalizationCase(): CaseResult {
  const steps: StepRecord[] = []
  const highlights: string[] = []
  const failures: string[] = []

  const app = createProject(localizationProject)

  app.create("source", "checkout-count", {
    key: "checkout.items_count",
    text: "{count} items in cart",
    revision: 1,
  })

  app.create("translation", "tr-fr", {
    sourceId: "checkout-count",
    locale: "fr-FR",
    text: "{count} articles dans le panier",
    approvals: [],
  })

  app.create("translation", "tr-ja", {
    sourceId: "checkout-count",
    locale: "ja-JP",
    text: "カートに {count} 件の商品",
    approvals: [],
  })

  // Refusal: wrong-locale reviewer cannot approve ja-JP.
  execStep(app, steps, failures, {
    label: "French reviewer refused on Japanese translation",
    itemId: "tr-ja",
    action: "approve",
    actor: "reviewer:fr-FR",
    input: { note: "wrong locale" },
    expectOk: false,
  })

  // Approve both locales.
  execStep(app, steps, failures, {
    label: "Approve fr-FR translation",
    itemId: "tr-fr",
    action: "approve",
    actor: "reviewer:fr-FR",
    input: { note: "Initial French approval." },
    expectOk: true,
  })

  execStep(app, steps, failures, {
    label: "Approve ja-JP translation",
    itemId: "tr-ja",
    action: "approve",
    actor: "reviewer:ja-JP",
    input: { note: "Initial Japanese approval." },
    expectOk: true,
  })

  // Local text edit on fr-FR: only tr-fr is written; ja-JP stays fresh!
  execStep(app, steps, failures, {
    label: "Local text edit on fr-FR (only tr-fr written)",
    itemId: "tr-fr",
    action: "edit",
    actor: "translator:claire",
    input: { text: "{count} articles dans votre panier" },
    expectOk: true,
  })

  const frAfterLocal = translationFreshness(app.read(TranslationData, "tr-fr")!, app.view())
  const jaAfterLocal = translationFreshness(app.read(TranslationData, "tr-ja")!, app.view())
  highlights.push(`After local fr-FR edit: fr-FR=${frAfterLocal.state}, ja-JP=${jaAfterLocal.state}`)
  if (frAfterLocal.state !== "stale" || !frAfterLocal.localTextChanged) {
    failures.push(`Expected fr-FR stale by local text edit, got ${JSON.stringify(frAfterLocal)}`)
  }
  if (jaAfterLocal.state !== "fresh") {
    failures.push(`Expected ja-JP to remain fresh after fr-FR local edit, got ${jaAfterLocal.state}`)
  }

  // Re-approve fr-FR so both locales are fresh before shared source edit.
  execStep(app, steps, failures, {
    label: "Re-approve updated fr-FR translation",
    itemId: "tr-fr",
    action: "approve",
    actor: "reviewer:fr-FR",
    input: { note: "Approved polite phrasing." },
    expectOk: true,
  })

  // Shared source edit: ONLY `checkout-count` is written (zero cascading writes!).
  const frBeforeSource = app.get("tr-fr")
  const jaBeforeSource = app.get("tr-ja")
  execStep(app, steps, failures, {
    label: "Shared source edit (zero cascading writes to locales)",
    itemId: "checkout-count",
    action: "edit",
    actor: "writer:alex",
    input: { text: "{count} items ready for checkout" },
    expectOk: true,
  })

  const frAfterSourceItem = app.read(TranslationData, "tr-fr")!
  const jaAfterSourceItem = app.read(TranslationData, "tr-ja")!
  if (!sameJson(frBeforeSource, frAfterSourceItem) || !sameJson(jaBeforeSource, jaAfterSourceItem)) {
    failures.push("Shared source edit unexpectedly rewrote translation item(s).")
  }

  const frAfterSource = translationFreshness(frAfterSourceItem, app.view())
  const jaAfterSource = translationFreshness(jaAfterSourceItem, app.view())
  const srcNow = app.read(SourceData, "checkout-count")!
  highlights.push(
    `After shared source edit (rev ${srcNow.data.revision}): fr-FR=${frAfterSource.state}, ja-JP=${jaAfterSource.state} (prior fr-FR approvals kept=${frAfterSourceItem.data.approvals.length}, cascading writes=0)`,
  )
  if (frAfterSource.state !== "stale" || !frAfterSource.sourceChanged) {
    failures.push(`Expected fr-FR stale from source change, got ${JSON.stringify(frAfterSource)}`)
  }
  if (jaAfterSource.state !== "stale" || !jaAfterSource.sourceChanged) {
    failures.push(`Expected ja-JP stale from source change, got ${JSON.stringify(jaAfterSource)}`)
  }

  return {
    name: "Localization",
    entryFile: "ts/trials/ewfq/examples/localization/atelier.ts",
    passed: failures.length === 0,
    steps,
    highlights,
    failures,
  }
}

// ---------------------------------------------------------------------------
// Case 5: Film production
// ---------------------------------------------------------------------------

export function runFilmCase(): CaseResult {
  const steps: StepRecord[] = []
  const highlights: string[] = []
  const failures: string[] = []

  const app = createProject(filmProject)
  app.create("shot", "shot-042", {
    shotCode: "SH042",
    takes: [],
    selection: null,
  })

  for (const take of [
    { takeNumber: 1, mediaUri: "studio://shots/SH042/take-001.exr", mediaDigest: "sha-t1", qcStatus: "passed", notes: "Blocking pass" },
    { takeNumber: 2, mediaUri: "studio://shots/SH042/take-002.exr", mediaDigest: "sha-t2", qcStatus: "passed", notes: "Camera drift" },
    { takeNumber: 3, mediaUri: "studio://shots/SH042/take-003.exr", mediaDigest: "sha-t3", qcStatus: "pending", notes: "Best actor eyeline" },
    { takeNumber: 4, mediaUri: "studio://shots/SH042/take-004.exr", mediaDigest: "sha-t4", qcStatus: "passed", notes: "Brighter key light, stiffer timing" },
  ] as const) {
    execStep(app, steps, failures, {
      label: `Artist submits take ${take.takeNumber}`,
      itemId: "shot-042",
      action: "submitTake",
      actor: "artist:maya",
      input: take,
      expectOk: true,
    })
  }

  // Refusal: duplicate take 3.
  execStep(app, steps, failures, {
    label: "Duplicate take 3 refused",
    itemId: "shot-042",
    action: "submitTake",
    actor: "artist:maya",
    input: {
      takeNumber: 3,
      mediaUri: "studio://shots/SH042/take-003-overwrite.exr",
      mediaDigest: "sha-dup",
      qcStatus: "passed",
      notes: "Should be rejected",
    },
    expectOk: false,
  })

  // Refusal: schema rejects non-positive take number (zero manual input decoding!).
  execStep(app, steps, failures, {
    label: "Non-positive take 0 refused by schema",
    itemId: "shot-042",
    action: "submitTake",
    actor: "artist:maya",
    input: {
      takeNumber: 0,
      mediaUri: "studio://shots/SH042/take-000.exr",
      mediaDigest: "sha-0",
      qcStatus: "passed",
      notes: "Invalid take number",
    },
    expectOk: false,
  })

  // Refusal: artist cannot select take.
  execStep(app, steps, failures, {
    label: "Artist cannot select take",
    itemId: "shot-042",
    action: "select",
    actor: "artist:maya",
    input: { takeNumber: 3, rationale: "Artist preference" },
    expectOk: false,
  })

  // Refusal: nonexistent take 99.
  execStep(app, steps, failures, {
    label: "Nonexistent take 99 refused",
    itemId: "shot-042",
    action: "select",
    actor: "supervisor:kiran",
    input: { takeNumber: 99, rationale: "Does not exist" },
    expectOk: false,
  })

  // Supervisor selects earlier take 3 while take 4 exists!
  execStep(app, steps, failures, {
    label: "Supervisor selects take 3 while take 4 exists",
    itemId: "shot-042",
    action: "select",
    actor: "supervisor:kiran",
    input: {
      takeNumber: 3,
      rationale: "Take 3 has the natural eyeline; lighting match in comp beats take 4's timing.",
    },
    expectOk: true,
  })

  const shotNow = app.read(ShotData, "shot-042")!
  const sel = shotNow.data.selection
  highlights.push(
    sel
      ? `Selected take=${sel.takeNumber} (takes recorded=${shotNow.data.takes.length}, uri=${sel.mediaUri}, rationale="${sel.rationale}")`
      : `No take selected (takes recorded=${shotNow.data.takes.length}, status=${shotNow.status})`,
  )
  if (!sel || sel.takeNumber !== 3 || sel.mediaDigest !== "sha-t3" || shotNow.data.takes.length !== 4) {
    failures.push("Film selection did not retain exact take 3 metadata while preserving all 4 takes.")
  }

  return {
    name: "Film production",
    entryFile: "ts/trials/ewfq/examples/film/atelier.ts",
    passed: failures.length === 0,
    steps,
    highlights,
    failures,
  }
}

// ---------------------------------------------------------------------------
// Case 6: Parent/Children, Dependency Cycles vs Reopen Loops,
//         Requirement Recheck, and Frozen Read-Reference Protection
// ---------------------------------------------------------------------------

export function runCoordinationAndSafetyCase(): CaseResult {
  const steps: StepRecord[] = []
  const highlights: string[] = []
  const failures: string[] = []

  // 6A. Parent waiting on unfinished children, closed in order.
  const app = createProject({ code: engineering })
  const baseCode = {
    parentId: null,
    blockedBy: [] as string[],
    implementer: null,
    reviewer: null,
    reviewNote: null,
    checks: [] as { name: string; passed: boolean }[],
    outcome: null,
  }

  app.create("code", "release-parent", { ...baseCode, title: "Release v1.0 umbrella" })
  app.create("code", "child-a", { ...baseCode, title: "Migrate schema", parentId: "release-parent" })
  app.create("code", "child-b", {
    ...baseCode,
    title: "Switch CLI writer",
    parentId: "release-parent",
    blockedBy: ["child-a"],
  })

  // Move parent to approved; completing it must fail while children are unfinished.
  execStep(app, steps, failures, { label: "Start release-parent", itemId: "release-parent", action: "start", actor: "agent:lead", expectOk: true })
  execStep(app, steps, failures, { label: "Submit release-parent", itemId: "release-parent", action: "submit", actor: "agent:lead", input: { checks: [{ name: "ci", passed: true }] }, expectOk: true })
  execStep(app, steps, failures, { label: "Approve release-parent", itemId: "release-parent", action: "approve", actor: "reviewer:ada", input: { note: "Release checklist ready." }, expectOk: true })

  execStep(app, steps, failures, {
    label: "Parent complete refused while child-a and child-b are unfinished",
    itemId: "release-parent",
    action: "complete",
    actor: "agent:lead",
    input: { outcome: "released" },
    expectOk: false,
  })

  execStep(app, steps, failures, {
    label: "child-b start refused while blocker child-a is unfinished",
    itemId: "child-b",
    action: "start",
    actor: "agent:dev",
    expectOk: false,
  })

  // Complete child-a, then child-b, then test recheck-on-execution before closing release-parent!
  for (const childId of ["child-a", "child-b"]) {
    execStep(app, steps, failures, { label: `Start ${childId}`, itemId: childId, action: "start", actor: "agent:dev", expectOk: true })
    execStep(app, steps, failures, { label: `Submit ${childId}`, itemId: childId, action: "submit", actor: "agent:dev", input: { checks: [{ name: "ci", passed: true }] }, expectOk: true })
    execStep(app, steps, failures, { label: `Approve ${childId}`, itemId: childId, action: "approve", actor: "reviewer:ada", input: { note: "Looks good." }, expectOk: true })
    execStep(app, steps, failures, { label: `Complete ${childId}`, itemId: childId, action: "complete", actor: "agent:dev", input: { outcome: `${childId}-done` }, expectOk: true })
  }

  // Recheck-on-execution demonstration:
  // 1) Discovery says release-parent `complete` is now allowed (only needs input)!
  const beforeLateChild = app.available("release-parent", "agent:lead").find((a) => a.action === "complete")
  if (!beforeLateChild?.allowed) {
    failures.push("Expected release-parent complete to be allowed once child-a and child-b completed.")
  }
  // 2) Before executing `complete`, a new unfinished child arrives!
  app.create("code", "child-late", { ...baseCode, title: "Late hotfix", parentId: "release-parent" })
  // 3) Executing `complete` MUST recheck requirements live and refuse!
  execStep(app, steps, failures, {
    label: "Recheck on execution refuses release-parent complete after child-late arrives",
    itemId: "release-parent",
    action: "complete",
    actor: "agent:lead",
    input: { outcome: "released" },
    expectOk: false,
  })
  // Complete child-late, then close release-parent cleanly.
  execStep(app, steps, failures, { label: "Start child-late", itemId: "child-late", action: "start", actor: "agent:dev", expectOk: true })
  execStep(app, steps, failures, { label: "Submit child-late", itemId: "child-late", action: "submit", actor: "agent:dev", input: { checks: [{ name: "ci", passed: true }] }, expectOk: true })
  execStep(app, steps, failures, { label: "Approve child-late", itemId: "child-late", action: "approve", actor: "reviewer:ada", input: { note: "Hotfix verified." }, expectOk: true })
  execStep(app, steps, failures, { label: "Complete child-late", itemId: "child-late", action: "complete", actor: "agent:dev", input: { outcome: "hotfix-done" }, expectOk: true })
  execStep(app, steps, failures, { label: "Complete release-parent after all children finish", itemId: "release-parent", action: "complete", actor: "agent:lead", input: { outcome: "released-v1" }, expectOk: true })

  highlights.push("Parent/children closed in order: child-a -> child-b -> child-late -> release-parent (recheck caught late child on execution).")

  // 6B. Missing explicit dependency holds up both start and completion in discovery and execution.
  const missingApp = createProject({ code: engineering })
  missingApp.create("code", "blocked-start", {
    ...baseCode,
    title: "Open item with missing blocker",
    blockedBy: ["ghost-dep"],
  })
  missingApp.create(
    "code",
    "blocked-complete",
    {
      ...baseCode,
      title: "Approved item with passing checks and missing blocker",
      blockedBy: ["ghost-dep"],
      implementer: "agent:dev",
      reviewer: "reviewer:ada",
      reviewNote: "Approved",
      checks: [{ name: "ci", passed: true }],
    },
    "approved",
  )

  const startAvailMissing = missingApp.available("blocked-start", "agent:dev").find((t) => t.action === "start")
  const completeAvailMissing = missingApp
    .available("blocked-complete", "agent:dev")
    .find((t) => t.action === "complete")
  if (
    startAvailMissing?.allowed !== false ||
    startAvailMissing.failedConditions[0]?.kind !== "requires" ||
    !startAvailMissing.failedConditions[0]?.evidence.workGets?.some((g) => g.id === "ghost-dep" && !g.found) ||
    !startAvailMissing.dependencies?.missing.includes("ghost-dep")
  ) {
    failures.push("Expected discovery to block start on blocked-start with failed requires rule and missing ghost-dep evidence.")
  }
  if (
    completeAvailMissing?.allowed !== false ||
    completeAvailMissing.failedConditions[0]?.kind !== "requires" ||
    !completeAvailMissing.failedConditions[0]?.evidence.workGets?.some((g) => g.id === "ghost-dep" && !g.found) ||
    !completeAvailMissing.dependencies?.missing.includes("ghost-dep")
  ) {
    failures.push("Expected discovery to block complete on blocked-complete with failed requires rule and missing ghost-dep evidence.")
  }

  const missingStartOutcome = execStep(missingApp, steps, failures, {
    label: "Start refused for missing explicit dependency ghost-dep",
    itemId: "blocked-start",
    action: "start",
    actor: "agent:dev",
    expectOk: false,
  })
  const missingCompleteOutcome = execStep(missingApp, steps, failures, {
    label: "Complete refused for approved item with passing checks and missing dependency ghost-dep",
    itemId: "blocked-complete",
    action: "complete",
    actor: "agent:dev",
    input: { outcome: "should-not-complete" },
    expectOk: false,
  })
  if (
    missingStartOutcome.failedConditions[0]?.kind !== "requires" ||
    !missingStartOutcome.failedConditions[0]?.evidence.workGets?.some((g) => g.id === "ghost-dep" && !g.found)
  ) {
    failures.push("Expected blocked-start start refusal to report failed requires and missing ghost-dep evidence.")
  }
  if (
    missingCompleteOutcome.failedConditions[0]?.kind !== "requires" ||
    !missingCompleteOutcome.failedConditions[0]?.evidence.workGets?.some((g) => g.id === "ghost-dep" && !g.found)
  ) {
    failures.push("Expected blocked-complete complete refusal to report failed requires and missing ghost-dep evidence.")
  }

  const missingDepQueryStart = unfinishedDependencies({
    item: missingApp.read(engineering, "blocked-start")!,
    work: missingApp.view(),
  })
  const missingDepQueryComplete = unfinishedDependencies({
    item: missingApp.read(engineering, "blocked-complete")!,
    work: missingApp.view(),
  })
  const missingCycleReport = missingApp.findDependencyCycles()
  if (
    !sameJson(missingDepQueryStart, ["ghost-dep"]) ||
    !sameJson(missingDepQueryComplete, ["ghost-dep"]) ||
    !sameJson(missingCycleReport.edges["blocked-start"], ["ghost-dep"]) ||
    !sameJson(missingCycleReport.edges["blocked-complete"], ["ghost-dep"]) ||
    !sameJson(missingCycleReport.missingDependencies["blocked-start"], ["ghost-dep"]) ||
    !sameJson(missingCycleReport.missingDependencies["blocked-complete"], ["ghost-dep"]) ||
    missingCycleReport.cycles.length !== 0
  ) {
    failures.push(
      `Missing dependency queries and cycle report were inconsistent: ${JSON.stringify(missingCycleReport)}`,
    )
  }

  // Resolve the missing dependency: create ghost-dep (still unfinished), then complete it.
  missingApp.create("code", "ghost-dep", { ...baseCode, title: "Previously missing prerequisite" })
  const stillHeldReport = missingApp.findDependencyCycles()
  if (Object.keys(stillHeldReport.missingDependencies).length !== 0) {
    failures.push("Expected missingDependencies to clear once ghost-dep exists in the store.")
  }
  execStep(missingApp, steps, failures, {
    label: "Complete still refused while newly created ghost-dep is open",
    itemId: "blocked-complete",
    action: "complete",
    actor: "agent:dev",
    input: { outcome: "still-waiting" },
    expectOk: false,
  })

  execStep(missingApp, steps, failures, { label: "Start ghost-dep", itemId: "ghost-dep", action: "start", actor: "agent:dev", expectOk: true })
  execStep(missingApp, steps, failures, { label: "Submit ghost-dep", itemId: "ghost-dep", action: "submit", actor: "agent:dev", input: { checks: [{ name: "ci", passed: true }] }, expectOk: true })
  execStep(missingApp, steps, failures, { label: "Approve ghost-dep", itemId: "ghost-dep", action: "approve", actor: "reviewer:ada", input: { note: "Verified prerequisite." }, expectOk: true })
  execStep(missingApp, steps, failures, { label: "Complete ghost-dep", itemId: "ghost-dep", action: "complete", actor: "agent:dev", input: { outcome: "ghost-dep-done" }, expectOk: true })

  const startAvailResolved = missingApp.available("blocked-start", "agent:dev").find((t) => t.action === "start")
  const completeAvailResolved = missingApp
    .available("blocked-complete", "agent:dev")
    .find((t) => t.action === "complete")
  if (!startAvailResolved?.allowed || !completeAvailResolved?.allowed) {
    failures.push("Expected discovery to allow start and complete after ghost-dep finished.")
  }

  execStep(missingApp, steps, failures, {
    label: "Start blocked-start succeeds once ghost-dep is resolved",
    itemId: "blocked-start",
    action: "start",
    actor: "agent:dev",
    expectOk: true,
  })
  execStep(missingApp, steps, failures, {
    label: "Complete blocked-complete succeeds once ghost-dep is resolved",
    itemId: "blocked-complete",
    action: "complete",
    actor: "agent:dev",
    input: { outcome: "completed-after-ghost-dep" },
    expectOk: true,
  })

  const resolvedCycleReport = missingApp.findDependencyCycles()
  if (
    !sameJson(resolvedCycleReport.edges["blocked-start"], []) ||
    !sameJson(resolvedCycleReport.edges["blocked-complete"], []) ||
    Object.keys(resolvedCycleReport.missingDependencies).length !== 0
  ) {
    failures.push(`Expected resolved dependency edges to be empty: ${JSON.stringify(resolvedCycleReport)}`)
  }
  highlights.push(
    "Missing explicit dependency ghost-dep held up both start and complete in discovery, execution, and dependency/cycle reports until created and completed.",
  )

  // 6C. Mandatory dependency cycle vs ordinary reopen loop.
  const cycleApp = createProject({ code: engineering })
  cycleApp.create("code", "cyc-a", { ...baseCode, title: "Cycle A", blockedBy: ["cyc-b"] })
  cycleApp.create("code", "cyc-b", { ...baseCode, title: "Cycle B", blockedBy: ["cyc-c"] })
  cycleApp.create("code", "cyc-c", { ...baseCode, title: "Cycle C", blockedBy: ["cyc-a"] })
  cycleApp.create("code", "downstream-d", { ...baseCode, title: "Waiting on cycle", blockedBy: ["cyc-a"] })

  const cycleReport: DependencyCycleReport = cycleApp.findDependencyCycles()
  execStep(cycleApp, steps, failures, {
    label: "Cycle member cyc-a cannot start",
    itemId: "cyc-a",
    action: "start",
    actor: "agent:dev",
    expectOk: false,
  })
  execStep(cycleApp, steps, failures, {
    label: "Downstream item downstream-d blocked by cycle",
    itemId: "downstream-d",
    action: "start",
    actor: "agent:dev",
    expectOk: false,
  })

  const rfiLoops: StatusLoopReport = analyzeStatusLoops(constructionProject.rfi)
  const journalLoops: StatusLoopReport = analyzeStatusLoops(journalProject.manuscript)
  const rfiLiveApp = createProject(constructionProject)
  rfiLiveApp.create("rfi", "rfi-loop-check", {
    title: "Loop check",
    drawingRevision: "rev-A",
    replies: [],
    designation: null,
    officialAnswers: [],
  })
  const rfiDepCycles = rfiLiveApp.findDependencyCycles()

  highlights.push(
    `Mandatory dependency cycle detected: [${cycleReport.cycles.map((c) => c.join(" <-> ")).join("; ")}] blocking items [${Object.keys(cycleReport.blockedByCycle).join(", ")}].`,
  )
  highlights.push(
    `Ordinary reopen/revision status loops (0 dependency deadlocks): Construction=[${rfiLoops.reopenLoops.map((l) => l.join(" -> ")).join(", ")}], Journal=[${journalLoops.reopenLoops.map((l) => l.join(" -> ")).join(", ")}].`,
  )

  if (cycleReport.cycles.length !== 1 || cycleReport.cycles[0]?.join(",") !== "cyc-a,cyc-b,cyc-c") {
    failures.push(`Expected cycle [cyc-a,cyc-b,cyc-c], got ${JSON.stringify(cycleReport.cycles)}`)
  }
  if (!cycleReport.blockedByCycle["downstream-d"]) {
    failures.push("Expected downstream-d to be reported as blocked by the dependency cycle.")
  }
  if (rfiDepCycles.cycles.length !== 0 || rfiLoops.reopenLoops.length === 0 || journalLoops.reopenLoops.length === 0) {
    failures.push("Failed to distinguish ordinary reopen/revision loops from dependency cycles.")
  }

  // 6D. Write attempt through a read reference MUST be blocked and leave other items untouched.
  const rogueProject = {
    code: extendWorkflow(engineering, {
      actions: {
        tamperOther: {
          description: "Test-only action attempting to mutate another item via work.read.",
        },
      },
      add: ({ states, roles, actions, transitions }) =>
        transitions([
          {
            from: states.open,
            on: actions.tamperOther,
            to: states.open,
            by: roles.agent,
            apply: ({ item, work }) => {
              const other = work.read(CodeData, "victim")
              if (other) {
                // Deliberate illegal write through a read reference!
                ;(other.data as { title: string }).title = "TAMPERED"
              }
              return item.data
            },
          },
        ]),
    }),
  }
  const guardApp = createProject(rogueProject)
  guardApp.create("code", "victim", { ...baseCode, title: "Untouchable peer item" })
  guardApp.create("code", "attacker", { ...baseCode, title: "Calls tamperOther" })

  const tamperOutcome = execStep(guardApp, steps, failures, {
    label: "Write attempt through read reference blocked",
    itemId: "attacker",
    action: "tamperOther",
    actor: "agent:dev",
    expectOk: false,
  })
  const victimNow = guardApp.read(CodeData, "victim")!
  highlights.push(
    `Write-through-read-ref test: blocked=${!tamperOutcome.ok}, victim.title="${victimNow.data.title}" (${tamperOutcome.failedConditions[0]?.kind ?? "none"}: ${tamperOutcome.failedConditions[0]?.error ?? "none"})`,
  )
  if (victimNow.data.title !== "Untouchable peer item") {
    failures.push(`Victim item was mutated through read reference: ${victimNow.data.title}`)
  }

  return {
    name: "Coordination, Cycles, Recheck & Read Isolation",
    entryFile: "ts/trials/ewfq/workflow.ts + ts/trials/ewfq/engineering.ts",
    passed: failures.length === 0,
    steps,
    highlights,
    failures,
  }
}

// ---------------------------------------------------------------------------
// Case 7: Ordered Batch of Individual Transitions & Partial Success
// ---------------------------------------------------------------------------

export function runOrderedBatchCase(): CaseResult {
  const steps: StepRecord[] = []
  const highlights: string[] = []
  const failures: string[] = []

  const app = createProject({ code: engineering })
  const approvedCode = {
    parentId: null as string | null,
    blockedBy: [] as string[],
    implementer: "agent:dev",
    reviewer: "reviewer:ada",
    reviewNote: "Approved",
    checks: [{ name: "ci", passed: true }],
    outcome: null as string | null,
  }

  // Unrelated item that must stay untouched across every batch.
  app.create("code", "unrelated-99", {
    title: "Unrelated docs cleanup",
    parentId: null,
    blockedBy: [],
    implementer: null,
    reviewer: null,
    reviewNote: null,
    checks: [],
    outcome: null,
  })
  const unrelatedBefore = app.get("unrelated-99")

  // 7A. A bug and its related issue finishing together in one ordered batch.
  app.create("code", "bug-41", { ...approvedCode, title: "Fix parser crash on empty input" }, "approved")
  app.create(
    "code",
    "issue-41",
    { ...approvedCode, title: "Close customer report for parser crash", blockedBy: ["bug-41"] },
    "approved",
  )

  const issue41BeforeBatch = app.available("issue-41", "agent:dev").find((t) => t.action === "complete")
  if (issue41BeforeBatch?.allowed !== false) {
    failures.push("Expected issue-41 complete to be blocked by bug-41 before the batch.")
  }

  const pairOutcomes = execBatch(app, steps, failures, "agent:dev", [
    {
      label: "Batch 1 [1/2]: complete bug-41",
      itemId: "bug-41",
      action: "complete",
      input: { outcome: "parser-null-guard-landed" },
      expectOk: true,
    },
    {
      label: "Batch 1 [2/2]: complete related issue-41 after live recheck sees bug-41 done",
      itemId: "issue-41",
      action: "complete",
      input: { outcome: "customer-report-closed-with-bug-41" },
      expectOk: true,
    },
  ])
  const bug41AfterPair = app.get("bug-41")
  const issue41AfterPair = app.get("issue-41")
  highlights.push(
    `Bug + related issue batch: ${pairOutcomes.map((o) => `${o.itemId}=${o.ok ? o.toStatus : "refused"}`).join(", ")}`,
  )

  // 7B. Children followed by their epic in one batch, with a blocked child between two successful siblings.
  app.create("code", "epic-10", { ...approvedCode, title: "Checkout v2 epic" }, "approved")
  app.create("code", "blocker-10b", { ...approvedCode, title: "Payments webhook secret rotation" }, "approved")
  app.create("code", "task-10a", { ...approvedCode, title: "Cart totals", parentId: "epic-10" }, "approved")
  app.create(
    "code",
    "task-10b",
    {
      ...approvedCode,
      title: "Webhook retry handler",
      parentId: "epic-10",
      blockedBy: ["blocker-10b"],
    },
    "approved",
  )
  app.create("code", "task-10c", { ...approvedCode, title: "Receipt email template", parentId: "epic-10" }, "approved")

  const epicBatchOutcomes = execBatch(app, steps, failures, "agent:dev", [
    {
      label: "Batch 2 [1/4]: complete first sibling task-10a",
      itemId: "task-10a",
      action: "complete",
      input: { outcome: "cart-totals-done" },
      expectOk: true,
    },
    {
      label: "Batch 2 [2/4]: blocked middle sibling task-10b refused (continues batch)",
      itemId: "task-10b",
      action: "complete",
      input: { outcome: "webhook-retry-done" },
      expectOk: false,
    },
    {
      label: "Batch 2 [3/4]: complete third sibling task-10c after refusal",
      itemId: "task-10c",
      action: "complete",
      input: { outcome: "receipt-template-done" },
      expectOk: true,
    },
    {
      label: "Batch 2 [4/4]: epic-10 refused naming only remaining blocked child task-10b",
      itemId: "epic-10",
      action: "complete",
      input: { outcome: "checkout-v2-shipped" },
      expectOk: false,
    },
  ])

  const task10bOutcome = epicBatchOutcomes[1]
  const epicOutcome = epicBatchOutcomes[3]
  if (
    task10bOutcome?.failedConditions[0]?.kind !== "requires" ||
    !task10bOutcome.dependencies?.unfinished.includes("blocker-10b")
  ) {
    failures.push(
      `Expected task-10b refusal to identify requires failure with unfinished blocker-10b, got ${JSON.stringify(task10bOutcome?.dependencies)}`,
    )
  }
  if (
    epicOutcome?.failedConditions[0]?.kind !== "requires" ||
    !sameJson(epicOutcome.dependencies?.unfinished, ["task-10b"])
  ) {
    failures.push(
      `Expected epic-10 refusal to name only blocked child task-10b, got ${JSON.stringify(epicOutcome?.dependencies)}`,
    )
  }

  const task10aAfterBatch2 = app.get("task-10a")
  const task10cAfterBatch2 = app.get("task-10c")
  if (task10aAfterBatch2?.status !== "done" || task10cAfterBatch2?.status !== "done") {
    failures.push("Expected both successful siblings (task-10a and task-10c) to remain done with no rollback.")
  }

  highlights.push(
    `Partial-success epic batch: ${epicBatchOutcomes.map((o) => `${o.itemId}=${o.ok ? o.toStatus : "refused"}`).join(", ")} (epic unfinished dependencies: [${epicOutcome?.dependencies?.unfinished.join(", ") ?? ""}])`,
  )

  // 7C. Follow-up batch finishes ONLY the outstanding work; original successes and unrelated items stay unchanged.
  const logCountBeforeFollowUp = app.log.length
  const followUpOutcomes = execBatch(app, steps, failures, "agent:dev", [
    {
      label: "Batch 3 [1/3]: complete blocker-10b",
      itemId: "blocker-10b",
      action: "complete",
      input: { outcome: "webhook-secret-rotated" },
      expectOk: true,
    },
    {
      label: "Batch 3 [2/3]: complete previously blocked task-10b",
      itemId: "task-10b",
      action: "complete",
      input: { outcome: "webhook-retry-done" },
      expectOk: true,
    },
    {
      label: "Batch 3 [3/3]: complete epic-10 now that all children are done",
      itemId: "epic-10",
      action: "complete",
      input: { outcome: "checkout-v2-shipped" },
      expectOk: true,
    },
  ])

  const followUpLog = app.log.slice(logCountBeforeFollowUp)
  const touchedInFollowUp = new Set(followUpLog.map((e) => e.itemId))
  for (const id of ["task-10a", "task-10c", "bug-41", "issue-41", "unrelated-99"]) {
    if (touchedInFollowUp.has(id)) {
      failures.push(`Follow-up batch should not have touched "${id}".`)
    }
  }
  if (!sameJson(app.get("task-10a"), task10aAfterBatch2) || !sameJson(app.get("task-10c"), task10cAfterBatch2)) {
    failures.push("Original successful sibling records changed during follow-up batch.")
  }
  if (!sameJson(app.get("bug-41"), bug41AfterPair) || !sameJson(app.get("issue-41"), issue41AfterPair)) {
    failures.push("Original bug/issue records changed during later batches.")
  }
  if (!sameJson(app.get("unrelated-99"), unrelatedBefore)) {
    failures.push("Unrelated record unrelated-99 changed during ordered batches.")
  }

  highlights.push(
    `Follow-up batch finished only outstanding work: ${followUpOutcomes.map((o) => `${o.itemId}=${o.toStatus}`).join(", ")} (task-10a, task-10c, bug-41, issue-41, unrelated-99 unchanged)`,
  )

  // 7D. Batch reuses input schema and authority checks in order and continues after refusals.
  app.create(
    "code",
    "review-guard",
    {
      title: "Needs independent reviewer approval",
      parentId: null,
      blockedBy: [],
      implementer: "agent:other",
      reviewer: null,
      reviewNote: null,
      checks: [{ name: "ci", passed: true }],
      outcome: null,
    },
    "in_review",
  )
  app.create("code", "input-guard", { ...approvedCode, title: "Rejects blank outcome" }, "approved")
  app.create("code", "after-refusals", { ...approvedCode, title: "Finishes after earlier refusals" }, "approved")

  const guardOutcomes = execBatch(app, steps, failures, "agent:dev", [
    {
      label: "Batch 4 [1/3]: non-reviewer approve refused by authority check (continues batch)",
      itemId: "review-guard",
      action: "approve",
      input: { note: "unauthorized" },
      expectOk: false,
    },
    {
      label: "Batch 4 [2/3]: blank outcome refused by input schema (continues batch)",
      itemId: "input-guard",
      action: "complete",
      input: { outcome: "   " },
      expectOk: false,
    },
    {
      label: "Batch 4 [3/3]: valid item still completes after authority and input refusals",
      itemId: "after-refusals",
      action: "complete",
      input: { outcome: "completed-after-refusals" },
      expectOk: true,
    },
  ])
  if (
    guardOutcomes[0]?.failedConditions[0]?.kind !== "authority" ||
    guardOutcomes[0]?.failedConditions[0]?.role?.id !== "reviewer"
  ) {
    failures.push(
      `Expected authority refusal requiring reviewer role for review-guard, got ${JSON.stringify(guardOutcomes[0]?.failedConditions)}`,
    )
  }
  if (guardOutcomes[1]?.failedConditions[0]?.kind !== "input_schema") {
    failures.push(
      `Expected input_schema refusal for input-guard, got ${JSON.stringify(guardOutcomes[1]?.failedConditions)}`,
    )
  }
  if (!sameJson(app.get("unrelated-99"), unrelatedBefore)) {
    failures.push("Unrelated record unrelated-99 changed during guard batch.")
  }
  highlights.push(
    `Authority & input reuse batch: ${guardOutcomes.map((o) => `${o.itemId}=${o.ok ? o.toStatus : "refused"}`).join(", ")}`,
  )

  return {
    name: "Ordered Batch & Partial Success",
    entryFile: "ts/trials/ewfq/workflow.ts + ts/trials/ewfq/engineering.ts",
    passed: failures.length === 0,
    steps,
    highlights,
    failures,
  }
}

export const TRIAL_LIMITS: readonly string[] = [
  "In-memory runner only: no Git commits, branches, merges, worktrees, or on-disk YAML/Markdown serialization; offline readability without running TypeScript is not tested here.",
  "No live external integrations: no real GitHub/CI checks, no Kiln ADE 3D viewport/SQLite store, and no studio media servers.",
  "Unauthenticated local actor strings (e.g. 'editor:lin', 'design-owner:sumeet'): cannot prove human identity or stop a local agent from passing another actor string (same limit as atelier-kmb9).",
  "Single-process sequential execution: concurrent stale-write races across worktrees/HTTP clients and draft preservation are outside this in-memory API trial (exercised separately in atelier-ygil).",
  "Source provenance requires readable on-disk TypeScript files parsed by the TypeScript 7 async API; dynamically constructed functions (e.g. new Function, eval, or untracked runtime spreads without defineRule) explicitly report unsupported source provenance.",
  "No production CLI, Desk UI integration, v3 record migration, or measurement of production maintenance cost.",
]

export function runAll(): TrialReport {
  const typecheck = runExamplesTypecheck()
  const cases: readonly CaseResult[] = [
    runKilnCase(),
    runJournalCase(),
    runConstructionCase(),
    runLocalizationCase(),
    runFilmCase(),
    runCoordinationAndSafetyCase(),
    runOrderedBatchCase(),
  ]
  const passed = typecheck.ok && cases.every((c) => c.passed)
  return { typecheck, cases, passed, limits: TRIAL_LIMITS }
}

function formatReport(report: TrialReport): string {
  const lines: string[] = []
  lines.push("=== Atelier API Trial (atelier-ewfq): Typed Inspectable Transition Tables ===")
  lines.push(
    `Typecheck (${report.typecheck.command}): ${report.typecheck.ok ? "PASS" : "FAIL"}${report.typecheck.diagnostics ? `\n${report.typecheck.diagnostics}` : ""}`,
  )

  for (const c of report.cases) {
    lines.push("")
    lines.push(`--- ${c.name} (${c.entryFile}) [${c.passed ? "PASS" : "FAIL"}] ---`)
    for (const s of c.steps) {
      const statusMove =
        s.fromStatus === s.toStatus ? `${s.fromStatus ?? "none"}` : `${s.fromStatus} -> ${s.toStatus}`
      const tag = s.ok ? "OK " : "REFUSED"
      const match = s.ok === s.expectedOk ? "" : ` [UNEXPECTED: expected ${s.expectedOk ? "OK" : "REFUSED"}]`
      const failText = s.failedConditions.length > 0 ? ` | failed: ${formatFailureShort(s.failedConditions)}` : ""
      lines.push(`  [${tag}] (${s.actor}) ${s.itemId}.${s.action} [${statusMove}] — ${s.label}${failText}${match}`)
    }
    for (const h of c.highlights) {
      lines.push(`  * ${h}`)
    }
    for (const f of c.failures) {
      lines.push(`  ! FAILURE: ${f}`)
    }
  }

  lines.push("")
  lines.push("--- Trial Limits ---")
  for (const lim of report.limits) {
    lines.push(`  - ${lim}`)
  }

  lines.push("")
  lines.push(`Overall: ${report.passed ? "PASS" : "FAIL"} (${report.cases.filter((c) => c.passed).length}/${report.cases.length} cases passed)`)
  return lines.join("\n")
}

if (import.meta.main) {
  const report = runAll()
  const asJson = process.argv.includes("--json")
  console.log(asJson ? JSON.stringify(report, null, 2) : formatReport(report))
  if (!report.passed) {
    process.exitCode = 1
  }
}
