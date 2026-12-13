// Automated test suite for atelier-19s9.
// Exercises the compiled standalone CLI (`atelier-trial`) outside the source
// tree across BOTH the programmable-workflow and fixed-lifecycle designs:
//   - External strict `tsc --noEmit` typechecks against public imports only
//   - Deferred finding atelier-u3i8/1-goo8.4 (`approved-review-fresh` on both engines)
//   - Bug record + failing/passing regression test + squash + Git-only reviewed-content verification
//   - Negative checks proving missing or tampered reviewed content fails fresh-clone verification
//   - atelier-lbf7 rewrite replay with Git-measured merge & write totals
//   - Delivery trial (competing claims, stale approval, revision loop, fair batched fixed fallback,
//     and end-to-end post-delivery asset reverification across D2, D3, and open decision branches)
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { ActionOffer } from "../engines/types.ts"
import { CompiledTrialCli } from "../runner/cli-harness.ts"
import { TrialRepo } from "../runner/git-fixture.ts"
import type { DesignKind } from "../runtime/loader.ts"
import { itemYamlPath, serializeYaml } from "../runtime/records.ts"
import { runBugFixTrial, verifyReviewedContentAfterSquash } from "./bug-fix.ts"
import { runDeliveryTrials } from "./delivery.ts"
import { runRewriteReplay } from "./rewrite-replay.ts"
import { run19s9Trial, run19s9Typechecks } from "./run.ts"

const EXAMPLES_DIR = join(import.meta.dir, "examples")
const readExample = (rel: string) => readFileSync(join(EXAMPLES_DIR, rel), "utf8")
const DESIGNS: readonly DesignKind[] = ["programmable", "fixed"]

let cli: CompiledTrialCli
const repos: TrialRepo[] = []

beforeAll(() => {
  cli = CompiledTrialCli.build()
})

afterAll(() => {
  cli?.dispose()
  for (const r of repos) r.dispose()
})

describe("external fixture typechecking for atelier-19s9", () => {
  test("all five 19s9 consuming fixtures typecheck cleanly against public imports only", () => {
    const results = run19s9Typechecks()
    expect(results.length).toBe(5)
    for (const r of results) {
      expect({ fixture: r.fixtureName, ok: r.ok, diagnostics: r.diagnostics }).toEqual({
        fixture: r.fixtureName,
        ok: true,
        diagnostics: "",
      })
    }
  })
})

describe.each(DESIGNS)("deferred finding atelier-u3i8/1-goo8.4 (%s design)", (design) => {
  test("approved-review-fresh allows .atelier-only follow-up commits, refuses unreviewed code edits, and lets implementer re-submit", () => {
    const ITEM_ID = "stale-probe"
    const IMPL = "agent:impl"
    const REV = "agent:rev"
    const repo = TrialRepo.create(`19s9-goo84-${design}`, {
      "atelier.ts": readExample(`${design}-derived.ts`),
      "rules/blockers.ts": readExample("rules/blockers.ts"),
      "src/app.ts": "export const v = 1\n",
      [itemYamlPath(ITEM_ID)]: serializeYaml({
        id: ITEM_ID,
        kind: "change",
        stage: "open",
        title: "Probe stale approval enforcement",
        goal: "Verify approved-review-fresh blocks unreviewed post-approval code edits.",
      }),
    })
    repos.push(repo)

    const impl = repo.clone("impl")
    const rev = repo.clone("rev")
    cli.exec(impl.dir, ["trust"], { json: true })
    cli.exec(rev.dir, ["trust"], { json: true })

    // Claim -> edit -> submit -> approve.
    expect(cli.exec(impl.dir, ["act", ITEM_ID, "claim"], { actor: IMPL, engine: design, json: true }).code).toBe(0)
    impl.commit({ "src/app.ts": "export const v = 2\n" }, "Update v to 2")
    expect(
      cli.exec(impl.dir, ["act", ITEM_ID, "submit", "--input", JSON.stringify({ summary: "Bump v to 2." })], {
        actor: IMPL,
        engine: design,
        json: true,
      }).code,
    ).toBe(0)
    impl.push(ITEM_ID)

    rev.fetch()
    const head1 = cli.exec<{ change: { headCommit: string } }>(rev.dir, ["actions", ITEM_ID], {
      actor: REV,
      engine: design,
      json: true,
    }).json!.change.headCommit
    expect(
      cli.exec(
        rev.dir,
        [
          "act",
          ITEM_ID,
          "review",
          "--input",
          JSON.stringify({
            commit: head1,
            verdict: "approve",
            checked: ["Read src/app.ts"],
            rationale: "v=2 matches goal.",
            omissions: ["none"],
          }),
        ],
        { actor: REV, engine: design, json: true },
      ).code,
    ).toBe(0)
    rev.push(ITEM_ID)

    // A record-only (.atelier/) commit after approval does NOT make the approval stale.
    impl.fetch()
    impl.gitText("checkout", "-q", ITEM_ID)
    impl.gitText("merge", "--ff-only", "-q", `origin/${ITEM_ID}`)
    impl.commit({ [`.atelier/items/${ITEM_ID}/notes.yaml`]: "note: metadata only\n" }, "Add metadata note under .atelier/")
    const metaOnlyActions = cli.exec<{
      change: { codePathsSinceReview?: string[]; pathsSinceReview?: string[] }
      actions: ActionOffer[]
    }>(impl.dir, ["actions", ITEM_ID], { actor: IMPL, engine: design, json: true })
    expect(metaOnlyActions.json?.change.codePathsSinceReview).toEqual([])
    expect(metaOnlyActions.json?.change.pathsSinceReview).toContain(`.atelier/items/${ITEM_ID}/notes.yaml`)
    expect(metaOnlyActions.json?.actions.find((a) => a.action === "merge")?.allowed).toBe(true)
    const submitOfferMeta = metaOnlyActions.json?.actions.find((a) => a.action === "submit")
    expect(submitOfferMeta?.allowed).toBe(false)
    expect(submitOfferMeta?.reasons.some((r) => r.includes("submit-needed"))).toBe(true)

    // An unreviewed code edit AFTER approval MUST refuse merge and unlock re-submit!
    impl.commit({ "src/app.ts": "export const v = 999\n" }, "Sneak unreviewed code edit")
    const afterCodeEdit = cli.exec<{
      change: { codePathsSinceReview?: string[]; reviewedCommitIsAncestor?: boolean }
      actions: ActionOffer[]
    }>(impl.dir, ["actions", ITEM_ID], { actor: IMPL, engine: design, json: true })
    expect(afterCodeEdit.json?.change.reviewedCommitIsAncestor).toBe(true)
    expect(afterCodeEdit.json?.change.codePathsSinceReview).toEqual(["src/app.ts"])
    const mergeOffer = afterCodeEdit.json?.actions.find((a) => a.action === "merge")
    expect(mergeOffer?.allowed).toBe(false)
    expect(mergeOffer?.reasons.some((r) => r.includes("approved-review-fresh") && r.includes("src/app.ts"))).toBe(true)
    expect(afterCodeEdit.json?.actions.find((a) => a.action === "submit")?.allowed).toBe(true)

    const baseBefore = impl.gitText("rev-parse", "origin/master")
    const refusedMerge = cli.exec<{ refused?: boolean; reasons?: string[] }>(impl.dir, ["act", ITEM_ID, "merge"], {
      actor: REV,
      engine: design,
      json: true,
    })
    expect(refusedMerge.code).toBe(1)
    expect(refusedMerge.json?.refused).toBe(true)
    expect(refusedMerge.json?.reasons?.some((r) => r.includes("approved-review-fresh") && r.includes("src/app.ts"))).toBe(true)
    expect(impl.gitText("rev-parse", "origin/master")).toBe(baseBefore)
  })
})

test.each(["edit", "move into records"])("reverify refuses a pending source change (%s)", (operation) => {
  const id = "item-compiler"
  const source = "src/compiler/emit.ts"
  const repo = TrialRepo.create("19s9-reverify", {
    "atelier.ts": readExample("programmable-grouped-delivery.ts"),
    "rules/blockers.ts": readExample("rules/blockers.ts"),
    [source]: "export const meshFormat = 'v2'\n",
    "assets/hull.spec.json": '{"coolingMw":60}\n',
    [itemYamlPath(id)]: serializeYaml({
      id, kind: "change", stage: "done", title: "Compile mesh v2",
      fields: { assetPath: "assets/hull.spec.json", verifiedAssetBlob: "previous" },
    }),
  })
  repos.push(repo)
  const reviewer = repo.clone("reviewer")
  const opts = { actor: "agent:rev", json: true }
  expect(cli.exec(reviewer.dir, ["trust"], opts).code).toBe(0)
  const offer = () => cli.exec<{ actions: ActionOffer[] }>(reviewer.dir, ["actions", id], opts)
    .json?.actions.find((a) => a.action === "reverify")
  expect(offer()?.allowed).toBe(true)
  const accepted = reviewer.head()
  reviewer.gitText("checkout", "-q", "-b", id)
  if (operation === "edit") {
    reviewer.commit({ [source]: "export const meshFormat = 'unreviewed'\n" }, "Change compiler")
  } else {
    reviewer.gitText("mv", source, ".atelier/emit.ts")
    reviewer.gitText("commit", "-qm", "Move compiler source into records")
  }
  const candidate = reviewer.head()
  const blocked = offer()
  const result = cli.exec<{ refused: boolean; reasons: string[] }>(
    reviewer.dir, ["act", id, "reverify", "--input", JSON.stringify({ verdict: "fit", rationale: "Checked 60 MW." })], opts,
  )
  expect(reviewer.gitText("rev-parse", "master")).toBe(accepted)
  expect(reviewer.gitText("rev-parse", id)).toBe(candidate)
  expect(blocked?.allowed).toBe(false)
  expect(result.code).toBe(1)
  expect(result.json?.refused).toBe(true)
  for (const reasons of [blocked?.reasons, result.json?.reasons]) {
    expect(reasons?.some((r) => r.includes("records-only") && r.includes(source))).toBe(true)
  }
})

describe.each(DESIGNS)("bug record with fix and Git-only squash recovery (%s design)", (design) => {
  test("fails before fix, passes after fix, lands together in squash commit, and verifies reviewed content via Git alone", () => {
    const { outcome, details } = runBugFixTrial(cli, design)
    expect(outcome.passed).toBe(true)
    expect(details.beforeFixExitCode).not.toBe(0)
    expect(details.afterFixExitCode).toBe(0)
    expect(details.remoteBranchDeleted).toBe(true)
    expect(details.gitOnlyRecovered.squashCommitFromLog).toBe(details.squashCommit)
    expect(details.gitOnlyRecovered.filesInSameChangeset).toContain(".atelier/items/bug-01.yaml")
    expect(details.gitOnlyRecovered.filesInSameChangeset).toContain("src/window.ts")
    expect(details.gitOnlyRecovered.filesInSameChangeset).toContain("test/window.test.ts")
    expect(details.gitOnlyRecovered.filesInSameChangeset).toContain(details.gitOnlyRecovered.reviewPatchFile)
    expect(details.gitOnlyRecovered.reviewedCommit).toBe(details.reviewedCommit)
    expect(details.gitOnlyRecovered.fixDiffIncludesLeq).toBe(true)
    expect(details.gitOnlyRecovered.reviewedContentVerifiedFromGit).toBe(true)
    expect(details.gitOnlyRecovered.patchMatchesSquashDiff).toBe(true)
    expect(details.gitOnlyRecovered.blobsMatched).toBe(true)
    expect(details.gitOnlyRecovered.reconstructedBlobsMatched).toBe(true)
  })
})

describe("post-squash reviewed-content verifier negative checks", () => {
  test("fails when persisted review patch is missing or squashed code diverges from reviewed codeBlobs", () => {
    const repo = TrialRepo.create("19s9-verify-neg", {
      "src/window.ts": "export const x = 1\n",
    })
    repos.push(repo)
    const c = repo.clone("c")
    const baseCommit = c.head()

    // Case 1: review sidecar omits patchFile & codeBlobs -> must FAIL!
    const missingCommit = c.commit(
      {
        "src/window.ts": "export const x = 2\n",
        [itemYamlPath("bug-missing")]: serializeYaml({
          id: "bug-missing",
          kind: "bug",
          stage: "done",
          title: "Missing snapshot",
          goal: "Prove missing reviewed content fails verification.",
          reviewedCommit: "1111111111111111111111111111111111111111",
          reviews: [
            {
              id: "1-1111111",
              round: 1,
              commit: "1111111111111111111111111111111111111111",
              reviewer: "agent:rev",
              verdict: "approve",
              file: ".atelier/items/bug-missing/reviews/1-1111111.yaml",
            },
          ],
        }),
        ".atelier/items/bug-missing/reviews/1-1111111.yaml": serializeYaml({
          id: "1-1111111",
          round: 1,
          commit: "1111111111111111111111111111111111111111",
          reviewer: "agent:rev",
          verdict: "approve",
          checked: ["Read diff"],
          rationale: "SHA only without reviewed content.",
          omissions: ["none"],
          createdAt: new Date().toISOString(),
        }),
      },
      "Squash with SHA-only review record",
    )
    const resMissing = verifyReviewedContentAfterSquash(c, "bug-missing", missingCommit)
    expect(resMissing.ok).toBe(false)
    expect(resMissing.errors.some((e) => e.includes("patchFile"))).toBe(true)
    expect(resMissing.errors.some((e) => e.includes("codeBlobs"))).toBe(true)

    // Case 2: squashed code blob was tampered with after review -> must FAIL!
    const reviewedBlob = c.gitText("rev-parse", `${missingCommit}:src/window.ts`)
    const patchText = c.git("diff", "--full-index", "--binary", `${baseCommit}..${missingCommit}`, "--", "src/window.ts").stdout
    const tamperedCommit = c.commit(
      {
        "src/window.ts": "export const x = 999 // tampered\n",
        [itemYamlPath("bug-tampered")]: serializeYaml({
          id: "bug-tampered",
          kind: "bug",
          stage: "done",
          title: "Tampered code",
          goal: "Prove tampered squashed code fails verification.",
          reviewedCommit: missingCommit,
          reviews: [
            {
              id: "1-2222222",
              round: 1,
              commit: missingCommit,
              reviewer: "agent:rev",
              verdict: "approve",
              file: ".atelier/items/bug-tampered/reviews/1-2222222.yaml",
            },
          ],
        }),
        ".atelier/items/bug-tampered/reviews/1-2222222.yaml": serializeYaml({
          id: "1-2222222",
          round: 1,
          commit: missingCommit,
          baseCommit,
          codeBlobs: { "src/window.ts": reviewedBlob },
          patchFile: ".atelier/items/bug-tampered/reviews/1-2222222.patch",
          reviewer: "agent:rev",
          verdict: "approve",
          checked: ["Read diff"],
          rationale: "Approved x=2.",
          omissions: ["none"],
          createdAt: new Date().toISOString(),
        }),
        ".atelier/items/bug-tampered/reviews/1-2222222.patch": patchText,
      },
      "Squash with tampered src/window.ts",
    )
    const resTampered = verifyReviewedContentAfterSquash(c, "bug-tampered", tamperedCommit)
    expect(resTampered.ok).toBe(false)
    expect(resTampered.blobsMatched).toBe(false)
    expect(resTampered.patchMatchesSquashDiff).toBe(false)
    expect(resTampered.errors.some((e) => e.includes("Blob mismatch for src/window.ts"))).toBe(true)
  })
})

describe("asset freshness unknown state when linked asset is missing on accepted base", () => {
  test("reverify refuses and reports freshness as unknown rather than still fit", () => {
    const ITEM_ID = "item-missing-asset"
    const repo = TrialRepo.create("19s9-asset-unknown", {
      "atelier.ts": readExample("programmable-grouped-delivery.ts"),
      "rules/blockers.ts": readExample("rules/blockers.ts"),
      [itemYamlPath(ITEM_ID)]: serializeYaml({
        id: ITEM_ID,
        kind: "change",
        stage: "done",
        title: "Delivered item whose linked asset was later removed",
        goal: "Report freshness as unknown if the asset disappears from the accepted base.",
        fields: {
          deliveryId: "deliv-removed",
          assetPath: "assets/removed.spec.json",
          verifiedAssetBlob: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          assetFitness: "fit",
        },
      }),
    })
    repos.push(repo)
    const c = repo.clone("c")
    cli.exec(c.dir, ["trust"], { json: true })

    const actDiscover = cli.exec<{ actions: ActionOffer[] }>(c.dir, ["actions", ITEM_ID], {
      actor: "agent:rev",
      engine: "programmable",
      json: true,
    })
    expect(actDiscover.code).toBe(0)
    const reverifyOffer = actDiscover.json?.actions.find((a) => a.action === "reverify")
    expect(reverifyOffer?.allowed).toBe(false)
    expect(reverifyOffer?.reasons.some((r) => r.includes("Asset freshness unknown"))).toBe(true)
    expect(reverifyOffer?.guidance.some((g) => g.includes("Asset freshness unknown"))).toBe(true)

    const actExec = cli.exec<{ refused?: boolean; reasons?: string[] }>(
      c.dir,
      ["act", ITEM_ID, "reverify", "--input", JSON.stringify({ verdict: "fit", rationale: "Should fail." })],
      { actor: "agent:rev", engine: "programmable", json: true },
    )
    expect(actExec.code).toBe(1)
    expect(actExec.json?.refused).toBe(true)
    expect(actExec.json?.reasons?.some((r) => r.includes("Asset freshness unknown"))).toBe(true)
  })
})

describe.each(DESIGNS)("atelier-lbf7 rewrite replay (%s design)", (design) => {
  test("compares explicit-unbatched, explicit-batched, derived-links, and naive-siblings with Git-verified totals", () => {
    const unbatched = runRewriteReplay(cli, design, "explicit-unbatched")
    const batched = runRewriteReplay(cli, design, "explicit-batched")
    const derived = runRewriteReplay(cli, design, "derived-links")
    const naive = runRewriteReplay(cli, design, "naive-siblings")

    for (const r of [unbatched, batched, derived, naive]) {
      expect(r.outcome.passed).toBe(true)
      expect(r.details.directMasterPushRefused).toBe(true)
      expect(r.details.itemLandingMerges).toBe(9)
      expect(r.details.itemLandingRecordWrites).toBe(9)
      expect(r.details.seedRecordWrites).toBe(6)
      expect(r.details.observedProtectedBaseMerges).toBe(r.details.coordinationMerges + r.details.itemLandingMerges)
      expect(r.outcome.metrics.merges).toBe(r.details.observedProtectedBaseMerges)
      expect(r.outcome.metrics.recordWrites).toBe(r.details.observedTotalReplayRecordWrites)
    }

    // Explicit strategies require administrative edits and trigger a real merge conflict on atelier-svrd.yaml.
    expect(unbatched.details.administrativeEdits).toBe(4)
    expect(unbatched.details.coordinationMerges).toBe(10)
    expect(unbatched.details.observedProtectedBaseMerges).toBe(19)
    expect(unbatched.details.observedTotalReplayRecordWrites).toBe(20)
    expect(unbatched.details.conflicts).toBe(1)

    expect(batched.details.administrativeEdits).toBe(4)
    expect(batched.details.coordinationMerges).toBe(3)
    expect(batched.details.observedProtectedBaseMerges).toBe(12)
    expect(batched.details.observedTotalReplayRecordWrites).toBe(20)
    expect(batched.details.conflicts).toBe(1)

    // Derived links eliminate ALL administrative edits and conflicts while preserving exact blockers & reasons.
    expect(derived.details.administrativeEdits).toBe(0)
    expect(derived.details.coordinationMerges).toBe(3)
    expect(derived.details.observedProtectedBaseMerges).toBe(12)
    expect(derived.details.conflicts).toBe(0)
    expect(derived.details.falsePositiveBlockers).toBe(0)
    expect(derived.details.checks.every((c) => c.exactMatch)).toBe(true)

    // Round-cap ruling contrast: programmable enforces `rule` action; fixed refuses unknown action.
    if (design === "programmable") {
      expect(derived.details.roundCapRulingSupported).toBe(true)
      expect(derived.details.roundCapRuleWrites).toBe(1)
      expect(derived.details.observedTotalReplayRecordWrites).toBe(16)
    } else {
      expect(derived.details.roundCapRulingSupported).toBe(false)
      expect(derived.details.roundCapRuleWrites).toBe(0)
      expect(derived.details.observedTotalReplayRecordWrites).toBe(15)
      expect(derived.details.roundCapRefusalReason).toContain('unknown action "rule"')
    }

    // Naive sibling rule falsely blocks cutover atelier-k2if on post-cutover follow-up atelier-zmho.
    expect(naive.details.observedProtectedBaseMerges).toBe(12)
    expect(naive.details.observedTotalReplayRecordWrites).toBe(18)
    expect(naive.details.falsePositiveBlockers).toBeGreaterThanOrEqual(2)
    const finalK2if = naive.details.checks.find((c) => c.event === "after-e4-prereqs-done" && c.itemId === "atelier-k2if")
    expect(finalK2if?.falsePositives).toContain("atelier-zmho")
  }, 45_000)
})

describe.each(DESIGNS)("delivery trial (%s design)", (design) => {
  test("exercises competing claims, stale approval, requested revision, squash verification, fair batched fixed fallback, and reverification", () => {
    const { outcomes, summary } = runDeliveryTrials(cli, design)
    expect(outcomes.length).toBe(3)
    for (const o of outcomes) {
      expect({ design: o.design, variant: o.variant, passed: o.passed }).toEqual({
        design: o.design,
        variant: o.variant,
        passed: true,
      })
    }
    expect(summary.competingClaimWinner).toBe("agent:impl-a")
    expect(summary.loserPushRefused).toBe(true)
    expect(summary.loserForcePushRefused).toBe(true)
    expect(summary.loserDivergenceRefusedAct).toBe(true)
    expect(summary.loserRecoveredCleanly).toBe(true)
    expect(summary.staleApprovalMergeRefused).toBe(true)
    expect(summary.rewrittenHistoryMergeRefused).toBe(true)
    expect(summary.requestedRevisionRecorded).toBe(true)
    expect(summary.squashRecoveredRounds).toBe(3)
    expect(summary.squashReviewedContentVerified).toBe(true)

    // Both designs land D1 in ONE squash commit / ONE protected-base merge (Finding 1-3wr3.2)!
    expect(summary.groupedDeliverySingleCommit).toBe(true)
    expect(summary.groupedDeliveryD1Merges).toBe(1)

    if (design === "programmable") {
      expect(summary.groupedDeliveryActionSupported).toBe(true)
      expect(summary.groupedDeliveryManualPreMergeCommit).toBe(false)
      expect(summary.assetDriftSurfacedOnDoneItem).toBe(true)
      expect(summary.assetReverifyPublishedAndDetectedD3).toBe(true)
      expect(summary.assetDriftDetectedWithOpenDecisionBranch).toBe(true)
      expect(summary.groupedDeliveryMissingActions).toEqual([])
    } else {
      expect(summary.groupedDeliveryActionSupported).toBe(false)
      expect(summary.groupedDeliveryManualPreMergeCommit).toBe(true)
      expect(summary.assetDriftSurfacedOnDoneItem).toBe(false)
      expect(summary.assetReverifyPublishedAndDetectedD3).toBe(false)
      expect(summary.assetDriftDetectedWithOpenDecisionBranch).toBe(false)
      expect(summary.groupedDeliveryMissingActions).toEqual(["deliver", "reverify"])
      expect(summary.groupedDeliveryExtraManualSteps.length).toBeGreaterThanOrEqual(2)
    }
  }, 45_000)
})

describe("single-command 19s9 runner end-to-end", () => {
  test("run19s9Trial() passes all typechecks and all 16 design/scenario variants", () => {
    const report = run19s9Trial()
    expect(report.typechecks.every((t) => t.ok)).toBe(true)
    expect(report.variants.length).toBe(16)
    for (const v of report.variants) {
      expect({ design: v.design, variant: v.variant, passed: v.passed }).toEqual({
        design: v.design,
        variant: v.variant,
        passed: true,
      })
    }
  }, 120_000)
})
