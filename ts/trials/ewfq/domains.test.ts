// Focused domain tests for Kiln, Localization, and Construction revision/role accuracy.
import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import constructionProject, {
  requestForInformation,
  RfiData,
  specialists,
} from "./examples/construction/atelier.ts"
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

describe("Kiln revision identity and fitness", () => {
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

    // Accept tracked ship with (blueprint, tool, kit) = ("bp:a", "b", "mk").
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

    // Decide against ("bp:a", "b", "mk").
    const decided = app.run("q-1", "decide", "design-owner:sumeet", {
      answer: "approve-split-loop",
      rationale: "Validated against bp:a with tool b.",
    })
    expect(decided.ok).toBe(true)

    const qBefore = app.read(DesignQuestionData, "q-1")!
    const fitV1 = assessQuestionFitness(qBefore, app.view())
    expect(fitV1.state).toBe("fresh")
    const revV1 = shipRevision(app.read(ShipData, "lance")!.data)

    // Accept ("bp", "a:b", "mk") with corresponding passing evidence.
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

    const revV2 = shipRevision(app.read(ShipData, "lance")!.data)
    expect(revV2).not.toBe(revV1)

    // Original decision must stay readable and unrewritten, while fitness becomes stale.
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

    // Re-decide on V2, then drop maker-kit evidence -> unknown state must remain intact.
    expect(
      app.run("q-1", "decide", "design-owner:sumeet", {
        answer: "approve-split-loop-v2",
        rationale: "Re-verified on bp + a:b.",
      }).ok,
    ).toBe(true)
    expect(assessQuestionFitness(app.read(DesignQuestionData, "q-1")!, app.view()).state).toBe("fresh")

    expect(
      app.run("lance", "editMakerKit", "shipwright:ada", {
        makerKitDigest: "mk-v2",
        tracksMakerKit: false,
        recordedMakerKitDigest: null,
      }).ok,
    ).toBe(true)
    expect(assessQuestionFitness(app.read(DesignQuestionData, "q-1")!, app.view()).state).toBe("unknown")

    // Missing maker-kit digest even when tracksMakerKit=true also stays unknown.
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
    // Even if shipRevision label matches currentRev, structured fields still decide freshness.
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
})

describe("Localization freshness with embedded null characters", () => {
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

    const freshBefore = translationFreshness(app.read(TranslationData, "tr-fr")!, app.view())
    expect(freshBefore.state).toBe("fresh")
    expect(freshBefore.sourceChanged).toBe(false)
    expect(freshBefore.localTextChanged).toBe(false)

    // Edit source from "a\0b" to "a" and translation from "c" to "b\0c".
    expect(app.run("src-null", "edit", "writer:alex", { text: "a" }).ok).toBe(true)
    expect(app.run("tr-fr", "edit", "translator:claire", { text: "b\0c" }).ok).toBe(true)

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

describe("Construction requestForInformation actor mapping and required disciplines", () => {
  const emptyRfi = {
    title: "Beam penetration clearance",
    drawingRevision: "rev-A",
    replies: [],
    designation: null,
    officialAnswers: [],
  }

  test("derives reply discipline from actor mapping, rejects claiming another discipline, and enforces one required discipline", async () => {
    const app = createProject(constructionProject)
    app.create("rfi", "rfi-1", emptyRfi)

    // specialist:mep attempting to claim discipline "structural" fails input_check with exact input evidence.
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

    // Unmapped specialist fails specialist role authority check.
    const unmappedReply = app.run("rfi-1", "reply", "specialist:plumbing", {
      discipline: "structural",
      body: "Unmapped actor claiming structural.",
    })
    expect(unmappedReply.ok).toBe(false)
    expect(unmappedReply.failedConditions.some((c) => c.kind === "authority" && c.role?.id === "specialist")).toBe(true)

    // Manager cannot pose as a specialist.
    const managerReply = app.run("rfi-1", "reply", "manager:pat", {
      body: "Managers cannot submit specialist replies.",
    })
    expect(managerReply.ok).toBe(false)
    expect(managerReply.failedConditions[0]?.kind).toBe("authority")
    expect(managerReply.failedConditions[0]?.role?.id).toBe("specialist")

    // Legitimate MEP reply without explicit discipline derives "mep" from specialists.
    const mepReply = app.run("rfi-1", "reply", "specialist:mep", {
      body: "Need 200mm duct sleeve through beam B4.",
    })
    expect(mepReply.ok).toBe(true)
    expect(app.read(RfiData, "rfi-1")!.data.replies[0]?.discipline).toBe("mep")

    // Designation remains blocked without a structural specialist reply on rev-A; failed rule reports discipline="structural".
    const blockedDesignate = app.run("rfi-1", "designate", "manager:pat", {
      replyId: "reply-1",
      note: "Trying to designate with MEP-only reply.",
    })
    expect(blockedDesignate.ok).toBe(false)
    expect(blockedDesignate.failedConditions).toHaveLength(1)
    expect(blockedDesignate.failedConditions[0]?.kind).toBe("requires")
    expect(blockedDesignate.failedConditions[0]?.evidence.ruleArgs).toEqual(["structural"])
    expect(blockedDesignate.failedConditions[0]?.evidence.itemFields?.drawingRevision).toBe("rev-A")

    const explained = await explainOutcome(constructionProject.rfi, blockedDesignate)
    const src = explained.failedConditions[0]?.source
    expect(src?.status).toBe("resolved")
    if (src?.status === "resolved") {
      expect(src.factory?.name).toBe("hasDisciplineReply")
      expect(src.factory?.args).toEqual([{ name: "discipline", value: "structural" }])
      expect(src.helpers.some((h) => h.name === "currentDrawingReplies")).toBe(true)
      expect(src.helpers.some((h) => h.name === "disciplineOf")).toBe(true)
    }

    // Explicit matching discipline is also accepted, and discipline is still derived from mapping.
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

    // Actual mapped structural specialist unblocks designation.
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
    const wf = requestForInformation({ specialists })
    const designateRow = wf.transitions.find((r) => r.on.id === "designate")!
    expect(designateRow.requires).toEqual([])

    const zeroApp = createProject({ rfi: wf })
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
    const wf = requestForInformation({
      specialists: mutableRoster,
      requiredReplies: mutableRequired,
    })

    // Mutating inputs after construction does not alter the built workflow.
    mutableRoster["specialist:mep"] = "structural"
    mutableRoster["specialist:late"] = "structural"
    mutableRequired.length = 0

    const designateRow = wf.transitions.find((r) => r.on.id === "designate")!
    expect(designateRow.requires).toHaveLength(1)

    const app = createProject({ rfi: wf })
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
    const multiApp = createProject({
      rfi: requestForInformation({
        specialists: {
          ...specialists,
          "specialist:fire": "fire",
        },
        requiredReplies: ["structural", "fire"],
      }),
    })
    multiApp.create("rfi", "rfi-multi", emptyRfi)

    // MEP reply alone fails BOTH parameterized discipline rules ("structural" and "fire").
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

    // Structural reply passes structural rule and leaves only fire failing.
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

    // Fire reply unblocks rev-A designation and closing.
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

    // Reopening for rev-B requires fresh structural and fire replies on rev-B while preserving rev-A answer.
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
