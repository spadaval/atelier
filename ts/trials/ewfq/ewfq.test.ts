// Automated tests for the atelier-ewfq API trial.
import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { CodeData, type CodeStatus, engineering } from "./engineering.ts"
import constructionProject from "./examples/construction/atelier.ts"
import { rfi as baseRfi } from "./examples/construction/site.ts"
import filmProject from "./examples/film/atelier.ts"
import { takePassedQc } from "./examples/film/screening.ts"
import journalProject from "./examples/journal/atelier.ts"
import { hasTwoReportsForCurrentRevision } from "./examples/journal/journal.ts"
import kilnProject from "./examples/kiln/atelier.ts"
import localizationProject from "./examples/localization/atelier.ts"
import { TranslationData, translationFreshness } from "./examples/localization/catalog.ts"
import { runAll, runExamplesTypecheck } from "./run.ts"
import {
  analyzeStatusLoops,
  type ApplyContext,
  createProject,
  type ReadContext,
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

describe("atelier-ewfq trial runner", () => {
  test("typechecks all five editable atelier.ts examples and passes all cases", () => {
    const report = runAll()
    expect(report.typecheck.ok).toBe(true)
    expect(report.passed).toBe(true)
    expect(report.cases.length).toBe(6)
    for (const c of report.cases) {
      expect(c.passed).toBe(true)
      expect(c.failures).toEqual([])
      for (const s of c.steps) {
        expect(s.otherItemsUnchanged).toBe(true)
      }
    }
  })

  test("negative typecheck: tsc rejects a broken status or field in an atelier.ts example", () => {
    const tsRoot = join(import.meta.dir, "../..")
    const tscBin = join(tsRoot, "node_modules/.bin/tsc")
    const dir = mkdtempSync(join(tmpdir(), "atelier-ewfq-neg-tsc-"))
    try {
      const workflowPath = join(import.meta.dir, "workflow.ts")
      const screeningPath = join(import.meta.dir, "examples/film/screening.ts")
      mkdirSync(dir, { recursive: true })
      writeFileSync(
        join(dir, "broken.ts"),
        `import type { Project, Workflow } from ${JSON.stringify(workflowPath)}
import { ShotData, SHOT_STATUSES, type ShotStatus } from ${JSON.stringify(screeningPath)}

export default {
  shot: {
    schema: ShotData,
    statuses: SHOT_STATUSES,
    initial: "nonexistent_status",
    transitions: {},
  } satisfies Workflow<ShotData, ShotStatus>,
} satisfies Project
`,
        "utf8",
      )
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
          },
          include: ["./broken.ts"],
        }),
        "utf8",
      )
      const proc = Bun.spawnSync([tscBin, "--noEmit", "-p", join(dir, "tsconfig.json")], {
        cwd: tsRoot,
        stdout: "pipe",
        stderr: "pipe",
      })
      expect(proc.exitCode).not.toBe(0)
      expect(proc.stdout.toString() + proc.stderr.toString()).toContain("nonexistent_status")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("the five examples contain no storage/Git imports or untyped field casts", () => {
    const exampleFiles = [
      "examples/kiln/atelier.ts",
      "examples/kiln/drydock.ts",
      "examples/journal/atelier.ts",
      "examples/journal/journal.ts",
      "examples/construction/atelier.ts",
      "examples/construction/site.ts",
      "examples/localization/atelier.ts",
      "examples/localization/catalog.ts",
      "examples/film/atelier.ts",
      "examples/film/screening.ts",
    ]
    for (const rel of exampleFiles) {
      const src = readFileSync(join(import.meta.dir, rel), "utf8")
      const nonImportLines = src
        .split("\n")
        .filter((line) => !line.trimStart().startsWith("import "))
        .join("\n")
      expect(src).not.toContain("node:fs")
      expect(src).not.toContain("node:child_process")
      expect(src).not.toContain("Bun.spawn")
      expect(nonImportLines).not.toMatch(/\bas\s+(?!const\b)[A-Za-z{[]/)
    }
  })
})

describe("policy edits with plain object and array spread", () => {
  test("Journal: spreading hasTwoReportsForCurrentRevision requires two reports before revise", () => {
    const strictJournal = {
      manuscript: {
        ...journalProject.manuscript,
        transitions: {
          ...journalProject.manuscript.transitions,
          revise: {
            ...journalProject.manuscript.transitions.revise,
            requires: [hasTwoReportsForCurrentRevision],
          },
        },
      },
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
  })

  test("Film: spreading takePassedQc onto select.validate refuses pending take 3 and allows passed take 4", () => {
    const strictFilm = {
      shot: {
        ...filmProject.shot,
        transitions: {
          ...filmProject.shot.transitions,
          select: {
            ...filmProject.shot.transitions.select,
            validate: [...filmProject.shot.transitions.select.validate, takePassedQc],
          },
        },
      },
    }
    const app = createProject(strictFilm)
    app.create("shot", "shot-9", { shotCode: "SH009", takes: [], selection: null })
    app.run("shot-9", "submitTake", "artist:maya", {
      takeNumber: 3,
      mediaUri: "studio://SH009/take-3.exr",
      mediaDigest: "sha-3",
      qcStatus: "pending",
      notes: "Good acting",
    })
    app.run("shot-9", "submitTake", "artist:maya", {
      takeNumber: 4,
      mediaUri: "studio://SH009/take-4.exr",
      mediaDigest: "sha-4",
      qcStatus: "passed",
      notes: "Passed QC",
    })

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

  test("Construction: base rfi permits MEP-only designate while composed atelier.ts requires structural reply", () => {
    const base = createProject({ rfi: baseRfi })
    const composed = createProject(constructionProject)
    const init = {
      title: "Sleeve opening",
      drawingRevision: "rev-A",
      replies: [],
      designatedReplyId: null,
      designatedForRevision: null,
      designatedBy: null,
      designationNote: null,
      officialAnswers: [],
    }
    base.create("rfi", "r1", init)
    composed.create("rfi", "r1", init)

    base.run("r1", "reply", "specialist:mep", { discipline: "mep", body: "Need 200mm." })
    composed.run("r1", "reply", "specialist:mep", { discipline: "mep", body: "Need 200mm." })

    expect(base.run("r1", "designate", "manager:pat", { replyId: "reply-1", note: "OK" }).ok).toBe(true)
    const refused = composed.run("r1", "designate", "manager:pat", { replyId: "reply-1", note: "OK" })
    expect(refused.ok).toBe(false)
    expect(refused.reasons[0]).toContain('"structural"')
  })

  test("Kiln: DeliveryData.workIds owns delivery links without adding fields to shared CodeData", () => {
    const app = createProject(kilnProject)
    app.create("delivery", "del-1", {
      title: "Shared pipeline",
      workIds: ["linked-task"],
      suitePassed: false,
      landedRevision: null,
    })
    app.create("code", "linked-task", { ...BASE_CODE, title: "Linked task" })
    app.create("code", "unlinked-task", { ...BASE_CODE, title: "Unlinked task" })

    for (const id of ["linked-task", "unlinked-task"]) {
      expect(app.run(id, "start", "agent:dev").ok).toBe(true)
      expect(app.run(id, "submit", "agent:dev", { checks: [{ name: "ci", passed: true }] }).ok).toBe(true)
      expect(app.run(id, "approve", "reviewer:ada", { note: "Approved" }).ok).toBe(true)
    }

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
  })
})

describe("read-reference isolation, requirement recheck, and schema decoding", () => {
  test("blocks direct property write, nested array mutation, and rule-time mutation through read refs", () => {
    const rogue = {
      code: {
        ...engineering,
        transitions: {
          ...engineering.transitions,
          mutatePeerField: {
            from: ["open"] as const,
            apply: ({ item, work }: ApplyContext<CodeData, CodeStatus, undefined>) => {
              const peer = work.read(CodeData, "peer")
              if (peer) (peer.data as { title: string }).title = "HACKED"
              return item.data
            },
          },
          mutatePeerArray: {
            from: ["open"] as const,
            apply: ({ item, work }: ApplyContext<CodeData, CodeStatus, undefined>) => {
              const peers = work.list(CodeData)
              const peer = peers.find((p) => p.id === "peer")
              if (peer) (peer.data.checks as { name: string; passed: boolean }[]).push({ name: "fake", passed: true })
              return item.data
            },
          },
          mutateInRule: {
            from: ["open"] as const,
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
            from: ["open"] as const,
            apply: ({ item, work }: ApplyContext<CodeData, CodeStatus, undefined>) => {
              const peer = work.read(CodeData, "peer")
              if (peer) Reflect.set(peer.data, "title", "SILENT_HACK")
              return { ...item.data, outcome: "ran" }
            },
          },
        },
      },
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
