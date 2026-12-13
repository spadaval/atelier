// Focused domain tests for Kiln, Localization, and Construction revision/role accuracy.
import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import constructionProject, { specialistDisciplines } from "./examples/construction/atelier.ts"
import { hasStructuralReply, rfi as baseRfi, RfiData } from "./examples/construction/site.ts"
import kilnProject from "./examples/kiln/atelier.ts"
import {
  assessQuestionFitness,
  DesignQuestionData,
  ShipData,
  shipRevision,
} from "./examples/kiln/drydock.ts"
import localizationProject from "./examples/localization/atelier.ts"
import {
  fingerprint,
  TranslationData,
  translationFreshness,
} from "./examples/localization/catalog.ts"
import { createProject } from "./workflow.ts"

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
    const kilnSrc = readFileSync(join(import.meta.dir, "examples/kiln/drydock.ts"), "utf8")
    const locSrc = readFileSync(join(import.meta.dir, "examples/localization/catalog.ts"), "utf8")
    for (const src of [kilnSrc, locSrc]) {
      expect(src).not.toContain("Math.imul")
      expect(src).not.toContain("0x811c9dc5")
      expect(src).not.toContain("shortDigest")
    }
  })
})

describe("Construction actor-to-discipline binding", () => {
  const emptyRfi = {
    title: "Beam penetration clearance",
    drawingRevision: "rev-A",
    replies: [],
    designatedReplyId: null,
    designatedForRevision: null,
    designatedBy: null,
    designationNote: null,
    officialAnswers: [],
  }

  test('specialist:mep replying with discipline "structural" cannot satisfy the structural rule, while actual structural specialist unblocks designation', () => {
    const app = createProject(constructionProject)
    app.create("rfi", "rfi-1", emptyRfi)

    // specialist:mep attempting to claim discipline "structural" is refused by actor mapping.
    const spoofedReply = app.run("rfi-1", "reply", "specialist:mep", {
      discipline: "structural",
      body: "Claiming structural approval from MEP actor.",
    })
    expect(spoofedReply.ok).toBe(false)
    expect(spoofedReply.reasons[0]).toContain('mapped to discipline "mep"')
    expect(app.read(RfiData, "rfi-1")!.data.replies).toHaveLength(0)

    // Unmapped specialist cannot spoof structural either.
    const unmappedReply = app.run("rfi-1", "reply", "specialist:plumbing", {
      discipline: "structural",
      body: "Unmapped actor claiming structural.",
    })
    expect(unmappedReply.ok).toBe(false)
    expect(unmappedReply.reasons[0]).toContain("not mapped")

    // Legitimate MEP reply succeeds, but designation remains blocked without structural specialist.
    const mepReply = app.run("rfi-1", "reply", "specialist:mep", {
      discipline: "mep",
      body: "Need 200mm duct sleeve through beam B4.",
    })
    expect(mepReply.ok).toBe(true)

    const blockedDesignate = app.run("rfi-1", "designate", "manager:pat", {
      replyId: "reply-1",
      note: "Trying to designate with MEP-only reply.",
    })
    expect(blockedDesignate.ok).toBe(false)
    expect(blockedDesignate.reasons[0]).toContain('"structural"')

    // Actual mapped structural specialist replies and unblocks designation.
    const structuralReply = app.run("rfi-1", "reply", "specialist:structural", {
      discipline: "structural",
      body: "Approved with 12mm collar plate.",
    })
    expect(structuralReply.ok).toBe(true)

    const designated = app.run("rfi-1", "designate", "manager:pat", {
      replyId: "reply-2",
      note: "Proceed with 12mm collar plate.",
    })
    expect(designated.ok).toBe(true)

    const closed = app.run("rfi-1", "close", "manager:pat")
    expect(closed.ok).toBe(true)
    expect(closed.toStatus).toBe("closed")
  })

  test('hasStructuralReply refuses designation even if a pre-existing reply has specialist:mep with discipline "structural"', () => {
    // Compose only hasStructuralReply (without reply-time actorMatchesDiscipline) to prove
    // the structural rule itself binds discipline to the project's actor mapping.
    const designateOnly = createProject({
      rfi: {
        ...baseRfi,
        transitions: {
          ...baseRfi.transitions,
          designate: {
            ...baseRfi.transitions.designate,
            requires: [
              ...baseRfi.transitions.designate.requires,
              hasStructuralReply(specialistDisciplines),
            ],
          },
        },
      },
    })
    designateOnly.create("rfi", "rfi-pre", emptyRfi)

    // Reply succeeds on the workflow without reply-time validation, recording specialist:mep + "structural".
    const reply = designateOnly.run("rfi-pre", "reply", "specialist:mep", {
      discipline: "structural",
      body: "Mislabeled structural reply from MEP actor.",
    })
    expect(reply.ok).toBe(true)

    // Designation MUST still be refused because specialist:mep is mapped to "mep", not "structural".
    const refused = designateOnly.run("rfi-pre", "designate", "manager:pat", {
      replyId: "reply-1",
      note: "Should not pass structural rule.",
    })
    expect(refused.ok).toBe(false)
    expect(refused.reasons[0]).toContain('mapped "structural" specialist')

    // Actual structural specialist still unblocks designation.
    expect(
      designateOnly.run("rfi-pre", "reply", "specialist:structural", {
        discipline: "structural",
        body: "Verified beam capacity.",
      }).ok,
    ).toBe(true)
    expect(
      designateOnly.run("rfi-pre", "designate", "manager:pat", {
        replyId: "reply-2",
        note: "Verified by mapped structural specialist.",
      }).ok,
    ).toBe(true)
  })

  test("ordinary base rfi remains usable without the extra structural prerequisite", () => {
    const base = createProject({ rfi: baseRfi })
    base.create("rfi", "rfi-ordinary", emptyRfi)

    expect(
      base.run("rfi-ordinary", "reply", "specialist:mep", {
        discipline: "mep",
        body: "Route duct 50mm lower.",
      }).ok,
    ).toBe(true)

    const designated = base.run("rfi-ordinary", "designate", "manager:pat", {
      replyId: "reply-1",
      note: "Ordinary RFI closes without extra structural prerequisite.",
    })
    expect(designated.ok).toBe(true)
    expect(base.run("rfi-ordinary", "close", "manager:pat").ok).toBe(true)
  })
})
