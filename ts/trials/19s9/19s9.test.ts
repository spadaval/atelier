// Automated test suite for atelier-19s9.
// Exercises the compiled standalone CLI (`atelier-trial`) outside the source
// tree across BOTH the programmable-workflow and fixed-lifecycle designs:
//   - External strict `tsc --noEmit` typechecks against public imports only
//   - Deferred finding atelier-u3i8/1-goo8.4 (`approved-review-fresh` on both engines)
//   - Bug record + failing/passing regression test + squash + Git-only recovery
//   - atelier-lbf7 rewrite replay (explicit-unbatched, explicit-batched, derived-links, naive-siblings)
//   - Delivery trial (competing claims, stale approval, revision loop, grouped delivery & asset fitness)
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { ActionOffer } from "../engines/types.ts"
import { CompiledTrialCli } from "../runner/cli-harness.ts"
import { TrialRepo } from "../runner/git-fixture.ts"
import type { DesignKind } from "../runtime/loader.ts"
import { itemYamlPath, serializeYaml } from "../runtime/records.ts"
import { runBugFixTrial } from "./bug-fix.ts"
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
    expect(metaOnlyActions.json?.actions.find((a) => a.action === "submit")?.allowed).toBe(false)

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

describe.each(DESIGNS)("bug record with fix and Git-only squash recovery (%s design)", (design) => {
  test("fails before fix, passes after fix, lands together in squash commit, and traces via Git alone", () => {
    const { outcome, details } = runBugFixTrial(cli, design)
    expect(outcome.passed).toBe(true)
    expect(details.beforeFixExitCode).not.toBe(0)
    expect(details.afterFixExitCode).toBe(0)
    expect(details.remoteBranchDeleted).toBe(true)
    expect(details.gitOnlyRecovered.squashCommitFromLog).toBe(details.squashCommit)
    expect(details.gitOnlyRecovered.filesInSameChangeset).toContain(".atelier/items/bug-01.yaml")
    expect(details.gitOnlyRecovered.filesInSameChangeset).toContain("src/window.ts")
    expect(details.gitOnlyRecovered.filesInSameChangeset).toContain("test/window.test.ts")
    expect(details.gitOnlyRecovered.reviewedCommit).toBe(details.reviewedCommit)
    expect(details.gitOnlyRecovered.fixDiffIncludesLeq).toBe(true)
    expect(details.gitOnlyRecovered.originalCommitObjectReachableAfterSquash).toBe(false)
  })
})

describe.each(DESIGNS)("atelier-lbf7 rewrite replay (%s design)", (design) => {
  test("compares explicit-unbatched, explicit-batched, derived-links, and naive-siblings under protected base", () => {
    const unbatched = runRewriteReplay(cli, design, "explicit-unbatched")
    const batched = runRewriteReplay(cli, design, "explicit-batched")
    const derived = runRewriteReplay(cli, design, "derived-links")
    const naive = runRewriteReplay(cli, design, "naive-siblings")

    for (const r of [unbatched, batched, derived, naive]) {
      expect(r.outcome.passed).toBe(true)
      expect(r.details.directMasterPushRefused).toBe(true)
    }

    // Explicit strategies require administrative edits and trigger a real merge conflict on atelier-svrd.yaml.
    expect(unbatched.details.administrativeEdits).toBe(4)
    expect(unbatched.details.merges).toBe(10)
    expect(unbatched.details.conflicts).toBe(1)

    expect(batched.details.administrativeEdits).toBe(4)
    expect(batched.details.merges).toBe(3)
    expect(batched.details.conflicts).toBe(1)

    // Derived links eliminate ALL administrative edits and conflicts while preserving exact blockers & reasons.
    expect(derived.details.administrativeEdits).toBe(0)
    expect(derived.details.merges).toBe(3)
    expect(derived.details.conflicts).toBe(0)
    expect(derived.details.falsePositiveBlockers).toBe(0)
    expect(derived.details.checks.every((c) => c.exactMatch)).toBe(true)

    // Round-cap ruling contrast: programmable enforces `rule` action; fixed refuses unknown action.
    if (design === "programmable") {
      expect(derived.details.roundCapRulingSupported).toBe(true)
    } else {
      expect(derived.details.roundCapRulingSupported).toBe(false)
      expect(derived.details.roundCapRefusalReason).toContain('unknown action "rule"')
    }

    // Naive sibling rule falsely blocks cutover atelier-k2if on post-cutover follow-up atelier-zmho.
    expect(naive.details.falsePositiveBlockers).toBeGreaterThanOrEqual(2)
    const finalK2if = naive.details.checks.find((c) => c.event === "after-e4-prereqs-done" && c.itemId === "atelier-k2if")
    expect(finalK2if?.falsePositives).toContain("atelier-zmho")
  }, 45_000)
})

describe.each(DESIGNS)("delivery trial (%s design)", (design) => {
  test("exercises competing claims, stale approval, requested revision, squash recovery, and grouped delivery contrast", () => {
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

    if (design === "programmable") {
      expect(summary.groupedDeliverySingleCommit).toBe(true)
      expect(summary.assetDriftSurfacedOnDoneItem).toBe(true)
      expect(summary.groupedDeliveryMissingActions).toEqual([])
    } else {
      expect(summary.groupedDeliverySingleCommit).toBe(false)
      expect(summary.assetDriftSurfacedOnDoneItem).toBe(false)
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
