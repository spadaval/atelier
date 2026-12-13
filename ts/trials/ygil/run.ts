#!/usr/bin/env bun
// Single-command runner for trial `atelier-ygil` (usable from a clean checkout):
//   (cd ts && bun install --frozen-lockfile) && bun ts/trials/ygil/run.ts [--json]
//
// 1. Typechecks all six projects' external `atelier.ts` examples (programmable,
//    changed-rule, and fixed) outside the Atelier source tree against public
//    SDK imports only (`tsc --noEmit`).
// 2. Compiles the standalone `atelier-trial` CLI binary outside the source tree.
// 3. Exercises all six projects from `design.md` (inputs, project helpers,
//    results, changed rules, refused/stale actions, programmable vs fixed,
//    Drydock linked asset vs project-defined ship, grouped delivery without
//    closing unrelated tasks, and routing error vs missing capability).
// 4. Runs the `architecture.md` Attention trial (unified inbox combining real
//    Atelier Desk + compiled CLI + simulated Kiln ADE store/router, draft pin
//    move without committing, stale revision race preserving unsaved work,
//    direct vs relayed answers + local identity limits, and independent
//    Git-only agent recovery without ADE).
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { CompiledTrialCli } from "../runner/cli-harness.ts"
import type { StepTrace, TypecheckOutcome } from "../runner/contract.ts"
import { TrialCheckout, TrialRepo } from "../runner/git-fixture.ts"
import { typecheckExternalFixture } from "../runner/typecheck.ts"
import { listFilesAt, readFileAt } from "../runtime/git.ts"
import { itemYamlPath, serializeYaml } from "../runtime/records.ts"
import { type AttentionTrialOutcome, runAttentionTrial } from "./inbox.ts"
import {
  SANITIZED_LANCE_BLUEPRINT_V1,
  SANITIZED_LANCE_BLUEPRINT_V2,
  SANITIZED_MAKER_KIT_V1,
  SANITIZED_MAKER_KIT_V2,
  SANITIZED_MAKER_KIT_V3,
  SANITIZED_SIM_CHECKER_V1,
  SANITIZED_SIM_CHECKER_V2,
  buildSimCheckerResult,
} from "./kiln-ade.ts"

const EXAMPLES_DIR = join(import.meta.dir, "examples")

function readExample(relPath: string): string {
  return readFileSync(join(EXAMPLES_DIR, relPath), "utf8")
}

export interface ProjectScenarioOutcome {
  readonly project: string
  readonly passed: boolean
  readonly helpers: readonly string[]
  readonly inputsSummary: string
  readonly programmableSteps: readonly StepTrace[]
  readonly changedRuleSummary: string
  readonly fixedComparison: {
    readonly supported: readonly string[]
    readonly refusedOrMissing: readonly {
      readonly action: string
      readonly errorKind: string
      readonly reason: string
    }[]
    readonly duplicatePolicyNeeded: string
  }
  readonly highlights: Readonly<Record<string, unknown>>
}

export interface YgilTrialReport {
  readonly trialId: "atelier-ygil"
  readonly binaryPath: string
  readonly typechecks: readonly TypecheckOutcome[]
  readonly projects: readonly ProjectScenarioOutcome[]
  readonly attention: AttentionTrialOutcome
  readonly simulated: readonly string[]
}

function swapPolicyOnBase(
  checkout: TrialCheckout,
  files: Readonly<Record<string, string>>,
  message: string,
): void {
  checkout.fetch()
  checkout.gitText("checkout", "-q", "master")
  checkout.gitText("merge", "--ff-only", "-q", "origin/master")
  checkout.commit(files, message)
  const pushed = checkout.push("master")
  if (!pushed.ok) throw new Error(`push master failed: ${pushed.stderr}`)
  checkout.fetch()
}

function callCli<T = Record<string, unknown>>(
  cli: CompiledTrialCli,
  checkout: TrialCheckout,
  actor: string,
  args: readonly string[],
  steps: StepTrace[],
  summaryFn: (res: { readonly code: number; readonly json?: T; readonly stdout: string }) => string,
): { readonly code: number; readonly json?: T; readonly stdout: string; readonly stderr: string } {
  const res = cli.exec<T>(checkout.dir, args, { actor, json: true })
  const reasons =
    res.json && typeof res.json === "object" && "reasons" in res.json && Array.isArray((res.json as { reasons?: unknown }).reasons)
      ? ((res.json as { reasons: readonly string[] }).reasons)
      : undefined
  steps.push({
    actor,
    checkout: checkout.name,
    command: args.slice(0, 3).join(" "),
    ok: res.code === 0,
    summary: summaryFn(res),
    ...(reasons?.length ? { reasons } : {}),
  })
  return res
}

export function runAllExternalTypechecks(): readonly TypecheckOutcome[] {
  const specs: { readonly name: string; readonly files: Readonly<Record<string, string>> }[] = [
    // 1. Atelier itself
    {
      name: "atelier-self/programmable",
      files: { "atelier.ts": readExample("atelier-self/atelier.ts"), "helpers.ts": readExample("atelier-self/helpers.ts") },
    },
    {
      name: "atelier-self/fixed",
      files: { "atelier.ts": readExample("atelier-self/atelier-fixed.ts"), "helpers.ts": readExample("atelier-self/helpers.ts") },
    },
    {
      name: "atelier-self/changed-replace",
      files: { "atelier.ts": readExample("atelier-self/atelier-replace.ts"), "helpers.ts": readExample("atelier-self/helpers.ts") },
    },
    {
      name: "atelier-self/changed-all-siblings",
      files: { "atelier.ts": readExample("atelier-self/atelier-all-siblings.ts"), "helpers.ts": readExample("atelier-self/helpers.ts") },
    },
    // 2. Kiln, Drydock
    {
      name: "drydock/programmable-linked-asset",
      files: { "atelier.ts": readExample("drydock/atelier-linked.ts"), "drydock.ts": readExample("drydock/drydock.ts") },
    },
    {
      name: "drydock/programmable-ship-stages",
      files: { "atelier.ts": readExample("drydock/atelier-ship-stages.ts"), "drydock.ts": readExample("drydock/drydock.ts") },
    },
    {
      name: "drydock/changed-strict-freshness",
      files: { "atelier.ts": readExample("drydock/atelier-ship-strict.ts"), "drydock.ts": readExample("drydock/drydock.ts") },
    },
    {
      name: "drydock/fixed",
      files: { "atelier.ts": readExample("drydock/atelier-fixed.ts"), "drydock.ts": readExample("drydock/drydock.ts") },
    },
    // 3. Journal publishing
    {
      name: "journal/programmable",
      files: { "atelier.ts": readExample("journal/atelier.ts"), "journal.ts": readExample("journal/journal.ts") },
    },
    {
      name: "journal/changed-min-2-reports",
      files: { "atelier.ts": readExample("journal/atelier-strict.ts"), "journal.ts": readExample("journal/journal.ts") },
    },
    {
      name: "journal/fixed",
      files: { "atelier.ts": readExample("journal/atelier-fixed.ts"), "journal.ts": readExample("journal/journal.ts") },
    },
    // 4. Construction coordination
    {
      name: "construction/programmable",
      files: { "atelier.ts": readExample("construction/atelier.ts"), "site.ts": readExample("construction/site.ts") },
    },
    {
      name: "construction/changed-require-structural",
      files: { "atelier.ts": readExample("construction/atelier-strict.ts"), "site.ts": readExample("construction/site.ts") },
    },
    {
      name: "construction/fixed",
      files: { "atelier.ts": readExample("construction/atelier-fixed.ts"), "site.ts": readExample("construction/site.ts") },
    },
    // 5. Localization
    {
      name: "localization/programmable",
      files: { "atelier.ts": readExample("localization/atelier.ts"), "catalog.ts": readExample("localization/catalog.ts") },
    },
    {
      name: "localization/changed-placeholder-parity",
      files: { "atelier.ts": readExample("localization/atelier-strict.ts"), "catalog.ts": readExample("localization/catalog.ts") },
    },
    {
      name: "localization/fixed",
      files: { "atelier.ts": readExample("localization/atelier-fixed.ts"), "catalog.ts": readExample("localization/catalog.ts") },
    },
    // 6. Film production
    {
      name: "film/programmable",
      files: { "atelier.ts": readExample("film/atelier.ts"), "screening.ts": readExample("film/screening.ts") },
    },
    {
      name: "film/changed-qc-required",
      files: { "atelier.ts": readExample("film/atelier-strict.ts"), "screening.ts": readExample("film/screening.ts") },
    },
    {
      name: "film/fixed",
      files: { "atelier.ts": readExample("film/atelier-fixed.ts"), "screening.ts": readExample("film/screening.ts") },
    },
  ]
  return specs.map((s) => typecheckExternalFixture(s))
}

function runAtelierSelfScenario(cli: CompiledTrialCli): ProjectScenarioOutcome {
  const steps: StepTrace[] = []
  const initialFiles = {
    "atelier.ts": readExample("atelier-self/atelier.ts"),
    "helpers.ts": readExample("atelier-self/helpers.ts"),
    [itemYamlPath("atelier-k2if")]: serializeYaml({
      id: "atelier-k2if",
      kind: "cutover",
      mission: "atelier-lbf7",
      stage: "open",
      title: "Cut over hosts to TypeScript atelier",
      goal: "Switch installed CLI once required prerequisites land.",
    }),
    [itemYamlPath("atelier-6tem")]: serializeYaml({
      id: "atelier-6tem",
      kind: "change",
      mission: "atelier-lbf7",
      requiredFor: "atelier-k2if",
      stage: "open",
      title: "Let the lead resolve a review that reaches the round limit",
      goal: "Record the lead's ruling and why another review is warranted.",
    }),
    [itemYamlPath("atelier-follow")]: serializeYaml({
      id: "atelier-follow",
      kind: "change",
      mission: "atelier-lbf7",
      stage: "open",
      title: "Polish optional follow-up help wording",
      goal: "Non-blocking follow-up in the same mission.",
    }),
  }

  const repo = TrialRepo.create("atelier-self", initialFiles, "atelier-ygil-self-")
  const fixedRepo = TrialRepo.create(
    "atelier-self-fixed",
    { ...initialFiles, "atelier.ts": readExample("atelier-self/atelier-fixed.ts") },
    "atelier-ygil-self-fixed-",
  )
  try {
    const dev = repo.clone("dev")
    const rev = repo.clone("reviewer")
    cli.exec(dev.dir, ["trust"], { json: true })
    cli.exec(rev.dir, ["trust"], { json: true })

    // 1. Cutover is blocked by atelier-6tem (requiredFor), NOT by atelier-follow; cutover file untouched.
    const k2ifShow = callCli<{ readonly blockers: readonly { id: string; reason: string }[] }>(
      cli,
      dev,
      "agent:lead",
      ["show", "atelier-k2if"],
      steps,
      (r) => `blockers=${(r.json?.blockers ?? []).map((b) => b.id).join(",")}`,
    )
    const k2ifBlockedClaim = callCli(cli, dev, "agent:lead", ["act", "atelier-k2if", "claim"], steps, (r) =>
      r.code === 0 ? "claimed unexpectedly" : "refused: blocked by requiredFor child atelier-6tem",
    )

    // 2. Implement, review, and attempt merge of atelier-6tem without CI check `ts` -> refused!
    callCli(cli, dev, "agent:impl", ["act", "atelier-6tem", "claim"], steps, () => "claimed atelier-6tem")
    dev.commit({ "ts/src/lead.ts": "export const ruling = true\n" }, "Implement lead ruling in ts/")
    callCli(
      cli,
      dev,
      "agent:impl",
      ["act", "atelier-6tem", "submit", "--input", JSON.stringify({ summary: "Add lead ruling" })],
      steps,
      () => "submitted atelier-6tem",
    )
    dev.push("atelier-6tem")
    rev.fetch()
    const head6tem = rev.gitText("rev-parse", "refs/remotes/origin/atelier-6tem")
    callCli(
      cli,
      rev,
      "agent:reviewer",
      [
        "act",
        "atelier-6tem",
        "review",
        "--input",
        JSON.stringify({
          commit: head6tem,
          verdict: "approve",
          checked: ["bun test lead.test.ts"],
          rationale: "Ruling state persists in YAML and survives fresh clone.",
          omissions: ["none"],
        }),
      ],
      steps,
      () => "approved atelier-6tem",
    )
    rev.push("atelier-6tem")
    dev.fetch()

    const mergeRefusedNoCi = callCli(
      cli,
      dev,
      "agent:impl",
      ["act", "atelier-6tem", "merge"],
      steps,
      () => "refused: require-check:ts missing on ts/** change",
    )

    // Pass CI check `ts` in item fields and merge atelier-6tem!
    dev.gitText("checkout", "-q", "atelier-6tem")
    dev.gitText("merge", "--ff-only", "-q", "origin/atelier-6tem")
    const cur6tem = Bun.YAML.parse(readFileAt(dev.dir, dev.head(), itemYamlPath("atelier-6tem"))!) as Record<string, unknown>
    dev.commit(
      { [itemYamlPath("atelier-6tem")]: serializeYaml({ ...cur6tem, fields: { checks: { ts: "passed" } } }) },
      "Record passing ts CI check on atelier-6tem",
    )
    dev.push("atelier-6tem")
    callCli(cli, dev, "agent:impl", ["act", "atelier-6tem", "merge"], steps, () => "merged atelier-6tem -> done")
    dev.push("master")
    dev.fetch()

    // Now atelier-k2if has 0 blockers even though atelier-follow is still open!
    const k2ifUnblocked = callCli<{ readonly blockers: readonly { id: string; reason: string }[] }>(
      cli,
      dev,
      "agent:lead",
      ["show", "atelier-k2if"],
      steps,
      (r) => `blockers after 6tem done=${(r.json?.blockers ?? []).length} (atelier-follow still open)`,
    )

    // 3. Changed rule #1: contrast with allMissionSiblingsBlockCutover (atelier-follow now blocks cutover!).
    swapPolicyOnBase(
      dev,
      { "atelier.ts": readExample("atelier-self/atelier-all-siblings.ts") },
      "Switch cutover blocker policy to all unfinished mission siblings",
    )
    const allSiblingsShow = callCli<{ readonly blockers: readonly { id: string; reason: string }[] }>(
      cli,
      dev,
      "agent:lead",
      ["show", "atelier-k2if"],
      steps,
      (r) => `all-siblings rule blockers=${(r.json?.blockers ?? []).map((b) => b.id).join(",")}`,
    )

    // 4. Changed rule #2: replace review & merge rules on purpose for a local-only repository.
    swapPolicyOnBase(
      dev,
      { "atelier.ts": readExample("atelier-self/atelier-replace.ts") },
      "Replace review & merge rules for solo local-only repository",
    )
    callCli(cli, dev, "agent:solo", ["act", "atelier-follow", "claim"], steps, () => "claimed atelier-follow")
    dev.commit({ "ts/src/help.ts": "export const helpText = 'clear'\n" }, "Polish help wording")
    callCli(
      cli,
      dev,
      "agent:solo",
      ["act", "atelier-follow", "submit", "--input", JSON.stringify({ summary: "Polish help text" })],
      steps,
      () => "submitted atelier-follow",
    )
    const followHead = dev.head()
    const soloSelfApprove = callCli(
      cli,
      dev,
      "agent:solo",
      [
        "act",
        "atelier-follow",
        "review",
        "--input",
        JSON.stringify({
          commit: followHead,
          verdict: "approve",
          checked: ["local smoke"],
          rationale: "Solo local repo replaced independent-review intentionally.",
          omissions: ["remote CI"],
        }),
      ],
      steps,
      () => "self-approved under replace rule",
    )
    const localMergeRefused = callCli(
      cli,
      dev,
      "agent:solo",
      ["act", "atelier-follow", "merge"],
      steps,
      () => "refused: replaced merge rule requires localSmoke=passed",
    )

    // 5. Fixed comparison: verify `@atelier/fixed` runs the exact same cutover blocker + CI merge guard cleanly!
    const fixedDev = fixedRepo.clone("fixed-dev")
    cli.exec(fixedDev.dir, ["trust"], { json: true })
    const fixedShow = cli.exec<{ readonly blockers: readonly { id: string }[] }>(
      fixedDev.dir,
      ["show", "atelier-k2if"],
      { actor: "agent:lead", json: true },
    )
    const fixedClaimRefused = cli.exec<{ readonly reasons?: readonly string[] }>(
      fixedDev.dir,
      ["act", "atelier-k2if", "claim"],
      { actor: "agent:lead", json: true },
    )

    // Check that atelier-k2if.yaml itself was never modified when atelier-6tem declared requiredFor and merged.
    const k2ifHistory = dev.gitText("log", "--format=%H", "--", itemYamlPath("atelier-k2if")).split("\n").filter(Boolean)
    const k2ifFileUntouched = k2ifHistory.length === 1

    const passed =
      k2ifFileUntouched &&
      (k2ifShow.json?.blockers.map((b) => b.id).join(",") ?? "") === "atelier-6tem" &&
      k2ifBlockedClaim.code !== 0 &&
      mergeRefusedNoCi.code !== 0 &&
      (k2ifUnblocked.json?.blockers.length ?? -1) === 0 &&
      (allSiblingsShow.json?.blockers.map((b) => b.id).join(",") ?? "") === "atelier-follow" &&
      soloSelfApprove.code === 0 &&
      localMergeRefused.code !== 0 &&
      (fixedShow.json?.blockers.map((b) => b.id).join(",") ?? "") === "atelier-6tem" &&
      fixedClaimRefused.code !== 0

    return {
      project: "1. Atelier itself",
      passed,
      helpers: ["examples/atelier-self/helpers.ts", "@atelier/github (requireCheck)"],
      inputsSummary: "atelier-k2if (cutover), atelier-6tem (requiredFor: atelier-k2if), atelier-follow (unrelated sibling)",
      programmableSteps: steps,
      changedRuleSummary:
        "Switched blockers from requiredFor-only (0 blockers once 6tem merged) to all-siblings (atelier-follow blocked cutover), and replaced review+merge rules for a solo local repo (self-review allowed, localSmoke required).",
      fixedComparison: {
        supported: [
          "Derived cutover blockers (`requiredFor`) worked identically without editing atelier-k2if.yaml",
          "Adding `@atelier/github` `requireCheck(\"ts\")` kept `independent-review` in force",
          "Replacing review & merge rules works identically via `RuleAdjustment`",
        ],
        refusedOrMissing: [],
        duplicatePolicyNeeded: "None — Atelier itself is an engineering workflow, so both designs express every rule cleanly.",
      },
      highlights: {
        k2ifFileUntouched,
        requiredForBlockersBeforeMerge: k2ifShow.json?.blockers.map((b) => b.id),
        requiredForBlockersAfter6temMerged: k2ifUnblocked.json?.blockers.map((b) => b.id),
        allSiblingsBlockersAfter6temMerged: allSiblingsShow.json?.blockers.map((b) => b.id),
        fixedCutoverBlockersMatch: fixedShow.json?.blockers.map((b) => b.id),
      },
    }
  } finally {
    repo.dispose()
    fixedRepo.dispose()
  }
}

function runDrydockScenario(cli: CompiledTrialCli): ProjectScenarioOutcome {
  const steps: StepTrace[] = []
  const simV1 = buildSimCheckerResult({
    target: "lance",
    blueprintPath: "src/ships/fleet/lance.ts",
    blueprintText: SANITIZED_LANCE_BLUEPRINT_V1,
    toolText: SANITIZED_SIM_CHECKER_V1,
    makerKitPath: "src/ships/maker-kit/ironvane.ts",
    makerKitText: SANITIZED_MAKER_KIT_V1,
    passed: true,
    tracksMakerKit: false,
  })

  const baseFiles: Record<string, string> = {
    "atelier.ts": readExample("drydock/atelier-linked.ts"),
    "drydock.ts": readExample("drydock/drydock.ts"),
    "src/ships/fleet/lance.ts": SANITIZED_LANCE_BLUEPRINT_V1,
    "src/ships/maker-kit/ironvane.ts": SANITIZED_MAKER_KIT_V1,
    "tools/sim-checker/check.ts": SANITIZED_SIM_CHECKER_V1,
    ".kiln/results/sim-checker/result.json": `${JSON.stringify(simV1, null, 2)}\n`,
    // Linked asset design question
    [itemYamlPath("lance-cooling")]: serializeYaml({
      id: "lance-cooling",
      kind: "design-question",
      stage: "open",
      title: "Review Lance cooling loop redesign",
      goal: "Approve or reject the split hot loop topology on Lance.",
      fields: {
        assetId: "lance",
        blueprint: "src/ships/fleet/lance.ts",
        makerKit: "src/ships/maker-kit/ironvane.ts",
        recordedMakerKitDigest: simV1.makerKitDigest,
      },
    }),
    // Project-defined ship asset item
    [itemYamlPath("lance-ship")]: serializeYaml({
      id: "lance-ship",
      kind: "ship",
      stage: "concept",
      title: "Lance patrol corvette certification",
      goal: "Advance Lance through concept -> systems -> lighting -> certified.",
      fields: {
        blueprint: "src/ships/fleet/lance.ts",
        hullClass: "corvette",
        makerKit: "src/ships/maker-kit/ironvane.ts",
        recordedMakerKitDigest: simV1.makerKitDigest,
      },
    }),
    // Grouped delivery tracking item (`kind: "code"` so it passes full independent review + suitePassed!)
    [itemYamlPath("drydock-ships-pipeline")]: serializeYaml({
      id: "drydock-ships-pipeline",
      kind: "code",
      mission: "ships-pipeline",
      stage: "open",
      title: "Grouped ships-pipeline tools delivery",
      goal: "Land compiler, budgets, and sim-core tools while leaving game integration and unstarted tasks open.",
      fields: {
        contributesTo: ["tsk-70", "tsk-71", "tsk-72"],
        suite: "passed",
      },
    }),
    // Grouped delivery tasks (reproducing ships-pipeline without closing unrelated tasks!)
    [itemYamlPath("tsk-70")]: serializeYaml({
      id: "tsk-70",
      kind: "code",
      mission: "ships-pipeline",
      stage: "open",
      title: "Ship definition and compiler",
      goal: "Compile ship TypeScript definitions to data output.",
      fields: { deliveryGroup: "ships-pipeline-tools", suite: "passed" },
    }),
    [itemYamlPath("tsk-71")]: serializeYaml({
      id: "tsk-71",
      kind: "code",
      mission: "ships-pipeline",
      stage: "open",
      title: "Design basis and budgets",
      goal: "Compute radiator and electrical budgets.",
      fields: { deliveryGroup: "ships-pipeline-tools", suite: "passed" },
    }),
    [itemYamlPath("tsk-72")]: serializeYaml({
      id: "tsk-72",
      kind: "code",
      mission: "ships-pipeline",
      stage: "open",
      title: "Network sim core (tool + game integration)",
      goal: "Tool solver runs cleanly, and game runtime reads compiled ship output.",
      fields: { deliveryGroup: "ships-pipeline-tools", toolDelivered: false, gameIntegrated: false, suite: "passed" },
    }),
    [itemYamlPath("tsk-77")]: serializeYaml({
      id: "tsk-77",
      kind: "code",
      mission: "ships-pipeline",
      stage: "open",
      title: "Generated hull and structure",
      goal: "Unstarted task that must NOT be closed by tool delivery.",
    }),
    [itemYamlPath("tsk-79")]: serializeYaml({
      id: "tsk-79",
      kind: "code",
      mission: "ships-pipeline",
      stage: "open",
      title: "Track maker-kit and compiler inputs in ship workflow freshness",
      goal: "Unstarted task that must NOT be closed by tool delivery.",
    }),
  }

  const repo = TrialRepo.create("drydock", baseFiles, "atelier-ygil-drydock-")
  const fixedRepo = TrialRepo.create(
    "drydock-fixed",
    { ...baseFiles, "atelier.ts": readExample("drydock/atelier-fixed.ts") },
    "atelier-ygil-drydock-fixed-",
  )

  try {
    const dev = repo.clone("dev")
    const rev = repo.clone("reviewer")
    cli.exec(dev.dir, ["trust"], { json: true })
    cli.exec(rev.dir, ["trust"], { json: true })

    // A. Routing errors vs Missing capability!
    // Routing error #1: `atelier-linked.ts` registers `code` and `design-question`, NOT `ship`.
    const routeErrUnregisteredKind = callCli<{ readonly errorKind?: string; readonly registeredKinds?: readonly string[] }>(
      cli,
      dev,
      "design-owner:sumeet",
      ["actions", "lance-ship"],
      steps,
      (r) => `errorKind=${r.json?.errorKind ?? "none"} (ship not registered in linked-asset project)`,
    )
    // Routing error #2: sending `merge` (a `code` action) to `lance-cooling` (`design-question`).
    const routeErrWrongAction = callCli<{ readonly errorKind?: string }>(
      cli,
      dev,
      "design-owner:sumeet",
      ["act", "lance-cooling", "merge"],
      steps,
      (r) => `errorKind=${r.json?.errorKind ?? "none"} (merge belongs to code, not design-question)`,
    )

    // B. Linked-asset design question: decide on branch `lance-cooling`, then edit
    // the linked ship on `master` (cross-branch, WITHOUT merging or deleting `lance-cooling`)!
    const nonOwnerRefused = callCli(
      cli,
      dev,
      "agent:shipwright",
      [
        "act",
        "lance-cooling",
        "decide",
        "--input",
        JSON.stringify({ revision: simV1.shipDigest, choice: "approve", rationale: "Looks fine." }),
      ],
      steps,
      () => "refused: agent:shipwright is not design-owner",
    )
    callCli(
      cli,
      dev,
      "design-owner:sumeet",
      [
        "act",
        "lance-cooling",
        "decide",
        "--input",
        JSON.stringify({ revision: simV1.shipDigest, choice: "approve-v1", rationale: "V1 cooling margins look balanced in ADE." }),
      ],
      steps,
      () => `decided lance-cooling @ ${simV1.shipDigest}`,
    )
    dev.push("lance-cooling")
    const verifyV1Fresh = callCli(
      cli,
      dev,
      "agent:shipwright",
      ["act", "lance-cooling", "verify"],
      steps,
      () => `verified lance-cooling fresh @ ${simV1.shipDigest}`,
    )
    dev.push("lance-cooling")

    // Separate code delivery updates the ship blueprint + matching sim-checker result on `master`
    // while `lance-cooling` stays untouched on its own decision branch!
    const simV2 = buildSimCheckerResult({
      target: "lance",
      blueprintPath: "src/ships/fleet/lance.ts",
      blueprintText: SANITIZED_LANCE_BLUEPRINT_V2,
      toolText: SANITIZED_SIM_CHECKER_V1,
      makerKitPath: "src/ships/maker-kit/ironvane.ts",
      makerKitText: SANITIZED_MAKER_KIT_V1,
      passed: true,
      tracksMakerKit: false,
    })
    rev.gitText("checkout", "-q", "master")
    rev.commit(
      {
        "src/ships/fleet/lance.ts": SANITIZED_LANCE_BLUEPRINT_V2,
        ".kiln/results/sim-checker/result.json": `${JSON.stringify(simV2, null, 2)}\n`,
      },
      "Separate delivery: update Lance blueprint V2 and matching sim-checker on master",
    )
    rev.push("master")
    dev.fetch()

    // Cross-branch discovery AND execution must both see the aged decision against accepted base V2!
    const crossBranchDiscoveryAfterV2 = cli.exec<{
      readonly actions: readonly { readonly action: string; readonly allowed: boolean; readonly reasons: readonly string[]; readonly guidance: readonly string[] }[]
    }>(dev.dir, ["actions", "lance-cooling"], { actor: "design-owner:sumeet", json: true })
    const verifyOfferAfterV2 = crossBranchDiscoveryAfterV2.json?.actions.find((a) => a.action === "verify")
    const decideOfferAfterV2 = crossBranchDiscoveryAfterV2.json?.actions.find((a) => a.action === "decide")
    const crossBranchDiscoveryStale =
      verifyOfferAfterV2?.allowed === false &&
      verifyOfferAfterV2.reasons.some((r) => r.includes("stale")) &&
      Boolean(decideOfferAfterV2?.guidance.some((g) => g.includes(simV2.shipDigest)))

    const staleAfterBlueprintEdit = callCli(
      cli,
      dev,
      "agent:shipwright",
      ["act", "lance-cooling", "verify"],
      steps,
      () => "refused cross-branch: decision stale after master delivered Lance V2 (kiln:asset-digest)",
    )
    const staleV1DecideRefused = callCli(
      cli,
      dev,
      "design-owner:sumeet",
      [
        "act",
        "lance-cooling",
        "decide",
        "--input",
        JSON.stringify({ revision: simV1.shipDigest, choice: "approve-v1-again", rationale: "Targeting stale V1." }),
      ],
      steps,
      () => "refused cross-branch: decide targeting stale V1 rejected on live master V2",
    )
    callCli(
      cli,
      dev,
      "design-owner:sumeet",
      [
        "act",
        "lance-cooling",
        "decide",
        "--input",
        JSON.stringify({ revision: simV2.shipDigest, choice: "approve-v2", rationale: "Approved V2 with CV-204 valve." }),
      ],
      steps,
      () => `re-decided lance-cooling @ ${simV2.shipDigest} (without merging master into lance-cooling)`,
    )
    dev.push("lance-cooling")

    // Edit MAKER KIT on `master` (TSK-79 untracked gap: `tracksMakerKit: false`):
    // Kiln digest stays simV2.shipDigest, while freshness is UNKNOWN on both discovery and execution!
    rev.commit(
      { "src/ships/maker-kit/ironvane.ts": SANITIZED_MAKER_KIT_V2 },
      "Separate delivery: edit Ironvane maker kit V2 on master (untracked by Kiln sim-checker, TSK-79)",
    )
    rev.push("master")
    dev.fetch()
    const unknownDiscoveryAfterKitV2 = cli.exec<{
      readonly actions: readonly { readonly action: string; readonly allowed: boolean; readonly reasons: readonly string[] }[]
    }>(dev.dir, ["actions", "lance-cooling"], { actor: "agent:shipwright", json: true })
    const unknownDiscoveryReported =
      unknownDiscoveryAfterKitV2.json?.actions.find((a) => a.action === "verify")?.allowed === false &&
      Boolean(unknownDiscoveryAfterKitV2.json?.actions.find((a) => a.action === "verify")?.reasons.some((r) => r.includes("unknown")))
    const unknownAfterMakerKitEdit = callCli(
      cli,
      dev,
      "agent:shipwright",
      ["act", "lance-cooling", "verify"],
      steps,
      () => "refused cross-branch: freshness unknown after maker-kit edit on master (atelier:untracked-dependency-check)",
    )

    // C. Grouped delivery without closing unrelated tasks (ships-pipeline):
    // Goes through real `atelier-trial` claim -> submit -> independent review -> merge (enforcing suitePassed!).
    // Updates tsk-70 (done), tsk-71 (done), tsk-72 (open: toolDelivered=true, gameIntegrated=false),
    // and never touches unrelated tsk-77 or tsk-79!
    const preDeliveryMaster = dev.gitText("rev-parse", "origin/master")
    callCli(cli, dev, "agent:shipwright", ["act", "drydock-ships-pipeline", "claim"], steps, () => "claimed grouped delivery drydock-ships-pipeline")
    dev.commit(
      {
        "tools/ships/compiler.ts": "export const compiled = true\n",
        "tools/ships/budgets.ts": "export const budgets = true\n",
        "tools/ships/sim-core.ts": "export const simToolReady = true\n",
        [itemYamlPath("tsk-70")]: serializeYaml({
          id: "tsk-70",
          kind: "code",
          mission: "ships-pipeline",
          stage: "done",
          title: "Ship definition and compiler",
          goal: "Compile ship TypeScript definitions to data output.",
          fields: { deliveredBy: "drydock-ships-pipeline", outcome: "done" },
        }),
        [itemYamlPath("tsk-71")]: serializeYaml({
          id: "tsk-71",
          kind: "code",
          mission: "ships-pipeline",
          stage: "done",
          title: "Design basis and budgets",
          goal: "Compute radiator and electrical budgets.",
          fields: { deliveredBy: "drydock-ships-pipeline", outcome: "done" },
        }),
        [itemYamlPath("tsk-72")]: serializeYaml({
          id: "tsk-72",
          kind: "code",
          mission: "ships-pipeline",
          stage: "open",
          title: "Network sim core (tool + game integration)",
          goal: "Tool solver runs cleanly, and game runtime reads compiled ship output.",
          fields: {
            deliveredBy: "drydock-ships-pipeline",
            toolDelivered: true,
            gameIntegrated: false,
            remaining: "Game still runs on sim/src/lib.rs and ignores compiled ship output.",
          },
        }),
      },
      "Grouped delivery drydock-ships-pipeline: close tsk-70/71, keep tsk-72 open for game, leave tsk-77/79 untouched",
    )
    callCli(
      cli,
      dev,
      "agent:shipwright",
      ["act", "drydock-ships-pipeline", "submit", "--input", JSON.stringify({ summary: "Deliver ships-pipeline tools (tsk-70/71 done; tsk-72 tool-only; tsk-77/79 untouched)" })],
      steps,
      () => "submitted grouped delivery drydock-ships-pipeline",
    )
    dev.push("drydock-ships-pipeline")
    rev.fetch()
    const deliveryHead = rev.gitText("rev-parse", "refs/remotes/origin/drydock-ships-pipeline")
    callCli(
      cli,
      rev,
      "agent:reviewer",
      [
        "act",
        "drydock-ships-pipeline",
        "review",
        "--input",
        JSON.stringify({
          commit: deliveryHead,
          verdict: "approve",
          checked: ["ships compiler/budgets/sim-core tool suite", "verified tsk-77 and tsk-79 untouched"],
          rationale: "Grouped delivery advances tools without prematurely closing game-integration or unstarted tasks.",
          omissions: ["game runtime wiring (tracked separately in tsk-72)"],
        }),
      ],
      steps,
      () => "approved grouped delivery drydock-ships-pipeline",
    )
    rev.push("drydock-ships-pipeline")
    dev.fetch()
    callCli(cli, dev, "agent:shipwright", ["act", "drydock-ships-pipeline", "merge"], steps, () => "merged grouped delivery (suitePassed verified)")
    dev.push("master")
    dev.fetch()
    const deliveryDiffFiles = dev
      .gitText("diff", "--name-only", `${preDeliveryMaster}..origin/master`)
      .split("\n")
      .filter(Boolean)
    const unrelatedTasksUntouched =
      !deliveryDiffFiles.includes(itemYamlPath("tsk-77")) &&
      !deliveryDiffFiles.includes(itemYamlPath("tsk-79"))

    const groupedStages: Record<string, string> = {}
    for (const id of ["tsk-70", "tsk-71", "tsk-72", "tsk-77", "tsk-79"]) {
      const shown = cli.exec<{ readonly item: { readonly stage: string } }>(dev.dir, ["show", id], { json: true })
      groupedStages[id] = shown.json?.item.stage ?? "missing"
    }
    steps.push({
      actor: "agent:lead",
      checkout: dev.name,
      command: "grouped-delivery ships-pipeline",
      ok: unrelatedTasksUntouched,
      summary: `stages after reviewed merge: ${Object.entries(groupedStages).map(([k, v]) => `${k}=${v}`).join(", ")} (tsk-77/79 untouched=${unrelatedTasksUntouched})`,
    })

    // D. Competing implementation: project-defined ship stages (`atelier-ship-stages.ts`) + changed rule (`atelier-ship-strict.ts`)!
    swapPolicyOnBase(
      dev,
      { "atelier.ts": readExample("drydock/atelier-ship-stages.ts") },
      "Adopt project-defined ship certification stages in atelier.ts",
    )
    // Start candidate ship branch `lance-ship` with V1 blueprint/maker-kit and updated V2 sim-checker tool (without rerunning)
    // -> verify-systems refused as stale!
    dev.gitText("checkout", "-q", "-b", "lance-ship")
    dev.commit(
      {
        "src/ships/fleet/lance.ts": SANITIZED_LANCE_BLUEPRINT_V1,
        "src/ships/maker-kit/ironvane.ts": SANITIZED_MAKER_KIT_V1,
        "tools/sim-checker/check.ts": SANITIZED_SIM_CHECKER_V2,
      },
      "Candidate ship branch: update sim-checker threshold without rerunning",
    )
    const staleToolRefused = callCli(
      cli,
      dev,
      "agent:shipwright",
      ["act", "lance-ship", "verify-systems"],
      steps,
      () => "refused: sim-checker tool bytes changed (kiln:sim-checker stale)",
    )
    // Re-run sim-checker with V2 tool -> verify-systems and set-lighting succeed!
    const simShipClean = buildSimCheckerResult({
      target: "lance",
      blueprintPath: "src/ships/fleet/lance.ts",
      blueprintText: SANITIZED_LANCE_BLUEPRINT_V1,
      toolText: SANITIZED_SIM_CHECKER_V2,
      makerKitPath: "src/ships/maker-kit/ironvane.ts",
      makerKitText: SANITIZED_MAKER_KIT_V1,
      passed: true,
      tracksMakerKit: false,
    })
    dev.commit(
      { ".kiln/results/sim-checker/result.json": `${JSON.stringify(simShipClean, null, 2)}\n` },
      "Rerun sim-checker with updated threshold",
    )
    callCli(cli, dev, "agent:shipwright", ["act", "lance-ship", "verify-systems"], steps, () => "concept -> systems")
    callCli(
      cli,
      dev,
      "agent:shipwright",
      ["act", "lance-ship", "set-lighting", "--input", JSON.stringify({ lightTargetLux: 140 })],
      steps,
      () => "systems -> lighting (140 lux)",
    )
    // Edit maker-kit -> under non-strict policy (`atelier-ship-stages.ts`), Kiln's TSK-79 blind spot lets
    // `actions lance-ship` offer `certify` as allowed; under CHANGED RULE (`atelier-ship-strict.ts`), `certify` is REFUSED!
    dev.commit({ "src/ships/maker-kit/ironvane.ts": SANITIZED_MAKER_KIT_V2 }, "Edit maker kit before certification")
    dev.push("lance-ship")
    const nonStrictActions = cli.exec<{ readonly actions: readonly { action: string; allowed: boolean }[] }>(
      dev.dir,
      ["actions", "lance-ship"],
      { actor: "design-owner:sumeet", json: true },
    )
    const nonStrictAllowedCertifyOnUnknown =
      nonStrictActions.json?.actions.find((a) => a.action === "certify")?.allowed === true

    swapPolicyOnBase(
      dev,
      { "atelier.ts": readExample("drydock/atelier-ship-strict.ts") },
      "Tighten ship policy: refuse certification when maker-kit freshness is unknown",
    )
    const strictUnknownCertifyRefused = callCli(
      cli,
      dev,
      "design-owner:sumeet",
      [
        "act",
        "lance-ship",
        "certify",
        "--input",
        JSON.stringify({ digest: simShipClean.shipDigest, rationale: "Attempting certify with changed maker kit." }),
      ],
      steps,
      () => "refused by strict changed rule: unknown freshness after maker-kit edit",
    )
    // First audit repair: rerun sim-checker with `tracksMakerKit: true` -> certification succeeds (`lighting -> certified`)!
    dev.gitText("checkout", "-q", "lance-ship")
    const simShipAudited = buildSimCheckerResult({
      target: "lance",
      blueprintPath: "src/ships/fleet/lance.ts",
      blueprintText: SANITIZED_LANCE_BLUEPRINT_V1,
      toolText: SANITIZED_SIM_CHECKER_V2,
      makerKitPath: "src/ships/maker-kit/ironvane.ts",
      makerKitText: SANITIZED_MAKER_KIT_V2,
      passed: true,
      tracksMakerKit: true,
    })
    const curShipYaml = Bun.YAML.parse(readFileAt(dev.dir, dev.head(), itemYamlPath("lance-ship"))!) as Record<string, unknown>
    const curShipFields = (curShipYaml.fields ?? {}) as Record<string, unknown>
    dev.commit(
      {
        ".kiln/results/sim-checker/result.json": `${JSON.stringify(simShipAudited, null, 2)}\n`,
        [itemYamlPath("lance-ship")]: serializeYaml({
          ...curShipYaml,
          fields: { ...curShipFields, recordedMakerKitDigest: simShipAudited.makerKitDigest },
        }),
      },
      "Rerun sim-checker with maker-kit input audit (tracksMakerKit: true)",
    )
    const shipCertified = callCli(
      cli,
      dev,
      "design-owner:sumeet",
      [
        "act",
        "lance-ship",
        "certify",
        "--input",
        JSON.stringify({ digest: simShipAudited.shipDigest, rationale: "Maker-kit heat exchanger change audited and sim-checker rerun passed." }),
      ],
      steps,
      () => `lighting -> certified @ ${simShipAudited.shipDigest} (audited maker-kit digest included)`,
    )

    // Extend strict audited path beyond first repair (Finding 2):
    // 1. Land audited sim-checker (`tracksMakerKit: true`) for maker kit V2 on `master` and decide `lance-cooling`.
    const simBaseAuditedV2 = buildSimCheckerResult({
      target: "lance",
      blueprintPath: "src/ships/fleet/lance.ts",
      blueprintText: SANITIZED_LANCE_BLUEPRINT_V2,
      toolText: SANITIZED_SIM_CHECKER_V1,
      makerKitPath: "src/ships/maker-kit/ironvane.ts",
      makerKitText: SANITIZED_MAKER_KIT_V2,
      passed: true,
      tracksMakerKit: true,
    })
    rev.fetch()
    rev.gitText("checkout", "-q", "master")
    rev.gitText("merge", "--ff-only", "-q", "origin/master")
    rev.commit(
      { ".kiln/results/sim-checker/result.json": `${JSON.stringify(simBaseAuditedV2, null, 2)}\n` },
      "Land audited sim-checker (tracksMakerKit: true) on master for maker kit V2",
    )
    rev.push("master")
    dev.fetch()
    const decidedAuditedV2 = callCli(
      cli,
      dev,
      "design-owner:sumeet",
      [
        "act",
        "lance-cooling",
        "decide",
        "--input",
        JSON.stringify({ revision: simBaseAuditedV2.shipDigest, choice: "approve-audited-v2", rationale: "Audited maker kit V2 passes sim-checker." }),
      ],
      steps,
      () => `decided lance-cooling on audited revision ${simBaseAuditedV2.shipDigest}`,
    )
    dev.push("lance-cooling")

    // 2. Edit maker kit AGAIN (V2 -> V3) on `master` WITHOUT rerunning audited sim-checker:
    //    both the old check AND the old decision must be refused as STALE!
    const simBaseAuditedV3 = buildSimCheckerResult({
      target: "lance",
      blueprintPath: "src/ships/fleet/lance.ts",
      blueprintText: SANITIZED_LANCE_BLUEPRINT_V2,
      toolText: SANITIZED_SIM_CHECKER_V1,
      makerKitPath: "src/ships/maker-kit/ironvane.ts",
      makerKitText: SANITIZED_MAKER_KIT_V3,
      passed: true,
      tracksMakerKit: true,
    })
    rev.commit(
      { "src/ships/maker-kit/ironvane.ts": SANITIZED_MAKER_KIT_V3 },
      "Second maker-kit edit (V2 -> V3) on master after audit repair",
    )
    rev.push("master")
    dev.fetch()
    const postAuditOldCheckRefusedOnVerify = callCli(
      cli,
      dev,
      "agent:shipwright",
      ["act", "lance-cooling", "verify"],
      steps,
      () => "refused post-audit: tracked maker-kit V2 -> V3 invalidated sim-checker check (kiln:sim-checker stale)",
    )
    const postAuditStaleCheckRefusedOnDecide = callCli(
      cli,
      dev,
      "design-owner:sumeet",
      [
        "act",
        "lance-cooling",
        "decide",
        "--input",
        JSON.stringify({ revision: simBaseAuditedV3.shipDigest, choice: "approve-v3-premature", rationale: "Deciding before rerunning audited check." }),
      ],
      steps,
      () => "refused post-audit: strict sim-checker-fresh refused decision before audited check rerun",
    )

    // 3. Rerun audited sim-checker on V3 -> revision changes (`V3 !== V2`), so the OLD V2 decision is STILL stale!
    rev.commit(
      { ".kiln/results/sim-checker/result.json": `${JSON.stringify(simBaseAuditedV3, null, 2)}\n` },
      "Rerun audited sim-checker (tracksMakerKit: true) on maker kit V3",
    )
    rev.push("master")
    dev.fetch()
    const postAuditOldDecisionStillStale = callCli(
      cli,
      dev,
      "agent:shipwright",
      ["act", "lance-cooling", "verify"],
      steps,
      () => "refused post-audit: old V2 decision still stale against new audited V3 revision (kiln:asset-digest)",
    )
    const postAuditNewDecision = callCli(
      cli,
      dev,
      "design-owner:sumeet",
      [
        "act",
        "lance-cooling",
        "decide",
        "--input",
        JSON.stringify({ revision: simBaseAuditedV3.shipDigest, choice: "approve-audited-v3", rationale: "Reran audited sim-checker on maker kit V3; cooling margin verified." }),
      ],
      steps,
      () => `decided lance-cooling on new audited revision ${simBaseAuditedV3.shipDigest}`,
    )
    const postAuditVerifyFresh = callCli(
      cli,
      dev,
      "agent:shipwright",
      ["act", "lance-cooling", "verify"],
      steps,
      () => `verified lance-cooling fresh @ ${simBaseAuditedV3.shipDigest}`,
    )

    // E. Fixed comparison: code tasks work, but `decide` and `verify-systems` fail with missing-capability!
    const fixedDev = fixedRepo.clone("fixed-dev")
    cli.exec(fixedDev.dir, ["trust"], { json: true })
    const fixedCodeClaim = cli.exec(fixedDev.dir, ["act", "tsk-70", "claim"], { actor: "agent:dev", json: true })
    const fixedDecideMissing = cli.exec<{ readonly errorKind?: string; readonly reasons?: readonly string[] }>(
      fixedDev.dir,
      ["act", "lance-cooling", "decide", "--input", JSON.stringify({ revision: simV1.shipDigest, choice: "approve", rationale: "ok" })],
      { actor: "design-owner:sumeet", json: true },
    )
    const fixedShipMissing = cli.exec<{ readonly errorKind?: string; readonly reasons?: readonly string[] }>(
      fixedDev.dir,
      ["act", "lance-ship", "verify-systems"],
      { actor: "agent:shipwright", json: true },
    )

    const auditedRevisionChangedOnKitEdit = simBaseAuditedV3.shipDigest !== simBaseAuditedV2.shipDigest
    const passed =
      routeErrUnregisteredKind.code !== 0 &&
      routeErrUnregisteredKind.json?.errorKind === "routing-error" &&
      routeErrWrongAction.code !== 0 &&
      routeErrWrongAction.json?.errorKind === "routing-error" &&
      nonOwnerRefused.code !== 0 &&
      verifyV1Fresh.code === 0 &&
      crossBranchDiscoveryStale &&
      staleAfterBlueprintEdit.code !== 0 &&
      staleV1DecideRefused.code !== 0 &&
      unknownDiscoveryReported &&
      unknownAfterMakerKitEdit.code !== 0 &&
      unrelatedTasksUntouched &&
      groupedStages["tsk-70"] === "done" &&
      groupedStages["tsk-71"] === "done" &&
      groupedStages["tsk-72"] === "open" &&
      groupedStages["tsk-77"] === "open" &&
      groupedStages["tsk-79"] === "open" &&
      staleToolRefused.code !== 0 &&
      nonStrictAllowedCertifyOnUnknown &&
      strictUnknownCertifyRefused.code !== 0 &&
      shipCertified.code === 0 &&
      decidedAuditedV2.code === 0 &&
      auditedRevisionChangedOnKitEdit &&
      postAuditOldCheckRefusedOnVerify.code !== 0 &&
      postAuditStaleCheckRefusedOnDecide.code !== 0 &&
      postAuditOldDecisionStillStale.code !== 0 &&
      postAuditNewDecision.code === 0 &&
      postAuditVerifyFresh.code === 0 &&
      fixedCodeClaim.code === 0 &&
      fixedDecideMissing.code !== 0 &&
      fixedDecideMissing.json?.errorKind === "missing-capability" &&
      fixedShipMissing.code !== 0 &&
      fixedShipMissing.json?.errorKind === "missing-capability"

    return {
      project: "2. Kiln, Drydock",
      passed,
      helpers: ["examples/drydock/drydock.ts (ship, candidateShip, assessShipFreshness, simCheckerFreshRule, openInAde, suitePassed, shipStagesWorkflow)"],
      inputsSummary: "lance-cooling (design-question on accepted base), lance-ship (candidate ship), tsk-70/71/72/77/79 (grouped ships-pipeline code tasks)",
      programmableSteps: steps,
      changedRuleSummary:
        "Tightened Drydock policy (`strictFreshness: true` + `simCheckerFreshRule`) to refuse ship certification/decisions when TSK-79 maker-kit freshness is unknown, and once audited (`tracksMakerKit: true`), to invalidate both old checks and old decisions on subsequent maker-kit edits.",
      fixedComparison: {
        supported: [
          "Code tasks (`tsk-70`..`tsk-79`) with `suitePassed` merge rule work cleanly",
        ],
        refusedOrMissing: [
          {
            action: "decide (on lance-cooling)",
            errorKind: fixedDecideMissing.json?.errorKind ?? "missing-capability",
            reason: fixedDecideMissing.json?.reasons?.[0] ?? "unknown action",
          },
          {
            action: "verify-systems (on lance-ship)",
            errorKind: fixedShipMissing.json?.errorKind ?? "missing-capability",
            reason: fixedShipMissing.json?.reasons?.[0] ?? "unknown action",
          },
        ],
        duplicatePolicyNeeded:
          "Under fixed, `design-question` freshness and `ship` stages (`concept -> systems -> lighting -> certified`) must live in a separate Kiln workflow engine outside Atelier (duplicating status/gate evaluation and inbox routing).",
      },
      highlights: {
        routingErrorUnregisteredKind: routeErrUnregisteredKind.json?.errorKind,
        routingErrorWrongAction: routeErrWrongAction.json?.errorKind,
        fixedMissingCapabilityDecide: fixedDecideMissing.json?.errorKind,
        fixedMissingCapabilityShip: fixedShipMissing.json?.errorKind,
        crossBranchLinkedFreshness: {
          discoveryReportedStale: crossBranchDiscoveryStale,
          executionRefusedStale: staleAfterBlueprintEdit.code !== 0,
          unknownDiscoveryReported,
          unknownExecutionRefused: unknownAfterMakerKitEdit.code !== 0,
        },
        postAuditMakerKitInvalidation: {
          auditedRevisionV2: simBaseAuditedV2.shipDigest,
          auditedRevisionV3: simBaseAuditedV3.shipDigest,
          auditedRevisionChangedOnKitEdit,
          oldCheckRefused: postAuditOldCheckRefusedOnVerify.code !== 0 && postAuditStaleCheckRefusedOnDecide.code !== 0,
          oldDecisionRefusedAfterRerun: postAuditOldDecisionStillStale.code !== 0,
          newDecisionVerifiedFresh: postAuditNewDecision.code === 0 && postAuditVerifyFresh.code === 0,
        },
        groupedDeliveryStages: groupedStages,
        unrelatedTasksUntouched,
        nonStrictAllowedCertifyOnUnknown,
        shipCertifiedAfterAudit: shipCertified.code === 0,
        freshnessBoundaries: {
          blueprintEditOnAcceptedBase: "stale cross-branch (determined by kiln:asset-digest)",
          simCheckerToolEdit: "stale (determined by kiln:sim-checker)",
          untrackedMakerKitEdit: "unknown (Kiln TSK-79 gap flagged by atelier:untracked-dependency-check)",
          auditedMakerKitEdit: "stale (tracked by kiln:sim-checker and included in audited ship digest)",
        },
      },
    }
  } finally {
    repo.dispose()
    fixedRepo.dispose()
  }
}

function runJournalScenario(cli: CompiledTrialCli): ProjectScenarioOutcome {
  const steps: StepTrace[] = []
  const initialFiles = {
    "atelier.ts": readExample("journal/atelier.ts"),
    "journal.ts": readExample("journal/journal.ts"),
    [itemYamlPath("ms-101")]: serializeYaml({
      id: "ms-101",
      kind: "manuscript",
      stage: "draft",
      title: "Lumped coolant networks in microgravity hulls",
      goal: "Peer review and editorial decision with attached decision letters.",
    }),
  }
  const repo = TrialRepo.create("journal", initialFiles, "atelier-ygil-journal-")
  const fixedRepo = TrialRepo.create(
    "journal-fixed",
    {
      ...initialFiles,
      "atelier.ts": readExample("journal/atelier-fixed.ts"),
      [itemYamlPath("ms-101")]: serializeYaml({
        id: "ms-101",
        kind: "manuscript",
        stage: "open",
        title: "Lumped coolant networks in microgravity hulls",
        goal: "Peer review under fixed lifecycle.",
      }),
    },
    "atelier-ygil-journal-fixed-",
  )

  try {
    const desk = repo.clone("editorial-a")
    const deskConsult = repo.clone("editorial-b")
    cli.exec(desk.dir, ["trust"], { json: true })
    cli.exec(deskConsult.dir, ["trust"], { json: true })

    callCli(cli, desk, "author:chen", ["act", "ms-101", "submit", "--input", JSON.stringify({ manuscriptRevision: "r1" })], steps, () => "draft -> review (r1)")
    callCli(
      cli,
      desk,
      "referee:1",
      ["act", "ms-101", "report", "--input", JSON.stringify({ recommendation: "favorable", summary: "Strong empirical checks." })],
      steps,
      () => "recorded favorable referee report #1 on r1",
    )
    // Favorable referee report alone CANNOT accept!
    const refereeAcceptRefused = callCli(
      cli,
      desk,
      "referee:1",
      ["act", "ms-101", "accept", "--input", JSON.stringify({ letter: "Looks good to me." })],
      steps,
      () => "refused: favorable referee cannot accept manuscript",
    )
    // Changed rule check first: require 2 reports -> editor revise refused with only 1 report!
    desk.push("ms-101")
    swapPolicyOnBase(
      desk,
      { "atelier.ts": readExample("journal/atelier-strict.ts") },
      "Change editorial policy: require 2 referee reports before revise/accept",
    )
    const reviseRefusedMin2 = callCli(
      cli,
      desk,
      "editor:patel",
      ["act", "ms-101", "revise", "--input", JSON.stringify({ letter: "Please clarify heat exchanger error bounds." })],
      steps,
      () => "refused by changed rule (minReports=2): only 1 report on r1",
    )
    // Add 2nd referee report -> now editor can request revision!
    callCli(
      cli,
      desk,
      "referee:2",
      ["act", "ms-101", "report", "--input", JSON.stringify({ recommendation: "revise", summary: "Clarify boundary conditions." })],
      steps,
      () => "recorded referee report #2 on r1",
    )
    callCli(
      cli,
      desk,
      "editor:patel",
      ["act", "ms-101", "revise", "--input", JSON.stringify({ letter: "Revise to address referee 2 boundary conditions." })],
      steps,
      () => "review -> revision (decision letter attached to r1)",
    )
    callCli(
      cli,
      desk,
      "author:chen",
      [
        "act",
        "ms-101",
        "return",
        "--input",
        JSON.stringify({ manuscriptRevision: "r2", responseLetter: "Added sensitivity table for boundary conditions." }),
      ],
      steps,
      () => "revision -> editor (returned r2 with response letter)",
    )
    desk.push("ms-101")
    const r2Commit = desk.gitText("rev-parse", "ms-101")

    // Run BOTH paths from the exact same returned revision r2!
    // Path A (clone editorial-a): editor accepts directly from `editor` stage!
    const pathAAccept = callCli(
      cli,
      desk,
      "editor:patel",
      ["act", "ms-101", "accept", "--input", JSON.stringify({ letter: "Path A: author response satisfies r1 concerns; accepted on r2." })],
      steps,
      () => "Path A: editor -> accepted directly on r2",
    )
    const pathASidecars = listFilesAt(desk.dir, desk.head(), ".atelier/items/ms-101/decisions/")

    // Path B (clone editorial-b, forked from exact same r2Commit): editor consults referees -> report -> accept!
    deskConsult.fetch()
    deskConsult.gitText("checkout", "-q", "-b", "ms-101", r2Commit)
    swapPolicyOnBase(
      deskConsult,
      { "atelier.ts": readExample("journal/atelier.ts") },
      "Path B baseline minReports=1 for r2 re-consultation",
    )
    callCli(
      cli,
      deskConsult,
      "editor:patel",
      ["act", "ms-101", "consult", "--input", JSON.stringify({ letter: "Path B: send r2 back to referee 2 for verification." })],
      steps,
      () => "Path B: editor -> review (consult on r2)",
    )
    callCli(
      cli,
      deskConsult,
      "referee:2",
      ["act", "ms-101", "report", "--input", JSON.stringify({ recommendation: "favorable", summary: "Boundary conditions verified in r2." })],
      steps,
      () => "Path B: referee 2 confirms r2",
    )
    const pathBAccept = callCli(
      cli,
      deskConsult,
      "editor:patel",
      ["act", "ms-101", "accept", "--input", JSON.stringify({ letter: "Path B: accepted after r2 re-consultation." })],
      steps,
      () => "Path B: review -> accepted after consultation on r2",
    )
    const pathBSidecars = listFilesAt(deskConsult.dir, deskConsult.head(), ".atelier/items/ms-101/decisions/")

    // Fixed comparison
    const fixedDev = fixedRepo.clone("fixed-dev")
    cli.exec(fixedDev.dir, ["trust"], { json: true })
    const fixedConsultMissing = cli.exec<{ readonly errorKind?: string; readonly reasons?: readonly string[] }>(
      fixedDev.dir,
      ["act", "ms-101", "consult", "--input", JSON.stringify({ letter: "Send back to review." })],
      { actor: "editor:patel", json: true },
    )
    const fixedReportMissing = cli.exec<{ readonly errorKind?: string; readonly reasons?: readonly string[] }>(
      fixedDev.dir,
      ["act", "ms-101", "report", "--input", JSON.stringify({ recommendation: "favorable", summary: "Good." })],
      { actor: "referee:1", json: true },
    )

    const passed =
      refereeAcceptRefused.code !== 0 &&
      reviseRefusedMin2.code !== 0 &&
      pathAAccept.code === 0 &&
      pathBAccept.code === 0 &&
      pathASidecars.length === 2 &&
      pathBSidecars.length === 3 &&
      fixedConsultMissing.code !== 0 &&
      fixedConsultMissing.json?.errorKind === "missing-capability" &&
      fixedReportMissing.code !== 0

    return {
      project: "3. Journal publishing",
      passed,
      helpers: ["examples/journal/journal.ts (manuscriptWorkflow, requireReports, responseLetterRequired)"],
      inputsSummary: "ms-101 manuscript across r1 and r2; both editor-accept and consult->review->accept branches from same r2 commit",
      programmableSteps: steps,
      changedRuleSummary: "Raised `minReports` from 1 to 2: editor `revise` was refused at 1 report and succeeded after referee #2 filed.",
      fixedComparison: {
        supported: ["Custom ReviewRule can block referees from approving (`fixedEditorOnlyReviewRule`)"],
        refusedOrMissing: [
          {
            action: "consult",
            errorKind: fixedConsultMissing.json?.errorKind ?? "missing-capability",
            reason: fixedConsultMissing.json?.reasons?.[0] ?? "unknown action",
          },
          {
            action: "report",
            errorKind: fixedReportMissing.json?.errorKind ?? "missing-capability",
            reason: fixedReportMissing.json?.reasons?.[0] ?? "unknown action",
          },
        ],
        duplicatePolicyNeeded:
          "Fixed has only `in_review` / `changes_requested` / `approved`; distinguishing `editor` desk from external `review` and branching `consult` vs direct `accept` requires duplicating an editorial state machine inside `fields`.",
      },
      highlights: {
        sameR2BaseCommit: r2Commit.slice(0, 12),
        pathADecisionLetters: pathASidecars,
        pathBDecisionLetters: pathBSidecars,
      },
    }
  } finally {
    repo.dispose()
    fixedRepo.dispose()
  }
}

function runConstructionScenario(cli: CompiledTrialCli): ProjectScenarioOutcome {
  const steps: StepTrace[] = []
  const initialFiles = {
    "atelier.ts": readExample("construction/atelier.ts"),
    "site.ts": readExample("construction/site.ts"),
    [itemYamlPath("rfi-042")]: serializeYaml({
      id: "rfi-042",
      kind: "rfi",
      stage: "open",
      title: "Clearance conflict between chilled-water riser and beam B-14",
      goal: "Collect specialist replies, designate official answer, and handle drawing revisions.",
      fields: { drawingRevision: "rev-A" },
    }),
  }
  const repo = TrialRepo.create("construction", initialFiles, "atelier-ygil-rfi-")
  const fixedRepo = TrialRepo.create(
    "construction-fixed",
    { ...initialFiles, "atelier.ts": readExample("construction/atelier-fixed.ts") },
    "atelier-ygil-rfi-fixed-",
  )

  try {
    const site = repo.clone("site")
    cli.exec(site.dir, ["trust"], { json: true })

    // Two specialist replies arrive; neither moves the RFI out of `open`!
    const r1 = callCli<{ readonly toStage?: string }>(
      cli,
      site,
      "specialist:mep",
      ["act", "rfi-042", "reply", "--input", JSON.stringify({ discipline: "mep", body: "Riser can offset 150mm north." })],
      steps,
      (r) => `reply-1 recorded; stage stays ${r.json?.toStage}`,
    )
    const r2 = callCli<{ readonly toStage?: string }>(
      cli,
      site,
      "specialist:structural",
      ["act", "rfi-042", "reply", "--input", JSON.stringify({ discipline: "structural", body: "150mm north offset clears flange B-14; approved." })],
      steps,
      (r) => `reply-2 recorded; stage stays ${r.json?.toStage}`,
    )

    // Refused: manager tries close before designating official reply!
    const closeBeforeDesignateRefused = callCli(
      cli,
      site,
      "manager:lee",
      ["act", "rfi-042", "close"],
      steps,
      () => "refused: selected-reply missing",
    )
    // Specialist trying to designate is also refused!
    const specialistDesignateRefused = callCli(
      cli,
      site,
      "specialist:mep",
      ["act", "rfi-042", "designate", "--input", JSON.stringify({ replyId: "reply-1" })],
      steps,
      () => "refused: specialist cannot designate official response",
    )

    // Manager designates reply-2 and closes rev-A
    callCli(
      cli,
      site,
      "manager:lee",
      ["act", "rfi-042", "designate", "--input", JSON.stringify({ replyId: "reply-2", note: "Adopt structural clearance reply." })],
      steps,
      () => "designated reply-2 for rev-A",
    )
    callCli(cli, site, "manager:lee", ["act", "rfi-042", "close"], steps, () => "open -> closed (rev-A)")

    // Reopen for revised drawing rev-B: earlier answer stays readable, NOT treated as current!
    callCli(
      cli,
      site,
      "manager:lee",
      ["act", "rfi-042", "reopen", "--input", JSON.stringify({ drawingRevision: "rev-B", reason: "Beam B-14 deepened by 50mm in rev-B." })],
      steps,
      () => "closed -> open (rev-B; rev-A answer preserved as historical)",
    )
    const closeStaleDesignationRefused = callCli(
      cli,
      site,
      "manager:lee",
      ["act", "rfi-042", "close"],
      steps,
      () => "refused: rev-A designation is stale on rev-B",
    )

    // Changed rule: require structural discipline reply on current drawing before designate/close!
    site.push("rfi-042")
    swapPolicyOnBase(
      site,
      { "atelier.ts": readExample("construction/atelier-strict.ts") },
      "Change RFI rule: require structural reply before designating official answer",
    )
    callCli(
      cli,
      site,
      "specialist:mep",
      ["act", "rfi-042", "reply", "--input", JSON.stringify({ discipline: "mep", body: "Offset 200mm north for rev-B." })],
      steps,
      () => "reply-3 (mep) recorded on rev-B",
    )
    const designateRefusedNoStructural = callCli(
      cli,
      site,
      "manager:lee",
      ["act", "rfi-042", "designate", "--input", JSON.stringify({ replyId: "reply-3" })],
      steps,
      () => "refused by changed rule: no structural reply on rev-B",
    )
    callCli(
      cli,
      site,
      "specialist:structural",
      ["act", "rfi-042", "reply", "--input", JSON.stringify({ discipline: "structural", body: "Confirmed 200mm offset clears deepened B-14." })],
      steps,
      () => "reply-4 (structural) recorded on rev-B",
    )
    callCli(
      cli,
      site,
      "manager:lee",
      ["act", "rfi-042", "designate", "--input", JSON.stringify({ replyId: "reply-4", note: "Approved for rev-B." })],
      steps,
      () => "designated reply-4 for rev-B",
    )
    callCli(cli, site, "manager:lee", ["act", "rfi-042", "close"], steps, () => "open -> closed (rev-B)")
    const finalShow = cli.exec<{ readonly item: { readonly fields?: Record<string, unknown> } }>(
      site.dir,
      ["show", "rfi-042"],
      { json: true },
    )
    const priorAnswers = (finalShow.json?.item.fields?.priorOfficialAnswers as readonly Record<string, unknown>[] | undefined) ?? []

    // Fixed comparison
    const fixedSite = fixedRepo.clone("fixed-site")
    cli.exec(fixedSite.dir, ["trust"], { json: true })
    const fixedReplyMissing = cli.exec<{ readonly errorKind?: string; readonly reasons?: readonly string[] }>(
      fixedSite.dir,
      ["act", "rfi-042", "reply", "--input", JSON.stringify({ discipline: "mep", body: "Offset" })],
      { actor: "specialist:mep", json: true },
    )
    const fixedReopenMissing = cli.exec<{ readonly errorKind?: string; readonly reasons?: readonly string[] }>(
      fixedSite.dir,
      ["act", "rfi-042", "reopen", "--input", JSON.stringify({ drawingRevision: "rev-B" })],
      { actor: "manager:lee", json: true },
    )

    const passed =
      r1.json?.toStage === "open" &&
      r2.json?.toStage === "open" &&
      closeBeforeDesignateRefused.code !== 0 &&
      specialistDesignateRefused.code !== 0 &&
      closeStaleDesignationRefused.code !== 0 &&
      designateRefusedNoStructural.code !== 0 &&
      priorAnswers.length === 2 &&
      fixedReplyMissing.code !== 0 &&
      fixedReplyMissing.json?.errorKind === "missing-capability" &&
      fixedReopenMissing.code !== 0 &&
      fixedReopenMissing.json?.errorKind === "missing-capability"

    return {
      project: "4. Construction coordination",
      passed,
      helpers: ["examples/construction/site.ts (rfiWorkflow, selectedReplyGuard)"],
      inputsSummary: "rfi-042 across drawings rev-A and rev-B with MEP + structural specialist replies",
      programmableSteps: steps,
      changedRuleSummary: "Required a structural discipline reply on the active drawing: designating an MEP-only reply on rev-B was refused until structural replied.",
      fixedComparison: {
        supported: ["Custom merge guard can require `fields.selectedReplyId` before final merge"],
        refusedOrMissing: [
          {
            action: "reply",
            errorKind: fixedReplyMissing.json?.errorKind ?? "missing-capability",
            reason: fixedReplyMissing.json?.reasons?.[0] ?? "unknown action",
          },
          {
            action: "reopen",
            errorKind: fixedReopenMissing.json?.errorKind ?? "missing-capability",
            reason: fixedReopenMissing.json?.reasons?.[0] ?? "unknown action",
          },
        ],
        duplicatePolicyNeeded:
          "Fixed has no same-stage multi-specialist `reply` action and treats `done` as terminal; reopening for drawing rev-B forces duplicate tickets or out-of-band status fields.",
      },
      highlights: {
        priorOfficialAnswersPreserved: priorAnswers,
      },
    }
  } finally {
    repo.dispose()
    fixedRepo.dispose()
  }
}

function runLocalizationScenario(cli: CompiledTrialCli): ProjectScenarioOutcome {
  const steps: StepTrace[] = []
  const sourceV1 = JSON.stringify({ "checkout.submit": "Submit {count} items" }, null, 2) + "\n"
  const frV1 = JSON.stringify({ "checkout.submit": "Envoyer {count} articles" }, null, 2) + "\n"
  const jaV1 = JSON.stringify({ "checkout.submit": "{count}件を送信" }, null, 2) + "\n"
  const frV2MissingPlaceholder = JSON.stringify({ "checkout.submit": "Valider la commande" }, null, 2) + "\n"
  const frV3Fixed = JSON.stringify({ "checkout.submit": "Valider {count} articles" }, null, 2) + "\n"
  const sourceV2 = JSON.stringify({ "checkout.submit": "Confirm and submit {count} items" }, null, 2) + "\n"

  const initialFiles = {
    "atelier.ts": readExample("localization/atelier.ts"),
    "catalog.ts": readExample("localization/catalog.ts"),
    "locales/source.json": sourceV1,
    "locales/fr-FR.json": frV1,
    "locales/ja-JP.json": jaV1,
    [itemYamlPath("tr-checkout-fr")]: serializeYaml({
      id: "tr-checkout-fr",
      kind: "translation",
      stage: "open",
      title: "checkout.submit (fr-FR)",
      goal: "Approve French translation for checkout.submit.",
      fields: { stringKey: "checkout.submit", locale: "fr-FR" },
    }),
    [itemYamlPath("tr-checkout-ja")]: serializeYaml({
      id: "tr-checkout-ja",
      kind: "translation",
      stage: "open",
      title: "checkout.submit (ja-JP)",
      goal: "Approve Japanese translation for checkout.submit.",
      fields: { stringKey: "checkout.submit", locale: "ja-JP" },
    }),
  }

  const repo = TrialRepo.create("localization", initialFiles, "atelier-ygil-l10n-")
  const fixedRepo = TrialRepo.create(
    "localization-fixed",
    { ...initialFiles, "atelier.ts": readExample("localization/atelier-fixed.ts") },
    "atelier-ygil-l10n-fixed-",
  )

  const readRev = (checkout: TrialCheckout, id: string, actor: string): string => {
    const r = cli.exec<{ readonly actions: readonly { action: string; guidance: readonly string[] }[] }>(
      checkout.dir,
      ["actions", id],
      { actor, json: true },
    )
    const line = r.json?.actions.find((a) => a.action === "decide")?.guidance.find((g) => g.startsWith("Current subject revision: ")) ?? ""
    return line.replace("Current subject revision: ", "").trim()
  }

  try {
    const l10n = repo.clone("l10n")
    cli.exec(l10n.dir, ["trust"], { json: true })

    const frRev1 = readRev(l10n, "tr-checkout-fr", "reviewer:fr-FR")
    const jaRev1 = readRev(l10n, "tr-checkout-ja", "reviewer:ja-JP")

    // Wrong locale reviewer refused!
    const wrongLocaleRefused = callCli(
      cli,
      l10n,
      "reviewer:fr-FR",
      ["act", "tr-checkout-ja", "decide", "--input", JSON.stringify({ revision: jaRev1, choice: "approve", rationale: "LGTM" })],
      steps,
      () => "refused: reviewer:fr-FR cannot approve ja-JP",
    )

    // Both locales approved cleanly on their own decision branches — NEVER deleted or merged into master!
    callCli(
      cli,
      l10n,
      "reviewer:fr-FR",
      ["act", "tr-checkout-fr", "decide", "--input", JSON.stringify({ revision: frRev1, choice: "approve", rationale: "Natural French phrasing with {count}." })],
      steps,
      () => `approved fr-FR @ ${frRev1} (on separate branch tr-checkout-fr)`,
    )
    l10n.push("tr-checkout-fr")
    callCli(
      cli,
      l10n,
      "reviewer:ja-JP",
      ["act", "tr-checkout-ja", "decide", "--input", JSON.stringify({ revision: jaRev1, choice: "approve", rationale: "Concise Japanese button label with {count}." })],
      steps,
      () => `approved ja-JP @ ${jaRev1} (on separate branch tr-checkout-ja)`,
    )
    l10n.push("tr-checkout-ja")

    // Edit ONE translation (`fr-FR` only) on accepted base `master` while both decision branches remain separate!
    // -> fr-FR becomes STALE (discovery + execution), while ja-JP remains FRESH!
    l10n.gitText("checkout", "-q", "master")
    l10n.commit({ "locales/fr-FR.json": frV2MissingPlaceholder }, "Edit fr-FR translation only on master (drops {count})")
    l10n.push("master")
    l10n.fetch()
    const frDiscoveryAfterFrEdit = cli.exec<{ readonly actions: readonly { action: string; allowed: boolean; reasons: readonly string[] }[] }>(
      l10n.dir,
      ["actions", "tr-checkout-fr"],
      { actor: "reviewer:fr-FR", json: true },
    )
    const jaDiscoveryAfterFrEdit = cli.exec<{ readonly actions: readonly { action: string; allowed: boolean }[] }>(
      l10n.dir,
      ["actions", "tr-checkout-ja"],
      { actor: "reviewer:ja-JP", json: true },
    )
    const frDiscoveryStaleAfterFrEdit =
      frDiscoveryAfterFrEdit.json?.actions.find((a) => a.action === "verify")?.allowed === false &&
      Boolean(frDiscoveryAfterFrEdit.json?.actions.find((a) => a.action === "verify")?.reasons.some((r) => r.includes("stale")))
    const jaDiscoveryFreshAfterFrEdit =
      jaDiscoveryAfterFrEdit.json?.actions.find((a) => a.action === "verify")?.allowed === true
    const frStaleAfterFrEdit = callCli(cli, l10n, "reviewer:fr-FR", ["act", "tr-checkout-fr", "verify"], steps, () => "refused cross-branch: fr-FR stale after master fr-FR edit")
    const jaStillFreshAfterFrEdit = callCli(cli, l10n, "reviewer:ja-JP", ["act", "tr-checkout-ja", "verify"], steps, () => "ja-JP still fresh cross-branch after master fr-FR edit")
    l10n.push("tr-checkout-ja")

    // Changed rule: enforce `{placeholder}` parity -> approving frV2MissingPlaceholder is REFUSED!
    swapPolicyOnBase(
      l10n,
      { "atelier.ts": readExample("localization/atelier-strict.ts") },
      "Change localization rule: require {placeholder} parity",
    )
    const frRev2 = readRev(l10n, "tr-checkout-fr", "reviewer:fr-FR")
    const placeholderRefused = callCli(
      cli,
      l10n,
      "reviewer:fr-FR",
      ["act", "tr-checkout-fr", "decide", "--input", JSON.stringify({ revision: frRev2, choice: "approve", rationale: "Shorter copy." })],
      steps,
      () => "refused by changed rule: missing {count} placeholder",
    )
    // Fix fr-FR placeholder on master and re-approve on branch tr-checkout-fr -> old fr-FR judgment remains readable in history!
    l10n.gitText("checkout", "-q", "master")
    l10n.commit({ "locales/fr-FR.json": frV3Fixed }, "Restore {count} placeholder in fr-FR on master")
    l10n.push("master")
    l10n.fetch()
    const frRev3 = readRev(l10n, "tr-checkout-fr", "reviewer:fr-FR")
    callCli(
      cli,
      l10n,
      "reviewer:fr-FR",
      ["act", "tr-checkout-fr", "decide", "--input", JSON.stringify({ revision: frRev3, choice: "approve", rationale: "Restored {count} placeholder." })],
      steps,
      () => `re-approved fr-FR @ ${frRev3} (branch tr-checkout-fr kept separate)`,
    )
    l10n.push("tr-checkout-fr")

    // Edit SHARED SOURCE on master -> BOTH fr-FR and ja-JP become STALE on discovery + execution WITHOUT deleting branches!
    l10n.gitText("checkout", "-q", "master")
    l10n.commit({ "locales/source.json": sourceV2 }, "Edit shared English source string on master for checkout.submit")
    l10n.push("master")
    l10n.fetch()
    const frDiscoveryAfterSource = cli.exec<{ readonly actions: readonly { action: string; allowed: boolean }[] }>(
      l10n.dir,
      ["actions", "tr-checkout-fr"],
      { actor: "reviewer:fr-FR", json: true },
    )
    const jaDiscoveryAfterSource = cli.exec<{ readonly actions: readonly { action: string; allowed: boolean }[] }>(
      l10n.dir,
      ["actions", "tr-checkout-ja"],
      { actor: "reviewer:ja-JP", json: true },
    )
    const bothDiscoveryStaleAfterSource =
      frDiscoveryAfterSource.json?.actions.find((a) => a.action === "verify")?.allowed === false &&
      jaDiscoveryAfterSource.json?.actions.find((a) => a.action === "verify")?.allowed === false
    const frStaleAfterSourceEdit = callCli(cli, l10n, "reviewer:fr-FR", ["act", "tr-checkout-fr", "verify"], steps, () => "refused cross-branch: fr-FR stale after master shared source edit")
    const jaStaleAfterSourceEdit = callCli(cli, l10n, "reviewer:ja-JP", ["act", "tr-checkout-ja", "verify"], steps, () => "refused cross-branch: ja-JP stale after master shared source edit")
    const frShow = cli.exec<{ readonly item: { readonly fields?: Record<string, unknown> } }>(l10n.dir, ["show", "tr-checkout-fr"], { json: true })
    const frHistory = (frShow.json?.item.fields?.decisions as readonly unknown[] | undefined) ?? []

    // Fixed comparison
    const fixedL10n = fixedRepo.clone("fixed-l10n")
    cli.exec(fixedL10n.dir, ["trust"], { json: true })
    const fixedDecideMissing = cli.exec<{ readonly errorKind?: string; readonly reasons?: readonly string[] }>(
      fixedL10n.dir,
      ["act", "tr-checkout-fr", "decide", "--input", JSON.stringify({ revision: frRev1, choice: "approve", rationale: "ok" })],
      { actor: "reviewer:fr-FR", json: true },
    )

    const passed =
      wrongLocaleRefused.code !== 0 &&
      frDiscoveryStaleAfterFrEdit &&
      jaDiscoveryFreshAfterFrEdit &&
      frStaleAfterFrEdit.code !== 0 &&
      jaStillFreshAfterFrEdit.code === 0 &&
      placeholderRefused.code !== 0 &&
      bothDiscoveryStaleAfterSource &&
      frStaleAfterSourceEdit.code !== 0 &&
      jaStaleAfterSourceEdit.code !== 0 &&
      frHistory.length === 2 &&
      fixedDecideMissing.code !== 0 &&
      fixedDecideMissing.json?.errorKind === "missing-capability"

    return {
      project: "5. Localization",
      passed,
      helpers: ["examples/localization/catalog.ts (translation, fingerprint, localeReviewer, placeholderParityRule)"],
      inputsSummary: "checkout.submit across locales/source.json, locales/fr-FR.json, and locales/ja-JP.json (separate decision branches against accepted base)",
      programmableSteps: steps,
      changedRuleSummary: "Added `placeholderParityRule`: approving a French translation that dropped `{count}` was refused until `{count}` was restored.",
      fixedComparison: {
        supported: ["Custom ReviewRule can enforce per-locale reviewer identity (`fixedLocaleAuthorityRule`)"],
        refusedOrMissing: [
          {
            action: "decide",
            errorKind: fixedDecideMissing.json?.errorKind ?? "missing-capability",
            reason: fixedDecideMissing.json?.reasons?.[0] ?? "unknown action",
          },
        ],
        duplicatePolicyNeeded:
          "Fixed couples freshness to branch tip `reviewedCommit`, not `fingerprint(source, text)`; tracking independent per-locale staleness against a shared source file forces duplicating fingerprinting and invalidation logic outside fixed.",
      },
      highlights: {
        decisionBranchesKeptSeparate: true,
        afterFrEdit: { frFR: "stale", jaJP: "fresh" },
        afterSharedSourceEdit: { frFR: "stale", jaJP: "stale" },
        oldFrJudgmentsPreserved: frHistory.length,
      },
    }
  } finally {
    repo.dispose()
    fixedRepo.dispose()
  }
}

function runFilmScenario(cli: CompiledTrialCli): ProjectScenarioOutcome {
  const steps: StepTrace[] = []
  const initialFiles = {
    "atelier.ts": readExample("film/atelier.ts"),
    "screening.ts": readExample("film/screening.ts"),
    [itemYamlPath("shot-042")]: serializeYaml({
      id: "shot-042",
      kind: "shot",
      stage: "review",
      title: "SQ03_SH042 docking bay thruster ignition",
      goal: "Compare artist takes and record the supervisor's exact selection while keeping media in studio storage.",
    }),
  }
  const repo = TrialRepo.create("film", initialFiles, "atelier-ygil-film-")
  const fixedRepo = TrialRepo.create(
    "film-fixed",
    {
      ...initialFiles,
      "atelier.ts": readExample("film/atelier-fixed.ts"),
      [itemYamlPath("shot-042")]: serializeYaml({
        id: "shot-042",
        kind: "shot",
        stage: "open",
        title: "SQ03_SH042 docking bay thruster ignition",
        goal: "Shot review under fixed lifecycle.",
      }),
    },
    "atelier-ygil-film-fixed-",
  )

  try {
    const studio = repo.clone("studio")
    const reader = repo.clone("next-agent")
    cli.exec(studio.dir, ["trust"], { json: true })
    cli.exec(reader.dir, ["trust"], { json: true })

    // Artist submits takes 1, 2, 3 (explicit) and 4 (auto-allocated without colliding); media stays at studio:// URIs!
    for (const t of [
      { takeNumber: 1, mediaUri: "studio://sq03/sh042/take-001.exr", mediaDigest: "exr-111", qcStatus: "passed", notes: "Initial blockout pass" },
      { takeNumber: 2, mediaUri: "studio://sq03/sh042/take-002.exr", mediaDigest: "exr-222", qcStatus: "passed", notes: "Added volumetric dust" },
      { takeNumber: 3, mediaUri: "studio://sq03/sh042/take-003.exr", mediaDigest: "exr-333", qcStatus: "pending", notes: "Sharper rim light on nozzle; best pacing" },
      { mediaUri: "studio://sq03/sh042/take-004.exr", mediaDigest: "exr-444", qcStatus: "passed", notes: "Heavier bloom (clips speculars)" },
    ]) {
      callCli(
        cli,
        studio,
        "artist:maya",
        ["act", "shot-042", "submit", "--input", JSON.stringify(t)],
        steps,
        () => `submitted ${t.takeNumber !== undefined ? `take-${String(t.takeNumber).padStart(3, "0")}` : "auto-numbered take-004"} (${t.mediaUri})`,
      )
    }

    // Refused: duplicate take number 3 must NOT overwrite take-003.yaml or append an ambiguous duplicate!
    const duplicateTakeRefused = callCli(
      cli,
      studio,
      "artist:maya",
      [
        "act",
        "shot-042",
        "submit",
        "--input",
        JSON.stringify({
          takeNumber: 3,
          mediaUri: "studio://sq03/sh042/take-003-overwrite.exr",
          mediaDigest: "exr-333-bad",
          qcStatus: "passed",
          notes: "Duplicate take 3 attempt",
        }),
      ],
      steps,
      () => "refused: duplicate takeNumber 3 rejected (take numbers are immutable)",
    )
    // Refused: non-positive take number 0
    const nonPositiveTakeRefused = callCli(
      cli,
      studio,
      "artist:maya",
      [
        "act",
        "shot-042",
        "submit",
        "--input",
        JSON.stringify({
          takeNumber: 0,
          mediaUri: "studio://sq03/sh042/take-000.exr",
          mediaDigest: "exr-000",
          qcStatus: "passed",
          notes: "Invalid zero take",
        }),
      ],
      steps,
      () => "refused: non-positive takeNumber 0 rejected",
    )

    // Refused #1: artist cannot select
    const artistSelectRefused = callCli(
      cli,
      studio,
      "artist:maya",
      ["act", "shot-042", "select", "--input", JSON.stringify({ takeNumber: 3, rationale: "My favorite." })],
      steps,
      () => "refused: artist cannot select take",
    )
    // Refused #2: nonexistent take 99
    const badTakeRefused = callCli(
      cli,
      studio,
      "supervisor:karen",
      ["act", "shot-042", "select", "--input", JSON.stringify({ takeNumber: 99, rationale: "Missing take." })],
      steps,
      () => "refused: take 99 does not exist",
    )

    studio.push("shot-042")
    const takesReadyCommit = studio.gitText("rev-parse", "shot-042")

    // Changed rule first (`atelier-strict.ts`, requireQcPass=true): selecting take 3 (qcStatus=pending) is REFUSED!
    swapPolicyOnBase(
      studio,
      { "atelier.ts": readExample("film/atelier-strict.ts") },
      "Change film policy: require QC pass on selected take",
    )
    const qcRefusedTake3 = callCli(
      cli,
      studio,
      "supervisor:karen",
      ["act", "shot-042", "select", "--input", JSON.stringify({ takeNumber: 3, rationale: "Better rim light than take 4." })],
      steps,
      () => "refused by changed rule: take 3 has qcStatus=pending",
    )

    // Switch back to baseline policy where supervisor can select take 3 while take 4 exists!
    swapPolicyOnBase(
      studio,
      { "atelier.ts": readExample("film/atelier.ts") },
      "Restore baseline shot selection policy",
    )
    callCli(
      cli,
      studio,
      "supervisor:karen",
      [
        "act",
        "shot-042",
        "select",
        "--input",
        JSON.stringify({
          takeNumber: 3,
          rationale: "Take 3 preserves nozzle specular detail; take 4 bloom clips highlights. Choosing earlier take 3.",
        }),
      ],
      steps,
      () => "selected earlier take 3 while take 4 exists -> selected",
    )
    studio.push("shot-042")

    // Next agent recovers exact selection + rationale from an independent checkout with zero media binaries in Git!
    reader.fetch()
    const independentShow = cli.exec<{ readonly item: { readonly stage: string; readonly fields?: Record<string, unknown> } }>(
      reader.dir,
      ["show", "shot-042"],
      { json: true },
    )
    const readerTip = reader.gitText("rev-parse", "refs/remotes/origin/shot-042")
    const trackedFiles = listFilesAt(reader.dir, readerTip, "")
    const mediaBinariesInGit = trackedFiles.filter((f) => /\.(exr|mov|mp4|png|jpg)$/i.test(f))
    const take3SidecarRaw = readFileAt(reader.dir, readerTip, ".atelier/items/shot-042/takes/take-003.yaml") ?? ""
    const take3Sidecar = take3SidecarRaw ? (Bun.YAML.parse(take3SidecarRaw) as Record<string, unknown>) : {}
    const selectedMatchesTakeSidecar =
      take3Sidecar.mediaUri === "studio://sq03/sh042/take-003.exr" &&
      take3Sidecar.mediaDigest === "exr-333" &&
      take3Sidecar.takeNumber === 3

    // Fixed comparison
    const fixedStudio = fixedRepo.clone("fixed-studio")
    cli.exec(fixedStudio.dir, ["trust"], { json: true })
    const fixedSelectMissing = cli.exec<{ readonly errorKind?: string; readonly reasons?: readonly string[] }>(
      fixedStudio.dir,
      ["act", "shot-042", "select", "--input", JSON.stringify({ takeNumber: 3, rationale: "Take 3 wins." })],
      { actor: "supervisor:karen", json: true },
    )

    const fields = independentShow.json?.item.fields ?? {}
    const passed =
      duplicateTakeRefused.code !== 0 &&
      nonPositiveTakeRefused.code !== 0 &&
      artistSelectRefused.code !== 0 &&
      badTakeRefused.code !== 0 &&
      qcRefusedTake3.code !== 0 &&
      independentShow.json?.item.stage === "selected" &&
      fields.selectedTakeNumber === 3 &&
      fields.selectedMediaUri === "studio://sq03/sh042/take-003.exr" &&
      selectedMatchesTakeSidecar &&
      fields.latestTakeNumber === 4 &&
      mediaBinariesInGit.length === 0 &&
      fixedSelectMissing.code !== 0 &&
      fixedSelectMissing.json?.errorKind === "missing-capability"

    return {
      project: "6. Film production",
      passed,
      helpers: ["examples/film/screening.ts (shotWorkflow, hasTake, qcPassedGuard)"],
      inputsSummary: "shot-042 with 4 artist takes (studio:// URIs only); supervisor selects earlier take 3 while take 4 exists",
      programmableSteps: steps,
      changedRuleSummary: "Enabled `requireQcPass: true`: selecting take 3 (`qcStatus: pending`) was refused until policy allowed pending-QC selection or QC passed.",
      fixedComparison: {
        supported: ["Custom ReviewRule can restrict approval to supervisors (`fixedSupervisorOnlyRule`)"],
        refusedOrMissing: [
          {
            action: "select",
            errorKind: fixedSelectMissing.json?.errorKind ?? "missing-capability",
            reason: fixedSelectMissing.json?.reasons?.[0] ?? "unknown action",
          },
        ],
        duplicatePolicyNeeded:
          "Fixed enforces `commit === change.headCommit` (tip-only approval); selecting an earlier candidate (take 3 while take 4 is tip) contradicts fixed's model and forces smuggling `selectedTake` in untyped fields.",
      },
      highlights: {
        takesReadyCommit: takesReadyCommit.slice(0, 12),
        selectedTakeNumber: fields.selectedTakeNumber,
        latestTakeNumber: fields.latestTakeNumber,
        selectedMediaUri: fields.selectedMediaUri,
        selectedMatchesTakeSidecar,
        duplicateTakeRefused: duplicateTakeRefused.code !== 0,
        mediaBinariesInGitCount: mediaBinariesInGit.length,
      },
    }
  } finally {
    repo.dispose()
    fixedRepo.dispose()
  }
}

export async function runYgilTrial(): Promise<YgilTrialReport> {
  const typechecks = runAllExternalTypechecks()
  const cli = CompiledTrialCli.build()
  try {
    const projects: ProjectScenarioOutcome[] = [
      runAtelierSelfScenario(cli),
      runDrydockScenario(cli),
      runJournalScenario(cli),
      runConstructionScenario(cli),
      runLocalizationScenario(cli),
      runFilmScenario(cli),
    ]
    const attention = await runAttentionTrial(cli)
    return {
      trialId: "atelier-ygil",
      binaryPath: cli.binaryPath,
      typechecks,
      projects,
      attention,
      simulated: [
        "Local bare Git remotes (`origin.git`) and `FakeGitHub` stand in for GitHub PRs, remote branch protection, and CI runners.",
        "GitHub CI status (`fields.checks.ts`) and Drydock suite status (`fields.suite`) are recorded as YAML fixture inputs rather than executing external GitHub Actions or Drydock's Rust sim.",
        "Kiln ADE 3D browser viewport & WebGL canvas are not launched; `DisposableAdeStore` (`ade-store.json`) and `GET /ade/open` stand in for Kiln ADE's local store and deep-link router using Kiln's real `ade-url.ts` URL schema.",
        "Sanitized Lance blueprint/maker-kit/sim-checker files stand in for private Drydock experience assets.",
        "Studio film media binaries (`studio://sq03/sh042/take-00N.exr`) stay external and simulated as URI+digest pointers.",
        "Actor identity (`--actor` CLI flag and loopback `X-Atelier-Desk: 1` header) is unauthenticated against local same-host processes (explicitly tested as the `atelier-kmb9` authority limit).",
      ],
    }
  } finally {
    cli.dispose()
  }
}

export function formatYgilReport(report: YgilTrialReport): string {
  const lines: string[] = [
    `=== Trial ${report.trialId} ===`,
    `Standalone CLI binary: ${report.binaryPath}`,
    "",
    `External fixture typechecks (public imports only): ${report.typechecks.filter((t) => t.ok).length}/${report.typechecks.length} PASS`,
  ]
  for (const tc of report.typechecks) {
    lines.push(`  [${tc.ok ? "PASS" : "FAIL"}] ${tc.fixtureName}`)
    if (!tc.ok && tc.diagnostics) lines.push(`    ${tc.diagnostics}`)
  }
  lines.push("")
  for (const p of report.projects) {
    lines.push(`--- ${p.project} [${p.passed ? "PASS" : "FAIL"}] ---`)
    lines.push(`  Inputs: ${p.inputsSummary}`)
    lines.push(`  Helpers: ${p.helpers.join(", ")}`)
    for (const s of p.programmableSteps) {
      lines.push(`  [${s.ok ? "ok" : "refused"}] (${s.checkout} as ${s.actor}) ${s.command} -> ${s.summary}`)
    }
    lines.push(`  Changed rule: ${p.changedRuleSummary}`)
    lines.push(`  Fixed comparison: ${p.fixedComparison.duplicatePolicyNeeded}`)
    for (const r of p.fixedComparison.refusedOrMissing) {
      lines.push(`    fixed refused ${r.action} (${r.errorKind}): ${r.reason}`)
    }
    lines.push("")
  }

  const a = report.attention
  lines.push("--- Attention Trial (Unified Inbox: Real Atelier Desk + Compiled CLI + Simulated Kiln ADE Store/Router) ---")
  for (const entry of a.inboxInitial) {
    lines.push(
      `  Inbox [${entry.source}] ${entry.id} (${entry.stage}): act=${entry.whoCanAct.join(",")} | rev=${entry.versionJudging.subjectRevision.slice(0, 16)} (${entry.versionJudging.freshness} by ${entry.versionJudging.determinedBy})`,
    )
    lines.push(`    writeTarget: ${entry.writeTarget}`)
    if (entry.adeLink) lines.push(`    adeLink: ${entry.adeLink}`)
  }
  lines.push(`  Simulated ADE link router opened: target=${a.adeLinkOpened.parsed.target} part=${a.adeLinkOpened.parsed.part} flag=${a.adeLinkOpened.parsed.flag}`)
  lines.push(`  Simulated ADE draft pin (uncommitted): ${a.movedDraftPin.pinId} -> [${a.movedDraftPin.coords.join(", ")}]`)
  lines.push(
    `  Lance stale race: status=${a.lanceRaceRefusal.status} conflict=${a.lanceRaceRefusal.conflict} draftPreserved=${a.lanceRaceRefusal.draftPreserved} pinsPreserved=${a.lanceRaceRefusal.uncommittedPinsPreserved}`,
  )
  lines.push(
    `  Plan stale race (real Desk): status=${a.planRaceRefusal.status} conflict=${a.planRaceRefusal.conflict} draftPreserved=${a.planRaceRefusal.draftPreserved}`,
  )
  lines.push(`  Lance direct decision: ok=${a.lanceDirectDecision.ok} channel=${a.lanceDirectDecision.channel}`)
  lines.push(
    `  Lance relayed follow-up: ok=${a.lanceRelayedFollowup.ok} channel=${a.lanceRelayedFollowup.channel} relayedBy=${a.lanceRelayedFollowup.relayedBy} attributedTo=${a.lanceRelayedFollowup.attributedTo}`,
  )
  lines.push(`  Plan authorization (real Desk): ok=${a.planAuthorization.ok} commit=${a.planAuthorization.commit?.slice(0, 12)}`)
  lines.push(
    `  Local identity limit (atelier-kmb9): deskLoopbackAccepted=${a.localIdentitySpoofDemo.deskAcceptedLoopbackHeaderWithoutHumanProof}, cliActorAccepted=${a.localIdentitySpoofDemo.cliAcceptedActorFlagWithoutHumanProof}`,
  )
  lines.push(
    `  Interruptions: bundled=${a.interruptions.totalBundled} (initial=${a.interruptions.bundledInboxInitialTouch} + raceRetry=${a.interruptions.raceRetryTouch}) vs unbundledSeparateTools=${a.interruptions.unbundledSeparateToolsEstimate}`,
  )
  lines.push(
    `  Git-only agent recovery (no ADE, core checkGoAhead): lance=${a.agentRecoveryWithoutAde.recovered.lanceQuestion.selectedChoice} @ ${a.agentRecoveryWithoutAde.recovered.lanceQuestion.decidedRevision} (history=${a.agentRecoveryWithoutAde.recovered.lanceQuestion.historyCount}); plan=${a.agentRecoveryWithoutAde.recovered.planAuthorization.authorizedCommit.slice(0, 12)} by ${a.agentRecoveryWithoutAde.recovered.planAuthorization.authorizedBy} (matchesTarget=${a.agentRecoveryWithoutAde.recovered.planAuthorization.matchesSubmittedTarget}, missingAuthRejected=${a.agentRecoveryWithoutAde.negativeRecoveryChecks.missingAuthorizationRejected})`,
  )
  lines.push(`  Invisible without ADE: ${a.agentRecoveryWithoutAde.invisibleWithoutAde.length} items (draft pin, 3D viewport, unsaved drafts)`)
  lines.push("")
  lines.push("Real clients on disposable copies:")
  for (const r of a.clientClassification.realClientsOnCopies) lines.push(`  - ${r}`)
  lines.push("Simulated ADE (not real Kiln ADE app/viewport/SQLite):")
  for (const s of a.clientClassification.simulatedAde) lines.push(`  - ${s}`)
  lines.push("Simulated integrations:")
  for (const s of report.simulated) lines.push(`  - ${s}`)
  return lines.join("\n")
}

if (import.meta.main) {
  const jsonFlag = Bun.argv.includes("--json")
  const report = await runYgilTrial()
  console.log(jsonFlag ? JSON.stringify(report, null, 2) : formatYgilReport(report))
  const allOk =
    report.typechecks.every((t) => t.ok) &&
    report.projects.every((p) => p.passed) &&
    report.attention.lanceRaceRefusal.conflict &&
    report.attention.lanceRaceRefusal.draftPreserved &&
    report.attention.planRaceRefusal.conflict &&
    report.attention.lanceDirectDecision.ok &&
    report.attention.planAuthorization.ok &&
    report.attention.agentRecoveryWithoutAde.recovered.planAuthorization.matchesSubmittedTarget &&
    report.attention.agentRecoveryWithoutAde.negativeRecoveryChecks.missingAuthorizationRejected
  process.exit(allOk ? 0 : 1)
}
