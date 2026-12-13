// Done-when #1 trial: land a bug record with its fix in the same squashed
// changeset, showing a real failing regression test before the fix, the same
// test passing afterward, and Git-only recovery from a fresh clone after squash
// and remote branch deletion.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { StepTrace, VariantOutcome } from "../runner/contract.ts"
import type { CompiledTrialCli } from "../runner/cli-harness.ts"
import { TrialRepo } from "../runner/git-fixture.ts"
import type { DesignKind } from "../runtime/loader.ts"
import { itemYamlPath, serializeYaml } from "../runtime/records.ts"

const EXAMPLES_DIR = join(import.meta.dir, "examples")
const readExample = (rel: string) => readFileSync(join(EXAMPLES_DIR, rel), "utf8")

const BUGGY_WINDOW_TS = `export interface Window {
  readonly start: number
  readonly end: number
}

// Bug: uses strict \`<\` instead of \`<=\`, failing to merge adjacent touching
// windows such as [1, 3] and [3, 5].
export function mergeWindows(windows: readonly Window[]): Window[] {
  if (windows.length === 0) return []
  const sorted = [...windows].sort((a, b) => a.start - b.start || a.end - b.end)
  const merged: Window[] = [{ ...sorted[0]! }]
  for (let i = 1; i < sorted.length; i++) {
    const next = sorted[i]!
    const prev = merged[merged.length - 1]!
    if (next.start < prev.end) {
      merged[merged.length - 1] = { start: prev.start, end: Math.max(prev.end, next.end) }
    } else {
      merged.push({ ...next })
    }
  }
  return merged
}
`

const FIXED_WINDOW_TS = `export interface Window {
  readonly start: number
  readonly end: number
}

export function mergeWindows(windows: readonly Window[]): Window[] {
  if (windows.length === 0) return []
  const sorted = [...windows].sort((a, b) => a.start - b.start || a.end - b.end)
  const merged: Window[] = [{ ...sorted[0]! }]
  for (let i = 1; i < sorted.length; i++) {
    const next = sorted[i]!
    const prev = merged[merged.length - 1]!
    if (next.start <= prev.end) {
      merged[merged.length - 1] = { start: prev.start, end: Math.max(prev.end, next.end) }
    } else {
      merged.push({ ...next })
    }
  }
  return merged
}
`

const REGRESSION_TEST_TS = `import { expect, test } from "bun:test"
import { mergeWindows } from "../src/window.ts"

test("mergeWindows coalesces adjacent touching windows without leaving a seam", () => {
  expect(
    mergeWindows([
      { start: 1, end: 3 },
      { start: 3, end: 5 },
      { start: 6, end: 8 },
    ]),
  ).toEqual([
    { start: 1, end: 5 },
    { start: 6, end: 8 },
  ])
})
`

function runBunTest(cwd: string, testPath: string): { readonly ok: boolean; readonly code: number; readonly output: string } {
  const proc = Bun.spawnSync([process.execPath, "test", testPath], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  })
  const output = [proc.stdout.toString().trim(), proc.stderr.toString().trim()].filter(Boolean).join("\n")
  return { ok: proc.exitCode === 0, code: proc.exitCode ?? 1, output }
}

export interface BugFixRecoveryDetails {
  readonly design: DesignKind
  readonly itemId: string
  readonly reproCommand: string
  readonly beforeFixExitCode: number
  readonly beforeFixOutput: string
  readonly afterFixExitCode: number
  readonly afterFixOutput: string
  readonly reviewedCommit: string
  readonly squashCommit: string
  readonly remoteBranchDeleted: boolean
  readonly gitOnlyRecovered: {
    readonly squashCommitFromLog: string
    readonly filesInSameChangeset: readonly string[]
    readonly bugSymptom: string
    readonly reviewedCommit: string
    readonly reviewer: string
    readonly acceptanceRationale: string
    readonly fixDiffIncludesLeq: boolean
    readonly originalCommitObjectReachableAfterSquash: boolean
  }
}

export function runBugFixTrial(
  cli: CompiledTrialCli,
  design: DesignKind,
): { readonly outcome: VariantOutcome; readonly details: BugFixRecoveryDetails } {
  const ITEM_ID = "bug-01"
  const IMPL = "agent:impl"
  const REV = "agent:rev"
  const REPRO_CMD = "bun test test/window.test.ts"

  const repo = TrialRepo.create(`19s9-bug-${design}`, {
    "atelier.ts": readExample(`${design}-derived.ts`),
    "rules/blockers.ts": readExample("rules/blockers.ts"),
    "src/window.ts": BUGGY_WINDOW_TS,
  })
  repo.enableProtectedBaseHook()

  const steps: StepTrace[] = []
  const refusals: { action: string; actor: string; reasons: readonly string[] }[] = []
  let cliCalls = 0
  let recordWrites = 0
  let merges = 0
  let policySource = ""
  let importedFiles: readonly string[] = []

  try {
    const impl = repo.clone("impl")
    const reviewer = repo.clone("reviewer")
    cli.exec(impl.dir, ["trust"], { json: true })
    cli.exec(reviewer.dir, ["trust"], { json: true })
    cliCalls += 2

    // 1. Start bug branch with the bug record + failing regression test BEFORE applying the fix.
    impl.gitText("checkout", "-q", "-b", ITEM_ID, "origin/master")
    impl.commit(
      {
        [itemYamlPath(ITEM_ID)]: serializeYaml({
          id: ITEM_ID,
          kind: "bug",
          stage: "building",
          title: "Coalesce adjacent touching windows in mergeWindows",
          goal: "Merge adjacent windows where next.start === prev.end and prevent regression.",
          implementer: IMPL,
          implementers: [IMPL],
          fields: {
            symptom: "mergeWindows([{1,3}, {3,5}]) returned two separate windows instead of [{1,5}].",
            reproCommand: REPRO_CMD,
          },
        }),
        "test/window.test.ts": REGRESSION_TEST_TS,
      },
      "Record bug-01 and add failing regression test",
    )
    recordWrites++

    const beforeFix = runBunTest(impl.dir, "test/window.test.ts")
    steps.push({
      actor: IMPL,
      checkout: "impl",
      command: `${REPRO_CMD} (before fix)`,
      ok: !beforeFix.ok,
      summary: `reproduced failure as expected (exit=${beforeFix.code})`,
    })

    // 2. Apply the fix and re-run the exact same regression test.
    impl.commit({ "src/window.ts": FIXED_WINDOW_TS }, "Fix off-by-one boundary check in mergeWindows")
    const afterFix = runBunTest(impl.dir, "test/window.test.ts")
    steps.push({
      actor: IMPL,
      checkout: "impl",
      command: `${REPRO_CMD} (after fix)`,
      ok: afterFix.ok,
      summary: `regression test passed (exit=${afterFix.code})`,
    })

    // 3. Submit and push.
    const submit = cli.exec<{ ok?: boolean; toStage?: string }>(
      impl.dir,
      [
        "act",
        ITEM_ID,
        "submit",
        "--input",
        JSON.stringify({
          summary: "Fixed next.start <= prev.end boundary check in src/window.ts; regression test failed before fix and passes after.",
        }),
      ],
      { actor: IMPL, engine: design, json: true },
    )
    cliCalls++
    if (submit.code === 0) recordWrites++
    steps.push({
      actor: IMPL,
      checkout: "impl",
      command: `act ${ITEM_ID} submit`,
      ok: submit.code === 0,
      summary: `stage -> ${submit.json?.toStage}`,
    })
    impl.push(ITEM_ID)

    // 4. Independent reviewer fetches in a second checkout, runs regression test, approves exact commit.
    reviewer.fetch()
    const actions = cli.exec<{
      change: { headCommit: string }
      policy: { source: string; importedFiles: string[] }
      actions: Array<{ action: string; allowed: boolean }>
    }>(reviewer.dir, ["actions", ITEM_ID], { actor: REV, engine: design, json: true })
    cliCalls++
    policySource = actions.json?.policy.source ?? ""
    importedFiles = actions.json?.policy.importedFiles ?? []
    const reviewedCommit = actions.json?.change.headCommit ?? ""

    reviewer.gitText("checkout", "-q", "-b", ITEM_ID, `origin/${ITEM_ID}`)
    const revTest = runBunTest(reviewer.dir, "test/window.test.ts")
    const rationale =
      "Reproduced boundary condition and confirmed test/window.test.ts passes on the submitted commit; change is minimal and scoped to next.start <= prev.end."
    const review = cli.exec<{ ok?: boolean; commit?: string; toStage?: string }>(
      reviewer.dir,
      [
        "act",
        ITEM_ID,
        "review",
        "--input",
        JSON.stringify({
          commit: reviewedCommit,
          verdict: "approve",
          checked: [
            `Ran \`${REPRO_CMD}\` -> exit ${revTest.code}`,
            "Inspected diff on src/window.ts and test/window.test.ts",
          ],
          rationale,
          omissions: ["none"],
        }),
      ],
      { actor: REV, engine: design, json: true },
    )
    cliCalls++
    if (review.code === 0) recordWrites++
    steps.push({
      actor: REV,
      checkout: "reviewer",
      command: `act ${ITEM_ID} review (approve)`,
      ok: review.code === 0,
      summary: `approved ${reviewedCommit.slice(0, 12)} -> ${review.json?.toStage}`,
    })
    reviewer.push(ITEM_ID)

    // 5. Squash-merge onto master (landing bug record, review sidecar, regression test, and fix together),
    //    push master under simulated protected-base hook, and delete remote branch origin/bug-01.
    const merge = cli.exec<{ ok?: boolean; commit?: string; toStage?: string }>(
      reviewer.dir,
      ["act", ITEM_ID, "merge", "--squash"],
      { actor: REV, engine: design, json: true },
    )
    cliCalls++
    if (merge.code === 0) {
      recordWrites++
      merges++
    }
    const squashCommit = merge.json?.commit ?? ""
    const pushMaster = reviewer.push("master")
    const delBranch = reviewer.deleteRemoteBranch(ITEM_ID)
    steps.push({
      actor: REV,
      checkout: "reviewer",
      command: `act ${ITEM_ID} merge --squash && push master && delete origin/${ITEM_ID}`,
      ok: merge.code === 0 && pushMaster.ok && delBranch.ok,
      summary: `squash=${squashCommit.slice(0, 12)}, remoteBranchDeleted=${delBranch.ok}`,
    })

    // 6. Fresh clone with ZERO feature branches and ZERO private refs (`--no-local` prevents
    //    local object-store hardlinking so only reachable remote objects are transferred).
    const fresh = repo.clone("fresh", { noLocal: true })
    const remoteBranches = fresh.gitText("branch", "-r")
    const remoteBranchDeleted = !remoteBranches.includes(`origin/${ITEM_ID}`)

    const logCommit = fresh.gitText("log", "-n", "1", "--format=%H", "--", itemYamlPath(ITEM_ID))
    const filesInSameChangeset = fresh
      .gitText("diff-tree", "--no-commit-id", "--name-only", "-r", logCommit)
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean)
      .sort()
    const rawItemYaml = fresh.gitText("show", `${logCommit}:${itemYamlPath(ITEM_ID)}`)
    const parsedItem = Bun.YAML.parse(rawItemYaml) as {
      stage?: string
      reviewedCommit?: string
      fields?: { symptom?: string }
      reviews?: Array<{ file?: string; reviewer?: string }>
    }
    const reviewFile = parsedItem.reviews?.[0]?.file ?? ""
    const rawReviewYaml = reviewFile ? fresh.gitText("show", `${logCommit}:${reviewFile}`) : ""
    const parsedReview = (rawReviewYaml ? Bun.YAML.parse(rawReviewYaml) : {}) as {
      commit?: string
      reviewer?: string
      rationale?: string
    }
    const fixDiff = fresh.gitText("show", logCommit, "--", "src/window.ts")
    const fixDiffIncludesLeq = fixDiff.includes("-    if (next.start < prev.end) {") && fixDiff.includes("+    if (next.start <= prev.end) {")
    const originalCommitObjectReachableAfterSquash = fresh.git("cat-file", "-e", `${reviewedCommit}^{commit}`).ok

    // Also verify no-code CLI read on the fresh untrusted clone.
    const showNoCode = cli.exec<{
      item: { stage: string; reviewedCommit?: string }
      reviews: Array<{ commit: string; reviewer: string; verdict: string; rationale: string }>
      policy: { status: string; projectCodeExecuted: boolean; unavailableJudgments?: string[] }
    }>(fresh.dir, ["show", ITEM_ID, "--no-code"], { engine: design, json: true })
    cliCalls++

    const passed =
      !beforeFix.ok &&
      afterFix.ok &&
      revTest.ok &&
      submit.code === 0 &&
      review.code === 0 &&
      merge.code === 0 &&
      pushMaster.ok &&
      delBranch.ok &&
      remoteBranchDeleted &&
      logCommit === squashCommit &&
      filesInSameChangeset.includes(itemYamlPath(ITEM_ID)) &&
      filesInSameChangeset.includes("src/window.ts") &&
      filesInSameChangeset.includes("test/window.test.ts") &&
      filesInSameChangeset.includes(reviewFile) &&
      parsedItem.stage === "done" &&
      parsedItem.reviewedCommit === reviewedCommit &&
      parsedReview.commit === reviewedCommit &&
      parsedReview.reviewer === REV &&
      parsedReview.rationale === rationale &&
      fixDiffIncludesLeq &&
      !originalCommitObjectReachableAfterSquash &&
      showNoCode.code === 0 &&
      showNoCode.json?.policy.projectCodeExecuted === false

    steps.push({
      actor: "git",
      checkout: "fresh",
      command: `git log/show ${logCommit.slice(0, 12)} (Git-only after squash)`,
      ok: passed,
      summary: `recovered bug+fix+test+review in 1 commit (${filesInSameChangeset.length} files); un-squashed SHA reachable=${originalCommitObjectReachableAfterSquash}`,
    })

    return {
      outcome: {
        design,
        variant: "bug-fix-squash-recovery",
        passed,
        policySource,
        importedFiles,
        steps,
        independentRead: {
          checkout: "fresh",
          stage: showNoCode.json?.item.stage ?? "",
          reviewedCommit: showNoCode.json?.item.reviewedCommit,
          reviewer: showNoCode.json?.reviews[0]?.reviewer,
          verdict: showNoCode.json?.reviews[0]?.verdict,
          rationale: showNoCode.json?.reviews[0]?.rationale,
          policyStatus: showNoCode.json?.policy.status ?? "",
          projectCodeExecuted: showNoCode.json?.policy.projectCodeExecuted ?? true,
          unavailableJudgments: showNoCode.json?.policy.unavailableJudgments,
        },
        refusals,
        metrics: {
          recordWrites,
          merges,
          conflicts: 0,
          cliCalls,
          refusals: refusals.length,
          humanInterruptions: 0,
        },
      },
      details: {
        design,
        itemId: ITEM_ID,
        reproCommand: REPRO_CMD,
        beforeFixExitCode: beforeFix.code,
        beforeFixOutput: beforeFix.output,
        afterFixExitCode: afterFix.code,
        afterFixOutput: afterFix.output,
        reviewedCommit,
        squashCommit,
        remoteBranchDeleted,
        gitOnlyRecovered: {
          squashCommitFromLog: logCommit,
          filesInSameChangeset,
          bugSymptom: parsedItem.fields?.symptom ?? "",
          reviewedCommit: parsedReview.commit ?? "",
          reviewer: parsedReview.reviewer ?? "",
          acceptanceRationale: parsedReview.rationale ?? "",
          fixDiffIncludesLeq,
          originalCommitObjectReachableAfterSquash,
        },
      },
    }
  } finally {
    repo.dispose()
  }
}
