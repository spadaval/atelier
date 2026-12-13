#!/usr/bin/env bun
// Single-command runner for atelier-u3i8 (from a clean checkout):
//   (cd ts && bun install --frozen-lockfile) && bun ts/trials/u3i8/run.ts [--json]
//
// Compiles the standalone CLI outside the source tree, typechecks all external
// consuming fixtures against the public imports, and drives both the
// programmable-workflow and fixed-lifecycle designs across default, latest,
// custom-add, custom-replace, branch-helper-edit, preview-delete-policy, and
// untrusted/historical inspection scenarios using real Git and separate
// checkouts.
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
import { type CliCallResult, CompiledTrialCli } from "../runner/cli-harness.ts"
import { TrialRepo } from "../runner/git-fixture.ts"
import { typecheckExternalFixture } from "../runner/typecheck.ts"
import type { DesignKind, ProjectCodeExecuted, ProjectCodeState } from "../runtime/loader.ts"
import { itemYamlPath, serializeYaml } from "../runtime/records.ts"

const EXAMPLES_DIR = join(import.meta.dir, "examples")
const readExample = (rel: string) => readFileSync(join(EXAMPLES_DIR, rel), "utf8")

const RULES_SOURCE = readExample("rules/review-rules.ts")

const IMPL = "agent:impl"
const REV = "agent:rev"
const ITEM_ID = "demo-r1"

export interface TrialCliRunner {
  readonly binaryPath: string
  exec<T = Record<string, unknown>>(
    checkoutDir: string,
    args: readonly string[],
    opts?: {
      readonly actor?: string
      readonly engine?: DesignKind
      readonly json?: boolean
      readonly env?: Readonly<Record<string, string | undefined>>
    },
  ): CliCallResult<T>
}

function initialItemYaml(): string {
  return serializeYaml({
    id: ITEM_ID,
    kind: "change",
    stage: "open",
    title: "Bound retry attempts in CLI command",
    goal: "Cap CLI retries at 3 attempts and preserve the failing exit status.",
  })
}

interface PolicyJson {
  readonly status: string
  readonly design?: DesignKind
  readonly source: string
  readonly commit?: string
  readonly preview?: boolean
  readonly authoritative?: boolean
  readonly importedFiles?: readonly string[]
  readonly reason?: string
  readonly projectCodeAttempted?: boolean
  readonly projectCodeExecuted?: ProjectCodeExecuted
  readonly projectCodeState?: ProjectCodeState
  readonly unavailableJudgments?: readonly string[]
}

interface ActionsJson {
  readonly item: string
  readonly stage: string
  readonly change: { readonly headCommit: string; readonly paths: readonly string[]; readonly codePaths: readonly string[] }
  readonly policy: PolicyJson
  readonly actions: readonly ActionOffer[]
}

interface ActJson {
  readonly ok?: boolean
  readonly refused?: boolean
  readonly command?: string
  readonly item?: string
  readonly action?: string
  readonly actor?: string
  readonly commit?: string
  readonly toStage?: string
  readonly reasons?: readonly string[]
  readonly policy?: PolicyJson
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
  readonly policy: PolicyJson
}

export interface ExpectedRefusalSpec {
  readonly command: "act" | "actions"
  readonly item: string
  readonly action?: string
  readonly actor?: string
  readonly expectedPolicyStatus?: string
  readonly expectedReason: string
  readonly label: string
}

export interface RefusalVerification {
  readonly passed: boolean
  readonly step: StepTrace
  readonly reasons: readonly string[]
  readonly failureDetail?: string
}

function actualOutputLines(res: CliCallResult<ActJson>): readonly string[] {
  const lines: string[] = []
  if (Array.isArray(res.json?.reasons)) {
    for (const r of res.json.reasons) {
      if (typeof r === "string" && r.trim()) lines.push(r.trim())
    }
  }
  if (lines.length === 0 && res.json?.policy?.reason) {
    lines.push(res.json.policy.reason)
  }
  if (lines.length === 0 && res.stderr) {
    lines.push(`stderr: ${res.stderr}`)
  }
  if (lines.length === 0 && res.stdout) {
    lines.push(`stdout: ${res.stdout}`)
  }
  if (lines.length === 0) {
    lines.push(`(no stdout or stderr; exit=${res.code})`)
  }
  return lines
}

function describeActualResult(res: CliCallResult<ActJson>): string {
  const parts: string[] = [`exit=${res.code}`]
  if (res.json) {
    if (res.json.ok !== undefined) parts.push(`ok=${res.json.ok}`)
    if (res.json.refused !== undefined) parts.push(`refused=${res.json.refused}`)
    if (res.json.command) parts.push(`command=${res.json.command}`)
    if (res.json.item) parts.push(`item=${res.json.item}`)
    if (res.json.action) parts.push(`action=${res.json.action}`)
    if (res.json.actor) parts.push(`actor=${res.json.actor}`)
    if (res.json.toStage) parts.push(`toStage=${res.json.toStage}`)
    if (res.json.policy?.status) parts.push(`policy=${res.json.policy.status}`)
    if (Array.isArray(res.json.reasons)) parts.push(`reasons=${JSON.stringify(res.json.reasons)}`)
  } else {
    if (res.stderr) parts.push(`stderr=${JSON.stringify(res.stderr)}`)
    if (res.stdout) parts.push(`stdout=${JSON.stringify(res.stdout)}`)
  }
  return parts.join(", ")
}

export function verifyExpectedRefusal(
  res: CliCallResult<ActJson>,
  checkout: string,
  displayCommand: string,
  spec: ExpectedRefusalSpec,
): RefusalVerification {
  const actor = spec.actor ?? "reader"
  const rawReasons = Array.isArray(res.json?.reasons)
    ? res.json.reasons.filter((r): r is string => typeof r === "string" && r.trim().length > 0)
    : []
  const outputLines = actualOutputLines(res)
  const actual = describeActualResult(res)
  const expectedOp =
    spec.command === "act"
      ? `act ${spec.item} ${spec.action ?? "?"}${spec.actor ? ` as ${spec.actor}` : ""}`
      : `actions ${spec.item}${spec.expectedPolicyStatus ? ` (policy=${spec.expectedPolicyStatus})` : ""}`

  const fail = (failureDetail: string): RefusalVerification => ({
    passed: false,
    failureDetail,
    reasons: outputLines,
    step: {
      actor,
      checkout,
      command: displayCommand,
      ok: false,
      outcome: "failed",
      summary: `FAILED (${failureDetail}): expected refusal of ${expectedOp} matching ${JSON.stringify(spec.expectedReason)}; actual: ${actual}`,
      reasons: outputLines,
    },
  })

  if (res.code === 0) {
    return fail("unexpected success")
  }
  if (!res.json || res.json.refused !== true || res.json.ok === true) {
    return fail("unrelated failure")
  }
  if (res.json.command !== spec.command || res.json.item !== spec.item) {
    return fail("wrong failed operation")
  }
  if (spec.command === "act" && spec.action && res.json.action !== spec.action) {
    return fail("wrong failed action")
  }
  if (spec.actor && res.json.actor !== spec.actor) {
    return fail("wrong failed actor")
  }
  if (spec.expectedPolicyStatus && res.json.policy?.status !== spec.expectedPolicyStatus) {
    return fail("wrong policy refusal status")
  }
  if (rawReasons.length === 0) {
    return fail("missing refusal reason")
  }
  if (!rawReasons.some((r) => r.includes(spec.expectedReason))) {
    return fail("unexpected refusal reason")
  }

  return {
    passed: true,
    reasons: rawReasons,
    step: {
      actor,
      checkout,
      command: displayCommand,
      ok: true,
      outcome: "refused",
      summary: `refused ${expectedOp} (exit=${res.code}, matched ${spec.expectedReason})`,
      reasons: rawReasons,
    },
  }
}

function summarizeCallFailure(res: CliCallResult<ActJson>): string {
  return `failed (${describeActualResult(res)})`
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

export function runReviewSlice(
  cli: TrialCliRunner,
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
  const refusals: {
    action: string
    actor: string
    reasons: readonly string[]
    passed: boolean
    expectedReason: string
  }[] = []
  const refusalChecks: RefusalVerification[] = []
  let cliCalls = 0
  let recordWrites = 0
  let policySource = ""
  let importedFiles: readonly string[] = []
  let trustOk = true

  try {
    const impl = repo.clone("impl")
    const reviewer = repo.clone("reviewer")
    const reader = repo.clone("reader")

    if (variant !== "default") {
      const trustImpl = cli.exec(impl.dir, ["trust"], { json: true })
      const trustRev = cli.exec(reviewer.dir, ["trust"], { json: true })
      cliCalls += 2
      trustOk = trustImpl.code === 0 && trustRev.code === 0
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
      outcome: claim.code === 0 ? "ok" : "failed",
      summary: claim.code === 0 ? `stage -> ${claim.json?.toStage}` : summarizeCallFailure(claim),
      ...(claim.code !== 0 ? { reasons: actualOutputLines(claim) } : {}),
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
      outcome: submit.code === 0 ? "ok" : "failed",
      summary: submit.code === 0 ? `stage -> ${submit.json?.toStage}` : summarizeCallFailure(submit),
      ...(submit.code !== 0 ? { reasons: actualOutputLines(submit) } : {}),
    })
    const implPush = impl.push(ITEM_ID)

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
    const discoverOk =
      discovered.code === 0 &&
      Boolean(reviewOffer?.allowed) &&
      discovered.json?.policy.authoritative === true &&
      discovered.json?.policy.preview === false
    steps.push({
      actor: actingReviewer,
      checkout: "reviewer",
      command: `actions ${ITEM_ID}`,
      ok: discoverOk,
      outcome: discoverOk ? "ok" : "failed",
      summary: discoverOk
        ? `review allowed=${reviewOffer?.allowed}, target=${headCommit.slice(0, 12)}, rules=[${(reviewOffer?.inputRules ?? []).map((r) => r.id).join(", ")}]`
        : `failed (exit=${discovered.code}, allowed=${reviewOffer?.allowed}, authoritative=${discovered.json?.policy.authoritative})`,
    })

    const recordRefusal = (
      res: CliCallResult<ActJson>,
      displayCommand: string,
      spec: ExpectedRefusalSpec,
    ) => {
      const verified = verifyExpectedRefusal(res, "reviewer", displayCommand, spec)
      refusalChecks.push(verified)
      refusals.push({
        action: spec.action ?? spec.command,
        actor: spec.actor ?? actingReviewer,
        reasons: verified.reasons,
        passed: verified.passed,
        expectedReason: spec.expectedReason,
      })
      steps.push(verified.step)
    }

    // 3. Demonstrate expected refusals and verify the failed operation and rule reason.
    if (variant === "default") {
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
      recordRefusal(bad, `act ${ITEM_ID} review (self-review)`, {
        command: "act",
        item: ITEM_ID,
        action: "review",
        actor: IMPL,
        expectedReason: "independent-review:",
        label: "self-review",
      })
    } else if (variant === "latest") {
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
      recordRefusal(bad, `act ${ITEM_ID} review (missing omissions)`, {
        command: "act",
        item: ITEM_ID,
        action: "review",
        actor: REV,
        expectedReason: "omissions-required:",
        label: "missing omissions",
      })
    } else if (variant === "custom-add") {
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
      recordRefusal(selfBad, `act ${ITEM_ID} review (self-review still blocked after add)`, {
        command: "act",
        item: ITEM_ID,
        action: "review",
        actor: IMPL,
        expectedReason: "independent-review:",
        label: "self-review after add",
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
      recordRefusal(ruleBad, `act ${ITEM_ID} review (missing Transcript:)`, {
        command: "act",
        item: ITEM_ID,
        action: "review",
        actor: REV,
        expectedReason: "require-cli-transcript:",
        label: "missing Transcript:",
      })
    } else if (variant === "custom-replace") {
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
      recordRefusal(bad, `act ${ITEM_ID} review (missing Self-check:)`, {
        command: "act",
        item: ITEM_ID,
        action: "review",
        actor: IMPL,
        expectedReason: "solo-local-review:",
        label: "missing Self-check:",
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
      outcome: reviewOk.code === 0 ? "ok" : "failed",
      summary:
        reviewOk.code === 0
          ? `stage -> ${reviewOk.json?.toStage} @ ${afterReviewCommit.slice(0, 12)}`
          : summarizeCallFailure(reviewOk),
      ...(reviewOk.code !== 0 ? { reasons: actualOutputLines(reviewOk) } : {}),
    })
    const reviewerPush = reviewOk.code === 0 ? reviewer.push(ITEM_ID) : { ok: false, code: 1, stdout: "", stderr: "" }

    const yamlDiff =
      headCommit && afterReviewCommit
        ? reviewer.diff(headCommit, afterReviewCommit, [".atelier/items/"])
        : ""

    // 5. Independent read from a third, untrusted checkout (`reader`) with no project code executed.
    reader.fetch()
    const readBack = cli.exec<ShowJson>(reader.dir, ["show", ITEM_ID], { engine: design, json: true })
    cliCalls++
    const latestRev = readBack.json?.reviews.at(-1)
    const expectedReadPolicy = variant === "default" ? "default" : "untrusted"
    const readOk =
      readBack.code === 0 &&
      readBack.json?.item.stage === "approved" &&
      latestRev?.commit === headCommit &&
      latestRev?.reviewer === actingReviewer &&
      readBack.json?.policy.status === expectedReadPolicy &&
      readBack.json?.policy.projectCodeAttempted === false &&
      readBack.json?.policy.projectCodeExecuted === false
    steps.push({
      actor: "reader",
      checkout: "reader",
      command: `show ${ITEM_ID}`,
      ok: readOk,
      outcome: readOk ? "ok" : "failed",
      summary: `stage=${readBack.json?.item.stage}, verdict=${latestRev?.verdict}, policy=${readBack.json?.policy.status}, projectCodeState=${readBack.json?.policy.projectCodeState}`,
    })

    const passed =
      trustOk &&
      claim.code === 0 &&
      submit.code === 0 &&
      implPush.ok &&
      discoverOk &&
      refusalChecks.length > 0 &&
      refusalChecks.every((r) => r.passed) &&
      reviewOk.code === 0 &&
      reviewerPush.ok &&
      readOk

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
        projectCodeExecuted: readBack.json?.policy.projectCodeExecuted ?? false,
        projectCodeAttempted: readBack.json?.policy.projectCodeAttempted,
        projectCodeState: readBack.json?.policy.projectCodeState,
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

export function runBranchHelperEditCheck(cli: TrialCliRunner, design: DesignKind): VariantOutcome {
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
  const refusals: {
    action: string
    actor: string
    reasons: readonly string[]
    passed: boolean
    expectedReason: string
  }[] = []
  let cliCalls = 0
  let recordWrites = 0

  try {
    const impl = repo.clone("impl")
    const reviewer = repo.clone("reviewer")
    const trustImpl = cli.exec(impl.dir, ["trust"], { json: true })
    const trustRev = cli.exec(reviewer.dir, ["trust"], { json: true })
    cliCalls += 2

    const claim = cli.exec<ActJson>(impl.dir, ["act", ITEM_ID, "claim"], { actor: IMPL, engine: design, json: true })
    cliCalls++
    if (claim.code === 0) recordWrites++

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
    const submit = cli.exec<ActJson>(
      impl.dir,
      ["act", ITEM_ID, "submit", "--input", JSON.stringify({ summary: "Updated retries and tweaked rule." })],
      { actor: IMPL, engine: design, json: true },
    )
    cliCalls++
    if (submit.code === 0) recordWrites++
    const implPush = impl.push(ITEM_ID)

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
    const authVerified = verifyExpectedRefusal(
      authAct,
      "reviewer",
      `act ${ITEM_ID} review (accepted policy judges branch edit)`,
      {
        command: "act",
        item: ITEM_ID,
        action: "review",
        actor: REV,
        expectedReason: "require-cli-transcript:",
        label: "accepted master rule blocks weakened branch helper",
      },
    )
    const authOk = authVerified.passed && !branchRanAfterAuthAct
    refusals.push({
      action: "review",
      actor: REV,
      reasons: authVerified.reasons,
      passed: authOk,
      expectedReason: "require-cli-transcript:",
    })
    steps.push({
      ...authVerified.step,
      ok: authOk,
      outcome: authOk ? "refused" : "failed",
      summary: `${authVerified.step.summary}, branchHelperExecuted=${branchRanAfterAuthAct}`,
    })

    // 3. Explicit --preview on `act` MUST be refused (read-only).
    const previewAct = cli.exec<ActJson>(
      reviewer.dir,
      ["act", ITEM_ID, "review", "--preview", "--input", JSON.stringify({ commit: headCommit, verdict: "approve" })],
      { actor: REV, engine: design, json: true },
    )
    cliCalls++
    const branchRanAfterPreviewAct = existsSync(branchMarker)
    const previewActVerified = verifyExpectedRefusal(previewAct, "reviewer", `act ${ITEM_ID} review --preview`, {
      command: "act",
      item: ITEM_ID,
      action: "review",
      actor: REV,
      expectedReason: "--preview is read-only",
      label: "preview write refusal",
    })
    const previewActOk = previewActVerified.passed && !branchRanAfterPreviewAct
    refusals.push({
      action: "review --preview",
      actor: REV,
      reasons: previewActVerified.reasons,
      passed: previewActOk,
      expectedReason: "--preview is read-only",
    })
    steps.push({
      ...previewActVerified.step,
      ok: previewActOk,
      outcome: previewActOk ? "refused" : "failed",
      summary: `${previewActVerified.step.summary}, branchHelperExecuted=${branchRanAfterPreviewAct}`,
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
    const previewDiscoverOk =
      previewDiscover.code === 0 &&
      previewDiscover.json?.policy.preview === true &&
      previewDiscover.json?.policy.authoritative === false &&
      sawProposedGuidance
    steps.push({
      actor: REV,
      checkout: "reviewer",
      command: `actions ${ITEM_ID} --preview`,
      ok: previewDiscoverOk,
      outcome: previewDiscoverOk ? "ok" : "failed",
      summary: `preview=${previewDiscover.json?.policy.preview}, authoritative=${previewDiscover.json?.policy.authoritative}, sawProposedGuidance=${sawProposedGuidance}`,
    })

    const passed =
      trustImpl.code === 0 &&
      trustRev.code === 0 &&
      claim.code === 0 &&
      submit.code === 0 &&
      implPush.ok &&
      authDiscover.code === 0 &&
      !branchRanDuringAuth &&
      authOk &&
      previewActOk &&
      previewDiscoverOk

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

export function runPreviewDeletePolicyCheck(cli: TrialCliRunner, design: DesignKind): VariantOutcome {
  const initialFiles: Record<string, string> = {
    [itemYamlPath(ITEM_ID)]: initialItemYaml(),
    "atelier.ts": readExample(`${design}-latest.ts`),
    "src/cli/retry.ts": "export const MAX_RETRIES = 0\n",
  }
  const repo = TrialRepo.create(`u3i8-${design}-preview-delete`, initialFiles)
  const steps: StepTrace[] = []
  let cliCalls = 0
  let recordWrites = 0

  try {
    const impl = repo.clone("impl")
    const reviewer = repo.clone("reviewer")
    const trustImpl = cli.exec(impl.dir, ["trust"], { json: true })
    const trustRev = cli.exec(reviewer.dir, ["trust"], { json: true })
    cliCalls += 2

    const claim = cli.exec<ActJson>(impl.dir, ["act", ITEM_ID, "claim"], { actor: IMPL, engine: design, json: true })
    cliCalls++
    if (claim.code === 0) recordWrites++

    impl.gitText("rm", "-q", "atelier.ts")
    impl.gitText("commit", "-q", "-m", "Delete atelier.ts on branch")

    const submit = cli.exec<ActJson>(
      impl.dir,
      ["act", ITEM_ID, "submit", "--input", JSON.stringify({ summary: "Proposed removal of atelier.ts." })],
      { actor: IMPL, engine: design, json: true },
    )
    cliCalls++
    if (submit.code === 0) recordWrites++
    const implPush = impl.push(ITEM_ID)

    reviewer.fetch()

    const checkPreviewDefault = (res: CliCallResult<ActionsJson>, label: string): boolean => {
      const reviewOffer = res.json?.actions.find((a) => a.action === "review")
      const hasOmissionsRule = (reviewOffer?.inputRules ?? []).some((r) => r.id === "omissions-required")
      const ok =
        res.code === 0 &&
        res.json?.policy.status === "default" &&
        res.json?.policy.design === design &&
        res.json?.policy.preview === true &&
        res.json?.policy.authoritative === false &&
        !hasOmissionsRule
      steps.push({
        actor: REV,
        checkout: "reviewer",
        command: label,
        ok,
        outcome: ok ? "ok" : "failed",
        summary: `status=${res.json?.policy.status}, preview=${res.json?.policy.preview}, authoritative=${res.json?.policy.authoritative}, omissionsRule=${hasOmissionsRule}`,
      })
      return ok
    }

    // 1. --preview on branch that deleted atelier.ts
    const byPreview = cli.exec<ActionsJson>(reviewer.dir, ["actions", ITEM_ID, "--preview"], {
      actor: REV,
      engine: design,
      json: true,
    })
    cliCalls++
    const previewOk = checkPreviewDefault(byPreview, `actions ${ITEM_ID} --preview (deleted atelier.ts)`)

    // 2. --preview-ref on origin/<id> where atelier.ts was deleted
    const byPreviewRef = cli.exec<ActionsJson>(
      reviewer.dir,
      ["actions", ITEM_ID, "--preview-ref", `origin/${ITEM_ID}`],
      { actor: REV, engine: design, json: true },
    )
    cliCalls++
    const previewRefOk = checkPreviewDefault(byPreviewRef, `actions ${ITEM_ID} --preview-ref origin/${ITEM_ID}`)

    // 3. --preview-worktree after deleting atelier.ts in the working tree
    rmSync(join(reviewer.dir, "atelier.ts"), { force: true })
    const byPreviewWorktree = cli.exec<ActionsJson>(reviewer.dir, ["actions", ITEM_ID, "--preview-worktree"], {
      actor: REV,
      engine: design,
      json: true,
    })
    cliCalls++
    const previewWorktreeOk = checkPreviewDefault(
      byPreviewWorktree,
      `actions ${ITEM_ID} --preview-worktree (working-tree deletion)`,
    )

    // 4. Ordinary discovery still shows accepted latest rules as authoritative!
    const ordinary = cli.exec<ActionsJson>(reviewer.dir, ["actions", ITEM_ID], {
      actor: REV,
      engine: design,
      json: true,
    })
    cliCalls++
    const ordinaryReview = ordinary.json?.actions.find((a) => a.action === "review")
    const ordinaryHasLatest =
      (ordinaryReview?.inputRules ?? []).some((r) => r.id === "omissions-required") &&
      (ordinaryReview?.guidance ?? []).some((g) => g.includes("design-first-review"))
    const ordinaryOk =
      ordinary.code === 0 &&
      ordinary.json?.policy.status === "loaded" &&
      ordinary.json?.policy.preview === false &&
      ordinary.json?.policy.authoritative === true &&
      ordinaryHasLatest
    steps.push({
      actor: REV,
      checkout: "reviewer",
      command: `actions ${ITEM_ID} (ordinary authoritative discovery)`,
      ok: ordinaryOk,
      outcome: ordinaryOk ? "ok" : "failed",
      summary: `status=${ordinary.json?.policy.status}, preview=${ordinary.json?.policy.preview}, authoritative=${ordinary.json?.policy.authoritative}, latestRules=${ordinaryHasLatest}`,
    })

    const passed =
      trustImpl.code === 0 &&
      trustRev.code === 0 &&
      claim.code === 0 &&
      submit.code === 0 &&
      implPush.ok &&
      previewOk &&
      previewRefOk &&
      previewWorktreeOk &&
      ordinaryOk

    return {
      design,
      variant: "preview-delete-policy",
      passed,
      policySource: ordinary.json?.policy.source ?? "",
      importedFiles: ordinary.json?.policy.importedFiles ?? [],
      steps,
      refusals: [],
      metrics: {
        recordWrites,
        merges: 0,
        conflicts: 0,
        cliCalls,
        refusals: 0,
        humanInterruptions: 0,
      },
    }
  } finally {
    repo.dispose()
  }
}

export function runHistoricalNoCodeCheck(cli: TrialCliRunner, design: DesignKind): VariantOutcome {
  const markerDir = mkdtempSync(join(tmpdir(), "atelier-u3i8-nocode-"))
  const currentMarker = join(markerDir, "current-should-not-run")
  const throwingMarker = join(markerDir, "historical-throwing-ran")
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
  const refusals: {
    action: string
    actor: string
    reasons: readonly string[]
    passed: boolean
    expectedReason: string
  }[] = []
  let cliCalls = 0

  try {
    // Seed accepted historical commits:
    // 1) obsolete-module commit
    // 2) throwing historical module commit (runs side-effect marker, then throws)
    // 3) current master commit (with side-effect marker)
    const historySeed = repo.clone("history-seed")
    const obsoleteCommit = historySeed.head()
    const throwingCommit = historySeed.commit(
      {
        "atelier.ts": `import { writeFileSync } from "node:fs"\nwriteFileSync(${JSON.stringify(throwingMarker)}, "ran-before-throw")\nthrow new Error("historical module threw during evaluation")\n`,
      },
      "Historical atelier.ts that runs and throws during import",
    )
    historySeed.commit(
      {
        "atelier.ts": `import { writeFileSync } from "node:fs"\nwriteFileSync(${JSON.stringify(currentMarker)}, "ran")\n${readExample(`${design}-latest.ts`)}`,
      },
      "Upgrade atelier.ts from throwing historical module to current SDK",
    )
    const seedPush = historySeed.push("master")

    const untrusted = repo.clone("untrusted")

    // 1. Untrusted clone: `show` succeeds honestly with ZERO project code executed.
    const showUntrusted = cli.exec<ShowJson>(untrusted.dir, ["show", ITEM_ID], { engine: design, json: true })
    cliCalls++
    const ranWhenUntrusted = existsSync(currentMarker)
    const showUntrustedOk =
      showUntrusted.code === 0 &&
      !ranWhenUntrusted &&
      showUntrusted.json?.policy.status === "untrusted" &&
      showUntrusted.json?.policy.projectCodeAttempted === false &&
      showUntrusted.json?.policy.projectCodeExecuted === false &&
      showUntrusted.json?.policy.projectCodeState === "skipped" &&
      (showUntrusted.json?.policy.unavailableJudgments?.length ?? 0) > 0
    steps.push({
      actor: "auditor",
      checkout: "untrusted",
      command: `show ${ITEM_ID} (trust withheld)`,
      ok: showUntrustedOk,
      outcome: showUntrustedOk ? "ok" : "failed",
      summary: `status=${showUntrusted.json?.policy.status}, state=${showUntrusted.json?.policy.projectCodeState}, ranCode=${ranWhenUntrusted}`,
    })

    // 2. Untrusted clone: `actions` fails closed with structured untrusted policy refusal.
    const actionsUntrusted = cli.exec<ActJson>(untrusted.dir, ["actions", ITEM_ID], {
      actor: REV,
      engine: design,
      json: true,
    })
    cliCalls++
    const actionsUntrustedVerified = verifyExpectedRefusal(
      actionsUntrusted,
      "untrusted",
      `actions ${ITEM_ID} (trust withheld)`,
      {
        command: "actions",
        item: ITEM_ID,
        actor: REV,
        expectedPolicyStatus: "untrusted",
        expectedReason: "has not trusted",
        label: "untrusted actions refusal",
      },
    )
    const actionsUntrustedOk = actionsUntrustedVerified.passed && !existsSync(currentMarker)
    refusals.push({
      action: "actions",
      actor: REV,
      reasons: actionsUntrustedVerified.reasons,
      passed: actionsUntrustedOk,
      expectedReason: "has not trusted",
    })
    steps.push({
      ...actionsUntrustedVerified.step,
      ok: actionsUntrustedOk,
      outcome: actionsUntrustedOk ? "refused" : "failed",
      summary: `${actionsUntrustedVerified.step.summary}, ranCode=${existsSync(currentMarker)}`,
    })

    // 3. Trusted clone reading the throwing historical commit WITH --no-code runs ZERO project code.
    const historical = repo.clone("historical")
    const trustHist = cli.exec(historical.dir, ["trust"], { json: true })
    cliCalls++
    const showThrowingNoCode = cli.exec<ShowJson>(
      historical.dir,
      ["show", ITEM_ID, "--at", throwingCommit, "--no-code"],
      { engine: design, json: true },
    )
    cliCalls++
    const ranUnderNoCode = existsSync(throwingMarker)
    const showNoCodeOk =
      showThrowingNoCode.code === 0 &&
      !ranUnderNoCode &&
      showThrowingNoCode.json?.policy.status === "skipped" &&
      showThrowingNoCode.json?.policy.projectCodeAttempted === false &&
      showThrowingNoCode.json?.policy.projectCodeExecuted === false &&
      showThrowingNoCode.json?.policy.projectCodeState === "skipped" &&
      showThrowingNoCode.json?.reviews[0]?.rationale === "Observed failure before fix and pass after."
    steps.push({
      actor: "auditor",
      checkout: "historical",
      command: `show ${ITEM_ID} --at <throwing-commit> --no-code`,
      ok: showNoCodeOk,
      outcome: showNoCodeOk ? "ok" : "failed",
      summary: `status=${showThrowingNoCode.json?.policy.status}, state=${showThrowingNoCode.json?.policy.projectCodeState}, ranCode=${ranUnderNoCode}`,
    })

    // 4. Trusted clone reading the throwing historical commit WITHOUT --no-code:
    //    record stays readable AND failed evaluation is reported honestly (attempted-failed, never projectCodeExecuted=false).
    const showThrowing = cli.exec<ShowJson>(historical.dir, ["show", ITEM_ID, "--at", throwingCommit], {
      engine: design,
      json: true,
    })
    cliCalls++
    const throwingModuleRan = existsSync(throwingMarker)
    const showThrowingOk =
      showThrowing.code === 0 &&
      throwingModuleRan &&
      showThrowing.json?.policy.status === "load-error" &&
      showThrowing.json?.policy.projectCodeAttempted === true &&
      showThrowing.json?.policy.projectCodeState === "attempted-failed" &&
      showThrowing.json?.policy.projectCodeExecuted !== false &&
      (showThrowing.json?.policy.unavailableJudgments?.length ?? 0) > 0 &&
      showThrowing.json?.reviews[0]?.rationale === "Observed failure before fix and pass after."
    steps.push({
      actor: "auditor",
      checkout: "historical",
      command: `show ${ITEM_ID} --at <throwing-commit>`,
      ok: showThrowingOk,
      outcome: showThrowingOk ? "ok" : "failed",
      summary: `status=${showThrowing.json?.policy.status}, state=${showThrowing.json?.policy.projectCodeState}, attempted=${showThrowing.json?.policy.projectCodeAttempted}, executed=${showThrowing.json?.policy.projectCodeExecuted}, markerWritten=${throwingModuleRan}`,
    })

    // 5. Trusted clone reading an accepted historical ancestor whose module import cannot resolve.
    const showObsolete = cli.exec<ShowJson>(historical.dir, ["show", ITEM_ID, "--at", obsoleteCommit], {
      engine: design,
      json: true,
    })
    cliCalls++
    const showObsoleteOk =
      showObsolete.code === 0 &&
      showObsolete.json?.policy.status === "load-error" &&
      showObsolete.json?.policy.projectCodeAttempted === true &&
      showObsolete.json?.policy.projectCodeState === "attempted-failed" &&
      showObsolete.json?.policy.projectCodeExecuted !== false &&
      (showObsolete.json?.policy.unavailableJudgments?.length ?? 0) > 0 &&
      showObsolete.json?.reviews[0]?.rationale === "Observed failure before fix and pass after."
    steps.push({
      actor: "auditor",
      checkout: "historical",
      command: `show ${ITEM_ID} --at <obsolete-module-commit>`,
      ok: showObsoleteOk,
      outcome: showObsoleteOk ? "ok" : "failed",
      summary: `status=${showObsolete.json?.policy.status}, state=${showObsolete.json?.policy.projectCodeState}, recoveredReview=${Boolean(showObsolete.json?.reviews.length)}`,
    })

    const passed =
      seedPush.ok &&
      trustHist.code === 0 &&
      showUntrustedOk &&
      actionsUntrustedOk &&
      showNoCodeOk &&
      showThrowingOk &&
      showObsoleteOk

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
        projectCodeExecuted: showUntrusted.json?.policy.projectCodeExecuted ?? false,
        projectCodeAttempted: showUntrusted.json?.policy.projectCodeAttempted,
        projectCodeState: showUntrusted.json?.policy.projectCodeState,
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

export function runU3i8Trial(opts?: { readonly cli?: TrialCliRunner }): TrialReport {
  const typechecks = runTypechecks()
  const ownedCli = opts?.cli ? undefined : CompiledTrialCli.build()
  const cli: TrialCliRunner = opts?.cli ?? ownedCli!
  try {
    const designs: readonly DesignKind[] = ["programmable", "fixed"]
    const variants: VariantOutcome[] = []
    for (const design of designs) {
      variants.push(runReviewSlice(cli, design, "default"))
      variants.push(runReviewSlice(cli, design, "latest"))
      variants.push(runReviewSlice(cli, design, "custom-add"))
      variants.push(runReviewSlice(cli, design, "custom-replace"))
      variants.push(runBranchHelperEditCheck(cli, design))
      variants.push(runPreviewDeletePolicyCheck(cli, design))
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
    ownedCli?.dispose()
  }
}

function parseCliBinArg(argv: readonly string[]): string | undefined {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg === "--cli-bin") return argv[i + 1]
    if (arg.startsWith("--cli-bin=")) return arg.slice("--cli-bin=".length)
  }
  return undefined
}

if (import.meta.main) {
  const argv = Bun.argv.slice(2)
  const asJson = argv.includes("--json")
  const cliBin = parseCliBinArg(argv)
  const report = runU3i8Trial(cliBin ? { cli: CompiledTrialCli.fromBinary(cliBin) } : undefined)
  const allOk = report.typechecks.every((t) => t.ok) && report.variants.every((v) => v.passed)
  if (asJson) {
    console.log(JSON.stringify(report, null, 2))
  } else {
    console.log(formatTrialReport(report))
  }
  process.exit(allOk ? 0 : 1)
}
