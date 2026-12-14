// Focused domain tests for Kiln, Localization, Construction, Journal, and Film accuracy
// and direct-caller bypass resistance.
import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import constructionProject, {
  requestForInformation,
  RfiData,
  specialists,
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
  fingerprint,
  TranslationData,
  translationFreshness,
} from "./examples/localization/atelier.ts"
import { explainOutcome } from "./introspect.ts"
import { createProject } from "./workflow.ts"

function projectSources(projectDir: string): readonly string[] {
  const dir = join(import.meta.dir, "examples", projectDir)
  return readdirSync(dir)
    .filter((name) => name.endsWith(".ts"))
    .sort()
    .map((name) => readFileSync(join(dir, name), "utf8"))
}

describe("Kiln revision identity, fitness, and direct-write protection", () => {
  test("detects staleness across delimiter-shifted (blueprint, tool, kit) tuples and preserves unknown state", () => {
    const app = createProject(kilnProject)

    app.create("ship", "lance", {
      name: "Lance Corvette",
      blueprintDigest: "bp-draft",
      toolDigest: "tool-draft",
      makerKitDigest: "mk-draft",
      simChecker: {
        passed: false,
        blueprintDigest: "bp-draft",
        toolDigest: "tool-draft",
        tracksMakerKit: false,
        makerKitDigest: null,
      },
    })
    app.create("designQuestion", "q-1", {
      title: "Approve split cooling loop",
      shipId: "lance",
      part: "cooling-loop",
      judgments: [],
    })

    const acceptV1 = app.run("lance", "acceptRevision", "shipwright:ada", {
      blueprintDigest: "bp:a",
      toolDigest: "b",
      makerKitDigest: "mk",
      simChecker: {
        passed: true,
        blueprintDigest: "bp:a",
        toolDigest: "b",
        tracksMakerKit: true,
        makerKitDigest: "mk",
      },
    })
    expect(acceptV1.ok).toBe(true)
    expect(acceptV1.writeMode).toBe("transition")

    const decided = app.run("q-1", "decide", "design-owner:sumeet", {
      answer: "approve-split-loop",
      rationale: "Validated against bp:a with tool b.",
    })
    expect(decided.ok).toBe(true)
    expect(decided.writeMode).toBe("transition")

    const qBefore = app.read(DesignQuestionData, "q-1")!
    const fitV1 = assessQuestionFitness(qBefore, app.view())
    expect(fitV1.state).toBe("fresh")
    const revV1 = shipRevision(app.read(ShipData, "lance")!.data)

    const acceptV2 = app.run("lance", "acceptRevision", "shipwright:ada", {
      blueprintDigest: "bp",
      toolDigest: "a:b",
      makerKitDigest: "mk",
      simChecker: {
        passed: true,
        blueprintDigest: "bp",
        toolDigest: "a:b",
        tracksMakerKit: true,
        makerKitDigest: "mk",
      },
    })
    expect(acceptV2.ok).toBe(true)
    expect(acceptV2.writeMode).toBe("update")

    const revV2 = shipRevision(app.read(ShipData, "lance")!.data)
    expect(revV2).not.toBe(revV1)

    const qAfter = app.read(DesignQuestionData, "q-1")!
    expect(qAfter).toEqual(qBefore)
    expect(qAfter.data.judgments).toHaveLength(1)
    expect(qAfter.data.judgments[0]).toMatchObject({
      blueprintDigest: "bp:a",
      toolDigest: "b",
      makerKitDigest: "mk",
      tracksMakerKit: true,
      answer: "approve-split-loop",
      decidedBy: "design-owner:sumeet",
      rationale: "Validated against bp:a with tool b.",
    })

    const fitV2 = assessQuestionFitness(qAfter, app.view())
    expect(fitV2.state).toBe("stale")
    expect(fitV2.judgedShipRevision).toBe(revV1)
    expect(fitV2.currentShipRevision).toBe(revV2)
    expect(fitV2.reason).toContain("blueprint")
    expect(fitV2.reason).toContain("tool")

    const redecided = app.run("q-1", "decide", "design-owner:sumeet", {
      answer: "approve-split-loop-v2",
      rationale: "Re-verified on bp + a:b.",
    })
    expect(redecided.ok).toBe(true)
    expect(redecided.writeMode).toBe("update")
    expect(assessQuestionFitness(app.read(DesignQuestionData, "q-1")!, app.view()).state).toBe("fresh")

    expect(
      app.run("lance", "editMakerKit", "shipwright:ada", {
        makerKitDigest: "mk-v2",
        tracksMakerKit: false,
        recordedMakerKitDigest: null,
      }).ok,
    ).toBe(true)
    expect(assessQuestionFitness(app.read(DesignQuestionData, "q-1")!, app.view()).state).toBe("unknown")

    expect(
      app.run("lance", "editMakerKit", "shipwright:ada", {
        makerKitDigest: "mk-v3",
        tracksMakerKit: true,
        recordedMakerKitDigest: null,
      }).ok,
    ).toBe(true)
    expect(assessQuestionFitness(app.read(DesignQuestionData, "q-1")!, app.view()).state).toBe("unknown")
  })

  test("short display labels do not decide Kiln equality when structured fields differ", () => {
    const app = createProject(kilnProject)
    app.create(
      "ship",
      "lance",
      {
        name: "Lance Corvette",
        blueprintDigest: "bp",
        toolDigest: "a:b",
        makerKitDigest: "mk",
        simChecker: {
          passed: true,
          blueprintDigest: "bp",
          toolDigest: "a:b",
          tracksMakerKit: true,
          makerKitDigest: "mk",
        },
      },
      "accepted",
    )
    const currentRev = shipRevision(app.read(ShipData, "lance")!.data)
    app.create(
      "designQuestion",
      "q-label",
      {
        title: "Label collision check",
        shipId: "lance",
        part: "hull",
        judgments: [
          {
            shipRevision: currentRev,
            blueprintDigest: "bp:a",
            toolDigest: "b",
            makerKitDigest: "mk",
            tracksMakerKit: true,
            answer: "approve",
            decidedBy: "design-owner:sumeet",
            rationale: "Structured inputs differ despite identical label.",
          },
        ],
      },
      "decided",
    )

    const fit = assessQuestionFitness(app.read(DesignQuestionData, "q-label")!, app.view())
    expect(fit.state).toBe("stale")
  })

  test("direct transition cannot land a delivery with suitePassed=false, rewrite delivery workIds/title, or erase design judgments", () => {
    const app = createProject({ workflows: kilnProject.workflows })
    app.create("delivery", "del-1", {
      title: "Shared pipeline",
      workIds: ["c-1"],
      suitePassed: false,
      landedRevision: null,
    })
    const before = app.get("del-1")

    const badLand = app.transition("del-1", kilnProject.workflows.delivery.states.landed, "shipwright:ada", {
      suitePassed: false,
      landedRevision: "rev-1",
    })
    expect(badLand.ok).toBe(false)
    expect(badLand.failedConditions[0]?.kind).toBe("invariant")
    expect(app.get("del-1")).toEqual(before)

    // Direct caller cannot rewrite workIds during land to unlink gated code items.
    const tamperWorkIds = app.transition(
      "del-1",
      kilnProject.workflows.delivery.states.landed,
      "shipwright:ada",
      {
        suitePassed: true,
        landedRevision: "rev-1",
        workIds: [],
      },
    )
    expect(tamperWorkIds.ok).toBe(false)
    expect(tamperWorkIds.failedConditions[0]?.kind).toBe("write_check")
    expect(app.get("del-1")).toEqual(before)

    // Direct caller cannot alter title during land either.
    const tamperTitle = app.transition(
      "del-1",
      kilnProject.workflows.delivery.states.landed,
      "shipwright:ada",
      {
        suitePassed: true,
        landedRevision: "rev-1",
        title: "Tampered delivery",
      },
    )
    expect(tamperTitle.ok).toBe(false)
    expect(tamperTitle.failedConditions[0]?.kind).toBe("write_check")
    expect(app.get("del-1")).toEqual(before)

    // Valid direct land touching only suitePassed + landedRevision succeeds and preserves workIds.
    const landed = app.transition(
      "del-1",
      kilnProject.workflows.delivery.states.landed,
      "shipwright:ada",
      {
        suitePassed: true,
        landedRevision: "rev-1",
      },
    )
    expect(landed.ok).toBe(true)
    expect(landed.toStatus).toBe("landed")
    expect(app.read(kilnProject.workflows.delivery, "del-1")!.data.workIds).toEqual(["c-1"])
    expect(app.read(kilnProject.workflows.delivery, "del-1")!.data.title).toBe("Shared pipeline")
  })

  test("Kiln reopen edges from building, in_review, and approved reject tampering with links, assignment, review evidence, or checks", () => {
    const app = createProject(kilnProject)
    const { code } = kilnProject.workflows
    const readyParent = {
      title: "Parent epic",
      parentId: null,
      blockedBy: [] as string[],
      implementer: "agent:lead",
      reviewer: "reviewer:ada",
      reviewNote: "Looks good",
      checks: [{ name: "ci", passed: true }],
      outcome: null,
    }
    app.create("code", "parent", readyParent, "approved")
    app.create(
      "code",
      "blocker-done",
      { ...readyParent, title: "Done blocker", outcome: "finished" },
      "done",
    )

    const sourceStates = ["building", "in_review", "approved"] as const
    const childIds = sourceStates.map((st) => `child-${st}`)
    app.create(
      "delivery",
      "del-landed",
      {
        title: "Landed integration delivery",
        workIds: childIds,
        suitePassed: true,
        landedRevision: "rev-42",
      },
      "landed",
    )

    for (const sourceState of sourceStates) {
      const childId = `child-${sourceState}`
      app.create(
        "code",
        childId,
        {
          title: `Child in ${sourceState}`,
          parentId: "parent",
          blockedBy: ["blocker-done"],
          implementer: "agent:dev",
          reviewer: sourceState === "approved" ? "reviewer:ada" : null,
          reviewNote: sourceState === "approved" ? "Reviewed" : null,
          checks: [{ name: "ci", passed: false }],
          outcome: null,
        },
        sourceState,
      )
    }

    // Parent cannot complete while children remain unfinished.
    const parentBlocked = app.transition("parent", code.states.done, "agent:lead", {
      outcome: "premature",
    })
    expect(parentBlocked.ok).toBe(false)
    expect(parentBlocked.dependencies?.unfinished).toEqual([...childIds].sort())

    // For every reopen source state, tampering with any field besides `outcome` must refuse atomically.
    const tamperPatches: readonly Readonly<Record<string, unknown>>[] = [
      { outcome: "Partial", parentId: null },
      { outcome: "Partial", blockedBy: [] },
      { outcome: "Partial", implementer: "agent:other" },
      { outcome: "Partial", reviewer: "reviewer:spoof", reviewNote: "Forged" },
      { outcome: "Partial", checks: [{ name: "ci", passed: true }] },
      { outcome: "Partial", title: "Renamed" },
      { outcome: null },
    ]

    for (const sourceState of sourceStates) {
      const childId = `child-${sourceState}`
      const snapBefore = app.get(childId)
      for (const patch of tamperPatches) {
        const res = app.transition(childId, code.states.open, "agent:dev", patch)
        expect(res.ok).toBe(false)
        expect(res.failedConditions[0]?.kind).toBe("write_check")
        expect(app.get(childId)).toEqual(snapBefore)
      }

      // Normal partial-progress reopen touching only `outcome` succeeds and preserves all other fields.
      const okReopen = app.transition(childId, code.states.open, "agent:dev", {
        outcome: `Partial from ${sourceState}`,
      })
      expect(okReopen.ok).toBe(true)
      expect(okReopen.toStatus).toBe("open")
      const after = app.read(code, childId)!
      expect(after.data.outcome).toBe(`Partial from ${sourceState}`)
      expect(after.data.parentId).toBe("parent")
      expect(after.data.blockedBy).toEqual(["blocker-done"])
      expect(after.data.implementer).toBe("agent:dev")
      expect(after.data.checks).toEqual([{ name: "ci", passed: false }])
    }

    // Parent is STILL blocked because all three reopened children preserved their parentId link.
    const stillBlocked = app.transition("parent", code.states.done, "agent:lead", {
      outcome: "still-premature",
    })
    expect(stillBlocked.ok).toBe(false)
    expect(stillBlocked.dependencies?.unfinished).toEqual([...childIds].sort())
  })
})

describe("Localization freshness with embedded null characters and direct-write protection", () => {
  test('approving ("a\\0b", "c") then editing to ("a", "b\\0c") reports stale and identifies both changed fields', () => {
    const app = createProject(localizationProject)
    app.create("source", "src-null", {
      key: "null.boundary",
      text: "a\0b",
      revision: 1,
    })
    app.create("translation", "tr-fr", {
      sourceId: "src-null",
      locale: "fr-FR",
      text: "c",
      approvals: [],
    })

    const approved = app.run("tr-fr", "approve", "reviewer:fr-FR", {
      note: "Approved initial pair with embedded null.",
    })
    expect(approved.ok).toBe(true)
    expect(approved.writeMode).toBe("update")

    const freshBefore = translationFreshness(app.read(TranslationData, "tr-fr")!, app.view())
    expect(freshBefore.state).toBe("fresh")
    expect(freshBefore.sourceChanged).toBe(false)
    expect(freshBefore.localTextChanged).toBe(false)

    expect(app.run("src-null", "editSource", "writer:alex", { text: "a" }).ok).toBe(true)
    expect(app.run("tr-fr", "editTranslation", "translator:claire", { text: "b\0c" }).ok).toBe(true)

    expect(fingerprint("a\0b", "c")).not.toBe(fingerprint("a", "b\0c"))

    const after = translationFreshness(app.read(TranslationData, "tr-fr")!, app.view())
    expect(after.state).toBe("stale")
    expect(after.sourceChanged).toBe(true)
    expect(after.localTextChanged).toBe(true)
    expect(after.currentFingerprint).not.toBe(after.approvedFingerprint)
    expect(after.reason).toContain("both shared source and local text changed")
  })

  test("short display labels do not decide localization equality when structured texts differ", () => {
    const app = createProject(localizationProject)
    app.create("source", "src-1", { key: "k", text: "a", revision: 2 })
    const currentId = fingerprint("a", "b\0c")
    app.create("translation", "tr-fr", {
      sourceId: "src-1",
      locale: "fr-FR",
      text: "b\0c",
      approvals: [
        {
          fingerprint: currentId,
          sourceRevision: 1,
          sourceText: "a\0b",
          text: "c",
          reviewer: "reviewer:fr-FR",
          note: "Synthetic matching label with different structured texts.",
        },
      ],
    })

    const freshness = translationFreshness(app.read(TranslationData, "tr-fr")!, app.view())
    expect(freshness.state).toBe("stale")
    expect(freshness.sourceChanged).toBe(true)
    expect(freshness.localTextChanged).toBe(true)
  })

  test("direct update enforces locale authority, placeholders, and translator field boundaries", () => {
    const app = createProject({ workflows: localizationProject.workflows })
    app.create("source", "src-1", { key: "k", text: "Hello {name}", revision: 1 })
    app.create("translation", "tr-fr", {
      sourceId: "src-1",
      locale: "fr-FR",
      text: "Bonjour sans placeholder",
      approvals: [],
    })

    // Wrong locale reviewer refused on direct update.
    expect(
      app.update("tr-fr", "reviewer:ja-JP", {
        approvals: [
          {
            fingerprint: fingerprint("Hello {name}", "Bonjour sans placeholder"),
            sourceRevision: 1,
            sourceText: "Hello {name}",
            text: "Bonjour sans placeholder",
            reviewer: "reviewer:ja-JP",
            note: "wrong locale",
          },
        ],
      }).ok,
    ).toBe(false)

    // Matching locale reviewer refused while {name} placeholder is missing.
    const missingPh = app.update("tr-fr", "reviewer:fr-FR", {
      approvals: [
        {
          fingerprint: fingerprint("Hello {name}", "Bonjour sans placeholder"),
          sourceRevision: 1,
          sourceText: "Hello {name}",
          text: "Bonjour sans placeholder",
          reviewer: "reviewer:fr-FR",
          note: "missing placeholder",
        },
      ],
    })
    expect(missingPh.ok).toBe(false)
    expect(missingPh.failedConditions.some((c) => c.kind === "requires")).toBe(true)

    // Translator cannot forge approvals via direct update.
    const forgedApproval = app.update("tr-fr", "translator:claire", {
      approvals: [
        {
          fingerprint: fingerprint("Hello {name}", "Bonjour sans placeholder"),
          sourceRevision: 1,
          sourceText: "Hello {name}",
          text: "Bonjour sans placeholder",
          reviewer: "reviewer:fr-FR",
          note: "forged",
        },
      ],
    })
    expect(forgedApproval.ok).toBe(false)
    expect(forgedApproval.failedConditions[0]?.kind).toBe("write_check")
  })

  test("Kiln and Localization remove duplicated custom hash loops", () => {
    const sources = [...projectSources("kiln"), ...projectSources("localization")]
    expect(sources.length).toBeGreaterThan(0)
    for (const src of sources) {
      expect(src).not.toContain("Math.imul")
      expect(src).not.toContain("0x811c9dc5")
      expect(src).not.toContain("shortDigest")
    }
  })
})

describe("Construction requestForInformation actor mapping, required disciplines, and direct bypass checks", () => {
  const emptyRfi = {
    title: "Beam penetration clearance",
    drawingRevision: "rev-A",
    replies: [],
    designation: null,
    officialAnswers: [],
  }

  test("derives reply discipline from actor mapping, rejects claiming another discipline, and enforces one required discipline", () => {
    const app = createProject(constructionProject)
    app.create("rfi", "rfi-1", emptyRfi)

    const spoofedReply = app.run("rfi-1", "reply", "specialist:mep", {
      discipline: "structural",
      body: "Claiming structural approval from MEP actor.",
    })
    expect(spoofedReply.ok).toBe(false)
    expect(spoofedReply.failedConditions).toHaveLength(1)
    expect(spoofedReply.failedConditions[0]?.kind).toBe("input_check")
    expect(spoofedReply.failedConditions[0]?.evidence.actor).toBe("specialist:mep")
    expect(spoofedReply.failedConditions[0]?.evidence.inputFields?.discipline).toBe("structural")
    expect(app.read(RfiData, "rfi-1")!.data.replies).toHaveLength(0)

    const unmappedReply = app.run("rfi-1", "reply", "specialist:plumbing", {
      discipline: "structural",
      body: "Unmapped actor claiming structural.",
    })
    expect(unmappedReply.ok).toBe(false)
    expect(
      unmappedReply.failedConditions.some((c) => c.kind === "authority" && c.role?.id === "specialist"),
    ).toBe(true)

    const managerReply = app.run("rfi-1", "reply", "manager:pat", {
      body: "Managers cannot submit specialist replies.",
    })
    expect(managerReply.ok).toBe(false)
    expect(managerReply.failedConditions[0]?.kind).toBe("authority")
    expect(managerReply.failedConditions[0]?.role?.id).toBe("specialist")

    const mepReply = app.run("rfi-1", "reply", "specialist:mep", {
      body: "Need 200mm duct sleeve through beam B4.",
    })
    expect(mepReply.ok).toBe(true)
    expect(mepReply.writeMode).toBe("update")
    expect(app.read(RfiData, "rfi-1")!.data.replies[0]?.discipline).toBe("mep")

    const blockedDesignate = app.run("rfi-1", "designate", "manager:pat", {
      replyId: "reply-1",
      note: "Trying to designate with MEP-only reply.",
    })
    expect(blockedDesignate.ok).toBe(false)
    expect(blockedDesignate.failedConditions).toHaveLength(1)
    expect(blockedDesignate.failedConditions[0]?.kind).toBe("requires")
    expect(blockedDesignate.failedConditions[0]?.evidence.boundArgs).toEqual({
      discipline: "structural",
    })
    expect(blockedDesignate.failedConditions[0]?.evidence.ruleArgs).toEqual(["structural"])
    expect(blockedDesignate.failedConditions[0]?.evidence.itemFields?.drawingRevision).toBe("rev-A")

    const explained = explainOutcome(blockedDesignate)
    const pred = explained.failedConditions[0]?.predicate
    expect(pred?.status).toBe("available")
    if (pred?.status === "available") {
      expect(pred.name).toBe("hasDisciplineReply")
      expect(pred.boundArgs).toEqual({ discipline: "structural" })
      expect(pred.text).toContain("currentDrawingReplies")
    }

    // Direct app.update bypass cannot forge a structural reply as specialist:mep!
    const directSpoof = app.update("rfi-1", "specialist:mep", {
      replies: [
        ...app.read(RfiData, "rfi-1")!.data.replies,
        {
          id: "reply-fake",
          drawingRevision: "rev-A",
          specialist: "specialist:mep",
          discipline: "structural",
          body: "Forged via direct update.",
        },
      ],
    })
    expect(directSpoof.ok).toBe(false)
    expect(directSpoof.failedConditions[0]?.kind).toBe("write_check")

    const structuralReply = app.run("rfi-1", "reply", "specialist:structural", {
      discipline: "structural",
      body: "Approved with 12mm collar plate.",
    })
    expect(structuralReply.ok).toBe(true)
    expect(app.read(RfiData, "rfi-1")!.data.replies[1]?.discipline).toBe("structural")

    const designated = app.run("rfi-1", "designate", "manager:pat", {
      replyId: "reply-2",
      note: "Proceed with 12mm collar plate.",
    })
    expect(designated.ok).toBe(true)

    const closed = app.run("rfi-1", "close", "manager:pat")
    expect(closed.ok).toBe(true)
    expect(closed.toStatus).toBe("closed")
  })

  test('refuses designation even if a pre-existing reply has specialist:mep with discipline "structural"', () => {
    const app = createProject(constructionProject)
    app.create("rfi", "rfi-pre", {
      ...emptyRfi,
      replies: [
        {
          id: "reply-1",
          drawingRevision: "rev-A",
          specialist: "specialist:mep",
          discipline: "structural",
          body: "Pre-existing mislabeled reply from MEP actor.",
        },
      ],
    })

    const refused = app.run("rfi-pre", "designate", "manager:pat", {
      replyId: "reply-1",
      note: "Should not pass structural rule.",
    })
    expect(refused.ok).toBe(false)
    expect(refused.failedConditions[0]?.kind).toBe("requires")
    expect(refused.failedConditions[0]?.evidence.ruleArgs).toEqual(["structural"])

    expect(
      app.run("rfi-pre", "reply", "specialist:structural", {
        body: "Verified beam capacity.",
      }).ok,
    ).toBe(true)
    expect(
      app.run("rfi-pre", "designate", "manager:pat", {
        replyId: "reply-2",
        note: "Verified by mapped structural specialist.",
      }).ok,
    ).toBe(true)
  })

  test("zero required disciplines allows designating an MEP-only reply on the current drawing", () => {
    const proj = requestForInformation({ specialists })
    const managerUpdateRow = proj.workflows.rfi.updates[1]!
    expect(managerUpdateRow.requires).toEqual([])

    const zeroApp = createProject(proj)
    zeroApp.create("rfi", "rfi-zero", emptyRfi)

    expect(
      zeroApp.run("rfi-zero", "reply", "specialist:mep", {
        body: "Route duct 50mm lower.",
      }).ok,
    ).toBe(true)
    expect(zeroApp.read(RfiData, "rfi-zero")!.data.replies[0]?.discipline).toBe("mep")

    const designated = zeroApp.run("rfi-zero", "designate", "manager:pat", {
      replyId: "reply-1",
      note: "No specific discipline required.",
    })
    expect(designated.ok).toBe(true)
    expect(zeroApp.run("rfi-zero", "close", "manager:pat").ok).toBe(true)
  })

  test("requestForInformation snapshots the roster and deduplicates per-discipline rules", () => {
    const mutableRoster: Record<string, string> = {
      "specialist:mep": "mep",
      "specialist:structural": "structural",
    }
    const mutableRequired = ["structural", "structural"]
    const proj = requestForInformation({
      specialists: mutableRoster,
      requiredReplies: mutableRequired,
    })

    mutableRoster["specialist:mep"] = "structural"
    mutableRoster["specialist:late"] = "structural"
    mutableRequired.length = 0

    expect(proj.workflows.rfi.updates[1]!.requires).toHaveLength(1)

    const app = createProject(proj)
    app.create("rfi", "rfi-snap", emptyRfi)
    expect(app.run("rfi-snap", "reply", "specialist:late", { body: "Late addition" }).ok).toBe(false)
    expect(app.run("rfi-snap", "reply", "specialist:mep", { body: "MEP reply" }).ok).toBe(true)
    expect(app.read(RfiData, "rfi-snap")!.data.replies[0]?.discipline).toBe("mep")
    expect(
      app.run("rfi-snap", "designate", "manager:pat", {
        replyId: "reply-1",
        note: "Still requires structural from original snapshot",
      }).ok,
    ).toBe(false)
  })

  test("several required disciplines enforces every required discipline on both initial and reopened drawings", () => {
    const multiApp = createProject(
      requestForInformation({
        specialists: { ...specialists, "specialist:fire": "fire" },
        requiredReplies: ["structural", "fire"],
      }),
    )
    multiApp.create("rfi", "rfi-multi", emptyRfi)

    expect(
      multiApp.run("rfi-multi", "reply", "specialist:mep", {
        body: "Sleeve through fire-rated beam.",
      }).ok,
    ).toBe(true)
    const missingBoth = multiApp.run("rfi-multi", "designate", "manager:pat", {
      replyId: "reply-1",
      note: "Too early.",
    })
    expect(missingBoth.ok).toBe(false)
    expect(missingBoth.failedConditions.map((c) => c.evidence.ruleArgs)).toEqual([
      ["structural"],
      ["fire"],
    ])

    expect(
      multiApp.run("rfi-multi", "reply", "specialist:structural", {
        body: "12mm collar plate approved.",
      }).ok,
    ).toBe(true)
    const missingFire = multiApp.run("rfi-multi", "designate", "manager:pat", {
      replyId: "reply-2",
      note: "Still missing fire.",
    })
    expect(missingFire.ok).toBe(false)
    expect(missingFire.failedConditions.map((c) => c.evidence.ruleArgs)).toEqual([["fire"]])

    expect(
      multiApp.run("rfi-multi", "reply", "specialist:fire", {
        body: "Use intumescent firestop.",
      }).ok,
    ).toBe(true)
    expect(
      multiApp.run("rfi-multi", "designate", "manager:pat", {
        replyId: "reply-3",
        note: "Approved with collar and firestop.",
      }).ok,
    ).toBe(true)
    expect(multiApp.run("rfi-multi", "close", "manager:pat").ok).toBe(true)

    expect(
      multiApp.run("rfi-multi", "reopen", "manager:pat", {
        drawingRevision: "rev-B",
        reason: "Beam shifted in rev-B.",
      }).ok,
    ).toBe(true)
    expect(
      multiApp.run("rfi-multi", "reply", "specialist:structural", {
        body: "rev-B collar plate updated to 15mm.",
      }).ok,
    ).toBe(true)
    const revBMissingFire = multiApp.run("rfi-multi", "designate", "manager:pat", {
      replyId: "reply-4",
      note: "Missing rev-B fire reply.",
    })
    expect(revBMissingFire.ok).toBe(false)
    expect(revBMissingFire.failedConditions.map((c) => c.evidence.ruleArgs)).toEqual([["fire"]])

    expect(
      multiApp.run("rfi-multi", "reply", "specialist:fire", {
        body: "rev-B firestop confirmed.",
      }).ok,
    ).toBe(true)
    expect(
      multiApp.run("rfi-multi", "designate", "manager:pat", {
        replyId: "reply-5",
        note: "rev-B official answer.",
      }).ok,
    ).toBe(true)
    expect(multiApp.run("rfi-multi", "close", "manager:pat").ok).toBe(true)

    const final = multiApp.read(RfiData, "rfi-multi")!
    expect(final.data.officialAnswers.map((a) => `${a.drawingRevision}:${a.replyId}`)).toEqual([
      "rev-A:reply-3",
      "rev-B:reply-5",
    ])
  })

  test("construction exports no prebuilt rfi workflow to patch", () => {
    const sources = projectSources("construction")
    expect(sources.length).toBeGreaterThan(0)
    for (const src of sources) {
      expect(src).not.toMatch(/export const rfi\b/)
    }
  })
})

describe("Journal & Film direct-write bypass protection", () => {
  test("Journal direct update lets referee add a report without transitioning but blocks tampering with decisions or another referee's name", () => {
    const app = createProject({ workflows: journalProject.workflows })
    app.create("manuscript", "ms-1", {
      title: "Direct API manuscript",
      revision: "r1",
      reports: [],
      responseLetters: [],
      decisions: [],
    })

    // Direct transition draft -> review by author succeeds.
    expect(
      app.transition("ms-1", journalProject.workflows.manuscript.states.review, "author:nina").ok,
    ).toBe(true)

    // Direct update by referee appending own report succeeds with zero operations installed.
    const goodReport = app.update("ms-1", "referee:omar", {
      reports: [
        {
          revision: "r1",
          referee: "referee:omar",
          recommendation: "favorable",
          summary: "Solid methodology.",
        },
      ],
    })
    expect(goodReport.ok).toBe(true)
    expect(app.read(ManuscriptData, "ms-1")!.data.reports).toHaveLength(1)

    // Direct update spoofing another referee or editing decisions is refused and leaves item unchanged.
    const beforeTamper = app.get("ms-1")
    const spoofed = app.update("ms-1", "referee:omar", {
      reports: [
        ...app.read(ManuscriptData, "ms-1")!.data.reports,
        {
          revision: "r1",
          referee: "referee:chen",
          recommendation: "favorable",
          summary: "Spoofed referee.",
        },
      ],
    })
    expect(spoofed.ok).toBe(false)
    expect(app.get("ms-1")).toEqual(beforeTamper)

    const editorTamper = app.update("ms-1", "editor:lin", {
      decisions: [{ revision: "r1", editor: "editor:lin", outcome: "accept", letter: "Bypass" }],
    })
    expect(editorTamper.ok).toBe(false)
    expect(editorTamper.failedConditions[0]?.kind).toBe("authority")
    expect(app.get("ms-1")).toEqual(beforeTamper)
  })

  test("Film direct transition cannot select a nonexistent take or forged mediaDigest", () => {
    const app = createProject({ workflows: filmProject.workflows })
    app.create("shot", "shot-1", {
      shotCode: "SH001",
      takes: [
        {
          takeNumber: 1,
          mediaUri: "studio://shots/SH001/take-001.exr",
          mediaDigest: "sha-real",
          qcStatus: "passed",
          notes: "Clean",
          artist: "artist:maya",
        },
      ],
      selection: null,
    })

    const forged = app.transition("shot-1", filmProject.workflows.shot.states.selected, "supervisor:kiran", {
      selection: {
        takeNumber: 1,
        mediaUri: "studio://shots/SH001/take-001.exr",
        mediaDigest: "sha-forged",
        selectedBy: "supervisor:kiran",
        rationale: "Forged digest.",
      },
    })
    expect(forged.ok).toBe(false)
    expect(forged.failedConditions[0]?.kind).toBe("invariant")
    expect(app.read(ShotData, "shot-1")!.status).toBe("review")
  })
})
