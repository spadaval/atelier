// Automated tests for trial `atelier-ygil`:
// - External strict `tsc --noEmit` typechecks (positive + negative) against public SDK imports only
// - ADE deep-link codec round-trips
// - Routing error vs missing capability contrast
// - End-to-end verification of all 6 projects (programmable vs fixed, changed rules,
//   refused/stale actions, Drydock linked asset vs project-defined ship, grouped delivery)
//   and the full Attention trial (real Atelier Desk + compiled CLI + disposable Kiln ADE
//   + Git-only agent recovery without ADE).
import { describe, expect, test } from "bun:test"
import { typecheckExternalFixture } from "../runner/typecheck.ts"
import { buildAdeDeepLink, parseAdeUrl } from "./kiln-ade.ts"
import { formatYgilReport, runAllExternalTypechecks, runYgilTrial } from "./run.ts"

describe("external fixture typechecking for all six projects", () => {
  test(
    "all 20 consuming examples typecheck cleanly outside the source tree against public imports only",
    () => {
      const outcomes = runAllExternalTypechecks()
      expect(outcomes).toHaveLength(20)
      for (const tc of outcomes) {
        expect(tc.ok, `${tc.fixtureName} failed typecheck:\n${tc.diagnostics}`).toBe(true)
      }
    },
    30_000,
  )

  test("negative external typechecks reject private imports and malformed decision/project definitions", () => {
    const badPrivateImport = typecheckExternalFixture({
      name: "neg-private-runtime-import",
      files: {
        "atelier.ts": `import { loadPolicy } from "../runtime/loader.ts"\nexport default loadPolicy\n`,
      },
    })
    expect(badPrivateImport.ok).toBe(false)

    const badDecisionMissingDecideBy = typecheckExternalFixture({
      name: "neg-decision-missing-decideBy",
      files: {
        "atelier.ts": `import { decision } from "@atelier/workflow"
export default decision({
  kind: "translation",
  subject: () => ({ rev: "1" }),
  revision: (s) => s.rev,
})
`,
      },
    })
    expect(badDecisionMissingDecideBy.ok).toBe(false)

    const badGithubCheckArg = typecheckExternalFixture({
      name: "neg-github-check-bad-paths",
      files: {
        "atelier.ts": `import { engineering } from "@atelier/engineering"
import { requireCheck } from "@atelier/github"
export default engineering({
  mergeRules: { add: [requireCheck("ts", { paths: "ts/**" })] },
})
`,
      },
    })
    expect(badGithubCheckArg.ok).toBe(false)
  })
})

describe("disposable Kiln ADE URL codec", () => {
  test("round-trips Kiln ADE deep links matching packages/ade/src/ade-url.ts", () => {
    const url = buildAdeDeepLink("http://127.0.0.1:4173", {
      experience: "drydock",
      perspective: "stage",
      target: "lance",
      stageMode: "review",
      part: "cooling-loop",
      flag: "FLG-lance-cooling",
      proposal: "ship-16ee553c9ffd10de",
    })
    expect(url).toBe(
      "http://127.0.0.1:4173/drydock/stage?target=lance&mode=review&part=cooling-loop&flag=FLG-lance-cooling&proposal=ship-16ee553c9ffd10de",
    )
    const parsed = parseAdeUrl(url)
    expect(parsed).toEqual({
      experience: "drydock",
      perspective: "stage",
      target: "lance",
      stageMode: "review",
      part: "cooling-loop",
      flag: "FLG-lance-cooling",
      proposal: "ship-16ee553c9ffd10de",
    })
  })
})

describe("single-command trial runner end-to-end (six projects + attention trial)", () => {
  test(
    "exercises all six projects (programmable vs fixed), Drydock variants, routing vs capability, and the attention trial",
    async () => {
      const report = await runYgilTrial()

      expect(report.typechecks.every((t) => t.ok)).toBe(true)
      expect(report.projects).toHaveLength(6)
      for (const p of report.projects) {
        expect(p.passed, `${p.project} failed`).toBe(true)
        // Every project must demonstrate at least one refused or stale action
        expect(p.programmableSteps.some((s) => !s.ok), `${p.project} had no refused step`).toBe(true)
      }

      // 1. Atelier itself: cutover file untouched, requiredFor vs all-siblings contrast, fixed matches
      const self = report.projects[0]!
      expect(self.highlights.k2ifFileUntouched).toBe(true)
      expect(self.highlights.requiredForBlockersBeforeMerge).toEqual(["atelier-6tem"])
      expect(self.highlights.requiredForBlockersAfter6temMerged).toEqual([])
      expect(self.highlights.allSiblingsBlockersAfter6temMerged).toEqual(["atelier-follow"])
      expect(self.highlights.fixedCutoverBlockersMatch).toEqual(["atelier-6tem"])

      // 2. Drydock: routing error vs missing capability, grouped delivery, linked asset vs project-defined ship
      const drydock = report.projects[1]!
      expect(drydock.highlights.routingErrorUnregisteredKind).toBe("routing-error")
      expect(drydock.highlights.routingErrorWrongAction).toBe("routing-error")
      expect(drydock.highlights.fixedMissingCapabilityDecide).toBe("missing-capability")
      expect(drydock.highlights.fixedMissingCapabilityShip).toBe("missing-capability")
      expect(drydock.highlights.unrelatedTasksUntouched).toBe(true)
      expect(drydock.highlights.groupedDeliveryStages).toEqual({
        "tsk-70": "done",
        "tsk-71": "done",
        "tsk-72": "open",
        "tsk-77": "open",
        "tsk-79": "open",
      })
      expect(drydock.highlights.nonStrictAllowedCertifyOnUnknown).toBe(true)
      expect(drydock.highlights.shipCertifiedAfterAudit).toBe(true)

      // 3. Journal: both paths from same r2 commit with distinct decision letter sidecars
      const journal = report.projects[2]!
      expect((journal.highlights.pathADecisionLetters as readonly string[]).length).toBe(2)
      expect((journal.highlights.pathBDecisionLetters as readonly string[]).length).toBe(3)
      expect(journal.fixedComparison.refusedOrMissing.some((r) => r.errorKind === "missing-capability")).toBe(true)

      // 4. Construction: prior official answers preserved across rev-A and rev-B
      const rfi = report.projects[3]!
      expect((rfi.highlights.priorOfficialAnswersPreserved as readonly unknown[]).length).toBe(2)
      expect(rfi.fixedComparison.refusedOrMissing.some((r) => r.action === "reopen" && r.errorKind === "missing-capability")).toBe(true)

      // 5. Localization: fr-FR edit leaves ja-JP fresh; shared source edit stales both; old judgments preserved
      const l10n = report.projects[4]!
      expect(l10n.highlights.afterFrEdit).toEqual({ frFR: "stale", jaJP: "fresh" })
      expect(l10n.highlights.afterSharedSourceEdit).toEqual({ frFR: "stale", jaJP: "stale" })
      expect(l10n.highlights.oldFrJudgmentsPreserved).toBe(2)

      // 6. Film: supervisor selects earlier take 3 while take 4 exists; zero media binaries in Git
      const film = report.projects[5]!
      expect(film.highlights.selectedTakeNumber).toBe(3)
      expect(film.highlights.latestTakeNumber).toBe(4)
      expect(film.highlights.selectedMediaUri).toBe("studio://sq03/sh042/take-003.exr")
      expect(film.highlights.mediaBinariesInGitCount).toBe(0)

      // Attention trial (unified inbox with real Atelier Desk + compiled CLI + disposable Kiln ADE)
      const attn = report.attention
      expect(attn.inboxInitial.map((i) => i.id).sort()).toEqual(["lance-cooling", "t-p9"])
      expect(attn.adeLinkOpened.parsed.target).toBe("lance")
      expect(attn.movedDraftPin.committed).toBe(false)
      expect(attn.lanceRaceRefusal.status).toBe(409)
      expect(attn.lanceRaceRefusal.conflict).toBe(true)
      expect(attn.lanceRaceRefusal.draftPreserved).toBe(true)
      expect(attn.lanceRaceRefusal.uncommittedPinsPreserved).toBe(true)
      expect(attn.lanceCliStaleRefusal.code).not.toBe(0)
      expect(attn.planRaceRefusal.status).toBe(409)
      expect(attn.planRaceRefusal.conflict).toBe(true)
      expect(attn.planRaceRefusal.draftPreserved).toBe(true)
      expect(attn.lanceDirectDecision.ok).toBe(true)
      expect(attn.lanceDirectDecision.channel).toBe("direct")
      expect(attn.lanceRelayedFollowup.ok).toBe(true)
      expect(attn.lanceRelayedFollowup.channel).toBe("relayed")
      expect(attn.lanceRelayedFollowup.relayedBy).toBe("agent:lead")
      expect(attn.planAuthorization.ok).toBe(true)
      expect(attn.localIdentitySpoofDemo.deskAcceptedLoopbackHeaderWithoutHumanProof).toBe(true)
      expect(attn.localIdentitySpoofDemo.cliAcceptedActorFlagWithoutHumanProof).toBe(true)
      expect(attn.interruptions.totalBundled).toBeLessThan(attn.interruptions.unbundledSeparateToolsEstimate)

      // Git-only agent recovery without ADE
      const rec = attn.agentRecoveryWithoutAde
      expect(rec.adeStoreAccessible).toBe(false)
      expect(rec.recovered.lanceQuestion.selectedChoice).toBe("approve-split-loop-with-cv204")
      expect(rec.recovered.lanceQuestion.channelsRecorded).toEqual(["direct", "relayed"])
      expect(rec.recovered.planAuthorization.direction).toContain("Reviewed revised t-p9 notes")
      expect(rec.invisibleWithoutAde.length).toBeGreaterThanOrEqual(3)
      expect(rec.uncertainties.authority.length).toBeGreaterThanOrEqual(2)
      expect(rec.uncertainties.evidence.length).toBeGreaterThanOrEqual(2)
      expect(rec.uncertainties.updateConflicts.length).toBeGreaterThanOrEqual(2)

      // Formatted output includes all sections cleanly
      const text = formatYgilReport(report)
      expect(text).toContain("20/20 PASS")
      expect(text).toContain("Attention Trial")
      expect(text).toContain("Simulated integrations:")
    },
    60_000,
  )
})
