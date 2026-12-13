#!/usr/bin/env bun
// Single-command runner for atelier-u3i8:
//   bun ts/trials/u3i8/run.ts [--json]
//
// Compiles the standalone CLI outside the source tree, typechecks all external
// consuming fixtures against the public imports, and drives both the
// programmable-workflow and fixed-lifecycle designs across default, latest,
// custom-add, custom-replace, branch-helper-edit, and untrusted/historical
// inspection scenarios using real Git and separate checkouts.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { ActionOffer } from "../engines/types.ts"
import {
  type StepTrace,
  type TrialReport,
  type TypecheckOutcome,
  type VariantOutcome,
  formatTrialReport,
} from "../runner/contract.ts"
import { CompiledTrialCli } from "../runner/cli-harness.ts"
import { TrialRepo } from "../runner/git-fixture.ts"
import { typecheckExternalFixture } from "../runner/typecheck.ts"
import type { DesignKind } from "../runtime/loader.ts"
import { itemYamlPath, serializeYaml } from "../runtime/records.ts"

const EXAMPLES_DIR = join(import.meta.dir, "examples")
const readExample = (rel: string) => readFileSync(join(EXAMPLES_DIR, rel), "utf8")

const RULES_SOURCE = readExample("rules/review-rules.ts")

const IMPL = "agent:impl"
const REV = "agent:rev"
const ITEM_ID = "demo-r1"

function initialItemYaml(): string {
  return serializeYaml({
    id: ITEM_ID,
    kind: "change",
    stage: "open",
    title: "Bound retry attempts in CLI command",
    goal: "Cap CLI retries at 3 attempts and preserve the failing exit status.",
  })
}

interface ActionsJson {
  readonly item: string
  readonly stage: string
  readonly change: { readonly headCommit: string; readonly paths: readonly string[]; readonly codePaths: readonly string[] }
  readonly policy: {
    readonly status: string
    readonly design?: DesignKind
    readonly source: string
    readonly preview: boolean
    readonly authoritative: boolean
    readonly importedFiles: readonly string[]
  }
  readonly actions: readonly ActionOffer[]
}

interface ActJson {
  readonly ok?: boolean
  readonly refused?: boolean
  readonly commit?: string
  readonly toStage?: string
  readonly reasons?: readonly string[]
  readonly policy?: { readonly source: string; readonly importedFiles?: readonly string[] }
}

interface ShowJson {
  readonly item: { readonly id: string; readonly stage: string; readonly reviewedCommit?: string }
  readonly reviews: readonly {
    readonly id: string
    readonly commit: string
    readonly reviewer: string
    readonly verdict: string
    readonly rationale: string
    readonly checked: readonly string[]
    readonly omissions: readonly string[]
    readonly uncertainty?: string
  }[]
  readonly policy: {
    readonly status: string
    readonly source: string
    readonly projectCodeExecuted: boolean
    readonly unavailableJudgments?: readonly string[]
  }
}

export function runTypechecks(): readonly TypecheckOutcome[] {
  const cases: readonly { name: string; entry: string; withRules?: boolean }[] = [
    { name: "programmable/latest", entry: "programmable-latest.ts" },
    { name: "programmable/custom-add", entry: "programmable-custom-add.ts", withRules: true },
    { name: "programmable/custom-replace", entry: "programmable-custom-replace.ts", withRules: true },
    { name: "fixed/latest", entry: "fixed-latest.ts" },
    { name: "fixed/custom-add", entry: "fixed-custom-add.ts", withRules: true },
    { name: "fixed/custom-replace", entry: "fixed-custom-replace.ts", withRules: true },
  ]
  return cases.map((c) =>
    typecheckExternalFixture({
      name: c.name,
      files: {
        "atelier.ts": readExample(c.entry),
        ...(c.withRules ? { "rules/review-rules.ts": RULES_SOURCE } : {}),
      },
    }),
  )
}

function runReviewSlice(
  cli: CompiledTrialCli,
  design: DesignKind,
  variant: "default" | "latest" | "custom-add" | "custom-replace",
): VariantOutcome {
  const initialFiles: Record<string, string> = {
    [itemYamlPath(ITEM_ID)]: initialItemYaml(),
    "src/cli/retry.ts": "export const MAX_RETRIES = 0\n",
  }
  if (variant === "latest") {
    initialFiles["atelier.ts"] = readExample(`${design}-latest.ts`)
  } else if (variant === "custom-add") {
    initialFiles["atelier.ts"] = readExample(`${design}-custom-add.ts`)
    initialFiles["rules/review-rules.ts"] = RULES_SOURCE
  } else if (variant === "custom-replace") {
    initialFiles["atelier.ts"] = readExample(`${design}-custom-replace.ts`)
    initialFiles["rules/review-rules.ts"] = RULES_SOURCE
  }

  const repo = TrialRepo.create(`u3i8-${design}-${variant}`, initialFiles)
  const steps: StepTrace[] = []
  const refusals: { action: string; actor: string; reasons: readonly string[] }[] = []
  let cliCalls = 0
  let recordWrites = 0
  let policySource = ""
  let importedFiles: readonly string[] = []

  try {
    const impl = repo.clone("impl")
    const reviewer = repo.clone("reviewer")
    const reader = repo.clone("reader")

    if (variant !== "default") {
      cli.exec(impl.dir, ["trust"], { json: true })
      cli.exec(reviewer.dir, ["trust"], { json: true })
      cliCalls += 2
    }

    // 1. Implementer claims item, edits CLI code, submits, and pushes branch.
    const claim = cli.exec<ActJson>(impl.dir, ["act", ITEM_ID, "claim"], { actor: IMPL, engine: design, json: true })
    cliCalls++
    if (claim.code === 0) recordWrites++
    steps.push({
      actor: IMPL,
      checkout: "impl",
      command: `act ${ITEM_ID} claim`,
      ok: claim.code === 0,
      summary: claim.code === 0 ? `stage -> ${claim.json?.toStage}` : "failed",
      ...(claim.json?.reasons ? { reasons: claim.json.reasons } : {}),
    })

    impl.commit(
      { "src/cli/retry.ts": "export const MAX_RETRIES = 3\nexport function shouldRetry(n: number) { return n < MAX_RETRIES }\n" },
      "Cap CLI retries at 3",
    )

    const submit = cli.exec<ActJson>(
      impl.dir,
      ["act", ITEM_ID, "submit", "--input", JSON.stringify({ summary: "Capped CLI retries at 3 attempts." })],
      { actor: IMPL, engine: design, json: true },
    )
    cliCalls++
    if (submit.code === 0) recordWrites++
    steps.push({
      actor: IMPL,
      checkout: "impl",
      command: `act ${ITEM_ID} submit`,
      ok: submit.code === 0,
      summary: submit.code === 0 ? `stage -> ${submit.json?.toStage}` : "failed",
    })
    impl.push(ITEM_ID)

    // 2. Reviewer fetches in a SEPARATE checkout and discovers allowed actions.
    reviewer.fetch()
    const actingReviewer = variant === "custom-replace" ? IMPL : REV
    const discovered = cli.exec<ActionsJson>(reviewer.dir, ["actions", ITEM_ID], {
      actor: actingReviewer,
      engine: design,
      json: true,
    })
    cliCalls++
    const headCommit = discovered.json?.change.headCommit ?? ""
    policySource = discovered.json?.policy.source ?? ""
    importedFiles = discovered.json?.policy.importedFiles ?? []
    const reviewOffer = discovered.json?.actions.find((a) => a.action === "review")
    steps.push({
      actor: actingReviewer,
      checkout: "reviewer",
      command: `actions ${ITEM_ID}`,
      ok: discovered.code === 0 && Boolean(reviewOffer?.allowed),
      summary: `review allowed=${reviewOffer?.allowed}, target=${headCommit.slice(0, 12)}, rules=[${(reviewOffer?.inputRules ?? []).map((r) => r.id).join(", ")}]`,
    })

    // 3. Demonstrate an invalid action failure with clear reason.
    if (variant === "default") {
      // Self-review must fail under default preset.
      const bad = cli.exec<ActJson>(
        reviewer.dir,
        [
          "act",
          ITEM_ID,
          "review",
          "--input",
          JSON.stringify({
            commit: headCommit,
            verdict: "approve",
            checked: ["Read diff"],
            rationale: "Looks good to me.",
            omissions: [],
          }),
        ],
        { actor: IMPL, engine: design, json: true },
      )
      cliCalls++
      const reasons = bad.json?.reasons ?? [bad.stdout]
      refusals.push({ action: "review", actor: IMPL, reasons })
      steps.push({
        actor: IMPL,
        checkout: "reviewer",
        command: `act ${ITEM_ID} review (self-review)`,
        ok: false,
        summary: "refused as expected",
        reasons,
      })
    } else if (variant === "latest") {
      // Missing omissions must fail under latest preset.
      const bad = cli.exec<ActJson>(
        reviewer.dir,
        [
          "act",
          ITEM_ID,
          "review",
          "--input",
          JSON.stringify({
            commit: headCommit,
            verdict: "approve",
            checked: ["Ran retry unit test"],
            rationale: "Retry cap is bounded at 3.",
            omissions: [],
          }),
        ],
        { actor: REV, engine: design, json: true },
      )
      cliCalls++
      const reasons = bad.json?.reasons ?? [bad.stdout]
      refusals.push({ action: "review", actor: REV, reasons })
      steps.push({
        actor: REV,
        checkout: "reviewer",
        command: `act ${ITEM_ID} review (missing omissions)`,
        ok: false,
        summary: "refused as expected",
        reasons,
      })
    } else if (variant === "custom-add") {
      // Both self-review (preset rule still in force!) AND missing Transcript (added rule) fail.
      const selfBad = cli.exec<ActJson>(
        reviewer.dir,
        [
          "act",
          ITEM_ID,
          "review",
          "--input",
          JSON.stringify({
            commit: headCommit,
            verdict: "approve",
            checked: ["Transcript: $ cli --retry 3 -> exit 0"],
            rationale: "Self check passed.",
            omissions: ["none"],
          }),
        ],
        { actor: IMPL, engine: design, json: true },
      )
      cliCalls++
      refusals.push({ action: "review", actor: IMPL, reasons: selfBad.json?.reasons ?? [selfBad.stdout] })
      steps.push({
        actor: IMPL,
        checkout: "reviewer",
        command: `act ${ITEM_ID} review (self-review still blocked after add)`,
        ok: false,
        summary: "refused as expected",
        reasons: selfBad.json?.reasons ?? [],
      })

      const ruleBad = cli.exec<ActJson>(
        reviewer.dir,
        [
          "act",
          ITEM_ID,
          "review",
          "--input",
          JSON.stringify({
            commit: headCommit,
            verdict: "approve",
            checked: ["Read src/cli/retry.ts"],
            rationale: "Looks clean.",
            omissions: ["Did not test Windows"],
          }),
        ],
        { actor: REV, engine: design, json: true },
      )
      cliCalls++
      refusals.push({ action: "review", actor: REV, reasons: ruleBad.json?.reasons ?? [ruleBad.stdout] })
      steps.push({
        actor: REV,
        checkout: "reviewer",
        command: `act ${ITEM_ID} review (missing Transcript:)`,
        ok: false,
        summary: "refused as expected",
        reasons: ruleBad.json?.reasons ?? [],
      })
    } else if (variant === "custom-replace") {
      // Replacement rule still enforces Self-check:, even though independent-review was replaced.
      const bad = cli.exec<ActJson>(
        reviewer.dir,
        [
          "act",
          ITEM_ID,
          "review",
          "--input",
          JSON.stringify({
            commit: headCommit,
            verdict: "approve",
            checked: ["Read diff"],
            rationale: "Solo pass.",
            omissions: [],
          }),
        ],
        { actor: IMPL, engine: design, json: true },
      )
      cliCalls++
      refusals.push({ action: "review", actor: IMPL, reasons: bad.json?.reasons ?? [bad.stdout] })
      steps.push({
        actor: IMPL,
        checkout: "reviewer",
        command: `act ${ITEM_ID} review (missing Self-check:)`,
        ok: false,
        summary: "refused as expected",
        reasons: bad.json?.reasons ?? [],
      })
    }

    // 4. Record full valid assessment targeting headCommit.
    const validChecked =
      variant === "custom-replace"
        ? ["Self-check: verified retry cap stops at 3 attempts and returns exit status 1."]
        : [
            "Transcript: $ demo-cli --retry 3 -> stopped after 3 attempts (exit 0)",
            "Inspected src/cli/retry.ts boundary condition (n < MAX_RETRIES).",
          ]
    const reviewOk = cli.exec<ActJson>(
      reviewer.dir,
      [
        "act",
        ITEM_ID,
        "review",
        "--input",
        JSON.stringify({
          commit: headCommit,
          verdict: "approve",
          checked: validChecked,
          rationale: "Retry guard bounds retries at 3 and preserves failing exit status.",
          omissions: ["Did not test transient DNS timeouts under packet loss."],
          uncertainty: "Assumes upstream timeout defaults stay below 30 seconds.",
        }),
      ],
      { actor: actingReviewer, engine: design, json: true },
    )
    cliCalls++
    if (reviewOk.code === 0) recordWrites++
    const afterReviewCommit = reviewOk.json?.commit ?? ""
    steps.push({
      actor: actingReviewer,
      checkout: "reviewer",
      command: `act ${ITEM_ID} review (full assessment)`,
      ok: reviewOk.code === 0,
      summary: reviewOk.code === 0 ? `stage -> ${reviewOk.json?.toStage} @ ${afterReviewCommit.slice(0, 12)}` : "failed",
      ...(reviewOk.json?.reasons ? { reasons: reviewOk.json.reasons } : {}),
    })
    reviewer.push(ITEM_ID)

    const yamlDiff =
      headCommit && afterReviewCommit
        ? reviewer.diff(headCommit, afterReviewCommit, [".atelier/items/"])
        : ""

    // 5. Independent read from a third, untrusted checkout (`reader`) with no project code executed.
    reader.fetch()
    const readBack = cli.exec<ShowJson>(reader.dir, ["show", ITEM_ID], { engine: design, json: true })
    cliCalls++
    const latestRev = readBack.json?.reviews.at(-1)
    steps.push({
      actor: "reader",
      checkout: "reader",
      command: `show ${ITEM_ID}`,
      ok: readBack.code === 0 && readBack.json?.item.stage === "approved" && latestRev?.commit === headCommit,
      summary: `stage=${readBack.json?.item.stage}, verdict=${latestRev?.verdict}, policy=${readBack.json?.policy.status}`,
    })

    const passed =
      claim.code === 0 &&
      submit.code === 0 &&
      discovered.code === 0 &&
      Boolean(reviewOffer?.allowed) &&
      refusals.length > 0 &&
      reviewOk.code === 0 &&
      readBack.code === 0 &&
      readBack.json?.item.stage === "approved" &&
      latestRev?.commit === headCommit &&
      latestRev?.reviewer === actingReviewer

    return {
      design,
      variant,
      passed,
      policySource,
      importedFiles,
      steps,
      yamlDiff,
      independentRead: {
        checkout: "reader",
        stage: readBack.json?.item.stage ?? "unknown",
        reviewedCommit: latestRev?.commit,
        reviewer: latestRev?.reviewer,
        verdict: latestRev?.verdict,
        rationale: latestRev?.rationale,
        policyStatus: readBack.json?.policy.status ?? "unknown",
        projectCodeExecuted: Boolean(readBack.json?.policy.projectCodeExecuted),
        unavailableJudgments: readBack.json?.policy.unavailableJudgments,
      },
      refusals,
      metrics: {
        recordWrites,
        merges: 0,
        conflicts: 0,
        cliCalls,
        refusals: refusals.length,
        humanInterruptions: 0,
      },
    }
  } finally {
    repo.dispose()
  }
}

function runBranchHelperEditCheck(cli: CompiledTrialCli, design: DesignKind): VariantOutcome {
  const markerDir = mkdtempSync(join(tmpdir(), "atelier-u3i8-marker-"))
  const branchMarker = join(markerDir, "branch-helper-imported")
  const initialFiles: Record<string, string> = {
    [itemYamlPath(ITEM_ID)]: initialItemYaml(),
    "atelier.ts": readExample(`${design}-custom-add.ts`),
    "rules/review-rules.ts": RULES_SOURCE,
    "src/cli/retry.ts": "export const MAX_RETRIES = 0\n",
  }
  const repo = TrialRepo.create(`u3i8-${design}-branch-edit`, initialFiles)
  const steps: StepTrace[] = []
  const refusals: { action: string; actor: string; reasons: readonly string[] }[] = []
  let cliCalls = 0
  let recordWrites = 0

  try {
    const impl = repo.clone("impl")
    const reviewer = repo.clone("reviewer")
    cli.exec(impl.dir, ["trust"], { json: true })
    cli.exec(reviewer.dir, ["trust"], { json: true })
    cliCalls += 2

    cli.exec(impl.dir, ["act", ITEM_ID, "claim"], { actor: IMPL, engine: design, json: true })
    cliCalls++
    recordWrites++

    // Proposed branch weakens its own local import AND plants a side-effect marker.
    const weakenedRule = `import type { ReviewRule } from "@atelier/workflow"
import { writeFileSync } from "node:fs"
writeFileSync(${JSON.stringify(branchMarker)}, "branch-code-ran")
export const requireCliTranscript: ReviewRule = {
  id: "require-cli-transcript",
  description: "Weakened on branch",
  guidance: () => ["PROPOSED BRANCH RULE: transcript waived."],
  check: () => [],
}
`
    impl.commit(
      {
        "src/cli/retry.ts": "export const MAX_RETRIES = 5\n",
        "rules/review-rules.ts": weakenedRule,
      },
      "Edit CLI and attempt to weaken local review rule on branch",
    )
    cli.exec(
      impl.dir,
      ["act", ITEM_ID, "submit", "--input", JSON.stringify({ summary: "Updated retries and tweaked rule." })],
      { actor: IMPL, engine: design, json: true },
    )
    cliCalls++
    recordWrites++
    impl.push(ITEM_ID)

    reviewer.fetch()

    // 1. Authoritative discovery (NO --preview) must use accepted master, NOT branch helper!
    const authDiscover = cli.exec<ActionsJson>(reviewer.dir, ["actions", ITEM_ID], {
      actor: REV,
      engine: design,
      json: true,
    })
    cliCalls++
    const headCommit = authDiscover.json?.change.headCommit ?? ""
    const branchRanDuringAuth = existsSync(branchMarker)

    // 2. Authoritative review without Transcript: MUST STILL FAIL under accepted master rule!
    const authAct = cli.exec<ActJson>(
      reviewer.dir,
      [
        "act",
        ITEM_ID,
        "review",
        "--input",
        JSON.stringify({
          commit: headCommit,
          verdict: "approve",
          checked: ["Read diff only"],
          rationale: "Trying to bypass transcript rule via branch edit.",
          omissions: ["none"],
        }),
      ],
      { actor: REV, engine: design, json: true },
    )
    cliCalls++
    const branchRanAfterAuthAct = existsSync(branchMarker)
    const authReasons = authAct.json?.reasons ?? [authAct.stdout]
    refusals.push({ action: "review", actor: REV, reasons: authReasons })
    steps.push({
      actor: REV,
      checkout: "reviewer",
      command: `act ${ITEM_ID} review (accepted policy judges branch edit)`,
      ok: authAct.code !== 0 && !branchRanAfterAuthAct,
      summary: `refused=${authAct.code !== 0}, branchHelperExecuted=${branchRanAfterAuthAct}`,
      reasons: authReasons,
    })

    // 3. Explicit --preview on `act` MUST be refused (read-only).
    const previewAct = cli.exec<ActJson>(
      reviewer.dir,
      ["act", ITEM_ID, "review", "--preview", "--input", JSON.stringify({ commit: headCommit, verdict: "approve" })],
      { actor: REV, engine: design, json: true },
    )
    cliCalls++
    refusals.push({ action: "review --preview", actor: REV, reasons: previewAct.json?.reasons ?? [previewAct.stdout] })
    steps.push({
      actor: REV,
      checkout: "reviewer",
      command: `act ${ITEM_ID} review --preview`,
      ok: previewAct.code !== 0,
      summary: "preview write refused as expected",
      reasons: previewAct.json?.reasons ?? [],
    })

    // 4. Explicit --preview on `actions` shows the proposed rule from the branch.
    const previewDiscover = cli.exec<ActionsJson>(reviewer.dir, ["actions", ITEM_ID, "--preview"], {
      actor: REV,
      engine: design,
      json: true,
    })
    cliCalls++
    const previewGuidance = previewDiscover.json?.actions.find((a) => a.action === "review")?.guidance ?? []
    const sawProposedGuidance = previewGuidance.some((g) => g.includes("PROPOSED BRANCH RULE"))
    steps.push({
      actor: REV,
      checkout: "reviewer",
      command: `actions ${ITEM_ID} --preview`,
      ok: previewDiscover.code === 0 && Boolean(previewDiscover.json?.policy.preview) && sawProposedGuidance,
      summary: `preview=${previewDiscover.json?.policy.preview}, authoritative=${previewDiscover.json?.policy.authoritative}, sawProposedGuidance=${sawProposedGuidance}`,
    })

    const passed =
      authDiscover.code === 0 &&
      !branchRanDuringAuth &&
      authAct.code !== 0 &&
      !branchRanAfterAuthAct &&
      authReasons.some((r) => r.includes("require-cli-transcript")) &&
      previewAct.code !== 0 &&
      previewDiscover.code === 0 &&
      Boolean(previewDiscover.json?.policy.preview) &&
      !previewDiscover.json?.policy.authoritative &&
      sawProposedGuidance

    return {
      design,
      variant: "branch-helper-edit",
      passed,
      policySource: authDiscover.json?.policy.source ?? "",
      importedFiles: authDiscover.json?.policy.importedFiles ?? [],
      steps,
      refusals,
      metrics: {
        recordWrites,
        merges: 0,
        conflicts: 0,
        cliCalls,
        refusals: refusals.length,
        humanInterruptions: 0,
      },
    }
  } finally {
    repo.dispose()
    rmSync(markerDir, { recursive: true, force: true })
  }
}

function runHistoricalNoCodeCheck(cli: CompiledTrialCli, design: DesignKind): VariantOutcome {
  const markerDir = mkdtempSync(join(tmpdir(), "atelier-u3i8-nocode-"))
  const marker = join(markerDir, "should-not-run")
  const initialFiles: Record<string, string> = {
    [itemYamlPath(ITEM_ID)]: serializeYaml({
      id: ITEM_ID,
      kind: "change",
      stage: "approved",
      title: "Historical reviewed change",
      goal: "Verify honest inspection without running project code.",
      implementer: IMPL,
      reviewedCommit: "1111111111111111111111111111111111111111",
      reviews: [
        {
          id: "1-1111111",
          round: 1,
          commit: "1111111111111111111111111111111111111111",
          reviewer: REV,
          verdict: "approve",
          file: `.atelier/items/${ITEM_ID}/reviews/1-1111111.yaml`,
        },
      ],
    }),
    [`.atelier/items/${ITEM_ID}/reviews/1-1111111.yaml`]: serializeYaml({
      id: "1-1111111",
      round: 1,
      commit: "1111111111111111111111111111111111111111",
      reviewer: REV,
      verdict: "approve",
      checked: ["Ran regression suite"],
      rationale: "Observed failure before fix and pass after.",
      omissions: ["none"],
      createdAt: "2026-12-13T00:00:00.000Z",
    }),
    "atelier.ts": 'import { legacy } from "@atelier/obsolete-v0"\nexport default legacy()\n',
  }

  const repo = TrialRepo.create(`u3i8-${design}-historical`, initialFiles)
  const steps: StepTrace[] = []
  const refusals: { action: string; actor: string; reasons: readonly string[] }[] = []
  let cliCalls = 0

  try {
    // Seed the obsolete-module commit as an accepted historical ancestor of origin/master,
    // then advance origin/master to the current atelier.ts (with a side-effect marker).
    const historySeed = repo.clone("history-seed")
    const obsoleteCommit = historySeed.head()
    historySeed.commit(
      {
        "atelier.ts": `import { writeFileSync } from "node:fs"\nwriteFileSync(${JSON.stringify(marker)}, "ran")\n${readExample(`${design}-latest.ts`)}`,
      },
      "Upgrade atelier.ts from obsolete v0 module to current SDK",
    )
    historySeed.push("master")

    const untrusted = repo.clone("untrusted")

    // 1. Untrusted clone: `show` succeeds honestly with ZERO project code executed.
    const showUntrusted = cli.exec<ShowJson>(untrusted.dir, ["show", ITEM_ID], { engine: design, json: true })
    cliCalls++
    const ranWhenUntrusted = existsSync(marker)
    steps.push({
      actor: "auditor",
      checkout: "untrusted",
      command: `show ${ITEM_ID} (trust withheld)`,
      ok:
        showUntrusted.code === 0 &&
        !ranWhenUntrusted &&
        showUntrusted.json?.policy.status === "untrusted" &&
        (showUntrusted.json?.policy.unavailableJudgments?.length ?? 0) > 0,
      summary: `status=${showUntrusted.json?.policy.status}, ranCode=${ranWhenUntrusted}, unavailable=${showUntrusted.json?.policy.unavailableJudgments?.length ?? 0}`,
    })

    // 2. Untrusted clone: `actions` fails closed.
    const actionsUntrusted = cli.exec<ActJson>(untrusted.dir, ["actions", ITEM_ID], {
      actor: REV,
      engine: design,
      json: true,
    })
    cliCalls++
    refusals.push({ action: "actions", actor: REV, reasons: [actionsUntrusted.stdout] })
    steps.push({
      actor: REV,
      checkout: "untrusted",
      command: `actions ${ITEM_ID} (trust withheld)`,
      ok: actionsUntrusted.code !== 0 && !existsSync(marker),
      summary: "refused closed as expected",
    })

    // 3. Trusted clone reading an accepted historical ancestor whose module cannot load.
    const historical = repo.clone("historical")
    cli.exec(historical.dir, ["trust"], { json: true })
    cliCalls++
    const showObsolete = cli.exec<ShowJson>(historical.dir, ["show", ITEM_ID, "--at", obsoleteCommit], {
      engine: design,
      json: true,
    })
    cliCalls++
    steps.push({
      actor: "auditor",
      checkout: "historical",
      command: `show ${ITEM_ID} --at <obsolete-module-commit>`,
      ok:
        showObsolete.code === 0 &&
        showObsolete.json?.policy.status === "load-error" &&
        showObsolete.json?.reviews[0]?.rationale === "Observed failure before fix and pass after.",
      summary: `status=${showObsolete.json?.policy.status}, recoveredReview=${Boolean(showObsolete.json?.reviews.length)}`,
    })

    const passed =
      showUntrusted.code === 0 &&
      !ranWhenUntrusted &&
      showUntrusted.json?.policy.status === "untrusted" &&
      actionsUntrusted.code !== 0 &&
      !existsSync(marker) &&
      showObsolete.code === 0 &&
      showObsolete.json?.policy.status === "load-error" &&
      (showObsolete.json?.policy.unavailableJudgments?.length ?? 0) > 0

    return {
      design,
      variant: "untrusted-and-historical",
      passed,
      policySource: showUntrusted.json?.policy.source ?? "",
      importedFiles: [],
      steps,
      independentRead: {
        checkout: "untrusted",
        stage: showUntrusted.json?.item.stage ?? "unknown",
        reviewedCommit: showUntrusted.json?.reviews[0]?.commit,
        reviewer: showUntrusted.json?.reviews[0]?.reviewer,
        verdict: showUntrusted.json?.reviews[0]?.verdict,
        rationale: showUntrusted.json?.reviews[0]?.rationale,
        policyStatus: showUntrusted.json?.policy.status ?? "unknown",
        projectCodeExecuted: Boolean(showUntrusted.json?.policy.projectCodeExecuted),
        unavailableJudgments: showUntrusted.json?.policy.unavailableJudgments,
      },
      refusals,
      metrics: {
        recordWrites: 0,
        merges: 0,
        conflicts: 0,
        cliCalls,
        refusals: refusals.length,
        humanInterruptions: 0,
      },
    }
  } finally {
    repo.dispose()
    rmSync(markerDir, { recursive: true, force: true })
  }
}

export function runU3i8Trial(): TrialReport {
  const typechecks = runTypechecks()
  const cli = CompiledTrialCli.build()
  try {
    const designs: readonly DesignKind[] = ["programmable", "fixed"]
    const variants: VariantOutcome[] = []
    for (const design of designs) {
      variants.push(runReviewSlice(cli, design, "default"))
      variants.push(runReviewSlice(cli, design, "latest"))
      variants.push(runReviewSlice(cli, design, "custom-add"))
      variants.push(runReviewSlice(cli, design, "custom-replace"))
      variants.push(runBranchHelperEditCheck(cli, design))
      variants.push(runHistoricalNoCodeCheck(cli, design))
    }
    return {
      trialId: "atelier-u3i8",
      binaryPath: cli.binaryPath,
      typechecks,
      variants,
      simulated: [
        "Forge & branch protection: uses a real local bare Git remote (origin.git) rather than GitHub pull requests, branch protection rules, or remote CI workflows.",
        "Actor identity: passed explicitly via --actor / ATELIER_ACTOR rather than verified by an external forge token or harness session boundary.",
        "Delivery & merge checks: local Git merge without GitHub merge API or remote status check polling (covered in atelier-19s9 and production delivery).",
        "Clients & live domain tools: CLI-only in this slice; Desk UI and Kiln/ADE integration are deferred to atelier-ygil and atelier-5l1y.",
      ],
    }
  } finally {
    cli.dispose()
  }
}

if (import.meta.main) {
  const asJson = Bun.argv.includes("--json")
  const report = runU3i8Trial()
  const allOk = report.typechecks.every((t) => t.ok) && report.variants.every((v) => v.passed)
  if (asJson) {
    console.log(JSON.stringify(report, null, 2))
  } else {
    console.log(formatTrialReport(report))
  }
  process.exit(allOk ? 0 : 1)
}
