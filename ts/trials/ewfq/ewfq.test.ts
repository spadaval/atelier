// Automated tests for the atelier-ewfq API trial.
import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { appendRequires, appendValidate, extendWorkflow } from "./compose.ts"
import {
  allChecksPassed,
  CodeData,
  type CodeStatus,
  engineering,
  noUnfinishedDependencies,
  unfinishedDependencies,
} from "./engineering.ts"
import constructionProject, {
  requestForInformation,
  specialists,
} from "./examples/construction/atelier.ts"
import filmProject, { shot } from "./examples/film/atelier.ts"
import journalProject, { atLeastReports } from "./examples/journal/atelier.ts"
import kilnProject from "./examples/kiln/atelier.ts"
import localizationProject, {
  source,
  translation,
  TranslationData,
  translationFreshness,
} from "./examples/localization/atelier.ts"
import { runAll, runExamplesTypecheck, runJournalCase } from "./run.ts"
import {
  analyzeStatusLoops,
  type ApplyContext,
  createProject,
  type ReadContext,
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
  test("typechecks all five editable atelier.ts examples and passes all cases", () => {
    const report = runAll()
    expect(report.typecheck.ok).toBe(true)
    expect(report.passed).toBe(true)
    expect(report.cases.length).toBe(7)
    for (const c of report.cases) {
      expect(c.passed).toBe(true)
      expect(c.failures).toEqual([])
      for (const s of c.steps) {
        expect(s.otherItemsUnchanged).toBe(true)
      }
    }
  })

  test("negative typecheck: tsc rejects invalid statuses, unknown required disciplines, wrong rules, mismatched inputs, and transition collisions", () => {
    const workflowPath = join(import.meta.dir, "workflow.ts")
    const composePath = join(import.meta.dir, "compose.ts")
    const engineeringPath = join(import.meta.dir, "engineering.ts")
    const filmPath = join(import.meta.dir, "examples/film/atelier.ts")
    const constructionPath = join(import.meta.dir, "examples/construction/atelier.ts")

    const badStatus = runTempTypecheck(`
import { defineWorkflow, type Project } from ${JSON.stringify(workflowPath)}
import { ShotData } from ${JSON.stringify(filmPath)}

export default {
  shot: defineWorkflow({
    schema: ShotData,
    statuses: ["review", "selected"],
    initial: "nonexistent_status",
    transitions: {},
  }),
} satisfies Project
`)
    expect(badStatus.exitCode).not.toBe(0)
    expect(badStatus.output).toContain("nonexistent_status")

    const badFromStatus = runTempTypecheck(`
import { defineWorkflow } from ${JSON.stringify(workflowPath)}
import { ShotData } from ${JSON.stringify(filmPath)}

export const wf = defineWorkflow({
  schema: ShotData,
  statuses: ["review", "selected"],
  initial: "review",
  transitions: {
    bad: { from: ["ghost_status"] },
  },
})
`)
    expect(badFromStatus.exitCode).not.toBe(0)
    expect(badFromStatus.output).toContain("ghost_status")

    const badInlineInputProp = runTempTypecheck(`
import { Schema as S } from "effect"
import { defineWorkflow } from ${JSON.stringify(workflowPath)}
import { ShotData } from ${JSON.stringify(filmPath)}

export const wf = defineWorkflow({
  schema: ShotData,
  statuses: ["review", "selected"],
  initial: "review",
  transitions: {
    select: {
      from: ["review"],
      input: S.Struct({ takeNumber: S.Number }),
      validate: [({ input }) => input.mediaDigest],
    },
  },
})
`)
    expect(badInlineInputProp.exitCode).not.toBe(0)
    expect(badInlineInputProp.output).toContain("mediaDigest")

    const badDefineNoInputApply = runTempTypecheck(`
import { defineWorkflow } from ${JSON.stringify(workflowPath)}
import { shot, ShotData } from ${JSON.stringify(filmPath)}

export const wf = defineWorkflow({
  schema: ShotData,
  statuses: ["review", "selected"],
  initial: "review",
  transitions: {
    bad: {
      from: ["review"],
      apply: shot.transitions.submitTake.apply!,
    },
  },
})
`)
    expect(badDefineNoInputApply.exitCode).not.toBe(0)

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

    const badUpdateKey = runTempTypecheck(`
import { appendRequires, extendWorkflow } from ${JSON.stringify(composePath)}
import { engineering, noUnfinishedDependencies } from ${JSON.stringify(engineeringPath)}

export const wf = extendWorkflow(engineering, {
  update: {
    nonexistentTransition: appendRequires(noUnfinishedDependencies),
  },
})
`)
    expect(badUpdateKey.exitCode).not.toBe(0)
    expect(badUpdateKey.output).toContain("nonexistentTransition")

    const collidingAddKey = runTempTypecheck(`
import { extendWorkflow } from ${JSON.stringify(composePath)}
import { engineering } from ${JSON.stringify(engineeringPath)}

export const wf = extendWorkflow(engineering, {
  add: {
    complete: engineering.transitions.complete,
  },
})
`)
    expect(collidingAddKey.exitCode).not.toBe(0)
    expect(collidingAddKey.output).toContain("TS2322")

    const wrongDomainRule = runTempTypecheck(`
import { appendRequires, extendWorkflow } from ${JSON.stringify(composePath)}
import { engineering } from ${JSON.stringify(engineeringPath)}
import type { StateRule } from ${JSON.stringify(workflowPath)}
import type { RfiData } from ${JSON.stringify(constructionPath)}

const rfiRule: StateRule<typeof RfiData.Type, "open" | "closed"> = ({ item }) =>
  item.data.drawingRevision

export const wf = extendWorkflow(engineering, {
  update: {
    complete: appendRequires(rfiRule),
  },
})
`)
    expect(wrongDomainRule.exitCode).not.toBe(0)

    const wrongInputRule = runTempTypecheck(`
import { appendValidate, extendWorkflow } from ${JSON.stringify(composePath)}
import { shot } from ${JSON.stringify(filmPath)}

const submitRule = shot.transitions.submitTake.validate![0]!

export const wf = extendWorkflow(shot, {
  update: {
    select: appendValidate(submitRule),
  },
})
`)
    expect(wrongInputRule.exitCode).not.toBe(0)

    const badAddedApply = runTempTypecheck(`
import { extendWorkflow } from ${JSON.stringify(composePath)}
import { shot } from ${JSON.stringify(filmPath)}

export const wf = extendWorkflow(shot, {
  add: {
    bad: {
      from: ["review"],
      input: shot.transitions.select.input!,
      apply: shot.transitions.submitTake.apply!,
    },
  },
})
`)
    expect(badAddedApply.exitCode).not.toBe(0)

    const badAddedValidate = runTempTypecheck(`
import { extendWorkflow } from ${JSON.stringify(composePath)}
import { shot } from ${JSON.stringify(filmPath)}

export const wf = extendWorkflow(shot, {
  add: {
    bad: {
      from: ["review"],
      input: shot.transitions.select.input!,
      validate: [shot.transitions.submitTake.validate![0]!],
    },
  },
})
`)
    expect(badAddedValidate.exitCode).not.toBe(0)

    const badAddedNoInputApply = runTempTypecheck(`
import { extendWorkflow } from ${JSON.stringify(composePath)}
import { shot } from ${JSON.stringify(filmPath)}

export const wf = extendWorkflow(shot, {
  add: {
    bad: {
      from: ["review"],
      apply: shot.transitions.submitTake.apply!,
    },
  },
})
`)
    expect(badAddedNoInputApply.exitCode).not.toBe(0)

    const badAddedNoInputValidate = runTempTypecheck(`
import { extendWorkflow } from ${JSON.stringify(composePath)}
import { shot } from ${JSON.stringify(filmPath)}

export const wf = extendWorkflow(shot, {
  add: {
    bad: {
      from: ["review"],
      validate: [shot.transitions.select.validate![0]!],
    },
  },
})
`)
    expect(badAddedNoInputValidate.exitCode).not.toBe(0)
  })

  test("the five examples contain no storage/Git imports, untyped casts, or empty rule arrays", () => {
    const exampleFiles = listExampleTsFiles()
    for (const project of ["kiln", "journal", "construction", "localization", "film"]) {
      expect(exampleFiles).toContain(join(import.meta.dir, "examples", project, "atelier.ts"))
    }
    for (const file of exampleFiles) {
      const src = readFileSync(file, "utf8")
      const nonImportLines = src
        .split("\n")
        .filter((line) => !line.trimStart().startsWith("import "))
        .join("\n")
      expect(src).not.toContain("node:fs")
      expect(src).not.toContain("node:child_process")
      expect(src).not.toContain("Bun.spawn")
      expect(nonImportLines).not.toMatch(/\bas\s+(?!const\b)[A-Za-z{[]/)
      expect(src).not.toMatch(/\b(?:requires|validate):\s*\[\s*\]/)
    }
  })

  test("all five authoring paths produce ordinary plain Workflow values", () => {
    const workflows: readonly Workflow<any, any>[] = [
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
      expect(wf.statuses.includes(wf.initial)).toBe(true)
      expect(Object.keys(wf.transitions).length).toBeGreaterThan(0)
    }
  })
})

describe("policy authoring variants, defaults, immutability, and invalid configuration", () => {
  test("Journal: default requires 1 report; parameterized atLeastReports(2) requires 2 while keeping both editor paths", () => {
    // Unchanged default allows revise after 1 report.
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
        update: {
          revise: (tr) => ({ ...tr, requires: [atLeastReports(2)] }),
        },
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
    expect(refused.reasons[0]).toContain("requires at least 2")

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
        update: {
          revise: (tr) => ({ ...tr, requires: [atLeastReports(2)] }),
        },
      }),
    }

    const result = runJournalCase(strictJournal)
    expect(result.passed).toBe(false)
    expect(result.steps.map((s) => `${s.transition}:${s.ok}`)).toEqual([
      "submit:true",
      "revise:false",
      "report:true",
      "revise:false",
    ])
    expect(result.steps.every((s) => s.otherItemsUnchanged)).toBe(true)
    expect(result.steps[3]?.reasons[0]).toContain(
      'Revision "r1" has 1 referee report(s); policy requires at least 2.',
    )
    expect(result.failures).toHaveLength(1)
    expect(result.failures[0]).toContain("policy requires at least 2")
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
      expect(s.transition).not.toBe("returnRevision")
      expect(s.transition).not.toBe("accept")
      expect(s.transition).not.toBe("consult")
    }
  })

  test("Film: default allows pending take 3; appending a QC check blocks pending take 3 while retaining takeExists, duplicate check, and base immutability", () => {
    const strictFilm = {
      shot: extendWorkflow(shot, {
        update: {
          select: appendValidate(({ item, input }) => {
            const match = item.data.takes.find((t) => t.takeNumber === input.takeNumber)
            if (match && match.qcStatus !== "passed") {
              return `Take ${match.takeNumber} has qcStatus "${match.qcStatus}"; policy requires "passed".`
            }
          }),
        },
      }),
    }

    // Unchanged default shot workflow was not mutated and still selects pending take 3.
    expect(shot.transitions.select.validate).toHaveLength(1)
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

    // Extended QC workflow refuses pending take 3, retains duplicate and takeExists protections, and allows passed take 4.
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

    const missingTake = app.run("shot-9", "select", "supervisor:kiran", {
      takeNumber: 99,
      rationale: "Missing take",
    })
    expect(missingTake.ok).toBe(false)
    expect(missingTake.reasons[0]).toContain("does not exist")

    const refused = app.run("shot-9", "select", "supervisor:kiran", {
      takeNumber: 3,
      rationale: "Prefer take 3",
    })
    expect(refused.ok).toBe(false)
    expect(refused.reasons[0]).toContain('qcStatus "pending"')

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
        update: {
          approve: appendRequires(({ item }) => {
            if (item.data.text.trim().length < 5) {
              return `Translation "${item.id}" is too short to approve.`
            }
          }),
        },
      }),
    }
    // Base translation workflow keeps its original 2 requirements.
    expect(translation.transitions.approve.requires).toHaveLength(2)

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
    expect(tooShort.reasons[0]).toContain("too short")
    // Typed locale authority is preserved.
    const wrongLocale = app.run("tr-fr", "approve", "reviewer:ja-JP", { note: "Wrong locale" })
    expect(wrongLocale.ok).toBe(false)
    expect(wrongLocale.reasons[0]).toContain('requires "reviewer:fr-FR"')
  })

  test("Kiln: extends engineering without mutating it, preserves ordinary checks, and enforces linked deliveries", () => {
    // Imported engineering definition must remain unmutated.
    expect("recordProgress" in engineering.transitions).toBe(false)
    expect(engineering.transitions.complete.requires).toEqual([noUnfinishedDependencies, allChecksPassed])
    expect(kilnProject.code.transitions.complete.requires).toHaveLength(3)

    // Ordinary engineering still refuses failing checks in Kiln.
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
    expect(failedCheckComplete.reasons[0]).toContain("Failing check(s)")

    // Linked task is blocked until del-1 lands.
    const blocked = app.run("linked-task", "complete", "agent:dev", { outcome: "done" })
    expect(blocked.ok).toBe(false)
    expect(blocked.reasons[0]).toContain('Linked delivery "del-1" is "open"')

    // Unlinked task cannot call recordProgress before completion because it has no delivery link.
    const noDel = app.run("unlinked-task", "recordProgress", "agent:dev", { outcome: "partial" })
    expect(noDel.ok).toBe(false)
    expect(noDel.reasons).toEqual(['Item "unlinked-task" is not linked to any delivery.'])

    // Unlinked task can still complete independently without a linked delivery.
    const completed = app.run("unlinked-task", "complete", "agent:dev", { outcome: "independent-done" })
    expect(completed.ok).toBe(true)
    expect(completed.toStatus).toBe("done")
    expect(app.read(CodeData, "unlinked-task")?.data.outcome).toBe("independent-done")

    // Extended workflow remains an ordinary Workflow and can be extended further without mutating kilnProject.code.
    const chained = extendWorkflow(kilnProject.code, {
      update: {
        recordProgress: appendValidate(({ input }) => {
          if (input.outcome.length < 5) return "Progress note must be at least 5 characters."
        }),
      },
    })
    expect(kilnProject.code.transitions.recordProgress.validate).toBeUndefined()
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
    expect(shortNote.reasons[0]).toContain("at least 5 characters")
    expect(chainedApp.run("t-1", "recordProgress", "agent:dev", { outcome: "partial-ok" }).ok).toBe(true)
  })

  test("compose helpers reject invalid configuration without mutating base workflows", () => {
    expect(() =>
      extendWorkflow(engineering, {
        update: {
          unknown: appendRequires(allChecksPassed),
        } as never,
      }),
    ).toThrow(/unknown transition "unknown"/)

    expect(() =>
      extendWorkflow(engineering, {
        add: {
          complete: engineering.transitions.complete,
        } as never,
      }),
    ).toThrow(/already exists/)

    expect(() =>
      extendWorkflow(engineering, {
        add: {
          badFrom: {
            from: ["missing_status" as CodeStatus],
          },
        },
      }),
    ).toThrow(/unknown from status "missing_status"/)

    expect(() =>
      extendWorkflow(engineering, {
        update: {
          start: (tr) => ({ ...tr, to: "missing_to" as CodeStatus }),
        },
      }),
    ).toThrow(/unknown to status "missing_to"/)

    expect(() => (appendRequires as unknown as () => unknown)()).toThrow(TypeError)
    expect(() => (appendValidate as unknown as () => unknown)()).toThrow(TypeError)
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
        add: {
          mutatePeerField: {
            from: ["open"],
            apply: ({ item, work }: ApplyContext<CodeData, CodeStatus, undefined>) => {
              const peer = work.read(CodeData, "peer")
              if (peer) (peer.data as { title: string }).title = "HACKED"
              return item.data
            },
          },
          mutatePeerArray: {
            from: ["open"],
            apply: ({ item, work }: ApplyContext<CodeData, CodeStatus, undefined>) => {
              const peers = work.list(CodeData)
              const peer = peers.find((p) => p.id === "peer")
              if (peer) (peer.data.checks as { name: string; passed: boolean }[]).push({ name: "fake", passed: true })
              return item.data
            },
          },
          mutateInRule: {
            from: ["open"],
            requires: [
              ({ work }: ReadContext<CodeData, CodeStatus>) => {
                const peer = work.get("peer")
                if (peer) (peer as { status: string }).status = "done"
                return undefined
              },
            ],
            apply: ({ item }: ApplyContext<CodeData, CodeStatus, undefined>) => item.data,
          },
          reflectSetPeer: {
            from: ["open"],
            apply: ({ item, work }: ApplyContext<CodeData, CodeStatus, undefined>) => {
              const peer = work.read(CodeData, "peer")
              if (peer) Reflect.set(peer.data, "title", "SILENT_HACK")
              return { ...item.data, outcome: "ran" }
            },
          },
        },
      }),
    }

    const app = createProject(rogue)
    app.create("code", "peer", { ...BASE_CODE, title: "Original Peer" })
    app.create("code", "actor", { ...BASE_CODE, title: "Actor Item" })

    const r1 = app.run("actor", "mutatePeerField", "agent:dev")
    expect(r1.ok).toBe(false)
    expect(app.read(CodeData, "peer")!.data.title).toBe("Original Peer")

    const r2 = app.run("actor", "mutatePeerArray", "agent:dev")
    expect(r2.ok).toBe(false)
    expect(app.read(CodeData, "peer")!.data.checks).toEqual([])

    const r3 = app.run("actor", "mutateInRule", "agent:dev")
    expect(r3.ok).toBe(false)
    expect(app.read(CodeData, "peer")!.status).toBe("open")

    // Even Reflect.set (which returns false instead of throwing) cannot alter stored peer.
    app.run("actor", "reflectSetPeer", "agent:dev")
    expect(app.read(CodeData, "peer")!.data.title).toBe("Original Peer")
  })

  test("rechecks requirements on execution when state changes after discovery", () => {
    const app = createProject(localizationProject)
    app.create("source", "src-1", { key: "k", text: "Hello {name}", revision: 1 })
    app.create("translation", "tr-fr", {
      sourceId: "src-1",
      locale: "fr-FR",
      text: "Bonjour {name}",
      approvals: [],
    })

    // Discovery says approve is currently allowed.
    const before = app.available("tr-fr", "reviewer:fr-FR").find((t) => t.transition === "approve")
    expect(before?.allowed).toBe(true)

    // Before reviewer executes approve, source adds a new placeholder `{count}`!
    expect(
      app.run("src-1", "edit", "writer:alex", { text: "Hello {name}, {count} updates" }).ok,
    ).toBe(true)

    // Executing approve MUST recheck placeholdersMatch live and refuse!
    const exec = app.run("tr-fr", "approve", "reviewer:fr-FR", { note: "Stale approval attempt" })
    expect(exec.ok).toBe(false)
    expect(exec.reasons[0]).toContain("{count}")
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
    expect(blankRationale.reasons.some((r) => r.includes("Invalid input"))).toBe(true)

    const unknownTransition = app.run("s1", "merge", "supervisor:kiran")
    expect(unknownTransition.ok).toBe(false)
    expect(unknownTransition.reasons[0]).toContain('Unknown transition "merge"')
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
    expect(rfiLoops.sameStatusTransitions).toEqual(["reply", "designate"])

    const journalLoops = analyzeStatusLoops(journalProject.manuscript)
    expect(journalLoops.reopenLoops).toEqual([["review", "revision", "editor", "review"]])
    expect(journalLoops.sameStatusTransitions).toEqual(["report"])

    const kilnCodeLoops = analyzeStatusLoops(kilnProject.code)
    expect(kilnCodeLoops.reopenLoops.length).toBeGreaterThan(0)
  })

  test("validates workflow definitions on createProject", () => {
    expect(() =>
      createProject({
        bad: {
          ...engineering,
          initial: "missing" as CodeStatus,
        },
      }),
    ).toThrow(/initial status "missing"/)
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
        { itemId: "bug-1", transition: "complete", input: { outcome: "bug-fixed" } },
        { itemId: "issue-1", transition: "complete", input: { outcome: "issue-closed" } },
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
        { itemId: "c1", transition: "complete", input: { outcome: "c1-done" } },
        { itemId: "c2", transition: "complete", input: { outcome: "c2-done" } },
        { itemId: "c3", transition: "complete", input: { outcome: "c3-done" } },
        { itemId: "epic-1", transition: "complete", input: { outcome: "epic-done" } },
      ],
      "agent:dev",
    )

    expect(first.map((o) => o.ok)).toEqual([true, false, true, false])
    expect(first[1]!.reasons.join(" ")).toContain("ext-blocker")
    expect(first[3]!.reasons.join(" ")).toContain("c2")
    expect(first[3]!.reasons.join(" ")).not.toContain("c1")
    expect(first[3]!.reasons.join(" ")).not.toContain("c3")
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
        { itemId: "ext-blocker", transition: "complete", input: { outcome: "blocker-done" } },
        { itemId: "c2", transition: "complete", input: { outcome: "c2-done" } },
        { itemId: "epic-1", transition: "complete", input: { outcome: "epic-done" } },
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
        { itemId: "ok-first", transition: "complete", input: { outcome: "done-1" } },
        { itemId: "bad-input", transition: "complete", input: { outcome: "   " } },
        { itemId: "needs-reviewer", transition: "approve", input: { note: "wrong role" } },
        { itemId: "nonexistent", transition: "complete", input: { outcome: "x" } },
        { itemId: "ok-last", transition: "unknownTransition" },
        { itemId: "ok-last", transition: "complete", input: { outcome: "done-2" } },
      ],
      "agent:dev",
    )

    expect(outcomes.map((o) => o.ok)).toEqual([true, false, false, false, false, true])
    expect(outcomes[1]!.reasons.some((r) => r.includes("Invalid input"))).toBe(true)
    expect(outcomes[2]!.reasons.some((r) => r.includes("not authorized"))).toBe(true)
    expect(outcomes[3]!.reasons.some((r) => r.includes("does not exist"))).toBe(true)
    expect(outcomes[4]!.reasons.some((r) => r.includes("Unknown transition"))).toBe(true)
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
        { itemId: "parent", transition: "complete", input: { outcome: "too-early" } },
        { itemId: "child", transition: "complete", input: { outcome: "child-done" } },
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

    // Discovery refuses both start and complete and names the missing ID.
    const startAvail = app.available("open-waiting", "agent:dev").find((t) => t.transition === "start")
    expect(startAvail?.allowed).toBe(false)
    expect(startAvail?.reasons.some((r) => r.includes("missing-dep"))).toBe(true)

    const completeAvail = app
      .available("approved-waiting", "agent:dev")
      .find((t) => t.transition === "complete")
    expect(completeAvail?.allowed).toBe(false)
    expect(completeAvail?.reasons.some((r) => r.includes("missing-dep"))).toBe(true)

    // Execution refuses both start and complete and names the missing ID.
    const startRun = app.run("open-waiting", "start", "agent:dev")
    expect(startRun.ok).toBe(false)
    expect(startRun.reasons.some((r) => r.includes("missing-dep"))).toBe(true)
    expect(app.get("open-waiting")?.status).toBe("open")

    const completeRun = app.run("approved-waiting", "complete", "agent:dev", { outcome: "nope" })
    expect(completeRun.ok).toBe(false)
    expect(completeRun.reasons.some((r) => r.includes("missing-dep"))).toBe(true)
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

    expect(app.available("open-waiting", "agent:dev").find((t) => t.transition === "start")?.allowed).toBe(true)
    expect(app.available("approved-waiting", "agent:dev").find((t) => t.transition === "complete")?.allowed).toBe(true)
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
    expect(startA.reasons.some((r) => r.includes("ghost"))).toBe(true)
    expect(startA.reasons.some((r) => r.includes("b"))).toBe(true)
  })
})
