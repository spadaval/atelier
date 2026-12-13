#!/usr/bin/env bun
// Single-command runner for atelier-19s9:
//   bun ts/trials/19s9/run.ts [--json]
//
// Compiles the standalone `atelier-trial` binary outside the source tree,
// typechecks all external fixtures strictly against public imports, and runs:
//   1. Bug record + failing/passing regression test + squash + Git-only reviewed-content verification
//   2. atelier-lbf7 rewrite replay (explicit-unbatched, explicit-batched, derived-links, naive-siblings)
//   3. Delivery trials (competing claims, stale-approval refusal for 1-goo8.4, revision loop,
//      grouped delivery with fair fixed batched fallback, and post-delivery asset reverification)
// on BOTH the programmable-workflow and fixed-lifecycle designs.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import {
  type TrialReport,
  type TypecheckOutcome,
  type VariantOutcome,
  formatTrialReport,
} from "../runner/contract.ts"
import { CompiledTrialCli } from "../runner/cli-harness.ts"
import { typecheckExternalFixture } from "../runner/typecheck.ts"
import type { DesignKind } from "../runtime/loader.ts"
import { type BugFixRecoveryDetails, runBugFixTrial } from "./bug-fix.ts"
import { type DeliveryTrialSummary, runDeliveryTrials } from "./delivery.ts"
import { type ReplayStrategy, type RewriteReplayDetails, runRewriteReplay } from "./rewrite-replay.ts"

const EXAMPLES_DIR = join(import.meta.dir, "examples")
const readExample = (rel: string) => readFileSync(join(EXAMPLES_DIR, rel), "utf8")
const BLOCKERS_SOURCE = readExample("rules/blockers.ts")

export function run19s9Typechecks(): readonly TypecheckOutcome[] {
  const cases: readonly { name: string; entry: string }[] = [
    { name: "programmable/derived-blockers", entry: "programmable-derived.ts" },
    { name: "fixed/derived-blockers", entry: "fixed-derived.ts" },
    { name: "programmable/naive-siblings", entry: "programmable-naive-siblings.ts" },
    { name: "fixed/naive-siblings", entry: "fixed-naive-siblings.ts" },
    { name: "programmable/grouped-delivery", entry: "programmable-grouped-delivery.ts" },
  ]
  return cases.map((c) =>
    typecheckExternalFixture({
      name: c.name,
      files: {
        "atelier.ts": readExample(c.entry),
        "rules/blockers.ts": BLOCKERS_SOURCE,
      },
    }),
  )
}

export interface Full19s9Report extends TrialReport {
  readonly bugRecovery: readonly BugFixRecoveryDetails[]
  readonly rewriteComparison: readonly RewriteReplayDetails[]
  readonly deliveryContrast: readonly DeliveryTrialSummary[]
}

const DESIGNS: readonly DesignKind[] = ["programmable", "fixed"]
const STRATEGIES: readonly ReplayStrategy[] = [
  "explicit-unbatched",
  "explicit-batched",
  "derived-links",
  "naive-siblings",
]

export function run19s9Trial(): Full19s9Report {
  const typechecks = run19s9Typechecks()
  const cli = CompiledTrialCli.build()
  const variants: VariantOutcome[] = []
  const bugRecovery: BugFixRecoveryDetails[] = []
  const rewriteComparison: RewriteReplayDetails[] = []
  const deliveryContrast: DeliveryTrialSummary[] = []

  try {
    for (const design of DESIGNS) {
      const bug = runBugFixTrial(cli, design)
      variants.push(bug.outcome)
      bugRecovery.push(bug.details)

      for (const strategy of STRATEGIES) {
        const replay = runRewriteReplay(cli, design, strategy)
        variants.push(replay.outcome)
        rewriteComparison.push(replay.details)
      }

      const deliv = runDeliveryTrials(cli, design)
      variants.push(...deliv.outcomes)
      deliveryContrast.push(deliv.summary)
    }

    return {
      trialId: "atelier-19s9",
      binaryPath: cli.binaryPath,
      typechecks,
      variants,
      bugRecovery,
      rewriteComparison,
      deliveryContrast,
      simulated: [
        "Protected base & non-fast-forward branch protection are simulated by a local bare-repo `hooks/pre-receive` script in a disposable repository; live forge rulesets and branch-protection settings are not queried or verified here.",
        "Actor identity (`--actor agent:impl`, `agent:rev`, `lead:lbf7`) is caller-supplied rather than forge-authenticated (identity spoofing limits remain tracked in atelier-kmb9).",
        "Squash merges run locally via `atelier-trial act <id> merge --squash` + `git push origin master` + `git push origin --delete <id>`, without live forge PR API calls, remote CI status gates, or reliance on any forge-retained PR refs.",
        "Human interruption counts in the rewrite replay are modeled scripted estimates, not observed live human actions; local fetches observe only the latest fetched accepted base and say nothing about un-fetched remote commits.",
        "No live pushes to real trial repositories and no external synchronization service or SQLite cache are used.",
      ],
    }
  } finally {
    cli.dispose()
  }
}

function format19s9Summary(report: Full19s9Report): string {
  const lines: string[] = [formatTrialReport(report), "", "=== Rewrite Replay Comparison (atelier-lbf7 subset) ==="]
  lines.push(
    "design | strategy | newItems | adminEdits | coordMerges | landMerges | gitBaseMerges | gitReplayWrites | conflicts | falsePos | modeledHumanInt(est) | roundCapAction",
  )
  for (const r of report.rewriteComparison) {
    lines.push(
      `${r.design} | ${r.strategy} | ${r.coordinationNewItems} | ${r.administrativeEdits} | ${r.coordinationMerges} | ${r.itemLandingMerges} | ${r.observedProtectedBaseMerges} | ${r.observedTotalReplayRecordWrites} | ${r.conflicts} | ${r.falsePositiveBlockers} | ${r.modeledHumanInterruptions} | ${r.roundCapRulingSupported}`,
    )
  }
  lines.push("", "=== Delivery Contrast (programmable vs fixed) ===")
  for (const d of report.deliveryContrast) {
    lines.push(
      `${d.design}: staleMergeRefused=${d.staleApprovalMergeRefused}, rewrittenRefused=${d.rewrittenHistoryMergeRefused}, squashRounds=${d.squashRecoveredRounds}, reviewedContentVerified=${d.squashReviewedContentVerified}, groupedSingleCommit=${d.groupedDeliverySingleCommit}, deliverAction=${d.groupedDeliveryActionSupported}, manualPreMergeCommit=${d.groupedDeliveryManualPreMergeCommit}, reverifyD2AndD3=${d.assetReverifyPublishedAndDetectedD3}, openBranchDrift=${d.assetDriftDetectedWithOpenDecisionBranch}, missingActions=[${d.groupedDeliveryMissingActions.join(", ")}]`,
    )
  }
  return lines.join("\n")
}

if (import.meta.main) {
  const jsonMode = Bun.argv.includes("--json")
  const report = run19s9Trial()
  console.log(jsonMode ? JSON.stringify(report, null, 2) : format19s9Summary(report))
  const allPassed = report.typechecks.every((t) => t.ok) && report.variants.every((v) => v.passed)
  process.exit(allPassed ? 0 : 1)
}
